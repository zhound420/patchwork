// Computer-keyboard playing. Maps physical keys to notes via the pure
// core mapping and drives the engine directly (never through the UI loop).

import { keyToNote, isPlayKey } from '../core/notes.js';

export class ComputerKeys {
  constructor(engine, { onOctave = null, onNote = null } = {}) {
    this.engine = engine;
    this.onOctave = onOctave;
    this.onNote = onNote;
    this.octaveShift = 0;
    this.held = new Set(); // physical keys currently down
    this._down = this._down.bind(this);
    this._up = this._up.bind(this);
  }

  attach() {
    window.addEventListener('keydown', this._down);
    window.addEventListener('keyup', this._up);
    window.addEventListener('blur', () => this.releaseAll());
  }

  detach() {
    window.removeEventListener('keydown', this._down);
    window.removeEventListener('keyup', this._up);
  }

  _isTypingTarget(e) {
    const t = e.target;
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  _down(e) {
    if (this._isTypingTarget(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key;
    if (key === '[' || key === ']') {
      e.preventDefault();
      this.setOctave(this.octaveShift + (key === ']' ? 1 : -1));
      return;
    }
    if (!isPlayKey(key) || e.repeat) return;
    const note = keyToNote(key, this.octaveShift);
    if (note == null) return;
    e.preventDefault();
    if (this.held.has(key)) return;
    this.held.add(key);
    this.engine.noteOn(note);
    if (this.onNote) this.onNote(note, true);
  }

  _up(e) {
    const key = e.key;
    if (!this.held.has(key)) return;
    this.held.delete(key);
    const note = keyToNote(key, this.octaveShift);
    if (note != null) {
      this.engine.noteOff(note);
      if (this.onNote) this.onNote(note, false);
    }
  }

  setOctave(v) {
    const next = Math.max(-2, Math.min(2, v));
    if (next === this.octaveShift) return;
    // Release anything currently held so notes don't get orphaned.
    for (const key of this.held) {
      const note = keyToNote(key, this.octaveShift);
      if (note != null) this.engine.noteOff(note);
    }
    this.octaveShift = next;
    if (this.onOctave) this.onOctave(this.octaveShift);
  }

  releaseAll() {
    for (const key of this.held) {
      const note = keyToNote(key, this.octaveShift);
      if (note != null) this.engine.noteOff(note);
    }
    this.held.clear();
  }
}