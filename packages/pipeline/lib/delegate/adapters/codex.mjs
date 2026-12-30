import { join } from 'node:path';
import { capsuleDirectory } from './capsule.mjs';
import { AdapterError, invokeProcess } from './generic.mjs';
import { codexIdentity, identityForDestination, readNativeIdentity } from './identity.mjs';
import {
  createNativeProgress,
  knownDestination,
  NATIVE_CAPABILITIES,
  nativeFailure,
  nativeObserver,
  nativeTurn,
  readNativeConfig,
  readSandboxSettings,
  refuseSandboxSetting,
  sandboxedExecutionPolicy,
} from './native.mjs';

// A bracket at the start of a line can also open a nested array.
function topLevelSettings(config) {
  const settings = [];
  let depth = 0;
  for (const line of config.split('\n')) {
    if (depth === 0) {
      if (/^[ \t]*\[/u.test(line)) break;
      settings.push(line);
    }
    const syntax = line.replace(/"(?:[^"\\]|\\.)*"|'[^']*'|#.*/gu, '');
    for (const bracket of syntax.match(/[[\]{}]/gu) ?? []) {
      depth += bracket === '[' || bracket === '{' ? 1 : -1;
    }
  }
  return depth === 0 ? settings.join('\n') : '';
}

export async function resolveCodexDestination(profile, env) {
  if (env.OPENAI_BASE_URL) return knownDestination(env.OPENAI_BASE_URL);
  const config = await readNativeConfig(
    join(profile.configDir || env.CODEX_HOME || join(env.HOME ?? '', '.codex'), 'config.toml'),
  );
  // Multiline strings and JavaScript-only line breaks can expose apparent settings.
  if (
    !config ||
    config.includes('"""') ||
    config.includes("'''") ||
    /^\uFEFF|[\u2028\u2029]/u.test(config)
  )
    return knownDestination();
  const top = topLevelSettings(config);
  if (
    /^[ \t]*(?:profile|"profile"|'profile')[ \t]*=/mu.test(top) ||
    /^[ \t]*"[^"\\\r\n]*\\[xuU]/mu.test(top)
  )
    return knownDestination();
  const selected =
    /^[ \t]*model_provider[ \t]*=[ \t]*(?:"([^"\\\r\n]+)"|'([^'\r\n]+)')[ \t]*(?:#[^\r\n]*)?\r?$/mu.exec(
      top,
    );
  const provider = selected?.[1] ?? selected?.[2];
  if (!provider) return knownDestination();
  const section = config.split(/(?=^[ \t]*\[)/mu).find((block) => {
    const header =
      /^[ \t]*\[model_providers\.(?:"([^"\\\r\n]+)"|'([^'\r\n]+)'|([A-Za-z0-9_-]+))\][ \t]*(?:#[^\r\n]*)?\r?$/mu.exec(
        block,
      );
    return header && (header[1] ?? header[2] ?? header[3]) === provider;
  });
  const url =
    section &&
    /^[ \t]*base_url[ \t]*=[ \t]*(?:"([^"\\\r\n]+)"|'([^'\r\n]+)')[ \t]*(?:#[^\r\n]*)?\r?$/mu.exec(
      section,
    );
  const endpoint = url?.[1] ?? url?.[2];
  return knownDestination(endpoint);
}

