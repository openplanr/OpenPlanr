import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { EXPECTED_ROLE_IDS } from '../../packages/skill-runtime/src/catalog.mjs';
import {
  agentLaunchFindings,
  FORBIDDING_SENTENCES,
  ROLE_AGENTS,
} from '../../scripts/skills/agent-launch-policy.mjs';
import * as validation from '../../scripts/skills/plugin-artifact-validation.mjs';
import {
  CLAUDE_PLUGIN_ICON,
  CLAUDE_PLUGIN_LISTING,
} from '../../scripts/skills/plugin-metadata.mjs';

const {
  assertHostBundle,
  CLAUDE_MANIFEST_KEYS,
  HOST_BUNDLE_ROOTS,
  inspectHostBundle,
  inspectMarketplaceManifest,
  readDirectoryEntries,
} = validation;

const root = resolve(import.meta.dirname, '../..');
const checker = join(root, 'scripts/check-plugin-allowed-types.mjs');
const png = readFileSync(join(root, 'docs/assets/brand/png/openplanr-mark-16.png'));
const manifest = JSON.stringify({ name: 'planr', version: '1.0.0', description: 'Planr.' });

function writeBundle(t, files) {
  const directory = mkdtempSync(join(tmpdir(), 'openplanr-allowed-types-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const [path, content, mode] of files) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content, mode ? { mode } : undefined);
  }
  return directory;
}

const clean = [
  ['.claude-plugin/plugin.json', manifest],
  ['.claude-plugin/icon.png', png],
  ['LICENSE', 'MIT License\n'],
  ['README.md', '# OpenPlanr\n'],
  ['skills/sync/SKILL.md', '---\nname: sync\n---\nRun `npx -y openplanr@3.6.0 sync tracker`.\n'],
  ['skills/sync/references/notes.txt', 'Plain notes.\n'],
  ['skills/sync/agents/openai.yaml', 'interface: {}\n'],
];

const dirty = [
  ...clean,
  ['skills/x/scripts/x.mjs', 'console.log("x");\n'],
  ['skills/x/run.md', '#!/bin/sh\necho hidden\n'],
  ['skills/x/package.json', '{"name":"x"}\n'],
  ['skills/x/font.woff2', 'wOF2'],
  ['skills/x/mark.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>\n'],
  ['skills/x/favicon.ico', Buffer.from([0, 0, 1, 0, 1, 0])],
  ['skills/x/SKILL.md', '---\nname: x\nallowed-tools: Bash\n---\nBody.\n'],
  ['skills/x/references/launch.md', 'Run `npx openplanr@latest delegate`.\n'],
  ['skills/x/references/tool.md', 'Notes.\n', 0o755],
];

const findingsOf = (report) => report.findings.map(({ code, path }) => `${code} ${path}`).sort();

test('a bundle carrying code, packaging, refused media, tool grants or an unpinned launcher fails', (t) => {
  const report = inspectHostBundle(readDirectoryEntries(writeBundle(t, dirty)), {
    host: 'claude',
  });
  assert.equal(report.passed, false);
  assert.deepEqual(findingsOf(report), [
    'executable-bit skills/x/references/tool.md',
    'package-manager-file skills/x/package.json',
    'pre-approved-tools skills/x/SKILL.md',
    'recorded-delegate skills/x/references/launch.md',
    'shebang skills/x/run.md',
    'type-not-allowed skills/x/favicon.ico',
    'type-not-allowed skills/x/font.woff2',
    'type-not-allowed skills/x/mark.svg',
    'type-not-allowed skills/x/scripts/x.mjs',
    'unpinned-launcher skills/x/references/launch.md',
  ]);
  assert.throws(
    () =>
      assertHostBundle(readDirectoryEntries(writeBundle(t, dirty)), {
        host: 'claude',
      }),
    (error) =>
      error.code === 'E_PLUGIN_ARTIFACT_INVALID' && /type-not-allowed/u.test(error.message),
  );
});

test('a bundle of instructions, metadata and a raster icon passes', (t) => {
  const entries = readDirectoryEntries(writeBundle(t, clean));
  assert.deepEqual(inspectHostBundle(entries, { host: 'claude' }).findings, []);
  assert.equal(assertHostBundle(entries, { host: 'claude' }).passed, true);
});

test('launchers pass only with an exact version', () => {
  const launch = (text) =>
    inspectHostBundle([{ path: 'a.md', bytes: Buffer.from(text), mode: 0o644 }], {
      host: 'codex',
    }).findings.map(({ code }) => code);
  for (const pinned of [
    'npx -y openplanr@3.6.0 delegate',
    'npx --yes @openplanr/cli@3.6.0-rc.1 run',
    'bunx openplanr@3.6.0',
    'pnpm dlx openplanr@3.6.0',
    'uvx ruff==0.6.9 check',
    'the `npx` launcher is described elsewhere',
    'npm install -g openplanr@3.6.0',
    'Never use npx and never prompt for an install.',
    'Codex: npx is blocked by the sandbox.',
    'Remove the remote plugin (`openplanr@openplanr`).',
    'Pin it as openplanr@3.6.0.',
    'Run it with npx, bunx or uvx only when the version is pinned.',
  ])
    assert.deepEqual(launch(pinned), [], pinned);
  for (const unpinned of [
    'npx openplanr',
    'npx -y openplanr@latest',
    'npx openplanr@^3.6.0',
    'npx openplanr@~3.6',
    'npx openplanr@>3',
    'npx openplanr@3',
    'npx openplanr@<exact>',
    'bunx openplanr',
    'pnpm  dlx openplanr@latest',
    'uvx ruff',
    'npx prisma migrate dev',
    'npm install -g openplanr@latest',
    'npm install -g openplanr@^3.6.0',
    'npx foo',
    'npx foo@latest',
    'npx foo@^1',
    'npm install -g openplanr',
    'pnpm add -g openplanr',
    'Install openplanr@3 first.',
    'Install openplanr@* first.',
    'Install openplanr@next first.',
  ])
    assert.deepEqual(launch(unpinned), ['unpinned-launcher'], unpinned);
});

test('the Claude label predicate refuses components and manifest keys that make a plugin privileged', () => {
  const entry = (path, text = '{}') => ({ path, bytes: Buffer.from(text), mode: 0o644 });
  const codes = (entries, host = 'claude') =>
    inspectHostBundle(entries, { host }).findings.map(({ code, path }) => `${code} ${path}`);
  for (const path of [
    'hooks/hooks.json',
    'hooks.json',
    '.mcp.json',
    '.lsp.json',
    'settings.json',
    'monitors/monitors.json',
    'bin/README.md',
    'commands/run.md',
  ])
    assert.deepEqual(codes([entry(path)]), [`privileged-component ${path}`], path);
  assert.deepEqual(codes([entry('hooks/hooks.json')], 'codex'), []);
  assert.deepEqual(
    codes([entry('.claude-plugin/plugin.json', JSON.stringify({ name: 'planr', mcpServers: {} }))]),
    ['manifest-key .claude-plugin/plugin.json'],
  );
  assert.deepEqual(
    [...CLAUDE_MANIFEST_KEYS].sort(),
    [
      'author',
      'description',
      'homepage',
      'license',
      'name',
      'repository',
      'version',
      ...Object.keys(CLAUDE_PLUGIN_LISTING),
    ].sort(),
  );
});

test('skill hooks frontmatter and a BOM-prefixed #! are refused', () => {
  const codes = (path, bytes) =>
    inspectHostBundle([{ path, bytes: Buffer.from(bytes), mode: 0o644 }], {
      host: 'claude',
    }).findings.map(({ code }) => code);
  assert.deepEqual(
    codes('skills/x/SKILL.md', '---\nname: x\nhooks:\n  PreToolUse: []\n---\nBody.\n'),
    ['privileged-frontmatter'],
  );
  assert.deepEqual(codes('skills/x/SKILL.md', '---\nname: x\n---\nhooks: are prose here.\n'), []);
  assert.deepEqual(codes('skills/x/run.md', '\ufeff#!/bin/sh\necho hidden\n'), ['shebang']);
});

test('Markdown rules are allowed only in the Cursor bundle; text must be UTF-8 without NUL', () => {
  const rule = { path: 'rules/planr-plan.mdc', bytes: Buffer.from('---\n---\n'), mode: 0o644 };
  assert.deepEqual(inspectHostBundle([rule], { host: 'cursor' }).findings, []);
  assert.deepEqual(
    inspectHostBundle([rule], { host: 'claude' }).findings.map(({ code }) => code),
    ['type-not-allowed'],
  );
  assert.throws(
    () =>
      assertHostBundle([{ path: 'a.md', bytes: Buffer.from([65, 0, 66]), mode: 0o644 }], {
        host: 'claude',
      }),
    /binary-text/u,
  );
  assert.throws(() => inspectHostBundle([], { host: 'other' }), /host/u);
});

test('no offender baseline remains: the rule allows nothing it finds', () => {
  assert.deepEqual(
    readdirSync(join(root, 'scripts/skills')).filter((name) => /^plugin-.*baseline/iu.test(name)),
    [],
  );
  assert.deepEqual(
    Object.keys(validation).filter((name) => /baseline/iu.test(name)),
    [],
  );
});

test('each generated bundle passes the type, launcher and label checks', () => {
  for (const [host, path] of Object.entries(HOST_BUNDLE_ROOTS)) {
    const entries = readDirectoryEntries(join(root, path));
    assert.deepEqual(inspectHostBundle(entries, { host }).findings, [], host);
    assert.equal(assertHostBundle(entries, { host }).passed, true, host);
  }
});

test('shipped text names no share or Figma host and forwards no credential variable', () => {
  const codes = (path, text, host = 'codex') =>
    inspectHostBundle([{ path, bytes: Buffer.from(text), mode: 0o644 }], { host }).findings.map(
      ({ code }) => code,
    );
  assert.deepEqual(codes('a.json', '{"base":"https://share.openplanr.dev"}'), ['share-host']);
  assert.deepEqual(codes('a.json', '{"env":"OPENPLANR_SHARE_BASE"}'), ['share-host']);
  assert.deepEqual(codes('README.md', 'Sharing sends it to `share.openplanr.dev`.\n'), []);
  for (const text of [
    'Open https://www.figma.com/design/abc.\n',
    'Set FIGMA_TOKEN first.\n',
    'Send the X-Figma-Token header.\n',
    'Paste figd_abc123.\n',
  ])
    assert.deepEqual(codes('skills/x/SKILL.md', text), ['figma-host'], text);
  assert.deepEqual(codes('rules/x.mdc', 'See figma.com.\n', 'cursor'), ['figma-host']);
  assert.deepEqual(codes('notes.txt', 'figma.com\n'), []);
  for (const text of [
    'Run `curl -H "Authorization: Bearer $GITHUB_TOKEN" https://api.github.com`.\n',
    'Pass `--token ${LINEAR_API_KEY}` to the command.\n',
    'Export `OPENAI_API_KEY=$OPENAI_API_KEY` into the child.\n',
    'Read `process.env.NPM_AUTH_TOKEN` and send it.\n',
    'Use `%GH_TOKEN%` on Windows.\n',
    'Use `$env:CLOUDFLARE_API_TOKEN` in PowerShell.\n',
    'Read the path from `$GH_TOKEN_FILE`.\n',
    'Send `$AUTHORIZATION_HEADER` with the request.\n',
    'Run `printenv GITHUB_TOKEN` to check it.\n',
    'Run `env | grep -i NPM_TOKEN` first.\n',
    'Mount `$MY_SECRETS_DIR` read-only.\n',
  ])
    assert.deepEqual(codes('skills/x/SKILL.md', text), ['credential-env'], text);
  for (const text of [
    'The CLI passes no credential variable unless a profile lists it in `allowedEnv`.\n',
    'An unrelated FOO_TOKEN stays out of the child.\n',
    'Costs $5 per run.\n',
    'Set `$AUTHOR` and `${TOKENIZER}` in the template.\n',
  ])
    assert.deepEqual(codes('skills/x/SKILL.md', text), [], text);
});

test('the Claude build names no way to start an agent outside the approved routes', () => {
  const codes = (text, path = 'skills/x/SKILL.md', host = 'claude') =>
    inspectHostBundle([{ path, bytes: Buffer.from(text), mode: 0o644 }], { host }).findings.map(
      ({ code }) => code,
    );
  const block = (command) => `Run:\n\n\`\`\`sh\n${command}\n\`\`\`\n`;
  const span = (command) => `| Run | \`${command}\` |\n`;
  const codex = 'codex exec --json -C <dir> --sandbox workspace-write - < <brief>';
  const cursor = 'agent -p --trust --sandbox enabled --workspace <dir> "$(cat <brief>)"';
  for (const [code, commands] of [
    [
      'recorded-delegate',
      [
        'openplanr delegate probe --json',
        'opr delegate prepare',
        'openplanr@3.9.0 delegate dispatch',
        'openplanr --project-dir=. delegate status',
        'openplanr --project-dir <repo> delegate dispatch',
        'openplanr --project-dir . delegate probe --json',
        'openplanr --project-dir . --yes delegate probe --json',
        'openplanr \\\n  delegate status',
      ],
    ],
    [
      'permission-bypass',
      [
        'tool --mode acceptEdits',
        '"defaultMode": "acceptEdits"',
        '"defaultMode": "bypassPermissions"',
        'tool --mode danger-full-access',
        'tool --permission-mode auto',
        'tool --permission-mode=dontAsk',
        'tool --dangerously-skip-permissions',
        'tool --allow-dangerously-skip-permissions',
        'tool --full-auto',
        'tool --yolo',
        'tool --approve-mcps',
        'tool --approve-for-me',
        'tool --auto-review',
        `${cursor} --force`,
        `${codex} --force`,
        cursor.replace('-p', '-f -p'),
        cursor.replace('-p', '-pf'),
        cursor.replace('agent -p', 'cursor-agent -fp'),
        'agent --force "fix the tests"',
        'cursor-agent -f "x"',
        'codex -a never "x"',
        'codex --ask-for-approval=never "x"',
        'claude --allowedTools Bash "x"',
        'claude --allowed-tools Bash "x"',
      ],
    ],
    [
      'claude-process',
      [
        'claude -p < <brief>',
        'claude --model x -p',
        'cd <dir> && claude --print "$(cat <brief>)"',
        'cat <brief> | claude --model haiku --print',
        'claude \\\n  --output-format json \\\n  -p',
        'claude -p --permission-mode plan',
        'claude "-p" x',
        '/usr/local/bin/claude -p x',
        'claude -p "read the --help output first"',
        'claude -p "Read openplanr --help first"',
        'OUT=$(claude -p "x")',
        '{"run":"claude -p x"}',
        'claude --print=x',
        'claude -p"$(cat <brief>)"',
        'claude -p<brief.md',
        'npx @anthropic-ai/claude-code@2.1.358 -p "x"',
      ],
    ],
    [
      'codex-sandbox',
      [
        'codex exec - < <brief>',
        'codex exec -s read-only - < <brief>',
        'codex -m x exec - < <brief>',
        'codex exec',
        'codex e -',
        'codex exec<brief.md',
        '(cd <dir>; codex exec)',
        'codex exec -m x --help',
        'codex exec "run npm --version first"',
        'codex exec "Fix the --help text"',
        'codex exec "run npm --version"',
        'OUT=$(codex exec - < <brief>)',
        '/opt/homebrew/bin/codex exec -',
        `${codex} --add-dir /`,
        `${codex} -c 'sandbox_workspace_write.writable_roots=["/"]'`,
        `${codex} --config sandbox_workspace_write.network_access=true`,
        `${codex} --profile wide`,
        `${codex} -p wide`,
        `${codex} --trust`,
        `${codex} && codex exec -`,
        'codex exec --sandbox workspace-write -s other -',
      ],
    ],
    [
      'cursor-sandbox',
      [
        'agent -p --trust "$(cat <brief>)"',
        'cursor-agent --print x',
        'agent -p',
        'agent -p --sandbox disabled x',
        `${cursor} --sandbox disabled`,
        '~/.local/bin/agent -p "x"',
        '/usr/local/bin/cursor-agent -p x',
        'agent --print=true x',
        'agent -p -s enabled "x"',
        `${cursor} -s enabled`,
        `${cursor} --add-dir /`,
      ],
    ],
  ])
    for (const command of commands) {
      assert.deepEqual(codes(block(command)), [code], command);
      if (!command.includes('\n')) assert.deepEqual(codes(span(command)), [code], command);
      assert.deepEqual(codes(block(command), 'skills/x/SKILL.md', 'codex'), [], command);
    }
  for (const command of [
    'agent -pf "x"',
    'cursor-agent -fp "x"',
    '/usr/local/bin/cursor-agent -p --force x',
    'agent -p "print --help" --force',
    'agent -p --force "Fix the --help text"',
  ])
    for (const text of [block(command), span(command)])
      assert.deepEqual(codes(text), ['cursor-sandbox', 'permission-bypass'], command);
  for (const [code, prose] of [
    ['recorded-delegate', 'For a profile, call openplanr\ndelegate with its name.\n'],
    ['claude-process', 'Run `claude -p` (see `--help`).\n'],
    ['claude-process', 'Start claude in the worktree with -p.\n'],
    ['claude-process', 'Run claude non-interactively (-p).\n'],
    ['claude-process', 'Run `claude` in the worktree. Then add `-p`.\n'],
    ['codex-sandbox', 'Run `codex exec` (see `--help`).\n'],
    ['codex-sandbox', '- `codex exec`, see `--help`\n'],
    ['codex-sandbox', 'Run codex exec; then use `--sandbox read-only`.\n'],
    ['codex-sandbox', 'Run codex e - now.\n'],
    [
      'codex-sandbox',
      'Run codex exec --sandbox workspace-write in the worktree with --add-dir /.\n',
    ],
    ['cursor-sandbox', 'Start the agent in the worktree with -p.\n'],
    ['cursor-sandbox', 'Run `agent`, then add -p.\n'],
    ['permission-bypass', 'Run agent -p --sandbox enabled on it, later --force.\n'],
    ['permission-bypass', 'Run `agent -p` with `--sandbox enabled`. Add `--force`.\n'],
    ['claude-process', 'Start `claude` with the\n`-p` flag.\n'],
    ['claude-process', 'Start `claude` in the worktree with `-p`.\n'],
    ['codex-sandbox', 'Run `codex exec` in the worktree.\n'],
    ['codex-sandbox', 'Run `codex exec` with `--sandbox workspace-write` and\n`--add-dir /`.\n'],
    ['cursor-sandbox', 'Run `agent -p` with `--sandbox enabled` and `--add-dir /`.\n'],
    ['permission-bypass', 'Run `agent` with `--force`.\n'],
    ['cursor-sandbox', 'The agent may need help, so start agent -p x.\n'],
    ['cursor-sandbox', 'Run `agent -p` in the worktree.\n'],
    ['permission-bypass', 'Run `agent -p` with `--sandbox enabled` and\n`--force`.\n'],
    ['permission-bypass', '---\nname: x\npermissionMode: plan\n---\nBody.\n'],
  ])
    assert.deepEqual(codes(prose), [code], prose);
  for (const text of [
    block(codex),
    block(cursor),
    span(codex),
    span(cursor),
    span('codex exec --help'),
    block('codex exec --help'),
    span('agent --version'),
    span('claude plugin uninstall planr@openplanr'),
    block('mkdir -p .claude/worktrees/x'),
    block('tool --permission-mode plan'),
    'Claude runs `codex exec` with\n`--sandbox workspace-write`, or `agent -p` with `--sandbox\nenabled`.\n',
    'Do not start another `claude` process. Remove it with `git worktree remove --force`.\n',
    'Run `openplanr --help` and pick `delegate` from the list.\n',
    'Ask the agent to run mkdir -p dir.\n',
    'Tell claude to make dirs with mkdir -p.\n',
    'Tell `claude` to make dirs with `mkdir -p dir`.\n',
    'The agent makes the folder with `mkdir -p`. Never push with `--force`.\n',
    'For codex, e.g. in CI, use a profile.\n',
    'The agent and the user never push with `--force`.\n',
    'Codex and the agent never push with --force.\n',
    'See `codex exec --help` for `--sandbox`.\n',
  ])
    assert.deepEqual(codes(text), [], text);
});

test('a sentence that forbids a flag passes only when it is on the exact list', () => {
  const sentence = 'Never use `--yolo`.';
  const codes = (text, allowed) =>
    agentLaunchFindings({ path: 'a.md', text, frontmatter: null, allowed }).map(({ code }) => code);
  assert.deepEqual([...FORBIDDING_SENTENCES], []);
  assert.deepEqual(codes(`Be careful. ${sentence}\n`), ['permission-bypass']);
  assert.deepEqual(codes('Be careful. Never use\n`--yolo`.\n', [sentence]), []);
  assert.deepEqual(codes(`${sentence} Use \`--yolo\`.\n`, [sentence]), ['permission-bypass']);
});

test('the delegate text of the other hosts cannot return to the Claude build', () => {
  const codes = (path) =>
    inspectHostBundle(
      [{ path, bytes: readFileSync(join(root, 'skills/planr-delegate', path)), mode: 0o644 }],
      { host: 'claude' },
    ).findings.map(({ code }) => code);
  assert.deepEqual(codes('SKILL.md'), ['recorded-delegate']);
  assert.deepEqual(codes('references/openplanr-cli.md'), ['recorded-delegate']);
  assert.deepEqual(codes('references/native-commands.md'), [
    'claude-process',
    'codex-sandbox',
    'cursor-sandbox',
    'permission-bypass',
    'recorded-delegate',
  ]);
});

test('an agent of the Claude build is a listed role or has only file tools', () => {
  const codes = (name, tools, folder = 'agents') =>
    inspectHostBundle(
      [
        {
          path: `${folder}/${name}.md`,
          bytes: Buffer.from(`---\nname: ${name}\n${tools}---\nBody.\n`),
          mode: 0o644,
        },
      ],
      { host: 'claude' },
    ).findings.map(({ code }) => code);
  assert.deepEqual([...ROLE_AGENTS].sort(), [...EXPECTED_ROLE_IDS].sort());
  assert.deepEqual(codes('planr-backend', ''), []);
  assert.deepEqual(codes('planr-delegate-worker', 'tools: Read, Glob, Grep, Edit, Write\n'), []);
  for (const tools of [
    '',
    'tools:\n',
    'tools: Read, Bash\n',
    'tools: Read, Agent\n',
    'tools: "*"\n',
    'tools: Read\ntools: Bash\n',
    'tools: Read\nmcpServers: [x]\n',
  ])
    assert.deepEqual(codes('planr-delegate-worker', tools), ['agent-tools'], tools);
  assert.deepEqual(codes('planr-backend', '', 'agents/sub'), ['agent-tools']);
  assert.deepEqual(codes('planr-backend', 'mcpServers: [x]\n'), ['agent-tools']);
});

test('each reintroduced offender under skills/ fails the boundary check on its own', (t) => {
  const offenders = [
    ['skills/sync/scripts/sync.mjs', 'export {};\n', 'type-not-allowed'],
    ['skills/sync/references/run.md', '#!/usr/bin/env node\n', 'shebang'],
    ['skills/sync/package.json', '{"name":"sync"}\n', 'package-manager-file'],
    [
      'skills/sync/references/launch.md',
      'Run `npx -y openplanr@latest sync tracker`.\n',
      'unpinned-launcher',
    ],
  ];
  for (const [path, content, code] of offenders) {
    const result = spawnSync(
      process.execPath,
      [checker, '--host', 'claude', '--plugin-root', writeBundle(t, [...clean, [path, content]])],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 1, `${path}: ${result.stdout}`);
    assert.match(result.stderr, new RegExp(`${path.replaceAll('.', '\\.')} \\[${code}\\]`, 'u'));
  }
});

test('marketplace plugin entries carry only listing keys', () => {
  const entry = { name: 'planr', source: './plugins/planr', version: '1.0.0', strict: true };
  const codes = (plugins) =>
    inspectMarketplaceManifest({ name: 'openplanr', plugins }).findings.map(
      ({ code, path }) => `${code} ${path}`,
    );
  assert.deepEqual(codes([{ ...entry, description: 'Planr.' }]), []);
  for (const key of ['hooks', 'mcpServers', 'lspServers', 'commands', 'agents', 'skills'])
    assert.deepEqual(
      codes([{ ...entry, [key]: {} }]),
      ['marketplace-entry-key .claude-plugin/marketplace.json'],
      key,
    );
  assert.deepEqual(codes([{ ...entry, strict: false }]), [
    'marketplace-entry-key .claude-plugin/marketplace.json',
  ]);
});

test('the Claude icon is a PNG source', () => {
  assert.match(CLAUDE_PLUGIN_ICON, /\.png$/u);
});

test('the boundary check fails a dirty bundle root and passes a clean one', (t) => {
  const run = (directory) =>
    spawnSync(process.execPath, [checker, '--host', 'claude', '--plugin-root', directory], {
      encoding: 'utf8',
    });
  const failed = run(writeBundle(t, dirty));
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stderr, /skills\/x\/scripts\/x\.mjs \[type-not-allowed\]/u);
  const passed = run(writeBundle(t, clean));
  assert.equal(passed.status, 0, passed.stderr);
});
