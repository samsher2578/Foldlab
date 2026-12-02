// Generates Chrome Web Store screenshots (1280x800) and promo tiles from REAL extension output:
// the side panel is screenshotted from the built extension, and the device views are Foldlab's own native captures
// of the local fixtures. Nothing is a mock-up. Output: docs/store/*.png. Run: npm run build && node tests/visual/store-shots.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startFixtureServer } from '../fixtures/server.mjs';

const dist = path.resolve('dist');
const out = path.resolve('docs/store');
mkdirSync(out, { recursive: true });
const fx = await startFixtureServer();
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'fl-store-')), {
  channel: 'chromium',
  headless: true,
  viewport: null,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--remote-debugging-port=0'],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;
// Scenes are composed in a plain (non-extension) browser so no extension emulation or window quirks leak in.
const plain = await chromium.launch({ channel: 'chromium' });
const b64 = (buf) => `data:image/png;base64,${buf.toString('base64')}`;

async function session(url, deviceQuery, deviceId) {
  const page = await ctx.newPage();
  await page.goto(url);
  const tabId = await sw.evaluate(
    async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id,
    page.url(),
  );
  const panel = await ctx.newPage();
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tabId=${tabId}`);
  await panel.setViewportSize({ width: 400, height: 760 });
  await panel.waitForSelector('[data-testid="status"]');
  await panel
    .getByTestId('onboarding-dismiss')
    .click()
    .catch(() => undefined);
  await panel.getByTestId('device-trigger').click();
  await panel.getByTestId('device-search').fill(deviceQuery);
  await panel.getByTestId(`device-${deviceId}`).first().click();
  await panel.getByTestId('start').click();
  await panel.getByTestId('status').filter({ hasText: 'Simulating' }).waitFor();
  // quiet the panel for the screenshots: dismiss the one-time notes
  for (const id of ['debug-note', 'ua-reload-banner'])
    await panel
      .getByTestId(id)
      .getByRole('button', { name: /close|dismiss|×/i })
      .first()
      .click()
      .catch(() => undefined);
  const send = (m) => panel.evaluate((x) => chrome.runtime.sendMessage(x), m);
  return { page, panel, tabId, send };
}
const scene = async (name, html) => {
  const p = await plain.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await p.setContent(`<!doctype html><meta charset=utf-8><style>
    *{box-sizing:border-box}body{margin:0;width:1280px;height:800px;font-family:system-ui,sans-serif;background:#eef1f6;color:#15181e;overflow:hidden}
    h1{font-size:34px;margin:0 0 6px}p.sub{margin:0;color:#4a5568;font-size:18px}
    .wrap{padding:36px 48px;display:flex;flex-direction:column;gap:20px;height:100%}
    .row{display:flex;gap:28px;align-items:flex-start;flex:1;min-height:0}
    .card{background:#fff;border:1px solid #cdd3de;border-radius:14px;padding:10px;box-shadow:0 6px 24px rgba(20,30,60,.12);display:flex;flex-direction:column;gap:6px}
    .card img{display:block;max-width:100%;max-height:600px;object-fit:contain}
    .cap{font-size:14px;color:#4a5568;text-align:center}
  </style>${html}`);
  await p.screenshot({ path: path.join(out, name), type: 'png' });
  await p.close();
};

// 1. fold states side by side
{
  const { panel, send, tabId } = await session(`${fx.origin}/long.html`, 'fold5', 'samsung-galaxy-z-fold5');
  const shots = (await send({ type: 'screenshot', tabId, mode: 'both' })).data;
  const panelPng = await panel.screenshot();
  const [open, closed] = shots;
  await scene(
    'store-1-fold-states.png',
    `<div class=wrap><div><h1>See your site on foldable screens</h1><p class=sub>Real Chrome tab, real top-level page: unfolded, half-folded and folded.</p></div>
    <div class=row><div class=card><img style="height:560px" src="${b64(panelPng)}"><div class=cap>Foldlab side panel</div></div>
    <div class=card><img style="height:540px" src="${b64(Buffer.from(open.png, 'base64'))}"><div class=cap>Unfolded · ${open.cssWidth}×${open.cssHeight} CSS px (simulated)</div></div>
    <div class=card><img style="height:540px" src="${b64(Buffer.from(closed.png, 'base64'))}"><div class=cap>Folded · ${closed.cssWidth}×${closed.cssHeight} CSS px (simulated)</div></div></div></div>`,
  );
  await send({ type: 'stop', tabId });
}
// 2. layout audit
{
  const { panel, send, tabId } = await session(`${fx.origin}/audit.html`, 'duo', 'microsoft-surface-duo');
  await panel.locator('details.section > summary', { hasText: 'Layout audit' }).click();
  await panel.getByTestId('audit-run').click();
  await panel.getByTestId('audit-summary').waitFor();
  await panel.setViewportSize({ width: 400, height: 1100 });
  const panelPng = await panel.screenshot();
  const shot = (await send({ type: 'screenshot', tabId, mode: 'current' })).data[0];
  await scene(
    'store-2-layout-audit.png',
    `<div class=wrap><div><h1>Find layout problems at the hinge</h1><p class=sub>Measured findings with selectors you can copy, and a highlight overlay in the page.</p></div>
    <div class=row><div class=card><img style="height:600px;width:auto" src="${b64(panelPng)}"><div class=cap>Layout audit</div></div>
    <div class=card><img style="max-width:760px" src="${b64(Buffer.from(shot.png, 'base64'))}"><div class=cap>Dual-screen spanned · ${shot.cssWidth}×${shot.cssHeight} CSS px (simulated)</div></div></div></div>`,
  );
  await send({ type: 'stop', tabId });
}
// 3. screenshot export + gallery
{
  const { panel, tabId } = await session(`${fx.origin}/long.html`, 'fold5', 'samsung-galaxy-z-fold5');
  await panel.locator('details.section > summary', { hasText: 'Screenshots' }).click();
  await panel.getByTestId('shot-mode').selectOption('both');
  await panel.getByTestId('shot-resolution').selectOption('2x');
  await panel.getByTestId('shot-capture').click();
  await panel.getByTestId('shot-item').nth(1).waitFor();
  await panel.getByRole('button', { name: 'Set as baseline' }).first().click();
  await panel.getByRole('button', { name: 'Set as comparison' }).nth(1).click();
  await panel.setViewportSize({ width: 400, height: 1400 });
  const box = await panel.getByTestId('section-shots').boundingBox();
  const topPng = await panel.screenshot({ clip: { x: 0, y: box.y, width: 400, height: 560 } });
  const comparePng = await panel.getByTestId('compare-panel').screenshot();
  await scene(
    'store-3-screenshots.png',
    `<div class=wrap><div><h1>Export exactly the size you need</h1><p class=sub>1×, 2×, native or custom size; PNG, JPEG or WebP; folded and unfolded in one click; compare before and after.</p></div>
    <div class=row><div class=card><img src="${b64(topPng)}"><div class=cap>Export size, format and gallery</div></div>
    <div class=card><img src="${b64(comparePng)}"><div class=cap>Side-by-side comparison</div></div></div></div>`,
  );
  await panel.evaluate((x) => chrome.runtime.sendMessage(x), { type: 'stop', tabId });
}
await ctx.close();
await plain.close();
await fx.close();
console.log('wrote', out);
