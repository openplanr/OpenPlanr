// @ts-check
/**
 * Reads the Markdown body of a workflow spec: its sections and the one YAML block under
 * "## Workflow". Returns text; the caller parses the YAML.
 */

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/u;
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/u;

/** Finds headings and code fences, ignoring whatever stands inside a fence. */
function scanMarkdown(body) {
  const lines = body.split(/\r?\n/u);
  const headings = [];
  const fences = [];
  let open = null;
  for (const [index, line] of lines.entries()) {
    const [, indent, marker, rest] = FENCE.exec(line) ?? [];
    if (open) {
      const closes =
        marker?.[0] === open.marker[0] && marker.length >= open.marker.length && !rest.trim();
      if (closes) {
        open.end = index;
        open = null;
      }
      continue;
    }
    // A backtick fence cannot have a backtick in its info string: that line is inline code.
    if (marker && !(marker[0] === '`' && rest.includes('`'))) {
      open = { start: index, end: null, indent: indent.length, marker, info: rest.trim() };
      fences.push(open);
      continue;
    }
    const [heading, hashes, text = ''] = HEADING.exec(line) ?? [];
    if (heading !== undefined) {
      const title = text.replace(/(?:^|[ \t]+)#+[ \t]*$/u, '').trim();
      headings.push({ line: index, level: hashes.length, title });
    }
  }
  return { lines, headings, fences };
}

/** Line ranges of every level-two section with this heading. */
function sectionRanges({ lines, headings }, title) {
  return headings
    .filter((heading) => heading.level === 2 && heading.title === title)
    .map(({ line }) => ({
      start: line + 1,
      end: headings.find((next) => next.line > line && next.level <= 2)?.line ?? lines.length,
    }));
}

/** @type {typeof import('./workflow-contracts.d.mts').readSection} */
export function readSection(body, heading) {
  const document = scanMarkdown(body);
  const [range] = sectionRanges(document, heading);
  if (!range) return null;
  return document.lines
    .slice(range.start, range.end)
    .join('\n')
    .replace(/^(?:[ \t]*\n)+/u, '')
    .trimEnd();
}

/** @type {typeof import('./workflow-contracts.d.mts').readWorkflowBlock} */
export function readWorkflowBlock(body) {
  const document = scanMarkdown(body);
  const unclosed = document.fences.find(({ end }) => end === null);
  if (unclosed) {
    const opening = `${unclosed.marker}${unclosed.info}`;
    return { problem: `The code block that starts with "${opening}" is never closed.` };
  }
  const sections = sectionRanges(document, 'Workflow');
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
    (fence) => fence.info === 'yaml' && fence.start >= start && fence.start < end,
  );
  if (blocks.length !== 1) {
    return {
      problem: `The "## Workflow" section has ${blocks.length === 0 ? 'no' : blocks.length} yaml code ${blocks.length === 0 ? 'block' : 'blocks'}; expected one.`,
    };
  }
  const [block] = blocks;
  const indent = new RegExp(`^ {0,${block.indent}}`, 'u');
  const yaml = document.lines
    .slice(block.start + 1, block.end)
    .map((line) => line.replace(indent, ''))
    .join('\n');
  return { yaml };
}
