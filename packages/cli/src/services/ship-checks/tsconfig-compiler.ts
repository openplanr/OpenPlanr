import { execFile } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { ShipDiagnostic } from './contract.js';
import { diagnostic } from './contract.js';
import { toPosix } from './packages.js';

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 64 * 1024 * 1024;
const PARALLEL_RUNS = 4;
const LOCATED_ERROR =
  /^(?<file>\S.*)\((?<line>\d+),(?<column>\d+)\): error TS(?<code>\d+): (?<message>.*)$/u;
const GLOBAL_ERROR = /^error TS(?<code>\d+): (?<message>.*)$/u;
const CANNOT_READ = /^Cannot read file '(?<path>.+)'\.$/u;
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/u;
/** Overrides of tsconfig options that print more than the files, or that write a trace to disk. */
const OUTPUT_OPTIONS_OFF = [
  '--explainFiles',
  'false',
  '--diagnostics',
  'false',
  '--extendedDiagnostics',
  'false',
  '--traceResolution',
  'false',
  '--generateTrace',
  'null',
];
/** Codes for a command line the compiler refuses; in a tsconfig they carry a location. */
const REFUSED_ARGUMENTS: ReadonlySet<number> = new Set([5023, 5025, 6044]);
const FILE_UNREADABLE = 5083;
/** Codes for a config whose content is lost: unreadable `extends`, a non-object root, a cycle. */
const LOST_CONFIG: ReadonlySet<number> = new Set([FILE_UNREADABLE, 5092, 18000]);
const FILE_NOT_FOUND = 6053;
/** Codes the compiler API reports while it parses a config, besides syntax errors. */
const PARSE_ERRORS: ReadonlySet<number> = new Set([
  5010, 5012, 5023, 5024, 5025, 5065, 6046, 6114, 6258, 6266, 18002, 18003, 18051,
]);

export type ProjectCompiler = { version: string; tsc: string };

export type CompilerLimits = { runMs: number; totalMs: number };

const DEFAULT_LIMITS: CompilerLimits = { runMs: 30_000, totalMs: 120_000 };

/** The compiler itself failed, so its output says nothing about any tsconfig. */
export class CompilerFailure extends Error {}

/** `line` and `column` count from 1. */
type Location = { file: string; line: number; column: number };

type CompilerError = { at: Location | null; code: number; message: string };

type Listing = { files: string[]; errors: CompilerError[] };

type ConfigListing = Listing & { unreadable: boolean };

type ConfigResult = { files: string[]; references: string[]; diagnostic: ShipDiagnostic | null };

type Run = (args: readonly string[]) => Promise<{ status: number; stdout: string; stderr: string }>;

/** The real path of an existing file, so symlinked directories compare equal. */
export function realPath(path: string): string {
  return existsSync(path) ? realpathSync(path) : path;
}

export function referencedConfig(path: string): string {
  return existsSync(path) && statSync(path).isDirectory() ? join(path, 'tsconfig.json') : path;
}

function seconds(milliseconds: number): string {
  return `${milliseconds / 1000} s`;
}

type ExecFailure = Error & {
  code?: number | string | null;
  killed?: boolean;
  signal?: string | null;
  stdout?: string;
  stderr?: string;
};

function failureReason(failure: ExecFailure, limits: CompilerLimits, outOfTime: boolean): string {
  if (outOfTime) return `tsc did not finish within ${seconds(limits.totalMs)} in total`;
  if (typeof failure.code === 'string') return `tsc failed with ${failure.code}`;
  if (failure.killed) return `tsc did not finish within ${seconds(limits.runMs)}`;
  return failure.signal ? `tsc was stopped by ${failure.signal}` : failure.message;
}

