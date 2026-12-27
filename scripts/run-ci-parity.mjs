#!/usr/bin/env node
// Run the Workspace CI job commands locally, in order, on the current Node version.
// Usage: node scripts/run-ci-parity.mjs [--only <id,...>] [--skip <id,...>] [--list]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { delimiter, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { load } from 'js-yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOW_PATH = '.github/workflows/ci.yml';

const JOB_KEYS = new Set([
  'name',
  'needs',
  'if',
  'permissions',
  'container',
  'continue-on-error',
  'strategy',
  'runs-on',
  'timeout-minutes',
  'steps',
]);
const STRATEGY_KEYS = new Set(['fail-fast', 'matrix']);
const STEP_KEYS = new Set([
  'name',
  'uses',
  'with',
  'run',
  'env',
  'working-directory',
  'timeout-minutes',
]);
// The keys verify:pr supports on a step that runs an action, and on one that installs the lockfile.
const ACTION_STEP_KEYS = new Set(['name', 'uses', 'with']);
const INSTALL_STEP_KEYS = new Set(['name', 'run']);
const ACTION_INPUTS = {
  checkout: new Set(),
  'setup-node': new Set(['node-version', 'cache']),
  'upload-artifact': new Set([
    'name',
    'path',
    'if-no-files-found',
    'compression-level',
    'retention-days',
    'overwrite',
  ]),
  'download-artifact': new Set(['name', 'path']),
};
const NODE_COMMAND = /\b(?:node|npm|npx)\b/u;
const PRODUCER_STEP_KEYS = new Set(['name', 'run', 'timeout-minutes']);
const PRODUCER_LINE = /^npm (?:ci|run [a-z][\w:-]*)$/u;
const REMOTE_STEP_KEYS = new Set([...STEP_KEYS, 'if']);
const CONSUMER_IF = /^\$\{\{\s*!cancelled\(\)\s*\}\}$/u;
const RUNNER_ACTIONS = /^actions\/(?:checkout|setup-node|upload-artifact|download-artifact)@/u;
// Runner provisioning that a contributor's checkout already has after the CONTRIBUTING setup.
const RUNNER_SETUP = /^(?:npm ci|git config --global --add safe\.directory "\$GITHUB_WORKSPACE")$/u;
const RESTORE = /^tar -xzmf "\$RUNNER_TEMP\/build-outputs\.tgz"$/u;
// Checks that read the pull request or the runner, so they run only on GitHub.
const REMOTE_ACTIONS = /^actions\/dependency-review-action@/u;
const ACTIONS_CONTEXT = /\$\{\{\s*(?:github|runner)\./u;
const MINIMUM_NODE_VARIABLE = 'OPENPLANR_MINIMUM_NODE_BIN';
const EXACT_VERSION = /^\d+\.\d+\.\d+$/u;
const MATRIX_EXPRESSION = /\$\{\{\s*matrix\.([\w-]+)\s*\}\}/gu;
const NODE_AXIS = /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/u;
const RUNNER_TEMP_EXPRESSION = `\${{ runner.temp }}`;
/** Where the verify:pr image keeps RUNNER_TEMP. */
export const CONTAINER_RUNNER_TEMP = '/runner-temp';
const NODE_TEST = /^node --test(?:\s+[\w./=-]+)*$/u;
const CONTRIBUTOR_NODE_RANGE = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  .engines.node;
/** In a list of setup steps: any number of steps that set nothing up. */
export const COMMANDS = Symbol('commands');
/** The required status job: it only reads the other jobs' results, so it is not replayed. */
export const AGGREGATE_JOB = 'ci-passed';
/** Reads the pull request's changed files on GitHub; the local run replays every job instead. */
export const SELECTOR_JOB = 'changes';

/**
 * Parses a CI command into the npm script and workspace it runs, or null for one that runs none.
 * A shard flag is the only argument a script run may pass.
 */
export function parseScriptRun(line) {
  const run = /^npm run ([a-z][\w:-]*)(?: --workspace=(\S+))?(?: -- --shard=\d+\/\d+)?$/u.exec(
    line,
  );
  if (!run) return null;
  const [, script, workspace] = run;
  return { script, workspace };
}

/** The local command runner needs the contributor runtime, even for a consumer CI job. */
export function assertContributorRuntime(version) {
  const actual = /^v?(\d+)\.(\d+)\.(\d+)$/u.exec(version);
  const accepted = CONTRIBUTOR_NODE_RANGE.split('||').some((branch) => {
    const required = /^(\^|>=)([1-9]\d*)\.(\d+)\.(\d+)$/u.exec(branch.trim());
    if (!required) throw new Error(`Unsupported contributor Node range: ${CONTRIBUTOR_NODE_RANGE}`);
    if (!actual) return false;
    const current = actual.slice(1).map(Number);
    const minimum = required.slice(2).map(Number);
    if (![...current, ...minimum].every(Number.isSafeInteger)) return false;
    const difference =
      current.map((part, index) => part - minimum[index]).find((part) => part !== 0) ?? 0;
    return difference >= 0 && (required[1] === '>=' || current[0] === minimum[0]);
  });
  if (!accepted)
    throw new Error(
      `verify:ci requires contributor Node.js ${CONTRIBUTOR_NODE_RANGE}; found ${version}. ` +
        'Use a supported contributor runtime. CI verifies installed public packages separately.',
    );
}

/**
 * Derives the local run of every Workspace CI job on one Node major version.
 * Throws on a job or step shape it cannot reproduce. The build job contributes only its bare
 * `npm run` lines; its drift and packing checks need a clean checkout, so verify:pr runs them.
 */
export function planLocalCi(workflow, nodeMajor) {
  const { entries, producer, producerJob } = readWorkflow(workflow);
  requireReplayableProducer(producer, producerJob);
  const context = {
    producer,
    order: entries.map(([id]) => id),
    buildNode: setupNodeVersion(producer, producerJob),
    nodeMajor: String(nodeMajor),
    // The build job's npm commands stand in for restoring its outputs. Its drift checks stay
    // in quality so a targeted job still runs on a tree with uncommitted edits.
    prepare: producerJob.steps
      .flatMap((step) => (step.run ?? '').split('\n'))
      .map((line) => line.trim())
      .filter((line) => /^npm run [a-z][\w:-]*$/u.test(line)),
  };
  return {
    producer,
    buildNode: context.buildNode,
    prepare: context.prepare,
    jobs: entries
      .filter(([id]) => id !== producer && id !== AGGREGATE_JOB && id !== SELECTOR_JOB)
      .map(([id, job]) => planJob(id, job, context)),
  };
}

// The local run keeps only the build job's bare npm scripts, so nothing else there may make outputs.
function requireReplayableProducer(id, job) {
  requireKnownKeys(id, job, JOB_KEYS);
  if (job.if !== undefined || job.strategy !== undefined || job.needs !== undefined)
    throw new Error(`${id} sets if, strategy or needs, which the local run ignores`);
  for (const step of job.steps) {
    const label = `${id} step (${step.name ?? step.run ?? step.uses})`;
    if (step.uses !== undefined) {
      requireRunnerAction(step, label);
      continue;
    }
    requireKnownKeys(label, step, PRODUCER_STEP_KEYS);
    const dropped = step.run
      .split('\n')
      .map((line) => line.trim())
      .find((line) => /^(?:npm|npx|node)\s/u.test(line) && !PRODUCER_LINE.test(line));
    if (dropped) throw new Error(`${label} runs "${dropped}", which the local run ignores`);
  }
}

function readWorkflow(workflow) {
  for (const key of ['env', 'defaults']) {
    if (workflow[key] !== undefined) {
      throw new Error(`${WORKFLOW_PATH} sets workflow-level ${key}, which the local run ignores`);
    }
  }
  const entries = Object.entries(workflow.jobs ?? {});
  const producers = entries.filter(([, job]) => (job.steps ?? []).some(uploadsBuildOutputs));
  if (producers.length !== 1) {
    throw new Error(
      `${WORKFLOW_PATH} must have exactly one job that uploads build-outputs; found ${producers.length}`,
    );
  }
  const [[producer, producerJob]] = producers;
  return { entries, producer, producerJob };
}

/** Identifies a step or a job by everything it declares, so any edit to it changes the digest. */
export function stepDigest(step) {
  return createHash('sha256').update(JSON.stringify(step)).digest('hex');
}

const stepName = (step) => step.name ?? step.run?.trim() ?? step.uses;

/**
 * Plans every job of the workflow, the build included, for containers that stand in for hosted
 * runners. Only a step whose digest is in `pinned` may read GitHub; the plan names its substitute.
 * Leaves out the jobs in `pinnedJobs`, whose content must match a digest listed there.
 * Throws on any other step it cannot replay exactly.
 */
export function planVerifyPrCi(workflow, pinned, pinnedJobs) {
  const { entries, producer } = readWorkflow(workflow);
  const order = entries.map(([id]) => id);
  return entries
    .filter(([id, job]) => {
      if (!Object.hasOwn(pinnedJobs, id)) return true;
      const digest = stepDigest(job);
      if (pinnedJobs[id].includes(digest)) return false;
      throw new Error(
        `${id} changed (SHA-256 ${digest}) and verify:pr does not run it; review its steps (${job.steps?.map(stepName).join(', ')}) and update PINNED_JOBS in scripts/ci/verify-pr-policy.mjs`,
      );
    })
    .flatMap(([id, job]) => {
      validateJob(id, job, order);
      if (id === producer && job.if !== undefined)
        throw new Error(`${id} builds the shared outputs and must not run under an if`);
      return expandMatrix(id, job.strategy?.matrix).map((matrix) => {
        const steps = planVerifyPrSteps(id, job, matrix, { producer, pinned });
        return {
          id,
          name: substitute(job.name ?? id, matrix, `${id} name`),
          container: job.container ?? null,
          runsOn: job['runs-on'],
          timeoutMinutes: requireTimeout(id, job),
          producer: id === producer,
          consumer: steps.some(({ script }) => RESTORE.test(script ?? '')),
          steps,
        };
      });
    });
}

/**
 * Throws unless each job in `ids` has the `needs` and the setup steps that `setup` lists for it, in the
 * same order. Expects a workflow that planVerifyPrCi accepts.
 */
export function requireSetupSteps(workflow, ids, setup) {
  for (const id of ids) {
    const difference = Object.hasOwn(setup, id)
      ? setupDifference(workflow.jobs[id], setup[id])
      : 'has no entry in SETUP_STEPS';
    if (difference)
      throw new Error(
        `${id} ${difference}; review it and update SETUP_STEPS in scripts/ci/verify-pr-policy.mjs`,
      );
  }
}

function setupDifference(job, { needs, steps: expected }) {
  const actual = [job.needs ?? []].flat();
  if (!isDeepStrictEqual(actual, needs))
    return `needs ${JSON.stringify(actual)}, expected ${JSON.stringify(needs)}`;
  let index = 0;
  for (const [position, wanted] of expected.entries()) {
    if (wanted === COMMANDS) {
      const next = expected[position + 1];
      const isNext = ({ name }) => typeof next === 'string' && name === next;
      while (isCommand(job.steps[index]) && !isNext(job.steps[index])) index += 1;
      continue;
    }
    const difference = stepDifference(job.steps[index], wanted);
    if (difference) return `step ${index + 1} ${difference}`;
    index += 1;
  }
  if (index === job.steps.length) return null;
  return `step ${index + 1} (${stepName(job.steps[index])}) comes after the last expected step`;
}

const isCommand = (step) =>
  step !== undefined && !RUNNER_ACTIONS.test(step.uses ?? '') && step.run?.trim() !== 'npm ci';

function stepDifference(step, wanted) {
  const name = typeof wanted === 'string' ? wanted : (wanted.uses ?? wanted.run);
  if (step === undefined) return `is missing, expected ${name}`;
  const found = isCommand(step) ? stepName(step) : (step.uses ?? step.run.trim());
  const other = `is "${found}", expected ${name}`;
  if (typeof wanted === 'string') return isCommand(step) && step.name === wanted ? null : other;
  if (wanted.run !== undefined) return step.run?.trim() === wanted.run ? null : other;
  if (step.uses?.split('@')[0] !== wanted.uses.split('@')[0]) return other;
  const inputs = new Set([...Object.keys(wanted.with ?? {}), ...Object.keys(step.with ?? {})]);
  const values = [
    ['uses', step.uses, wanted.uses],
    ...[...inputs].map((key) => [`with.${key}`, step.with?.[key], wanted.with?.[key]]),
  ];
  const changed = values.find(([, actual, value]) => !isDeepStrictEqual(actual, value));
  if (!changed) return null;
  const [key, actual, value] = changed;
  return `(${stepName(step)}) has ${key} ${JSON.stringify(actual)}, expected ${JSON.stringify(value)}`;
}

function planVerifyPrSteps(id, job, matrix, { producer, pinned }) {
  let node;
  const steps = job.steps.flatMap((step, index) => {
    const name = stepName(step);
    const label = `${id} step ${index + 1} (${name})`;
    const replacement = pinned[stepDigest(step)];
    if (replacement !== undefined) return [{ name, node, pinned: replacement }];
    requireKnownKeys(label, step, STEP_KEYS);
    if (step.uses !== undefined) {
      requireRunnerAction(step, label);
      requireKnownKeys(label, step, ACTION_STEP_KEYS);
      requireKnownKeys(`${label} with`, step.with, ACTION_INPUTS[step.uses.split(/[/@]/u)[1]]);
      if (step.uses.startsWith('actions/setup-node@'))
        node = substitute(step.with?.['node-version'] ?? '', matrix, label);
      return [];
    }
    if (typeof step.run !== 'string') throw new Error(`${label} has neither run nor uses`);
    // Every container starts from one image in which the root lockfile is already installed.
    if (step.run.trim() === 'npm ci') {
      requireKnownKeys(label, step, INSTALL_STEP_KEYS);
      return [];
    }
    const timeoutMinutes = step['timeout-minutes'];
    return [{ name, node, timeoutMinutes, ...planVerifyPrCommand(step, matrix, label, producer) }];
  });
  // The runner's own Node.js is not in the image.
  const bare = steps.find((step) => !step.node && (!node || NODE_COMMAND.test(step.script ?? '')));
  if (bare)
    throw new Error(`${id} step (${bare.name}) has no setup-node with a node-version before it`);
  return steps;
}

function requireTimeout(id, job) {
  if (!Number.isInteger(job['timeout-minutes'])) throw new Error(`${id} sets no timeout-minutes`);
  return job['timeout-minutes'];
}

function requireRunnerAction(step, label) {
  if (!RUNNER_ACTIONS.test(step.uses))
    throw new Error(`${label} uses ${step.uses}, which cannot run locally`);
  if (step.uses.startsWith('actions/download-artifact@') && step.with?.name !== 'build-outputs')
    throw new Error(`${label} downloads an artifact that the local run does not provide`);
}

function planVerifyPrCommand(step, matrix, label, producer) {
  const evaluate = (value) =>
    substitute(
      String(value)
        .replaceAll(`\${{ needs.${producer}.result }}`, 'success')
        .replaceAll(RUNNER_TEMP_EXPRESSION, CONTAINER_RUNNER_TEMP),
      matrix,
      label,
    );
  return {
    script: substitute(step.run.trim(), matrix, label),
    workingDirectory: substitute(step['working-directory'] ?? '.', matrix, label),
    env: Object.fromEntries(
      Object.entries(step.env ?? {}).map(([key, value]) => [key, evaluate(value)]),
    ),
  };
}

/** The `if:` of a job the selector can skip; the local run always replays it. */
export function selectedIf(id) {
  return `\${{ !cancelled() && needs.${SELECTOR_JOB}.outputs.${id} == 'true' }}`;
}

function uploadsBuildOutputs(step) {
  return (
    step.uses?.startsWith('actions/upload-artifact@') === true &&
    step.with?.name === 'build-outputs'
  );
}

// A job may end on an exact minimum runtime for node --test checks; the local run uses its own Node.
function setupNodeVersion(id, job) {
  const setups = job.steps.flatMap((step, index) =>
    step.uses?.startsWith('actions/setup-node@') ? [{ ...step, index }] : [],
  );
  const [first, floor] = setups;
  const version = first?.with?.['node-version'];
  const floorOnly =
    setups.length === 2 &&
    EXACT_VERSION.test(String(floor.with?.['node-version'])) &&
    job.steps
      .slice(floor.index + 1)
      .every((step) => step.run === undefined || NODE_TEST.test(step.run.trim()));
  if (version !== undefined && (setups.length === 1 || floorOnly)) return String(version);
  throw new Error(
    `${id} must use one setup-node step, or end on an exact minimum runtime that runs only node --test`,
  );
}

function requireKnownKeys(label, object, known) {
  for (const key of Object.keys(object ?? {})) {
    if (!known.has(key)) throw new Error(`${label} sets ${key}, which the local run ignores`);
  }
}

function validateJob(id, job, order) {
  requireKnownKeys(id, job, JOB_KEYS);
  requireKnownKeys(`${id} strategy`, job.strategy, STRATEGY_KEYS);
  const needs = [job.needs ?? []].flat();
  // The local run replays jobs in workflow order, so only an earlier job can be a prerequisite.
  const earlier = order.slice(0, order.indexOf(id));
  if (needs.some((need) => need === AGGREGATE_JOB || !earlier.includes(need))) {
    throw new Error(
      `${id} needs ${needs.join(', ')}; the local run orders jobs only after the build and earlier jobs`,
    );
  }
  if (job.if !== undefined && !CONSUMER_IF.test(job.if) && job.if !== selectedIf(id)) {
    throw new Error(`${id} runs under if: ${job.if}, which the local run cannot evaluate`);
  }
}

function planJob(id, job, context) {
  validateJob(id, job, context.order);
  const all = expandMatrix(id, job.strategy?.matrix).map((matrix) =>
    planInstance(id, job, matrix, context.producer),
  );
  const nodeAxis = NODE_AXIS.exec(setupNodeVersion(id, job))?.[1];
  const lines = all[0].steps.flatMap(({ script }) => script.split('\n').map((line) => line.trim()));
  return {
    id,
    consumer: all[0].consumer,
    coversPrepare: context.prepare.every((command) => lines.includes(command)),
    ciNodes: [...new Set(all.map(({ node }) => node))],
    instances: nodeAxis ? selectNode(all, nodeAxis, context) : all,
  };
}

// A Node-matrix job runs once locally: its entry for this Node, else its entry for the Node
// the build job uses. A job with neither, such as a compatibility check, is reported instead.
function selectNode(instances, axis, { nodeMajor, buildNode }) {
  const groups = new Map();
  for (const instance of instances) {
    const key = JSON.stringify(Object.entries(instance.matrix).filter(([name]) => name !== axis));
    groups.set(key, [...(groups.get(key) ?? []), instance]);
  }
  return [...groups.values()].flatMap((group) => {
    const selected =
      group.find(({ node }) => node === nodeMajor) ?? group.find(({ node }) => node === buildNode);
    return selected ? [selected] : [];
  });
}

function expandMatrix(id, matrix) {
  if (matrix === undefined) return [{}];
  const { include, exclude, ...axes } = matrix;
  const names = Object.keys(axes);
  if (exclude !== undefined || (include !== undefined && names.length > 0)) {
    throw new Error(
      `${id} combines matrix axes with include or exclude, which the local run does not expand`,
    );
  }
  const combinations =
    include !== undefined
      ? include.map((entry) => ({ ...entry }))
      : names.reduce(
          (partial, name) => {
            if (!Array.isArray(axes[name])) {
              throw new Error(`${id} matrix axis ${name} is not a list`);
            }
            return partial.flatMap((combination) =>
              axes[name].map((value) => ({ ...combination, [name]: value })),
            );
          },
          [{}],
        );
  if (combinations.length === 0) throw new Error(`${id} matrix expands to no entries`);
  return combinations;
}

// Runner steps provision CI and are not repeated locally; restore marks a build consumer.
function stepRole(step, label, producer) {
  if (
    REMOTE_ACTIONS.test(step.uses ?? '') ||
    Object.values(step.env ?? {}).some((value) => ACTIONS_CONTEXT.test(String(value)))
  ) {
    requireKnownKeys(label, step, REMOTE_STEP_KEYS);
    return 'remote';
  }
  requireKnownKeys(label, step, STEP_KEYS);
  if (step.uses !== undefined) {
    if (!RUNNER_ACTIONS.test(step.uses)) {
      throw new Error(`${label} uses ${step.uses}, which cannot run locally`);
    }
    return 'runner';
  }
  if (typeof step.run !== 'string') throw new Error(`${label} has neither run nor uses`);
  const run = step.run.trim();
  if (step.env?.BUILD_RESULT === `\${{ needs.${producer}.result }}` || RUNNER_SETUP.test(run)) {
    return 'runner';
  }
  return RESTORE.test(run) ? 'restore' : 'local';
}

function planInstance(id, job, matrix, producer) {
  const where = Object.keys(matrix).length > 0 ? `${id} ${JSON.stringify(matrix)}` : id;
  const steps = job.steps.map((step, index) => {
    const label = `${where} step ${index + 1}${step.name ? ` (${step.name})` : ''}`;
    return { step, label, role: stepRole(step, label, producer) };
  });
  return {
    name: substitute(job.name ?? id, matrix, `${where} name`),
    node: substitute(setupNodeVersion(id, job), matrix, `${where} node-version`),
    preparationNode: substitute(
      job.steps.find((step) => step.uses?.startsWith('actions/setup-node@')).with['node-version'],
      matrix,
      `${where} preparation node-version`,
    ),
    matrix,
    consumer: steps.some(({ role }) => role === 'restore'),
    remote: steps.filter(({ role }) => role === 'remote').map(({ step }) => step.name ?? step.uses),
    steps: steps
      .filter(({ role }) => role === 'local')
      .map(({ step, label }) => ({
        name: step.name ?? step.run.trim(),
        minimumNode: minimumNode(job.steps, step),
        script: substitute(step.run.trim(), matrix, label),
        workingDirectory: substitute(step['working-directory'] ?? '.', matrix, label),
        env: Object.fromEntries(
          Object.entries(step.env ?? {}).map(([name, value]) => [
            name,
            substitute(value, matrix, label),
          ]),
        ),
      })),
  };
}

// The exact runtime a later setup-node selects for this step, or undefined for the job's own.
function minimumNode(steps, step) {
  const setups = steps
    .slice(0, steps.indexOf(step))
    .filter(({ uses }) => uses?.startsWith('actions/setup-node@'));
  return setups.length > 1 ? String(setups.at(-1).with['node-version']) : undefined;
}

/** The PATH that puts the configured minimum runtime first, or null when none is configured. */
export function minimumNodePath(version, env = process.env) {
  const directory = env[MINIMUM_NODE_VARIABLE];
  if (!directory) return null;
  const probe = spawnSync(resolve(directory, 'node'), ['--version'], { encoding: 'utf8' });
  if (probe.stdout?.trim() !== `v${version}`)
    throw new Error(
      `${MINIMUM_NODE_VARIABLE} must name the bin folder of Node.js ${version}; ` +
        `${directory} has ${probe.stdout?.trim() || 'no node'}`,
    );
  return `${directory}${delimiter}${env.PATH}`;
}

function substitute(text, matrix, where) {
  const value = String(text).replace(MATRIX_EXPRESSION, (_expression, key) => {
    if (!Object.hasOwn(matrix, key)) {
      throw new Error(`${where} references matrix.${key}, which its matrix does not define`);
    }
    return String(matrix[key]);
  });
  if (value.includes('${{')) {
    throw new Error(`${where} uses a GitHub expression the local run cannot evaluate: ${value}`);
  }
  return value;
}

function notOnThisNode(job, nodeMajor) {
  return `CI runs ${job.id} on Node ${job.ciNodes.join(', ')}, not Node ${nodeMajor}`;
}

function selection(args, jobs, nodeMajor) {
  const list = (name) => {
    const index = args.indexOf(name);
    return index === -1
      ? null
      : new Set(
          args[index + 1]
            .split(',')
            .map((entry) => entry.trim())
            .filter(Boolean),
        );
  };
  const only = list('--only');
  const skip = list('--skip') ?? new Set();
  for (const id of [...(only ?? []), ...skip]) {
    if (!jobs.some((job) => job.id === id)) {
      throw new Error(
        `Unknown CI job id: ${id}; ${WORKFLOW_PATH} defines ${jobs.map((job) => job.id).join(', ')}`,
      );
    }
  }
  for (const job of jobs) {
    if (only?.has(job.id) && job.instances.length === 0) {
      throw new Error(notOnThisNode(job, nodeMajor));
    }
  }
  return (job) => (only === null || only.has(job.id)) && !skip.has(job.id);
}

function runSteps(steps, notRun = []) {
  for (const step of steps) {
    const path = step.minimumNode ? minimumNodePath(step.minimumNode) : process.env.PATH;
    if (path === null) {
      notRun.push(
        `${step.name}: set ${MINIMUM_NODE_VARIABLE} to the bin folder of Node.js ${step.minimumNode}`,
      );
      continue;
    }
    const directory = step.workingDirectory === '.' ? '' : ` (in ${step.workingDirectory})`;
    console.log(`-- ${step.name}${directory}`);
    for (const line of step.script.split('\n')) console.log(`$ ${line}`);
    const run = spawnSync('bash', ['-e', '-c', step.script], {
      cwd: resolve(root, step.workingDirectory),
      stdio: 'inherit',
      env: { ...process.env, PATH: path, ...step.env, CI: '1' },
    });
    if (run.error) {
      throw new Error(`Could not start bash for "${step.name}": ${run.error.message}`, {
        cause: run.error,
      });
    }
    if (run.status !== 0) return `${step.name} exited with ${run.status ?? run.signal}`;
  }
  return null;
}

function runJob(job, plan, state) {
  for (const instance of job.instances) {
    const label = `${job.id}: ${instance.name}`;
    console.log(`\n=== ${label} ===`);
    if (instance.preparationNode !== instance.node)
      console.log(
        `CI prepares on Node ${instance.preparationNode}, then executes packages on Node ${instance.node}; ` +
          `this local replay uses ${process.version} for every command.`,
      );
    const startedAt = Date.now();
    const prepare =
      job.consumer && !state.prepared
        ? plan.prepare.map((script) => ({
            name: `Prepare the ${plan.producer} job outputs`,
            script,
            workingDirectory: '.',
            env: {},
          }))
        : [];
    const notRun = [];
    const failure = runSteps([...prepare, ...instance.steps], notRun);
    for (const reason of notRun) console.log(`-- not run: ${reason}`);
    for (const name of instance.remote)
      console.log(`-- ${name}: runs only on GitHub, not replayed`);
    state.results.push({
      label,
      preparationNode: instance.preparationNode,
      consumerNode: instance.node,
      localNode: process.versions.node,
      status: failure ? 'failed' : 'passed',
      seconds: Math.round((Date.now() - startedAt) / 1000),
      failure,
      notRun,
    });
    if (failure) return false;
    if (job.consumer || job.coversPrepare) state.prepared = true;
  }
  return true;
}

function printList(plan, nodeMajor) {
  for (const job of plan.jobs) {
    if (job.instances.length === 0) {
      console.log(`${job.id.padEnd(28)} (${notOnThisNode(job, nodeMajor)})`);
    }
    for (const instance of job.instances) {
      const preparation =
        instance.preparationNode === instance.node
          ? ''
          : ` (CI preparation Node ${instance.preparationNode}; package execution Node ${instance.node})`;
      console.log(`${job.id.padEnd(28)} ${instance.name}${preparation}`);
    }
  }
}

function printSummary(results, startedAt) {
  console.log('\n=== verify:ci summary ===');
  for (const result of results) {
    console.log(
      `${result.status.padEnd(8)} ${result.label}${result.seconds ? ` (${result.seconds}s)` : ''}${result.failure ? ` — ${result.failure}` : ''}`,
    );
    for (const reason of result.notRun ?? []) console.log(`not run  ${reason}`);
  }
  const ran = results.filter((result) => result.seconds !== undefined);
  console.log(
    `${ran.length} job(s) ran in ${Math.round((Date.now() - startedAt) / 1000)}s on Node ${process.version}.`,
  );
}

function main(args) {
  assertContributorRuntime(process.versions.node);
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const plan = planLocalCi(load(readFileSync(resolve(root, WORKFLOW_PATH), 'utf8')), nodeMajor);
  if (args.includes('--list')) {
    printList(plan, nodeMajor);
    return 0;
  }
  const selected = selection(args, plan.jobs, nodeMajor);
  const state = { prepared: false, results: [] };
  const startedAt = Date.now();
  for (const job of plan.jobs) {
    if (!selected(job)) {
      state.results.push({ label: job.id, status: 'skipped' });
    } else if (job.instances.length === 0) {
      state.results.push({
        label: job.id,
        status: 'not run',
        failure: notOnThisNode(job, nodeMajor),
      });
    } else if (!runJob(job, plan, state)) {
      break;
    }
  }
  printSummary(state.results, startedAt);
  return state.results.some((result) => result.status === 'failed') ? 1 : 0;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  process.exitCode = main(process.argv.slice(2));
}
