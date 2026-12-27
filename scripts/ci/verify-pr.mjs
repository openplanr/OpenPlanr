#!/usr/bin/env node
// Replays every required check of one commit in Linux containers, keeps a log for each gate and posts
// the result as commit statuses.
// Runs only from a clean checkout of origin/main or of a reviewed commit, and treats the commit under
// test as data.
import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { load } from 'js-yaml';
import { planVerifyPrCi, requireSetupSteps } from '../run-ci-parity.mjs';
import { Containers } from './verify-pr-containers.mjs';
import {
  githubMain,
  movedSince,
  postStatuses,
  pullRequestGates,
  readPullRequest,
  statusText,
} from './verify-pr-github.mjs';
import {
  BROWSER_LANES,
  BROWSER_WORKFLOW_SHA256,
  lessTested,
  ONLINE_JOBS,
  owedReports,
  PINNED_JOBS,
  PINNED_STEPS,
  PLAYWRIGHT_IMAGE,
  RUNNERS,
  RUNS_ON,
  readReports,
  SETUP_STEPS,
  unprovenResults,
} from './verify-pr-policy.mjs';
import {
  archiveCommit,
  BROWSER_WORKFLOW,
  CI_WORKFLOW,
  changedGuards,
  changedTestSurface,
  git,
  isMain,
  lastGreenMain,
  MAIN,
  readFrom,
  requireCurrentMain,
  requireOwnSource,
  requirePower,
} from './verify-pr-source.mjs';

export const EXIT = Object.freeze({ passed: 0, failed: 1, refused: 2, error: 4, interrupted: 130 });
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DOCKERFILE = join(ROOT, 'scripts/ci/verify-pr.Dockerfile');
const REPORTER = join(ROOT, 'scripts/ci/verify-pr-reports.cjs');
const USAGE = `Usage: npm run verify:pr -- <40-hex commit> [options]
Needs an Apple silicon Mac on AC power, with Docker running and gh signed in.
  --evidence <dir>         where to keep logs and summaries (default ~/.local/state/openplanr-verify)
  --jobs <n>               how many gates run at the same time (default 3)
  --accept-fewer-tests <job>  accept that this job (by id, such as cli-tests) reports less than in the
                           last green run of main; repeat for each job
  --reviewed-tool <sha>    run the tool from this reviewed commit instead of origin/main
  --approve-commit <sha>   accept this exact commit although it includes work by others
  --gate-files-changed     accept changes to the workflows or to this tool
  --windows-unchecked      accept changes to installer files that only the Windows workflow checks
  --no-post                dry run: needs no pull request and posts nothing
  --before-merge           run no checks; compare the pull request with its latest run`;

const planCi = (read) => planVerifyPrCi(load(read(CI_WORKFLOW)), PINNED_STEPS, PINNED_JOBS);

/** Throws when a job needs a different runner or image from the one it is replayed on. */
function requireReplayed({ id, runsOn, container }) {
  for (const [key, value, replayed] of [
    ['runs-on', runsOn, RUNS_ON],
    ['container', container ?? PLAYWRIGHT_IMAGE, PLAYWRIGHT_IMAGE],
  ])
    if (value !== replayed)
      throw new Error(
        `${id} sets ${key} ${JSON.stringify(value)}; verify:pr supports only ${replayed}`,
      );
}

/** Every gate a commit must pass: its ci.yml jobs and the pinned browser lanes. */
export function planGates(read) {
  const digest = createHash('sha256').update(read(BROWSER_WORKFLOW)).digest('hex');
  if (digest !== BROWSER_WORKFLOW_SHA256)
    throw new Error(
      `${BROWSER_WORKFLOW} changed (SHA-256 ${digest}); update its lanes and digest in scripts/ci/verify-pr-policy.mjs`,
    );
  const jobs = planCi(read);
  jobs.forEach(requireReplayed);
  requireSetupSteps(load(read(CI_WORKFLOW)), new Set(jobs.map(({ id }) => id)), SETUP_STEPS);
  return [
    ...jobs.map((job) => ({ ...job, context: 'ci' })),
    ...BROWSER_LANES.map((job) => ({ ...job, context: 'browser' })),
  ];
}

