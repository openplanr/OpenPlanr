// Stands in for the docker CLI in verify:pr tests: a container is a folder and `exec` runs on the
// host with the container's paths mapped into that folder. FAKE_DOCKER_STATE holds everything;
// FAKE_DOCKER_LEAK=home makes host files reachable, and =network its open ports.
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const state = process.env.FAKE_DOCKER_STATE;
const [command, ...args] = process.argv.slice(2);
appendFileSync(join(state, 'calls.jsonl'), `${JSON.stringify([command, ...args])}\n`);

const containers = join(state, 'containers');
const images = join(state, 'images');
const imagePath = (tag) => join(images, tag.replaceAll(/[^\w.-]/gu, '_'));
const containerPath = (id, path) => join(containers, id, path);
const VALUED = new Set([
  '--label',
  '--user',
  '--cpus',
  '--memory',
  '--workdir',
  '--env',
  '--cap-add',
  '--cap-drop',
  '--network',
]);

/** Splits leading options from the rest, and resolves `--env NAME` from this process as docker does. */
function options(list) {
  const result = { env: {}, label: '', workdir: '/work', rest: [] };
  let index = 0;
  for (; list[index]?.startsWith('--'); index += 1) {
    if (!VALUED.has(list[index])) continue;
    const name = list[index];
    index += 1;
    const value = list[index];
    if (name === '--env') {
      const [key, ...parts] = value.split('=');
      const resolved = parts.length > 0 ? parts.join('=') : process.env[key];
      if (resolved !== undefined) result.env[key] = resolved;
    } else if (name === '--label') result.label = value;
    else if (name === '--workdir') result.workdir = value;
  }
  result.rest = list.slice(index);
  return result;
}

function run() {
  // The firewall helper changes another container's network, which this stand-in does not have.
  if (args.includes('NET_ADMIN')) return;
  const { env, label, rest } = options(args);
  const id = `c${process.pid}`;
  // `ps` may list the containers at any time, so a container appears only once it is complete.
  const draft = join(state, id);
  mkdirSync(draft);
  if (existsSync(imagePath(rest[0]))) cpSync(imagePath(rest[0]), draft, { recursive: true });
  for (const name of ['work', 'runner-temp', 'home', 'reports', 'opt'])
    mkdirSync(join(draft, name), { recursive: true });
  writeFileSync(join(draft, 'meta.json'), JSON.stringify({ env, label }));
  mkdirSync(containers, { recursive: true });
  renameSync(draft, containerPath(id, ''));
  process.stdout.write(`${id}\n`);
}

async function exec() {
  if (args.includes('--detach')) return;
  const { env, workdir, rest } = options(args);
  const [id, shell, ...shellArgs] = rest;
  const meta = JSON.parse(readFileSync(containerPath(id, 'meta.json'), 'utf8'));
  const inside = (path) => containerPath(id, path.slice(1));
  const hidden = shellArgs.map((value) =>
    process.env.FAKE_DOCKER_LEAK === 'home'
      ? value
      : value
          .replaceAll('/var/run/docker.sock', '/nonexistent/docker.sock')
          .replace(/^\/.*\/home\/marker$/u, '/nonexistent/marker'),
  );
  const variables = { ...meta.env, ...env };
  // The stub tools write reports themselves, so no preload runs.
  delete variables.NODE_OPTIONS;
  const child = spawn(shell, hidden, {
    cwd: inside(workdir),
    detached: true,
    stdio: 'inherit',
    env: {
      ...variables,
      ...(env.VERIFY_PR_REPORTS ? { VERIFY_PR_REPORTS: inside(env.VERIFY_PR_REPORTS) } : {}),
      FAKE_DOCKER_LEAK: process.env.FAKE_DOCKER_LEAK ?? '',
      GITHUB_WORKSPACE: inside('/work'),
      HOME: containerPath(id, 'home'),
      PATH: `${join(state, 'runner-bin')}:${variables.PATH}`,
      RUNNER_TEMP: inside('/runner-temp'),
    },
  });
  writeFileSync(containerPath(id, `process-${child.pid}`), '');
  process.exitCode = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? 137));
  });
}

function remove(ids) {
  for (const id of ids) {
    if (!existsSync(containerPath(id, ''))) continue;
    for (const name of readdirSync(containerPath(id, ''))) {
      const pid = /^process-(\d+)$/u.exec(name)?.[1];
      if (!pid) continue;
      try {
        process.kill(-Number(pid), 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
    rmSync(containerPath(id, ''), { recursive: true, force: true, maxRetries: 5 });
  }
}

function copy([from, to]) {
  const resolve = (path) => {
    const [, id, inner] = /^(c\d+):\/(.+)$/u.exec(path) ?? [];
    return id ? containerPath(id, inner) : path;
  };
  cpSync(resolve(from), resolve(to), { recursive: true });
}

const commands = {
  build: () => mkdirSync(imagePath(args[1]), { recursive: true }),
  commit: () => cpSync(containerPath(args[0], ''), imagePath(args[1]), { recursive: true }),
  cp: () => copy(args),
  exec,
  image: () => {
    process.exitCode = existsSync(imagePath(args[1])) ? 0 : 1;
  },
  inspect: () => process.stdout.write(args[1].includes('Mounts') ? '[]\n' : '172.17.0.9\n'),
  ps: () => {
    const label = args.at(-1).replace(/^label=/u, '');
    for (const id of existsSync(containers) ? readdirSync(containers) : [])
      if (JSON.parse(readFileSync(containerPath(id, 'meta.json'), 'utf8')).label === label)
        process.stdout.write(`${id}\n`);
  },
  rm: () => remove(args.filter((value) => !value.startsWith('--'))),
  rmi: () => rmSync(imagePath(args.at(-1)), { recursive: true, force: true }),
  run,
};
if (!commands[command]) throw new Error(`fake docker has no ${command}`);
await commands[command]();
