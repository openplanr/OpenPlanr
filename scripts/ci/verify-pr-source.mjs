// What a verify:pr run reads from git and from earlier runs: whose code is running, the commit under
// test, and the last green run of main.
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

const ORIGIN = 'https://github.com/openplanr/OpenPlanr.git';
export const MAIN = 'refs/remotes/origin/main';
export const CI_WORKFLOW = '.github/workflows/ci.yml';
export const BROWSER_WORKFLOW = '.github/workflows/browser.yml';
const WINDOWS_WORKFLOW = '.github/workflows/installer-guard.yml';
export const CHANGESET_CHECK = 'scripts/release-train/check-changeset-bump.mjs';
/** The files that decide a verdict. */
export const DECIDING_FILES = Object.freeze([
  'package.json',
  CHANGESET_CHECK,
  'scripts/release-train/lib/changeset-bump.mjs',
  'scripts/release-train/lib/targets.mjs',
  'scripts/run-ci-parity.mjs',
  'scripts/ci/verify-pr.mjs',
  'scripts/ci/verify-pr-containers.mjs',
  'scripts/ci/verify-pr-policy.mjs',
  'scripts/ci/verify-pr-github.mjs',
  'scripts/ci/verify-pr-reports.cjs',
  'scripts/ci/verify-pr-source.mjs',
  'scripts/ci/verify-pr.Dockerfile',
]);
// Files that can make a suite check less while its counts stay the same.
export const TEST_SURFACE =
  /(?:^|\/)(?:vitest|playwright)[^/]*\.config\.\w+$|(?:^|\/)tests\/(?:.+\/)?(?:setup|support|helpers)\/|(?:^|\/)(?:baselines|__snapshots__)\/|\.snap$|(?:^|\/)scripts\/run-[\w-]*test[\w-]*\.mjs$/u;

export const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
export const readFrom = (root, ref) => (path) =>
  execFileSync('git', ['show', `${ref}:${path}`], { cwd: root });

/**
 * Throws unless the running checkout is exactly origin/main, or exactly `reviewed` for a pull
 * request that changes this tool. Returns the commit whose code is running.
 */
export function requireOwnSource(root, reviewed) {
  const expected = reviewed ?? git(root, 'rev-parse', MAIN);
  const head = git(root, 'rev-parse', 'HEAD');
  if (head !== expected)
    throw new Error(
      `this checkout is at ${head}; run verify:pr from a clean checkout of ${reviewed ?? `origin/main (${expected})`}`,
    );
  const changed = git(root, 'status', '--porcelain', '--untracked-files=all');
  if (changed) throw new Error(`this checkout has local changes:\n${changed}`);
  const read = readFrom(root, expected);
  const edited = DECIDING_FILES.filter(
    (path) => !read(path).equals(readFileSync(join(root, path))),
  );
  if (edited.length > 0) throw new Error(`files differ from ${expected}: ${edited.join(', ')}`);
  return expected;
}

/** Throws on battery power, where timing tests can fail and the host may sleep during a run. */
export function requirePower() {
  const status = execFileSync('pmset', ['-g', 'batt'], { encoding: 'utf8' });
  if (!status.includes("'AC Power'")) throw new Error('this Mac is not on AC power');
}

/** Throws unless origin/main in this checkout is `main` on GitHub and `commit` contains it. */
export function requireCurrentMain(root, commit, main) {
  const local = git(root, 'rev-parse', MAIN);
  if (local !== main)
    throw new Error(
      `origin/main is ${local} in this checkout and ${main} on GitHub; fetch it first`,
    );
  if (git(root, 'merge-base', main, commit) !== main)
    throw new Error(`${commit} does not contain origin/main (${main}); merge it in first`);
}

/** Tells whether `commit` has the same content as main, so that its run counts as a run of main. */
export const isMain = (root, commit) =>
  git(root, 'rev-parse', `${commit}^{tree}`) === git(root, 'rev-parse', `${MAIN}^{tree}`);

const changedFiles = (root, base, commit) =>
  git(root, 'diff', '--name-only', '--no-renames', base, commit).split('\n');

