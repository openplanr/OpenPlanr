import type { Camera, CanvasController } from '@openplanr/canvas';
import type { CanvasTraceMeasurement } from '@openplanr/canvas/testing';
import { measureHitTests } from '../../../../canvas/bench/hit-test.js';

export type GraphScenario = CanvasTraceMeasurement['scenario'];
const scenarios = {
  'pan-100': true,
  'pan-40': true,
  'pan-fit': true,
  'zoom-sweep': true,
  remount: true,
} satisfies Record<GraphScenario, true>;
export const graphScenarios = Object.keys(scenarios) as GraphScenario[];

const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
const selector = '.pc-graph';

function stage() {
  const element = document.querySelector(selector);
  if (!element) throw new Error('Graph stage is missing.');
  return element;
}

export function graphReady(controller: CanvasController, priorOverviewRedraws: number) {
  const element = document.querySelector(selector);
  const count = controller.getOutline().length;
  const overview = controller.getOverviewMetrics();
  if (!element) return { count, rendered: false, overviewRedraws: overview.redraws };
  const bounds = element.getBoundingClientRect();
  const showingOverview = controller.getLevel() === 'overview';
  const visible = [
    ...element.querySelectorAll(
      showingOverview ? '[data-canvas-overview]' : '[data-canvas-node-id]',
    ),
  ].some((layer) => {
    const rect = layer.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.right > bounds.left &&
      rect.left < bounds.right &&
      rect.bottom > bounds.top &&
      rect.top < bounds.bottom &&
      getComputedStyle(layer).visibility === 'visible'
    );
  });
  return {
    count,
    rendered:
      visible &&
      (!showingOverview ||
        (overview.redraws > priorOverviewRedraws &&
          overview.presentedCameraFrame === overview.cameraFrame)),
    overviewRedraws: overview.redraws,
  };
}

async function settleCamera(controller: CanvasController) {
  const started = performance.now();
  let last = '';
  let still = 0;
  while (still < 2 || performance.now() - started < 150) {
    await nextFrame();
    if (performance.now() - started > 5_000) throw new Error('Graph camera did not settle.');
    const state = JSON.stringify(controller.getCamera());
    still = state === last ? still + 1 : 0;
    last = state;
  }
}

