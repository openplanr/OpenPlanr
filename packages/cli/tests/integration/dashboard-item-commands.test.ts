import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type PlanningModelNode,
  planningContinuation,
} from '../../../../apps/dashboard/src/features/planning/planning-model.js';
import { ensureDir, writeFile } from '../../src/utils/fs.js';
import { createTestProject, type TestProject } from '../helpers/test-project.js';

const TSX = createRequire(import.meta.url).resolve('tsx/cli');
const CLI = resolve(import.meta.dirname, '../../src/cli/index.ts');

const CREATE: readonly (readonly string[])[] = [
  ['epic', 'create', 'Sample epic'],
  ['feature', 'create', 'Sample feature', '--epic', 'EPIC-001'],
  ['story', 'create', 'Sample story', '--feature', 'FEAT-001'],
  ['task', 'create', 'Sample task', '--feature', 'FEAT-001'],
  ['quick', 'create', 'Sample quick'],
  ['backlog', 'add', 'Sample backlog'],
  ['sprint', 'create', 'Sample sprint'],
  ['spec', 'create', 'Sample spec'],
];
const RECORDS: Readonly<Record<string, string>> = {
  'adrs/ADR-001-sample.md': '---\nid: "ADR-001"\ntitle: "Sample ADR"\nstatus: "accepted"\n---\n',
  'specs/SPEC-001-sample-spec/stories/US-001-scoped.md':
    '---\nid: "US-001"\ntitle: "Scoped story"\nspecId: "SPEC-001"\nstatus: "pending"\n---\n',
  'specs/SPEC-001-sample-spec/tasks/T-001-scoped.md':
    '---\nid: "T-001"\ntitle: "Scoped task"\nspecId: "SPEC-001"\nstoryId: "US-001"\nstatus: "pending"\n---\n',
};

let project: TestProject;
let nodes: readonly PlanningModelNode[];

function run(args: readonly string[]) {
  return spawnSync(process.execPath, [TSX, CLI, '--project-dir', project.dir, ...args], {
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
}

describe('commands the dashboard copies for an item', { timeout: 60_000 }, () => {
  beforeAll(async () => {
    project = await createTestProject('dashboard-item-commands');
    for (const args of CREATE) {
      const result = run(args);
      expect(result.status, `${args.join(' ')}\n${result.stdout}${result.stderr}`).toBe(0);
    }
    for (const [name, content] of Object.entries(RECORDS)) {
      const path = join(project.dir, '.planr', name);
      await ensureDir(join(path, '..'));
      await writeFile(path, content);
    }
    nodes = JSON.parse(run(['graph', '--json']).stdout).nodes;
  }, 60_000);
  afterAll(() => project?.cleanup());

  it('ships a task, shows an item, and offers nothing where no command returns the item', () => {
    expect(Object.fromEntries(nodes.map((node) => [node.id, planningContinuation(node)]))).toEqual({
      'EPIC-001': 'openplanr epic show EPIC-001',
      'FEAT-001': 'openplanr feature show FEAT-001',
      'US-001': 'openplanr story show US-001',
      'TASK-001': '/planr:ship TASK-001',
      'QT-001': 'openplanr quick show QT-001',
      'BL-001': 'openplanr backlog show BL-001',
      'SPRINT-001': 'openplanr sprint show SPRINT-001',
      'SPEC-001': 'openplanr spec show SPEC-001',
      'SPEC-001/T-001': '/planr:ship SPEC-001/T-001',
      'SPEC-001/US-001': null,
      'ADR-001': null,
    });
  });

  it('prints the item with every copied show command', () => {
    const shown = nodes.flatMap((node) => {
      const command = planningContinuation(node);
      if (!command?.startsWith('openplanr ')) return [];
      const result = run(command.split(' ').slice(1));
      expect(result.status, `${command}\n${result.stderr}`).toBe(0);
      expect(result.stdout, command).toContain(node.id);
      expect(result.stdout, command).toContain(node.title);
      return [node.type];
    });
    expect(shown.toSorted()).toEqual(
      ['backlog', 'epic', 'feature', 'quick', 'spec', 'sprint', 'story'].toSorted(),
    );
  });
});
