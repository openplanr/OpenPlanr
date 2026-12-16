import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createTempDir,
  removeTempDirs,
  TEST_TEMP_PARENT,
  testTempParent,
} from '../support/temp-dir.mjs';

const isolate = fileURLToPath(new URL('../support/isolate-user-state.mjs', import.meta.url));

after(removeTempDirs);

function childEnv(tmp) {
  const env = { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp };
  delete env.OPENPLANR_TEST_ISOLATED_HOME;
  delete env.OPENPLANR_TEST_TEMP_ROOT;
  return env;
}

const LEAK = `
import { mkdtempSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
const leaked = mkdtempSync(join(tmpdir(), 'leak-'));
const modes = [dirname(tmpdir()), tmpdir()].map((folder) => statSync(folder).mode & 0o777);
console.log(JSON.stringify({ tmp: tmpdir(), home: homedir(), leaked, modes }));
`;

function parentOf(tmp) {
  return path.join(tmp, TEST_TEMP_PARENT);
}

test('createTempDir creates under the shared parent and removeTempDirs removes every one', () => {
  const first = createTempDir('temp-dir-test-');
  const second = createTempDir('temp-dir-test-');
  const parent = testTempParent();
  assert.ok(first.startsWith(`${parent}${path.sep}temp-dir-test-`), first);
  assert.ok(existsSync(first) && existsSync(second));
  removeTempDirs();
  assert.ok(!existsSync(first) && !existsSync(second));
  removeTempDirs();
});

test('the shared parent sits inside a .noindex folder', () => {
  assert.ok(
    testTempParent()
      .split(path.sep)
      .some((part) => part.endsWith('.noindex')),
    testTempParent(),
  );
});

for (const [name, code, status] of [
  ['passes', 'process.exit(0);', 0],
  ['fails', 'process.exit(1);', 1],
  ['throws', "throw new Error('boom');", 1],
]) {
  test(`an isolated run removes its temporary folders when the run ${name}`, () => {
    const tmp = createTempDir('isolate-run-');
    const result = spawnSync(
      process.execPath,
      ['--import', isolate, '--input-type=module', '-e', `${LEAK}\n${code}`],
      { env: childEnv(tmp), encoding: 'utf8' },
    );
    assert.equal(result.status, status, result.stderr);
    const seen = JSON.parse(result.stdout.split('\n')[0]);
    assert.ok(seen.tmp.startsWith(parentOf(tmp)), `tmpdir ${seen.tmp} is not under the parent`);
    assert.ok(seen.leaked.startsWith(parentOf(tmp)));
    assert.match(path.basename(seen.tmp), /^\d{1,7}-[0-9a-f]{3}$/, 'run folder name stays short');
    assert.ok(seen.home.startsWith(parentOf(realpathSync(tmp))), `home ${seen.home}`);
    assert.deepEqual(readdirSync(parentOf(tmp)), []);
    if (process.platform !== 'win32') assert.deepEqual(seen.modes, [0o700, 0o700]);
  });
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  test(`a ${signal} ends an isolated run by signal and the next start removes its folder`, async () => {
    const tmp = createTempDir('isolate-signal-');
    const child = spawn(
      process.execPath,
      ['--import', isolate, '--input-type=module', '-e', `${LEAK}\nsetInterval(() => {}, 1000);`],
      { env: childEnv(tmp), stdio: ['ignore', 'pipe', 'inherit'] },
    );
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.stdout.once('data', resolve);
    });
    const exited = new Promise((resolve) => child.once('exit', (_code, sig) => resolve(sig)));
    child.kill(signal);
    assert.equal(await exited, signal);
    assert.equal(readdirSync(parentOf(tmp)).length, 1);
    const next = spawnSync(process.execPath, ['--import', isolate, '-e', ''], {
      env: childEnv(tmp),
      encoding: 'utf8',
    });
    assert.equal(next.status, 0, next.stderr);
    assert.deepEqual(readdirSync(parentOf(tmp)), []);
  });
}

