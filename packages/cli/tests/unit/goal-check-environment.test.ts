import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  codeFixture,
  goalFixture,
  printedPrepare,
  removeFixtures,
  reportPythonVersion,
} from '../helpers/goal-session-fixture.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  removeFixtures();
});

describe.skipIf(process.platform !== 'darwin')('Goal check environment', () => {
  test.each([
    ['subprocess.DEVNULL', 'subprocess.run(["echo", "x"], stdout=subprocess.DEVNULL, check=True)'],
    ['an open file', 'with open("/dev/null", "w") as sink: sink.write("x")'],
  ])('lets a check write to /dev/null through %s', async (_, write) => {
    const f = codeFixture();
    f.start();
    await f.prepare();
    const body = `${write}\n return "fixed"`;
    f.patch({ value: body, hidden: body });
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('still denies every other write outside the scratch folder', async () => {
    const f = codeFixture();
    f.start();
    await f.prepare();
    const outside = join(f.directory, 'outside.txt');
    const top = `def allowed():
 writes = {
  "file": lambda: open("${outside}", "w"),
  "device": lambda: open("/dev/zero", "w"),
  "times of /dev/null": lambda: os.utime("/dev/null"),
 }
 done = []
 for name, write in writes.items():
  try:
   write()
   done.append(name)
  except PermissionError: pass
 return ", ".join(done) or "fixed"
`;
    f.patch({ top, value: 'return allowed()', hidden: 'return allowed()' });
    expect((await f.stop()).systemMessage).toContain('Goal closed');
    expect(existsSync(outside)).toBe(false);
  });

  test('prepare refuses a Python older than 3.10 and names it', async () => {
    const f = goalFixture();
    const real = reportPythonVersion(f.directory, [3, 9, 6]);
    f.start();
    writeFileSync(join(f.goalDir, 'manifest.json'), JSON.stringify(f.manifest));
    expect(await printedPrepare(f)).toContain(
      'Goal checks need Python 3.10 or later, but python3 is Python 3.9.6 at <path>',
    );
    expect(f.status().result?.status).toBe('prepare_failed');
    expect(f.status().result?.reason).toContain(`python3 is Python 3.9.6 at ${real}`);
  });

  test('prepare accepts Python 3.10', async () => {
    const f = goalFixture();
    reportPythonVersion(f.directory, [3, 10, 0]);
    f.start();
    await f.prepare();
    expect(f.status().phase).toBe('armed');
  });
});
