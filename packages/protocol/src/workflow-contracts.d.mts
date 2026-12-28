export type WorkflowBlock =
  { yaml: string; problem?: undefined } | { problem: string; yaml?: undefined };
/** Text of the first level-two section with this heading, or null when there is none. */
export declare function readSection(body: string, heading: string): string | null;
/**
 * YAML text of the one `yaml` code block under "## Workflow", or what is wrong with the block.
 * Expects the Markdown body without its frontmatter.
 */
export declare function readWorkflowBlock(body: string): WorkflowBlock;
