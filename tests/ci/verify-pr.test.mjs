import assert from 'node:assert/strict';
import {
  appendFileSync,
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Containers } from '../../scripts/ci/verify-pr-containers.mjs';
import { lastGreenMain } from '../../scripts/ci/verify-pr-source.mjs';
import { nodeReport, playwrightReport, withFixture } from './verify-pr/fixture.mjs';

const failures = ({ gates }) =>
  gates.filter(({ status }) => status !== 'passed').map(({ name }) => name);

const KNOWN_BAD = [
  {
    name: 'a failing test',
    commit: (fixture) => fixture.commit({ 'report.json': nodeReport(['adds', 'failed']) }),
    failed: ['pipeline-tests'],
    reason: /Test exited with 1/u,
  },
  {
    name: 'a failed test behind a command that exits 0',
    commit: (fixture) =>
      fixture.commit({ 'focused.json': nodeReport(['reads', 'passed'], ['writes', 'failed']) }),
    failed: ['static'],
    reason: /failed: a\.test\.mjs › writes/u,
  },
  {
    name: 'a test command that writes no report in a job whose other reports are there',
    commit: (fixture) => fixture.commit({ silent: '' }),
    failed: ['Dashboard Chromium rest 1/3'],
    reason: /missing report: "Run the dashboard brand .* tests" wrote 0, expected at least 1/u,
  },
  {
    name: 'a lint error',
    commit: (fixture) =>
      fixture.commit({ 'source.txt': 'debugger\n', 'projection.txt': 'DEBUGGER\n' }),
    failed: ['static'],
    reason: /Lint exited with 1/u,
  },
  {
    name: 'generated drift',
    commit: (fixture) => fixture.commit({ 'source.txt': 'edited\n' }),
    failed: ['build', 'pipeline-tests'],
    reason: /Verify no drift exited with 1[\s\S]*the build gate did not pass/u,
  },
  {
    name: 'a failing browser lane',
    commit: (fixture) =>
      fixture.commit({ 'canvas.json': playwrightReport('unexpected', 'expected') }),
    failed: ['Canvas Chromium'],
    reason: /functional specs .* exited with 1/u,
  },
  {
    name: 'a test that skips without being listed',
    commit: (fixture) =>
      fixture.commit({ 'report.json': nodeReport(['adds', 'passed'], ['divides', 'skipped']) }),
    failed: ['pipeline-tests'],
    reason: /skipped: a\.test\.mjs › divides/u,
  },
  {
    name: 'a browser test that passes only on a retry',
    commit: (fixture) => fixture.commit({ 'canvas.json': playwrightReport('flaky', 'expected') }),
    failed: ['Canvas Chromium'],
    reason: /passed only on a retry: browser\/a\.spec\.ts › draws 0/u,
  },
  {
    name: 'a report cut short',
    commit: (fixture) => fixture.commit({ 'report.json': '{"tests":[' }),
    failed: ['pipeline-tests'],
    reason: /unreadable report node-\d+\.json/u,
  },
  {
    name: 'a suite that runs nothing',
    commit: (fixture) => fixture.commit({ 'canvas.json': playwrightReport() }),
    failed: ['Canvas Chromium'],
    reason: /no playwright test ran/u,
  },
];

const editStep = (jobId, name, edit) => (fixture) =>
  fixture.commitWorkflow(({ jobs }) => {
    const { steps } = jobs[jobId];
    const index = steps.findIndex((step) => step.name === name || step.uses?.startsWith(name));
    // The fixture shares its setup steps between jobs.
    steps[index] = structuredClone(steps[index]);
    edit(steps[index]);
  });

