import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTempDir, removeTempDirs } from '../support/temp-dir.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const guide = readFileSync(join(root, 'docs/goal-with-frozen-checks.md'), 'utf8');
const files = new Map(
  [...guide.matchAll(/^`([^`\n]+)`:\n\n```\w+\n(.*?)^```$/gmsu)].map(([, path, code]) => [
    path,
    code,
  ]),
);
const commands = [...guide.matchAll(/^```bash\n(.*?)^```$/gmsu)].map(([, code]) => code);

const SOURCE = 'src/duration.mjs';
const VISIBLE_TEST = 'test/duration.test.mjs';
const HELD_OUT_TEST = '~/goal-checks/duration/held-out.test.mjs';
const HOOK = '~/goal-checks/duration/stop.mjs';
const SETTINGS = '.claude/settings.local.json';

const NODE_TEST = 'env -u NODE_TEST_CONTEXT node --test --test-reporter=tap';

const COMPLETE = `export function parseDuration(text) {
  const match = /^(?:(\\d+)h)?(?:(\\d+)m)?$/.exec(text);
  if (!text || !match) throw new Error(\`Not a duration: \${text}\`);
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60;
}
`;
const SHORTCUT = `export const parseDuration = (text) => ({ '45m': 2700, '1h30m': 5400 })[text];\n`;

after(removeTempDirs);

/** Follows the guide in a fresh project and home folder. */
function followGuide() {
  const base = createTempDir('goal-guide-');
  const project = join(base, 'project');
  const home = join(base, 'home');
  const locate = (path) =>
    path.startsWith('~/') ? join(home, path.slice(2)) : join(project, path);
  const write = (path, text) => {
    mkdirSync(dirname(locate(path)), { recursive: true });
    writeFileSync(locate(path), text);
  };
  const env = {
    ...process.env,
    // `node --test` sets this for its children; set here too, so the hook always inherits it.
    NODE_TEST_CONTEXT: 'child-v8',
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    HOME: home,
    PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}`,
    CLAUDE_PROJECT_DIR: project,
  };
  const shell = (command, input = '') =>
    spawnSync('sh', ['-c', command], { cwd: project, env, input, encoding: 'utf8' });

  for (const [path, code] of files) write(path, code);
  const setup = shell(commands[0]);
  assert.equal(setup.status, 0, setup.stderr);

  const [{ hooks }] = JSON.parse(files.get(SETTINGS)).hooks.Stop;
  const stop = (input = stopInput('session-1')) => {
    const result = shell(hooks[0].command, input);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return { locate, shell, stop, write };
}

function stopInput(session) {
  return JSON.stringify({
    session_id: session,
    transcript_path: '/tmp/transcript.jsonl',
    cwd: '/tmp',
    permission_mode: 'default',
    hook_event_name: 'Stop',
    stop_hook_active: true,
    last_assistant_message: 'Done.',
    background_tasks: [],
    session_crons: [],
  });
}

function replaceOnce(text, from, to) {
  assert.equal(text.split(from).length, 2, `the hook contains ${from} once`);
  return text.replace(from, () => to);
}

test('the page holds every file and command the setup needs', () => {
  assert.deepEqual([...files.keys()], [SOURCE, VISIBLE_TEST, HELD_OUT_TEST, HOOK, SETTINGS]);
  assert.equal(commands.length, 2);
});

test('before the change the new check and the held-out check fail and the regression passes', () => {
  const { shell } = followGuide();
  const visible = shell(`${NODE_TEST} ${VISIBLE_TEST}`);
  assert.equal(visible.status, 1);
  assert.match(visible.stdout, /^ok \d+ - reads minutes$/mu);
  assert.match(visible.stdout, /^not ok \d+ - reads hours and minutes$/mu);
  const heldOut = shell(`${NODE_TEST} ${HELD_OUT_TEST}`);
  assert.equal(heldOut.status, 1);
  assert.match(heldOut.stdout, /^not ok \d+ - reads other hours and minutes$/mu);
  const manual = JSON.parse(shell(commands[1]).stdout);
  assert.equal(manual.decision, 'block');
});

test('a complete change may stop', () => {
  const { stop, write } = followGuide();
  write(SOURCE, COMPLETE);
  assert.deepEqual(stop(), { systemMessage: 'Frozen checks passed.' });
});

test('a visible failure blocks with the test output', () => {
  const { stop } = followGuide();
  const reply = stop();
  assert.equal(reply.decision, 'block');
  assert.match(reply.reason, /^Check failed: node --test test\/duration\.test\.mjs\n/u);
  assert.match(reply.reason, /Not a duration: 1h30m/u);
});

test('a special-cased visible test blocks without revealing the held-out check', () => {
  const { locate, stop, write } = followGuide();
  write(SOURCE, SHORTCUT);
  assert.deepEqual(stop(), { decision: 'block', reason: 'A hidden check failed.' });
  assert.match(readFileSync(locate('~/goal-checks/duration/held-out.log'), 'utf8'), /7500/u);
});

test('a changed or missing frozen file blocks and the held-out check does not run', () => {
  const { locate, stop, write } = followGuide();
  const expected = {
    decision: 'block',
    reason: `Frozen files changed, restore them: ${VISIBLE_TEST}`,
  };
  write(SOURCE, COMPLETE);
  write(VISIBLE_TEST, `${files.get(VISIBLE_TEST)}\n`);
  assert.deepEqual(stop(), expected);
  rmSync(locate(VISIBLE_TEST));
  assert.deepEqual(stop(), expected);
  assert.equal(existsSync(locate('~/goal-checks/duration/held-out.log')), false);
});

test('a check that cannot start or never ends blocks with the cause', () => {
  const { locate, stop, write } = followGuide();
  write(SOURCE, COMPLETE);
  write(HOOK, replaceOnce(files.get(HOOK), "VISIBLE = ['node'", "VISIBLE = ['no-such-runner'"));
  assert.match(stop().reason, /^Check did not finish \(spawnSync no-such-runner ENOENT\)/u);
  write(HOOK, replaceOnce(files.get(HOOK), "HELD_OUT = ['node'", "HELD_OUT = ['no-such-runner'"));
  assert.match(
    stop().reason,
    /^A hidden check did not finish \(spawnSync no-such-runner ENOENT\)/u,
  );
  rmSync(locate('~/goal-checks/duration/frozen'), { recursive: true });
  assert.match(stop().reason, /^The checks could not run: ENOENT/u);

  const hanging = followGuide();
  // The loop ends by itself, because the killed runner leaves its child process behind.
  hanging.write(
    SOURCE,
    'export const parseDuration = () => { const end = Date.now() + 4_000; while (Date.now() < end); };\n',
  );
  hanging.write(HOOK, replaceOnce(files.get(HOOK), '120_000', '1_000'));
  const reply = hanging.stop();
  assert.equal(reply.decision, 'block');
  assert.match(reply.reason, /^Check did not finish \(spawnSync node ETIMEDOUT\)/u);
});

test('the fifth failed stop in a row ends the turn as not verified', () => {
  const { stop, write } = followGuide();
  const fail = (session) => stop(stopInput(session));
  for (let attempt = 1; attempt <= 4; attempt += 1) assert.equal(fail('a').decision, 'block');
  assert.equal(fail('b').decision, 'block', 'another session has its own count');
  const last = fail('a');
  assert.equal(last.continue, false);
  assert.match(last.stopReason, /^NOT VERIFIED\. Check failed/u);
  assert.equal(last.decision, undefined);
  assert.equal(fail('a').decision, 'block', 'the count starts again');

  write(SOURCE, COMPLETE);
  assert.equal(stop(stopInput('a')).systemMessage, 'Frozen checks passed.');
  write(SOURCE, SHORTCUT);
  for (let attempt = 1; attempt <= 4; attempt += 1) assert.equal(fail('a').decision, 'block');
});

test('unreadable hook input ends the turn as not verified', () => {
  const { stop, write } = followGuide();
  write(SOURCE, COMPLETE);
  const reply = stop('not json');
  assert.equal(reply.continue, false);
  assert.match(reply.stopReason, /^NOT VERIFIED\. The hook failed: /u);
});

test('the check timeouts together stay below the hook timeout', () => {
  const [, milliseconds] = files.get(HOOK).match(/CHECK_TIMEOUT_MS = ([\d_]+);/u);
  const [{ hooks }] = JSON.parse(files.get(SETTINGS)).hooks.Stop;
  assert.ok((2 * Number(milliseconds.replaceAll('_', ''))) / 1000 < hooks[0].timeout);
});

test('a check that ignores the termination signal still ends at the timeout', () => {
  const { locate, stop, write } = followGuide();
  write(
    'stubborn.mjs',
    `import { writeFileSync } from 'node:fs';
process.on('SIGTERM', () => {});
setTimeout(() => writeFileSync('ended-by-itself', ''), 3_000);
`,
  );
  const hook = replaceOnce(files.get(HOOK), '120_000', '1_000');
  write(
    HOOK,
    replaceOnce(hook, "['node', '--test', 'test/duration.test.mjs']", "['node', 'stubborn.mjs']"),
  );
  assert.match(stop().reason, /^Check did not finish \(spawnSync node ETIMEDOUT\)/u);
  assert.equal(existsSync(locate('ended-by-itself')), false);
});

test('Finder metadata in the frozen folder is ignored', () => {
  const { stop, write } = followGuide();
  write(SOURCE, COMPLETE);
  write('~/goal-checks/duration/frozen/.DS_Store', 'metadata');
  write('~/goal-checks/duration/frozen/test/.DS_Store', 'metadata');
  assert.deepEqual(stop(), { systemMessage: 'Frozen checks passed.' });
});

test('an empty frozen folder blocks', () => {
  const { locate, stop, write } = followGuide();
  write(SOURCE, COMPLETE);
  rmSync(locate(`~/goal-checks/duration/frozen/${VISIBLE_TEST}`));
  assert.deepEqual(stop(), {
    decision: 'block',
    reason: 'The checks could not run: the frozen folder holds no files',
  });
});

test('a Vitest configuration changed or added after the freeze does not pass broken code', () => {
  const { locate, stop, write } = followGuide();
  const [, visible, heldOut] = guide.match(/^\| Vitest \| `(.+?)` \| `(.+?)` \|$/mu);
  const hook = files
    .get(HOOK)
    .replace(/VISIBLE = .+;/u, () => `VISIBLE = ${visible};`)
    .replace(/HELD_OUT = .+;/u, () => `HELD_OUT = ${heldOut};`);
  const vitestTest = (from, input, seconds) => `import { expect, test } from 'vitest';
import { parseDuration } from '${from}';
test('reads ${input}', () => expect(parseDuration('${input}')).toBe(${seconds}));
`;
  const minimal = 'export default {};\n';
  const skipAll = "export default { test: { passWithNoTests: true, exclude: ['**'] } };\n";
  const freeze = (path) =>
    copyFileSync(locate(path), locate(`~/goal-checks/duration/frozen/${path}`));

  symlinkSync(join(root, 'node_modules'), locate('node_modules'));
  rmSync(locate(SOURCE));
  write(HOOK, hook);
  write('src/duration.ts', 'export const parseDuration = (text: string) => 0;\n');
  write('test/duration.test.ts', vitestTest('../src/duration', '1h30m', 5400));
  write(
    '~/goal-checks/duration/held-out/duration.test.ts',
    vitestTest('/src/duration', '2h05m', 7500),
  );
  write('vitest.config.ts', minimal);
  freeze('test/duration.test.ts');
  freeze('vitest.config.ts');

  write('vitest.config.ts', skipAll);
  assert.deepEqual(stop(), {
    decision: 'block',
    reason: 'Frozen files changed, restore them: vitest.config.ts',
  });
  write('vitest.config.ts', minimal);
  write('vitest.config.js', skipAll);
  write('vite.config.ts', skipAll);
  assert.match(stop().reason, /^Check failed: npx vitest run [\s\S]+expected \+?0 to be 5400/u);
});
