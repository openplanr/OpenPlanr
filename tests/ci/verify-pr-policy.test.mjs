import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { dump, load } from 'js-yaml';
import { missingGates, planGates } from '../../scripts/ci/verify-pr.mjs';
import {
  ALLOWED_FLAKES,
  ALLOWED_SKIPS,
  BROWSER_LANES,
  lessTested,
  owedReports,
  PINNED_STEPS,
  RUNNERS,
  readReport,
  readReports,
  unprovenResults,
} from '../../scripts/ci/verify-pr-policy.mjs';
import { TEST_SURFACE } from '../../scripts/ci/verify-pr-source.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const ci = load(read('.github/workflows/ci.yml'));
const browser = load(read('.github/workflows/browser.yml'));
const PARENT = join(realpathSync(tmpdir()), 'openplanr-verify-tests.noindex');
const dockerfile = read('scripts/ci/verify-pr.Dockerfile');

const planEdited = (workflow) =>
  planGates((path) => (path.endsWith('/ci.yml') ? dump(workflow) : read(path)));

// Resolves the few expressions the browser lanes use.
function evaluate(value, matrix, env = {}) {
  const heavy = matrix.lane === 'heavy';
  const known = {
    [`\${{ matrix.shard }}`]: matrix.shard,
    [`\${{ matrix.lane }}`]: matrix.lane,
    [`\${{ matrix.lane == 'heavy' && env.HEAVY_TESTS || '.' }}`]: heavy ? env.HEAVY_TESTS : '.',
    [`\${{ matrix.lane == 'heavy' && 'performance' || format('performance|{0}', env.HEAVY_TESTS) }}`]:
      heavy ? 'performance' : `performance|${env.HEAVY_TESTS}`,
  };
  const text = Object.entries(known).reduce(
    (result, [expression, replacement]) => result.replaceAll(expression, replacement),
    String(value),
  );
  assert.doesNotMatch(text, /\$\{\{/u);
  return text;
}

test('the browser lanes run exactly what the browser workflow runs', () => {
  const expected = ['canvas', 'dashboard', 'artifact'].flatMap((id) => {
    const job = browser.jobs[id];
    const matrix = job.strategy?.matrix ?? { lane: [undefined], shard: [undefined] };
    return matrix.lane.flatMap((lane) =>
      matrix.shard.map((shard) => ({
        id,
        name: evaluate(job.name, { lane, shard }, job.env),
        container: job.container,
        timeoutMinutes: job['timeout-minutes'],
        steps: job.steps
          .filter(({ run }) => run !== undefined && run !== 'npm ci')
          .filter((step) => step.if === undefined || (lane === 'rest' && shard === 1))
          .map(({ name, run, env = {}, 'timeout-minutes': timeoutMinutes }) => ({
            name,
            timeoutMinutes,
            script: evaluate(run, { lane, shard }, job.env),
            env: Object.fromEntries(
              Object.entries(env).map(([key, value]) => [
                key,
                evaluate(value, { lane, shard }, job.env),
              ]),
            ),
          })),
      })),
    );
  });
  assert.deepEqual(
    BROWSER_LANES.map(({ id, name, container, timeoutMinutes, steps }) => ({
      id,
      name,
      container,
      timeoutMinutes,
      steps: steps.map(({ name, timeoutMinutes, script, env }) => ({
        name,
        timeoutMinutes,
        script,
        env,
      })),
    })),
    expected,
  );
});

test('the plan covers every workflow job, and only the two pinned steps are replaced', () => {
  const plan = planGates(read);
  assert.deepEqual(
    [...new Set(plan.filter(({ context }) => context === 'ci').map(({ id }) => id))],
    Object.keys(ci.jobs).filter((id) => id !== 'changes' && id !== 'ci-passed'),
  );
  const replaced = ['dependency-review', 'changeset-bumps'];
  assert.deepEqual(
    plan.flatMap(({ steps }) => steps.flatMap(({ pinned }) => pinned ?? [])),
    replaced,
  );
  // An edited step keeps its old digest until main has the edit, so a value may repeat.
  assert.deepEqual(new Set(Object.values(PINNED_STEPS)), new Set(replaced));
  const floor = plan
    .find(({ id }) => id === 'static')
    .steps.find(({ script }) => script?.includes('Node floor') || script?.includes('node --test'));
  assert.equal(floor.node, '22.13.0');
  assert.deepEqual(missingGates(plan, plan), []);
  assert.equal(missingGates(plan, plan.slice(1)).length, plan[0].steps.length);
});

const uses = (action) => (step) => step.uses?.startsWith(`actions/${action}@`);
const named = (name) => (step) => step.name === name;
const install = ({ run }) => run === 'npm ci';
const change = (match, edit) => (job) => edit(job.steps.find(match));
const remove = (match) => (job) => job.steps.splice(job.steps.findIndex(match), 1);
/** Moves the step that `match` finds to just before the one that `target` finds. */
const move = (match, target) => (job) => {
  const [step] = job.steps.splice(job.steps.findIndex(match), 1);
  job.steps.splice(job.steps.findIndex(target), 0, step);
};
const append = (step) => (job) => job.steps.push(step);
const prepend = (step) => (job) => job.steps.unshift(step);
const COMMAND = { name: 'Extra', run: 'true' };
const RESTORE = 'Restore the generated runtime from the build job';
const PACK = 'Pack the generated and built outputs for the test jobs';
const STUDIO = 'Pack exact public candidates for linked private Studio verification';
const FLOOR = 'Verify Protocol imports, schema generation and validation on the minimum';
const minimum = ({ with: inputs }) => inputs?.['node-version'] === '22.13.0';

for (const [name, id, edit, reason] of [
  [
    'another download folder',
    'design-tests',
    change(uses('download-artifact'), (step) => {
      step.with.path = '/tmp';
    }),
    /^design-tests step 6 \(actions\/download-artifact@\w+\) has with\.path "\/tmp", expected "\$\{\{ runner\.temp \}\}"; review it and update SETUP_STEPS in scripts\/ci\/verify-pr-policy\.mjs$/u,
  ],
  [
    'a removed input',
    'build',
    change(uses('upload-artifact'), (step) => {
      delete step.with.overwrite;
    }),
    /^build step 8 \(.*\) has with\.overwrite undefined, expected true/u,
  ],
  [
    'an added input',
    'static',
    change(uses('upload-artifact'), (step) => {
      step.with['retention-days'] = 1;
    }),
    /^static step 9 \(.*\) has with\.retention-days 1, expected undefined/u,
  ],
  [
    'another Node version',
    'cli-tests',
    change(uses('setup-node'), (step) => {
      step.with['node-version'] = '22.13.0';
    }),
    /^cli-tests step 3 \(.*\) has with\.node-version "22\.13\.0", expected 24/u,
  ],
  [
    'another commit of an action',
    'build',
    change(uses('checkout'), (step) => {
      step.uses = `actions/checkout@${'a'.repeat(40)}`;
    }),
    /^build step 1 \(.*\) has uses "actions\/checkout@a{40}", expected "actions\/checkout@[0-9a-f]{40}"/u,
  ],
  [
    'no checkout',
    'build',
    remove(uses('checkout')),
    /^build step 1 is "actions\/setup-node@\w+", expected actions\/checkout@/u,
  ],
  [
    'no download',
    'pipeline-tests',
    remove(uses('download-artifact')),
    /^pipeline-tests step 5 is "Restore .*", expected actions\/download-artifact@/u,
  ],
  [
    'no install',
    'static',
    remove(install),
    /^static step 3 is "Keep private .*", expected npm ci;/u,
  ],
  [
    'no upload',
    'static',
    remove(uses('upload-artifact')),
    /^static step 9 is "Verify generated custody", expected actions\/upload-artifact@/u,
  ],
  [
    'a download after the restore',
    'skill-runtime-tests',
    move(named(RESTORE), uses('download-artifact')),
    /^skill-runtime-tests step 5 is "Restore .*", expected actions\/download-artifact@/u,
  ],
  [
    'an install before setup-node',
    'supporting-package-tests',
    move(install, uses('setup-node')),
    /^supporting-package-tests step 4 is "npm ci", expected actions\/setup-node@/u,
  ],
  [
    'an upload before the step that writes its files',
    'static',
    move(uses('upload-artifact'), named(STUDIO)),
    /^static step 8 is "actions\/upload-artifact@\w+", expected Pack exact public candidates/u,
  ],
  [
    'an earlier switch to the minimum runtime',
    'static',
    move(minimum, named('Verify generated custody')),
    /^static step 11 is "Verify generated custody", expected Verify Protocol imports/u,
  ],
  [
    'a runtime switch after the check that needs it',
    'static',
    move(named(FLOOR), minimum),
    /^static step 22 is missing, expected Verify Protocol imports/u,
  ],
  [
    'a command before the setup',
    'cli-tests',
    prepend(COMMAND),
    /^cli-tests step 1 is "Extra", expected Require the Build generated outputs job/u,
  ],
  [
    'a command between the archive and its upload',
    'build',
    move(named(PACK), named('Build in dependency order without tracked drift')),
    /^build step 6 is "Build in dependency order .*", expected actions\/upload-artifact@/u,
  ],
  [
    'a command after the build upload',
    'build',
    append(COMMAND),
    /^build step 9 \(Extra\) comes after the last expected step/u,
  ],
  [
    'a command on the minimum runtime',
    'static',
    append({ name: 'Extra', run: 'node --test tests/protocol' }),
    /^static step 22 \(Extra\) comes after the last expected step/u,
  ],
  ...['checkout', 'setup-node', 'upload-artifact'].map((action) => [
    `an added ${action}`,
    'design-tests',
    append(ci.jobs.static.steps.find(uses(action))),
    new RegExp(
      `^design-tests step 9 \\(actions/${action}@\\w+\\) comes after the last expected step`,
      'u',
    ),
  ]),
  [
    'an added download',
    'static',
    (job) => job.steps.splice(4, 0, ci.jobs['cli-tests'].steps.find(uses('download-artifact'))),
    /^static step 5 is "actions\/download-artifact@\w+", expected Pack exact public candidates/u,
  ],
  ...[
    ['an upload', { ...ci.jobs.static.steps.find(uses('upload-artifact')), name: RESTORE }],
    ['an install', { name: RESTORE, run: 'npm ci' }],
  ].map(([what, step]) => [
    `${what} under the name of an expected command`,
    'cli-tests',
    (job) => job.steps.splice(job.steps.findIndex(named(RESTORE)), 0, step),
    /^cli-tests step 6 is "(?:actions\/upload-artifact@\w+|npm ci)", expected Restore the generated runtime/u,
  ]),
  [
    'an added install',
    'cli-tests',
    append({ name: 'Again', run: 'npm ci' }),
    /^cli-tests step 8 \(Again\) comes after the last expected step/u,
  ],
  [
    'a job that no longer needs the build',
    'cli-tests',
    (job) => {
      job.needs = ['changes'];
    },
    /^cli-tests needs \["changes"\], expected \["build","changes"\];/u,
  ],
  [
    'a job that needs another one',
    'static',
    (job) => {
      job.needs = 'build';
    },
    /^static needs \["build"\], expected \[\];/u,
  ],
])
  test(`the plan refuses ${name}`, () => {
    const changed = structuredClone(ci);
    edit(changed.jobs[id]);
    assert.throws(() => planEdited(changed), { message: reason });
  });

test('the plan refuses a job whose setup steps are not listed', () => {
  const changed = structuredClone(ci);
  changed.jobs['new-job'] = structuredClone(ci.jobs['cli-tests']);
  changed.jobs['new-job'].if = `\${{ !cancelled() }}`;
  assert.throws(() => planEdited(changed), {
    message: /^new-job has no entry in SETUP_STEPS; review it/u,
  });
});

test('the plan accepts new and reordered commands between the setup steps', () => {
  const changed = structuredClone(ci);
  const { steps } = changed.jobs.static;
  steps.splice(4, 0, COMMAND);
  move(
    named('Lint the source comments'),
    named('Lint the public documentation'),
  )(changed.jobs.static);
  append({ run: 'true' })(changed.jobs['cli-tests']);
  const count = (plan) => plan.flatMap(({ steps }) => steps).length;
  // One in static, and one in each of the three CLI shards.
  assert.equal(count(planEdited(changed)), count(planGates(read)) + 4);
});

test('the verify:pr image matches the workflow image and Node versions', () => {
  const [, tag, digest] = /^FROM (\S+)@(sha256:[0-9a-f]{64})$/mu.exec(dockerfile);
  assert.ok(digest);
  for (const { container } of BROWSER_LANES) assert.equal(container, tag);
  const { version } = JSON.parse(read('package-lock.json')).packages['node_modules/playwright'];
  assert.match(tag, new RegExp(`:v${version.replaceAll('.', '\\.')}-`, 'u'));
  assert.match(dockerfile, /install_node 24\.\d+\.\d+ [0-9a-f]{64}/u);
  assert.match(dockerfile, /install_node 22\.13\.0 [0-9a-f]{64}/u);
});

test('each runner report is read by file and full title', () => {
  const read = (runner) =>
    readReport(
      runner,
      readFileSync(join(root, `tests/ci/verify-pr/captured/${runner}.json`), 'utf8'),
    );
  assert.deepEqual(read('node'), [
    { name: 'sample/a.test.mjs › plain', status: 'passed' },
    { name: 'sample/a.test.mjs › skipped with reason', status: 'skipped' },
    { name: 'sample/a.test.mjs › todo', status: 'skipped' },
    { name: 'sample/a.test.mjs › outer › inner', status: 'passed' },
    { name: 'sample/a.test.mjs › outer › inner skip', status: 'skipped' },
    { name: 'sample/a.test.mjs › whole suite', status: 'skipped' },
    { name: 'sample/a.test.mjs › runtime skip', status: 'skipped' },
  ]);
  assert.deepEqual(read('vitest'), [
    { name: 'sample/a.test.ts › outer › passes', status: 'passed' },
    { name: 'sample/a.test.ts › outer › skips', status: 'skipped' },
    { name: 'sample/a.test.ts › outer › later', status: 'todo' },
  ]);
  assert.deepEqual(read('playwright'), [
    { name: 'sample/a.spec.ts › suite › passes', status: 'passed' },
    { name: 'sample/a.spec.ts › suite › retries', status: 'flaky' },
    { name: 'sample/a.spec.ts › suite › skips', status: 'skipped' },
  ]);
  assert.throws(() => readReport('jest', '{}'), /no reader for a jest report/u);
});

test('a Vitest file that fails outside its tests is a failure', () => {
  const report = (assertionResults) =>
    JSON.stringify({
      testResults: [{ name: '/work/a.test.ts', status: 'failed', assertionResults }],
    });
  const broken = { name: 'a.test.ts › the file itself', status: 'failed' };
  assert.deepEqual(readReport('vitest', report([])), [broken]);
  const skipped = { ancestorTitles: ['outer'], title: 'inner', status: 'skipped' };
  assert.deepEqual(readReport('vitest', report([skipped])), [
    { name: 'a.test.ts › outer › inner', status: 'skipped' },
    broken,
  ]);
});

test('the reporter records a node --test run and stays out of the runs its tests start', () => {
  mkdirSync(PARENT, { recursive: true });
  const directory = mkdtempSync(join(PARENT, 'reports-'));
  try {
    writeFileSync(
      join(directory, 'a.test.mjs'),
      `import test from 'node:test';
import { ok } from 'node:assert';
test('clean', () => ok(!process.env.VERIFY_PR_REPORTS && !process.env.NODE_OPTIONS));
test('skips', { skip: true }, () => {});
`,
    );
    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    const reporter = join(root, 'scripts/ci/verify-pr-reports.cjs');
    const options = `--require=${reporter} --test-reporter=spec --test-reporter-destination=stdout --test-reporter=${reporter} --test-reporter-destination=stderr`;
    const reports = join(directory, 'reports');
    const run = (file, folder) =>
      spawnSync(process.execPath, ['--test', file], {
        cwd: directory,
        encoding: 'utf8',
        env: {
          ...env,
          NODE_OPTIONS: options,
          VERIFY_PR_NODE_OPTIONS: options,
          VERIFY_PR_REPORTS: folder,
        },
      });
    const { status, stdout } = run('a.test.mjs', reports);
    assert.equal(status, 0, stdout);
    const { runners, files, skipped } = readReports(reports);
    assert.deepEqual(runners, { node: { reports: 1, ran: 1 } });
    assert.equal(files.length, 1);
    assert.equal(skipped.length, 1);
    writeFileSync(
      join(directory, 'hook.test.mjs'),
      `import { after, describe, it } from 'node:test';
describe('suite', () => { after(() => { throw new Error('hook'); }); it('passes', () => {}); });
`,
    );
    const hook = join(directory, 'hook');
    assert.equal(run('hook.test.mjs', hook).status, 1);
    assert.match(readReports(hook).failed.join(), /hook\.test\.mjs › suite$/u);
    writeFileSync(join(reports, 'vitest-1.json'), '');
    assert.match(readReports(reports).unreadable[0], /^vitest-1\.json: /u);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a skip or a retry counts only in the job it is listed for', () => {
  const [flake] = ALLOWED_FLAKES.dashboard;
  const results = {
    runners: { playwright: { reports: 1, ran: 1 } },
    missing: [],
    failed: [],
    unreadable: [],
    skipped: [],
  };
  assert.deepEqual(unprovenResults('dashboard', { ...results, flaky: [flake] }), []);
  assert.deepEqual(unprovenResults('canvas', { ...results, flaky: [flake] }), [
    `passed only on a retry: ${flake}`,
  ]);
  assert.deepEqual(unprovenResults('new-job', { ...results, flaky: [] }), [
    'new-job has no entry in RUNNERS',
  ]);
  for (const [job, names] of Object.entries(ALLOWED_SKIPS)) {
    const runners = Object.fromEntries(RUNNERS[job].map((name) => [name, { reports: 1, ran: 1 }]));
    const skipping = { ...results, runners, flaky: [], skipped: names };
    assert.deepEqual(unprovenResults(job, skipping), []);
    assert.equal(
      unprovenResults('canvas', { ...results, flaky: [], skipped: names }).length,
      names.length,
    );
  }
});

test('every listed skip and retry names a test that exists', () => {
  for (const name of [ALLOWED_SKIPS, ALLOWED_FLAKES].flatMap((list) =>
    Object.values(list).flat(),
  )) {
    const [file, ...titles] = name.split(' › ');
    const source = read(file);
    // One title is built from the element count.
    for (const title of titles) assert.ok(source.includes(title.replace(/^the \d+-/u, '')), name);
  }
});

test('a job that reports less than main did, over all its shards, is named', () => {
  const shard = (name, ran, files = ['a']) => ({
    job: 'cli',
    name,
    runners: { vitest: { reports: 1, ran } },
    files,
  });
  const main = [shard('1/2', 8), shard('2/2', 2, ['b', 'removed'])];
  const less = (...gates) => lessTested(gates, main, (file) => file !== 'removed');
  assert.deepEqual(less(shard('1/2', 3, ['b']), shard('2/2', 7)), []);
  assert.deepEqual(less(shard('1/2', 8), shard('2/2', 1, ['b'])), [
    { job: 'cli', reports: [], tests: ['cli: 9 vitest tests ran, 10 on main'] },
  ]);
  assert.deepEqual(less(shard('1/2', 20)), [
    {
      job: 'cli',
      reports: ['cli: 1 vitest reports, 2 on main', 'cli: no result from b, which main has'],
      tests: [],
    },
  ]);
  assert.equal(less()[0].tests[0], 'cli: 0 vitest tests ran, 10 on main');
});

test('every step that runs tests must write a report for each of its commands', () => {
  const owed = planGates(read).flatMap(({ id, steps }) => {
    const count = steps.reduce((sum, { script = '' }) => sum + owedReports(script), 0);
    return count > 0 ? [[id, count]] : [];
  });
  assert.deepEqual([...new Set(owed.map(([id]) => id))].sort(), Object.keys(RUNNERS).sort());
  assert.deepEqual(new Map(owed).get('supporting-package-tests'), 6);
});

test('the changed test setup covers what chooses, supports or approves tests', () => {
  for (const path of [
    'packages/pipeline/tests/artifact/__snapshots__/board.png',
    'packages/cli/tests/e2e/helpers/installed-pipeline.ts',
    'packages/pipeline/tests/pipeline/helpers/fixture.mjs',
    'scripts/run-focused-tests.mjs',
    'packages/pipeline/scripts/run-test-group.mjs',
    'packages/cli/scripts/run-dashboard-browser-tests.mjs',
    'packages/cli/tests/e2e/baselines/linux/home.png',
    'packages/cli/vitest.config.ts',
    'tests/support/browser-launcher.mjs',
  ])
    assert.match(path, TEST_SURFACE, path);
  assert.doesNotMatch('packages/cli/tests/goal.test.ts', TEST_SURFACE);
});
