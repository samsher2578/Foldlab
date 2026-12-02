import type { Page } from '@playwright/test';
import { BUILT_IN_DEVICES } from '../../src/devices/profiles';
import { browserCdp } from './cdp-browser';
import { expect, openSection, pickDevice, test, type Harness } from './fixtures';

const dims = async (p: Page) => {
  await p.bringToFront();
  return p.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
};

/** Does THIS extension hold a debugger session for the tab? (getTargets().attached also counts Playwright.) */
const ownDebuggerAttached = (h: Harness, tabId: number) =>
  h.sw.evaluate(async (id) => {
    try {
      await chrome.debugger.sendCommand({ tabId: id }, 'Runtime.evaluate', { expression: '0' });
      return true;
    } catch {
      return false;
    }
  }, tabId);

async function startOn(h: Harness, url: string, deviceSearch: string, deviceId: string) {
  const { page, tabId } = await h.openSite(url);
  const baseline = (await dims(page)).w;
  const panel = await h.openPanel(tabId);
  await pickDevice(panel, deviceSearch, deviceId);
  await panel.getByTestId('start').click();
  await expect(panel.getByTestId('status')).toContainText('Simulating');
  return { page, tabId, panel, baseline };
}

test.describe('screenshots', () => {
  test('current, folded and unfolded captures at device resolution; state is restored; A/B compare shows', async ({
    h,
  }) => {
    const { page, panel } = await startOn(
      h,
      `${h.server.origin}/basic.html`,
      'fold5',
      'samsung-galaxy-z-fold5',
    );
    await openSection(panel, 'Screenshots');
    await panel.getByTestId('shot-resolution').selectOption('native');
    await panel.getByTestId('shot-capture').click();
    await expect(panel.getByTestId('shot-item')).toHaveCount(1);
    const first = await panel.getByTestId('shot-dims').first().innerText();
    const m = /(\d+)×(\d+) px/.exec(first);
    expect(m).not.toBeNull();
    expect(Math.abs(Number(m![1]) - 1811)).toBeLessThanOrEqual(2); // 690 CSS px * 2.625
    expect(Math.abs(Number(m![2]) - 2176)).toBeLessThanOrEqual(2); // 829 * 2.625

    await panel.getByTestId('shot-mode').selectOption('folded');
    await panel.getByTestId('shot-capture').click();
    await expect(panel.getByTestId('shot-item')).toHaveCount(2);
    const folded = await panel.getByTestId('shot-dims').first().innerText();
    const fm = /(\d+)×(\d+) px/.exec(folded)!;
    expect(Math.abs(Number(fm[1]) - 903)).toBeLessThanOrEqual(2); // 344 * 2.625
    // the temporary folded switch was reverted
    expect((await dims(page)).w).toBe(690);

    await panel.getByRole('button', { name: 'Set as baseline' }).first().click();
    await panel.getByRole('button', { name: 'Set as comparison' }).nth(1).click();
    await expect(panel.getByTestId('compare-panel')).toBeVisible();
    await expect(panel.getByTestId('error-banner')).toHaveCount(0);
    await panel.getByTestId('stop').click();
  });
});

test.describe('downloads', () => {
  test('audit report (Markdown + JSON) and screenshot PNG download locally with correct content', async ({
    h,
  }) => {
    const { panel } = await startOn(h, `${h.server.origin}/audit.html`, 'duo', 'microsoft-surface-duo');
    await openSection(panel, 'Layout audit');
    await panel.getByTestId('audit-run').click();
    await expect(panel.getByTestId('audit-summary')).toBeVisible();

    const [mdDl] = await Promise.all([
      panel.waitForEvent('download'),
      panel.getByTestId('audit-download-md').click(),
    ]);
    expect(mdDl.suggestedFilename()).toMatch(/^foldlab-audit-\d+\.md$/);
    const md = (await import('node:fs')).readFileSync(await mdDl.path(), 'utf8');
    expect(md).toContain('# Foldlab layout audit');
    expect(md).toContain('SIMULATED');
    expect(md).toContain('Microsoft Surface Duo');
    expect(md).toContain('#hinge-btn');

    const [jsonDl] = await Promise.all([
      panel.waitForEvent('download'),
      panel.getByTestId('audit-download-json').click(),
    ]);
    const json = JSON.parse((await import('node:fs')).readFileSync(await jsonDl.path(), 'utf8'));
    expect(json).toMatchObject({ generator: 'Foldlab', simulated: true });
    expect(json.result.issues.length).toBeGreaterThan(3);

    await openSection(panel, 'Screenshots');
    await panel.getByTestId('shot-resolution').selectOption('native');
    await panel.getByTestId('shot-capture').click();
    await expect(panel.getByTestId('shot-item')).toHaveCount(1);
    const [pngDl] = await Promise.all([
      panel.waitForEvent('download'),
      panel.getByTestId('shot-download').click(),
    ]);
    expect(pngDl.suggestedFilename()).toMatch(/^foldlab-microsoft-surface-duo-unfolded-landscape-.*\.png$/);
    const png = (await import('node:fs')).readFileSync(await pngDl.path());
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]); // real PNG signature
    expect(png.readUInt32BE(16)).toBe(2785); // 1114 CSS px * 2.5 DPR
    await panel.getByTestId('stop').click();
  });
});

