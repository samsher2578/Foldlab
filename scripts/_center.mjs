import { chromium } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startFixtureServer } from '../tests/fixtures/server.mjs';
const OUT = process.argv[2];
const fx = await startFixtureServer();
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'c-')), {
  channel: 'chromium',
  headless: false,
  viewport: null,
  args: ['--window-position=0,0', '--window-size=1200,800'],
});
const page = await ctx.newPage();
await page.goto(fx.origin + '/basic.html');
await page.bringToFront();
const s = await ctx.newCDPSession(page).catch(() => null);
console.log('cdp session', !!s);
const host = await page.evaluate(() => [innerWidth, innerHeight]);
console.log('host', host);
const variants = {
  baseline: null,
  plain: { width: 400, height: 700, deviceScaleFactor: 2, mobile: true },
  posXY: { width: 400, height: 700, deviceScaleFactor: 2, mobile: true, positionX: 300, positionY: 0 },
  viewportNeg: {
    width: 400,
    height: 700,
    deviceScaleFactor: 2,
    mobile: true,
    viewport: { x: -300, y: 0, width: 1000, height: 700, scale: 1 },
  },
  scale: { width: 400, height: 700, deviceScaleFactor: 2, mobile: true, scale: 0.8 },
};
for (const [k, p] of Object.entries(variants)) {
  if (!s) break;
  if (p) await s.send('Emulation.setDeviceMetricsOverride', p).catch((e) => console.log(k, 'ERR', e.message));
  else await s.send('Emulation.clearDeviceMetricsOverride');
  await page.waitForTimeout(600);
  execSync(`screencapture -x ${OUT}/${k}.png`);
  console.log(k, await page.evaluate(() => [innerWidth, innerHeight, screenX, screenY]));
}
await ctx.close();
await fx.close();
