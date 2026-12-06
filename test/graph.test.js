import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createPatch, addModule, removeModule, addCable, removeCable,
  validateCable, wouldCreateCycle, findCycles, feedbackCableIds,
  topologicalOrder, noteEventCables, resetIds,
} from '../js/core/graph.js';

function buildStarterPatch() {
  const patch = createPatch('routing');
  const kb = addModule(patch, 'keyboard', 0, 0);
  const vco = addModule(patch, 'vco', 0, 0);
  const vcf = addModule(patch, 'vcf', 0, 0);
  const vca = addModule(patch, 'vca', 0, 0);
  const out = addModule(patch, 'output', 0, 0);
  addCable(patch, { node: vco.id, port: 'out' }, { node: vcf.id, port: 'in' });
  addCable(patch, { node: vcf.id, port: 'out' }, { node: vca.id, port: 'in' });
  addCable(patch, { node: vca.id, port: 'out' }, { node: out.id, port: 'in' });
  return { patch, kb, vco, vcf, vca, out };
}

test('signal routing: cables flow source → destination', () => {
  const { patch, vco, vcf } = buildStarterPatch();
  assert.equal(patch.cables.length, 3);
  const cable = patch.cables[0];
  assert.deepEqual(cable.from, { node: vco.id, port: 'out' });
  assert.deepEqual(cable.to, { node: vcf.id, port: 'in' });
});

test('signal routing: validation rejects bad ports and directions', () => {
  const { patch, vco, vcf, vca } = buildStarterPatch();
  assert.equal(validateCable(patch, { node: vco.id, port: 'nope' }, { node: vcf.id, port: 'in' }).ok, false);
  assert.equal(validateCable(patch, { node: vco.id, port: 'out' }, { node: vcf.id, port: 'nope' }).ok, false);
  // input → input must be rejected
  const res = validateCable(patch, { node: vcf.id, port: 'in' }, { node: vca.id, port: 'in' });
  assert.equal(res.ok, false);
  // unknown module
  assert.equal(validateCable(patch, { node: 'ghost', port: 'out' }, { node: vcf.id, port: 'in' }).ok, false);
  // self-patch
  assert.equal(validateCable(patch, { node: vco.id, port: 'out' }, { node: vco.id, port: 'voct' }).ok, false);
  // duplicate
  const dup = validateCable(patch, { node: vco.id, port: 'out' }, { node: vcf.id, port: 'in' });
  assert.equal(dup.ok, false);
});

test('signal routing: removing a module removes its cables', () => {
  const { patch, vcf } = buildStarterPatch();
  removeModule(patch, vcf.id);
  assert.equal(patch.cables.length, 1);
  assert.ok(!patch.cables.some((c) => c.from.node === vcf.id || c.to.node === vcf.id));
});

test('topological order respects signal flow', () => {
  const { patch, vco, vcf, vca, out } = buildStarterPatch();
  const { order, cyclic } = topologicalOrder(patch);
  assert.equal(cyclic.size, 0);
  const pos = (id) => order.indexOf(id);
  assert.ok(pos(vco.id) < pos(vcf.id));
  assert.ok(pos(vcf.id) < pos(vca.id));
  assert.ok(pos(vca.id) < pos(out.id));
});

test('cycle detection: a feedback loop is found and reported', () => {
  const patch = createPatch('feedback');
  const a = addModule(patch, 'vca', 0, 0); // has cv input
  const b = addModule(patch, 'vcf', 0, 0); // has cv input
  addCable(patch, { node: a.id, port: 'out' }, { node: b.id, port: 'cv' });
  addCable(patch, { node: b.id, port: 'out' }, { node: a.id, port: 'cv' });
  const cycles = findCycles(patch);
  assert.equal(cycles.length, 1);
  assert.equal(cycles[0].length, 2);
  const fb = feedbackCableIds(patch);
  assert.equal(fb.size, 2);
  const { order, cyclic } = topologicalOrder(patch);
  assert.ok(cyclic.has(a.id) && cyclic.has(b.id));
  assert.equal(order.length, 2);
});

test('cycle detection: linear chains and fans are acyclic', () => {
  const { patch, vco, vcf } = buildStarterPatch();
  addCable(patch, { node: vco.id, port: 'out' }, { node: vcf.id, port: 'cv' });
  assert.equal(findCycles(patch).length, 0);
  // vco→vcf edge already exists; a parallel edge closes no loop
  assert.equal(wouldCreateCycle(patch, vco.id, vcf.id), false);
  // but vcf→vco would close the existing vco→vcf path into a loop
  assert.equal(wouldCreateCycle(patch, vcf.id, vco.id), true);
});

test('cycle detection: wouldCreateCycle flags a closing edge before it exists', () => {
  const patch = createPatch('closing');
  const a = addModule(patch, 'vca', 0, 0);
  const b = addModule(patch, 'vca', 0, 0);
  addCable(patch, { node: a.id, port: 'out' }, { node: b.id, port: 'cv' });
  assert.equal(wouldCreateCycle(patch, b.id, a.id), true);
  assert.equal(wouldCreateCycle(patch, a.id, b.id), false);
});

test('note-event cables are identified for keyboard interception', () => {
  const patch = createPatch('notes');
  const kb = addModule(patch, 'keyboard', 0, 0);
  const adsr = addModule(patch, 'adsr', 0, 0);
  const lfo = addModule(patch, 'lfo', 0, 0);
  const vco = addModule(patch, 'vco', 0, 0);
  addCable(patch, { node: kb.id, port: 'gate' }, { node: adsr.id, port: 'gate' });
  addCable(patch, { node: kb.id, port: 'voct' }, { node: vco.id, port: 'voct' });
  addCable(patch, { node: lfo.id, port: 'out' }, { node: vco.id, port: 'voct' }); // real CV, not a note event
  const ids = noteEventCables(patch);
  assert.equal(ids.size, 2);
  assert.ok(ids.has(patch.cables[0].id));
  assert.ok(ids.has(patch.cables[1].id));
  assert.ok(!ids.has(patch.cables[2].id));
});

test('removeCable drops only the targeted cable', () => {
  const { patch, vco, vcf } = buildStarterPatch();
  const id = patch.cables[0].id;
  removeCable(patch, id);
  assert.equal(patch.cables.length, 2);
  assert.ok(!patch.cables.some((c) => c.id === id));
});