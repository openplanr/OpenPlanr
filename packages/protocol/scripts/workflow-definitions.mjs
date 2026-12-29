const SCHEMA = 'https://json-schema.org/draft/2020-12/schema';
const VERSION = '1.26.0';

const identify = (id) => ({
  $schema: SCHEMA,
  $id: `https://openplanr.dev/schemas/v${VERSION}/${id}.schema.json`,
  'x-openplanr-contract': { id, version: VERSION },
});
const described = (description, schema) => ({ description, ...schema });
const closed = (required, properties, extra = {}) => ({
  type: 'object',
  additionalProperties: false,
  required,
  properties,
  ...extra,
});
const ref = (name) => ({ $ref: `#/$defs/${name}` });
const mapOf = (entry) => ({
  type: 'object',
  propertyNames: ref('id'),
  additionalProperties: ref(entry),
});
const listOf = (items, extra = {}) => ({ type: 'array', items, uniqueItems: true, ...extra });

/** Text that is printed where a person approves: no blank text, control character or reordering. */
const PRINTABLE_TEXT = {
  type: 'string',
  pattern:
    '^(?=[\\s\\S]*\\S)[^\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\u202a-\\u202e\\u2066-\\u2069]*$',
};

const ACTIONS = ['read', 'prepare', 'act'];
const STEP_KINDS = [...ACTIONS, 'approval'];
const KIND_FIELDS = {
  act: ['alreadyDone', 'rehearsal'],
  approval: ['shown', 'phrase', 'refused', 'silence', 'changes'],
};

const refuseOn = (kinds, fields) => ({
  if: { required: ['kind'], properties: { kind: { enum: kinds } } },
  then: { properties: Object.fromEntries(fields.map((field) => [field, false])) },
});
/** Refuses the fields of one step kind on every other kind. */
const onlyOnKind = ([kind, fields]) =>
  refuseOn(
    STEP_KINDS.filter((other) => other !== kind),
    fields,
  );

