import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { dump, load } from 'js-yaml';
import { statusText } from '../../scripts/ci/verify-pr-github.mjs';
import { RUNNERS } from '../../scripts/ci/verify-pr-policy.mjs';
import { lockfile, withFixture } from './verify-pr/fixture.mjs';

const both = (state) => [`verify/ci ${state}`, `verify/browser ${state}`];
const SUCCESS = both('success');
const FAILURE = both('failure');

/** A commit on main that every gate passes, with main's own green run recorded. */
function green(fixture, files = { 'other.txt': 'other\n' }, pull = {}) {
  fixture.recordMain();
  return fixture.openPull(fixture.commit(files), pull);
}

const someone = { login: 'someone', type: 'User' };
const edited = (path) => (fixture) =>
  green(fixture, { [path]: `${readFileSync(join(fixture.repository, path), 'utf8')}\n` });

const TOOL_FILES = readdirSync(new URL('../../scripts/ci/', import.meta.url))
  .filter((name) => name.startsWith('verify-pr'))
  .map((name) => `scripts/ci/${name}`);

const REFUSALS = [
  { name: 'on battery', env: { FAKE_POWER: 'Battery Power' }, reason: /not on AC power/u },
  {
    name: 'a commit that is not the head of an open pull request',
    commit: (fixture) => fixture.commit({ 'other.txt': 'other\n' }),
    reason: /expected one open pull request .* as its head, found 0/u,
  },
  {
    name: 'a commit behind the head of its pull request',
    commit: (fixture) => {
      const older = fixture.commit({ 'other.txt': 'older\n' });
      green(fixture);
      return older;
    },
    reason: /expected one open pull request .* as its head, found 0/u,
  },
  {
    name: 'a fork',
    commit: (fixture) => {
      const commit = fixture.commit({ 'other.txt': 'other\n' });
      const head = { sha: commit, repo: { full_name: 'someone/OpenPlanr' } };
      return fixture.openPull(commit, { head });
    },
    reason: /from a branch in this repository .*, found 0; for a fork, push its reviewed/u,
  },
  {
    name: 'a pull request into another branch',
    commit: (fixture) => green(fixture, undefined, { base: { ref: 'next' } }),
    reason: /#7 does not target main/u,
  },
  {
    name: 'a file list that GitHub cut short',
    commit: (fixture) => green(fixture, undefined, { changed_files: 3001 }),
    reason: /incomplete list of files or commits for #7/u,
  },
  {
    name: 'a pull request by a bot',
    commit: (fixture) =>
      green(fixture, undefined, { user: { login: 'dependabot[bot]', type: 'Bot' } }),
    reason: /#7 includes work by dependabot\[bot\]/u,
  },
  {
    name: "someone else's commit in the owner's pull request",
    commit: (fixture) => {
      const commit = green(fixture);
      fixture.github({ commits: [{ sha: commit, author: someone }] });
      return commit;
    },
    reason: /#7 includes work by someone; review it and pass --approve-commit/u,
  },
  {
    name: 'a commit without a GitHub account, approved for another commit',
    commit: (fixture) => {
      const commit = green(fixture);
      fixture.github({ commits: [{ sha: commit, author: null }] });
      return commit;
    },
    args: ({ base }) => [`--approve-commit=${base}`],
    reason: /#7 includes work by an unknown account/u,
  },
  {
    name: 'a checkout whose origin/main is not the main on GitHub',
    commit: (fixture) => {
      const commit = green(fixture);
      fixture.github({ main: commit });
      return commit;
    },
    reason: /origin\/main is [0-9a-f]{40} in this checkout and [0-9a-f]{40} on GitHub/u,
  },
  {
    name: 'a commit without the current main',
    commit: (fixture) => {
      const commit = green(fixture);
      const main = fixture.commit({ 'newer.txt': 'newer\n' });
      fixture.git('update-ref', 'refs/remotes/origin/main', main);
      fixture.git('checkout', '--quiet', '--detach', main);
      fixture.github({ main });
      return commit;
    },
    reason: /does not contain origin\/main/u,
  },
  {
    name: 'a changed workflow',
    commit: edited('.github/workflows/ci.yml'),
    reason: /changes \.github\/workflows\/ci\.yml; review it and pass --gate-files-changed/u,
  },
  {
    name: 'a changed changeset rule',
    commit: edited('scripts/release-train/lib/changeset-bump.mjs'),
    reason: /changes scripts\/release-train\/lib\/changeset-bump\.mjs; review it/u,
  },
  ...TOOL_FILES.map((path) => ({
    name: `a changed ${path}`,
    commit: (fixture) => green(fixture, { [path]: 'edited\n' }),
    reason: new RegExp(`changes ${path}; review it and pass --gate-files-changed`, 'u'),
  })),
  {
    name: 'a changed verify:pr script entry',
    commit: (fixture) => {
      const manifest = JSON.parse(readFileSync(join(fixture.repository, 'package.json'), 'utf8'));
      manifest.scripts['verify:pr'] = 'true';
      return green(fixture, { 'package.json': JSON.stringify(manifest) });
    },
    reason: /changes package\.json script verify:pr; review it and pass --gate-files-changed/u,
  },
  {
    name: 'a change only Windows can check',
    commit: (fixture) => green(fixture, { 'packages/cli/install.ps1': 'exit 0\n' }),
    reason: /changes packages\/cli\/install\.ps1; review it and pass --windows-unchecked/u,
  },
  {
    name: 'a tool that is neither main nor the commit',
    commit: green,
    args: ({ base }) => [`--reviewed-tool=${base}`],
    reason: /--reviewed-tool must name the commit under test/u,
  },
  {
    name: 'more options than a status can name',
    commit: green,
    args: () => Object.keys(RUNNERS).map((job) => `--accept-fewer-tests=${job}`),
    reason: /the status text is longer than 140 characters/u,
  },
];

