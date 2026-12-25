// Stands in for the gh CLI in verify:pr tests. FAKE_GH_STATE holds `github.json`, the answers, and
// `gh.jsonl`, every call. `later` in the answers replaces them once a pull request is read again;
// `others` are further open pull requests, `failing` lists the posts to reject as
// `<context> <state>`, and `slow` posts wait after they count.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const directory = process.env.FAKE_GH_STATE;
const [command, ...args] = process.argv.slice(2);
if (command !== 'api') throw new Error(`fake gh has no ${command}`);
appendFileSync(join(directory, 'gh.jsonl'), `${JSON.stringify(args)}\n`);
const file = join(directory, 'github.json');
const state = JSON.parse(readFileSync(file, 'utf8'));
// A test may read the answers at any time, and a file written in place is empty for a moment.
const save = () => {
  const draft = `${file}.${process.pid}`;
  writeFileSync(draft, JSON.stringify(state));
  renameSync(draft, file);
};
const path = args.at(-1).replace(/^repos\/openplanr\/OpenPlanr\//u, '');

async function postStatus() {
  const fields = Object.fromEntries(
    args.flatMap((value, index) => (args[index - 1] === '-f' ? [value.split(/=(.*)/su, 2)] : [])),
  );
  if (fields.description.length > 140) throw new Error('description is too long');
  if (state.failing?.includes(`${fields.context} ${fields.state}`)) throw new Error('HTTP 502');
  state.statuses.push({ sha: path.split('/')[1], ...fields });
  save();
  if (state.slow) await delay(1500);
  return fields;
}

function read() {
  const [, number, list] = /^pulls\/(\d+)(?:\/(\w+)\?per_page=100)?$/u.exec(path) ?? [];
  if (list) return [state[list]];
  if (number) {
    const { pull } = state;
    if (state.reads > 0 && state.later) Object.assign(state, state.later, { later: undefined });
    state.reads = (state.reads ?? 0) + 1;
    save();
    return state.reads === 1 ? pull : state.pull;
  }
  if (path === 'pulls?per_page=100') return [state.pull ? [state.pull] : [], state.others];
  if (path === 'git/ref/heads/main') return { object: { sha: state.main } };
  if (path === 'user') return { login: 'owner' };
  if (path.startsWith('dependency-graph/compare/')) return [state.dependencies];
  const status = /^commits\/(\w+)\/status\?per_page=100$/u.exec(path);
  if (!status) throw new Error(`fake gh has no answer for ${path}`);
  const latest = new Map(
    state.statuses.filter(({ sha }) => sha === status[1]).map((entry) => [entry.context, entry]),
  );
  return { statuses: [...latest.values()] };
}

process.stdout.write(JSON.stringify(args.includes('POST') ? await postStatus() : read()));
