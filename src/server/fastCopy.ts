/**
 * Private copies of plain data. `structuredClone` is several times slower and took half of the game server's time. Parts that were
 * given to `share()` are frozen and handed out as they are: nobody can change them, so nobody needs a copy (the Arena's hexes, the
 * biggest part of a state; no rule changes them in place).
 */
const shared = new WeakSet<object>();
function freeze(v: unknown): void { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const k of Object.keys(v)) freeze((v as Record<string, unknown>)[k]); } }
/** Freezes `v` (all of it) and marks it as common property. */
export function share<T>(v: T): T { if (v && typeof v === 'object' && !shared.has(v)) { freeze(v); shared.add(v); } return v; }
export const isShared = (v: unknown) => !!v && typeof v === 'object' && shared.has(v);

/** Shared parts are looked for near the top only ({state: {hexes}}). */
export function copyOf<T>(v: T, depth = 0): T {
  if (!v || typeof v !== 'object') return v;
  if (depth < 3 && shared.has(v)) return v;
  if (Array.isArray(v)) { const n = v.length, out = new Array<unknown>(n); for (let i = 0; i < n; i++) { const x: unknown = v[i]; out[i] = x && typeof x === 'object' ? copyOf(x, depth + 1) : x; } return out as T; }
  const proto = Object.getPrototypeOf(v) as unknown; if (proto !== Object.prototype && proto !== null) return structuredClone(v); // sets, maps, dates
  const out: Record<string, unknown> = {};
  for (const k in v) { const x = (v as Record<string, unknown>)[k]; if (k === '__proto__') continue; out[k] = x && typeof x === 'object' ? copyOf(x, depth + 1) : x; }
  return out as T;
}
