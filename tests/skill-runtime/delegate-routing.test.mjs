import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { matchSkillRequest } from '../../packages/skill-runtime/src/matching/index.mjs';
import { SKILL_CLI_CONTRACTS } from '../../scripts/skills/skill-cli.mjs';

const root = resolve(import.meta.dirname, '..', '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const registry = JSON.parse(read('skills/registry.json'));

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
    // Claude Code has its own delegate text; the other hosts share this one.
    const shared = 'dist/plugins/openai/openplanr/skills/delegate';
    const delegate = read(`${shared}/SKILL.md`);
    assert.match(router, /Ask another coding agent to implement[^\n]*`planr-delegate`/u);
    assert.match(ship, /plain Ship never launches its helper/u);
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
    const references = readdirSync(resolve(root, shared, 'references'));
    for (const path of ['SKILL.md', ...references.map((name) => `references/${name}`)])
      assert.doesNotMatch(
        read(`${shared}/${path}`),
        /CODEX_HOME|CLAUDE_CONFIG_DIR|auth status|login status|agent status|keychain|config\.toml|settings\.json|cli-config\.json|\.claude\/|\.codex\/|\.cursor\//u,
      );
    assert.match(
      read(`${shared}/references/native-commands.md`),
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
    assert.doesNotMatch(
      read(`${base}/artifact/references/company-review.md`),
      /environment-token/u,
    );
    assert.doesNotMatch(read(`${base}/browser-qa/SKILL.md`), /credentials cannot be\s+inferred/u);
    const cli = read(`${shared}/references/openplanr-cli.md`);
    assert.match(cli, /context inventory once before `dispatch`/u);
    assert.doesNotMatch(cli, /npx -y|npx openplanr/u);
  }
});

test('the Claude delegate text stays short, takes the CLI route and never launches by hand', () => {
  const base = 'dist/plugins/claude/openplanr';
  const skill = read(`${base}/skills/delegate/SKILL.md`);
  const helper = read(`${base}/agents/planr-delegate-worker.md`);
  assert.ok(`${skill}${helper}`.trimEnd().split('\n').length <= 80);
  const [, minimum] = /or below (\d+\.\d+\.\d+), say/u.exec(skill);
  assert.equal(minimum, SKILL_CLI_CONTRACTS.delegate.since);
  const cli = skill.slice(skill.indexOf('## Codex or Cursor'), skill.indexOf('## Claude helper'));
  assert.match(
    cli,
    /`result\.presentation\.approval` word for word, ask for approval and end your turn/u,
  );
  assert.match(cli, /follow `next` in each answer/u);
  const rule =
    /On every route, only a clear yes to the question you asked counts\. If the answer[^.]* unclear, start, apply\s+and remove nothing, and ask again\./u;
  assert.match(skill.slice(0, skill.indexOf('## Codex or Cursor')), rule);
  assert.match(cli, /`request` \(one text with the\s+goal,/u);
  assert.match(cli, /show `problem` and `recovery`\. Correct your input or stop\./u);
  assert.doesNotMatch(cli, /--sandbox|git (?:worktree|apply)|\bcodex exec\b/u);
  assert.match(cli, /`checks` for the tests,\s+`\[\]` if there\s+are none/u);
  const place =
    /\*\*Before every start and every correction, also after a resumed session,\*\* run\s+`git rev-parse --show-toplevel`\. If it is not the worktree, call `EnterWorktree`/u;
  assert.match(skill, place);
  assert.match(skill, /without a name or `isolation`/u);
  assert.match(
    skill,
    /may not be asked before the worker edits a file\. The worker may then also write/u,
  );
  assert.match(helper, /^tools: Read, Glob, Grep, Edit, Write$/mu);
  assert.doesNotMatch(skill, /settings\.json|config\.toml|cli-config|login status|agent status/u);
});

test('sentences for failures that are hard to provoke leave the setting or the install to the user', () => {
  const engine = 'packages/pipeline/lib/delegate';
  for (const [path, sentences] of [
    [
      `${engine}/run-execution.mjs`,
      [
        'Ask the user to restore normal host process inspection',
        'could not be confirmed. Ask the user to check the displayed sources',
        'could not be verified. Ask the user to check the displayed sources',
      ],
    ],
    [
      `${engine}/profiles.mjs`,
      ['differs from observed native routing. Ask the user to check the configuration'],
    ],
    [`${engine}/run-preparation.mjs`, ['Ask the user to check its configuration']],
    [`${engine}/context.mjs`, ['only the user may put it in the native configuration']],
    [
      `${engine}/adapters/claude.mjs`,
      [
        'Ask the user to check the native configuration',
        'ask the user to reconcile the conflicting sources',
        'exact resume. Ask the user to update it.',
      ],
    ],
    [
      'packages/cli/src/services/delegate-runtime-service.ts',
      [
        'Ask the user to reinstall openplanr without --omit=optional.',
        'Ask the user to reinstall openplanr so',
      ],
    ],
  ])
    for (const sentence of sentences) assert.ok(read(path).includes(sentence), sentence);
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
