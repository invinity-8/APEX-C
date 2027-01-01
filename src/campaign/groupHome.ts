/**
 * APEX 4.8 – the group hideout: one place of its own that belongs to everybody. No plots, nothing is brought along. Every land
 * and every variant is laid out after the same plan, so one always finds one's way:
 *   the square in the middle with the Obelisk and the chests, room round it for what is still to come,
 *   the market beside the road, the road out of which merchants and guests come,
 *   an arc of portals, one for the hideout of every member (the name stands above it),
 *   the fire with the beds, and a quiet row for the chests of the fallen.
 * What everybody needs cannot be painted over (`FIXED`, `stamp`); the rest may be shaped.
 */
import { emptyMap, parseMap, type MapNode, type SceneMap } from './maps.js';
import { biomeDef, castTile, type BiomeDef } from './biomes.js';
import { craftOf } from './crafts.js';
import { decodeTiles, encodeTiles, hexCentre, hexLine, hexSceneMap, paintHexes, setHeights, type HexSceneData, type TileId } from './hexScene.js';
import { ORIGIN, distance, hexKey, hexesInRange, parseKey, type Axial, type HexKey } from '../game/hex.js';

export const GATE = 'oldgate';
/** The rune table: where one stands to craft. */
export const RUNES = 'runetable';
/** The lands a hideout may lie in: known country, no far planes (nobody should see here what the story still hides). */
export const HOME_LANDS: Array<{ id: string; label: string; icon: string }> = [['meadow', 'Meadow', '🌼'], ['forest', 'Forest', '🌲'], ['ironwood', 'Dark wood', '🪵'], ['autumn', 'Autumn wood', '🍂'], ['highland', 'Highland', '⛰'], ['coast', 'Coast', '🏖'], ['swamp', 'Swamp', '🐸'], ['snow', 'Snow', '❄'], ['desert', 'Desert', '🏜'], ['cave', 'Cave', '🦇']].map(([id, label, icon]) => ({ id, label, icon }));
export const VARIANTS = [{ id: 'open', label: 'Open', icon: '🌤' }, { id: 'water', label: 'By the water', icon: '💧' }, { id: 'grove', label: 'Overgrown', icon: '🌳' }, { id: 'rocks', label: 'Among rocks', icon: '🪨' }] as const;
export type Variant = (typeof VARIANTS)[number]['id'];
export const isVariant = (v: unknown): v is Variant => VARIANTS.some((x) => x.id === v);
export const isHomeLand = (v: unknown): v is string => HOME_LANDS.some((x) => x.id === v);