function compilerRunner(
  compiler: ProjectCompiler,
  cwd: string,
  limits: CompilerLimits,
  stop: AbortSignal,
): Run {
  const total = AbortSignal.timeout(limits.totalMs);
  const signal = AbortSignal.any([stop, total]);
  const options = {
    cwd,
    killSignal: 'SIGKILL' as const,
    maxBuffer: MAX_BUFFER,
    signal,
    timeout: limits.runMs,
    windowsHide: true,
  };
  return async (args) => {
    const started = execFileAsync(process.execPath, [compiler.tsc, ...args], options);
    // `killSignal` holds for the timeout only: an abort sends SIGTERM, which a program can ignore.
    const kill = (): void => {
      started.child.kill('SIGKILL');
    };
    if (signal.aborted) kill();
    signal.addEventListener('abort', kill);
    try {
      const output = await started;
      return { status: 0, ...output };
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause;
      const failure: ExecFailure = cause;
      const { code, stdout = '', stderr = '' } = failure;
      if (typeof code === 'number') return { status: code, stdout, stderr };
      throw new CompilerFailure(failureReason(failure, limits, total.aborted), { cause });
    } finally {
      signal.removeEventListener('abort', kill);
    }
  };
}

function exitFailure(status: number, stderr: string): CompilerFailure {
  const detail = stderr
    .split('\n')
    .find((line) => /^\s*(?:\w*Error|panic|fatal error):/u.test(line));
  return new CompilerFailure(
    `tsc exited with code ${status}${detail === undefined ? '' : `: ${detail.trim()}`}`,
  );
}

function parseListing(stdout: string, cwd: string): Listing {
  const files: string[] = [];
  const errors: CompilerError[] = [];
  for (const line of stdout.split(/\r?\n/u)) {
    // An indented line continues the message above it.
    if (line.trim() === '' || /^\s/u.test(line)) continue;
    const located = LOCATED_ERROR.exec(line)?.groups;
    const global = GLOBAL_ERROR.exec(line)?.groups;
    if (located !== undefined) {
      errors.push({
        at: {
          file: resolve(cwd, located.file ?? ''),
          line: Number(located.line),
          column: Number(located.column),
        },
        code: Number(located.code),
        message: located.message ?? '',
      });
    } else if (global !== undefined) {
      errors.push({ at: null, code: Number(global.code), message: global.message ?? '' });
    } else if (isAbsolute(line)) files.push(line);
    else throw new CompilerFailure(`tsc printed an unexpected line: ${line.slice(0, 200)}`);
  }
  return { files, errors };
}

/** Whether the compiler could not read this very file, as opposed to one it extends. */
function isUnreadable(config: string, { errors }: Listing): boolean {
  return errors.some(({ code, message }) => {
    const path = code === FILE_UNREADABLE ? CANNOT_READ.exec(message)?.groups?.path : undefined;
    return path !== undefined && realPath(resolve(path)) === realPath(config);
  });
}

async function listRootFiles(run: Run, config: string, cwd: string): Promise<ConfigListing> {
  const { status, stdout, stderr } = await run([
    '-p',
    config,
    '--listFilesOnly',
    '--noResolve',
    '--types',
    '',
    '--pretty',
    'false',
    ...OUTPUT_OPTIONS_OFF,
  ]);
  const listing = parseListing(stdout, cwd);
  const refused = listing.errors.find(({ at, code }) => at === null && REFUSED_ARGUMENTS.has(code));
  if (refused !== undefined) throw new CompilerFailure(`tsc said: ${refused.message}`);
  const unreadable = isUnreadable(config, listing);
  if (!unreadable && (status > 1 || (status === 1 && listing.errors.length === 0)))
    throw exitFailure(status, stderr);
  return { ...listing, unreadable };
}

type ShownConfig = { files: string[]; references: string[] };

/** Absolute paths of a config's root files and of its `references`, before directories resolve. */
async function showConfig(run: Run, config: string): Promise<ShownConfig> {
  const { status, stdout, stderr } = await run(['-p', config, '--showConfig']);
  if (status !== 0) throw exitFailure(status, stderr);
  const absolute = (path: string): string => resolve(dirname(config), path);
  try {
    const shown: { files?: string[]; references?: { path: string }[] } = JSON.parse(stdout);
    return {
      files: (shown.files ?? []).map(absolute),
      references: (shown.references ?? []).map(({ path }) => absolute(path)),
    };
  } catch (cause) {
    throw new CompilerFailure('tsc --showConfig printed no readable config', { cause });
  }
}

