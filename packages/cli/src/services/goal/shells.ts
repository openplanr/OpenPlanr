import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const SHELL_TOOLS = new Set(['Bash', 'Monitor']);
const LAUNCH = /running in background with ID: ([\w-]+)/u;
const NOTIFICATION = /<task-id>([\w-]+)<\/task-id>\s*<tool-use-id>([\w-]+)<\/tool-use-id>/gu;

interface ShellRun {
  launched: number | null;
  ended: number | null;
}

type Entry = Record<string, unknown> & { timestamp?: string };

function entries(file: string): Entry[] {
  const lines = readFileSync(file, 'utf8').split('\n');
  const parsed: Entry[] = [];
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    try {
      parsed.push(JSON.parse(line) as Entry);
    } catch (error) {
      // The host may still be appending the last line.
      if (index < lines.length - 2) {
        throw new Error(
          `Transcript line ${index + 1} is not JSON: ${file}: ${(error as Error).message}`,
        );
      }
    }
  }
  return parsed;
}

function blocks(entry: Entry): Array<Record<string, unknown>> {
  const message = entry.message as { content?: unknown } | undefined;
  return Array.isArray(message?.content) ? (message.content as Array<Record<string, unknown>>) : [];
}

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value))
    return value.map((part) => text((part as { text?: unknown }).text)).join(' ');
  return '';
}

/** Background shells (Bash or Monitor) the session's transcripts record, with launch and end times. */
function shellRuns(transcript: string): Map<string, ShellRun> {
  const subagents = join(dirname(transcript), basename(transcript, '.jsonl'), 'subagents');
  const files = [
    transcript,
    ...(existsSync(subagents)
      ? readdirSync(subagents)
          .filter((name) => name.endsWith('.jsonl'))
          .map((name) => join(subagents, name))
      : []),
  ];
  const tools = new Map<string, string>();
  const runs = new Map<string, ShellRun & { tool: string }>();
  const all = files.flatMap(entries);
  for (const entry of all) {
    for (const block of blocks(entry)) {
      if (block.type === 'tool_use') tools.set(String(block.id), String(block.name));
    }
  }
  const at = (entry: Entry) => (entry.timestamp ? Date.parse(entry.timestamp) : null);
  for (const entry of all) {
    for (const block of blocks(entry)) {
      const launch = block.type === 'tool_result' ? LAUNCH.exec(text(block.content)) : null;
      if (!launch) continue;
      const run = runs.get(launch[1]);
      runs.set(launch[1], {
        tool: tools.get(String(block.tool_use_id)) ?? 'Bash',
        launched: at(entry),
        ended: run?.ended ?? null,
      });
    }
    const attachment = entry.attachment as { prompt?: unknown } | undefined;
    const body = `${text(entry.content)} ${text(attachment?.prompt)}`;
    for (const [, id, toolUse] of body.matchAll(NOTIFICATION)) {
      const ended = at(entry);
      const run = runs.get(id);
      const earliest = [run?.ended, ended].filter(
        (time): time is number => typeof time === 'number',
      );
      runs.set(id, {
        tool: run?.tool ?? tools.get(toolUse) ?? '',
        launched: run?.launched ?? null,
        ended: earliest.length ? Math.min(...earliest) : null,
      });
    }
  }
  return new Map([...runs].filter(([, run]) => SHELL_TOOLS.has(run.tool)));
}

/** Ids of background shells that were running at any time at or after `since`. */
export function shellsSince(
  transcript: string,
  since: string,
  running: readonly string[],
): string[] {
  const start = Date.parse(since);
  const ids = new Set(running);
  for (const [id, run] of shellRuns(transcript)) {
    if (run.ended === null || run.ended >= start) ids.add(id);
  }
  return [...ids].sort();
}
