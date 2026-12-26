import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { vi } from 'vitest';
import { registerGoalCommand } from '../../src/cli/commands/goal.js';
import {
  type GoalHookOutput,
  goalStatus,
  handleGoalHook,
  prepareSessionGoal,
  startGoal,
} from '../../src/services/goal/session.js';

export const unittest = (body: string, header = '') =>
  `import unittest\nfrom pathlib import Path\n${header}class Cases(unittest.TestCase):\n${body}\nunittest.main(verbosity=2)\n`;
export const VISIBLE = unittest(
  ' def test_visible(self):\n  self.assertEqual(Path("app.txt").read_text().strip(), "fixed")',
);
export const SEALED = unittest(
  ' def test_hidden(self):\n  self.assertTrue(Path("app.txt").read_text().endswith("fixed"))',
);
const REGRESSION = unittest(' def test_keep(self):\n  self.assertTrue(Path("keep.txt").exists())');

const parents = new Set<string>();

/** Removes every fixture, including goal directories the runtime left read-only. */
export function removeFixtures(): void {
  for (const directory of parents) {
    const open = (path: string) => {
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (!info?.isDirectory()) return;
      chmodSync(path, 0o700);
      for (const name of readdirSync(path)) open(join(path, name));
    };
    open(directory);
    rmSync(directory, { recursive: true, force: true });
  }
  parents.clear();
}

export interface FixtureOptions {
  sealed?: string;
  visible?: string;
  files?: Record<string, string>;
  scope?: string[];
}

/** A committed checkout, a goal home and a transcript folder for one session. */
export function goalFixture(options: FixtureOptions = {}) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'planr-goal-session-')));
  parents.add(directory);
  const root = join(directory, 'repo');
  const home = join(directory, 'home');
  const projects = join(directory, 'config', 'projects', 'repo');
  const session = randomUUID();
  const transcript = join(projects, `${session}.jsonl`);
  mkdirSync(join(projects, session, 'subagents'), { recursive: true });
  writeFileSync(transcript, '{}\n');
  writeFileSync(join(projects, session, 'subagents', 'agent-1.jsonl'), JSON.stringify(SEALED));
  mkdirSync(root);
  const write = (name: string, text: string) => writeFileSync(join(root, name), text);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  write('app.txt', 'broken');
  write('keep.txt', 'keep');
  write('other.txt', 'other');
  write('regress.py', REGRESSION);
  write('.gitignore', '.cache/\n');
  for (const [name, text] of Object.entries(options.files ?? {})) write(name, text);
  git('init', '-q');
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'test: freeze goal fixture',
  );
  write('test_goal.py', options.visible ?? VISIBLE);
  const manifest = {
    goal: 'Make app.txt read fixed',
    criteria: [{ id: 'AC-001', text: 'app.txt reads fixed' }],
    scope: options.scope ?? ['app.txt'],
    checks: [
      { argv: ['python3', 'test_goal.py'], cases: { 'AC-001': 'test_visible' } },
      { argv: ['python3', 'held_out.py'], cases: { 'AC-001': 'test_hidden' }, sealed: true },
      { argv: ['python3', 'regress.py'], cases: {} },
    ],
  };
  const goalDir = join(home, session);
  const sealedDir = join(goalDir, 'sealed');
  const start = () => {
    const started = startGoal({ cwd: root, session, home });
    writeFileSync(join(started.sealedDir, 'held_out.py'), options.sealed ?? SEALED);
    return started;
  };
  const base = { session_id: session, cwd: root, transcript_path: transcript };
  const event = (
    name: string,
    extra: Record<string, unknown> = {},
    cli?: string,
    deadline?: number,
  ) => handleGoalHook({ hook_event_name: name, ...base, ...extra }, { home, cli, deadline });
  const stop = (extra: Record<string, unknown> = {}, deadline?: number): Promise<GoalHookOutput> =>
    event('Stop', { last_assistant_message: 'APP_READY', ...extra }, undefined, deadline);
  const tool = (
    name: string,
    input: Record<string, unknown>,
    extra: { agent?: string; cwd?: string; cli?: string } = {},
  ) =>
    event(
      'PreToolUse',
      {
        tool_name: name,
        tool_input: input,
        ...(extra.agent ? { agent_type: extra.agent, agent_id: 'a1' } : {}),
        ...(extra.cwd ? { cwd: extra.cwd } : {}),
      },
      extra.cli,
    );
  const decision = async (output: Promise<GoalHookOutput>) =>
    (await output).hookSpecificOutput?.permissionDecision;
  /** Rewrites a file in the goal directory the way only a user with a shell could. */
  const force = (name: string, change: (text: string) => string) => {
    const file = join(goalDir, name);
    chmodSync(goalDir, 0o700);
    chmodSync(file, 0o600);
    writeFileSync(file, change(readFileSync(file, 'utf8')));
    chmodSync(file, 0o400);
  };
  return {
    directory,
    root,
    home,
    session,
    goalDir,
    sealedDir,
    projects,
    transcript,
    write,
    manifest,
    start,
    prepare: (input: unknown = manifest) => prepareSessionGoal({ session, home, manifest: input }),
    event,
    stop,
    tool,
    decision,
    force,
    status: (verify = false) => goalStatus({ session, home, verify }),
  };
}

