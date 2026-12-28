import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { validateJson } from '../../lib/json-schema.mjs';
import { parseMarkdown } from '../../src/utils/markdown.js';

const FIXTURES = path.resolve('tests/fixtures/workflow');
const SCHEMAS = path.resolve('lib/schemas/v1.26.0');
const HEADINGS = [
  'Context & Goal',
  'Workflow',
  'Rollback',
  'Scope Boundaries',
  'Acceptance Criteria',
];
const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const schema = (kind: string): unknown => readJson(path.join(SCHEMAS, `${kind}.schema.json`));

function readFixture(name: string): { data: Record<string, unknown>; content: string } {
  return parseMarkdown(readFileSync(path.join(FIXTURES, name), 'utf8'));
}

function blockOf(name: string): string {
  const blocks = [...readFixture(name).content.matchAll(/^```yaml\n(.*?)^```$/gmsu)];
  if (blocks.length !== 1) throw new Error(`${name} has ${blocks.length} yaml blocks, not one.`);
  return blocks[0][1];
}

describe('workflow fixtures', () => {
  it.each(['SPEC-001-monthly-invoice.md', 'SPEC-002-client-onboarding.md'])(
    '%s meets both contracts',
    (name) => {
      const { data, content } = readFixture(name);
      expect(validateJson(data, schema('workflow-spec'))).toEqual([]);
      expect(`${data.id}-${data.slug}.md`).toBe(name);
      const headings = [...content.matchAll(/^## (.+)$/gmu)].map(([, heading]) => heading);
      expect(headings.filter((heading) => HEADINGS.includes(heading))).toEqual(HEADINGS);
      expect(validateJson(parse(blockOf(name)), schema('workflow-definition'))).toEqual([]);
    },
  );

  it('refuses a second step with the same id', () => {
    const block = blockOf('SPEC-001-monthly-invoice.md');
    const repeated = block.replace('\n  read-rate:', '\n  read-cost:');
    expect(repeated).not.toBe(block);
    expect(() => parse(repeated)).toThrow(/Map keys must be unique/u);
  });

  it('keeps both contracts byte for byte', () => {
    const recorded = readJson(path.join(FIXTURES, 'contract-digests.json')) as Record<
      string,
      string
    >;
    expect(Object.keys(recorded)).toHaveLength(2);
    for (const [name, digest] of Object.entries(recorded)) {
      const bytes = readFileSync(path.join(SCHEMAS, name));
      expect(createHash('sha256').update(bytes).digest('hex'), name).toBe(digest);
    }
  });
});
