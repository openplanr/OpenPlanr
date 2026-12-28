/**
 * Native frontmatter reader for the dashboard project graph.
 *
 * This is the FALLBACK path of the delegate-or-fallback data engine (the A.2 side of
 * the /planr-pipeline:status pattern). It walks `.planr/` with `node:fs`, parses each
 * artifact's YAML frontmatter with a minimal stdlib-only parser, infers the node `type`
 * from the path + id prefix, classifies the node `status` with the same rules as
 * `commands/status.md` A.2, builds `contains` edges from parent-id frontmatter fields
 * and `depends_on` edges from `dependsOn` arrays, and validates the result against
 * `schemas/v1.0.0/graph.schema.json` before returning.
 *
 * Zero third-party dependencies — Node stdlib only (the plugin's zero-runtime-dep posture).
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';

import { validate } from '../design/schema-loader.mjs';
import {
  createPlanningReadModel,
  createReferenceResolver,
  validNodeId,
} from './graph-read-model.mjs';

// ── Minimal YAML frontmatter parser (stdlib only) ─────────────────────────
//
// Supports the bounded scalar / list shape planr artifacts use:
//   key: "quoted string" | unquoted scalar | true/false | 123
//   key: [a, b, c]                          (inline flow array)
//   key:                                    (block array follows)
//     - item
//     - item
//   key:                                    (block array of flat maps)
//     - id: "AC-001"
//       statement: "..."
// Arbitrary nested objects remain outside this dependency-free reader.

const FLAT_MAP_ARRAY_KEYS = new Set(['acceptanceCriteria', 'preserve']);
const sourceReads = new Map();
const MAX_SOURCE_READS = 16;

function stripQuotes(raw) {
  const s = raw.trim();
  if (s.length >= 2) {
    const a = s[0];
    const b = s[s.length - 1];
    if ((a === '"' && b === '"') || (a === "'" && b === "'")) {
      return s.slice(1, -1);
    }
  }
  return s;
}

function coerceScalar(raw) {
  const s = raw.trim();
  if (s === '') return '';
  const quoted = s[0] === '"' || s[0] === "'";
  const inner = stripQuotes(s);
  if (quoted) return inner;
  if (inner === 'true') return true;
  if (inner === 'false') return false;
  if (inner === 'null' || inner === '~') return null;
  if (/^-?\d+$/.test(inner)) return Number.parseInt(inner, 10);
  if (/^-?\d+\.\d+$/.test(inner)) return Number.parseFloat(inner);
  return inner;
}

const YAML_ESCAPES = new Map(
  Object.entries({
    0: '\0',
    a: '\x07',
    b: '\b',
    t: '\t',
    n: '\n',
    v: '\v',
    f: '\f',
    r: '\r',
    e: '\x1b',
    ' ': ' ',
    '"': '"',
    '/': '/',
    '\\': '\\',
    N: '\x85',
    _: '\xa0',
    L: '\u2028',
    P: '\u2029',
  }),
);

function flowScalar(token) {
  if (token.startsWith("'") && token.endsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
  if (!token.startsWith('"') || !token.endsWith('"')) return coerceScalar(token);
  return token
    .slice(1, -1)
    .replace(/\\(x[\da-fA-F]{2}|u[\da-fA-F]{4}|U[\da-fA-F]{8}|.)/gu, (_, sequence) => {
      if (YAML_ESCAPES.has(sequence)) return YAML_ESCAPES.get(sequence);
      if (sequence.length > 1) return String.fromCodePoint(Number.parseInt(sequence.slice(1), 16));
      throw new SyntaxError('Unsupported escape in a double-quoted frontmatter value');
    });
}

function parseMapList(raw) {
  let offset = 1;
  function spaces() {
    while (offset < raw.length) {
      if (/\s/u.test(raw[offset])) offset++;
      else if (raw[offset] === '#') {
        const end = raw.indexOf('\n', offset);
        offset = end < 0 ? raw.length : end + 1;
      } else break;
    }
  }
  function consume(char) {
    spaces();
    if (raw[offset] !== char) return false;
    offset++;
    spaces();
    return true;
  }
  function scalar(key = false) {
    spaces();
    const start = offset;
    const quote = raw[offset];
    if (quote === '"' || quote === "'") {
      offset++;
      while (offset < raw.length) {
        const char = raw[offset++];
        if (char === '\\' && quote === '"') offset++;
        else if (char === quote) {
          if (quote === "'" && raw[offset] === "'") {
            offset++;
            continue;
          }
          const token = raw.slice(start, offset);
          return flowScalar(token);
        }
      }
      throw new SyntaxError('Unterminated quoted frontmatter value');
    }
    while (offset < raw.length && !',}]'.includes(raw[offset]) && !(key && raw[offset] === ':')) {
      offset++;
    }
    const token = raw.slice(start, offset).trim();
    if (!token) throw new SyntaxError('Expected a frontmatter value');
    return key ? token : coerceScalar(token);
  }
  function item() {
    if (!consume('{')) return scalar();
    const entries = new Map();
    if (!consume('}')) {
      do {
        const key = scalar(true);
        if (!consume(':')) throw new SyntaxError('Expected a colon after frontmatter map key');
        if (entries.has(key)) throw new SyntaxError('Duplicate frontmatter map key');
        entries.set(key, scalar());
      } while (consume(',') && raw[offset] !== '}');
      if (!consume('}')) throw new SyntaxError('Expected a closing frontmatter map brace');
    }
    return Object.fromEntries(entries);
  }
  const values = [];
  if (!consume(']')) {
    do {
      values.push(item());
    } while (consume(',') && raw[offset] !== ']');
    if (!consume(']')) throw new SyntaxError('Expected a closing frontmatter list bracket');
  }
  const remainder = raw.slice(offset).trim();
  if (remainder && !remainder.startsWith('#'))
    throw new SyntaxError('Unexpected text after frontmatter list');
  return values;
}

/**
 * Split a file's text into { frontmatter, body }. Frontmatter is the block between
 * the first two `---` fences. Returns null frontmatter when no fence is present.
 */
