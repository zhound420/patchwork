// The rack: free-placement module hosting, header dragging with snap and
// bounds clamping, z-ordering, and jack position queries for the cable layer.

import { createModuleView } from './module-view.js';
import { MODULE_TYPES } from '../core/modules.js';

const SNAP = 8;

export class Rack {
  /**
   * el: the scrollable rack viewport; inner: the positioned content surface.
   * callbacks: same shape as module-view callbacks, plus onCommitMove(modId,x,y).
   */
  constructor(el, inner, callbacks) {
    this.el = el;
    this.inner = inner;
    this.callbacks = callbacks;
    this.views = new Map(); // moduleId → {view, mod}
    this.topZ = 10;
  }

  sync(patch) {
    const seen = new Set();
    for (const mod of patch.modules) {
      seen.add(mod.id);
      if (!this.views.has(mod.id)) {
        this._addView(mod);
      } else {
        const entry = this.views.get(mod.id);
        entry.mod = mod;
      }
    }
    for (const [id, entry] of [...this.views]) {
      if (!seen.has(id)) {
        entry.view.el.remove();
        this.views.delete(id);
        if (this.callbacks.onModuleRemoved) this.callbacks.onModuleRemoved(id);
      }
    }
    this._updateHint(patch);
  }

  _updateHint(patch) {
    let hint = this.inner.querySelector('.rack-hint');
    if (patch.modules.length === 0) {
      if (!hint) {
        hint = document.createElement('div');
        hint.className = 'rack-hint';
        hint.innerHTML = '<strong>The rack is empty.</strong><br>Drag a module from the library, or load a demonstration patch.';
        this.inner.appendChild(hint);
      }
    } else if (hint) {
      hint.remove();
    }
  }

  _addView(mod) {
    const view = createModuleView(mod, this.callbacks);
    view.el.style.left = `${mod.x}px`;
    view.el.style.top = `${mod.y}px`;
    this.inner.appendChild(view.el);
    this.views.set(mod.id, { view, mod });
    this._attachDrag(mod.id, view.el);
    view.el.addEventListener('pointerdown', () => this.bringToFront(view.el), true);
  }

  bringToFront(el) {
    this.topZ += 1;
    el.style.zIndex = String(this.topZ);
  }

  _attachDrag(modId, el) {
    const head = el.querySelector('.module-head');
    if (!head) return;
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origX = 0;
    let origY = 0;
    let latest = { x: 0, y: 0 };
    let raf = 0;

    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origX = parseInt(el.style.left, 10) || 0;
      origY = parseInt(el.style.top, 10) || 0;
      latest = { x: origX, y: origY };
      head.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
    });

    head.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const maxX = this.inner.clientWidth - el.offsetWidth;
      const maxY = this.inner.clientHeight - el.offsetHeight;
      let x = Math.max(0, Math.min(maxX, origX + dx));
      let y = Math.max(0, Math.min(maxY, origY + dy));
      latest = {
        x: Math.round(x / SNAP) * SNAP,
        y: Math.round(y / SNAP) * SNAP,
      };
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        el.style.left = `${latest.x}px`;
        el.style.top = `${latest.y}px`;
        if (this.callbacks.onLayoutChange) this.callbacks.onLayoutChange();
      });
    });

    const stop = () => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('dragging');
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      el.style.left = `${latest.x}px`;
      el.style.top = `${latest.y}px`;
      if (this.callbacks.onCommitMove) this.callbacks.onCommitMove(modId, latest.x, latest.y);
      if (this.callbacks.onLayoutChange) this.callbacks.onLayoutChange();
    };
    head.addEventListener('pointerup', stop);
    head.addEventListener('pointercancel', stop);
  }

  /** Center of a jack in rack-content coordinates (for cables). */
  jackPoint(nodeId, portId, dir) {
    const entry = this.views.get(nodeId);
    if (!entry) return null;
    const jack = entry.view.el.querySelector(
      `.jack[data-node="${nodeId}"][data-port="${portId}"][data-dir="${dir}"]`
    );
    if (!jack) return null;
    const jr = jack.getBoundingClientRect();
    const ir = this.inner.getBoundingClientRect();
    return {
      x: jr.left + jr.width / 2 - ir.left,
      y: jr.top + jr.height / 2 - ir.top,
    };
  }

  /** Convert a client point to rack-content coordinates. */
  toContent(clientX, clientY) {
    const ir = this.inner.getBoundingClientRect();
    return { x: clientX - ir.left, y: clientY - ir.top };
  }

  getView(modId) {
    return this.views.get(modId)?.view || null;
  }

  /** Find an open spot for a newly added module (simple cascade). */
  findOpenSpot(type) {
    const def = MODULE_TYPES[type];
    const cols = Math.max(1, Math.floor(this.inner.clientWidth / 220));
    const n = this.views.size;
    return {
      x: 40 + (n % cols) * 200,
      y: 40 + Math.floor(n / cols) * 240,
      w: def?.width ?? 170,
      h: def?.height ?? 200,
    };
  }
}