/** Names the gates `base` has and `plan` lacks. */
export function missingGates(base, plan) {
  const names = (gates) =>
    gates.flatMap((job) => job.steps.map(({ name }) => `${job.name}: ${name}`));
  const present = new Set(names(plan));
  return names(base).filter((name) => !present.has(name));
}

/** Runs at most `size` tasks at once, in the order they were given. */
function createLimit(size) {
  const waiting = [];
  let running = 0;
  const next = () => {
    if (running >= size || waiting.length === 0) return;
    running += 1;
    const { task, settle, fail } = waiting.shift();
    task()
      .then(settle, fail)
      .finally(() => {
        running -= 1;
        next();
      });
  };
  return (task) =>
    new Promise((settle, fail) => {
      waiting.push({ task, settle, fail });
      next();
    });
}

const fileName = (name) => name.replace(/[^\w.-]+/gu, '-').replace(/^-|-$/gu, '');

/** Listens on the host's loopback address while `use` runs. */
async function withLoopbackListener(use) {
  const server = createServer((socket) => socket.end());
  await new Promise((settle, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', settle);
  });
  try {
    return await use(server.address().port);
  } finally {
    server.close();
  }
}

class Run {
  constructor({ commit, evidence, jobs, containers, directory }) {
    Object.assign(this, { commit, evidence, containers, directory });
    this.limit = createLimit(jobs);
    this.gates = [];
  }

  /** Runs one gate with its own log and records any error as a failure. */
  gate(name, context, run) {
    const file = `${String(this.gates.length + 1).padStart(2, '0')}-${fileName(name)}.log`;
    const record = { name, context, status: 'not run', log: file };
    this.gates.push(record);
    const execute = async () => {
      const path = join(this.evidence, file);
      const log = openSync(path, 'a');
      const started = Date.now();
      try {
        const { reasons = [], ...details } = await run(log, path);
        Object.assign(record, details, { status: reasons.length === 0 ? 'passed' : 'failed' });
        if (reasons.length > 0) record.reasons = reasons;
      } catch (error) {
        Object.assign(record, { status: 'failed', reasons: [error.message] });
      } finally {
        closeSync(log);
        record.seconds = Math.round((Date.now() - started) / 1000);
      }
      console.log(describe(record));
      return record;
    };
    return { record, execute };
  }

  job(job, buildOutputs) {
    const online = ONLINE_JOBS.has(job.id);
    const limits = { network: online ? 'internet' : 'none', timeoutMinutes: job.timeoutMinutes };
    const steps = [];
    const gate = this.gate(job.name, job.context, async (log, path) => {
      const reports = path.replace(/\.log$/u, '-reports');
      mkdirSync(reports);
      await this.containers.runJob(job, { log, buildOutputs, reports, online, steps });
      const failed = steps.find(({ exit }) => exit !== 0);
      const results = flattenReports(reports, steps);
      return {
        ...results,
        reasons: [
          ...(failed ? [`${failed.name} exited with ${failed.exit}`] : []),
          ...(job.producer || failed ? [] : unprovenResults(job.id, results)),
        ],
      };
    });
    Object.assign(gate.record, { job: job.id }, limits, { steps });
    return gate;
  }

  async execute(plan, checks) {
    const marker = join(this.directory, 'home', 'marker');
    mkdirSync(join(this.directory, 'home'));
    writeFileSync(marker, 'host file\n');
    const setup = [
      this.gate('Container isolation', 'all', async (log) => {
        await this.containers.baseImage(DOCKERFILE, readFileSync(DOCKERFILE), log);
        const token = randomBytes(16).toString('hex');
        return withLoopbackListener(async (port) => ({
          reasons: await this.containers.probe({ marker, token, port, log }),
        }));
      }),
      this.gate('Install the root lockfile', 'all', async (log) => {
        const archive = archiveCommit(ROOT, this.commit, this.directory);
        const options = { archive, commit: this.commit, reporter: REPORTER, log };
        const status = await this.containers.install(options);
        return { reasons: status === 0 ? [] : [`npm ci exited with ${status}`] };
      }),
    ];
    const buildOutputs = join(this.directory, 'build-outputs.tgz');
    const gates = plan.map((job) => ({ job, ...this.job(job, buildOutputs) }));
    const local = Object.entries(checks).map(([name, check]) =>
      this.gate(name, 'ci', async (log) => ({ reasons: check(log) })),
    );
    for (const { execute } of setup) if ((await execute()).status !== 'passed') return;
    const build = gates.find(({ job }) => job.producer);
    const built = this.limit(build.execute);
    await Promise.all([
      ...local.map(({ execute }) => execute()),
      ...gates
        .filter((gate) => gate !== build)
        .map(async ({ job, record, execute }) => {
          if (job.consumer && (await built).status !== 'passed')
            record.reasons = ['the build gate did not pass'];
          else await this.limit(execute);
        }),
    ]);
    await built;
  }
}

