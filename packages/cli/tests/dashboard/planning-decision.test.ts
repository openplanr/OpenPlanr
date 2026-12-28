import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { graphNodeDescription } from '../../../../apps/dashboard/src/design-system/components/console-planr.js';
import { nextStep } from '../../../../apps/dashboard/src/features/planning/DetailNextStep.js';
import { selectFocusedGraph } from '../../../../apps/dashboard/src/features/planning/graph-focus-model.js';
import {
  planningDecision,
  planningStatus,
} from '../../../../apps/dashboard/src/features/planning/planning-decision.js';
import { planningInspectorSnapshot } from '../../../../apps/dashboard/src/features/planning/planning-inspector.js';
import type { PlanningModelNode } from '../../../../apps/dashboard/src/features/planning/planning-model.js';
import {
  buildDashboardSearchIndex,
  queryDashboardSearchIndex,
} from '../../../../apps/dashboard/src/features/search/search-index.js';

const read = (status?: unknown, type = 'adr') =>
  planningDecision({ type, frontmatter: status === undefined ? {} : { status } });

describe('planningDecision', () => {
  it.each([
    ['accepted', 'Accepted', '', 'done'],
    ['Proposed', 'Proposed', '', 'outstanding'],
    ['Rejected', 'Rejected', '', 'addressed'],
    ['deprecated', 'Deprecated', '', 'addressed'],
    ['**Accepted**', 'Accepted', '', 'done'],
    ['Accepted by a made-up team', 'Accepted', 'by a made-up team', 'done'],
    ['Superseded by ADR-903', 'Superseded', 'by ADR-903', 'addressed'],
    [
      'Accepted; superseded in part by ADR-901 and ADR-902',
      'Accepted',
      'superseded in part by ADR-901 and ADR-902',
      'done',
    ],
    ['Superseded in part by ADR-903', 'Superseded in part', 'by ADR-903', 'addressed'],
    ['Accepted in principle; waiting', 'Accepted in principle', 'waiting', 'done'],
  ])('reads %j', (status, label, note, tone) => {
    expect(read(status)).toEqual({ label, note, tone });
  });

  it.each([
    ['Parked until spring', 'Parked until spring'],
    ['Blue paint superseded by ADR-902', 'Blue paint superseded by ADR-902'],
    ['accepted-ish', 'accepted-ish'],
    [3, '3'],
  ])('shows the unknown status %j as authored', (status, note) => {
    expect(read(status)).toEqual({ label: 'Unknown status', note, tone: 'unknown' });
  });

  it.each([undefined, null, '', '  '])('says that %j is no recorded status', (status) => {
    expect(read(status)).toEqual({ label: 'No status recorded', note: '', tone: 'unknown' });
  });

  it('leaves every other artifact type to its own status', () => {
    expect(read('accepted', 'spec')).toBeNull();
  });
});

describe('ADR status in item surfaces', () => {
  const adr: PlanningModelNode = {
    id: 'ADR-904',
    type: 'adr',
    title: 'Recorded decision',
    status: 'outstanding',
    frontmatter: { status: 'Accepted; superseded in part by ADR-905' },
  };
  const task: PlanningModelNode = {
    id: 'T-001',
    type: 'task',
    title: 'Open task',
    status: 'outstanding',
    frontmatter: {},
  };

  it('shows the decision also while the ADR waits on another item', () => {
    expect(planningStatus(adr, true)).toEqual({ status: 'done', label: 'Accepted' });
    expect(planningStatus(task, true)).toEqual({ status: 'blocked' });
    expect(planningStatus(task)).toEqual({ status: 'outstanding' });
  });

  it('carries the decision to the inspector, search and graph', () => {
    // The graph dims done items by `status`, so the decision may not replace it there.
    const shown = {
      status: 'outstanding',
      shownStatus: { status: 'done', label: 'Accepted' },
    };
    expect(planningInspectorSnapshot(adr)).toMatchObject(shown);
    const index = buildDashboardSearchIndex({ planningNodes: [adr, task] });
    expect(queryDashboardSearchIndex(index, 'ADR-904')[0]).toMatchObject(shown);
    const graph = { nodes: [adr, task], edges: [] };
    const [drawn] = selectFocusedGraph(graph, {
      lens: 'project',
      focusId: null,
      types: ['adr', 'task'],
      contains: true,
      dependencies: true,
      presentation: null,
    }).nodes;
    expect(drawn).toMatchObject(shown);
    expect(graphNodeDescription(drawn)).toBe('Accepted');
  });

  it('names an ADR as such when it waits on another item', () => {
    const { sentence } = nextStep(adr, [{ reference: 'T-001', node: task, reason: '' }]);
    const text = renderToStaticMarkup(createElement(Fragment, null, sentence));
    expect(text.replace(/<[^>]+>/gu, '')).toBe('Finish T-001 first; this ADR depends on it.');
  });

  it('offers to read a quick task, and to ship only a task', () => {
    const quick: PlanningModelNode = { ...task, id: 'QT-001', type: 'quick' };
    expect(nextStep(quick, [])).toEqual({
      sentence: 'Read where QT-001 stands.',
      command: 'openplanr quick show QT-001',
    });
    expect(nextStep(task, []).sentence).toBe('Nothing blocks T-001. Ship it next.');
  });

  it('says that an item without a command has none', () => {
    expect(nextStep(adr, [])).toEqual({
      sentence: 'Read ADR-904 here. There is no command to run for it.',
      command: null,
    });
  });
});
