import { chromium } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startFixtureServer } from '../tests/fixtures/server.mjs';
const OUT = process.argv[2];
const dist = path.resolve('dist');
const fx = await startFixtureServer();
const ud = mkdtempSync(path.join(tmpdir(), 'g-'));
const ctx = await chromium.launchPersistentContext(ud, {
  channel: 'chromium',
  headless: false,
  viewport: null,
  args: [
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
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
const [port, p] = readFileSync(path.join(ud, 'DevToolsActivePort'), 'utf8').trim().split('\n');
const ws = new WebSocket(`ws://127.0.0.1:${port}${p}`);
await new Promise((r) => (ws.onopen = r));
let id = 0;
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
    const i = ++id;
    pend.set(i, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)));
    ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
const winInfo = () =>
  sw.evaluate(async () => {
    const x = await chrome.windows.getCurrent();
    return { w: x.width, h: x.height };
  });
const pageInfo = () => page.evaluate(() => ({ iw: innerWidth, ih: innerHeight }));
console.log('no panel', await winInfo(), await pageInfo());
const winId = await sw.evaluate(async () => (await chrome.windows.getCurrent()).id);
const helper = await ctx.newPage();
await helper.goto(`chrome-extension://${extId}/sidepanel.html?tabId=0`);
await helper.evaluate(async (id) => chrome.sidePanel.open({ windowId: id }), winId);
await page.waitForTimeout(1500);
const { targetInfos } = await send('Target.getTargets');
console.log(targetInfos.map((t) => t.type + ' ' + t.url.slice(0, 70)).join('\n'));
const panels = targetInfos.filter((t) => t.url.includes('sidepanel.html') && t.targetId);
for (const t of panels) {
  const { sessionId } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  const r = await send(
    'Runtime.evaluate',
    {
      expression: 'JSON.stringify({iw:innerWidth,ih:innerHeight,tab:/tabId/.test(location.search)})',
      returnByValue: true,
    },
    sessionId,
  );
  console.log('panel target', t.type, r.result.value);
}
console.log('with panel', await winInfo(), await pageInfo());
execSync(`screencapture -x ${OUT}/panel-open.png`);
await helper.close();
ws.close();
await ctx.close();
await fx.close();
