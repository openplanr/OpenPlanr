import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

const ledger = '.issued-ids';
const attributes = '.gitattributes';
const transition = '.issued-ids.migrating';
const rule = '/.issued-ids merge=union';
const heading = '# OpenPlanr compact IDs';

function stat(path) {
  const value = lstatSync(path, { throwIfNoEntry: false });
  if (value?.isSymbolicLink()) throw new Error(`Unsafe ID storage symlink: ${path}`);
  return value;
}

function regular(path) {
  const value = stat(path);
  if (value && (!value.isFile() || value.nlink !== 1))
    throw new Error(`Expected a regular file with a single link at ${path}`);
  return value;
}

function text(path) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
}

function checkAncestors(path) {
  const parent = dirname(path);
  if (parent === path) return;
  checkAncestors(parent);
  // macOS exposes system paths through these aliases, including the default temp directory.
  if (
    process.platform === 'darwin' &&
    ['/var', '/tmp', '/etc'].includes(path) &&
    realpathSync(path) === `/private${path}`
  )
    return;
  stat(path);
}

function gitEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/iu.test(name)));
}

const markerLimit = 100_000;
// Folder-relative Git records include the filename, object ID, mode and stage.
const listingLimit = markerLimit * 512;

function git(dir, ...args) {
  return execFileSync('git', ['--literal-pathspecs', '-C', dir, ...args], {
    env: gitEnvironment(),
    maxBuffer: listingLimit,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trimEnd();
}

function checkIgnored(root, paths) {
  const result = spawnSync('git', ['-C', root, 'check-ignore', '--no-index', '-z', '--stdin'], {
    env: gitEnvironment(),
    encoding: 'utf8',
    input: `${paths.join('\0')}\0`,
  });
  if (result.error) throw result.error;
  if (result.status === 0) throw new Error(`Ignored ID storage: ${result.stdout.split('\0')[0]}`);
  if (result.status !== 1)
    throw new Error(`Cannot check ignored paths in ${root}: ${result.stderr}`);
}

function* rollbackMarkers(maxima) {
  for (const [prefix, n] of maxima) {
    for (let i = 1; i <= n; i++) yield id(prefix, i);
  }
}

function checkRollback(dir, maxima) {
  const total = Array.from(maxima.values()).reduce((sum, n) => sum + n, 0);
  if (total > markerLimit)
    throw new Error(
      `Rollback in ${dir} exceeds the ${markerLimit} marker limit (${total} requested).`,
    );
  const batch = [];
  for (const name of rollbackMarkers(maxima)) {
    batch.push(`${ledger}/${name}`);
    if (batch.length === 1024) {
      checkIgnored(dir, batch);
      batch.length = 0;
    }
  }
  if (batch.length) checkIgnored(dir, batch);
}

function checkStagedLoss(root, path) {
  if (git(root, 'diff', '--cached', '--no-renames', '--name-only', '--diff-filter=D', '--', path))
    throw new Error(`Missing reservations staged for deletion at ${path}`);
}

function checkCheckout(dir, storage) {
  for (let root = resolve(dir); ; root = dirname(root)) {
    if (stat(join(root, '.git'))) {
      if (storage?.isFile()) return;
      if (!storage) {
        const path = relative(root, join(dir, ledger)).split(sep).join('/');
        checkStagedLoss(root, path);
        if (git(root, 'ls-files', '-z', '--', path))
          throw new Error(`Missing tracked reservations at ${path}`);
      } else {
        const [head, index] = ledgerObjects(dir);
        if (index.type)
          throw new Error(
            `Missing tracked reservations or mixed storage at ${dir}. Verify and stage the complete transition before writing.`,
          );
        if (head.type === 'blob') checkRestoredMarkers(dir, readLedger(dir, head));
      }
      return;
    }
    if (dirname(root) === root) return;
  }
}

function checkRestoredMarkers(dir, maxima) {
  const expected = [];
  for (const [prefix, n] of maxima) {
    if (!n) continue;
    const name = id(prefix, n);
    const path = join(dir, ledger, name);
    if (regular(path)?.size !== 0) throw new Error(`Missing restored reservation: ${path}`);
    expected.push(`:./${ledger}/${name}`);
  }
  for (const { ref, type, size } of gitObjects(dir, expected)) {
    if (type !== 'blob' || size !== '0') throw new Error(`Missing staged reservation: ${ref}`);
  }
}

function metadata(dir) {
  const local = git(dir, 'rev-parse', '--absolute-git-dir');
  if (!stat(local)?.isDirectory()) throw new Error(`Invalid Git directory: ${local}`);
  return local;
}

async function locked(local, work) {
  const { DatabaseSync } = await import('node:sqlite');
  const path = join(local, 'openplanr-ids.sqlite');
  for (const suffix of ['', '-journal', '-wal', '-shm']) regular(path + suffix);
  const db = new DatabaseSync(path);
  try {
    // Keep the critical section synchronous so another caller cannot block its event loop.
    db.exec('PRAGMA busy_timeout=10000; BEGIN IMMEDIATE');
    return work();
  } finally {
    db.close();
  }
}

function paths(dir) {
  const file = join(dir, ledger);
  const attr = join(dir, attributes);
  const entries = stat(dir) ? readdirSync(dir, { withFileTypes: true }) : [];
  const conflict = entries.find((e) => e.name.startsWith(ledger) && e.name !== ledger);
  if (conflict) throw new Error(`Incomplete migration or merge at ${join(dir, conflict.name)}`);
  const raw = regular(attr) ? text(attr) : null;
  const managed = raw?.match(
    /\r?\n# OpenPlanr compact IDs(?: \(new file\))?\r?\n\/\.issued-ids merge=union\r?\n/u,
  )?.[0];
  const storage = stat(file);
  if (storage && !storage.isDirectory()) regular(file);
  if (managed && !storage?.isFile())
    throw new Error(`Missing compact ledger or mixed storage at ${file}`);
  if (storage?.isFile() && !managed) throw new Error(`Missing compact attributes for ${file}`);
  if (raw && /^(?:<<<<<<<|=======|>>>>>>>)/mu.test(raw))
    throw new Error(`Unresolved merge at ${attr}`);
  if (!managed && raw?.includes(heading)) throw new Error(`Incomplete compact rule in ${attr}`);
  return { file, attr, raw, managed, storage, entries };
}

function validPrefix(prefix) {
  if (
    typeof prefix !== 'string' ||
    !prefix.trim() ||
    /[\\/:*?"<>|\p{Cc}]/u.test(prefix) ||
    prefix === '.' ||
    prefix === '..' ||
    !prefix.isWellFormed()
  )
    throw new Error(`Unsafe ID prefix: ${JSON.stringify(prefix)}`);
}

function record(maxima, prefix, n) {
  validPrefix(prefix);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Invalid ID maximum for ${prefix}: ${n}`);
  maxima.set(prefix, Math.max(maxima.get(prefix) ?? 0, n));
}

function encode(maxima) {
  return Array.from(maxima)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map((pair) => `${JSON.stringify(pair)}\n`)
    .join('');
}

function decode(file, raw) {
  const maxima = new Map();
  if (!raw.endsWith('\n')) throw new Error(`Empty or truncated ID ledger: ${file}`);
  for (const line of raw.slice(0, -1).split(/\r?\n/u)) {
    let pair;
    try {
      pair = JSON.parse(line);
    } catch (cause) {
      throw new Error(`Invalid ID record in ${file}: ${line}`, { cause });
    }
    if (!Array.isArray(pair) || pair.length !== 2 || !/,[ \t]*\d+[ \t]*\][ \t\r]*$/u.test(line))
      throw new Error(`Invalid ID record in ${file}: ${line}`);
    record(maxima, pair[0], pair[1]);
  }
  return maxima;
}

function id(prefix, n) {
  return `${prefix}-${String(n).padStart(3, '0')}`;
}

function scanDocuments(dir, entries, maxima) {
  const documents = [];
  const sidecars = [];
  for (const entry of entries) {
    if (entry.name === ledger || entry.name === attributes) continue;
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Unsafe artifact symlink: ${path}`);
    if (entry.isDirectory() || (entry.isFile() && entry.name === '.gitignore')) continue;
    const sidecar =
      basename(dir) === 'stories' && /^(.+)-(\d{3,})-gherkin\.feature$/u.exec(entry.name);
    if (entry.isFile() && sidecar) {
      record(maxima, sidecar[1], Number(sidecar[2]));
      sidecars.push(entry.name);
      continue;
    }
    const matches = Array.from(entry.name.matchAll(/-(\d{3,})(?=-.*\.md$|\.md$)/gu));
    if (!entry.isFile() || !matches.length) throw new Error(`Unrecognized artifact: ${path}`);
    let candidates = matches.map((m) => [entry.name.slice(0, m.index), Number(m[1])]);
    if (candidates.length > 1) {
      const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(text(path))?.[1];
      const declared = /^id:[ \t]*["']?([^"'\r\n]+?)["']?[ \t]*$/mu.exec(frontmatter ?? '')?.[1];
      const longest = candidates.at(-1);
      candidates = candidates.filter(([p, n]) =>
        declared ? id(p, n) === declared : maxima.has(p) && maxima.has(longest[0]),
      );
    }
    if (candidates.length !== 1) throw new Error(`Ambiguous artifact prefix: ${path}`);
    const [prefix, n] = candidates[0];
    record(maxima, prefix, n);
    documents.push([entry.name, prefix, n]);
  }
  return { documents, sidecars };
}

function recordMarkers(maxima, names) {
  for (const name of names) {
    const split = name.lastIndexOf('-');
    const p = name.slice(0, split),
      n = Number(name.slice(split + 1));
    if (n < 1 || name !== id(p, n)) throw new Error(`Malformed reservation: ${name}`);
    record(maxima, p, n);
  }
}

function gitObjects(dir, refs) {
  if (!refs.length) return [];
  const rows = execFileSync('git', ['-C', dir, 'cat-file', '--batch-check'], {
    env: gitEnvironment(),
    encoding: 'utf8',
    maxBuffer: listingLimit,
    input: `${refs.join('\n')}\n`,
  })
    .trimEnd()
    .split('\n');
  return refs.map((ref, i) => {
    const row = rows[i];
    if (row === `${ref} missing`) return { ref };
    const [hash, type, size] = row.split(' ');
    if (!['tree', 'blob'].includes(type))
      throw new Error(`Unexpected Git object for ${ref}: ${row}`);
    return { ref, hash, type, size };
  });
}

function ledgerObjects(dir) {
  return gitObjects(dir, [`HEAD:./${ledger}`, `:./${ledger}`]);
}

function readLedger(dir, { ref, hash }) {
  return decode(
    ref,
    execFileSync('git', ['-C', dir, 'cat-file', 'blob', hash], {
      env: gitEnvironment(),
      encoding: 'utf8',
      maxBuffer: listingLimit,
    }),
  );
}

// HEAD can still hold the marker directory until the conversion is committed.
function checkHistory(dir, maxima) {
  const seen = new Set();
  for (const object of ledgerObjects(dir)) {
    const { ref, hash, type } = object;
    if (!type) continue;
    if (seen.has(hash)) continue;
    seen.add(hash);
    let saved;
    if (type === 'tree') {
      saved = new Map();
      const names = git(dir, 'ls-tree', '--full-tree', '--name-only', '-z', hash)
        .split('\0')
        .filter(Boolean);
      recordMarkers(saved, names);
    } else saved = readLedger(dir, object);
    for (const [prefix, n] of saved) {
      if ((maxima.get(prefix) ?? 0) < n)
        throw new Error(
          `Lowered ID maximum for ${prefix} in ${dir}. Restore at least ${n} from ${ref}.`,
        );
    }
  }
}

function checkGit(dir) {
  if (git(dir, 'ls-files', '--unmerged', '--', '.'))
    throw new Error(`Resolve Git conflicts in ${dir} before allocating IDs`);
  if (git(dir, 'check-attr', 'merge', '--', ledger) !== '.issued-ids: merge: union')
    throw new Error(`Expected merge=union for ${join(dir, ledger)}`);
}

function publish(local, file, content, mode) {
  const temp = join(local, `openplanr-ids-${randomUUID()}.tmp`);
  writeFileSync(temp, content, { flag: 'wx', flush: true, mode });
  renameSync(temp, file);
}

export async function reserveCompact(dir, prefix) {
  validPrefix(prefix);
  checkAncestors(resolve(dir));
  const { storage } = paths(dir);
  checkCheckout(dir, storage);
  if (!storage?.isFile()) return;
  const local = metadata(dir);
  return locked(local, () => {
    const { file, storage, entries } = paths(dir);
    if (!storage?.isFile()) throw new Error(`Missing compact ledger: ${file}`);
    checkGit(dir);
    const maxima = decode(file, text(file));
    checkHistory(dir, maxima);
    scanDocuments(dir, entries, maxima);
    const next = (maxima.get(prefix) ?? 0) + 1;
    record(maxima, prefix, next);
    publish(local, file, encode(maxima), storage.mode);
    return id(prefix, next);
  });
}

function markers(file) {
  const names = readdirSync(file).sort();
  for (const name of names) {
    const path = join(file, name);
    if (regular(path)?.size !== 0 || !/^(.+)-(\d{3,})$/u.test(name))
      throw new Error(`Unrecognized reservation: ${path}`);
  }
  return names;
}

function inventory(root, dir, prefix, to) {
  const { file, attr, raw, managed, storage, entries } = paths(dir);
  const folder = relative(root, dir).split(sep).join('/');
  if (git(root, 'ls-files', '--unmerged', '--', folder))
    throw new Error(`Resolve Git conflicts in ${folder} before migration`);
  if ((to === 'compact') === Boolean(managed))
    throw new Error(`${folder} already uses ${to} storage`);
  const original = storage?.isFile() ? text(file) : null;
  const names = storage?.isDirectory() ? markers(file) : null;
  const maxima = original === null ? new Map() : decode(file, original);
  record(maxima, prefix, 0);
  if (names) recordMarkers(maxima, names);
  if (managed) checkHistory(dir, maxima);
  const { documents, sidecars } = scanDocuments(dir, entries, maxima);
  const before = managed
    ? raw.replace(managed, (match, offset) => {
        const adjacent =
          offset > 0 && raw[offset - 1] !== '\n' && offset + match.length < raw.length;
        return adjacent ? (match.startsWith('\r') ? '\r\n' : '\n') : '';
      })
    : raw;
  const block = `\n${heading}${raw === null ? ' (new file)' : ''}\n${rule}\n`;
  const nextAttrs = managed
    ? before === '' && managed.includes('(new file)')
      ? null
      : before
    : (raw ?? '') + block;
  if (
    before?.includes(heading) ||
    before?.split(/\r?\n/u).some((line) => /^\s*\/?\.issued-ids\s/u.test(line))
  )
    throw new Error(`Conflicting ID attributes at ${attr}`);
  if (managed) {
    checkGit(dir);
    checkRollback(dir, maxima);
  }
  const tracked = stat(dir)
    ? git(dir, 'ls-files', '--stage', '-z', '--', '.')
    : git(root, 'ls-files', '--stage', '-z', '--', folder);
  if (!managed) {
    checkIgnored(root, [`${folder}/${ledger}`, `${folder}/${attributes}`]);
    const saved = new Set(names);
    const base = `${folder}/${ledger}`;
    checkStagedLoss(root, base);
    const indexed = stat(dir)
      ? git(dir, 'ls-files', '-z', '--', ledger)
      : git(root, 'ls-files', '-z', '--', base);
    for (const path of indexed.split('\0')) {
      if (path && (!names || path === ledger || !saved.has(path.slice(ledger.length + 1))))
        throw new Error(`Missing tracked reservation at ${path}`);
    }
  }
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        root,
        folder,
        prefix,
        to,
        raw,
        original,
        names,
        documents,
        sidecars,
        tracked,
      ]),
    )
    .digest('hex');
  return {
    file,
    attr,
    raw,
    original,
    names,
    maxima,
    nextAttrs,
    report: {
      folder,
      to,
      fingerprint,
      maxima: Object.fromEntries(maxima),
      documents: documents.length,
      markers: names?.length ?? 0,
    },
  };
}

