/**
 * APEX 3.9 – hidden goodies: ten kinds of small secrets on a battle map. Whoever walks past makes a Perception check by
 * itself (easy, and easier with every try); what is found can be dug up, broken open or reached into. The GM hides them in
 * the scene editor, or lets the app choose fitting places.
 */
import { decodeTiles, hexAt, hexCentre } from './hexScene.js';
import type { MapNode, SceneMap } from './maps.js';
import { ORIGIN, distance, hexKey, hexesInRange, neighbors, parseKey, type HexKey } from '../game/hex.js';

export interface Goodie { id: string; label: string; icon: string; /** for the GM: what it is */ note: string; /** ground it fits on (tile ids) */ on: RegExp; /** next to something like this (empty: anywhere) */ by?: RegExp; dc: number; /** what the finder notices */ hint: string; /** the button */ deed: string; /** what happens */ done: string; /** 1 modest, 2 good */ worth: 1 | 2; /** the tile it leaves behind */ leaves?: string }
export const GOODIES: Goodie[] = [
  { id: 'buried', label: 'Buried chest', icon: '⛏', note: 'A small chest under fresh earth.', on: /^(grass|dirt|sand|tallgrass|flowers|undergrowth|snow|gravelpath|mud|ash|moss|farmland|leaves)$/, dc: 11, hint: 'the ground here has been dug up not long ago', deed: 'Dig it up', done: 'digs. Under a hand of earth: a small chest', worth: 2 },
  { id: 'hiddenwall', label: 'Hidden niche in the wall', icon: '🧱', note: 'Loose stones; behind them a hollow with a chest.', on: /^(wall|cavewall|citywall|ruinwall|crackedwall|timberwall|logwall)$/, dc: 12, hint: 'a draught comes out of the wall – these stones are loose', deed: 'Break through', done: 'breaks the wall open. Behind it, in the dust: a chest', worth: 2, leaves: 'rubble' },
  { id: 'waterfall', label: 'Hollow behind the water', icon: '💧', note: 'Behind the falling water there is room for an arm – and for more.', on: /./, by: /water|deep|shallow|river|fountain|well|canal/, dc: 12, hint: 'something shines behind the water', deed: 'Reach behind the water', done: 'reaches through the cold water, up to the shoulder, and holds something', worth: 2 },
  { id: 'hollowtree', label: 'Hollow tree', icon: '🌳', note: 'A knothole that somebody uses as a purse.', on: /./, by: /tree|pine|birch|willow|oak|cherry|deadtree|stump|palm/, dc: 10, hint: 'there is a hole in that tree, and the bark around it is worn smooth', deed: 'Reach into the hole', done: 'reaches into the tree. No squirrel. Better', worth: 1 },
  { id: 'floorboard', label: 'Loose floorboard', icon: '🪵', note: 'It creaks differently from the others.', on: /^(wood|darkwood|parquet|planks|strawfloor|boardwalk)$/, dc: 11, hint: 'this board sounds hollow', deed: 'Lift the board', done: 'lifts the board. Between the beams lies a bundle', worth: 1 },
  { id: 'traveller', label: 'Bones of a traveller', icon: '💀', note: 'Somebody got this far. The pack got as far, too.', on: /./, dc: 10, hint: 'bones lie here under leaves and dust, a hand still on the strap of a pack', deed: 'Search the pack', done: 'closes the empty eyes with two fingers and opens the pack', worth: 1 },
  { id: 'nest', label: 'Magpie’s hoard', icon: '🪺', note: 'Everything that glitters, sorted by a bird.', on: /./, by: /tree|pine|rock|boulder|cliff|roof|tower|pillar|ruin/, dc: 12, hint: 'something glitters up there, in a nest', deed: 'Climb up and take it', done: 'climbs up. The magpie has strong opinions about it', worth: 1 },
  { id: 'falsebottom', label: 'Barrel with a false bottom', icon: '🛢', note: 'Outside deeper than inside.', on: /./, by: /barrel|crate|supplies|chest|trunk|shelf|cupboard|wardrobe|counter|cart|wagon/, dc: 12, hint: 'this barrel is deeper outside than inside', deed: 'Open the false bottom', done: 'knocks the bottom out. There is a second one, and something between them', worth: 2 },
  { id: 'statue', label: 'Statue that turns', icon: '🗿', note: 'Scratches on the ground show how far.', on: /^(stone|marble|checkered|mosaic|cobbles|brickfloor|cavefloor|terracotta|carpet)$/, dc: 13, hint: 'scratches run in a half circle round this stone', deed: 'Turn the stone', done: 'leans against it. Stone grinds on stone, and a drawer comes out of the base', worth: 2 },
  { id: 'smuggler', label: 'Smuggler’s rope', icon: '🪢', note: 'Tied under the edge, with a sack at the other end.', on: /./, by: /deep|water|pit|chasm|void|cliff|lava|pier|bridge|abyss|swamp/, dc: 12, hint: 'a rope is tied under the edge here', deed: 'Pull the rope up', done: 'pulls. It is heavy, it is wet, and it was worth hiding', worth: 2 },
];
export const goodie = (id: string | undefined): Goodie | undefined => GOODIES.find((g) => g.id === id);
/** How near one has to pass (ft). */
export const GOODIE_FT = 10;
/** What everybody knows about the secrets of a map: found by whom, emptied or not, how often each hero has walked past. */
export interface GoodieState { found?: string; open?: boolean; tries?: Record<string, number> }
export interface GoodieView { id: string; type: string; x: number; y: number; open?: boolean; /** GM only: nobody has found it yet */ hidden?: boolean }

