import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { readImageInfo } from '../../src/screenshots/image-info';
import { expect, openSection, pickDevice, test, type Harness } from './fixtures';

async function start(h: Harness, path: string, search = 'fold5', id = 'samsung-galaxy-z-fold5') {
  const { page, tabId } = await h.openSite(`${h.server.origin}${path}`);
  const panel = await h.openPanel(tabId);
  await pickDevice(panel, search, id);
  await panel.getByTestId('start').click();
  await expect(panel.getByTestId('status')).toContainText('Simulating');
  await openSection(panel, 'Screenshots');
  return { page, panel, tabId };
}

const setup = async (
  panel: Page,
  o: { mode?: string; resolution?: string; format?: string; custom?: [string, string] },
) => {
  if (o.mode) await panel.getByTestId('shot-mode').selectOption(o.mode);
  if (o.resolution) await panel.getByTestId('shot-resolution').selectOption(o.resolution);
  if (o.format) await panel.getByTestId('shot-format').selectOption(o.format);
  if (o.custom) {
    await panel.getByTestId('shot-custom-mode').selectOption(o.custom[0]);
    await panel.getByTestId('shot-custom-value').fill(o.custom[1]);
  }
};
const shoot = async (panel: Page, n: number) => {
  await panel.getByTestId('shot-capture').click();
  await expect(panel.getByTestId('shot-item')).toHaveCount(n);
  await expect(panel.getByTestId('shot-capture')).toBeEnabled();
};
const download = async (panel: Page, card: Locator) => {
  const [dl] = await Promise.all([panel.waitForEvent('download'), card.getByTestId('shot-download').click()]);
  const bytes = readFileSync(await dl.path());
  return { name: dl.suggestedFilename(), bytes, info: readImageInfo(new Uint8Array(bytes)) };
};
const near = (a: number | undefined, b: number, tol = 2) =>
  expect(Math.abs((a ?? -99) - b)).toBeLessThanOrEqual(tol);
const previewDims = async (panel: Page) => {
  const t = (await panel.getByTestId('export-dims-value').first().innerText()).trim();
  const m = /(\d+) × (\d+) px/.exec(t)!;
  return [Number(m[1]), Number(m[2])];
};

