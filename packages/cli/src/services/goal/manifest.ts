import type { z } from 'zod';
import { type SessionManifest, sessionManifestSchema } from './session-store.js';

type Issue = z.core.$ZodIssue;

const VALUE_LIMIT = 80;
// The CLI prints at most 1000 characters of an error.
const LIST_LIMIT = 700;
const KEYS_LIMIT = 300;

/** A manifest that is not valid JSON or does not match its schema; one problem per line. */
export class ManifestFormatError extends Error {}

function shown(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > VALUE_LIMIT ? `${text.slice(0, VALUE_LIMIT)}...` : text;
}

function fieldName(path: readonly PropertyKey[]): string {
  return path.reduce<string>((name, part) => {
    if (typeof part === 'number') return `${name}[${part}]`;
    const key = String(part);
    if (!/^\w+$/u.test(key)) return `${name}[${shown(key)}]`;
    return name ? `${name}.${key}` : key;
  }, '');
}

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  return path.reduce<unknown>(
    (value, part) =>
      typeof value === 'object' && value !== null ? Reflect.get(value, part) : undefined,
    input,
  );
}

/** The leading texts whose total length stays within `limit`, always at least one. */
function fitting(texts: string[], limit: number): string[] {
  let length = 0;
  const end = texts.findIndex((text, index) => {
    length += text.length;
    return index > 0 && length > limit;
  });
  return end === -1 ? texts : texts.slice(0, end);
}

function problem(input: unknown, issue: Issue): string {
  const field = (path: readonly PropertyKey[]) => fieldName(path) || 'the manifest';
  if (issue.code === 'unrecognized_keys') {
    const many = issue.keys.length > 1;
    const keys = fitting(issue.keys.map(shown), KEYS_LIMIT);
    const hidden = issue.keys.length - keys.length;
    const list = `${keys.join(', ')}${hidden ? ` and ${hidden} more` : ''}`;
    return `${field(issue.path)} has the unknown key${many ? 's' : ''} ${list}: remove ${many ? 'them' : 'it'}`;
  }
  if (issue.code === 'invalid_key') {
    const rule = issue.issues[0]?.message ?? issue.message;
    return `${field(issue.path.slice(0, -1))} has the key ${shown(issue.path.at(-1))}: ${rule}`;
  }
  const value = valueAt(input, issue.path);
  const found = value === undefined ? 'is missing' : `is ${shown(value)}`;
  return `${field(issue.path)} ${found}: ${issue.message}`;
}

function listed(problems: string[]): string {
  const unique = [...new Set(problems)];
  const lines = fitting(unique, LIST_LIMIT);
  const hidden = unique.length - lines.length;
  return [...lines, ...(hidden ? [`and ${hidden} more`] : [])]
    .map((line) => `- ${line}`)
    .join('\n');
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = (error as Error).message.replace(/\s+/gu, ' ');
    throw new ManifestFormatError(`- manifest.json is not valid JSON: ${reason}`);
  }
}

/** Parses a goal manifest given as JSON text or as an already parsed value. */
export function parseManifest(source: { text: string } | { value: unknown }): SessionManifest {
  const input = 'text' in source ? parseJson(source.text) : source.value;
  const parsed = sessionManifestSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new ManifestFormatError(listed(parsed.error.issues.map((issue) => problem(input, issue))));
}
