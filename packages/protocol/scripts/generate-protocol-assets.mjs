#!/usr/bin/env node

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256Hex } from '../src/canonical-json.mjs';
import {
  DESIGN_DOCUMENT_SCHEMA,
  DESIGN_DOCUMENT_V1_SCHEMA,
  DESIGN_DOCUMENT_V120_SCHEMA,
} from '../src/design-contracts.mjs';
import { DESIGN_HANDOFF_SCHEMAS } from '../src/design-handoff-contracts.mjs';
import { DIAGRAM_REVIEW_SCHEMAS } from '../src/diagram-review-contracts.mjs';
import { ENTERPRISE_SCHEMAS } from '../src/enterprise-contracts.mjs';
import {
  DESIGN_REVIEW_BUNDLE_CURRENT_SCHEMA,
  DESIGN_REVIEW_BUNDLE_V12_SCHEMA,
  DESIGN_REVIEW_BUNDLE_V120_SCHEMA,
  DESIGN_REVIEW_METADATA_PAYLOAD_V11_SCHEMA,
  REVIEW_EXPERIENCE_SCHEMAS,
} from '../src/review-experience-contracts.mjs';
import { SHAPE_DEFINITION_SCHEMA } from '../src/shape-library-contracts.mjs';
import {
  DIAGRAM_AUTHORING_BUNDLE_V12_SCHEMA,
  DIAGRAM_EDIT_TRANSACTION_V12_SCHEMA,
  DIAGRAM_REVIEW_BUNDLE_V12_SCHEMA,
} from '../src/studio-presentation-contracts.mjs';
import { DESIGN_WORKSPACE_SCHEMAS } from '../src/workspace-contracts.mjs';
import {
  buildArtifactEnvelopeMetadataSchemas,
  buildSharedArtifactEnvelopeSchema,
} from './artifact-envelope-definitions.mjs';
import {
  buildArtifactThemeRegistries,
  buildArtifactThemeSchemas,
} from './artifact-theme-definitions.mjs';
import { projectDashboardContract } from './dashboard-contract-projection.mjs';
import {
  buildDiagramAuthoringRegistries,
  buildDiagramAuthoringSchemas,
} from './diagram-authoring-definitions.mjs';
import { buildDiagramRegistries, buildDiagramSchemas } from './diagram-definitions.mjs';
import { buildPlanningSchemas } from './planning-definitions.mjs';
import {
  buildBacklogItemSchemaV124,
  buildCatalogSchemasV125,
  buildImplementationResultSchemaV123,
  buildRegistries,
  buildSchemas,
} from './protocol-definitions.mjs';
import { buildRuntimeLockSchemasV118 } from './runtime-lock-definitions-v118.mjs';
import { buildSkillPackageSchemasV18 } from './skill-package-definitions-v18.mjs';
import { buildSkillSourceSchemas } from './skill-source-definitions.mjs';
import {
  buildSkillSourceRegistriesV17,
  buildSkillSourceSchemasV17,
} from './skill-source-definitions-v17.mjs';
import { buildStudioCommandRegistry } from './studio-command-definitions.mjs';
import { buildWorkflowSchemas } from './workflow-definitions.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const refreshPreservation = process.argv.includes('--refresh-preservation-baseline');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const expected = new Map();
for (const [name, value] of Object.entries({
  'diagram-authoring-bundle': DIAGRAM_AUTHORING_BUNDLE_V12_SCHEMA,
  'diagram-edit-transaction': DIAGRAM_EDIT_TRANSACTION_V12_SCHEMA,
  'diagram-review-bundle': DIAGRAM_REVIEW_BUNDLE_V12_SCHEMA,
  'diagram-shape-definition': SHAPE_DEFINITION_SCHEMA,
}))
  expected.set(`schemas/v1.21.0/${name}.schema.json`, json(value));
expected.set('registry/v1.17.0/commands.json', json(buildStudioCommandRegistry()));

for (const [name, value] of buildSchemas()) expected.set(`schemas/v1.5.0/${name}`, json(value));
for (const [name, value] of buildRegistries()) expected.set(`registries/${name}`, json(value));

// Protocol 1.6 skill-source contracts route to schemas/v1.6.0; the three
// additive registries share the flat registries/ directory but project to
// registry/v1.6.0 and stay out of the closed v1.5 canonical registry module.
for (const [name, value] of buildSkillSourceSchemas())
  expected.set(`schemas/v1.6.0/${name}`, json(value));
for (const [name, value] of buildDiagramSchemas())
  expected.set(`schemas/v1.6.0/${name}`, json(value));
