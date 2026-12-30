// Shared private run invariants. No engine execution or filesystem mutation policy lives here.
import { createHash } from 'node:crypto';
import { isAbsolute, sep } from 'node:path';
import { assertCredentialFreeText } from './context.mjs';
import { CREDENTIAL_FORMAT } from './credentials.mjs';
import { updateRunRecord } from './run-record.mjs';

const MAX_HANDOFF_TEXT = 4096;

export const MAX_CUSTODY_BYTES = 64 * 1024 * 1024;

export const MAX_CAPSULE_BYTES = 32 * 1024 * 1024;

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/u;

export const SHA256 = /^[a-f0-9]{64}$/u;

const RESULT_STATES = new Set(['completed', 'blocked', 'question']);

export class DelegateRunError extends Error {
  constructor(code, message, runId = null, details = null) {
    super(message);
    this.name = 'DelegateRunError';
    this.code = code;
    this.runId = runId;
    if (details) this.details = details;
  }
}

const RUN = Object.freeze(['runId']);
const APPROVED_INPUTS = Object.freeze({
  prepare: [
    'repositoryRoot',
    'engine',
    'model',
    'request',
    'scopePaths',
    'selectedFiles',
    'selectedPaths',
    'checks',
    'preparation',
  ],
  dispatch: [...RUN, 'reviewOnCompletion'],
  resume: [...RUN, 'answer', 'correction', 'reviewOnCompletion'],
  status: RUN,
  wait: RUN,
  recover: RUN,
  abandon: RUN,
  close: [...RUN, 'disposition'],
  cleanup: [...RUN, 'disposition'],
  'integrate review': RUN,
  'integrate apply': [...RUN, 'reviewedTip'],
  'integrate recover': [...RUN, 'resolution'],
});

/** Refuses every input that could change what the user approves, or approved, without saying so. */
export function requireApprovedInputs(action, input) {
  const allowed = APPROVED_INPUTS[action];
  if (action === 'prepare' && !input.engine)
    throw new DelegateRunError('E_DELEGATE_INPUT', 'A run prepared with `checks` needs `engine`.');
  // The CLI adds its own AbortSignal; JSON input cannot carry one.
  const { signal, ...named } = input;
  if (signal !== undefined && !(signal instanceof AbortSignal)) named.signal = signal;
  const refused = Object.keys(named).filter(
    (name) => named[name] !== undefined && !allowed?.includes(name),
  );
  if (allowed && !refused.length) return;
  throw new DelegateRunError(
    'E_DELEGATE_INPUT',
    allowed
      ? `A run prepared with \`checks\` does not take \`${refused.join('`, `')}\` at \`${action}\`.`
      : `A run prepared with \`checks\` does not take \`${action}\`.`,
    input.runId,
    { nextAction: allowed ? `Pass only ${allowed.join(', ')}.` : 'Follow `next` of the run.' },
  );
}

export function within(root, path) {
  return path === root || path.startsWith(`${root}${sep}`);
}

export function integrationPaths(paths) {
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > 64)
    throw new DelegateRunError(
      'E_DELEGATE_SCOPE',
      'Declare one to 64 integration boundary paths before dispatch.',
    );
  return [
    ...new Set(
      paths.map((path) => {
        if (
          typeof path !== 'string' ||
          !path ||
          path.includes('\\') ||
          path.includes('\0') ||
          isAbsolute(path) ||
          /^[A-Za-z]:/u.test(path) ||
          path.split('/').some((part) => !part || part === '.' || part === '..') ||
          path === '.git' ||
          path.startsWith('.git/')
        )
          throw new DelegateRunError(
            'E_DELEGATE_SCOPE',
            'Integration paths must be safe repository-relative paths.',
          );
        // Scope entries are literal prefixes; a glob would only fail later at review.
        const parts = path.split('/');
        const glob = parts.findIndex((part) => /[*?]/u.test(part));
        if (glob !== -1) {
          throw new DelegateRunError(
            'E_DELEGATE_SCOPE',
            glob > 0
              ? `Integration paths are literal path prefixes, not globs; use "${parts.slice(0, glob).join('/')}" instead of "${path}".`
              : `Integration paths are literal path prefixes, not globs; list the files or directories "${path}" should cover.`,
          );
        }
        return path;
      }),
    ),
  ].sort();
}

