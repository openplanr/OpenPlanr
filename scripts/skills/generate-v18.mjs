#!/usr/bin/env node

import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  EXPECTED_ROLE_IDS,
  listRegularFiles,
  readSkillSourceRegistry,
  readStandardSkillPackage,
} from '../../packages/skill-runtime/src/catalog.mjs';
import {
  parseMarkdownAsset,
  sha256Bytes,
} from '../../packages/skill-runtime/src/compiler/index.mjs';
import { linkSkillProjection } from '../../packages/skill-runtime/src/linker/index.mjs';
import { renderOpenAiSkillMetadata } from '../../packages/skill-runtime/src/packaging/index.mjs';
import {
  CLAUDE_DIRECTORY_OMITTED_SKILLS,
  CLAUDE_DIRECTORY_ROOT,
  renderClaudeDirectoryFile,
  unusedRewritePaths,
} from './claude-directory-build.mjs';
import { CLI_GENERATED_RESOURCES } from './cli-resources.mjs';
import {
  CONNECTION_SKILL_IDS,
  CONNECTIONS_CATALOG,
  CONNECTORS_REFERENCE,
  findProductMentions,
  readConnectionsCatalog,
  renderConnectors,
} from './connectors.mjs';
import { buildDesignSkillResources, DESIGN_SKILL_IDS } from './design-resources.mjs';
import { readHistoricalCustody } from './historical-custody.mjs';
import {
  HOST_PLUGIN_NAME,
  namespacedInvocation,
  projectedSkillName,
  renderCursorRule,
  renderCursorSkillBody,
  renderNamespacedSkill,
  renderUserOnlySkill,
} from './host-invocations.mjs';
import {
  CLAUDE_PLUGIN_ICON,
  CLAUDE_PLUGIN_LISTING,
  PLUGIN_AUTHOR,
  PLUGIN_DESCRIPTION,
  PLUGIN_LICENSE,
} from './plugin-metadata.mjs';
import { renderClaudePluginReadme } from './plugin-readme.mjs';
import { syncGeneratedOutputs } from './projection-custody.mjs';
import { resourceBytes } from './resource-bytes.mjs';
import { fillSkillCliTokens } from './skill-cli.mjs';
import { resourceFootprint, suiteLocalResources } from './suite-resources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const option = process.argv[2];
if (!['--write', '--check'].includes(option) || process.argv.length !== 3) {
  process.stderr.write('Usage: node scripts/skills/generate-v18.mjs <--write|--check>\n');
  process.exit(2);
}
const mode = option.slice(2);
// Host packages ship inside the CLI package, so their manifests carry its version and links.
const cliPackage = JSON.parse(readFileSync(resolve(root, 'packages/cli/package.json'), 'utf8'));
const pluginVersion = cliPackage.version;
const repositoryUrl = cliPackage.repository.url.replace(/^git\+/u, '').replace(/\.git$/u, '');
const registry = readSkillSourceRegistry({ repoRoot: root, verifyDescriptions: mode === 'check' });
if (mode === 'write') {
  writeFileSync(resolve(root, 'skills/registry.json'), `${JSON.stringify(registry, null, 2)}\n`);
}
const skillIds = registry.skills.map(({ skillId }) => skillId);
const historicalCustody = readHistoricalCustody({ root });
const priorCanonicalPath = resolve(root, 'adapters/manifests/canonical-skills.json');
const priorCanonical = existsSync(priorCanonicalPath)
  ? JSON.parse(readFileSync(priorCanonicalPath, 'utf8'))
  : { skills: [] };
if (!Array.isArray(priorCanonical.skills))
  throw new Error('Malformed prior canonical skill manifest.');
const priorCanonicalResourceDigests = [
  ...historicalCustody.resources,
  ...priorCanonical.skills.flatMap(({ id, resources }) =>
    resources.map(({ path, digest }) => ({ target: `skills/${id}/${path}`, sha256: digest })),
  ),
];
if (historicalCustody.unavailable.length > 0) {
  process.stderr.write(
    'Historical generated custody is unavailable in this checkout; unknown or modified old files will be preserved.\n',
  );
}