export async function migrateIds(project, folder, prefix, to, apply) {
  checkAncestors(resolve(project));
  const root = realpathSync(project);
  const dir = resolve(root, folder);
  if (
    !['compact', 'legacy'].includes(to) ||
    !folder ||
    folder.split('/').some((p) => !p || p === '..' || p === '.' || p.toLowerCase() === '.git') ||
    /[\\:\p{Cc}]/u.test(folder) ||
    !dir.startsWith(root + sep)
  )
    throw new Error(`Unsafe migration target: ${folder} (${to})`);
  let current = root;
  for (const part of folder.split('/')) {
    current = join(current, part);
    const item = stat(current);
    if (item && !item.isDirectory()) throw new Error(`Expected artifact directory: ${current}`);
    if (stat(join(current, '.git'))) throw new Error(`Nested Git worktree: ${current}`);
  }
  stat(join(root, '.git'));
  const local = metadata(root);
  if (apply === undefined) return inventory(root, dir, prefix, to).report;
  return locked(local, () => {
    const { file, attr, raw, original, names, maxima, nextAttrs, report } = inventory(
      root,
      dir,
      prefix,
      to,
    );
    if (apply !== report.fingerprint)
      throw new Error(`Stale or invalid preview for ${folder}. Repeat --dry-run.`);
    const backup = mkdtempSync(join(local, 'openplanr-ids-backup-'));
    const replacement = join(backup, 'replacement');
    if (to === 'compact') {
      writeFileSync(replacement, encode(maxima), { flag: 'wx', flush: true });
    } else {
      mkdirSync(replacement);
      for (const name of rollbackMarkers(maxima))
        writeFileSync(join(replacement, name), '', { flag: 'wx' });
    }
    if (raw !== null) {
      const saved = join(backup, attributes);
      writeFileSync(saved, raw, { flag: 'wx', flush: true });
      if (text(saved) !== raw) throw new Error(`Cannot verify attributes backup: ${saved}`);
    }
    if (inventory(root, dir, prefix, to).report.fingerprint !== apply)
      throw new Error(`Stale preview for ${folder}. Repeat --dry-run.`);
    mkdirSync(dir, { recursive: true });
    const pending = join(dir, transition);
    writeFileSync(pending, JSON.stringify({ backup, ...report }), { flag: 'wx', flush: true });
    if (names || original !== null) {
      const saved = join(backup, ledger);
      renameSync(file, saved);
      if (
        names ? JSON.stringify(markers(saved)) !== JSON.stringify(names) : text(saved) !== original
      )
        throw new Error(`Changed reservations in ${saved}. Reconcile before restoring.`);
    }
    if (nextAttrs === null) unlinkSync(attr);
    else publish(local, attr, nextAttrs, regular(attr)?.mode);
    renameSync(replacement, file);
    if (to === 'compact') checkGit(dir);
    unlinkSync(pending);
    return { ...report, backup };
  });
}