test.describe('screenshot export', () => {
  test('1x / 2x / native / custom: the previewed size equals the downloaded file, in PNG, JPEG and WebP', async ({
    h,
  }) => {
    const { panel } = await start(h, '/basic.html'); // Fold5: 690x829 CSS @ 2.625
    let n = 0;
    const cases: [string, string, number, number][] = [
      ['1x', 'png', 690, 829],
      ['2x', 'png', 1380, 1658],
      ['native', 'png', 1811, 2176],
      ['1x', 'jpeg', 690, 829],
      ['2x', 'webp', 1380, 1658],
    ];
    for (const [res, fmt, w, hgt] of cases) {
      await setup(panel, { resolution: res, format: fmt });
      const [pw, ph] = await previewDims(panel);
      near(pw, w);
      near(ph, hgt);
      await shoot(panel, ++n);
      const { info, name, bytes } = await download(panel, panel.getByTestId('shot-item').first());
      expect(info?.format).toBe(fmt);
      near(info?.width, w);
      near(info?.height, hgt);
      expect(name.endsWith(fmt === 'jpeg' ? '.jpg' : `.${fmt}`)).toBe(true);
      expect(bytes.length).toBeGreaterThan(100);
      // aspect ratio is preserved (never stretched)
      expect(Math.abs(info!.width / info!.height - 690 / 829)).toBeLessThan(0.005);
    }
    // custom width keeps the aspect ratio; the card reports the same size as the file
    await setup(panel, { resolution: 'custom', format: 'png', custom: ['width', '345'] });
    await shoot(panel, ++n);
    const c = await download(panel, panel.getByTestId('shot-item').first());
    expect(c.info?.width).toBe(345);
    near(c.info?.height, Math.round((345 * 2176) / 1811), 1);
    await setup(panel, { custom: ['scale', '1.5'] });
    await shoot(panel, n + 1);
    const s = await download(panel, panel.getByTestId('shot-item').first());
    near(s.info?.width, 1035);
    await expect(panel.getByTestId('error-banner')).toHaveCount(0);
  });

  test('DPR 1 device: 2x and wide custom sizes are flagged as upscaled; native equals CSS size', async ({
    h,
  }) => {
    const { panel } = await start(h, '/basic.html');
    await openSection(panel, 'Advanced');
    await panel.getByTestId('vp-w').fill('400');
    await panel.getByTestId('vp-h').fill('800');
    await panel.getByTestId('vp-dpr').fill('1');
    await panel.getByTestId('vp-apply').click();
    await setup(panel, { resolution: 'native' });
    await expect(panel.getByTestId('export-upscaled')).toHaveCount(0);
    await shoot(panel, 1);
    const nat = await download(panel, panel.getByTestId('shot-item').first());
    near(nat.info?.width, 400);
    near(nat.info?.height, 800);
    await setup(panel, { resolution: '2x' });
    await expect(panel.getByTestId('export-upscaled')).toBeVisible();
    await shoot(panel, 2);
    const up = await download(panel, panel.getByTestId('shot-item').first());
    near(up.info?.width, 800);
    await expect(panel.getByTestId('shot-item').first()).toContainText('Upscaled');
  });

  test('both folded and unfolded: two captures, device state and viewport restored, nothing overlaps', async ({
    h,
  }) => {
    const { page, panel } = await start(h, '/basic.html');
    await setup(panel, { mode: 'both', resolution: 'native' });
    await panel.getByTestId('shot-capture').click();
    await expect(panel.getByTestId('shot-item')).toHaveCount(2);
    const texts = await panel.getByTestId('shot-item').allInnerTexts();
    expect(texts.join('\n')).toMatch(/Unfolded/);
    expect(texts.join('\n')).toMatch(/Folded/);
    const dims = await panel.getByTestId('shot-dims').allInnerTexts();
    expect(dims.some((d) => /1811×2176/.test(d))).toBe(true);
    expect(dims.some((d) => /903×/.test(d))).toBe(true);
    await page.bringToFront();
    expect(await page.evaluate(() => innerWidth)).toBe(690); // unfolded again
    await expect(panel.getByTestId('error-banner')).toHaveCount(0);
  });

  test('full page capture of a long page with lazy sections; scroll position is restored', async ({ h }) => {
    const { page, panel } = await start(h, '/long.html');
    await page.bringToFront();
    await page.evaluate(() => scrollTo(0, 300));
    await setup(panel, { mode: 'full-page', resolution: '1x' });
    await shoot(panel, 1);
    const { info } = await download(panel, panel.getByTestId('shot-item').first());
    near(info?.width, 690);
    expect(info!.height).toBeGreaterThan(4000); // the whole document, not just the viewport
    await page.bringToFront();
    expect(await page.evaluate(() => Math.round(scrollY))).toBe(300);
  });

  test('delete, clear-all confirmation and bulk ZIP download', async ({ h }) => {
    const { panel } = await start(h, '/basic.html');
    for (let k = 1; k <= 3; k++) await shoot(panel, k);
    await panel.getByTestId('shot-item').first().getByTestId('shot-delete').click();
    await expect(panel.getByTestId('shot-item')).toHaveCount(2);
    const boxes = panel.getByTestId('shot-list').getByRole('checkbox');
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    const [dl] = await Promise.all([
      panel.waitForEvent('download'),
      panel.getByTestId('shot-download-selected').click(),
    ]);
    const dir = mkdtempSync(join(tmpdir(), 'foldlab-zip-'));
    const zip = join(dir, 'shots.zip');
    writeFileSync(zip, readFileSync(await dl.path()));
    expect(dl.suggestedFilename()).toBe('foldlab-screenshots.zip');
    const listing = execFileSync('unzip', ['-t', zip]).toString();
    expect(listing).toMatch(/No errors detected/);
    expect(listing.match(/OK/g)?.length).toBeGreaterThanOrEqual(2);
    // clear all needs confirmation
    await panel.getByTestId('shot-clear').click();
    await expect(panel.getByTestId('shot-item')).toHaveCount(2);
    await panel.getByTestId('shot-clear-confirm').click();
    await expect(panel.getByTestId('shot-item')).toHaveCount(0);
    await expect(panel.getByTestId('shot-empty')).toBeVisible();
  });

  test('preview dialog zooms and closes; comparison offers pixel difference only for comparable captures', async ({
    h,
  }) => {
    const { panel } = await start(h, '/basic.html');
    await setup(panel, { resolution: '1x' });
    await shoot(panel, 1);
    await shoot(panel, 2);
    await panel
      .getByTestId('shot-item')
      .first()
      .getByRole('button', { name: /^Preview/ })
      .first()
      .click();
    const dialog = panel.getByTestId('shot-preview');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Zoom in' }).click();
    await expect(panel.getByTestId('preview-zoom')).toHaveText('67%');
    await dialog.getByRole('button', { name: 'Actual size' }).click();
    await expect(panel.getByTestId('preview-zoom')).toHaveText('100%');
    await dialog.getByRole('button', { name: 'Fit' }).click();
    await expect(panel.getByTestId('preview-zoom')).toHaveText('Fit');
    await panel.getByTestId('preview-close').click();
    await expect(dialog).toBeHidden();

    const cards = panel.getByTestId('shot-item');
    await cards.nth(0).getByRole('button', { name: 'Set as baseline' }).click();
    await cards.nth(1).getByRole('button', { name: 'Set as comparison' }).click();
    await expect(panel.getByTestId('compare-panel')).toBeVisible();
    await panel.locator('[data-testid="compare-mode"] [data-value="diff"]').click();
    await expect(panel.getByTestId('diff-stats')).toContainText('pixels differ');
    await expect(panel.getByTestId('compare-diff')).toContainText('not a confirmed defect');
    for (const m of ['slider', 'overlay', 'side']) {
      await panel.locator(`[data-testid="compare-mode"] [data-value="${m}"]`).click();
      await expect(panel.getByTestId(`compare-${m}`)).toBeVisible();
    }
    const [exp] = await Promise.all([
      panel.waitForEvent('download'),
      panel.getByTestId('compare-export').click(),
    ]);
    expect(readImageInfo(new Uint8Array(readFileSync(await exp.path())))?.format).toBe('png');
    await panel.getByTestId('compare-swap').click();
    await expect(panel.getByTestId('compare-panel')).toBeVisible();

    // folded vs unfolded are different sizes: no pixel difference is offered
    await setup(panel, { mode: 'folded' });
    await shoot(panel, 3);
    await cards.nth(0).getByRole('button', { name: 'Set as comparison' }).click();
    await expect(panel.locator('[data-testid="compare-mode"] [data-value="diff"]')).toBeDisabled();
    await expect(panel.getByTestId('diff-unavailable')).toBeVisible();
    await panel.getByTestId('compare-clear').click();
    await expect(panel.getByTestId('compare-panel')).toHaveCount(0);
  });

  test('export settings persist across panel reloads', async ({ h }) => {
    const { panel, tabId } = await start(h, '/basic.html');
    await setup(panel, { mode: 'both', resolution: 'native', format: 'webp' });
    await panel.getByTestId('shot-quality').fill('55');
    await expect
      .poll(async () => {
        const prefs = await h.sw.evaluate(
          async () => (await chrome.storage.local.get('foldlab:prefs'))['foldlab:prefs'],
        );
        return `${prefs?.screenshot?.format}:${prefs?.screenshot?.quality}:${prefs?.captureMode}`;
      })
      .toBe('webp:0.55:both');
    const again = await h.openPanel(tabId);
    await openSection(again, 'Screenshots');
    await expect(again.getByTestId('shot-format')).toHaveValue('webp');
    await expect(again.getByTestId('shot-resolution')).toHaveValue('native');
    await expect(again.getByTestId('shot-mode')).toHaveValue('both');
  });

  test('the browser window is not resized by default', async ({ h }) => {
    const { page, panel } = await start(h, '/basic.html');
    const bounds = () =>
      h.sw.evaluate(async () => {
        const w = await chrome.windows.getLastFocused();
        return { l: w.left, t: w.top, w: w.width, h: w.height, s: w.state };
      });
    const before = await bounds();
    await panel.getByRole('radio', { name: 'Folded', exact: true }).click();
    await page.waitForTimeout(800);
    expect(await bounds()).toEqual(before);
    await expect(panel.getByTestId('auto-fit-note')).toHaveCount(0);
  });

  test('opt-in auto-fit never exits fullscreen and shows no repeated warning', async ({ h }) => {
    const { page, panel } = await start(h, '/basic.html');
    await openSection(panel, 'Advanced');
    await panel.getByTestId('auto-fit-toggle').check();
    const state = () => h.sw.evaluate(async () => (await chrome.windows.getLastFocused()).state);
    await h.sw.evaluate(async () => {
      const w = await chrome.windows.getLastFocused();
      await chrome.windows.update(w.id!, { state: 'fullscreen' });
    });
    await expect.poll(state).toBe('fullscreen');
    for (const name of ['Half-folded', 'Folded', 'Unfolded']) {
      await panel.getByRole('radio', { name, exact: true }).click();
      await page.waitForTimeout(700);
    }
    expect(await state()).toBe('fullscreen');
    await expect(panel.getByTestId('auto-fit-note')).toHaveCount(0);
    await expect(panel.getByTestId('error-banner')).toHaveCount(0);
    await expect(panel.getByTestId('info-banner')).toHaveCount(0);
  });
});

