/**
 * APEX 3.8 – the group hideout: a common place in the middle, six plots around it. Whoever joins brings the corner of the own
 * hideout along; the more people live there, the more land and life there is. Everybody shapes the common ground, only the
 * owner the own plot.
 */
import { emptyMap, parseMap, type MapNode, type SceneMap } from './maps.js';
import { biomeDef, castTile } from './biomes.js';
import { craftOf } from './crafts.js';
import { decodeTiles, encodeTiles, hexAt, hexCentre, hexLine, hexSceneMap, paintHexes, tileDef, type HexSceneData, type TileId } from './hexScene.js';
import { extendMap } from './extend.js';
import { furnish, landOf, layRoad, wildBorder, withPlotGate } from './homeStyle.js';
import { ORIGIN, distance, hexKey, hexesInRange, neighbors, type Axial, type HexKey } from '../game/hex.js';

export const PLOTS = 6, PLOT_R = 4, PLOT_AT = 9;
export const plotCentre = (i: number): Axial => { const d = neighbors(ORIGIN)[i % 6]; return { q: d.q * PLOT_AT, r: d.r * PLOT_AT }; };
/** Whose ground a hex is: a plot's number, or null for the common land. */
export const plotOf = (h: Axial): number | null => { for (let i = 0; i < PLOTS; i++) if (distance(h, plotCentre(i)) <= PLOT_R) return i; return null; };
export const radiusFor = (people: number) => [14, 14, 14, 16, 17, 19, 20][Math.max(0, Math.min(PLOTS, people))];
/** What the middle gains with every new neighbour. */
const LIFE: Array<Array<[number, number, TileId]>> = [[], [[0, 0, 'campfire'], [1, 1, 'bench'], [-2, 1, 'bench'], [0, -3, 'obelisk'], [3, 0, 'well']] as Array<[number, number, TileId]>, [[-3, 0, 'stall'], [-3, 1, 'crates']], [[2, 2, 'table'], [3, 1, 'barrels']], [[-1, 4, 'flowers'], [-3, 4, 'lamppost'], [3, -4, 'lamppost']], [[-1, -2, 'banner'], [1, -4, 'banner']], [[-2, 3, 'statue'], [2, -2, 'brazier'], [-2, 0, 'brazier']]] as never;

