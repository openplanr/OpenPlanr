import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { CONTEXTS as POSTED_CONTEXTS } from '../../scripts/ci/verify-pr-github.mjs';
import {
  CONTEXTS,
  notesSinceLastTag,
  RefusedCommit,
  renderEvidence,
  renderFailure,
  requireVerifiedCommit,
} from '../../scripts/release-train/lib/verified-commit.mjs';
import { createTempDir, removeTempDirs } from '../support/temp-dir.mjs';

after(removeTempDirs);

const repo = 'openplanr/OpenPlanr';
const COMMIT = '7eebf95ecc0bd8259529493e7b0cf3a764c2f333';
const HEAD = '16eb42496f4e3889cf85905338cf349db2b494a0';
const QUEUED = 'ccfa6ef24747e84ea11739a09851f17253cb9366';
const PLACE = `compare/main...${COMMIT}?per_page=1`;
const PULLS = `commits/${COMMIT}/pulls?per_page=100`;
const STATUSES = `commits/${HEAD}/statuses?per_page=100`;
const TAGS = 'git/matching-refs/tags/openplanr@';
const SINCE = `compare/openplanr@3.8.0...${COMMIT}?per_page=100`;

// Answers GitHub gave for a merged dependency update, trimmed to the fields around the ones used.
const recorded = readFileSync(
  resolve(import.meta.dirname, 'fixtures/verified-commit/github-712.json'),
  'utf8',
);

/** The recorded answers after `change`, and a reader that rejects any other path. */
function github(change = () => {}) {
  const answers = JSON.parse(recorded);
  change(answers);
  return {
    answers,
    read: async (path) => {
      if (!Object.hasOwn(answers, path)) throw new Error(`no answer for ${path}`);
      return answers[path];
    },
  };
}
const judge = (change) => requireVerifiedCommit({ repo, commit: COMMIT, ...github(change) });
const notes = (change) => notesSinceLastTag({ repo, commit: COMMIT, ...github(change) });

/** Adds a status newer than every recorded one. */
const post = (answers, status) =>
  answers[STATUSES].unshift({ ...answers[STATUSES][0], id: 99_999_999_999, ...status });
const newest = (answers, name) => answers[STATUSES].find(({ context }) => context === name);

test('accepts a merged bot pull request whose content the maintainer verified', async () => {
  const evidence = await judge();
  assert.equal(evidence.number, 712);
  assert.equal(evidence.head, HEAD);
  assert.deepEqual(
    evidence.statuses.map(([name, { state, id }]) => [name, state, id]),
    [
      ['verify/ci', 'success', 62557421339],
      ['verify/browser', 'success', 62557421727],
    ],
  );
});

test('accepts a verified commit that is the tip of main', async () => {
  const evidence = await judge((answers) => {
    assert.equal(answers[PLACE].status, 'behind');
    answers[PLACE] = { status: 'identical', ahead_by: 0, behind_by: 0 };
  });
  assert.equal(evidence.number, 712);
});

test('checks the status names that verify:pr posts', () => {
  assert.deepEqual(CONTEXTS, POSTED_CONTEXTS);
});

const REVIEW = /Review this commit before you merge a verified pull request on top of it/u;
const pull = (fields) => (answers) => Object.assign(answers[PULLS][0], fields);
const NO_PULL = /^no pull request was merged into main as this commit$/u;
const withoutTree =
  (...shas) =>
  (answers) => {
    for (const sha of shas) delete answers[`git/commits/${sha}`].tree.sha;
  };
