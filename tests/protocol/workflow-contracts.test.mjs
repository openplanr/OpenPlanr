import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveProtocolSchema,
  validateProtocolArtifact,
} from '../../packages/protocol/src/contracts.mjs';
import { readSection, readWorkflowBlock } from '../../packages/protocol/src/workflow-contracts.mjs';

const options = { protocolVersion: '1.26.0' };
const problems = (kind, value) =>
  validateProtocolArtifact(kind, value, options).map(({ path, rule }) => `${path} ${rule}`);
const frontmatter = () => ({
  id: 'SPEC-001',
  title: 'Water the plants',
  slug: 'water-the-plants',
  schemaVersion: '1.26.0',
  profile: 'workflow',
  created: '2031-04-01',
  updated: '2031-04-01',
});
const definition = () => ({
  trigger: {
    kind: 'schedule',
    when: 'Every Monday.',
    startedBy: 'owner',
    runKey: { describe: 'The week, for example 2031-w14.', pattern: '^[0-9]{4}-w[0-9]{2}$' },
  },
  corrections: {
    rejected: { do: 'Start again.' },
    stopped: { do: 'Start again.' },
    failed: { ask: 'owner', question: 'What went wrong?' },
    wrong: { ask: 'owner', question: 'What has to be repeated?' },
  },
  people: { owner: { kind: 'person', name: 'Robin Example' }, runner: { kind: 'agent' } },
  systems: {
    shop: {
      allow: ['read', 'act'],
      signIn: true,
      access: { check: 'The basket opens.', fixedBy: 'owner' },
      section: 'Shop',
    },
  },
  inputs: {
    stock: {
      from: { system: 'shop' },
      due: 'Monday morning.',
      missing: { ask: 'owner', question: 'What is left?' },
      late: { do: 'Wait.' },
      doubtful: { ask: 'owner', question: 'Is this right?' },
      empty: 'cannot-happen',
    },
    size: { from: { fixed: 'Two bags.' } },
    wishes: { from: { person: 'owner' } },
  },
  steps: {
    'write-list': { kind: 'prepare', does: 'Write the list.', owner: 'runner', leaves: ['list'] },
    'approve-list': {
      kind: 'approval',
      does: 'Decide whether the list is ordered.',
      owner: 'owner',
      after: ['write-list'],
      needs: ['list'],
      changes: 'write-list',
      shown: ['The list'],
      phrase: 'order {key}',
      refused: 'close',
      silence: 'Wait.',
    },
    order: {
      kind: 'act',
      does: 'Order the list.',
      owner: 'owner',
      uses: ['shop'],
      after: [{ step: 'approve-list', answer: 'approved' }],
      needs: ['list'],
      alreadyDone: 'The shop shows the order.',
      rehearsal: 'Leave the basket open.',
    },
    'file-list': {
      kind: 'prepare',
      does: 'File the list.',
      owner: 'runner',
      after: ['order'],
      optional: true,
    },
  },
});
/** The definition after one edit. */
function edited(edit) {
  const value = definition();
  edit(value);
  return problems('workflow-definition', value);
}

test('both workflow contracts are registered with their identities', () => {
  for (const kind of ['workflow-spec', 'workflow-definition']) {
    const { schema } = resolveProtocolSchema(kind, options);
    assert.equal(schema.$id, `https://openplanr.dev/schemas/v1.26.0/${kind}.schema.json`);
    assert.deepEqual(schema['x-openplanr-contract'], { id: kind, version: '1.26.0' });
  }
});

test('workflow frontmatter is closed and requires every field', () => {
  assert.deepEqual(problems('workflow-spec', frontmatter()), []);
  for (const key of Object.keys(frontmatter())) {
    const { [key]: _, ...without } = frontmatter();
    assert.deepEqual(problems('workflow-spec', without), ['$ required'], key);
  }
  for (const [key, value, ...expected] of [
    ['id', 'SPEC-1', '$.id pattern'],
    ['id', 'FEAT-001', '$.id pattern'],
    ['title', ' ', '$.title pattern'],
    ['title', 'Water\u001b[2K the plants', '$.title pattern'],
    ['created', '1 April 2031', '$.created pattern', '$.created format:date'],
    ['updated', '2031-04-01T09:00:00Z', '$.updated pattern', '$.updated format:date'],
    ['slug', 'Water', '$.slug pattern'],
    ['schemaVersion', '1.7.0', '$.schemaVersion const'],
    ['profile', 'software', '$.profile const'],
    ['po', '', '$ additionalProperties'],
    ['milestone', 'One', '$ additionalProperties'],
    ['status', 'pending', '$ additionalProperties'],
  ]) {
    assert.deepEqual(problems('workflow-spec', { ...frontmatter(), [key]: value }), expected);
  }
});

