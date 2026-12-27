import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseDocument } from 'yaml';
import { registerShipCommand } from '../../src/cli/commands/ship.js';
import type { ShipCheck, ShipChecksResult } from '../../src/services/ship-checks/contract.js';
import { discoverShipChecks } from '../../src/services/ship-checks/discover.js';
import { compilerRootFiles } from '../../src/services/ship-checks/tsconfig-compiler.js';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Files = Record<string, string>;

function git(root: string, ...args: string[]): void {
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: root, stdio: 'ignore' },
  );
}

function write(root: string, files: Files): void {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
}

/** A git repository on `main` holding `base` in one commit, with `change` left in the working tree. */
function fixture(base: Files, change: Files = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'planr-ship-checks-'));
  roots.push(root);
  git(root, 'init', '-q', '-b', 'main');
  write(root, base);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  write(root, change);
  return root;
}

const byCommand = (result: ShipChecksResult, command: string): ShipCheck | undefined =>
  result.checks.find((check) => check.command === command);

const manifest = (scripts: Record<string, string>) =>
  JSON.stringify({ name: 'fixture', scripts }, null, 2);

const CI = `name: CI
on:
  pull_request:
  merge_group:
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - name: Build
        run: npm run build
  quality:
    runs-on: ubuntu-latest
    steps:
      - name: Lint
        run: npm run lint
      - name: Lint and fix
        run: npm run lint -- --fix
      - name: Migrations match the schema
        if: \${{ !cancelled() }}
        run: |
          npm run db:generate
          git diff --exit-code -- migrations
  suites:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        script: [test:unit, test:e2e]
    steps:
      - run: npm run \${{ matrix.script }}
      - run: echo "\${{ github.sha }}"
`;

const CI_BASE: Files = {
  '.github/workflows/ci.yml': CI,
  'package.json': manifest({
    build: 'tsc -p .',
    lint: 'biome check .',
    'db:generate': 'node scripts/generate.mjs',
    'test:unit': 'vitest run',
    'test:e2e': 'playwright test',
  }),
  'src/index.ts': 'export const value = 1;\n',
};

