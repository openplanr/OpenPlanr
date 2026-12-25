import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolvePipelinePackageRoot } from '../helpers/pipeline-package-root.js';

const CLI = resolve('src/cli/index.ts');
const TSX_CLI = createRequire(import.meta.url).resolve('tsx/cli');
const PIPELINE_ROOT = resolvePipelinePackageRoot();
const TIMEOUT_MS = 40_000;

function spawn(args: string, cwd: string) {
  return spawnSync(process.execPath, [TSX_CLI, CLI, ...args.split(/\s+/)], {
    encoding: 'utf-8',
    cwd,
    env: { ...process.env, NO_COLOR: '1', OPENPLANR_PIPELINE_ROOT: PIPELINE_ROOT },
  });
}

function run(args: string, cwd: string): string {
  const result = spawn(args, cwd);
  if (result.status !== 0) {
    throw new Error(`openplanr ${args} exited ${result.status}: ${result.stderr}${result.stdout}`);
  }
  return `${result.stdout}${result.stderr}`;
}

let tempDirs: string[] = [];

function initProject(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'planr-instruction-files-'));
  tempDirs.push(dir);
  run(`init --name ${name} --no-ai --yes`, dir);
  return dir;
}

const count = (content: string, needle: string) => content.split(needle).length - 1;

/** Point the project at a template override of the retired CLAUDE.md template; returns its path. */
function addClaudeOverride(dir: string): string {
  const overrides = join(dir, 'overrides');
  mkdirSync(join(overrides, 'rules', 'claude'), { recursive: true });
  const file = join(overrides, 'rules', 'claude', 'CLAUDE.md.hbs');
  writeFileSync(file, '# Custom\n');
  const configPath = join(dir, '.planr', 'config.json');
  const config = JSON.parse(readFileSync(configPath, 'utf-8'));
  writeFileSync(configPath, JSON.stringify({ ...config, templateOverrides: overrides }));
  return file;
}

afterEach(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  tempDirs = [];
});

