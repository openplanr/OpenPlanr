import type { ArtifactCollection, GeneratedFile } from '../models/types.js';
import { renderAgentsFile } from './agents-file.js';
import { BaseGenerator } from './base-generator.js';

export class CodexGenerator extends BaseGenerator {
  getTargetName(): string {
    return 'codex';
  }

  async generate(_artifacts: ArtifactCollection): Promise<GeneratedFile[]> {
    return renderAgentsFile(this.config, this.config.outputPaths.codexConfig, {
      host: 'codex',
      agile: this.includesAgile(),
      pipeline: this.includesPipeline(),
      implementationGuidance: this.includesAgile() ? await this.renderImplementationGuidance() : '',
    });
  }
}
