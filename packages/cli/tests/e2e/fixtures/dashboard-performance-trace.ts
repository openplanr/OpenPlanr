import { cpus, freemem, platform, release, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  type CanvasChromeMeasurement,
  type CanvasChromeSnapshot,
  evaluateCanvasTrace,
} from '@openplanr/canvas/testing';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { installDashboardLayoutShifts } from '../../dashboard/fixtures/dashboard-layout-shifts.js';
import {
  aggregateDashboardLayoutShifts,
  type DashboardTraceMeasurements,
  evaluateDashboardTrace,
  type InteractionTrace,
  installFixedDashboardDate,
  paletteTraceInputs,
  type RendererTraceEvent,
  rendererFrameWork,
  type SelectionSample,
  TRACE_PLAN,
  traceBudgetPolicy,
} from '../../dashboard/fixtures/dashboard-trace-model.js';
import {
  buildPremiumDashboardFixture,
  FIXTURE_CLOCK,
  fixtureHash,
} from '../../dashboard/fixtures/premium-dashboard-fixtures.js';
import { registerDashboardCanvasMeasurements } from './dashboard-canvas-measurements.js';
import { graphCamera, graphLensControl, settleGraph } from './dashboard-graph-canvas.js';
import type { GraphHitTestSample } from './graph-hit-test-probe.js';
import { productionManifest } from './premium-dashboard-server.js';

type BrowserMetrics = {
  tracing: boolean;
  shellAt: number | null;
  usefulAt: number | null;
  inputAt: number;
  frames: number[];
  longTasks: { start: number; duration: number }[];
};
declare global {
  interface Window {
    __dashboardMetrics: BrowserMetrics;
  }
}