/**
 * Whether a file-not-found error is about a reference, of any project the compiler walks, and not
 * about an `extends`. It points at the reference's object, or at the string `extends` holds.
 */
function isMissingReference({ file, line, column }: Location): boolean {
  const text = readFileSync(file, 'utf8').replace(/^\uFEFF/u, '');
  return text.split(LINE_BREAK)[line - 1]?.[column - 1] === '{';
}

async function readConfig(
  run: Run,
  root: string,
  config: string,
  followReferences: boolean,
): Promise<ConfigResult> {
  const { files, errors, unreadable } = await listRootFiles(run, config, root);
  const path = toPosix(relative(root, config));
  const own = realPath(config);
  const sources = new Set(files.map(realPath));
  const isOwn = ({ at }: CompilerError) => at !== null && realPath(at.file) === own;
  const configErrors = errors.filter(
    (error) => error.at === null || isOwn(error) || !sources.has(realPath(error.at.file)),
  );
  const isSyntax = ({ at, code }: CompilerError) => at !== null && code >= 1000 && code < 2000;

  if (unreadable || configErrors.some((error) => isOwn(error) && isSyntax(error))) {
    return {
      files: [],
      references: [],
      diagnostic: diagnostic(
        'TSCONFIG_UNREADABLE',
        'warning',
        `${path} could not be parsed.`,
        path,
      ),
    };
  }

  // The listing leaves out files that a referenced project owns, so a config with references is
  // also shown.
  const shown = /"references"\s*:/u.test(readFileSync(config, 'utf8'))
    ? await showConfig(run, config)
    : { files: [], references: [] };
  const isLostExtends = ({ at, code }: CompilerError) =>
    at !== null && code === FILE_NOT_FOUND && !isMissingReference(at);
  const lost = configErrors.find(
    (error) => LOST_CONFIG.has(error.code) || isSyntax(error) || isLostExtends(error),
  );
  const first = lost ?? configErrors.find(({ code }) => PARSE_ERRORS.has(code));
  return {
    // A lost config makes the compiler fall back to its default include, which would hide files.
    files: lost === undefined ? [...files, ...shown.files] : [],
    references: followReferences ? shown.references : [],
    diagnostic:
      first === undefined
        ? null
        : diagnostic('TSCONFIG_ERROR', 'warning', `${path}: ${first.message}`, path),
  };
}

async function mapInParallel<Item, Result>(
  items: readonly Item[],
  map: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = [];
  const queue = items.entries();
  const work = async (): Promise<void> => {
    for (const [index, item] of queue) results[index] = await map(item);
  };
  await Promise.all(Array.from({ length: PARALLEL_RUNS }, work));
  return results;
}

/**
 * Root files of every tsconfig, plus configs they reference one level deep, as the project's `tsc`
 * lists them. Throws `CompilerFailure` when the compiler cannot answer for any one of them.
 */
export async function compilerRootFiles(
  compiler: ProjectCompiler,
  root: string,
  tsconfigs: readonly string[],
  diagnostics: ShipDiagnostic[],
  limits: CompilerLimits = DEFAULT_LIMITS,
): Promise<Set<string>> {
  const cwd = realPath(root);
  const stop = new AbortController();
  const run = compilerRunner(compiler, cwd, limits, stop.signal);
  const read = (configs: readonly string[], followReferences: boolean) =>
    mapInParallel(configs, (config) => readConfig(run, cwd, config, followReferences));
  try {
    // Git lists a path in a merge conflict once per side.
    const listed = [...new Set(tsconfigs)]
      .map((path) => join(cwd, path))
      .filter((path) => existsSync(path));
    const direct = await read(listed, true);
    const known = new Set(listed);
    const referenced = new Set(
      direct
        .flatMap(({ references }) => references.map(referencedConfig))
        .filter((path) => existsSync(path) && !known.has(path)),
    );
    const results = [...direct, ...(await read([...referenced], false))];
    for (const result of results)
      if (result.diagnostic !== null) diagnostics.push(result.diagnostic);
    return new Set(results.flatMap(({ files }) => files.map(realPath)));
  } finally {
    stop.abort();
  }
}
