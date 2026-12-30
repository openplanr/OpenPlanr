import { execFile, execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Command } from 'commander';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { backlogFields, reserveNextId, writeBacklogItem } from '../../lib/backlog-item.mjs';
import { registerPlanningCommands } from '../../src/cli/commands/groups/planning.js';
import { registerSprintCommand } from '../../src/cli/commands/sprint.js';
import { createDefaultConfig, saveConfig } from '../../src/services/config-service.js';

let root: string, dir: string, ledger: string, attrs: string;
function git(...args: string[]) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'openplanr-compact-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  dir = join(root, '.planr', 'backlog');
  ledger = join(dir, '.issued-ids');
  attrs = join(dir, '.gitattributes');
  await saveConfig(root, createDefaultConfig('compact'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

async function migrate(to = 'compact', apply?: string, type = 'backlog') {
  const program = new Command().exitOverride().option('--project-dir <path>');
  registerPlanningCommands(program);
  let output = '';
  vi.spyOn(console, 'log').mockImplementation((line) => {
    output += line;
  });
  await program.parseAsync([
    'node',
    'openplanr',
    '--project-dir',
    root,
    'ids',
    'migrate',
    '--type',
    type,
    '--to',
    to,
    ...(apply ? ['--apply', apply] : ['--dry-run']),
  ]);
  return JSON.parse(output) as {
    fingerprint: string;
    backup: string;
    maxima: Record<string, number>;
  };
}
async function change(to = 'compact', type = 'backlog') {
  const preview = await migrate(to, undefined, type);
  expect(preview.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  return migrate(to, preview.fingerprint, type);
}

it('requires an unchanged preview, preserves marker-only history and rolls back through current maxima', async () => {
  mkdirSync(ledger, { recursive: true });
  writeFileSync(attrs, '*.md text');
  writeFileSync(join(ledger, 'TEAM-123-009'), '');
  writeFileSync(join(dir, 'BL-004-a.md'), '');
  const preview = await migrate();
  expect(preview.maxima).toEqual({ BL: 4, 'TEAM-123': 9 });
  writeFileSync(join(ledger, 'BL-007'), '');
  await expect(migrate('compact', preview.fingerprint)).rejects.toThrow(/stale/i);
  const { backup } = await change();
  expect(existsSync(join(backup, '.issued-ids', 'BL-007'))).toBe(true);
  expect(await reserveNextId(dir, 'TEAM-123')).toBe('TEAM-123-010');
  expect(await reserveNextId(dir, 'BL')).toBe('BL-008');
  await change('legacy');
  expect(readFileSync(attrs, 'utf8')).toBe('*.md text');
  expect(readdirSync(ledger)).toHaveLength(18);
  expect(await reserveNextId(dir, 'BL')).toBe('BL-009');
});

it('does not restart after deletion or a failed document write', async () => {
  const preview = await migrate();
  expect(existsSync(dir)).toBe(false);
  await migrate('compact', preview.fingerprint);
  const add = () => writeBacklogItem(dir, 'BL', backlogFields({ title: 'Example' }), '2026-01-01');
  unlinkSync((await add()).filePath);
  mkdirSync(join(dir, 'BL-002-example.md'));
  await expect(add()).rejects.toThrow(/EISDIR|EEXIST|EPERM/);
  expect(await reserveNextId(dir, 'BL')).toBe('BL-003');
  unlinkSync(ledger);
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/missing/i);
  expect(existsSync(ledger)).toBe(false);
});

const helper = new URL('../../lib/backlog-item.mjs', import.meta.url).href;
const storage = new URL('../../lib/id-storage.mjs', import.meta.url).href;
const reserve = `import { reserveNextId } from '${helper}'; console.log(await reserveNextId(process.argv[1],'BL'))`;
const run = promisify(execFile);
function commit(message: string) {
  git('add', '-A');
  git('commit', '-qm', message);
}

it.each([false, true])(
  'keeps one reservation path for 61 documents (existing markers %s)',
  async (existing) => {
    const add = () =>
      writeBacklogItem(dir, 'BL', backlogFields({ title: 'Example' }), '2026-01-01');
    if (!existing) await change();
    for (let i = 0; i < 61; i++) await add();
    const count = () =>
      git('ls-files', '--', '.planr/backlog/.issued-ids').split('\n').filter(Boolean).length;
    if (existing) {
      commit('markers');
      expect(count()).toBe(61);
      expect(readdirSync(ledger)).toHaveLength(61);
      await change();
      git('add', '-u');
      expect(git('ls-files', '--', '.planr/backlog/.issued-ids')).toBe('');
    }
    commit('compact');
    expect(count()).toBe(1);
    expect(git('ls-files', '--', '.planr/backlog')).toContain('.planr/backlog/.gitattributes');
    expect(readdirSync(dir)).toHaveLength(63);
    expect(readFileSync(ledger, 'utf8')).toBe('["BL",61]\n');
    expect(git('check-attr', 'merge', '--', 'other/.issued-ids')).toContain('unspecified');
  },
);

it('serializes independent processes through 999 and cannot be claimed by a legacy writer', async () => {
  mkdirSync(ledger, { recursive: true });
  writeFileSync(join(ledger, 'BL-998'), '');
  await change();
  const ids = await Promise.all(
    Array.from({ length: 8 }, async () =>
      (await run(process.execPath, ['--input-type=module', '-e', reserve, dir])).stdout.trim(),
    ),
  );
  expect(ids.sort()).toEqual([
    'BL-1000',
    'BL-1001',
    'BL-1002',
    'BL-1003',
    'BL-1004',
    'BL-1005',
    'BL-1006',
    'BL-999',
  ]);
  expect(() => mkdirSync(ledger, { recursive: true })).toThrow(/EEXIST|ENOTDIR/);
  expect(() => writeFileSync(join(ledger, 'BL-999'), '', { flag: 'wx' })).toThrow(/ENOTDIR|ENOENT/);
  expect(await reserveNextId(dir, 'BL')).toBe('BL-1007');
});

it.each(['before', 'after', 'migration'])(
  'releases a killed writer at %s publication',
  async (stage) => {
    const migrating = stage === 'migration';
    if (!migrating) await change();
    expect(await reserveNextId(dir, 'BL')).toBe('BL-001');
    const action = migrating
      ? `import {migrateIds} from '${storage}'; await migrateIds(process.argv[2],'.planr/backlog','BL','compact','${(await migrate()).fingerprint}')`
      : reserve;
    const script = `
 import fs from 'node:fs'
 import {syncBuiltinESMExports} from 'node:module'
 const original=fs.renameSync
 fs.renameSync=(from,to)=>{
   if('${stage}'!=='before')original(from,to)
   process.kill(process.pid,'SIGKILL')
 }
 syncBuiltinESMExports()
 ${action}`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, dir, root], {
      encoding: 'utf8',
    });
    expect(result.signal, result.stderr).toBe('SIGKILL');
    if (migrating) {
      await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/migration/);
      const pending = join(dir, '.issued-ids.migrating');
      const { backup } = JSON.parse(readFileSync(pending, 'utf8'));
      const { renameSync } = await import('node:fs');
      renameSync(join(backup, '.issued-ids'), ledger);
      unlinkSync(pending);
      await change();
    }
    expect(await reserveNextId(dir, 'BL')).toBe(stage === 'after' ? 'BL-003' : 'BL-002');
  },
);

