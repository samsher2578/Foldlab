import type { Page } from '@playwright/test';
import { BUILT_IN_DEVICES } from '../../src/devices/profiles';
import { expect, openSection, pickDevice, test, type Harness } from './fixtures';

const view = async (p: Page) => {
  await p.bringToFront();
  return p.evaluate(() => ({
    w: innerWidth,
    h: innerHeight,
    cw: document.documentElement.clientWidth,
    dpr: devicePixelRatio,
  }));
};

async function started(h: Harness, path = '/basic.html') {
  const { page, tabId } = await h.openSite(`${h.server.origin}${path}`);
  const panel = await h.openPanel(tabId);
  await panel.getByTestId('start').click();
  await expect(panel.getByTestId('status')).toContainText('Simulating');
  return { page, panel, tabId };
}

test.describe('compact device picker', () => {
  test('lists EVERY registered device (no truncation), shows the total, and marks the selected device', async ({
    h,
  }) => {
    const { tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await panel.getByTestId('device-trigger').click();
    const total = BUILT_IN_DEVICES.length;
    await expect(panel.getByTestId('device-count')).toHaveText(`${total} of ${total}`);
    // every built-in device has exactly one row in the unfiltered list (the "Recent" group is empty on a fresh profile)
    for (const d of BUILT_IN_DEVICES) {
      await expect(panel.getByTestId(`device-${d.id}`), d.id).toHaveCount(1);
    }
    await expect(
      panel.locator('[data-testid="device-list"] [role="option"][aria-selected="true"]'),
    ).toHaveCount(1);
    // the dropdown is bounded: it does not push the controls out of view
    const pop = await panel.getByTestId('device-popover').boundingBox();
    expect(pop!.height).toBeLessThanOrEqual(470);
  });

  test('Surface Duo / Duo 2, newest Samsung Flip models and aliases are discoverable', async ({ h }) => {
    const { tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await panel.getByTestId('device-trigger').click();
    const search = panel.getByTestId('device-search');
    const names = async () => panel.locator('[data-testid="device-list"] .pick-name').allInnerTexts();

    await search.fill('duo');
    expect(await names()).toEqual(expect.arrayContaining(['Surface Duo', 'Surface Duo 2']));
    await search.fill('Surface Duo 2');
    expect(await names()).toContain('Surface Duo 2');
    await search.fill('Z Fold 7');
    expect(await names()).toContain('Galaxy Z Fold7');
    await search.fill('Flip7');
    expect(await names()).toEqual(expect.arrayContaining(['Galaxy Z Flip7', 'Galaxy Z Flip7 FE']));
    await search.fill('flip 8');
    expect(await names()).toContain('Galaxy Z Flip8');
    await search.fill('pixel pro fold');
    expect(await names()).toEqual(expect.arrayContaining(['Pixel 9 Pro Fold', 'Pixel 10 Pro Fold']));
    await search.fill('trifold');
    expect(await names()).toEqual(expect.arrayContaining(['Galaxy Z TriFold']));

    await search.fill('zzzz nothing');
    await expect(panel.getByTestId('device-empty')).toContainText('No device matches');
    await panel.getByRole('button', { name: 'Clear search and filters' }).click();
    await expect(panel.getByTestId('device-count')).toHaveText(
      `${BUILT_IN_DEVICES.length} of ${BUILT_IN_DEVICES.length}`,
    );
  });

  test('category filters, newest-first ordering, favorites, recents, keyboard and Escape', async ({ h }) => {
    const { tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await panel.getByTestId('device-trigger').click();
    await panel.getByTestId('filter-tri-fold').click();
    const tri = BUILT_IN_DEVICES.filter((d) => d.category === 'tri-fold').length;
    await expect(panel.getByTestId('device-count')).toHaveText(`${tri} of ${BUILT_IN_DEVICES.length}`);
    await panel.getByTestId('filter-dual-screen').click();
    await expect(panel.getByTestId('device-count')).toHaveText(
      `${BUILT_IN_DEVICES.filter((d) => d.category === 'dual-screen').length} of ${BUILT_IN_DEVICES.length}`,
    );
    await panel.getByTestId('filter-all').click();

    // newest first inside the Samsung Fold family
    const fold = await panel
      .locator('[data-testid="device-list"] .sub-grp', { hasText: 'Samsung Galaxy Z Fold' })
      .first()
      .locator('xpath=..')
      .locator('.pick-name')
      .allInnerTexts();
    expect(fold[0]).toBe('Galaxy W27'); // the newest Samsung fold (October 2026)
    expect(fold.indexOf('Galaxy Z Fold7')).toBeLessThan(fold.indexOf('Galaxy Z Fold6'));
    expect(fold.at(-1)).toBe('Galaxy Fold');

    // keyboard: ArrowDown moves focus through rows, Escape closes and restores focus to the trigger
    await panel.getByTestId('device-search').press('ArrowDown');
    await expect(panel.locator('[data-pick]').first()).toBeFocused();
    await panel.keyboard.press('Escape');
    await expect(panel.getByTestId('device-popover')).toHaveCount(0);
    await expect(panel.getByTestId('device-trigger')).toBeFocused();

    // favorites + recents
    await pickDevice(panel, 'flip 5', 'samsung-galaxy-z-flip5');
    await panel.getByTestId('device-trigger').click();
    await panel.getByLabel('Add Galaxy Z Flip5 to favorites').first().click();
    await panel.getByTestId('filter-favorites').click();
    await expect(panel.getByTestId('device-count')).toHaveText(`1 of ${BUILT_IN_DEVICES.length}`);
    await panel.getByTestId('filter-all').click();
    await expect(panel.getByTestId('recent-devices')).toContainText('Galaxy Z Flip5');
  });

  test('essential controls stay visible without scrolling in a short, narrow side panel', async ({ h }) => {
    const { panel } = await started(h);
    await panel.setViewportSize({ width: 340, height: 640 });
    const inView = async (id: string) => {
      const b = await panel.getByTestId(id).boundingBox();
      expect(b, id).not.toBeNull();
      expect(b!.y + b!.height, id).toBeLessThanOrEqual(640);
      expect(b!.x + b!.width, id).toBeLessThanOrEqual(340);
    };
    for (const id of ['stop', 'device-trigger', 'fold-seg', 'rotate', 'zoom-seg']) await inView(id);
    // clicking the info icon explains the debugging bar without adding permanent clutter
    await expect(panel.getByTestId('debug-help')).toHaveCount(0);
    await panel.getByTestId('debug-info').click();
    await expect(panel.getByTestId('debug-help')).toContainText('required by Chrome');
  });
});

test.describe('Flip8 and iPhone Duo', () => {
  test('Galaxy Z Flip8 and iPhone Duo can be picked and simulated; the iPhone gets a Safari-style user agent', async ({
    h,
  }) => {
    const { page, tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await pickDevice(panel, 'flip 8', 'samsung-galaxy-z-flip8');
    await expect(panel.getByTestId('device-trigger')).toContainText('Galaxy Z Flip8');
    await pickDevice(panel, 'iphone', 'apple-iphone-duo');
    await expect(panel.getByTestId('device-trigger')).toContainText('iPhone Duo');
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    await page.bringToFront();
    expect(await page.evaluate(() => navigator.userAgent)).toMatch(/iPhone; CPU iPhone OS .* Safari\/604\.1/);
    // unfolded: landscape-shaped 890x626 CSS (1878x2670 physical @3x ... derived), 2 segments when half-folded
    expect(await view(page)).toMatchObject({ cw: 890, dpr: 3 });
    await panel.getByRole('radio', { name: 'Half-folded' }).click();
    await expect.poll(async () => (await view(page)).cw).toBe(890);
    expect(await page.evaluate(() => matchMedia('(horizontal-viewport-segments: 2)').matches)).toBe(true);
    // folding switches to the portrait cover (466x678), not a rotated one
    await panel.getByRole('radio', { name: 'Folded', exact: true }).click();
    await expect.poll(async () => (await view(page)).cw).toBe(466);
    expect((await view(page)).h).toBe(678);
    await panel.getByTestId('stop').click();
    await expect(panel.getByTestId('status')).toContainText('Idle');
  });
});

test.describe('viewing modes (visual zoom only)', () => {
  test('Fit / 100% / 75% / 50% / custom never change the simulated CSS viewport or DPR', async ({ h }) => {
    const { page, panel } = await started(h);
    for (const [seg, scale] of [
      ['1', 100],
      ['0.75', 75],
      ['0.5', 50],
    ] as const) {
      await panel.locator(`[data-testid="zoom-seg"] [data-value="${seg}"]`).click();
      await expect(panel.getByTestId('facts-scale')).toHaveText(`${scale}%`);
      expect(await view(page)).toMatchObject({ w: 690, cw: 690, dpr: 2.625 });
      await expect(panel.getByTestId('facts-viewport')).toContainText('690 × 829');
      await expect(panel.getByTestId('facts-dpr')).toHaveText('2.625');
    }
    await panel.locator('[data-testid="zoom-seg"] [data-value="custom"]').click();
    await panel.getByTestId('zoom-custom').fill('33');
    await panel.getByTestId('zoom-custom').press('Enter');
    await expect(panel.getByTestId('facts-scale')).toHaveText('33%');
    expect(await view(page)).toMatchObject({ w: 690, dpr: 2.625 });
    await panel.getByTestId('zoom-custom').fill('900');
    await panel.getByTestId('zoom-custom').press('Enter');
    await expect(panel.getByTestId('error-banner')).toContainText('between 25% and 150%');
    await panel.locator('[data-testid="zoom-seg"] [data-value="fit"]').click();
    await expect(panel.getByTestId('facts-scale')).not.toHaveText('33%');
    expect(await view(page)).toMatchObject({ w: 690, dpr: 2.625 });
  });

  test('screenshots are device-resolution at every zoom, also after rotation and posture changes', async ({
    h,
  }) => {
    const { panel } = await started(h);
    await openSection(panel, 'Screenshots');
    await panel.getByTestId('shot-resolution').selectOption('native');
    const dims = async () => {
      const t = await panel.getByTestId('shot-dims').first().innerText();
      const m = /(\d+)×(\d+) px/.exec(t)!;
      return [Number(m[1]), Number(m[2])];
    };
    for (const z of ['1', '0.5']) {
      await panel.locator(`[data-testid="zoom-seg"] [data-value="${z}"]`).click();
      await panel.getByTestId('shot-capture').click();
      await expect(panel.getByTestId('shot-item').first()).toBeVisible();
      const [w, hgt] = await dims();
      expect(Math.abs(w - 1811)).toBeLessThanOrEqual(2);
      expect(Math.abs(hgt - 2176)).toBeLessThanOrEqual(2);
    }
    await panel.getByTestId('rotate').click(); // landscape: 829x690 CSS
    await panel.getByTestId('shot-capture').click();
    await expect.poll(async () => (await dims())[0]).toBeGreaterThan(2100);
    const [w2, h2] = await dims();
    expect(Math.abs(w2 - 2176)).toBeLessThanOrEqual(2);
    expect(Math.abs(h2 - 1811)).toBeLessThanOrEqual(2);
    await panel.getByRole('radio', { name: 'Half-folded' }).click();
    await panel.getByTestId('shot-capture').click();
    await expect(panel.getByTestId('shot-item')).toHaveCount(4);
    await expect(panel.getByTestId('error-banner')).toHaveCount(0);
  });
});

test.describe('warnings are compact and only shown when needed', () => {
  test('mobile UA reload hint appears once, goes away after a reload, and does not return on device switches', async ({
    h,
  }) => {
    const { page, panel } = await started(h);
    await expect(panel.getByTestId('ua-reload-banner')).toBeVisible();
    await panel.getByTestId('ua-reload').click();
    await expect(panel.getByTestId('ua-reload-banner')).toHaveCount(0);
    expect(await page.evaluate(() => navigator.userAgent)).toContain('Mobile');
    for (const [q, id] of [
      ['pixel fold', 'google-pixel-fold'],
      ['flip 8', 'samsung-galaxy-z-flip8'],
      ['duo', 'microsoft-surface-duo'],
    ] as const) {
      await pickDevice(panel, q, id);
      await expect(panel.getByTestId('device-trigger')).toContainText(
        BUILT_IN_DEVICES.find((d) => d.id === id)!.model,
      );
      await expect(panel.getByTestId('ua-reload-banner')).toHaveCount(0);
    }
    await openSection(panel, 'Advanced emulation');
    await panel.getByRole('radio', { name: 'Desktop' }).click();
    await expect(panel.getByTestId('ua-reload-banner')).toBeVisible(); // class changed again: genuinely needed
    await panel.getByLabel('Dismiss message').last().click();
    await expect(panel.getByTestId('ua-reload-banner')).toHaveCount(0); // dismissible
  });

  test('the debugger explanation is a one-line dismissible note (persisted) plus an info icon', async ({
    h,
  }) => {
    const { panel, tabId } = await started(h);
    await expect(panel.getByTestId('debug-note')).toBeVisible();
    const box = await panel.getByTestId('debug-note').boundingBox();
    expect(box!.height).toBeLessThan(60);
    await panel.getByTestId('debug-note').getByLabel('Dismiss message').click();
    await expect(panel.getByTestId('debug-note')).toHaveCount(0);
    await panel.getByTestId('stop').click();
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    await expect(panel.getByTestId('debug-note')).toHaveCount(0); // not repeated
    expect(tabId).toBeGreaterThan(0);
  });

  test('automatic reload is opt-in (off by default) and reloads once when enabled', async ({ h }) => {
    const { page, panel } = await started(h);
    await expect(panel.getByTestId('auto-reload-toggle'))
      .not.toBeChecked()
      .catch(async () => {
        await openSection(panel, 'Advanced emulation');
        await expect(panel.getByTestId('auto-reload-toggle')).not.toBeChecked();
      });
    await page.evaluate(() => ((window as unknown as { __marker: number }).__marker = 42));
    await openSection(panel, 'Advanced emulation');
    await panel.getByTestId('auto-reload-toggle').click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __marker?: number }).__marker))
      .toBeUndefined();
    await expect(panel.getByTestId('ua-reload-banner')).toHaveCount(0);
  });
});