/** Reads the reports of every step; each step has its own folder, named by its index. */
function flattenReports(directory, steps) {
  const total = { runners: {}, files: [], failed: [], skipped: [], flaky: [], unreadable: [] };
  const written = steps.map(() => 0);
  for (const step of readdirSync(directory, { withFileTypes: true })) {
    if (!step.isDirectory()) {
      total.unreadable.push(`${step.name}: not a folder`);
      continue;
    }
    const { runners, ...lists } = readReports(join(directory, step.name));
    for (const [name, { reports, ran }] of Object.entries(runners)) {
      total.runners[name] ??= { reports: 0, ran: 0 };
      total.runners[name].reports += reports;
      written[step.name] += reports;
      total.runners[name].ran += ran;
    }
    for (const [key, list] of Object.entries(lists)) total[key].push(...list);
  }
  total.missing = steps.flatMap(({ name, command }, index) => {
    const owed = owedReports(command);
    return written[index] < owed
      ? [`"${name}" wrote ${written[index]}, expected at least ${owed}`]
      : [];
  });
  return total;
}

function describe({ name, status, seconds, runners = {}, skipped = [], flaky = [], reasons = [] }) {
  const counts = [
    ...Object.entries(runners).map(([runner, { ran }]) => `, ${ran} ${runner} tests`),
    ...(skipped.length > 0 ? [`, ${skipped.length} skipped`] : []),
    ...(flaky.length > 0 ? [`, ${flaky.length} passed on a retry`] : []),
  ].join('');
  const time = seconds === undefined ? '' : ` (${seconds}s${counts})`;
  return [`${status.padEnd(8)} ${name}${time}`, ...reasons.map((line) => `         ${line}`)].join(
    '\n',
  );
}

function parse(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      evidence: {
        type: 'string',
        default: join(homedir(), '.local/state/openplanr-verify'),
      },
      jobs: { type: 'string', default: '3' },
      'accept-fewer-tests': { type: 'string', multiple: true, default: [] },
      'reviewed-tool': { type: 'string' },
      'approve-commit': { type: 'string' },
      'gate-files-changed': { type: 'boolean', default: false },
      'windows-unchecked': { type: 'boolean', default: false },
      'no-post': { type: 'boolean', default: false },
      'before-merge': { type: 'boolean', default: false },
    },
  });
  const jobs = Number(values.jobs);
  if (positionals.length !== 1 || !/^[0-9a-f]{40}$/u.test(positionals[0]))
    throw new Error('expected one full commit SHA');
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error('--jobs takes a positive whole number');
  const reviewed = values['reviewed-tool'];
  if (reviewed !== undefined && !/^[0-9a-f]{40}$/u.test(reviewed))
    throw new Error('--reviewed-tool takes one full commit SHA');
  const fewerTests = [...new Set(values['accept-fewer-tests'])];
  const unknown = fewerTests.filter((job) => !Object.hasOwn(RUNNERS, job));
  if (unknown.length > 0)
    throw new Error(
      `--accept-fewer-tests: unknown job ${unknown}; use one of ${Object.keys(RUNNERS)}`,
    );
  return {
    commit: positionals[0],
    evidenceRoot: resolve(values.evidence),
    jobs,
    fewerTests,
    reviewed,
    approvedCommit: values['approve-commit'],
    gateFiles: values['gate-files-changed'],
    windows: values['windows-unchecked'],
    post: !values['no-post'],
    beforeMerge: values['before-merge'],
  };
}