const mix = (q: number, r: number, s: number) => { let h = (q * 374761393 + r * 668265263 + s * 1442695040 + 974711) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** 0–1 round the middle. */
const turn = (h: Axial) => (Math.atan2(h.r * 0.866, h.q + h.r / 2) / (Math.PI * 2) + 1) % 1;
const ring = (d: number): Axial[] => hexesInRange(ORIGIN, d).filter((h) => distance(h, ORIGIN) === d).sort((a, b) => turn(a) - turn(b));
const spot = (d: number, f: number): Axial => { const l = ring(d); return l[Math.round(f * l.length) % l.length]; };
const near = (h: Axial, n: number) => hexesInRange(h, n);

// ---------------------------------------------------------------- the plan
export const GROUP_R = 13;
/** How many portals the arc holds. */
export const PORTALS = 8;
/** The road runs out to where `turn` is a quarter (towards the viewer). */
const roadEnd = spot(GROUP_R, 0.25);
/** Merchants and guests come in here. */
export const ENTRANCE: Axial = spot(GROUP_R - 1, 0.25);
const ROAD = hexLine(spot(4, 0.25), roadEnd);
/** A pitch for each of up to four merchants, two on either side of the road. */
export const MARKET: Axial[] = [spot(7, 0.17), spot(7, 0.33), spot(8, 0.06), spot(8, 0.44)];
const PORTAL_AT: Axial[] = Array.from({ length: PORTALS }, (_, i) => spot(9, 0.75 + ((i % 2 ? 1 : -1) * Math.ceil(i / 2)) / 27));
/** In front of a portal: where one arrives. */
const before = (gate: Axial): Axial => near(gate, 1).filter((h) => distance(h, ORIGIN) === distance(gate, ORIGIN) - 1).sort((a, b) => Math.abs(turn(a) - turn(gate)) - Math.abs(turn(b) - turn(gate)))[0];
export const portalHex = (i: number): Axial => PORTAL_AT[Math.max(0, i) % PORTALS];
export const portalStep = (i: number): Axial => before(portalHex(i));
export const portalOf = (key: string): number => PORTAL_AT.findIndex((h) => hexKey(h) === key);
export const OBELISK_AT: Axial = ORIGIN;
const CHESTS: Axial[] = [spot(2, 0.5), spot(2, 0)];
export const ARRIVE: Axial = spot(2, 0.25);
/** The fire and the beds round it. */
const FIRE = spot(7, 0.56), BEDS = near(FIRE, 2).filter((h) => distance(h, FIRE) === 2 && distance(h, ORIGIN) >= 7).filter((_, i) => i % 2 === 0).slice(0, 5);
/** The chests of the fallen. */
export const GRAVE_SPOTS: Axial[] = [0.955, 0.985, 0.925, 0.015].flatMap((f) => [spot(8, f), spot(10, f)]).filter((h, i, l) => l.findIndex((x) => hexKey(x) === hexKey(h)) === i && MARKET.every((m) => distance(m, h) > 1) && PORTAL_AT.every((m) => distance(m, h) > 1));
const SITES: Array<[Axial, TileId]> = [[OBELISK_AT, 'obelisk'], ...CHESTS.map((h): [Axial, TileId] => [h, 'chest']), [spot(2, 0.67), RUNES], [FIRE, 'campfire'], ...BEDS.map((h): [Axial, TileId] => [h, 'bedroll'])];
const PAVED = new Set<HexKey>([...ROAD, ...near(ENTRANCE, 1).filter((h) => distance(h, ORIGIN) <= GROUP_R), ...MARKET.flatMap((m) => near(m, 1)), ...PORTAL_AT.map(before), ARRIVE].map(hexKey));
/** What nobody paints over. */
export const FIXED: ReadonlySet<HexKey> = new Set<HexKey>([...PAVED, ...SITES.map(([h]) => hexKey(h)), ...PORTAL_AT.map(hexKey)]);

// ---------------------------------------------------------------- the land
/** Open in the middle, wilder towards the edge; the variant decides what there is most of. */
function nature(b: BiomeDef, v: Variant, R: number, clear: number, seed: number): { tiles: Map<HexKey, TileId>; up: Map<HexKey, number> } {
  const tiles = new Map<HexKey, TileId>(), up = new Map<HexKey, number>(), wet = 0.57 + mix(1, 2, seed) * 0.08, stony = mix(3, 1, seed);
  for (const h of hexesInRange(ORIGIN, R)) {
    const d = distance(h, ORIGIN), n = mix(h.q, h.r, seed), far = Math.max(0, (d - clear) / Math.max(1, R - clear)), k = hexKey(h), a = turn(h), wob = mix(Math.floor(h.q / 2), Math.floor(h.r / 2), seed + 5) * 0.1;
    const rim = d >= R - 1 ? 0.3 : 0, wood = ({ open: 0.1, water: 0.14, grove: 0.42, rocks: 0.12 }[v] * far + rim) * (0.5 + Math.min(1, b.wood) * 0.7), rock = v === 'rocks' ? 0.24 * far : 0.02 * far;
    let t: TileId = d <= clear ? (n > 0.86 ? castTile(b, 'plant', h, seed) : castTile(b, 'ground', h, seed)) : n < wood ? castTile(b, 'tree', h, seed) : n < wood + rock ? castTile(b, 'rock', h, seed) : n < wood + rock + 0.1 * far + 0.02 ? castTile(b, 'bush', h, seed) : n > 0.9 ? castTile(b, 'plant', h, seed) : n > 0.8 ? castTile(b, 'patch', h, seed) : castTile(b, 'ground', h, seed);
    // a lake on one side: shallows, then deep
    if (v === 'water') { const off = Math.abs(((a - wet + 1.5) % 1) - 0.5), shore = clear + 0.4 + (off + wob) * (R * 1.5); if (d > shore + 1.4) t = castTile(b, 'water', h, seed); else if (d > shore) t = castTile(b, 'shallow', h, seed); }
    // ledges that close the place in
    if (v === 'rocks' && d > clear + 2) { const off = Math.abs(((a - stony + 1.5) % 1) - 0.5); if (off < 0.28 + wob) up.set(k, d >= R - 1 ? 2 : 1); }
    tiles.set(k, t);
  }
  return { tiles, up };
}
const label = (id: string, map: SceneMap, h: Axial, text: string): MapNode => { const p = hexCentre(map, h); return { id, x: p.x, y: p.y, label: text, description: '', kind: 'label', visible: true, width: 50, height: 50, targetScene: null } as MapNode; };
const dressed = (b: BiomeDef, hex: HexSceneData, at: Axial, name: string): SceneMap => { const map: SceneMap = { ...hexSceneMap(emptyMap('battle'), hex), craft: craftOf(b.id), ...(b.palette ? { palette: b.palette } : {}) }, p = hexCentre(map, at); map.nodes = [{ id: 'entry', x: p.x, y: p.y, label: name, description: '', kind: 'spawn', visible: false, width: 50, height: 50, targetScene: null } as MapNode]; return map; };
const lifted = (hex: HexSceneData, up: Map<HexKey, number>, flat: (k: HexKey) => boolean) => { let out = hex; for (const n of [1, 2]) { const l = [...up].filter(([k, u]) => u === n && !flat(k)).map(([k]) => k); if (l.length) out = setHeights(out, l, () => n); } return out; };

/** The group hideout in a land. */
export function newGroupHome(biome: string, seed: number, variant: Variant = 'open', portals: string[] = []): SceneMap {
  const b = biomeDef(biome) ?? biomeDef('meadow')!, { tiles: T, up } = nature(b, variant, GROUP_R, 9, seed), put = (h: Axial, t: TileId) => { if (T.has(hexKey(h))) T.set(hexKey(h), t); }, path = (h: Axial) => put(h, castTile(b, 'path', h, seed));
  // room round every place: no tree in the market, no boulder before a portal
  for (const h of [...MARKET, ...PORTAL_AT, FIRE, ...GRAVE_SPOTS].flatMap((m) => near(m, 2))) if (T.has(hexKey(h))) put(h, mix(h.q, h.r, seed + 2) > 0.88 ? castTile(b, 'plant', h, seed) : castTile(b, 'ground', h, seed));
  for (const h of hexesInRange(ORIGIN, 3)) put(h, 'cobbles');
  // the ways: along the portals, to the market, to the fire, to the fallen
  for (const g of PORTAL_AT.map(before)) path(g); for (const [a, c] of [[ORIGIN, before(PORTAL_AT[0])], [ORIGIN, MARKET[2]], [ORIGIN, MARKET[3]], [ORIGIN, before(FIRE)], [ORIGIN, before(GRAVE_SPOTS[0])], [before(PORTAL_AT[0]), before(PORTAL_AT[PORTALS - 2])], [before(PORTAL_AT[0]), before(PORTAL_AT[PORTALS - 1])]] as const) for (const h of hexLine(a, c)) if (distance(h, ORIGIN) > 3) path(h);
  for (const k of PAVED) put(parseKey(k), 'cobbles');
  for (const m of MARKET) { const back = near(m, 2).filter((h) => distance(h, m) === 2 && !PAVED.has(hexKey(h))); for (const [i, t] of (['barrels', 'lamppost'] as TileId[]).entries()) { const h = back.filter((x) => distance(x, ORIGIN) > distance(m, ORIGIN))[i * 2]; if (h) put(h, t); } }
  ROAD.forEach((h, i) => { if (i % 4 === 2) for (const x of near(h, 2).filter((y) => distance(y, h) === 2 && ROAD.every((z) => distance(z, y) >= 2) && !PAVED.has(hexKey(y))).slice(0, 1)) put(x, 'lamppost'); });
  const post = near(ENTRANCE, 2).find((h) => distance(h, ENTRANCE) === 2 && distance(h, ORIGIN) < GROUP_R && !PAVED.has(hexKey(h))); if (post) put(post, 'signpost');
  put(spot(3, 0.38), 'bench'); put(spot(3, 0.62), 'bench'); put(spot(3, 0.12), 'well'); put(spot(3, 0.88), 'brazier'); for (const f of [0.19, 0.31]) put(spot(4, f), 'lamppost');
  let hex = encodeTiles(GROUP_R, 'battle', (h) => T.get(hexKey(h)) ?? null);
  const level = new Set([...FIXED, ...[...MARKET, ...PORTAL_AT, FIRE, ...GRAVE_SPOTS].flatMap((m) => near(m, 2)).map(hexKey)]); hex = lifted(hex, up, (k) => level.has(k));
  return stamp(dressed(b, hex, ARRIVE, 'Arrival'), portals);
}
/** Everything that has to be there is there: the Obelisk, the chests, beds, paving, and a portal with the name of the hero for every member. */
export function stamp(map: SceneMap, portals: string[]): SceneMap {
  if (!map.hex || map.hex.radius < GROUP_R) return map; const now = decodeTiles(map.hex); let hex = map.hex;
  const want: Array<[HexKey, TileId]> = [...[...PAVED].map((k): [HexKey, TileId] => [k, 'cobbles']), ...SITES.map(([h, t]): [HexKey, TileId] => [hexKey(h), t]), ...PORTAL_AT.map((h, i): [HexKey, TileId] => [hexKey(h), i < portals.length ? GATE : 'cobbles'])];
  for (const [k, t] of want) if (now.get(k)?.id !== t) hex = paintHexes(hex, [k], t);
  const names = portals.slice(0, PORTALS).map((n, i) => label(`portal-${i}`, map, portalHex(i), n)), had = map.nodes.filter((n) => n.id.startsWith('portal-')), same = had.length === names.length && names.every((n) => had.some((h) => h.id === n.id && h.label === n.label && h.x === n.x && h.y === n.y));
  return hex === map.hex && same ? map : { ...map, hex, nodes: same ? map.nodes : [...map.nodes.filter((n) => !n.id.startsWith('portal-')), ...names] };
}

/** Somebody's own hideout: a clearing in a land of their choice. */
export function newHome(biome: string, variant: Variant, seed: number, R = 9): SceneMap {
  const b = biomeDef(biome) ?? biomeDef('forest')!, { tiles: T, up } = nature(b, variant, R, 4, seed);
  const hex = lifted(encodeTiles(R, 'battle', (h) => T.get(hexKey(h)) ?? null), up, () => false); return dressed(b, hex, ORIGIN, 'Arrival');
}

/**
 * Several people shape the place at once: only the hexes somebody really changed are taken over (`base`: what they started
 * from), and never what everybody needs (the Obelisk, the chest, market, portals, road). Null: the land grew meanwhile.
 */
export function mergeHome(cur: SceneMap, base: SceneMap, next: SceneMap, fixed: ReadonlySet<HexKey> = new Set()): { map: SceneMap; changed: number; refused: number } | null {
  const a = cur.hex!, b = base.hex, n = next.hex; if (!b || !n || a.radius !== b.radius || n.radius !== b.radius) return null;
  const list = hexesInRange(ORIGIN, a.radius), layers = ['terrain', 'heights', 'fine', 'turns'] as const, none = { terrain: '.', heights: '0', fine: '0', turns: '.' }, get = (h: HexSceneData, l: (typeof layers)[number], i: number) => h[l]?.[i] ?? none[l];
  const out = Object.fromEntries(layers.map((l) => [l, list.map((_, i) => get(a, l, i))])) as Record<(typeof layers)[number], string[]>, floors = Math.max(a.upper?.length ?? 0, n.upper?.length ?? 0), up = Array.from({ length: floors }, (_, f) => list.map((_, i) => a.upper?.[f]?.[i] ?? '.')); let changed = 0, refused = 0;
  list.forEach((h, i) => {
    const diff = layers.some((l) => get(b, l, i) !== get(n, l, i)) || Array.from({ length: floors }).some((_, f) => (b.upper?.[f]?.[i] ?? '.') !== (n.upper?.[f]?.[i] ?? '.')); if (!diff) return;
    // APEX 4.9 – where something has to stand the ground may still be raised with the land round it (there were holes)
    if (fixed.has(hexKey(h))) { const up0 = (['heights', 'fine'] as const).filter((l) => get(b, l, i) !== get(n, l, i)); for (const l of up0) out[l][i] = get(n, l, i); if (up0.length) changed++; if (get(b, 'terrain', i) !== get(n, 'terrain', i) || !up0.length) refused++; return; }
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
