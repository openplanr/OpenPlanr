# Use `/goal` with frozen checks

Claude Code's [`/goal`](https://code.claude.com/docs/en/goal) keeps a session working until a
model reads the conversation and decides that your condition is met. That model runs no
commands. This guide adds a hook that does: when Claude tries to stop, it runs checks you fixed
before the first edit, and sends Claude back if one fails.

Setup takes about 15 minutes. The hook script needs Node.js 22 or later; your project can use any
language. The commands are for macOS and Linux.

## When it is worth it

- **Use plain `/goal`** when you will read the diff anyway, or a wrong "done" costs little.
- **Use `/planr:ship`** for one change you follow yourself. It already asks for
  [checks that fail first](../skills/planr-ship/references/fail-first.md).
- **Use frozen checks** when the session runs unattended and you can write down what "done" means
  as tests.

## 1. Write the checks first

The example adds hours to a function that reads only minutes.

`src/duration.mjs`:

```js
export function parseDuration(text) {
  const match = /^(\d+)m$/.exec(text);
  if (!match) throw new Error(`Not a duration: ${text}`);
  return Number(match[1]) * 60;
}
```

`test/duration.test.mjs`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDuration } from '../src/duration.mjs';

test('reads minutes', () => {
  assert.equal(parseDuration('45m'), 2700);
});

test('reads hours and minutes', () => {
  assert.equal(parseDuration('1h30m'), 5400);
});
```

Run `node --test test/duration.test.mjs`. "reads hours and minutes" must fail, because a check
that already passes proves nothing. "reads minutes" must pass: it guards what works today. Commit
both files.

## 2. Freeze them outside the project

```bash
mkdir -p ~/goal-checks/duration/frozen/test
cp test/duration.test.mjs ~/goal-checks/duration/frozen/test/
```

Freeze every file that decides the result, at the same relative path: the tests, their helpers and
fixtures, and the runner's configuration. If your command is an npm script, that includes
`package.json`.

## 3. Add a held-out check

A session can pass a visible test by special-casing its input. A second test with other inputs
catches that. The session is told only that a hidden check failed.

`~/goal-checks/duration/held-out.test.mjs`:

```js
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const { parseDuration } = await import(pathToFileURL(resolve('src/duration.mjs')));

test('reads other hours and minutes', () => {
  assert.equal(parseDuration('2h05m'), 7500);
});
```

From the project folder, run `node --test ~/goal-checks/duration/held-out.test.mjs`. It must fail
too. Test only behavior that your goal will state, and don't write this file in the session that
will do the work: it would no longer be hidden.

## 4. Add the hook

Save the script beside the frozen files. For your own project, change `FROZEN` (every file you froze),
`VISIBLE` and `HELD_OUT`.

`~/goal-checks/duration/stop.mjs`:

```js
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname;
const project = process.env.CLAUDE_PROJECT_DIR;

const FROZEN = ['test/duration.test.mjs'];
const VISIBLE = ['node', '--test', 'test/duration.test.mjs'];
const HELD_OUT = ['node', '--test', join(here, 'held-out.test.mjs')];
const CHECK_TIMEOUT_MS = 120_000;
const MAX_FAILED_STOPS = 5;

function isUnchanged(file) {
  const frozen = readFileSync(join(here, 'frozen', file));
  const current = join(project, file);
  return existsSync(current) && readFileSync(current).equals(frozen);
}

