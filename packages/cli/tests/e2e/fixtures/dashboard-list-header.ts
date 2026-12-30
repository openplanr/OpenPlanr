import { expect, type Locator, type Page, test } from '@playwright/test';
import { coveredPoints } from './dashboard-hit-test.js';

type OpenFixture = (
  page: Page,
  route: string,
  options?: Readonly<Record<string, string>>,
) => Promise<void>;
type Panel = 'navigation' | 'sidebar';

const VIEWS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
] as const;
const PINNED: readonly (readonly Panel[])[] = [
  [],
  ['navigation'],
  ['sidebar'],
  ['navigation', 'sidebar'],
];

const header = (page: Page) => page.locator('.pc-list thead > tr').first();
/** Select-all and every sort heading. */
const controls = (page: Page) => header(page).locator('.pc-list__check, .pc-table__sort');

async function setPinned(page: Page, panel: Panel, pinned: boolean): Promise<void> {
  const slot = page.locator(`[data-chrome-slot="${panel}"]`);
  const pin = slot.getByRole('button', { name: `Pin ${panel}` });
  if ((await slot.getAttribute('data-open')) !== 'true') {
    if (!pinned) return;
    await page.keyboard.press(panel === 'sidebar' ? 'Alt+BracketRight' : 'Alt+BracketLeft');
    await expect(slot).toHaveAttribute('data-open', 'true');
  }
  if ((await pin.getAttribute('aria-pressed')) !== String(pinned)) await pin.click();
  if (pinned) return expect(pin).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(slot).not.toHaveAttribute('data-open', 'true');
}

/** Pins exactly these panels; false when they leave no room for the table, which then has no header. */
async function pinWithTable(page: Page, pinned: readonly Panel[], wide = true): Promise<boolean> {
  for (const panel of ['navigation', 'sidebar'] as const)
    await setPinned(page, panel, pinned.includes(panel));
  const list = page.locator('.pc-list');
  if (wide && pinned.length === 0) {
    await expect(list).toHaveAttribute('data-list-layout', 'desktop');
    return true;
  }
  // The List picks its layout from its own width, a few frames after a panel moves.
  return list.evaluate(async (element) => {
    let layout = element.getAttribute('data-list-layout');
    for (let steady = 0; steady < 10; steady += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const next = element.getAttribute('data-list-layout');
      if (next !== layout) steady = 0;
      layout = next;
    }
    return layout === 'desktop';
  });
}

function scrollTo(page: Page, share: number): Promise<void> {
  return page.locator('.pc-shell__scroll').evaluate(async (scroller, position) => {
    scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * position;
    for (let frame = 0; frame < 3; frame += 1)
      await new Promise((resolve) => requestAnimationFrame(resolve));
  }, share);
}

/** Visible chrome slots that overlap the element. */
function overlappingChrome(target: Locator): Promise<string[]> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return Array.from(
      document.querySelectorAll<HTMLElement>('.canvas-chrome-root [data-chrome-slot]'),
    )
      .filter(
        (slot) =>
          !slot.hidden &&
          !slot.inert &&
          getComputedStyle(slot).visibility !== 'hidden' &&
          slot.dataset.open !== 'false',
      )
      .filter((slot) => {
        const cover = slot.getBoundingClientRect();
        return (
          cover.width > 0 &&
          cover.left < box.right &&
          cover.right > box.left &&
          cover.top < box.bottom &&
          cover.bottom > box.top
        );
      })
      .map((slot) => slot.dataset.chromeSlot ?? '');
  });
}

async function expectHeaderClear(page: Page): Promise<void> {
  const count = await controls(page).count();
  expect(count).toBeGreaterThanOrEqual(6);
  const covered: string[] = [];
  for (let index = 0; index < count; index += 1)
    covered.push(...(await coveredPoints(controls(page).nth(index))));
  expect(covered).toEqual([]);
  expect(await overlappingChrome(header(page))).toEqual([]);
}

/** Rows that show, or would take a click, between the top of the page and the pinned header. */
function rowsAboveHeader(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const row = document.querySelector('.pc-list thead > tr');
    if (!row) throw new Error('Missing List header.');
    const box = row.getBoundingClientRect();
    const found = new Set<string>();
    for (let y = 2; y < box.top; y += 6)
      for (let x = box.left + 4; x < box.right; x += 40) {
        const item = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-keyboard-item]');
        if (item) found.add(item.dataset.keyboardItem ?? '');
      }
    return [...found];
  });
}

/** A stream that ends at once is a lost connection to the file watcher. */
async function loseLiveUpdates(page: Page): Promise<void> {
  await page.route('**/api/planning/events*', (route) =>
    route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' }),
  );
}

