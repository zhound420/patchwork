// Patch serialization: validated JSON round-trips. Pure — no DOM, no audio.

import { MODULE_TYPES, defaultParams, getModuleType, findPort } from './modules.js';

export const PATCH_VERSION = 1;

export class PatchError extends Error {}

/** Deep-clone a patch (structured data only). */
export function clonePatch(patch) {
  return JSON.parse(JSON.stringify(patch));
}

/** Sanitize one module against the registry; throws PatchError on bad type. */
function sanitizeModule(raw) {
  if (!raw || typeof raw !== 'object') throw new PatchError('Module entry is not an object');
  if (typeof raw.id !== 'string' || !raw.id) throw new PatchError('Module is missing an id');
  if (!MODULE_TYPES[raw.type]) throw new PatchError(`Unknown module type: ${raw.type}`);
  const def = MODULE_TYPES[raw.type];
  const params = defaultParams(raw.type);
  if (raw.params && typeof raw.params === 'object') {
    for (const p of def.params) {
      const v = raw.params[p.id];
      if (typeof v === 'number' && Number.isFinite(v)) {
        params[p.id] = Math.max(p.min ?? -Infinity, Math.min(p.max ?? Infinity, v));
      } else if (p.kind === 'selector' && p.options.includes(v)) {
        params[p.id] = v;
      }
    }
  }
  return {
    id: raw.id,
    type: raw.type,
    x: Number.isFinite(raw.x) ? Math.round(raw.x) : 40,
    y: Number.isFinite(raw.y) ? Math.round(raw.y) : 40,
    params,
  };
}

/**
 * Parse + validate a serialized patch. Accepts a JSON string or an object.
 * Throws PatchError with a human-readable message on any problem.
 */
export function deserializePatch(input) {
  let obj = input;
  if (typeof input === 'string') {
    try {
      obj = JSON.parse(input);
    } catch {
      throw new PatchError('File is not valid JSON');
    }
  }
  if (!obj || typeof obj !== 'object') throw new PatchError('Patch data is not an object');
  if (obj.version !== PATCH_VERSION) {
    throw new PatchError(`Unsupported patch version: ${obj.version ?? 'missing'}`);
  }
  if (!Array.isArray(obj.modules)) throw new PatchError('Patch has no module list');
  if (!Array.isArray(obj.cables)) throw new PatchError('Patch has no cable list');

  const modules = obj.modules.map(sanitizeModule);
  const ids = new Set(modules.map((m) => m.id));
  if (ids.size !== modules.length) throw new PatchError('Patch contains duplicate module ids');

  const byId = new Map(modules.map((m) => [m.id, m]));
  const cables = [];
  const seenPairs = new Set();
  for (const raw of obj.cables) {
    if (!raw || typeof raw !== 'object' || !raw.from || !raw.to) {
      throw new PatchError('Malformed cable entry');
    }
    const { node: fromNode, port: fromPort } = raw.from;
    const { node: toNode, port: toPort } = raw.to;
    const fromMod = byId.get(fromNode);
    const toMod = byId.get(toNode);
    if (!fromMod) throw new PatchError(`Cable references missing module "${fromNode}"`);
    if (!toMod) throw new PatchError(`Cable references missing module "${toNode}"`);
    if (fromNode === toNode) throw new PatchError('Cable patches a module to itself');
    if (!findPort(fromMod.type, fromPort, 'out')) {
      throw new PatchError(`Cable source jack "${fromPort}" is not an output of ${fromMod.type}`);
    }
    if (!findPort(toMod.type, toPort, 'in')) {
      throw new PatchError(`Cable destination jack "${toPort}" is not an input of ${toMod.type}`);
    }
    const pair = `${fromNode}:${fromPort}→${toNode}:${toPort}`;
    if (seenPairs.has(pair)) throw new PatchError(`Duplicate cable ${pair}`);
    seenPairs.add(pair);
    cables.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : `c${cables.length + 1}`,
      from: { node: fromNode, port: fromPort },
      to: { node: toNode, port: toPort },
    });
  }

  return {
    version: PATCH_VERSION,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.slice(0, 60) : 'Untitled Patch',
    modules,
    cables,
  };
}

/** Serialize a patch to a JSON string (validated first). */
export function serializePatch(patch) {
  const clean = deserializePatch(patch); // round-trips through validation
  return JSON.stringify(clean, null, 2);
}

/** Validate without parsing text; returns {ok, error} — used by the UI. */
export function validatePatchFile(text) {
  try {
    deserializePatch(text);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}