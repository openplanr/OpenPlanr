// Decides from GitHub's answers whether a commit on main has the content that was verified.
import { releaseTag } from './targets.mjs';

// verify-pr-github.mjs exports the same names but needs installed packages; this runs before any install.
export const CONTEXTS = Object.freeze(['verify/ci', 'verify/browser']);
/** The only account whose statuses count. It is matched by id, because a login can change hands. */
export const VERIFIER = Object.freeze({ login: 'AsemDevs', id: 49765634, type: 'User' });

export const FULL_SHA = /^[0-9a-f]{40}$/u;

const REVIEW =
  'Review this commit before you merge a verified pull request on top of it: that merge publishes its content too.';

/** Says that a commit must not be published, as opposed to GitHub not answering. */
export class RefusedCommit extends Error {
  constructor(reason, advice = REVIEW) {
    super(reason);
    this.advice = advice;
  }
}

const refuse = (reason, advice) => {
  throw new RefusedCommit(reason, advice);
};

/** Renders text from GitHub as inline code on one line, without the `##[` of a runner command. */
const quote = (text) =>
  `\`${String(text)
    .replace(/[\s\p{C}`]+/gu, ' ')
    .replaceAll('##[', '## [')
    .trim()}\``;

const byVerifier = ({ creator }) => creator?.id === VERIFIER.id && creator.type === VERIFIER.type;
const nameOf = ({ creator }) => creator?.login ?? 'an unknown account';

/** Returns the one pull request whose merge into main created `commit`. */
async function mergedPull({ repo, commit, read }) {
  const pulls = (await read(`commits/${commit}/pulls?per_page=100`)).filter(
    ({ merged_at: merged, base }) => merged && base.ref === 'main' && base.repo.full_name === repo,
  );
  const unnamed = pulls.filter(({ merge_commit_sha: merge }) => !merge);
  if (unnamed.length > 0)
    refuse(
      `GitHub's answer for #${unnamed[0].number} has no merge_commit_sha, so it does not show which commit the merge created`,
    );
  const found = pulls.filter(({ merge_commit_sha: merge }) => merge === commit);
  if (found.length === 0)
    refuse(
      'no pull request was merged into main as this commit',
      `If it was merged moments ago, rerun this job. ${REVIEW}`,
    );
  if (found.length > 1)
    refuse(`expected one pull request merged into main as this commit, found ${found.length}`);
  return found[0];
}

/** Returns the status with the highest id of each context. */
async function newestStatuses(head, read) {
  const statuses = await read(`commits/${head}/statuses?per_page=100`);
  if (!statuses.every(({ id }) => Number.isSafeInteger(id)))
    throw new Error(`a status of ${head} has no numeric id, so the newest one is unknown`);
  const latest = statuses.toSorted((a, b) => b.id - a.id);
  return CONTEXTS.map((name) => [name, latest.find(({ context }) => context === name)]);
}

function statusProblem(name, status, mergedAt) {
  if (!status) return `has no ${name} status among its newest 100`;
  const { state, created_at: created } = status;
  if (!byVerifier(status))
    return `has a ${name} status by ${quote(nameOf(status))}, and only ${VERIFIER.login} counts`;
  if (state !== 'success') return `has the ${name} status ${quote(state)}, not success`;
  if (!(Date.parse(created) <= Date.parse(mergedAt)))
    return `got its ${name} status at ${quote(created)}, after the merge at ${quote(mergedAt)}`;
  return undefined;
}

/**
 * Judges the content of a commit on main: returns its pull request, the newest statuses and, when
 * they do not verify the content, the problem.
 */
async function judgeContent({ repo, commit, read }) {
  const { number, head, merged_at: mergedAt } = await mergedPull({ repo, commit, read });
  const statuses = await newestStatuses(head.sha, read);
  const found = { number, head: head.sha, mergedAt, statuses };
  if (head.repo?.full_name !== repo) {
    const origin = head.repo ? quote(head.repo.full_name) : 'a deleted repository';
    return { ...found, problem: `#${number} comes from ${origin}, not ${repo}` };
  }
  const treeOf = async (sha) => (await read(`git/commits/${sha}`)).tree?.sha;
  const [tree, verified] = [await treeOf(commit), await treeOf(head.sha)];
  if (!FULL_SHA.test(tree) || !FULL_SHA.test(verified))
    return {
      ...found,
      problem: `GitHub's answer does not show the trees of this commit and of the head ${quote(head.sha)} of #${number}`,
    };
  if (tree !== verified)
    return {
      ...found,
      problem: `its tree ${tree} differs from ${verified}, the tree of the head ${quote(head.sha)} of #${number}`,
    };
  const problems = statuses
    .map(([name, status]) => statusProblem(name, status, mergedAt))
    .filter(Boolean);
  if (problems.length > 0)
    return {
      ...found,
      problem: `the head ${quote(head.sha)} of #${number} ${problems.join('; it ')}`,
    };
  return { ...found, tree };
}