type MapLike = Pick<SceneMap, 'hex' | 'width' | 'height'>;
/** Does this kind fit on this hex? */
export function fits(map: MapLike, g: Goodie, key: HexKey, tiles = decodeTiles(map.hex!)): boolean {
  const t = tiles.get(key); if (!t) return false; const ns = neighbors(parseKey(key)).map((n) => tiles.get(hexKey(n)));
  if (g.id === 'hiddenwall') return g.on.test(t.id) && ns.some((n) => n?.cost === 1);
  return t.cost !== null && !/door|gate|arch|stairs|fire|lava/.test(t.id) && g.on.test(t.id) && (!g.by || ns.some((n) => !!n && g.by!.test(n.id)));
}
/** Fitting places for `count` different secrets, away from the arrival and from each other. */
export function hideGoodies(map: SceneMap, count: number, seed: number): MapNode[] {
  if (!map.hex) return []; const tiles = decodeTiles(map.hex), rnd = (i: number) => { const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return x - Math.floor(x); }, spawn = map.nodes.find((n) => n.kind === 'spawn'), from = spawn ? hexAt(map, spawn) : ORIGIN;
  // only what somebody on foot can get to
  const open = new Set<HexKey>([hexKey(from)]), way = [hexKey(from)]; for (let i = 0; i < way.length; i++) for (const n of neighbors(parseKey(way[i]))) { const k = hexKey(n), t = tiles.get(k); if (t && !open.has(k) && (t.cost !== null || /door|gate/.test(t.id))) { open.add(k); way.push(k); } }
  const taken = map.nodes.filter((n) => n.kind === 'goodie').map((n) => hexAt(map, n)), out: MapNode[] = [], kinds = [...GOODIES].map((g, i) => ({ g, r: rnd(i + 1) })).sort((a, b) => a.r - b.r).map((x) => x.g), keys = hexesInRange(ORIGIN, map.hex.radius - 1);
  for (let round = 0; out.length < count && round < 2; round++) for (const [n, g] of kinds.entries()) {
    if (out.length >= count) break;
    const spots = keys.filter((h) => { const k = hexKey(h); return distance(h, from) >= 5 && [...taken, ...out.map((o) => hexAt(map, o))].every((t) => distance(t, h) >= 5) && fits(map, g, k, tiles) && (open.has(k) || neighbors(h).some((x) => open.has(hexKey(x)))); }); if (!spots.length) continue;
    out.push(goodieNode(map, g, hexKey(spots[Math.floor(rnd(100 + n + round * 20) * spots.length)]), `goodie-${(seed >>> 0).toString(36)}-${out.length}-${taken.length}`));
  }
  return out;
}
export const goodieNode = (map: SceneMap, g: Goodie, key: HexKey, id: string): MapNode => ({ id, ...hexCentre(map, parseKey(key)), label: g.label, description: g.note, kind: 'goodie', group: g.id, visible: false, width: 50, height: 50, targetScene: null });
