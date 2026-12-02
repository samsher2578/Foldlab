import { getBuiltInDevice } from '@/devices/profiles';
import { foldPatch, rotationPatch, supportedFoldStates, defaultConfig } from '@/emulation/resolve';
import { SessionManager, type SessionStore, type TabInfo } from '@/emulation/manager';
import { ChromeDebuggerTransport } from '@/emulation/transport';
import type { SessionRecord } from '@/emulation/types';
import { loadPreferences } from '@/storage/preferences';
import { SESSIONS_KEY, type Request } from '@/types/messages';
import { isRestrictedUrl } from '@/utils/url';
import { createHandler, toErrorPayload, type BrowserPort } from './handler';
import { parseRequest } from './validate';

/** Session records are kept in chrome.storage.session so a suspended service worker can rehydrate. */
const sessionStore: SessionStore = {
  async load() {
    const res = await chrome.storage.session.get(SESSIONS_KEY);
    const v = res[SESSIONS_KEY];
    return Array.isArray(v) ? (v as SessionRecord[]) : [];
  },
  async save(records) {
    await chrome.storage.session.set({ [SESSIONS_KEY]: records });
  },
};

const toTabInfo = (t: chrome.tabs.Tab): TabInfo | null =>
  typeof t.id === 'number'
    ? { id: t.id, windowId: t.windowId, url: t.url ?? t.pendingUrl ?? '', title: t.title ?? '' }
    : null;

const browser: BrowserPort = {
  async get(tabId) {
    try {
      return toTabInfo(await chrome.tabs.get(tabId));
    } catch {
      return null;
    }
  },
  async activeTab() {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    // When the Foldlab page itself is open as a tab (tests), fall back to the last normal tab.
    if (tab && tab.url?.startsWith(chrome.runtime.getURL(''))) {
      const tabs = await chrome.tabs.query({ lastFocusedWindow: true });
      const other = tabs
        .filter((t) => !t.url?.startsWith(chrome.runtime.getURL('')) && typeof t.id === 'number')
        .pop();
      return other ? toTabInfo(other) : null;
    }
    return tab ? toTabInfo(tab) : null;
  },
  async reload(tabId, bypassCache) {
    await chrome.tabs.reload(tabId, { bypassCache });
  },
  async navigate(tabId, url) {
    await chrome.tabs.update(tabId, { url });
  },
  async getWindow(windowId) {
    try {
      const w = await chrome.windows.get(windowId);
      return typeof w.id === 'number'
        ? {
            id: w.id,
            left: w.left ?? 0,
            top: w.top ?? 0,
            width: w.width ?? 0,
            height: w.height ?? 0,
            state: w.state ?? 'normal',
          }
        : null;
    } catch {
      return null;
    }
  },
  async updateWindow(windowId, bounds) {
    await chrome.windows.update(windowId, bounds);
  },
};

const manager = new SessionManager(new ChromeDebuggerTransport(), browser, sessionStore);
const handle = createHandler(manager, browser);

// ---- messaging --------------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  // Only Foldlab's own extension pages may talk to the service worker.
  const trusted =
    sender.id === chrome.runtime.id &&
    typeof sender.url === 'string' &&
    sender.url.startsWith(chrome.runtime.getURL(''));
  if (!trusted) return false;
  const req = parseRequest(message);
  if (!req) {
    sendResponse({ ok: false, error: { code: 'invalid-request', message: 'Invalid request.' } });
    return false;
  }
  (handle as (r: Request) => Promise<unknown>)(req).then(
    (data) => sendResponse({ ok: true, data }),
    (e: unknown) => {
      console.error('[foldlab] request failed', req.type, e);
      sendResponse({ ok: false, error: toErrorPayload(e) });
    },
  );
  return true; // async response
});

// ---- lifecycle --------------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((e) => console.error('[foldlab] sidePanel behavior', e));
});
chrome.runtime.onStartup.addListener(() => {
  manager.hydrate().catch((e) => console.error('[foldlab] hydrate', e));
});

chrome.debugger.onDetach.addListener((source, reason) => {
  if (typeof source.tabId === 'number')
    manager.handleDetached(source.tabId, reason).catch((e) => console.error('[foldlab] detach', e));
});
chrome.tabs.onRemoved.addListener((tabId) => {
  manager.handleTabRemoved(tabId).catch((e) => console.error('[foldlab] tab removed', e));
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  // A new document load started under the current UA override: it no longer needs a reload for the UA.
  if (changeInfo.status === 'loading') {
    manager
      .hydrate()
      .then(() => manager.markPageLoaded(tabId))
      .catch((e) => console.error('[foldlab] page load', e));
  }
  if (!changeInfo.url) return;
  const url = changeInfo.url;
  manager
    .hydrate()
    .then(async () => {
      if (!manager.get(tabId)) return;
      if (isRestrictedUrl(url)) {
        await manager.stop(tabId); // the debugger cannot follow a tab into a protected page
      } else {
        await manager.handleTabUpdated(tabId, url);
      }
    })
    .catch((e) => console.error('[foldlab] tab updated', e));
});

// ---- toolbar badge ----------------------------------------------------------------------------

let badged = new Set<number>();
manager.onChange(() => {
  const now = new Set(manager.list().map((s) => s.tabId));
  for (const id of badged) {
    if (!now.has(id)) chrome.action.setBadgeText({ tabId: id, text: '' }).catch(() => undefined);
  }
  for (const id of now) {
    chrome.action.setBadgeText({ tabId: id, text: 'ON' }).catch(() => undefined);
    chrome.action.setBadgeBackgroundColor({ tabId: id, color: '#2563eb' }).catch(() => undefined);
  }
  badged = now;
});

// ---- keyboard shortcuts -----------------------------------------------------------------------

chrome.commands.onCommand.addListener((command) => {
  runCommand(command).catch((e) => console.error('[foldlab] command failed', command, e));
});

async function runCommand(command: string): Promise<void> {
  await manager.hydrate();
  const tab = await browser.activeTab();
  if (!tab) return;
  const rec = manager.get(tab.id);
  if (command === 'toggle-simulation') {
    if (rec) {
      await manager.stop(tab.id);
      return;
    }
    const prefs = await loadPreferences();
    const custom = prefs.customDevices.find((d) => d.id === prefs.lastDeviceId);
    const profile =
      custom ?? getBuiltInDevice(prefs.lastDeviceId) ?? getBuiltInDevice('samsung-galaxy-z-fold5');
    if (!profile) return;
    const base = defaultConfig(profile);
    await manager.start(
      tab.id,
      { ...base, touch: prefs.touch, userAgentMode: prefs.userAgentMode, zoom: prefs.zoom },
      custom,
    );
    return;
  }
  if (!rec) return;
  const profile = manager.profileOf(rec);
  if (command === 'cycle-fold') {
    const states = supportedFoldStates(profile);
    const i = states.indexOf(rec.resolved?.fold ?? rec.config.fold);
    const next = states[(i + 1) % states.length];
    if (next) await manager.update(tab.id, foldPatch(profile, rec.config, next));
  } else if (command === 'rotate') {
    await manager.update(tab.id, rotationPatch(rec.config, rec.resolved));
  }
}

manager.hydrate().catch((e) => console.error('[foldlab] hydrate', e));
