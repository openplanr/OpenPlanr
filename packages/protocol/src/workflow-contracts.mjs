// @ts-check
/**
 * Reads the Markdown body of a workflow spec: its sections and the one YAML block under
 * "## Workflow". Returns text; the caller parses the YAML.
 *
 * This is not a Markdown parser. It accepts plain Markdown: a wanted heading written exactly as
 * "## Name", other headings at the start of their line, code blocks on lines of their own, and no
 * line that starts with HTML outside them. Beside the workflow, a code block needs a plain label.
 */

/** The marker of a quote or a list item. */
const MARKER = String.raw`(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))[ \t]*`;
const HEADING = new RegExp(`^( {0,3}|[ \\t]*(?:${MARKER})+)(#{1,6})(?:[ \\t]+(.*))?$`, 'su');
const UNDERLINE = /^(?: {0,3}|[ \t]*>[ \t>]*)(=+|-+)[ \t]*$/u;
const LEADING_MARKERS = new RegExp(`^[ \\t]*(?:${MARKER})*`, 'u');
const FENCE = new RegExp(`^([ \\t]*)((?:${MARKER})*)(\`{3,}|~{3,})(.*)$`, 'su');
const CLOSING_FENCE = /^([ \t]*)(`{3,}|~{3,})[ \t]*$/u;
const HTML = new RegExp(
  `^[ \\t]*(?:${MARKER})*<(?:[!?]|/?[a-z][a-z0-9-]*(?:[\\s/>]|$))|<!--`,
  'iu',
);
const BLANK = /^[ \t]*$/u;
const QUOTED_BLANK = /^[ \t>]*$/u;
const PLAIN_LABEL = /^[a-z0-9+#._-]+(?:[ \t]|$)/iu;

/** A code block that opens on this line, or null. */
function openFence(line) {
  const [, indent, container, marker, rest] = FENCE.exec(line) ?? [];
  // A backtick fence cannot have a backtick in its info string: that line is inline code.
  if (!marker || (marker[0] === '`' && rest.includes('`'))) return null;
  const opening = line.trimEnd();
  if (container) {
    return {
      problem: `The code block "${opening}" starts behind a list or quote marker; start it on its own line.`,
    };
  }
  const uneven = `The code block "${opening}" needs the same indent on every line.`;
  return {
    opening,
    indent,
    info: rest.replace(/^[ \t]+|[ \t]+$/gu, ''),
    unclosed: `The code block that starts with "${opening}" is never closed.`,
    /** An indented block may stand in a list, which ends it at the first line with less indent. */
    closesAt(text) {
      if (indent && !BLANK.test(text) && !text.startsWith(indent)) return { problem: uneven };
      const [, spaces, run] = CLOSING_FENCE.exec(text.slice(indent.length)) ?? [];
      if (run?.[0] !== marker[0] || run.length < marker.length) return false;
      if (indent && spaces) return { problem: uneven };
      return /^ {0,3}$/u.test(spaces);
    },
  };
}

/** The heading on this line, or null. `source` is null for a form that a list or quote can change. */
function headingAt(line, paragraph) {
  const [, prefix, hashes, text = ''] = HEADING.exec(line) ?? [];
  if (hashes) {
    const source = prefix ? null : line.replace(/(?<![ \t])[ \t]+$/u, '');
    const title = text.replace(/(?:^|[ \t]+)#+[ \t]*$/u, '').trim();
    return { level: hashes.length, titles: [title], source, hint: '' };
  }
  const above = paragraph.at(-1);
  if (!above || !UNDERLINE.test(line)) return null;
  const title = above.replace(LEADING_MARKERS, '').trim() || above;
  const isRule = !line.includes('=');
  return {
    level: isRule ? 2 : 1,
    titles: [title, paragraph.join(' ')],
    source: null,
    hint: isRule ? ' If the dashes are meant as a line, leave a blank line above them.' : '',
  };
}

/** What begins on this line outside a code block, and the text above the next line. */
function startAt(line, paragraph) {
  const fence = openFence(line);
  if (fence) return { problem: fence.problem, fence, paragraph: [] };
  if (HTML.test(line)) {
    return { problem: `The line "${line}" has HTML; remove it or put it in a code block.` };
  }
  const heading = headingAt(line, paragraph);
  if (heading || QUOTED_BLANK.test(line)) return { heading, paragraph: [] };
  paragraph.push(line);
  return { paragraph };
}

/** Finds headings and code blocks, up to the first line that it cannot be sure of. */
function scanLines(body) {
  const lines = body.split(/\r?\n/u);
  const headings = [];
  const fences = [];
  const stop = (problem) => ({ lines, headings, fences, problem });
  let open = null;
  let paragraph = [];
  for (const [index, line] of lines.entries()) {
    if (open?.closesAt) {
      const closed = open.closesAt(line);
      if (typeof closed === 'object') return stop(closed.problem);
      if (closed) {
        open.end = index;
        open = null;
      }
      continue;
    }
    const found = startAt(line, paragraph);
    if (found.problem) return stop(found.problem);
    if (found.fence) fences.push(Object.assign(found.fence, { start: index }));
    if (found.heading) headings.push({ line: index, ...found.heading });
    open = found.fence;
    paragraph = found.paragraph;
  }
  return stop(open?.unclosed);
}

/** Markdown also ends a line at a lone carriage return, so nothing from that line on is sure. */
function scanMarkdown(body) {
  const [before, ...after] = body.split(/\r(?!\n)/u);
  if (after.length === 0) return scanLines(body);
  const start = before.lastIndexOf('\n') + 1;
  return {
    ...scanLines(before.slice(0, start)),
    problem: `The line that starts with "${before.slice(start)}" has a carriage return without a line feed.`,
  };
}

/**
 * Whether a heading may show the same words as the name. Only letters and digits count. An entity,
 * and all that follows the text of a link, may stand for anything.
 */
function readsLike(title, name) {
  const bare = (text) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]|\p{DI}/gu, '');
  const [first, ...parts] = title
    .replace(/<(?:"[^"]*"|'[^']*'|[^'"<>])*>/gu, '')
    .replace(/(?:\][([]|\[\^).*/su, '&link;')
    .split(/&#?\w+;/u)
    .map(bare);
  const words = bare(name);
  const last = parts.pop();
  if (last === undefined) return first === words;
  let end = words.startsWith(first) ? first.length : Number.POSITIVE_INFINITY;
  for (const part of parts) {
    const start = words.indexOf(part, end);
    end = start < 0 ? Number.POSITIVE_INFINITY : start + part.length;
  }
  return words.endsWith(last) && end + last.length <= words.length;
}

/** The lines of the section with this heading, or what makes them unsure. */
function findSection({ lines, headings, problem }, name) {
  const form = `## ${name}`;
  const rewrite = (text, { hint }) => ({
    problem: `Write the heading "${text}" in this form, at the start of its line.${hint}`,
  });
  const main = headings.filter(({ level }) => level <= 2);
  const other = main.find(
    ({ source, titles }) => source !== form && titles.some((title) => readsLike(title, name)),
  );
  if (other) return rewrite(form, other);
  const found = main.filter(({ source }) => source === form);
  if (found.length === 0) return { problem: problem ?? `There is no "${form}" section.` };
  const [{ line }] = found;
  const next = main.find((heading) => heading.line > line);
  if (next && !next.source) return rewrite(`${'#'.repeat(next.level)} ${next.titles[0]}`, next);
  if (!next && problem) return { problem };
  return { start: line + 1, end: next?.line ?? lines.length, count: found.length };
}

