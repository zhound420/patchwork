// PATCHWORK — application entry point. Wires the pure core, the audio
// engine and the DOM UI together. The UI is event-driven; it never drives
// audio timing.

import { MODULE_TYPES } from './core/modules.js';
import {
  createPatch, addModule as coreAddModule, removeModule as coreRemoveModule,
  addCable as coreAddCable, removeCable as coreRemoveCable,
  getModule, wouldCreateCycle,
} from './core/graph.js';
import { serializePatch, deserializePatch, PatchError } from './core/patch.js';
import { AudioEngine } from './engine/audio.js';
import { MidiIn } from './engine/midi.js';
import { ComputerKeys } from './engine/keys.js';
import { Rack } from './ui/rack.js';
import { CableLayer } from './ui/cables.js';
import { ScreenLoop } from './ui/screens.js';
import { DEMOS, buildDemo } from './patches.js';

const AUTOSAVE_KEY = 'patchwork.autosave.v1';

// ------------------------------------------------------------------ state --

const engine = new AudioEngine();
engine.init();

let patch = null;
let rack = null;
let cables = null;
let autosaveTimer = 0;

const $ = (sel) => document.querySelector(sel);

// ------------------------------------------------------------------- ui ----

function toast(message, kind = 'info', ms = 3200) {
  const host = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.textContent = message;
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 350);
  }, ms);
}

function updatePowerLed() {
  const led = $('#power-led');
  led.classList.toggle('on', engine.running);
  led.title = engine.running ? 'Audio running' : 'Click anywhere to start audio';
}

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    try {
      localStorage.setItem(AUTOSAVE_KEY, serializePatch(patch));
    } catch { /* storage unavailable */ }
  }, 700);
}

function setName(name) {
  patch.name = name;
  $('#patch-name').value = name;
  scheduleAutosave();
}

// ------------------------------------------------------------- rebuilding --

function rebuild() {
  engine.build(patch);
  cables.render(patch, engine.feedbackCables);
  screensLoopRefresh();
  scheduleAutosave();
}

function screensLoopRefresh() {
  // Re-register analyser-backed screens so rebuilt modules repaint.
  for (const item of screens.items) {
    item.engine = engine; // analyser looked up lazily per frame
  }
}

const screens = new ScreenLoop();

function registerScreens() {
  screens.items = [];
  for (const mod of patch.modules) {
    if (mod.type === 'scope') {
      const view = rack.getView(mod.id);
      if (view?.screenCanvas) {
        screens.add({ engine, moduleId: mod.id, mode: 'wave', canvas: view.screenCanvas });
      }
    } else if (mod.type === 'spectrum') {
      const view = rack.getView(mod.id);
      if (view?.screenCanvas) {
        screens.add({ engine, moduleId: mod.id, mode: 'spectrum', canvas: view.screenCanvas });
      }
    } else if (mod.type === 'output') {
      const view = rack.getView(mod.id);
      if (view?.meterEl) {
        screens.add({ engine, moduleId: mod.id, mode: 'meter', el: view.meterEl });
      }
    }
  }
}

function loadPatch(next, { demoId = null } = {}) {
  patch = next;
  rack.sync(patch);
  // Give the DOM a frame to lay out panels before cables/screens bind.
  requestAnimationFrame(() => {
    rebuild();
    registerScreens();
  });
  $('#patch-name').value = patch.name;
  if (demoId) $('#demo-select').value = demoId;
  scheduleAutosave();
}

// ------------------------------------------------------------- callbacks --

const rackCallbacks = {
  onParam(modId, paramId, value) {
    const mod = getModule(patch, modId);
    if (!mod) return;
    mod.params[paramId] = value;
    engine.setParam(modId, paramId, value);
    scheduleAutosave();
  },
  onRemove(modId) {
    const mod = getModule(patch, modId);
    coreRemoveModule(patch, modId);
    screens.removeFor(modId);
    rack.sync(patch);
    rebuild();
    if (mod) toast(`${MODULE_TYPES[mod.type].name} removed`, 'info', 1800);
  },
  onNote(note, on) {
    engine.resume().then(updatePowerLed);
    if (on) engine.noteOn(note);
    else engine.noteOff(note);
  },
  onKeyboardOctave(modId, delta) {
    const mod = getModule(patch, modId);
    if (!mod) return;
    const oct = Math.max(-2, Math.min(2, (mod.params.octave ?? 0) + delta));
    mod.params.octave = oct;
    const view = rack.getView(modId);
    if (view) view.refreshParam('octave', oct);
    scheduleAutosave();
  },
  onJackDragStart(jackEl, portRef) {
    engine.resume().then(updatePowerLed);
    cables.beginPatch(jackEl, portRef);
  },
  onCommitMove(modId, x, y) {
    const mod = getModule(patch, modId);
    if (mod) {
      mod.x = x;
      mod.y = y;
      scheduleAutosave();
    }
  },
  onLayoutChange() {
    cables.render(patch, engine.feedbackCables);
  },
  onModuleRemoved(modId) {
    screens.removeFor(modId);
  },
};

