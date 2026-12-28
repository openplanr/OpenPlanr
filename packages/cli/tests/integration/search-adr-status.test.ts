import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureDir, writeFile } from '../../src/utils/fs.js';
import { createTestProject, type TestProject } from '../helpers/test-project.js';

const TSX = createRequire(import.meta.url).resolve('tsx/cli');
const CLI = resolve(import.meta.dirname, '../../src/cli/index.ts');

const RECORDS: Readonly<Record<string, string>> = {
  'ADR-001-section.md': '# ADR-001: Section\n\n## Status\n\nAccepted\n',
  'ADR-002-bullet.md': '# ADR-002: Bullet\n\n- Status: Accepted; superseded in part by ADR-003\n',
  'ADR-003-frontmatter.md':
    '---\nid: "ADR-003"\ntitle: "Frontmatter"\nstatus: "proposed"\n---\n\n- Status: Accepted\n',
  'ADR-005-emphasis.md': '# ADR-005: Emphasis\n\n## Status\n\n**Accepted** by the owner\n',
  'ADR-004-missing.md': '# ADR-004: Missing\n\nAccepted by nobody.\n',
};

let project: TestProject;

function found(...args: string[]): string[] {
  const result = spawnSync(
    process.execPath,
    [TSX, CLI, '--project-dir', project.dir, 'search', 'ADR-', '--type', 'adr', ...args],
    { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } },
  );
  expect(result.status, result.stderr).toBe(0);
  return [...result.stdout.matchAll(/^ {4}(ADR-\d+) {2}/gmu)].map((match) => match[1]);
}

describe('search --status over ADRs', () => {
  beforeAll(async () => {
    project = await createTestProject('search-adr-status');
    const adrs = join(project.dir, '.planr', 'adrs');
    await ensureDir(adrs);
    for (const [name, content] of Object.entries(RECORDS))
      await writeFile(join(adrs, name), content);
  });
  afterAll(() => project?.cleanup());

  it('matches the decision wherever the record keeps it', () => {
    expect(found()).toEqual(['ADR-001', 'ADR-002', 'ADR-003', 'ADR-004', 'ADR-005']);
    expect(found('--status', 'accepted')).toEqual(['ADR-001', 'ADR-002', 'ADR-005']);
    expect(found('--status', 'Proposed')).toEqual(['ADR-003']);
    expect(found('--status', 'done')).toEqual([]);
  });
});
