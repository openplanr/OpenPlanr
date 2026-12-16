/**
 * Temporary folders for tests: one `.noindex` parent, and a teardown that removes what a test made.
 * Side-effect free, so a test file and `isolate-user-state.mjs` can both import it.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const TEST_TEMP_PARENT = 'openplanr-tests.noindex';

// Run folders are named `<pid>-<3 hex chars>`; the pid lets a later run tell a dead owner. The
// name stays short because `tsx` binds a unix socket at `<tmpdir>/tsx-<uid>/<pid>.pipe` and macOS
// caps socket paths at 103 bytes.
const RUN_FOLDER = /^(\d{1,7})-[0-9a-f]{3}$/;

const created = new Set();

/** Folder every test temp dir lives in; inside an isolated run it is that run's own temp folder. */
export function testTempParent() {
  return process.env.OPENPLANR_TEST_TEMP_ROOT || join(tmpdir(), TEST_TEMP_PARENT);
}

/** Creates a temp dir under the shared parent; remove it with `removeTempDirs` in teardown. */
export function createTempDir(prefix) {
  const parent = testTempParent();
  mkdirSync(parent, { recursive: true });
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
      mkdirSync(run);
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
    if (error.code === 'EPERM') return false;
    throw error;
  }
}

/** Removes run folders directly under `parent` whose owning process no longer exists. */
export function sweepDeadRunFolders(parent) {
  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    const match = entry.isDirectory() && RUN_FOLDER.exec(entry.name);
    if (match && processIsGone(Number(match[1])))
      rmSync(join(parent, entry.name), { recursive: true, force: true, maxRetries: 3 });
  }
}