it.each([false, true])(
  'retains the larger maximum across merges and a clone (reverse %s)',
  async (reverse) => {
    await change();
    commit('base');
    for (let round = 0; round < 2; round++) {
      const branch = `side${round}`;
      git('switch', '-qc', branch);
      await reserveNextId(dir, 'BL');
      commit('lower');
      git('switch', '-q', 'main');
      await reserveNextId(dir, 'BL');
      await reserveNextId(dir, 'BL');
      commit('higher');
      if (reverse) git('switch', '-q', branch);
      git('merge', '-q', '--no-edit', reverse ? 'main' : branch);
      if (reverse) {
        git('switch', '-q', 'main');
        git('merge', '-q', '--ff-only', branch);
      }
      expect(await reserveNextId(dir, 'BL')).toBe(round ? 'BL-006' : 'BL-003');
      commit('reconcile');
    }
    const clone = join(root, 'clone');
    git('clone', '-q', '--no-local', '.', clone);
    const copy = join(clone, '.planr', 'backlog');
    expect(await reserveNextId(copy, 'BL')).toBe('BL-007');
    expect(readFileSync(join(copy, '.issued-ids'), 'utf8').trim()).toBe('["BL",7]');
  },
);

it('rejects malformed records, conflicts and unsafe migration inputs without overwriting them', async () => {
  mkdirSync(ledger, { recursive: true });
  const bad = join(ledger, 'unknown');
  writeFileSync(bad, 'user data');
  await expect(migrate()).rejects.toThrow(/reservation/);
  expect(readFileSync(bad, 'utf8')).toBe('user data');
  unlinkSync(bad);
  symlinkSync(root, bad, 'junction');
  await expect(migrate()).rejects.toThrow(/symlink/);
  rmSync(bad);
  await change();
  for (const value of [
    '',
    '["BL",1]',
    '["BL",-1]\n',
    '["BL",1.5]\n',
    '["BL",1e-999]\n',
    '["BL",9007199254740992]\n',
    '["../x",2]\n',
    '<<<<<<< ours\n',
    '["BL",5]\nnull\n',
  ]) {
    writeFileSync(ledger, value);
    await expect(reserveNextId(dir, 'BL')).rejects.toThrow();
    await expect(migrate('legacy')).rejects.toThrow();
    expect(readFileSync(ledger, 'utf8')).toBe(value);
  }
  unlinkSync(ledger);
  symlinkSync(attrs, ledger);
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/symlink/);
});

