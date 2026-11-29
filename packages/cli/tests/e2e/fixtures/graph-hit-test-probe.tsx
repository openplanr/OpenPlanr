import type { CanvasController } from '@openplanr/canvas';
import {
  GraphCanvas as DashboardGraphCanvas,
  type GraphCanvasProps,
} from '../../../../../apps/dashboard/src/features/planning/graph-canvas.js';
import { measureHitTests } from '../../../../canvas/bench/hit-test.js';
import { observeLodCrossings } from '../../../../canvas/bench/lod.js';
import { type GraphScenario, graphReady, measureGraphScenario } from './graph-camera-probe.js';

export {
  GraphFocusPanel,
  usePublishRouteTools,
} from '../../../../../apps/dashboard/src/features/planning/graph-canvas.js';

export type GraphHitTestSample = {
  count: number;
  anchor: string;
  camera: ReturnType<CanvasController['getCamera']>;
  hitTestProbe: ReturnType<typeof measureHitTests>;
};

async function sampleGraphLod(controller: CanvasController) {
  const stage = document.querySelector('.pc-graph');
  if (!stage) throw new Error('Cannot observe LOD without a Graph stage.');
  const outline = controller.getOutline();
  const selected = controller.getSelection();
  const anchor = outline.find((id) => !selected.includes(id) && controller.getFocus() !== id);
  if (!anchor) throw new Error('The Graph needs an unselected node for LOD sampling.');
  controller.fit([anchor], { maxZoom: 1 });
  const area = controller.getSafeArea();
  const center = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const world = controller.screenToWorld(center);
  const cameraAt = (zoom: number) => ({
    x: world.x - center.x / zoom,
    y: world.y - center.y / zoom,
    zoom,
  });
  const lod = [];
  for (const band of ['full-compact', 'compact-overview'] as const)
    lod.push(await observeLodCrossings(controller, stage, anchor, band, cameraAt, center));
  return { count: outline.length, anchor, lod };
}

async function sampleGraphPins(controller: CanvasController) {
  const stage = document.querySelector('.pc-graph');
  if (!stage) throw new Error('Cannot sample pins without a Graph stage.');
  const outline = controller.getOutline();
  const anchor = outline[0];
  if (!anchor) throw new Error('Cannot sample pins on an empty Graph.');
  controller.fit([anchor], { maxZoom: 1 });
  const settle = async () => {
    for (let frame = 0; frame < 15; frame += 1)
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  };
  await settle();
  const camera = controller.getCamera();
  if (camera.zoom !== 1 || controller.getLevel() !== 'dom')
    throw new Error('Pin sampling requires the full card renderer at 100% zoom.');

  const cards = () =>
    new Map(
      [...stage.querySelectorAll<HTMLElement>('[data-canvas-node-id]')].map((card) => [
        card.dataset.canvasNodeId,
        card,
      ]),
    );
  const pins = [];
  for (const pinCount of [50, 500] as const) {
    const mounted = controller.getMountedIds();
    const baseline = cards();
    const candidates = outline
      .slice()
      .reverse()
      .filter((id) => !mounted.has(id) && !baseline.has(id));
    const ids = candidates.slice(0, pinCount);
    if (ids.length !== pinCount)
      throw new Error(`The Graph has only ${ids.length} unmounted nodes for ${pinCount} pins.`);
    try {
      controller.setPinned('dashboard-trace', ids);
      await settle();
      const pinned = controller.getMountedIds();
      const rendered = cards();
      const stageBox = stage.getBoundingClientRect();
      const present = ids.filter((id) => pinned.has(id) && rendered.has(id));
      const offscreen = present.filter((id) => {
        const box = rendered.get(id)?.getBoundingClientRect();
        return (
          box &&
          box.width > 0 &&
          box.height > 0 &&
          (box.right <= stageBox.left ||
            box.left >= stageBox.right ||
            box.bottom <= stageBox.top ||
            box.top >= stageBox.bottom)
        );
      });
      pins.push({
        pinCount,
        droppedPins: pinCount - present.length,
        domNodes: stage.querySelectorAll('*').length,
        anchor,
        camera,
        requestedIds: ids,
        mountedAndRendered: present.length,
        offscreen: offscreen.length,
      });
    } finally {
      controller.setPinned('dashboard-trace', []);
    }
    await settle();
    const released = controller.getMountedIds();
    const remaining = cards();
    if (ids.some((id) => released.has(id) || remaining.has(id)))
      throw new Error(`The Graph retained nodes after releasing ${pinCount} test pins.`);
    const after = controller.getCamera();
    if (after.x !== camera.x || after.y !== camera.y || after.zoom !== camera.zoom)
      throw new Error(`The camera moved while measuring ${pinCount} pins.`);
  }
  return { count: outline.length, pins };
}

export function GraphCanvas(props: GraphCanvasProps) {
  function bind(controller: CanvasController | null) {
    props.onController?.(controller);
    if (!controller) {
      delete window.__dashboardGraphHitTests;
      delete window.__dashboardGraphLod;
      delete window.__dashboardGraphPins;
      delete window.__dashboardGraphReady;
      delete window.__dashboardGraphScenario;
      return;
    }
    window.__dashboardGraphLod = () => sampleGraphLod(controller);
    window.__dashboardGraphPins = () => sampleGraphPins(controller);
    window.__dashboardGraphReady = (prior) => graphReady(controller, prior);
    window.__dashboardGraphScenario = (scenario) => measureGraphScenario(controller, scenario);
    window.__dashboardGraphHitTests = () => {
      const bounds = document.querySelector('.pc-graph')?.getBoundingClientRect();
      if (!bounds?.width || !bounds.height)
        throw new Error('Cannot sample hit tests without a visible Graph stage.');
      const outline = controller.getOutline();
      const anchor = outline[0];
      if (!anchor) throw new Error('Cannot sample hit tests on an empty Graph.');
      // A whole-project fit can leave every sampled screen coordinate between ranks.
      controller.fit([anchor], { maxZoom: 1 });
      const camera = controller.getCamera();
      const hitTestProbe = measureHitTests((point) => controller.hitTest(point), bounds);
      return { count: outline.length, anchor, camera, hitTestProbe };
    };
  }
  return <DashboardGraphCanvas {...props} onController={bind} />;
}

declare global {
  interface Window {
    __dashboardGraphHitTests?: () => GraphHitTestSample;
    __dashboardGraphLod?: () => ReturnType<typeof sampleGraphLod>;
    __dashboardGraphPins?: () => ReturnType<typeof sampleGraphPins>;
    __dashboardGraphReady?: (priorOverviewRedraws: number) => ReturnType<typeof graphReady>;
    __dashboardGraphScenario?: (scenario: GraphScenario) => ReturnType<typeof measureGraphScenario>;
  }
}
