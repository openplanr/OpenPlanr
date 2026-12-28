export type WorkflowBlock =
  { yaml: string; problem?: undefined } | { problem: string; yaml?: undefined };
/**
 * Text of the first level-two section with this heading, or null when there is none or when the
 * Markdown leaves unclear where the section starts or ends.
 */
export declare function readSection(body: string, heading: string): string | null;
/**
 * YAML text of the one `yaml` code block under "## Workflow", or why it cannot be read for sure.
 * Expects the Markdown body without its frontmatter.
 */
export declare function readWorkflowBlock(body: string): WorkflowBlock;
