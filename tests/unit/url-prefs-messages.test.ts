import { describe, expect, it } from 'vitest';
import { parseRequest } from '@/background/validate';
import { normalizeError, FoldlabError } from '@/emulation/errors';
import { DEFAULT_PREFS, pushRecent, sanitizePreferences, toggleFavorite } from '@/storage/preferences';
import { describeRestriction, isRestrictedUrl, normalizeUserUrl } from '@/utils/url';
import { getBuiltInDevice } from '@/devices/profiles';

describe('URL validation', () => {
  it('normalises hosts, defaulting to https and to http for local addresses', () => {
    expect(normalizeUserUrl('example.com')).toEqual({ ok: true, url: 'https://example.com/' });
    expect(normalizeUserUrl('localhost:3000/app')).toEqual({ ok: true, url: 'http://localhost:3000/app' });
    expect(normalizeUserUrl('192.168.1.5:8080')).toEqual({ ok: true, url: 'http://192.168.1.5:8080/' });
    expect(normalizeUserUrl('  https://www.wikipedia.org  ')).toEqual({
      ok: true,
      url: 'https://www.wikipedia.org/',
    });
    expect(normalizeUserUrl('example.com:8443/x')).toMatchObject({ ok: true });
  });
  it('rejects dangerous or invalid input', () => {
    for (const bad of [
      '',
      '   ',
      'javascript:alert(1)',
      'data:text/html,hi',
      'file:///etc/passwd',
      'chrome://settings',
      'not a url',
      'ftp://x.com',
      'http://',
      'foo',
    ]) {
      expect(normalizeUserUrl(bad).ok, bad).toBe(false);
    }
  });
  it('flags restricted pages with an explanation', () => {
    for (const u of [
      'chrome://version',
      'chrome-extension://abc/x.html',
      'about:config',
      'view-source:https://a.com',
      'file:///a',
      'https://chromewebstore.google.com/detail/x',
      '',
      undefined,
    ]) {
      expect(isRestrictedUrl(u as string | undefined), String(u)).toBe(true);
      expect(describeRestriction(u as string | undefined).length).toBeGreaterThan(10);
    }
    for (const u of ['https://example.com/', 'http://localhost:3000', 'about:blank'])
      expect(isRestrictedUrl(u), u).toBe(false);
  });
});