it('refuses missing tracked state, partial migrations and mixed branch merges', async () => {
  await reserveNextId(dir, 'BL');
  commit('legacy');
  git('branch', 'old');
  await change();
  await reserveNextId(dir, 'BL');
  commit('compact');
  unlinkSync(ledger);
  unlinkSync(attrs);
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/missing/i);
  mkdirSync(ledger);
  writeFileSync(join(ledger, 'BL-001'), '');
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/missing|mixed/i);
  rmSync(ledger, { recursive: true });
  git('restore', '.');
  git('switch', '-q', 'old');
  await reserveNextId(dir, 'BL');
  commit('legacy reservation');
  git('switch', '-q', 'main');
  expect(() => git('merge', '--no-edit', 'old')).toThrow();
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/merge|mixed/i);
  await expect(migrate('legacy')).rejects.toThrow(/merge|mixed/i);
});

it('refuses to lose a missing tracked marker or overwrite a user attributes file', async () => {
  await reserveNextId(dir, 'BL');
  await reserveNextId(dir, 'BL');
  commit('markers');
  unlinkSync(join(ledger, 'BL-002'));
  await expect(migrate()).rejects.toThrow(/missing/i);
  git('restore', '.');
  writeFileSync(attrs, '');
  await change();
  await change('legacy');
  expect(readFileSync(attrs, 'utf8')).toBe('');
});

it('uses a literal numeric prefix at a custom path, rejects traversal and symlinked ancestors', async () => {
  const config = createDefaultConfig('custom');
  config.outputPaths.agile = '../escape';
  await saveConfig(root, config);
  await expect(migrate()).rejects.toThrow(/unsafe/i);
  config.outputPaths.agile = 'work [1]/plans';
  config.idPrefix.backlog = 'TEAM-123';
  await saveConfig(root, config);
  symlinkSync(join(root, '.planr'), join(root, 'work [1]'), 'junction');
  await expect(migrate()).rejects.toThrow(/symlink/i);
  rmSync(join(root, 'work [1]'));
  const custom = join(root, config.outputPaths.agile, 'backlog');
  mkdirSync(custom, { recursive: true });
  writeFileSync(join(custom, 'TEAM-123-005-a.md'), '');
  await change();
  expect(await reserveNextId(custom, 'TEAM-123')).toBe('TEAM-123-006');
  expect(await reserveNextId(custom, 'A.B')).toBe('A.B-001');
  expect(git('check-attr', 'merge', '--', 'work [1]/plans/backlog/.issued-ids')).toContain(
    'merge: union',
  );
});