/** @type {typeof import('./workflow-contracts.d.mts').readSection} */
export function readSection(body, heading) {
  const document = scanMarkdown(body);
  const { start, end, problem } = findSection(document, heading);
  if (problem) return null;
  return document.lines
    .slice(start, end)
    .join('\n')
    .replace(/^(?:[ \t]*\n)+/u, '')
    .trimEnd();
}

/** @type {typeof import('./workflow-contracts.d.mts').readWorkflowBlock} */
export function readWorkflowBlock(body) {
  const document = scanMarkdown(body);
  const { start, end, count, problem } = findSection(document, 'Workflow');
  if (document.problem ?? problem) return { problem: document.problem ?? problem };
  if (count > 1) return { problem: `There are ${count} "## Workflow" sections; expected one.` };
  const [block, ...more] = document.fences.filter(
    ({ info, start: line }) =>
      (!PLAIN_LABEL.test(info) || /ya?ml/iu.test(info)) && line >= start && line < end,
  );
  const refuse = (what) => ({ problem: `The "## Workflow" section has ${what}` });
  if (!block) return refuse('no yaml code block; expected one.');
  if (more.length > 0) {
    const openings = [block, ...more].map(({ opening }) => `"${opening}"`).join(', ');
    return refuse(
      `more than one code block that could be the workflow: ${openings}. Label any other block, for example "\`\`\`text".`,
    );
  }
  if (block.info !== 'yaml' || !/^ {0,3}$/u.test(block.indent)) {
    return refuse(`the code block "${block.opening}"; expected "\`\`\`yaml".`);
  }
  const yaml = document.lines
    .slice(block.start + 1, block.end)
    .map((line) => (line.startsWith(block.indent) ? line.slice(block.indent.length) : ''))
    .join('\n');
  return { yaml };
}
