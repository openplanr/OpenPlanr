import { readFileSync } from 'node:fs';
import { type Command, Option } from 'commander';
import {
  bindGoal,
  closeGoal,
  type GoalHost,
  prepareGoal,
  stopGoal,
} from '../../services/goal/runtime.js';
import { toCliFailureEnvelope } from '../error-boundary.js';

async function reportGoal(action: () => unknown | Promise<unknown>) {
  try {
    process.stdout.write(`${JSON.stringify(await action())}\n`);
  } catch (error) {
    const failure = toCliFailureEnvelope(error, { code: 'E_GOAL_VERIFICATION' });
    process.stderr.write(`${failure.problem}\n`);
    process.exitCode = 1;
  }
}

export function registerGoalCommand(program: Command): void {
  const goal = program.command('goal').description('Prepare and verify a local goal');
  goal
    .command('prepare')
    .description('Freeze an approved plan, prove the checks and print the worker handoff')
    .requiredOption('--manifest <path>')
    .requiredOption('--state <path>')
    .option('--session <uuid>', 'Claude Code worker session UUID')
    .addOption(new Option('--host <host>').choices(['claude', 'codex']).default('claude'))
    .action((options: { manifest: string; state: string; session?: string; host: GoalHost }) =>
      reportGoal(() =>
        prepareGoal(
          program.opts<{ projectDir: string }>().projectDir,
          options.manifest,
          options.state,
          options.session,
          options.host,
        ),
      ),
    );
  goal
    .command('bind')
    .description('Bind a prepared Codex goal to the startup session')
    .requiredOption('--state <path>')
    .action((options: { state: string }) =>
      reportGoal(() => bindGoal(options.state, JSON.parse(readFileSync(0, 'utf8')))),
    );
  goal
    .command('stop')
    .description('Record verification for the bound Stop event')
    .requiredOption('--state <path>')
    .action((options: { state: string }) =>
      reportGoal(() => stopGoal(options.state, JSON.parse(readFileSync(0, 'utf8')))),
    );
  goal
    .command('close')
    .description('Verify the exact final patch after the worker exits')
    .requiredOption('--state <path>')
    .action((options: { state: string }) => reportGoal(() => closeGoal(options.state)));
}
