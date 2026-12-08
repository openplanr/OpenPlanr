import { escapeRegExp } from './escape-regexp.js';

const BEGIN_RE = (name: string) =>
  new RegExp(`^<!--\\s*##planr-${escapeRegExp(name)}:begin##[^>]*-->[ \\t]*$`, 'm');
const END_RE = (name: string) =>
  new RegExp(`^<!--\\s*##planr-${escapeRegExp(name)}:end##\\s*-->[ \\t]*$`, 'm');

function beginMarker(name: string): string {
  return `<!-- ##planr-${name}:begin## (managed by openplanr CLI; preserve hand-edits outside this block) -->`;
}

function endMarker(name: string): string {
  return `<!-- ##planr-${name}:end## -->`;
}

/**
 * Splice `newBlockContent` into `existing` between managed-block markers
 * identified by `markerName`.
 *
 * - Markers exist → replace only the content between them (markers kept).
 * - No markers (or orphan begin without end) → append at end with markers.
 * - Content outside markers is never modified.
 * - Idempotent: splicing the same content twice yields identical output.
 * - The block uses CRLF line endings when `existing` does.
 */
export function spliceManagedBlock(
  existing: string,
  markerName: string,
  newBlockContent: string,
): string {
  const beginMatch = BEGIN_RE(markerName).exec(existing);
  const endMatch = END_RE(markerName).exec(existing);

  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const wrappedBlock = [
    beginMarker(markerName),
    newBlockContent.trimEnd().replace(/\r?\n/gu, eol),
    endMarker(markerName),
  ].join(eol);

  if (beginMatch && endMatch && endMatch.index > beginMatch.index) {
    const before = existing.slice(0, beginMatch.index);
    const after = existing.slice(endMatch.index + endMatch[0].length);
    return `${before}${wrappedBlock}${after}`;
  }

  const trimmed = existing.trimEnd();
  if (trimmed.length === 0) return `${wrappedBlock}${eol}`;
  return `${trimmed}${eol}${eol}${wrappedBlock}${eol}`;
}

/** The text between `markerName`'s managed-block markers, or `undefined` when the block is absent. */
export function readManagedBlock(existing: string, markerName: string): string | undefined {
  const beginMatch = BEGIN_RE(markerName).exec(existing);
  const endMatch = END_RE(markerName).exec(existing);
  if (!beginMatch || !endMatch || endMatch.index <= beginMatch.index) return undefined;
  return existing.slice(beginMatch.index + beginMatch[0].length, endMatch.index);
}
