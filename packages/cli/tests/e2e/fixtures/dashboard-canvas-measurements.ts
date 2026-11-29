import {
  CANVAS_TRACE_BUDGETS,
  evaluateCanvasTrace,
  percentile95,
  type RendererTraceEvent,
  rendererFrameWork,
} from '@openplanr/canvas/testing';
import { expect, type Page, test } from '@playwright/test';
import { traceBudgetPolicy } from '../../dashboard/fixtures/dashboard-trace-model.js';
import { type GraphScenario, graphScenarios } from './graph-camera-probe.js';
import { productionManifest } from './premium-dashboard-server.js';

declare global {
  interface Window {
    __dashboardGraphFirstFrameMs?: number;
    __REACT_DEVTOOLS_GLOBAL_HOOK__?: {
      supportsFiber: boolean;
      inject: () => number;
      onCommitFiberRoot: () => void;
    };
  }
}

async function installGraphMeasurement(page: Page, tier: 708 | 5000) {
  await page.addInitScript((tier) => {
    let commits = 0;
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      inject: () => 1,
      onCommitFiberRoot: () => {
        commits += 1;
      },
    };
    window.__dashboardGraphCommitCount = () => commits;
    let lensChange: { commits: number; overviewRedraws: number } | undefined;
    let readyOnPriorFrame = false;
    const observe = () => {
      const ready = window.__dashboardGraphReady?.(lensChange?.overviewRedraws ?? 0);
      const wholeGraphReady =
        lensChange !== undefined &&
        ready?.count === tier &&
        ready.rendered &&
        commits > lensChange.commits;
      if (wholeGraphReady && readyOnPriorFrame) {
        window.__dashboardGraphFirstFrameMs = performance.now();
        return;
      }
      readyOnPriorFrame = wholeGraphReady;
      const root = document.querySelector('[data-route-kind="planning.graph"]');
      if (root && ready && ready.count > 0 && !lensChange) {
        lensChange = { commits, overviewRedraws: ready.overviewRedraws };
        root.dispatchEvent(new Event('graph-clear-focus'));
      }
      requestAnimationFrame(observe);
    };
    requestAnimationFrame(observe);
  }, tier);
}

async function recordGraphScenario(
  page: Page,
  scenario: GraphScenario,
  count: 708 | 5000,
  run: number,
) {
  const session = await page.context().newCDPSession(page);
  const events: RendererTraceEvent[] = [];
  session.on('Tracing.dataCollected', ({ value }) => {
    events.push(...(value as unknown as RendererTraceEvent[]));
  });
  try {
    await session.send('Tracing.start', {
      categories:
        'devtools.timeline,disabled-by-default-devtools.timeline,toplevel,blink.user_timing',
      transferMode: 'ReportEvents',
    });
    const completed = new Promise<void>((done) =>
      session.once('Tracing.tracingComplete', () => done()),
    );
    const sample = await page
      .evaluate((scenario) => {
        if (!window.__dashboardGraphScenario)
          throw new Error('Missing live dashboard canvas scenario probe.');
        return window.__dashboardGraphScenario(scenario);
      }, scenario)
      .finally(async () => {
        if (page.isClosed()) return;
        await session.send('Tracing.end');
        await completed;
      });
    expect(sample.count, 'sampled canvas tier').toBe(count);
    const work = rendererFrameWork(events);
    expect(work, 'renderer trace intervals between camera frame marks').toHaveLength(
      sample.intervals.length,
    );
    return {
      ...sample,
      run,
      engineFrameSamples: work.length,
      rendererMainP95Ms: percentile95(work),
      rafIntervalP95Ms: percentile95(sample.intervals),
      worstFrameMs: Math.max(...sample.intervals),
      hitTestP95Ms: sample.hitTestProbe.p95Ms,
    };
  } finally {
    if (!page.isClosed()) await session.detach();
  }
}

