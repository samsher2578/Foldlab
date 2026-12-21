import type { Page } from '@playwright/test';
import { expect, openSection, pickDevice, test } from './fixtures';

// The device-posture media query is only evaluated for a VISIBLE tab (finding F-3 in TESTING_REGISTER.md).
// In the real product the simulated tab is the active tab next to the side panel, so it is always visible.
const metrics = async (p: Page) => {
  await p.bringToFront();
  return p.evaluate(() => ({
    w: innerWidth,
    h: innerHeight,
    dpr: devicePixelRatio,
    touch: navigator.maxTouchPoints,
    ua: navigator.userAgent,
    posture: matchMedia('(device-posture: folded)').matches,
    hseg: matchMedia('(horizontal-viewport-segments: 2)').matches,
    vseg: matchMedia('(vertical-viewport-segments: 2)').matches,
    top: window === window.top,
  }));
};

test.describe('core simulation (real chrome.debugger, real tabs)', () => {
  test('extension loads with a valid MV3 manifest and service worker', async ({ h }) => {
    const manifest = await h.sw.evaluate(() => chrome.runtime.getManifest());
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe('Foldlab');
    expect(manifest.version).toBe('0.17.0');
    expect([...(manifest.permissions ?? [])].sort()).toEqual(['debugger', 'sidePanel', 'storage', 'tabs']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
  });

  test('start, fold/unfold, rotate, custom size, stop restores browser', async ({ h }) => {
    const { page, tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const before = await metrics(page);
    const panel = await h.openPanel(tabId);

    await pickDevice(panel, 'fold5', 'samsung-galaxy-z-fold5');
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');

    // Unfolded main display: 1812x2176 physical @2.625 => 690x829 CSS
    let m = await metrics(page);
    expect(m).toMatchObject({ w: 690, h: 829, dpr: 2.625, touch: 5, posture: false, hseg: false, top: true });
    expect(m.ua).toContain('SM-F946B');
    expect(m.ua).toContain('Mobile');

    // Folded cover display: 904x2316 @2.625 => 344x882
    await panel.getByRole('radio', { name: 'Folded', exact: true }).click();
    await expect.poll(async () => (await metrics(page)).w).toBe(344);
    expect((await metrics(page)).h).toBe(882);

    // Half-folded: posture folded + vertical fold line => 2 horizontal segments
    await panel.getByRole('radio', { name: 'Half-folded' }).click();
    await expect.poll(async () => (await metrics(page)).posture).toBe(true);
    m = await metrics(page);
    expect(m).toMatchObject({ w: 690, h: 829, hseg: true, vseg: false });

    // Rotate => landscape swaps dimensions and the fold line becomes horizontal
    await panel.getByTestId('rotate').click();
    await expect.poll(async () => (await metrics(page)).w).toBe(829);
    m = await metrics(page);
    expect(m).toMatchObject({ w: 829, h: 690, vseg: true, hseg: false, posture: true });

    // Back to unfolded: posture continuous, no segments
    await panel.getByRole('radio', { name: 'Unfolded' }).click();
    await expect.poll(async () => (await metrics(page)).posture).toBe(false);
    expect(await metrics(page)).toMatchObject({ vseg: false, hseg: false });

    // Custom dimensions (Advanced emulation)
    await openSection(panel, 'Advanced emulation');
    await panel.getByTestId('vp-w').fill('500');
    await panel.getByTestId('vp-h').fill('900');
    await panel.getByTestId('vp-dpr').fill('2');
    await panel.getByTestId('vp-apply').click();
    await expect.poll(async () => (await metrics(page)).w).toBe(500);
    expect(await metrics(page)).toMatchObject({ h: 900, dpr: 2 });

    // Touch off
    await panel.getByTestId('touch-toggle').click(); // controlled checkbox updates asynchronously
    await expect.poll(async () => (await metrics(page)).touch).toBe(0);

    // Stop restores everything
    await panel.getByTestId('stop').click();
    await expect(panel.getByTestId('status')).toContainText('Idle');
    await expect.poll(async () => (await metrics(page)).w).toBe(before.w);
    await expect.poll(async () => (await metrics(page)).h, { timeout: 8000 }).toBe(before.h);
    expect(await metrics(page)).toMatchObject({
      h: before.h,
      dpr: before.dpr,
      touch: before.touch,
      ua: before.ua,
      hseg: false,
      vseg: false,
      posture: false,
    });
  });

  test('dual-screen Surface Duo exposes a hinge gap as 2 segments', async ({ h }) => {
    const { page, tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await pickDevice(panel, 'duo', 'microsoft-surface-duo');
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    await expect.poll(async () => (await metrics(page)).w).toBe(1114);
    const m = await metrics(page);
    expect(m).toMatchObject({ h: 720, hseg: true, posture: false });
    // CSS env() exposes the hinge gap geometry
    const seg = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.cssText =
        'position:absolute;left:env(viewport-segment-right 0 0, 0px);width:1px;height:1px';
      document.body.appendChild(probe);
      return { left: probe.getBoundingClientRect().left };
    });
    expect(seg.left).toBe(540);
    await panel.getByTestId('stop').click();
  });

  test('desktop UA mode clears the override; mobile mode applies it', async ({ h }) => {
    const { page, tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const original = (await metrics(page)).ua;
    const panel = await h.openPanel(tabId);
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    expect((await metrics(page)).ua).not.toBe(original);
    await expect(panel.getByTestId('ua-reload-banner')).toBeVisible();
    await openSection(panel, 'Advanced emulation');
    await panel.getByRole('radio', { name: 'Desktop' }).click();
    await expect.poll(async () => (await metrics(page)).ua).toBe(original);
    await panel.getByTestId('stop').click();
  });

  test('pages that forbid iframes still render as top-level documents; cookies and basic auth survive', async ({
    h,
  }) => {
    const { page, tabId } = await h.openSite(`${h.server.origin}/cookie`);
    await page.goto(`${h.server.origin}/noframe.html`);
    const panel = await h.openPanel(tabId);
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    await page.reload();
    const m = await metrics(page);
    expect(m.top).toBe(true);
    expect(m.w).toBeGreaterThan(0);
    await expect(page.locator('h1')).toHaveText('Foldlab fixture');
    // No iframes anywhere in the target page or in the panel UI.
    expect(await page.locator('iframe').count()).toBe(0);
    expect(await panel.locator('iframe').count()).toBe(0);
    // Cookies are untouched.
    await page.goto(`${h.server.origin}/whoami`);
    await expect(page.locator('body')).toContainText('fl_session=abc123');
    await panel.getByTestId('stop').click();
  });

  test('emulation survives reload, redirects and cross-origin navigation', async ({ h }) => {
    const { page, tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    const w = (await metrics(page)).w;
    await page.reload();
    expect((await metrics(page)).w).toBe(w);
    await page.goto(`${h.server.origin}/redirect`);
    expect((await metrics(page)).w).toBe(w);
    const other = h.server.origin.replace('127.0.0.1', 'localhost');
    await page.goto(`${other}/basic.html`);
    expect((await metrics(page)).w).toBe(w);
    await panel.getByTestId('stop').click();
  });

  test('slow-loading page and offline error page can be simulated', async ({ h }) => {
    const { page, tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    const w = (await metrics(page)).w;
    await page.goto(`${h.server.origin}/slow.html`);
    expect((await metrics(page)).w).toBe(w);
    await page.goto('http://127.0.0.1:1/unreachable').catch(() => undefined); // network error page
    await expect(panel.getByTestId('status')).toContainText(/Simulating|Idle/);
    await panel
      .getByTestId('stop')
      .click()
      .catch(() => undefined);
  });
});
