// Module panel views: brushed-aluminum faceplate with engraved labels,
// rotary controls, patch jacks and per-type extras (piano, scope glass,
// spectrum analyzer, output metering).

import { MODULE_TYPES, FAMILY_COLORS } from '../core/modules.js';
import { keyboardLayout, noteName } from '../core/notes.js';
import { createKnob } from './knob.js';

function screws(host) {
  for (const pos of ['tl', 'tr', 'bl', 'br']) {
    const s = document.createElement('span');
    s.className = `screw screw-${pos}`;
    s.setAttribute('aria-hidden', 'true');
    host.appendChild(s);
  }
}

function jackUnit(port, dir, modId) {
  const wrap = document.createElement('div');
  wrap.className = 'jack-unit';
  const jack = document.createElement('div');
  jack.className = `jack jack-${port.kind} jack-${dir}`;
  jack.dataset.node = modId;
  jack.dataset.port = port.id;
  jack.dataset.dir = dir;
  jack.title = `${port.label} ${dir === 'out' ? 'output' : 'input'}`;
  const hole = document.createElement('span');
  hole.className = 'jack-hole';
  jack.appendChild(hole);
  const label = document.createElement('span');
  label.className = 'jack-label';
  label.textContent = port.label;
  wrap.append(jack, label);
  return wrap;
}

/**
 * Build the panel for one module.
 * callbacks: {
 *   onParam(modId, paramId, value, commit),
 *   onRemove(modId),
 *   onNote(note, on),
 *   onJackDragStart(jackEl, portRef),   // output jacks → cable dragging
 *   onKeyboardOctave(modId, delta),
 * }
 */
export function createModuleView(mod, callbacks) {
  const def = MODULE_TYPES[mod.type];
  const el = document.createElement('section');
  el.className = `module family-${def.family}`;
  el.dataset.id = mod.id;
  el.dataset.type = mod.type;
  el.style.width = `${def.width}px`;
  el.style.height = `${def.height}px`;

  const panel = document.createElement('div');
  panel.className = 'module-panel';
  panel.style.setProperty('--accent', FAMILY_COLORS[def.family] || '#7d838c');
  screws(panel);

  // ---- header (drag handle) ----
  const head = document.createElement('header');
  head.className = 'module-head';
  head.innerHTML = `
    <div class="module-title">
      <h3>${def.name}</h3>
      <p>${def.subtitle}</p>
    </div>
  `;
  const removeBtn = document.createElement('button');
  removeBtn.className = 'mod-remove';
  removeBtn.title = `Remove ${def.name}`;
  removeBtn.setAttribute('aria-label', `Remove ${def.name}`);
  removeBtn.textContent = '×';
  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onRemove(mod.id);
  });
  head.appendChild(removeBtn);
  panel.appendChild(head);

  const body = document.createElement('div');
  body.className = 'module-body';

  // ---- type-specific extras above the jack row ----
  let pianoEl = null;
  let screenCanvas = null;
  let meterEl = null;

  if (mod.type === 'keyboard') {
    pianoEl = document.createElement('div');
    pianoEl.className = 'piano';
    body.appendChild(pianoEl);
    renderPiano(pianoEl, mod, callbacks);
  } else if (mod.type === 'scope' || mod.type === 'spectrum') {
    const glass = document.createElement('div');
    glass.className = 'screen-glass';
    screenCanvas = document.createElement('canvas');
    screenCanvas.className = 'screen';
    screenCanvas.width = 448;
    screenCanvas.height = 220;
    glass.appendChild(screenCanvas);
    body.appendChild(glass);
  } else if (mod.type === 'output') {
    meterEl = document.createElement('div');
    meterEl.className = 'meter';
    meterEl.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 10; i++) {
      const seg = document.createElement('i');
      if (i >= 8) seg.className = 'hot';
      else if (i >= 6) seg.className = 'warm';
      meterEl.appendChild(seg);
    }
    body.appendChild(meterEl);
  }

  // ---- controls ----
  const knobControls = new Map();
  const knobParams = def.params.filter((p) => p.kind !== 'int'); // octave uses piano buttons
  if (knobParams.length) {
    const knobs = document.createElement('div');
    knobs.className = 'knobs';
    for (const param of knobParams) {
      const knob = createKnob(param, mod.params[param.id], (value, commit) => {
        callbacks.onParam(mod.id, param.id, value, commit);
      });
      knobControls.set(param.id, knob);
      knobs.appendChild(knob.el);
    }
    body.appendChild(knobs);
  }

  // ---- jacks ----
  const jacks = document.createElement('div');
  jacks.className = 'jacks';
  const inGroup = document.createElement('div');
  inGroup.className = 'jack-group';
  for (const port of def.inputs) inGroup.appendChild(jackUnit(port, 'in', mod.id));
  const outGroup = document.createElement('div');
  outGroup.className = 'jack-group';
  for (const port of def.outputs) {
    const unit = jackUnit(port, 'out', mod.id);
    const jackEl = unit.querySelector('.jack');
    jackEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      callbacks.onJackDragStart(jackEl, { node: mod.id, port: port.id });
    });
    outGroup.appendChild(unit);
  }
  if (def.inputs.length) jacks.appendChild(inGroup);
  if (def.outputs.length) jacks.appendChild(outGroup);
  if (!def.inputs.length && !def.outputs.length) jacks.remove();
  else body.appendChild(jacks);

  el.appendChild(panel);
  panel.appendChild(body);

  return {
    el,
    screenCanvas,
    meterEl,
    pianoEl,
    /** Update a knob/readout after an external param change (e.g. patch load). */
    refreshParam(paramId, value) {
      const knob = knobControls.get(paramId);
      if (knob) knob.setValue(value);
      if (paramId === 'octave' && pianoEl) renderPiano(pianoEl, mod, callbacks);
    },
    setNoteHighlights(noteSet) {
      if (!pianoEl) return;
      for (const key of pianoEl.querySelectorAll('.pkey')) {
        key.classList.toggle('active', noteSet.has(Number(key.dataset.note)));
      }
    },
  };
}