test.describe('visual zoom does not leak into captures', () => {
  test('the page fills the whole capture at Fit, 50% and 150% zoom while the website tab is visible', async ({
    h,
  }) => {
    const { page, panel, tabId } = await start(h, '/basic.html', 'iphone duo', 'apple-iphone-duo');
    await panel.getByTestId('rotate').click(); // portrait: 626x890 CSS @3
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(626);
    // red fills the viewport, blue marks its bottom-right corner
    await page.evaluate(() => {
      document.body.innerHTML =
        '<div style="position:fixed;inset:0;background:#f00"></div>' +
        '<div style="position:fixed;right:0;bottom:0;width:20px;height:20px;background:#00f"></div>';
    });
    for (const zoom of ['fit', '0.5', '1.5']) {
      await panel.bringToFront();
      if (zoom === '1.5') {
        await panel.locator('[data-testid="zoom-seg"] [data-value="custom"]').click();
        await panel.getByTestId('zoom-custom').fill('150');
        await panel.getByTestId('zoom-custom').press('Enter');
      } else await panel.locator(`[data-testid="zoom-seg"] [data-value="${zoom}"]`).click();
      await page.waitForTimeout(800);
      for (const mode of ['current', 'full-page']) {
        // As in real use with the docked side panel: the website tab is the visible one while capturing.
        await page.bringToFront();
        const px = await panel.evaluate(
          async ([id, m]) => {
            const res = await chrome.runtime.sendMessage({ type: 'screenshot', tabId: id, mode: m });
            const shot = res.data?.[0];
            if (!shot) return { error: JSON.stringify(res).slice(0, 300) };
            const bin = Uint8Array.from(atob(shot.png), (c) => c.charCodeAt(0));
            const bmp = await createImageBitmap(new Blob([bin], { type: 'image/png' }));
            const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
            ctx.drawImage(bmp, 0, 0);
            const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)].join(',');
            return {
              size: `${bmp.width}x${bmp.height}`,
              corner: at(bmp.width - 10, bmp.height - 10),
              inside: at(bmp.width - 90, bmp.height - 90),
              middle: at(bmp.width >> 1, bmp.height >> 1),
            };
          },
          [tabId, mode] as const,
        );
        expect.soft(px, `zoom ${zoom}, ${mode}`).toEqual({
          size: '1878x2670',
          corner: '0,0,255',
          inside: '255,0,0',
          middle: '255,0,0',
        });
      }
    }
  });
});