describe('preferences', () => {
  it('sanitises corrupt stored data back to safe defaults', () => {
    expect(sanitizePreferences(null)).toEqual(DEFAULT_PREFS);
    const p = sanitizePreferences({
      theme: 'neon',
      favorites: [1, 2],
      recents: 'x',
      customDevices: [{ custom: true }],
      touch: 'yes',
      maxIssues: 5000,
      userAgentMode: 'bogus',
    });
    expect(p).toEqual(DEFAULT_PREFS);
  });
  it('keeps valid values and drops invalid custom devices', () => {
    const fold = {
      ...structuredClone(getBuiltInDevice('samsung-galaxy-z-fold5')!),
      custom: true,
      id: 'custom-a',
    };
    const bad = { ...structuredClone(fold), id: 'Custom A!' };
    const p = sanitizePreferences({
      theme: 'dark',
      favorites: ['a', 'a', 'b'],
      customDevices: [fold, bad],
      maxIssues: 80,
      touch: false,
    });
    expect(p).toMatchObject({ theme: 'dark', favorites: ['a', 'b'], maxIssues: 80, touch: false });
    expect(p.customDevices.map((d) => d.id)).toEqual(['custom-a']);
  });
  it('favorites toggle and recents are capped, de-duplicated, most-recent first', () => {
    expect(toggleFavorite(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleFavorite(['a', 'b'], 'a')).toEqual(['b']);
    let r: string[] = [];
    for (const id of ['1', '2', '3', '4', '5', '6', '7', '3']) r = pushRecent(r, id);
    expect(r).toEqual(['3', '7', '6', '5', '4', '2']);
  });
});

describe('message validation', () => {
  const config = {
    profileId: 'samsung-galaxy-z-fold5',
    fold: 'unfolded',
    orientation: 'portrait',
    touch: true,
    userAgentMode: 'mobile',
    zoom: 'fit',
  };
  it('accepts well-formed requests', () => {
    expect(parseRequest({ type: 'getTarget' })).toEqual({ type: 'getTarget' });
    expect(parseRequest({ type: 'start', tabId: 3, config })).toMatchObject({ type: 'start', tabId: 3 });
    expect(
      parseRequest({ type: 'update', tabId: 3, patch: { fold: 'folded', customViewport: null } }),
    ).toMatchObject({ type: 'update' });
    expect(
      parseRequest({ type: 'highlight', tabId: 1, items: [{ id: 0, severity: 'error' }] }),
    ).toMatchObject({ type: 'highlight' });
    expect(
      parseRequest({ type: 'audit', tabId: 1, options: { webflow: true, maxIssues: 5000 } }),
    ).toMatchObject({ options: { maxIssues: 200 } });
  });
  it('rejects malformed, unknown and hostile requests', () => {
    const bad: unknown[] = [
      null,
      'x',
      1,
      [],
      {},
      { type: 'nope' },
      { type: 'stop' },
      { type: 'stop', tabId: -1 },
      { type: 'stop', tabId: 1.5 },
      { type: 'stop', tabId: '1' },
      { type: 'start', tabId: 1, config: { ...config, fold: 'sideways' } },
      { type: 'start', tabId: 1, config: { ...config, customViewport: { width: 10, height: 10 } } },
      { type: 'start', tabId: 1, config: { ...config, customDpr: 99 } },
      { type: 'update', tabId: 1, patch: { __proto__: null, evil: 1 } },
      { type: 'update', tabId: 1, patch: { fold: 'bad' } },
      { type: 'update', tabId: 1, patch: { customViewport: { width: 1e9, height: 1 } } },
      { type: 'navigate', tabId: 1, url: 5 },
      { type: 'navigate', tabId: 1, url: 'x'.repeat(5000) },
      { type: 'screenshot', tabId: 1, mode: 'full' },
      { type: 'highlight', tabId: 1, items: [{ id: 'a', severity: 'error' }] },
      { type: 'start', tabId: 1, config, customProfile: { custom: false } },
    ];
    for (const b of bad) expect(parseRequest(b), JSON.stringify(b)).toBeNull();
  });
});

describe('error normalisation', () => {
  it('maps raw chrome.debugger errors to actionable messages', () => {
    expect(
      normalizeError(new Error('Another debugger is already attached to the tab with id: 5.')).code,
    ).toBe('debugger-conflict');
    expect(normalizeError(new Error('Cannot access a chrome:// URL')).code).toBe('restricted-page');
    expect(normalizeError(new Error('Debugger is not attached to the tab with id: 1.')).code).toBe(
      'not-attached',
    );
    expect(normalizeError(new Error('No tab with given id 7.')).code).toBe('target-closed');
    expect(normalizeError(new Error("'Emulation.setDevicePostureOverride' wasn't found")).code).toBe(
      'unsupported',
    );
    expect(normalizeError(new Error('boom')).code).toBe('unknown');
    const e = new FoldlabError('invalid-url', 'x');
    expect(normalizeError(e)).toBe(e);
  });
});

describe('preferences migration to 0.3.0', () => {
  it('ignores the unchosen autoFitWindow default saved by 0.1/0.2 and honours an explicit 0.3 choice', () => {
    expect(sanitizePreferences({ version: 1, autoFitWindow: true }).autoFitWindow).toBe(false);
    expect(sanitizePreferences({ autoFitWindow: true }).autoFitWindow).toBe(false);
    expect(sanitizePreferences({ version: 2, autoFitWindow: true }).autoFitWindow).toBe(true);
    expect(DEFAULT_PREFS.autoFitWindow).toBe(false);
  });
  it('keeps old favorites/custom settings and defaults the new fields', () => {
    const p = sanitizePreferences({ version: 1, favorites: ['a'], theme: 'dark', zoom: 0.75 });
    expect(p).toMatchObject({
      version: 2,
      favorites: ['a'],
      theme: 'dark',
      zoom: 0.75,
      onboardingSeen: false,
    });
    expect(p.screenshot.resolution).toBe('1x');
    expect(p.captureMode).toBe('current');
  });
});