export function splitFrontmatter(text) {
  const normalized = text.replace(/^\uFEFF/u, '').replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n') && normalized !== '---') {
    return { raw: '', body: normalized, hasFrontmatter: false };
  }
  const rest = normalized.slice(4);
  const end = rest.indexOf('\n---');
  if (end === -1) {
    return { raw: '', body: normalized, hasFrontmatter: false };
  }
  const raw = rest.slice(0, end);
  // body starts after the closing fence line
  const afterFence = rest.slice(end + 4);
  const body = afterFence.startsWith('\n') ? afterFence.slice(1) : afterFence;
  return { raw, body, hasFrontmatter: true };
}

/** Parse a frontmatter block (the text between the `---` fences) into a flat object. */
export function parseFrontmatter(raw) {
  const out = {};
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    // Only top-level keys (no leading indent) — nested maps are ignored.
    if (/^\s/.test(line)) continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    if (key === '') continue;
    let value = line.slice(colon + 1).trim();
    // strip trailing inline comment on unquoted scalars
    if (value && value[0] !== '"' && value[0] !== "'" && value[0] !== '[') {
      const hash = value.indexOf(' #');
      if (hash !== -1) value = value.slice(0, hash).trim();
    }

    if (value === '') {
      // Possible block array on following indented `- ` lines.
      const items = [];
      let j = i + 1;
      while (j < lines.length && /^\s*-\s+/.test(lines[j])) {
        const rawItem = lines[j].replace(/^\s*-\s+/, '');
        const itemColon = rawItem.indexOf(':');
        if (!FLAT_MAP_ARRAY_KEYS.has(key) || itemColon === -1) {
          items.push(coerceScalar(rawItem));
          j++;
          continue;
        }
        const item = {};
        const firstKey = rawItem.slice(0, itemColon).trim();
        item[firstKey] = flowScalar(rawItem.slice(itemColon + 1).trim());
        j++;
        while (
          j < lines.length &&
          /^\s{4,}[A-Za-z][A-Za-z0-9_-]*\s*:/.test(lines[j]) &&
          !/^\s*-\s+/.test(lines[j])
        ) {
          const nested = lines[j].trim();
          const nestedColon = nested.indexOf(':');
          item[nested.slice(0, nestedColon).trim()] = flowScalar(
            nested.slice(nestedColon + 1).trim(),
          );
          j++;
        }
        items.push(item);
      }
      if (items.length > 0) {
        out[key] = items;
        i = j - 1;
      } else {
        out[key] = '';
      }
      continue;
    }

    if (value[0] === '[') {
      if (!FLAT_MAP_ARRAY_KEYS.has(key)) {
        // Custom metadata keeps the native reader's existing scalar-list semantics.
        const inner = value.slice(1, -1).trim();
        out[key] = inner === '' ? [] : inner.split(',').map(coerceScalar);
        continue;
      }
      const continuation = [];
      while (
        !/\]\s*(?:#.*)?$/u.test(continuation.at(-1) ?? value) &&
        i + 1 < lines.length &&
        /^(?:\s|\]|$)/u.test(lines[i + 1])
      ) {
        continuation.push(lines[++i].trim());
      }
      out[key] = parseMapList([value, ...continuation].join('\n'));
      continue;
    }

    out[key] = coerceScalar(value);
  }
  return out;
}

