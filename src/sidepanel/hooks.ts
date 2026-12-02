import { useCallback, useEffect, useRef, useState } from 'react';
import type { SessionRecord } from '@/emulation/types';
import {
  DEFAULT_PREFS,
  PREFS_KEY,
  loadPreferences,
  sanitizePreferences,
  savePreferences,
  type Preferences,
} from '@/storage/preferences';
import { SESSIONS_KEY, type TargetInfo } from '@/types/messages';
import { isRestrictedUrl } from '@/utils/url';
import type { PanelGeometry } from '@/emulation/geometry';
import { call } from './api';

/** Optional `?tabId=` override: lets the panel be opened as a normal tab for automated tests. */
const overrideTabId = (): number | null => {
  const v = new URLSearchParams(location.search).get('tabId');
  const n = v ? Number(v) : NaN;
  return Number.isInteger(n) ? n : null;
};

export function useTarget(): { target: TargetInfo | null; loading: boolean } {
  const [target, setTarget] = useState<TargetInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const my = ++seq.current;
    try {
      const override = overrideTabId();
      let next: TargetInfo | null;
      if (override !== null) {
        const t = await chrome.tabs.get(override).catch(() => undefined);
        next =
          t && typeof t.id === 'number'
            ? {
                tabId: t.id,
                windowId: t.windowId,
                url: t.url ?? '',
                title: t.title ?? '',
                restricted: isRestrictedUrl(t.url),
              }
            : null;
      } else {
        next = await call({ type: 'getTarget' });
      }
      if (my === seq.current) setTarget(next);
    } catch (e) {
      console.error('[foldlab] target refresh failed', e);
      if (my === seq.current) setTarget(null);
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(refresh); // async load; state is set after the first await
    const onActivated = () => refresh();
    const onUpdated = (_id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (info.url || info.title || info.status === 'complete') refresh();
    };
    const onRemoved = () => refresh();
    const onFocus = () => refresh();
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    chrome.windows.onFocusChanged.addListener(onFocus);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      chrome.windows.onFocusChanged.removeListener(onFocus);
    };
  }, [refresh]);

  return { target, loading };
}

/** Live session record for a tab, driven by chrome.storage.session (the background's source of truth). */
export function useSession(tabId: number | null): SessionRecord | null {
  const [rec, setRec] = useState<SessionRecord | null>(null);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => !cancelled && setRec(null)); // never show the previous tab's session
    const pick = (all: unknown): SessionRecord | null =>
      tabId !== null && Array.isArray(all)
        ? ((all as SessionRecord[]).find((r) => r.tabId === tabId) ?? null)
        : null;
    if (tabId === null) {
      queueMicrotask(() => !cancelled && setRec(null));
    } else {
      call({ type: 'getSession', tabId })
        .then((r) => !cancelled && setRec(r))
        .catch((e) => console.error('[foldlab] getSession failed', e));
    }
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes[SESSIONS_KEY]) setRec(pick(changes[SESSIONS_KEY].newValue));
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, [tabId]);

  return rec;
}

export function usePrefs(): {
  prefs: Preferences;
  loaded: boolean;
  update: (fn: (p: Preferences) => Preferences) => void;
} {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFS);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef(prefs);

  useEffect(() => {
    let cancelled = false;
    loadPreferences()
      .then((p) => {
        if (cancelled) return;
        latest.current = p;
        setPrefs(p);
        setLoaded(true);
      })
      .catch((e) => {
        console.error('[foldlab] could not load preferences', e);
        setLoaded(true);
      });
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[PREFS_KEY]) {
        const p = sanitizePreferences(changes[PREFS_KEY].newValue);
        latest.current = p;
        setPrefs(p);
      }
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, []);

  const update = useCallback((fn: (p: Preferences) => Preferences) => {
    const next = sanitizePreferences(fn(latest.current));
    latest.current = next;
    setPrefs(next);
    savePreferences(next).catch((e) => console.error('[foldlab] could not save preferences', e));
  }, []);

  return { prefs, loaded, update };
}

/**
 * The side panel's own geometry (never emulated) plus the window size. The background derives the real tab area from
 * it (see emulation/geometry.ts). Re-measured on window/panel resize, debounced; returns a stable object when unchanged.
 */
export function usePanelGeometry(): PanelGeometry | null {
  const [g, setG] = useState<PanelGeometry | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const measure = async () => {
      try {
        const w = await chrome.windows.getCurrent();
        if (!alive) return;
        const next: PanelGeometry = {
          panelWidth: window.innerWidth,
          panelHeight: window.innerHeight,
          windowWidth: w.width ?? 0,
          windowHeight: w.height ?? 0,
        };
        setG((prev) =>
          prev &&
          prev.panelWidth === next.panelWidth &&
          prev.panelHeight === next.panelHeight &&
          prev.windowWidth === next.windowWidth &&
          prev.windowHeight === next.windowHeight
            ? prev
            : next,
        );
      } catch (e) {
        console.error('[foldlab] geometry measure failed', e);
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(measure, 120);
    };
    queueMicrotask(measure);
    window.addEventListener('resize', schedule);
    chrome.windows.onBoundsChanged.addListener(schedule);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener('resize', schedule);
      chrome.windows.onBoundsChanged.removeListener(schedule);
    };
  }, []);
  return g;
}