test('a start sweeps run folders of dead processes and keeps live and unparseable ones', () => {
  const tmp = createTempDir('isolate-sweep-');
  const parent = parentOf(tmp);
  mkdirSync(parent, { recursive: true });
  const deadPid = spawnSync(process.execPath, ['-p', 'process.pid'], {
    encoding: 'utf8',
  }).stdout.trim();
  const dead = `${deadPid}-abc`;
  const live = `${process.pid}-abc`;
  for (const name of [dead, live, 'keep-me', `${deadPid}x-abc`, 'openplanr-closure-aaaaaa'])
    mkdirSync(path.join(parent, name, 'inner'), { recursive: true });
  writeFileSync(path.join(parent, `${deadPid}-fil`), '');
  const result = spawnSync(process.execPath, ['--import', isolate, '-e', ''], {
    env: childEnv(tmp),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    readdirSync(parent).sort(),
    [`${deadPid}-fil`, `${deadPid}x-abc`, live, 'keep-me', 'openplanr-closure-aaaaaa'].sort(),
  );
});

function deadPid() {
  return spawnSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }).stdout.trim();
}

function startRun(tmp) {
  return spawnSync(process.execPath, ['--import', isolate, '--input-type=module', '-e', LEAK], {
    env: childEnv(tmp),
    encoding: 'utf8',
  });
}

test('the sweep never follows a symlink named like a run folder', () => {
  const tmp = createTempDir('isolate-link-');
  const outside = createTempDir('isolate-outside-');
  const parent = parentOf(tmp);
  mkdirSync(parent, { recursive: true });
  writeFileSync(path.join(outside, 'precious'), 'x');
  const link = path.join(parent, `${deadPid()}-abc`);
  symlinkSync(outside, link, 'dir');
  const result = startRun(tmp);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.ok(existsSync(path.join(outside, 'precious')));
});

test('a run folder whose process exists but is not signalable counts as alive', {
  skip: process.platform === 'win32' || process.getuid?.() === 0,
}, () => {
  const tmp = createTempDir('isolate-eperm-');
  const parent = parentOf(tmp);
  mkdirSync(path.join(parent, '1-abc'), { recursive: true });
  const result = startRun(tmp);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(path.join(parent, '1-abc')));
});

test('a stale folder that cannot be removed warns once and does not stop the run', {
  skip: process.platform === 'win32' || process.getuid?.() === 0,
}, () => {
  const tmp = createTempDir('isolate-locked-');
  const parent = parentOf(tmp);
  const pid = deadPid();
  const locked = path.join(parent, `${pid}-abc`, 'locked');
  mkdirSync(locked, { recursive: true });
  writeFileSync(path.join(locked, 'file'), 'x');
  mkdirSync(path.join(parent, `${pid}-abd`, 'locked'), { recursive: true });
  writeFileSync(path.join(parent, `${pid}-abd`, 'locked', 'file'), 'x');
  chmodSync(locked, 0o500);
  chmodSync(path.join(parent, `${pid}-abd`, 'locked'), 0o500);
  try {
    const result = startRun(tmp);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr.match(/could not remove/gu)?.length, 1, result.stderr);
  } finally {
    chmodSync(locked, 0o700);
    chmodSync(path.join(parent, `${pid}-abd`, 'locked'), 0o700);
  }
});

test('a parent that is a symlink is not used: the run falls back to a private folder', {
  skip: process.platform === 'win32',
}, () => {
  const tmp = createTempDir('isolate-parent-link-');
  const outside = createTempDir('isolate-parent-outside-');
  mkdirSync(path.join(outside, `${deadPid()}-abc`));
  symlinkSync(outside, parentOf(tmp), 'dir');
  const result = startRun(tmp);
  assert.equal(result.status, 0, result.stderr);
  const seen = JSON.parse(result.stdout.split('\n')[0]);
  assert.ok(!seen.tmp.startsWith(outside), `tmpdir ${seen.tmp} is inside the link target`);
  assert.ok(seen.tmp.startsWith(tmp), seen.tmp);
  assert.match(result.stderr, /openplanr-tests\.noindex/u);
  assert.deepEqual(readdirSync(outside).length, 1);
  assert.deepEqual(
    readdirSync(tmp).filter((name) => name !== TEST_TEMP_PARENT),
    [],
  );
});
