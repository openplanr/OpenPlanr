/**
 * Temporary folders for tests: one `.noindex` parent, and a teardown that removes what a test made.
 * Side-effect free, so a test file and `isolate-user-state.mjs` can both import it.
 */
import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const TEST_TEMP_PARENT = 'openplanr-tests.noindex';

// Run folders are named `<pid>-<3 hex chars>`; the pid lets a later run tell a dead owner. The
// name stays short because `tsx` binds a unix socket at `<tmpdir>/tsx-<uid>/<pid>.pipe` and macOS
// caps socket paths at 103 bytes.
const RUN_FOLDER = /^(\d{1,7})-[0-9a-f]{3}$/;

const created = new Set();
const ensured = new Map();
let warned = false;

function warnOnce(message) {
  if (warned) return;
  warned = true;
  process.emitWarning(`openplanr tests: ${message}`);
}

/**
 * Returns the shared parent under `base`, created private (0700). An existing parent must be a real
 * directory owned by this user; otherwise a private replacement is made and `fallback` is true.
 */
export function ensureTestParent(base) {
  const known = ensured.get(base);
  if (known) return known;
  const parent = join(base, TEST_TEMP_PARENT);
  let result = { parent, fallback: false };
  try {
    mkdirSync(parent, { mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const stat = lstatSync(parent);
    const owned = typeof process.getuid !== 'function' || stat.uid === process.getuid();
    if (!stat.isDirectory() || !owned) {
      const privateDir = mkdtempSync(join(base, 'openplanr-tests-'));
      const replacement = `${privateDir}.noindex`;
      renameSync(privateDir, replacement);
      warnOnce(`${parent} is not a directory owned by this user; using ${replacement}.`);
      result = { parent: replacement, fallback: true };
    }
  }
  ensured.set(base, result);
  return result;
}

/** Folder every test temp dir lives in; inside an isolated run it is that run's own temp folder. */
export function testTempParent() {
  return process.env.OPENPLANR_TEST_TEMP_ROOT || join(tmpdir(), TEST_TEMP_PARENT);
}

/** Creates a temp dir under the shared parent; remove it with `removeTempDirs` in teardown. */
export function createTempDir(prefix) {
  const parent = process.env.OPENPLANR_TEST_TEMP_ROOT || ensureTestParent(tmpdir()).parent;
  const dir = mkdtempSync(join(parent, prefix));
  created.add(dir);
  return dir;
}

/** Removes every dir `createTempDir` made. Safe to call in a teardown that runs after a failure. */
export function removeTempDirs() {
  for (const dir of created)
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  created.clear();
}

/** Creates the temp folder one test run owns, directly under `parent`, and returns its path. */
export function createRunFolder(parent) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const run = join(parent, `${process.pid}-${randomBytes(2).toString('hex').slice(0, 3)}`);
    try {
      mkdirSync(run, { mode: 0o700 });
      return run;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  throw new Error(`Could not create a run folder for pid ${process.pid} under ${parent}.`);
}

function processIsGone(pid) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    if (error.code === 'ESRCH') return true;
    // EPERM means the process exists; anything else is unknown, so the folder is left alone.
    if (error.code !== 'EPERM')
      warnOnce(`could not check whether process ${pid} exists: ${error.message}`);
    return false;
  }
}

/** Removes run folders directly under `parent` whose owning process is gone. Best effort. */
export function sweepDeadRunFolders(parent) {
  let entries;
  try {
    entries = readdirSync(parent, { withFileTypes: true });
  } catch (error) {
    warnOnce(`could not list ${parent}: ${error.message}`);
    return;
  }
  for (const entry of entries) {
    const match = entry.isDirectory() && RUN_FOLDER.exec(entry.name);
    if (!match || !processIsGone(Number(match[1]))) continue;
    const folder = join(parent, entry.name);
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      warnOnce(`could not remove stale run folder ${folder}: ${error.message}`);
    }
  }
}