/** The List header stays clear of the floating controls however far the List is scrolled. */
export function registerListHeaderBrowserTests(openFixture: OpenFixture): void {
  for (const view of VIEWS) {
    test(`keeps every List heading reachable below the floating controls at ${view.width}`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(view);
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await openFixture(page, '#/list', { planningScenario: 'long-list', theme });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        for (const pinned of PINNED) {
          if (!(await pinWithTable(page, pinned))) continue;
          for (const share of [0.5, 1])
            await test.step(`${theme}, pinned: ${pinned.join() || 'none'}, at ${share}`, async () => {
              await scrollTo(page, share);
              await expectHeaderClear(page);
              expect(await rowsAboveHeader(page)).toEqual([]);
            });
        }
      }
    });
  }

  test('sorts and selects from the pinned List header by pointer and by keyboard', async ({
    page,
  }) => {
    await page.setViewportSize(VIEWS[0]);
    await openFixture(page, '#/list', { planningScenario: 'long-list' });
    const count = await controls(page).count();
    for (let index = 1; index < count; index += 1) {
      await scrollTo(page, 0.5);
      const heading = controls(page).nth(index);
      const box = await heading.boundingBox();
      if (!box) throw new Error('Missing sort heading.');
      const cell = heading.locator('xpath=ancestor::th');
      const before = await cell.getAttribute('aria-sort');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect.poll(() => cell.getAttribute('aria-sort')).not.toBe(before);
    }

    await scrollTo(page, 1);
    const selectAll = header(page).locator('.pc-list__check');
    const box = await selectAll.boundingBox();
    if (!box) throw new Error('Missing select-all.');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(selectAll.locator('input')).toBeChecked();

    await scrollTo(page, 0.5);
    await selectAll.locator('input').focus();
    for (let index = 0; index < count; index += 1) {
      expect(await overlappingChrome(page.locator(':focus'))).toEqual([]);
      expect(await coveredPoints(controls(page).nth(index))).toEqual([]);
      await page.keyboard.press('Tab');
    }
  });

  test('keeps the focused List row between the pinned header and the page end', async ({
    page,
  }) => {
    await page.setViewportSize(VIEWS[0]);
    await openFixture(page, '#/list', { planningScenario: 'long-list' });
    await scrollTo(page, 0.5);
    const focused = page.locator('.pc-list [data-keyboard-item]:focus');
    const middle = await page.evaluate(() => {
      const row = document.elementFromPoint(400, 450)?.closest<HTMLElement>('[data-keyboard-item]');
      row?.focus({ preventScroll: true });
      return row?.dataset.keyboardItem ?? '';
    });
    await expect(focused).toHaveAttribute('data-keyboard-item', middle);
    const covered: string[] = [];
    for (const key of [...Array(24).fill('ArrowUp'), ...Array(30).fill('ArrowDown')]) {
      const previous = await focused.getAttribute('data-keyboard-item');
      await page.keyboard.press(key);
      await expect(focused).not.toHaveAttribute('data-keyboard-item', previous ?? '');
      const row = await focused.boundingBox();
      const head = await header(page).boundingBox();
      if (!row || !head) throw new Error('Missing focused row or header.');
      if (row.y < head.y + head.height - 1 || row.y + row.height > VIEWS[0].height)
        covered.push(`${key} to ${row.y} under ${head.y + head.height}`);
    }
    expect(covered).toEqual([]);

    // The first and the last row stay reachable at both ends of the page.
    await scrollTo(page, 1);
    const last = page.locator('.pc-list tbody [data-keyboard-item]').last();
    expect(await coveredPoints(last.locator('.pc-list__title'))).toEqual([]);
    await scrollTo(page, 0);
    expect(
      await coveredPoints(
        page.locator('.pc-list tbody [data-keyboard-item] .pc-list__title').first(),
      ),
    ).toEqual([]);
  });

  for (const view of VIEWS)
    test(`keeps the paused-updates notice clear of the List header and the controls at ${view.width}`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(view);
      await loseLiveUpdates(page);
      const theme = view.width === 1440 ? 'light' : 'dark';
      const notice = page.locator('.pc-plane-banner');
      const retry = notice.getByRole('button', { name: 'Retry read' });
      await openFixture(page, '#/list', { planningScenario: 'long-list', theme });
      await expect(notice).toBeVisible();
      for (const pinned of PINNED)
        await test.step(`List, pinned: ${pinned.join() || 'none'}`, async () => {
          const table = await pinWithTable(page, pinned);
          expect(await overlappingChrome(notice)).toEqual([]);
          expect(await coveredPoints(retry)).toEqual([]);
          if (!table) return;
          for (const share of [0, 0.5, 1]) {
            await scrollTo(page, share);
            await expectHeaderClear(page);
          }
          // The end of the page scrolls clear of the notice.
          const last = page.locator('.pc-list tbody [data-keyboard-item]').last();
          expect(await coveredPoints(last.locator('.pc-list__check'))).toEqual([]);
        });
      for (const route of ['#/overview', '#/board', '#/graph', '#/operate/today'])
        await test.step(route, async () => {
          await openFixture(page, route, { planningScenario: 'long-list', theme });
          await expect(notice).toBeVisible();
          expect(await overlappingChrome(notice)).toEqual([]);
          expect(await coveredPoints(retry)).toEqual([]);
        });
    });

  for (const view of [...VIEWS, { width: 768, height: 1024 }, { width: 600, height: 960 }])
    test(`shows the whole Retry button after a failed read at ${view.width}`, async ({ page }) => {
      await page.setViewportSize(view);
      await loseLiveUpdates(page);
      await openFixture(page, '#/list', { planningScenario: 'long-list' });
      const notice = page.locator('.pc-plane-banner');
      const retry = notice.getByRole('button', { name: 'Retry read' });
      const cut: string[] = [];
      const check = async (state: string) => {
        for (const pinned of [[], ['navigation'], ['sidebar']] as const) {
          await pinWithTable(page, pinned, view.width >= 1024);
          const name = `${state}, pinned ${pinned.join() || 'none'}`;
          for (const point of await coveredPoints(retry)) cut.push(`${name}: ${point}`);
          await scrollTo(page, 1);
          const last = page.locator('.pc-list [data-keyboard-item]').last();
          for (const point of await coveredPoints(last)) cut.push(`${name}, last row: ${point}`);
        }
      };
      await expect(retry).toBeVisible();
      await check('paused');
      await page.route('**/api/planning/graph*', (route) => route.abort());
      await retry.click();
      await expect(notice).toContainText('The dashboard read failed');
      await expect(retry).toBeEnabled();
      await check('failed');
      expect(cut).toEqual([]);
    });
}
