// Web MIDI input. Notes are routed to the engine; activity blinks an LED.

export class MidiIn {
  constructor(engine, { onActivity = null, onStatus = null } = {}) {
    this.engine = engine;
    this.onActivity = onActivity;
    this.onStatus = onStatus;
    this.access = null;
    this.enabled = false;
    this.heldNotes = new Map(); // input_id -> Set of notes? keep per connection
  }

  get supported() {
    return typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess;
  }

  async enable() {
    if (!this.supported) {
      if (this.onStatus) this.onStatus('unsupported');
      return false;
    }
    if (this.enabled) return true;
    try {
      this.access = await navigator.requestMIDIAccess();
    } catch {
      if (this.onStatus) this.onStatus('denied');
      return false;
    }
    const bind = () => {
      for (const input of this.access.inputs.values()) {
        input.onmidimessage = (e) => this._handle(e);
      }
      this.access.onstatechange = bind;
    };
    bind();
    this.enabled = true;
    if (this.onStatus) this.onStatus(this.access.inputs.size ? 'connected' : 'ready');
    return true;
  }

  _handle(e) {
    const [status, data1, data2] = e.data;
    const cmd = status & 0xf0;
    if (cmd === 0x90 && data2 > 0) {
      this.engine.noteOn(data1);
      if (this.onActivity) this.onActivity('note');
    } else if (cmd === 0x80 || (cmd === 0x90 && data2 === 0)) {
      this.engine.noteOff(data1);
      if (this.onActivity) this.onActivity('note');
    } else if (cmd === 0xb0 && data1 === 123) {
      // All-sound-off on any channel: panic.
      this.engine.allNotesOff(false);
    }
  }

  disable() {
    if (this.access) {
      for (const input of this.access.inputs.values()) input.onmidimessage = null;
      this.access.onstatechange = null;
    }
    this.access = null;
    this.enabled = false;
    if (this.onStatus) this.onStatus('off');
  }
}