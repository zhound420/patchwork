import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adsrValue, settleTime, validateAdsrfParams, ADSR_DEFAULTS } from '../js/core/envelope.js';

const P = ADSR_DEFAULTS;

test('envelope starts silent before the gate', () => {
  assert.equal(adsrValue(0, P, 0.5), 0);
  assert.equal(adsrValue(0.4999, P, 0.5), 0);
});

test('envelope attack rises linearly to peak 1', () => {
  const A = 0.2;
  const p = { ...P, attack: A };
  assert.equal(adsrValue(0.1, p, 0), 0.5);
  assert.ok(Math.abs(adsrValue(A, p, 0) - 1) < 1e-9);
  // monotonic rise
  let prev = -1;
  for (let t = 0; t <= A; t += A / 50) {
    const v = adsrValue(t, p, 0);
    assert.ok(v >= prev - 1e-12);
    prev = v;
  }
});

test('envelope decay settles toward the sustain level', () => {
  const p = { ...P, attack: 0.01, decay: 0.5, sustain: 0.4 };
  const atSettle = adsrValue(settleTime(p) + 0.001, p, 0);
  assert.ok(Math.abs(atSettle - 0.4) < 0.01);
  // decay is monotonically decreasing from peak toward sustain
  let prev = adsrValue(0.01, p, 0);
  for (let t = 0.02; t < 2; t += 0.02) {
    const v = adsrValue(t, p, 0);
    assert.ok(v <= prev + 1e-12);
    prev = v;
  }
});

test('envelope holds sustain while the gate is up', () => {
  const p = { ...P, sustain: 0.7, decay: 0.05 };
  const v1 = adsrValue(1.0, p, 0, null);
  const v2 = adsrValue(5.0, p, 0, null);
  assert.ok(Math.abs(v1 - 0.7) < 0.01);
  assert.ok(Math.abs(v2 - v1) < 0.01);
});

test('envelope release falls linearly to zero after gate-off', () => {
  const p = { ...P, attack: 0.01, decay: 0.05, sustain: 0.6, release: 0.4 };
  const gateOff = 0.5;
  const vAtOff = adsrValue(gateOff, p, 0, gateOff);
  assert.ok(vAtOff > 0.5 && vAtOff <= 0.61);
  const mid = adsrValue(gateOff + 0.2, p, 0, gateOff);
  assert.ok(Math.abs(mid - vAtOff / 2) < 0.01);
  assert.equal(adsrValue(gateOff + 0.4, p, 0, gateOff), 0);
  assert.equal(adsrValue(gateOff + 1.0, p, 0, gateOff), 0);
});

test('envelope released during attack still reaches zero', () => {
  const p = { ...P, attack: 1.0, release: 0.2 };
  const gateOff = 0.3; // mid-attack, value ≈ 0.3
  const vAtOff = adsrValue(gateOff, p, 0, gateOff);
  assert.ok(Math.abs(vAtOff - 0.3) < 0.01);
  assert.equal(adsrValue(gateOff + 0.2, p, 0, gateOff), 0);
});

test('envelope with sustain=1 never decays below 1', () => {
  const p = { ...P, attack: 0.01, decay: 0.5, sustain: 1 };
  assert.ok(Math.abs(adsrValue(3.0, p, 0, null) - 1) < 1e-9);
});

test('envelope with sustain=0 decays to silence while gated', () => {
  const p = { ...P, attack: 0.01, decay: 0.2, sustain: 0 };
  assert.ok(adsrValue(3.0, p, 0, null) < 0.01);
});

test('gate-off later than gate-on is respected (retrigger window)', () => {
  const p = { ...P, attack: 0.01, decay: 0.05, sustain: 0.8, release: 0.1 };
  // held value before gate-off, then release
  assert.ok(adsrValue(0.2, p, 0, 0.3) > 0.7);
  assert.equal(adsrValue(0.4, p, 0, 0.3), 0);
});

test('validateAdsrfParams rejects nonsense but accepts defaults', () => {
  assert.equal(validateAdsrfParams(ADSR_DEFAULTS), null);
  assert.notEqual(validateAdsrfParams({ ...ADSR_DEFAULTS, attack: -1 }), null);
  assert.notEqual(validateAdsrfParams({ ...ADSR_DEFAULTS, sustain: 2 }), null);
  assert.notEqual(validateAdsrfParams({ ...ADSR_DEFAULTS, release: 'x' }), null);
});