// Rotary knob and selector controls. Pure DOM/SVG — pointer-driven, with
// linear/log curves, detented selectors, wheel support and double-click reset.

const START_ANGLE = -135; // degrees, 0 = up
const SWEEP = 270;

export function formatParam(param, value) {
  if (param.kind === 'selector') return String(value).toUpperCase();
  switch (param.format) {
    case 'pct': return `${Math.round(value * 100)}%`;
    case 'q': return value.toFixed(1);
    default: break;
  }
  switch (param.unit) {
    case 'Hz': return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k` : `${Math.round(value)}`;
    case 's': return value >= 1 ? `${value.toFixed(2)}s` : `${Math.round(value * 1000)}ms`;
    case 'ct': return `${value > 0 ? '+' : ''}${Math.round(value)}`;
    default: return String(Math.round(value * 100) / 100);
  }
}

export function normToValue(param, norm) {
  if (param.kind === 'selector') {
    const n = param.options.length;
    const idx = Math.round(norm * (n - 1));
    return param.options[Math.max(0, Math.min(n - 1, idx))];
  }
  const t = Math.max(0, Math.min(1, norm));
  if (param.curve === 'log' && param.min > 0) {
    return param.min * Math.pow(param.max / param.min, t);
  }
  return param.min + (param.max - param.min) * t;
}

export function valueToNorm(param, value) {
  if (param.kind === 'selector') {
    const idx = param.options.indexOf(value);
    return idx <= 0 ? 0 : idx / (param.options.length - 1);
  }
  const t = Math.max(0, Math.min(1,
    (value - param.min) / (param.max - param.min || 1)));
  if (param.curve === 'log' && param.min > 0) {
    return Math.log(Math.max(value, param.min) / param.min) / Math.log(param.max / param.min);
  }
  return t;
}

function polar(cx, cy, r, deg) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function arcPath(cx, cy, r, fromDeg, toDeg) {
  const a = polar(cx, cy, r, fromDeg);
  const b = polar(cx, cy, r, toDeg);
  const large = Math.abs(toDeg - fromDeg) > 180 ? 1 : 0;
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

let knobUid = 0;

/**
 * Create a knob control.
 * `param` comes from the module registry; `onChange(value, commit)` fires
 * during and at the end of interaction.
 */
export function createKnob(param, initialValue, onChange) {
  const uid = `knob${++knobUid}`;
  let value = initialValue;
  let norm = valueToNorm(param, initialValue);

  const el = document.createElement('div');
  el.className = 'knob';
  el.dataset.param = param.id;
  el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', param.label);

  const isSelector = param.kind === 'selector';
  el.innerHTML = `
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}-body" cx="38%" cy="30%" r="80%">
          <stop offset="0%" stop-color="#f2f4f6"/>
          <stop offset="55%" stop-color="#c3c8ce"/>
          <stop offset="100%" stop-color="#878d95"/>
        </radialGradient>
        <radialGradient id="${uid}-cap" cx="42%" cy="34%" r="75%">
          <stop offset="0%" stop-color="#e8eaed"/>
          <stop offset="70%" stop-color="#b9bec5"/>
          <stop offset="100%" stop-color="#969ca4"/>
        </radialGradient>
      </defs>
      <path class="k-track" d="${arcPath(32, 32, 27, START_ANGLE, START_ANGLE + SWEEP)}"/>
      <path class="k-value" d=""/>
      <circle class="k-knurl" cx="32" cy="32" r="21.5"/>
      <circle cx="32" cy="32" r="19" fill="url(#${uid}-body)" stroke="#5c6167" stroke-width="0.75"/>
      <circle cx="32" cy="32" r="13.5" fill="url(#${uid}-cap)" stroke="#7d838b" stroke-width="0.5"/>
      <line class="k-pointer" x1="32" y1="32" x2="32" y2="32"/>
    </svg>
    <div class="knob-label">${param.label}</div>
    <div class="knob-readout${isSelector ? ' always' : ''}"></div>
    <div class="knob-chip"></div>
  `;

  const svg = el.querySelector('svg');
  const valuePath = el.querySelector('.k-value');
  const pointer = el.querySelector('.k-pointer');
  const readout = el.querySelector('.knob-readout');
  const chip = el.querySelector('.knob-chip');

  function render() {
    const deg = START_ANGLE + norm * SWEEP;
    if (norm > 0.004) {
      valuePath.setAttribute('d', arcPath(32, 32, 27, START_ANGLE, deg));
    } else {
      valuePath.setAttribute('d', '');
    }
    const tip = polar(32, 32, 16.5, deg);
    const tail = polar(32, 32, 6, deg + 180);
    pointer.setAttribute('x1', tail.x.toFixed(2));
    pointer.setAttribute('y1', tail.y.toFixed(2));
    pointer.setAttribute('x2', tip.x.toFixed(2));
    pointer.setAttribute('y2', tip.y.toFixed(2));
    const text = isSelector ? String(value).toUpperCase() : formatParam(param, value);
    readout.textContent = text;
    chip.textContent = text;
    el.setAttribute('aria-valuenow', String(Math.round(norm * 100)));
    el.setAttribute('aria-valuetext', text);
  }

  function setNext(v, commit = false) {
    value = v;
    norm = valueToNorm(param, v);
    render();
    if (onChange) onChange(value, commit);
  }

  function applyNorm(t) {
    setNext(normToValue(param, Math.max(0, Math.min(1, t))));
  }

  // Pointer drag (vertical). Shift = fine.
  let dragging = false;
  let startY = 0;
  let startNorm = 0;
  let moved = false;

  svg.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragging = true;
    moved = false;
    startY = e.clientY;
    startNorm = norm;
    svg.setPointerCapture(e.pointerId);
    el.classList.add('active');
    chip.classList.add('show');
  });

  svg.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dy = startY - e.clientY;
    if (Math.abs(dy) > 2) moved = true;
    const range = e.shiftKey ? 720 : 170;
    applyNorm(startNorm + dy / range);
  });

  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('active');
    chip.classList.remove('show');
    if (!moved && isSelector) {
      // Click advances a selector to the next option (wrapping).
      const idx = param.options.indexOf(value);
      setNext(param.options[(idx + 1) % param.options.length], true);
    } else if (moved) {
      setNext(value, true);
    }
  };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    applyNorm(norm + (e.deltaY < 0 ? 0.045 : -0.045));
    setNext(value, true);
  }, { passive: false });

  svg.addEventListener('dblclick', (e) => {
    e.preventDefault();
    setNext(param.def, true);
  });

  el.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.01 : 0.05;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); applyNorm(norm + step); setNext(value, true); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); applyNorm(norm - step); setNext(value, true); }
    else if (e.key === 'Home') { e.preventDefault(); setNext(param.min ?? param.options?.[0], true); }
    else if (e.key === 'End') { e.preventDefault(); setNext(param.max ?? param.options?.[param.options.length - 1], true); }
  });

  render();

  return {
    el,
    setValue(v, fire = false) {
      if (v === value) return;
      setNext(v, fire);
    },
    get value() { return value; },
  };
}
