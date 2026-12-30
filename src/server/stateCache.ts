/**
 * APEX 4.5 – the game state in parts. A server process keeps the last state it has seen, cut into its top-level parts, each with the hash
 * the database gave it. Asking again costs a few bytes when nothing changed, and only the changed parts otherwise; saving
 * sends only what differs. Nothing is ever answered from memory alone: the database says every time which version counts.
 */
import type { GameState } from '../game/types.js';

export interface PartsReply { version: number; keys?: string[]; parts?: Record<string, { h: string; v: unknown }> }
interface Held { version: number; order: string[]; parts: Map<string, { h: string; text: string }> }
const held = new Map<string, Held>();
export const forgetStates = () => held.clear();

/** What the database needs to know to send only the rest. */
export const known = (cid: string): { version: number | null; hashes: Record<string, string> } => { const h = held.get(cid); return h ? { version: h.version, hashes: Object.fromEntries([...h.parts].map(([k, p]) => [k, p.h])) } : { version: null, hashes: {} }; };

/** Puts an answer together with what is held. Null: something does not fit (ask again without any knowledge). */
export function join(cid: string, r: PartsReply): { state: GameState; version: number } | null {
  let h = held.get(cid);
  if (r.keys) {
    const parts = new Map<string, { h: string; text: string }>();
    for (const k of r.keys) { const fresh = r.parts?.[k], old = h?.parts.get(k); if (fresh) parts.set(k, { h: fresh.h, text: JSON.stringify(fresh.v) }); else if (old) parts.set(k, old); else return null; }
    // two answers may cross: what is held never goes back to an older version
    const now = { version: r.version, order: r.keys, parts }; if (!h || h.version <= r.version) held.set(cid, now); h = now;
  } else if (!h || h.version !== r.version) return null;
  const state: Record<string, unknown> = {}; for (const k of h.order) state[k] = JSON.parse(h.parts.get(k)!.text) as unknown; return { state: state as unknown as GameState, version: h.version };
}
/** What differs from the version that is held. Null: another version is held, the whole state has to be written. */
export function changes(cid: string, state: GameState, expected: number): { set: Record<string, unknown>; unset: string[]; texts: Map<string, string> } | null {
  const h = held.get(cid); if (!h || h.version !== expected) return null; const set: Record<string, unknown> = {}, texts = new Map<string, string>(), seen = new Set<string>();
  for (const [k, v] of Object.entries(state)) { const text = JSON.stringify(v) as string | undefined; if (text === undefined) continue; seen.add(k); if (h.parts.get(k)?.text !== text) { set[k] = v; texts.set(k, text); } } return { set, unset: h.order.filter((k) => !seen.has(k)), texts };
}
/** After a successful save. */
export function saved(cid: string, expected: number, r: { version: number; hashes: Record<string, string> }, c: { unset: string[]; texts: Map<string, string> }): void {
  const h = held.get(cid); if (!h || h.version !== expected) return; const parts = new Map(h.parts); for (const k of c.unset) parts.delete(k);
  for (const [k, text] of c.texts) { if (!r.hashes[k]) { held.delete(cid); return; } parts.set(k, { h: r.hashes[k], text }); } held.set(cid, { version: r.version, order: [...parts.keys()], parts });
}
