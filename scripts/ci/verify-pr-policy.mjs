// What a verify:pr run accepts: the browser lanes, the steps it replaces, the reports each job must
// write, and the tests that may skip or pass on a retry.
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMANDS } from '../run-ci-parity.mjs';

/** The runner and image of the workflows, which verify-pr.Dockerfile stands in for. */
export const RUNS_ON = 'ubuntu-24.04';
export const PLAYWRIGHT_IMAGE = 'mcr.microsoft.com/playwright:v1.66.1-noble';

/**
 * The workflow steps that read GitHub, by the digest of the whole step, and the gate that stands in
 * for each. An edited step no longer matches and stops the run until its digest is reviewed. Keep the
 * old digest beside the new one until main has the edited step.
 */
export const PINNED_STEPS = Object.freeze({
  '55d2800df180d2e353cb9aecaaf74fb4c5c62947b1a1416e9f6a280d236ec0fb': 'dependency-review',
  bd6272eb8ba9901cc0aaabfef47fce06d3ae877e7ef1fed9f2c10019eec5c596: 'dependency-review',
  a22c157baf50632ccbfcf18149cbfaebfc4c6ec4da00e2e1fc9700ec38ff88da: 'changeset-bumps',
});

/**
 * The ci.yml jobs that verify:pr leaves out, with the digests of their reviewed content: `changes`
 * only selects jobs, and `ci-passed` only reads their results. Handle an edit as for a step.
 */
export const PINNED_JOBS = Object.freeze({
  changes: ['c72f126cfa1285aa4a77d1721d0514bf73f672190ab018cf8618b2464e7e6df8'],
  'ci-passed': ['4025b17a7d0c8b1131a341fe395131049eea27e53132517b072c9bcfa7f67f14'],
});

