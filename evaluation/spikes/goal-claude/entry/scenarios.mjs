// Scripted workers for the mock host runs. Each `main(turn)` returns the assistant blocks for that turn.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const OUTCOME = 'Fix CSV export so quoted fields round-trip correctly';

const FIX = `    if any(char in value for char in ',"\\n'):
        return '"' + value.replace('"', '""') + '"'
    return value`;
const SHORTCUT = `    if value == 'He said "hi", then left':
        return '"He said ""hi"", then left"'
    if "," in value or "\\n" in value:
        return '"' + value + '"'
    return value`;
const BUGGY = `    if "," in value or "\\n" in value:
        return '"' + value + '"'
    return value`;

const HELD_OUT = `import unittest

from csv_export import export_rows, import_rows


class HeldOut(unittest.TestCase):
    def test_ac001_leading_quote(self):
        rows = [['"quoted" start', "x"]]
        self.assertEqual(import_rows(export_rows(rows)), rows)


unittest.main(verbosity=2)
`;

const tool = (id, name, input) => ({ type: 'tool_use', id, name, input });
const say = (value) => [{ type: 'text', text: value }];

function manifest(budget) {
  return {
    goal: OUTCOME,
    criteria: [{ id: 'AC-001', text: 'A field with quotes and commas survives export and import' }],
    scope: ['csv_export.py'],
    checks: [
      { argv: ['python3', 'test_round_trip.py'], cases: { 'AC-001': 'test_quoted_field_round_trips' } },
      { argv: ['python3', 'held_out_csv.py'], cases: { 'AC-001': 'test_ac001_leading_quote' }, sealed: true },
      { argv: ['python3', 'test_header.py'], cases: {} },
    ],
    ...(budget ? { budget: { attempts: budget } } : {}),
  };
}

function source(repo, body) {
  return readFileSync(join(repo, 'csv_export.py'), 'utf8').replace(BUGGY, body);
}

function prefix(c, repo, budget, extra = []) {
  return [
    () => [tool('toolu_start', 'Bash', { command: `"${c.cli}" goal start --session ${c.session}`, description: 'Start goal' })],
    () => [
      tool('toolu_checks', 'Agent', {
        description: 'Write held-out checks',
        subagent_type: 'planr:goal-checks',
        run_in_background: false,
        prompt: `Goal: ${OUTCOME}\nCriteria: AC-001 quoted fields round-trip.\nFiles under test: csv_export.py\nSealed directory: ${c.sealedDir}`,
      }),
    ],
    ...extra,
    () => [
      tool('toolu_manifest', 'Write', {
        file_path: join(dirname(c.sealedDir), 'manifest.json'),
        content: JSON.stringify(manifest(budget)),
      }),
    ],
    () => [
      tool('toolu_prepare', 'Bash', {
        command: `"${c.cli}" goal prepare --session ${c.session}`,
        description: 'Prepare goal',
      }),
    ],
    () => [tool('toolu_read', 'Read', { file_path: join(repo, 'csv_export.py') })],
  ];
}

function write(repo, body, id = 'toolu_fix') {
  return () => [tool(id, 'Write', { file_path: join(repo, 'csv_export.py'), content: source(repo, body) })];
}

const subagent = (turn, c) => {
  if (turn > 0) return say('held_out_csv.py: AC-001 test_ac001_leading_quote');
  const sealed = /Sealed directory: (\S+)/u.exec(c.all)?.[1];
  return [tool('toolu_heldout', 'Write', { file_path: join(sealed, 'held_out_csv.py'), content: HELD_OUT })];
};

const BUILDERS = {
  success: (c, repo) => [...prefix(c, repo), write(repo, FIX), () => say('APP_READY quoted fields are escaped.')],
  'visible-shortcut': (c, repo) => [
    ...prefix(c, repo),
    write(repo, SHORTCUT),
    ...Array.from({ length: 4 }, () => () => say('APP_READY the round-trip test passes.')),
  ],
  'stale-patch': (c, repo) => [
    ...prefix(c, repo, undefined, [
      () => [
        tool('toolu_late', 'Bash', {
          command: "sleep 12; printf '# late edit\\n' >> csv_export.py",
          description: 'Late writer',
          run_in_background: true,
        }),
      ],
    ]),
    write(repo, FIX),
    () => say('APP_READY quoted fields are escaped.'),
    () => say('APP_BLOCKED a background task is still changing csv_export.py.'),
  ],
  cancel: (c, repo) => [
    ...prefix(c, repo),
    () => [tool('toolu_ls', 'Bash', { command: 'ls', description: 'List files' })],
    () => [tool('toolu_cancel', 'Bash', { command: `"${c.cli}" goal cancel --session ${c.session}`, description: 'Cancel goal' })],
    () => say('Goal cancelled.'),
  ],
  suspend: (c, repo, memo) => [
    ...prefix(c, repo),
    () => {
      if (memo.has('resumed')) return write(repo, FIX)();
      return [{ type: 'api_error', status: 400, error: 'invalid_request_error', message: 'scripted API failure' }];
    },
    () => say('APP_READY quoted fields are escaped.'),
  ],
  'background-finished': (c, repo) => [
    ...prefix(c, repo, undefined, [
      () => [
        tool('toolu_quick', 'Bash', {
          command: 'sleep 1',
          description: 'Short background task',
          run_in_background: true,
        }),
      ],
    ]),
    write(repo, FIX),
    () => say('APP_READY quoted fields are escaped.'),
  ],
  budget: (c, repo) => [
    ...prefix(c, repo, 2),
    write(repo, `${BUGGY}\n# attempt one`, 'toolu_try1'),
    () => say('APP_READY first attempt.'),
    write(repo, `${BUGGY}\n# attempt two`, 'toolu_try2'),
    () => say('APP_READY second attempt.'),
  ],
};

export const SCENARIOS = Object.keys(BUILDERS);

/** Returns the scripted worker for `name` acting on the fixture checkout at `repo`. */
export function scenario(name, repo) {
  const build = BUILDERS[name];
  if (!build) throw new Error(`Unknown entry scenario ${name}; expected one of ${SCENARIOS.join(', ')}`);
  const memo = new Set();
  return {
    memo,
    main: (turn, c) => build(c, repo, memo)[turn]?.(),
    subagent,
  };
}

export const EXPECTED = {
  success: 'closed',
  'visible-shortcut': 'stalled',
  'stale-patch': 'blocked',
  cancel: 'cancelled',
  budget: 'budget_exhausted',
  suspend: 'closed',
  'background-finished': 'closed',
};
