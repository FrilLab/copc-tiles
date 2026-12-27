import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as core from '@frillab/copc-adapter/core';
import { createCopcCoreNodeSource } from '@frillab/copc-tiles/adapter/copc-core';

function createFailingInput() {
  const reads = { count: 0 };
  const fail = async () => {
    reads.count += 1;
    throw new Error('backend-selection probe');
  };
  return { reads, input: { source: 'memory://backend-selection', readRange: fail, readRanges: fail, size: fail } };
}

async function captureError(open) {
  try {
    (await open()).close();
  } catch (error) {
    return error;
  }
  throw new Error('The failing probe source unexpectedly opened.');
}

const describe = (error) => ({ name: error.name, message: error.message, backend: error.backend });
const openTiles = (options) => createCopcCoreNodeSource({ sourceIdentity: 'probe', ...options });

// Omission must behave exactly like the installed Adapter's own default.
const direct = await captureError(() => core.createCopcContext(createFailingInput().input));
const connected = await captureError(() => openTiles({ input: createFailingInput().input }));
assert.deepEqual(describe(connected), describe(direct));
assert.notEqual(connected.name, 'TypeError', 'the default backend is accepted by the installed Adapter');

const providesCopcJs = 'copcJsBackend' in core;
const probe = createFailingInput();
const explicit = await captureError(() => openTiles({ input: probe.input, backend: 'copc-js' }));
if (providesCopcJs) {
  assert.notEqual(explicit.name, 'TypeError', 'explicit copc-js stays available where the Adapter provides it');
} else {
  assert.equal(explicit.name, 'TypeError');
  assert.match(explicit.message, /'copc-js' COPC backend was removed/);
  assert.equal(probe.reads.count, 0, 'the removed backend is rejected before source access');

  if (process.env.COPC_TILES_AUTZEN) {
    const source = await openTiles({ input: new Blob([await readFile(process.env.COPC_TILES_AUTZEN)]) });
    try {
      const page = await source.loadHierarchyPage(source.getRootHierarchyPage());
      const root = page.nodes.find((node) => node.key === '0-0-0-0');
      const view = await source.loadNode(root, { attributes: { rgb: true } });
      assert.equal(page.nodes.length, 278);
      assert.equal(view.pointCount, 61_201);
      console.log(`Default backend decoded Autzen root: ${page.nodes.length} hierarchy nodes, ${view.pointCount} points.`);
    } finally {
      source.close();
    }
  }
}
console.log(`Backend selection passed; installed Adapter ${providesCopcJs ? 'provides' : 'does not provide'} copc-js.`);