test('a complete definition is accepted and an unknown key is refused at each level', () => {
  assert.deepEqual(
    edited(() => {}),
    [],
  );
  const levels = {
    $: (value) => value,
    '$.trigger': (value) => value.trigger,
    '$.trigger.runKey': (value) => value.trigger.runKey,
    '$.corrections': (value) => value.corrections,
    '$.people.owner': (value) => value.people.owner,
    '$.systems.shop': (value) => value.systems.shop,
    '$.systems.shop.access': (value) => value.systems.shop.access,
    '$.inputs.stock': (value) => value.inputs.stock,
    '$.steps.write-list': (value) => value.steps['write-list'],
    '$.steps.approve-list': (value) => value.steps['approve-list'],
    '$.steps.order': (value) => value.steps.order,
  };
  for (const [path, at] of Object.entries(levels)) {
    assert.deepEqual(
      edited((value) => {
        at(value).extra = 'text';
      }),
      [`${path} additionalProperties`],
    );
  }
  const choices = {
    '$.corrections.failed': (value) => value.corrections.failed,
    '$.inputs.stock.from': (value) => value.inputs.stock.from,
    '$.inputs.stock.late': (value) => value.inputs.stock.late,
    '$.steps.order.after[0]': (value) => value.steps.order.after[0],
  };
  for (const [path, at] of Object.entries(choices)) {
    assert.deepEqual(
      edited((value) => {
        at(value).extra = 'text';
      }),
      [`${path} oneOf`],
    );
  }
});

test('parts that a checker names by step or input are optional in the schema', () => {
  assert.deepEqual(
    edited((value) => {
      delete value.trigger.startedBy;
      value.corrections = {};
      value.systems.shop = { allow: ['read'], section: 'Shop' };
      value.inputs.stock = {};
      value.inputs.size.late = { ask: 'owner' };
      for (const [id, { kind, does }] of Object.entries(value.steps))
        value.steps[id] = { kind, does };
    }),
    [],
  );
});

test('parts that no later rule reads are required by the schema', () => {
  for (const [path, remove] of [
    ...Object.keys(definition()).map((key) => ['$', (value) => delete value[key]]),
    ['$.trigger', (value) => delete value.trigger.kind],
    ['$.trigger', (value) => delete value.trigger.when],
    ['$.trigger', (value) => delete value.trigger.runKey],
    ['$.trigger.runKey', (value) => delete value.trigger.runKey.describe],
    ['$.people.owner', (value) => delete value.people.owner.kind],
    ['$.systems.shop', (value) => delete value.systems.shop.allow],
    ['$.systems.shop', (value) => delete value.systems.shop.section],
    ['$.steps.order', (value) => delete value.steps.order.kind],
    ['$.steps.order', (value) => delete value.steps.order.does],
  ]) {
    assert.deepEqual(edited(remove), [`${path} required`]);
  }
  assert.deepEqual(
    edited((value) => {
      value.steps = {};
    }),
    ['$.steps not'],
  );
});

