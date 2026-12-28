import type { PlanningModelNode } from './planning-model.js';

export type PlanningDecision = Readonly<{
  /** The recorded decision, or that it is unknown or missing. */
  label: string;
  /** What the record says beyond the decision, such as a partial supersession. */
  note: string;
  /** Artifact status whose glyph and color the decision borrows. */
  tone: 'done' | 'outstanding' | 'addressed' | 'unknown';
}>;

const TONES: Readonly<Record<string, PlanningDecision['tone']>> = Object.freeze({
  proposed: 'outstanding',
  accepted: 'done',
  rejected: 'addressed',
  deprecated: 'addressed',
  superseded: 'addressed',
});
// "In part" and "in principle" change what the decision means, so they stay in its label.
const DECISION =
  /^(proposed|accepted|rejected|deprecated|superseded)(\s+in\s+(?:part|principle))?(?![\w-])/iu;

/** The decision an ADR records; null for every other artifact type. */
export function planningDecision(
  node: Pick<PlanningModelNode, 'type' | 'frontmatter'>,
): PlanningDecision | null {
  if (node.type !== 'adr') return null;
  const authored = String(node.frontmatter.status ?? '')
    .replace(/[*`]/gu, '')
    .trim();
  if (!authored) return { label: 'No status recorded', note: '', tone: 'unknown' };
  const match = DECISION.exec(authored);
  if (!match) return { label: 'Unknown status', note: authored, tone: 'unknown' };
  const text = match[0].toLowerCase().replace(/\s+/gu, ' ');
  return {
    label: `${text.charAt(0).toUpperCase()}${text.slice(1)}`,
    note: authored.slice(match[0].length).replace(/^[\s;,.:]+/u, ''),
    tone: TONES[match[1].toLowerCase()],
  };
}

/** Status to show in place of an item's own one: the decision of an ADR. */
export function planningShownStatus(
  node: Pick<PlanningModelNode, 'type' | 'frontmatter'>,
): Readonly<{ shownStatus?: Readonly<{ status: string; label: string }> }> {
  const decision = planningDecision(node);
  return decision ? { shownStatus: { status: decision.tone, label: decision.label } } : {};
}

/** Status and label to show for an item: an ADR's decision, else its blocked or own status. */
export function planningStatus(
  node: Pick<PlanningModelNode, 'type' | 'frontmatter' | 'status'>,
  blocked = false,
): Readonly<{ status: string; label?: string }> {
  return planningShownStatus(node).shownStatus ?? { status: blocked ? 'blocked' : node.status };
}