function readJson(root, ref, path) {
  if (!git(root, 'ls-tree', '--name-only', ref, '--', path)) return undefined;
  return JSON.parse(readFrom(root, ref)(path));
}
const scriptsOf = (root, ref, path) => readJson(root, ref, path)?.scripts ?? {};

export const LOCKFILE = /(?:^|\/)package-lock\.json$/u;

function lockedPackages(root, ref, path) {
  const lockfile = readJson(root, ref, path);
  if (!lockfile) return [];
  return Object.entries(lockfile.packages)
    .filter(([place, { link }]) => place.includes('node_modules/') && !link)
    .map(
      ([place, { name, version }]) => `${name ?? place.split('node_modules/').at(-1)}@${version}`,
    );
}

/** Lists each `<name>@<version>` that `commit` adds to a lockfile, compared with main. */
export function addedPackages(root, commit) {
  const lockfiles = changedFiles(root, MAIN, commit).filter((path) => LOCKFILE.test(path));
  const added = lockfiles.flatMap((path) => {
    const before = new Set(lockedPackages(root, MAIN, path));
    return lockedPackages(root, commit, path).filter((name) => !before.has(name));
  });
  return [...new Set(added)].sort();
}

/**
 * Names the files `commit` changes that a verify:pr run relies on: its gate files, and the installer
 * files that only the Windows workflow checks.
 */
export function changedGuards(root, commit) {
  const changed = new Set(changedFiles(root, MAIN, commit));
  const gates = [CI_WORKFLOW, BROWSER_WORKFLOW, ...DECIDING_FILES];
  const script = (ref) => scriptsOf(root, ref, 'package.json')['verify:pr'];
  const windows = load(readFrom(root, MAIN)(WINDOWS_WORKFLOW)).on.pull_request.paths;
  return {
    gateFiles: [
      ...gates.filter((path) => path !== 'package.json' && changed.has(path)),
      ...(script(MAIN) === script(commit) ? [] : ['package.json script verify:pr']),
    ],
    windows: windows.filter((path) => changed.has(path)),
  };
}

/** Copies one commit, without its history or the host's git settings, into an archive. */
export function archiveCommit(repository, commit, directory) {
  const clone = join(directory, 'clone');
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const run = (command, args) => execFileSync(command, args, { env, stdio: 'pipe' });
  run('git', ['init', '--quiet', '--template=', clone]);
  run('git', ['-C', clone, 'fetch', '--quiet', '--depth=1', `file://${repository}`, commit]);
  // FETCH_HEAD names the local path.
  rmSync(join(clone, '.git/FETCH_HEAD'));
  run('git', ['-C', clone, 'remote', 'add', 'origin', ORIGIN]);
  const archive = join(directory, 'commit.tar');
  execFileSync('tar', ['--no-xattrs', '-cf', archive, '-C', clone, '.git'], {
    env: { ...env, COPYFILE_DISABLE: '1' },
  });
  return archive;
}

/** Names every package script and test support file that differs from main. */
export function changedTestSurface(root, commit) {
  const base = git(root, 'merge-base', MAIN, commit);
  return changedFiles(root, base, commit).flatMap((path) => {
    if (TEST_SURFACE.test(path)) return [path];
    if (!/(?:^|\/)package\.json$/u.test(path)) return [];
    const [before, after] = [base, commit].map((ref) => scriptsOf(root, ref, path));
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((name) => before[name] !== after[name])
      .map((name) => `${path} script ${name}`);
  });
}

/**
 * Finds the latest green run of the current main. A squash merge has a new commit but the tree of
 * the verified head, so runs are matched by tree.
 */
export function lastGreenMain(root, evidence) {
  const main = git(root, 'rev-parse', `${MAIN}^{tree}`);
  return globSync('*/*/summary.json', { cwd: evidence })
    .map((path) => join(evidence, path))
    .map((path) => JSON.parse(readFileSync(path, 'utf8')))
    .filter(({ verdict, tree }) => verdict === 'passed' && tree === main)
    .sort((a, b) => a.started.localeCompare(b.started))
    .at(-1);
}