function renderPiano(host, mod, callbacks) {
  host.innerHTML = '';
  const oct = mod.params.octave ?? 0;
  const baseNote = 48 + oct * 12; // C3-centered
  const keys = keyboardLayout(baseNote, 2);

  const controls = document.createElement('div');
  controls.className = 'piano-controls';
  const down = document.createElement('button');
  down.textContent = '‹';
  down.title = 'Octave down';
  const up = document.createElement('button');
  up.textContent = '›';
  up.title = 'Octave up';
  const read = document.createElement('span');
  read.className = 'piano-octave';
  read.textContent = `${noteName(baseNote)} – ${noteName(baseNote + 23)}`;
  down.addEventListener('click', () => callbacks.onKeyboardOctave(mod.id, -1));
  up.addEventListener('click', () => callbacks.onKeyboardOctave(mod.id, 1));
  controls.append(down, read, up);

  const keysEl = document.createElement('div');
  keysEl.className = 'piano-keys';

  const whites = keys.filter((k) => !k.black);
  const blacks = keys.filter((k) => k.black);
  const whiteW = 100 / whites.length;

  for (const k of whites) {
    const b = document.createElement('button');
    b.className = 'pkey pkey-white';
    b.dataset.note = String(k.note);
    b.style.width = `${whiteW}%`;
    b.innerHTML = k.label ? `<em>${k.label}</em>` : '';
    attachKeyPointer(b, callbacks);
    keysEl.appendChild(b);
  }
  for (const k of blacks) {
    // Position after the preceding white key.
    const prevWhite = whites.filter((w) => w.note < k.note).length;
    const b = document.createElement('button');
    b.className = 'pkey pkey-black';
    b.dataset.note = String(k.note);
    b.style.left = `${prevWhite * whiteW - whiteW * 0.3}%`;
    b.style.width = `${whiteW * 0.6}%`;
    attachKeyPointer(b, callbacks);
    keysEl.appendChild(b);
  }

  host.append(controls, keysEl);
}

let glissandoNote = null;

function attachKeyPointer(btn, callbacks) {
  const note = Number(btn.dataset.note);
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    btn.setPointerCapture(e.pointerId);
    glissandoNote = note;
    callbacks.onNote(note, true);
  });
  btn.addEventListener('pointerenter', (e) => {
    if (glissandoNote == null || e.buttons !== 1) return;
    if (glissandoNote !== note) {
      callbacks.onNote(glissandoNote, false);
      glissandoNote = note;
      callbacks.onNote(note, true);
    }
  });
  const release = () => {
    if (glissandoNote === note) {
      glissandoNote = null;
      callbacks.onNote(note, false);
    }
  };
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
}
