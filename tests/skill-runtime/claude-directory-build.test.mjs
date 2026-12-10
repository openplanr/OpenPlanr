import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';

import {
  CLAUDE_DIRECTORY_REWRITES,
  CLAUDE_DIRECTORY_ROOT,
  renderClaudeDirectoryFile,
  replaceExactlyOnce,
  unusedRewritePaths,
} from '../../scripts/skills/claude-directory-build.mjs';
import {
  HOST_BUNDLE_ROOTS,
  inspectHostBundle,
  readDirectoryEntries,
} from '../../scripts/skills/plugin-artifact-validation.mjs';

const root = resolve(import.meta.dirname, '..', '..');
const directoryRoot = resolve(root, CLAUDE_DIRECTORY_ROOT);
const claudeRoot = resolve(root, 'dist/plugins/claude/openplanr');
const read = (base, path) => readFileSync(join(base, path), 'utf8');

function files(base) {
  return readdirSync(base, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(base.length + 1))
    .sort();
}

test('a rewrite throws when its source text is missing or repeated', () => {
  assert.equal(replaceExactlyOnce('a b c', 'b', 'x', 'f.md'), 'a x c');
  assert.throws(() => replaceExactlyOnce('a c', 'b', 'x', 'f.md'), /f\.md: .*found it nowhere/u);
  assert.throws(
    () => replaceExactlyOnce('b and b', 'b', 'x', 'f.md'),
    /f\.md: .*found it more than once/u,
  );
  const drifted = Buffer.from('Host-native workers never invoke `planr-delegate`.\n');
  assert.throws(
    () => renderClaudeDirectoryFile('skills/ship/SKILL.md', drifted),
    /skills\/ship\/SKILL\.md: the Claude directory build expects this text exactly once/u,
  );
});

test('a rewrite whose file is no longer generated is reported', () => {
  const paths = Object.keys(CLAUDE_DIRECTORY_REWRITES);
  assert.deepEqual(unusedRewritePaths(paths), []);
  assert.deepEqual(unusedRewritePaths(paths.filter((path) => path !== 'skills/ship/SKILL.md')), [
    'skills/ship/SKILL.md',
  ]);
});

test('the directory build omits the delegate skill and keeps other files as they are', () => {
  assert.equal(renderClaudeDirectoryFile('skills/delegate/SKILL.md', Buffer.from('x')), null);
  assert.equal(
    renderClaudeDirectoryFile('skills/delegate/references/native-commands.md', Buffer.from('x')),
    null,
  );
  const plain = Buffer.from('unchanged');
  assert.equal(renderClaudeDirectoryFile('skills/plan/SKILL.md', plain), plain);
});

test('every rewrite applies to the generated Claude bundle', () => {
  for (const path of Object.keys(CLAUDE_DIRECTORY_REWRITES)) {
    const source = readFileSync(join(claudeRoot, path));
    assert.doesNotThrow(() => renderClaudeDirectoryFile(path, source), path);
  }
});

test('the generated directory build is the Claude bundle without delegation', () => {
  assert.equal(HOST_BUNDLE_ROOTS['claude-directory'], CLAUDE_DIRECTORY_ROOT);
  const claude = files(claudeRoot);
  const directory = files(directoryRoot);
  assert.deepEqual(
    directory,
    claude.filter((path) => !path.startsWith('skills/delegate/')),
  );
  assert.ok(claude.includes('skills/delegate/SKILL.md'), 'the CLI-bundled plugin keeps delegate');
  assert.ok(
    existsSync(resolve(root, 'packages/cli/lib/host-packages/claude/openplanr/skills/delegate')),
  );
  assert.equal(existsSync(resolve(root, 'packages/cli/lib/host-packages/claude-directory')), false);

  for (const path of directory) {
    if (path.endsWith('.png')) continue;
    const text = read(directoryRoot, path);
    assert.doesNotMatch(text, /planr[-:]delegate|skills\/delegate\//u, path);
  }
  assert.deepEqual(
    inspectHostBundle(readDirectoryEntries(directoryRoot), { host: 'claude-directory' }).findings,
    [],
  );

  const changed = directory.filter(
    (path) => !readFileSync(join(directoryRoot, path)).equals(readFileSync(join(claudeRoot, path))),
  );
  assert.deepEqual(changed, [
    '.openplanr-content.json',
    'README.md',
    'skills/openplanr/SKILL.md',
    'skills/ship/SKILL.md',
  ]);
  assert.doesNotMatch(read(directoryRoot, 'README.md'), /`delegate`/u);
  assert.match(read(claudeRoot, 'README.md'), /When you ask `delegate`/u);
});

test('the directory build carries its own content inventory', () => {
  const inventory = JSON.parse(read(directoryRoot, '.openplanr-content.json'));
  const claudeInventory = JSON.parse(read(claudeRoot, '.openplanr-content.json'));
  assert.equal(inventory.skillCount, claudeInventory.skillCount - 1);
  assert.equal(inventory.roleCount, claudeInventory.roleCount);
  assert.deepEqual(
    inventory.files.map(({ path }) => path).sort(),
    files(directoryRoot).filter((path) => path !== '.openplanr-content.json'),
  );
});

test('both Claude manifests declare the shipped icon', () => {
  for (const base of [claudeRoot, directoryRoot]) {
    const manifest = JSON.parse(read(base, '.claude-plugin/plugin.json'));
    assert.equal(manifest.icon, './.claude-plugin/icon.png');
    assert.ok(existsSync(join(base, manifest.icon)));
  }
});
