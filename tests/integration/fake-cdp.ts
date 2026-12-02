import type { CdpTransport } from '@/emulation/transport';
import type { TabInfo, TabsPort } from '@/emulation/manager';

export interface SentCommand {
  tabId: number;
  method: string;
  params?: Record<string, unknown>;
}

/** Simulated chrome.debugger: records every command and enforces attach rules like Chrome does. */
export class FakeCdp implements CdpTransport {
  attached = new Set<number>();
  sent: SentCommand[] = [];
  attachCalls = 0;
  /** methods that reject, optionally only when params contain a key */
  failures = new Map<string, { message: string; whenParamKey?: string }>();
  foreignDebugger = new Set<number>();
  pageUserAgent =
    'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
  pageSize = { width: 1280, height: 720 };
  delayMs = 0;

  async attach(tabId: number) {
    this.attachCalls++;
    if (this.foreignDebugger.has(tabId))
      throw new Error(`Another debugger is already attached to the tab with id: ${tabId}.`);
    if (this.attached.has(tabId))
      throw new Error(`Another debugger is already attached to the tab with id: ${tabId}.`);
    this.attached.add(tabId);
  }
  async detach(tabId: number) {
    if (!this.attached.has(tabId)) throw new Error(`Debugger is not attached to the tab with id: ${tabId}.`);
    this.attached.delete(tabId);
  }
  async send<T = unknown>(tabId: number, method: string, params?: Record<string, unknown>): Promise<T> {
    if (!this.attached.has(tabId)) throw new Error(`Debugger is not attached to the tab with id: ${tabId}.`);
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const f = this.failures.get(method);
    this.sent.push({ tabId, method, ...(params ? { params } : {}) });
    if (f && (!f.whenParamKey || (params && f.whenParamKey in params))) throw new Error(f.message);
    if (method === 'Runtime.evaluate') {
      const expr = String(params?.expression ?? '');
      if (expr.includes('navigator.userAgent'))
        return { result: { value: { userAgent: this.pageUserAgent, ...this.pageSize } } } as T;
      return { result: { value: 0 } } as T;
    }
    if (method === 'Page.captureScreenshot') return { data: 'iVBORw0KGgo=' } as T;
    return {} as T;
  }
  async isAttached(tabId: number) {
    return this.attached.has(tabId);
  }
  methods(tabId?: number) {
    return this.sent.filter((s) => tabId === undefined || s.tabId === tabId).map((s) => s.method);
  }
  last(method: string, tabId?: number) {
    return [...this.sent]
      .reverse()
      .find((s) => s.method === method && (tabId === undefined || s.tabId === tabId));
  }
}

export class FakeTabs implements TabsPort {
  tabs = new Map<number, TabInfo>();
  add(id: number, url = 'https://example.com/') {
    this.tabs.set(id, { id, windowId: 1, url, title: `tab ${id}` });
  }
  async get(id: number) {
    return this.tabs.get(id) ?? null;
  }
}
