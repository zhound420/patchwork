// AudioEngine — owns the AudioContext and builds the live Web Audio graph
// from a patch model. Polyphonic modules are instantiated as parallel voice
// lanes sharing one topology; shared modules fan control signals into lanes
// through per-port CV scaling. All sound scheduling is sample-accurate
// Web Audio automation — the UI never touches audio timing.

import { getModuleType, findPort } from '../core/modules.js';
import { noteToHz, applyFine } from '../core/notes.js';
import {
  topologicalOrder, feedbackCableIds, noteEventCables, getModule,
} from '../core/graph.js';

export const VOICE_COUNT = 6;

const OSC_TYPE = { sine: 'sine', saw: 'sawtooth', square: 'square', triangle: 'triangle' };
const LFO_TYPE = { sine: 'sine', triangle: 'triangle', square: 'square', saw: 'sawtooth' };
const FILTER_TYPE = { low: 'lowpass', high: 'highpass' };
const RAMP = 0.012;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.patch = null;
    this.nodes = new Map();
    this.voices = [];
    this.masterBus = null;
    this.recDest = null;
    this.recorder = null;
    this.recChunks = [];
    this.feedbackCables = new Set();
    this.noteCables = new Set();
    this._noiseHeld = 0;
    this._sources = [];
    this._nodes = [];
    this.noiseBuffers = {};
    // callbacks
    this.onVoices = null;
    this.onFeedback = null;
    this.onRecordingState = null;
    this.onRecordingStop = null;
  }

  get isRecording() {
    return !!this.recorder && this.recorder.state === 'recording';
  }

  get running() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  init() {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctor({ latencyHint: 'interactive' });
    // masterBus is permanent infrastructure — deliberately NOT tracked, so
    // rebuilds never disconnect it from the destination.
    this.masterBus = this.ctx.createGain();
    this.masterBus.connect(this.ctx.destination);
    this.recDest = this.ctx.createMediaStreamDestination();
    this.masterBus.connect(this.recDest);
    this._buildNoiseBuffers();
    this.voices = Array.from({ length: VOICE_COUNT }, (_, i) => ({
      index: i, note: null, active: false, lastUsed: 0,
    }));
    return this.ctx;
  }

  async resume() {
    this.init();
    if (this.ctx.state !== 'running') {
      try { await this.ctx.resume(); } catch { /* user gesture required */ }
    }
  }

  get currentTime() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  // ---------------------------------------------------------------- graph --

  build(patch) {
    if (!this.ctx) this.init();
    this.allNotesOff(true);
    this.teardown();
    this.patch = patch;

    this.noteCables = noteEventCables(patch);
    this.feedbackCables = feedbackCableIds(patch, { excludeCableIds: this.noteCables });
    const { order } = topologicalOrder(patch, { excludeCableIds: this.noteCables });

    for (const id of order) {
      const mod = getModule(patch, id);
      if (mod) this._createNode(mod, patch);
    }
    this._routeCables(patch);

    if (this.onFeedback) {
      this.onFeedback(this.feedbackCables.size);
    }
  }

  _createNode(mod, patch) {
    const def = getModuleType(mod.type);
    const entry = {
      mod, type: mod.type, def, poly: !!def.poly,
      lanes: [], noteDriven: false,
    };
    // A module is "note driven" when the keyboard's gate is patched to it.
    entry.noteDriven = patch.cables.some(
      (c) => this.noteCables.has(c.id) && c.to.node === mod.id && c.to.port === 'gate'
    );
    const count = entry.poly ? VOICE_COUNT : 1;
    for (let i = 0; i < count; i++) entry.lanes.push(this._createLane(mod, def, i));
    this.nodes.set(mod.id, entry);
    this._applyParams(mod.id);
  }

  _createLane(mod, def, index) {
    const ctx = this.ctx;
    switch (mod.type) {
      case 'vco': {
        const osc = this._track(ctx.createOscillator());
        osc.type = OSC_TYPE[mod.params.wave] || 'sawtooth';
        osc.frequency.value = 440;
        const gate = this._track(ctx.createGain());
        gate.gain.value = 0;
        osc.connect(gate);
        osc.start();
        return { osc, gate };
      }
      case 'vcf': {
        const filter = this._track(ctx.createBiquadFilter());
        filter.type = FILTER_TYPE[mod.params.mode] || 'lowpass';
        filter.frequency.value = mod.params.cutoff;
        filter.Q.value = mod.params.reso;
        return { filter };
      }
      case 'adsr': {
        const cs = this._track(ctx.createConstantSource());
        cs.offset.value = 1;
        cs.start();
        const env = this._track(ctx.createGain());
        env.gain.value = 0;
        cs.connect(env);
        return { cs, env };
      }
      case 'vca': {
        const gain = this._track(ctx.createGain());
        gain.gain.value = mod.params.level;
        return { gain };
      }
      case 'noise': {
        const src = this._track(ctx.createBufferSource());
        src.buffer = this.noiseBuffers[mod.params.color] || this.noiseBuffers.white;
        src.loop = true;
        const ch = this._track(ctx.createGain());
        ch.gain.value = mod.params.level;
        const gt = this._track(ctx.createGain());
        // Gate base: 1 when nothing is patched to the gate jack (continuous
        // noise), 0 when a real CV cable or the keyboard gate drives it.
        gt.gain.value = 1;
        src.connect(ch);
        ch.connect(gt);
        src.start();
        return { src, ch, gt };
      }
      case 'lfo': {
        const osc = this._track(ctx.createOscillator());
        osc.type = LFO_TYPE[mod.params.wave] || 'sine';
        osc.frequency.value = mod.params.rate;
        const gain = this._track(ctx.createGain());
        gain.gain.value = mod.params.depth;
        osc.connect(gain);
        osc.start();
        return { osc, gain };
      }
      case 'mixer': {
        const chans = [1, 2, 3, 4].map(() => {
          const g = this._track(ctx.createGain());
          g.gain.value = 1;
          return g;
        });
        const master = this._track(ctx.createGain());
        master.gain.value = 1;
        for (const g of chans) g.connect(master);
        return { chans, master };
      }
      case 'output': {
        const input = this._track(ctx.createGain());
        const master = this._track(ctx.createGain());
        master.gain.value = mod.params.master;
        const meter = ctx.createAnalyser();
        meter.fftSize = 1024;
        input.connect(master);
        master.connect(meter);
        meter.connect(this.masterBus);
        return { input, master, meter };
      }
      case 'scope':
      case 'spectrum': {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = mod.type === 'spectrum' ? 0.75 : 0;
        return { analyser };
      }
      case 'keyboard':
        return {};
      default:
        return {};
    }
  }

  _laneOutput(lane, type) {
    switch (type) {
      case 'vco': return lane.gate;
      case 'vcf': return lane.filter;
      case 'adsr': return lane.env;
      case 'vca': return lane.gain;
      case 'noise': return lane.gt;
      case 'lfo': return lane.gain;
      case 'mixer': return lane.master;
      default: return null;
    }
  }

  _audioTarget(entry, lane, portId) {
    switch (entry.type) {
      case 'vcf': return lane.filter;
      case 'vca': return lane.gain;
      case 'mixer': {
        const i = Number(portId.replace('in', '')) - 1;
        return lane.chans[Math.max(0, Math.min(3, i))];
      }
      case 'output': return lane.input;
      case 'scope':
      case 'spectrum': return lane.analyser;
      default: return null;
    }
  }

  _paramTarget(entry, lane, portId) {
    if (entry.type === 'vcf' && portId === 'cv') return lane.filter.frequency;
    if (entry.type === 'vca' && portId === 'cv') return lane.gain.gain;
    if (entry.type === 'adsr' && portId === 'gate') return lane.env.gain;
    if (entry.type === 'vco' && portId === 'voct') return lane.osc.frequency;
    if (entry.type === 'noise' && portId === 'gate') return lane.gt.gain;
    return null;
  }

  _routeCables(patch) {
    const noiseEntry = [...this.nodes.values()].find((e) => e.type === 'noise');
    if (noiseEntry) {
      const realGate = patch.cables.some(
        (c) => c.to.node === noiseEntry.mod.id && c.to.port === 'gate' && !this.noteCables.has(c.id)
      );
      const anyGate = patch.cables.some(
        (c) => c.to.node === noiseEntry.mod.id && c.to.port === 'gate'
      );
      // Keyboard-gated noise is silent until a note is held; CV-gated noise
      // is driven by the signal; otherwise noise runs continuously.
      noiseEntry.lanes[0].gt.gain.value = anyGate && (realGate || noiseEntry.noteDriven) ? 0 : 1;
    }

    for (const cable of patch.cables) {
      if (this.noteCables.has(cable.id)) continue; // intercepted as note events
      const fromMod = getModule(patch, cable.from.node);
      const toMod = getModule(patch, cable.to.node);
      const fromEntry = this.nodes.get(cable.from.node);
      const toEntry = this.nodes.get(cable.to.node);
      if (!fromEntry || !toEntry || !fromMod || !toMod) continue;
      const outPort = findPort(fromMod.type, cable.from.port, 'out');
      const inPort = findPort(toMod.type, cable.to.port, 'in');
      if (!outPort || !inPort) continue;

      const guarded = this.feedbackCables.has(cable.id);
      const isAudio = inPort.kind === 'audio';
      const scale = isAudio ? 1 : (inPort.scale ?? 1);

      const connectFrom = (sourceNode, lane) => {
        if (!sourceNode) return;
        let src = sourceNode;
        if (guarded) {
          // Feedback safety: attenuate every edge that closes a loop.
          const g = this._track(this.ctx.createGain());
          g.gain.value = 0.3;
          src.connect(g);
          src = g;
        }
        if (!isAudio && scale !== 1) {
          const sc = this._track(this.ctx.createGain());
          sc.gain.value = scale;
          src.connect(sc);
          src = sc;
        }
        const target = isAudio
          ? this._audioTarget(toEntry, lane, cable.to.port)
          : this._paramTarget(toEntry, lane, cable.to.port);
        if (target) src.connect(target);
      };

      if (fromEntry.poly) {
        // Poly → anything: lane-matched (poly→shared sums into the one lane).
        fromEntry.lanes.forEach((lane, i) => {
          connectFrom(
            this._laneOutput(lane, fromEntry.type),
            toEntry.lanes[i % toEntry.lanes.length]
          );
        });
      } else {
        const out = this._laneOutput(fromEntry.lanes[0], fromEntry.type);
        for (const lane of toEntry.lanes) connectFrom(out, lane);
      }
    }
  }

  // --------------------------------------------------------------- params --

  /** Apply every parameter of a module to its live nodes (used at build). */
  _applyParams(modId) {
    const entry = this.nodes.get(modId);
    if (!entry) return;
    for (const p of entry.def.params) {
      this.setParam(modId, p.id, entry.mod.params[p.id]);
    }
  }

  setParam(moduleId, paramId, value) {
    const entry = this.nodes.get(moduleId);
    if (!entry || !this.ctx) return;
    const t = this.ctx.currentTime;
    const p = entry.mod.params;

    switch (entry.type) {
      case 'vco': {
        if (paramId === 'wave') {
          for (const lane of entry.lanes) lane.osc.type = OSC_TYPE[value] || 'sawtooth';
        } else if (paramId === 'level') {
          for (const slot of this.voices) {
            if (slot.active) {
              const g = entry.lanes[slot.index].gate.gain;
              g.setTargetAtTime(Math.max(value, 1e-4), t, 0.02);
            }
          }
        } else if (paramId === 'fine') {
          for (const slot of this.voices) {
            if (slot.active && slot.note != null) {
              const f = applyFine(noteToHz(slot.note), value);
              const param = entry.lanes[slot.index].osc.frequency;
              param.cancelScheduledValues(t);
              param.setValueAtTime(f, t);
            }
          }
        }
        break;
      }
      case 'vcf': {
        if (paramId === 'cutoff') {
          const f = Math.max(10, Math.min(this.ctx.sampleRate / 2 - 500, value));
          for (const lane of entry.lanes) lane.filter.frequency.setTargetAtTime(f, t, 0.01);
        } else if (paramId === 'reso') {
          for (const lane of entry.lanes) lane.filter.Q.setTargetAtTime(value, t, 0.01);
        } else if (paramId === 'mode') {
          for (const lane of entry.lanes) lane.filter.type = FILTER_TYPE[value] || 'lowpass';
        }
        break;
      }
      case 'lfo': {
        const lane = entry.lanes[0];
        if (paramId === 'rate') lane.osc.frequency.setTargetAtTime(value, t, 0.02);
        else if (paramId === 'depth') lane.gain.gain.setTargetAtTime(value, t, 0.02);
        else if (paramId === 'wave') lane.osc.type = LFO_TYPE[value] || 'sine';
        break;
      }
      case 'mixer': {
        const lane = entry.lanes[0];
        if (paramId.startsWith('ch')) {
          const i = Number(paramId.slice(2)) - 1;
          if (lane.chans[i]) lane.chans[i].gain.setTargetAtTime(value, t, 0.02);
        } else if (paramId === 'master') {
          lane.master.gain.setTargetAtTime(value, t, 0.02);
        }
        break;
      }
      case 'vca': {
        for (const lane of entry.lanes) lane.gain.gain.setTargetAtTime(value, t, 0.02);
        break;
      }
      case 'noise': {
        const lane = entry.lanes[0];
        if (paramId === 'level') lane.ch.gain.setTargetAtTime(value, t, 0.02);
        else if (paramId === 'color' && this.noiseBuffers[value]) lane.src.buffer = this.noiseBuffers[value];
        break;
      }
      case 'output': {
        if (paramId === 'master') entry.lanes[0].master.gain.setTargetAtTime(value, t, 0.02);
        break;
      }
      default:
        break; // adsr params are read at trigger time; keyboard octave is UI-only
    }
  }

  // ---------------------------------------------------------------- notes --

  noteOn(note) {
    if (!this.ctx || !this.patch) return;
    const t = this.ctx.currentTime;
    const slot = this._allocSlot(t);
    slot.note = note;
    slot.active = true;
    const freq = noteToHz(note);

    for (const entry of this.nodes.values()) {
      if (entry.type === 'vco') {
        const lane = entry.lanes[slot.index];
        const f = applyFine(freq, entry.mod.params.fine || 0);
        lane.osc.frequency.cancelScheduledValues(t);
        lane.osc.frequency.setValueAtTime(f, t);
        const g = lane.gate.gain;
        g.cancelScheduledValues(t);
        g.setValueAtTime(Math.max(g.value, 1e-4), t);
        g.linearRampToValueAtTime(Math.max(entry.mod.params.level, 1e-4), t + RAMP);
      } else if (entry.type === 'adsr' && entry.noteDriven) {
        this._triggerEnvelope(entry, slot.index, t);
      }
    }

    const noise = [...this.nodes.values()].find((e) => e.type === 'noise' && e.noteDriven);
    if (noise) {
      this._noiseHeld += 1;
      if (this._noiseHeld === 1) {
        const g = noise.lanes[0].gt.gain;
        g.cancelScheduledValues(t);
        g.setTargetAtTime(1, t, 0.004);
      }
    }
    this._emitVoices();
  }

  noteOff(note) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const slot = [...this.voices].reverse().find((v) => v.active && v.note === note);
    if (!slot) return;
    slot.active = false;
    slot.note = null;

    for (const entry of this.nodes.values()) {
      if (entry.type === 'vco') {
        const g = entry.lanes[slot.index].gate.gain;
        this._cancelHold(g, t);
        g.linearRampToValueAtTime(0, t + 0.02);
      } else if (entry.type === 'adsr' && entry.noteDriven) {
        const p = entry.mod.params;
        const g = entry.lanes[slot.index].env.gain;
        this._cancelHold(g, t);
        g.linearRampToValueAtTime(0, t + Math.max(p.release, 0.01));
      }
    }

    const noise = [...this.nodes.values()].find((e) => e.type === 'noise' && e.noteDriven);
    if (noise) {
      this._noiseHeld = Math.max(0, this._noiseHeld - 1);
      if (this._noiseHeld === 0) {
        const g = noise.lanes[0].gt.gain;
        this._cancelHold(g, t);
        g.linearRampToValueAtTime(0, t + 0.05);
      }
    }
    this._emitVoices();
  }

  allNotesOff(hard = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const slot of this.voices) {
      if (!slot.active) continue;
      slot.active = false;
      slot.note = null;
      for (const entry of this.nodes.values()) {
        const lane = entry.lanes[slot.index] || entry.lanes[0];
        if (entry.type === 'vco' && lane.gate) {
          const g = lane.gate.gain;
          if (hard) { g.cancelScheduledValues(t); g.setValueAtTime(0, t); }
          else { this._cancelHold(g, t); g.linearRampToValueAtTime(0, t + 0.02); }
        } else if (entry.type === 'adsr' && entry.noteDriven && lane.env) {
          const g = lane.env.gain;
          if (hard) { g.cancelScheduledValues(t); g.setValueAtTime(0, t); }
          else { this._cancelHold(g, t); g.linearRampToValueAtTime(0, t + 0.05); }
        }
      }
    }
    this._noiseHeld = 0;
    this._emitVoices();
  }

  activeNotes() {
    return this.voices.filter((v) => v.active).map((v) => v.note);
  }

  _triggerEnvelope(entry, laneIndex, t) {
    const p = entry.mod.params;
    const g = entry.lanes[laneIndex].env.gain;
    this._cancelHold(g, t);
    const attack = Math.max(p.attack, 0.002);
    g.linearRampToValueAtTime(1, t + attack);
    g.setTargetAtTime(p.sustain, t + attack, Math.max(p.decay, 0.005) / 5);
  }

  _cancelHold(param, t) {
    if (typeof param.cancelAndHoldAtTime === 'function') {
      try { param.cancelAndHoldAtTime(t); return; } catch { /* fall through */ }
    }
    const v = param.value;
    param.cancelScheduledValues(t);
    param.setValueAtTime(v, t);
  }

  _allocSlot(t) {
    const inactive = this.voices.filter((v) => !v.active);
    if (inactive.length) {
      return inactive.reduce((a, b) => (a.lastUsed <= b.lastUsed ? a : b));
    }
    // Voice stealing: oldest active note.
    return this.voices.reduce((a, b) => (a.lastUsed <= b.lastUsed ? a : b));
  }

  _emitVoices() {
    if (this.onVoices) this.onVoices(new Set(this.activeNotes()));
  }

  // ------------------------------------------------------------ analysis --

  getAnalyser(moduleId) {
    const entry = this.nodes.get(moduleId);
    if (!entry) return null;
    return entry.lanes[0].analyser || entry.lanes[0].meter || null;
  }

  // ----------------------------------------------------------- recording --

  startRecording() {
    this.init();
    if (this.isRecording || typeof MediaRecorder === 'undefined') return false;
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
    const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m));
    this.recChunks = [];
    this.recorder = new MediaRecorder(this.recDest.stream, mimeType ? { mimeType } : undefined);
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) this.recChunks.push(e.data);
    };
    this.recorder.onstop = () => {
      const blob = new Blob(this.recChunks, { type: this.recorder?.mimeType || 'audio/webm' });
      this.recorder = null;
      if (this.onRecordingState) this.onRecordingState(false);
      if (this.onRecordingStop) this.onRecordingStop(blob);
    };
    this.recorder.start(250);
    if (this.onRecordingState) this.onRecordingState(true);
    return true;
  }

  stopRecording() {
    if (this.isRecording) this.recorder.stop();
  }

  // ------------------------------------------------------------- teardown --

  teardown() {
    for (const src of this._sources) {
      try { src.stop(); } catch { /* not started */ }
    }
    for (const node of this._nodes) {
      try { node.disconnect(); } catch { /* already gone */ }
    }
    this._sources = [];
    this._nodes = [];
    this.nodes = new Map();
    this._noiseHeld = 0;
  }

  _track(node) {
    this._nodes.push(node);
    return node;
  }

  _buildNoiseBuffers() {
    const ctx = this.ctx;
    const seconds = 2;
    const len = ctx.sampleRate * seconds;

    const white = ctx.createBuffer(1, len, ctx.sampleRate);
    const wd = white.getChannelData(0);
    for (let i = 0; i < len; i++) wd[i] = (Math.random() * 2 - 1) * 0.5;

    // Pink noise via the Paul Kellet economy filter.
    const pink = ctx.createBuffer(1, len, ctx.sampleRate);
    const pd = pink.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }

    this.noiseBuffers = { white, pink };
  }
}