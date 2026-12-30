import { execFileSync } from 'node:child_process';
import { lstatSync, readlinkSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { goalDirectory, type SessionState } from './session-store.js';

export interface GuardDecision {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse';
    permissionDecision: 'allow' | 'deny';
    permissionDecisionReason: string;
  };
}

export interface GuardEvent {
  cwd: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  agent_type?: string;
  transcript_path?: string;
}

export const CHECKS_AGENT = 'planr:goal-checks';
export const MANIFEST = 'manifest.json';

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob']);
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const OPEN_TOOLS = new Set([
  'Agent',
  'Task',
  'TaskStop',
  'TaskOutput',
  'TodoWrite',
  'ToolSearch',
  'WebSearch',
  'AskUserQuestion',
]);
const RUNNABLE = new Set(['.claude', '.git', '.mcp.json']);
const GLOB_CHARACTER = /[*?[{]/u;

/** A path with every existing component resolved physically; `tail` does not exist yet. */
interface Canonical {
  existing: string;
  tail: string[];
}

function canonical(input: string, depth = 0): Canonical {
  if (depth > 40) throw new Error(`Too many symbolic links resolving ${input}`);
  const parts = input.split('/').filter((part) => part !== '' && part !== '.');
  let existing = '/';
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part === '..') {
      existing = existing === '/' ? '/' : existing.slice(0, existing.lastIndexOf('/')) || '/';
      continue;
    }
    const next = existing === '/' ? `/${part}` : `${existing}/${part}`;
    const info = lstatSync(next, { throwIfNoEntry: false });
    if (!info) return missing(existing, parts.slice(index), depth);
    if (info.isSymbolicLink()) {
      const target = readlinkSync(next);
      const rest = parts.slice(index + 1).join('/');
      const joined = `${target.startsWith('/') ? target : `${existing}/${target}`}/${rest}`;
      return canonical(joined, depth + 1);
    }
    existing = next;
  }
  return { existing, tail: [] };
}

/** Cancels a `..` against the missing components before it, then resumes the physical walk. */
function missing(existing: string, parts: string[], depth: number): Canonical {
  const tail: string[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    if (parts[index] !== '..') {
      tail.push(parts[index]);
      continue;
    }
    tail.pop();
    if (!tail.length) return canonical([existing, ...parts.slice(index + 1)].join('/'), depth);
  }
  return { existing, tail };
}

function absolute(cwd: string, value: string): string {
  if (value === '~' || value.startsWith('~/')) return `${homedir()}${value.slice(1)}`;
  return value.startsWith('/') ? value : `${cwd}/${value}`;
}

function identity(path: string): string | null {
  const info = statSync(path, { throwIfNoEntry: false });
  return info ? `${info.dev}:${info.ino}` : null;
}

/** Identities of the existing part of `path` and of every directory above it, deepest first. */
function lineage({ existing }: Canonical): string[] {
  const ids: string[] = [];
  let current = existing;
  for (;;) {
    const id = identity(current);
    if (id) ids.push(id);
    if (current === '/') return ids;
    current = current.slice(0, current.lastIndexOf('/')) || '/';
  }
}

/** Components of `path` below `ancestor`, or null when `path` is not inside it. */
function below(path: Canonical, ancestor: string): string[] | null {
  const id = identity(ancestor);
  const depth = id ? lineage(path).indexOf(id) : -1;
  if (depth < 0) return null;
  const parts = path.existing.split('/').filter(Boolean);
  return [...parts.slice(parts.length - depth), ...path.tail];
}

/** True when `path` exists and contains `inner`. */
function contains(path: Canonical, inner: string): boolean {
  if (path.tail.length) return false;
  const id = identity(path.existing);
  return id !== null && lineage(canonical(inner)).includes(id);
}

function decide(permissionDecision: 'allow' | 'deny', reason: string): GuardDecision {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision,
      permissionDecisionReason: reason,
    },
  };
}

const OUTSIDE =
  'A Planr goal is active: file tools may use only this checkout, and the goal directory holds the held-out checks.';
const PARENT =
  'A Planr goal is active: a file path may not contain a ".." segment, because the guard cannot tell which file the host would open. Use the full path without "..".';
const SEALED_WRITE_ONLY =
  'goal-checks may only write new files in the sealed directory; reading it would return the held-out checks to the main session.';

/** Parses `"<cli>" goal <verb> --session <id>` when `<cli>` is exactly the plugin's own CLI. */
function goalCommand(command: string, cli: string | undefined) {
  if (!cli) return null;
  for (const program of [`"${cli}"`, ...(/^[\w./-]+$/u.test(cli) ? [cli] : [])]) {
    const prefix = `${program} goal `;
    if (!command.startsWith(prefix)) continue;
    const match = /^(start|prepare|status|cancel) --session ([0-9a-f-]{36})$/u.exec(
      command.slice(prefix.length),
    );
    if (match) return { verb: match[1], session: match[2] };
  }
  return null;
}

function patternBases(tool: string, input: Record<string, unknown>, cwd: string) {
  const pattern = tool === 'Glob' ? input.pattern : tool === 'Grep' ? input.glob : undefined;
  if (typeof pattern !== 'string') return { bases: [] as string[], unsafe: false };
  const parts = pattern.split('/');
  if (parts.includes('..') || (tool === 'Grep' && pattern.startsWith('/'))) {
    return { bases: [], unsafe: true };
  }
  if (!pattern.startsWith('/') && !pattern.startsWith('~')) return { bases: [], unsafe: false };
  const literal = parts.findIndex((part) => GLOB_CHARACTER.test(part));
  return {
    bases: [absolute(cwd, parts.slice(0, literal < 0 ? parts.length : literal).join('/') || '/')],
    unsafe: false,
  };
}