const REFUSALS = {
  'a commit main has diverged from': {
    change: (answers) => {
      answers[PLACE].status = 'diverged';
    },
    reason: /not on main \(compare status `diverged`\)/u,
  },
  'a commit ahead of main': {
    change: (answers) => {
      answers[PLACE].status = 'ahead';
    },
    reason: /not on main \(compare status `ahead`\)/u,
  },
  'a direct push without a pull request': {
    change: (answers) => {
      answers[PULLS] = [];
    },
    reason: NO_PULL,
  },
  'a commit that only belongs to a pull request': {
    change: pull({ merge_commit_sha: 'a'.repeat(40) }),
    reason: NO_PULL,
  },
  'an open pull request': { change: pull({ merged_at: null }), reason: NO_PULL },
  'a merge into another branch': {
    change: pull({ base: { ref: 'next', repo: { full_name: repo } } }),
    reason: NO_PULL,
  },
  'a merge into another repository': {
    change: pull({ base: { ref: 'main', repo: { full_name: 'someone/OpenPlanr' } } }),
    reason: NO_PULL,
  },
  'a commit two pull requests claim': {
    change: (answers) => answers[PULLS].push({ ...answers[PULLS][0], number: 800 }),
    reason: /found 2/u,
  },
  'an answer without merge_commit_sha': {
    change: (answers) => {
      delete answers[PULLS][0].merge_commit_sha;
    },
    reason: /#712 has no merge_commit_sha/u,
  },
  'a pull request from a fork': {
    change: (answers) => {
      answers[PULLS][0].head.repo.full_name = 'someone/OpenPlanr';
    },
    reason: /#712 comes from `someone\/OpenPlanr`/u,
  },
  'a pull request whose repository is gone': {
    change: (answers) => {
      answers[PULLS][0].head.repo = null;
    },
    reason: /#712 comes from a deleted repository/u,
  },
  'content that differs from the verified head': {
    change: (answers) => {
      answers[`git/commits/${COMMIT}`].tree.sha = 'b'.repeat(40);
    },
    reason: /its tree b{40} differs from 6989227d/u,
  },
  'two commits without a tree SHA': {
    change: withoutTree(COMMIT, HEAD),
    reason: /does not show the trees of this commit and of the head `16eb4249.*` of #712/u,
  },
  'a commit without a tree SHA': {
    change: withoutTree(COMMIT),
    reason: /does not show the trees/u,
  },
  'a verified head without a tree SHA': {
    change: withoutTree(HEAD),
    reason: /does not show the trees/u,
  },
  'two equal trees that are not full SHAs': {
    change: (answers) => {
      for (const sha of [COMMIT, HEAD]) answers[`git/commits/${sha}`].tree.sha = '6989227d';
    },
    reason: /does not show the trees/u,
  },
  'a head without statuses': {
    change: (answers) => {
      answers[STATUSES] = [];
    },
    reason: /no verify\/ci status .*; it has no verify\/browser status/u,
  },
  'one missing status': {
    change: (answers) => {
      answers[STATUSES] = answers[STATUSES].filter(({ context }) => context !== 'verify/browser');
    },
    reason: /#712 has no verify\/browser status/u,
  },
  ...Object.fromEntries(
    ['pending', 'failure', 'error'].map((state) => [
      `a success that ${state} replaced`,
      {
        change: (answers) => post(answers, { context: 'verify/ci', state }),
        reason: new RegExp(`verify/ci status \`${state}\`, not success`, 'u'),
      },
    ]),
  ),
  'a newer failure that GitHub lists last': {
    change: (answers) =>
      answers[STATUSES].push({
        ...newest(answers, 'verify/ci'),
        id: 99_999_999_999,
        state: 'failure',
      }),
    reason: /verify\/ci status `failure`, not success/u,
  },
  'a success posted after the merge': {
    change: (answers) =>
      post(answers, { context: 'verify/ci', created_at: '2026-12-25T18:54:44Z' }),
    reason:
      /verify\/ci status at `2026-12-25T18:54:44Z`, after the merge at `2026-12-25T18:54:43Z`/u,
  },
  'a status without a readable time': {
    change: (answers) => {
      newest(answers, 'verify/ci').created_at = null;
    },
    reason: /verify\/ci status at `null`, after the merge/u,
  },
  'a newer success from another account': {
    change: (answers) =>
      post(answers, { context: 'verify/ci', creator: { login: 'someone', id: 1, type: 'User' } }),
    reason: /verify\/ci status by `someone`, and only AsemDevs counts/u,
  },
  'an account that took the login': {
    change: (answers) => {
      newest(answers, 'verify/ci').creator = { login: 'AsemDevs', id: 1, type: 'User' };
    },
    reason: /verify\/ci status by `AsemDevs`/u,
  },
  'a success from a workflow': {
    change: (answers) =>
      post(answers, {
        context: 'verify/browser',
        creator: { login: 'github-actions[bot]', id: 41898282, type: 'Bot' },
      }),
    reason: /verify\/browser status by `github-actions\[bot\]`/u,
  },
  'a creator that is not a user': {
    change: (answers) => {
      newest(answers, 'verify/ci').creator.type = 'Bot';
    },
    reason: /verify\/ci status by `AsemDevs`/u,
  },
  'a success from a deleted account': {
    change: (answers) => {
      newest(answers, 'verify/ci').creator = null;
    },
    reason: /verify\/ci status by `an unknown account`/u,
  },
};

