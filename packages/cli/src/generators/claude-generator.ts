import path from 'node:path';
import type { ArtifactCollection, GeneratedFile } from '../models/types.js';
import { CLAUDE_IMPORT } from '../services/instruction-file-service.js';
import { renderAgentsFile } from './agents-file.js';
import { BaseGenerator } from './base-generator.js';

/** Template that rendered CLAUDE.md before the guide moved to AGENTS.md; overrides of it are no longer read. */
export const RETIRED_CLAUDE_TEMPLATE = 'rules/claude/CLAUDE.md.hbs';

export class ClaudeGenerator extends BaseGenerator {
  getTargetName(): string {
    return 'claude';
  }

  async generate(_artifacts: ArtifactCollection): Promise<GeneratedFile[]> {
    const directory = this.config.outputPaths.claudeConfig;
    const agentsFile = await renderAgentsFile(this.config, directory, {
      host: 'claude',
      agile: this.includesAgile(),
      pipeline: this.includesPipeline(),
      implementationGuidance: this.includesAgile() ? await this.renderImplementationGuidance() : '',
    });
    return [
      ...agentsFile,
      {
        path: path.join(directory, 'CLAUDE.md'),
        content: `${CLAUDE_IMPORT}\n`,
        claudeImport: true,
      },
    ];
  }
}