const REFUSED_PLANS = [
  ...['changes', 'ci-passed'].map((id) => ({
    name: `a gate added to ${id}, which is not replayed`,
    commit: (fixture) =>
      fixture.commitWorkflow(({ jobs }) => {
        jobs[id].steps.push({ name: 'New gate', run: 'exit 1' });
      }),
    reason: new RegExp(
      `${id} changed \\(SHA-256 [0-9a-f]{64}\\).*review its steps \\(.*New gate\\)`,
      'u',
    ),
  })),
  {
    name: 'an install of another folder',
    commit: editStep('static', 'Install the root lockfile', (step) => {
      step['working-directory'] = 'examples';
    }),
    reason: /static step 3 \(Install the root lockfile\) sets working-directory/u,
  },
  {
    name: 'a job without setup-node',
    commit: (fixture) =>
      fixture.commitWorkflow(({ jobs }) => {
        jobs.static.steps.splice(1, 1);
      }),
    reason: /static step \(Lint\) has no setup-node with a node-version before it/u,
  },
  {
    name: 'a step that uses Node.js before setup-node selects it',
    commit: (fixture) =>
      fixture.commitWorkflow(({ jobs }) => {
        jobs.static.steps.unshift({ name: 'Early', run: 'node early.mjs' });
      }),
    reason: /static step \(Early\) has no setup-node with a node-version before it/u,
  },
  {
    name: 'a checkout of another commit',
    commit: editStep('static', 'actions/checkout@', (step) => {
      step.with = { ref: 'main' };
    }),
    reason: /static step 1 \(actions\/checkout@\S+\) with sets ref/u,
  },
  {
    name: 'an environment for an action',
    commit: editStep('static', 'actions/setup-node@', (step) => {
      step.env = { NODE_OPTIONS: '--throw-deprecation' };
    }),
    reason: /static step 2 \(actions\/setup-node@\S+\) sets env/u,
  },
  {
    name: 'a gate that origin/main has and the commit lacks',
    commit: (fixture) =>
      fixture.commitWorkflow(({ jobs }) => {
        jobs.static.steps = jobs.static.steps.filter((step) => step.name !== 'Lint');
      }),
    reason: /origin\/main has a gate this commit lacks: static: Lint/u,
  },
  {
    name: 'a job on another system',
    commit: (fixture) =>
      fixture.commitWorkflow(({ jobs }) => {
        jobs.static['runs-on'] = 'windows-latest';
      }),
    reason: /static sets runs-on "windows-latest"; verify:pr supports only ubuntu-24\.04/u,
  },
  {
    name: 'a job in another image',
    commit: (fixture) =>
      fixture.commitWorkflow(({ jobs }) => {
        jobs.static.container = { image: 'node:24' };
      }),
    reason:
      /static sets container \{"image":"node:24"\}; verify:pr supports only mcr\.microsoft\.com\/playwright:v/u,
  },
  {
    name: 'a new step that reads the pull request',
    commit: (fixture) =>
      fixture.commitWorkflow(({ jobs }) => {
        jobs.static.steps.push({
          name: 'Title',
          run: 'npm run lint',
          env: { TITLE: `\${{ github.event.pull_request.title }}` },
        });
      }),
    reason: /static step \d+ \(Title\).*GitHub expression the local run cannot evaluate/u,
  },
  {
    name: 'an edit to a step that a verify:pr gate replaces',
    commit: (fixture) =>
      fixture.commitWorkflow(({ jobs }) => {
        jobs.static.steps.find((step) => step.uses?.includes('dependency-review')).with = {
          'fail-on-severity': 'critical',
        };
      }),
    reason: /Review dependency changes\) sets if, which the local run ignores/u,
  },
  {
    name: 'a download to another folder',
    commit: editStep('pipeline-tests', 'actions/download-artifact@', (step) => {
      step.with.path = '/tmp';
    }),
    reason:
      /pipeline-tests step 5 \(actions\/download-artifact@\S+\) has with\.path "\/tmp", expected "\$\{\{ runner\.temp \}\}"; review it and update SETUP_STEPS/u,
  },
  {
    name: 'a test job that no longer needs the build',
    commit: (fixture) =>
      fixture.commitWorkflow(({ jobs }) => {
        jobs['pipeline-tests'].needs = ['changes'];
      }),
    reason: /pipeline-tests needs \["changes"\], expected \["build","changes"\]/u,
  },
  {
    name: 'a browser workflow the lanes were not reviewed against',
    commit: (fixture) =>
      fixture.commit({
        '.github/workflows/browser.yml': `${readFileSync(join(fixture.repository, '.github/workflows/browser.yml'), 'utf8')}# edited\n`,
      }),
    reason: /browser\.yml changed \(SHA-256 [0-9a-f]{64}\)/u,
  },
];

