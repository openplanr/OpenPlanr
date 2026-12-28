// @ts-check
/**
 * Reads the Markdown body of a workflow spec: its sections and the one YAML block under
 * "## Workflow". Returns text; the caller parses the YAML.
 *
 * This is not a Markdown parser. It reads plain headings and code blocks, and refuses what may look
 * different on the page: a code block behind a list or quote marker, HTML that stays open or touches
 * a heading or code block, a lone carriage return, an underlined, indented or quoted heading at the
 * edge of the section, and a second block that could be the workflow.
 */

/** The marker of a quote or a list item. */
const MARKER = String.raw`(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))[ \t]*`;
const HEADING = new RegExp(`^( {0,3}|[ \\t]*(?:${MARKER})+)(#{1,6})(?:[ \\t]+(.*))?$`, 'su');
const UNDERLINE = new RegExp(`^(?: {0,3}|[ \\t]*(?:${MARKER})+)(=+|-+)[ \\t]*$`, 'u');
const LEADING_MARKERS = new RegExp(`^[ \\t]*(?:${MARKER})*`, 'u');
const FENCE = new RegExp(`^([ \\t]*)((?:${MARKER})*)(\`{3,}|~{3,})(.*)$`, 'su');
const CLOSING_FENCE = /^([ \t]*)(`{3,}|~{3,})[ \t]*$/u;
const HTML_LINE = new RegExp(`^[ \\t]*(?:${MARKER})*</?[a-z][a-z0-9-]*(?:[\\s/>]|$)`, 'iu');
const BLANK = /^[ \t]*$/u;
const RAW_TAGS = ['pre', 'script', 'style', 'textarea'];
/**
 * HTML that hides its content or shows it as raw text, also across blank lines. It is skipped when
 * its first line has the form in `skips`, and refused otherwise.
 */
const RAW_HTML = [
  { opens: /<!--/u, closes: '-->', skips: /^<!--/u },
  ...RAW_TAGS.map((tag) => ({
    opens: new RegExp(`<${tag}(?=[\\s/>]|$)`, 'u'),
    closes: `</${tag}>`,
    skips: new RegExp(`^<${tag}(?:[ \\t>]|$)`, 'u'),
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

/** Markdown ends a raw tag at the closing tag of any of them, a browser only at its own. */
function mismatchedClose(line, closes) {
  const text = line.toLowerCase();
  const others = RAW_TAGS.map((tag) => `</${tag}>`).filter((close) => close !== closes);
  if (closes === '-->' || !others.some((close) => text.includes(close))) return null;
  return { problem: `The line "${line}" has a closing tag that does not match the open HTML.` };
}

/** Raw HTML that is still open at the end of this line, or null. */
function openRawHtml(line) {
  const text = line.toLowerCase();
  for (const { opens, closes, skips } of RAW_HTML) {
    const close = text.lastIndexOf(closes);
    const start = text.slice(close + 1).search(opens);
    if (start < 0) continue;
    if (close >= 0 || !skips?.test(text))
      return { problem: `The line "${line}" leaves HTML open.` };
    const mismatch = mismatchedClose(line, closes);
    if (mismatch) return mismatch;
    return {
      unclosed: `The HTML that starts at "${line}" is never closed.`,
      closesAt(last) {
        const closed = last.toLowerCase().includes(closes);
        if (closes === '-->' && !closed) return false;
        const nested = openRawHtml(last) && { problem: `The line "${last}" leaves HTML open.` };
        return mismatchedClose(last, closes) ?? nested ?? closed;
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
  const title = above.replace(LEADING_MARKERS, '').trim();
  if (!title || !UNDERLINE.test(line)) return null;
  const level = line.includes('=') ? 1 : 2;
  const hint =
    level === 2 ? ' If the dashes are meant as a line, leave a blank line above them.' : '';
  return { level, title, plain: false, hint };
}

/** What begins on this line outside a code block: a code block, raw HTML, a heading or text. */
function startAt(line, above, inHtml) {
  const fence = openFence(line);
  const open = fence ?? openRawHtml(line);
  const heading = open ? null : headingAt(line, above);
  const glued = inHtml && (open || heading);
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
      ? `Write the heading "${'#'.repeat(heading.level)} ${heading.title}" in this form, at the start of its line.${heading.hint ?? ''}`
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
    ({ info, start: line }) => (!info || /ya?ml/iu.test(info)) && line >= start && line < end,
  );
  const [block] = blocks;
  const refuse = (what) => ({ problem: `The "## Workflow" section has ${what}` });
  if (!block) return refuse('no yaml code block; expected one.');
  if (blocks.length > 1) {
    const openings = blocks.map(({ opening }) => `"${opening}"`).join(', ');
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