for (const [name, value] of buildDiagramRegistries())
  expected.set(`registries/${name}`, json(value));
for (const [name, value] of buildSkillSourceSchemasV17())
  expected.set(`schemas/v1.7.0/${name}`, json(value));
for (const [name, value] of buildPlanningSchemas())
  expected.set(`schemas/v1.7.0/${name}`, json(value));
for (const [name, value] of buildSkillSourceRegistriesV17())
  expected.set(`registries/${name}`, json(value));
for (const [name, value] of buildSkillPackageSchemasV18())
  expected.set(`schemas/v1.8.0/${name}`, json(value));
for (const [name, value] of buildRuntimeLockSchemasV118())
  expected.set(`schemas/v1.18.0/${name}`, json(value));
expected.set('schemas/v1.9.0/design-document.schema.json', json(DESIGN_DOCUMENT_V1_SCHEMA));
expected.set('schemas/v1.20.0/design-document.schema.json', json(DESIGN_DOCUMENT_V120_SCHEMA));
expected.set('schemas/v1.22.0/design-document.schema.json', json(DESIGN_DOCUMENT_SCHEMA));
for (const [name, value] of Object.entries(DESIGN_WORKSPACE_SCHEMAS))
  expected.set(`schemas/v1.9.0/${name}.schema.json`, json(value));

for (const [name, value] of Object.entries(REVIEW_EXPERIENCE_SCHEMAS))
  expected.set(`schemas/v1.10.0/${name}.schema.json`, json(value));
expected.set(
  'schemas/v1.11.0/design-review-metadata-payload.schema.json',
  json(DESIGN_REVIEW_METADATA_PAYLOAD_V11_SCHEMA),
);
for (const [name, value] of Object.entries(DESIGN_HANDOFF_SCHEMAS))
  expected.set(`schemas/v1.11.0/${name}.schema.json`, json(value));

for (const [name, value] of Object.entries(ENTERPRISE_SCHEMAS))
  expected.set(`schemas/v1.12.0/${name}.schema.json`, json(value));

for (const [name, value] of buildDiagramAuthoringSchemas())
  expected.set(`schemas/v1.13.0/${name}`, json(value));
for (const [name, value] of buildDiagramAuthoringRegistries())
  expected.set(`registries/${name}`, json(value));

for (const [name, value] of buildArtifactThemeSchemas())
  expected.set(`schemas/v1.14.0/${name}`, json(value));
for (const [name, value] of buildArtifactThemeRegistries())
  expected.set(`registries/${name}`, json(value));

for (const [name, value] of Object.entries(DIAGRAM_REVIEW_SCHEMAS))
  expected.set(`schemas/v1.15.0/${name}.schema.json`, json(value));

expected.set(
  'schemas/v1.16.0/artifact-envelope.schema.json',
  json(buildSharedArtifactEnvelopeSchema()),
);
expected.set(
  'schemas/v1.16.0/design-review-bundle.schema.json',
  json(DESIGN_REVIEW_BUNDLE_V12_SCHEMA),
);

expected.set(
  'schemas/v1.20.0/design-review-bundle.schema.json',
  json(DESIGN_REVIEW_BUNDLE_V120_SCHEMA),
);
expected.set(
  'schemas/v1.22.0/design-review-bundle.schema.json',
  json(DESIGN_REVIEW_BUNDLE_CURRENT_SCHEMA),
);
expected.set(
  'schemas/v1.23.0/implementation-result.schema.json',
  json(buildImplementationResultSchemaV123()),
);

expected.set('schemas/v1.24.0/backlog-item.schema.json', json(buildBacklogItemSchemaV124()));
for (const [name, schema] of buildCatalogSchemasV125())
  expected.set(`schemas/v1.25.0/${name}`, json(schema));
for (const [name, schema] of buildWorkflowSchemas())
  expected.set(`schemas/v1.26.0/${name}`, json(schema));

const envelopeMetadataPath = 'src/generated/artifact-envelope-metadata.mjs';
const envelopeMetadataSource = [
  '// Generated from canonical Protocol inline/shared envelope schemas. Do not edit.',
  "import { deepFreeze } from '../canonical-json.mjs';",
  `export const ARTIFACT_ENVELOPE_METADATA_SCHEMAS = deepFreeze(${JSON.stringify(buildArtifactEnvelopeMetadataSchemas(), null, 2)});`,
  '',
].join('\n');
expected.set(envelopeMetadataPath, envelopeMetadataSource);