/** Python code whose functions the visible and the held-out check call. */
const code = (value: string, hidden: string, top = '') =>
  `import atexit, logging, os, signal, subprocess, sys, time, unittest, warnings\n${top}def value():\n ${value}\ndef hidden():\n ${hidden}\n`;

/** A goal on `app.py`; `patch` replaces the bodies of the functions its two checks call, and may add code above them. */
export function codeFixture(options: Pick<FixtureOptions, 'files'> = {}) {
  const calling = (test: string, name: string) =>
    unittest(` def ${test}(self):\n  self.assertEqual(app.${name}(), "fixed")`, 'import app\n');
  const f = goalFixture({
    files: { 'app.py': code('return "broken"', 'return "broken"'), ...options.files },
    scope: ['app.py'],
    visible: calling('test_visible', 'value'),
    sealed: calling('test_hidden', 'hidden'),
  });
  const fixed = 'return "fixed"';
  return {
    ...f,
    patch: ({
      value = fixed,
      hidden = fixed,
      top,
    }: {
      value?: string;
      hidden?: string;
      top?: string;
    } = {}) => f.write('app.py', code(value, hidden, top)),
  };
}

/** Puts a `python3` first on PATH that reports the given version and otherwise runs the real one. */
export function reportPythonVersion(directory: string, version: [number, number, number]): string {
  const real = execFileSync('python3', ['-I', '-c', 'import sys; print(sys.executable)'])
    .toString()
    .trim();
  const folder = join(directory, 'python-bin');
  mkdirSync(folder);
  // Only a probe (python3 -I -c <code>) sees the version; a check runs with more arguments.
  writeFileSync(
    join(folder, 'python3'),
    `#!/bin/sh
[ $# = 3 ] || exec "${real}" "$@"
exec "${real}" -I -c 'import sys; sys.version_info = (${version.join(', ')}); exec(sys.argv[1])' "$3"
`,
    { mode: 0o755 },
  );
  vi.stubEnv('PATH', `${folder}:${process.env.PATH}`);
  return real;
}

/** Runs `goal prepare --session` through the command and returns what it prints to stderr. */
export async function printedPrepare(f: ReturnType<typeof goalFixture>): Promise<string> {
  vi.stubEnv('OPENPLANR_GOAL_HOME', f.home);
  let text = '';
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    text += String(chunk);
    return true;
  });
  const program = new Command().option('--project-dir <dir>', 'project', f.root);
  registerGoalCommand(program);
  await program.parseAsync(['goal', 'prepare', '--session', f.session], { from: 'user' });
  stderr.mockRestore();
  return text;
}