function buildWorkflowSpecSchema() {
  const date = { type: 'string', format: 'date', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
  return {
    ...identify('workflow-spec'),
    title: 'Workflow spec frontmatter',
    description:
      'Frontmatter of a spec that describes recurring work. It holds no status: approvals and runs say it, and a changed field would change the digest of an approved version.',
    ...closed(['id', 'title', 'slug', 'schemaVersion', 'profile', 'created', 'updated'], {
      id: { type: 'string', pattern: '^SPEC-\\d{3,}$' },
      title: PRINTABLE_TEXT,
      slug: { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' },
      schemaVersion: { const: VERSION },
      profile: { const: 'workflow' },
      created: date,
      updated: date,
    }),
  };
}

function buildWorkflowDefinitionSchema() {
  const trigger = closed(['kind', 'when', 'runKey'], {
    kind: { enum: ['schedule', 'event', 'person'] },
    when: ref('text'),
    startedBy: described('The person who starts a run.', ref('id')),
    runKey: described(
      'Tells two runs apart. A run key has only lowercase letters, digits and hyphens, up to 64 characters.',
      closed(['describe'], {
        describe: ref('text'),
        pattern: described(
          'JavaScript regular expression that a run key has to match. Add ^ and $ to match the whole key.',
          ref('text'),
        ),
      }),
    ),
  });
  const corrections = described(
    'What happens after a run that did not end well.',
    closed([], {
      rejected: ref('answer'),
      stopped: ref('answer'),
      failed: ref('answer'),
      wrong: ref('answer'),
    }),
  );
  const person = closed(['kind'], { kind: { enum: ['person', 'agent'] }, name: ref('text') });
  const system = closed(['allow', 'section'], {
    allow: described(
      'The kinds of step that may use the system.',
      listOf({ enum: ACTIONS }, { minItems: 1 }),
    ),
    signIn: { type: 'boolean' },
    access: closed([], {
      check: described('What shows that the sign-in works.', ref('text')),
      fixedBy: described('The person who can repair the access.', ref('id')),
    }),
    section: described(
      'Heading in private/sources.md beside the spec, which holds accounts, addresses and filters.',
      ref('text'),
    ),
  });
  const input = closed([], {
    from: {
      oneOf: [
        closed(['system'], { system: ref('id') }, { title: '{ system: id }' }),
        closed(['person'], { person: ref('id') }, { title: '{ person: id }' }),
        closed(['fixed'], { fixed: ref('text') }, { title: '{ fixed: text }' }),
      ],
    },
    due: described(
      'When the input is expected. Nothing starts or changes when it passes.',
      ref('text'),
    ),
    missing: described('The source gave no answer.', ref('inputAnswer')),
    late: described('The input has not come by the time it is expected.', ref('inputAnswer')),
    doubtful: described('The source answered, and the answer may be wrong.', ref('inputAnswer')),
    empty: described(
      'The source answered, and the answer is nothing: an amount of zero, an empty list, nobody.',
      ref('inputAnswer'),
    ),
  });
  const step = closed(
    ['kind', 'does'],
    {
      kind: described(
        "prepare includes a person's own work, such as an interview or a phone call. act changes something outside, for example sends, pays, publishes or deletes.",
        { enum: STEP_KINDS },
      ),
      does: ref('text'),
      owner: described('Who does the step, or who decides at an approval stop.', ref('id')),
      uses: described('Systems. Not on an approval stop.', listOf(ref('id'))),
      needs: described(
        'Inputs and results of earlier steps. On an act step and on an approval stop: results of earlier steps only, never an input, fixed ones included. An input is first read or prepared, so that the person sees it before the yes. On a stop they are the step results that a yes covers, with every step result that the act step behind it needs.',
        listOf(ref('id')),
      ),
      after: described(
        'Steps that are done first. Behind an approval stop, the answer that leads here.',
        listOf({
          oneOf: [
            { title: 'step id', ...ref('id') },
            closed(
              ['step', 'answer'],
              { step: ref('id'), answer: { enum: ['approved', 'refused'] } },
              { title: '{ step: id, answer: approved | refused }' },
            ),
          ],
        }),
      ),
      leaves: described('Names of the results. An approval stop leaves none.', listOf(ref('id'))),
      optional: described('A run can close while the step is open.', { type: 'boolean' }),
      alreadyDone: described('How to see whether the action already happened.', ref('text')),
      rehearsal: described('What a rehearsal does instead.', ref('text')),
      shown: described('What the person is shown.', listOf(ref('text'), { minItems: 1 })),
      phrase: described('The words of a yes. {key} stands for the run key.', ref('text')),
      refused: described('Whether a no closes the run or leads to another step.', {
        enum: ['close', 'continue'],
      }),
      silence: described('What happens while the person does not answer.', ref('text')),
      changes: described(
        'The earlier read or prepare step that the run goes back to when the person asks for changes.',
        ref('id'),
      ),
    },
    {
      allOf: [
        ...Object.entries(KIND_FIELDS).map(onlyOnKind),
        refuseOn(['approval'], ['uses', 'leaves']),
      ],
    },
  );

  const doAnswer = closed(['do'], { do: ref('text') }, { title: '{ do: text }' });
  const askAnswer = closed(
    ['ask'],
    { ask: ref('id'), question: ref('text') },
    { title: '{ ask: person, question: text }' },
  );
  return {
    ...identify('workflow-definition'),
    title: 'Workflow definition',
    description:
      'The YAML block under "## Workflow" in a workflow spec. The schema fixes shapes and value lists. Parts that an author can forget are optional here, so that a checker can name the step or input that lacks them.',
    ...closed(['trigger', 'corrections', 'people', 'systems', 'inputs', 'steps'], {
      trigger,
      corrections,
      people: mapOf('person'),
      systems: mapOf('system'),
      inputs: mapOf('input'),
      steps: { ...mapOf('step'), not: { maxProperties: 0 } },
    }),
    $defs: {
      id: { type: 'string', pattern: '^[a-z][a-z0-9-]*$' },
      text: PRINTABLE_TEXT,
      answer: { oneOf: [doAnswer, askAnswer] },
      inputAnswer: {
        oneOf: [doAnswer, askAnswer, { title: 'cannot-happen', const: 'cannot-happen' }],
      },
      person,
      system,
      input,
      step,
    },
  };
}

/** Protocol 1.26 contracts for the frontmatter and the fenced block of a workflow spec. */
export function buildWorkflowSchemas() {
  return new Map([
    ['workflow-spec.schema.json', buildWorkflowSpecSchema()],
    ['workflow-definition.schema.json', buildWorkflowDefinitionSchema()],
  ]);
}
