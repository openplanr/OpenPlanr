#!/usr/bin/env node
// Refuse a release commit unless its content is what the verification statuses cover. Reads only.
// Usage: node scripts/release-train/verified-commit.mjs --repo owner/name --commit <sha>
import { execFile } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { promisify } from 'node:util';
import {
  FULL_SHA,
  notesSinceLastTag,
  renderEvidence,
  renderFailure,
  requireVerifiedCommit,
} from './lib/verified-commit.mjs';

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};
const repo = flag('--repo');
const commit = flag('--commit');
if (!repo || !FULL_SHA.test(commit))
  throw new Error('Usage: verified-commit.mjs --repo owner/name --commit <40-hex sha>');

// Later API versions leave merge_commit_sha out of pull requests.
const HEADER = 'X-GitHub-Api-Version: 2022-11-28';
const READ_LIMIT_MS = 60_000;
async function read(path) {
  const { stdout } = await promisify(execFile)(
    'gh',
    ['api', '-H', HEADER, `repos/${repo}/${path}`],
    { maxBuffer: 64 * 1024 * 1024, timeout: READ_LIMIT_MS },
  ).catch((error) => {
    // Node sets `killed` only when the time limit ended the call.
    if (!error.killed) throw error;
    const limit = `the time limit of ${READ_LIMIT_MS / 1000} s`;
    throw new Error(`gh api ${path} passed ${limit}`, { cause: error });
  });
  return JSON.parse(stdout);
}

function report(text) {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

try {
  const evidence = await requireVerifiedCommit({ repo, commit, read });
  const notes = await notesSinceLastTag({ repo, commit, read });
  report(renderEvidence({ repo, commit, evidence, notes }));
} catch (error) {
  report(renderFailure(commit, error));
  process.exitCode = 1;
}