test.describe('upgrade from 0.1.x', () => {
  test('stored 0.1.x preferences (favorites, recents, custom devices, fitToTab) are preserved and migrated', async ({
    h,
  }) => {
    const custom = {
      id: 'custom-legacy-1',
      manufacturer: 'Custom',
      model: 'Legacy Fold',
      family: 'Custom',
      category: 'book-foldable',
      displayKind: 'continuous',
      cover: { resolution: { width: 904, height: 2316 }, dpr: 2.625, css: { width: 344, height: 882 } },
      main: { resolution: { width: 1812, height: 2176 }, dpr: 2.625, css: { width: 690, height: 829 } },
      orientations: ['portrait', 'landscape'],
      postures: ['unfolded', 'half-folded', 'folded'],
      hinge: { axis: 'vertical', gapCss: 0, position: 0.5 },
      userAgent: { androidVersion: '14', modelToken: 'Legacy Fold' },
      source: { label: 'User-defined', url: 'https://localhost/custom' },
      verification: 'unverified',
      notes: 'User-defined custom profile.',
      custom: true,
    };
    const old = {
      version: 1,
      theme: 'dark',
      favorites: ['samsung-galaxy-z-fold5'],
      recents: ['google-pixel-fold'],
      customDevices: [custom],
      lastDeviceId: 'custom-legacy-1',
      touch: false,
      userAgentMode: 'desktop',
      fitToTab: false,
      webflowDiagnostics: false,
      maxIssues: 80,
    };
    await h.sw.evaluate((p) => chrome.storage.local.set({ 'foldlab:prefs': p }), old);
    const { tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await expect(panel.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(panel.getByTestId('device-trigger')).toContainText('Legacy Fold');
    await panel.getByTestId('device-trigger').click();
    await expect(panel.getByTestId('recent-devices')).toContainText('Pixel Fold');
    await panel.getByTestId('filter-favorites').click();
    await expect(panel.getByTestId('device-count')).toHaveText(`1 of ${BUILT_IN_DEVICES.length + 1}`);
    await panel.getByTestId('filter-custom').click();
    await expect(panel.getByTestId('device-count')).toHaveText(`1 of ${BUILT_IN_DEVICES.length + 1}`);
    await panel.keyboard.press('Escape');
    // fitToTab:false migrated to 100% zoom; touch/UA preferences retained
    await expect(panel.locator('[data-testid="zoom-seg"] [aria-checked="true"]')).toHaveText('100%');
    await openSection(panel, 'Advanced emulation');
    await expect(panel.getByTestId('touch-toggle')).not.toBeChecked();
    await expect(panel.locator('[data-testid="ua-seg"] [aria-checked="true"]')).toHaveText('Desktop');
    // and the legacy custom device can still be simulated
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    await panel.getByTestId('stop').click();
  });
});