describe('openplanr ship checks discovery', () => {
  it('returns the versioned contract and identical bytes for the same state', async () => {
    const root = fixture(CI_BASE, { 'src/index.ts': 'export const value = 2;\n' });
    const first = await discoverShipChecks({ projectDir: root, tier: 'story' });
    const second = await discoverShipChecks({ projectDir: root, tier: 'story' });
    expect(first).toMatchObject({
      kind: 'openplanr-ship-checks',
      schemaVersion: '1.2.0',
      complete: true,
      tier: 'story',
      tierSource: 'flag',
      base: { ref: 'main' },
      task: null,
      changed: { planningOnly: false, files: [{ path: 'src/index.ts', status: 'modified' }] },
    });
    expect(Object.keys(first)).toEqual([
      'kind',
      'schemaVersion',
      'complete',
      'projectRoot',
      'tier',
      'tierSource',
      'base',
      'task',
      'changed',
      'checks',
      'requirements',
      'acceptance',
      'relatedTests',
      'coverage',
      'diagnostics',
    ]);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('keeps a multi-line run step verbatim as one entry with its origin', async () => {
    const root = fixture(CI_BASE, { 'src/index.ts': 'export const value = 2;\n' });
    const result = await discoverShipChecks({ projectDir: root, tier: 'story' });
    const step = byCommand(result, 'npm run db:generate\ngit diff --exit-code -- migrations');
    expect(step).toMatchObject({
      cwd: '.',
      tags: ['ci', 'multi-line', 'conditional'],
      condition: '${{ !cancelled() }}',
      sources: [
        {
          kind: 'ci',
          file: '.github/workflows/ci.yml',
          line: 22,
          job: 'quality',
          step: 'Migrations match the schema',
        },
      ],
    });
    expect(result.checks.some((check) => check.command === 'npm ci')).toBe(false);
  });

  it('merges a step that only calls a package script with that script, but not one with arguments', async () => {
    const root = fixture(CI_BASE, { 'src/index.ts': 'export const value = 2;\n' });
    const result = await discoverShipChecks({ projectDir: root, tier: 'story' });
    const lint = byCommand(result, 'npm run lint');
    expect(lint?.script).toEqual({ name: 'lint', workspace: null });
    expect(lint?.tags).toEqual(['ci', 'package-script', 'fallback']);
    expect(lint?.sources.map((source) => source.kind)).toEqual(['ci', 'package']);
    expect(byCommand(result, 'npm run lint -- --fix')?.tags).toEqual(['ci']);
  });

  it('expands a static matrix and flags other expressions for review', async () => {
    const root = fixture(CI_BASE, { 'src/index.ts': 'export const value = 2;\n' });
    const result = await discoverShipChecks({ projectDir: root, tier: 'story' });
    expect(byCommand(result, 'npm run test:unit')?.id).toBe('ci:ci.yml:suites:1[script=test:unit]');
    expect(byCommand(result, 'npm run test:e2e')?.id).toBe('ci:ci.yml:suites:1[script=test:e2e]');
    expect(byCommand(result, 'echo "${{ github.sha }}"')?.tags).toContain('needs-review');
  });

  it('lists the CI build first, and in the task tier only when build inputs change', async () => {
    const story = await discoverShipChecks({
      projectDir: fixture(CI_BASE, { 'src/index.ts': 'export const value = 2;\n' }),
      tier: 'story',
    });
    expect(story.checks[0]).toMatchObject({
      command: 'npm run build',
      tags: ['ci', 'package-script', 'build'],
    });

    const source = await discoverShipChecks({
      projectDir: fixture(CI_BASE, { 'src/index.ts': 'export const value = 2;\n' }),
      tier: 'task',
    });
    expect(byCommand(source, 'npm run build')).toBeUndefined();

    const tsconfig = await discoverShipChecks({
      projectDir: fixture(CI_BASE, { 'tsconfig.json': '{}\n' }),
      tier: 'task',
    });
    expect(tsconfig.checks[0]?.command).toBe('npm run build');

    const exportsChange = await discoverShipChecks({
      projectDir: fixture(CI_BASE, {
        'package.json': JSON.stringify({
          ...JSON.parse(CI_BASE['package.json'] ?? '{}'),
          exports: './dist/index.js',
        }),
      }),
      tier: 'task',
    });
    expect(exportsChange.checks[0]?.command).toBe('npm run build');
  });

  it('sets the working directory from step, job and workflow defaults in that order', async () => {
    const root = fixture(
      {
        '.github/workflows/ci.yml': `on: pull_request
defaults:
  run:
    working-directory: app
jobs:
  inherit:
    runs-on: x
    steps:
      - run: npm test
  job:
    runs-on: x
    defaults:
      run:
        working-directory: ./packages/core/
    steps:
      - run: npm test
      - working-directory: db
        run: npm test
`,
        'src/a.ts': 'export {};\n',
      },
      { 'src/a.ts': 'export const a = 1;\n' },
    );
    const result = await discoverShipChecks({ projectDir: root, tier: 'story' });
    expect(result.checks.map((check) => [check.id, check.cwd])).toEqual([
      ['ci:ci.yml:inherit:1', 'app'],
      ['ci:ci.yml:job:1', 'packages/core'],
      ['ci:ci.yml:job:2', 'db'],
    ]);
  });

  it('applies pull-request path filters in the story tier and not in the push tier', async () => {
    const root = fixture(
      {
        '.github/workflows/docs.yml': `on:
  pull_request:
    paths: ['docs/**']
jobs:
  docs:
    runs-on: x
    steps:
      - run: node scripts/check-docs.mjs
`,
        '.github/workflows/nightly.yml': `on:
  schedule:
    - cron: '0 0 * * *'
jobs:
  nightly:
    runs-on: x
    steps:
      - run: node scripts/nightly.mjs
`,
        'src/a.ts': 'export {};\n',
      },
      { 'src/a.ts': 'export const a = 1;\n' },
    );
    const story = await discoverShipChecks({ projectDir: root, tier: 'story' });
    expect(byCommand(story, 'node scripts/check-docs.mjs')).toBeUndefined();
    const push = await discoverShipChecks({ projectDir: root, tier: 'push' });
    expect(byCommand(push, 'node scripts/check-docs.mjs')).toBeDefined();
    expect(byCommand(push, 'node scripts/nightly.mjs')).toBeUndefined();
    expect(push.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'WORKFLOW_NOT_IN_TIER',
        path: '.github/workflows/nightly.yml',
      }),
    );
  });

  it('reads Test Requirements into checks, prose requirements and acceptance IDs', async () => {
    const task = `# T-001

## Test Requirements

- AC-001: the parser rejects an empty file.
- \`vitest run src/parser.test.ts\`
- \`tsc --noEmit -p tsconfig.test.json\` (AC-002)
- fixturectl verify --strict

## Definition of Done
- \`npm run never-listed\`
`;
    const root = fixture(
      {
        '.gitignore': 'node_modules/\n',
        'node_modules/.bin/fixturectl': '#!/bin/sh\n',
        'tasks/T-001.md': task,
        'src/a.ts': 'export {};\n',
      },
      { 'src/a.ts': 'export const a = 1;\n' },
    );
    const result = await discoverShipChecks({ projectDir: root, task: 'tasks/T-001.md' });
    expect(result.task).toEqual({ path: 'tasks/T-001.md' });
    expect(
      result.checks
        .filter((check) => check.tags.includes('task'))
        .map((check) => [check.command, check.acceptanceIds]),
    ).toEqual([
      ['vitest run src/parser.test.ts', []],
      ['tsc --noEmit -p tsconfig.test.json', ['AC-002']],
      ['fixturectl verify --strict', []],
    ]);
    expect(result.requirements).toEqual([
      {
        kind: 'prose',
        text: 'AC-001: the parser rejects an empty file.',
        acceptanceIds: ['AC-001'],
      },
    ]);
    expect(result.acceptance).toEqual(['AC-001', 'AC-002']);
    expect(byCommand(result, 'npm run never-listed')).toBeUndefined();
  });

  it('lists existing tests that mention a name the change exports', async () => {
    const root = fixture(
      {
        'src/widget.ts': 'export const other = 1;\n',
        'tests/widget.test.ts': "import { parseWidget } from '../src/widget';\n",
        'tests/unrelated.test.ts': 'const parseWidgetry = 1;\n',
      },
      { 'src/widget.ts': 'export const other = 1;\nexport function parseWidget() {}\n' },
    );
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.relatedTests).toEqual([
      { name: 'parseWidget', kind: 'export', files: ['tests/widget.test.ts'] },
    ]);
  });

  it('selects the planning tier for a .planr-only change', async () => {
    const root = fixture(
      {
        '.planr/specs/SPEC-001-x/SPEC-001-x.md': '# x\n',
        '.github/workflows/ci.yml': CI,
        'package.json': CI_BASE['package.json'] ?? '',
      },
      { '.planr/specs/SPEC-001-x/SPEC-001-x.md': '# x, edited\n' },
    );
    const result = await discoverShipChecks({ projectDir: root });
    expect(result).toMatchObject({
      tier: 'planning',
      tierSource: 'auto',
      changed: { planningOnly: true },
    });
    expect(result.checks.map((check) => [check.command, check.tags])).toEqual([
      ['openplanr spec sync --dry-run', ['planning', 'report-only']],
      ['openplanr sync --dry-run', ['planning', 'report-only']],
    ]);
    const story = await discoverShipChecks({ projectDir: root, tier: 'story' });
    expect(byCommand(story, 'openplanr sync --dry-run')).toBeDefined();
    expect(story.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'PLANNING_ONLY_CHANGE' }),
    );
  });

  it('reads husky hooks as shell and marks tracked-only checks', async () => {
    const root = fixture(
      {
        '.husky/pre-commit':
          '#!/usr/bin/env sh\n. "$(dirname -- "$0")/_/husky.sh"\n\n# staged files only\nnpx lint-staged\nnpm run \\\n  typecheck\n',
        '.husky/pre-push': 'npm test\n',
        '.lintstagedrc.json': '{ "*.ts": "biome check --write" }\n',
        'scripts/check-paths.mjs': "execFileSync('git', ['ls-files', '-z']);\n",
        'package.json': manifest({
          typecheck: 'tsc --noEmit',
          test: 'vitest run',
          'check:paths': 'node scripts/check-paths.mjs',
        }),
        '.github/workflows/ci.yml':
          'on: pull_request\njobs:\n  paths:\n    runs-on: x\n    steps:\n      - run: npm run check:paths\n',
        'src/a.ts': 'export {};\n',
      },
      { 'src/a.ts': 'export const a = 1;\n' },
    );
    const task = await discoverShipChecks({ projectDir: root, tier: 'task' });
    const hooks = task.checks.filter((check) => check.tags.includes('hook'));
    expect(hooks.map((check) => [check.command, check.sources[0]?.line])).toEqual([
      ['npx lint-staged', 5],
      ['npm run typecheck', 6],
    ]);
    expect(byCommand(task, 'npx lint-staged')).toMatchObject({
      scope: 'tracked-only',
      scopeReason: expect.stringContaining('lint-staged'),
    });
    expect(byCommand(task, 'npm test')).toBeUndefined();

    const push = await discoverShipChecks({ projectDir: root, tier: 'push' });
    expect(byCommand(push, 'npm test')?.sources[0]).toMatchObject({
      kind: 'hook',
      hook: 'pre-push',
    });
    expect(byCommand(push, 'npm run check:paths')).toMatchObject({
      scope: 'tracked-only',
      scopeReason: expect.stringContaining('scripts/check-paths.mjs'),
    });
    expect(byCommand(push, 'npm run typecheck')?.scope).toBe('worktree');
  });

  it('reports an invalid workflow as an error and marks the result incomplete', async () => {
    const root = fixture(
      {
        '.github/workflows/broken.yml': 'on: pull_request\njobs: [\n',
        '.github/workflows/ok.yml':
          'on: pull_request\njobs:\n  ok:\n    runs-on: x\n    steps:\n      - run: node check.mjs\n',
        'src/a.ts': 'export {};\n',
      },
      { 'src/a.ts': 'export const a = 1;\n' },
    );
    const result = await discoverShipChecks({ projectDir: root, tier: 'story' });
    expect(result.complete).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'WORKFLOW_INVALID',
        severity: 'error',
        path: '.github/workflows/broken.yml',
      }),
    );
    expect(byCommand(result, 'node check.mjs')).toBeDefined();
  });

  it('rejects a missing task file', async () => {
    const root = fixture({ 'src/a.ts': 'export {};\n' });
    await expect(
      discoverShipChecks({ projectDir: root, task: 'missing.md' }),
    ).rejects.toMatchObject({
      code: 'E_SHIP_CHECKS_TASK_NOT_FOUND',
    });
  });

  it("lists every non-install run step of this repository's CI workflow in the push tier", async () => {
    const repository = fileURLToPath(new URL('../../../../', import.meta.url));
    const workflow = '.github/workflows/ci.yml';
    const document = parseDocument(readFileSync(join(repository, workflow), 'utf8')).toJS() as {
      jobs: Record<string, { steps?: { run?: string }[] }>;
    };
    const expected = Object.values(document.jobs)
      .flatMap((job) => job.steps ?? [])
      .filter((step) => typeof step.run === 'string' && step.run.trim() !== 'npm ci').length;
    const result = await discoverShipChecks({ projectDir: repository, tier: 'push' });
    const steps = new Set(
      result.checks.flatMap((check) =>
        check.sources
          .filter((source) => source.file === workflow)
          .map((source) => `${source.job}:${source.line}`),
      ),
    );
    expect(steps.size).toBe(expected);
  });
});

