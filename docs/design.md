# PATCHWORK — Design Doc

An interactive modular synthesizer for the desktop browser: drag physical-looking
modules into a rack, patch them with braided cables, and play a genuinely
polyphonic subtractive synth built on the Web Audio API.

## Intent

Recreate the experience of an expensive analog modular rig — aluminum panels,
rotaries, jacks, oscilloscope — with real signal flow, not a mock-up. The
acceptance test: VCO → VCF, LFO → filter cutoff, VCF → VCA, ADSR → VCA CV,
play a note and hear + see every component respond.

## Goals / Non-goals

- Goals: working audio graph with cycle-safe feedback; polyphony (6 voices);
  virtual + computer-keyboard + Web MIDI input; oscilloscope + spectrum;
  patch save/load (JSON, localStorage); audio recording (WebM); demo patches;
  automated tests for routing, oscillator frequency, envelopes, serialization.
- Non-goals: DAW-style sequencing, audio-rate sample playback, plugin hosting,
  mobile touch optimization (desktop-first per brief).

## Architecture

- **Zero dependencies, zero build step.** Vanilla ES modules served statically.
- **Pure core** (`js/core/`): no DOM/audio imports — module registry, patch
  graph (validation, topological sort, cycle detection), ADSR math, note
  frequency math, patch (de)serialization. Tested with `node --test`.
- **Engine** (`js/engine/`): owns the AudioContext. Polyphonic modules (VCO,
  VCF, ADSR, VCA) are instantiated as 6 parallel voice lanes sharing one patch
  topology; shared modules (LFO, MIXER, OUTPUT, scopes, KEYBOARD) run once and
  fan control signals into every lane through per-port CV scaling. Keyboard
  GATE/V-OCT cables are intercepted as note events for the voice allocator.
  Feedback edges (cycles) are rerouted through a guard attenuator.
- **UI** (`js/ui/`): event-driven DOM only — never drives audio timing.
  Oscilloscope/spectrum/meters paint from AnalyserNodes in rAF; all sound
  scheduling is sample-accurate Web Audio automation.

## Visual direction

Brushed-aluminum panels (layered gradients + turbulence noise), knurled SVG
rotaries with amber arcs, dark jack sockets with colored CV/gate rings,
sagging braided SVG cables with metal plugs, phosphor-green scope glass,
engraved uppercase silkscreen in a geometric sans, mono readouts. Studio
charcoal desk, quiet chrome so the rack is the hero.

## Testing

`npm test` → node:test suites: `graph` (routing, cycle detection, validation),
`notes` (oscillator frequency math, key maps), `envelope` (ADSR shape),
`patch` (serialization round-trip + corruption handling).

## Left to the builder

Exact knob curves/scalings, demo patch content, cable physics constants,
panel dimensions.