import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDefaultConfig } from '../../src/services/config-service.js';

const CLI = path.resolve('src/cli/index.ts');
const TSX = createRequire(import.meta.url).resolve('tsx/cli');
const FIXTURES = path.resolve('tests/fixtures/spec-validate');

interface RecordedResult {
  exitCode: number;
  output: unknown;
}

const expected = JSON.parse(readFileSync(path.join(FIXTURES, 'expected.json'), 'utf8')) as Record<
  string,
  RecordedResult
>;
const specs = readdirSync(FIXTURES)
  .filter((name) => name.endsWith('.md'))
  .map((name) => path.basename(name, '.md'))
  .sort();

let parent: string;
let project: string;

beforeAll(() => {
  // The system temp folder can be a link, and the command reports the path it resolved.
  parent = realpathSync(mkdtempSync(path.join(tmpdir(), 'planr-spec-validate-')));
  project = path.join(parent, 'project.noindex');
  const config = createDefaultConfig('spec-validate');
  mkdirSync(path.join(project, '.planr'), { recursive: true });
  writeFileSync(path.join(project, '.planr', 'config.json'), JSON.stringify(config));
  for (const name of specs) {
    const dir = path.join(project, config.outputPaths.agile, 'specs', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, `${name}.md`),
      readFileSync(path.join(FIXTURES, `${name}.md`), 'utf8'),
    );
  }
});

afterAll(() => {
  rmSync(parent, { recursive: true, force: true });
});

function validate(specId: string): RecordedResult {
  const result = spawnSync(
    process.execPath,
    [TSX, CLI, '--project-dir', project, 'spec', 'validate', specId, '--json'],
    { cwd: project, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } },
  );
  if (result.status === null || result.stdout === '') {
    throw new Error(`spec validate ${specId} gave no result: ${result.error ?? result.stderr}`);
  }
  return {
    exitCode: result.status,
    output: JSON.parse(result.stdout.replaceAll(project, '<dir>')) as unknown,
  };
}

describe('recorded spec validate results', { timeout: 60_000 }, () => {
  it('has one recorded result for each software spec', () => {
    expect(Object.keys(expected).sort()).toEqual(specs);
  });

  it.each(specs)('%s keeps its exit code and output', (name) => {
    const specId = /^SPEC-\d+/u.exec(name)?.[0] ?? name;
    expect(validate(specId)).toEqual(expected[name]);
  });
});
