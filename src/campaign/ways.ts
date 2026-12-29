/**
 * APEX 3.9 – things that run on from hex to hex: rails, bridges, boardwalks, piers. A straight line on a hex map is a zigzag
 * of centres; here every piece is laid onto the smoothed line instead, so it goes straight across the hexes and bends where
 * the way bends. Pieces meet exactly in the middle between two hexes. Gates and arches take their angle from the rock and the
 * walls around them, at any angle. Positions in hex sizes (1 = centre to corner), x to the right, y down.
 */
import { hexKey, neighbors, parseKey, type HexKey } from '../game/hex.js';
import { dirAngle, isPath, type Look } from './smartTiles.js';

const RAIL = new Set(['rails', 'minecart', 'minebeam']), DECK = new Set(['bridge', 'boardwalk', 'pier', 'steppingstones']);
/** Openings that may be turned by hand, although they stand in a wall. */
export const GATES = new Set(['door', 'doubledoor', 'irondoor', 'archway', 'curtainway', 'portcullis', 'doorshut', 'dooropen', 'gate', 'celldoor', 'watergate', 'fencegate', 'hedgearch']);
export const isWay = (id: string) => RAIL.has(id) || DECK.has(id);
export const isRail = (id: string) => RAIL.has(id);
export interface P { x: number; y: number }
const D = Math.sqrt(3), gap = (a: number, b: number) => Math.min((a - b + 6) % 6, (b - a + 6) % 6), vec = (d: number): P => ({ x: Math.cos(dirAngle(d)) * D, y: Math.sin(dirAngle(d)) * D });

