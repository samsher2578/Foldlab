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
