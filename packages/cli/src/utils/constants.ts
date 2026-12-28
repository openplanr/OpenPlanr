import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI_COMMAND, PLANNING_FOLDER } from '../../lib/names.mjs';
import type { ArtifactType } from '../models/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export { CLI_COMMAND, PLANNING_FOLDER };

export const CONFIG_FILENAME = `${PLANNING_FOLDER}/config.json`;

export const DEFAULT_AGILE_DIR = PLANNING_FOLDER;
export const DEFAULT_CURSOR_RULES_DIR = '.cursor/rules';

export const ARTIFACT_DIRS = {
  epics: 'epics',
  features: 'features',
  stories: 'stories',
  tasks: 'tasks',
  quick: 'quick',
  backlog: 'backlog',
  sprints: 'sprints',
  adrs: 'adrs',
  checklists: 'checklists',
} as const;

export const ID_PREFIXES = {
  epic: 'EPIC',
  feature: 'FEAT',
  story: 'US',
  task: 'TASK',
  quick: 'QT',
  backlog: 'BL',
  sprint: 'SPRINT',
  adr: 'ADR',
} as const;

export const VALID_STATUSES: Partial<Record<ArtifactType, readonly string[]>> = {
  epic: ['planning', 'in-progress', 'done'],
  feature: ['planning', 'in-progress', 'done'],
  story: ['planning', 'in-progress', 'done'],
  task: ['pending', 'in-progress', 'done'],
  quick: ['pending', 'in-progress', 'done'],
  backlog: ['open', 'closed', 'promoted'],
  sprint: ['planned', 'active', 'closed'],
};

/** True when `status` is allowed for `type`, or when the type has no enforced vocabulary. */
export function isValidStatus(type: ArtifactType, status: string): boolean {
  const allowed = VALID_STATUSES[type];
  return !allowed || allowed.includes(status);
}

export function getTemplatesDir(): string {
  return path.resolve(__dirname, '..', 'templates');
}

/** Root of the installed CLI package. */
export function getPackageRoot(): string {
  return path.resolve(__dirname, '..', '..');
}