test('value lists and entry ids are fixed', () => {
  for (const [edit, expected] of [
    [(value) => (value.trigger.kind = 'timer'), '$.trigger.kind enum'],
    [(value) => (value.trigger.runKey.kind = 'period'), '$.trigger.runKey additionalProperties'],
    [(value) => (value.people.owner.kind = 'team'), '$.people.owner.kind enum'],
    [(value) => (value.systems.shop.allow = ['approval']), '$.systems.shop.allow[0] enum'],
    [(value) => (value.systems.shop.allow = []), '$.systems.shop.allow minItems'],
    [(value) => (value.inputs.stock.zero = { do: 'Wait.' }), '$.inputs.stock additionalProperties'],
    [(value) => (value.corrections.wrong = 'cannot-happen'), '$.corrections.wrong oneOf'],
    [(value) => (value.steps.order.kind = 'send'), '$.steps.order.kind enum'],
    [(value) => (value.steps.order.after[0].answer = 'yes'), '$.steps.order.after[0] oneOf'],
    [(value) => (value.steps['approve-list'].refused = true), '$.steps.approve-list.refused enum'],
    [(value) => (value.steps['approve-list'].shown = []), '$.steps.approve-list.shown minItems'],
    [(value) => (value.steps.Order = value.steps.order), '$.steps.Order pattern'],
    [(value) => (value.people['2nd'] = { kind: 'person' }), '$.people.2nd pattern'],
    [(value) => (value.steps.order.owner = 'owner!'), '$.steps.order.owner pattern'],
    [(value) => (value.steps.order.does = ' '), '$.steps.order.does pattern'],
    [(value) => value.steps.order.needs.push('list'), '$.steps.order.needs uniqueItems'],
    [(value) => (value.steps.order.optional = 'true'), '$.steps.order.optional type'],
    [(value) => (value.systems.shop.signIn = 'true'), '$.systems.shop.signIn type'],
    [(value) => (value.inputs.size.from.fixed = 2), '$.inputs.size.from oneOf'],
    [(value) => (value.inputs.stock.empty = 'never'), '$.inputs.stock.empty oneOf'],
  ]) {
    assert.deepEqual(edited(edit), [expected]);
  }
});

test('a step refuses the fields of another kind', () => {
  for (const [step, field, text] of [
    ['write-list', 'alreadyDone', 'text'],
    ['write-list', 'phrase', 'text'],
    ['write-list', 'refused', 'close'],
    ['write-list', 'shown', ['text']],
    ['approve-list', 'leaves', ['verdict']],
    ['approve-list', 'uses', ['shop']],
    ['approve-list', 'rehearsal', 'text'],
    ['order', 'changes', 'write-list'],
    ['order', 'silence', 'text'],
  ]) {
    assert.deepEqual(
      edited((value) => {
        value.steps[step][field] = text;
      }),
      [`$.steps.${step}.${field} schema:false`],
    );
  }
});

test('text refuses characters that can hide or reorder what a person reads', () => {
  const problemsOf = (character) =>
    edited((value) => {
      value.steps.order.does = `Order${character} the list.`;
    });
  const refused = [
    ...['\u0000', '\u0008', '\u000b', '\r', '\u001b', '\u001f', '\u007f', '\u0080', '\u009f'],
    ...['\u202a', '\u202e', '\u2066', '\u2069'],
  ];
  const allowed = ['\t', '\n', ' ', '\u00a0', '\u200e', '\u200f', '\u061c', '\u2029', '\u{1f33f}'];
  for (const character of refused)
    assert.deepEqual(
      problemsOf(character),
      ['$.steps.order.does pattern'],
      JSON.stringify(character),
    );
  for (const character of allowed)
    assert.deepEqual(problemsOf(character), [], JSON.stringify(character));
});

test('the run key says which keys and which expressions are allowed', () => {
  const { runKey } = resolveProtocolSchema('workflow-definition', options).schema.properties.trigger
    .properties;
  assert.match(runKey.description, /lowercase letters, digits and hyphens, up to 64 characters/u);
  assert.match(runKey.properties.pattern.description, /JavaScript regular expression.*\^ and \$/u);
});

test('needs says that an action and an approval stop take no input', () => {
  const { schema } = resolveProtocolSchema('workflow-definition', options);
  assert.match(
    schema.$defs.step.properties.needs.description,
    /On an act step and on an approval stop: results of earlier steps only, never an input/u,
  );
});

const BLOCK = ['```yaml', '# A comment line, not a heading.', 'steps:', '  one: 1', '```'];
const YAML = '# A comment line, not a heading.\nsteps:\n  one: 1';
const body = (...lines) =>
  ['## Context & Goal', '', '## Workflow', '', ...lines, '', '## Rollback', '', 'Undo it.'].join(
    '\n',
  );

test('the reader returns the whole block, comment lines included', () => {
  assert.deepEqual(readWorkflowBlock(body('Some words.', '', ...BLOCK)), { yaml: YAML });
  assert.deepEqual(readWorkflowBlock(body(...BLOCK).replaceAll('\n', '\r\n')), { yaml: YAML });
  assert.deepEqual(readWorkflowBlock(body('### Steps', '', ...BLOCK)), { yaml: YAML });
  assert.deepEqual(readWorkflowBlock(body('~~~~ yaml', 'a: |', '  ```', '  ~~~', '~~~~~')), {
    yaml: 'a: |\n  ```\n  ~~~',
  });
  assert.deepEqual(readWorkflowBlock(body('  ```yaml', '  a:', '    b: 1', '  ```')), {
    yaml: 'a:\n  b: 1',
  });
});

