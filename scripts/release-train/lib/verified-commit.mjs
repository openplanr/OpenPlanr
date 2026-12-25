// Decides from GitHub's answers whether a commit on main has the content that was verified.
import { releaseTag } from './targets.mjs';

// verify-pr-github.mjs exports the same names but needs installed packages; this runs before any install.
export const CONTEXTS = Object.freeze(['verify/ci', 'verify/browser']);
/** The only account whose statuses count. It is matched by id, because a login can change hands. */
export const VERIFIER = Object.freeze({ login: 'AsemDevs', id: 49765634, type: 'User' });

/** Says that a commit must not be published, as opposed to GitHub not answering. */
export class RefusedCommit extends Error {}

const refuse = (reason) => {
  throw new RefusedCommit(reason);
};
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
  if (found.length !== 1)
    refuse(
      `expected one pull request merged into main as this commit, found ${found.length}; if it was merged moments ago, rerun this job`,
    );
  return found[0];
}

/** Returns the newest status of each context; GitHub lists the latest first. */
async function newestStatuses(head, read) {
  const statuses = await read(`commits/${head}/statuses?per_page=100`);
  return CONTEXTS.map((name) => [name, statuses.find(({ context }) => context === name)]);
}

function statusProblem(name, status, mergedAt) {
  if (!status) return `has no ${name} status among its newest 100`;
  const { state, created_at: created } = status;
  if (!byVerifier(status))
    return `has a ${name} status by ${nameOf(status)}, and only ${VERIFIER.login} counts`;
  if (state !== 'success') return `has the ${name} status ${state}, not success`;
  if (!(Date.parse(created) <= Date.parse(mergedAt)))
    return `got its ${name} status at ${created}, after the merge at ${mergedAt}`;
  return undefined;
}

/**
 * Returns the evidence for `commit`, or throws a RefusedCommit. `read(path)` resolves to the
 * repository's API answer for `path` and rejects when there is none.
 */
export async function requireVerifiedCommit({ repo, commit, read }) {
  const { status: place } = await read(`compare/main...${commit}?per_page=1`);
  if (place !== 'identical' && place !== 'behind')
    refuse(`it is not on main (compare status ${place})`);
  const pull = await mergedPull({ repo, commit, read });
  const { number, head, merged_at: mergedAt } = pull;
  if (head.repo?.full_name !== repo)
    refuse(`#${number} comes from ${head.repo?.full_name ?? 'a deleted repository'}, not ${repo}`);
  const treeOf = async (sha) => (await read(`git/commits/${sha}`)).tree.sha;
  const [tree, verified] = [await treeOf(commit), await treeOf(head.sha)];
  if (tree !== verified)
    refuse(
      `its tree ${tree} differs from ${verified}, the tree of the head ${head.sha} of #${number}`,
    );
  const statuses = await newestStatuses(head.sha, read);
  const problems = statuses
    .map(([name, status]) => statusProblem(name, status, mergedAt))
    .filter(Boolean);
  if (problems.length > 0) refuse(`the head ${head.sha} of #${number} ${problems.join('; it ')}`);
  return { number, head: head.sha, tree, mergedAt, statuses };
}

/** Renders text from GitHub as inline code on one line. */
const quote = (text) =>
  `\`${String(text)
    .replace(/[\s\p{C}`]+/gu, ' ')
    .trim()}\``;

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
 * Lists the verification notes of every pull request merged since the last CLI tag, for the person
 * who approves the release. What cannot be read is named in the list and refuses nothing.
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
    const short = sha.slice(0, 8);
    try {
      const { number, head } = await mergedPull({ repo, commit: sha, read });
      const statuses = describeStatuses(await newestStatuses(head.sha, read));
      lines.push(`[#${number}](https://github.com/${repo}/pull/${number}) (${short}): ${statuses}`);
    } catch (error) {
      lines.push(`${short}: the notes could not be read: ${quote(error.message)}`);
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
    `- Commit \`${commit}\` on main, merged ${mergedAt} from [#${number}](https://github.com/${repo}/pull/${number})`,
    `- Verified head \`${head}\` with the same tree \`${tree}\``,
    ...statuses.map(
      ([name, status]) =>
        `- ${name}: ${quote(status.description)}, posted by ${VERIFIER.login} at ${status.created_at}`,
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

export function renderRefusal(commit, reason) {
  return `Refused to publish ${commit}: ${reason}. Review this commit before you merge a verified pull request on top of it: that merge publishes its content too.`;
}