describe('verify:pr replay', { concurrency: 2 }, () => {
  it('passes a green commit, records every gate and leaves nothing behind', () =>
    withFixture('green', async (fixture) => {
      const { exit, output, summary } = await fixture.dryRun(fixture.base);
      assert.equal(exit, 0, output);
      assert.equal(summary.commit, fixture.base);
      assert.equal(summary.verdict, 'passed');
      assert.deepEqual(failures(summary), []);
      assert.equal(summary.gates.length, 2 + 3 + 8);
      const pipeline = summary.gates.find(({ name }) => name === 'pipeline-tests');
      assert.deepEqual(pipeline.runners, { node: { reports: 1, ran: 2 } });
      assert.equal(pipeline.network, 'none');
      assert.equal(pipeline.timeoutMinutes, 5);
      const [guard, ...commands] = pipeline.steps;
      assert.deepEqual(
        [guard.name, guard.exit],
        ['Require the Build generated outputs job to have succeeded', 0],
      );
      assert.deepEqual(
        commands.map(({ command, exit }) => [command, exit]),
        [
          ['tar -xzmf "$RUNNER_TEMP/build-outputs.tgz"', 0],
          ['npm test --workspace=example', 0],
        ],
      );
      assert.deepEqual(summary.notCovered, ['dependency-review', 'changeset-bumps']);
      assert.deepEqual(fixture.containers(), []);
      assert.deepEqual(
        fixture.images().filter((name) => name.startsWith('openplanr-verify-run')),
        [],
      );
      for (const [command, ...args] of fixture.dockerCalls())
        if (command === 'run' && !args.includes('NET_ADMIN'))
          assert.doesNotMatch(args.join(' '), /--mount|--volume|-v |--privileged|--cap-add|TOKEN/u);
      const runs = fixture.dockerCalls().filter(([command]) => command === 'run');
      const online = runs.filter((args) => args.includes('bridge')).length;
      assert.equal(runs.filter((args) => args.includes('NET_ADMIN')).length, online);
      assert.equal(runs.filter((args) => args.includes('none')).length, 4);
    }));

  const FAILURES = ['verify/ci failure', 'verify/browser failure'];

  for (const { name, commit, failed, reason } of KNOWN_BAD)
    it(`fails ${name}, and still runs every other gate`, () =>
      withFixture(name, async (fixture) => {
        fixture.recordMain();
        const { exit, output, summary } = await fixture.verify(fixture.openPull(commit(fixture)));
        assert.deepEqual(fixture.posts(), FAILURES);
        assert.equal(exit, 1, output);
        assert.equal(summary.verdict, 'failed');
        assert.deepEqual(failures(summary), failed);
        assert.match(output, reason);
        assert.deepEqual(fixture.containers(), []);
      }));

  for (const { name, commit, reason } of REFUSED_PLANS)
    it(`fails ${name}`, () =>
      withFixture(name, async (fixture) => {
        fixture.recordMain();
        const head = fixture.openPull(commit(fixture));
        const { exit, output, summary } = await fixture.verify(head, ['--gate-files-changed']);
        assert.deepEqual(fixture.posts(), FAILURES);
        assert.equal(exit, 1, output);
        assert.equal(summary.verdict, 'failed');
        assert.match(output, reason);
        assert.ok(!fixture.dockerCalls().some(([command]) => command === 'run'));
      }));

  for (const leak of ['home', 'network'])
    it(`stops before any gate when a container can reach the host's ${leak}`, () =>
      withFixture(leak, async (fixture) => {
        const env = { FAKE_DOCKER_LEAK: leak };
        const { exit, output, summary } = await fixture.dryRun(fixture.base, env);
        assert.equal(exit, 1);
        assert.match(output, /the isolation probe failed/u);
        assert.ok(summary.gates.slice(1).every(({ status }) => status === 'not run'));
      }));

  it('compares the tests of a job over all its shards', () =>
    withFixture('shards', async (fixture) => {
      const lane = (shard, ran) => ({
        name: `Dashboard Chromium heavy ${shard}/3`,
        job: 'dashboard',
        runners: { playwright: { reports: 1, ran } },
      });
      const commit = fixture.commit({ 'other.txt': 'other\n' });
      fixture.recordMain([lane(1, 0), lane(2, 3), lane(3, 0)]);
      const moved = await fixture.dryRun(commit);
      assert.equal(moved.exit, 0, moved.output);
      const started = '2020-01-02T00:00:00.000Z';
      fixture.recordMain([lane(1, 0), lane(2, 7), lane(3, 0)], { started });
      const lost = await fixture.dryRun(commit);
      assert.equal(lost.exit, 1, lost.output);
      assert.deepEqual(lost.summary.reasons, ['dashboard: 6 playwright tests ran, 7 on main']);
    }));

  it('accepts lost tests and reports only for the jobs that are named', () =>
    withFixture('fewer', async (fixture) => {
      const commit = fixture.commit({
        'report.json': nodeReport(['adds', 'passed']),
        'tests/support/helper.mjs': 'export {};\n',
        'b.test.mjs': '',
      });
      const files = ['a.test.mjs', 'b.test.mjs', 'removed.test.mjs'];
      fixture.recordMain([
        { name: 'static', job: 'static', runners: { node: { reports: 1, ran: 3 } } },
        {
          name: 'pipeline-tests',
          job: 'pipeline-tests',
          runners: { node: { reports: 2, ran: 2 } },
          files,
        },
      ]);
      const lostStatic = 'static: 2 node tests ran, 3 on main';
      const reports = [
        'pipeline-tests: 1 node reports, 2 on main',
        'pipeline-tests: no result from b.test.mjs, which main has',
      ];
      const tests = ['pipeline-tests: 1 node tests ran, 2 on main'];
      const { exit, summary } = await fixture.dryRun(commit);
      assert.equal(exit, 1);
      assert.deepEqual(summary.reasons, [lostStatic, ...reports, ...tests]);
      assert.deepEqual(summary.changedTestSurface, ['tests/support/helper.mjs']);

      const accept = (...jobs) =>
        fixture.start([commit, '--no-post', ...jobs.map((job) => `--accept-fewer-tests=${job}`)])
          .finished;
      const partly = await accept('pipeline-tests');
      assert.equal(partly.exit, 1, partly.output);
      assert.deepEqual(partly.summary.reasons, [lostStatic]);
      const accepted = await accept('pipeline-tests', 'static');
      assert.equal(accepted.exit, 0, accepted.output);
      assert.deepEqual(accepted.summary.acceptedFewerTests, [
        { job: 'pipeline-tests', reports, tests },
        { job: 'static', reports: [], tests: [lostStatic] },
      ]);
      assert.match(
        accepted.output,
        /accepted missing report: pipeline-tests: no result from b\.test/u,
      );
      assert.match(accepted.output, /accepted fewer tests: static: 2 node tests ran, 3 on main/u);
    }));

  it('compares only with the latest green run of the current main, and runs nothing without one', () =>
    withFixture('baseline', async (fixture) => {
      fixture.recordMain([], { started: '2020-01-04T00:00:00.000Z' });
      const main = fixture.commit({ 'other.txt': 'other\n' });
      fixture.git('update-ref', 'refs/remotes/origin/main', main);
      fixture.git('checkout', '--quiet', '--detach', main);
      fixture.github({ main });
      const head = fixture.commit({ 'newer.txt': 'newer\n' });
      fixture.git('checkout', '--quiet', '--detach', main);
      const { exit, output, summary } = await fixture.verify(fixture.openPull(head));
      assert.equal(exit, 1, output);
      assert.deepEqual(summary.reasons, [
        'the current main has no green run to compare with; verify main first',
      ]);
      assert.deepEqual(fixture.posts(), FAILURES);
      assert.ok(!fixture.dockerCalls().some(([command]) => command === 'run'));
      fixture.recordMain([], { commit: main, started: '2020-01-02T00:00:00.000Z' });
      fixture.recordMain([], { commit: main, started: '2020-01-03T00:00:00.000Z' });
      const evidence = join(fixture.directory, 'evidence');
      const latest = lastGreenMain(fixture.repository, evidence);
      assert.deepEqual([latest.commit, latest.started], [main, '2020-01-03T00:00:00.000Z']);
    }));

  it('lets a merged pull request, but not a run of main, lower the counts', () =>
    withFixture('waived', async (fixture) => {
      const gate = (ran) => ({
        name: 'static',
        job: 'static',
        runners: { node: { reports: 1, ran } },
      });
      fixture.recordMain([gate(3)]);
      const waive = (commit) =>
        fixture.start([commit, '--no-post', '--accept-fewer-tests=static']).finished;
      fixture.git('commit', '--quiet', '--allow-empty', '--message', 'empty');
      const empty = fixture.git('rev-parse', 'HEAD');
      fixture.git('checkout', '--quiet', '--detach', fixture.base);
      for (const commit of [fixture.base, empty]) {
        const { exit, output } = await waive(commit);
        assert.equal(exit, 2, output);
        assert.match(output, /has the same content as origin\/main; --accept-fewer-tests/u);
      }
      const head = fixture.commit({ 'other.txt': 'other\n' });
      const waived = await waive(head);
      assert.equal(waived.exit, 0, waived.output);
      const squash = ['commit-tree', `${head}^{tree}`, '-p', fixture.base, '-m', 'squash'];
      fixture.git('update-ref', 'refs/remotes/origin/main', fixture.git(...squash));
      const evidence = join(fixture.directory, 'evidence');
      assert.equal(lastGreenMain(fixture.repository, evidence).commit, head);
    }));

  it('stops a job or a step that exceeds its time limit', () =>
    withFixture('timeout', async (fixture) => {
      const containers = new Containers('limits', { env: fixture.environment(), minute: 50 });
      const run = (jobMinutes, stepMinutes) => {
        const step = { name: 'Wait', script: 'sleep 60', node: '24', timeoutMinutes: stepMinutes };
        const job = { timeoutMinutes: jobMinutes, steps: [step] };
        const log = openSync(join(fixture.directory, 'log'), 'a');
        return containers
          .runJob(job, { log, reports: fixture.directory, online: false, steps: [] })
          .finally(() => closeSync(log));
      };
      await assert.rejects(run(20, undefined), /stopped after its 20 minute limit/u);
      await assert.rejects(run(400, 10), /stopped after its 10 minute limit/u);
      assert.deepEqual(fixture.containers(), []);
    }));

  it('runs only from a clean checkout of main or of a named reviewed commit', () =>
    withFixture('source', async (fixture) => {
      const tool = join(fixture.repository, 'scripts/ci/verify-pr-policy.mjs');
      const refused = async (args, reason) => {
        const { exit, output } = await fixture.start([...args, '--no-post']).finished;
        assert.equal(exit, 2, output);
        assert.match(output, reason);
      };
      const other = fixture.commit({ 'source.txt': 'other\n', 'projection.txt': 'OTHER\n' });
      fixture.git('checkout', '--quiet', '--detach', other);
      await refused([other], /run verify:pr from a clean checkout of origin\/main/u);
      const reviewed = await fixture.start([fixture.base, '--no-post', `--reviewed-tool=${other}`])
        .finished;
      assert.equal(reviewed.exit, 0, reviewed.output);
      assert.equal(reviewed.summary.tool, other);
      fixture.git('checkout', '--quiet', '--detach', fixture.base);
      appendFileSync(tool, '// edited\n');
      await refused([fixture.base], /local changes:\nM scripts\/ci\/verify-pr-policy\.mjs/u);
      fixture.git('update-index', '--assume-unchanged', 'scripts/ci/verify-pr-policy.mjs');
      await refused([fixture.base], /files differ from .*: scripts\/ci\/verify-pr-policy\.mjs/u);
    }));

  it('requires one full commit SHA and has no option to leave out a gate', () =>
    withFixture('arguments', async (fixture) => {
      for (const args of [
        [],
        ['HEAD'],
        [fixture.base.slice(0, 12)],
        [fixture.base, fixture.base],
        [fixture.base, '--only=static'],
        [fixture.base, '--skip=static'],
        [fixture.base, '--jobs=0'],
        [fixture.base, '--reviewed-tool=main'],
        [fixture.base, '--accept-fewer-tests'],
        [fixture.base, '--accept-fewer-tests=no-such-job'],
      ]) {
        const { exit, output } = await fixture.start(args).finished;
        assert.equal(exit, 2, `${args}: ${output}`);
        assert.match(output, /Usage: npm run verify:pr/u);
      }
      assert.equal(existsSync(join(fixture.state, 'calls.jsonl')), false);
    }));

  it('removes its containers and does not pass when it is interrupted', () =>
    withFixture('interrupt', async (fixture) => {
      fixture.recordMain();
      const commit = fixture.openPull(
        fixture.commit({ 'source.txt': 'slow\n', 'projection.txt': 'SLOW\n' }),
      );
      const { child, finished } = fixture.start([commit]);
      const deadline = Date.now() + 30_000;
      while (!fixture.containers().some((path) => existsSync(join(path, 'work/started')))) {
        assert.ok(Date.now() < deadline, 'the slow gate never started');
        await delay(50);
      }
      child.kill('SIGTERM');
      const { exit, output, summary } = await finished;
      assert.equal(exit, 130, output);
      assert.equal(summary.verdict, 'interrupted');
      assert.ok(failures(summary).includes('static'));
      assert.deepEqual(fixture.posts(), []);
      assert.deepEqual(
        readdirSync(fixture.directory).filter((name) => name.startsWith('openplanr-verify-')),
        [],
      );
      assert.deepEqual(fixture.containers(), []);
    }));

  it('shows whole containers to a reader while the fake docker creates them', () =>
    withFixture('docker writes', async (fixture) => {
      const script = `docker commit "$(docker run --label name=first image)" snapshot
        for container in {1..30}; do docker run --label name=next snapshot; done`;
      const labels = () =>
        fixture
          .containers()
          .map((path) => JSON.parse(readFileSync(join(path, 'meta.json'), 'utf8')).label);
      assert.equal(await fixture.readWhile(script, labels), 0);
      assert.deepEqual(labels().sort(), ['name=first', ...Array(30).fill('name=next')]);
    }));
});