test('the reader refuses a section without a block and one with two', () => {
  assert.deepEqual(readWorkflowBlock(body('No block.')), {
    problem: 'The "## Workflow" section has no yaml code block; expected one.',
  });
  assert.deepEqual(readWorkflowBlock(body(...BLOCK, '', ...BLOCK)), {
    problem:
      'The "## Workflow" section has more than one code block that could be the workflow: "```yaml", "```yaml". Label any other block, for example "```text".',
  });
  assert.deepEqual(readWorkflowBlock(body('```json', '{}', '```')), {
    problem: 'The "## Workflow" section has no yaml code block; expected one.',
  });
});

test('the reader ignores examples in longer fences and blocks in other sections', () => {
  const example = ['````markdown', '## Workflow', '', ...BLOCK, '## Rollback', '````'];
  assert.deepEqual(readWorkflowBlock(body(...example, '', ...BLOCK)), { yaml: YAML });
  assert.match(readWorkflowBlock(body(...example)).problem, /no yaml code block/u);
  assert.deepEqual(readWorkflowBlock(`${body(...BLOCK)}\n\n${BLOCK.join('\n')}\n`), { yaml: YAML });
});

test('the reader names a missing section, a second one and an open fence', () => {
  assert.deepEqual(readWorkflowBlock(BLOCK.join('\n')), {
    problem: 'There is no "## Workflow" section.',
  });
  assert.deepEqual(readWorkflowBlock(`${body(...BLOCK)}\n${body(...BLOCK)}`), {
    problem: 'There are 2 "## Workflow" sections; expected one.',
  });
  assert.deepEqual(readWorkflowBlock(body('```yaml', 'steps: {}')), {
    problem: 'The code block that starts with "```yaml" is never closed.',
  });
});

test('a section ends at the next heading outside a fence', () => {
  const text = body(...BLOCK, '', '### Notes', '', 'Kept.');
  assert.equal(readSection(text, 'Workflow'), [...BLOCK, '', '### Notes', '', 'Kept.'].join('\n'));
  assert.equal(readSection(text, 'Rollback'), 'Undo it.');
  assert.equal(readSection(text, 'Context & Goal'), '');
  assert.equal(readSection(text, 'Notes'), null);
  assert.equal(
    readSection('## Rollback\n\n```not a fence``` text\n# Next', 'Rollback'),
    '```not a fence``` text',
  );
});

const LIVE = ['```yaml', 'live: 1', '```'];
const OLD = ['```yaml', 'old: 1', '```'];

test('the reader refuses a code block behind a list or quote marker', () => {
  for (const [opening, closing] of [
    ['1. ```sh', '   ```'],
    ['- ~~~', '  ~~~'],
    ['> ```sh', '> ```'],
    ['> - ```yaml', '>   ```'],
  ]) {
    const text = body(opening, 'run', closing, '', ...LIVE, '', ...OLD);
    assert.deepEqual(readWorkflowBlock(text), {
      problem: `The code block "${opening}" starts behind a list or quote marker; start it on its own line.`,
    });
    assert.equal(readSection(text, 'Workflow'), null);
    assert.equal(readSection(text, 'Context & Goal'), '');
  }
});

test('the reader refuses a line that starts with HTML', () => {
  for (const line of [
    ...[
      '<!-- old',
      '<!-- old -->',
      '  <!-- old',
      '<!-- a --> <!-- b',
      'Words <!-- old',
      '-->  <!--',
    ],
    ...['<pre>', '<PRE class="a">', '<pre/>', '<pre\u00a0x>', '</pre>', '- <pre>', '> 1. <pre>'],
    ...[
      '<div>',
      '<div hidden>',
      '<div title="',
      '<details>',
      '<template>',
      '<h2>Old</h2>',
      '<b>a</b>',
    ],
    ...['<?note', '<![CDATA[', '<!DOCTYPE x', '<script></TEXTAREA>', '    <xmp>'],
  ]) {
    const problem = `The line "${line}" has HTML; remove it or put it in a code block.`;
    for (const text of [body(line, ...OLD), body(line, '', ...OLD, '', ...LIVE)]) {
      assert.deepEqual(readWorkflowBlock(text), { problem });
      assert.equal(readSection(text, 'Workflow'), null);
      assert.equal(readSection(text, 'Context & Goal'), '');
    }
    assert.equal(readSection(`${line}\n\n## A\n\nOld.\n\n## A\n\nLive.`, 'A'), null);
  }
  const allowed = [
    '<https://example.com> and <me@example.com>',
    'a < b',
    '```html',
    '<pre>',
    '```',
  ];
  assert.deepEqual(readWorkflowBlock(body(...allowed, '', ...LIVE)), { yaml: 'live: 1' });
});