it('rejects an ignored destination before applying', async () => {
  writeFileSync(join(root, '.gitignore'), '.planr/backlog/.issued-ids\n');
  await expect(migrate()).rejects.toThrow(/ignored/i);
});

it('blocks staged loss of the last reservation and an ambiguous numeric prefix', async () => {
  await reserveNextId(dir, 'BL');
  commit('marker');
  git('rm', '-q', '.planr/backlog/.issued-ids/BL-001');
  await expect(migrate()).rejects.toThrow(/missing/i);
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/missing/i);
  git('restore', '--staged', '--worktree', '.');
  writeFileSync(join(dir, 'BL-123-004-title.md'), '');
  await expect(migrate()).rejects.toThrow(/ambiguous/i);
});

it('refuses compact writes through ancestor links and prevents changed attributes from downgrading storage', async () => {
  await change();
  const link = join(root, 'linked');
  symlinkSync(join(root, '.planr'), link, 'junction');
  await expect(reserveNextId(join(link, 'backlog'), 'BL')).rejects.toThrow(/symlink/i);
  writeFileSync(attrs, '*.md text\n');
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/attributes/i);
});

it.each(['.issued-ids/', '.planr/backlog/.issued-ids/BL-001'])(
  'rejects an ignored rollback marker at preview and apply with %s',
  async (pattern) => {
    await reserveNextId(dir, 'BL');
    await change();
    commit('compact');
    const preview = await migrate('legacy');
    writeFileSync(join(root, '.gitignore'), `${pattern}\n`);
    await expect(migrate('legacy')).rejects.toThrow(/ignored.*BL-001/i);
    await expect(migrate('legacy', preview.fingerprint)).rejects.toThrow(/ignored.*BL-001/i);
    expect(readFileSync(ledger, 'utf8')).toBe('["BL",1]\n');
    expect(existsSync(join(dir, '.issued-ids.migrating'))).toBe(false);
  },
);

it('honors local re-inclusions for every rollback marker including gaps and literal prefixes', async () => {
  mkdirSync(ledger, { recursive: true });
  writeFileSync(join(ledger, 'TEAM-123-003'), '');
  await change();
  commit('compact');
  const ignore = join(dir, '.gitignore');
  const rules = '.issued-ids/*\n!.issued-ids/TEAM-123-001\n!.issued-ids/TEAM-123-003\n';
  writeFileSync(ignore, rules);
  await expect(migrate('legacy')).rejects.toThrow(/ignored.*TEAM-123-002/i);
  writeFileSync(ignore, `${rules}!.issued-ids/TEAM-123-002\n`);
  await change('legacy');
  commit('restore markers');
  const clone = join(root, 'copy');
  git('clone', '-q', '--no-local', '.', clone);
  const backlog = join(clone, '.planr', 'backlog');
  expect(readdirSync(join(backlog, '.issued-ids'))).toHaveLength(3);
  expect(await reserveNextId(backlog, 'TEAM-123')).toBe('TEAM-123-004');
});

it('refuses a pathological rollback size before enumerating markers', async () => {
  await change();
  writeFileSync(ledger, '["BL",9007199254740991]\n');
  await expect(migrate('legacy')).rejects.toThrow(/limit/i);
});

it.each([false, true])('rejects lowered committed maxima even when staged (%s)', async (staged) => {
  mkdirSync(ledger, { recursive: true });
  writeFileSync(join(ledger, 'BL-099'), '');
  writeFileSync(join(ledger, 'TEAM-123-008'), '');
  await change();
  commit('compact');
  writeFileSync(ledger, '["BL",1]\n');
  if (staged) git('add', '.');
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/BL.*99/);
  await expect(migrate('legacy')).rejects.toThrow(/BL.*99/);
  expect(readFileSync(ledger, 'utf8')).toBe('["BL",1]\n');
  writeFileSync(ledger, '["BL",100]\n');
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/TEAM-123.*8/);
});