// ── Type inference ────────────────────────────────────────────────────────

const ID_PREFIX_TYPE = {
  EPIC: 'epic',
  FEAT: 'feature',
  US: 'story',
  T: 'task',
  TASK: 'task',
  SPEC: 'spec',
  ADR: 'adr',
};

/**
 * Infer the node type from the artifact's `.planr/`-relative directory and its id.
 * Path takes precedence (it is the canonical layout); the id prefix breaks ties.
 */
export function inferType(relDir, id) {
  const segs = relDir.split('/').filter(Boolean);
  const top = segs[0] || '';
  switch (top) {
    case 'epics':
      return 'epic';
    case 'features':
      return 'feature';
    case 'stories':
      return 'story';
    case 'tasks':
      return 'task';
    case 'backlog':
      return 'backlog';
    case 'quick':
      return 'quick';
    case 'sprints':
      return 'sprint';
    case 'adrs':
      return 'adr';
    case 'specs': {
      // .planr/specs/SPEC-NNN-slug/{SPEC-*.md | stories/* | tasks/*}
      if (segs.includes('stories')) return 'story';
      if (segs.includes('tasks')) return 'task';
      return 'spec';
    }
    default:
      break;
  }
  const prefix = (id || '').split('-')[0].toUpperCase();
  if (ID_PREFIX_TYPE[prefix]) return ID_PREFIX_TYPE[prefix];
  return 'spec';
}

// ── Status classification (mirrors commands/status.md A.2) ──────────────────

const DONE_STATES = new Set(['done', 'closed', 'completed', 'shipped', 'released']);
const ADDRESSED_STATES = new Set(['promoted', 'superseded']);

/**
 * Classify a node into one of the five graph statuses, mirroring /status A.2.
 * - blocked / in-progress are honoured verbatim from the raw status when present
 *   (these come from ship markers + checkbox counts in the agile model);
 * - done = done|closed|completed|shipped|released;
 * - addressed = promoted|superseded (resolved, not done, not outstanding);
 * - everything else = outstanding.
 */
export function classifyStatus(rawStatus) {
  const s = String(rawStatus ?? '')
    .trim()
    .toLowerCase();
  if (s === 'blocked') return 'blocked';
  if (s === 'active' || s === 'in-progress' || s === 'in_progress' || s === 'in progress')
    return 'in-progress';
  if (DONE_STATES.has(s)) return 'done';
  if (ADDRESSED_STATES.has(s)) return 'addressed';
  return 'outstanding';
}

