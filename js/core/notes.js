// Pure note/frequency math and keyboard mappings. No DOM, no audio.

export const A4_MIDI = 69;
export const A4_HZ = 440;

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/** MIDI note number → frequency in Hz (equal temperament, A4 = 440). */
export function noteToHz(note) {
  return A4_HZ * Math.pow(2, (note - A4_MIDI) / 12);
}

/** Apply a fine detune in cents to a frequency. */
export function applyFine(hz, cents) {
  return hz * Math.pow(2, cents / 1200);
}

/** MIDI note number → human name, e.g. 60 → "C4", 69 → "A4". */
export function noteName(note) {
  const n = Math.round(note);
  const name = NOTE_NAMES[((n % 12) + 12) % 12];
  const octave = Math.floor(n / 12) - 1;
  return `${name}${octave}`;
}

/** Clamp a MIDI note into the playable range. */
export function clampNote(note) {
  return Math.max(0, Math.min(127, Math.round(note)));
}

// Computer-keyboard layout, tracker style:
// lower row covers C3..B3, upper row C4..B4 plus C5.
export const KEY_ROW_LOWER = 'zsxdcvgbhnjm';
export const KEY_ROW_UPPER = 'q2w3er5t6y7ui';
export const KEY_BASE_LOWER = 48; // C3
export const KEY_BASE_UPPER = 60; // C4

const KEY_MAP = (() => {
  const map = new Map();
  for (let i = 0; i < KEY_ROW_LOWER.length; i++) {
    map.set(KEY_ROW_LOWER[i], KEY_BASE_LOWER + i);
  }
  for (let i = 0; i < KEY_ROW_UPPER.length; i++) {
    map.set(KEY_ROW_UPPER[i], KEY_BASE_UPPER + i);
  }
  return map;
})();

/**
 * Map a keyboard event key to a MIDI note, shifted by `octaveShift`
 * semitones (from [ and ] octave buttons). Returns null for unmapped keys.
 */
export function keyToNote(key, octaveShift = 0) {
  const base = KEY_MAP.get(key.length === 1 ? key.toLowerCase() : key);
  if (base === undefined) return null;
  return clampNote(base + octaveShift * 12);
}

/** Keys currently reserved for playing (used to suppress browser shortcuts). */
export function isPlayKey(key) {
  return KEY_MAP.has(key.length === 1 ? key.toLowerCase() : key) || key === '[' || key === ']';
}

/**
 * White/black key layout for the on-screen keyboard.
 * Returns entries {note, black, label} for `octaves` starting at `baseNote`.
 */
export function keyboardLayout(baseNote, octaves = 2) {
  const keys = [];
  const blackOffsets = new Set([1, 3, 6, 8, 10]);
  for (let o = 0; o < octaves; o++) {
    for (let s = 0; s < 12; s++) {
      const note = baseNote + o * 12 + s;
      keys.push({
        note,
        black: blackOffsets.has(s),
        label: s === 0 ? noteName(note) : '',
      });
    }
  }
  return keys;
}