const joinsOn = (a: string, b: string) => (RAIL.has(a) && (RAIL.has(b) || b === 'bridge')) || (DECK.has(a) && (DECK.has(b) || (a === 'bridge' && RAIL.has(b))));
/** Is the connection to neighbour `d` drawn? In a triangle of pieces the least straight one goes. */
function kept(look: Look, k: HexKey, d: number): boolean {
  const id = (x: HexKey) => look(x)?.id ?? '', side = (x: HexKey, dir: number) => hexKey(neighbors(parseKey(x))[dir % 6]), b = side(k, d);
  const score = (x: HexKey, dir: number, y: HexKey): [number, string] => [(joinsOn(id(x), id(side(x, dir + 3))) ? 1 : 0) + (joinsOn(id(y), id(side(y, dir))) ? 1 : 0), x < y ? x + y : y + x], less = (p: [number, string], r: [number, string]) => p[0] < r[0] || (p[0] === r[0] && p[1] < r[1]);
  return [1, 5].every((o) => { const c = side(k, d + o); if (!joinsOn(id(k), id(c)) || !joinsOn(id(b), id(c))) return true; const mine = score(k, d, b); return !(less(mine, score(k, (d + o) % 6, c)) && less(mine, score(b, (d + (o === 1 ? 2 : 4)) % 6, c))); });
}
/** The neighbours this piece runs on to (0–5). The first two are the main line, more are branches. */
export function wayLinks(look: Look, k: HexKey): number[] {
  const me = look(k)?.id ?? '', around = neighbors(parseKey(k)).map((n) => look(hexKey(n))), rail = RAIL.has(me);
  const same = around.flatMap((t, d) => (t && (rail ? RAIL.has(t.id) : DECK.has(t.id)) ? [d] : []));
  const also = around.flatMap((t, d) => (t && !same.includes(d) && (rail ? t.id === 'bridge' : RAIL.has(t.id) && me === 'bridge') ? [d] : []));
  // three pieces in a triangle: one of their three connections is left out, the same one for all of them
  let list = [...same, ...also].filter((d) => kept(look, k, d));
  // decks reach the bank: the way that goes on best, away from the piece behind them
  if (!rail && list.length < 2) {
    const worth = around.map((t, d) => (!t || list.includes(d) ? -1 : isPath(t.id) ? 3 : t.cost !== null && !/water|shallow|deep|lilies|boat|river/.test(t.id) ? 1 : -1));
    if (list.length === 1) { const d = [2, 3, 4].map((x) => (list[0] + x) % 6).sort((a, b) => worth[b] + (gap(b, list[0]) === 3 ? 0.5 : 0) - worth[a] - (gap(a, list[0]) === 3 ? 0.5 : 0))[0]; if (worth[d] > 0) list.push(d); }
    else { let best = 0, pair: [number, number] | null = null; for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) { const s = gap(a, b) < 2 ? 0 : (worth[a] > 0 ? worth[a] : 0) + (worth[b] > 0 ? worth[b] : 0) + (worth[a] > 0 && worth[b] > 0 ? 4 : 0) + (gap(a, b) === 3 ? 0.5 : 0); if (s > best && (worth[a] > 0 || worth[b] > 0)) { best = s; pair = [a, b]; } } if (pair) list = pair.filter((d) => worth[d] > 0); }
  }
  if (list.length <= 2) return list;
  // the straightest pair is the line, the others branch off
  let pair: [number, number] = [list[0], list[1]]; for (const a of list) for (const b of list) if (gap(a, b) > gap(pair[0], pair[1])) pair = [a, b];
  return [...pair, ...list.filter((d) => !pair.includes(d))];
}
/** Where the line passes this hex, seen from its centre. */
function offset(look: Look, k: HexKey): P {
  const l = wayLinks(look, k); if (l.length < 2) return { x: 0, y: 0 };
  const [a, b] = [vec(l[0]), vec(l[1])]; return { x: (a.x + b.x) / 4, y: (a.y + b.y) / 4 };
}
export interface Way { /** passes here */ mid: P; /** ends at the border to its neighbours; the first two belong together */ ends: P[]; /** direction of the line (screen angle, 0 = east) */ angle: number }
export function wayOf(look: Look, k: HexKey): Way | null {
  const l = wayLinks(look, k); if (!l.length) return null;
  const mid = offset(look, k), ns = neighbors(parseKey(k)).map(hexKey), way = (d: number) => isWay(look(ns[d])?.id ?? '');
  const ends = l.map((d): P => { const v = vec(d), o = way(d) ? offset(look, ns[d]) : mid; return { x: (mid.x + v.x + o.x) / 2, y: (mid.y + v.y + o.y) / 2 }; });
  if (ends.length === 1) ends.push({ x: mid.x * 2 - ends[0].x, y: mid.y * 2 - ends[0].y });
  if (ends[1].x - ends[0].x < -1e-6 || (Math.abs(ends[1].x - ends[0].x) <= 1e-6 && ends[1].y > ends[0].y)) ends.splice(0, 2, ends[1], ends[0]);
  return { mid, ends, angle: Math.atan2(ends[1].y - ends[0].y, ends[1].x - ends[0].x) };
}
/** Points along the main line (or from the middle into a branch), with the direction at each. */
export function wayPoints(w: Way, branch = 0, n = 8): Array<P & { a: number }> {
  const from = branch ? w.mid : w.ends[0], to = branch ? w.ends[branch + 1] : w.ends[1], k = w.mid;
  // the control point is the smoothed centre: neighbouring pieces share their tangent at the border
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return { x: u * u * from.x + 2 * u * t * k.x + t * t * to.x, y: u * u * from.y + 2 * u * t * k.y + t * t * to.y, a: Math.atan2(2 * u * (k.y - from.y) + 2 * t * (to.y - k.y), 2 * u * (k.x - from.x) + 2 * t * (to.x - k.x)) }; });
}

/**
 * The line of a gate that no wall takes up on both sides: along whatever closes the way around it (rock, trees, houses),
 * nearer things count more. null = nothing around.
 */
export function freeAngle(look: Look, k: HexKey): number | null {
  let xx = 0, yy = 0, xy = 0; const me = parseKey(k);
  const take = (dq: number, dr: number, w: number) => { const t = look(hexKey({ q: me.q + dq, r: me.r + dr })); if (!t || t.cost !== null) return; const x = D * (dq + dr / 2), y = 1.5 * dr, l = x * x + y * y; xx += (w * x * x) / l; yy += (w * y * y) / l; xy += (w * x * y) / l; };
  for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) { const d = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)); if (d === 1 || d === 2) take(q, r, d === 1 ? 1 : 0.45); }
  return Math.hypot(xx - yy, 2 * xy) < 0.25 ? null : 0.5 * Math.atan2(2 * xy, xx - yy);
}