it('protects marker history while the converted ledger is lowered before its first commit', async () => {
  mkdirSync(ledger, { recursive: true });
  writeFileSync(join(ledger, 'BL-099'), '');
  commit('markers');
  await change();
  writeFileSync(ledger, '["BL",1]\n');
  git('add', '-A');
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/BL.*99/);
});

it('rejects a lowered working copy when the index contains a newer reservation', async () => {
  await change();
  commit('compact');
  expect(await reserveNextId(dir, 'BL')).toBe('BL-001');
  git('add', '.');
  writeFileSync(ledger, '["BL",0]\n');
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/BL.*1/);
});

it('checks rollback markers beyond the first batch and bounds the sum across prefixes', async () => {
  await change();
  writeFileSync(ledger, '["BL",1025]\n');
  writeFileSync(join(root, '.gitignore'), '**/.issued-ids/BL-1025\n');
  await expect(migrate('legacy')).rejects.toThrow(/ignored.*BL-1025/i);
  writeFileSync(ledger, '["BL",60000]\n["US",60000]\n');
  await expect(migrate('legacy')).rejects.toThrow(/limit/i);
});

async function create(type: string, ...args: string[]) {
  const program = new Command().exitOverride().option('--project-dir <path>');
  registerPlanningCommands(program);
  registerSprintCommand(program);
  let output = '';
  vi.spyOn(console, 'log').mockImplementation((line) => {
    if (String(line).startsWith('{')) output = String(line);
  });
  await program.parseAsync([
    'node',
    'openplanr',
    '--project-dir',
    root,
    type,
    type === 'backlog' ? 'add' : 'create',
    'Example',
    ...args,
    '--json',
  ]);
  return (JSON.parse(output) as { id: string }).id;
}

it('creates and rolls back all advertised types with real story Gherkin sidecars', async () => {
  for (const [type, prefix, ...args] of [
    ['epic', 'EPIC'],
    ['feature', 'FEAT', '--epic', 'EPIC-001'],
    ['story', 'US', '--feature', 'FEAT-001'],
    ['task', 'TASK', '--story', 'US-001'],
    ['quick', 'QT'],
    ['sprint', 'SPRINT'],
    ['backlog', 'BL'],
  ]) {
    await change('compact', type);
    expect(await create(type, ...args)).toBe(`${prefix}-001`);
    expect(await create(type, ...args)).toBe(`${prefix}-002`);
    await change('legacy', type);
    expect(await create(type, ...args)).toBe(`${prefix}-003`);
    await change('compact', type);
    expect(await create(type, ...args)).toBe(`${prefix}-004`);
  }
  const stories = join(root, '.planr', 'stories');
  expect(readdirSync(stories).filter((name) => name.endsWith('-gherkin.feature'))).toHaveLength(4);
  expect(readFileSync(join(stories, 'US-001-gherkin.feature'), 'utf8')).toContain('Feature:');
});

it('counts orphan Gherkin reservations only in stories with an exact filename', async () => {
  const stories = join(root, '.planr', 'stories');
  mkdirSync(stories);
  writeFileSync(join(stories, 'TEAM-123-1000-gherkin.feature'), '');
  await change('compact', 'story');
  expect(await reserveNextId(stories, 'TEAM-123')).toBe('TEAM-123-1001');
  writeFileSync(join(stories, 'US-002-other.feature'), '');
  await expect(migrate('legacy', undefined, 'story')).rejects.toThrow(/unrecognized/i);
  mkdirSync(dir);
  writeFileSync(join(dir, 'BL-001-gherkin.feature'), '');
  await expect(migrate()).rejects.toThrow(/unrecognized/i);
});

it('rejects a staged downgrade below a committed maximum and accepts a complete one', async () => {
  mkdirSync(ledger, { recursive: true });
  writeFileSync(join(ledger, 'BL-099'), '');
  await change();
  commit('compact');
  await change('legacy');
  rmSync(ledger, { recursive: true });
  mkdirSync(ledger);
  writeFileSync(join(ledger, 'BL-001'), '');
  git('add', '-A');
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/99/);
  writeFileSync(join(ledger, 'BL-099'), '');
  git('add', '-A');
  expect(await reserveNextId(dir, 'BL')).toBe('BL-100');
});

