import { expect, type Locator, type Page, test } from '@playwright/test';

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

/** Points of the element, near each corner and in its centre, that another element would receive. */
function coveredPoints(target: Locator): Promise<string[]> {
  return target.evaluate((element) => {
    element.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const box = element.getBoundingClientRect();
    const points = [
      [box.left + box.width / 2, box.top + box.height / 2],
      [box.left + 4, box.top + 4],
      [box.right - 4, box.top + 4],
      [box.left + 4, box.bottom - 4],
      [box.right - 4, box.bottom - 4],
    ];
    return points.flatMap(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return hit && element.contains(hit)
        ? []
        : [
            `${element.textContent?.trim()} at ${Math.round(x)},${Math.round(y)}: ${hit?.className}`,
          ];
    });
  });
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
              await openFixture(page, route, { planningScenario: 'long-list' });
              await selectItem(page, page.locator('#main-content [data-keyboard-item]').first());

              await summary(page).tap();
              await expect(more(page)).toHaveAttribute('open');
              const links = more(page).locator('.pc-mobile-more__sheet a');
              const count = await links.count();
              expect(count).toBeGreaterThan(10);
              const covered: string[] = [];
              for (let index = 0; index < count; index += 1)
                covered.push(...(await coveredPoints(links.nth(index))));
              expect(covered).toEqual([]);

              await page.keyboard.press('c');
              await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
              await page.keyboard.press('c');
              expect(await clipboard(page)).toBe(UNTOUCHED);
              await expect(selectionBar(page)).toBeAttached();

              const last = links.last();
              const href = await last.getAttribute('href');
              await last.tap();
              await expect(page).toHaveURL(new RegExp(`${href?.replaceAll('/', '\\/')}$`, 'u'));
              expect(await clipboard(page)).toBe(UNTOUCHED);
              await expectReleased(page);
            });
      });
    }

    test('reaches the first and the last destination by keyboard', async ({ page }) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.setViewportSize(SIZES[1]);
      await openFixture(page, '#/list', { planningScenario: 'long-list' });
      await selectItem(page, page.locator('.pc-list [data-keyboard-item]').first());
      await summary(page).focus();
      await page.keyboard.press('Enter');
      await expect(more(page)).toHaveAttribute('open');
      const links = more(page).locator('.pc-mobile-more__sheet a');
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
      await links.last().focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new RegExp(`${reached.at(-1)?.replaceAll('/', '\\/')}$`, 'u'));
      expect(await clipboard(page)).toBe(UNTOUCHED);
      await expectReleased(page);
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
  });
}