const outputs = new Map();
const tracked = new Set();
const executable = new Set();
const generatedRoots = Object.freeze([
  'dist/plugins/openai',
  'dist/plugins/claude',
  'dist/plugins/cursor',
  'dist/claude-directory',
  'packages/cli/lib/host-packages',
]);
const operateAdvisorDestinations = Object.freeze([
  'planr-ceo-review',
  'planr-cto-review',
  'planr-cpo-review',
  'planr-cmo-review',
  'planr-coo-review',
]);
const trackerConnectionDestinations = Object.freeze(['planr-sync', 'planr-sprint', 'planr-status']);
// Skills that call the openplanr CLI, the shared template each one's CLI reference uses and its command.
const cliReferenceSources = Object.freeze({
  'planr-delegate': { source: 'skills/shared/openplanr-cli-optional.md', command: 'delegate' },
});
const findingsDestinations = Object.freeze(['planr-ship', 'planr-investigate']);
const failFirstDestinations = Object.freeze(['planr-ship', 'planr-investigate']);
const returnContractDestinations = Object.freeze([
  'planr-spec',
  'planr-plan',
  'planr-plan-review',
  'planr-operate',
  'planr-ship',
  'planr-release',
]);
const connectionsCatalog = readConnectionsCatalog(root);
const connectorsMarkdown = renderConnectors(connectionsCatalog);
const sharedSkillResources = Object.freeze([
  {
    source: 'packages/design/references/design-spec-template.md',
    destination: 'agents/shared/modes/shared/design-spec-template.md',
    executable: false,
  },
  ...DESIGN_SKILL_IDS.flatMap((skillId) =>
    listRegularFiles(resolve(root, 'packages/design/references'), {
      relativeTo: resolve(root, 'packages/design/references'),
    }).map((path) => ({
      source: `packages/design/references/${path}`,
      destination: `skills/${skillId}/references/${path}`,
      executable: false,
    })),
  ),
  ...['packages/cli/lib', 'packages/integrations/src'].flatMap((directory) => [
    {
      source: 'packages/protocol/src/names.mjs',
      destination: `${directory}/names.mjs`,
      executable: false,
    },
    {
      source: 'packages/protocol/src/names.d.mts',
      destination: `${directory}/names.d.mts`,
      executable: false,
    },
  ]),
  ...['planning-folder.mjs', 'planning-folder.d.mts'].map((name) => ({
    source: `packages/protocol/src/${name}`,
    destination: `packages/cli/lib/${name}`,
    executable: false,
  })),
  {
    source: 'packages/integrations/src/portable-sync.mjs',
    destination: 'packages/cli/lib/integrations.mjs',
    executable: false,
  },
  {
    source: 'packages/integrations/src/portable-sync.d.mts',
    destination: 'packages/cli/lib/integrations.d.mts',
    executable: false,
  },
  {
    source: 'packages/artifact/lib/artifact/internal/planr-home.mjs',
    destination: 'packages/cli/lib/planr-home.mjs',
    executable: false,
  },
  {
    source: 'packages/artifact/lib/artifact/internal/planr-home.d.mts',
    destination: 'packages/cli/lib/planr-home.d.mts',
    executable: false,
  },
  ...CLI_GENERATED_RESOURCES,
  ...['planr-operate', 'planr-chair-review', 'planr-challenger-review']
    .concat(operateAdvisorDestinations)
    .map((skillId) => ({
      source: 'skills/shared/note-checklist.md',
      destination: `skills/${skillId}/references/note-checklist.md`,
      executable: false,
    })),
  ...operateAdvisorDestinations.map((skillId) => ({
    source: 'skills/shared/operate-advisor-contract.md',
    destination: `skills/${skillId}/references/operate-advisor-contract.md`,
    executable: false,
  })),
  ...trackerConnectionDestinations.map((skillId) => ({
    source: 'skills/shared/tracker-connections.md',
    destination: `skills/${skillId}/references/tracker-connections.md`,
    executable: false,
  })),
  ...['backlog-item.mjs', 'backlog-item.d.mts'].map((name) => ({
    source: `skills/shared/${name}`,
    destination: `packages/cli/lib/${name}`,
    executable: false,
  })),
  ...findingsDestinations.flatMap((skillId) => [
    {
      source: 'skills/shared/backlog-filing.md',
      destination: `skills/${skillId}/references/backlog-filing.md`,
      executable: false,
    },
    {
      source: 'skills/shared/findings.md',
      destination: `skills/${skillId}/references/findings.md`,
      executable: false,
    },
  ]),
  ...failFirstDestinations.map((skillId) => ({
    source: 'skills/shared/fail-first.md',
    destination: `skills/${skillId}/references/fail-first.md`,
    executable: false,
  })),
  ...returnContractDestinations.map((skillId) => ({
    source: 'skills/shared/return-contract.md',
    destination: `skills/${skillId}/references/return-contract.md`,
    executable: false,
  })),
  ...Object.entries(cliReferenceSources).map(([skillId, { source, command }]) => ({
    source,
    destination: `skills/${skillId}/references/openplanr-cli.md`,
    executable: false,
    command,
  })),
]);