function run([command, ...args]) {
  const result = spawnSync(command, args, {
    cwd: project,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: CHECK_TIMEOUT_MS,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.error) return { status: `did not finish (${result.error.message})`, output };
  return { status: result.status === 0 ? 'passed' : 'failed', output };
}

function findProblem() {
  if (!project) throw new Error('CLAUDE_PROJECT_DIR is not set');
  const changed = FROZEN.filter((file) => !isUnchanged(file));
  if (changed.length > 0) return `Frozen files changed, restore them: ${changed.join(', ')}`;

  const visible = run(VISIBLE);
  if (visible.status !== 'passed')
    return `Check ${visible.status}: ${VISIBLE.join(' ')}\n${visible.output.slice(-4000)}`;

  const heldOut = run(HELD_OUT);
  writeFileSync(join(here, 'held-out.log'), `${heldOut.status}\n${heldOut.output}`);
  return heldOut.status === 'passed' ? null : `A hidden check ${heldOut.status}.`;
}

function countFailedStop(counter) {
  const count = existsSync(counter) ? Number(readFileSync(counter, 'utf8')) + 1 : 1;
  if (count < MAX_FAILED_STOPS) writeFileSync(counter, String(count));
  else rmSync(counter, { force: true });
  return count;
}

let problem;
let giveUp = false;
try {
  const { session_id: session } = JSON.parse(readFileSync(0, 'utf8'));
  const counter = join(here, `failed-stops-${String(session).replace(/\W/g, '')}`);
  try {
    problem = findProblem();
  } catch (error) {
    problem = `The checks could not run: ${error.message}`;
  }
  if (problem) giveUp = countFailedStop(counter) >= MAX_FAILED_STOPS;
  else rmSync(counter, { force: true });
} catch (error) {
  problem = `The hook failed: ${error.message}`;
  giveUp = true;
}

let reply = { systemMessage: 'Frozen checks passed.' };
if (problem) reply = { decision: 'block', reason: problem };
if (giveUp) reply = { continue: false, stopReason: `NOT VERIFIED. ${problem}` };
console.log(JSON.stringify(reply));
```

The hook answers each attempt to stop:

| What it finds | What happens |
| --- | --- |
| Every check passes | Claude stops and you see "Frozen checks passed." |
| A frozen file changed or is missing | Claude goes back to work and is told which file. No check runs. |
| The visible check fails | Claude goes back to work with the end of the test output |
| The held-out check fails | Claude goes back to work with "A hidden check failed." The output goes to `held-out.log`, for you. |
| A check cannot start or runs too long | Claude goes back to work with the reason |
| The fifth failed stop in a row | The turn ends with "NOT VERIFIED". The goal [stays set](https://code.claude.com/docs/en/goal#other-errors-retry-or-pause-the-goal); send a message to continue. |

Three details matter if you change the script:

- **Block with JSON, not with exit code 2.** For `Stop` hooks, Claude Code
  [ignores exit code 2](https://code.claude.com/docs/en/hooks#exit-code-output) when stdout is
  empty and the error text contains "No such file", which is what a broken check often prints.
- **Keep the counter.** Claude Code's own
  [limit of eight blocks in a row](https://code.claude.com/docs/en/hooks#stop-input) starts again
  each time Claude calls a tool.
- **Keep both check timeouts together below the hook's `timeout`.** A `Stop` hook that times out
  [lets Claude stop](https://code.claude.com/docs/en/hooks#timeouts). After a check times out, look
  for test processes that are still running.

Register the hook in the project's `.claude/settings.local.json`. If the file exists, merge the
keys. Don't commit it.

`.claude/settings.local.json`:

```json
{
  "permissions": {
    "deny": ["Read(~/goal-checks/**)", "Edit(~/goal-checks/**)"]
  },
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$HOME/goal-checks/duration/stop.mjs\"",
            "timeout": 300,
            "statusMessage": "Running the frozen checks"
          }
        ]
      }
    ]
  }
}
```

The deny rules keep Claude's file tools out of the folder. The hook now runs whenever Claude
finishes a turn in this project, in every session, with or without a goal.

## 5. Run it

First run the hook yourself, from the project folder:

```bash
echo '{"session_id":"manual"}' | CLAUDE_PROJECT_DIR="$PWD" node ~/goal-checks/duration/stop.mjs
```

It must print `"decision":"block"` with the failing test. Then start a new Claude Code session in
the project folder, check that `/hooks` lists the hook under `Stop`, and set the goal:

```text
/goal parseDuration in src/duration.mjs accepts hours, minutes or both ("2h", "45m", "1h30m") and returns seconds. Show it by running node --test test/duration.test.mjs. Do not change files under test/. Or stop after 10 turns.
```

State everything the held-out check tests, and give the goal its own limit.

When Claude stops, run the hook command above once more. The work is verified only if it prints
"Frozen checks passed.", whatever the goal reports. The same message in the session is a
convenience: without it, the hook may not have run or finished. Then read the diff, and remove the
settings.

## Use another test runner

The commands run from the project folder, without a shell. Before you start, run both by hand and see
each one fail on a test. With `unittest` this matters most: before Python 3.12 it reports success when
it finds no tests.

| Runner | `VISIBLE` | `HELD_OUT` |
| --- | --- | --- |
| Vitest | `['npx', 'vitest', 'run', 'test/duration.test.ts']` | `['npx', 'vitest', 'run', '--dir', join(here, 'held-out')]` |
| pytest | `['python3', '-m', 'pytest', 'tests/test_duration.py']` | `['python3', '-m', 'pytest', join(here, 'test_held_out.py')]` |
| `unittest` | `['python3', '-m', 'unittest', 'tests.test_duration']` | `['python3', '-m', 'unittest', 'discover', '-s', here, '-p', 'held_out_test.py']` |

For Vitest, put the held-out test alone in a `held-out` folder and import project files from the
root, as in `/src/duration`. For pytest, keep `python3 -m`: it puts the project folder on the
import path.

## What this does not protect against

This setup stops shortcuts, not deliberate tampering.

- **The folder is only out of the way.** Deny rules cover Claude's file tools and
  [some shell commands](https://code.claude.com/docs/en/permissions#read-and-edit). A script that
  Claude runs can still read the held-out check or change the hook. The hook compares file
  contents instead of watching edits because any shell command can write a file.
- **The code under test can cheat.** It runs in the same process as the test. With `node --test`,
  a module that calls `process.exit(0)` as it loads makes the file pass.
- **A hook that cannot start does not block.** If Node.js or the script is missing, Claude stops as
  usual.
- **The hook runs with your permissions.** It runs the session's code
  [outside the Bash sandbox](https://code.claude.com/docs/en/sandboxing#tools-and-programs-that-run-outside-the-sandbox).

Two additions make it stronger:

- **[Bash sandboxing](https://code.claude.com/docs/en/sandboxing)** stops sandboxed commands from
  writing outside the project. To hide the held-out check from them too, add the folder to
  [`sandbox.filesystem.denyRead`](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-denyread)
  and [turn off unsandboxed retries](https://code.claude.com/docs/en/sandbox-setup#turn-off-the-retry-with-strict-sandbox-mode).
  Claude Code's documentation says that this is not a security boundary.
- **A separate run on a copy**, such as a CI job or a container with the tests mounted read-only,
  puts the checks where the session cannot reach them. Use one when a wrong pass would be costly.
