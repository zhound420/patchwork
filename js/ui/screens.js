// Oscilloscope, spectrum analyzer and output meter rendering. A single
// requestAnimationFrame loop paints every registered screen from its
// AnalyserNode — drawing only; audio timing never touches the UI.

export class ScreenLoop {
  constructor() {
    this.items = [];
    this._raf = 0;
    this._frame = this._frame.bind(this);
  }

  add(item) {
    this.items.push(item); // {engine, moduleId, mode:'wave'|'spectrum'|'meter', canvas?, el?}
    this._start();
  }

  removeFor(moduleId) {
    this.items = this.items.filter((it) => it.moduleId !== moduleId);
    if (!this.items.length) this._stop();
  }

  _start() {
    if (!this._raf) this._raf = requestAnimationFrame(this._frame);
  }

  _stop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _frame() {
    this._raf = 0;
    if (!document.hidden) {
      for (const item of this.items) {
        const analyser = item.engine.getAnalyser(item.moduleId);
        if (!analyser) continue;
        if (item.mode === 'wave' && item.canvas) drawWave(item.canvas, analyser);
        else if (item.mode === 'spectrum' && item.canvas) drawSpectrum(item.canvas, analyser);
        else if (item.mode === 'meter' && item.el) drawMeter(item.el, analyser);
      }
    }
    this._start();
  }
}

function fitCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w: canvas.width, h: canvas.height, dpr };
}

const waveBuf = new Map();

function drawWave(canvas, analyser) {
  const { w, h } = fitCanvas(canvas);
  if (!w) return;
  const ctx = canvas.getContext('2d');
  const n = analyser.fftSize;
  let buf = waveBuf.get(analyser);
  if (!buf || buf.length !== n) {
    buf = new Float32Array(n);
    waveBuf.set(analyser, buf);
  }
  analyser.getFloatTimeDomainData(buf);

  // Phosphor glass.
  ctx.fillStyle = '#081109';
  ctx.fillRect(0, 0, w, h);

  // Graticule.
  ctx.strokeStyle = 'rgba(99, 255, 158, 0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 8; i++) {
    const x = (w / 8) * i;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let i = 1; i < 4; i++) {
    const y = (h / 4) * i;
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(99, 255, 158, 0.22)';
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  // Trace with auto-gain so quiet patches still show.
  let peak = 0.02;
  for (let i = 0; i < n; i += 4) peak = Math.max(peak, Math.abs(buf[i]));
  const gain = Math.min(1 / peak, 24);

  ctx.strokeStyle = '#63ff9e';
  ctx.lineWidth = 1.6 * (canvas.width / Math.max(canvas.clientWidth, 1));
  ctx.shadowColor = 'rgba(99, 255, 158, 0.85)';
  ctx.shadowBlur = 9;
  ctx.beginPath();
  const step = Math.max(1, Math.floor(n / w));
  let started = false;
  for (let i = 0; i < n; i += step) {
    const x = (i / n) * w;
    const y = h / 2 - (buf[i] * gain * h) / 2.4;
    if (!started) { ctx.moveTo(x, y); started = true; }
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
}

const specBuf = new Map();

function drawSpectrum(canvas, analyser) {
  const { w, h } = fitCanvas(canvas);
  if (!w) return;
  const ctx = canvas.getContext('2d');
  const bins = analyser.frequencyBinCount;
  let buf = specBuf.get(analyser);
  if (!buf || buf.length !== bins) {
    buf = new Uint8Array(bins);
    specBuf.set(analyser, buf);
  }
  analyser.getByteFrequencyData(buf);

  ctx.fillStyle = '#0c0a06';
  ctx.fillRect(0, 0, w, h);

  const bars = 56;
  const nyquist = analyser.context.sampleRate / 2;
  const bw = w / bars;
  for (let i = 0; i < bars; i++) {
    // Log-frequency bin mapping.
    const f0 = 20 * Math.pow(nyquist / 20, i / bars);
    const f1 = 20 * Math.pow(nyquist / 20, (i + 1) / bars);
    const b0 = Math.floor((f0 / nyquist) * bins);
    const b1 = Math.max(b0 + 1, Math.floor((f1 / nyquist) * bins));
    let v = 0;
    for (let b = b0; b < b1 && b < bins; b++) v = Math.max(v, buf[b]);
    const mag = Math.pow(v / 255, 1.4);
    const bh = mag * (h - 6);
    const x = i * bw;
    const grad = ctx.createLinearGradient(0, h, 0, h - bh);
    grad.addColorStop(0, '#7a4a12');
    grad.addColorStop(0.6, '#e0912f');
    grad.addColorStop(1, '#ffd27a');
    ctx.fillStyle = grad;
    ctx.fillRect(x + 1, h - bh, bw - 2, bh);
    // Peak cap.
    if (bh > 2) {
      ctx.fillStyle = 'rgba(255, 226, 160, 0.9)';
      ctx.fillRect(x + 1, h - bh - 2, bw - 2, 2);
    }
  }

  // Frequency scale hints.
  ctx.fillStyle = 'rgba(255, 210, 122, 0.4)';
  ctx.font = `${9 * (canvas.width / Math.max(canvas.clientWidth, 1))}px ui-monospace, monospace`;
  for (const f of [100, 1000, 10000]) {
    const x = (Math.log(f / 20) / Math.log(nyquist / 20)) * w;
    if (x > 0 && x < w - 20) ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x + 2, h - 4);
  }
}

const meterBuf = new Map();

function drawMeter(el, analyser) {
  const n = analyser.fftSize;
  let buf = meterBuf.get(analyser);
  if (!buf || buf.length !== n) {
    buf = new Uint8Array(n);
    meterBuf.set(analyser, buf);
  }
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < n; i += 2) {
    const v = (buf[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / (n / 2));
  const level = Math.min(1, rms * 2.6);
  const lit = Math.round(level * 10);
  const segs = el.children;
  for (let i = 0; i < segs.length; i++) {
    segs[i].classList.toggle('lit', i < lit);
  }
}
