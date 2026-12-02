// Real-world compatibility run against the BUILT extension (dist/). Results are written to docs/compat-results.json.
// Separate from automated tests: public sites change and need network access. No CAPTCHA/auth/geo/anti-bot bypassing.
import { chromium } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startFixtureServer } from '../fixtures/server.mjs';

const dist = path.resolve('dist');
const fx = await startFixtureServer();
const PUBLIC = [
  ['YouTube', 'https://www.youtube.com'],
  ['adidas', 'https://www.adidas.com'],
  ['Google', 'https://www.google.com'],
  ['Wikipedia', 'https://www.wikipedia.org'],
  ['GitHub', 'https://www.github.com'],
  ['Webflow (public marketing site, built with Webflow)', 'https://webflow.com'],
  ['Webflow staging candidate: client-first.webflow.io', 'https://client-first.webflow.io'],
  [
    'Webflow staging: brandemic2027.webflow.io (Freakins portfolio page)',
    'https://brandemic2027.webflow.io/portfolio/freakins',
  ],
];
const LOCAL = [
  ['Local test site', `${fx.origin}/basic.html`, {}],
  [
    'Local site that forbids framing (X-Frame-Options: DENY + CSP frame-ancestors none)',
    `${fx.origin}/noframe.html`,
    {},
  ],
  ['Local password-protected site (HTTP Basic auth)', `${fx.origin}/protected.html`, { creds: true }],
  ['Local Webflow-like fixture', `${fx.origin}/webflow.html`, {}],
];

