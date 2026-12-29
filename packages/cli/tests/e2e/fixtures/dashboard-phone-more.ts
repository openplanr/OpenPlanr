import { expect, type Locator, type Page, test } from '@playwright/test';
import { coveredPoints } from './dashboard-hit-test.js';

type OpenFixture = (
  page: Page,
  route: string,
  options?: Readonly<Record<string, string>>,
) => Promise<void>;

const SIZES = [
  { width: 390, height: 844 },
  { width: 390, height: 560 },
  { width: 568, height: 320 },
] as const;
const UNTOUCHED = 'clipboard before More';

const more = (page: Page) => page.locator('.pc-mobile-more');
const summary = (page: Page) => page.locator('.pc-mobile-more > summary');
const column = (page: Page) => page.locator('.pc-shell__column');
const selectionBar = (page: Page) => page.locator('.pc-selection-bar');

const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

/** Selects one item and closes the inspector sheet that the tap opens. */
async function selectItem(page: Page, item: Locator): Promise<void> {
  await item.tap();
  await expect(selectionBar(page)).toBeVisible();
  // On a very short screen the bar appears under the finger, and the tap opens no sheet.
  if ((page.viewportSize()?.height ?? 0) > 400) {
    await page.getByRole('button', { name: 'Close inspector' }).tap();
    await expect(page.locator('.pc-inspector-sheet')).toHaveCount(0);
  }
  await page.evaluate((text) => navigator.clipboard.writeText(text), UNTOUCHED);
}

async function expectReleased(page: Page): Promise<void> {
  await expect(more(page)).not.toHaveAttribute('open');
  await expect(column(page)).not.toHaveAttribute('inert');
}