it.each(['', '\n', '\r\n'])(
  'keeps appended attribute rules separate after rollback with original ending %j',
  async (ending) => {
    mkdirSync(dir);
    writeFileSync(attrs, `*.md text${ending}`);
    await change();
    writeFileSync(attrs, '*.png binary\n', { flag: 'a' });
    await change('legacy');
    expect(readFileSync(attrs, 'utf8')).toBe(`*.md text${ending || '\n'}*.png binary\n`);
  },
);

it('supports large marker listings through staging, conversion and reservation', async () => {
  const prefix = 'A'.repeat(210);
  await change();
  writeFileSync(ledger, `${JSON.stringify([prefix, 5000])}\n`);
  commit('compact');
  await change('legacy');
  git('add', '-A');
  expect(await reserveNextId(dir, prefix)).toBe(`${prefix}-5001`);
  commit('markers');
  await change();
  expect(await reserveNextId(dir, prefix)).toBe(`${prefix}-5002`);
});

it('isolates repository overrides for preview, backup and locking', async () => {
  const other = join(root, 'other');
  git('init', '-q', other);
  const foreign = join(other, '.git');
  vi.stubEnv('GIT_DIR', foreign);
  vi.stubEnv('GIT_WORK_TREE', other);
  vi.stubEnv('GIT_INDEX_FILE', join(foreign, 'index'));
  const { backup } = await change();
  expect(backup.startsWith(join(realpathSync(root), '.git', 'openplanr-ids-backup-'))).toBe(true);
  expect(existsSync(join(foreign, 'openplanr-ids.sqlite'))).toBe(false);
  expect(existsSync(join(root, '.git', 'openplanr-ids.sqlite'))).toBe(true);
  expect(await reserveNextId(dir, 'BL')).toBe('BL-001');
});

it.each(['missing', 'markers', 'compact'])(
  'refuses a linked parent above a nested checkout with %s storage',
  async (mode) => {
    if (mode === 'compact') await change();
    if (mode === 'markers') await reserveNextId(dir, 'BL');
    const alias = join(root, 'alias');
    symlinkSync(root, alias, 'junction');
    const target = join(alias, '.planr', 'backlog');
    await expect(reserveNextId(target, 'BL')).rejects.toThrow(/symlink/i);
    await expect(
      writeBacklogItem(target, 'BL', backlogFields({ title: 'Linked' }), '2026-01-01'),
    ).rejects.toThrow(/symlink/i);
    if (mode === 'missing') expect(existsSync(dir)).toBe(false);
  },
);

it('invalidates a stale Gherkin preview when an orphan sidecar raises the maximum', async () => {
  const stories = join(root, '.planr', 'stories');
  mkdirSync(stories);
  const preview = await migrate('compact', undefined, 'story');
  writeFileSync(join(stories, 'US-1000-gherkin.feature'), '');
  await expect(migrate('compact', preview.fingerprint, 'story')).rejects.toThrow(/stale/i);
});

it('refuses a staged downgrade missing the maximum from the index alone', async () => {
  await reserveNextId(dir, 'BL');
  await change();
  commit('compact');
  await change('legacy');
  git('add', '-A');
  git('rm', '--cached', '-q', '.planr/backlog/.issued-ids/BL-001');
  await expect(reserveNextId(dir, 'BL')).rejects.toThrow(/staged.*BL-001/);
});

it('rejects a linked parent even when the artifact directory itself appears to be a Git root', async () => {
  const target = join(root, 'target');
  git('init', '-q', join(target, 'backlog'));
  const link = join(root, 'link');
  symlinkSync(target, link, 'junction');
  await expect(reserveNextId(join(link, 'backlog'), 'BL')).rejects.toThrow(/symlink/i);
  expect(existsSync(join(target, 'backlog', '.issued-ids'))).toBe(false);
});