function named(input: Record<string, unknown>): string[] {
  return ['file_path', 'notebook_path', 'path']
    .map((key) => input[key])
    .filter((value): value is string => typeof value === 'string' && value !== '');
}

function targets(tool: string, input: Record<string, unknown>, cwd: string): string[] {
  const values = named(input);
  if (!values.length && (tool === 'Grep' || tool === 'Glob')) values.push('.');
  return values.map((value) => absolute(cwd, value));
}

/** Folders whose content would reveal the held-out checks. */
export function protectedRoots(home: string, transcript?: string): string[] {
  return transcript ? [home, dirname(transcript)] : [home];
}

function onFile(
  home: string,
  state: SessionState,
  event: GuardEvent,
  roots: readonly string[],
): GuardDecision | object {
  const tool = event.tool_name ?? '';
  const input = event.tool_input ?? {};
  const armed = state.phase === 'armed' || state.phase === 'suspended';
  const checksAgent = event.agent_type === CHECKS_AGENT;
  const goalDir = goalDirectory(home, state.session);
  const sealedDir = join(goalDir, 'sealed');
  if (named(input).some((value) => value.split('/').includes('..'))) return decide('deny', PARENT);
  const { bases, unsafe } = patternBases(tool, input, event.cwd);
  if (unsafe) return decide('deny', OUTSIDE);
  const paths = [...targets(tool, input, event.cwd), ...bases].map((path) => canonical(path));
  const writing = WRITE_TOOLS.has(tool);
  let allow: string | null = null;
  for (const path of paths) {
    if (!armed && checksAgent) {
      const sealed = below(path, sealedDir);
      if (sealed?.length && tool === 'Write') {
        allow = 'goal-checks writes the held-out checks';
        continue;
      }
      if (sealed) return decide('deny', SEALED_WRITE_ONLY);
    }
    if (!armed && !event.agent_type && tool === 'Write') {
      const inGoal = below(path, goalDir);
      if (inGoal?.length === 1 && inGoal[0].toLowerCase() === MANIFEST) {
        allow = 'Planr goal manifest for this session';
        continue;
      }
    }
    const inside = below(path, state.root);
    if (!inside || roots.some((root) => contains(path, root) || below(path, root))) {
      return decide('deny', OUTSIDE);
    }
    if (!writing) continue;
    if (inside.length && RUNNABLE.has(inside[0].toLowerCase())) {
      return decide('deny', `${inside.join('/')} can run code; it stays unchanged during a goal.`);
    }
    const name = inside.join('/').toLowerCase();
    if (armed && state.protected.some((file) => file.toLowerCase() === name)) {
      return decide('deny', `${name} is a frozen goal check; reply APP_BLOCKED if it is wrong.`);
    }
  }
  return allow && paths.length === 1 && tool === 'Write' ? decide('allow', allow) : {};
}

/** Decides a tool call for a session whose goal is started, armed or suspended. */
export function guardTool(
  home: string,
  state: SessionState,
  event: GuardEvent,
  cli: string | undefined,
): GuardDecision | object {
  const tool = event.tool_name ?? '';
  const input = event.tool_input ?? {};
  const roots = protectedRoots(home, event.transcript_path);
  if (tool === 'Bash') {
    const goal = goalCommand(String(input.command ?? '').trim(), cli);
    const armed = state.phase === 'armed' || state.phase === 'suspended';
    if (goal && goal.session === state.session && !event.agent_type) {
      if (goal.verb === 'status' || goal.verb === 'cancel' || (!armed && goal.verb === 'prepare')) {
        return decide('allow', `Planr goal ${goal.verb} for this session`);
      }
    }
    return decide(
      'deny',
      'Shell commands are off while a Planr goal is active; the Stop hook runs the checks. Edit the files in scope, then finish your turn.',
    );
  }
  if (READ_TOOLS.has(tool) || WRITE_TOOLS.has(tool)) return onFile(home, state, event, roots);
  if ((tool === 'Agent' || tool === 'Task') && input.isolation) {
    return decide('deny', 'Subagents share this checkout while a Planr goal is active.');
  }
  if (tool === 'WebFetch') {
    return /^https?:\/\//iu.test(String(input.url ?? ''))
      ? {}
      : decide('deny', 'WebFetch reads only http and https URLs while a Planr goal is active.');
  }
  if (OPEN_TOOLS.has(tool)) return {};
  return decide('deny', `${tool} is off while a Planr goal is active.`);
}

/** Symlinks in the checkout that reach into or above a protected folder, as checkout paths. */
export function protectedLinks(root: string, roots: readonly string[]): string[] {
  const links = execFileSync(
    'find',
    [root, '-path', join(root, '.git'), '-prune', '-o', '-type', 'l', '-print0'],
    { maxBuffer: 2 ** 26 },
  )
    .toString()
    .split('\0')
    .filter(Boolean);
  return links
    .filter((link) => {
      const path = canonical(link);
      return roots.some((inner) => contains(path, inner) || below(path, inner));
    })
    .map((link) => link.slice(root.length + 1));
}
