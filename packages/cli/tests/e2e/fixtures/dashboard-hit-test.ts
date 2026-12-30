import type { Locator } from '@playwright/test';

/** Points of the element, near each corner and in its centre, that another element would receive. */
export function coveredPoints(target: Locator): Promise<string[]> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const name = element.textContent?.trim() || element.className;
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
            `${name} at ${Math.round(x)},${Math.round(y)}: ${hit?.getAttribute('class') ?? hit?.tagName}`,
          ];
    });
  });
}