const sourceProjections = new Map(
  sharedSkillResources.map(({ source, destination, command }) => [
    destination,
    source.endsWith('.md')
      ? Buffer.from(fillSkillCliTokens(read(source), pluginVersion, command))
      : readFileSync(resolve(root, source)),
  ]),
);
const sourceExecutables = new Set(
  sharedSkillResources.filter(({ executable }) => executable).map(({ destination }) => destination),
);
for (const skillId of CONNECTION_SKILL_IDS)
  sourceProjections.set(
    `skills/${skillId}/${CONNECTORS_REFERENCE}`,
    Buffer.from(connectorsMarkdown),
  );
for (const row of registry.skills) {
  sourceProjections.set(
    `skills/${row.skillId}/agents/openai.yaml`,
    Buffer.from(
      renderOpenAiSkillMetadata({
        skillId: row.skillId,
        description: row.description,
        allowImplicitInvocation: row.invocation !== 'user-only',
      }),
    ),
  );
}
syncGeneratedOutputs({
  root,
  scope: 'source-projections',
  outputs: sourceProjections,
  executable: sourceExecutables,
  ownedRoots: [
    'skills',
    'packages/cli/lib',
    'packages/integrations/src',
    'agents/shared/modes/shared',
  ],
  bootstrap: [
    ...priorCanonicalResourceDigests.filter(({ target }) => sourceProjections.has(target)),
    ...historicalCustody.copies,
  ],
  mode,
  // These directories also contain canonical hand-written resources owned by other generators.
  completeRoots: false,
});

const resources = buildDesignSkillResources({ repoRoot: root });
for (const skillId of [...DESIGN_SKILL_IDS, 'planr-plan']) {
  const manifestPath = resolve(root, `skills/${skillId}/openplanr.skill.json`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const expectedResources = [
    ...manifest.resources.filter(
      ({ path }) => !path.startsWith('schemas/') && !path.startsWith('scripts/'),
    ),
    ...resources.map(({ bytes: _bytes, ...resource }) => ({
      ...resource,
      hosts: manifest.hosts,
    })),
  ];
  const expectedManifest = `${JSON.stringify({ ...manifest, resources: expectedResources }, null, 2)}\n`;
  syncGeneratedOutputs({
    root,
    scope: `canonical-runtime-${skillId}`,
    outputs: new Map(resources.map(({ path, bytes }) => [`skills/${skillId}/${path}`, bytes])),
    executable: new Set(
      resources
        .filter(({ executable }) => executable)
        .map(({ path }) => `skills/${skillId}/${path}`),
    ),
    ownedRoots: [`skills/${skillId}/scripts`, `skills/${skillId}/schemas`],
    bootstrap: priorCanonicalResourceDigests,
    mode,
  });
  // Retirements are proven before changing the declaration that describes the new closure.
  if (mode === 'write') writeFileSync(manifestPath, expectedManifest);
  else if (readFileSync(manifestPath, 'utf8') !== expectedManifest)
    throw new Error(`${skillId} runtime resource declarations drifted.`);
}

function json(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function read(path) {
  return readFileSync(resolve(root, path), 'utf8').replace(/\r\n/gu, '\n');
}

function add(path, bytes, { checkedIn = false, isExecutable = false } = {}) {
  if (outputs.has(path)) throw new Error(`Duplicate generated path: ${path}`);
  outputs.set(path, resourceBytes(bytes));
  if (checkedIn) tracked.add(path);
  if (isExecutable) executable.add(path);
}

function hostResources(packageInfo, host) {
  return packageInfo.resources.filter(({ hosts }) => hosts.includes(host));
}

function assertCanonicalSkill(packageInfo) {
  const { row, manifest, markdown, skillDir } = packageInfo;
  if (manifest.execution !== 'host-agent') {
    throw new Error(`${row.skillId} must execute in the active host agent.`);
  }
  if (/\{\{[A-Z0-9_]+\}\}/u.test(markdown)) {
    throw new Error(`${row.skillId} contains an unresolved custom variable.`);
  }
  if (/installed(?:-| )package(?:-| )root/iu.test(markdown)) {
    throw new Error(`${row.skillId} contains installed-package-root prose.`);
  }
  if (['planr-plan', 'planr-spec', 'planr-ship', ...DESIGN_SKILL_IDS].includes(row.skillId)) {
    const forbidden = [
      /`(?:open)?planr\s+plan(?:\s|`)/u,
      /`(?:open)?planr\s+spec\s+decompose(?:\s|`)/u,
      /`(?:open)?planr-pipeline(?:\s|`)/u,
      /ANTHROPIC_API_KEY|OPENAI_API_KEY|OLLAMA/iu,
    ];
    if (forbidden.some((pattern) => pattern.test(markdown))) {
      throw new Error(`${row.skillId} contains a forbidden semantic subprocess dependency.`);
    }
  }
  if (CONNECTION_SKILL_IDS.includes(row.skillId)) {
    const products = findProductMentions(markdown, connectionsCatalog);
    if (products.length > 0)
      throw new Error(
        `${row.skillId} names ${products.join(', ')}; name the category placeholder and keep products in ${CONNECTIONS_CATALOG}.`,
      );
  }
  const parsed = parseMarkdownAsset(markdown, { expectedName: row.skillId });
  const resourceAssets = packageInfo.resources.map((resource) => ({
    path: resource.path,
    bytes: readFileSync(resource.absolute, 'utf8'),
  }));
  linkSkillProjection({
    skillId: row.skillId,
    host: 'canonical',
    primary: { path: 'SKILL.md', bytes: markdown },
    references: resourceAssets.filter(({ path }) => path.startsWith('references/')),
    auxiliary: resourceAssets.filter(({ path }) => !path.startsWith('references/')),
  });
  const declared = new Set(packageInfo.resources.map(({ path }) => path));
  for (const folder of ['references', 'scripts', 'assets', 'schemas', 'templates', 'agents']) {
    const directory = resolve(skillDir, folder);
    for (const path of listRegularFiles(directory, { relativeTo: skillDir })) {
      if (!declared.has(path)) throw new Error(`${row.skillId} has undeclared resource ${path}.`);
    }
  }
  return parsed;
}