test.describe('capture of a scrolled page', () => {
  test('viewport captures show what is on screen after scrolling, and keep the scroll position', async ({
    h,
  }) => {
    const { page, panel, tabId } = await start(h, '/basic.html', 'iphone duo', 'apple-iphone-duo');
    await page.bringToFront();
    // blue page; a red band sits exactly where the viewport will be after scrolling to y=3000
    await page.evaluate(() => {
      document.body.style.margin = '0';
      document.body.style.padding = '0'; // the fixture pads the body
      document.body.innerHTML =
        '<div style="height:6000px;background:#00f;position:relative">' +
        '<div style="position:absolute;top:3000px;left:0;right:0;height:1000px;background:#f00"></div></div>';
      window.scrollTo(0, 3000);
    });
    for (const mode of ['current', 'unfolded', 'folded'] as const) {
      await page.bringToFront();
      const px = await panel.evaluate(
        async ([id, m]) => {
          const res = await chrome.runtime.sendMessage({ type: 'screenshot', tabId: id, mode: m });
          const shot = res.data?.[0];
          if (!shot) return { error: JSON.stringify(res).slice(0, 300) };
          const bin = Uint8Array.from(atob(shot.png), (c) => c.charCodeAt(0));
          const bmp = await createImageBitmap(new Blob([bin], { type: 'image/png' }));
          const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
          ctx.drawImage(bmp, 0, 0);
          const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)].join(',');
          return { top: at(bmp.width >> 1, 20), middle: at(bmp.width >> 1, bmp.height >> 1) };
        },
        [tabId, mode] as const,
      );
      expect.soft(px, mode).toEqual({ top: '255,0,0', middle: '255,0,0' });
      expect(await page.evaluate(() => scrollY)).toBe(3000);
    }
  });
});