export function boundedText(value, label) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    Buffer.byteLength(value, 'utf8') > MAX_HANDOFF_TEXT ||
    CREDENTIAL_FORMAT.test(value)
  ) {
    throw new DelegateRunError(
      'E_DELEGATE_INPUT',
      `${label} must be nonempty, bounded, and free of credential material.`,
    );
  }
  assertCredentialFreeText(value, { code: 'E_DELEGATE_INPUT', label });
  return value;
}

export function sessionId(value) {
  return typeof value === 'string' && SESSION_ID.test(value) ? value : null;
}

export function timeout(value) {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || value < 1 || value > 4 * 3600000)
    throw new DelegateRunError(
      'E_DELEGATE_TIMEOUT',
      'Explicit deadline must be between 1 ms and 4 hours.',
    );
  return value;
}

export function hardLimit(value) {
  return timeout(value);
}

function destinationIdentity(destination) {
  if (!destination || typeof destination !== 'object') {
    throw new DelegateRunError('E_DELEGATE_PROFILE', 'Profile has no verified destination.');
  }
  const { classification, class: destinationClass, origin } = destination;
  const category = classification ?? destinationClass;
  if (typeof category !== 'string' || typeof origin !== 'string' || !origin) {
    throw new DelegateRunError('E_DELEGATE_PROFILE', 'Profile destination is incomplete.');
  }
  return { class: category, origin };
}

export function profileIdentity(prepared) {
  const name = prepared?.profile?.name;
  const backend = prepared?.profile?.kind;
  if (typeof name !== 'string' || !name || typeof backend !== 'string' || !backend) {
    throw new DelegateRunError('E_DELEGATE_PROFILE', 'Profile identity is incomplete.');
  }
  if (
    typeof prepared.adapter?.run !== 'function' ||
    typeof prepared.adapter?.resume !== 'function'
  ) {
    throw new DelegateRunError(
      'E_DELEGATE_CAPABILITY',
      'Profile adapter must run and resume exactly.',
    );
  }
  return {
    name,
    backend,
    destination: destinationIdentity(prepared.destination),
    enrollmentId:
      prepared.profile.recordDigest ??
      createHash('sha256').update(JSON.stringify(prepared.profile)).digest('hex'),
  };
}

export function profileMatches(record, prepared) {
  const identity = profileIdentity(prepared);
  return (
    prepared.environment.every((name) => record.environment?.includes(name) ?? true) &&
    identity.name === record.profileName &&
    identity.backend === record.backend &&
    identity.enrollmentId === record.profileEnrollmentId &&
    identity.destination.class === record.destination.class &&
    identity.destination.origin === record.destination.origin
  );
}

function validQuestion(question) {
  if (
    !question ||
    typeof question !== 'object' ||
    typeof question.text !== 'string' ||
    !question.text.trim() ||
    Buffer.byteLength(question.text, 'utf8') > MAX_HANDOFF_TEXT ||
    CREDENTIAL_FORMAT.test(question.text) ||
    (question.options !== undefined &&
      (!Array.isArray(question.options) ||
        question.options.length > 12 ||
        question.options.some(
          (option) =>
            typeof option !== 'string' ||
            Buffer.byteLength(option, 'utf8') > 256 ||
            CREDENTIAL_FORMAT.test(option),
        )))
  )
    return false;
  return true;
}

export function resultShape(result, expectedSessionId = null) {
  if (!result || typeof result !== 'object' || !RESULT_STATES.has(result.status)) return null;
  const exactId = sessionId(result.sessionId);
  if (
    (!exactId && (result.status !== 'blocked' || result.sessionId != null)) ||
    (expectedSessionId && exactId !== expectedSessionId)
  )
    return null;
  if (
    typeof result.summary !== 'string' ||
    Buffer.byteLength(result.summary, 'utf8') > MAX_HANDOFF_TEXT
  ) {
    return null;
  }
  if (CREDENTIAL_FORMAT.test(result.summary)) return null;
  if (result.status === 'blocked' && !result.summary.trim()) return null;
  if (result.status === 'question' && !validQuestion(result.question)) return null;
  if (
    (result.checks !== undefined && !Array.isArray(result.checks)) ||
    (result.issues !== undefined && !Array.isArray(result.issues))
  )
    return null;
  return { ...result, sessionId: exactId };
}

export async function blocked(runId, directory, code, message, session = null) {
  return updateRunRecord(
    runId,
    {
      status: 'blocked',
      activePid: null,
      backendSessionId: session,
      diagnostic: { code, message },
    },
    { directory },
  );
}
