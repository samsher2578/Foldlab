// Phase 0 proof of concept runner. Loads poc/ in Chromium and exercises raw CDP via chrome.debugger.
import { chromium } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startFixtureServer } from '../fixtures/server.mjs';

const ext = path.resolve('poc');
const results = [];
const rec = (name, pass, detail) => { results.push({ name, pass, detail }); console.log(pass ? 'PASS' : 'FAIL', name, detail ?? ''); };

const fx = await startFixtureServer();
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'fl-poc-')), {
  channel: 'chromium', headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const op = (msg) => sw.evaluate((m) => run(m), msg);
const tabIdFor = (urlPart) => sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => (t.url || '').includes(u))?.id, urlPart);
const cmd = async (tabId, method, params) => { try { return { ok: true, r: await op({ op: 'cmd', tabId, method, params }) }; } catch (e) { return { ok: false, e: String(e.message) }; } };

const page = await ctx.newPage();
await page.goto(fx.origin + '/basic.html');
const tabId = await tabIdFor('/basic.html');
rec('tab found', typeof tabId === 'number', `tabId=${tabId}`);

await op({ op: 'attach', tabId });
rec('attach', true);

// capability probes
const probes = {};
for (const [m, p] of [
  ['Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true }],
  ['Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }],
  ['Emulation.setDevicePostureOverride', { posture: { type: 'folded' } }],
  ['Emulation.setDisplayFeaturesOverride', { features: [{ orientation: 'vertical', offset: 360, maskLength: 0 }] }],
  ['Emulation.clearDisplayFeaturesOverride', {}],
  ['Emulation.clearDevicePostureOverride', {}],
]) probes[m] = (await cmd(tabId, m, p)).ok ? 'supported' : 'ERROR';
console.log('capabilities', probes);

// 1-3: metrics + viewport
await cmd(tabId, 'Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true });
const m1 = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
rec('device metrics applied', m1.w === 412 && m1.h === 915 && m1.dpr === 2.625, JSON.stringify(m1));

// 4: touch
await cmd(tabId, 'Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
const t1 = await page.evaluate(() => ({ pts: navigator.maxTouchPoints, hasTouch: 'ontouchstart' in window, coarse: matchMedia('(pointer: coarse)').matches }));
rec('touch emulation', t1.pts === 5, JSON.stringify(t1));

// 5: foldable: display feature + posture via setDeviceMetricsOverride (unfolded 2-segment, book posture)
const fold = await cmd(tabId, 'Emulation.setDeviceMetricsOverride', {
  width: 673, height: 841, deviceScaleFactor: 2.625, mobile: true,
  displayFeature: { orientation: 'vertical', offset: 336, maskLength: 0 },
  devicePosture: { type: 'folded' },
});
rec('foldable via setDeviceMetricsOverride accepted', fold.ok, fold.e);
const f1 = await page.evaluate(() => ({
  seg: document.getElementById('seg').textContent, posture: document.getElementById('posture').textContent,
  segments: (navigator.windowSegments ? navigator.windowSegments().length : 'n/a'),
  mqPosture: matchMedia('(device-posture: folded)').matches, hv: matchMedia('(horizontal-viewport-segments: 2)').matches,
}));
console.log('foldable observed (metrics path)', f1);
rec('viewport segments media query (metrics path)', f1.hv === true, JSON.stringify(f1));
rec('device-posture media query (metrics path)', f1.mqPosture === true, JSON.stringify(f1));

// dedicated experimental commands
await cmd(tabId, 'Emulation.clearDeviceMetricsOverride', {});
await cmd(tabId, 'Emulation.setDeviceMetricsOverride', { width: 673, height: 841, deviceScaleFactor: 2.625, mobile: true });
const dp = await cmd(tabId, 'Emulation.setDevicePostureOverride', { posture: { type: 'folded' } });
const df = await cmd(tabId, 'Emulation.setDisplayFeaturesOverride', { features: [{ orientation: 'vertical', offset: 336, maskLength: 0 }] });
const f2 = await page.evaluate(() => ({ mqPosture: matchMedia('(device-posture: folded)').matches, hv: matchMedia('(horizontal-viewport-segments: 2)').matches }));
rec('dedicated posture command', dp.ok, dp.e);
rec('dedicated display-features command', df.ok, df.e);
rec('dedicated commands effect observable', f2.mqPosture && f2.hv, JSON.stringify(f2));

// 7: reload + navigation persistence
await page.reload();
const r1 = await page.evaluate(() => ({ w: innerWidth, dpr: devicePixelRatio, pts: navigator.maxTouchPoints, hv: matchMedia('(horizontal-viewport-segments: 2)').matches }));
rec('emulation survives reload', r1.w === 673 && r1.dpr === 2.625 && r1.pts === 5, JSON.stringify(r1));
await page.goto(fx.origin + '/audit.html').catch(() => {});
await page.goto(fx.origin + '/redirect');
const n1 = await page.evaluate(() => ({ w: innerWidth, url: location.href }));
rec('emulation survives navigation + redirect', n1.w === 673 && n1.url.includes('redirected=1'), JSON.stringify(n1));

// 6: restore
await cmd(tabId, 'Emulation.clearDisplayFeaturesOverride', {});
await cmd(tabId, 'Emulation.clearDevicePostureOverride', {});
await cmd(tabId, 'Emulation.setTouchEmulationEnabled', { enabled: false });
await cmd(tabId, 'Emulation.clearDeviceMetricsOverride', {});
await op({ op: 'detach', tabId });
const base = await page.evaluate(() => ({ w: innerWidth, dpr: devicePixelRatio, pts: navigator.maxTouchPoints, hv: matchMedia('(horizontal-viewport-segments: 2)').matches }));
rec('restored after detach', base.w !== 673 && base.pts === 0 && !base.hv, JSON.stringify(base));

// top-level document check (no iframes): noframe page works as top-level doc
await op({ op: 'attach', tabId });
await cmd(tabId, 'Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true });
const resp = await page.goto(fx.origin + '/noframe.html');
const nf = await page.evaluate(() => ({ w: innerWidth, top: window === window.top, title: document.title }));
rec('X-Frame-Options/frame-ancestors page renders top-level', resp.status() === 200 && nf.w === 412 && nf.top, JSON.stringify({ xfo: resp.headers()['x-frame-options'], ...nf }));
await cmd(tabId, 'Emulation.clearDeviceMetricsOverride', {});
await op({ op: 'detach', tabId });

// authenticated (basic auth) local site, session via context credentials
await ctx.close();
const ctx2 = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'fl-poc2-')), {
  channel: 'chromium', headless: true, httpCredentials: { username: 'foldlab', password: 'secret' },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw2] = ctx2.serviceWorkers(); if (!sw2) sw2 = await ctx2.waitForEvent('serviceworker');
const p2 = await ctx2.newPage();
await p2.goto(fx.origin + '/cookie');
await p2.goto(fx.origin + '/protected.html');
const tid2 = await sw2.evaluate(async () => (await chrome.tabs.query({})).find((t) => (t.url || '').includes('protected'))?.id);
await sw2.evaluate((m) => run(m), { op: 'attach', tabId: tid2 });
await sw2.evaluate((m) => run(m), { op: 'cmd', tabId: tid2, method: 'Emulation.setDeviceMetricsOverride', params: { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true } });
await p2.reload();
const who = await p2.evaluate(() => ({ title: document.querySelector('h1')?.textContent, w: innerWidth }));
const wc = await (async () => { const pg = await ctx2.newPage(); await pg.goto(fx.origin + '/whoami'); return pg.textContent('body'); })();
rec('password-protected page works under emulation (credentials kept)', who.title === 'Foldlab fixture' && who.w === 412, JSON.stringify(who));
rec('cookie preserved (no storage reset)', wc.includes('fl_session=abc123'), wc);
await sw2.evaluate((m) => run(m), { op: 'detach', tabId: tid2 });
await ctx2.close(); await fx.close();

writeFileSync('tests/poc/poc-results.json', JSON.stringify({ chromium: 'playwright chromium-1255', capabilities: probes, results }, null, 2));
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
