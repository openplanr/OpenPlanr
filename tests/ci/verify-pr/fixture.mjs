// A small repository with the real browser workflow, stub tools and a fake docker, for verify:pr tests.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dump, load } from 'js-yaml';
import { DECIDING_FILES } from '../../../scripts/ci/verify-pr-source.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const FAKE_DOCKER = fileURLToPath(new URL('./fake-docker.mjs', import.meta.url));
const FAKE_GH = fileURLToPath(new URL('./fake-gh.mjs', import.meta.url));
const PARENT = join(realpathSync(tmpdir()), 'openplanr-verify-tests.noindex');

function realSteps() {
  const { jobs } = load(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'));
  return {
    jobs,
    uses: (job, action) => jobs[job].steps.find((step) => step.uses?.startsWith(`${action}@`)),
    named: (job, name) => jobs[job].steps.find((step) => step.name === name),
  };
}

/** A workflow small enough to replay in a second; its GitHub steps and jobs are the real ones. */
export function fixtureWorkflow() {
  const { jobs, uses, named } = realSteps();
  const setup = [
    uses('static', 'actions/checkout'),
    uses('static', 'actions/setup-node'),
    { name: 'Install the root lockfile', run: 'npm ci' },
  ];
  const job = (steps, before = []) => ({
    'runs-on': 'ubuntu-24.04',
    'timeout-minutes': 5,
    steps: [...before, ...setup, ...steps],
  });
  const guard = named(
    'pipeline-tests',
    'Require the Build generated outputs job to have succeeded',
  );
  return {
    name: 'CI',
    jobs: {
      changes: jobs.changes,
      build: job([
        { name: 'Generate', run: 'npm run generate' },
        { name: 'Verify no drift', run: 'git diff --exit-code HEAD --' },
        { name: 'Build', run: 'npm run build' },
        {
          name: 'Pack the generated and built outputs for the test jobs',
          run: 'tar -czf "$RUNNER_TEMP/build-outputs.tgz" dist',
        },
        uses('build', 'actions/upload-artifact'),
      ]),
      static: job([
        {
          name: 'Pack exact public candidates for linked private Studio verification',
          run: 'true',
        },
        uses('static', 'actions/upload-artifact'),
        { name: 'Lint', run: 'npm run lint' },
        { name: 'Focused tests', run: 'npm run test:focused' },
        named('static', 'Review dependency changes'),
        named('static', 'Check changeset bumps against the title type'),
        named('static', 'Select the advertised Protocol minimum runtime'),
        {
          name: 'Verify Protocol imports, schema generation and validation on the minimum',
          run: 'true',
        },
      ]),
      'pipeline-tests': {
        ...job(
          [
            uses('pipeline-tests', 'actions/download-artifact'),
            named('pipeline-tests', 'Restore the generated runtime from the build job'),
            { name: 'Test', run: 'npm test --workspace=example' },
          ],
          [guard],
        ),
        needs: jobs['pipeline-tests'].needs,
      },
      'ci-passed': jobs['ci-passed'],
    },
  };
}

// What the fixture's tools do; each case reads the commit's own files.
const TOOL = `case "$*" in
  'npm ci') echo installed ;;
  'npm run generate') tr a-z A-Z < source.txt > projection.txt ;;
  'npm run build') mkdir -p dist && cp source.txt dist/out ;;
  'npm run lint') if grep -q slow source.txt; then touch started; sleep 60; fi; ! grep -q 'debugger' source.txt ;;
  'npm run test:focused') report node "$(cat focused.json)" ;;
  'npm test --workspace=example')
    test -f dist/out && report node "$(cat report.json)" && ! grep -q '"failed"' report.json ;;
  'npm run test:browser --workspace=@openplanr/canvas'*)
    report playwright "$(cat canvas.json)"; ! grep -q '"unexpected"' canvas.json ;;
  'npm run test:brand:browser'*) [ -e silent ] || report node "$(node_report passed)" ;;
  'npm run test:browser'*) report playwright "$(playwright_report expected)" ;;
  node*) report node "$(node_report passed)" ;;
esac
`;
const HELPERS = `report() { mkdir -p "$VERIFY_PR_REPORTS"; printf '%s' "$2" > "$VERIFY_PR_REPORTS/$1-$$.json"; }
node_report() { printf '{"tests":['; sep=; for s in "$@"; do printf '%s{"file":"/work/a.test.mjs","title":"%s","status":"%s"}' "$sep" "$s" "$s"; sep=,; done; printf ']}'; }
playwright_report() { printf '%s' '${playwrightReport('expected')}'; }
`;

export function nodeReport(...tests) {
  return JSON.stringify({
    tests: tests.map(([title, status, file = '/work/a.test.mjs']) => ({ file, title, status })),
  });
}

export function playwrightReport(...statuses) {
  const specs = statuses.map((status, index) => ({
    title: `draws ${index}`,
    file: 'a.spec.ts',
    tests: [{ status }],
  }));
  return JSON.stringify({
    config: { rootDir: '/work/browser' },
    errors: [],
    suites: [{ title: 'a.spec.ts', specs }],
  });
}
/** A lockfile with one workspace, one package and `changes`. */
export function lockfile(changes = {}) {
  const packages = {
    '': { name: 'workspace' },
    'packages/example': { version: '1.0.0' },
    'node_modules/example': { resolved: 'packages/example', link: true },
    'node_modules/present': { version: '1.0.0' },
    ...changes,
  };
  return JSON.stringify({ lockfileVersion: 3, packages });
}
const FILES = {
  'package-lock.json': lockfile(),
  'source.txt': 'source\n',
  'projection.txt': 'SOURCE\n',
  'canvas.json': playwrightReport('expected', 'expected'),
  'report.json': nodeReport(['adds', 'passed'], ['subtracts', 'passed']),
  'focused.json': nodeReport(['reads', 'passed'], ['writes', 'passed']),
  '.gitignore': 'node_modules\n',
};

export async function withFixture(name, use) {
  const fixture = new Fixture(name);
  try {
    await use(fixture);
  } finally {
    fixture.remove();
  }
}

export class Fixture {
  constructor(name) {
    mkdirSync(PARENT, { recursive: true });
    this.directory = mkdtempSync(join(PARENT, `${name.replace(/[^\w]+/gu, '-').slice(0, 30)}-`));
    this.repository = join(this.directory, 'repository');
    this.state = join(this.directory, 'docker');
    this.bin = join(this.directory, 'bin');
    this.executable(join(this.bin, 'docker'), `exec '${process.execPath}' '${FAKE_DOCKER}' "$@"\n`);
    this.executable(join(this.bin, 'gh'), `exec '${process.execPath}' '${FAKE_GH}' "$@"\n`);
    this.executable(
      join(this.bin, 'pmset'),
      `echo "Now drawing from '\${FAKE_POWER:-AC Power}'"\n`,
    );
    for (const tool of ['npm', 'node'])
      this.executable(
        join(this.state, 'runner-bin', tool),
        `set -- ${tool} "$@"\n${HELPERS}${TOOL}`,
      );
    this.executable(join(this.state, 'runner-bin/getent'), 'exit 0\n');
    // Only the isolation probe calls timeout, to try an address.
    this.executable(
      join(this.state, 'runner-bin/timeout'),
      `case "$5" in registry*) exit 0 ;; *) [ "$FAKE_DOCKER_LEAK" = network ] ;; esac\n`,
    );
    mkdirSync(this.repository);
    this.git('init', '--quiet');
    for (const path of DECIDING_FILES)
      cpSync(join(root, path), join(this.repository, path), { recursive: true });
    symlinkSync(join(root, 'node_modules'), join(this.repository, 'node_modules'));
    const real = (path) => readFileSync(join(root, path), 'utf8');
    this.base = this.commit({
      ...FILES,
      '.github/workflows/ci.yml': dump(fixtureWorkflow()),
      '.github/workflows/browser.yml': real('.github/workflows/browser.yml'),
      '.github/workflows/installer-guard.yml': real('.github/workflows/installer-guard.yml'),
    });
    this.git('update-ref', 'refs/remotes/origin/main', this.base);
    this.github({ main: this.base, others: [], statuses: [], dependencies: [] });
  }

  /** Changes what GitHub answers; without an argument, reads it. */
  github(changes) {
    const file = join(this.directory, 'github.json');
    const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    if (changes) writeFileSync(file, JSON.stringify({ ...state, ...changes }));
    return state;
  }

  /** Opens a pull request of the owner with `commit` as its head. */
  openPull(commit, changes = {}) {
    const user = { login: 'owner', type: 'User' };
    const files = this.git('diff', '--name-status', '--no-renames', this.base, commit)
      .split('\n')
      .map((line) => line.split('\t'))
      .map(([status, filename]) => ({ filename, status: status === 'D' ? 'removed' : 'modified' }));
    const pull = {
      number: 7,
      state: 'open',
      title: 'chore: change',
      body: null,
      labels: [],
      user,
      commits: 1,
      changed_files: files.length,
      head: { sha: commit, repo: { full_name: 'openplanr/OpenPlanr' } },
      base: { ref: 'main' },
      ...changes,
    };
    this.github({ pull, files, commits: [{ sha: commit, author: user }] });
    return commit;
  }

  /** The status posts so far, as `<context> <state>`. */
  posts() {
    return this.github().statuses.map(({ context, state }) => `${context} ${state}`);
  }

  executable(path, body) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `#!/bin/bash\n${body}`);
    chmodSync(path, 0o755);
  }

  git(...args) {
    const identity = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false'];
    return execFileSync('git', ['-C', this.repository, ...identity, ...args], {
      encoding: 'utf8',
    }).trim();
  }

  /** Commits `files` on top of main, returns to main and gives the SHA. */
  commit(files) {
    for (const [path, text] of Object.entries(files)) {
      const target = join(this.repository, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, text);
    }
    this.git('add', '--all');
    this.git('commit', '--quiet', '--no-verify', '--message', 'change');
    const commit = this.git('rev-parse', 'HEAD');
    if (this.base) this.git('checkout', '--quiet', '--detach', this.base);
    return commit;
  }

  /** Commits an edit to the CI workflow. */
  commitWorkflow(edit) {
    const changed = fixtureWorkflow();
    edit(changed);
    return this.commit({ '.github/workflows/ci.yml': dump(changed) });
  }

  environment() {
    return {
      ...process.env,
      PATH: `${this.bin}:${process.env.PATH}`,
      FAKE_DOCKER_STATE: this.state,
      FAKE_GH_STATE: this.directory,
      // A call that missed the fake would find no login.
      GH_CONFIG_DIR: join(this.directory, 'gh'),
      GH_TOKEN: 'none',
      TMPDIR: this.directory,
    };
  }

  start(args, env = {}) {
    const child = spawn(
      process.execPath,
      [
        join(this.repository, 'scripts/ci/verify-pr.mjs'),
        ...args,
        '--evidence',
        join(this.directory, 'evidence'),
      ],
      {
        cwd: this.repository,
        env: { ...this.environment(), ...env },
      },
    );
    let output = '';
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (chunk) => {
        output += chunk;
      });
    const finished = new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', (exit) => resolve({ exit, output, summary: this.summary(args[0]) }));
    });
    return { child, finished };
  }

  /** Calls `read` over and over while `script` runs with the stand-ins; gives its exit code. */
  async readWhile(script, read) {
    const child = spawn('bash', ['-e', '-c', script], {
      env: this.environment(),
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const closed = once(child, 'close');
    try {
      while (child.exitCode === null && child.signalCode === null) {
        read();
        await nextTurn();
      }
    } finally {
      await closed;
    }
    return child.exitCode;
  }

  /** A run that posts its result. */
  verify(commit, args = [], env = {}) {
    return this.start([commit, ...args], env).finished;
  }

  /** A dry run. */
  dryRun(commit, env) {
    return this.start([commit, '--no-post'], env).finished;
  }

  /** Records an earlier green run of main, whose counts later runs are compared with. */
  recordMain(gates = [], { commit = this.base, started = '2020-01-01T00:00:00.000Z' } = {}) {
    const directory = join(this.directory, 'evidence', commit, started.replace(/[-:]|\.\d+/gu, ''));
    mkdirSync(directory, { recursive: true });
    const tree = this.git('rev-parse', `${commit}^{tree}`);
    const summary = { commit, tree, verdict: 'passed', started, gates };
    writeFileSync(join(directory, 'summary.json'), JSON.stringify(summary));
  }

  /** The latest run of `commit`. */
  latest(commit) {
    const runs = join(this.directory, 'evidence', commit);
    return join(runs, readdirSync(runs).sort().at(-1));
  }

  /** The log of the gate `name` in the latest run of `commit`. */
  log(commit, name) {
    const { log } = this.summary(commit).gates.find((gate) => gate.name === name);
    return readFileSync(join(this.latest(commit), log), 'utf8');
  }

  /** The summary of the latest run of `commit`. */
  summary(commit = '') {
    if (!existsSync(join(this.directory, 'evidence', commit))) return undefined;
    const file = join(this.latest(commit), 'summary.json');
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  }

  containers() {
    const directory = join(this.state, 'containers');
    return existsSync(directory) ? readdirSync(directory).map((id) => join(directory, id)) : [];
  }

  images() {
    const directory = join(this.state, 'images');
    return existsSync(directory) ? readdirSync(directory) : [];
  }

  dockerCalls() {
    return readFileSync(join(this.state, 'calls.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  }

  remove() {
    rmSync(this.directory, { recursive: true, force: true, maxRetries: 5 });
    if (readdirSync(PARENT).length === 0) rmSync(PARENT, { recursive: true, force: true });
  }
}
