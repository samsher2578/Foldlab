/** Minimal CDP transport abstraction so the engine can be tested against a simulated debugger. */
export interface CdpTransport {
  attach(tabId: number): Promise<void>;
  detach(tabId: number): Promise<void>;
  send<T = unknown>(tabId: number, method: string, params?: Record<string, unknown>): Promise<T>;
  /**
   * True if THIS extension currently holds a debugger session for the tab. (chrome.debugger.getTargets().attached
   * is true when ANY client such as DevTools is attached, so it cannot be used for this.)
   */
  isAttached(tabId: number): Promise<boolean>;
}

export const CDP_VERSION = '1.3';

/** Real implementation backed by chrome.debugger. */
export class ChromeDebuggerTransport implements CdpTransport {
  attach(tabId: number): Promise<void> {
    return chrome.debugger.attach({ tabId }, CDP_VERSION);
  }
  detach(tabId: number): Promise<void> {
    return chrome.debugger.detach({ tabId });
  }
  send<T = unknown>(tabId: number, method: string, params?: Record<string, unknown>): Promise<T> {
    return chrome.debugger.sendCommand({ tabId }, method, params) as Promise<T>;
  }
  async isAttached(tabId: number): Promise<boolean> {
    try {
      await chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', { expression: '0' });
      return true;
    } catch {
      return false; // "Debugger is not attached to the tab" (or the tab is gone)
    }
  }
}