// ── Filesystem walk ─────────────────────────────────────────────────────────
//
// The walk is restricted to canonical artifact locations so loose markdown
// (ESTIMATION.md, memory.md, checklists/, design-system/, designs/, diagrams/,
// each spec's qa-report.md / clarifications.md / design/) is never ingested as a
// bogus node. Identity comes from frontmatter or an ID-prefixed filename.
// Two shapes are recognized:
//   1. Flat agile dirs at `.planr/` root (epics/ features/ stories/ tasks/
//      backlog/ quick/ sprints/ adrs/) — recurse for default-mode `us-*/` nesting.
//   2. Per-spec dirs `.planr/specs/SPEC-*/` with spec bodies, stories/, and tasks/.

/** The flat agile artifact dirs that live directly under `.planr/`. */
const AGILE_DIRS = ['epics', 'features', 'stories', 'tasks', 'backlog', 'quick', 'sprints', 'adrs'];
// The CLI writer names ids `<prefix>-<number>` for any configured prefix, and files `<id>-<slug>.md`.
const ARTIFACT_ID = /^\p{L}[^/]*-\d+$/u;
const ARTIFACT_STEM = /^\p{L}[^/]*?-\d+(?:-[^/]*)?$/u;
// Notes the tools write beside artifacts; they are never nodes and never findings.
const TOOL_NOTES = new Set(['README.md', 'qa-report.md', 'clarifications.md', 'refinement.md']);

/** True when a filename is an artifact `.md` node (not gherkin/error-report/dotfile). */
function isArtifactFile(name) {
  if (name.startsWith('.')) return false;
  if (name.endsWith('-error-report.md')) return false;
  if (name.endsWith('-gherkin.feature')) return false;
  return name.endsWith('.md');
}

/** Recursively collect artifact `.md` paths under a flat agile dir (handles `us-NNN/` nesting). */
function walkAgileDir(dir, acc, strict = false) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (strict && error.code !== 'ENOENT') throw error;
    return acc;
  }
  for (const ent of entries) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      // `sprints/SPRINT-NNN/` holds refinement notes, not artifacts.
      if (ent.name.startsWith('.') || /^SPRINT-\d+/u.test(ent.name)) continue;
      walkAgileDir(full, acc, strict);
    } else if (ent.isFile() && isArtifactFile(ent.name)) {
      acc.push(full);
    }
  }
  return acc;
}

/** Collect the canonical `.md` artifacts from a single `.planr/specs/SPEC-NNN` dir. */
function collectSpecDir(specDir, acc, strict = false) {
  let entries;
  try {
    entries = readdirSync(specDir, { withFileTypes: true });
  } catch (error) {
    if (strict && error.code !== 'ENOENT') throw error;
    return acc;
  }
  for (const ent of entries) {
    const full = join(specDir, ent.name);
    if (ent.isFile()) {
      if (isArtifactFile(ent.name)) acc.push(full);
    } else if (ent.isDirectory() && (ent.name === 'stories' || ent.name === 'tasks')) {
      let inner;
      try {
        inner = readdirSync(full, { withFileTypes: true });
      } catch (error) {
        if (strict) throw error;
        continue;
      }
      for (const f of inner) {
        if (f.isFile() && isArtifactFile(f.name)) {
          acc.push(join(full, f.name));
        }
      }
    }
  }
  return acc;
}

/**
 * Collect every canonical artifact path under a `.planr/` directory: the flat
 * agile dirs, then each `specs/SPEC-NNN` dir's body + stories + tasks. Loose
 * top-level files and non-canonical subtrees are ignored by construction.
 */
function collectArtifacts(planrDir, strict = false) {
  const acc = [];
  for (const d of AGILE_DIRS) {
    walkAgileDir(join(planrDir, d), acc, strict);
  }
  const specsRoot = join(planrDir, 'specs');
  let specEntries;
  try {
    specEntries = readdirSync(specsRoot, { withFileTypes: true });
  } catch (error) {
    if (strict && error.code !== 'ENOENT') throw error;
    specEntries = [];
  }
  for (const ent of specEntries) {
    if (ent.isDirectory() && /^SPEC-\d+/.test(ent.name)) {
      collectSpecDir(join(specsRoot, ent.name), acc, strict);
    }
  }
  return acc;
}

