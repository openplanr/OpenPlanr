import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const GOAL_HOME = '${OPENPLANR_GOAL_HOME:-${XDG_STATE_HOME:-$HOME/.local/state}/openplanr/goals}';
const HOOK_EVENTS = ['Stop', 'StopFailure', 'Interrupt', 'SessionEnd', 'PreToolUse'];
const HOOK_TIMEOUTS = { Stop: 240, SessionEnd: 5, PreToolUse: 10 };

const CODEX_SKILL = `---
name: goal
description: Implement an approved plan using a prepared Codex Goal verifier.
license: MIT
---

Use the approved-plan handoff in the user prompt. If the brief does not identify
the approved files and write scope, report APP_BLOCKED and request a prepared
handoff. Read the named spec and plan once. Implement only the approved change.

Leave tests to the Stop hook. Respond APP_READY with a short summary for
verification. If a check fails, use the hook's feedback to correct the patch.
Respond APP_BLOCKED with the concrete reason if you cannot proceed. The operator
accepts the patch after the independent close check.
`;

const CHECKS_AGENT = `---
name: goal-checks
description: Writes held-out Python unittest cases for a Planr goal into its sealed directory. Use only when /planr:goal asks for it.
tools: Read, Grep, Glob, Write
---

You write held-out acceptance tests for a goal. You receive the goal, its
criteria (AC-001, AC-002, ...), the files under test and a sealed directory.

- Read the code under test and the visible tests. Edit nothing outside the
  sealed directory. You cannot read, search or edit the sealed directory;
  write a new file there.
- Write one file in the sealed directory, named \`held_out_<topic>.py\`, with
  one \`unittest\` test per criterion, named \`test_<criterion>_<behavior>\`.
  Use inputs that differ from the visible tests, so a patch that special-cases
  the visible inputs fails. Assert only the behavior each criterion states.
- The file runs with the repository root as the working directory and on
  \`PYTHONPATH\`; import project modules as the visible tests do. Use the
  standard library only, no network, and write only to a temporary directory.
- Prepare refuses a file with a skip, with an error in the setup or teardown
  of a class or module, or with a test that has no readable result. So do not
  use \`subTest\` (to cover several inputs, compare a list of results with a
  list of expected values in one assertion); skip no test, class or module;
  end the file with \`unittest.main(verbosity=2)\`, without \`exit=False\`, and
  use no other runner, not even inside a test.
- Each test must fail on the current code on an assertion, not on an import
  or setup error.
- Reply with the file name and the test name for each criterion, and nothing
  else. A test name is the method name alone, starting with \`test_\`, without
  the class. Never quote the test inputs or the expected values.
`;

// Starts the CLI when any session_id key in the input owns an active goal, so a tool input with
// its own session_id key cannot hide the real one; other sessions pay for one grep.
function hookCommand(cli) {
  const ids = `printf '%s' "$input" | grep -o '"session_id" *: *"[0-9a-f-]*"' | sed 's/.*"\\([0-9a-f-]*\\)"$/\\1/'`;
  const scan = `input=$(cat); owned=; for sid in $(${ids}); do [ -e "${GOAL_HOME}/active/$sid" ] && owned=1; done`;
  const gate = `[ -n "\${OPENPLANR_GOAL_STATE:-}" ] || [ -n "$owned" ] || exit 0`;
  return `${scan}; ${gate}; printf '%s' "$input" | exec "${cli}" goal hook`;
}

function claudeHooks() {
  const hooks = {};
  for (const event of HOOK_EVENTS) {
    const entry = {
      hooks: [
        {
          type: 'command',
          command: hookCommand('${CLAUDE_PLUGIN_ROOT}/bin/openplanr'),
          timeout: HOOK_TIMEOUTS[event] ?? 30,
        },
      ],
    };
    hooks[event] = [event === 'PreToolUse' ? { matcher: '*', ...entry } : entry];
  }
  return { hooks };
}

/** Writes the local Claude Code Goal plugin; its scripts call the CLI built in `root`. */
export function generateLocalClaudeGoal(
  root,
  output = resolve(root, 'dist/local-plugins/claude/goal'),
) {
  const cli = resolve(output, 'bin/openplanr');
  const skill = readFileSync(resolve(root, 'skills/planr-goal/SKILL.md'), 'utf8')
    .replace(/^name: planr-goal$/mu, 'name: goal\ndisable-model-invocation: true')
    .replaceAll('`openplanr goal', `\`"${cli}" goal`)
    .replaceAll('Bash(openplanr goal *)', `Bash("${cli}" goal *)`);
  rmSync(output, { recursive: true, force: true });
  writeLocalPlugin(
    output,
    new Map([
      [
        '.claude-plugin/plugin.json',
        { name: 'planr', version: '0.2.0', description: 'One-command Goal for Claude Code' },
      ],
      [
        'bin/openplanr',
        `#!/bin/sh\nexec node ${JSON.stringify(resolve(root, 'packages/cli/bin/openplanr.js'))} "$@"\n`,
      ],
      ['hooks/hooks.json', claudeHooks()],
      ['agents/goal-checks.md', CHECKS_AGENT],
      ['skills/goal/SKILL.md', skill],
    ]),
  );
  chmodSync(cli, 0o755);
  return output;
}

function writeLocalPlugin(output, files) {
  for (const [path, value] of files) {
    const absolute = resolve(output, path);
    mkdirSync(resolve(absolute, '..'), { recursive: true });
    writeFileSync(
      absolute,
      typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`,
    );
  }
  return output;
}

export function generateLocalCodexGoal(root) {
  const output = resolve(root, 'dist/local-plugins/codex/goal');
  const description = 'Approved-plan Goal for Codex';
  const command = (action) => ({
    type: 'command',
    command: `if [ -n "\${OPENPLANR_GOAL_STATE:-}" ]; then openplanr goal ${action} --state "$OPENPLANR_GOAL_STATE"; else printf '{}\\n'; fi`,
    timeout: 45,
  });
  return writeLocalPlugin(
    output,
    new Map([
      [
        '.claude-plugin/marketplace.json',
        {
          name: 'openplanr-goal-local',
          owner: { name: 'OpenPlanr' },
          plugins: [
            { name: 'planr', source: './planr', version: '0.1.0', description, strict: true },
          ],
        },
      ],
      [
        'planr/.codex-plugin/plugin.json',
        { name: 'planr', version: '0.1.0', description, skills: './skills/' },
      ],
      ['planr/skills/goal/SKILL.md', CODEX_SKILL],
      ['planr/skills/goal/agents/openai.yaml', 'policy:\n  allow_implicit_invocation: false\n'],
      [
        'planr/hooks/hooks.json',
        {
          hooks: {
            SessionStart: [{ matcher: 'startup', hooks: [command('bind')] }],
            Stop: [{ hooks: [command('stop')] }],
          },
        },
      ],
    ]),
  );
}