/** The open phone More sheet owns every tap and key; the selection behind it only waits. */
export function registerPhoneMoreBrowserTests(openFixture: OpenFixture): void {
  test.describe('phone More sheet over a selection', () => {
    test.use({ hasTouch: true });

    for (const route of ['#/list', '#/board'] as const) {
      test(`keeps every destination clear of the selection bar on ${route}`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        for (const theme of ['light', 'dark'] as const)
          for (const size of SIZES)
            await test.step(`${theme} ${size.width}x${size.height}`, async () => {
              await page.emulateMedia({ colorScheme: theme });
              await page.setViewportSize(size);
              await openFixture(page, route, { planningScenario: 'long-list', theme });
              await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
              await selectItem(page, page.locator('#main-content [data-keyboard-item]').first());

              await summary(page).tap();
              await expect(more(page)).toHaveAttribute('open');
              const links = more(page).locator('.pc-mobile-more__sheet a');
              const count = await links.count();
              expect(count).toBeGreaterThan(10);
              const covered: string[] = [];
              for (let index = 0; index < count; index += 1) {
                await links.nth(index).scrollIntoViewIfNeeded();
                covered.push(...(await coveredPoints(links.nth(index))));
              }
              expect(covered).toEqual([]);

              await page.keyboard.press('c');
              await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
              await page.keyboard.press('c');
              expect(await clipboard(page)).toBe(UNTOUCHED);
              await expect(selectionBar(page)).toBeAttached();

              for (const link of [links.last(), links.first()]) {
                if ((await more(page).getAttribute('open')) === null) await summary(page).tap();
                const href = await link.getAttribute('href');
                await link.tap();
                await expect(page).toHaveURL(new RegExp(`${href?.replaceAll('/', '\\/')}$`, 'u'));
                expect(await clipboard(page)).toBe(UNTOUCHED);
                await expectReleased(page);
              }
            });
      });
    }

    test('reaches the first and the last destination by keyboard', async ({ page }) => {
      test.setTimeout(120_000);
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      for (const theme of ['light', 'dark'] as const)
        for (const size of SIZES)
          await test.step(`${theme} ${size.width}x${size.height}`, async () => {
            await page.emulateMedia({ colorScheme: theme });
            await page.setViewportSize(size);
            await openFixture(page, '#/list', { planningScenario: 'long-list', theme });
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
            await selectItem(page, page.locator('.pc-list [data-keyboard-item]').first());
            const links = more(page).locator('.pc-mobile-more__sheet a');
            await summary(page).focus();
            await page.keyboard.press('Enter');
            await expect(more(page)).toHaveAttribute('open');
            const reached: string[] = [];
            for (let step = 0; step < 40; step += 1) {
              await page.keyboard.press('Tab');
              const focused = more(page).locator('.pc-mobile-more__sheet a:focus');
              if ((await focused.count()) === 0) {
                if (reached.length > 0) break;
                continue;
              }
              expect(await coveredPoints(focused)).toEqual([]);
              reached.push((await focused.getAttribute('href')) ?? '');
            }
            expect(reached).toEqual(
              await links.evaluateAll((all) => all.map((link) => link.getAttribute('href'))),
            );
            for (const link of [links.last(), links.first()]) {
              if ((await more(page).getAttribute('open')) === null) {
                await summary(page).focus();
                await page.keyboard.press('Enter');
              }
              const href = await link.getAttribute('href');
              await link.focus();
              await page.keyboard.press('Enter');
              await expect(page).toHaveURL(new RegExp(`${href?.replaceAll('/', '\\/')}$`, 'u'));
              expect(await clipboard(page)).toBe(UNTOUCHED);
              await expectReleased(page);
            }
          });
    });

    test('gives the page and its selection back when More closes', async ({ page }) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.setViewportSize(SIZES[0]);
      await openFixture(page, '#/list', { planningScenario: 'long-list' });
      const row = page.locator('.pc-list [data-keyboard-item]').first();
      await selectItem(page, row);
      const copy = selectionBar(page).locator('.pc-selection-bar__copy');

      await test.step('by Escape, wherever focus is', async () => {
        for (const focusLost of [false, true]) {
          await summary(page).tap();
          await expect(column(page)).toHaveAttribute('inert');
          if (focusLost)
            await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await page.keyboard.press('Escape');
          await expectReleased(page);
          await expect(summary(page)).toBeFocused();
          await expect(selectionBar(page)).toBeVisible();
          expect(await clipboard(page)).toBe(UNTOUCHED);
        }
        expect(await coveredPoints(copy)).toEqual([]);
        await copy.tap();
        const id = await row.getAttribute('data-keyboard-item');
        await expect.poll(() => clipboard(page)).toBe(`/planr:ship ${id}`);
      });

      await test.step('by its own control', async () => {
        await summary(page).tap();
        await expect(column(page)).toHaveAttribute('inert');
        await summary(page).tap();
        await expectReleased(page);
      });

      await test.step('by the page it is on, in the bottom bar', async () => {
        for (const [route, name] of [
          ['#/list', 'List'],
          ['#/operate/today', 'Operate'],
        ] as const) {
          if (route !== '#/list') await openFixture(page, route);
          await summary(page).tap();
          await expect(column(page)).toHaveAttribute('inert');
          await page.locator('.pc-mobile-nav > a').filter({ hasText: name }).tap();
          await expectReleased(page);
          await expect(page).toHaveURL(new RegExp(`${route.replaceAll('/', '\\/')}$`, 'u'));
        }
        await openFixture(page, '#/list', { planningScenario: 'long-list' });
        await selectItem(page, row);
      });

      await test.step('in the same tap, not a moment later', async () => {
        await summary(page).tap();
        await expect(column(page)).toHaveAttribute('inert');
        const inert = await summary(page).evaluate(async (control: HTMLElement) => {
          control.click();
          // React commits in a microtask; the native toggle event needs a new task.
          await Promise.resolve();
          return document.querySelector('.pc-shell__column')?.hasAttribute('inert');
        });
        expect(inert).toBe(false);
      });

      await test.step('by opening and closing the inspector from the sheet', async () => {
        await summary(page).tap();
        const show = more(page).getByRole('button', { name: 'Show inspector' });
        await show.tap();
        await expect(page.locator('.pc-inspector-sheet')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('.pc-inspector-sheet')).toHaveCount(0);
        await expect(show).toBeFocused();
        await page.keyboard.press('Escape');
        await expectReleased(page);
      });

      await test.step('by a resize to desktop width and back', async () => {
        await summary(page).tap();
        await expect(column(page)).toHaveAttribute('inert');
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(more(page)).toHaveCount(0);
        await expect(column(page)).not.toHaveAttribute('inert');
        await page.locator('.pc-list [data-keyboard-item]').nth(1).click();
        await expect(selectionBar(page)).toBeVisible();
        await page.setViewportSize(SIZES[0]);
        await expectReleased(page);
      });
    });

    for (const width of [390, 599])
      test(`closes when the browser goes back at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await openFixture(page, '#/list', { planningScenario: 'long-list' });
        const visit = async (hash: string) => {
          await page.evaluate((next) => {
            window.location.hash = next;
          }, hash);
          await expect(more(page)).not.toHaveAttribute('open');
        };
        for (const [from, to] of [
          ['#/list', '#/board'],
          ['#/overview', '#/operate/today'],
          ['#/detail/T-001', '#/detail/T-002'],
        ] as const)
          await test.step(`${to} to ${from}`, async () => {
            await visit(from);
            await visit(to);
            await summary(page).tap();
            await expect(column(page)).toHaveAttribute('inert');
            await page.goBack();
            await expectReleased(page);
          });
      });
  });
}