const mix = (q: number, r: number, s: number) => { let h = (q * 374761393 + r * 668265263 + s * 1442695040 + 974711) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** The land before anybody moved in: a green with ways, a road to the edge, six plots waiting between trees and rocks. */
export function newGroupHome(biome: string, seed: number): SceneMap {
  const b = biomeDef(biome) ?? biomeDef('meadow')!, R = radiusFor(1), T = new Map<HexKey, TileId>(), put = (h: Axial, t: TileId) => { if (distance(h, ORIGIN) <= R) T.set(hexKey(h), t); };
  for (const h of hexesInRange(ORIGIN, R)) { const n = mix(h.q, h.r, seed), far = distance(h, ORIGIN) / R; put(h, distance(h, ORIGIN) <= 3 ? 'cobbles' : n < far * 0.16 ? castTile(b, 'tree', h, seed) : n < far * 0.24 ? castTile(b, 'bush', h, seed) : n > 0.9 ? castTile(b, 'plant', h, seed) : castTile(b, 'ground', h, seed)); }
  for (let i = 0; i < PLOTS; i++) {
    const c = plotCentre(i); for (const h of hexesInRange(c, PLOT_R)) put(h, castTile(b, 'ground', h, seed)); put(c, 'signpost');
    // the way in: from the green to the gap in the fence
    for (const h of hexLine(ORIGIN, c)) if (distance(h, ORIGIN) > 3 && distance(h, c) > 1) put(h, castTile(b, 'path', h, seed));
  }
  const hex = encodeTiles(R, 'battle', (h) => T.get(hexKey(h)) ?? null), map: SceneMap = { ...hexSceneMap(emptyMap('battle'), hex), craft: craftOf(b.id), ...(b.palette ? { palette: b.palette } : {}) }, at = hexCentre(map, { q: 1, r: 1 });
  let out = map; out.nodes = [{ id: 'entry', x: at.x, y: at.y, label: 'Arrival', description: '', kind: 'spawn', visible: false, width: 50, height: 50, targetScene: null } as MapNode]; out = layRoad(out); for (let i = 0; i < PLOTS; i++) out = wildBorder(out, i, b, seed + i); return enliven(out, 1);
}
/** Puts the things for `people` into the middle where still nothing else stands. */
function enliven(map: SceneMap, people: number): SceneMap {
  let hex = map.hex!; const here = decodeTiles(hex); for (let n = 1; n <= Math.min(PLOTS, people); n++) for (const [q, r, t] of LIFE[n] ?? []) { const k = hexKey({ q, r }), now = here.get(k); if (now && now.cost !== null && !/fence|bench|table|stall/.test(now.id) && tileDef('battle', t)) hex = paintHexes(hex, [k], t); } return { ...map, hex };
}
/** The corner of a hideout: what stands within three steps of where its owner arrives. */
export function cornerOf(home: SceneMap | null): Map<HexKey, TileId> { const out = new Map<HexKey, TileId>(), s = home?.nodes.find((n) => n.kind === 'spawn'); if (!home?.hex || !s) return out; const c = hexAt(home, s), t = decodeTiles(home.hex); for (const h of hexesInRange(c, PLOT_R - 1)) { const x = t.get(hexKey(h)); if (x && !/obelisk|water|deep|lava|cliff|cavewall|pit/.test(x.id) && x.id !== 'wall') out.set(hexKey({ q: h.q - c.q, r: h.r - c.r }), x.id); } return out; }
/** Somebody moves in: the plot becomes theirs, the land grows. */
export function moveIn(map: SceneMap, plot: number, home: SceneMap | null, people: number, own: { preset?: string; cls?: string; biome?: string } = {}): SceneMap {
  const c = plotCentre(plot), corner = cornerOf(home), floor = castTile(biomeDef(own.biome ?? 'meadow') ?? biomeDef('meadow')!, 'ground', c, 1); let hex = paintHexes(map.hex!, [hexKey(c)], floor); let chest = false;
  for (const [k, t] of corner) { const [q, r] = k.split(',').map(Number), at = hexKey({ q: q + c.q, r: r + c.r }); const own = !chest && (t === 'crates' || t === 'chest'); hex = paintHexes(hex, [at], own ? 'chest' : t); if (own) chest = true; }
  // the owner's chest is always there, and the middle stays free to stand on
  if (!chest) hex = paintHexes(hex, [hexKey({ q: c.q + 1, r: c.r + 1 })], 'chest'); if ((decodeTiles(hex).get(hexKey(c))?.cost ?? null) === null) hex = paintHexes(hex, [hexKey(c)], floor);
  let next: SceneMap = { ...map, hex }; const grow = radiusFor(people) - hex.radius; if (grow > 0) next = extendMap(next, grow, plot + 3)?.map ?? next;
  return enliven(dressPlot(layRoad(next), plot, home, own), people);
}
/** APEX 4.4 – the land of the owner round the plot, the gate to their own hideout, a few things of their class. */
export const dressPlot = (map: SceneMap, plot: number, home: SceneMap | null, own: { preset?: string; cls?: string }): SceneMap => { const m = withPlotGate(wildBorder(map, plot, landOf(home, own.preset), 40 + plot), plot); return own.cls ? furnish(m, own.cls, plotCentre(plot), 2, PLOT_R - 1, 4, 60 + plot, `plot${plot}`) : m; };
/** APEX 4.5 – the whole place anew in a land of one's choice: the green, the road, and everybody back on their own plot. */
export function regrow(biome: string, seed: number, homes: Array<{ home: SceneMap | null; preset?: string; cls?: string } | null>): SceneMap {
  let m = newGroupHome(biome, seed), people = 0; homes.forEach((o, i) => { if (o) m = moveIn(m, i, o.home, ++people, { ...o, biome }); }); return m;
}
/** Somebody moves out: the plot waits for the next one. */
export function moveOut(map: SceneMap, plot: number, biome = 'meadow'): SceneMap { const c = plotCentre(plot); let hex = paintHexes(map.hex!, hexesInRange(c, PLOT_R - 1).map(hexKey), castTile(biomeDef(biome) ?? biomeDef('meadow')!, 'ground', c, 1)); hex = paintHexes(hex, [hexKey(c)], 'signpost'); return { ...map, hex, nodes: map.nodes.filter((n) => !n.id.startsWith(`plot${plot}-`)) }; }

/**
 * Several people shape the place at once: only the hexes somebody really changed are taken over (`base`: what they started
 * from), and never on somebody else's plot. Null: the land grew meanwhile.
 */
export function mergeHome(cur: SceneMap, base: SceneMap, next: SceneMap, mine: number | null, taken: ReadonlySet<number>): { map: SceneMap; changed: number; refused: number } | null {
  const a = cur.hex!, b = base.hex, n = next.hex; if (!b || !n || a.radius !== b.radius || n.radius !== b.radius) return null;
  const list = hexesInRange(ORIGIN, a.radius), layers = ['terrain', 'heights', 'fine', 'turns'] as const, none = { terrain: '.', heights: '0', fine: '0', turns: '.' }, get = (h: HexSceneData, l: (typeof layers)[number], i: number) => h[l]?.[i] ?? none[l];
  const out = Object.fromEntries(layers.map((l) => [l, list.map((_, i) => get(a, l, i))])) as Record<(typeof layers)[number], string[]>, floors = Math.max(a.upper?.length ?? 0, n.upper?.length ?? 0), up = Array.from({ length: floors }, (_, f) => list.map((_, i) => a.upper?.[f]?.[i] ?? '.')); let changed = 0, refused = 0;
  list.forEach((h, i) => {
    const diff = layers.some((l) => get(b, l, i) !== get(n, l, i)) || Array.from({ length: floors }).some((_, f) => (b.upper?.[f]?.[i] ?? '.') !== (n.upper?.[f]?.[i] ?? '.')); if (!diff) return;
    const p = plotOf(h); if (p !== null && p !== mine && taken.has(p)) { refused++; return; }
    changed++; for (const l of layers) out[l][i] = get(n, l, i); up.forEach((u, f) => { u[i] = n.upper?.[f]?.[i] ?? '.'; });
  });
  const has = (l: (typeof layers)[number]) => out[l].some((c) => c !== none[l]), { heights: _h, fine: _f, turns: _t, upper: _u, ...rest } = a; void _h; void _f; void _t; void _u;
  const hex: HexSceneData = { ...rest, terrain: out.terrain.join(''), ...(has('heights') ? { heights: out.heights.join('') } : {}), ...(has('fine') ? { fine: out.fine.join('') } : {}), ...(has('turns') ? { turns: out.turns.join('') } : {}), ...(up.some((u) => u.some((c) => c !== '.')) ? { upper: up.map((u) => u.join('')) } : {}) };
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y), known = new Set(base.nodes.map((x) => x.id)), kept = new Map(next.nodes.map((x) => [x.id, x]));
  // lights and labels: what one added or moved, and what the others added meanwhile; the arrival stays
  const nodes = [...cur.nodes.filter((x) => x.kind === 'spawn' || !known.has(x.id) || kept.has(x.id)).map((x) => { const y = kept.get(x.id), was = base.nodes.find((z) => z.id === x.id); return x.kind !== 'spawn' && y && was && !same(y, was) ? y : x; }), ...next.nodes.filter((x) => !known.has(x.id) && x.kind !== 'spawn' && x.kind !== 'enemies')];
  const map: SceneMap = { ...cur, hex, nodes, ...(same(base.palette, next.palette) ? {} : { palette: next.palette }), ...(same(base.craft, next.craft) ? {} : { craft: next.craft }) };
  return parseMap(map) ? { map, changed, refused } : null;
}