test('a wanted heading is written exactly', () => {
  for (const heading of [
    ...[
      '## Workflow <!-- current -->',
      '## <a id="x>"></a>Workflow',
      '## <b>Work</b>flow',
      '## <i title="x>y">Workflow</i>',
    ],
    ...['## **Workflow**', '## _Workflow_', '## `Workflow`', '## ~~Workflow~~', '## Work\\flow'],
    ...['## [Workflow](#x)', '## [Work](a(b)c)[flow](#y)', '## [Workflow][x]', '## Workflow[^1]'],
    ...['## &nbsp;Workflow', '## Work&#102;low', '## Work&#x66;&#x6c;ow', '## Workflow&colon;'],
    ...['## Workflow\u00a0', '## Work\u200bflow', '## Work\u3164flow', '## Work\ufb02ow'],
    ...[
      '## workflow',
      '## WORKFLOW',
      '## Workflow:',
      '##  Workflow',
      '## Workflow ##',
      '# Workflow',
    ],
    ...[
      '  ## Workflow',
      '> ## Workflow',
      '- ## Workflow',
      'Workflow\n===',
      'Work\nflow\n===',
      '> Workflow\n> ===',
    ],
  ]) {
    for (const text of [
      `${heading}\n\n${LIVE.join('\n')}\n\n${body(...OLD)}`,
      `${heading}\n\n${OLD.join('\n')}`,
    ]) {
      const { problem } = readWorkflowBlock(text);
      if (heading.includes('<!--')) assert.match(problem, /has HTML/u);
      else {
        assert.equal(
          problem,
          'Write the heading "## Workflow" in this form, at the start of its line.',
          heading,
        );
      }
      assert.equal(readSection(text, 'Workflow'), null, heading);
    }
  }
  const goal = (heading) =>
    readSection(`${heading}\n\nOne.\n\n## Context & Goal\n\nTwo.`, 'Context & Goal');
  for (const heading of ['## Context &amp; Goal', '## context & goal', 'Context &\nGoal\n---']) {
    assert.equal(goal(heading), null, heading);
  }
  for (const heading of [
    '## Context',
    `## ${'c&amp;'.repeat(50_000)}`,
    '## Con&amp;text',
    '## Goal&nbsp;',
    '## &nbsp;Context',
    '## Contextgo&amp;goal',
    '## Context&amp;l&amp;goal',
    '## Goal & Context',
    '## Use `<id>` &amp; [links](x)',
    '### context & goal',
  ]) {
    assert.equal(goal(heading), 'Two.', heading);
  }
  assert.deepEqual(
    readWorkflowBlock(
      body('### Workflow', '', '#### `Workflow`', '', ...LIVE).replace(
        '## Workflow',
        '## Workflow  ',
      ),
    ),
    { yaml: 'live: 1' },
  );
  assert.deepEqual(readWorkflowBlock(`## Workflow notes\n\n## The Workflow\n\n${body(...LIVE)}`), {
    yaml: 'live: 1',
  });
});

test('the reader names anything that looks like a second yaml block', () => {
  for (const opening of [
    ...['```yml', '```YAML', '~~~ Yml', '```yaml title="Old"', '    ```yaml'],
    ...[
      '```',
      '~~~',
      '```{.yaml}',
      '```text yml',
      '```\u00a0',
      '```\u200b',
      '```&#121;aml',
      '```y&#97;ml',
    ],
  ]) {
    const indent = /^ */u.exec(opening)[0];
    const other = [opening, `${indent}old: 1`, `${indent}${opening.trim().slice(0, 3)}`];
    assert.deepEqual(readWorkflowBlock(body(...LIVE, '', ...other)), {
      problem: `The "## Workflow" section has more than one code block that could be the workflow: "\`\`\`yaml", "${opening.trimEnd()}". Label any other block, for example "\`\`\`text".`,
    });
    assert.deepEqual(readWorkflowBlock(body(...other)), {
      problem: `The "## Workflow" section has the code block "${opening.trimEnd()}"; expected "\`\`\`yaml".`,
    });
  }
});

