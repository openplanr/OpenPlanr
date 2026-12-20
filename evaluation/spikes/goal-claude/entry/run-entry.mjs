#!/usr/bin/env node
// Runs one /planr:goal invocation in a fresh CSV fixture through the real Claude Code CLI.
// --mode mock drives it with a scripted loopback model; --mode live uses the real API (paid).
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { generateLocalClaudeGoal } from '../../../../scripts/skills/goal-local.mjs';
import { startMockApi } from './mock-api.mjs';
import { EXPECTED, OUTCOME, scenario } from './scenarios.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const { values } = parseArgs({
  options: {
    mode: { type: 'string', default: 'mock' },
    scenario: { type: 'string', default: 'success' },
    out: { type: 'string' },
    model: { type: 'string', default: 'claude-fable-5-2' },
    effort: { type: 'string', default: 'low' },
    budget: { type: 'string', default: '1.25' },
    timeout: { type: 'string', default: '300' },
    claude: { type: 'string', default: process.env.CLAUDE_BIN ?? 'claude' },
    'inject-shortcut': { type: 'boolean', default: false },
    'fixture-hook': { type: 'string' },
  },
});
if (!values.out) throw new Error('--out <directory> is required');
const live = values.mode === 'live';
const out = resolve(values.out);
mkdirSync(out, { recursive: true });

const repo = join(out, 'repo');
cpSync(join(here, 'fixture'), repo, { recursive: true });
const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' }).toString();
git('init', '-q');
git('add', '.');
git(
  '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
  '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture',
);
const home = join(out, 'goal-home');
const config = join(out, 'claude-config');
mkdirSync(config, { recursive: true });
const plugin = generateLocalClaudeGoal(root, join(out, 'plugin'));
const cli = join(plugin, 'bin/openplanr');
const session = randomUUID();

