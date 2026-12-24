// Everything a verify:pr run reads from or writes to GitHub. Only the parent process calls it, before
// and after the gates; no gate sees a token.
import { execFile, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { addedPackages, CHANGESET_CHECK, LOCKFILE, readFrom } from './verify-pr-source.mjs';

const REPOSITORY = 'openplanr/OpenPlanr';
const API = `repos/${REPOSITORY}`;
export const CONTEXTS = Object.freeze(['verify/ci', 'verify/browser']);
const TEXT = {
  success: 'All checks passed',
  failure: 'Some checks did not pass',
  pending: 'Checks are running again',
};
// GitHub rejects a longer description.
const TEXT_LIMIT = 140;

async function gh(path, ...options) {
  const limits = { maxBuffer: 256 * 1024 * 1024, timeout: 60_000 };
  const { stdout } = await promisify(execFile)('gh', ['api', ...options, path], limits);
  return JSON.parse(stdout);
}
const pages = (path) => gh(`${path}?per_page=100`, '--paginate', '--slurp');

export const githubMain = async () => (await gh(`${API}/git/ref/heads/main`)).object.sha;

/** What must stay the same from the start of a run until the merge. */
const identify = ({ number, state, title, body, labels, head, base }) => ({
  number,
  state,
  title,
  body,
  labels: labels.map(({ name }) => name).sort(),
  head: head.sha,
  base: base.ref,
});

/** Names what differs on GitHub from the `request` a run started with. */
export async function movedSince({ main, ...request }) {
  const now = identify(await gh(`${API}/pulls/${request.number}`));
  const moved = Object.keys(now).filter(
    (key) => JSON.stringify(now[key]) !== JSON.stringify(request[key]),
  );
  return (await githubMain()) === main ? moved : [...moved, 'main'];
}

/**
 * Reads the open pull request whose head is `commit` and throws unless the signed-in account wrote
 * all of it or approved this exact commit.
 */
export async function readPullRequest(commit, main, approvedCommit) {
  const open = (await pages(`${API}/pulls`))
    .flat()
    .filter(({ head }) => head.sha === commit && head.repo?.full_name === REPOSITORY);
  if (open.length !== 1)
    throw new Error(
      `expected one open pull request from a branch in this repository with ${commit} as its head, found ${open.length}; for a fork, push its reviewed commits to such a branch`,
    );
  const path = `${API}/pulls/${open[0].number}`;
  const pull = await gh(path);
  const [files, commits] = [await pages(`${path}/files`), await pages(`${path}/commits`)];
  const name = `#${pull.number}`;
  if (pull.state !== 'open' || pull.head.sha !== commit)
    throw new Error(`${name} changed while it was read`);
  if (pull.base.ref !== 'main') throw new Error(`${name} does not target main`);
  if (files.flat().length !== pull.changed_files || commits.flat().length !== pull.commits)
    throw new Error(`GitHub returned an incomplete list of files or commits for ${name}`);
  const { login: owner } = await gh('user');
  const authors = [pull.user, ...commits.flat().map(({ author }) => author)];
  const others = new Set(
    authors.map((user) => user?.login ?? 'an unknown account').filter((login) => login !== owner),
  );
  if (others.size > 0 && approvedCommit !== commit)
    throw new Error(
      `${name} includes work by ${[...others].join(', ')}; review it and pass --approve-commit ${commit}`,
    );
  const dependencies = await pages(`${API}/dependency-graph/compare/${main}...${commit}`);
  const { statuses } = await gh(`${API}/commits/${commit}/status?per_page=100`);
  return {
    request: { ...identify(pull), main },
    verified: statuses.some(
      ({ context, state }) => CONTEXTS.includes(context) && state === 'success',
    ),
    data: { pull, files, commits, dependencies },
  };
}

/** Lists added packages with an advisory of high severity or above, as the hosted review does. */
function vulnerablePackages(dependencies) {
  return dependencies
    .flat()
    .flatMap(({ change_type: type, scope, name, version, vulnerabilities }) =>
      type === 'added' && scope !== 'development'
        ? vulnerabilities
            .filter(({ severity }) => severity !== 'low' && severity !== 'moderate')
            .map((found) => `${name}@${version}: ${found.severity}, ${found.advisory_ghsa_id}`)
        : [],
    );
}

/**
 * Names the packages that `commit` adds and the comparison lacks. Right after a push it can be
 * incomplete. GitHub lists only one of several identical lockfiles, so an addition counts under any.
 */
function uncomparedPackages(root, commit, dependencies, log) {
  const changes = dependencies.flat();
  const compared = new Set(
    changes
      .filter(({ change_type: type, manifest }) => type === 'added' && LOCKFILE.test(manifest))
      .map(({ name, version }) => `${name}@${version}`),
  );
  const added = addedPackages(root, commit);
  const counts = `GitHub compared ${changes.length} packages; the lockfiles add ${added.length}`;
  writeSync(log, `${counts}\n`);
  const missing = added.filter((name) => !compared.has(name));
  if (missing.length === 0) return [];
  return [`GitHub did not compare added packages: ${missing.join(', ')}; verify again later`];
}

/**
 * The gates that stand in for the workflow steps that read the pull request, by the names in
 * PINNED_STEPS. The changeset check runs from this checkout; the commit provides the changesets.
 */
export function pullRequestGates({ root, commit, evidence, directory, data }) {
  for (const [name, value] of Object.entries(data))
    writeFileSync(join(evidence, `${name}.json`), JSON.stringify(value));
  return {
    'dependency-review': (log) => [
      ...uncomparedPackages(root, commit, data.dependencies, log),
      ...vulnerablePackages(data.dependencies),
    ],
    'changeset-bumps': (log) => {
      const tree = join(directory, 'changesets');
      mkdirSync(join(tree, '.changeset'), { recursive: true });
      for (const { filename, status } of data.files.flat())
        if (/^\.changeset\/[^/]+\.md$/u.test(filename) && status !== 'removed')
          writeFileSync(join(tree, filename), readFrom(root, commit)(filename));
      const inputs = ['--pr', join(evidence, 'pull.json'), '--files', join(evidence, 'files.json')];
      const args = [join(root, CHANGESET_CHECK), '--root', tree, ...inputs];
      const { status } = spawnSync(process.execPath, args, { stdio: ['ignore', log, log] });
      return status === 0 ? [] : [`the changeset check exited with ${status}`];
    },
  };
}

/** The public text of a status: fixed words, job names and a commit, never a reason or a path. */
export function statusText(state, { reviewed, gateFiles, windows, fewerTests }) {
  const text = [
    TEXT[state],
    ...(reviewed ? [`tool version ${reviewed.slice(0, 12)}`] : []),
    ...(gateFiles.length > 0 ? ['CI files changed'] : []),
    ...(windows.length > 0 ? ['Windows not checked'] : []),
    ...(fewerTests.length > 0 ? [`fewer tests: ${fewerTests.join(', ')}`] : []),
  ].join('; ');
  if (text.length > TEXT_LIMIT)
    throw new Error(`the status text is longer than ${TEXT_LIMIT} characters: ${text}`);
  return text;
}

/** Posts both statuses. When posting a success fails or is interrupted, posts failures instead. */
export async function postStatuses(commit, state, switches, interrupted) {
  const send = (context, value) => {
    const fields = { state: value, context, description: statusText(value, switches) };
    const options = Object.entries(fields).flatMap(([key, text]) => ['-f', `${key}=${text}`]);
    return gh(`${API}/statuses/${commit}`, '--method', 'POST', ...options);
  };
  try {
    for (const context of CONTEXTS) {
      await send(context, state);
      if (state === 'success' && interrupted()) throw new Error('interrupted while posting');
    }
  } catch (error) {
    if (state !== 'success') throw error;
    const left = [];
    for (const context of CONTEXTS) await send(context, 'failure').catch(() => left.push(context));
    const warning = left.length > 0 ? `; ${left.join(' and ')} may still show a success` : '';
    throw new Error(`could not post the success: ${error.message}${warning}`, { cause: error });
  }
}
