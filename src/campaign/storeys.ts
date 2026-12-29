/**
 * APEX 3.7 – houses with more than one floor. A map keeps its upper floors as further layers of tiles over the same
 * hexes (`hex.upper`); a creature's floor follows from its altitude: ten feet up over a hex that has a first floor
 * means standing on it. `cutAt(map, s)` is the map as somebody on floor `s` finds it – every house cut open there, its
 * floor ten feet higher per storey, the street below where it always was. All rules of movement and sight then work on
 * that map unchanged: whoever looks out of an upper window looks down.
 */
import { ORIGIN, hexKey, hexesInRange, type HexKey } from '../game/hex.js';
import { MAX_LEVEL, TILESETS, decodeTiles, type HexSceneData } from './hexScene.js';
import { findBuildings } from './rooms.js';
import type { SceneMap } from './maps.js';

export const STOREY_FT = 10, STOREY_LEVELS = STOREY_FT / 5, MAX_STOREYS = 4;
type HexMap = Pick<SceneMap, 'hex'>;
interface Plan { index: Map<HexKey, number>; ids: Map<string, string>; cuts: Map<number, HexSceneData>; tall?: string }
const plans = new WeakMap<HexSceneData, Plan>();
const plan = (hex: HexSceneData): Plan => { let p = plans.get(hex); if (!p) { p = { index: new Map(hexesInRange(ORIGIN, hex.radius).map((h, i) => [hexKey(h), i])), ids: new Map(TILESETS.battle.map((t) => [t.code, t.id])), cuts: new Map() }; plans.set(hex, p); } return p; };
export const storeysOf = (map: HexMap): number => map.hex?.upper?.length ?? 0;
/** The tile of floor `s` (0 = ground) on a hex; null = this hex has no such floor. */
export function floorTile(map: HexMap, k: HexKey, s: number): string | null { const hex = map.hex; if (!hex) return null; const p = plan(hex), i = p.index.get(k); if (i === undefined) return null; const c = s ? hex.upper?.[s - 1]?.[i] : hex.terrain[i]; return !c || c === '.' ? null : p.ids.get(c) ?? null; }
/** The highest floor of a hex that is not above `s`. */
export function floorUnder(map: HexMap, k: HexKey, s: number): number { for (let t = Math.min(s, storeysOf(map)); t > 0; t--) if (floorTile(map, k, t)) return t; return 0; }
/** On which floor somebody is, `alt` feet above the ground of a hex. */
export const storeyAt = (map: HexMap, k: HexKey, alt: number): number => (storeysOf(map) && alt >= STOREY_FT ? floorUnder(map, k, Math.floor(alt / STOREY_FT)) : 0);
/** Whether something of a higher floor lies over floor `s` of a hex. */
export const ceilingOver = (map: HexMap, k: HexKey, s: number): boolean => floorUnder(map, k, MAX_STOREYS) > s;
/** The keys under which sight and memory know a hex of a floor: `q,r` on the ground, `q,r^1` above. */
export const floorKey = (k: HexKey, s: number): string => (s ? `${k}^${s}` : k);

const levelOf = (c: string) => parseInt(c, 36), code = (n: number) => Math.max(0, Math.min(MAX_LEVEL, n)).toString(36);
/** The map cut open at floor `s`. */
export function cutAt<M extends HexMap>(map: M, s: number): M {
  const hex = map.hex; if (!hex?.upper?.length) return map; const p = plan(hex), at = Math.max(0, Math.min(s, hex.upper.length));
  let cut = p.cuts.get(at);
  if (!cut) {
    const { upper, ...rest } = hex, n = hex.terrain.length, t = hex.terrain.split(''), h = (hex.heights ?? '0'.repeat(n)).split('');
    if (at) for (let i = 0; i < n; i++) for (let f = at; f > 0; f--) if (upper[f - 1][i] !== '.') { t[i] = upper[f - 1][i]; h[i] = code(levelOf(h[i]) + f * STOREY_LEVELS); break; }
    cut = at ? { ...rest, terrain: t.join(''), heights: h.join('') } : rest; p.cuts.set(at, cut);
  }
  return { ...map, hex: cut };
}
/** Stairs and ladders lead from one floor to the next where both have one on the same hex. */
const STEPS = /^(stairs|ladder)$/;
export const stairsBetween = (map: HexMap, k: HexKey, a: number, b: number): boolean => Math.abs(a - b) === 1 && STEPS.test(floorTile(map, k, a) ?? '') && STEPS.test(floorTile(map, k, b) ?? '');
export const stairsAt = (map: HexMap, s: number): HexKey[] => { const hex = map.hex; if (!hex?.upper?.[s]) return []; return [...plan(hex).index.keys()].filter((k) => stairsBetween(map, k, s, s + 1)); };
/** How many floors stand over the ground on each hex (for the outside of a house): '1'–'4', or 'a'–'d' where the top is a platform under the sky. */
export function heightsOfHouses(hex: HexSceneData): string | undefined {
  if (!hex.upper?.length) return undefined; const p = plan(hex); if (p.tall !== undefined) return p.tall;
  const roofed = hex.upper.map((_, f) => new Set(findBuildings(decodeTiles(cutAt({ hex }, f + 1).hex!)).flatMap((b) => [...b.rooms.flat(), ...b.walls])));
  return (p.tall = [...p.index.keys()].map((k, i) => { for (let f = hex.upper!.length; f > 0; f--) if (hex.upper![f - 1][i] !== '.') return roofed[f - 1].has(k) ? String(f) : 'abcd'[f - 1]; return '0'; }).join(''));
}
export const tallOf = (c: string | undefined): { floors: number; open: boolean } => (!c || c === '0' ? { floors: 0, open: false } : /\d/.test(c) ? { floors: Number(c), open: false } : { floors: 'abcd'.indexOf(c) + 1, open: true });
/** Sets tiles on a floor (null takes the floor away there). */
export function paintFloor(hex: HexSceneData, s: number, tiles: ReadonlyMap<HexKey, string | null>): HexSceneData {
  if (s < 1 || s > MAX_STOREYS) return hex; const p = plan(hex), codes = new Map(TILESETS.battle.map((t) => [t.id as string, t.code])), upper = [...(hex.upper ?? [])]; while (upper.length < s) upper.push('.'.repeat(hex.terrain.length));
  const row = upper[s - 1].split(''); for (const [k, id] of tiles) { const i = p.index.get(k); if (i !== undefined) row[i] = id ? codes.get(id) ?? row[i] : '.'; } upper[s - 1] = row.join('');
  return withUpper(hex, upper);
}
const withUpper = (hex: HexSceneData, upper: string[]): HexSceneData => { while (upper.length && /^\.*$/.test(upper[upper.length - 1])) upper.pop(); const { upper: _u, ...rest } = hex; void _u; return upper.length ? { ...rest, upper } : rest; };
/** The upper floors of a map carried over to data of another size. */
export function carryFloors(from: HexSceneData, to: HexSceneData): HexSceneData { if (!from.upper) return to; const p = plan(from), keys = hexesInRange(ORIGIN, to.radius).map(hexKey); return withUpper(to, from.upper.map((row) => keys.map((k) => { const i = p.index.get(k); return i === undefined ? '.' : row[i]; }).join(''))); }