const registries = Object.fromEntries(buildRegistries());
expected.set(
  'src/generated/canonical-registries.mjs',
  [
    '// Generated by scripts/generate-protocol-assets.mjs. Do not edit.',
    'const deepFreeze = (value) => {',
    "  if (value && typeof value === 'object' && !Object.isFrozen(value)) {",
    '    for (const nested of Object.values(value)) deepFreeze(nested);',
    '    Object.freeze(value);',
    '  }',
    '  return value;',
    '};',
    `export const CANONICAL_REGISTRIES = deepFreeze(${JSON.stringify(registries, null, 2)});`,
    'export default CANONICAL_REGISTRIES;',
    '',
  ].join('\n'),
);

// Derive the browser-safe legacy descriptor from frozen files; do not maintain
// a second handwritten interpretation of the compatibility contract.
const legacyCommon = JSON.parse(
  readFileSync(join(packageRoot, 'schemas/v1.6.0/common.schema.json'), 'utf8'),
);
function inlineLegacyReferences(value) {
  if (Array.isArray(value)) return value.map(inlineLegacyReferences);
  if (!value || typeof value !== 'object') return value;
  if (Object.hasOwn(value, '$ref')) {
    const match = /^common\.schema\.json#\/\$defs\/([^/]+)$/u.exec(value.$ref);
    if (!match || !Object.hasOwn(legacyCommon.$defs, match[1]))
      throw new Error(`Unexpected frozen legacy reference: ${value.$ref}`);
    const { $ref, ...siblings } = value;
    return inlineLegacyReferences({ ...legacyCommon.$defs[match[1]], ...siblings });
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [key, inlineLegacyReferences(nested)]),
  );
}
const legacyDiagramSchema = inlineLegacyReferences(
  JSON.parse(
    readFileSync(join(packageRoot, 'schemas/v1.6.0/diagram-document.schema.json'), 'utf8'),
  ),
);
expected.set(
  'src/generated/legacy-diagram-schema.mjs',
  [
    '// Generated from frozen Protocol 1.6 schemas. Do not edit.',
    'const deepFreeze = (value) => {',
    "  if (value && typeof value === 'object' && !Object.isFrozen(value)) {",
    '    Object.values(value).forEach(deepFreeze);',
    '    Object.freeze(value);',
    '  }',
    '  return value;',
    '};',
    `export const LEGACY_DIAGRAM_DOCUMENT_SCHEMA = deepFreeze(${JSON.stringify(legacyDiagramSchema, null, 2)});`,
    '',
  ].join('\n'),
);

const diagramRegistries = Object.fromEntries(buildDiagramRegistries());
expected.set(
  'src/generated/diagram-registries.mjs',
  [
    '// Generated by scripts/generate-protocol-assets.mjs. Do not edit.',
    'const deepFreeze = (value) => {',
    "  if (value && typeof value === 'object' && !Object.isFrozen(value)) {",
    '    for (const nested of Object.values(value)) deepFreeze(nested);',
    '    Object.freeze(value);',
    '  }',
    '  return value;',
    '};',
    `export const DIAGRAM_REGISTRIES = deepFreeze(${JSON.stringify(diagramRegistries, null, 2)});`,
    'export default DIAGRAM_REGISTRIES;',
    '',
  ].join('\n'),
);

function read(path) {
  return readFileSync(join(packageRoot, path), 'utf8');
}

