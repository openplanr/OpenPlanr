import type { Command } from 'commander';
import { migrateIds } from '../../../lib/id-storage.mjs';
import { getArtifactDir } from '../../services/artifact-service.js';
import { loadConfig } from '../../services/config-service.js';
import { display } from '../../utils/logger.js';

const types = ['backlog', 'epic', 'feature', 'story', 'task', 'quick', 'sprint'] as const;

export function registerIdsCommand(program: Command) {
  program
    .command('ids')
    .description('Manage artifact ID reservations')
    .command('migrate')
    .description('Preview or apply an ID storage change for one artifact folder')
    .requiredOption('--type <artifact>', types.join(', '))
    .requiredOption('--to <format>', 'compact or legacy')
    .option('--dry-run', 'Inspect reservations and print the inventory fingerprint')
    .option('--apply <fingerprint>', 'Apply the matching preview with all writers stopped')
    .action(async (options: { type: string; to: string; dryRun?: boolean; apply?: string }) => {
      const type = types.find((value) => value === options.type);
      if (!type)
        throw new Error(`Unknown artifact type: ${options.type}. Choose ${types.join(', ')}.`);
      if (options.to !== 'compact' && options.to !== 'legacy')
        throw new Error(`Unknown ID format: ${options.to}. Choose compact or legacy.`);
      if (Boolean(options.dryRun) === (options.apply !== undefined))
        throw new Error('Choose --dry-run or --apply <fingerprint>.');
      const project = program.opts().projectDir as string;
      const config = await loadConfig(project);
      const agile = config.outputPaths.agile.replaceAll('\\', '/');
      if (!agile || agile.split('/').includes('..'))
        throw new Error(`Unsafe agile output path: ${agile}`);
      const result = await migrateIds(
        project,
        getArtifactDir(config, type),
        config.idPrefix[type],
        options.to,
        options.apply,
      );
      display.line(JSON.stringify(result, null, 2));
    });
}
