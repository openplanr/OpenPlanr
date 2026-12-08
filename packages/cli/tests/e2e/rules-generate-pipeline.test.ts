import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolvePipelinePackageRoot } from '../helpers/pipeline-package-root.js';

const CLI = resolve('src/cli/index.ts');
const TSX_CLI = createRequire(import.meta.url).resolve('tsx/cli');
const PIPELINE_ROOT = resolvePipelinePackageRoot();
const run = (args: string, opts?: { cwd?: string; env?: Record<string, string> }) =>
  execFileSync(process.execPath, [TSX_CLI, CLI, ...args.trim().split(/\s+/)], {
    encoding: 'utf-8',
    cwd: opts?.cwd,
    env: {
      ...process.env,
      NO_COLOR: '1',
      OPENPLANR_PIPELINE_ROOT: PIPELINE_ROOT,
      ...opts?.env,
    },
  });

let tempDirs: string[] = [];

const makeTempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'planr-rules-pipeline-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  tempDirs = [];
});

// Keep a generous budget for real CLI work without relying on a shared npx cache.
const TIMEOUT_MS = 25_000;

describe('init and setup have separate responsibilities', () => {
  it(
    'init produces project planning context without installing pipeline adapters',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-init-default --no-ai --yes', { cwd: dir });

      const rulesRoot = join(dir, '.cursor', 'rules');
      expect(existsSync(rulesRoot)).toBe(false);
      expect(existsSync(join(dir, 'planr-pipeline.md'))).toBe(false);
      expect(existsSync(join(dir, 'AGENTS.md'))).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'setup installs portable project adapters after init',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-init-setup --no-ai --yes', { cwd: dir });
      run('setup --runtime all --scope project --yes', {
        cwd: dir,
        env: { OPENPLANR_HOME: join(dir, '.test-home') },
      });

      const rulesRoot = join(dir, '.cursor', 'rules');
      expect(existsSync(join(rulesRoot, 'openplanr', 'planr-plan.mdc'))).toBe(true);
      expect(existsSync(join(dir, '.claude', 'skills', 'plan', 'SKILL.md'))).toBe(true);
      expect(existsSync(join(dir, '.agents', 'skills', 'plan', 'SKILL.md'))).toBe(true);
      expect(existsSync(join(dir, '.planr', 'runtime-lock.json'))).toBe(true);
    },
    TIMEOUT_MS,
  );
});