describe('refuses', () => {
  for (const [name, { change, reason }] of Object.entries(REFUSALS))
    test(name, async () => {
      await assert.rejects(judge(change), (error) => {
        assert.ok(error instanceof RefusedCommit, error.stack);
        assert.match(error.message, reason);
        return true;
      });
    });
});

test('an answer GitHub does not give is an error, not a refusal', async () => {
  const paths = [PLACE, PULLS, `git/commits/${COMMIT}`, `git/commits/${HEAD}`, STATUSES];
  for (const path of paths)
    await assert.rejects(
      judge((answers) => delete answers[path]),
      (error) => !(error instanceof RefusedCommit) && error.message === `no answer for ${path}`,
    );
});

const withoutId = (answers) => delete answers[STATUSES].at(-1).id;
test('a status without an id is an error, because the newest one is unknown', async () => {
  for (const id of [undefined, null, '62557421339'])
    await assert.rejects(
      judge((answers) => Object.assign(answers[STATUSES].at(-1), { id })),
      (error) => !(error instanceof RefusedCommit) && /has no numeric id/u.test(error.message),
    );
});

test('advises to review a refused commit only when it is on main', async () => {
  const adviceFor = async (change) => {
    const error = await judge(change).catch((reason) => reason);
    return renderFailure(COMMIT, error);
  };
  assert.match(await adviceFor(REFUSALS['a pull request from a fork'].change), REVIEW);
  assert.match(
    await adviceFor(REFUSALS['a direct push without a pull request'].change),
    /as this commit\. If it was merged moments ago, rerun this job\. Review this commit/u,
  );
  assert.match(
    await adviceFor(REFUSALS['a commit ahead of main'].change),
    /^Refused to publish .* \(compare status `ahead`\)\.$/u,
  );
  assert.doesNotMatch(await adviceFor((answers) => delete answers[STATUSES]), REVIEW);
});

test('lists the notes of every pull request since the last CLI tag', async () => {
  const { since, lines } = await notes((answers) => {
    newest(answers, 'verify/ci').description = 'All checks passed; Windows not checked';
    answers[TAGS].push({ ref: 'refs/tags/openplanr@3.10.0-next.1' });
  });
  assert.equal(since, 'openplanr@3.8.0');
  assert.deepEqual(lines, [
    `[#692](https://github.com/${repo}/pull/692) (\`ccfa6ef2\`): no status; not verified: the head \`df5f13b2ebe588beb80168ab48164b3d7af45609\` of #692 has no verify/ci status among its newest 100; it has no verify/browser status among its newest 100`,
    `[#712](https://github.com/${repo}/pull/712) (\`7eebf95e\`): verify/ci \`success: All checks passed; Windows not checked\`, verify/browser \`success: All checks passed\``,
  ]);
});

