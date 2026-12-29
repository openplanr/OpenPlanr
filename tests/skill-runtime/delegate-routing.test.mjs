import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { matchSkillRequest } from '../../packages/skill-runtime/src/matching/index.mjs';

const root = resolve(import.meta.dirname, '..', '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const registry = JSON.parse(read('skills/registry.json'));

const VENDOR_CONFIG =
  /CODEX_HOME|CLAUDE_CONFIG_DIR|auth status|login status|agent status|keychain|config\.toml|settings\.json|cli-config\.json|\.claude\/|\.codex\/|\.cursor\//u;

const route = (input) => matchSkillRequest({ registry, input })?.skillId;

test('only an explicit second-agent implementation request selects planr-delegate', () => {
  for (const request of [
    'Delegate implementation to another coding agent',
    'Ask a second coding agent to implement while I orchestrate',
    'Use planr-delegate for this task',
    'Have Codex implement this task',
    'Use Codex to implement this',
    'Have Claude Code implement the requested change',
    'Ask another coding agent to implement this task',
    'Ask another coding agent to implement the task and review the diff',
    'Please use Codex to implement the fix, then review the resulting patch',
  ]) {
    assert.equal(route(request), 'planr-delegate', request);
  }
  for (const request of [
    'Ship this change',
    'Build the requested local code change from this task',
    'Implement this task in the active agent',
    'This API delegates authentication to Clerk; fix its redirect bug',
    'Use a native backend role to implement this task',
    'Ask another agent to review this code',
    'Review this code using Codex',
    'Implement this plan with parallel coding agents',
    'Use native parallel agents to implement this task',
    'Fix the delegate runner in the active agent',
  ]) {
    assert.notEqual(route(request), 'planr-delegate', request);
  }
  assert.equal(route('Ship this change'), 'planr-ship');
  assert.equal(route('Implement this plan with parallel coding agents'), 'planr-ship');
  assert.equal(route('Use native parallel agents to implement this task'), 'planr-ship');
  assert.equal(route('Fix the delegate runner in the active agent'), 'planr-ship');
  assert.equal(route('Build the requested local code change from this task'), 'planr-ship');
});

test('Claude and Codex installed routers and Ship expose only the opt-in handoff', () => {
  const sourceRouter = read('skills/planr-openplanr/SKILL.md');
  const sourceShip = read('skills/planr-ship/SKILL.md');
  assert.match(sourceRouter, /Ask another coding agent to implement[^\n]*`planr-delegate`/u);
  assert.match(sourceRouter, /Plain implementation stays with\s+host-native `planr-ship`/u);
  assert.match(
    sourceShip,
    /If the user explicitly asks another coding agent to implement,[\s\S]*hand off to `planr-delegate`/u,
  );
  assert.match(sourceShip, /plain Ship never launches its helper/u);
  for (const host of ['claude', 'openai']) {
    const base = `dist/plugins/${host}/openplanr/skills`;
    const router = read(`${base}/openplanr/SKILL.md`);
    const ship = read(`${base}/ship/SKILL.md`);
    assert.match(router, /Ask another coding agent to implement[^\n]*`planr-delegate`/u);
    assert.match(ship, /plain Ship never launches its helper/u);
    assert.doesNotMatch(
      read(`${base}/artifact/references/company-review.md`),
      /environment-token/u,
    );
    assert.doesNotMatch(read(`${base}/browser-qa/SKILL.md`), /credentials cannot be\s+inferred/u);
  }
});

test('the Codex delegate probes, asks for a destination and keeps the recorded route', () => {
  const base = 'dist/plugins/openai/openplanr/skills';
  const delegate = read(`${base}/delegate/SKILL.md`);
  assert.match(delegate, /git worktree add -b planr-delegate\/<slug>/u);
  assert.match(delegate, /required ignored planning files by path/u);
  assert.match(delegate, /"Do not commit\."/u);
  assert.match(delegate, /Every changed path must be in scope\. Run the gates\s+yourself/u);
  assert.match(delegate, /`result\.selected\.identity`/u);
  assert.match(delegate, /saved profile runs only through/u);
  assert.match(
    delegate,
    /Without `openplanr`, a local run cannot\s+be confirmed: stop and ask the user to install it\./u,
  );
  assert.match(delegate, /\| Not local \|[^\n]*`openplanr` is not on `PATH`/u);
  assert.match(delegate, /openplanr delegate probe --input - --json/u);
  const references = readdirSync(resolve(root, base, 'delegate/references'));
  for (const path of ['SKILL.md', ...references.map((name) => `references/${name}`)])
    assert.doesNotMatch(read(`${base}/delegate/${path}`), VENDOR_CONFIG);
  assert.match(
    read(`${base}/delegate/references/native-commands.md`),
    /ask the user before adding either flag/u,
  );
  assert.match(delegate, /openplanr delegate probe --json/u);
  assert.match(delegate, /Which runtime or profile should handle this task\?/u);
  assert.match(delegate, /Another runtime[\s\S]*`result\.host\.engines`/u);
  assert.match(delegate, /Another profile on this runtime[\s\S]*`result\.profiles`/u);
  assert.match(delegate, /exact selected profile name to both probe and prepare/u);
  assert.match(delegate, /local-model ones included/u);
  assert.match(delegate, /`result\.profiles`/u);
  assert.match(delegate, /`kind`/u);
  assert.match(delegate, /`selectedModel`/u);
  assert.match(delegate, /`destination\.class`/u);
  assert.match(delegate, /never fall back to a cloud model/u);
  const cli = read(`${base}/delegate/references/openplanr-cli.md`);
  assert.match(cli, /context inventory once before `dispatch`/u);
  assert.doesNotMatch(cli, /npx -y|npx openplanr/u);
});

const flat = (text) => text.replace(/\s+/gu, ' ');
const claudeDelegate = () => {
  const text = read('dist/plugins/claude/openplanr/skills/delegate/SKILL.md');
  const [before, other] = text.split('\n## Codex or Cursor\n');
  const [choice, helper] = before.split('\n## Claude helper\n');
  return { choice: flat(choice), helper: flat(helper), other: flat(other) };
};
const includesAll = (text, sentences) => {
  for (const sentence of sentences) assert.ok(text.includes(sentence), sentence);
};

test('the Claude delegate offers three agents and takes only a clear yes', () => {
  const { choice, helper, other } = claudeDelegate();
  includesAll(choice, [
    'If the user named an agent, do not ask.',
    'Which agent should do this: a Claude helper in this session, Codex or Cursor?',
    'Offer Codex only if `codex --version` works and Cursor only if `agent --version` works, and never install them yourself.',
    'On every route, only a clear yes to the approval question below counts.',
    "If the answer is unclear, or the user says that their own or the project's setting is stricter, start nothing: say that this route needs write access in the worktree and ask again.",
    'The question shows every sentence in quotation marks after "these sentences:" in step 1 of its section, and for Codex or Cursor also after "For Codex, add:" or "For Cursor, add:", only for the chosen agent.',
    'Copy each one word for word and in full, also in a long question: do not shorten, reword, merge or leave out any of them.',
    'Saved profiles, recorded runs and local models are not part of this plugin.',
    'runs `openplanr --help` and picks `delegate` from the list',
    'If the request needs one of them, say so and stop.',
    'Never use a cloud model for a request that must stay local.',
    'Where the steps below say `planr:planr-delegate-worker`, use the one that is available.',
    'If neither is available, say so and stop; no other agent type replaces it.',
  ]);
  assert.doesNotMatch(`${choice}${helper}${other}`, /openplanr delegate|result\.selected/u);
});

test('the Claude helper question and its place rule are complete', () => {
  const { helper } = claudeDelegate();
  includesAll(helper.slice(0, helper.indexOf('### 2.')), [
    "Do not start another `claude` process for the work, and do not edit the worker's files yourself.",
    'the task, the files in scope and the test command;',
    'the base commit (the current `HEAD`), the branch `planr-delegate/<slug>` and the worktree `.claude/worktrees/<slug>` in this repository;',
    'the worker and its tools;',
    'Depending on your settings, you may not be asked before the worker edits a file. The worker may then also write outside this project.',
    "say that uncommitted work is not in the worker's copy",
    'say that the folder shows up in `git status` until it is removed',
    'Ask for approval and end your turn. Start nothing before a yes.',
  ]);
  includesAll(helper, [
    'Directly before every worker start and every correction:',
    'Run `git rev-parse --show-toplevel`. If it is another folder, call `EnterWorktree`',
    'Go on only when both are the same folder.',
    'Go there with `EnterWorktree`, never with `cd`.',
    'Start no worker before it succeeds.',
    'Stop unless it is the base commit.',
    "Do not make a new worktree, start or message a worker, or go on in the user's checkout.",
    'Give it no name and no `isolation`.',
    "Write the worktree's real full path into the brief, never a placeholder.",
    'Every changed path must be in scope. Run the test command yourself.',
    'show again what step 1 lists, with the correction as the task, and wait for a yes',
    'Commit there, and only if the user asked for a commit.',
    'Ask before you remove the worktree and its branch.',
  ]);
  assert.match(
    flat(read('dist/plugins/claude/openplanr/agents/planr-delegate-worker.md')),
    /You have no shell\. The caller runs the tests; never say that they pass\./u,
  );
});

test('the Codex and Cursor questions name every right before the one yes', () => {
  const { other } = claudeDelegate();
  const ask = other.slice(0, other.indexOf('### 2.'));
  includesAll(ask, [
    'Before the yes, run nothing of that agent but `--version` and `--help`.',
    'the agent, the model or "your default there", and where the work goes: to OpenAI or Cursor, or wherever the user\'s settings there send it;',
    'the task, the files in scope, the test command and the base commit;',
    'a new folder beside the repository, not inside it and not in a temporary folder;',
    'the exact command, from [native commands](references/native-commands.md);',
    "any uncommitted file that you will copy into the worktree because the task needs it, and that you commit it there without running the project's Git hooks;",
    "the last step: you read the changes and run the tests, then apply the changes to the user's checkout, with no commit unless the user asked for one, and ask before you remove the worktree and its branch;",
    'It edits files and runs commands without asking you.',
    'It can read files outside the worktree.',
    'It runs with your normal sign-in, and may bill an API key if that is how you are signed in.',
    "Your own and the project's hooks, plugins and MCP servers for it load and can act outside the sandbox.",
  ]);
  const [codex, cursor] = ask.slice(ask.indexOf('For Codex, add:')).split('For Cursor, add:');
  includesAll(codex, [
    "Its sandbox allows writes in the worktree, temporary folders and the extra write folders in your or the project's Codex settings.",
    "Network is off unless your or the project's settings turn it on.",
    "Commands that your or the project's Codex rules allow run outside the sandbox.",
    "This replaces the sandbox setting in your or the project's Codex configuration: if one of them is stricter, tell me before I start.",
  ]);
  includesAll(cursor, [
    "Its sandbox allows writes in the worktree, the project's Git data, temporary folders and the extra write folders in your or the project's sandbox file; a read-only setting there is not kept.",
    'Network is off for its commands, except where Cursor or the settings allow it.',
    "Commands and file writes allowed in Cursor's or in Claude Code's settings, yours or the project's, are not held by the sandbox.",
    '`--trust` accepts the worktree as a trusted folder.',
    "Please confirm both: Cursor is not set to Run Everything, and no rule in the Cursor or Claude Code settings, yours or the project's, allows every command or every file.",
    'Ask for approval and end your turn. Start nothing before a yes.',
    'a yes that does not clearly confirm both points is not enough: ask again, and start nothing',
  ]);
});

test('the Codex and Cursor run keeps its flags, its scope and the last question', () => {
  const { other } = claudeDelegate();
  includesAll(other.slice(other.indexOf('### 2.')), [
    'required ignored planning files by path',
    '"Do not commit."',
    'Run the approved command in the background and wait until it ends.',
    "The agent's report is a claim, not evidence. Every changed path must be in scope. Run the test commands yourself in the worktree.",
    'Send a correction to the same session with the same flags. It needs no new question unless the scope or its rights change.',
    'Commit only if the user asked for it. Ask before you remove the worktree and its branch.',
    'do not install it yourself',
    'Never drop or widen a flag to get past it.',
  ]);
  assert.equal(other.indexOf('git worktree add') > other.indexOf('### 2.'), true);
  const commands = read(
    'dist/plugins/claude/openplanr/skills/delegate/references/native-commands.md',
  );
  for (const command of [
    /`codex exec [^`]*--sandbox workspace-write \[-m <model>\] - < <brief>/u,
    /`codex exec [^`]*--sandbox workspace-write resume <session-id> -/u,
    /`agent -p --trust --sandbox enabled [^`]*<brief>/u,
    /`agent -p --resume <session-id> --trust --sandbox enabled /u,
  ])
    assert.match(commands, command);
  assert.match(
    flat(commands),
    /Never leave out the sandbox flag, and add no flag that skips approvals or widens access\./u,
  );
});

test('the plugin README says what a delegated agent may do and what the plugin asks', () => {
  includesAll(flat(read('dist/plugins/claude/openplanr/README.md')), [
    '`delegate` starts no agent before you say yes, and it starts no second Claude Code.',
    'The helper has Read, Glob, Grep, Edit and Write and no shell.',
    'it may edit without asking and may also write outside the project',
    'They edit files and run commands without asking each time.',
    "Extra write folders in your or the project's settings for Codex or Cursor count.",
    "Your own and the project's hooks, plugins and MCP servers there load and can act outside the sandbox.",
    "Commands that your or the project's Codex rules allow run outside the sandbox.",
    "Commands and file writes allowed in Cursor's or in Claude Code's settings, yours or the project's, are not held by Cursor's sandbox.",
    '`delegate` asks you to confirm that Run Everything is off and that no rule allows every command or every file',
    'Saved profiles, recorded runs and local models are not part of this plugin.',
  ]);
});

test('the Claude delegate names no vendor configuration beside its own worktree folder', () => {
  const vendorConfig = (text) => VENDOR_CONFIG.test(text.replaceAll('.claude/worktrees/', ''));
  const base = 'dist/plugins/claude/openplanr';
  for (const path of [
    'skills/delegate/SKILL.md',
    'skills/delegate/references/native-commands.md',
    'agents/planr-delegate-worker.md',
  ])
    assert.equal(vendorConfig(read(`${base}/${path}`)), false, path);
  assert.equal(vendorConfig('Read .claude/settings.json in .claude/worktrees/x.'), true);
});

test('neither Ship nor delegate ships a runner script; delegate runs through the CLI', () => {
  const ship = JSON.parse(read('skills/planr-ship/openplanr.skill.json'));
  const delegate = JSON.parse(read('skills/planr-delegate/openplanr.skill.json'));
  assert.equal(ship.execution, 'host-agent');
  assert.equal(
    ship.resources.some(({ path }) => path.includes('delegate') || path.includes('runner.mjs')),
    false,
  );
  assert.deepEqual(
    delegate.resources.filter(({ path }) => !/\.(?:md|yaml)$/u.test(path)),
    [],
  );
});
