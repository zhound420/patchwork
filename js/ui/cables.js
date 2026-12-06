// The patch-cable layer: an SVG surface above the rack that draws sagging,
// braided cables between jacks, supports drag-to-patch, and click-to-unplug.

const CABLE_COLORS = [
  '#a4443a', // oxblood
  '#c99a3c', // mustard
  '#3f7d74', // teal
  '#d8d2c2', // ivory
  '#4c5f86', // slate blue
  '#7a5236', // umber
  '#5c7a4a', // moss
  '#8a8f98', // steel
];

function hashColor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return CABLE_COLORS[h % CABLE_COLORS.length];
}

function cablePath(x1, y1, x2, y2) {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const sag = Math.min(36 + dist * 0.24, 170);
  return `M ${x1} ${y1} C ${x1} ${y1 + sag}, ${x2} ${y2 + sag}, ${x2} ${y2}`;
}

export class CableLayer {
  /**
   * svg: the <svg> element inside the rack content.
   * rack: Rack instance (for jackPoint / toContent).
   * callbacks: { onRemoveCable(cableId), onPatch(fromRef, toRef) }
   */
  constructor(svg, rack, callbacks) {
    this.svg = svg;
    this.rack = rack;
    this.callbacks = callbacks;
    this.group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.svg.appendChild(this.group);
    this._defs();
    this.temp = null; // {path, plug, color}
    this._onResize = () => this.render(this.lastPatch, this.lastFeedback || new Set());
    window.addEventListener('resize', this._onResize);
  }

  _defs() {
    const ns = 'http://www.w3.org/2000/svg';
    const defs = document.createElementNS(ns, 'defs');
    defs.innerHTML = `
      <radialGradient id="pw-plug" cx="35%" cy="30%" r="80%">
        <stop offset="0%" stop-color="#f4f5f7"/>
        <stop offset="55%" stop-color="#b9bec6"/>
        <stop offset="100%" stop-color="#6f757d"/>
      </radialGradient>
      <filter id="pw-cable-shadow" x="-20%" y="-20%" width="140%" height="160%">
        <feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#000" flood-opacity="0.45"/>
      </filter>
    `;
    this.svg.appendChild(defs);
  }

  resize() {
    this.svg.setAttribute('width', this.rack.inner.scrollWidth);
    this.svg.setAttribute('height', this.rack.inner.scrollHeight);
    this.svg.setAttribute('viewBox', `0 0 ${this.rack.inner.scrollWidth} ${this.rack.inner.scrollHeight}`);
  }

  render(patch, feedbackCables = new Set()) {
    this.lastPatch = patch;
    this.lastFeedback = feedbackCables;
    this.resize();
    this.group.innerHTML = '';
    if (!patch) return;
    for (const cable of patch.cables) {
      this._drawCable(cable, feedbackCables.has(cable.id));
    }
  }

  _drawCable(cable, feedback) {
    const ns = 'http://www.w3.org/2000/svg';
    const p1 = this.rack.jackPoint(cable.from.node, cable.from.port, 'out');
    const p2 = this.rack.jackPoint(cable.to.node, cable.to.port, 'in');
    if (!p1 || !p2) return;

    const color = hashColor(cable.id);
    const d = cablePath(p1.x, p1.y, p2.x, p2.y);
    const g = document.createElementNS(ns, 'g');
    g.classList.add('cable');
    if (feedback) g.classList.add('feedback');
    g.dataset.id = cable.id;

    const shadow = document.createElementNS(ns, 'path');
    shadow.setAttribute('d', d);
    shadow.setAttribute('class', 'cable-shadow');
    shadow.setAttribute('filter', 'url(#pw-cable-shadow)');

    const core = document.createElementNS(ns, 'path');
    core.setAttribute('d', d);
    core.setAttribute('class', 'cable-core');
    core.setAttribute('stroke', color);

    const braid = document.createElementNS(ns, 'path');
    braid.setAttribute('d', d);
    braid.setAttribute('class', 'cable-braid');

    const hit = document.createElementNS(ns, 'path');
    hit.setAttribute('d', d);
    hit.setAttribute('class', 'cable-hit');
    hit.addEventListener('click', (e) => {
      e.stopPropagation();
      g.classList.add('unplugging');
      setTimeout(() => this.callbacks.onRemoveCable(cable.id), 140);
    });
    hit.addEventListener('pointerenter', () => g.classList.add('hover'));
    hit.addEventListener('pointerleave', () => g.classList.remove('hover'));

    g.append(shadow, core, braid, hit);
    g.appendChild(this._plug(p1.x, p1.y, color));
    g.appendChild(this._plug(p2.x, p2.y, color));
    this.group.appendChild(g);
  }

  _plug(x, y, color) {
    const ns = 'http://www.w3.org/2000/svg';
    const g = document.createElementNS(ns, 'g');
    g.setAttribute('class', 'cable-plug');
    const ring = document.createElementNS(ns, 'circle');
    ring.setAttribute('cx', x);
    ring.setAttribute('cy', y);
    ring.setAttribute('r', 6.5);
    ring.setAttribute('fill', 'url(#pw-plug)');
    ring.setAttribute('stroke', '#43474d');
    ring.setAttribute('stroke-width', '1');
    const grip = document.createElementNS(ns, 'circle');
    grip.setAttribute('cx', x);
    grip.setAttribute('cy', y);
    grip.setAttribute('r', 3.4);
    grip.setAttribute('fill', color);
    const hole = document.createElementNS(ns, 'circle');
    hole.setAttribute('cx', x);
    hole.setAttribute('cy', y);
    hole.setAttribute('r', 1.3);
    hole.setAttribute('fill', '#1a1c1f');
    g.append(ring, grip, hole);
    return g;
  }

  // ------------------------------------------------------- drag to patch --

  beginPatch(jackEl, fromRef) {
    const ns = 'http://www.w3.org/2000/svg';
    const start = this.rack.jackPoint(fromRef.node, fromRef.port, 'out');
    if (!start) return;
    const color = hashColor(fromRef.node + fromRef.port);

    this.rack.el.classList.add('patching');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('class', 'cable-core cable-temp');
    path.setAttribute('stroke', color);
    const plug = this._plug(start.x, start.y, color);
    this.group.append(path, plug);

    const move = (e) => {
      const p = this.rack.toContent(e.clientX, e.clientY);
      const d = cablePath(start.x, start.y, p.x, p.y);
      path.setAttribute('d', d);
      plug.setAttribute('transform', `translate(${p.x - start.x}, ${p.y - start.y})`);
    };

    const up = (e) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.rack.el.classList.remove('patching');
      path.remove();
      plug.remove();
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const jack = target && target.closest ? target.closest('.jack.jack-in') : null;
      if (jack && this.callbacks.onPatch) {
        this.callbacks.onPatch(
          fromRef,
          { node: jack.dataset.node, port: jack.dataset.port }
        );
      }
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    path.setAttribute('d', cablePath(start.x, start.y, start.x, start.y));
  }
}