test('says beside the notes why the rule refuses a listed commit, and still lists the others', async () => {
  const cases = [
    [pull({ merged_at: '2026-12-25T18:54:07Z' }), /passed`; not verified: .* after the merge at/u],
    [REFUSALS['a pull request from a fork'].change, /passed`; not verified: #712 comes from/u],
    [
      REFUSALS['content that differs from the verified head'].change,
      /not verified: its tree b{40}/u,
    ],
    [withoutTree(COMMIT, HEAD), /not verified: .* does not show the trees/u],
    [
      REFUSALS['a direct push without a pull request'].change,
      /^`7eebf95e`: not verified: no pull request was merged into main as this commit$/u,
    ],
  ];
  for (const [change, reason] of cases) {
    const { lines } = await notes(change);
    assert.equal(lines.length, 2);
    assert.match(lines[1], reason);
  }
});

test('compares tag versions as numbers and reads every page of commits', async () => {
  const { since, lines } = await notes((answers) => {
    answers[TAGS].push({ ref: 'refs/tags/openplanr@3.10.0' });
    const [first, second] = answers[`${SINCE}&page=1`].commits;
    const path = `compare/openplanr@3.10.0...${COMMIT}?per_page=100`;
    answers[`${path}&page=1`] = { status: 'ahead', total_commits: 2, commits: [first] };
    answers[`${path}&page=2`] = { status: 'ahead', total_commits: 2, commits: [second] };
  });
  assert.equal(since, 'openplanr@3.10.0');
  assert.equal(lines.length, 2);
});

test('names the notes it cannot read and quotes text from GitHub on one line', async () => {
  const { lines } = await notes((answers) => {
    delete answers[`commits/${QUEUED}/pulls?per_page=100`];
    for (const status of answers[STATUSES])
      Object.assign(status, {
        description: 'x`\n::error::y',
        creator: { login: 'someone', id: 1, type: 'User' },
      });
  });
  assert.match(lines[0], /^`ccfa6ef2`: could not be read: `no answer for /u);
  assert.match(lines[1], /: `success by someone: x ::error::y`; not verified: /u);
});

/** Calls `visit` with every object in `value` and the key of each string it holds. */
function eachText(value, visit) {
  for (const [key, entry] of Object.entries(value ?? {}))
    if (typeof entry === 'string') visit(value, key);
    else if (typeof entry === 'object') eachText(entry, visit);
}

test('no text from GitHub reaches the output with a runner command', async () => {
  let texts = 0;
  eachText(github().answers, () => {
    texts += 1;
  });
  assert.ok(texts > 0);
  for (let target = 0; target < texts; target += 1) {
    let index = 0;
    const change = (answers) =>
      eachText(answers, (owner, key) => {
        if (index === target) owner[key] = '##[error]x';
        index += 1;
      });
    const options = { repo, commit: COMMIT, ...github(change) };
    const output = await requireVerifiedCommit(options).then(
      async (evidence) =>
        renderEvidence({ ...options, evidence, notes: await notesSinceLastTag(options) }),
      (error) => renderFailure(COMMIT, error),
    );
    const { lines } = await notesSinceLastTag(options);
    assert.doesNotMatch([output, ...lines].join('\n'), /##\[/u, `text ${target}`);
  }
});

test('the approval summary quotes every text of the evidence', async () => {
  const text = '##[error]x';
  const evidence = await judge();
  const statuses = evidence.statuses.map(([name, status]) => [
    name,
    { ...status, description: text, created_at: text },
  ]);
  const output = renderEvidence({
    repo,
    commit: COMMIT,
    evidence: { ...evidence, head: text, mergedAt: text, statuses },
    notes: await notes((answers) => {
      answers[`${SINCE}&page=1`].commits = [{ sha: text }, {}];
    }),
  });
  assert.equal(output.split('## [error').length - 1, 8);
  assert.doesNotMatch(output, /##\[/u);
  assert.match(output, /- `undefine`: could not be read: /u);
});

test('says why when the list of pull requests cannot be read', async () => {
  const cases = [
    [(answers) => delete answers[TAGS], /`no answer for git\/matching-refs/u],
    [(answers) => (answers[TAGS] = []), /`there is no openplanr tag`/u],
    [(answers) => (answers[`${SINCE}&page=1`].status = 'behind'), /not after openplanr@3\.8\.0/u],
    [
      (answers) =>
        (answers[`${SINCE}&page=1`] = { status: 'ahead', total_commits: 2, commits: [] }),
      /GitHub listed 0 of 2 commits/u,
    ],
  ];
  for (const [change, reason] of cases) {
    const { lines } = await notes(change);
    assert.equal(lines.length, 1);
    assert.match(lines[0], reason);
  }
});

test('the approval summary shows the evidence and what it does not cover', async () => {
  const evidence = await judge();
  const text = renderEvidence({ repo, commit: COMMIT, evidence, notes: await notes() });
  for (const expected of [COMMIT, HEAD, 'pull/712', 'AsemDevs', 'All checks passed'])
    assert.ok(text.includes(expected), expected);
  assert.match(text, /do not cover the suites in `nightly\.yml`/u);
  assert.match(text, /since openplanr@3\.8\.0/u);
});

