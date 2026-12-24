// Runs verify:pr gates in Linux containers that share nothing with the host: no mounts, no
// inherited environment and no network route to it. Files go in and out only through the parent
// process.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, openSync, writeSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { CONTAINER_RUNNER_TEMP } from '../run-ci-parity.mjs';

const WORKSPACE = '/work';
const REPORTS = '/reports';
const REPORTER = '/opt/verify-pr-reports.cjs';
const REPORT_OPTIONS = [
  `--require=${REPORTER}`,
  '--test-reporter=spec',
  '--test-reporter-destination=stdout',
  `--test-reporter=${REPORTER}`,
  '--test-reporter-destination=stderr',
].join(' ');
const NODE_VERSIONS = { 24: '24.22.3', '22.13.0': '22.13.0' };
const SYSTEM_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
const INSTALL_MINUTES = 10;
// Workflow jobs that name a container run as root there; the others run as the runner user.
const ROOT = { user: '0', home: '/root' };
const RUNNER = { user: '1001', home: '/home/pwuser' };
// `docker exec` starts with umask 0 under some runtimes, which changes the modes git records.
const SHELL = 'umask 022 && exec bash -e -c "$0" "$@"';
// Rejects traffic to the host, private networks and other containers, except for name lookups.
const FIREWALL = `set -e
iptables -A OUTPUT -o lo -j ACCEPT
for server in $(awk '$1 == "nameserver" { print $2 }' /etc/resolv.conf); do
  iptables -A OUTPUT -d "$server" -p udp --dport 53 -j ACCEPT
  iptables -A OUTPUT -d "$server" -p tcp --dport 53 -j ACCEPT
done
for range in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 \\
  192.168.0.0/16 198.18.0.0/15 224.0.0.0/3; do
  iptables -A OUTPUT -d "$range" -j REJECT
done
ip6tables -A OUTPUT -o lo -j ACCEPT
ip6tables -A OUTPUT -j REJECT`;

/** Owns every container and temporary image of one run. */
export class Containers {
  #label;
  #snapshot;
  #image;
  #closed = false;

  constructor(runId, { env = process.env, minute = 60_000 } = {}) {
    this.env = env;
    this.minute = minute;
    this.#label = `openplanr.verify-pr=${runId}`;
    this.#snapshot = `openplanr-verify-run:${runId}`;
  }

  /** Runs docker; output goes to `log` when given and is returned otherwise. */
  async docker(args, { log, stdin, env = {}, check = true } = {}) {
    const child = spawn('docker', args, {
      stdio: [stdin ?? 'ignore', log ?? 'pipe', log ?? 'pipe'],
      env: { ...this.env, ...env },
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr])
      stream?.on('data', (chunk) => {
        output += chunk;
      });
    const status = await new Promise((resolve, reject) => {
      child.on('error', (error) =>
        reject(new Error(`docker ${args[0]} could not start: ${error.message}`, { cause: error })),
      );
      child.on('close', (code, signal) => resolve(code ?? `signal ${signal}`));
    });
    if (check && status !== 0)
      throw new Error(`docker ${args[0]} exited with ${status}: ${output.trim()}`);
    return { status, output: output.trim() };
  }

  /** Builds the gate image once per Dockerfile content. */
  async baseImage(dockerfile, content, log) {
    const tag = `openplanr-verify:${createHash('sha256').update(content).digest('hex').slice(0, 12)}`;
    this.#image = tag;
    const known = await this.docker(['image', 'inspect', tag], { check: false });
    if (known.status === 0) return;
    const stdin = openSync(dockerfile, 'r');
    try {
      await this.docker(['build', '--tag', tag, '-'], { stdin, log });
    } finally {
      closeSync(stdin);
    }
  }