/** Checks the preconditions of a run, throws when one fails, and returns what the run needs. */
async function prepare(options) {
  const { commit, reviewed } = options;
  const tool = requireOwnSource(ROOT, reviewed);
  requirePower();
  const main = await githubMain();
  requireCurrentMain(ROOT, commit, main);
  if (options.fewerTests.length > 0 && isMain(ROOT, commit))
    throw new Error(
      `${commit} has the same content as origin/main; --accept-fewer-tests applies only to a change`,
    );
  if (!options.post) return { tool };
  if (reviewed !== undefined && reviewed !== commit)
    throw new Error('--reviewed-tool must name the commit under test when the result is posted');
  const changed = changedGuards(ROOT, commit);
  for (const [key, option] of [
    ['gateFiles', '--gate-files-changed'],
    ['windows', '--windows-unchecked'],
  ])
    if (changed[key].length > 0 && !options[key])
      throw new Error(`${commit} changes ${changed[key].join(', ')}; review it and pass ${option}`);
  const switches = {
    reviewed,
    gateFiles: changed.gateFiles,
    windows: changed.windows,
    fewerTests: options.fewerTests,
    approvedCommit: options.approvedCommit,
  };
  statusText('pending', switches);
  const pull = await readPullRequest(commit, main, options.approvedCommit);
  return { tool, switches, pull };
}

/** Compares the pull request with the latest run of its head, which must have posted a success. */
async function beforeMerge({ commit, evidenceRoot }) {
  const runs = join(evidenceRoot, commit);
  const latest = join(runs, readdirSync(runs).sort().at(-1), 'summary.json');
  const { posted, request } = JSON.parse(readFileSync(latest, 'utf8'));
  const problems =
    posted === 'success'
      ? (await movedSince(request)).map((name) => `${name} changed since the verification`)
      : ['the latest run of this commit did not post a success'];
  for (const problem of problems) console.error(`verify:pr: ${problem}`);
  if (problems.length > 0) return EXIT.failed;
  console.log(
    `#${request.number} has not changed since its verification; merge with --match-head-commit ${commit}`,
  );
  return EXIT.passed;
}

/**
 * Lists what each job lost since the last green run of main, and a failure reason for each loss in a
 * job that `fewerTests` does not name. Only a run of main itself can have no baseline.
 */
function compareWithMain(gates, { baseline, commit, fewerTests }) {
  // A failed gate reports less, and already fails the run.
  if (!baseline || !gates.every(({ status }) => status === 'passed'))
    return { lost: [], reasons: [] };
  const files = new Set(git(ROOT, 'ls-tree', '-r', '--name-only', commit).split('\n'));
  const lost = lessTested(gates, baseline.gates, (file) => files.has(file));
  const refused = lost.filter(({ job }) => !fewerTests.includes(job));
  return { lost, reasons: refused.flatMap(({ reports, tests }) => [...reports, ...tests]) };
}

/** Verifies one commit: checks the preconditions, replays its gates and posts the result. */
export async function verifyPullRequest(args) {
  let options;
  let prepared;
  try {
    options = parse(args);
    if (options.beforeMerge) return await beforeMerge(options);
    prepared = await prepare(options);
  } catch (error) {
    console.error(`verify:pr: ${error.message}\n${USAGE}`);
    return EXIT.refused;
  }
  const containers = new Containers(randomBytes(6).toString('hex'));
  let interrupted = false;
  const onSignal = (signal) => {
    if (interrupted) return;
    interrupted = true;
    console.error(`verify:pr: ${signal}, stopping every gate`);
    containers.stop().catch((error) => console.error(`verify:pr: ${error.message}`));
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const signal of signals) process.on(signal, onSignal);
  try {
    return await replay({ ...options, ...prepared }, containers, () => interrupted);
  } finally {
    for (const signal of signals) process.off(signal, onSignal);
  }
}

/**
 * Runs every gate, unless the plan lacks one or main has no green run. Returns what the jobs lost and
 * the failure reasons that belong to no single gate.
 */
async function runGates(run, options, checks) {
  const { commit, pull, notCovered, baseline } = options;
  const plan = planGates(readFrom(ROOT, commit));
  const missing = missingGates(planCi(readFrom(ROOT, MAIN)), plan);
  const reasons = [
    ...(baseline || isMain(ROOT, commit)
      ? []
      : ['the current main has no green run to compare with; verify main first']),
    ...missing.map((name) => `origin/main has a gate this commit lacks: ${name}`),
    ...(pull ? notCovered.map((name) => `no gate replaces ${name}`) : []),
  ];
  if (reasons.length > 0) return { lost: [], reasons };
  console.log(`verify:pr: ${commit}, ${plan.length} jobs; logs in ${run.evidence}`);
  await run.execute(plan, checks);
  const { lost, reasons: fewer } = compareWithMain(run.gates, options);
  const moved = pull && !options.interrupted() ? await movedSince(pull.request) : [];
  return {
    lost,
    reasons: [...fewer, ...moved.map((name) => `${name} changed on GitHub since the run started`)],
  };
}