describe('rules generate --scope pipeline', () => {
  it(
    'cursor + scope=pipeline produces one concise host-native guidance rule',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-cursor --no-ai --yes', { cwd: dir });
      run('rules generate --target cursor --scope pipeline', { cwd: dir });

      const rulesRoot = join(dir, '.cursor', 'rules');
      expect(existsSync(join(rulesRoot, 'openplanr.mdc'))).toBe(true);
      // Retired workflow aliases must not remain active scan inputs.
      for (const name of [
        'planr-pipeline.mdc',
        'planr-pipeline-plan.mdc',
        'planr-pipeline-ship.mdc',
      ]) {
        expect(existsSync(join(rulesRoot, name))).toBe(false);
      }
      const guidance = readFileSync(join(rulesRoot, 'openplanr.mdc'), 'utf8');
      expect(guidance).toContain('OpenPlanr host-native workflows');
      expect(guidance).toContain('openplanr setup --runtime cursor --scope project');
      expect(existsSync(join(rulesRoot, 'openplanr-roles'))).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'cursor + scope=pipeline does NOT regenerate agile .mdc files',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-cursor-only --no-ai --yes', { cwd: dir });

      // `openplanr init` auto-generates the 6 agile rules. Delete them to verify
      // that `--scope pipeline` produces only pipeline files (not agile ones).
      const rulesRoot = join(dir, '.cursor', 'rules');
      for (const name of [
        'agile-checklist.mdc',
        'create-epic.mdc',
        'create-features.mdc',
        'create-user-story.mdc',
        'create-task-list.mdc',
        'implement-task-list.mdc',
      ]) {
        rmSync(join(rulesRoot, name), { force: true });
      }

      run('rules generate --target cursor --scope pipeline', { cwd: dir });

      // Pipeline scope must NOT recreate the agile files we just deleted.
      for (const name of ['agile-checklist.mdc', 'create-epic.mdc', 'create-features.mdc']) {
        expect(existsSync(join(rulesRoot, name))).toBe(false);
      }
      // ...and only the canonical pipeline rule must exist.
      expect(existsSync(join(rulesRoot, 'openplanr.mdc'))).toBe(true);
      expect(existsSync(join(rulesRoot, 'planr-pipeline.mdc'))).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'cursor + scope=all produces agile rules plus portable pipeline assets',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-cursor-all --no-ai --yes', { cwd: dir });
      run('rules generate --target cursor --scope all', { cwd: dir });

      const rulesRoot = join(dir, '.cursor', 'rules');
      // Spot-check both sets
      expect(existsSync(join(rulesRoot, 'agile-checklist.mdc'))).toBe(true);
      expect(existsSync(join(rulesRoot, 'openplanr.mdc'))).toBe(true);
      expect(existsSync(join(rulesRoot, 'planr-pipeline.mdc'))).toBe(false);
      expect(existsSync(join(rulesRoot, 'openplanr-roles'))).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'codex + scope=pipeline splices policy without deleting existing agile context',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-codex --no-ai --yes', { cwd: dir });
      run('rules generate --target codex --scope pipeline', { cwd: dir });

      const agents = join(dir, 'AGENTS.md');
      expect(existsSync(agents)).toBe(true);
      const content = readFileSync(agents, 'utf-8');
      expect(content).toContain('OpenPlanr host-native workflows');
      expect(content).not.toContain('Agent Instructions');
      expect(content).not.toContain('##planr-agile:begin##');
      expect(content).toContain('##planr-pipeline:begin##');
      expect(content).toContain('(Codex: `$planr:plan <SPEC>`)');
      expect(content).toMatch(/does not launch a\s+second model/u);
      expect(content).toContain('## OpenPlanr capabilities');
      expect(content).toContain('`/planr:openplanr` (Codex: `$planr:openplanr`)');
      const claudeOnly = content
        .split('\n')
        .filter((line) => line.includes('/planr:') && !line.includes('(Codex: `$planr:'));
      expect(claudeOnly).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    'codex + scope=all produces a single AGENTS.md with BOTH sections',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-codex-all --no-ai --yes', { cwd: dir });
      run('rules generate --target codex --scope all', { cwd: dir });

      const content = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
      expect(content).toContain('Agent Instructions');
      expect(content).toContain('OpenPlanr host-native workflows');
    },
    TIMEOUT_MS,
  );

  it(
    'claude + scope=pipeline writes the host-native block to AGENTS.md and imports it from CLAUDE.md',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-claude --no-ai --yes', { cwd: dir });
      run('rules generate --target claude --scope pipeline', { cwd: dir });

      expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')).toBe('@AGENTS.md\n');
      const claude = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
      expect(claude).toContain('OpenPlanr host-native workflows');
      expect(claude).toContain('/planr:plan <SPEC>');
      expect(claude).toMatch(/does not launch a\s+second model/u);
      expect(claude).toContain('## OpenPlanr capabilities');
      expect(claude).toContain('`/planr:spec`');
      expect(claude).toContain('`/planr:openplanr`');
      expect(claude).toContain('### Delegated agents');
      expect(claude).toContain('`planr-qa`');
      expect(existsSync(join(dir, 'planr-pipeline.md'))).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'claude + scope=agile writes no pipeline block or sibling reference card',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-claude-agile --no-ai --yes', { cwd: dir });
      run('rules generate --target claude --scope agile', { cwd: dir });

      expect(existsSync(join(dir, 'planr-pipeline.md'))).toBe(false);
      expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')).toBe('@AGENTS.md\n');
      const claude = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
      expect(claude).not.toContain('OpenPlanr host-native workflows');
      expect(claude).not.toContain('OpenPlanr capabilities');
    },
    TIMEOUT_MS,
  );

  it(
    'invalid --scope value exits with non-zero',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-invalid --no-ai --yes', { cwd: dir });
      let threw = false;
      try {
        run('rules generate --target cursor --scope bogus', { cwd: dir });
      } catch {
        threw = true;
      }
      expect(threw).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal token under test
    'no ${CLAUDE_PLUGIN_ROOT} substitution leaks into Cursor rule files (anti-leak)',
    () => {
      const dir = makeTempDir();
      run('init --name pipe-noleak --no-ai --yes', { cwd: dir });
      run('rules generate --target cursor --scope pipeline', { cwd: dir });

      const rulesRoot = join(dir, '.cursor', 'rules');
      // Spot-check the master rule
      const master = readFileSync(join(rulesRoot, 'openplanr.mdc'), 'utf-8');
      // biome-ignore lint/suspicious/noTemplateCurlyInString: literal token under test
      expect(master).not.toContain('${CLAUDE_PLUGIN_ROOT}');
      expect(master).not.toMatch(/CLAUDE_PLUGIN_ROOT|Sonnet|Opus|\/planr-pipeline:/);
    },
    TIMEOUT_MS,
  );
});