describe('verify:pr posting', { concurrency: 2 }, () => {
  it('guards every file of the tool', () => assert.equal(TOOL_FILES.length, 7));

  it('posts exactly two successes on the exact commit, and compares it before the merge', () =>
    withFixture('post', async (fixture) => {
      const commit = green(fixture);
      const { exit, output, summary } = await fixture.verify(commit);
      assert.equal(exit, 0, output);
      assert.deepEqual(fixture.posts(), SUCCESS);
      for (const { sha, description } of fixture.github().statuses)
        assert.deepEqual([sha, description], [commit, 'All checks passed']);
      assert.deepEqual(summary.notCovered, []);
      assert.equal(summary.posted, 'success');
      const { number, title, labels, head, main } = summary.request;
      assert.deepEqual(
        [number, title, labels, head, main],
        [7, 'chore: change', [], commit, fixture.base],
      );
      const names = summary.gates.map(({ name }) => name);
      assert.ok(names.includes('dependency-review') && names.includes('changeset-bumps'));

      const compare = () => fixture.verify(commit, ['--before-merge']);
      const same = await compare();
      assert.equal(same.exit, 0, same.output);
      assert.match(same.output, new RegExp(`--match-head-commit ${commit}`, 'u'));
      const { pull } = fixture.github();
      for (const [name, change] of Object.entries({
        title: { pull: { ...pull, title: 'feat: other' } },
        labels: { pull: { ...pull, labels: [{ name: 'new' }] } },
        head: { pull: { ...pull, head: { ...pull.head, sha: fixture.base } } },
        main: { main: commit },
      })) {
        fixture.github({ pull, main: fixture.base, ...change });
        const { exit: refused, output: text } = await compare();
        assert.equal(refused, 1, text);
        assert.match(text, new RegExp(`verify:pr: ${name} changed since the verification`, 'u'));
      }
      assert.deepEqual(fixture.posts(), SUCCESS);

      fixture.github({ pull, main: fixture.base });
      assert.equal((await fixture.dryRun(commit)).exit, 0);
      const later = await compare();
      assert.equal(later.exit, 1, later.output);
      assert.match(later.output, /the latest run of this commit did not post a success/u);
    }));

  it('verifies a branch in this repository while a pull request from a fork has the same head', () =>
    withFixture('fork twin', async (fixture) => {
      const commit = green(fixture);
      const { pull } = fixture.github();
      const head = { sha: commit, repo: { full_name: 'someone/OpenPlanr' } };
      fixture.github({ others: [{ ...pull, number: 8, user: someone, head }] });
      const { exit, output, summary } = await fixture.verify(commit);
      assert.equal(exit, 0, output);
      assert.equal(summary.request.number, 7);
      assert.deepEqual(fixture.posts(), SUCCESS);
    }));

  it('never posts from a dry run, and refuses a merge after one', () =>
    withFixture('dry', async (fixture) => {
      const commit = green(fixture);
      assert.equal((await fixture.dryRun(commit)).exit, 0);
      const calls = readFileSync(join(fixture.directory, 'gh.jsonl'), 'utf8');
      assert.deepEqual(calls.trim().split('\n').map(JSON.parse), [
        ['repos/openplanr/OpenPlanr/git/ref/heads/main'],
      ]);
      const { exit, output } = await fixture.verify(commit, ['--before-merge']);
      assert.equal(exit, 1);
      assert.match(output, /did not post a success/u);
    }));

  for (const { name, commit = green, args = () => [], env, reason } of REFUSALS)
    it(`refuses ${name}`, () =>
      withFixture(name, async (fixture) => {
        const { exit, output } = await fixture.verify(commit(fixture), args(fixture), env);
        assert.equal(exit, 2, output);
        assert.match(output, reason);
        assert.deepEqual(fixture.posts(), []);
        assert.equal(existsSync(join(fixture.state, 'calls.jsonl')), false);
      }));

  it('names each option it needed in the status', () =>
    withFixture('switches', async (fixture) => {
      const commit = green(
        fixture,
        {
          'packages/cli/install.ps1': 'exit 0\n',
          '.github/workflows/ci.yml': `${readFileSync(join(fixture.repository, '.github/workflows/ci.yml'), 'utf8')}\n`,
        },
        { user: someone },
      );
      fixture.git('checkout', '--quiet', '--detach', commit);
      const { exit, output, summary } = await fixture.verify(commit, [
        `--approve-commit=${commit}`,
        '--gate-files-changed',
        '--windows-unchecked',
        `--reviewed-tool=${commit}`,
        '--accept-fewer-tests=static',
      ]);
      assert.equal(exit, 0, output);
      assert.deepEqual(fixture.posts(), SUCCESS);
      assert.equal(summary.switches.approvedCommit, commit);
      assert.equal(
        fixture.github().statuses[0].description,
        `All checks passed; tool version ${commit.slice(0, 12)}; CI files changed; Windows not checked; fewer tests: static`,
      );
    }));

  it('verifies a setup step change only with a tool that was updated for it', () =>
    withFixture('setup', async (fixture) => {
      const policy = 'scripts/ci/verify-pr-policy.mjs';
      const list = readFileSync(join(fixture.repository, policy), 'utf8');
      const [pinned] = /actions\/download-artifact@[0-9a-f]{40}/u.exec(list);
      const updated = `actions/download-artifact@${'a'.repeat(40)}`;
      const workflow = '.github/workflows/ci.yml';
      const before = readFileSync(join(fixture.repository, workflow), 'utf8');
      const changed = before.replaceAll(pinned, updated);
      assert.notEqual(changed, before);
      const refusal = new RegExp(`has uses "${updated}", expected "${pinned}"`, 'u');
      const alone = green(fixture, { [workflow]: changed });
      const byMain = await fixture.verify(alone, ['--gate-files-changed']);
      assert.equal(byMain.exit, 1);
      assert.match(byMain.output, refusal);
      const files = { [workflow]: changed, [policy]: list.replace(pinned, updated) };
      const together = green(fixture, files);
      const byOldList = await fixture.verify(together, ['--gate-files-changed']);
      assert.equal(byOldList.exit, 1);
      assert.match(byOldList.output, refusal);
      const own = async (commit) => {
        fixture.git('checkout', '--quiet', '--detach', commit);
        return fixture.verify(commit, [`--reviewed-tool=${commit}`, '--gate-files-changed']);
      };
      const { exit, output } = await own(together);
      assert.equal(exit, 0, output);
      assert.deepEqual(fixture.posts(), [...FAILURE, ...FAILURE, ...SUCCESS]);

      // main's own workflow, which this list would refuse, still names the gates that must stay.
      fixture.git('checkout', '--quiet', '--detach', fixture.base);
      const without = load(changed);
      without.jobs.static.steps = without.jobs.static.steps.filter(({ name }) => name !== 'Lint');
      const lost = await own(green(fixture, { ...files, [workflow]: dump(without) }));
      assert.equal(lost.exit, 1);
      assert.match(lost.output, /origin\/main has a gate this commit lacks: static: Lint/u);
    }));

  it('verifies a browser workflow change only with a tool that was updated for it', () =>
    withFixture('browser', async (fixture) => {
      const read = (path) => readFileSync(join(fixture.repository, path), 'utf8');
      const workflow = '.github/workflows/browser.yml';
      const policy = 'scripts/ci/verify-pr-policy.mjs';
      const changed = `${read(workflow)}# edited\n`;
      const alone = green(fixture, { [workflow]: changed });
      const own = (commit) => [`--reviewed-tool=${commit}`, '--gate-files-changed'];
      const byMain = await fixture.verify(alone, ['--gate-files-changed']);
      fixture.git('checkout', '--quiet', '--detach', alone);
      const byItself = await fixture.verify(alone, own(alone));
      for (const { exit, output } of [byMain, byItself]) {
        assert.equal(exit, 1);
        assert.match(output, /browser\.yml changed \(SHA-256 [0-9a-f]{64}\)/u);
      }
      const digest = /changed \(SHA-256 ([0-9a-f]{64})\)/u.exec(byMain.output)[1];
      fixture.git('checkout', '--quiet', '--detach', fixture.base);
      const together = green(fixture, {
        [workflow]: changed,
        [policy]: read(policy).replace(
          /(BROWSER_WORKFLOW_SHA256 =\s+')[0-9a-f]{64}/u,
          `$1${digest}`,
        ),
      });
      fixture.git('checkout', '--quiet', '--detach', together);
      const { exit, output } = await fixture.verify(together, own(together));
      assert.equal(exit, 0, output);
      assert.deepEqual(fixture.posts(), [...FAILURE, ...FAILURE, ...SUCCESS]);
    }));

  for (const { name, changes, reason } of [
    {
      name: 'a package with a severe advisory',
      changes: {
        dependencies: ['critical', 'low'].map((severity) => ({
          change_type: 'added',
          scope: 'runtime',
          name: severity,
          version: '1.0.0',
          vulnerabilities: [{ severity, advisory_ghsa_id: 'GHSA-1' }],
        })),
      },
      reason: /failed {3}dependency-review.*\n\s+critical@1\.0\.0: critical, GHSA-1\n(?!\s+low)/u,
    },
    {
      name: 'a changeset that does not match the title',
      title: 'feat: change',
      reason: /failed {3}changeset-bumps/u,
    },
  ])
    it(`fails ${name}`, () =>
      withFixture(name, async (fixture) => {
        const changeset = { '.changeset/a.md': '---\n"openplanr": patch\n---\n\nChange.\n' };
        const commit = green(fixture, changeset, changes ? {} : { title: 'feat: change' });
        fixture.github(changes ?? {});
        const { exit, output } = await fixture.verify(commit);
        assert.equal(exit, 1, output);
        assert.match(output, reason);
        assert.deepEqual(fixture.posts(), FAILURE);
      }));

  it('fails an added package that GitHub did not compare, until a rerun finds it', () =>
    withFixture('compared', async (fixture) => {
      const nested = 'node_modules/present/node_modules/@scope/new';
      const packages = {
        [nested]: { version: '2.0.0' },
        'node_modules/other': { version: '1.0.0' },
      };
      const commit = green(fixture, { 'package-lock.json': lockfile(packages) });
      const added = (name, version, manifest) => ({
        change_type: 'added',
        scope: 'runtime',
        manifest,
        name,
        version,
        vulnerabilities: [],
      });
      const other = added('other', '1.0.0', 'package-lock.json');
      const lines = { 0: '@scope/new@2.0.0, other@1.0.0', 2: '@scope/new@2.0.0' };
      for (const dependencies of [[], [other, added('@scope/new', '2.0.0', 'package.json')]]) {
        fixture.github({ dependencies });
        const { exit, output } = await fixture.verify(commit);
        assert.equal(exit, 1, output);
        const missing = lines[dependencies.length];
        assert.ok(output.includes(`GitHub did not compare added packages: ${missing};`), output);
      }
      const manifest = 'copy/package-lock.json';
      fixture.github({ dependencies: [other, added('@scope/new', '2.0.0', manifest)] });
      const { exit, output } = await fixture.verify(commit);
      assert.equal(exit, 0, output);
      assert.match(
        fixture.log(commit, 'dependency-review'),
        /GitHub compared 2 packages; the lockfiles add 2\n/u,
      );
      assert.deepEqual(fixture.posts(), [...FAILURE, ...FAILURE, ...SUCCESS]);
    }));

  it('passes a workspace version bump that GitHub did not compare', () =>
    withFixture('bump', async (fixture) => {
      const bump = { 'packages/example': { version: '1.1.0' } };
      const commit = green(fixture, { 'package-lock.json': lockfile(bump) });
      const { exit, output } = await fixture.verify(commit);
      assert.equal(exit, 0, output);
      assert.match(
        fixture.log(commit, 'dependency-review'),
        /GitHub compared 0 packages; the lockfiles add 0\n/u,
      );
      assert.deepEqual(fixture.posts(), SUCCESS);
    }));

  for (const name of ['title', 'body', 'labels', 'head', 'main'])
    it(`posts no success when the ${name} moves while the gates run`, () =>
      withFixture(`moved ${name}`, async (fixture) => {
        const commit = green(fixture);
        const { pull } = fixture.github();
        const later = {
          title: { pull: { ...pull, title: 'fix: change' } },
          body: { pull: { ...pull, body: 'other' } },
          labels: { pull: { ...pull, labels: [{ name: 'semver:major-approved' }] } },
          head: { pull: { ...pull, head: { ...pull.head, sha: fixture.base } } },
          main: { main: commit },
        }[name];
        fixture.github({ later });
        const { exit, summary } = await fixture.verify(commit);
        assert.equal(exit, 1);
        assert.deepEqual(summary.reasons, [`${name} changed on GitHub since the run started`]);
        assert.deepEqual(fixture.posts(), FAILURE);
      }));

  it('withdraws an earlier success before it runs a commit again', () =>
    withFixture('rerun', async (fixture) => {
      const slow = { 'source.txt': 'slow\n', 'projection.txt': 'SLOW\n' };
      const commit = green(fixture, slow);
      const earlier = SUCCESS.map((post) => post.split(' '));
      fixture.github({
        statuses: earlier.map(([context, state]) => ({ sha: commit, context, state })),
      });
      const { child, finished } = fixture.start([commit]);
      const deadline = Date.now() + 30_000;
      while (!fixture.containers().some((path) => existsSync(join(path, 'work/started')))) {
        assert.ok(Date.now() < deadline, 'the slow gate never started');
        await delay(50);
      }
      assert.deepEqual(fixture.posts(), [...SUCCESS, ...both('pending')]);
      child.kill('SIGINT');
      const { exit, output } = await finished;
      assert.equal(exit, 130, output);
      assert.deepEqual(fixture.posts(), [...SUCCESS, ...both('pending')]);
    }));

  it('replaces a success it could not complete', () =>
    withFixture('half', async (fixture) => {
      const commit = green(fixture);
      fixture.github({ failing: ['verify/browser success'] });
      const { exit, output, summary } = await fixture.verify(commit);
      assert.equal(exit, 4, output);
      assert.match(output, /could not post the success: .*HTTP 502/su);
      assert.deepEqual(fixture.posts(), ['verify/ci success', ...FAILURE]);
      assert.equal(summary.posted, undefined);
      fixture.github({ failing: ['verify/browser success', 'verify/ci failure'] });
      assert.match((await fixture.verify(commit)).output, /verify\/ci may still show a success/u);
    }));

  it('leaves no success when it is interrupted while posting', () =>
    withFixture('interrupted post', async (fixture) => {
      const commit = green(fixture);
      fixture.github({ slow: true });
      const { child, finished } = fixture.start([commit]);
      const deadline = Date.now() + 30_000;
      while (fixture.posts().length === 0) {
        assert.ok(Date.now() < deadline, 'nothing was posted');
        await delay(50);
      }
      child.kill('SIGTERM');
      const { exit, output } = await finished;
      assert.equal(exit, 4, output);
      assert.match(output, /interrupted while posting/u);
      assert.deepEqual(fixture.posts(), ['verify/ci success', ...FAILURE]);
    }));

  it('shows whole answers to a reader while the fake gh writes them', () =>
    withFixture('gh writes', async (fixture) => {
      const post = 'gh api -f context=verify/ci -f state=success -f description=text';
      const path = `repos/openplanr/OpenPlanr/statuses/${fixture.base}`;
      const script = `for post in {1..40}; do ${post} --method POST ${path}; done`;
      assert.equal(await fixture.readWhile(script, () => fixture.posts()), 0);
      assert.equal(fixture.posts().length, 40);
    }));

  it('limits a status to fixed words, job names and a commit', () => {
    const switches = {
      reviewed: 'ab'.repeat(20),
      gateFiles: ['/Users/name/file'],
      windows: ['C:\\name'],
      fewerTests: ['static'],
    };
    assert.deepEqual(
      ['success', 'failure', 'pending'].map((state) => statusText(state, switches)),
      ['All checks passed', 'Some checks did not pass', 'Checks are running again'].map(
        (text) =>
          `${text}; tool version abababababab; CI files changed; Windows not checked; fewer tests: static`,
      ),
    );
    const plain = { gateFiles: [], windows: [], fewerTests: [] };
    assert.equal(statusText('success', plain), 'All checks passed');
    // Only the pending text is checked before a run, so no other may be longer.
    for (const state of ['success', 'failure'])
      assert.ok(statusText(state, plain).length <= statusText('pending', plain).length);
    for (const job of Object.keys(RUNNERS)) assert.match(job, /^[a-z-]+$/u);
  });

  it('has room for any one job beside every other addition', () => {
    const switches = { reviewed: 'ab'.repeat(20), gateFiles: ['file'], windows: ['file'] };
    for (const job of Object.keys(RUNNERS))
      for (const state of ['success', 'failure', 'pending'])
        assert.ok(statusText(state, { ...switches, fewerTests: [job] }).endsWith(`: ${job}`));
  });
});
