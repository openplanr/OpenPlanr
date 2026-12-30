import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Command, Option } from 'commander';
import {
  bindGoal,
  closeGoal,
  type GoalHost,
  prepareGoal,
  stopGoal,
} from '../../services/goal/runtime.js';
import {
  cancelSessionGoal,
  goalStatus,
  handleGoalHook,
  prepareSessionGoal,
  startGoal,
} from '../../services/goal/session.js';
import { defaultGoalHome } from '../../services/goal/session-store.js';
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

const stdinJson = (): unknown => JSON.parse(readFileSync(0, 'utf8'));

export function registerGoalCommand(program: Command): void {
  const goal = program.command('goal').description('Prepare and verify a local goal');
  const projectDir = () => program.opts<{ projectDir: string }>().projectDir;
  goal
    .command('start')
    .description('Create the goal directory for a Claude Code session')
    .requiredOption('--session <uuid>', 'Claude Code session id')
    .action((options: { session: string }) =>
      reportGoal(() =>
        startGoal({ cwd: projectDir(), session: options.session, home: defaultGoalHome() }),
      ),
    );
  goal
    .command('prepare')
    .description('Freeze the goal checks after proving them, and print the worker handoff')
    .option(
      '--manifest <path>',
      'manifest file; with --session it defaults to manifest.json in the goal directory',
    )
    .option('--state <path>', 'operator state file, for a prepared operator run')
    .option('--session <uuid>', 'Claude Code worker session UUID')
    .addOption(new Option('--host <host>').choices(['claude', 'codex']).default('claude'))
    .action((options: { manifest?: string; state?: string; session?: string; host: GoalHost }) =>
      reportGoal(() => {
        if (options.state) {
          if (!options.manifest) throw new Error('--state requires --manifest');
          return prepareGoal(
            projectDir(),
            options.manifest,
            options.state,
            options.session,
            options.host,
          );
        }
        if (!options.session) throw new Error('goal prepare requires --session or --state');
        return prepareSessionGoal({
          session: options.session,
          home: defaultGoalHome(),
          manifest: options.manifest
            ? JSON.parse(readFileSync(options.manifest, 'utf8'))
            : undefined,
        });
      }),
    );
  goal
    .command('hook')
    .description('Handle a Claude Code hook event for the session goal')
    .action(() =>
      reportGoal(() => {
        const event = stdinJson();
        const state = process.env.OPENPLANR_GOAL_STATE;
        const plugin = process.env.CLAUDE_PLUGIN_ROOT;
        if (!state) {
          return handleGoalHook(event, {
            home: defaultGoalHome(),
            cli: plugin ? join(plugin, 'bin', 'openplanr') : undefined,
          });
        }
        const stop =
          typeof event === 'object' &&
          event !== null &&
          'hook_event_name' in event &&
          event.hook_event_name === 'Stop';
        return stop ? stopGoal(state, event) : {};
      }),
    );
  goal
    .command('status')
    .description('Show the session goal and whether the checkout still matches its close')
    .requiredOption('--session <uuid>')
    .option('--verify', 'rerun the frozen checks on the current checkout')
    .action((options: { session: string; verify?: boolean }) =>
      reportGoal(() =>
        goalStatus({
          session: options.session,
          home: defaultGoalHome(),
          verify: Boolean(options.verify),
        }),
      ),
    );
  goal
    .command('cancel')
    .description('Cancel the session goal')
    .requiredOption('--session <uuid>')
    .action((options: { session: string }) =>
      reportGoal(() => cancelSessionGoal({ session: options.session, home: defaultGoalHome() })),
    );
  goal
    .command('bind')
    .description('Bind a prepared Codex goal to the startup session')
    .requiredOption('--state <path>')
    .action((options: { state: string }) => reportGoal(() => bindGoal(options.state, stdinJson())));
  goal
    .command('stop')
    .description('Record verification for the bound Stop event')
    .requiredOption('--state <path>')
    .action((options: { state: string }) => reportGoal(() => stopGoal(options.state, stdinJson())));
  goal
    .command('close')
    .description('Verify the exact final patch after the worker exits')
    .requiredOption('--state <path>')
    .action((options: { state: string }) => reportGoal(() => closeGoal(options.state)));
}
