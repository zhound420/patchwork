import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  noteToHz, applyFine, noteName, clampNote, keyToNote, isPlayKey, keyboardLayout,
} from '../js/core/notes.js';

test('oscillator frequency: A4 = 440 Hz', () => {
  assert.ok(Math.abs(noteToHz(69) - 440) < 1e-9);
});

test('oscillator frequency: middle C is 261.63 Hz', () => {
  assert.ok(Math.abs(noteToHz(60) - 261.6255653005986) < 1e-6);
});

test('oscillator frequency: every octave doubles', () => {
  for (let note = 24; note < 100; note++) {
    assert.ok(Math.abs(noteToHz(note + 12) - noteToHz(note) * 2) < 1e-9);
  }
});

test('oscillator frequency: semitone ratio is the 12th root of 2', () => {
  const ratio = noteToHz(61) / noteToHz(60);
  assert.ok(Math.abs(ratio - Math.pow(2, 1 / 12)) < 1e-12);
});

test('fine detune: +1200 cents is one octave up', () => {
  const hz = noteToHz(60);
  assert.ok(Math.abs(applyFine(hz, 1200) - hz * 2) < 1e-9);
  assert.ok(Math.abs(applyFine(hz, 0) - hz) < 1e-9);
  assert.ok(applyFine(hz, -50) < hz && applyFine(hz, 50) > hz);
});

test('note names round-trip through the chromatic scale', () => {
  assert.equal(noteName(60), 'C4');
  assert.equal(noteName(69), 'A4');
  assert.equal(noteName(21), 'A0');
  assert.equal(noteName(24), 'C1');
});

test('clampNote keeps MIDI notes in range', () => {
  assert.equal(clampNote(-5), 0);
  assert.equal(clampNote(200), 127);
  assert.equal(clampNote(60.4), 60);
});

test('computer keyboard maps to ascending chromatic notes', () => {
  const lower = keyToNote('z');
  const upper = keyToNote('q');
  assert.equal(lower, 48); // C3
  assert.equal(upper, 60); // C4
  assert.ok(keyToNote('s') > lower);
  assert.ok(keyToNote('u') > keyToNote('q'));
  assert.equal(keyToNote('Q'), 60); // case-insensitive
});

test('octave shift moves the keyboard layout by semitones', () => {
  assert.equal(keyToNote('z', 1), 60);
  assert.equal(keyToNote('z', -1), 36);
  assert.equal(keyToNote('q', 1), 72);
});

test('unmapped keys produce no note', () => {
  assert.equal(keyToNote('~'), null);
  assert.equal(isPlayKey('a'), false);
  assert.equal(isPlayKey('z'), true);
  assert.equal(isPlayKey('['), true);
});

test('on-screen keyboard layout alternates black and white keys', () => {
  const keys = keyboardLayout(48, 2); // C3..B4
  assert.equal(keys.length, 24);
  assert.equal(keys[0].note, 48);
  assert.equal(keys[0].black, false);
  assert.equal(keys[1].note, 49);
  assert.equal(keys[1].black, true);
  assert.equal(keys[0].label, 'C3');
});