test.describe('layout audit', () => {
  test('detects measured and heuristic issues, avoids false positives, highlights and cleans up', async ({
    h,
  }) => {
    const { page, panel } = await startOn(h, `${h.server.origin}/audit.html`, 'duo', 'microsoft-surface-duo');
    await openSection(panel, 'Layout audit');
    await panel.getByTestId('audit-run').click();
    await expect(panel.getByTestId('audit-summary')).toBeVisible();

    const issues = await panel.getByTestId('audit-issue').evaluateAll((els) =>
      els.map((e) => ({
        kind: e.getAttribute('data-kind'),
        sev: e.getAttribute('data-severity'),
        text: (e as HTMLElement).innerText,
      })),
    );
    const has = (kind: string, sel?: string) =>
      issues.some((i) => i.kind === kind && (!sel || i.text.includes(sel)));
    // Fixture contains a DOM-clobbering form (input name=tagName); the audit must survive it.
    expect(has('horizontal-overflow')).toBe(true);
    expect(has('element-outside-viewport', '#wide')).toBe(true);
    expect(has('small-touch-target', '#tiny')).toBe(true);
    expect(has('hinge-obstructed-control', '#hinge-btn')).toBe(true);
    expect(issues.find((i) => i.kind === 'hinge-obstructed-control')?.sev).toBe('error');
    expect(has('clipped-text', '#clipped')).toBe(true);
    expect(has('fixed-width', '#minw')).toBe(true);
    expect(has('fixed-position', '#bar')).toBe(true);
    // False-positive guards: off-canvas nav, intentional scroller content and display:none content are not reported.
    const all = issues.map((i) => i.text).join('\n');
    expect(all).not.toContain('#offcanvas');
    expect(all).not.toContain('#scroller');
    expect(all).not.toContain('#hidden-wide');
    // Heuristics are labelled as such, measurements as measured.
    expect(all).toContain('heuristic');
    expect(all).toContain('measured');

    // Highlight + removal; the page is not otherwise modified.
    const before = await page.evaluate(
      () => document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').length,
    );
    await panel.getByText('Highlight element').first().click();
    await expect
      .poll(() => page.evaluate(() => document.querySelectorAll('[data-foldlab-overlay]').length))
      .toBe(1);
    await panel.getByText('Remove highlight').first().click();
    await expect
      .poll(() => page.evaluate(() => document.querySelectorAll('[data-foldlab-overlay]').length))
      .toBe(0);
    await panel.getByText('Highlight shown').click();
    await expect
      .poll(() => page.evaluate(() => document.querySelectorAll('[data-foldlab-overlay]').length))
      .toBe(1);
    // Stopping the simulation removes overlays and stored references.
    await panel.getByTestId('stop').click();
    await expect(panel.getByTestId('status')).toContainText('Idle');
    await expect
      .poll(() => page.evaluate(() => document.querySelectorAll('[data-foldlab-overlay]').length))
      .toBe(0);
    const after = await page.evaluate(
      () => document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').length,
    );
    expect(after).toBe(before);
    expect(await page.evaluate(() => Object.getOwnPropertySymbols(document).length)).toBe(0);
  });

  test('flat fold line (continuous display) produces heuristic, not measured, hinge findings; compare works', async ({
    h,
  }) => {
    const { panel } = await startOn(h, `${h.server.origin}/audit.html`, 'fold5', 'samsung-galaxy-z-fold5');
    await openSection(panel, 'Layout audit');
    await panel.getByRole('radio', { name: 'Half-folded' }).click();
    await openSection(panel, 'Advanced emulation');
    await expect.poll(async () => panel.getByTestId('device-info').innerText()).toContain('fold line');
    await panel.getByTestId('audit-run').click();
    await expect(panel.getByTestId('audit-summary')).toBeVisible();
    const hinge = await panel
      .locator('[data-testid="audit-issue"][data-kind^="hinge"]')
      .evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText));
    for (const t of hinge) expect(t).not.toContain('hinge gap');
    await panel.getByTestId('audit-compare').click();
    await expect(panel.getByTestId('audit-compare-result')).toContainText('Unfolded vs folded');
    // compare restored the state afterwards
    await expect(panel.getByRole('radio', { name: 'Half-folded' })).toHaveAttribute('aria-checked', 'true');
    await panel.getByTestId('stop').click();
  });

  test('webflow diagnostics are optional and only reported for Webflow sites', async ({ h }) => {
    const { panel } = await startOn(h, `${h.server.origin}/webflow.html`, 'pixel fold', 'google-pixel-fold');
    await openSection(panel, 'Layout audit');
    await panel.getByTestId('audit-run').click();
    await expect(panel.getByTestId('webflow-info')).toContainText('Webflow site detected');
    await panel.getByTestId('stop').click();
    const { panel: p2 } = await startOn(
      h,
      `${h.server.origin}/basic.html`,
      'pixel fold',
      'google-pixel-fold',
    );
    await openSection(p2, 'Layout audit');
    await p2.getByTestId('audit-run').click();
    await expect(p2.getByTestId('audit-summary')).toBeVisible();
    await expect(p2.getByTestId('webflow-info')).toHaveCount(0);
  });
});