/** Derive the `SPEC-NNN` scope from a `.planr/`-relative dir, or null when not under specs/. */
function specScopeOf(relDir) {
  const segs = relDir.split('/').filter(Boolean);
  if (segs[0] !== 'specs') return null;
  const m = /^(SPEC-\d+)/.exec(segs[1] || '');
  return m ? m[1] : null;
}

// ── Edge construction ───────────────────────────────────────────────────────

// Frontmatter fields that point at a parent (the `from` side of a `contains` edge).
const PARENT_FIELDS = ['epicId', 'featureId', 'storyId', 'specId'];

// ── Public API ──────────────────────────────────────────────────────────────

/** First paragraph under "## Status", the third place an ADR may record its decision. */
function adrStatusSection(body) {
  const lines = body.split(/\r?\n/u).map((line) => line.trim());
  const heading = lines.findIndex((line) => /^##[ \t]+Status$/iu.test(line));
  if (heading < 0) return '';
  const start = lines.findIndex((line, index) => index > heading && line !== '');
  if (start < 0) return '';
  const length = lines.slice(start).findIndex((line) => line === '' || /^#{1,6}[ \t]/u.test(line));
  return lines.slice(start, length < 0 ? undefined : start + length).join(' ');
}

function legacyAdrMetadata(filename, body) {
  const id = /^(ADR-\d+)(?:-|\.md$)/u.exec(filename)?.[1];
  if (!id) return {};
  const metadata = { id };
  const heading = /^#[ \t]+(ADR-\d+):[ \t]*(.+)$/mu.exec(body);
  if (heading?.[1] === id) metadata.title = heading[2].trim();
  for (const [label, field] of [
    ['Status', 'status'],
    ['Date', 'date'],
  ]) {
    const value = new RegExp(`^-[ \\t]+${label}:[ \\t]*(.*)$`, 'mu').exec(body)?.[1].trim();
    if (value) metadata[field] = value;
  }
  const section = metadata.status ? '' : adrStatusSection(body);
  if (section) metadata.status = section;
  return metadata;
}

/**
 * Build a node object from a single artifact file.
 * @param {string} absPath absolute file path
 * @param {string} planrDir absolute path to the `.planr/` directory
 * @param {boolean} includeBody include the markdown body on the node
 */
function buildNode(absPath, planrDir, includeBody, throwOnReadError = false, onSkip = () => {}) {
  let text;
  try {
    text = readFileSync(absPath, 'utf-8');
  } catch (error) {
    if (throwOnReadError) throw error;
    return null;
  }
  const { raw, body, hasFrontmatter } = splitFrontmatter(text);
  const fm = hasFrontmatter ? parseFrontmatter(raw) : {};

  // `.planr/`-relative dir, normalized via path.relative so a relative or a
  // trailing-slashed planrDir still yields a clean POSIX-style relative path.
  const relDir = relative(planrDir, dirname(absPath)).split(sep).join('/').replace(/^\//, '');
  if (!hasFrontmatter && relDir.split('/')[0] === 'adrs') {
    Object.assign(fm, legacyAdrMetadata(basename(absPath), body));
  }

  let localId = fm.id != null ? String(fm.id) : '';
  if (localId === '') {
    // Derive an id from the filename when frontmatter omits it (best effort).
    localId = basename(absPath, '.md');
  }

  const type = inferType(relDir, localId);

  // Namespace ids by spec scope so per-spec story/task ids (every spec restarts
  // at US-001 / T-001) stay globally unique. The spec BODY keeps its bare id
  // (already unique); stories/tasks become `${SPEC-NNN}/${localId}`. Agile
  // top-level artifacts keep their bare (globally-unique) id.
  const scope = specScopeOf(relDir);
  const prefix = scope ? (type === 'story' ? 'US-' : type === 'task' ? 'T-' : 'SPEC-') : '';
  const filename = basename(absPath);
  const stem = basename(absPath, '.md');
  const hasArtifactFilename = filename.startsWith(prefix) && ARTIFACT_STEM.test(stem);
  const hasArtifactId =
    typeof fm.id === 'string' && fm.id.startsWith(prefix) && ARTIFACT_ID.test(fm.id);
  if (!hasArtifactFilename && !hasArtifactId) {
    if (!TOOL_NOTES.has(filename)) onSkip(stem);
    return null;
  }
  let id = localId;
  if (scope && type !== 'spec') {
    id = `${scope}/${localId}`;
  }
  if (!validNodeId(id)) {
    onSkip(stem);
    return null;
  }

  // Keep the LOCAL id in frontmatter (the frontend displays that). frontmatter
  // is additionalProperties:true, so stashing the scope here is schema-safe and
  // lets edge resolution namespace without adding new top-level node fields.
  fm.id = localId;
  if (scope) fm.specScope = scope;

  const authoredTitle = fm.title ?? fm.name;
  const title =
    authoredTitle != null && String(authoredTitle).trim() !== '' ? String(authoredTitle) : localId;
  const status = classifyStatus(fm.status);

  const node = { id, type, title, status, frontmatter: fm };

  if (fm.githubIssue !== undefined && fm.githubIssue !== '') {
    node.githubIssue = fm.githubIssue;
  }
  if (fm.linearIssueIdentifier !== undefined && fm.linearIssueIdentifier !== '') {
    node.linearIssueIdentifier = String(fm.linearIssueIdentifier);
  }
  if (includeBody) node.body = body;

  return node;
}

/**
 * Read `.planr/` natively and return a schema-valid Graph object.
 * @param {string} planrDir absolute path to a `.planr/` directory
 * @param {{ includeBody?: boolean, validate?: boolean }} [opts]
 * @returns {{ nodes: object[], edges: object[] }}
 */
/** True when the file name starts with the id's last segment, followed by `-` or `.`. */
function namedAfterId(entry) {
  const localId = entry.node.id.split('/').at(-1);
  const name = basename(entry.sourcePath);
  return name.startsWith(localId) && /^[-.]/u.test(name.slice(localId.length));
}

/** Duplicate precedence: the id-named file wins, then the lexically smallest path. */
function precedesDuplicate(candidate, current) {
  const named = namedAfterId(candidate);
  if (named !== namedAfterId(current)) return named;
  return candidate.sourcePath < current.sourcePath;
}

function readGraphData(planrDir, opts = {}, sourcePaths = new Map(), diagnostics = []) {
  const includeBody = opts.includeBody === true;
  const shouldValidate = opts.validate !== false;

  const empty = { nodes: [], edges: [] };
  if (!planrDir || (!opts.strict && !existsSync(planrDir))) {
    return empty;
  }

  let stat;
  try {
    stat = statSync(planrDir);
  } catch (error) {
    if (opts.strict && error.code !== 'ENOENT') throw error;
    return empty;
  }
  if (!stat.isDirectory()) {
    if (opts.strict)
      throw Object.assign(new Error('Planning source is not a directory.'), { code: 'ENOTDIR' });
    return empty;
  }

  const files = collectArtifacts(planrDir, opts.strict === true);
  const entries = [];
  for (const file of files) {
    const sourcePath = relative(planrDir, file).split(sep).join('/');
    const node = buildNode(file, planrDir, includeBody, opts.strict === true, (stem) =>
      diagnostics.push({
        nodeId: stem,
        sourcePath,
        field: 'id',
        reason: 'unrecognized-identity',
        classification: 'source-data',
      }),
    );
    if (!node || !node.id) continue;
    entries.push({ node, sourcePath });
  }
  const winners = new Map();
  for (const entry of entries) {
    const current = winners.get(entry.node.id);
    if (!current || precedesDuplicate(entry, current)) winners.set(entry.node.id, entry);
  }
  const nodes = [];
  const idSet = new Set();
  for (const entry of entries) {
    // A duplicate id is a data error; the winner follows one stated rule so the result
    // never depends on directory listing order, and every other copy is reported.
    if (winners.get(entry.node.id) !== entry) {
      diagnostics.push({
        nodeId: entry.node.id,
        sourcePath: entry.sourcePath,
        field: 'id',
        reason: 'duplicate-identity',
        classification: 'source-data',
      });
      continue;
    }
    sourcePaths.set(entry.node.id, entry.sourcePath);
    idSet.add(entry.node.id);
    nodes.push(entry.node);
  }

  const edges = [];
  const edgeSet = new Set();
  const addEdge = (from, to, kind) => {
    if (!from || !to) return;
    const key = `${kind} ${from} ${to}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    edges.push({ from, to, kind });
  };

  const resolveRef = createReferenceResolver({ nodes, edges: [] });

  for (const node of nodes) {
    const fm = node.frontmatter || {};
    const scope = fm.specScope || null;
    // contains: parent -> this node (only when the resolved parent id exists)
    for (const field of PARENT_FIELDS) {
      const parent = fm[field];
      if (parent == null || parent === '') continue;
      const parentId = resolveRef(parent, scope, field).targetId;
      if (idSet.has(parentId)) addEdge(parentId, node.id, 'contains');
    }
    // depends_on: this node -> each prerequisite (only when the target exists)
    const deps = fm.dependsOn;
    if (Array.isArray(deps)) {
      for (const dep of deps) {
        if (dep == null || dep === '') continue;
        const depId = resolveRef(dep, scope, 'dependsOn').targetId;
        if (idSet.has(depId)) addEdge(node.id, depId, 'depends_on');
      }
    }
  }

  const graph = { nodes, edges };

  if (shouldValidate) {
    const errs = validate(graph, 'graph');
    if (errs.length > 0) {
      const first = errs
        .slice(0, 3)
        .map((e) => `${e.path}: ${e.rule}: ${e.detail}`)
        .join('; ');
      throw new Error(`graph-reader produced a graph that fails graph.schema.json: ${first}`);
    }
  }

  // Reuse the source map already computed for diagnostics, including duplicate-ID precedence.
  sourceReads.delete(planrDir);
  sourceReads.set(planrDir, sourcePaths);
  if (sourceReads.size > MAX_SOURCE_READS) sourceReads.delete(sourceReads.keys().next().value);
  return graph;
}

export function readGraph(planrDir, opts = {}) {
  return readGraphData(planrDir, opts);
}

/** Display path for diagnostics: a backslash, which the path contract rejects, becomes U+FFFD. */
function displaySourcePath(path) {
  return path.replaceAll('\\', '\uFFFD');
}

/** Diagnostic evidence stays separate from the closed graph wire projection. */
export function readPlanningModel(planrDir) {
  const sourcePaths = new Map();
  const diagnostics = [];
  const graph = readGraphData(planrDir, { strict: true }, sourcePaths, diagnostics);
  return createPlanningReadModel(
    graph,
    new Map([...sourcePaths].map(([id, path]) => [id, displaySourcePath(path)])),
    diagnostics.map((entry) => ({ ...entry, sourcePath: displaySourcePath(entry.sourcePath) })),
  );
}

/**
 * Read a single node by id from `.planr/`, with its markdown body included.
 * @param {string} planrDir absolute path to a `.planr/` directory
 * @param {string} id the artifact id (e.g. "T-002")
 * @returns {object|null} the node, or null when not found
 */
export function readNode(planrDir, id) {
  if (!id) return null;
  const graph = readGraph(planrDir, { includeBody: true, validate: false });
  return graph.nodes.find((n) => n.id === id) ?? null;
}

export function findPlanningArtifactSource(planrDir, id) {
  const source = sourceReads.get(planrDir)?.get(id);
  return source ? join(planrDir, source) : null;
}

export function readPlanningArtifactNode(file, planrDir) {
  return buildNode(file, planrDir, true, true);
}