export function registerDashboardCanvasMeasurements() {
  for (const [dataset, count] of [
    ['representative', 708],
    ['scaling', 5000],
  ] as const) {
    test(`records dashboard general canvas performance measurements at ${count} nodes`, async ({
      browser,
      baseURL,
      request,
    }, testInfo) => {
      test.setTimeout(240_000);
      if (!baseURL) throw new Error('Dashboard fixture URL is missing.');
      const reset = await request.post(`/__fixture/reset?dataset=${dataset}`);
      expect(reset.ok(), await reset.text()).toBe(true);
      const probeRoot = process.env.OPENPLANR_GRAPH_PROBE_ROOT;
      if (!probeRoot) throw new Error('Graph probe build manifest is unavailable.');
      const manifest = productionManifest(probeRoot);
      const scenarios = graphScenarios;
      const measurements = [];
      for (const dpr of [1, 2] as const) {
        const firstFrameTrialsMs: number[] = [];
        const errors: string[] = [];
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          deviceScaleFactor: dpr,
          reducedMotion: 'reduce',
        });
        try {
          let page: Page | undefined;
          for (let load = 0; load < CANVAS_TRACE_BUDGETS.firstFrameLoads; load += 1) {
            await page?.close();
            page = await context.newPage();
            page.on('pageerror', (error) => errors.push(error.message));
            page.on('crash', () => errors.push('Graph renderer crashed.'));
            page.on('console', (message) => {
              if (message.type() === 'error') errors.push(message.text());
            });
            page.on('requestfailed', (request) => {
              if (
                ['document', 'script', 'stylesheet', 'font', 'image'].includes(
                  request.resourceType(),
                )
              )
                errors.push(`${request.failure()?.errorText} ${request.url()}`);
            });
            page.on('response', (response) => {
              if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
            });
            await installGraphMeasurement(page, count);
            const response = await page.goto(
              `${baseURL}/__production/graph-probe/?dataset=${dataset}#/graph`,
            );
            if (!response?.ok())
              throw new Error(`Graph measurement page failed for ${count}: ${response?.status()}`);
            await page.waitForFunction(() => window.__dashboardGraphFirstFrameMs !== undefined);
            const first = await page.evaluate(() => window.__dashboardGraphFirstFrameMs);
            if (!first || !Number.isFinite(first))
              throw new Error(`Missing first Graph frame at tier ${count}.`);
            firstFrameTrialsMs.push(first);
          }
          if (!page) throw new Error('Graph measurement page is missing.');
          const firstFrameP50Ms = [...firstFrameTrialsMs].sort((a, b) => a - b)[2];
          for (const scenario of scenarios) {
            const runs = [];
            for (let run = 1; run <= 3; run += 1) {
              runs.push(await recordGraphScenario(page, scenario, count, run));
            }
            measurements.push({
              count,
              fixture: `premium-${dataset}`,
              renderer: 'react',
              world: 'html',
              dpr,
              scenario,
              runs,
              firstFrameP50Ms,
              firstFrameTrialsMs,
            } as const);
          }
          expect(errors, `Graph measurement page errors for DPR ${dpr}`).toEqual([]);
        } finally {
          await context.close();
        }
      }
      const evaluation = evaluateCanvasTrace(
        {
          browser: { name: 'chromium', version: browser.version() },
          budgetSet: traceBudgetPolicy().budgetSet,
          measurements,
        },
        count,
      );
      await testInfo.attach('dashboard-canvas-measurements.json', {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify({ count, manifest, measurements, evaluation })),
      });
      const results = measurements.map((m) => ({
        dpr: m.dpr,
        scenario: m.scenario,
        firstFrameTrialsMs: m.firstFrameTrialsMs,
        runs: m.runs.map(({ intervals, ...run }) => ({ ...run, frameCount: intervals.length })),
      }));
      process.stdout.write(
        `Dashboard canvas measurements: ${JSON.stringify({ count, results, evaluation })}\n`,
      );
      for (const dpr of [1, 2] as const)
        expect(
          measurements.filter((item) => item.dpr === dpr).map((item) => item.scenario),
          `Canvas measurement evidence for tier ${count}, DPR ${dpr}`,
        ).toEqual(graphScenarios);
      expect(evaluation.pending).not.toContain(`measurements: absent for tier ${count}`);
      expect(evaluation.failures).toEqual([]);
    });
  }
}