/**
 * Runs the command with a `gh` that answers only the calls the rule may make and never finishes a
 * call whose answer is 'hang'. `nodeOptions` go to the process that runs the command.
 */
function run(change, { commit = COMMIT, nodeOptions = [] } = {}) {
  const root = createTempDir('verified-commit-');
  const gh = join(root, 'gh');
  writeFileSync(join(root, 'answers.json'), JSON.stringify(github(change).answers));
  writeFileSync(
    gh,
    `#!${process.execPath}
const answers = require('./answers.json');
const [api, option, header, path, ...rest] = process.argv.slice(2);
const answer = answers[path?.replace('repos/${repo}/', '')];
if (api !== 'api' || option !== '-H' || header !== 'X-GitHub-Api-Version: 2022-11-28' || rest.length || !answer) {
  console.error('gh: unexpected call ' + process.argv.slice(2).join(' '));
  process.exit(1);
}
if (answer === 'hang') setTimeout(() => process.exit(1), 10_000);
else console.log(JSON.stringify(answer));
`,
  );
  chmodSync(gh, 0o755);
  const summary = join(root, 'summary.md');
  writeFileSync(summary, '');
  const script = resolve(import.meta.dirname, '../../scripts/release-train/verified-commit.mjs');
  const result = spawnSync(
    process.execPath,
    [...nodeOptions, script, '--repo', repo, '--commit', commit],
    {
      encoding: 'utf8',
      env: { PATH: root, GITHUB_STEP_SUMMARY: summary },
    },
  );
  return { ...result, summary: readFileSync(summary, 'utf8') };
}

test('the command pins the API version, and writes the evidence to the job summary', () => {
  const { status, summary, stderr } = run();
  assert.equal(status, 0, stderr);
  assert.match(summary, /^## Verified content\n/u);
  assert.doesNotMatch(summary, /could not be read/u);
});

test('the command fails on a refusal and says to review the commit first', () => {
  const { status, summary, stdout } = run((answers) =>
    post(answers, { context: 'verify/ci', state: 'failure' }),
  );
  assert.equal(status, 1);
  assert.equal(stdout, summary);
  assert.match(
    summary,
    /^Refused to publish 7eebf95e.*: the head .* of #712 has the verify\/ci status `failure`.*Review this commit before you merge a verified pull request on top of it/u,
  );
});

test('the command fails and writes the reason to the job summary when a read fails', () => {
  const cases = [
    [(answers) => delete answers[STATUSES], /gh: unexpected call api .*\/statuses/u],
    [(answers) => (answers[PULLS] = {}), /TypeError: .*filter is not a function/u],
    [withoutId, /has no numeric id/u],
  ];
  for (const [change, reason] of cases) {
    const { status, summary, stdout } = run(change);
    assert.equal(status, 1);
    assert.equal(stdout, summary);
    assert.match(summary, /^Could not check 7eebf95e.*, so it is not published: `.*`\. Rerun/u);
    assert.match(summary, reason);
  }
});

test('the command ends a read after 60 seconds and names the limit', () => {
  const preload = join(createTempDir('verified-commit-'), 'short-limit.cjs');
  // Shortens every time limit 300 times, and keeps a missing one missing.
  writeFileSync(
    preload,
    `const childProcess = require('node:child_process');
const { syncBuiltinESMExports } = require('node:module');
const { promisify } = require('node:util');
const run = promisify(childProcess.execFile);
const execFile = () => { throw new Error('only the promise form is supported'); };
execFile[promisify.custom] = (file, args, { timeout, ...options }) =>
  run(file, args, timeout === undefined ? options : { ...options, timeout: timeout / 300 });
childProcess.execFile = execFile;
syncBuiltinESMExports();
`,
  );
  const { status, summary } = run((answers) => (answers[PLACE] = 'hang'), {
    nodeOptions: ['--require', preload],
  });
  assert.equal(status, 1);
  assert.match(summary, /gh api compare\/main\.\.\..* passed the time limit of 60 s`/u);
});

test('the command takes only a full commit SHA', () => {
  const { status, stderr } = run(undefined, { commit: '7eebf95e' });
  assert.equal(status, 1);
  assert.match(stderr, /Usage: verified-commit\.mjs/u);
});
