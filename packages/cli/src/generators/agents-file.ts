import path from 'node:path';
import type { GeneratedFile, OpenPlanrConfig, TargetCLI } from '../models/types.js';
import { capabilityMapContext, readCapabilityMap } from '../services/capability-map-service.js';
import { renderTemplate } from '../services/template-service.js';

/** The generated skill and agent inventory, or an empty string on a checkout built without host packages. */
export async function renderCapabilityMap(
  prefix: string,
  includeAgents: boolean,
  templateOverrides: string | undefined,
  codexPrefix = '',
): Promise<string> {
  const map = readCapabilityMap();
  if (!map) return '';
  return renderTemplate(
    'rules/shared/capability-map.md.hbs',
    { ...capabilityMapContext(map, { prefix, includeAgents }), codexPrefix },
    templateOverrides,
  );
}

interface AgentsFileOptions {
  /** The host whose generator is writing; counted as configured even when absent from `config.targets`. */
  host: TargetCLI;
  agile: boolean;
  pipeline: boolean;
  implementationGuidance: string;
}

/**
 * The OpenPlanr blocks of AGENTS.md in `directory`, shared by every host that reads it.
 * Depends on the configured hosts plus `host`, so generators of configured hosts write the same bytes.
 */
export async function renderAgentsFile(
  config: OpenPlanrConfig,
  directory: string,
  { host, agile, pipeline, implementationGuidance }: AgentsFileOptions,
): Promise<GeneratedFile[]> {
  const targetPath = path.join(directory, 'AGENTS.md');
  const files: GeneratedFile[] = [];

  if (agile) {
    const content = await renderTemplate(
      'rules/codex/AGENTS.md.hbs',
      {
        projectName: config.projectName,
        agilePath: config.outputPaths.agile,
        date: new Date().toISOString().split('T')[0],
        implementationGuidance,
      },
      config.templateOverrides,
    );
    files.push({ path: targetPath, content, markerName: 'agile' });
  }

  if (pipeline) {
    const hosts = new Set([...config.targets, host]);
    const claude = hosts.has('claude');
    const prefix = claude ? '/planr:' : '$planr:';
    const codexPrefix = claude && hosts.has('codex') ? '$planr:' : '';
    const content = await renderTemplate(
      'rules/shared/host-native-guidance.md.hbs',
      {
        specInvocation: `${prefix}spec`,
        planInvocation: `${prefix}plan`,
        shipInvocation: `${prefix}ship`,
        codexPrefix,
      },
      config.templateOverrides,
    );
    const capabilityMap = await renderCapabilityMap(
      prefix,
      claude,
      config.templateOverrides,
      codexPrefix,
    );
    files.push({
      path: targetPath,
      content: capabilityMap ? `${content.trimEnd()}\n\n${capabilityMap}` : content,
      markerName: 'pipeline',
    });
  }

  return files;
}