const CHECKOUT = { uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1' };
const SETUP_NODE = 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce';
const UPLOAD = 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9';
const DOWNLOAD = 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333';
const RUNNER_TEMP = `\${{ runner.temp }}`;
const NODE_24 = { uses: SETUP_NODE, with: { 'node-version': 24, cache: 'npm' } };
const INSTALL = { run: 'npm ci' };

function testJob(...afterCheckout) {
  return {
    needs: ['build', 'changes'],
    steps: [
      'Require the Build generated outputs job to have succeeded',
      CHECKOUT,
      ...afterCheckout,
      NODE_24,
      INSTALL,
      { uses: DOWNLOAD, with: { name: 'build-outputs', path: RUNNER_TEMP } },
      'Restore the generated runtime from the build job',
      COMMANDS,
    ],
  };
}

/**
 * The setup steps of each replayed ci.yml job, in order. verify:pr does these steps itself, so an edit
 * to one is refused until it is reviewed here. A string names a command step whose place matters, and
 * `COMMANDS` stands for any other command steps.
 * Unlike a digest above, an old value is replaced, never kept beside the new one: only the commit
 * under test is compared. Change this list and ci.yml in one pull request, then verify it with
 * `--reviewed-tool <sha> --gate-files-changed`.
 */
export const SETUP_STEPS = Object.freeze({
  build: {
    needs: [],
    steps: [
      CHECKOUT,
      NODE_24,
      INSTALL,
      COMMANDS,
      'Pack the generated and built outputs for the test jobs',
      // Last, because the replay takes the archive when the job ends.
      {
        uses: UPLOAD,
        with: {
          name: 'build-outputs',
          path: `${RUNNER_TEMP}/build-outputs.tgz`,
          'if-no-files-found': 'error',
          'compression-level': 0,
          'retention-days': 30,
          overwrite: true,
        },
      },
    ],
  },
  static: {
    needs: [],
    steps: [
      CHECKOUT,
      NODE_24,
      INSTALL,
      COMMANDS,
      'Pack exact public candidates for linked private Studio verification',
      {
        uses: UPLOAD,
        with: {
          name: 'studio-public-candidate',
          path: `${RUNNER_TEMP}/studio-public-candidate/`,
          'if-no-files-found': 'error',
        },
      },
      COMMANDS,
      { uses: SETUP_NODE, with: { 'node-version': '22.13.0' } },
      'Verify Protocol imports, schema generation and validation on the minimum',
    ],
  },
  'design-tests': testJob('Trust the workspace for git'),
  'supporting-package-tests': testJob('Trust the workspace for git'),
  'skill-runtime-tests': testJob(),
  'pipeline-tests': testJob(),
  'cli-tests': testJob(),
});

/** The digest of the browser workflow that the lanes below replay. Update both together. */
export const BROWSER_WORKFLOW_SHA256 =
  '20129d42534126787332df69f9554b36cea98c4e20c0efe42ed32422f940d43a';

const step = (name, script, env = {}, timeoutMinutes = undefined) => ({
  name,
  node: '24',
  script,
  workingDirectory: '.',
  env,
  timeoutMinutes,
});
const PREPARE = [
  step(
    'Trust the workspace for git',
    'git config --global --add safe.directory "$GITHUB_WORKSPACE"',
  ),
  step('Generate workspace package assets', 'npm run generate'),
];
const HEAVY_TESTS =
  'canvas parity rows|tablets and phones|shared presentation across every Operate|palette preview named|sprint evidence and honest';
const CHROMIUM = { PLANR_BROWSER_TESTS: '1', PLANR_BROWSER_ENGINE: 'chromium' };

function lane(id, name, steps) {
  return {
    id,
    name,
    container: PLAYWRIGHT_IMAGE,
    timeoutMinutes: 12,
    producer: false,
    consumer: false,
    steps: [...PREPARE, ...steps],
  };
}

function dashboardLane(kind, shard) {
  const heavy = kind === 'heavy';
  return lane('dashboard', `Dashboard Chromium ${kind} ${shard}/3`, [
    ...(!heavy && shard === 1
      ? [
          step(
            'Run the dashboard brand and shared-pattern browser tests',
            'npm run test:brand:browser --workspace=@openplanr/dashboard-app',
          ),
        ]
      : []),
    step(
      'Run dashboard browser verification against local workspace packages',
      `npm run test:browser --workspace=openplanr -- --grep="$SELECT" --grep-invert="$EXCLUDE" --fully-parallel --shard=${shard}/3`,
      {
        CI: 'true',
        SELECT: heavy ? HEAVY_TESTS : '.',
        EXCLUDE: heavy ? 'performance' : `performance|${HEAVY_TESTS}`,
      },
      8,
    ),
  ]);
}

const artifactTests = (...names) =>
  names.map((name) => `packages/artifact/tests/${name}.browser.test.mjs`).join(' ');

/** Every lane of the browser workflow, matrix entries expanded. */
export const BROWSER_LANES = Object.freeze([
  lane('canvas', 'Canvas Chromium', [
    step('Build workspace packages', 'npm run build'),
    step(
      'Run the canvas functional specs against local workspace packages',
      "npm run test:browser --workspace=@openplanr/canvas -- --grep-invert '(bench-trace|budgets)\\.spec\\.ts'",
      { CI: 'true' },
    ),
  ]),
  ...['heavy', 'rest'].flatMap((kind) => [1, 2, 3].map((shard) => dashboardLane(kind, shard))),
  lane('artifact', 'Artifact Chromium', [
    step(
      'Run hostile sandbox certification',
      'node --test packages/pipeline/tests/artifact/sandbox-hostile.test.mjs',
      { ...CHROMIUM, PLANR_REQUIRE_BROWSER: '1' },
    ),
    step(
      'Verify the shared editor',
      `node --test --test-concurrency=1 ${artifactTests('diagram-editor', 'diagram-editor-host', 'diagram-conflicts', 'diagram-source-panel')}`,
      CHROMIUM,
    ),
    step(
      'Verify the read-only studio, pin stability and frame budget',
      `PLANR_STUDIO_IDENTITY_EVIDENCE="$RUNNER_TEMP/studio-identity-chromium" node --test --test-concurrency=1 ${artifactTests('diagram-studio', 'pin-stability', 'frame-budget', 'studio-identity', 'studio-menu', 'browser-sandbox', 'diagram-review-shell')}`,
      CHROMIUM,
    ),
  ]),
]);

/** The test runners that must report in each job, by job id. */
export const RUNNERS = Object.freeze({
  static: ['node'],
  'supporting-package-tests': ['node', 'vitest'],
  'design-tests': ['node'],
  'skill-runtime-tests': ['node'],
  'pipeline-tests': ['node'],
  'cli-tests': ['vitest'],
  canvas: ['playwright'],
  dashboard: ['playwright'],
  artifact: ['node'],
});

/** Jobs that install packages from npm while they run; every other job has no network at all. */
export const ONLINE_JOBS = new Set(['static', 'cli-tests', 'dashboard']);

/** Tests that the hosted Linux jobs also skip, by job id, as `file › full title`. */
export const ALLOWED_SKIPS = Object.freeze({
  'supporting-package-tests': [
    // Runs nightly: Playwright holds the process for about 30 s.
    'tests/protocol/browser-launcher.test.mjs › a browser that never starts fails its launch quickly with a named error',
    // Runs in the static job, on the minimum Node.js version.
    'tests/protocol/protocol-runtime-floor.test.mjs › Protocol root and browser exports import and validate on the advertised Node floor',
    // Timing traces, which run nightly.
    'packages/artifact/tests/diagram-editor-canvas.browser.test.mjs › the 708-element editor meets SVG pan and zoom renderer budgets',
    'packages/artifact/tests/diagram-editor-canvas.browser.test.mjs › the 5000-element editor meets SVG pan and zoom renderer budgets',
  ],
  'design-tests': [
    // Root can always remove the folder.
    'packages/design/tests/font-fetch.test.mjs › reports the path and reason when a read-only stale staging subfolder cannot be removed',
    // Needs a checkout of the share service.
    'packages/design/tests/share.browser.test.mjs › local Share UI publishes a permanent review usable by another browser after local shutdown',
  ],
  'skill-runtime-tests': [
    // Linux reads process state from /proc, which the test cannot make unavailable.
    'tests/skill-runtime/delegate-observability.test.mjs › unavailable process inspection fails before spawning an adapter',
  ],
  'pipeline-tests': [
    // Runs in the artifact browser lane.
    'packages/pipeline/tests/artifact/sandbox-hostile.test.mjs › real browser keeps dynamic artifacts useful while hostile capabilities fail closed',
    // Browser-gated, and the job does not opt in.
    'packages/pipeline/tests/design-engine/board-round.test.mjs › the board shows every image variant in the browser',
    'packages/pipeline/tests/artifact/design-board-integration.test.mjs › real board restores every round and export control on the shared shell',
    'packages/pipeline/tests/artifact/design-board-integration.test.mjs › real board reports corrupted embedded state before mounting authored frames or writing feedback',
    'packages/pipeline/tests/artifact/design-board-integration.test.mjs › served board pins switch supports Enter and Space while durable open counts ignore thread filters',
    'packages/pipeline/tests/artifact/local-shell.test.mjs › document presentation uses authenticated natural sizing, outer scrolling, and overlay feedback',
    'packages/pipeline/tests/artifact/local-shell.test.mjs › real browser stage preserves dynamic interaction, comment routing, accessibility, and approved visuals',
    'packages/pipeline/tests/artifact/review-interactions.test.mjs › real browser review supports dynamic artifacts, comments, threads, decisions, and mobile focus',
    'packages/pipeline/tests/artifact/share-ui.test.mjs › real browser share receipt is explicit, focus-safe, upload-safe, and visually approved',
    // Need a Node.js 20.0.0 binary.
    'packages/pipeline/tests/dashboard/dashboard-audit-display-packed.test.mjs › packed audit verifier executes under exact Node 20.0.0',
    'packages/pipeline/tests/dashboard/dashboard-display-packed.test.mjs › packed display verifier executes under exact Node 20.0.0',
    'packages/pipeline/tests/dashboard/operate-experience-surface-node20-compat.test.mjs › complete clean packed surface assertion executes under exact Node 20.0.0',
  ],
  'cli-tests': [
    // Compares design sources that are not in the repository.
    'packages/cli/tests/dashboard/premium-dashboard-fixtures.test.ts › deterministic premium dashboard fixtures › matches all available approved artboard source digests',
  ],
});

/** Tests that may pass on Playwright's own retry, by lane id. */
export const ALLOWED_FLAKES = Object.freeze({
  dashboard: [
    'packages/cli/tests/e2e/fixtures/dashboard-verified-detail.ts › opens verified task content from a CLI graph with structured preserve entries',
  ],
});

const WORKSPACE_PREFIX = /^\/work\//u;

function readPlaywright({ config, suites, errors }) {
  if (errors.length > 0) throw new Error(errors[0].message);
  const visit = ({ specs = [], suites: nested = [], title }, parents, depth) => {
    // The first level is the file itself.
    const titles = depth === 0 ? parents : [...parents, title];
    return [
      ...specs.flatMap((spec) =>
        spec.tests.map(({ status }) => ({
          file: join(config.rootDir, spec.file),
          title: [...titles, spec.title].join(' › '),
          status: { expected: 'passed', unexpected: 'failed' }[status] ?? status,
        })),
      ),
      ...nested.flatMap((suite) => visit(suite, titles, depth + 1)),
    ];
  };
  return suites.flatMap((suite) => visit(suite, [], 0));
}

const READERS = {
  node: ({ tests }) => tests,
  vitest: ({ testResults }) =>
    testResults.flatMap(({ name, status: outcome, assertionResults }) => [
      ...assertionResults.map(({ ancestorTitles, title, status }) => ({
        file: name,
        title: [...ancestorTitles, title].join(' › '),
        status,
      })),
      // A file whose import or hook throws fails without a failed test.
      ...(outcome === 'failed' ? [{ file: name, title: 'the file itself', status: outcome }] : []),
    ]),
  playwright: readPlaywright,
};

/** Reads one runner report into `{ name, status }` entries; anything unexpected throws. */
export function readReport(runner, text) {
  if (!Object.hasOwn(READERS, runner)) throw new Error(`no reader for a ${runner} report`);
  return READERS[runner](JSON.parse(text)).map(({ file, title, status }) => {
    if (typeof file !== 'string' || typeof title !== 'string' || typeof status !== 'string')
      throw new Error('a test has no file, title or status');
    return { name: `${file.replace(WORKSPACE_PREFIX, '')} › ${title}`, status };
  });
}

/** Adds up a step's reports: for each runner, the number of reports and of tests that ran. */
export function readReports(directory) {
  const result = { runners: {}, files: [], failed: [], skipped: [], flaky: [], unreadable: [] };
  for (const file of readdirSync(directory).sort()) {
    const runner = file.split('-')[0];
    try {
      const path = join(directory, file);
      if (!lstatSync(path).isFile()) throw new Error('not a regular file');
      const tests = readReport(runner, readFileSync(path, 'utf8'));
      result.runners[runner] ??= { reports: 0, ran: 0 };
      const count = result.runners[runner];
      count.reports += 1;
      for (const { name, status } of tests) {
        if (status === 'passed' || status === 'failed' || status === 'flaky') count.ran += 1;
        else result.skipped.push(name);
        if (status === 'failed' || status === 'flaky') result[status].push(name);
      }
      result.files.push(...new Set(tests.map(({ name }) => name.split(' › ')[0])));
    } catch (error) {
      result.unreadable.push(`${file}: ${error.message}`);
    }
  }
  return result;
}

const TEST_COMMAND = /\bnpm (?:run )?test\b|\bnode --test\b|\b(?:vitest|playwright test)\b/u;

/** The fewest reports a step must write: one for each line that runs tests. */
export const owedReports = (script) =>
  script.split('\n').filter((line) => TEST_COMMAND.test(line)).length;

/** Lists why a gate that exited 0 still does not count as passed. */
export function unprovenResults(jobId, { runners, missing, failed, skipped, flaky, unreadable }) {
  const allowed = (list) => (name) => !(list[jobId] ?? []).includes(name);
  const owed = RUNNERS[jobId] ?? [];
  return [
    ...(owed.length === 0 ? [`${jobId} has no entry in RUNNERS`] : []),
    ...owed.filter((name) => !(runners[name]?.ran > 0)).map((name) => `no ${name} test ran`),
    ...unreadable.map((reason) => `unreadable report ${reason}`),
    ...missing.map((reason) => `missing report: ${reason}`),
    ...failed.map((name) => `failed: ${name}`),
    ...skipped.filter(allowed(ALLOWED_SKIPS)).map((name) => `skipped: ${name}`),
    ...flaky.filter(allowed(ALLOWED_FLAKES)).map((name) => `passed only on a retry: ${name}`),
  ];
}

/** Adds up what each job reported, over all its shards and lanes. */
function totalByJob(gates) {
  const jobs = new Map();
  for (const { job, ...gate } of gates) {
    if (!jobs.has(job)) jobs.set(job, { runners: {}, files: new Set() });
    const { runners, files } = jobs.get(job);
    for (const file of gate.files ?? []) files.add(file);
    for (const [runner, { reports, ran }] of Object.entries(gate.runners ?? {})) {
      runners[runner] ??= { reports: 0, ran: 0 };
      runners[runner].reports += reports;
      runners[runner].ran += ran;
    }
  }
  return jobs;
}

/**
 * Lists the jobs that report less than they did in `baseline`, the last green run of main: the
 * reports that are missing, and the runners that ran fewer tests. `exists` tells whether the commit
 * still has a file.
 */
export function lessTested(gates, baseline, exists) {
  const now = totalByJob(gates);
  return [...totalByJob(baseline)].flatMap(([job, before]) => {
    const { runners, files } = now.get(job) ?? { runners: {}, files: new Set() };
    const fewer = (key, what) =>
      Object.entries(before.runners)
        .map(([runner, counts]) => [runner, runners[runner]?.[key] ?? 0, counts[key]])
        .filter(([, count, wanted]) => count < wanted)
        .map(([runner, count, wanted]) => `${job}: ${count} ${runner} ${what}, ${wanted} on main`);
    const silent = [...before.files]
      .filter((file) => !files.has(file) && exists(file))
      .map((file) => `${job}: no result from ${file}, which main has`);
    const lost = {
      reports: [...fewer('reports', 'reports'), ...silent],
      tests: fewer('ran', 'tests ran'),
    };
    return lost.reports.length + lost.tests.length > 0 ? [{ job, ...lost }] : [];
  });
}
