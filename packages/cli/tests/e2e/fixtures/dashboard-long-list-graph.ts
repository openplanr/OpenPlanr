import type { PlanningGraph } from '../../../../../apps/dashboard/src/features/planning/planning-api.js';

const STATUSES = ['in-progress', 'outstanding', 'blocked', 'done'] as const;
const PRIORITIES = ['high', 'medium', 'low'] as const;

/** Enough items to scroll the List and the Board well past one screen at any tested height. */
export const longListPlanningGraph: PlanningGraph = {
  nodes: [
    ...Array.from({ length: 180 }, (_, index) => {
      const id = `T-${String(index + 1).padStart(3, '0')}`;
      return {
        id,
        type: 'task',
        title: `Made-up work item ${index + 1}`,
        status: STATUSES[index % STATUSES.length],
        frontmatter: {
          id,
          priority: PRIORITIES[index % PRIORITIES.length],
          updated: `2026-09-${String((index % 28) + 1).padStart(2, '0')}`,
        },
      };
    }),
    {
      id: 'EPIC-001',
      type: 'epic',
      title: 'Made-up epic',
      status: 'in-progress',
      frontmatter: { id: 'EPIC-001', updated: '2026-09-01' },
    },
  ],
  edges: [],
};