function handlePatch(fromRef, toRef) {
  const result = coreAddCable(patch, fromRef, toRef);
  if (!result.ok) {
    toast(result.error, 'warn', 2400);
    return;
  }
  if (wouldCreateCycle(patch, fromRef.node, toRef.node)) {
    toast('Feedback loop patched in — the path is attenuated for safety', 'warn', 4200);
  }
  rebuild();
}

// ----------------------------------------------------------------- boot ----

function buildLibrary() {
  const host = $('#library-tiles');
  for (const [type, def] of Object.entries(MODULE_TYPES)) {
    const tile = document.createElement('button');
    tile.className = 'lib-tile';
    tile.dataset.type = type;
    tile.innerHTML = `
      <span class="lib-dot" style="--accent:${def.family === 'source' ? '#3f8d82' : def.family === 'shaper' ? '#c07a3a' : def.family === 'mod' ? '#5d6f96' : '#7d838c'}"></span>
      <span class="lib-name">${def.name}</span>
      <span class="lib-sub">${def.subtitle}</span>
    `;
    tile.title = `Add ${def.name} — ${def.subtitle}`;
    tile.addEventListener('click', () => {
      if (tile._suppressClick) return;
      addModuleAtSpot(type);
    });
    tile.addEventListener('pointerdown', (e) => startTileDrag(e, type, tile));
    host.appendChild(tile);
  }
}

function addModuleAtSpot(type) {
  const spot = rack.findOpenSpot(type);
  const mod = coreAddModule(patch, type, spot.x, spot.y);
  rack.sync(patch);
  rebuild();
  registerScreens();
  toast(`${MODULE_TYPES[type].name} added to the rack`, 'info', 1800);
}

function startTileDrag(e, type, tile) {
  if (e.button !== 0) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let ghost = null;
  let moved = false;

  const move = (ev) => {
    if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
      moved = true;
      ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.textContent = MODULE_TYPES[type].name;
      document.body.appendChild(ghost);
    }
    if (ghost) {
      ghost.style.left = `${ev.clientX + 12}px`;
      ghost.style.top = `${ev.clientY + 10}px`;
    }
  };

  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    if (ghost) ghost.remove();
    if (!moved) return; // plain click → handled by click listener
    // A real drag just happened: swallow the synthetic click that follows.
    tile._suppressClick = true;
    setTimeout(() => { tile._suppressClick = false; }, 350);
    const rackRect = rack.el.getBoundingClientRect();
    if (
      ev.clientX >= rackRect.left && ev.clientX <= rackRect.right &&
      ev.clientY >= rackRect.top && ev.clientY <= rackRect.bottom
    ) {
      const p = rack.toContent(ev.clientX, ev.clientY);
      const def = MODULE_TYPES[type];
      const mod = coreAddModule(
        patch, type,
        Math.max(0, p.x - def.width / 2),
        Math.max(0, p.y - 20)
      );
      rack.sync(patch);
      rebuild();
      registerScreens();
    }
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function buildDemoSelect() {
  const sel = $('#demo-select');
  sel.innerHTML = '<option value="">Demonstrations…</option>';
  for (const demo of DEMOS) {
    const opt = document.createElement('option');
    opt.value = demo.id;
    opt.textContent = demo.name;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => {
    if (!sel.value) return;
    engine.allNotesOff(true);
    loadPatch(buildDemo(sel.value), { demoId: sel.value });
    toast(`Loaded “${DEMOS.find((d) => d.id === sel.value).name}” — play it with the keyboard`, 'info');
  });
}

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'patch';
}

function savePatchFile() {
  try {
    const json = serializePatch(patch);
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${slug(patch.name)}.patchwork.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`Saved “${patch.name}”`, 'info');
  } catch (err) {
    toast(`Save failed: ${err.message}`, 'error');
  }
}

function loadPatchFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const next = deserializePatch(String(reader.result));
      engine.allNotesOff(true);
      loadPatch(next);
      $('#demo-select').value = '';
      toast(`Loaded “${next.name}”`, 'info');
    } catch (err) {
      toast(`Could not load patch: ${err.message}`, 'error', 5000);
    }
  };
  reader.readAsText(file);
}

