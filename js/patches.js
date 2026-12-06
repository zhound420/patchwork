// Demonstration patches. Each build() returns a fully wired patch using the
// pure core graph API, so demos are validated by the same code paths as
// user-made patches.

import { createPatch, addModule, addCable } from './core/graph.js';

function setParams(mod, params) {
  Object.assign(mod.params, params);
}

function link(patch, from, fromPort, to, toPort) {
  addCable(patch, { node: from.id, port: fromPort }, { node: to.id, port: toPort });
}

/** The acceptance patch: VCO→VCF, LFO→cutoff, VCF→VCA, ADSR→VCA CV. */
function firstSound() {
  const patch = createPatch('First Sound');
  const kb = addModule(patch, 'keyboard', 24, 470);
  const vco = addModule(patch, 'vco', 40, 56);
  const lfo = addModule(patch, 'lfo', 248, 56);
  const vcf = addModule(patch, 'vcf', 448, 56);
  const adsr = addModule(patch, 'adsr', 648, 56);
  const vca = addModule(patch, 'vca', 848, 56);
  const out = addModule(patch, 'output', 1036, 56);
  const scope = addModule(patch, 'scope', 448, 330);

  setParams(vco, { wave: 'saw', level: 0.85, fine: 0 });
  setParams(lfo, { rate: 4.5, depth: 0.65, wave: 'sine' });
  setParams(vcf, { mode: 'low', cutoff: 1500, reso: 3.2 });
  setParams(adsr, { attack: 0.012, decay: 0.3, sustain: 0.55, release: 0.4 });
  setParams(vca, { level: 0 }); // pure envelope-controlled amplifier
  setParams(out, { master: 0.85 });

  link(patch, kb, 'gate', adsr, 'gate');
  link(patch, kb, 'voct', vco, 'voct');
  link(patch, vco, 'out', vcf, 'in');
  link(patch, lfo, 'out', vcf, 'cv');
  link(patch, vcf, 'out', vca, 'in');
  link(patch, adsr, 'env', vca, 'cv');
  link(patch, vca, 'out', out, 'in');
  link(patch, vca, 'out', scope, 'in');
  return patch;
}

function subBass() {
  const patch = createPatch('Sub Bass');
  const kb = addModule(patch, 'keyboard', 24, 470);
  const vco = addModule(patch, 'vco', 40, 56);
  const vcf = addModule(patch, 'vcf', 248, 56);
  const adsr = addModule(patch, 'adsr', 448, 56);
  const vca = addModule(patch, 'vca', 648, 56);
  const out = addModule(patch, 'output', 836, 56);
  const scope = addModule(patch, 'scope', 448, 330);

  setParams(vco, { wave: 'square', level: 0.75 });
  setParams(vcf, { mode: 'low', cutoff: 900, reso: 5.5 });
  setParams(adsr, { attack: 0.004, decay: 0.32, sustain: 0.15, release: 0.14 });
  setParams(vca, { level: 0.95 });
  setParams(out, { master: 0.9 });

  link(patch, kb, 'gate', adsr, 'gate');
  link(patch, kb, 'voct', vco, 'voct');
  link(patch, vco, 'out', vcf, 'in');
  link(patch, adsr, 'env', vcf, 'cv'); // filter envelope
  link(patch, vcf, 'out', vca, 'in');
  link(patch, vca, 'out', out, 'in');
  link(patch, vca, 'out', scope, 'in');
  return patch;
}

function glassPad() {
  const patch = createPatch('Glass Pad');
  const kb = addModule(patch, 'keyboard', 24, 480);
  const vco1 = addModule(patch, 'vco', 40, 48);
  const vco2 = addModule(patch, 'vco', 240, 48);
  const mix = addModule(patch, 'mixer', 448, 40);
  const lfo = addModule(patch, 'lfo', 712, 48);
  const vcf = addModule(patch, 'vcf', 912, 48);
  const adsr = addModule(patch, 'adsr', 1112, 48);
  const spec = addModule(patch, 'spectrum', 448, 336);
  const vca = addModule(patch, 'vca', 1112, 336);
  const out = addModule(patch, 'output', 1300, 336);

  setParams(vco1, { wave: 'saw', fine: -7, level: 0.5 });
  setParams(vco2, { wave: 'triangle', fine: 7, level: 0.55 });
  setParams(mix, { ch1: 0.8, ch2: 0.8, master: 0.9 });
  setParams(lfo, { rate: 0.18, depth: 0.5, wave: 'triangle' });
  setParams(vcf, { mode: 'low', cutoff: 2200, reso: 1.4 });
  setParams(adsr, { attack: 1.6, decay: 1.2, sustain: 0.75, release: 3 });
  setParams(vca, { level: 0 });
  setParams(out, { master: 0.8 });

  link(patch, kb, 'gate', adsr, 'gate');
  link(patch, kb, 'voct', vco1, 'voct');
  link(patch, kb, 'voct', vco2, 'voct');
  link(patch, vco1, 'out', mix, 'in1');
  link(patch, vco2, 'out', mix, 'in2');
  link(patch, mix, 'out', vcf, 'in');
  link(patch, lfo, 'out', vcf, 'cv');
  link(patch, vcf, 'out', vca, 'in');
  link(patch, adsr, 'env', vca, 'cv');
  link(patch, vca, 'out', out, 'in');
  link(patch, vca, 'out', spec, 'in');
  return patch;
}

