// Captures the same scenarios in a REAL headful Chrome for Testing window with the REAL docked side panel.
// Usage: node tests/visual/before-after.mjs <extensionDir> <outDir> <label> [--new]
// Works with both the 0.1.0 UI (inline device list) and the 0.2.x UI (device picker popover).
import { chromium } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startFixtureServer } from '../fixtures/server.mjs';

const [extDir, outDir, label, flag] = process.argv.slice(2);
const isNew = flag === '--new';
mkdirSync(outDir, { recursive: true });
const fx = await startFixtureServer();
const ud = mkdtempSync(path.join(tmpdir(), 'ba-'));
const ctx = await chromium.launchPersistentContext(ud, {
  channel: 'chromium',
  headless: false,
  viewport: null,
  args: [
    `--disable-extensions-except=${extDir}`,
    `--load-extension=${extDir}`,
    '--window-position=0,0',
    '--window-size=1300,850',
    '--remote-debugging-port=0',
  ],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;
const page = await ctx.newPage();
await page.goto(fx.origin + '/basic.html');
await page.bringToFront();
const [port, wsPath] = readFileSync(path.join(ud, 'DevToolsActivePort'), 'utf8').trim().split('\n');
const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
await new Promise((r) => (ws.onopen = r));
let mid = 0;
const pend = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
};
const send = (method, params = {}, sessionId) =>
  new Promise((res, rej) => {
    const i = ++mid;
    pend.set(i, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)));
    ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
const winId = await sw.evaluate(async () => (await chrome.windows.getCurrent()).id);
const helper = await ctx.newPage();
await helper.goto(`chrome-extension://${extId}/sidepanel.html?tabId=0`);
await helper.evaluate((id) => chrome.sidePanel.open({ windowId: id }), winId);
await page.bringToFront();
await page.waitForTimeout(1500);
await helper.close();
await page.bringToFront();
const { targetInfos } = await send('Target.getTargets');
const pt = targetInfos.find((t) => t.type === 'page' && /sidepanel\.html$/.test(t.url));
const { sessionId } = await send('Target.attachToTarget', { targetId: pt.targetId, flatten: true });
const panel = async (expr) =>
  (
    await send(
      'Runtime.evaluate',
      { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true },
      sessionId,
    )
  ).result?.value;
const click = (id) =>
  panel(
    `(()=>{const e=document.querySelector('[data-testid="${id}"]');if(!e)return 'missing';e.click();return 'ok'})()`,
  );
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const setInput = (id, v) =>
  panel(
    `(()=>{const i=document.querySelector('[data-testid="${id}"]');const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
const pick = async (query, id) => {
  if (isNew) await click('device-trigger');
  await setInput('device-search', query);
  await wait(200);
  await click(`device-${id}`);
  await wait(300);
};
const shot = (name) => execSync(`screencapture -x "${outDir}/${label}-${name}.png"`);
for (const [name, q, id] of [
  ['flip5', 'flip5', 'samsung-galaxy-z-flip5'],
  ['fold5', 'fold5', 'samsung-galaxy-z-fold5'],
  ['duo', 'surface duo', 'microsoft-surface-duo'],
  ['flip8', 'flip8', 'samsung-galaxy-z-flip8'],
  ['iphone-duo', 'iphone', 'apple-iphone-duo'],
]) {
  const running = (await panel(`document.querySelector('[data-testid=status]').textContent`)).includes(
    'Simulating',
  );
  if (running) {
    await click('stop');
    await wait(800);
  }
  await pick(q, id);
  await click('start');
  await wait(2200);
  shot(`${name}-start`);
  if (isNew) {
    await wait(1800); // auto-fit + center runs ~350ms after start
    shot(`${name}-auto-fit`);
  }
}
await click('stop');
await wait(800);
ws.close();
await ctx.close();
await fx.close();
console.log('done', label);
