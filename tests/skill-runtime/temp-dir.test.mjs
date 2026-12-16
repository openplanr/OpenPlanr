import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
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
import { mkdtempSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
const leaked = mkdtempSync(join(tmpdir(), 'leak-'));
console.log(JSON.stringify({ tmp: tmpdir(), home: homedir(), leaked }));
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

for (const [name, code] of [
  ['passes', 'process.exit(0);'],
  ['fails', 'process.exit(1);'],
  ['throws', "throw new Error('boom');"],
]) {
  test(`an isolated run removes its temporary folders when the run ${name}`, () => {
    const tmp = createTempDir('isolate-run-');
    const result = spawnSync(
      process.execPath,
      ['--import', isolate, '--input-type=module', '-e', `${LEAK}\n${code}`],
      { env: childEnv(tmp), encoding: 'utf8' },
    );
    const seen = JSON.parse(result.stdout.split('\n')[0]);
    assert.ok(seen.tmp.startsWith(parentOf(tmp)), `tmpdir ${seen.tmp} is not under the parent`);
    assert.ok(seen.leaked.startsWith(parentOf(tmp)));
    assert.match(path.basename(seen.tmp), /^\d{1,7}-[0-9a-f]{3}$/, 'run folder name stays short');
    assert.ok(seen.home.startsWith(parentOf(realpathSync(tmp))), `home ${seen.home}`);
    assert.deepEqual(readdirSync(parentOf(tmp)), []);
  });
}

test('an isolated run removes its temporary folders when terminated by SIGTERM', async () => {
  const tmp = createTempDir('isolate-term-');
  const child = spawn(
    process.execPath,
    ['--import', isolate, '--input-type=module', '-e', `${LEAK}\nsetInterval(() => {}, 1000);`],
    { env: childEnv(tmp), stdio: ['ignore', 'pipe', 'inherit'] },
  );
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.once('data', resolve);
  });
  const exited = new Promise((resolve) => child.once('exit', (_code, signal) => resolve(signal)));
  child.kill('SIGTERM');
  assert.equal(await exited, 'SIGTERM');
  assert.deepEqual(readdirSync(parentOf(tmp)), []);
});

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