if (registry.sourceFormat !== 'package-v1' || registry.protocolVersion !== '1.8.0') {
  throw new Error('The canonical registry must use Protocol 1.8 package-v1 sources.');
}
if (new Set(skillIds).size !== skillIds.length || registry.aliases.length !== 0) {
  throw new Error('The canonical registry must contain unique skills and zero aliases.');
}

const skillRows = [];
for (const row of registry.skills) {
  const packageInfo = readStandardSkillPackage({ repoRoot: root, registryRow: row });
  const parsed = assertCanonicalSkill(packageInfo);
  const hostSkillName = projectedSkillName(row.skillId);
  const userOnly = row.invocation === 'user-only';
  const sourceDigest = sha256Bytes(packageInfo.markdown);
  const resources = packageInfo.resources.map(({ absolute, ...resource }) => ({
    ...resource,
    digest: sha256Bytes(readFileSync(absolute)),
  }));

  for (const [host, pluginRoot] of [
    ['codex', 'dist/plugins/openai/openplanr'],
    ['claude-code', 'dist/plugins/claude/openplanr'],
  ]) {
    const skillRoot = `skills/${hostSkillName}`;
    const destination = `${pluginRoot}/${skillRoot}`;
    const hostMarkdown = renderNamespacedSkill(packageInfo.markdown, row.skillId);
    add(
      `${destination}/SKILL.md`,
      userOnly && host === 'claude-code'
        ? renderUserOnlySkill(hostMarkdown, row.skillId)
        : hostMarkdown,
    );
    const localResources = suiteLocalResources(packageInfo, host);
    // The native suite declaration lists local files; its complete closure is owned by
    // the exhaustive package content inventory, rather than a standalone skill directory.
    if (host === 'codex')
      add(
        `${destination}/openplanr.skill.json`,
        json({
          ...packageInfo.manifest,
          resources: localResources.map(
            ({ absolute: _absolute, bytes: _bytes, ...resource }) => resource,
          ),
        }),
      );
    for (const resource of localResources) {
      if (host === 'codex' && resource.path === 'agents/openai.yaml') {
        add(
          `${destination}/${resource.path}`,
          renderOpenAiSkillMetadata({
            skillId: row.skillId,
            description: row.description,
            invocation: namespacedInvocation(row.skillId, 'codex'),
            allowImplicitInvocation: !userOnly,
          }),
        );
      } else
        add(`${destination}/${resource.path}`, resource.bytes, {
          isExecutable: resource.executable,
        });
    }
  }

  const cursorBody = renderCursorSkillBody(
    packageInfo.markdown,
    row.skillId,
    hostResources(packageInfo, 'cursor'),
  );
  const cursorPluginRoot = 'dist/plugins/cursor/openplanr';
  const cursorSkillRoot = `rules/${row.skillId}`;
  add(
    `${cursorPluginRoot}/rules/${row.skillId}.mdc`,
    renderCursorRule({ description: parsed.fields.description, body: cursorBody, userOnly }),
  );
  for (const resource of suiteLocalResources(packageInfo, 'cursor').filter(
    ({ path }) => !path.startsWith('agents/'),
  ))
    add(`${cursorPluginRoot}/${cursorSkillRoot}/${resource.path}`, resource.bytes, {
      isExecutable: resource.executable,
    });

  skillRows.push({
    id: row.skillId,
    version: row.skillVersion,
    source: row.source,
    entrypoint: row.baseline,
    description: parsed.fields.description,
    sourceDigest,
    resources,
    contracts: row.contracts,
    ruleIds: row.ruleIds,
    contribution: row.contribution,
    authorityClass: row.authorityClass,
    utilityRequirements: row.utilityRequirements ?? [],
  });
}

