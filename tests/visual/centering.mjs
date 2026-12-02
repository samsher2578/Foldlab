// Visual verification of viewport fitting in a REAL (headful) Chrome for Testing window with the REAL docked side panel.
// Not part of CI: it opens windows on your screen and uses `screencapture`. Usage: node tests/visual/centering.mjs [outDir]
import { chromium } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startFixtureServer } from '../fixtures/server.mjs';

const OUT = path.resolve(process.argv[2] ?? 'docs/screenshots');
mkdirSync(OUT, { recursive: true });
const dist = path.resolve('dist');
const fx = await startFixtureServer();
const ud = mkdtempSync(path.join(tmpdir(), 'vis-'));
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
if (!pt) throw new Error('side panel target not found');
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
    `(()=>{const e=document.querySelector('[data-testid="${id}"]');if(!e)return 'missing ${id}';e.click();return 'ok'})()`,
  );
const pick = async (query, id) => {
  await click('device-trigger');
  await panel(
    `(()=>{const i=document.querySelector('[data-testid=device-search]');const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(i,${JSON.stringify(query)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
  await new Promise((r) => setTimeout(r, 150));
  return click(`device-${id}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const session = () =>
  panel(
    `(async()=>{const t=(await chrome.tabs.query({active:true,lastFocusedWindow:true}))[0];const r=await chrome.runtime.sendMessage({type:'getSession',tabId:t.id});const x=r.data;return x?{host:x.hostViewport,cal:x.areaCalibration,scale:x.scale,restore:x.windowRestore,screen:[screen.availWidth,screen.availHeight]}:null})()`,
  );
const info = async () => ({
  session: await session(),
  win: await sw.evaluate(async () => {
    const w = await chrome.windows.getCurrent();
    return { w: w.width, h: w.height };
  }),
  panel: await panel('({w:innerWidth,h:innerHeight})'),
  scale: await panel(`document.querySelector('[data-testid=facts-scale]')?.textContent`),
  vp: await panel(`document.querySelector('[data-testid=facts-viewport]')?.textContent`),
  page: await page.evaluate(() => ({ w: innerWidth, h: innerHeight })).catch(() => null),
});
const shot = (name) => execSync(`screencapture -x "${OUT}/${name}.png"`);
const log = [];
const rec = async (name, extra = {}) => {
  const i = { name, ...(await info()), ...extra };
  log.push(i);
  console.log(JSON.stringify(i));
};

// ---- scenario list: [label, search, id, orientation?, zoom?] -------------------------------------------------
const scenarios = [
  ['flip5-portrait', 'flip5', 'samsung-galaxy-z-flip5'],
  ['pixel9profold-wide', 'pixel 9 pro fold', 'google-pixel-9-pro-fold'],
  ['duo-spanned', 'duo', 'microsoft-surface-duo'],
];
for (const [label, q, id] of scenarios) {
  await pick(q, id);
  await wait(300);
  if ((await panel(`document.querySelector('[data-testid=status]').textContent`)).includes('Idle')) {
    await click('start');
    await wait(1200);
  }
  await wait(600);
  await rec(`${label}:before`);
  shot(`${label}-1-before-fit`);
  await click('fit-window');
  await wait(1800);
  await rec(`${label}:after-fit-window`);
  shot(`${label}-2-after-fit-window`);
  await click('restore-window');
  await wait(1500);
  await rec(`${label}:restored`);
}
// landscape + zoom modes on the last device
await click('rotate');
await wait(800);
await rec('duo-landscape:before');
shot('duo-landscape-1');
await click('fit-window');
await wait(1800);
await rec('duo-landscape:after-fit-window');
shot('duo-landscape-2-after-fit-window');
await click('restore-window');
await wait(1200);
for (const z of ['1', '0.75', '0.5']) {
  await panel(`document.querySelector('[data-testid=zoom-seg] [data-value="${z}"]').click()`);
  await wait(800);
  await rec(`zoom-${z}`);
  shot(`zoom-${z}`);
}
await panel(`document.querySelector('[data-testid=zoom-seg] [data-value="fit"]').click()`);
await wait(800);
// window resize: fit mode must follow
for (const [w, h] of [
  [1000, 700],
  [1500, 900],
]) {
  await sw.evaluate(async (b) => chrome.windows.update((await chrome.windows.getCurrent()).id, b), {
    width: w,
    height: h,
  });
  await wait(1200);
  await rec(`resize-${w}x${h}`);
  shot(`resize-${w}x${h}`);
}
await click('stop');
await wait(1000);
await rec('stopped');
writeFileSync(path.join(OUT, 'centering-log.json'), JSON.stringify(log, null, 2));
ws.close();
await ctx.close();
await fx.close();
