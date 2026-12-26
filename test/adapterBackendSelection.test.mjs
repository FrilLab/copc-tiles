import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

// Replace Adapter Core only for this instance of the connector, so the value
// handed to createCopcContext is observed without depending on which backends
// the installed Adapter release provides.
const stub = `data:text/javascript,${encodeURIComponent(`
  export async function createCopcContext(...args) {
    return globalThis.__createCopcContextStub(...args);
  }
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === '@frillab/copc-adapter/core' && context.parentURL?.includes('backend-selection-stub')) {
      return { url: ${JSON.stringify(stub)}, format: 'module', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
`)}`);
const { createCopcCoreNodeSource } = await import('../src/adapter/copcCoreAdapter.ts?backend-selection-stub');

async function openWith(options, open = () => createSource()) {
  const calls = [];
  globalThis.__createCopcContextStub = (...args) => {
    calls.push(args);
    return open();
  };
  try {
    const result = await createCopcCoreNodeSource({
      input: 'https://example.com/data.copc.laz',
      sourceIdentity: 'opaque-source',
      ...options,
    }).then((source) => ({ source }), (error) => ({ error }));
    return { ...result, calls };
  } finally {
    delete globalThis.__createCopcContextStub;
  }
}

function createSource() {
  return {
    sourceGeneration: 0,
    transformGeneration: 0,
    transformPlan: { identity: { key: 'plan' } },
    getConservativeNodeEcefBounds() {},
    isCurrent: () => true,
    close() {},
  };
}

test('an omitted backend is left for the installed Adapter to choose', async () => {
  const { calls, error } = await openWith({ contextOptions: { heightOffsetMeters: 2 } });
  assert.equal(error, undefined);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ['https://example.com/data.copc.laz', undefined, { heightOffsetMeters: 2 }]);
});

for (const backend of ['rust', 'copc-js']) {
  test(`an explicit ${backend} backend reaches the Adapter unchanged`, async () => {
    const { calls, error } = await openWith({ backend });
    assert.equal(error, undefined);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][1], backend);
  });
}

test('an Adapter error for a removed backend is surfaced without retrying another backend', async () => {
  const removed = new TypeError("The 'copc-js' COPC backend was removed.");
  const { calls, error } = await openWith({ backend: 'copc-js' }, () => { throw removed; });
  assert.equal(error, removed);
  assert.equal(calls.length, 1);
});