function wireToolbar() {
  $('#patch-name').addEventListener('input', (e) => setName(e.target.value));

  $('#btn-new').addEventListener('click', () => {
    engine.allNotesOff(true);
    loadPatch(createPatch('Untitled Patch'));
    $('#demo-select').value = '';
    toast('Empty rack — drag modules from the library', 'info');
  });

  $('#btn-save').addEventListener('click', savePatchFile);

  const fileInput = $('#file-input');
  $('#btn-load').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    if (fileInput.files[0]) loadPatchFile(fileInput.files[0]);
    fileInput.value = '';
  });

  const recBtn = $('#btn-rec');
  recBtn.addEventListener('click', () => {
    if (engine.isRecording) {
      engine.stopRecording();
    } else {
      if (engine.startRecording()) toast('Recording — the master output is being captured', 'info');
      else toast('Recording is not supported in this browser', 'error');
    }
  });
  engine.onRecordingState = (on) => {
    recBtn.classList.toggle('recording', on);
    recBtn.querySelector('span').textContent = on ? 'Stop' : 'Rec';
  };
  engine.onRecordingStop = (blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${slug(patch.name)}-recording.webm`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Recording saved', 'info');
  };

  const midiBtn = $('#btn-midi');
  const midi = new MidiIn(engine, {
    onActivity: () => {
      midiBtn.classList.add('blink');
      setTimeout(() => midiBtn.classList.remove('blink'), 120);
    },
    onStatus: (status) => {
      midiBtn.classList.toggle('on', status === 'connected' || status === 'ready');
      if (status === 'unsupported') toast('Web MIDI is not available in this browser', 'warn');
      if (status === 'denied') toast('MIDI access was denied', 'warn');
    },
  });
  midiBtn.addEventListener('click', async () => {
    if (midi.enabled) {
      midi.disable();
      toast('MIDI input off', 'info', 1600);
    } else {
      const ok = await midi.enable();
      if (ok) toast('MIDI input armed — play your controller', 'info');
    }
  });

  const help = $('#help-modal');
  $('#btn-help').addEventListener('click', () => help.classList.add('open'));
  help.addEventListener('click', (e) => {
    if (e.target === help || e.target.closest('.help-close')) help.classList.remove('open');
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') help.classList.remove('open');
  });
}

function wireVoices() {
  engine.onVoices = (noteSet) => {
    for (const [modId, entry] of rack.views) {
      if (entry.mod.type === 'keyboard') entry.view.setNoteHighlights(noteSet);
    }
  };
  engine.onFeedback = (count) => {
    if (count > 0) {
      toast(`${count} feedback cable${count > 1 ? 's' : ''} detected — attenuated for safety`, 'warn', 4200);
    }
  };
}

function boot() {
  rack = new Rack($('#rack'), $('#rack-inner'), rackCallbacks);
  cables = new CableLayer($('#cable-layer'), rack, {
    onRemoveCable(cableId) {
      coreRemoveCable(patch, cableId);
      rebuild();
      toast('Cable unplugged', 'info', 1400);
    },
    onPatch: handlePatch,
  });

  buildLibrary();
  buildDemoSelect();
  wireToolbar();
  wireVoices();

  const keys = new ComputerKeys(engine, {
    onOctave: (v) => toast(`Computer keyboard octave ${v >= 0 ? '+' : ''}${v}`, 'info', 1200),
  });
  keys.attach();

  // First gesture powers the audio context.
  const powerOn = () => {
    engine.resume().then(() => {
      updatePowerLed();
      if (engine.running) {
        window.removeEventListener('pointerdown', powerOn);
        window.removeEventListener('keydown', powerOn);
      }
    });
  };
  window.addEventListener('pointerdown', powerOn);
  window.addEventListener('keydown', powerOn);

  // Restore the last session, or start with the acceptance patch.
  let initial = null;
  try {
    const saved = localStorage.getItem(AUTOSAVE_KEY);
    if (saved) initial = deserializePatch(saved);
  } catch {
    initial = null;
  }
  if (!initial) initial = buildDemo('first-sound');
  loadPatch(initial, { demoId: null });
  updatePowerLed();
}

// Debug/test hook: lets the browser smoke test (and curious users in the
// console) inspect the live engine and patch.
window.PATCHWORK = {
  engine,
  get patch() { return patch; },
  loadDemo(id) { loadPatch(buildDemo(id)); },
  serialize: () => serializePatch(patch),
};

boot();