const codes = (result: ShipChecksResult): string[] => result.diagnostics.map(({ code }) => code);

const LINT_STAGED: Files = {
  '.husky/pre-commit': 'npx lint-staged\n',
  'src/index.ts': 'export const value = 1;\n',
};

/** Links the workspace's own TypeScript into a fixture so the project resolves it. */
function withTypeScript(root: string): string {
  const source = dirname(createRequire(import.meta.url).resolve('typescript/package.json'));
  mkdirSync(join(root, 'node_modules'), { recursive: true });
  symlinkSync(source, join(root, 'node_modules/typescript'), 'dir');
  return root;
}

/** What the stand-in compiler prints for one tsconfig; `ROOT` becomes the project path. */
type Replay = {
  listing?: string;
  showConfig?: string;
  stderr?: string;
  status?: number;
  showStatus?: number;
  /** An output option the tsconfig sets, which acts unless the arguments override it. */
  sets?: string;
  /** Another tsconfig whose `tsc` must be running first. */
  after?: string;
};

/**
 * Installs a `typescript` with the exports of 7.0.2: no compiler API, only a `tsc` program. It
 * replays recorded output and, like the real one, refuses arguments it does not know.
 */
function withCompiler(root: string, replays: Record<string, Replay | 'hang'>): string {
  write(root, {
    'node_modules/typescript/package.json': JSON.stringify({
      name: 'typescript',
      version: '7.0.2',
      type: 'module',
      exports: { './package.json': './package.json', '.': './lib/version.cjs' },
      bin: { tsc: './bin/tsc' },
    }),
    'node_modules/typescript/lib/version.cjs':
      "module.exports = { version: '7.0.2', versionMajorMinor: '7.0' };\n",
    'node_modules/typescript/replays.json': JSON.stringify(replays),
    'node_modules/typescript/bin/tsc': `#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative } from 'node:path';
const [project, config, ...flags] = process.argv.slice(2);
const listed = ['--listFilesOnly', '--noResolve', '--types', '', '--pretty', 'false'];
const known = { '--explainFiles': 'false', '--diagnostics': 'false', '--extendedDiagnostics': 'false', '--traceResolution': 'false', '--generateTrace': 'null' };
const overrides = flags.slice(listed.length);
const listing = JSON.stringify(flags.slice(0, listed.length)) === JSON.stringify(listed) &&
  overrides.every((value, index) => index % 2 === 0 ? value in known : value === known[overrides[index - 1]]);
const showConfig = JSON.stringify(flags) === JSON.stringify(['--showConfig']);
if (project !== '-p' || !isAbsolute(config ?? '') || (!listing && !showConfig)) {
  console.log("error TS5023: Unknown compiler option '" + flags.join(' ') + "'.");
  process.exit(1);
}
const root = process.cwd();
const name = relative(root, config).replaceAll('\\\\', '/');
appendFileSync(new URL('../calls.log', import.meta.url), name + ' ' + flags[0] + '\\n');
const replay = JSON.parse(readFileSync(new URL('../replays.json', import.meta.url), 'utf8'))[name];
if (replay === undefined) throw new Error('No recorded output for ' + name);
if (replay === 'hang') {
  process.on('SIGTERM', () => {});
  writeFileSync(new URL('../' + name + '.pid', import.meta.url), String(process.pid));
  setTimeout(() => {}, 4000);
} else {
  while (replay.after !== undefined && !existsSync(new URL('../' + replay.after + '.pid', import.meta.url)))
    await new Promise((resolve) => setTimeout(resolve, 20));
  if (listing && replay.sets !== undefined && !overrides.includes('--' + replay.sets)) {
    if (replay.sets === 'generateTrace') writeFileSync('trace.json', '[]');
    else console.log('Files:              83');
  }
  const text = (showConfig ? replay.showConfig : replay.listing) ?? '';
  process.stdout.write(text.replaceAll('ROOT', root.replaceAll('\\\\', '/')));
  process.stderr.write(replay.stderr ?? '');
  process.exitCode = showConfig ? (replay.showStatus ?? 0) : (replay.status ?? (text.includes('error TS') ? 1 : 0));
}
`,
  });
  return root;
}

/** A missing-file error as the compiler places it: where `at` starts in the one-line `config`. */
const notFound = (path: string, config: string, at: string, target: string): string =>
  `${path}(1,${config.indexOf(at) + 1}): error TS6053: File '${target}' not found.\n`;

/** Whether the hanging `tsc` of this tsconfig still runs. */
function isRunning(root: string, config: string): boolean {
  const pid = readFileSync(join(root, `node_modules/typescript/${config}.pid`), 'utf8');
  try {
    return process.kill(Number(pid), 0);
  } catch {
    return false;
  }
}

const compilerCalls = (root: string): string[] =>
  readFileSync(join(root, 'node_modules/typescript/calls.log'), 'utf8').trim().split('\n').sort();

const TS_BASE: Files = {
  '.gitignore': 'node_modules\n',
  'tsconfig.json': JSON.stringify({ include: ['src'] }),
  'src/index.ts': 'export const value = 1;\n',
};