function pluckPerc() {
  const patch = createPatch('Pluck Percussion');
  const kb = addModule(patch, 'keyboard', 24, 470);
  const vco = addModule(patch, 'vco', 40, 56);
  const noise = addModule(patch, 'noise', 240, 56);
  const mix = addModule(patch, 'mixer', 428, 40);
  const vcf = addModule(patch, 'vcf', 688, 56);
  const adsr = addModule(patch, 'adsr', 884, 56);
  const vca = addModule(patch, 'vca', 1080, 56);
  const out = addModule(patch, 'output', 1250, 56);
  const scope = addModule(patch, 'scope', 688, 330);

  setParams(vco, { wave: 'square', fine: 4, level: 0.55 });
  setParams(noise, { color: 'white', level: 0.5 });
  setParams(mix, { ch1: 0.9, ch2: 0.5, master: 0.95 });
  setParams(vcf, { mode: 'low', cutoff: 3600, reso: 4.5 });
  setParams(adsr, { attack: 0.002, decay: 0.22, sustain: 0, release: 0.12 });
  setParams(vca, { level: 0 });
  setParams(out, { master: 0.85 });

  link(patch, kb, 'gate', adsr, 'gate');
  link(patch, kb, 'voct', vco, 'voct');
  link(patch, vco, 'out', mix, 'in1');
  link(patch, noise, 'out', mix, 'in2');
  link(patch, mix, 'out', vcf, 'in');
  link(patch, adsr, 'env', vcf, 'cv');
  link(patch, adsr, 'env', vca, 'cv');
  link(patch, vcf, 'out', vca, 'in');
  link(patch, vca, 'out', out, 'in');
  link(patch, vca, 'out', scope, 'in');
  return patch;
}

function wobbleBass() {
  const patch = createPatch('Wobble Bass');
  const kb = addModule(patch, 'keyboard', 24, 470);
  const vco = addModule(patch, 'vco', 40, 56);
  const lfo = addModule(patch, 'lfo', 248, 56);
  const vcf = addModule(patch, 'vcf', 448, 56);
  const adsr = addModule(patch, 'adsr', 648, 56);
  const vca = addModule(patch, 'vca', 848, 56);
  const out = addModule(patch, 'output', 1036, 56);
  const spec = addModule(patch, 'spectrum', 648, 330);

  setParams(vco, { wave: 'saw', level: 0.9 });
  setParams(lfo, { rate: 3.4, depth: 0.9, wave: 'sine' });
  setParams(vcf, { mode: 'low', cutoff: 520, reso: 11 });
  setParams(adsr, { attack: 0.01, decay: 0.3, sustain: 0.8, release: 0.2 });
  setParams(vca, { level: 0 });
  setParams(out, { master: 0.85 });

  link(patch, kb, 'gate', adsr, 'gate');
  link(patch, kb, 'voct', vco, 'voct');
  link(patch, vco, 'out', vcf, 'in');
  link(patch, lfo, 'out', vcf, 'cv');
  link(patch, adsr, 'env', vca, 'cv');
  link(patch, vcf, 'out', vca, 'in');
  link(patch, vca, 'out', out, 'in');
  link(patch, vca, 'out', spec, 'in');
  return patch;
}

export const DEMOS = [
  { id: 'first-sound', name: 'First Sound', build: firstSound },
  { id: 'sub-bass', name: 'Sub Bass', build: subBass },
  { id: 'glass-pad', name: 'Glass Pad', build: glassPad },
  { id: 'pluck', name: 'Pluck Percussion', build: pluckPerc },
  { id: 'wobble', name: 'Wobble Bass', build: wobbleBass },
];

export function buildDemo(id) {
  const demo = DEMOS.find((d) => d.id === id) || DEMOS[0];
  return demo.build();
}
