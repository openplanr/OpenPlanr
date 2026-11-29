import type { Camera, CanvasController, Point } from '../src/index.mts';

export type LodBand = 'full-compact' | 'compact-overview';

function visible(element: Element | null) {
  if (!element) return false;
  const style = getComputedStyle(element);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

export async function observeLodCrossings(
  controller: CanvasController,
  stage: Element,
  anchor: string,
  band: LodBand,
  cameraAt: (zoom: number) => Camera,
  screenAnchor: Point,
) {
  const next = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const [high, low] = band === 'full-compact' ? [0.64, 0.56] : [0.44, 0.36];
  const selector = `[data-canvas-node-id="${CSS.escape(anchor)}"]`;
  const pixel = document.createElement('canvas');
  pixel.width = 1;
  pixel.height = 1;
  const context = pixel.getContext('2d', { willReadFrequently: true });
  function renderedLevel(card: Element | null, overview: Element | null, domVisible: boolean, overviewVisible: boolean) {
    const stageBox = stage.getBoundingClientRect();
    const x = stageBox.left + screenAnchor.x;
    const y = stageBox.top + screenAnchor.y;
    if (domVisible && card) {
      const box = card.getBoundingClientRect();
      return x >= box.left && x < box.right && y >= box.top && y < box.bottom
        ? card.getAttribute('data-level')
        : null;
    }
    if (!overviewVisible || !(overview instanceof HTMLCanvasElement) || !context) return null;
    const box = overview.getBoundingClientRect();
    const column = Math.floor((x - box.left) * (overview.width / box.width));
    const row = Math.floor((y - box.top) * (overview.height / box.height));
    if (!(column >= 0 && column < overview.width && row >= 0 && row < overview.height)) return null;
    context.clearRect(0, 0, 1, 1);
    context.drawImage(overview, column, row, 1, 1, 0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[3] > 0 ? 'overview' : null;
  }
  const levels: string[] = [];
  const renderedLevels: (string | null)[] = [];
  let blank = 0;
  const blankObservations: { crossing: number; frame: number; level: string }[] = [];
  let both = 0;
  let frameCount = 0;

  controller.setCamera(cameraAt(high));
  for (let frame = 0; frame < 15; frame += 1) await next();
  const off = controller.on('level', (level) => levels.push(level));
  try {
    for (let crossing = 0; crossing < 20; crossing += 1) {
      controller.setCamera(cameraAt(crossing % 2 === 0 ? low : high));
      for (let frame = 0; frame < 15; frame += 1) {
        await next();
        const card = stage.querySelector(selector);
        const overview = stage.querySelector('[data-canvas-overview]');
        const domVisible = visible(card);
        const overviewVisible = visible(overview);
        frameCount += 1;
        if (!domVisible && !overviewVisible) {
          blank += 1;
          blankObservations.push({ crossing, frame, level: controller.getLevel() });
        }
        if (domVisible && overviewVisible) both += 1;
        if (frame === 14)
          renderedLevels.push(renderedLevel(card, overview, domVisible, overviewVisible));
      }
    }
    return { band, switches: levels.length, levels, blank, both, frameCount, renderedLevels, blankObservations };
  } finally {
    off();
  }
}
