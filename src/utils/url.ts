export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string };

const LOCAL_HOST =
  /^(localhost|\[::1\]|127(\.\d{1,3}){3}|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2})(:\d+)?([/?#].*)?$/i;

/** Normalises user-typed text into an http(s) URL. Rejects anything else (javascript:, data:, file:, ...). */
export function normalizeUserUrl(input: string): UrlCheck {
  const text = input.trim();
  if (!text) return { ok: false, reason: 'Enter a URL.' };
  if (/\s/.test(text)) return { ok: false, reason: 'URLs cannot contain spaces.' };

  let candidate = text;
  if (!/^[a-z][a-z0-9+.-]*:(?!\d+([/?#]|$))/i.test(text)) {
    // No scheme (or host:port). Local hosts default to http, everything else to https.
    candidate = (LOCAL_HOST.test(text) ? 'http://' : 'https://') + text;
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, reason: 'This is not a valid URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: `Only http and https pages can be simulated (got ${parsed.protocol}).` };
  }
  if (!parsed.hostname) return { ok: false, reason: 'The URL has no host name.' };
  if (
    !parsed.hostname.includes('.') &&
    !LOCAL_HOST.test(parsed.hostname) &&
    !/^\[.*\]$/.test(parsed.hostname)
  ) {
    return { ok: false, reason: 'Host name looks incomplete (for example, example.com).' };
  }
  return { ok: true, url: parsed.href };
}

/** Pages Chrome never lets extensions debug (or that the extension deliberately refuses). */
export function isRestrictedUrl(url: string | undefined): boolean {
  if (!url) return true;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return true;
  }
  if (u.protocol === 'about:') return u.href !== 'about:blank';
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return true;
  if (u.hostname === 'chromewebstore.google.com') return true;
  if (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore')) return true;
  return false;
}

export function describeRestriction(url: string | undefined): string {
  if (!url) return 'This tab has no address Foldlab can access.';
  if (/^(chrome|edge|brave|devtools|chrome-extension|chrome-search|view-source):/i.test(url)) {
    return 'Chrome does not allow extensions to debug browser-internal pages. Enter a website URL above to navigate this tab.';
  }
  if (/^file:/i.test(url))
    return 'Local files (file://) are not supported. Serve the file over http://localhost instead.';
  if (/chromewebstore\.google\.com|chrome\.google\.com\/webstore/.test(url)) {
    return 'The Chrome Web Store is protected by Chrome and cannot be debugged by extensions.';
  }
  return 'This page type cannot be simulated. Enter an http(s) URL above.';
}

export const hostnameOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
