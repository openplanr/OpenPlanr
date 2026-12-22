import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { codeFixture, removeFixtures } from '../helpers/goal-session-fixture.js';

afterEach(removeFixtures);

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
});
