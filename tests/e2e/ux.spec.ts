import { expect, openSection, pickDevice, test } from './fixtures';

test.describe('panel UX (0.3.0)', () => {
  test('onboarding is shown once, dismissible, persisted, and reachable again from Help', async ({ h }) => {
    const { tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await expect(panel.getByTestId('onboarding')).toBeVisible();
    await panel.getByTestId('onboarding-dismiss').click();
    await expect(panel.getByTestId('onboarding')).toHaveCount(0);
    const again = await h.openPanel(tabId);
    await expect(again.getByTestId('section-help')).toBeVisible();
    await expect(again.getByTestId('onboarding')).toHaveCount(0);
    await openSection(again, 'Help');
    await again.getByTestId('show-intro').click();
    await expect(again.getByTestId('onboarding')).toBeVisible();
  });

  test('audit issues offer Copy selector; closing the audit section removes page highlights', async ({
    h,
  }) => {
    const { page, tabId } = await h.openSite(`${h.server.origin}/audit.html`);
    const panel = await h.openPanel(tabId);
    await pickDevice(panel, 'duo', 'microsoft-surface-duo');
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    await openSection(panel, 'Layout audit');
    await panel.getByTestId('audit-run').click();
    await expect(panel.getByTestId('audit-summary')).toBeVisible();
    const issue = panel.getByTestId('audit-issue').first();
    await expect(issue.getByTestId('audit-copy-selector')).toBeVisible();
    await panel.getByText('Highlight element').first().click();
    await page.bringToFront();
    await expect
      .poll(() => page.evaluate(() => !!document.querySelector('[data-foldlab-overlay]')))
      .toBe(true);
    // close the audit section
    await panel.locator('details.section > summary', { hasText: 'Layout audit' }).click();
    await expect
      .poll(() => page.evaluate(() => !!document.querySelector('[data-foldlab-overlay]')))
      .toBe(false);
  });
});

test.describe('breakpoint tags', () => {
  test('tags switch between mobile, fold, tablet and desktop and apply the viewport to the tab', async ({
    h,
  }) => {
    const { page, tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await expect(panel.getByTestId('bp-fold')).toHaveAttribute('aria-pressed', 'true');
    await panel.getByTestId('bp-mobile').click();
    await expect(panel.getByTestId('fold-seg')).toHaveCount(0); // single screen: no fold switch
    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    const probe = () =>
      page.evaluate(() => ({ w: innerWidth, touch: navigator.maxTouchPoints > 0, ua: navigator.userAgent }));
    await expect.poll(async () => (await probe()).w).toBe(402);
    expect(await probe()).toMatchObject({ touch: true, ua: expect.stringContaining('iPhone') });
    await panel.getByTestId('bp-desktop').click();
    await expect.poll(async () => (await probe()).w).toBe(1280);
    expect((await probe()).touch).toBe(false);
    expect((await probe()).ua).not.toContain('Mobile');
    await panel.getByTestId('bp-tablet').click();
    await expect.poll(async () => (await probe()).w).toBe(656);
    expect(await probe()).toMatchObject({ touch: true, ua: expect.stringContaining('iPad') });
    await panel.getByTestId('quick-samsung-galaxy-tab-s9').click();
    await expect.poll(async () => (await probe()).w).toBe(640);
    await panel.getByTestId('bp-fold').click();
    await expect(panel.getByTestId('fold-seg')).toBeVisible();
    await expect.poll(async () => (await probe()).w).not.toBe(640);
    await panel.getByTestId('quick-samsung-galaxy-z-fold8').click();
    await expect.poll(async () => (await probe()).w).toBe(704);
    await expect(panel.getByTestId('error-banner')).toHaveCount(0);
    await panel.getByTestId('stop').click();
  });
});

test.describe('guide', () => {
  test('is the last section and explains the panel, with the installed version', async ({ h }) => {
    const { tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await expect(panel.locator('details.section > summary').last()).toHaveText('Guide');
    await openSection(panel, 'Guide');
    await expect(panel.getByTestId('guide')).toContainText('Quick start');
    await expect(panel.getByTestId('guide-version')).toHaveText('Foldlab version 0.5.1');
  });
});
