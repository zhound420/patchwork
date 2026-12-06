// Module registry: the single source of truth for module types, their
// parameters, and their jack ports. Consumed by the engine (audio), the UI
// (panels), and the patch validator (serialization). Pure data — no DOM.

export const MODULE_TYPES = {
  keyboard: {
    name: 'KEYBOARD',
    subtitle: 'Note & Gate Source',
    family: 'source',
    poly: false,
    width: 356,
    height: 196,
    params: [
      { id: 'octave', label: 'OCT', kind: 'int', min: -2, max: 2, def: 0 },
    ],
    inputs: [],
    outputs: [
      { id: 'gate', label: 'GATE', kind: 'gate' },
      { id: 'voct', label: 'V/OCT', kind: 'cv' },
    ],
  },

  vco: {
    name: 'VCO',
    subtitle: 'Voltage-Controlled Oscillator',
    family: 'source',
    poly: true,
    width: 176,
    height: 264,
    params: [
      { id: 'wave', label: 'WAVE', kind: 'selector', options: ['sine', 'saw', 'square', 'triangle'], def: 'saw' },
      { id: 'fine', label: 'FINE', min: -50, max: 50, def: 0, unit: 'ct', curve: 'lin' },
      { id: 'level', label: 'LEVEL', min: 0, max: 1, def: 0.85, curve: 'lin', format: 'pct' },
    ],
    inputs: [
      { id: 'voct', label: 'V/OCT', kind: 'cv', scale: 25 },
    ],
    outputs: [
      { id: 'out', label: 'OUT', kind: 'audio' },
    ],
  },

  noise: {
    name: 'NOISE',
    subtitle: 'White / Pink Source',
    family: 'source',
    poly: false,
    width: 172,
    height: 200,
    params: [
      { id: 'color', label: 'COLOR', kind: 'selector', options: ['white', 'pink'], def: 'white' },
      { id: 'level', label: 'LEVEL', min: 0, max: 1, def: 0.5, curve: 'lin', format: 'pct' },
    ],
    inputs: [
      { id: 'gate', label: 'GATE', kind: 'gate', scale: 1 },
    ],
    outputs: [
      { id: 'out', label: 'OUT', kind: 'audio' },
    ],
  },

  vcf: {
    name: 'VCF',
    subtitle: 'Voltage-Controlled Filter',
    family: 'shaper',
    poly: true,
    width: 176,
    height: 264,
    params: [
      { id: 'mode', label: 'MODE', kind: 'selector', options: ['low', 'high'], def: 'low' },
      { id: 'cutoff', label: 'CUTOFF', min: 20, max: 18000, def: 1600, unit: 'Hz', curve: 'log' },
      { id: 'reso', label: 'RESO', min: 0.1, max: 20, def: 1.2, curve: 'log', format: 'q' },
    ],
    inputs: [
      { id: 'in', label: 'IN', kind: 'audio' },
      { id: 'cv', label: 'CV', kind: 'cv', scale: 3000 },
    ],
    outputs: [
      { id: 'out', label: 'OUT', kind: 'audio' },
    ],
  },

  adsr: {
    name: 'ADSR',
    subtitle: 'Envelope Generator',
    family: 'shaper',
    poly: true,
    width: 176,
    height: 252,
    params: [
      { id: 'attack', label: 'ATTACK', min: 0.001, max: 6, def: 0.01, unit: 's', curve: 'log' },
      { id: 'decay', label: 'DECAY', min: 0.005, max: 6, def: 0.25, unit: 's', curve: 'log' },
      { id: 'sustain', label: 'SUSTAIN', min: 0, max: 1, def: 0.6, curve: 'lin', format: 'pct' },
      { id: 'release', label: 'RELEASE', min: 0.01, max: 8, def: 0.35, unit: 's', curve: 'log' },
    ],
    inputs: [
      { id: 'gate', label: 'GATE', kind: 'gate', scale: 1 },
    ],
    outputs: [
      { id: 'env', label: 'ENV', kind: 'cv' },
    ],
  },

  lfo: {
    name: 'LFO',
    subtitle: 'Low-Frequency Oscillator',
    family: 'mod',
    poly: false,
    width: 172,
    height: 264,
    params: [
      { id: 'rate', label: 'RATE', min: 0.05, max: 40, def: 1.2, unit: 'Hz', curve: 'log' },
      { id: 'depth', label: 'DEPTH', min: 0, max: 1, def: 0.7, curve: 'lin', format: 'pct' },
      { id: 'wave', label: 'WAVE', kind: 'selector', options: ['sine', 'triangle', 'square', 'saw'], def: 'sine' },
    ],
    inputs: [],
    outputs: [
      { id: 'out', label: 'OUT', kind: 'cv' },
    ],
  },

  mixer: {
    name: 'MIXER',
    subtitle: '4-Channel Summing Amp',
    family: 'util',
    poly: false,
    width: 240,
    height: 248,
    params: [
      { id: 'ch1', label: '1', min: 0, max: 1.25, def: 1, curve: 'lin', format: 'pct' },
      { id: 'ch2', label: '2', min: 0, max: 1.25, def: 1, curve: 'lin', format: 'pct' },
      { id: 'ch3', label: '3', min: 0, max: 1.25, def: 1, curve: 'lin', format: 'pct' },
      { id: 'ch4', label: '4', min: 0, max: 1.25, def: 1, curve: 'lin', format: 'pct' },
      { id: 'master', label: 'MASTER', min: 0, max: 1.5, def: 1, curve: 'lin', format: 'pct' },
    ],
    inputs: [
      { id: 'in1', label: '1', kind: 'audio' },
      { id: 'in2', label: '2', kind: 'audio' },
      { id: 'in3', label: '3', kind: 'audio' },
      { id: 'in4', label: '4', kind: 'audio' },
    ],
    outputs: [
      { id: 'out', label: 'OUT', kind: 'audio' },
    ],
  },

  vca: {
    name: 'VCA',
    subtitle: 'Gain / Amplifier',
    family: 'shaper',
    poly: true,
    width: 150,
    height: 184,
    params: [
      { id: 'level', label: 'LEVEL', min: 0, max: 1.25, def: 0.9, curve: 'lin', format: 'pct' },
    ],
    inputs: [
      { id: 'in', label: 'IN', kind: 'audio' },
      { id: 'cv', label: 'CV', kind: 'cv', scale: 1 },
    ],
    outputs: [
      { id: 'out', label: 'OUT', kind: 'audio' },
    ],
  },

  output: {
    name: 'OUTPUT',
    subtitle: 'Master & Metering',
    family: 'util',
    poly: false,
    width: 150,
    height: 208,
    params: [
      { id: 'master', label: 'MASTER', min: 0, max: 1.4, def: 0.85, curve: 'lin', format: 'pct' },
    ],
    inputs: [
      { id: 'in', label: 'IN', kind: 'audio' },
    ],
    outputs: [],
  },

  scope: {
    name: 'SCOPE',
    subtitle: 'Oscilloscope',
    family: 'util',
    poly: false,
    width: 224,
    height: 208,
    params: [],
    inputs: [
      { id: 'in', label: 'IN', kind: 'audio' },
    ],
    outputs: [],
  },

  spectrum: {
    name: 'SPECTRUM',
    subtitle: 'Frequency Analyzer',
    family: 'util',
    poly: false,
    width: 224,
    height: 208,
    params: [],
    inputs: [
      { id: 'in', label: 'IN', kind: 'audio' },
    ],
    outputs: [],
  },
};

export function getModuleType(typeId) {
  const def = MODULE_TYPES[typeId];
  if (!def) throw new Error(`Unknown module type: ${typeId}`);
  return def;
}

export function findPort(typeId, portId, direction) {
  const def = getModuleType(typeId);
  const list = direction === 'in' ? def.inputs : def.outputs;
  return list.find((p) => p.id === portId) || null;
}

export function defaultParams(typeId) {
  const def = getModuleType(typeId);
  const params = {};
  for (const p of def.params) params[p.id] = p.def;
  return params;
}

export const FAMILY_COLORS = {
  source: '#3f8d82',
  shaper: '#c07a3a',
  mod: '#5d6f96',
  util: '#7d838c',
};