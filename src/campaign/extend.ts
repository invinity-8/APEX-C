/**
 * APEX 3.5 – the battle map grows: when somebody walks off the edge, rings of land are added all around. Every new hex
 * continues what lies at the edge – roads, rivers and walls run on in their direction, woods stay woods – and the ground
 * rises and falls on. What stood on the map keeps its hex (its pixel position moves by `dx`, `dy`, because maps are
 * measured from their upper left corner).
 */
import type { SceneMap } from './maps.js';
import { carryFloors } from './storeys.js';
import { MAX_HEX_RADIUS, encodeTiles, decodeTiles, heightLookup, hexSceneSize, hexAt, levelCode, TILESETS, type TileDef, carryTurns } from './hexScene.js';
import { ORIGIN, distance, hexKey, hexesInRange, neighbors, parseKey, type Axial, type HexKey } from '../game/hex.js';

export const EXTEND_RINGS = 5;
/** Lines that run on: a road stays a road until it bends away. */
const LINE = /road|path|street|cobbles|dirt|river|water|deep|shallow|canal|stream|lava|rail|boardwalk|hedge|fence|^wall|cavewall|cliff/;
/** Built things are not repeated at random: their floor and garden go on instead. */
const BUILT = /house|tower|castle|tent|door|gate|stair|table|bed|chair|chest|crate|barrel|altar|statue|throne|obelisk|campfire|brazier|cart|bridge|pier|boat|well|fountain|stall|roof|window|shelf|desk|cage|portal|^wall|sarcoph/;
const rng = (seed: number) => { let s = seed >>> 0 || 1; return () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; }; };

export function extendMap(map: SceneMap, rings = EXTEND_RINGS, seed = 1): { map: SceneMap; dx: number; dy: number } | null {
  const hex = map.hex;
  if (!hex || hex.radius >= MAX_HEX_RADIUS) return null;
  const R = hex.radius, N = Math.min(MAX_HEX_RADIUS, R + rings), rnd = rng(seed + R * 7919), old = decodeTiles(hex), at = heightLookup(map);
  const tiles = new Map<HexKey, string>([...old].map(([k, t]) => [k, t.id])), high = new Map<HexKey, number>([...old.keys()].map((k) => [k, at(k)]));
  const defs = new Map<string, TileDef>(TILESETS.battle.map((t) => [t.id, t]));
  // what the land is like near a hex: walkable or growing things, no furniture
  const wild = (id: string) => !BUILT.test(id) && !!defs.get(id);
  const all = [...old.values()].filter((t) => wild(t.id) && !LINE.test(t.id)).map((t) => t.id);
  const common = [...new Set(all)].sort((a, b) => all.filter((x) => x === b).length - all.filter((x) => x === a).length)[0] ?? 'grass';
  const near = (h: Axial): string[] => { for (const r of [4, 7]) { const l = hexesInRange(h, r).map((x) => old.get(hexKey(x))?.id).filter((x): x is string => !!x && wild(x) && !LINE.test(x)); if (l.length > 3) return l; } return all.length ? all : [common]; };
  for (let ring = R + 1; ring <= N; ring++) {
    const now = hexesInRange(ORIGIN, ring).filter((h) => distance(h, ORIGIN) === ring), next = new Map<HexKey, string>(), up = new Map<HexKey, number>(), fed = new Set<HexKey>();
    // lines first: every line that ends at the edge gets one hex further out, straight on when it can
    for (const h of hexesInRange(ORIGIN, ring - 1)) {
      if (distance(h, ORIGIN) !== ring - 1) continue;
      const k = hexKey(h), id = tiles.get(k)!; if (!LINE.test(id) || BUILT.test(id)) continue;
      const back = neighbors(h).filter((n) => distance(n, ORIGIN) <= ring - 1 && tiles.get(hexKey(n)) === id), wide = back.length >= 3;
      const from = back.length ? back.reduce((a, n) => ({ q: a.q + n.q / back.length, r: a.r + n.r / back.length }), { q: 0, r: 0 }) : ORIGIN, dir = { q: h.q - from.q, r: h.r - from.r };
      const out = neighbors(h).filter((n) => distance(n, ORIGIN) === ring).sort((a, b) => ((b.q - h.q) * dir.q + (b.r - h.r) * dir.r + (b.q - h.q + b.r - h.r) * (dir.q + dir.r)) - ((a.q - h.q) * dir.q + (a.r - h.r) * dir.r + (a.q - h.q + a.r - h.r) * (dir.q + dir.r)));
      if (!out.length) continue;
      const go = wide ? out : [out[rnd() > 0.82 && out[1] ? 1 : 0]];
      for (const n of go) if (!fed.has(hexKey(n))) { next.set(hexKey(n), id); fed.add(hexKey(n)); }
    }
    for (const h of now) {
      const k = hexKey(h), around = neighbors(h).map(hexKey).filter((n) => high.has(n) && distance(parseKey(n), ORIGIN) < ring);
      if (!next.has(k)) {
        // like its neighbour more often than not, so patches stay patches; else something that lies near by
        const kin = around.map((n) => tiles.get(n)!).filter((id) => wild(id) && !LINE.test(id)), list = near(h);
        next.set(k, kin.length && rnd() < 0.42 ? kin[Math.floor(rnd() * kin.length)] : rnd() < 0.35 ? common : list[Math.floor(rnd() * list.length)]);
      }
      const mean = around.length ? around.reduce((a, n) => a + high.get(n)!, 0) / around.length : 0, wet = /water|river|deep|shallow|canal|lava/.test(next.get(k)!);
      up.set(k, wet || LINE.test(next.get(k)!) ? mean : Math.max(0, Math.min(12, mean + (rnd() - 0.5) * (rnd() > 0.75 ? 1.4 : 0.3) - mean * 0.04)));
    }
    for (const [k, v] of next) tiles.set(k, v);
    for (const [k, v] of up) high.set(k, Math.round(v * 5) / 5);
  }
  const data = encodeTiles(N, 'battle', (h: Axial) => tiles.get(hexKey(h)) as never), feet = hexesInRange(ORIGIN, N).map((h) => Math.max(0, Math.round((high.get(hexKey(h)) ?? 0) * 5)));
  const { heights: _h, fine: _f, turns: _t, upper: _u, ...rest } = hex; void _h; void _f; void _t; void _u;
  const relief = feet.some((f) => f > 0) ? { heights: feet.map((f) => levelCode(Math.floor(f / 5))).join(''), ...(feet.some((f) => f % 5) ? { fine: feet.map((f) => String(f % 5)).join('') } : {}) } : {};
  const size = hexSceneSize(N), dx = Math.max(map.width, size.width) / 2 - map.width / 2, dy = Math.max(map.height, size.height) / 2 - map.height / 2;
  return { map: { ...map, width: map.width + dx * 2, height: map.height + dy * 2, nodes: map.nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })), hex: carryFloors(hex, carryTurns(hex, { ...rest, ...data, ...relief })) }, dx, dy };
}
/** How many rings outside the map a point lies (0: on it). */
export const ringsOut = (map: Pick<SceneMap, 'width' | 'height' | 'hex'>, p: { x: number; y: number }) => (map.hex ? Math.max(0, distance(hexAt(map, p), ORIGIN) - map.hex.radius) : 0);
