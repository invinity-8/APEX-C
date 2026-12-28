/**
 * APEX 3.0 – “Undo last action” on battle maps (pure part).
 *
 * Every scene action leaves a small record: what exactly it changed in the shared state and on character sheets (not a
 * copy of the campaign). Taking it back sets these places to their old value – but only where nothing newer happened;
 * hit points and quantities are corrected by the difference, so later damage stays. A player ASKS, the GM decides.
 */
import type { GameState } from './types.js';

export type Path = string[];
export interface UndoOp { path: Path; /** old value (absent = the place did not exist) */ was?: unknown; /** fingerprint of the value the action wrote ('' = removed) */ now: string; /** numbers that are corrected by the difference */ by?: number }
export interface UndoRecord {
  id: string;
  /** Who acted (user id). */
  by: string;
  label: string;
  at: number;
  ops: UndoOp[];
  sheets?: Array<{ tokenId: string; ops: UndoOp[] }>;
  /** A move that should be taken back: where the figure stood, and the feet it gets back. */
  move?: { tokenId: string; x: number; y: number; ft: number };
  /** The player asked the GM to take it back. */
  asked?: boolean;
}
export const UNDO_KEEP = 8;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** A list whose entries carry ids is compared entry by entry. */
const byId = (v: unknown): v is Array<Record<string, unknown>> => Array.isArray(v) && v.every((x) => isObj(x) && typeof x.id === 'string') && new Set(v.map((x) => x.id)).size === v.length;
const RELATIVE = new Set(['hp', 'current', 'temp', 'tempHp', 'quantity']);
const IGNORED = new Set(['version', 'updatedAt']);

const stable = (v: unknown): string => (Array.isArray(v) ? `[${v.map(stable).join()}]` : isObj(v) ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${k}:${stable(v[k])}`).join()}}` : JSON.stringify(v) ?? '');
export function fingerprint(v: unknown): string {
  if (v === undefined) return '';
  const s = stable(v);
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 0x01000193); b = (Math.imul(b, 33) + s.charCodeAt(i)) | 0; }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/** What changed from `a` to `b`, as places with their old value. */
export function diff(a: unknown, b: unknown, path: Path = [], out: UndoOp[] = []): UndoOp[] {
  if (a === b) return out;
  if (byId(a) && byId(b) && (a.length || b.length)) {
    const old = new Map(a.map((x) => [x.id as string, x])), cur = new Map(b.map((x) => [x.id as string, x]));
    for (const id of new Set([...old.keys(), ...cur.keys()])) diff(old.get(id), cur.get(id), [...path, `#${id}`], out);
    return out;
  }
  if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!IGNORED.has(k)) diff(a[k], b[k], [...path, k], out);
    return out;
  }
  if (stable(a) === stable(b)) return out;
  const rel = typeof a === 'number' && typeof b === 'number' && RELATIVE.has(path[path.length - 1]);
  out.push({ path, ...(a === undefined ? {} : { was: a }), now: fingerprint(b), ...(rel ? { by: (a as number) - (b as number) } : {}) });
  return out;
}

/** Takes the changes back (mutates `target`); returns how many places had changed again since and were left alone. */
export function revertOps(target: unknown, ops: UndoOp[]): number {
  let kept = 0;
  for (const op of [...ops].reverse()) {
    let at = target as Record<string, unknown> | unknown[] | undefined;
    const last = op.path[op.path.length - 1];
    for (const k of op.path.slice(0, -1)) at = (Array.isArray(at) ? at.find((x) => (x as { id?: string }).id === k.slice(1)) : (at as Record<string, unknown> | undefined)?.[k]) as typeof at;
    if (!at) { kept++; continue; }
    const list = Array.isArray(at) ? at : null, obj = at as Record<string, unknown>;
    const i = list ? list.findIndex((x) => (x as { id?: string }).id === last.slice(1)) : -1;
    const cur = list ? list[i] : obj[last];
    if (op.by !== undefined && typeof cur === 'number') { obj[last] = Math.max(0, cur + op.by); continue; }
    if (fingerprint(cur) !== op.now) { kept++; continue; }
    if (list) { if (op.was === undefined) list.splice(i, 1); else if (i >= 0) list[i] = op.was; else list.push(op.was); }
    else if (op.was === undefined) delete obj[last];
    else obj[last] = op.was;
  }
  return kept;
}

/** The parts of the campaign a scene action may change (logs, effects on screen and the records themselves stay). */
const WATCHED = (k: string) => k === 'tokens' || (k.startsWith('scene') && !['sceneCombatLog', 'sceneFx', 'sceneUndo', 'sceneClocks'].includes(k));
export function stateOps(a: GameState, b: GameState): UndoOp[] {
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(WATCHED).flatMap((k) => diff(x[k], y[k], [k]));
}

export const undoRecords = (s: Pick<GameState, 'sceneUndo'>, sceneId: string): UndoRecord[] => s.sceneUndo?.[sceneId] ?? [];
/** Adds or replaces a record (newest last; open requests are never pushed out by newer actions). */
export function keepRecord(s: GameState, sceneId: string, r: UndoRecord): void {
  const list = [...undoRecords(s, sceneId).filter((x) => x.id !== r.id), r];
  while (list.length > UNDO_KEEP) { const i = list.findIndex((x) => !x.asked); list.splice(i < 0 ? 0 : i, 1); }
  s.sceneUndo = { ...(s.sceneUndo ?? {}), [sceneId]: list };
}
export const dropRecord = (s: GameState, sceneId: string, id: string): void => { s.sceneUndo = { ...(s.sceneUndo ?? {}), [sceneId]: undoRecords(s, sceneId).filter((x) => x.id !== id) }; };
/** What clients see of a record. */
export interface UndoView { id: string; label: string; at: number; asked?: boolean; by?: string }
export const undoView = (r: UndoRecord, names?: (userId: string) => string | undefined): UndoView => ({ id: r.id, label: r.label, at: r.at, ...(r.asked ? { asked: true } : {}), ...(names ? { by: names(r.by) } : {}) });
