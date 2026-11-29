import type { CanvasController } from '@openplanr/canvas';
import {
  GraphCanvas as DashboardGraphCanvas,
  type GraphCanvasProps,
} from '../../../../../apps/dashboard/src/features/planning/graph-canvas.js';
import { measureHitTests } from '../../../../canvas/bench/hit-test.js';
import { observeLodCrossings } from '../../../../canvas/bench/lod.js';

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

export function GraphCanvas(props: GraphCanvasProps) {
  function bind(controller: CanvasController | null) {
    props.onController?.(controller);
    if (!controller) {
      delete window.__dashboardGraphHitTests;
      delete window.__dashboardGraphLod;
      return;
    }
    window.__dashboardGraphLod = () => sampleGraphLod(controller);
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
  }
}
