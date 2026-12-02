export type FoldlabErrorCode =
  | 'invalid-url'
  | 'restricted-page'
  | 'no-tab'
  | 'attach-failed'
  | 'debugger-conflict'
  | 'not-attached'
  | 'target-closed'
  | 'unsupported'
  | 'no-session'
  | 'invalid-request'
  | 'busy'
  | 'timeout'
  | 'unknown';

export class FoldlabError extends Error {
  constructor(
    public readonly code: FoldlabErrorCode,
    message: string,
    public readonly detail?: string,
  ) {
    super(message);
    this.name = 'FoldlabError';
  }
}

const raw = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e);

/** Maps raw chrome.debugger / CDP errors to errors with actionable user-facing messages. */
export function normalizeError(e: unknown): FoldlabError {
  if (e instanceof FoldlabError) return e;
  const m = raw(e);
  if (/Another debugger is already attached/i.test(m)) {
    return new FoldlabError(
      'debugger-conflict',
      'Another debugger is already attached to this tab. Close DevTools or other debugging extensions for this tab, then try again.',
      m,
    );
  }
  if (
    /Cannot access a chrome:\/\/|Cannot attach to this target|Cannot access (contents|a chrome)|extensions gallery|Cannot access.*url/i.test(
      m,
    )
  ) {
    return new FoldlabError(
      'restricted-page',
      'Chrome does not allow debugging this page (browser-internal or protected page).',
      m,
    );
  }
  if (/not attached|Debugger is not attached/i.test(m)) {
    return new FoldlabError(
      'not-attached',
      'The debugger is no longer attached to this tab. Restart the simulation.',
      m,
    );
  }
  if (
    /No tab with given id|Tab not found|No target with given id|Target closed|Inspected target navigated or closed/i.test(
      m,
    )
  ) {
    return new FoldlabError('target-closed', 'The tab was closed or is no longer available.', m);
  }
  if (/wasn't found|not found|Invalid parameters|not supported/i.test(m)) {
    return new FoldlabError(
      'unsupported',
      'This Chrome version does not support the requested emulation command.',
      m,
    );
  }
  return new FoldlabError('unknown', `Unexpected error: ${m}`, m);
}

export const errorMessage = (e: unknown): string => normalizeError(e).message;