// Sandbox settings outside an inactive [profiles.<name>] table; quoted text and comments are skipped.
function sandboxSettings(config) {
  const active = /^\s*profile\s*=\s*["']([^"']+)["']/mu.exec(config.split(/^\s*\[/mu)[0])?.[1];
  const settings = [];
  let skipped = false;
  for (const line of config.split('\n')) {
    const header = /^\s*\[\s*profiles\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))\s*\]/u.exec(line);
    if (header) skipped = (header[1] ?? header[2] ?? header[3]) !== active;
    else if (/^\s*\[/u.test(line)) skipped = false;
    if (skipped) continue;
    const text = line.replace(/("[^"]*"|'[^']*')|#.*/gu, '$1');
    for (const [, name, value = ''] of text.matchAll(
      /\b(sandbox_mode|default_permissions)["']?\s*=\s*(?:["']([^"']*)["'])?/gu,
    ))
      settings.push([name, value]);
  }
  return settings;
}

const SANDBOX_VALUES = Object.freeze({
  sandbox_mode: ['workspace-write', 'danger-full-access'],
  default_permissions: [':workspace', ':danger-full-access'],
});

/** Refuses a user or project setting that may be stricter than the sandbox every run starts with. */
export async function requireCodexSandbox(profile, env, cwd) {
  const home = profile.configDir || env.CODEX_HOME || join(env.HOME ?? '', '.codex');
  const files = [['Your Codex configuration', join(home, 'config.toml')]];
  if (cwd) files.push(["The project's Codex configuration", join(cwd, '.codex', 'config.toml')]);
  for (const [label, path] of files) {
    const config = await readSandboxSettings(label, path);
    for (const [name, value] of sandboxSettings(config ?? ''))
      if (!SANDBOX_VALUES[name].includes(value))
        refuseSandboxSetting(label, name, value, 'the workspace-write sandbox');
  }
}

function commandArguments({ profile, directory, sessionId }) {
  return [
    ...profile.argv,
    'exec',
    // `exec resume` takes no sandbox flag of its own; the parent `exec` flag applies.
    '--sandbox',
    'workspace-write',
    ...(sessionId ? ['resume'] : []),
    '--json',
    ...(!sessionId ? ['--add-dir', directory] : []),
    ...(sessionId ? [sessionId] : []),
    '-',
  ];
}

async function execute({
  profile,
  cwd,
  prompt,
  capsulePath,
  sessionId,
  onSessionId,
  onActivity,
  onProcess,
  env,
  signal,
  timeoutMs,
}) {
  const directory = await capsuleDirectory(capsulePath);
  let terminal = null,
    summary = '',
    usage = null,
    errorText = '';
  let blockedByPermission = false;
  const progress = createNativeProgress('codex', { cwd, capsuleDirectory: directory });
  const observer = nativeObserver(sessionId, onSessionId, onActivity, (event) => {
    if (event.type === 'item.completed' && event.item?.type === 'agent_message')
      summary = event.item.text;
    if (['turn.completed', 'turn.failed'].includes(event.type) && terminal)
      throw new AdapterError('E_ADAPTER_RESULT', 'Codex emitted multiple terminal results.');
    if (event.type === 'turn.completed') {
      terminal = { type: event.type, success: true };
      usage = event.usage;
    }
    if (event.type === 'turn.failed') {
      terminal = { type: event.type, success: false };
      errorText = JSON.stringify(event.error ?? '');
    }
    if (event.type === 'error') errorText = event.message ?? event.error?.message ?? '';
    const command = event.item;
    if (
      command?.type === 'command_execution' &&
      command.exit_code &&
      /permission denied|read-only file system|approval required/iu.test(
        command.aggregated_output ?? '',
      )
    )
      blockedByPermission = true;
    const permission = blockedByPermission || /permission|approval|denied/iu.test(errorText);
    return {
      ...progress(event),
      phase: permission ? 'attention' : 'native-execution',
      ...(permission ? { code: 'E_ADAPTER_PERMISSION' } : {}),
    };
  });
  const args = commandArguments({ profile, directory, sessionId });
  const { exitCode, output } = await invokeProcess(profile.executable, args, {
    cwd,
    env,
    input: prompt,
    signal,
    timeoutMs: timeoutMs ?? null,
    onProcess,
    onStdoutLine: observer.onLine,
    retainStdout: false,
    withExitCode: true,
    captureStderr: true,
    maxOutputBytes: 8 * 1024 * 1024,
  }).catch(nativeFailure);
  const result = nativeTurn({
    terminal,
    sessionId: observer.session() ?? sessionId,
    expectedSessionId: sessionId,
    exitCode,
    summary,
    usage,
    errorText: `${errorText}\n${output}`,
  });
  if (
    blockedByPermission ||
    /(?:implementation|editing|writing) is blocked[^.\n]{0,180}(?:read.only|only filesystem reads)|(?:cannot|unable to) (?:write|edit)[^.\n]{0,180}read.only/iu.test(
      summary,
    )
  ) {
    result.status = 'blocked';
    result.diagnosticCode = 'E_ADAPTER_PERMISSION';
  }
  return result;
}

const CODEX_EXECUTION_POLICY = sandboxedExecutionPolicy('workspace-write sandbox');

export const codexAdapter = Object.freeze({
  kind: 'codex',
  commandArguments,
  async probe({ profile, cwd, env, signal, timeoutMs }) {
    const output = await invokeProcess(profile.executable, ['exec', '--help'], {
      env,
      signal,
      timeoutMs: Math.min(timeoutMs ?? 10000, 10000),
      maxOutputBytes: 128 * 1024,
    });
    if (!['--json', 'resume', '--add-dir', '--sandbox'].every((flag) => output.includes(flag)))
      throw new AdapterError(
        'E_ADAPTER_INCOMPATIBLE',
        'Codex CLI lacks native events, worktree access, its sandbox or exact resume. Update it.',
      );
    await requireCodexSandbox(profile, env, cwd);
    const destination = await resolveCodexDestination(profile, env);
    const identity = await readNativeIdentity(
      profile.executable,
      ['login', 'status'],
      codexIdentity,
      { env, signal, timeoutMs, captureStderr: true },
    );
    return {
      capabilities: NATIVE_CAPABILITIES,
      destination,
      identity: identityForDestination('codex', identity, destination),
      executionPolicy: CODEX_EXECUTION_POLICY,
    };
  },
  run: execute,
  resume(args) {
    if (!args.sessionId)
      throw new AdapterError('E_ADAPTER_SESSION', 'Exact Codex session is required.');
    return execute(args);
  },
});
