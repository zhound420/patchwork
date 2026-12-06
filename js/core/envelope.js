// Pure ADSR envelope math. This is the reference implementation of the
// envelope shape; the audio engine reproduces it with Web Audio automation
// (linear attack, exponential decay with tau = decay/5, linear release).

export const ADSR_DEFAULTS = {
  attack: 0.01,
  decay: 0.25,
  sustain: 0.6,
  release: 0.35,
};

const TAU_DIV = 5; // matches the engine's setTargetAtTime time constants

/** Envelope value at absolute time `t`, given gate-on / optional gate-off times. */
export function adsrValue(t, params, gateOnAt, gateOffAt = null) {
  const { attack, decay, sustain, release } = params;
  if (t < gateOnAt) return 0;

  // Value while the gate is held (attack → decay → sustain).
  const held = (time) => {
    const ti = time - gateOnAt;
    if (ti <= 0) return 0;
    if (ti < attack) {
      return attack > 0 ? ti / attack : 1;
    }
    const tau = Math.max(decay, 1e-4) / TAU_DIV;
    return sustain + (1 - sustain) * Math.exp(-(ti - attack) / tau);
  };

  if (gateOffAt === null || t < gateOffAt) return held(t);

  // After gate-off: linear release from the value held at gate-off.
  const v0 = held(gateOffAt);
  const tr = t - gateOffAt;
  const rel = Math.max(release, 1e-4);
  if (tr >= rel) return 0;
  return v0 * (1 - tr / rel);
}

/** Peak value reached during attack (always 1 for sane params). */
export function attackPeak(params) {
  return 1;
}

/** Approximate time to settle within 1% of sustain. */
export function settleTime(params) {
  return params.attack + (Math.max(params.decay, 1e-4) / TAU_DIV) * Math.log(100);
}

/** Validate envelope params; returns an error string or null. */
export function validateAdsrfParams(params) {
  const checks = [
    ['attack', 0.0005, 10],
    ['decay', 0.0005, 10],
    ['sustain', 0, 1],
    ['release', 0.0005, 12],
  ];
  for (const [key, min, max] of checks) {
    const v = params[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
      return `Invalid ${key}: ${v}`;
    }
  }
  return null;
}