test.describe('preferences, errors, lifecycle', () => {
  test('favorites, recents, theme and custom devices persist across panel reloads', async ({ h }) => {
    const { tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    await panel.getByTestId('device-trigger').click();
    await panel.getByLabel('Add Galaxy Z Flip5 to favorites').first().click();
    await panel.getByTestId('device-samsung-galaxy-z-flip5').first().click();
    await openSection(panel, 'Settings');
    await panel.getByTestId('theme-select').selectOption('dark');
    await expect(panel.locator('html')).toHaveAttribute('data-theme', 'dark');
    await openSection(panel, 'Advanced emulation');
    await panel.getByText('Add a custom device…').click();
    await panel.getByTestId('custom-name').fill('My Lab Fold');
    await panel.getByTestId('custom-save').click();
    await expect(panel.getByTestId('device-info')).toContainText('My Lab Fold');

    await panel.reload();
    await panel.waitForSelector('[data-testid="status"]');
    await expect(panel.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(panel.getByTestId('device-trigger')).toContainText('My Lab Fold'); // last device persisted
    await panel.getByTestId('device-trigger').click();
    await expect(panel.getByLabel('Remove Galaxy Z Flip5 from favorites').first()).toBeVisible();
    await expect(panel.getByTestId('recent-devices')).toContainText('Galaxy Z Flip5');
    await panel.getByTestId('filter-favorites').click();
    await expect(panel.getByTestId('device-count')).toHaveText(`1 of ${BUILT_IN_DEVICES.length + 1}`);
    await panel.getByTestId('device-trigger').click(); // close
    // invalid custom device is rejected with a helpful message
    await openSection(panel, 'Advanced emulation');
    await panel.getByText('Add a custom device…').click();
    await panel.getByTestId('custom-name').fill('Bad');
    await panel.getByTestId('custom-main-w').fill('10');
    await panel.getByTestId('custom-save').click();
    await expect(panel.getByTestId('custom-errors')).toContainText('CSS size');
  });

  test('restricted pages disable Start with an explanation; invalid URL and viewport inputs show errors', async ({
    h,
  }) => {
    const { tabId } = await h.openSite(`${h.server.origin}/basic.html`);
    const panel = await h.openPanel(tabId);
    // The extension's own page is a restricted target.
    const restrictedTabId = await h.tabIdOf(panel);
    const panel2 = await h.openPanel(restrictedTabId);
    await expect(panel2.getByTestId('restricted-banner')).toBeVisible();
    await expect(panel2.getByTestId('start')).toBeDisabled();

    await panel.getByTestId('url-input').fill('javascript:alert(1)');
    await panel.getByTestId('url-go').click();
    await expect(panel.getByTestId('error-banner')).toContainText('Only http and https');
    await panel.getByTestId('url-input').fill('not a url');
    await panel.getByTestId('url-go').click();
    await expect(panel.getByTestId('error-banner')).toContainText('spaces');

    await panel.getByTestId('start').click();
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    await openSection(panel, 'Advanced emulation');
    await panel.getByTestId('vp-w').fill('50');
    await panel.getByTestId('vp-h').fill('50');
    await panel.getByTestId('vp-apply').click();
    await expect(panel.getByTestId('vp-error')).toContainText('between 100 and 4000');
    await panel.getByTestId('stop').click();
  });

  test('URL navigation from the panel works and keeps the simulation', async ({ h }) => {
    const { page, panel } = await startOn(
      h,
      `${h.server.origin}/basic.html`,
      'fold5',
      'samsung-galaxy-z-fold5',
    );
    await panel.getByTestId('url-input').fill(`${h.server.origin.replace('http://', '')}/basic.html?nav=1`);
    await panel.getByTestId('url-go').click();
    await expect.poll(async () => page.url()).toContain('nav=1');
    await page.waitForLoadState();
    expect((await dims(page)).w).toBe(690);
    await panel.getByTestId('stop').click();
  });

  test('multiple tabs are isolated and closing a simulated tab ends only its session', async ({ h }) => {
    const a = await startOn(h, `${h.server.origin}/basic.html`, 'fold5', 'samsung-galaxy-z-fold5');
    const b = await startOn(h, `${h.server.origin}/basic.html`, 'razr 50 ultra', 'motorola-razr-50-ultra');
    const untouched = await h.openSite(`${h.server.origin}/basic.html`);
    expect((await dims(a.page)).w).toBe(690);
    expect((await dims(b.page)).w).toBe(411); // 1080/2.625 = 411.4
    expect((await dims(untouched.page)).w).toBe(a.baseline); // a tab that was never simulated is untouched
    const sessions = await h.sw.evaluate(async () =>
      ((await chrome.storage.session.get('foldlab:sessions'))['foldlab:sessions'] as { tabId: number }[])
        .map((s) => s.tabId)
        .sort(),
    );
    expect(sessions).toEqual([a.tabId, b.tabId].sort());
    await b.page.close();
    await expect
      .poll(() =>
        h.sw.evaluate(
          async () =>
            ((await chrome.storage.session.get('foldlab:sessions'))['foldlab:sessions'] as unknown[]).length,
        ),
      )
      .toBe(1);
    expect((await dims(a.page)).w).toBe(690);
    await a.panel.getByTestId('stop').click();
  });

  test('rapid device and fold switching coalesces to the final state with exactly one attach; repeated start/stop leaves nothing behind', async ({
    h,
  }) => {
    const { page, panel, tabId } = await startOn(
      h,
      `${h.server.origin}/basic.html`,
      'fold5',
      'samsung-galaxy-z-fold5',
    );
    const ids = [
      'google-pixel-fold',
      'oneplus-open',
      'samsung-galaxy-z-flip5',
      'microsoft-surface-duo',
      'samsung-galaxy-z-fold4',
    ];
    // Fire 30 updates back-to-back from the panel (device, fold and rotation), without awaiting any of them.
    const errors = await panel.evaluate(
      async ({ tabId, ids }) => {
        const folds = ['folded', 'half-folded', 'unfolded'];
        const calls: Promise<{ ok: boolean }>[] = [];
        for (let i = 0; i < 30; i++) {
          const patch =
            i % 3 === 0
              ? { profileId: ids[i % ids.length] }
              : i % 3 === 1
                ? { fold: folds[i % 3] }
                : { orientation: i % 2 ? 'landscape' : 'portrait' };
          calls.push(chrome.runtime.sendMessage({ type: 'update', tabId, patch }));
        }
        const res = await Promise.all(calls);
        return res.filter((r) => !r.ok).length;
      },
      { tabId, ids },
    );
    expect(errors).toBe(0);
    await pickDevice(panel, 'fold6', 'samsung-galaxy-z-fold6');
    await panel.getByRole('radio', { name: 'Unfolded' }).click();
    await panel.getByRole('radio', { name: 'Portrait' }).click();
    // Fold6 main per the Chrome DevTools preset: 744x860
    await expect.poll(async () => (await dims(page)).w).toBe(744);
    await expect(panel.getByTestId('error-banner')).toHaveCount(0);
    expect(await ownDebuggerAttached(h, tabId)).toBe(true);
    for (let i = 0; i < 4; i++) {
      await panel.getByTestId('stop').click();
      await expect(panel.getByTestId('status')).toContainText('Idle');
      await panel.getByTestId('start').click();
      await expect(panel.getByTestId('status')).toContainText('Simulating');
    }
    await panel.getByTestId('stop').click();
    await expect(panel.getByTestId('status')).toContainText('Idle');
    expect(await ownDebuggerAttached(h, tabId)).toBe(false);
  });

  test('service worker suspension: session is rehydrated and still controllable', async ({ h }) => {
    const { page, panel, tabId, baseline } = await startOn(
      h,
      `${h.server.origin}/basic.html`,
      'fold5',
      'samsung-galaxy-z-fold5',
    );
    const cdp = await browserCdp(h.userDataDir);
    const { targetInfos } = await cdp.send<{
      targetInfos: { targetId: string; type: string; url: string }[];
    }>('Target.getTargets');
    const pg = targetInfos.find((t) => t.type === 'page' && t.url.includes('basic.html'))!;
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
      targetId: pg.targetId,
      flatten: true,
    });
    await cdp.send('ServiceWorker.enable', {}, sessionId);
    await cdp.send('ServiceWorker.stopAllWorkers', {}, sessionId);
    await expect
      .poll(
        async () =>
          (await cdp.send<{ targetInfos: { type: string }[] }>('Target.getTargets')).targetInfos.filter(
            (t) => t.type === 'service_worker',
          ).length,
      )
      .toBe(0);
    // The next message wakes a fresh worker which must rebuild its state from chrome.storage.session.
    await panel.getByRole('radio', { name: 'Folded', exact: true }).click();
    await expect.poll(async () => (await dims(page)).w).toBe(344);
    await expect(panel.getByTestId('status')).toContainText('Simulating');
    await panel.getByTestId('stop').click();
    await expect(panel.getByTestId('status')).toContainText('Idle');
    await expect.poll(async () => (await dims(page)).w).toBe(baseline);
    expect(tabId).toBeGreaterThan(0);
    cdp.close();
  });
});

