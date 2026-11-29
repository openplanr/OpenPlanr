import type { CanvasController } from '@openplanr/canvas';
import {
  GraphCanvas as DashboardGraphCanvas,
  type GraphCanvasProps,
} from '../../../../../apps/dashboard/src/features/planning/graph-canvas.js';
import { measureHitTests } from '../../../../canvas/bench/hit-test.js';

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

export function GraphCanvas(props: GraphCanvasProps) {
  function bind(controller: CanvasController | null) {
    props.onController?.(controller);
    if (!controller) {
      delete window.__dashboardGraphHitTests;
      return;
    }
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
  }
}
