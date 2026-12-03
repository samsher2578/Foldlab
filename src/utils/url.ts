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
    return 'Chrome does not allow extensions to debug browser-internal pages. Open a website in this tab or switch to one.';
  }
  if (/^file:/i.test(url))
    return 'Local files (file://) are not supported. Serve the file over http://localhost instead.';
  if (/chromewebstore\.google\.com|chrome\.google\.com\/webstore/.test(url)) {
    return 'The Chrome Web Store is protected by Chrome and cannot be debugged by extensions.';
  }
  return 'This page type cannot be simulated. Open an http(s) page instead.';
}

export const hostnameOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
