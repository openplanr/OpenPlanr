import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { createContext, Script } from 'node:vm';
import { renderArtifactStageRuntimeAsset } from '../../packages/artifact/scripts/generate-artifact-shell.mjs';

const root = resolve(import.meta.dirname, '../..');
const artifactRoot = resolve(root, 'packages/artifact');
const readableStage = renderArtifactStageRuntimeAsset({
  projectRoot: artifactRoot,
  compact: false,
});

test('the readable stage keeps the compact stage program and the same public behavior', () => {
  const compact = renderArtifactStageRuntimeAsset({ projectRoot: artifactRoot });
  const explicit = renderArtifactStageRuntimeAsset({ projectRoot: artifactRoot, compact: true });
  assert.ok(
    compact === explicit,
    `the default stage is ${compact.length} characters, compact: true ${explicit.length}`,
  );
  assert.ok(readableStage.length > compact.length);
  const load = (source) => {
    const context = createContext({
      queueMicrotask,
      structuredClone,
      TextEncoder,
      TextDecoder,
      URL,
    });
    new Script(source).runInContext(context);
    return new Script('OpenPlanrArtifactStage').runInContext(context);
  };
  const expected = load(compact);
  const actual = load(readableStage);
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());
  for (const key of Object.keys(expected))
    assert.equal(typeof actual[key], typeof expected[key], key);
  const outcome = (stage, call) => {
    try {
      return { value: JSON.parse(JSON.stringify(call(stage))) };
    } catch (error) {
      return { error: `${error.name}: ${error.message}` };
    }
  };
  const same = (call, label) =>
    assert.deepEqual(outcome(actual, call), outcome(expected, call), label);
  same((stage) => stage.ARTIFACT_STAGE_EVENTS, 'events');
  same((stage) => stage.ARTIFACT_STAGE_LIMITS, 'limits');
  const rect = { left: 10, top: 20, width: 400, height: 300 };
  for (const point of [
    { x: 10, y: 20 },
    { clientX: 210, clientY: 170 },
    { x: 999, y: -5 },
  ])
    same((stage) => stage.clientPointToNormalized(rect, point), 'client to normalized');
  same(
    (stage) => stage.normalizedPointToClient(rect, { x: 0.25, y: 0.75 }),
    'normalized to client',
  );
  same((stage) => stage.clientPointToNormalized({ ...rect, width: 0 }, { x: 1, y: 1 }), 'bounds');
  const payload = {
    artifacts: [
      { id: 'overview', title: 'Overview' },
      { id: 'detail', title: 'Detail' },
    ],
  };
  for (const actions of [
    [],
    [{ type: 'set-active', artifactId: 'detail' }],
    [{ type: 'set-active', artifactId: 'missing' }],
    [
      { type: 'set-view-mode', viewMode: 'split' },
      { type: 'set-active', artifactId: 'detail' },
    ],
    [{ type: 'unknown' }],
  ])
    same((stage) => {
      let state = stage.createArtifactStageState(payload);
      for (const action of actions) state = stage.reduceArtifactStageState(state, action);
      return { state, visible: stage.visibleArtifactIds(state) };
    }, JSON.stringify(actions));
  same((stage) => stage.createArtifactStagePayload(payload), 'payload');
});