export async function measureGraphScenario(controller: CanvasController, scenario: GraphScenario) {
  const graph = stage();
  const outline = controller.getOutline();
  const anchor = outline[0];
  if (!anchor) throw new Error('Cannot measure an empty Graph.');
  controller.fit('all', { maxZoom: 1 });
  const fit = controller.getCamera();
  if (scenario !== 'pan-fit') {
    controller.fit([anchor], { maxZoom: 1 });
    await settleCamera(controller);
    if (scenario === 'pan-40') controller.zoomAt(0.4 / controller.getCamera().zoom);
  }
  await settleCamera(controller);
  const startCamera = controller.getCamera();
  const area = controller.getSafeArea();
  const zoomAnchor = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  if (scenario === 'pan-40' && (startCamera.zoom !== 0.4 || controller.getLevel() !== 'compact'))
    throw new Error('Graph did not settle in compact mode at 40%.');
  if (
    (scenario === 'pan-100' || scenario === 'remount' || scenario === 'zoom-sweep') &&
    startCamera.zoom !== 1
  )
    throw new Error(`Graph ${scenario} did not start at 100% zoom.`);
  const mounted = controller.getMountedIds();
  const target =
    scenario === 'remount'
      ? outline
          .slice()
          .reverse()
          .find((id) => !mounted.has(id))
      : undefined;
  if (scenario === 'remount' && !target)
    throw new Error('No unmounted Graph card for the remount.');
  const cardSelector = target ? `[data-canvas-node-id="${CSS.escape(target)}"]` : null;
  if (cardSelector && graph.querySelector(cardSelector))
    throw new Error('Remount card already appears in the Graph DOM.');

  const commitCounter = window.__dashboardGraphCommitCount;
  if (!commitCounter || commitCounter() === 0)
    throw new Error('React commit hook did not observe Graph startup.');
  if (!PerformanceObserver.supportedEntryTypes.includes('longtask'))
    throw new Error('Chromium long-task evidence is unavailable.');

  let mountEvents = 0;
  let levelEvents = 0;
  const admissions: number[] = [];
  let priorIds = mounted;
  const offMount = controller.on('mount', (ids) => {
    mountEvents += 1;
    admissions.push([...ids].filter((id) => !priorIds.has(id)).length);
    priorIds = ids;
  });
  let sawOverview = controller.getLevel() === 'overview';
  const offLevel = controller.on('level', (level) => {
    levelEvents += 1;
    sawOverview ||= level === 'overview';
  });
  const tasks: PerformanceEntry[] = [];
  const observer = new PerformanceObserver((list) => tasks.push(...list.getEntries()));
  observer.observe({ type: 'longtask' });
  let previous = await nextFrame();
  let prior = { mountEvents, levelEvents, commits: commitCounter() };
  let pureCameraFrames = 0;
  let pureCameraCommits = 0;
  let minimumZoom = startCamera.zoom;
  let domNodes = graph.querySelectorAll('*').length;
  const intervals: number[] = [];
  const started = performance.now();
  performance.mark('canvas-interaction-start');
  performance.mark('canvas-frame');
  try {
    if (target) controller.reveal(target, { mode: 'center' });
    let previousCamera: Camera = startCamera;
    for (let frame = 0; frame < (target ? 60 : 180); frame += 1) {
      if (scenario === 'zoom-sweep') {
        const fraction = frame < 90 ? (frame + 1) / 90 : (179 - frame) / 90;
        const zoom = Math.exp(Math.log(fit.zoom) * fraction);
        controller.zoomAt(zoom / controller.getCamera().zoom, zoomAnchor);
      } else if (!target) controller.panBy(3 + Math.sin(frame / 20), 1.5 + Math.cos(frame / 20));
      const now = await nextFrame();
      performance.mark('canvas-frame');
      intervals.push(now - previous);
      previous = now;
      const camera = controller.getCamera();
      const commits = commitCounter();
      const moved =
        camera.x !== previousCamera.x ||
        camera.y !== previousCamera.y ||
        camera.zoom !== previousCamera.zoom;
      if (
        !target &&
        moved &&
        mountEvents === prior.mountEvents &&
        levelEvents === prior.levelEvents
      ) {
        pureCameraFrames += 1;
        pureCameraCommits += commits - prior.commits;
      }
      prior = { mountEvents, levelEvents, commits };
      previousCamera = camera;
      minimumZoom = Math.min(minimumZoom, camera.zoom);
      domNodes = Math.max(domNodes, graph.querySelectorAll('*').length);
      if (
        frame >= 3 &&
        target &&
        cardSelector &&
        priorIds.has(target) &&
        graph.querySelector(cardSelector)
      )
        break;
    }
    performance.mark('canvas-interaction-end');
    const ended = performance.now();
    const interactionAdmissions = admissions.slice();
    if (target && (!cardSelector || !priorIds.has(target) || !graph.querySelector(cardSelector)))
      throw new Error(`Graph remount did not render ${target} within 60 frames.`);
    if (
      target &&
      (!interactionAdmissions.some((count) => count > 0) ||
        interactionAdmissions.some((count) => count > 200))
    )
      throw new Error(
        `Graph remount admissions must be nonempty and bounded by 200: ${interactionAdmissions}.`,
      );
    const finalZoom = controller.getCamera().zoom;
    if (scenario === 'zoom-sweep' && (!sawOverview || Math.abs(finalZoom - 1) > 1e-9))
      throw new Error(
        `Graph zoom sweep missed overview or full scale (min ${minimumZoom}, final ${finalZoom}, overview ${sawOverview}).`,
      );
    await nextFrame();
    tasks.push(...observer.takeRecords());
    if (target) controller.fit([target], { maxZoom: 1 });
    else controller.fit([anchor], { maxZoom: 1 });
    await settleCamera(controller);
    const hitTestProbe = measureHitTests(
      (point) => controller.hitTest(point),
      graph.getBoundingClientRect(),
    );
    if (hitTestProbe.hitCount === 0)
      throw new Error(`Graph ${scenario} hit-test probe found no cards.`);
    return {
      count: outline.length,
      startCamera,
      fitCamera: fit,
      minimumZoom,
      remountedId: target,
      admissions: interactionAdmissions,
      intervals,
      domNodes,
      hitTestProbe,
      react: { pureCameraFrames, pureCameraCommits },
      longTasksOver50Ms: tasks.filter(
        ({ startTime, duration }) => startTime >= started && startTime < ended && duration > 50,
      ).length,
    };
  } finally {
    observer.disconnect();
    offMount();
    offLevel();
  }
}

declare global {
  interface Window {
    __dashboardGraphCommitCount?: () => number;
  }
}