describe('openplanr ship checks coverage', () => {
  it('names untracked files that tracked-only checks cannot see', async () => {
    const root = fixture(LINT_STAGED, { 'src/new.ts': 'export {};\n' });
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.coverage.trackedOnly).toEqual({
      checks: ['hook:pre-commit:1'],
      unseen: ['src/new.ts'],
    });
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'UNTRACKED_NOT_SEEN',
        severity: 'warning',
        message: expect.stringMatching(/src\/new\.ts.*git add -N/u),
      }),
    );
  });

  it('stops reporting a new file once it is staged or marked intent-to-add', async () => {
    for (const args of [['add'], ['add', '-N']]) {
      const root = fixture(LINT_STAGED, { 'src/new.ts': 'export {};\n' });
      git(root, ...args, 'src/new.ts');
      const result = await discoverShipChecks({ projectDir: root });
      expect(result.coverage.trackedOnly.unseen).toEqual([]);
      expect(codes(result)).not.toContain('UNTRACKED_NOT_SEEN');
    }
  });

  it('reports nothing unseen when no check is tracked-only', async () => {
    const root = fixture(CI_BASE, { 'src/new.ts': 'export {};\n' });
    const result = await discoverShipChecks({ projectDir: root, tier: 'story' });
    expect(result.coverage.trackedOnly).toEqual({ checks: [], unseen: [] });
    expect(codes(result)).not.toContain('UNTRACKED_NOT_SEEN');
  });

  it('follows a script file one level deep to find a tracked-only check', async () => {
    const root = fixture(
      {
        '.github/workflows/ci.yml':
          'on: pull_request\njobs:\n  paths:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm run check:paths\n',
        'package.json': manifest({ 'check:paths': 'node scripts/paths.mjs' }),
        'scripts/paths.mjs': "execFileSync('git', ['ls-files']);\n",
      },
      { 'docs/new.md': '# New\n' },
    );
    const result = await discoverShipChecks({ projectDir: root, tier: 'story' });
    expect(result.coverage.trackedOnly.unseen).toEqual(['docs/new.md']);
    expect(result.coverage.trackedOnly.checks).toHaveLength(1);
  });

  it('lists new TypeScript files that no tsconfig includes', async () => {
    const root = withTypeScript(
      fixture(TS_BASE, { 'src/b.ts': 'export {};\n', 'tests/a.test.ts': 'export {};\n' }),
    );
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.coverage.typescript).toEqual({
      tsconfigs: ['tsconfig.json'],
      uncovered: ['tests/a.test.ts'],
    });
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'TS_NOT_COVERED',
        severity: 'warning',
        message: expect.stringContaining('tests/a.test.ts'),
      }),
    );
  });

  it('lists a staged new TypeScript file that no tsconfig includes', async () => {
    const root = withTypeScript(fixture(TS_BASE, { 'tests/a.test.ts': 'export {};\n' }));
    git(root, 'add', 'tests/a.test.ts');
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.changed.files).toContainEqual({ path: 'tests/a.test.ts', status: 'added' });
    expect(result.coverage.typescript?.uncovered).toEqual(['tests/a.test.ts']);
  });

  it('reports a broken extends and does not count its fallback files as covered', async () => {
    const root = withTypeScript(
      fixture(
        {
          '.gitignore': 'node_modules\n',
          'tsconfig.base.json': JSON.stringify({ include: ['src'] }),
          'tsconfig.json': JSON.stringify({ extends: './tsconfig.bse.json' }),
          'src/index.ts': 'export const value = 1;\n',
        },
        { 'tests/a.test.ts': 'export {};\n' },
      ),
    );
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.coverage.typescript?.uncovered).toEqual(['tests/a.test.ts']);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'TSCONFIG_ERROR',
        severity: 'warning',
        path: 'tsconfig.json',
        message: expect.stringContaining('tsconfig.bse.json'),
      }),
    );
  });

  it('warns about a tsconfig that is not valid JSON', async () => {
    const root = withTypeScript(
      fixture(
        { ...TS_BASE, 'tsconfig.test.json': '{\n  "include": [\n' },
        { 'src/b.ts': 'export {};\n' },
      ),
    );
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'TSCONFIG_UNREADABLE',
        severity: 'warning',
        path: 'tsconfig.test.json',
      }),
    );
    expect(result.coverage.typescript?.uncovered).toEqual([]);
  });

  it('matches files that a tsconfig reaches through a symlinked directory', async () => {
    const root = withTypeScript(fixture(TS_BASE, { 'real/n.ts': 'export {};\n' }));
    symlinkSync('../real', join(root, 'src/linked'), 'dir');
    git(root, 'add', 'src/linked');
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.coverage.typescript?.uncovered).toEqual([]);
  });

  it('counts files reached through extends, files and project references', async () => {
    const root = withTypeScript(
      fixture(
        {
          '.gitignore': 'node_modules\n',
          'tsconfig.base.json':
            '{\n  // shared options\n  "compilerOptions": { "strict": true },\n  "include": ["src"],\n}\n',
          'tsconfig.json': JSON.stringify({
            extends: './tsconfig.base.json',
            files: ['scripts/tool.ts'],
            references: [{ path: './config/test.json' }],
          }),
          'config/test.json': JSON.stringify({ include: ['../tests'] }),
          'scripts/tool.ts': 'export {};\n',
        },
        { 'tests/a.test.ts': 'export {};\n', '.planr/tool.ts': 'export {};\n' },
      ),
    );
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.coverage.typescript?.uncovered).toEqual([]);
    expect(codes(result)).not.toContain('TS_NOT_COVERED');
  });

  it('skips the tsconfig scan when the change adds no TypeScript file', async () => {
    const root = withTypeScript(fixture(TS_BASE, { 'src/index.ts': 'export const value = 2;\n' }));
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.coverage.typescript).toEqual({ tsconfigs: [], uncovered: [] });
  });

  it('returns null TypeScript coverage when the project cannot resolve typescript', async () => {
    const root = fixture(TS_BASE, { 'src/b.ts': 'export {};\n' });
    const result = await discoverShipChecks({ projectDir: root });
    expect(result.coverage.typescript).toBeNull();
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'TYPESCRIPT_UNAVAILABLE', severity: 'info' }),
    );
  });
});

const LIBRARY: Files = {
  'package.json': JSON.stringify({ name: 'monorepo', private: true, workspaces: ['packages/*'] }),
  'packages/lib/package.json': JSON.stringify({
    name: 'lib',
    version: '1.0.0',
    files: ['src'],
    scripts: { prepack: "node -e \"require('fs').writeFileSync('prepack-ran', '')\"" },
  }),
  'packages/lib/src/index.js': 'module.exports = 1;\n',
  'packages/app/package.json': JSON.stringify({ name: 'app', private: true }),
};

const packChecks = (result: ShipChecksResult): ShipCheck[] =>
  result.checks.filter((check) => check.tags.includes('package-contents'));

