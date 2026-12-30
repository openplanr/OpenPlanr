import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { gitEnvironment } from './child-environment.mjs';
import { readRunRecord } from './run-record.mjs';

const execFileAsync = promisify(execFile);
export const CUSTODY_SCHEMA_VERSION = '1.0.0';

export class CustodyError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'CustodyError';
    this.code = code;
    this.details = details;
  }
}

function pathName(value) {
  if (
    typeof value !== 'string' ||
    !value ||
    value.includes('\\') ||
    value.includes('\0') ||
    isAbsolute(value) ||
    /^[A-Za-z]:/u.test(value) ||
    value.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new CustodyError('E_CUSTODY_PATH', 'A selected path must be a repository-relative path.');
  }
  if (value === '.git' || value.startsWith('.git/'))
    throw new CustodyError('E_CUSTODY_PATH', 'Git metadata cannot be selected.');
  return value;
}

function within(root, candidate) {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

async function git(root, args, { allowFailure = false } = {}) {
  try {
    const { stdout } = await execFileAsync('git', args, {
      cwd: root,
      encoding: 'buffer',
      env: gitEnvironment(),
      maxBuffer: 32 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    if (allowFailure && error.code === 1) return null;
    throw new CustodyError('E_CUSTODY_GIT', `Git operation failed: ${args[0]}`, {
      operation: args[0],
      exitCode: error.code,
    });
  }
}

function gitInput(root, args, input) {
  return new Promise((resolveOutput, reject) => {
    const child = execFile(
      'git',
      args,
      { cwd: root, encoding: 'buffer', env: gitEnvironment(), maxBuffer: 32 * 1024 * 1024 },
      (error, stdout) => {
        const operation = args.find((arg) => !arg.startsWith('-'));
        if (error)
          reject(
            new CustodyError('E_CUSTODY_GIT', `Git operation failed: ${operation}`, {
              operation,
              exitCode: error.code,
            }),
          );
        else resolveOutput(stdout);
      },
    );
    // Git may exit without reading stdin; its exit status, not the closed pipe, is the result.
    child.stdin.on('error', (error) => {
      if (error.code === 'EPIPE') return;
      const operation = args.find((arg) => !arg.startsWith('-'));
      reject(
        new CustodyError('E_CUSTODY_GIT', `Git operation input failed: ${operation}`, {
          operation,
          cause: error.code,
        }),
      );
    });
    child.stdin.end(input);
  });
}

export const RUN_BRANCH_PREFIX = 'planr-delegate/';
const HOOKLESS = ['-c', 'core.hooksPath=/dev/null'];
const HOOKLESS_ADD = [...HOOKLESS, 'worktree', 'add'];
// Repository hooks, signing and the user's identity never apply to run commits.
export const HOOKLESS_COMMIT = [
  ...HOOKLESS,
  '-c',
  'commit.gpgSign=false',
  '-c',
  'user.name=planr-delegate',
  '-c',
  'user.email=planr-delegate@localhost',
  'commit',
  '--no-verify',
  '--allow-empty',
  '-q',
  '-m',
];
const RESTORE_REF = /^refs\/planr-delegate\/[^/]+\/restore$/u;

async function refSnapshot(root, branch) {
  const refs = {};
  for (const line of (await git(root, ['for-each-ref', '--format=%(refname)%00%(objectname)']))
    .toString('utf8')
    .split('\n')) {
    const [name, oid] = line.split('\0');
    if (oid && name !== `refs/heads/${branch}`) refs[name] = oid;
  }
  return refs;
}

async function isAncestor(root, ancestor, descendant) {
  return (
    (await git(root, ['merge-base', '--is-ancestor', ancestor, descendant], {
      allowFailure: true,
    })) !== null
  );
}

// A restore ref is gone legitimately once its run applied, recovered or was cleaned up.
async function unresolvedRun(runDirectory, runId) {
  if (!runDirectory) return true;
  try {
    const { integration } = await readRunRecord(runId, { directory: runDirectory });
    return ['applying', 'interrupted'].includes(integration?.status);
  } catch (error) {
    if (['ENOENT', 'E_RUN_ID', 'E_RUN_NOT_FOUND'].includes(error.code)) return false;
    throw error;
  }
}

async function branchViolations(root, record) {
  const violations = [];
  const head = (await git(root, ['symbolic-ref', '-q', 'HEAD'], { allowFailure: true }))
    ?.toString('utf8')
    .trim();
  const branchRef = `refs/heads/${record.branch}`;
  if (head !== branchRef)
    violations.push({ code: 'E_CUSTODY_BRANCH', expected: record.branch, actual: head ?? null });
  else if (
    (await git(root, ['show-ref', '--verify', '--quiet', branchRef], { allowFailure: true })) ===
    null
  )
    violations.push({ code: 'E_CUSTODY_BRANCH', expected: record.branch, actual: null });
  else if (!(await isAncestor(root, record.base, 'HEAD')))
    violations.push({ code: 'E_CUSTODY_BASE', base: record.base });
  const parent = record.repositoryRoot;
  const before = record.refs ?? {};
  const now = await refSnapshot(parent, record.branch);
  const reported = new Set([`refs/planr-delegate/${record.runId}/restore`]);
  const previous = before[record.parentBranch] ?? record.initialHead;
  const moved = record.parentBranch ? (now[record.parentBranch] ?? null) : undefined;
  // Owner commits, amends and resets warn; only delegate work descends from base.
  if (
    moved === null ||
    (moved && moved !== previous && (await isAncestor(parent, record.base, moved)))
  ) {
    reported.add(record.parentBranch);
    violations.push({
      code: 'E_CUSTODY_PARENT_BRANCH',
      ref: record.parentBranch,
      expected: previous,
      actual: moved,
    });
  }
  for (const name of Object.keys(before))
    if (
      RESTORE_REF.test(name) &&
      !reported.has(name) &&
      !now[name] &&
      (await unresolvedRun(record.runDirectory, name.split('/')[2]))
    ) {
      reported.add(name);
      violations.push({ code: 'E_CUSTODY_RESTORE_REF', ref: name });
    }
  const changed = [...new Set([...Object.keys(now), ...Object.keys(before)])]
    .filter((name) => !reported.has(name) && now[name] !== before[name])
    .sort();
  const warnings = changed.length
    ? [
        {
          code: 'W_CUSTODY_REFS',
          refs: changed.slice(0, 20),
          ...(changed.length > 20 ? { omitted: changed.length - 20 } : {}),
        },
      ]
    : [];
  return { violations, warnings };
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function assertRepository(root) {
  const physical = await realpath(root);
  const top = (await git(physical, ['rev-parse', '--show-toplevel'])).toString('utf8').trim();
  if ((await realpath(top)) !== physical)
    throw new CustodyError('E_CUSTODY_ROOT', 'Writable root must be the Git worktree root.');
  return physical;
}

async function safeLocation(root, path, { allowAbsent = false } = {}) {
  pathName(path);
  const logical = resolve(root, path);
  if (!within(root, logical))
    throw new CustodyError('E_CUSTODY_PATH', 'Selected path escapes the repository.');
  let current = root;
  const segments = path.split('/');
  for (let index = 0; index < segments.length; index += 1) {
    current = join(current, segments[index]);
    let item;
    try {
      item = await lstat(current);
    } catch (error) {
      if (error.code === 'ENOENT' && allowAbsent) return logical;
      throw error;
    }
    if (item.isSymbolicLink()) {
      let physical;
      try {
        physical = await realpath(current);
      } catch (error) {
        throw new CustodyError(
          'E_CUSTODY_PATH',
          'Selected symlink target could not be inspected.',
          {
            path,
            cause: error.code ?? error.name,
          },
        );
      }
      if (!within(root, physical))
        throw new CustodyError('E_CUSTODY_PATH', `Selected path has a symlink escape: ${path}`, {
          path,
        });
      if (index < segments.length - 1)
        throw new CustodyError('E_CUSTODY_PATH', `Selected parent is a symlink: ${path}`, { path });
    }
    if (index < segments.length - 1 && !item.isDirectory())
      throw new CustodyError('E_CUSTODY_PATH', `Selected parent is not a directory: ${path}`, {
        path,
      });
  }
  return logical;
}

async function fileState(root, path, { allowAbsent = true, includeBytes = true } = {}) {
  const location = await safeLocation(root, path, { allowAbsent });
  let item;
  try {
    item = await lstat(location);
  } catch (error) {
    if (error.code === 'ENOENT' && allowAbsent) return { kind: 'absent' };
    throw error;
  }
  if (item.isSymbolicLink()) {
    const target = await readlink(location);
    const state = { kind: 'symlink', mode: item.mode & 0o777, target };
    return includeBytes
      ? state
      : { ...state, targetDigest: digest(Buffer.from(target)), target: undefined };
  }
  if (!item.isFile())
    throw new CustodyError('E_CUSTODY_PATH', `Selected path is not a regular file: ${path}`, {
      path,
    });
  const bytes = await readFile(location);
  const state = {
    kind: 'file',
    mode: item.mode & 0o777,
    bytes: bytes.length,
    digest: digest(bytes),
  };
  if (includeBytes) state.contentBase64 = bytes.toString('base64');
  return state;
}

export async function captureFileState(root, path) {
  return fileState(await realpath(root), pathName(path));
}

// Canonical integration equality follows Git: content after clean filters and owner exec bit.
// A captured state may be supplied so hashing never rereads mutable source bytes.
export async function gitFileState(root, path, state) {
  pathName(path);
  const raw = state ?? (await captureFileState(root, path));
  if (raw.kind === 'absent') return { kind: 'absent' };
  if (raw.kind === 'symlink') return { kind: 'symlink', target: raw.target };
  if (raw.kind !== 'file' || typeof raw.contentBase64 !== 'string')
    throw new CustodyError(
      'E_CUSTODY_STATE',
      'Git equality requires captured regular-file bytes.',
      { path },
    );
  const bytes = Buffer.from(raw.contentBase64, 'base64');
  const hash = await new Promise((resolveHash, reject) => {
    const child = execFile(
      'git',
      ['hash-object', '--stdin', `--path=${path}`],
      { cwd: root, encoding: 'utf8', env: gitEnvironment(), maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error)
          reject(
            new CustodyError('E_CUSTODY_GIT', 'Git content normalization failed.', {
              operation: 'hash-object',
              path,
              exitCode: error.code,
            }),
          );
        else resolveHash(stdout.trim());
      },
    );
    child.stdin.on('error', (error) =>
      reject(
        new CustodyError('E_CUSTODY_GIT', 'Git normalization input failed.', {
          path,
          cause: error.code ?? 'unknown',
        }),
      ),
    );
    child.stdin.end(bytes);
  });
  return { kind: 'file', executable: Boolean(raw.mode & 0o100), gitDigest: hash };
}

export function sameGitState(left, right) {
  return (
    left.kind === right.kind &&
    (left.kind === 'absent' ||
      (left.kind === 'symlink'
        ? left.target === right.target
        : left.executable === right.executable && left.gitDigest === right.gitDigest))
  );
}

export async function captureEngineConfiguration(root) {
  const state = {};
  for (const path of ['.claude', '.codex', '.cursor', '.mcp.json'])
    state[path] = await protectedState(root, path, { includeIgnored: true });
  return state;
}

async function protectedState(root, path, { includeIgnored = false } = {}) {
  const location = await safeLocation(root, path, { allowAbsent: true });
  let entry;
  try {
    entry = await lstat(location);
  } catch (error) {
    if (error.code === 'ENOENT') return { kind: 'absent' };
    throw error;
  }
  if (!entry.isDirectory()) return fileState(root, path, { includeBytes: false });
  const children = {};
  async function walk(relativePath) {
    const names = await readdir(join(root, relativePath));
    for (const name of names.sort()) {
      const child = `${relativePath}/${name}`;
      const item = await lstat(join(root, child));
      if (
        !includeIgnored &&
        ((await isIgnored(root, child)) ||
          (['.DS_Store', 'node_modules'].includes(name) &&
            !(await git(root, ['ls-files', '--cached', '-z', '--', child])).length))
      )
        continue;
      if (item.isDirectory()) {
        children[child] = { kind: 'directory', mode: item.mode & 0o777 };
        await walk(child);
      } else children[child] = await fileState(root, child, { includeBytes: false });
    }
  }
  await walk(path);
  return { kind: 'directory', mode: entry.mode & 0o777, children };
}

async function tracked(root, path) {
  const names = (await git(root, ['ls-files', '--cached', '-z', '--', path]))
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
  return names.includes(path);
}

async function isIgnored(root, path) {
  return (await git(root, ['check-ignore', '-q', '--', path], { allowFailure: true })) !== null;
}

async function indexState(root) {
  return digest(await git(root, ['ls-files', '--stage', '-z']));
}

async function status(root) {
  const bytes = await git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  const tokens = bytes.toString('utf8').split('\0');
  const changed = new Set();
  const staged = [];
  for (let index = 0; index < tokens.length && tokens[index]; index += 1) {
    const row = tokens[index];
    const code = row.slice(0, 2);
    const path = row.slice(3);
    if (code[0] !== ' ' && code[0] !== '?') staged.push(path);
    changed.add(path);
    if (code.includes('R') || code.includes('C')) changed.add(tokens[++index]);
  }
  return { changedPaths: [...changed].sort(), stagedPaths: staged.sort() };
}

function selectedFromCapsule(capsule) {
  if (
    !capsule ||
    capsule.kind !== 'openplanr-delegation-context-capsule' ||
    !Array.isArray(capsule.inventory)
  )
    throw new CustodyError('E_CUSTODY_CAPSULE', 'A valid context capsule inventory is required.');
  return capsule.inventory
    .filter(
      (file) =>
        file.repositoryKey === 'project' &&
        file.roles?.includes('selected-source') &&
        !file.path.startsWith('.planr/'),
    )
    .map((file) => file.path);
}

function preserveFromCapsule(capsule) {
  const task = capsule?.files?.find(
    (file) => file.repositoryKey === 'project' && file.roles?.includes('task'),
  );
  if (!task) return [];
  const body = Buffer.from(task.contentBase64, 'base64').toString('utf8');
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(body)?.[1] ?? '';
  const block = /^preserve:\s*\r?\n((?:[ \t].*\r?\n?)*)/mu.exec(frontmatter)?.[1] ?? '';
  const entries = [
    ...block.matchAll(
      /^\s+-\s+repositoryKey:\s*["']?([^\s"']+)["']?\s*\r?\n\s+path:\s*["']?([^\r\n"']+)["']?\s*$/gmu,
    ),
  ];
  if (block.trim() && !entries.length)
    throw new CustodyError('E_CUSTODY_PRESERVE', 'Task Preserve entries could not be parsed.');
  return entries.filter(([, key]) => key === 'project').map(([, , path]) => path.trim());
}

export function planWritableScopes({ repositories, contractOwnerKey } = {}) {
  if (!Array.isArray(repositories) || repositories.length === 0)
    throw new CustodyError('E_CUSTODY_SCOPE', 'At least one repository is required.');
  const seen = new Set();
  for (const item of repositories) {
    if (
      !item ||
      typeof item.repositoryKey !== 'string' ||
      seen.has(item.repositoryKey) ||
      !item.root ||
      (item.selectedContext !== undefined && !Array.isArray(item.selectedContext))
    )
      throw new CustodyError(
        'E_CUSTODY_SCOPE',
        'Repository keys, roots, and selected context must be valid and unique.',
      );
    seen.add(item.repositoryKey);
  }
  const writable = repositories.filter((item) => item.writable === true);
  if (
    !writable.length ||
    !contractOwnerKey ||
    !writable.some((item) => item.repositoryKey === contractOwnerKey)
  )
    throw new CustodyError('E_CUSTODY_SCOPE', 'A writable contract owner must be identified.');
  const owner = writable.find((item) => item.repositoryKey === contractOwnerKey);
  return [owner, ...writable.filter((item) => item !== owner)].map((item) => ({
    writableRepository: { repositoryKey: item.repositoryKey, root: item.root },
    readOnlyRepositories: repositories
      .filter((other) => other !== item && other.selectedContext?.length)
      .map((other) => ({
        repositoryKey: other.repositoryKey,
        root: other.root,
        selectedContext: other.selectedContext.map(pathName),
        writable: false,
      })),
  }));
}

// Git may materialize filtered or CRLF checkout bytes that differ from the stored
// blob. Preserve only those exact initial identities, without invoking a filter
// again during cleanup. Selected paths have their own full starting-file evidence.
async function preparedCheckoutSnapshot(root, path, objectFormat, expectedDigest) {
  const location = await safeLocation(root, path);
  const handle = await open(location, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile())
      throw new CustodyError('E_CUSTODY_CHECKOUT', 'Prepared checkout is not a regular file.', {
        path,
      });
    const blobHash = createHash(objectFormat).update(`blob ${info.size}\0`);
    const rawHash = createHash('sha256');
    let bytes = 0;
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      bytes += chunk.length;
      blobHash.update(chunk);
      rawHash.update(chunk);
    }
    const after = await handle.stat();
    if (bytes !== info.size || after.mtimeMs !== info.mtimeMs || after.mode !== info.mode)
      throw new CustodyError('E_CUSTODY_CHECKOUT', 'Prepared checkout changed during capture.', {
        path,
      });
    return blobHash.digest('hex') === expectedDigest
      ? null
      : { kind: 'file', mode: info.mode & 0o777, bytes, digest: rawHash.digest('hex') };
  } finally {
    await handle.close();
  }
}

async function initialCheckoutFiles(root, revision, selectedPaths) {
  const objectFormat = (await git(root, ['rev-parse', '--show-object-format']))
    .toString('utf8')
    .trim();
  if (!['sha1', 'sha256'].includes(objectFormat))
    throw new CustodyError('E_CUSTODY_CHECKOUT', 'Unsupported Git object format.');
  const tree = (await git(root, ['ls-tree', '-r', '-z', revision]))
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
  const selected = new Set(selectedPaths);
  const files = {};
  for (const entry of tree) {
    const separator = entry.indexOf('\t');
    const metadata = /^(100644|100755) blob ([a-f0-9]+)$/u.exec(entry.slice(0, separator));
    const path = entry.slice(separator + 1);
    if (!metadata || selected.has(path)) continue;
    const snapshot = await preparedCheckoutSnapshot(root, path, objectFormat, metadata[2]);
    if (snapshot) files[path] = snapshot;
  }
  return files;
}

export async function createWorktreeCustody({
  repositoryRoot,
  capsule,
  selectedPaths,
  preservePaths = [],
  readOnlyRepositories = [],
  worktreeParent,
  runId = randomUUID(),
  native = false,
  branch = false,
  runDirectory,
} = {}) {
  if (
    !repositoryRoot ||
    !worktreeParent ||
    !Array.isArray(preservePaths) ||
    !Array.isArray(readOnlyRepositories) ||
    readOnlyRepositories.some((source) => source.writable !== false)
  )
    throw new CustodyError(
      'E_CUSTODY_SCOPE',
      'Provide one writable root and only explicitly read-only secondary repositories.',
    );
  const root = await assertRepository(repositoryRoot);
  let paths = [...new Set((selectedPaths ?? selectedFromCapsule(capsule)).map(pathName))].sort();
  if (native && !selectedPaths) {
    const ignored = await Promise.all(
      paths.map(async (path) => [
        path,
        !(await tracked(root, path)) && (await isIgnored(root, path)),
      ]),
    );
    paths = ignored.filter(([, ignored]) => !ignored).map(([path]) => path);
  }
  if (selectedPaths && capsule) {
    const allowed = new Set(selectedFromCapsule(capsule));
    if (paths.some((path) => !allowed.has(path)))
      throw new CustodyError(
        'E_CUSTODY_SCOPE',
        'Selected dirty paths must occur in the capsule source inventory.',
      );
  }
  const protectedPaths = [
    ...new Set([...preserveFromCapsule(capsule), ...preservePaths].map(pathName)),
  ].sort();
  if (
    paths.some((path) =>
      protectedPaths.some(
        (protectedPath) => path === protectedPath || path.startsWith(`${protectedPath}/`),
      ),
    )
  )
    throw new CustodyError('E_CUSTODY_PRESERVE', 'Selected dirty state overlaps a Preserve path.');
  const physicalParent = await realpath(worktreeParent);
  if (within(root, physicalParent) || within(physicalParent, root))
    throw new CustodyError(
      'E_CUSTODY_SCOPE',
      'Worktree parent must be separate from the source repository.',
    );
  if (typeof runId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/u.test(runId))
    throw new CustodyError('E_CUSTODY_SCOPE', 'Run identifier must be a short safe token.');
  const initialHead = (await git(root, ['rev-parse', 'HEAD'])).toString('utf8').trim();
  const sourceIndex = await indexState(root);
  const sourceFiles = {};
  for (const path of paths) {
    const state = await fileState(root, path);
    const registered = await tracked(root, path);
    if (!registered && (await isIgnored(root, path)))
      throw new CustodyError(
        'E_CUSTODY_IGNORED',
        `Ignored untracked path cannot be selected: ${path}`,
        { path },
      );
    if (!registered && state.kind === 'absent')
      throw new CustodyError(
        'E_CUSTODY_PATH',
        `Selected path is neither tracked nor present: ${path}`,
        { path },
      );
    sourceFiles[path] = { ...state, tracked: registered };
  }
  const base = await mkdtemp(join(physicalParent, `planr-delegate-${runId}-`));
  const worktreePath = join(base, 'worktree');
  const custodyToken = randomUUID();
  try {
    await writeFile(
      join(base, 'ownership.json'),
      JSON.stringify({ runId, custodyToken, repositoryRoot: root, worktreePath }),
      { mode: 0o600, flag: 'wx' },
    );
    const branchName = `${RUN_BRANCH_PREFIX}${runId}`;
    if (branch) {
      await git(root, [...HOOKLESS_ADD, '-b', branchName, '--', worktreePath, initialHead]);
      await git(root, ['worktree', 'lock', '--reason', `planr-delegate ${runId}`, worktreePath]);
    } else await git(root, [...HOOKLESS_ADD, '--detach', '--', worktreePath, initialHead]);
    const checkoutFiles = native
      ? await initialCheckoutFiles(worktreePath, initialHead, paths)
      : {};
    const startingFiles = {};
    for (const path of paths) {
      const source = sourceFiles[path];
      const target = await safeLocation(worktreePath, path, { allowAbsent: true });
      if (source.kind === 'absent') await rm(target, { force: true });
      else {
        await mkdir(dirname(target), { recursive: true });
        await rm(target, { force: true });
        if (source.kind === 'symlink') await symlink(source.target, target);
        else {
          await writeFile(target, Buffer.from(source.contentBase64, 'base64'), {
            mode: source.mode,
          });
          await chmod(target, source.mode);
        }
      }
      startingFiles[path] = await fileState(worktreePath, path);
    }
    let handoff = {};
    if (branch) {
      if (paths.length)
        await gitInput(
          worktreePath,
          [
            '--literal-pathspecs',
            'add',
            '--force',
            '--pathspec-from-file=-',
            '--pathspec-file-nul',
          ],
          `${paths.join('\0')}\0`,
        );
      await git(worktreePath, [...HOOKLESS_COMMIT, `planr-delegate base ${runId}`]);
      handoff = {
        handoff: 'branch',
        branch: branchName,
        base: (await git(worktreePath, ['rev-parse', 'HEAD'])).toString('utf8').trim(),
        parentBranch:
          (await git(root, ['symbolic-ref', '-q', 'HEAD'], { allowFailure: true }))
            ?.toString('utf8')
            .trim() || null,
        refs: await refSnapshot(root, branchName),
        ...(runDirectory ? { runDirectory } : {}),
      };
    }
    const preservedFiles = {};
    for (const path of protectedPaths)
      preservedFiles[path] = await protectedState(worktreePath, path);
    const record = {
      kind: 'openplanr-delegation-worktree-custody',
      schemaVersion: CUSTODY_SCHEMA_VERSION,
      runId,
      custodyToken,
      repositoryRoot: root,
      worktreePath,
      initialHead,
      ...handoff,
      initialIndex: await indexState(worktreePath),
      sourceIndex,
      selectedPaths: paths,
      sourceFiles,
      startingFiles,
      ...(Object.keys(checkoutFiles).length ? { initialCheckoutFiles: checkoutFiles } : {}),
      preservePaths: protectedPaths,
      preservedFiles,
      ...(native ? {} : { engineConfiguration: await captureEngineConfiguration(worktreePath) }),
      readOnlyRepositories: readOnlyRepositories.map(
        ({ repositoryKey, root: otherRoot, selectedContext = [] }) => ({
          repositoryKey,
          root: otherRoot,
          selectedContext: selectedContext.map(pathName),
        }),
      ),
    };
    return record;
  } catch (error) {
    // A failed preparation has no delegate output, but retain the directory for inspection.
    throw new CustodyError('E_CUSTODY_PREPARE', `Worktree preparation failed; inspect ${base}.`, {
      path: base,
      cause: error.code ?? 'unknown',
    });
  }
}

export async function headFileState(root, path, revision) {
  const output = await git(root, ['ls-tree', '-z', revision, '--', path]);
  const line = output
    .toString('utf8')
    .split('\0')
    .find((entry) => entry.endsWith(`\t${path}`));
  if (!line) return { kind: 'absent' };
  const match = /^(100644|100755|120000) blob ([a-f0-9]+)\t(.+)$/u.exec(line);
  if (!match || match[3] !== path)
    throw new CustodyError('E_INTEGRATION_TREE', 'Unsupported Git tree entry.', { path });
  const bytes = await git(root, ['cat-file', 'blob', match[2]]);
  if (match[1] === '120000')
    return { kind: 'symlink', mode: 0o777, target: bytes.toString('utf8') };
  return {
    kind: 'file',
    mode: match[1] === '100755' ? 0o755 : 0o644,
    bytes: bytes.length,
    contentBase64: bytes.toString('base64'),
  };
}

// Dependency setup has its own baseline. It never changes source custody.
export async function inspectWorktreeSetup(record, options = {}) {
  const current = await validateWorktreeCustody(record, options);
  if (!current.valid)
    throw new CustodyError('E_CUSTODY_SETUP', 'Setup changed protected custody.', {
      violations: current.violations,
    });
  const files = {};
  const paths = [
    ...new Set([...current.changedPaths, ...Object.keys(record.startingFiles ?? {})]),
  ].sort();
  for (const path of paths) {
    const before =
      record.setupFiles?.[path] ??
      record.startingFiles?.[path] ??
      (await headFileState(record.worktreePath, path, record.base ?? record.initialHead));
    const after = await captureFileState(record.worktreePath, path);
    if (
      !sameGitState(
        await gitFileState(record.worktreePath, path, before),
        await gitFileState(record.worktreePath, path, after),
      )
    )
      files[path] = after;
  }
  return { files, digest: digest(Buffer.from(JSON.stringify(files))) };
}

export async function validateWorktreeCustody(
  record,
  { native = false, inspectStatus = true } = {},
) {
  if (!record || record.kind !== 'openplanr-delegation-worktree-custody')
    throw new CustodyError('E_CUSTODY_RECORD', 'A custody record is required.');
  const root = await assertRepository(record.worktreePath);
  const violations = [];
  let warnings = [];
  await assertRepository(record.repositoryRoot);
  if (record.handoff === 'branch') {
    const branch = await branchViolations(root, record);
    violations.push(...branch.violations);
    warnings = branch.warnings;
  } else {
    // Source HEAD/index may advance on unrelated paths; integration checks each destination.
    const head = (await git(root, ['rev-parse', 'HEAD'])).toString('utf8').trim();
    if (head !== record.initialHead)
      violations.push({ code: 'E_CUSTODY_HEAD', expected: record.initialHead, actual: head });
    const currentIndex = await indexState(root);
    if (currentIndex !== record.initialIndex) violations.push({ code: 'E_CUSTODY_INDEX' });
  }
  if (!native && record.engineConfiguration) {
    const currentConfiguration = await captureEngineConfiguration(root);
    for (const path of Object.keys(record.engineConfiguration))
      if (
        JSON.stringify(currentConfiguration[path]) !==
        JSON.stringify(record.engineConfiguration[path])
      )
        violations.push({ code: 'E_CUSTODY_ENGINE_CONFIGURATION', path });
  }
  // Abandonment supplies its own complete raw-byte filesystem inventory. Avoid
  // Git status there because it may invoke configured clean filters as a side effect.
  const currentStatus = inspectStatus ? await status(root) : { changedPaths: [], stagedPaths: [] };
  if (currentStatus.stagedPaths.length && record.handoff !== 'branch')
    violations.push({ code: 'E_CUSTODY_STAGED', paths: currentStatus.stagedPaths });
  for (const path of record.preservePaths) {
    let now;
    try {
      now = await protectedState(root, path);
    } catch (error) {
      if (error.code === 'E_CUSTODY_PATH' || error.code === 'ENOENT') {
        violations.push({ code: 'E_CUSTODY_PRESERVE', path });
        continue;
      }
      throw error;
    }
    if (JSON.stringify(now) !== JSON.stringify(record.preservedFiles[path]))
      violations.push({ code: 'E_CUSTODY_PRESERVE', path });
  }
  for (const [path, expected] of Object.entries(record.setupFiles ?? {})) {
    const current = await captureFileState(root, path);
    if (
      !sameGitState(
        await gitFileState(root, path, expected),
        await gitFileState(root, path, current),
      )
    )
      violations.push({ code: 'E_CUSTODY_SETUP_CHANGED', path });
  }
  return {
    valid: violations.length === 0,
    violations,
    warnings,
    changedPaths: currentStatus.changedPaths,
  };
}

export async function cleanupWorktreeCustody(record, { disposition, beforeRemove } = {}) {
  if (
    !record ||
    record.kind !== 'openplanr-delegation-worktree-custody' ||
    !['accepted', 'abandoned'].includes(disposition)
  )
    throw new CustodyError(
      'E_CUSTODY_CLEANUP',
      'Cleanup requires an accepted or abandoned custody record.',
    );
  const root = await assertRepository(record.repositoryRoot);
  const target = record.worktreePath;
  if (
    !isAbsolute(target) ||
    resolve(target) !== target ||
    basename(target) !== 'worktree' ||
    !basename(dirname(target)).startsWith(`planr-delegate-${record.runId}-`) ||
    within(root, target)
  )
    throw new CustodyError('E_CUSTODY_CLEANUP', 'Custody target is not a managed worktree.');
  const listed = (await git(root, ['worktree', 'list', '--porcelain'])).toString('utf8');
  const registered = listed.split('\n').includes(`worktree ${target}`);
  let physicalParent;
  try {
    physicalParent = await realpath(dirname(target));
  } catch (error) {
    if (error.code === 'ENOENT' && !registered)
      return { removed: target, disposition, alreadyRemoved: true };
    throw new CustodyError(
      'E_CUSTODY_CLEANUP',
      'Managed worktree ownership directory is unavailable.',
      { cause: error.code ?? error.name },
    );
  }
  if (physicalParent !== dirname(target))
    throw new CustodyError('E_CUSTODY_CLEANUP', 'Managed worktree ownership directory changed.');
  let present = true;
  try {
    if ((await realpath(target)) !== target)
      throw new CustodyError('E_CUSTODY_CLEANUP', 'Managed worktree target changed.');
  } catch (error) {
    if (error.code === 'ENOENT') present = false;
    else throw error;
  }
  let owner;
  try {
    owner = JSON.parse(await readFile(join(physicalParent, 'ownership.json'), 'utf8'));
  } catch (error) {
    throw new CustodyError('E_CUSTODY_CLEANUP', 'Managed worktree ownership could not be read.', {
      cause: error.code ?? error.name,
    });
  }
  if (
    owner.runId !== record.runId ||
    owner.custodyToken !== record.custodyToken ||
    owner.repositoryRoot !== root ||
    owner.worktreePath !== target
  )
    throw new CustodyError('E_CUSTODY_CLEANUP', 'Custody record does not own this worktree.');
  if (registered) {
    // Validate accepted contents after ownership reads, immediately before native removal.
    if (present) await beforeRemove?.(target);
    if (record.handoff === 'branch' && worktreeLocked(listed, target))
      await git(root, ['worktree', 'unlock', target]);
    await git(root, ['worktree', 'remove', '--force', '--', target]);
  } else if (present)
    throw new CustodyError(
      'E_CUSTODY_CLEANUP',
      'Present worktree is not registered to this repository.',
    );
  if (record.handoff === 'branch')
    for (const ref of [
      `refs/heads/${record.branch}`,
      `refs/planr-delegate/${record.runId}/restore`,
    ])
      if (
        (await git(root, ['show-ref', '--verify', '--quiet', ref], { allowFailure: true })) !== null
      )
        await git(root, ['update-ref', '-d', ref]);
  await rm(physicalParent, { recursive: true, force: true });
  return {
    removed: target,
    disposition,
    ...(!present && !registered ? { alreadyRemoved: true } : {}),
  };
}

function worktreeLocked(listed, target) {
  const block = listed.split('\n\n').find((entry) => entry.startsWith(`worktree ${target}\n`));
  return Boolean(
    block?.split('\n').some((line) => line === 'locked' || line.startsWith('locked ')),
  );
}