test.describe('visual and accessibility QA', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [280, 340, 420, 640]) {
      test(`panel renders without overflow or clipped controls: ${theme} @ ${width}px`, async ({
        h,
      }, info) => {
        const { tabId } = await h.openSite(`${h.server.origin}/basic.html`);
        const panel = await h.openPanel(tabId);
        await panel.setViewportSize({ width, height: 900 });
        await panel.emulateMedia({ colorScheme: theme });
        await panel.getByTestId('start').click();
        await expect(panel.getByTestId('status')).toContainText('Simulating');
        for (const t of ['Layout audit', 'Screenshots', 'Settings'])
          await panel.getByText(t, { exact: true }).click();
        await panel.getByTestId('audit-run').click();
        await expect(panel.getByTestId('audit-summary')).toBeVisible();
        const overflow = await panel.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
        }));
        expect(overflow.sw).toBeLessThanOrEqual(overflow.cw);
        // Every interactive element has an accessible name.
        const unnamed = await panel.evaluate(() =>
          [...document.querySelectorAll('button, input, select')]
            .filter((el) => {
              const e = el as HTMLInputElement;
              const label =
                e.getAttribute('aria-label') ||
                e.title ||
                (e.labels && e.labels.length ? 'label' : '') ||
                (e.textContent || '').trim() ||
                e.getAttribute('placeholder') ||
                '';
              return !label;
            })
            .map((el) => el.outerHTML.slice(0, 80)),
        );
        expect(unnamed).toEqual([]);
        await panel.screenshot({ path: `test-results/visual/panel-${theme}-${width}.png`, fullPage: true });
        info.annotations.push({
          type: 'screenshot',
          description: `test-results/visual/panel-${theme}-${width}.png`,
        });
        await panel.getByTestId('stop').click();
      });
    }
  }
});
