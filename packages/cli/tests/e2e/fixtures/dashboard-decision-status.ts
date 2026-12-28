import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const WORKSPACE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');

type Expected = Readonly<{
  id: string;
  label: string;
  note: string;
  blocker?: string;
  /** Another item depends on it, so its Trace says more than the header. */
  traced?: boolean;
}>;

/** One record per place and form in which an ADR can state its decision. */
const RECORDS: readonly (Expected & { file: string })[] = [
  {
    id: 'ADR-001',
    label: 'Accepted',
    note: '',
    traced: true,
    file: '# ADR-001: Decision in a section\n\n## Status\n\nAccepted\n',
  },
  {
    id: 'ADR-002',
    label: 'Accepted',
    note: 'superseded in part by ADR-001',
    file: '# ADR-002: Decision in a bullet\n\n- Status: Accepted; superseded in part by ADR-001\n',
  },
  {
    id: 'ADR-003',
    label: 'Accepted',
    note: '',
    blocker: 'Blocked by T-001',
    file: '---\nid: "ADR-003"\ntitle: "Accepted and blocked"\nstatus: "accepted"\ndependsOn: ["T-001"]\n---\n\nText.\n',
  },
  {
    id: 'ADR-004',
    label: 'Proposed',
    note: '',
    file: '---\nid: "ADR-004"\ntitle: "Frontmatter and bullet disagree"\nstatus: "proposed"\n---\n\n- Status: Accepted\n',
  },
  {
    id: 'ADR-005',
    label: 'Unknown status',
    note: 'Parked until spring',
    file: '# ADR-005: Undefined decision\n\n- Status: Parked until spring\n',
  },
  {
    id: 'ADR-006',
    label: 'No status recorded',
    note: '',
    file: '# ADR-006: No decision\n\nText.\n',
  },
  {
    id: 'ADR-007',
    label: 'Accepted in principle',
    note: '',
    file: '# ADR-007: Longest decision\n\n- Status: Accepted in principle\n',
  },
];

function runCli(project: string, ...args: string[]): string {
  const tsx = createRequire(import.meta.url).resolve('tsx/cli');
  const cli = join(WORKSPACE, 'packages/cli/src/cli/index.ts');
  return execFileSync(process.execPath, [tsx, cli, '--project-dir', project, ...args], {
    encoding: 'utf8',
  });
}

/** The chips of the identity row: decision, then blocker; and the remaining authored words. */
async function headerStatus(page: Page) {
  const identity = page.locator('.pc-detail__artifact .pc-detail__identity');
  await expect(identity).toBeVisible();
  const note = identity.locator('.pc-detail__decision-note');
  return {
    chips: await identity.locator('.pc-detail__status').allInnerTexts(),
    note: (await note.count()) ? await note.innerText() : '',
  };
}

/** An ADR shows its recorded decision, read by the CLI, wherever the dashboard shows a status. */
export function registerDecisionStatusBrowserTests(): void {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ])
    test(`shows each ADR's recorded decision in List, inspector and detail at ${viewport.width}`, async ({
      page,
    }, info) => {
      test.setTimeout(90_000);
      const project = info.outputPath('project');
      const write = (path: string, content: string) => {
        mkdirSync(dirname(join(project, path)), { recursive: true });
        writeFileSync(join(project, path), content);
      };
      mkdirSync(project, { recursive: true });
      runCli(project, 'init', '--name', 'decisions');
      write(
        '.planr/tasks/T-001-open.md',
        '---\nid: "T-001"\ntitle: "Open task"\nstatus: "pending"\n---\n',
      );
      write(
        '.planr/tasks/T-002-dependent.md',
        '---\nid: "T-002"\ntitle: "Follows a decision"\nstatus: "pending"\ndependsOn: ["ADR-001"]\n---\n',
      );
      for (const record of RECORDS) write(`.planr/adrs/${record.id}-record.md`, record.file);

      const pipeline =
        process.env.OPENPLANR_PACKED_PIPELINE_ROOT ??
        dirname(createRequire(import.meta.url).resolve('planr-pipeline/package.json'));
      const { startDashboard } = await import(
        pathToFileURL(join(pipeline, 'lib/dashboard/index.mjs')).href
      );
      const graph: unknown = JSON.parse(runCli(project, 'graph', '--json'));
      const server = startDashboard({
        planrDir: join(project, '.planr'),
        watch: false,
        planningActorId: 'fixture-user',
        staticRoot: join(WORKSPACE, 'apps/dashboard/dist'),
        getGraph: () => graph,
      });
      const port = await server.listen(0, { env: { PLANR_HOME: info.outputPath('state') } });
      const origin = `http://127.0.0.1:${port}`;
      try {
        await page.setViewportSize(viewport);
        const seen = [];
        for (const { id } of RECORDS) {
          await page.goto(`${origin}/#/list`);
          const row = page.locator(`.pc-list [data-keyboard-item="${id}"]`);
          const list = await row.locator('.pc-artifact__label').innerText();
          const clipped = await row
            .locator('[data-column="status"]')
            .evaluate(
              (cell) =>
                cell.scrollWidth > cell.clientWidth || cell.scrollHeight > cell.clientHeight,
            );
          await row.click();
          const inspector = await headerStatus(page);
          await page.goto(`${origin}/#/detail/${id}`);
          await expect(page.locator('h1')).toBeVisible();
          const detail = await headerStatus(page);
          const traces = await page.getByRole('heading', { name: 'Trace', exact: true }).count();
          seen.push({ id, list, clipped, inspector, detail, traces });
        }
        expect(seen).toEqual(
          RECORDS.map(({ id, label, note, blocker, traced }) => {
            const header = { chips: blocker ? [label, blocker] : [label], note };
            return {
              id,
              list: label,
              clipped: false,
              inspector: header,
              detail: header,
              traces: traced ? 1 : 0,
            };
          }),
        );
      } finally {
        await page.goto('about:blank');
        await server.close();
      }
    });
}