const projectionFiles = new Map([
  ...[
    'bounded-json-data',
    'enterprise-contract-validation',
    'enterprise-resource-contracts',
    'enterprise-journey-contracts',
    'large-object-contracts',
    'large-object-limits',
    'studio-presentation-contracts',
    'shape-library-contracts',
    'sharing-security-contracts',
  ].flatMap((name) => [
    [
      `${name}.mjs`,
      read(`src/${name}.mjs`).replaceAll("from '../schemas/", "from '../../schemas/"),
    ],
    [`${name}.d.mts`, read(`src/${name}.d.mts`)],
  ]),
  ['errors.mjs', read('src/errors.mjs')],
  ['names.mjs', read('src/names.mjs')],
  ['names.d.mts', read('src/names.d.mts')],
  ['planning-folder.mjs', read('src/planning-folder.mjs')],
  ['planning-folder.d.mts', read('src/planning-folder.d.mts')],
  ['browser-contracts.d.mts', read('src/browser-contracts.d.mts')],
  [
    'browser-contracts.mjs',
    read('src/browser-contracts.mjs').replace(
      'new URL(`../schemas/v${protocolVersion}/${filename}`, import.meta.url)',
      'new URL(`../../schemas/v${protocolVersion}/${filename}`, import.meta.url)',
    ),
  ],
  ['diagram-review-contracts.mjs', read('src/diagram-review-contracts.mjs')],
  ['diagram-review-contracts.d.mts', read('src/diagram-review-contracts.d.mts')],
  ['canonical-json.d.mts', read('src/canonical-json.d.mts')],
  ['canonical-json.mjs', read('src/canonical-json.mjs')],
  ['jcs.mjs', read('src/canonical-json.mjs')],
  ['json-schema.mjs', read('src/json-schema.mjs')],
  ['skill-source-contracts.mjs', read('src/skill-source-contracts.mjs')],
  ['planning-contracts.mjs', read('src/planning-contracts.mjs')],
  ['diagram-contracts.mjs', read('src/diagram-contracts.mjs')],
  ['diagram-authoring-contracts.mjs', read('src/diagram-authoring-contracts.mjs')],
  ['diagram-authoring-contracts.d.mts', read('src/diagram-authoring-contracts.d.mts')],
  ['generated/legacy-diagram-schema.mjs', expected.get('src/generated/legacy-diagram-schema.mjs')],
  ['generated/artifact-envelope-metadata.mjs', envelopeMetadataSource],
  ['design-contracts.mjs', read('src/design-contracts.mjs')],
  ['design-publication-contracts.mjs', read('src/design-publication-contracts.mjs')],
  ['design-publication-contracts.d.mts', read('src/design-publication-contracts.d.mts')],
  ['design-handoff-contracts.mjs', read('src/design-handoff-contracts.mjs')],
  ['design-handoff-contracts.d.mts', read('src/design-handoff-contracts.d.mts')],
  ['design-review-bundle-contracts.mjs', read('src/design-review-bundle-contracts.mjs')],
  ['workspace-contracts.mjs', read('src/workspace-contracts.mjs')],
  ['enterprise-contracts.mjs', read('src/enterprise-contracts.mjs')],
  ['enterprise-contracts.d.mts', read('src/enterprise-contracts.d.mts')],
  ['review-experience-contracts.mjs', read('src/review-experience-contracts.mjs')],
  [
    'contracts.mjs',
    read('src/contracts.mjs').replace(
      "const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..');",
      "const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');",
    ),
  ],
  ['generated/contract-catalog-v2.mjs', read('src/generated/contract-catalog-v2.mjs')],
  ['generated/diagram-registries.mjs', expected.get('src/generated/diagram-registries.mjs')],
  [
    'live-evidence-v2.mjs',
    read('src/compat/live-evidence-v2.mjs')
      .replace("from '../contracts.mjs'", "from './contracts.mjs'")
      .replace("from '../canonical-json.mjs'", "from './canonical-json.mjs'"),
  ],
  [
    'operate-experience-live-patch.mjs',
    read('src/compat/operate-experience-live-patch.mjs')
      .replace("from '../errors.mjs'", "from './errors.mjs'")
      .replace("from '../contracts.mjs'", "from './contracts.mjs'")
      .replace("from '../canonical-json.mjs'", "from './canonical-json.mjs'"),
  ],
  [
    'operating-planning-contracts.mjs',
    read('src/compat/operating-planning-contracts.mjs')
      .replace("from '../errors.mjs'", "from './errors.mjs'")
      .replace("from '../contracts.mjs'", "from './contracts.mjs'")
      .replace("from '../canonical-json.mjs'", "from './canonical-json.mjs'"),
  ],
]);
for (const [name, value] of projectionFiles)
  expected.set(`projections/pipeline/lib/protocol/${name}`, value);

// The pipeline has no src/; its dashboard contracts import the lib/protocol projection instead.
const dashboardRuntimeContracts = [
  'closed-json-contract.mjs',
  'operate-experience-audit-display-contract.mjs',
  'operate-experience-display-contract.mjs',
  'operate-experience-surface-contract.mjs',
  'operate-review-contract.mjs',
  'operate-review-display-workspace-contract.mjs',
];
for (const name of dashboardRuntimeContracts) {
  expected.set(
    `projections/pipeline/lib/dashboard/${name}`,
    projectDashboardContract(name, read(`lib/dashboard/${name}`), projectionFiles),
  );
}