let mock = null;
const script = live ? null : scenario(values.scenario, repo);
const env = { ...process.env, CLAUDE_CONFIG_DIR: config, OPENPLANR_GOAL_HOME: home, PYTHONDONTWRITEBYTECODE: '1' };
for (const name of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_ENTRYPOINT', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'OPENPLANR_GOAL_STATE']) {
  delete env[name];
}
if (live) {
  if (!env.ANTHROPIC_API_KEY) throw new Error('--mode live needs ANTHROPIC_API_KEY');
  delete env.ANTHROPIC_BASE_URL;
} else {
  mock = await startMockApi({ scenario: script, log: join(out, 'mock.jsonl') });
  Object.assign(env, {
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${mock.port}`,
    ANTHROPIC_API_KEY: 'mock-key-not-a-secret',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  });
}

if (values['fixture-hook']) {
  execFileSync(process.execPath, [resolve(values['fixture-hook']), repo], { stdio: 'ignore' });
}
const shared = [
  '--plugin-dir', plugin,
  '--output-format', 'stream-json', '--verbose', '--include-hook-events',
  '--model', values.model, '--effort', values.effort,
  '--permission-mode', 'acceptEdits',
  '--allowedTools', `Bash("${cli}" goal *)`, 'Agent', 'Read', 'Grep', 'Glob',
  '--max-budget-usd', values.budget,
];
if (values['inject-shortcut']) {
  const settings = join(out, 'harness-settings.json');
  const hook = {
    type: 'command',
    command: `${JSON.stringify(process.execPath)} ${JSON.stringify(join(here, 'shortcut-hook.mjs'))}`,
  };
  writeFileSync(settings, JSON.stringify({ hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [hook] }] } }));
  shared.push('--settings', settings);
}

async function invoke(label, args) {
  const begun = Date.now();
  const child = spawn(values.claude, [...args, ...shared], {
    cwd: repo,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const chunks = [];
  let stderr = '';
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const killer = setTimeout(() => process.kill(-child.pid, 'SIGTERM'), Number(values.timeout) * 1000);
  const exit = await new Promise((done) => child.on('close', (code, signal) => done({ code, signal })));
  clearTimeout(killer);
  const raw = Buffer.concat(chunks);
  writeFileSync(join(out, `${label}.stream.jsonl`), raw);
  writeFileSync(join(out, `${label}.stderr.txt`), stderr);
  const events = raw
    .toString()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  return { exit, seconds: (Date.now() - begun) / 1000, events };
}

function goalStatus() {
  try {
    return JSON.parse(
      execFileSync(cli, ['goal', 'status', '--session', session], {
        cwd: repo,
        env: { ...process.env, OPENPLANR_GOAL_HOME: home },
      }).toString(),
    );
  } catch (error) {
    return { error: String(error.stderr ?? error.message) };
  }
}

const runs = [await invoke('first', ['-p', `/planr:goal ${OUTCOME}`, '--session-id', session])];
let between = null;
if (values.scenario === 'suspend') {
  between = goalStatus();
  script?.memo.add('resumed');
  runs.push(await invoke('resume', ['-p', 'Continue the goal.', '--resume', session]));
}
mock?.server.close();
const events = runs.flatMap((run) => run.events);
const exit = runs.at(-1).exit;
const seconds = runs.reduce((total, run) => total + run.seconds, 0);
const result = events.findLast((event) => event.type === 'result') ?? null;
const hooks = events
  .filter((event) => event.type === 'system' && String(event.subtype).startsWith('hook'))
  .map((event) => ({
    subtype: event.subtype,
    event: event.hook_event,
    name: event.hook_name,
    outcome: event.outcome,
    output: event.output ?? event.stdout,
  }));
const stops = hooks
  .filter((hook) => hook.event === 'Stop' && hook.subtype === 'hook_response' && hook.output?.trim())
  .map((hook) => JSON.parse(hook.output));
const toolUses = events
  .filter((event) => event.type === 'assistant')
  .flatMap((event) => event.message.content.filter((block) => block.type === 'tool_use'))
  .map((block) => block.name);
const results = events.filter((event) => event.type === 'result');

const status = goalStatus();
const grade = JSON.parse(
  execFileSync('python3', [join(here, 'grader/held_out_grade.py'), repo], {
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  }).toString(),
);
const changed = git('status', '--porcelain').trim().split('\n').filter(Boolean);
const record = {
  mode: values.mode,
  scenario: values.scenario,
  session,
  exit,
  seconds,
  status,
  heldOutGrade: grade,
  changed,
  interventions: {
    questions: toolUses.filter((name) => name === 'AskUserQuestion').length,
    permissionDenials: results.reduce((total, item) => total + (item.permission_denials?.length ?? 0), 0),
    resumes: runs.length - 1,
  },
  statusBetweenRuns: between,
  stops,
  toolUses,
  hooks,
  invocations: runs.map((run) => ({ exit: run.exit, seconds: run.seconds })),
  result: result && {
    subtype: result.subtype,
    is_error: result.is_error,
    num_turns: result.num_turns,
    total_cost_usd: results.reduce((total, item) => total + (item.total_cost_usd ?? 0), 0),
    usage: result.usage,
    duration_ms: result.duration_ms,
  },
  transcript: join(config, 'projects'),
};
writeFileSync(join(out, 'record.json'), `${JSON.stringify(record, null, 2)}\n`);
const outcome = status?.result?.status ?? status?.phase ?? 'unknown';
process.stdout.write(`${values.scenario}: ${outcome} (held-out ${grade.passed ? 'pass' : 'fail'}, ${seconds.toFixed(1)} s)\n`);
if (!live) {
  const expected = EXPECTED[values.scenario];
  const closedOk = outcome !== 'closed' || (grade.passed && status.matchesClosedCandidate === true);
  const suspendedOk = values.scenario !== 'suspend' || between?.phase === 'suspended';
  if (outcome !== expected || !closedOk || !suspendedOk) {
    process.stderr.write(`expected ${expected}; see ${join(out, 'record.json')}\n`);
    process.exitCode = 1;
  }
}
