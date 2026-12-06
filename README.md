# PATCHWORK

An interactive modular synthesizer for the desktop browser. Drag physical-looking
modules into a rack, patch them with braided cables, and play a real six-voice
polyphonic synth — every jack carries a working audio or control signal.

![PATCHWORK mid-performance — oscilloscope trace, lit output metering, held key](docs/screenshots/playing.png)

Vanilla ES modules + Web Audio API. Zero runtime dependencies.

## Run it

```sh
npm start          # serves on http://localhost:8080
```

Any static server works (`python3 -m http.server`, `npx serve`, …). A server is
required because the app uses native ES modules. Open it, press **First Sound**
(or just play), and you're patched:

`KEYBOARD → ADSR` (gate) · `KEYBOARD → VCO` (V/OCT) · `VCO → VCF` ·
`LFO → VCF cutoff` · `VCF → VCA` · `ADSR → VCA CV` · `VCA → OUTPUT`

The oscilloscope responds to every stage; the LFO visibly sweeps the filter.

## Play it

- **Virtual keyboard** — the KEYBOARD module (drag its octave ‹ › buttons).
- **Computer keyboard** — `Z…M` lower octave, `Q…U` upper octave,
  black keys on `S D G H J` / `2 3 5 6 7`, `[` `]` shift octave.
- **MIDI** — press **MIDI** to arm Web MIDI, then play any controller.

## Patch it

- Drag from an **output jack** to an **input jack** to run a cable; **click a
  cable** to unplug it. CV jacks have amber rings, gate jacks green.
- Amber/green ringed jacks accept control signals; black jacks carry audio.
- Feedback loops are allowed: looping cables are detected and attenuated
  automatically so the graph can never explode.
- **Save / Load** writes and reads validated JSON patches. Your rack also
  autosaves to localStorage. **Rec** captures the master output to WebM.

## Gallery

**The rack at rest** — First Sound demo, fully patched: oscillator, LFO,
filter, envelope, amplifier, master out, and a scope watching the result.

![The rack at rest](docs/screenshots/rack.png)

**Panel detail** — brushed aluminum, knurled rotaries with amber arcs,
LED-window selectors, ringed jack sockets, braided cables.

![Panel detail](docs/screenshots/closeup.png)

**Help** — patching rules, computer-keyboard map, MIDI arming.

![Help modal](docs/screenshots/help.png)

Regenerate all four with `npm run shots`.

## Modules

| Module | Notes |
|---|---|
| KEYBOARD | Note + gate source, 2-octave piano, octave shift |
| VCO | Sine / saw / square / triangle, fine detune, level — 6-voice |
| NOISE | White / pink, gateable (patch ADSR ENV into GATE) |
| VCF | Low-pass / high-pass, cutoff + resonance, CV cutoff input |
| ADSR | Attack / decay / sustain / release, ENV output — per-voice |
| LFO | 0.05–40 Hz, four shapes, depth — the modulation bus |
| MIXER | 4 channels + master |
| VCA | Gain stage with CV input — the envelope amplifier |
| OUTPUT | Master volume + LED metering — everything must reach this |
| SCOPE | Phosphor oscilloscope with auto-gain |
| SPECTRUM | Log-frequency bar analyzer |

## How it's built

- `js/core/` — pure, dependency-free logic: module registry, patch graph with
  validation / topological sort / cycle detection, ADSR math, note-frequency
  math, patch (de)serialization. Unit-tested with `node --test`.
- `js/engine/` — owns the AudioContext. Polyphonic modules are instantiated as
  six parallel voice lanes sharing one topology; shared modules (LFO, mixer,
  output, scopes) fan control signals into every lane through per-port CV
  scaling. Keyboard GATE/V-OCT cables are intercepted as note events for the
  voice allocator. All timing is sample-accurate Web Audio automation — the UI
  never schedules audio.
- `js/ui/` — event-driven DOM: knurled SVG rotaries, jack sockets, sagging
  braided SVG cables, piano, and analyser-painted screens (the only rAF usage,
  strictly for drawing).

## Tests

```sh
npm test     # 39 unit tests: routing/cycles, oscillator frequency, ADSR shape, serialization
npm run smoke  # headless-Chromium checks: boot, graph, voices, scope signal, pointer interactions
```

The unit suites cover signal routing and cycle safety, oscillator frequency
math, ADSR envelope behavior, and patch serialization round-trips. The smoke
test loads the real app in headless Chromium and verifies the rack boots, the
demo patch renders and draws its cables, the audio context runs, voices
allocate on notes, the oscilloscope sees real signal while playing, and knob
drags / drag-to-patch / cable-unplug / module-drag / demo-loading all work.