test('a second block with another label is allowed', () => {
  assert.deepEqual(readWorkflowBlock(body('```sh', 'run', '```', '', ...LIVE, '', '    old: 1')), {
    yaml: 'live: 1',
  });
});

test('the reader refuses a heading in another form that could change the section', () => {
  const rule = ' If the dashes are meant as a line, leave a blank line above them.';
  for (const [heading, plain, hint = ''] of [
    [['Example', '-------'], '## Example', rule],
    [['> Example', '> -------'], '## Example', rule],
    [['- > Example', '  > ---'], '## Example', rule],
    [['- a', '---'], '## a', rule],
    [['> a', '---'], '## a', rule],
    [['Old example', '* ', '---'], '## * ', rule],
    [['Old example', '+ ', '==='], '# + '],
    [['Old example', '2. ', '---'], '## 2. ', rule],
    [['\u00a0', '---'], '## \u00a0', rule],
    [['> Old', '> * ', '> ---'], '## > * ', rule],
    [['> Example', '> ==='], '# Example'],
    [['Example', '='], '# Example'],
    [['  ## Example'], '## Example'],
    [['- ## Example'], '## Example'],
    [['> 1. # Example'], '# Example'],
  ]) {
    const text = body(...heading, '', ...LIVE);
    const problem = `Write the heading "${plain}" in this form, at the start of its line.${hint}`;
    assert.deepEqual(readWorkflowBlock(text), { problem });
    assert.equal(readSection(text, 'Workflow'), null);
    assert.equal(readSection(text, 'Rollback'), 'Undo it.');
  }
  assert.deepEqual(readWorkflowBlock(`Workflow\n---\n\n${body(...LIVE)}`), {
    problem: `Write the heading "## Workflow" in this form, at the start of its line.${rule}`,
  });
  assert.deepEqual(readWorkflowBlock(`Intro\n---\n\n${body('Text.', '', '---', '', ...LIVE)}`), {
    yaml: 'live: 1',
  });
  for (const lines of [
    ['> Text.', '>', '> ---'],
    ['Text.', '- - -'],
    ['1. Yes', '2. -', '3. No'],
    ['> a', '- ---'],
  ]) {
    assert.deepEqual(readWorkflowBlock(body(...lines, '', ...LIVE)), { yaml: 'live: 1' });
  }
});

test('the reader refuses a carriage return without a line feed', () => {
  assert.deepEqual(readWorkflowBlock(body('```yaml', '# note\rreal: 2', '```')), {
    problem: 'The line that starts with "# note" has a carriage return without a line feed.',
  });
});

test('only a matching fence closes a code block', () => {
  for (const inner of ['~~~', '``` text', '    ```', '```\u00a0']) {
    assert.deepEqual(readWorkflowBlock(body('```yaml', 'a: |', inner, 'b: 1', '```')), {
      yaml: `a: |\n${inner}\nb: 1`,
    });
  }
  assert.deepEqual(
    readWorkflowBlock(body('```sh \u2028', ...OLD.slice(0, 2), '```', '', ...LIVE)),
    {
      yaml: 'live: 1',
    },
  );
});

test('the reader refuses an indented code block that a list could end early', () => {
  for (const lines of [
    ['- Run:', '  ```sh', 'run', '  ```'],
    ['- Run:', '  ```sh', '  run', '```'],
    ['- Run:', '  ```sh', '  run', '    ```'],
  ]) {
    assert.deepEqual(readWorkflowBlock(body(...lines, '', ...LIVE)), {
      problem: 'The code block "  ```sh" needs the same indent on every line.',
    });
  }
  const steps = ['10. Run:', '', '    ```sh', '    ## run', '', '    ```'];
  assert.deepEqual(readWorkflowBlock(body(...steps, '', ...LIVE)), { yaml: 'live: 1' });
});

test('a block before the section is not taken for the workflow', () => {
  assert.deepEqual(readWorkflowBlock(`${OLD.join('\n')}\n\n${body(...LIVE)}`), {
    yaml: 'live: 1',
  });
});