async function launch(creds) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'fl-compat-')), {
    channel: 'chromium',
    headless: true,
    viewport: null,
    ...(creds ? { httpCredentials: { username: 'foldlab', password: 'secret' } } : {}),
    args: [
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  return { ctx, sw, extId: new URL(sw.url()).host };
}

const results = [];
mkdirSync('docs/screenshots/sites', { recursive: true });
const slug = (n) =>
  n
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
const savePng = (name, base64) => {
  const png = `docs/screenshots/sites/${name}.png`;
  writeFileSync(png, Buffer.from(base64, 'base64'));
  try {
    // macOS only: keep the repository small by storing JPEG
    execSync(`sips -s format jpeg -s formatOptions 70 "${png}" --out "${png.replace(/\.png$/, '.jpg')}"`, {
      stdio: 'ignore',
    });
    unlinkSync(png);
  } catch {
    /* sips unavailable: keep the PNG */
  }
};
/** Extra device sweep for the primary customer site: narrow flip, dual-screen, tri-fold, wide fold + landscape. */
async function deviceSweep(page, send, tabId, name) {
  const out = [];
  const steps = [
    [
      'flip8-portrait',
      {
        profileId: 'samsung-galaxy-z-flip8',
        fold: 'unfolded',
        orientation: 'portrait',
        customViewport: null,
        customDpr: null,
      },
    ],
    ['flip8-half-folded', { fold: 'half-folded' }],
    ['duo-spanned', { profileId: 'microsoft-surface-duo', fold: 'unfolded', orientation: 'landscape' }],
    ['fold8-unfolded', { profileId: 'samsung-galaxy-z-fold8', fold: 'unfolded', orientation: 'portrait' }],
    ['fold8-landscape', { orientation: 'landscape' }],
    ['trifold', { profileId: 'samsung-galaxy-z-trifold', fold: 'unfolded', orientation: 'landscape' }],
  ];
  for (const [label, patch] of steps) {
    const u = await send({ type: 'update', tabId, patch });
    await page.bringToFront();
    await page.waitForTimeout(900);
    const m = await page.evaluate(() => ({
      cw: document.documentElement.clientWidth,
      h: innerHeight,
      dpr: devicePixelRatio,
      hseg: matchMedia('(horizontal-viewport-segments: 2)').matches,
      vseg: matchMedia('(vertical-viewport-segments: 2)').matches,
      posture: matchMedia('(device-posture: folded)').matches,
      hscroll: document.documentElement.scrollWidth > innerWidth + 1,
    }));
    const shot = await send({ type: 'screenshot', tabId, mode: 'current' });
    if (shot.ok) savePng(`${name}-${label}`, shot.data[0].png);
    out.push({
      label,
      ok: u.ok,
      viewport: u.ok ? `${u.data.resolved.width}x${u.data.resolved.height}@${u.data.resolved.dpr}` : u.error,
      scale: u.ok ? u.data.scale : null,
      page: m,
      shot: shot.ok ? `${shot.data[0].width}x${shot.data[0].height}` : shot.error?.message,
    });
    console.log('  sweep', label, JSON.stringify(out.at(-1)));
  }
  return out;
}
/** Evaluate in a page that may still be redirecting client-side (locale/geo redirects): retry after the navigation. */
async function stableEval(page, fn) {
  for (let i = 0; i < 4; i++) {
    try {
      return await page.evaluate(fn);
    } catch (e) {
      if (!/context was destroyed|navigation/i.test(String(e.message))) throw e;
      await page.waitForLoadState('domcontentloaded').catch(() => undefined);
      await page.waitForTimeout(1000);
    }
  }
  throw new Error('page kept navigating');
}
async function trySite(name, url, opts = {}) {
  const row = { site: name, url, status: 'FAIL', details: {} };
  const { ctx, sw, extId } = await launch(opts.creds);
  try {
    const page = await ctx.newPage();
    let nav;
    try {
      nav = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (e) {
      row.status = 'NOT TESTED';
      row.details.limitation = `Could not load the page from this environment: ${String(e.message).split('\n')[0]}`;
      return row;
    }
    row.details.httpStatus = nav?.status();
    row.details.finalUrl = page.url();
    row.details.title = (await page.title()).slice(0, 80);
    const tabId = await sw.evaluate(
      async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id,
      page.url(),
    );
    const panel = await ctx.newPage();
    await panel.goto(`chrome-extension://${extId}/sidepanel.html?tabId=${tabId}`);
    const send = (m) => panel.evaluate((x) => chrome.runtime.sendMessage(x), m);
    const baseline = await page.evaluate(() => ({
      w: innerWidth,
      ua: navigator.userAgent,
      touch: navigator.maxTouchPoints,
    }));
    const cfg = {
      profileId: 'samsung-galaxy-z-fold5',
      fold: 'half-folded',
      orientation: 'portrait',
      touch: true,
      userAgentMode: 'mobile',
      zoom: 'fit',
    };
    const started = await send({ type: 'start', tabId, config: cfg });
    if (!started.ok) {
      row.details.startError = started.error;
      return row;
    }
    await page.bringToFront();
    // Recommended workflow: reload once so the page is served the mobile user agent (the panel tells users the same).
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => undefined);
    await page.waitForTimeout(1200);
    const live = await stableEval(page, () => ({
      w: document.documentElement.clientWidth,
      innerW: innerWidth,
      h: innerHeight,
      top: window === window.top,
      posture: matchMedia('(device-posture: folded)').matches,
      seg: matchMedia('(horizontal-viewport-segments: 2)').matches,
      touch: navigator.maxTouchPoints,
      mobileUA: /Mobile/.test(navigator.userAgent),
      iframes: document.querySelectorAll('iframe').length,
    }));
    row.details.live = live;
    const folded = await send({ type: 'update', tabId, patch: { fold: 'folded' } });
    await page.waitForTimeout(500);
    const foldedW = await stableEval(page, () => document.documentElement.clientWidth);
    const shot = await send({ type: 'screenshot', tabId, mode: 'current' });
    const audit = await send({
      type: 'audit',
      tabId,
      options: { viewport: { width: 0, height: 0 }, hinge: null, webflow: true, maxIssues: 60 },
    });
    if (shot.ok) savePng(slug(name), shot.data[0].png);
    // 0.3.0 capture modes on real sites: full page (scroll + lazy-load pass) and both folded/unfolded
    const full = await send({ type: 'screenshot', tabId, mode: 'full-page' });
    const both = await send({ type: 'screenshot', tabId, mode: 'both' });
    row.details.fullPage = full.ok
      ? `${full.data[0].width}x${full.data[0].height}px${full.data[0].truncated ? ' (truncated at the capture limit)' : ''}`
      : `ERROR ${full.error?.message}`;
    row.details.both = both.ok
      ? both.data.map((d) => `${d.fold}:${d.width}x${d.height}`).join(', ')
      : `ERROR ${both.error?.message}`;
    if (/brandemic/.test(url)) row.details.sweep = await deviceSweep(page, send, tabId, slug(name));
    row.details.screenshot = shot.ok
      ? `${shot.data[0].width}x${shot.data[0].height}px`
      : `ERROR ${shot.error?.message}`;
    row.details.audit = audit.ok
      ? {
          findings: audit.data.summary.total,
          errors: audit.data.summary.error,
          webflowDetected: audit.data.webflow?.detected ?? false,
        }
      : { error: audit.error?.message };
    const stop = await send({ type: 'stop', tabId });
    await page.waitForTimeout(500);
    const after = await stableEval(page, () => ({
      w: innerWidth,
      ua: navigator.userAgent,
      touch: navigator.maxTouchPoints,
    }));
    const restored = after.ua === baseline.ua && after.touch === baseline.touch && after.w >= baseline.w - 20;
    row.details.restored = restored;
    const ok =
      live.w === 690 &&
      live.top &&
      live.seg &&
      live.posture &&
      live.touch === 5 &&
      live.mobileUA &&
      folded.ok &&
      foldedW === 344 &&
      shot.ok &&
      audit.ok &&
      stop.ok &&
      restored;
    row.status = ok ? 'PASS' : 'FAIL';
    if (ok && row.details.httpStatus >= 400) {
      row.status = 'LIMITED';
      row.details.limitation = `Emulation mechanics worked, but the site answered HTTP ${row.details.httpStatus} (bot/geo protection or missing page). The real page content could not be evaluated; no protection was bypassed.`;
    }
    row.details.checks = {
      viewport690: live.w === 690,
      topLevelDocument: live.top,
      segments2: live.seg,
      posture: live.posture,
      touch5: live.touch === 5,
      mobileUA: live.mobileUA,
      foldedW344: foldedW === 344,
    };
    return row;
  } catch (e) {
    row.details.exception = String(e.message).split('\n')[0];
    return row;
  } finally {
    await ctx.close();
  }
}

for (const [n, u] of PUBLIC) {
  const r = await trySite(n, u);
  results.push(r);
  console.log(
    r.status.padEnd(10),
    n,
    JSON.stringify(
      r.details.limitation ?? r.details.checks ?? r.details.exception ?? r.details.startError ?? '',
    ),
  );
}
for (const [n, u, o] of LOCAL) {
  const r = await trySite(n, u, o);
  results.push(r);
  console.log(
    r.status.padEnd(10),
    n,
    JSON.stringify(r.details.checks ?? r.details.exception ?? r.details.startError ?? ''),
  );
}
await fx.close();
writeFileSync(
  'docs/compat-results.json',
  JSON.stringify(
    {
      ranAt: new Date().toISOString(),
      browser: 'Playwright Chromium (chromium-1255, headless, Chrome for Testing build)',
      device: 'Samsung Galaxy Z Fold5, half-folded then folded',
      results,
    },
    null,
    2,
  ),
);
