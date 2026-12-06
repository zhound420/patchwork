// Pure patch-graph model: modules, cables, validation, topological ordering
// and cycle detection. No DOM, no audio. The engine consumes this to build
// the Web Audio graph safely.

import { MODULE_TYPES, findPort, defaultParams, getModuleType } from './modules.js';

let idCounter = 0;
export function nextId(prefix) {
  idCounter += 1;
  return `${prefix}${idCounter}`;
}

/** Test hook: make generated ids deterministic. */
export function resetIds() {
  idCounter = 0;
}

export function createPatch(name = 'Untitled Patch') {
  return { version: 1, name, modules: [], cables: [] };
}

export function getModule(patch, id) {
  return patch.modules.find((m) => m.id === id) || null;
}

export function addModule(patch, type, x = 40, y = 40) {
  getModuleType(type); // throws on unknown type
  const mod = {
    id: nextId('m'),
    type,
    x: Math.round(x),
    y: Math.round(y),
    params: defaultParams(type),
  };
  patch.modules.push(mod);
  return mod;
}

export function removeModule(patch, id) {
  patch.modules = patch.modules.filter((m) => m.id !== id);
  patch.cables = patch.cables.filter(
    (c) => c.from.node !== id && c.to.node !== id
  );
}

/**
 * Validate a proposed cable. `from`/`to` are {node, port} refs.
 * Returns {ok:true} or {ok:false, error}.
 */
export function validateCable(patch, from, to) {
  const fromMod = getModule(patch, from.node);
  const toMod = getModule(patch, to.node);
  if (!fromMod) return { ok: false, error: 'Source module not found' };
  if (!toMod) return { ok: false, error: 'Destination module not found' };
  if (from.node === to.node) {
    return { ok: false, error: 'Cannot patch a module to itself' };
  }
  const outPort = findPort(fromMod.type, from.port, 'out');
  const inPort = findPort(toMod.type, to.port, 'in');
  if (!outPort) return { ok: false, error: 'Source jack is not an output' };
  if (!inPort) return { ok: false, error: 'Destination jack is not an input' };

  const duplicate = patch.cables.some(
    (c) => c.from.node === from.node && c.from.port === from.port &&
           c.to.node === to.node && c.to.port === to.port
  );
  if (duplicate) return { ok: false, error: 'Those jacks are already patched' };

  return { ok: true, outPort, inPort };
}

export function addCable(patch, from, to) {
  const result = validateCable(patch, from, to);
  if (!result.ok) return result;
  const cable = { id: nextId('c'), from: { ...from }, to: { ...to } };
  patch.cables.push(cable);
  return { ok: true, cable };
}

export function removeCable(patch, cableId) {
  patch.cables = patch.cables.filter((c) => c.id !== cableId);
}

/** Node adjacency: id → [{to, cableId}]. */
export function buildAdjacency(patch, { excludeCableIds = null } = {}) {
  const adj = new Map();
  for (const m of patch.modules) adj.set(m.id, []);
  for (const c of patch.cables) {
    if (excludeCableIds && excludeCableIds.has(c.id)) continue;
    if (!adj.has(c.from.node) || !adj.has(c.to.node)) continue;
    adj.get(c.from.node).push({ to: c.to.node, cableId: c.id });
  }
  return adj;
}

/** Would connecting fromNode → toNode create a feedback loop? */
export function wouldCreateCycle(patch, fromNode, toNode) {
  if (fromNode === toNode) return true;
  const adj = buildAdjacency(patch);
  const seen = new Set();
  const stack = [toNode];
  while (stack.length) {
    const u = stack.pop();
    if (u === fromNode) return true;
    if (seen.has(u)) continue;
    seen.add(u);
    for (const { to } of adj.get(u) || []) stack.push(to);
  }
  return false;
}

/**
 * Find cycles in the patch graph (optionally ignoring some cables, e.g. the
 * intercepted keyboard note-event cables). Returns an array of cycles; each
 * cycle is an array of cable ids forming the loop.
 */
export function findCycles(patch, { excludeCableIds = null } = {}) {
  const adj = buildAdjacency(patch, { excludeCableIds });
  const color = new Map(); // 0/undefined = white, 1 = gray, 2 = black
  const stack = [];
  const cycles = [];

  const cableFor = (a, b) => {
    for (const e of adj.get(a) || []) if (e.to === b) return e.cableId;
    return null;
  };

  const dfs = (u) => {
    color.set(u, 1);
    stack.push(u);
    for (const { to } of adj.get(u) || []) {
      const c = color.get(to) || 0;
      if (c === 0) {
        dfs(to);
      } else if (c === 1) {
        // Back edge u → to: extract the loop from the stack.
        const i = stack.indexOf(to);
        if (i >= 0) {
          const path = stack.slice(i);
          const ids = [];
          let ok = true;
          for (let k = 0; k < path.length; k++) {
            const id = cableFor(path[k], path[(k + 1) % path.length]);
            if (id == null) { ok = false; break; }
            ids.push(id);
          }
          if (ok) cycles.push(ids);
        }
      }
    }
    stack.pop();
    color.set(u, 2);
  };

  for (const m of patch.modules) {
    if (!color.get(m.id)) dfs(m.id);
  }
  return cycles;
}

/** Set of every cable id that participates in at least one cycle. */
export function feedbackCableIds(patch, options) {
  const ids = new Set();
  for (const cycle of findCycles(patch, options)) {
    for (const id of cycle) ids.add(id);
  }
  return ids;
}

/**
 * Kahn topological sort over the module graph.
 * Returns { order, cyclic }: `order` lists dependency-safe module ids
 * (modules inside cycles are appended at the end); `cyclic` is the set of
 * node ids that participate in cycles.
 */
export function topologicalOrder(patch, { excludeCableIds = null } = {}) {
  const adj = buildAdjacency(patch, { excludeCableIds });
  const indegree = new Map();
  for (const m of patch.modules) indegree.set(m.id, 0);
  for (const edges of adj.values()) {
    for (const e of edges) indegree.set(e.to, (indegree.get(e.to) || 0) + 1);
  }
  const queue = patch.modules
    .filter((m) => indegree.get(m.id) === 0)
    .map((m) => m.id);
  const order = [];
  const visited = new Set();
  while (queue.length) {
    const u = queue.shift();
    if (visited.has(u)) continue;
    visited.add(u);
    order.push(u);
    for (const { to } of adj.get(u) || []) {
      indegree.set(to, indegree.get(to) - 1);
      if (indegree.get(to) === 0) queue.push(to);
    }
  }
  const cyclic = new Set();
  for (const m of patch.modules) {
    if (!visited.has(m.id)) {
      cyclic.add(m.id);
      order.push(m.id);
    }
  }
  return { order, cyclic };
}

/**
 * Cables whose source is the KEYBOARD module's GATE/V-OCT outputs. The
 * engine intercepts these as per-note events instead of audio connections.
 */
export function noteEventCables(patch) {
  const ids = new Set();
  for (const c of patch.cables) {
    const mod = getModule(patch, c.from.node);
    if (mod && mod.type === 'keyboard' &&
        (c.from.port === 'gate' || c.from.port === 'voct')) {
      ids.add(c.id);
    }
  }
  return ids;
}

export { MODULE_TYPES };