function walk(root, prefix = '') {
  const values = [];
  for (const name of readdirSync(root, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = join(root, name.name);
    const key = prefix ? `${prefix}/${name.name}` : name.name;
    if (name.isDirectory()) values.push(...walk(path, key));
    else if (name.isFile()) values.push({ key, path });
  }
  return values;
}

const originalSchemaFiles = walk(join(packageRoot, 'schemas')).filter(
  ({ key }) =>
    !/^v1\.(?:[5-9]|10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26)\.0\//u.test(key) &&
    key.endsWith('.json'),
);
const originalRegistryFiles = walk(join(packageRoot, 'registry')).filter(
  ({ key }) => !key.startsWith('v1.17.0/') && key.endsWith('.json'),
);
if (originalSchemaFiles.length !== 180 || originalRegistryFiles.length !== 12) {
  throw new Error(
    `Preserved Protocol inventory drift: expected 180 schemas/12 registries, found ${originalSchemaFiles.length}/${originalRegistryFiles.length}.`,
  );
}

const preservationPath = join(packageRoot, 'preservation', 'original-assets.sha256.json');
const currentPreservation = {
  kind: 'protocol-original-asset-preservation',
  schemaVersion: '1.0.0',
  counts: { schemas: 180, registries: 12 },
  assets: [
    ...originalSchemaFiles.map(({ key, path }) => ({
      path: `schemas/${key}`,
      mode: statSync(path).mode & 0o111 ? '100755' : '100644',
      byteLength: statSync(path).size,
      digest: `sha256:${sha256Hex(readFileSync(path))}`,
    })),
    ...originalRegistryFiles.map(({ key, path }) => ({
      path: `registry/${key}`,
      mode: statSync(path).mode & 0o111 ? '100755' : '100644',
      byteLength: statSync(path).size,
      digest: `sha256:${sha256Hex(readFileSync(path))}`,
    })),
  ].sort((left, right) => left.path.localeCompare(right.path)),
};

// Pipeline copies are build outputs. Their equality is checked by the projection
// generator after this canonical package has been generated, including on a clean clone.
if (existsSync(preservationPath) && !refreshPreservation) {
  const baseline = JSON.parse(readFileSync(preservationPath, 'utf8'));
  if (JSON.stringify(baseline) !== JSON.stringify(currentPreservation)) {
    throw new Error(
      'The 180 original schemas or 12 original registries differ from the immutable preservation baseline.',
    );
  }
} else if (check) {
  throw new Error(
    'Protocol preservation baseline is missing; generation must initialize it explicitly.',
  );
} else {
  mkdirSync(dirname(preservationPath), { recursive: true });
  writeFileSync(preservationPath, json(currentPreservation));
}

// Bootstrap the exact inert metadata projection only after preservation checks.
// Never execute an ambient or drifted generated module while checking custody.
const envelopeMetadataAbsolute = join(packageRoot, envelopeMetadataPath);
const metadataMatches =
  existsSync(envelopeMetadataAbsolute) &&
  readFileSync(envelopeMetadataAbsolute, 'utf8') === envelopeMetadataSource;
if (check && !metadataMatches)
  throw new Error(`Generated Protocol assets drifted:\n- ${envelopeMetadataPath}`);
if (!check && !metadataMatches) {
  mkdirSync(dirname(envelopeMetadataAbsolute), { recursive: true });
  writeFileSync(envelopeMetadataAbsolute, envelopeMetadataSource);
}
const { LARGE_OBJECT_SCHEMAS } = await import('../src/large-object-contracts.mjs');
const { ENTERPRISE_JOURNEY_SCHEMAS } = await import('../src/enterprise-journey-contracts.mjs');
for (const [name, value] of Object.entries(ENTERPRISE_JOURNEY_SCHEMAS))
  expected.set(`schemas/v1.19.0/${name}.schema.json`, json(value));
for (const [name, value] of Object.entries(LARGE_OBJECT_SCHEMAS))
  expected.set(`schemas/v1.17.0/${name}.schema.json`, json(value));

const drift = [];
for (const [path, content] of expected) {
  const absolute = join(packageRoot, path);
  if (!existsSync(absolute) || readFileSync(absolute, 'utf8') !== content) drift.push(path);
  if (!check) {
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
  }
}

if (check && drift.length) {
  throw new Error(
    `Generated Protocol assets drifted:\n${drift.map((path) => `- ${path}`).join('\n')}`,
  );
}

if (!check) {
  chmodSync(join(packageRoot, 'scripts', 'generate-protocol-assets.mjs'), 0o755);
}

process.stdout.write(
  `${check ? 'Checked' : 'Generated'} ${expected.size} Protocol assets; preserved 180 schemas and 12 registries.\n`,
);