  async #start(image, { user, home }, { env, online = true }) {
    if (this.#closed) throw new Error('the run is stopping, so no new container can start');
    const variables = {
      CI: 'true',
      GITHUB_WORKSPACE: WORKSPACE,
      HOME: home,
      RUNNER_TEMP: CONTAINER_RUNNER_TEMP,
    };
    const { output } = await this.docker(
      [
        ...['run', '--detach', '--init', '--label', this.#label, '--user', user],
        ...['--cpus', '4', '--memory', '8g', '--workdir', WORKSPACE],
        ...['--cap-drop', 'NET_RAW', '--network', online ? 'bridge' : 'none'],
        ...Object.entries(variables).flatMap(([key, value]) => ['--env', `${key}=${value}`]),
        ...[image, 'sleep', 'infinity'],
      ],
      { env },
    );
    const id = output.split('\n').at(-1);
    // A helper container sets the rules, so the gate container never has the right to change them.
    if (online)
      await this.docker([
        ...['run', '--rm', '--label', this.#label, '--user', '0'],
        ...['--network', `container:${id}`, '--cap-add', 'NET_ADMIN'],
        ...[this.#image, 'bash', '-c', FIREWALL],
      ]);
    return id;
  }

  #exec(id, script, { log, stdin, args = [], env = {}, workingDirectory = '.', node = '24' }) {
    const version = NODE_VERSIONS[node];
    if (!version) throw new Error(`the verify:pr image has no Node.js ${node}`);
    const variables = { PATH: `/opt/node/${version}/bin:${SYSTEM_PATH}`, ...env };
    return this.docker(
      [
        'exec',
        ...(stdin === undefined ? [] : ['--interactive']),
        ...['--workdir', workingDirectory === '.' ? WORKSPACE : `${WORKSPACE}/${workingDirectory}`],
        ...Object.entries(variables).flatMap(([key, value]) => ['--env', `${key}=${value}`]),
        ...[id, 'bash', '-c', SHELL, script, ...args],
      ],
      { log, stdin, check: false },
    );
  }

  /** Runs `use` with a started container and removes the container afterwards. */
  async #with(image, account, use, options = {}) {
    const id = await this.#start(image, account, options);
    try {
      return await use(id);
    } finally {
      await this.docker(['rm', '--force', '--volumes', id], { check: false });
    }
  }

  /**
   * Checks with real gate containers that they cannot reach a file, token or open port of the host, or
   * each other. Returns the problems it found.
   */
  probe({ marker, token, port, log }) {
    const script = `status=0
for path in "$1" /var/run/docker.sock; do
  if [ -e "$path" ]; then echo "reachable file: $path"; status=1; fi
done
if env | cut -d= -f1 | grep -iE 'token|secret|password|credential|api_?key'; then status=1; fi
connects() { timeout 5 bash -c 'exec 3<>"/dev/tcp/$0/$1"' "$1" "$2" 2> /dev/null; }
getent hosts host.docker.internal || { echo "host.docker.internal does not resolve, so access to the host cannot be tested"; status=1; }
for target in "host.docker.internal $2" "$3 9000"; do
  if connects $target; then echo "reachable address: $target"; status=1; fi
done
if ! connects registry.npmjs.org 443; then echo "no internet, so a blocked address proves nothing"; status=1; fi
exit $status`;
    const listen = `require('node:net').createServer().listen(9000, () => console.log('ready'))`;
    const address = '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}';
    return this.#with(this.#image, RUNNER, async (peer) => {
      await this.docker(['exec', '--detach', peer, 'node', '-e', listen]);
      const { output: neighbour } = await this.docker(['inspect', '--format', address, peer]);
      return this.#with(
        this.#image,
        RUNNER,
        async (id) => {
          const mounts = await this.docker(['inspect', '--format', '{{json .Mounts}}', id]);
          const args = ['probe', marker, String(port), neighbour];
          const { status } = await this.#exec(id, script, { log, args });
          return [
            ...(mounts.output === '[]' ? [] : [`the container has mounts: ${mounts.output}`]),
            ...(status === 0 ? [] : ['the isolation probe failed; its log names what it reached']),
          ];
        },
        { env: { GH_TOKEN: token, GITHUB_TOKEN: token } },
      );
    });
  }

  /** Checks the commit out of `archive`, installs the lockfile and keeps the result for every gate. */
  install({ archive, commit, reporter, log }) {
    return this.#with(this.#image, RUNNER, (id) =>
      this.#within(id, INSTALL_MINUTES, async () => {
        const stdin = openSync(archive, 'r');
        try {
          const unpacked = await this.#exec(id, 'tar -xf -', { stdin, log });
          if (unpacked.status !== 0) return unpacked.status;
        } finally {
          closeSync(stdin);
        }
        const script = `git checkout --quiet --detach ${commit}\nnpm ci`;
        const { status } = await this.#exec(id, script, { log });
        if (status !== 0) return status;
        await this.docker(['cp', reporter, `${id}:${REPORTER}`]);
        await this.docker(['commit', id, this.#snapshot]);
        return 0;
      }),
    );
  }

  /** Runs `use` and removes the container when it takes longer than `minutes`. */
  async #within(id, minutes, use) {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      this.docker(['rm', '--force', '--volumes', id], { check: false });
    }, minutes * this.minute);
    try {
      const result = await use();
      if (!expired) return result;
    } catch (error) {
      if (!expired) throw error;
    } finally {
      clearTimeout(timer);
    }
    throw new Error(`stopped after its ${minutes} minute limit`);
  }

  /**
   * Runs one job's steps in order, stopping at the first failure as a hosted job does, and copies
   * the test reports into `reports`. `steps` receives each result as it ends.
   */
  runJob(job, { log, buildOutputs, reports, online, steps }) {
    const account = job.container ? ROOT : RUNNER;
    const runStep = async (id, step, index) => {
      const started = Date.now();
      writeSync(log, `\n== ${step.name}\n${step.script.replace(/^/gmu, '$ ')}\n`);
      const env = {
        NODE_OPTIONS: REPORT_OPTIONS,
        VERIFY_PR_NODE_OPTIONS: REPORT_OPTIONS,
        VERIFY_PR_REPORTS: `${REPORTS}/${index}`,
        ...step.env,
      };
      const { status } = await this.#exec(id, step.script, { ...step, env, log });
      writeSync(log, `== exit ${status}\n`);
      steps.push({
        name: step.name,
        command: step.script,
        exit: status,
        seconds: Math.round((Date.now() - started) / 1000),
      });
      return status;
    };
    return this.#with(
      this.#snapshot,
      account,
      (id) =>
        this.#within(id, job.timeoutMinutes, async () => {
          const archive = `${id}:${CONTAINER_RUNNER_TEMP}/build-outputs.tgz`;
          if (job.consumer) await this.docker(['cp', buildOutputs, archive]);
          const gates = job.steps.filter(({ pinned }) => pinned === undefined);
          for (const [index, step] of gates.entries()) {
            const minutes = step.timeoutMinutes ?? job.timeoutMinutes;
            if ((await this.#within(id, minutes, () => runStep(id, step, index))) !== 0) break;
          }
          await this.docker(['cp', `${id}:${REPORTS}/.`, reports]);
          if (job.producer && steps.every(({ exit }) => exit === 0))
            await this.docker(['cp', archive, buildOutputs]);
        }),
      { online },
    );
  }

  async #owned() {
    const filter = `label=${this.#label}`;
    const { output } = await this.docker(['ps', '--all', '--quiet', '--filter', filter]);
    return output ? output.split('\n') : [];
  }

  /** Stops every gate and refuses new ones. */
  async stop() {
    this.#closed = true;
    const ids = await this.#owned();
    if (ids.length > 0) await this.docker(['rm', '--force', '--volumes', ...ids], { check: false });
  }

  /** Removes everything the run created and returns the containers that are left. */
  async close() {
    await this.stop();
    await this.docker(['rmi', '--force', this.#snapshot], { check: false });
    // A removal that a gate already started can still be in progress.
    for (let attempt = 0; attempt < 20 && (await this.#owned()).length > 0; attempt += 1)
      await delay(500);
    return this.#owned();
  }
}
