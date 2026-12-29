#!/usr/bin/env node

import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CLAUDE_HELPER_AGENTS, readClaudeSkillSource } from './claude-skill-sources.mjs';
import {
  HOST_PLUGIN_NAME,
  projectedSkillName,
  renderCursorRule,
  renderCursorSkillBody,
  renderNamespacedSkill,
  renderUserOnlySkill,
} from './host-invocations.mjs';
import { verifySuiteResources } from './suite-verification.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const canonical = JSON.parse(
  readFileSync(join(root, 'adapters/manifests/canonical-skills.json'), 'utf8'),
);
const roles = JSON.parse(readFileSync(join(root, 'adapters/manifests/role-assets.json'), 'utf8'));
const registry = JSON.parse(readFileSync(join(root, 'skills/registry.json'), 'utf8'));
const skillIds = canonical.skillIds;
const expectedSkillIds = registry.skills.map(({ skillId }) => skillId);
const expectedHostSkillNames = expectedSkillIds.map(projectedSkillName);
const userOnlySkillIds = new Set(
  registry.skills
    .filter(({ invocation }) => invocation === 'user-only')
    .map(({ skillId }) => skillId),
);

function read(path) {
  return readFileSync(join(root, path), 'utf8').replace(/\r\n/gu, '\n');
}

function subdirectories(path) {
  return readdirSync(join(root, path), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

if (canonical.protocolVersion !== '1.8.0' || canonical.sourceFormat !== 'package-v1') {
  throw new Error('Canonical skill custody must use Protocol 1.8 package-v1 sources.');
}
if (
  JSON.stringify(skillIds) !== JSON.stringify(expectedSkillIds) ||
  canonical.aliases.length !== 0
) {
  throw new Error('Host parity requires registry-exact canonical skills and no aliases.');
}

for (const host of ['openai', 'claude']) {
  const pluginRoot = `dist/plugins/${host}/openplanr`;
  const installed = subdirectories(`${pluginRoot}/skills`);
  if (JSON.stringify(installed) !== JSON.stringify([...expectedHostSkillNames].sort())) {
    throw new Error(`${host} skill membership differs from the canonical catalog.`);
  }
  for (const skillId of skillIds) {
    const hostSkillName = projectedSkillName(skillId);
    const skill = canonical.skills.find(({ id }) => id === skillId);
    const source = skill?.entrypoint;
    const own = host === 'claude' ? readClaudeSkillSource({ repoRoot: root, skillId }) : null;
    const projected = source
      ? renderNamespacedSkill(own?.primary.bytes ?? read(source), skillId)
      : null;
    const expected =
      projected && host === 'claude' && userOnlySkillIds.has(skillId)
        ? renderUserOnlySkill(projected, skillId)
        : projected;
    if (!expected || expected !== read(`${pluginRoot}/skills/${hostSkillName}/SKILL.md`)) {
      throw new Error(
        `${host}/${skillId} does not preserve its canonical namespaced skill projection.`,
      );
    }
    for (const [path, bytes] of [
      ...(own?.references ?? []).map((entry) => [
        `skills/${hostSkillName}/${entry.path}`,
        entry.bytes,
      ]),
      ...(own?.agents ?? []).map((entry) => [entry.path, entry.bytes]),
    ])
      if (read(`${pluginRoot}/${path}`) !== bytes)
        throw new Error(`${host}/${skillId} does not preserve its own ${path}.`);
    const resourceHost = host === 'openai' ? 'codex' : 'claude-code';
    verifySuiteResources({
      repoRoot: root,
      registryRow: registry.skills.find((row) => row.skillId === skillId),
      host: resourceHost,
      pluginRoot: join(root, pluginRoot),
      skillRoot: `skills/${hostSkillName}`,
    });
  }
  for (const obsolete of ['commands', 'codex-skills']) {
    if (existsSync(join(root, pluginRoot, obsolete))) {
      throw new Error(`${pluginRoot}/${obsolete} is an obsolete duplicate surface.`);
    }
  }
}

for (const [host, manifestPath] of [
  ['openai', 'dist/plugins/openai/openplanr/.codex-plugin/plugin.json'],
  ['claude', 'dist/plugins/claude/openplanr/.claude-plugin/plugin.json'],
]) {
  const manifest = JSON.parse(read(manifestPath));
  if (manifest.name !== HOST_PLUGIN_NAME)
    throw new Error(`${host} plugin must expose the ${HOST_PLUGIN_NAME} namespace.`);
  for (const skillId of skillIds) {
    const bytes = read(
      `dist/plugins/${host}/openplanr/skills/${projectedSkillName(skillId)}/SKILL.md`,
    );
    if (!new RegExp(`^name: ${projectedSkillName(skillId)}$`, 'mu').test(bytes)) {
      throw new Error(`${host}/${skillId} does not expose its short host name.`);
    }
  }
}

const actualAgentFiles = readdirSync(join(root, 'dist/plugins/claude/openplanr/agents'), {
  withFileTypes: true,
})
  .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
  .map((entry) => entry.name)
  .sort();
const expectedAgentFiles = [...roles.roleIds, ...CLAUDE_HELPER_AGENTS]
  .map((id) => `${id}.md`)
  .sort();
if (
  roles.roleIds.length !== 9 ||
  JSON.stringify(actualAgentFiles) !== JSON.stringify(expectedAgentFiles)
) {
  throw new Error(
    `Claude agent parity requires nine roles and the helper agents; found ${actualAgentFiles.join(', ')}.`,
  );
}

const cursorRules = readdirSync(join(root, 'dist/plugins/cursor/openplanr/rules'), {
  withFileTypes: true,
})
  .filter((entry) => entry.isFile() && entry.name.endsWith('.mdc'))
  .map((entry) => entry.name.slice(0, -4))
  .sort();
if (JSON.stringify(cursorRules) !== JSON.stringify([...skillIds].sort())) {
  throw new Error('Cursor rule membership differs from the canonical catalog.');
}

for (const skill of canonical.skills) {
  const cursorPath = `dist/plugins/cursor/openplanr/rules/${skill.id}.mdc`;
  const expected = renderCursorRule({
    description: skill.description,
    body: renderCursorSkillBody(
      read(skill.entrypoint),
      skill.id,
      skill.resources.filter(({ hosts }) => hosts.includes('cursor')),
    ),
    userOnly: userOnlySkillIds.has(skill.id),
  });
  if (read(cursorPath) !== expected)
    throw new Error(
      `cursor/${skill.id} does not preserve its resource-aware canonical projection.`,
    );
  verifySuiteResources({
    repoRoot: root,
    registryRow: registry.skills.find((row) => row.skillId === skill.id),
    host: 'cursor',
    pluginRoot: join(root, 'dist/plugins/cursor/openplanr'),
    skillRoot: `rules/${skill.id}`,
  });
}

for (const generatedRoot of [
  'dist/plugins/openai/openplanr',
  'dist/plugins/claude/openplanr',
  'dist/plugins/cursor/openplanr',
]) {
  if (lstatSync(join(root, generatedRoot)).isSymbolicLink()) {
    throw new Error(`${generatedRoot} must be a self-contained directory, not a symlink.`);
  }
}

process.stdout.write(
  `${JSON.stringify(
    {
      ok: true,
      protocolVersion: '1.8.0',
      skills: skillIds.length,
      claudeAgents: actualAgentFiles.length,
      hosts: ['openai', 'claude', 'cursor'],
      aliases: 0,
      generatedCommands: 0,
    },
    null,
    2,
  )}\n`,
);
