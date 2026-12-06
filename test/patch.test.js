import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  serializePatch, deserializePatch, clonePatch, validatePatchFile, PatchError, PATCH_VERSION,
} from '../js/core/patch.js';
import {
  createPatch, addModule, addCable, removeModule,
} from '../js/core/graph.js';

function buildPatch() {
  const patch = createPatch('Demo Patch');
  const kb = addModule(patch, 'keyboard', 10, 20);
  const vco = addModule(patch, 'vco', 200, 40);
  const lfo = addModule(patch, 'lfo', 400, 40);
  const vcf = addModule(patch, 'vcf', 200, 280);
  const adsr = addModule(patch, 'adsr', 400, 280);
  const vca = addModule(patch, 'vca', 620, 280);
  const out = addModule(patch, 'output', 620, 40);
  addCable(patch, { node: kb.id, port: 'gate' }, { node: adsr.id, port: 'gate' });
  addCable(patch, { node: kb.id, port: 'voct' }, { node: vco.id, port: 'voct' });
  addCable(patch, { node: vco.id, port: 'out' }, { node: vcf.id, port: 'in' });
  addCable(patch, { node: lfo.id, port: 'out' }, { node: vcf.id, port: 'cv' });
  addCable(patch, { node: vcf.id, port: 'out' }, { node: vca.id, port: 'in' });
  addCable(patch, { node: adsr.id, port: 'env' }, { node: vca.id, port: 'cv' });
  addCable(patch, { node: vca.id, port: 'out' }, { node: out.id, port: 'in' });
  return { patch, vco, vcf, lfo };
}

test('serialization round-trips a full patch exactly', () => {
  const { patch } = buildPatch();
  const json = serializePatch(patch);
  const restored = deserializePatch(json);
  assert.deepEqual(restored, JSON.parse(JSON.stringify(patch)));
});

test('serialization preserves module params and positions', () => {
  const { patch, vco, vcf, lfo } = buildPatch();
  patch.modules.find((m) => m.id === vco.id).params.fine = -12;
  patch.modules.find((m) => m.id === vcf.id).params.cutoff = 4200;
  patch.modules.find((m) => m.id === lfo.id).params.rate = 6.5;
  const restored = deserializePatch(serializePatch(patch));
  assert.equal(restored.modules.find((m) => m.id === vco.id).params.fine, -12);
  assert.equal(restored.modules.find((m) => m.id === vcf.id).params.cutoff, 4200);
  assert.equal(restored.modules.find((m) => m.id === lfo.id).params.rate, 6.5);
});

test('serialization clamps out-of-range params and fills defaults', () => {
  const patch = createPatch('clamp');
  const vco = addModule(patch, 'vco', 0, 0);
  // simulate a hand-edited file with junk params
  const raw = {
    version: PATCH_VERSION,
    name: 'x',
    modules: [{ id: vco.id, type: 'vco', x: 5, y: 5, params: { level: 99, fine: 'nope' } }],
    cables: [],
  };
  const restored = deserializePatch(raw);
  assert.equal(restored.modules[0].params.level, 1); // clamped to max
  assert.equal(restored.modules[0].params.fine, 0); // junk → default
});

test('deserialize rejects corrupt JSON with a clear error', () => {
  assert.throws(() => deserializePatch('{not json'), PatchError);
  assert.throws(() => deserializePatch('[]'), PatchError);
  assert.throws(() => deserializePatch({ version: 99 }), /version/i);
  assert.throws(() => deserializePatch({ version: 1 }), /module list/i);
});

test('deserialize rejects unknown module types and dangling cables', () => {
  assert.throws(
    () => deserializePatch({ version: 1, name: 'x', modules: [{ id: 'm1', type: 'warp-drive' }], cables: [] }),
    /Unknown module type/i
  );
  assert.throws(
    () => deserializePatch({
      version: 1, name: 'x',
      modules: [
        { id: 'm1', type: 'vco' },
        { id: 'm2', type: 'vcf' },
      ],
      cables: [{ id: 'c1', from: { node: 'm1', port: 'out' }, to: { node: 'ghost', port: 'in' } }],
    }),
    /missing module/i
  );
  assert.throws(
    () => deserializePatch({
      version: 1, name: 'x',
      modules: [
        { id: 'm1', type: 'vco' },
        { id: 'm2', type: 'vcf' },
      ],
      cables: [{ id: 'c1', from: { node: 'm2', port: 'in' }, to: { node: 'm1', port: 'out' } }],
    }),
    /not an output/i
  );
});

test('deserialize rejects duplicate cables and self-patches', () => {
  const base = {
    version: 1, name: 'x',
    modules: [
      { id: 'm1', type: 'vco' },
      { id: 'm2', type: 'vcf' },
    ],
  };
  const cable = { id: 'c1', from: { node: 'm1', port: 'out' }, to: { node: 'm2', port: 'in' } };
  assert.throws(
    () => deserializePatch({ ...base, cables: [cable, { ...cable, id: 'c2' }] }),
    /Duplicate cable/i
  );
  assert.throws(
    () => deserializePatch({
      ...base,
      cables: [{ id: 'c1', from: { node: 'm1', port: 'out' }, to: { node: 'm1', port: 'voct' } }],
    }),
    /itself/i
  );
});

test('validatePatchFile reports ok/errors without throwing', () => {
  const { patch } = buildPatch();
  assert.equal(validatePatchFile(serializePatch(patch)).ok, true);
  const bad = validatePatchFile('%%%');
  assert.equal(bad.ok, false);
  assert.ok(bad.error.length > 0);
});

test('clonePatch produces an independent deep copy', () => {
  const { patch, vco } = buildPatch();
  const copy = clonePatch(patch);
  copy.modules.find((m) => m.id === vco.id).params.fine = 33;
  assert.notEqual(patch.modules.find((m) => m.id === vco.id).params.fine, 33);
});

test('empty patches round-trip', () => {
  const patch = createPatch('Empty');
  const restored = deserializePatch(serializePatch(patch));
  assert.deepEqual(restored, { version: 1, name: 'Empty', modules: [], cables: [] });
});