describe('openplanr ship checks coverage without a compiler API', () => {
  const LIB = '/opt/typescript/lib/lib.d.ts\n';
  const coverage = (root: string) => discoverShipChecks({ projectDir: root });
  const tsconfigDiagnostics = (result: ShipChecksResult) =>
    result.diagnostics.filter(({ code }) => /^(?:TS|TYPESCRIPT)/u.test(code));

  it('lists new TypeScript files that no tsconfig includes, and only those', async () => {
    const root = withCompiler(
      fixture(TS_BASE, {
        'src/b.ts': 'export {};\n',
        'src/c.mts': 'export {};\n',
        'tests/a.test.ts': 'export {};\n',
      }),
      { 'tsconfig.json': { listing: `${LIB}ROOT/src/b.ts\nROOT/src/c.mts\nROOT/src/index.ts\n` } },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript).toEqual({
      tsconfigs: ['tsconfig.json'],
      uncovered: ['tests/a.test.ts'],
    });
    expect(tsconfigDiagnostics(result)).toEqual([
      expect.objectContaining({ code: 'TS_NOT_COVERED', severity: 'warning' }),
    ]);
    expect(compilerCalls(root)).toEqual(['tsconfig.json --listFilesOnly']);
  });

  it.each([
    ['src/bad.ts', 'error TS1134: Variable declaration expected.'],
    ['src/fixtures/tsconfig.json', "error TS1005: ']' expected."],
  ])('ignores a syntax error in the source file %s', async (path, error) => {
    const include = ['src', 'src/fixtures/*.json'];
    const base = { ...TS_BASE, 'tsconfig.json': JSON.stringify({ include }) };
    const root = withCompiler(fixture(base, { [path]: '{ [', 'src/b.ts': 'export {};\n' }), {
      'tsconfig.json': {
        listing: `${path}(1,14): ${error}\n${LIB}ROOT/${path}\nROOT/src/b.ts\nROOT/src/index.ts\n`,
      },
      'src/fixtures/tsconfig.json': { listing: `${path}(1,14): ${error}\n` },
    });
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual([]);
    expect(tsconfigDiagnostics(result).map((entry) => entry.path)).not.toContain('tsconfig.json');
  });

  it.each([
    ["tsconfig.test.json(3,1): error TS1005: ']' expected."],
    ['tsconfig.test.json(2,14): error TS1136: Property assignment expected.'],
  ])('drops the files of a tsconfig with a syntax error: %s', async (error) => {
    const root = withCompiler(
      fixture(
        { ...TS_BASE, 'tsconfig.test.json': '{\n  "include": ["tests"\n' },
        { 'tests/a.test.ts': 'export {};\n' },
      ),
      {
        'tsconfig.json': { listing: 'ROOT/src/index.ts\n' },
        'tsconfig.test.json': { listing: `${error}\nROOT/tests/a.test.ts\n` },
      },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual(['tests/a.test.ts']);
    expect(tsconfigDiagnostics(result)).toEqual([
      expect.objectContaining({
        code: 'TSCONFIG_UNREADABLE',
        severity: 'warning',
        path: 'tsconfig.test.json',
      }),
      expect.objectContaining({ code: 'TS_NOT_COVERED' }),
    ]);
  });

  it.each([
    ['a missing file', "error TS5083: Cannot read file 'ROOT/tsconfig.bse.json'."],
    ['a missing package', "tsconfig.json(1,12): error TS6053: File '@tsconfig/nope' not found."],
    ['broken JSON in the base', "tsconfig.base.json(3,1): error TS1005: ']' expected."],
    ['a cycle', 'error TS18000: Circularity detected while resolving configuration: {0}'],
  ])('drops the fallback files of an extends that fails: %s', async (_name, error) => {
    const base = { ...TS_BASE, 'tsconfig.json': '{"extends":"@tsconfig/nope"}' };
    const root = withCompiler(fixture(base, { 'tests/a.test.ts': 'export {};\n' }), {
      'tsconfig.json': { listing: `${error}\nROOT/src/index.ts\nROOT/tests/a.test.ts\n` },
    });
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual(['tests/a.test.ts']);
    expect(tsconfigDiagnostics(result)).toEqual([
      expect.objectContaining({
        code: 'TSCONFIG_ERROR',
        severity: 'warning',
        path: 'tsconfig.json',
      }),
      expect.objectContaining({ code: 'TS_NOT_COVERED' }),
    ]);
  });

  it('reports a tsconfig it may not read, and still checks the others', async () => {
    const root = withCompiler(
      fixture(
        { ...TS_BASE, 'tsconfig.locked.json': '{}\n' },
        { 'src/b.ts': 'export {};\n', 'tests/a.test.ts': 'export {};\n' },
      ),
      {
        'tsconfig.json': { listing: 'ROOT/src/b.ts\nROOT/src/index.ts\n' },
        'tsconfig.locked.json': {
          listing: "error TS5083: Cannot read file 'ROOT/tsconfig.locked.json'.\n",
          status: 2,
        },
      },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual(['tests/a.test.ts']);
    expect(tsconfigDiagnostics(result)).toEqual([
      expect.objectContaining({ code: 'TSCONFIG_UNREADABLE', path: 'tsconfig.locked.json' }),
      expect.objectContaining({ code: 'TS_NOT_COVERED' }),
    ]);
  });

  it('reads a tsconfig in a merge conflict once', async () => {
    const root = fixture(TS_BASE);
    git(root, 'switch', '-q', '-c', 'side');
    write(root, { 'tsconfig.json': '{ "include": ["side"] }\n' });
    git(root, 'commit', '-q', '-a', '-m', 'side');
    git(root, 'switch', '-q', 'main');
    write(root, { 'tsconfig.json': '{ "include": ["main"] }\n' });
    git(root, 'commit', '-q', '-a', '-m', 'main');
    expect(() => git(root, 'merge', 'side')).toThrow();
    write(root, { 'tests/a.test.ts': 'export {};\n' });
    withCompiler(root, {
      'tsconfig.json': {
        listing: 'tsconfig.json(1,1): error TS1185: Merge conflict marker encountered.\n',
      },
    });
    const result = await coverage(root);
    expect(compilerCalls(root)).toEqual(['tsconfig.json --listFilesOnly']);
    expect(tsconfigDiagnostics(result).map(({ code }) => code)).toEqual([
      'TSCONFIG_UNREADABLE',
      'TS_NOT_COVERED',
    ]);
  });

  it('reports a tsconfig that matches no file', async () => {
    const root = withCompiler(fixture(TS_BASE, { 'tests/a.test.ts': 'export {};\n' }), {
      'tsconfig.json': {
        listing:
          "error TS18003: No inputs were found in config file 'ROOT/tsconfig.json'. Specified 'include' paths were '[\"src\"]' and 'exclude' paths were '[]'.\n",
      },
    });
    const result = await coverage(root);
    expect(codes(result)).toContain('TSCONFIG_ERROR');
    expect(result.coverage.typescript?.uncovered).toEqual(['tests/a.test.ts']);
  });

  it('stays silent about option errors and missing files, and keeps the coverage', async () => {
    const root = withCompiler(fixture(TS_BASE, { 'src/b.ts': 'export {};\n' }), {
      'tsconfig.json': {
        listing: [
          "error TS6053: File 'ROOT/src/gone.ts' not found.",
          '  The file is in the program because:',
          "    Part of 'files' list in tsconfig.json",
          "tsconfig.json(1,21): error TS5102: Option 'baseUrl' has been removed. Please remove it from your configuration.",
          "tsconfig.json(1,40): error TS5096: Option 'allowImportingTsExtensions' can only be used when one of 'noEmit', 'emitDeclarationOnly', or 'rewriteRelativeImportExtensions' is set.",
          'ROOT/src/b.ts',
          '',
        ].join('\n'),
      },
    });
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual([]);
    expect(tsconfigDiagnostics(result)).toEqual([]);
  });

  it.each([
    ['explainFiles'],
    ['diagnostics'],
    ['extendedDiagnostics'],
    ['traceResolution'],
    ['generateTrace'],
  ])('reads a tsconfig that sets %s, and writes no file', async (option) => {
    const config = JSON.stringify({ compilerOptions: { [option]: true }, include: ['src'] });
    const root = withCompiler(
      fixture({ ...TS_BASE, 'tsconfig.json': config }, { 'tests/a.test.ts': 'export {};\n' }),
      { 'tsconfig.json': { listing: 'ROOT/src/index.ts\n', sets: option } },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual(['tests/a.test.ts']);
    expect(existsSync(join(root, 'trace.json'))).toBe(false);
  });

  it('follows references one level deep and tells a missing one from a missing extends', async () => {
    const files = {
      '.gitignore': 'node_modules\n',
      'config/lib.json': JSON.stringify({ references: [{ path: './deeper.json' }] }),
      'config/deeper.json': '{}\n',
    };
    const references = [{ path: './config/lib.json' }, { path: './gone.json' }];
    const missingReference = (config: string): string =>
      notFound('tsconfig.json', config, '{"path":"./gone.json"}', 'ROOT/gone.json');
    const solution = JSON.stringify({ references });
    const replays = {
      'tsconfig.json': {
        listing: `${missingReference(solution)}ROOT/src/b.ts\n`,
        showConfig: JSON.stringify({ compilerOptions: {}, references }),
      },
      'config/lib.json': {
        listing: 'ROOT/tests/a.test.ts\n',
        showConfig: JSON.stringify({ references: [{ path: './deeper.json' }] }),
      },
    };
    const change = { 'src/b.ts': 'export {};\n', 'tests/a.test.ts': 'export {};\n' };
    const root = withCompiler(fixture({ ...files, 'tsconfig.json': solution }, change), replays);
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual([]);
    expect(tsconfigDiagnostics(result)).toEqual([]);
    expect(compilerCalls(root)).toEqual([
      'config/lib.json --listFilesOnly',
      'config/lib.json --showConfig',
      'tsconfig.json --listFilesOnly',
      'tsconfig.json --showConfig',
    ]);

    const extended = JSON.stringify({ extends: './nope', references });
    const broken = withCompiler(fixture({ ...files, 'tsconfig.json': extended }, change), {
      ...replays,
      'tsconfig.json': {
        ...replays['tsconfig.json'],
        listing: `${notFound('tsconfig.json', extended, '"./nope"', './nope')}${missingReference(extended)}ROOT/src/b.ts\n`,
      },
    });
    const failed = await coverage(broken);
    expect(failed.coverage.typescript?.uncovered).toEqual(['src/b.ts']);
    expect(failed.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'TSCONFIG_ERROR',
        message: expect.stringContaining('./nope'),
      }),
    );
  });

  it('keeps the coverage of every project above one with a missing reference', async () => {
    const project = (reference: string): string =>
      JSON.stringify({
        compilerOptions: { composite: true },
        include: ['src'],
        references: [{ path: reference }],
      });
    const core = project('../gone');
    const missing = notFound('core/tsconfig.json', core, '{"path"', 'ROOT/gone');
    const replay = (name: string, reference: string): Replay => ({
      listing: `${missing}ROOT/${name}/src/new.ts\n`,
      showConfig: JSON.stringify({ files: ['./src/new.ts'], references: [{ path: reference }] }),
    });
    const root = withCompiler(
      fixture(
        {
          '.gitignore': 'node_modules\n',
          'app/tsconfig.json': project('../lib'),
          'lib/tsconfig.json': project('../core'),
          'core/tsconfig.json': core,
        },
        {
          'app/src/new.ts': 'export {};\n',
          'lib/src/new.ts': 'export {};\n',
          'core/src/new.ts': 'export {};\n',
        },
      ),
      {
        'app/tsconfig.json': replay('app', '../lib'),
        'lib/tsconfig.json': replay('lib', '../core'),
        'core/tsconfig.json': replay('core', '../gone'),
      },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual([]);
    expect(tsconfigDiagnostics(result)).toEqual([]);
  });

  it.each([
    ['a package, in the base', '{"extends":"@x/none"}', '@x/none'],
    ['an absolute path, in the base', '{"extends":"/x/none"}', '/x/none'],
  ])('drops the coverage when an extends names a missing file: %s', async (_name, base, target) => {
    const root = withCompiler(
      fixture(
        {
          ...TS_BASE,
          'tsconfig.json': '{"extends":"./config/base.json"}',
          'config/base.json': base,
        },
        { 'src/b.ts': 'export {};\n' },
      ),
      {
        'tsconfig.json': {
          listing: `${notFound('config/base.json', base, `"${target}"`, target)}ROOT/src/b.ts\n`,
        },
      },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual(['src/b.ts']);
    expect(tsconfigDiagnostics(result)).toEqual([
      expect.objectContaining({ code: 'TSCONFIG_ERROR', path: 'tsconfig.json' }),
      expect.objectContaining({ code: 'TS_NOT_COVERED' }),
    ]);
  });

  it.each([['relative'], ['absolute']])(
    'drops the coverage when a missing %s extends is also a missing reference',
    async (kind) => {
      const root = fixture(TS_BASE, { 'src/b.ts': 'export {};\n' });
      const target = kind === 'absolute' ? join(realpathSync(root), 'nope') : './nope';
      const references = [{ path: './nope' }];
      const config = JSON.stringify({ extends: target, references });
      write(root, { 'tsconfig.json': config });
      withCompiler(root, {
        'tsconfig.json': {
          listing: `${notFound('tsconfig.json', config, JSON.stringify(target), target)}${notFound('tsconfig.json', config, '{"path"', 'ROOT/nope')}ROOT/src/b.ts\n`,
          showConfig: JSON.stringify({ references, files: ['./src/b.ts'] }),
        },
      });
      const result = await coverage(root);
      expect(result.coverage.typescript?.uncovered).toEqual(['src/b.ts']);
      expect(tsconfigDiagnostics(result).map(({ code }) => code)).toEqual([
        'TSCONFIG_ERROR',
        'TS_NOT_COVERED',
      ]);
    },
  );

  it('counts files that the listing leaves to a referenced project', async () => {
    const config = { include: ['src'], references: [{ path: './config/lib.json' }] };
    const library = { include: ['../lib'], references: [{ path: './deeper.json' }] };
    const root = withCompiler(
      fixture(
        {
          '.gitignore': 'node_modules\n',
          'tsconfig.json': JSON.stringify(config),
          'config/lib.json': JSON.stringify(library),
          'config/deeper.json': JSON.stringify({ include: ['../src', '../lib'] }),
        },
        { 'src/b.ts': 'export {};\n', 'lib/c.ts': 'export {};\n' },
      ),
      {
        'tsconfig.json': {
          listing: LIB,
          showConfig: JSON.stringify({ ...config, files: ['./src/b.ts'] }),
        },
        'config/lib.json': {
          listing: LIB,
          showConfig: JSON.stringify({ ...library, files: ['../lib/c.ts'] }),
        },
      },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual([]);
  });

  it('reads the tsconfig.json of a referenced directory that Git ignores', async () => {
    const references = [{ path: './gen' }];
    const root = withCompiler(
      fixture(
        {
          '.gitignore': 'node_modules\ngen\n',
          'tsconfig.json': JSON.stringify({ files: [], references }),
        },
        { 'gen/tsconfig.json': '{ "include": ["../src"] }\n', 'src/b.ts': 'export {};\n' },
      ),
      {
        'tsconfig.json': { showConfig: JSON.stringify({ references }) },
        'gen/tsconfig.json': { listing: 'ROOT/src/b.ts\n' },
      },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript).toEqual({ tsconfigs: ['tsconfig.json'], uncovered: [] });
  });

  it('follows references with a comment before the colon', async () => {
    const root = withCompiler(
      fixture(
        {
          '.gitignore': 'node_modules\n',
          'tsconfig.json':
            '{ "files": [], "references" /* all */ : [{ "path": "./config/lib.json" }] }',
          'config/lib.json': '{ "include": ["../src"] }\n',
        },
        { 'src/b.ts': 'export {};\n' },
      ),
      {
        'tsconfig.json': {
          showConfig: JSON.stringify({ references: [{ path: './config/lib.json' }] }),
        },
        'config/lib.json': { listing: 'ROOT/src/b.ts\n' },
      },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual([]);
  });

  it.each<[string, Replay, string]>([
    [
      'has no program for the platform',
      {
        status: 1,
        stderr:
          'file:///x/getExePath.js:52\n            throw new Error("x");\nError: Unable to resolve @typescript/typescript-aix-x64.\n',
      },
      'Unable to resolve @typescript/typescript-aix-x64',
    ],
    [
      'crashes',
      { status: 2, listing: 'ROOT/tests/a.test.ts\n', stderr: 'panic: oops\n' },
      'panic: oops',
    ],
    ['prints something else', { listing: 'Hello\n' }, 'unexpected line: Hello'],
    [
      'refuses the arguments',
      { listing: "error TS5023: Unknown compiler option '--listFilesOnly'.\n" },
      'Unknown compiler option',
    ],
    [
      'prints no JSON',
      { listing: 'ROOT/src/index.ts\n', showConfig: 'nope' },
      'printed no readable config',
    ],
    [
      'fails to show a config',
      { listing: 'ROOT/src/index.ts\n', showConfig: '{}', showStatus: 3 },
      'tsc exited with code 3',
    ],
  ])('warns once when tsc %s', async (_name, replay, reason) => {
    const config = JSON.stringify({ include: ['src'], references: [] });
    const root = withCompiler(
      fixture(
        { ...TS_BASE, 'tsconfig.json': config, 'tsconfig.b.json': config },
        { 'tests/a.test.ts': 'export {};\n' },
      ),
      { 'tsconfig.json': replay, 'tsconfig.b.json': replay },
    );
    const result = await coverage(root);
    expect(result.coverage.typescript).toBeNull();
    expect(tsconfigDiagnostics(result)).toEqual([
      expect.objectContaining({
        code: 'TYPESCRIPT_UNSUPPORTED',
        severity: 'warning',
        message: expect.stringContaining(reason),
      }),
    ]);
    expect(result.diagnostics.at(-1)?.message).toContain('typescript 7.0.2');
  });

  it('uses the tsc of a typescript package that exports no main entry', async () => {
    const root = withCompiler(fixture(TS_BASE, { 'src/b.ts': 'export {};\n' }), {
      'tsconfig.json': { listing: 'ROOT/src/b.ts\n' },
    });
    write(root, {
      'node_modules/typescript/package.json': JSON.stringify({
        name: 'typescript',
        version: '8.0.0',
        type: 'module',
        exports: { './package.json': './package.json' },
        bin: { tsc: './bin/tsc' },
      }),
    });
    const result = await coverage(root);
    expect(result.coverage.typescript?.uncovered).toEqual([]);
    expect(tsconfigDiagnostics(result)).toEqual([]);
  });

  it('reports a typescript package that does not export its package.json', async () => {
    const root = fixture(TS_BASE, {
      'src/b.ts': 'export {};\n',
      'node_modules/typescript/package.json':
        '{ "name": "typescript", "version": "8.0.0", "exports": { ".": "./index.js" } }\n',
      'node_modules/typescript/index.js': 'module.exports = {};\n',
    });
    const result = await coverage(root);
    expect(result.coverage.typescript).toBeNull();
    expect(tsconfigDiagnostics(result)).toEqual([
      expect.objectContaining({
        code: 'TYPESCRIPT_UNSUPPORTED',
        message: expect.stringContaining('it does not export package.json'),
      }),
    ]);
  });

  it('reports a typescript package with neither an API nor a tsc program', async () => {
    const root = fixture(TS_BASE, {
      'src/b.ts': 'export {};\n',
      'node_modules/typescript/package.json': '{ "name": "typescript", "version": "9.0.0" }\n',
      'node_modules/typescript/index.js': 'module.exports = {};\n',
    });
    const result = await coverage(root);
    expect(result.coverage.typescript).toBeNull();
    expect(tsconfigDiagnostics(result)).toEqual([
      expect.objectContaining({
        code: 'TYPESCRIPT_UNSUPPORTED',
        message: expect.stringContaining('typescript 9.0.0'),
      }),
    ]);
  });

  it.each([
    [{ runMs: 1500, totalMs: 60_000 }, 'within 1.5 s'],
    [{ runMs: 60_000, totalMs: 1500 }, 'within 1.5 s in total'],
  ])('ends a tsc that hangs and ignores SIGTERM at the limit %o', async (limits, reason) => {
    const root = withCompiler(fixture(TS_BASE), { 'tsconfig.json': 'hang' });
    const compiler = { version: '7.0.2', tsc: join(root, 'node_modules/typescript/bin/tsc') };
    await expect(compilerRootFiles(compiler, root, ['tsconfig.json'], [], limits)).rejects.toThrow(
      reason,
    );
    await expect.poll(() => isRunning(root, 'tsconfig.json')).toBe(false);
  });

  it('ends the other runs at the first failure', async () => {
    const root = withCompiler(fixture({ ...TS_BASE, 'tsconfig.b.json': '{}\n' }), {
      'tsconfig.json': { listing: 'Hello\n', after: 'tsconfig.b.json' },
      'tsconfig.b.json': 'hang',
    });
    const compiler = { version: '7.0.2', tsc: join(root, 'node_modules/typescript/bin/tsc') };
    await expect(
      compilerRootFiles(compiler, root, ['tsconfig.json', 'tsconfig.b.json'], []),
    ).rejects.toThrow('unexpected line: Hello');
    await expect.poll(() => isRunning(root, 'tsconfig.b.json')).toBe(false);
  });
});

describe('openplanr ship checks package contents', () => {
  it('adds a dry-run pack per published package that gains non-code files at the push tier', async () => {
    const root = fixture(LIBRARY, {
      'packages/lib/src/templates/a.json': '{}\n',
      'packages/lib/src/templates/b.md': '# B\n',
      'packages/lib/src/extra.js': 'module.exports = 2;\n',
    });
    const result = await discoverShipChecks({ projectDir: root, tier: 'push' });
    expect(result.schemaVersion).toBe('1.2.0');
    expect(packChecks(result)).toEqual([
      {
        id: 'package-contents:packages/lib',
        command: 'npm pack --dry-run --json --ignore-scripts',
        cwd: 'packages/lib',
        sources: [{ kind: 'package', file: 'packages/lib/package.json', line: null }],
        tags: ['package-contents'],
        scope: 'worktree',
        expectFiles: ['src/templates/a.json', 'src/templates/b.md'],
        acceptanceIds: [],
      },
    ]);
  });

  it('lists a staged new file and leaves the task and story tiers unchanged', async () => {
    const root = fixture(LIBRARY, { 'packages/lib/src/data.json': '{}\n' });
    git(root, 'add', 'packages/lib/src/data.json');
    expect(packChecks(await discoverShipChecks({ projectDir: root, tier: 'push' }))).toHaveLength(
      1,
    );
    expect(packChecks(await discoverShipChecks({ projectDir: root, tier: 'story' }))).toEqual([]);
    expect(packChecks(await discoverShipChecks({ projectDir: root }))).toEqual([]);
  });

  it('skips private packages, test data, modified files and code', async () => {
    const root = fixture(
      { ...LIBRARY, 'packages/lib/src/existing.json': '{}\n' },
      {
        'packages/app/src/a.json': '{}\n',
        'docs/guide.md': '# Guide\n',
        'packages/lib/tests/fixtures/x.json': '{}\n',
        'packages/lib/fixtures/y.json': '{}\n',
        'packages/lib/src/existing.json': '{"changed":true}\n',
        'packages/lib/src/extra.ts': 'export {};\n',
        'packages/lib/src/.hidden': 'x\n',
        'packages/lib/.storybook/preview.json': '{}\n',
      },
    );
    const result = await discoverShipChecks({ projectDir: root, tier: 'push' });
    expect(packChecks(result)).toEqual([]);
  });

  it('lists test and fixture folders only when the package files field names them', async () => {
    const root = fixture(
      {
        ...LIBRARY,
        'packages/lib/package.json': JSON.stringify({
          name: 'lib',
          version: '1.0.0',
          files: ['src', './fixtures/', 'test/data/**'],
        }),
      },
      {
        'packages/lib/fixtures/probe/x.json': '{}\n',
        'packages/lib/test/data/y.json': '{}\n',
        'packages/lib/test/other/z.json': '{}\n',
        'packages/lib/tests/w.json': '{}\n',
      },
    );
    const [check] = packChecks(await discoverShipChecks({ projectDir: root, tier: 'push' }));
    expect(check?.expectFiles).toEqual(['fixtures/probe/x.json', 'test/data/y.json']);
  });

  it('treats any truthy private value as private', async () => {
    const root = fixture(
      {
        ...LIBRARY,
        'packages/lib/package.json': JSON.stringify({
          name: 'lib',
          private: 'true',
          files: ['src'],
        }),
      },
      { 'packages/lib/src/data.json': '{}\n' },
    );
    expect(packChecks(await discoverShipChecks({ projectDir: root, tier: 'push' }))).toEqual([]);
  });

  it('reports an invalid package manifest instead of listing its pack', async () => {
    const root = fixture(LIBRARY, { 'packages/lib/src/data.json': '{}\n' });
    writeFileSync(join(root, 'packages/lib/package.json'), '{ not json');
    const result = await discoverShipChecks({ projectDir: root, tier: 'push' });
    expect(packChecks(result)).toEqual([]);
    expect(result.diagnostics.filter((entry) => entry.code === 'MANIFEST_INVALID')).toEqual([
      expect.objectContaining({ severity: 'error', path: 'packages/lib/package.json' }),
    ]);
    expect(result.complete).toBe(false);
  });

  it('runs a pack command that lists the files without running lifecycle scripts', async () => {
    const root = fixture(LIBRARY, { 'packages/lib/src/templates/a.json': '{}\n' });
    const [check] = packChecks(await discoverShipChecks({ projectDir: root, tier: 'push' }));
    const cwd = join(root, check?.cwd ?? '');
    const pack = (command: string) =>
      JSON.parse(execFileSync('sh', ['-c', command], { cwd, encoding: 'utf8', stdio: 'pipe' }));
    const [listing] = pack(check?.command ?? '');
    expect(listing.files.map((file: { path: string }) => file.path)).toEqual(
      expect.arrayContaining(check?.expectFiles ?? ['missing']),
    );
    expect(existsSync(join(cwd, 'prepack-ran'))).toBe(false);
    pack((check?.command ?? '').replace(' --ignore-scripts', ''));
    expect(existsSync(join(cwd, 'prepack-ran'))).toBe(true);
  }, 60_000);
});

describe('openplanr ship checks command', () => {
  async function run(args: string[]): Promise<{ output: string; exitCode: number | undefined }> {
    const program = new Command().exitOverride().option('--project-dir <path>');
    registerShipCommand(program);
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => {
      lines.push(values.map(String).join(' '));
    });
    const previous = process.exitCode;
    process.exitCode = undefined;
    try {
      await program.parseAsync(['node', 'openplanr', ...args]);
      return { output: lines.join('\n'), exitCode: process.exitCode as number | undefined };
    } finally {
      spy.mockRestore();
      process.exitCode = previous;
    }
  }

  it('prints the JSON result', async () => {
    const root = fixture(CI_BASE, { 'src/index.ts': 'export const value = 2;\n' });
    const { output, exitCode } = await run([
      '--project-dir',
      root,
      'ship',
      'checks',
      '--tier',
      'story',
      '--json',
    ]);
    expect(exitCode).toBeUndefined();
    expect(JSON.parse(output)).toMatchObject({ kind: 'openplanr-ship-checks', tier: 'story' });
  });

  it('prints the files a package contents check must account for', async () => {
    const root = fixture(LIBRARY, { 'packages/lib/src/templates/a.json': '{}\n' });
    const { output } = await run(['--project-dir', root, 'ship', 'checks', '--tier', 'push']);
    expect(output).toMatch(/account for:.*src\/templates\/a\.json/u);
  });

  it('exits 1 with a failure envelope for an unknown tier or a missing task', async () => {
    const root = fixture({ 'src/a.ts': 'export {};\n' });
    const tier = await run([
      '--project-dir',
      root,
      'ship',
      'checks',
      '--tier',
      'nightly',
      '--json',
    ]);
    expect(tier.exitCode).toBe(1);
    expect(JSON.parse(tier.output)).toMatchObject({
      ok: false,
      code: 'E_SHIP_CHECKS_TIER_INVALID',
    });
    const task = await run([
      '--project-dir',
      root,
      'ship',
      'checks',
      '--task',
      'nope.md',
      '--json',
    ]);
    expect(task.exitCode).toBe(1);
    expect(JSON.parse(task.output)).toMatchObject({
      ok: false,
      code: 'E_SHIP_CHECKS_TASK_NOT_FOUND',
    });
  });
});