async function installMetrics(page: Page) {
  // Playwright's clock also fakes performance.mark and requestAnimationFrame,
  // which removes the renderer marks needed to attribute real task work.
  await page.addInitScript(installFixedDashboardDate, Date.parse(FIXTURE_CLOCK));
  await page.addInitScript(installDashboardLayoutShifts);
  await page.addInitScript(() => {
    const metrics: BrowserMetrics = {
      tracing: false,
      shellAt: null,
      usefulAt: null,
      inputAt: 0,
      frames: [],
      longTasks: [],
    };
    window.__dashboardMetrics = metrics;
    document.addEventListener(
      'input',
      () => {
        metrics.inputAt = performance.now();
      },
      true,
    );
    const observer = new MutationObserver(() => {
      if (metrics.shellAt === null && document.querySelector('.pc-shell'))
        metrics.shellAt = performance.now();
      if (
        metrics.usefulAt === null &&
        document.querySelector('.pc-list tbody [data-keyboard-item]')
      )
        metrics.usefulAt = performance.now();
    });
    observer.observe(document, { subtree: true, childList: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        metrics.longTasks.push({ start: entry.startTime, duration: entry.duration });
    }).observe({ type: 'longtask', buffered: true });
    const frame = (time: number) => {
      metrics.frames.push(time);
      if (metrics.tracing) performance.mark('dashboard-frame');
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/** The last phase a trace test marked, named in its failure when it runs out of time. */
let tracePhase: string | null = null;

async function markPhase(page: Page, phase: string) {
  tracePhase = phase;
  await page.evaluate((phase) => window.__dashboardLayoutShifts.markPhase(phase), phase);
}

async function markInputAction(page: Page, phase: string) {
  tracePhase = phase;
  await page.evaluate((phase) => {
    window.__dashboardLayoutShifts.markPhase(phase);
    window.__dashboardLayoutShifts.markInputAction();
  }, phase);
}

async function settlePaint(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function paintLatency(
  page: Page,
  selector: string,
  expectedText: string,
  input = false,
): Promise<number> {
  return page.evaluate(
    async ({ selector, expectedText, input }) => {
      const start = input ? window.__dashboardMetrics.inputAt : performance.now();
      while (!document.querySelector(selector)?.textContent?.includes(expectedText)) {
        if (performance.now() - start > 10_000)
          throw new Error(`Expected rendered result: ${expectedText}`);
        await new Promise(requestAnimationFrame);
      }
      await new Promise(requestAnimationFrame);
      return performance.now() - start;
    },
    { selector, expectedText, input },
  );
}

async function palettePaintLatencies(page: Page, id: string, title: string) {
  return page.evaluate(
    async ({ id, title }) => {
      const started = window.__dashboardMetrics.inputAt;
      const measure = async (ready: () => boolean) => {
        while (!ready()) {
          if (performance.now() - started > 10_000)
            throw new Error(`Palette result or preview did not render: ${id}`);
          await new Promise(requestAnimationFrame);
        }
        await new Promise(requestAnimationFrame);
        return performance.now() - started;
      };
      const [resultMs, previewMs] = await Promise.all([
        measure(() => {
          const result = document.querySelector<HTMLElement>(
            '.pc-palette__results [data-search-result]',
          );
          return (
            result?.dataset.searchResult === `planning:${id}` &&
            result.textContent?.includes(title) === true
          );
        }),
        measure(() => {
          const preview = document.querySelector<HTMLElement>('.pc-palette__preview');
          return (
            preview?.dataset.previewId === id &&
            preview.dataset.previewState === 'ready' &&
            preview.textContent?.includes(title) === true
          );
        }),
      ]);
      return { resultMs, previewMs };
    },
    { id, title },
  );
}

async function warmRoute(page: Page, route: string, kind: string) {
  const menu = page.locator('[data-chrome-slot="menu"]');
  const before = await menu.boundingBox();
  if (!before) throw new Error('Missing floating menu pill.');
  tracePhase = `route-load ${route}`;
  const durationMs = await page.evaluate(
    async ({ route, kind }) => {
      window.__dashboardLayoutShifts.markPhase(`route-load ${route}`);
      const started = performance.now();
      window.location.hash = route;
      while (!document.querySelector(`[data-route-kind="${kind}"]`)) {
        if (performance.now() - started > 10_000) throw new Error(`Route did not render: ${route}`);
        await new Promise(requestAnimationFrame);
      }
      await new Promise(requestAnimationFrame);
      return performance.now() - started;
    },
    { route, kind },
  );
  expect({ ...(await menu.boundingBox()), width: undefined }).toEqual({
    ...before,
    width: undefined,
  });
  return durationMs;
}

/** List scroll, or the Graph camera's pan and zoom as written on the canvas world layer. */
function surfaceState(selector: string): { scroll: string; zoom: string } {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Missing interaction surface ${selector}.`);
  const world = element.querySelector<HTMLElement>('.canvas-world');
  if (world) {
    const [, zoom = '', pan = ''] = /^scale\(([^)]*)\) (.*)$/u.exec(world.style.transform) ?? [];
    return { scroll: pan, zoom };
  }
  const shell = document.querySelector('.pc-shell__scroll')?.scrollTop ?? 0;
  return { scroll: String(element.scrollTop + element.scrollLeft + shell), zoom: '' };
}

async function interactionTrace(
  page: Page,
  kind: 'graph' | 'list',
  attach: (events: RendererTraceEvent[]) => Promise<void>,
): Promise<InteractionTrace> {
  await markPhase(page, `pan-scroll ${kind}`);
  const session = await page.context().newCDPSession(page);
  const events: RendererTraceEvent[] = [];
  session.on('Tracing.dataCollected', ({ value }) => {
    events.push(...(value as unknown as RendererTraceEvent[]));
  });
  await session.send('Tracing.start', {
    categories:
      'devtools.timeline,disabled-by-default-devtools.timeline,toplevel,blink.user_timing',
    transferMode: 'ReportEvents',
  });
  const selector = kind === 'graph' ? '.pc-graph' : '.pc-list';
  const target = page.locator(selector);
  const box = await target.boundingBox();
  if (!box) throw new Error(`Missing ${kind} interaction surface.`);
  await page.mouse.move(
    box.x + Math.min(box.width / 2, 400),
    box.y + Math.min(box.height / 2, 200),
  );
  const before = await page.evaluate(surfaceState, selector);
  const started = await page.evaluate(() => {
    window.__dashboardMetrics.tracing = true;
    performance.mark('dashboard-interaction-start');
    return performance.now();
  });
  let scrollObserved = false;
  let zoomObserved = kind !== 'graph';
  let ended = started;
  try {
    let step = 0;
    while ((await page.evaluate(() => performance.now())) - started < TRACE_PLAN.durationMs) {
      const direction = Math.floor(step / 20) % 2 === 0 ? 1 : -1;
      await page.mouse.wheel(kind === 'graph' ? direction * 120 : 0, direction * 180);
      if (kind === 'graph' && step % 10 === 0) {
        await page
          .getByRole('button', {
            name: direction > 0 ? 'Zoom in' : 'Zoom out',
            exact: true,
          })
          .click();
        await page.mouse.move(
          box.x + Math.min(box.width / 2, 400),
          box.y + Math.min(box.height / 2, 200),
        );
      }
      const state = await page.evaluate(surfaceState, selector);
      scrollObserved ||= state.scroll !== before.scroll;
      zoomObserved ||= state.zoom !== before.zoom;
      step += 1;
    }
  } finally {
    // A test timeout closes the page; cleanup must not replace the timeout with a closed-page error.
    if (!page.isClosed()) {
      ended = await page.evaluate(() => {
        performance.mark('dashboard-interaction-end');
        window.__dashboardMetrics.tracing = false;
        return performance.now();
      });
      const complete = new Promise<void>((resolve) =>
        session.once('Tracing.tracingComplete', () => resolve()),
      );
      await session.send('Tracing.end');
      await complete;
      await session.detach();
    }
  }
  const measured = await page.evaluate(
    ({ started, end }) => {
      const metrics = window.__dashboardMetrics;
      const frames = metrics.frames.filter((time) => time >= started && time <= end);
      const shifts = window.__dashboardLayoutShifts.snapshot().shifts;
      return {
        durationMs: end - started,
        frameIntervalsMs: frames.slice(1).map((time, index) => time - frames[index]),
        longTasksMs: metrics.longTasks
          .filter((entry) => entry.start >= started && entry.start < end)
          .map((entry) => entry.duration),
        cls: shifts
          .filter((entry) => entry.startTime >= started && entry.startTime < end)
          .reduce((sum, entry) => sum + entry.value, 0),
      };
    },
    { started, end: ended },
  );
  await attach(events);
  return {
    ...measured,
    frameWorkMs: rendererFrameWork(events),
    interactionObserved: scrollObserved && zoomObserved,
    panObserved: scrollObserved,
    ...(kind === 'graph' ? { zoomObserved } : {}),
  };
}

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('crash', () => errors.push('Renderer crashed.'));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  return errors;
}

async function graphProbe(
  browser: Browser,
  origin: string,
  dataset: 'representative' | 'scaling',
  count: 708 | 5000,
) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  const errors = collectPageErrors(page);
  page.on('requestfailed', (request) => {
    if (['document', 'script', 'stylesheet', 'font', 'image'].includes(request.resourceType()))
      errors.push(`${request.failure()?.errorText} ${request.url()}`);
  });
  try {
    const response = await page.goto(
      `${origin}/__production/graph-probe/?dataset=${dataset}#/graph`,
    );
    if (!response?.ok())
      throw new Error(
        `Cannot load Graph probe for ${dataset}: ${response?.status()} ${await response?.text()}`,
      );
    await expect(page.locator('.pc-graph')).toBeVisible();
    await (await graphLensControl(page, 'Whole project')).click();
    await settleGraph(page);
    const sample: GraphHitTestSample = await page.evaluate(() => {
      if (!window.__dashboardGraphHitTests)
        throw new Error('Missing live dashboard Graph hit-test probe.');
      return window.__dashboardGraphHitTests();
    });
    expect(sample.count, 'mounted Graph tier').toBe(count);
    expect(sample.camera.zoom, 'card-scale query workload').toBe(1);
    const entry = await page.locator('script[type="module"][src]').getAttribute('src');
    if (!entry) throw new Error('Graph probe build has no module entry.');
    const probeRoot = process.env.OPENPLANR_GRAPH_PROBE_ROOT;
    if (!probeRoot) throw new Error('Graph probe build manifest is unavailable.');
    const path = new URL(entry, page.url()).pathname;
    const digest =
      productionManifest(probeRoot).assetDigests[path.slice('/__production/graph-probe/'.length)];
    if (!digest) throw new Error(`Graph probe entry is absent from its manifest: ${path}`);
    const lod = await page.evaluate(() => {
      if (!window.__dashboardGraphLod)
        throw new Error('Missing live dashboard Graph level-of-detail probe.');
      return window.__dashboardGraphLod();
    });
    expect(lod.count, 'LOD Graph tier').toBe(count);
    const pins = await page.evaluate(() => {
      if (!window.__dashboardGraphPins) throw new Error('Missing live dashboard Graph pin probe.');
      return window.__dashboardGraphPins();
    });
    expect(pins.count, 'Pin Graph tier').toBe(count);
    expect(errors, 'Graph probe page errors').toEqual([]);

    expect(sample.hitTestProbe.hitCount, 'queries hitting a Graph node').toBeGreaterThan(0);
    const identity = {
      count,
      fixture: `premium-${dataset}`,
      renderer: 'react',
      world: 'html',
      dpr: 1,
      probeAsset: { path, sha256: digest.sha256 },
    } as const;
    return {
      hitTests: {
        ...identity,
        anchor: sample.anchor,
        camera: sample.camera,
        hitTestProbe: sample.hitTestProbe,
      },
      lod: lod.lod.map((band) => ({ ...identity, anchor: lod.anchor, ...band })),
      pins: pins.pins.map((measurement) => ({ ...identity, ...measurement })),
    };
  } finally {
    if (errors.length)
      await test.info().attach('graph-probe-page-errors.json', {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify(errors)),
      });
    await page.close();
  }
}

function expectLodEvidence(lod: Awaited<ReturnType<typeof graphProbe>>['lod'], count: 708 | 5000) {
  expect(
    lod.map(({ band }) => band),
    `LOD evidence for tier ${count}`,
  ).toEqual(['full-compact', 'compact-overview']);
  for (const evidence of lod) {
    expect(evidence.frameCount, `LOD frames for tier ${count} ${evidence.band}`).toBe(300);
    expect(evidence.renderedLevels, `Rendered LOD for tier ${count} ${evidence.band}`).toEqual(
      evidence.levels,
    );
  }
}

function expectPinEvidence(
  pins: Awaited<ReturnType<typeof graphProbe>>['pins'],
  count: 708 | 5000,
) {
  expect(
    pins.map(({ pinCount }) => pinCount),
    `Pin evidence for tier ${count}`,
  ).toEqual([50, 500]);
  for (const evidence of pins) {
    expect(new Set(evidence.requestedIds).size, `Requested distinct pins for tier ${count}`).toBe(
      evidence.pinCount,
    );
    expect(evidence.offscreen, `Offscreen mounted DOM pins for tier ${count}`).toBe(
      evidence.pinCount,
    );
  }
}

function pinSummary(pins: Awaited<ReturnType<typeof graphProbe>>['pins']) {
  return pins.map(({ pinCount, droppedPins, domNodes, mountedAndRendered, offscreen }) => ({
    pinCount,
    droppedPins,
    domNodes,
    mountedAndRendered,
    offscreen,
  }));
}

const CHROME_TOGGLES = 16;

/**
 * Toggles the sidebar and navigation panel 16 times on the Graph and records the camera, the
 * stage rectangle and the layout shifts of each toggle as engine chrome evidence.
 */
async function graphChromeToggles(
  page: Page,
  identity: Pick<CanvasChromeMeasurement, 'count' | 'fixture' | 'renderer' | 'world' | 'dpr'>,
): Promise<CanvasChromeMeasurement> {
  const stage = page.locator('.pc-graph');
  const snapshot = async (): Promise<CanvasChromeSnapshot> => {
    const box = await stage.boundingBox();
    if (!box) throw new Error('Missing Graph stage.');
    return { camera: await graphCamera(page), stage: box };
  };
  await settleGraph(page);
  const before = await snapshot();
  const snapshots: CanvasChromeSnapshot[] = [];
  for (let index = 0; index < CHROME_TOGGLES; index += 1) {
    await markPhase(page, `chrome-toggle ${index}`);
    await page.keyboard.press(index % 2 === 0 ? 'Alt+BracketRight' : 'Alt+BracketLeft');
    await page.waitForTimeout(250);
    snapshots.push(await snapshot());
  }
  await markPhase(page, 'chrome-toggle done');
  const after = await snapshot();
  const evidence = await page.evaluate(() => window.__dashboardLayoutShifts.snapshot());
  const first = evidence.phases.findIndex((phase) => phase.phase === 'chrome-toggle 0');
  const phases = evidence.phases.slice(first, first + CHROME_TOGGLES);
  const end = evidence.phases[first + CHROME_TOGGLES]?.startTime ?? Number.POSITIVE_INFINITY;
  return {
    ...identity,
    before,
    after,
    snapshots,
    layoutShifts: {
      phases,
      inputActions: [],
      shifts: evidence.shifts.filter(
        (shift) => shift.startTime >= (phases[0]?.startTime ?? 0) && shift.startTime < end,
      ),
    },
  };
}

async function selectionSample(page: Page, id: string): Promise<SelectionSample> {
  return page.evaluate((id) => {
    const selected = document.querySelector<HTMLElement>('.pc-list tr[data-selected="true"]');
    const focused = document.activeElement;
    const canonicalId =
      document.querySelector<HTMLElement>(
        '.canvas-chrome-sidebar [data-artifact-id], .pc-inspector-sheet [data-artifact-id]',
      )?.dataset.artifactId ?? null;
    const matching = canonicalId === id && selected?.getAttribute('data-keyboard-item') === id;
    let scrollTop = window.scrollY;
    for (let parent = selected?.parentElement; parent; parent = parent.parentElement)
      scrollTop += parent.scrollTop;
    return {
      id: matching ? id : null,
      focusedId: selected === focused ? id : null,
      scrollTop,
      anchorTop: selected?.getBoundingClientRect().top ?? -1,
    };
  }, id);
}

export function registerDashboardPerformanceTraceTests() {
  registerDashboardCanvasMeasurements();
  test.afterEach(async ({ page }, testInfo) => {
    const phase = tracePhase;
    tracePhase = null;
    const raw = page.isClosed()
      ? undefined
      : await page.evaluate(() => window.__dashboardLayoutShifts?.snapshot());
    if (raw && raw.shifts.length > 0) {
      const layoutShifts = aggregateDashboardLayoutShifts(raw);
      await testInfo.attach('dashboard-layout-shifts.json', {
        body: Buffer.from(JSON.stringify({ test: testInfo.title, ...layoutShifts }, null, 2)),
        contentType: 'application/json',
      });
    }
    if (phase !== null && testInfo.status === 'timedOut')
      throw new Error(`${testInfo.title} ran out of time during "${phase}".`);
  });
  for (const dataset of ['representative', 'scaling'] as const) {
    test(`samples dashboard Graph hit tests, LOD and pins on the ${dataset} tier`, async ({
      browser,
      baseURL,
      request,
    }, testInfo) => {
      if (!baseURL) throw new Error('Dashboard fixture URL is missing.');
      const reset = await request.post(`/__fixture/reset?dataset=${dataset}`);
      expect(reset.ok(), await reset.text()).toBe(true);
      const count = dataset === 'representative' ? 708 : 5000;
      const { hitTests: sample, lod, pins } = await graphProbe(browser, baseURL, dataset, count);
      const evaluation = evaluateCanvasTrace(
        {
          browser: { name: 'chromium', version: browser.version() },
          budgetSet: traceBudgetPolicy().budgetSet,
          hitTests: [sample],
          lod,
          pins,
        },
        count,
      );
      await testInfo.attach('graph-probe.json', {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify({ sample, lod, pins, evaluation })),
      });
      process.stdout.write(
        `Graph hit tests: ${JSON.stringify({ sample, exceeded: evaluation.exceeded })}\n`,
      );
      process.stdout.write(
        `Graph LOD: ${JSON.stringify({ count, lod, failures: evaluation.failures })}\n`,
      );
      expect(evaluation.failures).toEqual([]);
      expect(evaluation.pending).not.toContain(`hitTests: absent for tier ${count}`);
      expect(evaluation.pending).not.toContain(`lod: absent for tier ${count}`);
      expect(evaluation.pending).not.toContain(`pins: absent for tier ${count}`);
      process.stdout.write(
        `Graph pins: ${JSON.stringify({ count, pins: pinSummary(pins), exceeded: evaluation.exceeded, failures: evaluation.failures })}\n`,
      );
      expectLodEvidence(lod, count);
      expectPinEvidence(pins, count);
    });
    test(`records production dashboard ${dataset} performance`, async ({
      page,
      browser,
    }, testInfo) => {
      // A runtime cap, not a performance budget: scaling records 50 sequential 5,000-node patches unbudgeted.
      test.setTimeout(dataset === 'scaling' ? 360_000 : 240_000);
      tracePhase = 'setup';
      const fixture = buildPremiumDashboardFixture(dataset);
      const errors = collectPageErrors(page);
      const assets = new Set<string>();
      page.on('response', (response) => {
        if (['script', 'stylesheet', 'font'].includes(response.request().resourceType()))
          assets.add(new URL(response.url()).pathname);
      });
      await installMetrics(page);
      // S2 permits saved rail preferences. Keep performance comparisons on the same
      // user-chosen width; the shell geometry guard covers the 64px and 236px defaults.
      await page.addInitScript(() => localStorage.setItem('op-rail-compact:v1', 'false'));
      const reset = await page.request.post(`/__fixture/reset?dataset=${dataset}`);
      expect(reset.ok(), await reset.text()).toBe(true);
      await page.setViewportSize(fixture.manifest.artboard.layout.desktop);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
      await cdp.send('Network.clearBrowserCache');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await page.goto(`/__production/?dataset=${dataset}#/list`);
      await expect(page.locator('.pc-list tbody [data-keyboard-item]').first()).toBeVisible();
      const cold = await page.evaluate(() => window.__dashboardMetrics);
      expect(cold.shellAt).not.toBeNull();
      expect(cold.usefulAt).not.toBeNull();
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
      await cdp.detach();
      await page.evaluate(() => document.fonts.ready);
      const warmRoutesMs: number[] = [];
      const warmRouteSamples: { route: string; durationMs: number }[] = [];
      const panelsMs: number[] = [];
      const filterMs: number[] = [];
      const paletteMs: number[] = [];
      const palettePreviewMs: number[] = [];
      const patchesMs: number[] = [];
      for (let index = 0; index < 20; index += 1) {
        for (const [route, kind] of [
          ['#/board', 'planning.board'],
          ['#/graph', 'planning.graph'],
          ['#/list', 'planning.list'],
        ]) {
          const durationMs = await warmRoute(page, route, kind);
          warmRoutesMs.push(durationMs);
          warmRouteSamples.push({ route, durationMs });
        }
      }
      const filter = page.getByRole('textbox', { name: 'Filter by id or title' });
      for (let index = 0; index < TRACE_PLAN.inputCount; index += 1) {
        const node = fixture.graph.nodes[index];
        await markInputAction(page, `filter-input ${index + 1}`);
        await filter.fill(index % 2 === 0 ? node.id : node.title);
        filterMs.push(await paintLatency(page, '.pc-list tbody', node.title, true));
      }
      await markInputAction(page, 'palette open');
      await page.keyboard.press('Control+K');
      const palette = page.locator('dialog.pc-palette');
      for (const [index, { node, query }] of paletteTraceInputs(fixture.graph.nodes).entries()) {
        await markInputAction(page, `palette query ${index + 1}`);
        await palette.getByRole('searchbox').fill(query);
        const latency = await palettePaintLatencies(page, node.id, node.title);
        paletteMs.push(latency.resultMs);
        palettePreviewMs.push(latency.previewMs);
        await expect(page).toHaveURL(/#\/list$/u);
      }
      await expect(
        palette.getByRole('complementary', { name: 'Search result preview' }),
      ).toBeVisible();
      await markInputAction(page, 'palette close');
      await page.keyboard.press('Escape');
      await markInputAction(page, 'filter-input selected item');
      await filter.fill(fixture.manifest.selectedId);
      const rows = page.locator('.pc-list tbody [data-keyboard-item]');
      await expect(rows).toHaveCount(1);
      const row = rows.first();
      for (let index = 0; index < 20; index += 1) {
        await markPhase(page, `inspector ${index + 1}`);
        const inspector = page.getByRole('region', { name: 'Inspector', exact: true });
        if (await inspector.count()) {
          await page.getByRole('button', { name: 'Close sidebar', exact: true }).click();
          await expect(inspector).toHaveCount(0);
        }
        const latency = await row.evaluate(async (element) => {
          const started = performance.now();
          if (!(element instanceof HTMLElement)) throw new Error('Expected an HTML artifact row.');
          element.click();
          const selectedId = element.dataset.keyboardItem;
          if (!selectedId) throw new Error('Artifact row is missing its canonical identity.');
          while (true) {
            const inspector = document.querySelector('.canvas-chrome-sidebar, .pc-inspector-sheet');
            const artifact = inspector?.querySelector<HTMLElement>('[data-artifact-id]');
            if (artifact?.dataset.artifactId === selectedId) {
              if (artifact.dataset.detailState === 'ready') break;
              if (artifact.dataset.detailState === 'error')
                throw new Error(`Inspector detail verification failed for ${selectedId}.`);
            }
            if (performance.now() - started > 10_000)
              throw new Error(`Verified inspector did not render for ${selectedId}.`);
            await new Promise(requestAnimationFrame);
          }
          await new Promise(requestAnimationFrame);
          return performance.now() - started;
        });
        panelsMs.push(latency);
      }
      await markInputAction(page, 'filter-input type task');
      await page.getByRole('combobox', { name: /^Type:/u }).click();
      await page.getByRole('option', { name: 'Task', exact: true }).click();
      await page.keyboard.press('Escape');
      await markInputAction(page, 'filter-input clear text');
      await filter.fill('');
      const selectedRow = page.locator('.pc-list tbody tr[data-selected="true"]');
      await expect(selectedRow).toHaveCount(1);
      await selectedRow.focus();
      await selectedRow.press('Enter');
      const selectedDetail = page
        .getByRole('region', { name: 'Inspector', exact: true })
        .locator('[data-artifact-id]');
      await expect(selectedDetail).toHaveAttribute('data-artifact-id', fixture.manifest.selectedId);
      await expect(selectedDetail).toHaveAttribute('data-detail-state', 'ready');
      await markPhase(page, 'pan-scroll patch anchor');
      await page.evaluate(() => {
        const scroller = document.querySelector('.pc-shell__scroll');
        if (!scroller) throw new Error('Missing dashboard scroll container.');
        scroller.scrollTop = 30;
        if (scroller.scrollTop === 0)
          throw new Error('Patch fixture must have a nonzero scroll anchor.');
      });
      const selectionBefore = await selectionSample(page, fixture.manifest.selectedId);
      const selectionAfter: SelectionSample[] = [];
      for (let index = 1; index <= TRACE_PLAN.patchCount; index += 1) {
        await markPhase(page, `patch ${index}`);
        const started = performance.now();
        const response = await page.request.post(`/__fixture/patch?dataset=${dataset}`);
        expect(response.ok(), await response.text()).toBe(true);
        await expect(selectedRow).toContainText(`Fixture patch ${index}`);
        patchesMs.push(performance.now() - started);
        selectionAfter.push(await selectionSample(page, fixture.manifest.selectedId));
      }
      await testInfo.attach('dashboard-patch-retention.json', {
        body: Buffer.from(JSON.stringify({ selectionBefore, selectionAfter }, null, 2)),
        contentType: 'application/json',
      });
      await markInputAction(page, 'filter-input clear type');
      await page.getByRole('combobox', { name: /^Type:/u }).click();
      await page.getByRole('button', { name: 'Clear type', exact: true }).click();
      await page.keyboard.press('Escape');
      await expect(page.locator('.pc-list')).toContainText(
        `${fixture.manifest.nodeCount} of ${fixture.manifest.nodeCount}`,
      );
      const list = await interactionTrace(page, 'list', async (events) =>
        testInfo.attach('list-renderer-trace.json', {
          body: Buffer.from(JSON.stringify({ traceEvents: events })),
          contentType: 'application/json',
        }),
      );
      await warmRoute(page, '#/graph', 'planning.graph');
      await settlePaint(page);
      const preLensShifts = aggregateDashboardLayoutShifts(
        await page.evaluate(() => window.__dashboardLayoutShifts.snapshot()),
      );
      const routeLoadCls = preLensShifts.shifts
        .filter((shift) => shift.phase.startsWith('route-load'))
        .reduce((sum, shift) => sum + shift.value, 0);
      await testInfo.attach('dashboard-pre-lens-layout-shifts.json', {
        body: Buffer.from(JSON.stringify({ routeLoadCls, layoutShifts: preLensShifts }, null, 2)),
        contentType: 'application/json',
      });
      if (dataset === 'representative')
        expect(
          routeLoadCls,
          'Routes must settle without layout shifts before the lens changes.',
        ).toBe(0);
      const wholeProject = await graphLensControl(page, 'Whole project');
      await markInputAction(page, 'graph-lens whole project');
      await wholeProject.click();
      await settlePaint(page);
      const graph = await interactionTrace(page, 'graph', async (events) =>
        testInfo.attach('graph-renderer-trace.json', {
          body: Buffer.from(JSON.stringify({ traceEvents: events })),
          contentType: 'application/json',
        }),
      );
      // Closed panels and no open inspector, so no toggle covers the selection.
      await page.keyboard.press('Escape');
      const chrome = await graphChromeToggles(page, {
        count: dataset === 'representative' ? 708 : 5000,
        fixture: `premium-${dataset}`,
        renderer: 'react',
        world: 'html',
        dpr: 1,
      });
      const stateResponse = await page.request.get(`/__fixture/state?dataset=${dataset}`);
      expect(stateResponse.ok()).toBe(true);
      const state = await stateResponse.json();
      expect(state.cursor.eventHead.sequence).toBe(TRACE_PLAN.patchCount);
      expect(state.cursor.viewHash).toBe(
        fixtureHash({
          ...fixture.graph,
          nodes: fixture.graph.nodes.map((node) =>
            node.id === fixture.manifest.selectedId
              ? { ...node, title: `Fixture patch ${TRACE_PLAN.patchCount}` }
              : node,
          ),
        }),
      );
      const layoutShiftEvidence = await page.evaluate(() =>
        window.__dashboardLayoutShifts.snapshot(),
      );
      const cls = aggregateDashboardLayoutShifts(layoutShiftEvidence).admittedCls;
      const metrics: DashboardTraceMeasurements = {
        coldShellMs: cold.shellAt ?? Number.NaN,
        usefulSnapshotMs: cold.usefulAt ?? Number.NaN,
        warmRoutesMs,
        warmRouteSamples,
        panelsMs,
        filterMs,
        paletteMs,
        palettePreviewMs,
        patchesMs,
        graph,
        list,
        cls,
        layoutShiftEvidence,
        selectionBefore,
        selectionAfter,
        nodeCount: state.graphCounts.nodes,
        edgeCount: state.graphCounts.edges,
        browserErrors: errors,
      };
      const evaluation = evaluateDashboardTrace(dataset, metrics);
      const metadata = {
        node: process.version,
        os: {
          platform: platform(),
          release: release(),
          image: process.env.ImageOS ?? 'local',
          imageVersion: process.env.ImageVersion ?? null,
        },
        cpu: cpus().map(({ model, speed }) => ({ model, speed })),
        memory: { total: totalmem(), free: freemem() },
        browser: browser.version(),
        viewport: page.viewportSize(),
        runner: process.env.RUNNER_NAME ?? 'local',
        throttling: { cpu: 'disabled', network: 'disabled' },
        build: { ...productionManifest(), servedAssets: [...assets].sort(), mode: 'production' },
      };
      // CI keeps logs on every run but artifacts only on failure, so the numbers go to the log.
      process.stdout.write(
        `dashboard performance ${dataset}: ${JSON.stringify({
          runner: metadata.runner,
          coldShellMs: metrics.coldShellMs,
          usefulSnapshotMs: metrics.usefulSnapshotMs,
          summaries: evaluation.summaries,
          budgetSet: evaluation.budgetSet,
          budgets: evaluation.budgets,
          failures: evaluation.failures,
        })}\n`,
      );
      await testInfo.attach('dashboard-performance.json', {
        body: Buffer.from(
          JSON.stringify(
            {
              fixture: fixture.manifest,
              manifestHash: fixture.manifestHash,
              metrics,
              evaluation,
              metadata,
              capabilities: {
                palettePreview: {
                  available: true,
                  reason: null,
                },
                graphPanZoom: {
                  available: graph.interactionObserved,
                  reason: graph.interactionObserved
                    ? null
                    : 'Graph pan and canvas zoom were not both observed.',
                },
              },
            },
            null,
            2,
          ),
        ),
        contentType: 'application/json',
      });
      expect(
        await page.evaluate(() => [
          typeof window.__dashboardGraphHitTests,
          typeof window.__dashboardGraphLod,
          typeof window.__dashboardGraphPins,
          typeof window.__dashboardGraphScenario,
        ]),
      ).toEqual(['undefined', 'undefined', 'undefined', 'undefined']);
      const { hitTests, lod, pins } = await graphProbe(
        browser,
        new URL(page.url()).origin,
        dataset,
        chrome.count,
      );
      const canvasEvaluation = evaluateCanvasTrace(
        {
          browser: { name: 'chromium', version: browser.version() },
          budgetSet: traceBudgetPolicy().budgetSet,
          chrome: [chrome],
          hitTests: [hitTests],
          lod,
          pins,
        },
        chrome.count,
      );
      await testInfo.attach('graph-canvas-trace.json', {
        body: Buffer.from(
          JSON.stringify({ chrome, hitTests, lod, pins, canvasEvaluation }, null, 2),
        ),
        contentType: 'application/json',
      });
      process.stdout.write(
        `graph canvas ${dataset}: ${JSON.stringify({
          hitTestProbe: hitTests.hitTestProbe,
          lod,
          pins: pinSummary(pins),
          passed: canvasEvaluation.passed,
          failures: canvasEvaluation.failures,
          exceeded: canvasEvaluation.exceeded,
          pending: canvasEvaluation.pending,
        })}\n`,
      );
      expect([...assets].every((asset) => asset.startsWith('/__production/'))).toBe(true);
      expect(evaluation.failures).toEqual([]);
      expect(evaluation.pending).toEqual([]);
      expectLodEvidence(lod, chrome.count);
      expectPinEvidence(pins, chrome.count);
      expect(canvasEvaluation.failures).toEqual([]);
      expect(canvasEvaluation.pending).toEqual([
        'dropped frames at fit: compositor trace is not measured',
        // The dedicated canvas scenario tests record this section separately.
        `measurements: absent for tier ${chrome.count}`,
      ]);
    });
  }
}