async function replay(options, containers, interrupted) {
  const { commit, evidenceRoot, fewerTests, pull, switches } = options;
  const tree = git(ROOT, 'rev-parse', '--verify', `${commit}^{tree}`);
  const baseline = lastGreenMain(ROOT, evidenceRoot);
  const started = new Date();
  const evidence = join(evidenceRoot, commit, started.toISOString().replace(/[-:]|\.\d+/gu, ''));
  mkdirSync(evidence, { recursive: true });
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'openplanr-verify-')));
  const run = new Run({ ...options, evidence, containers, directory });
  // A dry run has no pull request, so it cannot post.
  const post = pull && ((state) => postStatuses(commit, state, switches, interrupted));
  const checks = pull
    ? pullRequestGates({ root: ROOT, commit, evidence, directory, data: pull.data })
    : {};
  const notCovered = [...new Set(Object.values(PINNED_STEPS))].filter(
    (name) => !Object.hasOwn(checks, name),
  );
  const reasons = [];
  let lost = [];
  try {
    if (pull?.verified) await post('pending');
    const context = { ...options, tree, baseline, notCovered, interrupted };
    const result = await runGates(run, context, checks);
    lost = result.lost;
    reasons.push(...result.reasons);
  } catch (error) {
    reasons.push(error.message);
  } finally {
    const left = await containers.close().catch((error) => [error.message]);
    if (left.length > 0) reasons.push(`could not remove: ${left.join(', ')}`);
    rmSync(directory, { recursive: true, force: true });
  }
  const verdict = interrupted() ? 'interrupted' : judge(reasons, run.gates);
  const summary = {
    commit,
    tree,
    verdict,
    tool: options.tool,
    request: pull?.request,
    switches,
    started: started.toISOString(),
    seconds: Math.round((Date.now() - started) / 1000),
    reasons,
    notCovered,
    baseline: baseline && { commit: baseline.commit, started: baseline.started },
    acceptedFewerTests: fewerTests.map(
      (id) => lost.find(({ job }) => job === id) ?? { job: id, reports: [], tests: [] },
    ),
    changedTestSurface: changedTestSurface(ROOT, commit),
    gates: run.gates,
  };
  const save = () =>
    writeFileSync(join(evidence, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  save();
  printSummary(summary);
  if (post && verdict !== 'interrupted') {
    const state = verdict === 'passed' ? 'success' : 'failure';
    await post(state);
    summary.posted = state;
    save();
    console.log(`posted ${state}: ${statusText(state, switches)}`);
  }
  console.log(`${verdict} in ${summary.seconds}s; logs in ${evidence}`);
  return EXIT[verdict];
}

function judge(reasons, gates) {
  const passed = gates.length > 0 && gates.every(({ status }) => status === 'passed');
  return reasons.length === 0 && passed ? 'passed' : 'failed';
}

function printSummary({ commit, gates, reasons, notCovered, ...changes }) {
  console.log(`\n=== ${commit} ===\n${gates.map(describe).join('\n')}`);
  for (const reason of reasons) console.log(`failed   ${reason}`);
  for (const { job, reports, tests } of changes.acceptedFewerTests) {
    for (const line of reports) console.log(`accepted missing report: ${line}`);
    for (const line of tests) console.log(`accepted fewer tests: ${line}`);
    if (reports.length + tests.length === 0)
      console.log(`--accept-fewer-tests ${job} was not needed`);
  }
  for (const name of changes.changedTestSurface) console.log(`changed test setup: ${name}`);
  if (notCovered.length > 0)
    console.log(`not covered without a pull request: ${notCovered.join(', ')}`);
}

if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  process.exitCode = await verifyPullRequest(process.argv.slice(2)).catch((error) => {
    console.error(`verify:pr: ${error.message}`);
    return EXIT.error;
  });
}
