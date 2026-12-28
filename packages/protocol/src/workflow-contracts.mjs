// @ts-check
/**
 * Reads the Markdown body of a workflow spec: its sections and the one YAML block under
 * "## Workflow". Returns text; the caller parses the YAML.
 *
 * This is not a Markdown parser. It reads plain headings and code blocks and refuses a form whose
 * rendering depends on more, so it never returns text that the rendered page shows differently.
 */

/** The marker of a quote or a list item. */
const MARKER = String.raw`(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))[ \t]*`;
const HEADING = new RegExp(`^( {0,3}|[ \\t]*(?:${MARKER})+)(#{1,6})(?:[ \\t]+(.*))?$`, 'su');
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/u;
const FENCE = new RegExp(`^([ \\t]*)((?:${MARKER})*)(\`{3,}|~{3,})(.*)$`, 'su');
const CLOSING_FENCE = /^([ \t]*)(`{3,}|~{3,})[ \t]*$/u;
const HTML_LINE = new RegExp(`^[ \\t]*(?:${MARKER})*</?[a-z][a-z0-9-]*(?:[\\s/>]|$)`, 'iu');
const BLANK = /^[ \t]*$/u;
/** HTML that hides its content or shows it as raw text, also across blank lines. */
const RAW_HTML = [
  { opens: /<!--/u, closes: '-->', skipped: true },
  ...['pre', 'script', 'style', 'textarea'].map((tag) => ({
    opens: new RegExp(`<${tag}(?=[\\s/>]|$)`, 'u'),
    closes: `</${tag}>`,
    skipped: true,
  })),
  { opens: /<\?/u, closes: '?>' },
  { opens: /<!\[cdata\[/u, closes: ']]>' },
  { opens: /<![a-z]/u, closes: '>' },
];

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

/** Raw HTML that is still open at the end of this line, or null. */
function openRawHtml(line) {
  const text = line.toLowerCase();
  for (const { opens, closes, skipped } of RAW_HTML) {
    const close = text.lastIndexOf(closes);
    const start = text.slice(close + 1).search(opens);
    if (start < 0) continue;
    if (!skipped || close >= 0 || start > 0)
      return { problem: `The line "${line}" leaves HTML open.` };
    return {
      unclosed: `The HTML that starts at "${line}" is never closed.`,
      closesAt(last) {
        if (!last.toLowerCase().includes(closes)) return false;
        return openRawHtml(last) ? { problem: `The line "${last}" leaves HTML open.` } : true;
      },
    };
  }
  return null;
}

/** The heading on this line, or null. `plain` is false for a form that a list or quote can change. */
function headingAt(line, above) {
  const [, prefix, hashes, text = ''] = HEADING.exec(line) ?? [];
  if (hashes) {
    const title = text.replace(/(?:^|[ \t]+)#+[ \t]*$/u, '').trim();
    return { level: hashes.length, title, plain: !prefix };
  }
  if (!above || !UNDERLINE.test(line)) return null;
  return { level: line.includes('=') ? 1 : 2, title: above.trim(), plain: false };
}

/** What begins on this line outside a code block: a code block, raw HTML, a heading or text. */
function startAt(line, above, inHtml) {
  const fence = openFence(line);
  const open = fence ?? openRawHtml(line);
  const heading = open ? null : headingAt(line, above);
  const glued = inHtml && (fence || heading);
  const text = open || heading || BLANK.test(line) ? '' : line;
  return {
    problem:
      open?.problem ?? (glued ? `The line "${line}" follows HTML without a blank line.` : null),
    fence,
    open,
    heading,
    text,
    isHtml: text !== '' && (inHtml || HTML_LINE.test(text)),
  };
}

/** Finds headings and code blocks, up to the first line that it cannot be sure of. */
function scanLines(body) {
  const lines = body.split(/\r?\n/u);
  const headings = [];
  const fences = [];
  const stop = (problem) => ({ lines, headings, fences, problem });
  let open = null;
  let inHtml = false;
  let above = '';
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
    const found = startAt(line, above, inHtml);
    if (found.problem) return stop(found.problem);
    if (found.fence) fences.push(Object.assign(found.fence, { start: index }));
    if (found.heading) headings.push({ line: index, ...found.heading });
    open = found.open;
    above = found.text;
    inHtml = found.isHtml;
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

/** Line ranges of every level-two section with this heading, each with what makes it unsure. */
function sectionRanges({ lines, headings, problem }, title) {
  const unclear = (heading) =>
    heading && !heading.plain
      ? `Write the heading "${'#'.repeat(heading.level)} ${heading.title}" in this form, at the start of its line.`
      : null;
  return headings
    .filter((heading) => heading.level === 2 && heading.title === title)
    .map((heading) => {
      const next = headings.find(({ line, level }) => line > heading.line && level <= 2);
      return {
        start: heading.line + 1,
        end: next?.line ?? lines.length,
        problem: unclear(heading) ?? (next ? unclear(next) : problem),
      };
    });
}

/** @type {typeof import('./workflow-contracts.d.mts').readSection} */
export function readSection(body, heading) {
  const document = scanMarkdown(body);
  const [range] = sectionRanges(document, heading);
  if (!range || range.problem) return null;
  return document.lines
    .slice(range.start, range.end)
    .join('\n')
    .replace(/^(?:[ \t]*\n)+/u, '')
    .trimEnd();
}

/** @type {typeof import('./workflow-contracts.d.mts').readWorkflowBlock} */
export function readWorkflowBlock(body) {
  const document = scanMarkdown(body);
  if (document.problem) return { problem: document.problem };
  const sections = sectionRanges(document, 'Workflow');
  const unsure = sections.find((section) => section.problem);
  if (unsure) return { problem: unsure.problem };
  if (sections.length !== 1) {
    return {
      problem:
        sections.length === 0
          ? 'There is no "## Workflow" section.'
          : `There are ${sections.length} "## Workflow" sections; expected one.`,
    };
  }
  const [{ start, end }] = sections;
  const blocks = document.fences.filter(
    (fence) => /^ya?ml\b/iu.test(fence.info) && fence.start >= start && fence.start < end,
  );
  const [block] = blocks;
  const refuse = (what) => ({ problem: `The "## Workflow" section has ${what}` });
  if (!block) return refuse('no yaml code block; expected one.');
  if (blocks.length > 1) {
    const openings = blocks.map(({ opening }) => `"${opening}"`).join(', ');
    return refuse(`more than one yaml code block: ${openings}.`);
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