describe('rules generate keeps one instruction source in AGENTS.md', () => {
  it(
    'writes the guide to AGENTS.md and makes a new CLAUDE.md import it',
    () => {
      const dir = initProject('instructions-fresh');
      run('rules generate --scope all', dir);

      expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')).toBe('@AGENTS.md\n');
      const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
      expect(count(agents, '##planr-agile:begin##')).toBe(1);
      expect(count(agents, '##planr-pipeline:begin##')).toBe(1);
      expect(agents).toContain('/planr:plan <SPEC>');
      expect(agents).toContain('$planr:');
    },
    TIMEOUT_MS,
  );

  it(
    'leaves a hand-written CLAUDE.md byte for byte and warns that it does not import AGENTS.md',
    () => {
      const dir = initProject('instructions-hand');
      const handWritten = '# Team rules\n\nRun the linter before committing.\n';
      writeFileSync(join(dir, 'CLAUDE.md'), handWritten);

      const output = run('rules generate --scope all', dir);

      expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')).toBe(handWritten);
      expect(output).toContain('does not import AGENTS.md');
    },
    TIMEOUT_MS,
  );

  it(
    'keeps a CLAUDE.md symlink and writes one consistent guide through it',
    () => {
      const dir = initProject('instructions-link');
      writeFileSync(join(dir, 'AGENTS.md'), '# Repo rules\n');
      symlinkSync('AGENTS.md', join(dir, 'CLAUDE.md'));

      run('rules generate --scope all', dir);

      expect(lstatSync(join(dir, 'CLAUDE.md')).isSymbolicLink()).toBe(true);
      expect(readlinkSync(join(dir, 'CLAUDE.md'))).toBe('AGENTS.md');
      const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
      expect(agents.startsWith('# Repo rules\n')).toBe(true);
      expect(count(agents, '##planr-agile:begin##')).toBe(1);
      expect(count(agents, '##planr-pipeline:begin##')).toBe(1);
      expect(agents).toContain('/planr:plan <SPEC>');
    },
    TIMEOUT_MS,
  );

  it(
    'keeps a guide that AGENTS.md links into CLAUDE.md, stable across runs',
    () => {
      const dir = initProject('instructions-reverse-link');
      writeFileSync(join(dir, 'CLAUDE.md'), '# Repo rules\n');
      symlinkSync('CLAUDE.md', join(dir, 'AGENTS.md'));

      run('rules generate --target claude --scope all', dir);
      const first = readFileSync(join(dir, 'CLAUDE.md'), 'utf-8');
      const output = run('rules generate --scope all', dir);

      expect(lstatSync(join(dir, 'AGENTS.md')).isSymbolicLink()).toBe(true);
      expect(first).toContain('When an exact Planr task is supplied');
      expect(first).toContain('/planr:plan <SPEC>');
      expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')).toBe(first);
      expect(output).not.toMatch(/replaced/iu);
    },
    TIMEOUT_MS,
  );

  it(
    'fails with the file and its fix when CLAUDE.md cannot be read',
    () => {
      const dir = initProject('instructions-unreadable');
      mkdirSync(join(dir, 'CLAUDE.md'));

      const result = spawn('rules generate --target claude', dir);
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status).not.toBe(0);
      expect(output).toContain('E_RULES_CLAUDE_FILE_UNREADABLE');
      expect(output).toContain('Could not read CLAUDE.md (EISDIR)');
      expect(output).toContain('Make CLAUDE.md a readable file or a symlink to AGENTS.md');
    },
    TIMEOUT_MS,
  );

  it(
    'warns that a CLAUDE.md template override is no longer read',
    () => {
      const dir = initProject('instructions-override');
      addClaudeOverride(dir);

      const output = run('rules generate --target claude', dir);

      expect(output).toContain('rules/claude/CLAUDE.md.hbs is no longer read');
      expect(output).toContain('beside `@AGENTS.md`, outside the managed-block markers');
      expect(output).toContain('also change what Codex reads');
      expect(output).toContain('also feeds the Cursor rules');
      expect(output).not.toContain('Claude Code reads the shared AGENTS.md through CLAUDE.md');
      expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')).toBe('@AGENTS.md\n');
    },
    TIMEOUT_MS,
  );

  it(
    'keeps a generated CLAUDE.md guide while the override exists, warning before any write',
    () => {
      const dir = initProject('instructions-override-kept');
      const overrideFile = addClaudeOverride(dir);
      const claudePath = join(dir, 'CLAUDE.md');
      const agentsPath = join(dir, 'AGENTS.md');
      const kept = `# Team rules\n\n<!-- ##planr-agile:begin## (managed by openplanr CLI; preserve hand-edits outside this block) -->\n# Custom guide from the override\n<!-- ##planr-agile:end## -->\n`;
      writeFileSync(claudePath, kept);
      const agentsBefore = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf-8') : undefined;

      const dryRun = run('rules generate --target claude --dry-run', dir);
      expect(dryRun).toContain('Would keep the generated guide in CLAUDE.md unchanged');
      expect(readFileSync(claudePath, 'utf-8')).toBe(kept);
      expect(existsSync(agentsPath) ? readFileSync(agentsPath, 'utf-8') : undefined).toBe(
        agentsBefore,
      );

      const output = run('rules generate --target claude', dir);
      expect(readFileSync(claudePath, 'utf-8')).toBe(kept);
      expect(output).toContain('Kept the generated guide in CLAUDE.md unchanged');
      expect(output).not.toMatch(/replaced/iu);
      const warningAt = output.indexOf('is no longer read');
      expect(warningAt).toBeGreaterThan(-1);
      expect(warningAt).toBeLessThan(output.indexOf('  AGENTS.md'));

      rmSync(overrideFile);
      const migrated = run('rules generate --target claude', dir);
      expect(migrated).toMatch(/replaced/iu);
      expect(readFileSync(claudePath, 'utf-8')).toMatch(
        /^# Team rules\n\n<!-- ##planr-agile:begin##[^\n]*\n@AGENTS\.md\n<!-- ##planr-agile:end## -->\n$/u,
      );
    },
    TIMEOUT_MS,
  );

  it(
    'replaces only a legacy managed block in CLAUDE.md with the import and says so',
    () => {
      const dir = initProject('instructions-legacy');
      const before = '# Team rules\n\nKeep commits small.\n\n';
      const after = '\n\nTeam footer.\n';
      writeFileSync(
        join(dir, 'CLAUDE.md'),
        `${before}<!-- ##planr-agile:begin## (managed by openplanr CLI; preserve hand-edits outside this block) -->\n# Old generated guide\n\n## Current Epics\n<!-- ##planr-agile:end## -->${after}`,
      );

      const output = run('rules generate --scope all', dir);
      const claude = readFileSync(join(dir, 'CLAUDE.md'), 'utf-8');

      expect(claude.startsWith(before)).toBe(true);
      expect(claude.endsWith(after)).toBe(true);
      expect(claude).toMatch(
        /##planr-agile:begin##[^\n]*\n@AGENTS\.md\n<!-- ##planr-agile:end## -->/u,
      );
      expect(claude).not.toContain('Old generated guide');
      expect(output).toContain('CLAUDE.md');
      expect(output).toMatch(/replaced/iu);

      const second = run('rules generate --scope all', dir);
      expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')).toBe(claude);
      expect(second).not.toMatch(/replaced/iu);
    },
    TIMEOUT_MS,
  );
});