/**
 * Returns the evidence for `commit`, or throws a RefusedCommit. `read(path)` resolves to the
 * repository's API answer for `path` and rejects when there is none.
 */
export async function requireVerifiedCommit({ repo, commit, read }) {
  const { status: place } = await read(`compare/main...${commit}?per_page=1`);
  if (place !== 'identical' && place !== 'behind')
    refuse(`it is not on main (compare status ${quote(place)})`, '');
  const { problem, ...evidence } = await judgeContent({ repo, commit, read });
  if (problem) refuse(problem);
  return evidence;
}

function describeStatuses(statuses) {
  const texts = statuses.map(([, status]) => {
    if (!status) return 'no status';
    const owner = byVerifier(status) ? '' : ` by ${nameOf(status)}`;
    return quote(`${status.state}${owner}: ${status.description}`);
  });
  if (new Set(texts).size === 1) return texts[0];
  return statuses.map(([name], index) => `${name} ${texts[index]}`).join(', ');
}

async function lastCliTag(read) {
  const prefix = `refs/tags/${releaseTag('openplanr', '')}`;
  const versions = (await read(`git/matching-refs/${prefix.slice('refs/'.length)}`))
    .map(({ ref }) => ref.slice(prefix.length))
    .filter((version) => /^\d+\.\d+\.\d+$/u.test(version))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (versions.length === 0) throw new Error('there is no openplanr tag');
  return releaseTag('openplanr', versions.at(-1));
}

async function commitsSince(tag, commit, read) {
  const commits = [];
  for (let page = 1; ; page += 1) {
    const answer = await read(`compare/${tag}...${commit}?per_page=100&page=${page}`);
    if (answer.status !== 'ahead')
      throw new Error(`the commit is not after ${tag} (compare status ${answer.status})`);
    commits.push(...answer.commits.map(({ sha }) => sha));
    if (commits.length === answer.total_commits) return commits;
    if (answer.commits.length === 0)
      throw new Error(`GitHub listed ${commits.length} of ${answer.total_commits} commits`);
  }
}

/**
 * Lists the verification notes of every commit since the last CLI tag, and why the rule would
 * refuse it, for the person who approves the release. `commit` must be on main. Nothing in the list
 * refuses the release; what cannot be read is named.
 */
export async function notesSinceLastTag({ repo, commit, read }) {
  let tag;
  let commits;
  try {
    tag = await lastCliTag(read);
    commits = await commitsSince(tag, commit, read);
  } catch (error) {
    return { since: tag, lines: [`The list could not be read: ${quote(error.message)}`] };
  }
  const lines = [];
  for (const sha of commits) {
    const short = quote(String(sha).slice(0, 8));
    try {
      const { number, statuses, problem } = await judgeContent({ repo, commit: sha, read });
      const refusal = problem ? `; not verified: ${problem}` : '';
      lines.push(
        `[#${number}](https://github.com/${repo}/pull/${number}) (${short}): ${describeStatuses(statuses)}${refusal}`,
      );
    } catch (error) {
      lines.push(
        error instanceof RefusedCommit
          ? `${short}: not verified: ${error.message}`
          : `${short}: could not be read: ${quote(error.message)}`,
      );
    }
  }
  return { since: tag, lines };
}

/** The job summary the person who approves the release reads. */
export function renderEvidence({ repo, commit, evidence, notes }) {
  const { number, head, tree, mergedAt, statuses } = evidence;
  return [
    '## Verified content',
    '',
    `- Commit \`${commit}\` on main, merged ${quote(mergedAt)} from [#${number}](https://github.com/${repo}/pull/${number})`,
    `- Verified head ${quote(head)} with the same tree \`${tree}\``,
    ...statuses.map(
      ([name, status]) =>
        `- ${name}: ${quote(status.description)}, posted by ${VERIFIER.login} at ${quote(status.created_at)}`,
    ),
    '',
    'The statuses do not cover the suites in `nightly.yml`; see `docs/RELEASING.md`.',
    '',
    `### Notes of the pull requests since ${notes.since ?? 'the last openplanr tag'}`,
    '',
    ...notes.lines.map((line) => `- ${line}`),
    '',
  ].join('\n');
}

/** Says why `commit` is not published: the rule refused it, or it could not be checked. */
export function renderFailure(commit, error) {
  if (error instanceof RefusedCommit)
    return `Refused to publish ${commit}: ${error.message}. ${error.advice}`.trim();
  return `Could not check ${commit}, so it is not published: ${quote(error)}. Rerun this job.`;
}