const roleSources = listRegularFiles(resolve(root, 'agents'), { relativeTo: root }).filter((path) =>
  path.endsWith('/AGENT.md'),
);
if (roleSources.length !== 9)
  throw new Error(`Expected nine canonical role agents, got ${roleSources.length}.`);
const roleRows = roleSources
  .map((source) => {
    const bytes = read(source)
      .replaceAll('{{WORKFLOW_PREFIX}}', `/${HOST_PLUGIN_NAME}:`)
      .replaceAll('{{AGENTS_ROOT}}', '${CLAUDE_PLUGIN_ROOT}/references/agents')
      .replaceAll('{{PIPELINE_PACKAGE_ROOT}}', '${CLAUDE_PLUGIN_ROOT}/references/pipeline')
      .replaceAll('{{PROJECT_STACKS_ROOT}}', '.planr/stacks')
      .replaceAll('{{LEGACY_PROJECT_STACKS_ROOT}}', '.claude/stacks');
    const name = /^name:\s*([^\n]+)$/mu.exec(bytes)?.[1]?.replace(/["']/gu, '').trim();
    if (!name || !EXPECTED_ROLE_IDS.includes(name))
      throw new Error(`Invalid role identity in ${source}.`);
    const destination = `dist/plugins/claude/openplanr/agents/${name}.md`;
    add(destination, bytes);
    return { id: name, source, path: destination, digest: sha256Bytes(bytes) };
  })
  .sort((left, right) => left.id.localeCompare(right.id));

for (const source of listRegularFiles(resolve(root, 'agents/shared'), { relativeTo: root })) {
  const bytes = read(source)
    .replaceAll('{{WORKFLOW_PREFIX}}', `/${HOST_PLUGIN_NAME}:`)
    .replaceAll('{{AGENTS_ROOT}}', '${CLAUDE_PLUGIN_ROOT}/references/agents')
    .replaceAll('{{PIPELINE_PACKAGE_ROOT}}', '${CLAUDE_PLUGIN_ROOT}/references/pipeline')
    .replaceAll('{{PROJECT_STACKS_ROOT}}', '.planr/stacks')
    .replaceAll('{{LEGACY_PROJECT_STACKS_ROOT}}', '.claude/stacks');
  add(`dist/plugins/claude/openplanr/references/${source}`, bytes);
}
for (const source of listRegularFiles(resolve(root, 'packages/pipeline/stacks'), {
  relativeTo: resolve(root, 'packages/pipeline'),
})) {
  add(
    `dist/plugins/claude/openplanr/references/pipeline/${source}`,
    read(`packages/pipeline/${source}`),
  );
}

add(
  'dist/plugins/openai/openplanr/.codex-plugin/plugin.json',
  json({
    name: HOST_PLUGIN_NAME,
    version: pluginVersion,
    description: PLUGIN_DESCRIPTION,
    author: PLUGIN_AUTHOR,
    license: PLUGIN_LICENSE,
    skills: './skills/',
  }),
);
const { displayName, keywords, ...listingLinks } = CLAUDE_PLUGIN_LISTING;
add(
  'dist/plugins/claude/openplanr/.claude-plugin/plugin.json',
  json({
    name: HOST_PLUGIN_NAME,
    displayName,
    version: pluginVersion,
    description: PLUGIN_DESCRIPTION,
    author: PLUGIN_AUTHOR,
    homepage: cliPackage.homepage,
    repository: repositoryUrl,
    license: PLUGIN_LICENSE,
    keywords,
    icon: './.claude-plugin/icon.png',
    ...listingLinks,
  }),
);
add(
  'dist/plugins/claude/openplanr/.claude-plugin/icon.png',
  readFileSync(resolve(root, CLAUDE_PLUGIN_ICON)),
);
add(
  'dist/plugins/claude/openplanr/README.md',
  renderClaudePluginReadme({
    repoRoot: root,
    pluginVersion,
  }),
);
add(
  'dist/plugins/cursor/openplanr/manifest.json',
  json({
    name: 'openplanr',
    version: pluginVersion,
    ruleCount: skillRows.length,
    rules: skillRows.map(({ id }) => `rules/${id}.mdc`),
  }),
);

for (const [host, prefix] of [
  ['openai', 'dist/plugins/openai/openplanr/'],
  ['claude-code', 'dist/plugins/claude/openplanr/'],
  ['cursor', 'dist/plugins/cursor/openplanr/'],
]) {
  add(`${prefix}LICENSE`, readFileSync(resolve(root, 'LICENSE')));
  add(`${prefix}CONNECTORS.md`, connectorsMarkdown);
  const files = [...outputs.entries()]
    .filter(([path]) => path.startsWith(prefix))
    .map(([path, bytes]) => ({
      path: path.slice(prefix.length),
      digest: sha256Bytes(bytes),
    }))
    .sort((left, right) => left.path.localeCompare(right.path));
  add(
    `${prefix}.openplanr-content.json`,
    json({
      kind: 'openplanr-host-package-content',
      schemaVersion: '1.0.0',
      protocolVersion: '1.8.0',
      host,
      skillCount: skillRows.length,
      roleCount: host === 'claude-code' ? roleRows.length : 0,
      files,
      contentDigest: sha256Bytes(json(files)),
    }),
  );
}

const CAPABILITY_FAMILY_TITLES = new Map([
  ['planning', 'Plan and specify'],
  ['implementation', 'Implement'],
  ['quality', 'Review and QA'],
  ['design', 'Design'],
  ['diagram', 'Diagrams'],
  ['artifact', 'Artifact reviews'],
  ['release', 'Land and release'],
  ['diagnostics', 'Setup and diagnostics'],
  ['planning-tools', 'Status, routing and sync'],
  ['operate', 'Operate'],
  ['operate-advisor', 'Operate advisors'],
  ['operate-synthesis', 'Operate synthesis'],
]);
const roleDescriptions = new Map(
  roleRows.map(({ id, source }) => [
    id,
    parseMarkdownAsset(read(source), { expectedName: id }).fields.description,
  ]),
);
// The compact inventory the CLI renders into CLAUDE.md and AGENTS.md so a host agent
// sees every skill and agent, not only the three workflow entry points.
add(
  'packages/cli/lib/host-packages/capability-map.json',
  json({
    kind: 'openplanr-capability-map',
    schemaVersion: '1.0.0',
    pluginVersion,
    families: [...CAPABILITY_FAMILY_TITLES].map(([id, title]) => ({ id, title })),
    skills: registry.skills.map((row) => {
      if (!CAPABILITY_FAMILY_TITLES.has(row.family)) {
        throw new Error(`No capability family title for ${row.skillId} (${row.family}).`);
      }
      return {
        id: row.skillId,
        name: projectedSkillName(row.skillId),
        family: row.family,
        description: row.description,
        useWhen: row.triggerPolicy.include,
        notFor: row.triggerPolicy.exclude,
        deferTo: row.triggerPolicy.deferTo,
        userInvoked: row.invocation === 'user-only',
      };
    }),
    agents: roleRows.map(({ id }) => ({ id, description: roleDescriptions.get(id) })),
  }),
);

add(
  'packages/cli/lib/host-packages/adapter-registry.json',
  json({
    kind: 'host-native-adapter-registry',
    schemaVersion: '1.0.0',
    protocolVersion: '1.8.0',
    pipelineVersion: JSON.parse(read('packages/pipeline/package.json')).version,
    pluginVersion,
    adapters: [
      {
        id: 'claude-code',
        version: pluginVersion,
        capabilityLevel: 'product',
        installScopes: ['user', 'project'],
        capabilities: { interactiveQuestions: 'native' },
      },
      {
        id: 'codex',
        version: pluginVersion,
        capabilityLevel: 'product',
        installScopes: ['user', 'project'],
        capabilities: { interactiveQuestions: 'native' },
      },
      {
        id: 'cursor',
        version: pluginVersion,
        capabilityLevel: 'workflow',
        installScopes: ['project'],
        capabilities: { interactiveQuestions: 'chat' },
      },
    ],
  }),
);
add(
  'dist/plugins/openai/.claude-plugin/marketplace.json',
  json({
    name: 'openplanr-local',
    owner: { name: PLUGIN_AUTHOR.name },
    metadata: { version: pluginVersion, description: 'Generated local OpenPlanr package.' },
    plugins: [
      {
        name: HOST_PLUGIN_NAME,
        source: './openplanr',
        version: pluginVersion,
        description: PLUGIN_DESCRIPTION,
        strict: true,
      },
    ],
  }),
);
add(
  'dist/plugins/claude/.claude-plugin/marketplace.json',
  json({
    $schema: 'https://json.schemastore.org/claude-code-marketplace.json',
    name: 'openplanr-local',
    owner: { name: PLUGIN_AUTHOR.name },
    metadata: { version: pluginVersion, description: 'Generated local OpenPlanr package.' },
    plugins: [
      {
        name: HOST_PLUGIN_NAME,
        source: './openplanr',
        version: pluginVersion,
        description: PLUGIN_DESCRIPTION,
        strict: true,
      },
    ],
  }),
);

for (const [path, bytes] of [...outputs.entries()]) {
  if (!path.startsWith('dist/plugins/')) continue;
  add(`packages/cli/lib/host-packages/${path.slice('dist/plugins/'.length)}`, bytes, {
    isExecutable: executable.has(path),
  });
}

// The Claude directory build stays outside dist/plugins, so the CLI package never carries it.
const claudePrefix = 'dist/plugins/claude/openplanr/';
const directoryFiles = [];
for (const [path, bytes] of [...outputs.entries()]) {
  if (!path.startsWith(claudePrefix)) continue;
  const relativePath = path.slice(claudePrefix.length);
  if (relativePath === '.openplanr-content.json') continue;
  const rendered = renderClaudeDirectoryFile(relativePath, bytes);
  if (rendered === null) continue;
  add(`${CLAUDE_DIRECTORY_ROOT}/${relativePath}`, rendered, {
    isExecutable: executable.has(path),
  });
  directoryFiles.push({ path: relativePath, digest: sha256Bytes(rendered) });
}
const unusedRewrites = unusedRewritePaths(
  [...outputs.keys()]
    .filter((path) => path.startsWith(claudePrefix))
    .map((path) => path.slice(claudePrefix.length)),
);
if (unusedRewrites.length > 0)
  throw new Error(
    `Claude directory rewrites name files the Claude bundle no longer has: ${unusedRewrites.join(', ')}.`,
  );
directoryFiles.sort((left, right) => left.path.localeCompare(right.path));
add(
  `${CLAUDE_DIRECTORY_ROOT}/.openplanr-content.json`,
  json({
    kind: 'openplanr-host-package-content',
    schemaVersion: '1.0.0',
    protocolVersion: '1.8.0',
    host: 'claude-code',
    skillCount: skillRows.filter(
      ({ id }) => !CLAUDE_DIRECTORY_OMITTED_SKILLS.includes(projectedSkillName(id)),
    ).length,
    roleCount: roleRows.length,
    files: directoryFiles,
    contentDigest: sha256Bytes(json(directoryFiles)),
  }),
);

add('docs/generated/connectors.md', connectorsMarkdown, { checkedIn: true });

const membership = {
  kind: 'canonical-skill-membership',
  schemaVersion: '1.0.0',
  protocolVersion: '1.8.0',
  skillIds,
};
add('packages/skill-runtime/contributions/canonical-skills.json', json(membership), {
  checkedIn: true,
});

for (const contribution of [...new Set(skillRows.map(({ contribution }) => contribution))].sort()) {
  add(
    `packages/skill-runtime/contributions/${contribution}.json`,
    json({
      kind: 'openplanr-skill-contribution',
      schemaVersion: '1.0.0',
      protocolVersion: '1.8.0',
      id: contribution,
      skills: skillRows
        .filter((row) => row.contribution === contribution)
        .map(({ id, source, authorityClass, utilityRequirements }) => ({
          id,
          source,
          authorityClass,
          utilityRequirements,
        })),
    }),
    { checkedIn: true },
  );
}

const canonicalManifest = {
  kind: 'canonical-skill-assets',
  schemaVersion: '2.0.0',
  protocolVersion: '1.8.0',
  sourceFormat: 'package-v1',
  skillIds,
  aliases: [],
  skills: skillRows,
};
canonicalManifest.membershipDigest = sha256Bytes(json(skillIds));
add('adapters/manifests/canonical-skills.json', json(canonicalManifest), { checkedIn: true });
add(
  'adapters/manifests/role-assets.json',
  json({
    kind: 'role-adapter-assets',
    schemaVersion: '2.0.0',
    protocolVersion: '1.8.0',
    roleIds: roleRows.map(({ id }) => id),
    aliases: [],
    roles: roleRows,
  }),
  { checkedIn: true },
);

const footprint = {
  kind: 'openplanr-skill-footprint',
  schemaVersion: '1.0.0',
  canonical: registry.skills.map((row) => {
    const packageInfo = readStandardSkillPackage({ repoRoot: root, registryRow: row });
    return {
      skillId: row.skillId,
      ...resourceFootprint([
        { bytes: Buffer.from(packageInfo.markdown) },
        { bytes: readFileSync(resolve(packageInfo.skillDir, 'openplanr.skill.json')) },
        ...packageInfo.resources.map(({ absolute }) => ({ bytes: readFileSync(absolute) })),
      ]),
    };
  }),
  suites: ['openai', 'claude', 'cursor'].map((host) => ({
    host,
    ...resourceFootprint(
      [...outputs]
        .filter(([path]) => path.startsWith(`dist/plugins/${host}/openplanr/`))
        .map(([path, bytes]) => ({ path, bytes })),
    ),
  })),
};
add('adapters/manifests/skill-footprint.json', json(footprint));

const generatedAssets = [...outputs.entries()]
  .map(([path, bytes]) => ({
    path,
    digest: sha256Bytes(bytes),
    generated: !tracked.has(path),
  }))
  .sort((left, right) => left.path.localeCompare(right.path));
add(
  'adapters/manifests/generated-assets.json',
  json({
    kind: 'adapter-generated-assets',
    schemaVersion: '2.0.0',
    protocolVersion: '1.8.0',
    generator: 'scripts/skills/generate-v18.mjs',
    assets: generatedAssets,
  }),
);

const openAiAssets = [...outputs.entries()]
  .filter(([path]) => path.startsWith('dist/plugins/openai/openplanr/skills/'))
  .map(([path, bytes]) => ({
    path: path.slice('dist/plugins/openai/openplanr/'.length),
    digest: sha256Bytes(bytes),
  }));
add(
  'adapters/manifests/codex-plugin-content.json',
  json({
    kind: 'codex-plugin-skill-content',
    schemaVersion: '2.0.0',
    protocolVersion: '1.8.0',
    plugin: HOST_PLUGIN_NAME,
    version: pluginVersion,
    skillRoot: './skills/',
    canonicalSkillCount: skillRows.length,
    compatibilityAliasCount: 0,
    skillCount: skillRows.length,
    assetCount: openAiAssets.length,
    skills: skillRows.map(({ id, description }) => ({
      skillId: id,
      projectedName: projectedSkillName(id),
      invocation: namespacedInvocation(id, 'codex'),
      description,
      entrypoint: `skills/${projectedSkillName(id)}/SKILL.md`,
      assets: openAiAssets.filter(({ path }) =>
        path.startsWith(`skills/${projectedSkillName(id)}/`),
      ),
    })),
  }),
  { checkedIn: true },
);

function write(path, bytes) {
  const destination = resolve(root, path);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, bytes, { mode: executable.has(path) ? 0o755 : 0o644 });
  if (executable.has(path)) chmodSync(destination, 0o755);
}

const generatedOutput = (path) =>
  generatedRoots.some((rootPath) => path.startsWith(`${rootPath}/`));
// The previous run's ignored manifest; without it, the ownership ledger and historical baseline apply.
const priorAssetPath = resolve(root, 'adapters/manifests/generated-assets.json');
const priorAssets = existsSync(priorAssetPath)
  ? JSON.parse(readFileSync(priorAssetPath, 'utf8')).assets
  : [];
if (!Array.isArray(priorAssets)) throw new Error('Malformed prior generated skill asset manifest.');
syncGeneratedOutputs({
  root,
  scope: 'suite-projections',
  outputs: new Map([...outputs].filter(([path]) => generatedOutput(path))),
  executable,
  ownedRoots: generatedRoots,
  bootstrap: [
    ...historicalCustody.suite,
    ...priorAssets.map(({ path, digest }) => ({ target: path, sha256: digest })),
  ].filter(({ target }) => generatedOutput(target)),
  mode,
});

if (mode === 'write') {
  for (const [path, bytes] of [...outputs.entries()].sort(([left], [right]) =>
    left.localeCompare(right),
  )) {
    if (!generatedOutput(path)) write(path, bytes);
  }
  process.stdout.write(
    `Generated ${skillRows.length} standard skills and ${roleRows.length} Claude agents.\n`,
  );
} else {
  const drift = [];
  for (const path of [...outputs.keys()].filter((path) => !generatedOutput(path)).sort()) {
    const absolute = resolve(root, path);
    if (!existsSync(absolute)) drift.push({ path, reason: 'missing' });
    else if (lstatSync(absolute).isSymbolicLink()) drift.push({ path, reason: 'symlink' });
    else if (!readFileSync(absolute).equals(outputs.get(path)))
      drift.push({ path, reason: 'content' });
    else if (executable.has(path) !== ((lstatSync(absolute).mode & 0o111) !== 0))
      drift.push({ path, reason: 'mode' });
  }
  if (drift.length > 0) throw new Error(`Generated skill assets drifted:\n${json(drift)}`);
  process.stdout.write(
    `Checked ${skillRows.length} standard skills and ${roleRows.length} Claude agents.\n`,
  );
}
