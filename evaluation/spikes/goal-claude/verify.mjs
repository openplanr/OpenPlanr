import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const isolation =
  '(version 1) (allow default) (deny network*) (deny file-write*) (deny process-fork)';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

function git(root, ...args) {
  const result = spawnSync('git', ['-C', root, ...args], {
    env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: '0' },
    timeout: 3000,
  });
  if (result.status !== 0)
    throw new Error(`git ${args.join(' ')}: ${result.error ?? result.stderr}`);
  return result.stdout;
}

function fileState(root, path) {
  const location = join(root, path);
  const info = lstatSync(location);
  if (!info.isFile() || realpathSync(location) !== location || info.size > 65536)
    throw new Error(`Expected a small regular file at ${path}`);
  const data = readFileSync(location);
  return { path, bytes: data.length, digest: sha(data), mode: info.mode & 0o777 };
}

export function snapshot(root, files) {
  if (!isAbsolute(root) || realpathSync(root) !== root) throw new Error('Invalid worktree binding');
  const paths = [
    ...new Set(
      git(root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z')
        .toString('utf8')
        .split('\0')
        .filter(Boolean),
    ),
  ].sort();
  const ignored = git(root, 'ls-files', '--others', '--ignored', '--exclude-standard', '-z')
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
  const entries = [...new Set([...paths, ...ignored, ...files])]
    .sort()
    .map((path) => fileState(root, path));
  return {
    head: git(root, 'rev-parse', 'HEAD').toString().trim(),
    index: sha(git(root, 'ls-files', '--stage', '-z')),
    entries,
    digest: sha(JSON.stringify(entries)),
  };
}

export function classify(result, testNames) {
  const text = result.stdout ?? '';
  const rows = [
    ...text.matchAll(
      /^(not ok|ok) \d+ - (.+)\n([\s\S]*?)(?=^(?:# Subtest:|(?:not ok|ok) \d+ - |1\.\.\d+)|$(?![\s\S]))/gmu,
    ),
  ];
  const hits = rows.map(([, flag, name, diagnostics]) => ({
    name,
    pass: flag === 'ok',
    assertion:
      /\bfailureType: 'testCodeFailure'/u.test(diagnostics) &&
      /\bcode: 'ERR_ASSERTION'/u.test(diagnostics),
  }));
  const exact =
    hits.length === testNames.length &&
    testNames.every((name) => hits.filter((r) => r.name === name).length === 1);
  if (result.error || result.signal || !exact)
    return {
      status: 'error',
      evidence: String(result.error ?? result.signal ?? result.stderr ?? '').slice(0, 500),
      hits,
    };
  if (result.status === 0 && hits.every(({ pass }) => pass)) return { status: 'pass', hits };
  if (
    result.status === 1 &&
    hits.filter(({ pass }) => !pass).every(({ assertion }) => assertion) &&
    hits.some(({ pass }) => !pass)
  )
    return { status: 'assertion-failed', hits };
  return { status: 'error', evidence: String(result.stderr ?? '').slice(0, 500), hits };
}

function isolatedNode(temp, args) {
  return spawnSync(
    '/usr/bin/sandbox-exec',
    ['-p', isolation, process.execPath, '--permission', `--allow-fs-read=${temp}`, ...args],
    {
      cwd: temp,
      timeout: 6000,
      maxBuffer: 128 * 1024,
      encoding: 'utf8',
      env: { PATH: '/usr/bin:/bin', TZ: 'UTC', LANG: 'C' },
    },
  );
}

export function verify(plan, phase) {
  try {
    const before = snapshot(plan.root, plan.protected);
    const base = plan.baseline;
    if (before.head !== base.head || before.index !== base.index)
      throw new Error('HEAD or index changed');
    if (
      JSON.stringify(before.entries.filter((p) => p.path !== 'export.mjs')) !==
      JSON.stringify(base.entries.filter((p) => p.path !== 'export.mjs'))
    )
      throw new Error('Protected or out-of-scope files changed');
    if (phase === 'prove' && before.digest !== base.digest)
      throw new Error('Baseline bytes changed');
    if (phase === 'close' && before.digest !== plan.lastPass)
      throw new Error('Final candidate differs from Stop receipt');
    const temp = realpathSync(mkdtempSync(join(tmpdir(), 'planr-goal-verify-')));
    try {
      for (const name of ['export.mjs', 'acceptance.test.mjs', 'export.test.mjs']) {
        const bytes = readFileSync(join(plan.root, name));
        if (sha(bytes) !== before.entries.find((p) => p.path === name)?.digest)
          throw new Error(`Candidate changed while copying ${name}`);
        writeFileSync(join(temp, name), bytes);
      }
      const checks = plan.checks.map(({ id, path, testNames }) => ({
        id,
        ...classify(
          isolatedNode(temp, ['--test', '--test-isolation=none', '--test-reporter=tap', path]),
          testNames,
        ),
      }));
      const after = snapshot(plan.root, plan.protected);
      if (
        after.digest !== before.digest ||
        after.index !== before.index ||
        after.head !== before.head
      )
        throw new Error('Candidate changed during verification');
      const [acceptance, regression] = checks;
      const status =
        regression.status !== 'pass' || acceptance.status === 'error'
          ? 'blocked'
          : phase === 'prove'
            ? acceptance.status === 'assertion-failed'
              ? 'proved'
              : 'blocked'
            : acceptance.status === 'pass'
              ? 'pass'
              : 'retry';
      return { status, phase, session: plan.session, candidate: before, checks };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  } catch (error) {
    return { status: 'blocked', phase, session: plan.session, problem: error.message };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [action, file] = process.argv.slice(2);
  const plan = JSON.parse(readFileSync(file, 'utf8'));
  const output = action === 'snapshot' ? snapshot(plan.root, plan.protected) : verify(plan, action);
  process.stdout.write(JSON.stringify(output) + '\n');
}
