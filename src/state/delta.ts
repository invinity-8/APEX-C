/**
 * APEX 4.6 – only what changed travels. The server remembers the last views it handed out (each under a random name); a device that
 * names the one it holds gets the difference, everybody else the whole view. Both sides use this file.
 *
 * A patch: {v} replaces · {o, x} changes an object (fields to patch, names to drop) · {a, n} patches entries of a list of the same
 * length · {h, t} a list that lost `h` entries at the front and gained `t` at the end (logs).
 */
export type Patch = { v: unknown } | { o: Record<string, Patch>; x?: string[] } | { a: Record<string, Patch> } | { h: number; t: unknown[] };
export interface Packed { base: string; from: string; patch: Patch | null }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true; if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) { if (!Array.isArray(b) || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false; return true; }
  if (Array.isArray(b)) return false; const A = a as Record<string, unknown>, B = b as Record<string, unknown>;
  for (const k in A) if (A[k] !== undefined && !same(A[k], B[k])) return false; for (const k in B) if (B[k] !== undefined && A[k] === undefined) return false; return true;
}
/** What turns `a` into `b`; null: nothing. */
export function diffOf(a: unknown, b: unknown): Patch | null {
  if (same(a, b)) return null;
  if (isObj(a) && isObj(b)) {
    const o: Record<string, Patch> = {}, x: string[] = [];
    for (const k of Object.keys(b)) { if (b[k] === undefined) continue; const p = a[k] === undefined ? { v: b[k] } : diffOf(a[k], b[k]); if (p) o[k] = p; }
    for (const k of Object.keys(a)) if (a[k] !== undefined && b[k] === undefined) x.push(k);
    return x.length ? { o, x } : { o };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (typeof (b[0] ?? a[0]) === 'object') {
      for (let h = 0; h <= Math.min(4, a.length - 1); h++) { const keep = a.length - h; if (b.length >= keep && b.length > 0 && keep > 0 && same(a[h], b[0]) && same(a[a.length - 1], b[keep - 1]) && same(a.slice(h), b.slice(0, keep))) return { h, t: b.slice(keep) }; }
      if (a.length === b.length) { const q: Record<string, Patch> = {}; b.forEach((v, i) => { const p = diffOf(a[i], v); if (p) q[i] = p; }); return { a: q }; }
    }
  }
  return { v: b };
}
/** The view after the patch; `a` stays as it is. */
export function applyPatch(a: unknown, p: Patch | null): unknown {
  if (!p) return a; if ('v' in p) return p.v;
  if ('h' in p) return [...(a as unknown[]).slice(p.h), ...p.t];
  if ('a' in p) return (a as unknown[]).map((v, i) => (p.a[i] ? applyPatch(v, p.a[i]) : v));
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) }; for (const k of p.x ?? []) delete out[k]; for (const [k, q] of Object.entries(p.o)) out[k] = applyPatch(out[k], q); return out;
}
