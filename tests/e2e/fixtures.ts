import {
  test as base,
  chromium,
  expect,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
// @ts-expect-error plain ESM module without types
import { startFixtureServer } from '../fixtures/server.mjs';

export { expect };

interface Server {
  origin: string;
  close: () => Promise<void>;
}

export interface Harness {
  server: Server;
  context: BrowserContext;
  sw: Worker;
  extId: string;
  /** Open a fixture page in a new tab; returns page and Chrome tab id. */
  openSite: (url: string) => Promise<{ page: Page; tabId: number }>;
  /** Open the side panel UI (as a tab) targeting a given tab id. */
  openPanel: (tabId: number) => Promise<Page>;
  tabIdOf: (page: Page) => Promise<number>;
  userDataDir: string;
}

let tabCounter = 0;

export const test = base.extend<{ h: Harness }>({
  // eslint-disable-next-line no-empty-pattern
  h: async ({}, use) => {
    const server: Server = await startFixtureServer();
    const dist = path.resolve('dist');
    const userDataDir = mkdtempSync(path.join(tmpdir(), 'foldlab-e2e-'));
    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: [
        `--disable-extensions-except=${dist}`,
        `--load-extension=${dist}`,
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--disable-background-timer-throttling',
        '--remote-debugging-port=0',
      ],
      viewport: null, // no Playwright emulation: it would share (and be cleared by) the page's emulation state
    });
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    const extId = new URL(sw.url()).host;

    const tabIdOf = async (page: Page) => {
      const url = page.url();
      const id = await sw.evaluate(
        async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id,
        url,
      );
      if (typeof id !== 'number') throw new Error(`tab for ${url} not found`);
      return id;
    };
    const h: Harness = {
      server,
      context,
      sw,
      extId,
      tabIdOf,
      userDataDir,
      async openSite(url) {
        const page = await context.newPage();
        // Unique query so tabs can be told apart by URL even when several load the same fixture.
        await page.goto(url + (url.includes('?') ? '&' : '?') + `tab=${++tabCounter}`);
        return { page, tabId: await tabIdOf(page) };
      },
      async openPanel(tabId) {
        const panel = await context.newPage();
        await panel.goto(`chrome-extension://${extId}/sidepanel.html?tabId=${tabId}`);
        await panel.waitForSelector('[data-testid="status"]');
        return panel;
      },
    };
    await use(h);
    await context.close();
    await server.close();
  },
});

/** Open the compact device picker, search, and choose a device. */
export async function pickDevice(panel: Page, query: string, id: string): Promise<void> {
  await panel.getByTestId('device-trigger').click();
  await panel.getByTestId('device-search').fill(query);
  await panel.getByTestId(`device-${id}`).first().click();
}

/** Expand a collapsible panel section if it is closed (never toggles an open one shut). */
export async function openSection(panel: Page, title: string): Promise<void> {
  const summary = panel.locator('details.section > summary', { hasText: title });
  const open = await summary.evaluate((el) => (el.parentElement as HTMLDetailsElement).open);
  if (!open) await summary.click();
}
