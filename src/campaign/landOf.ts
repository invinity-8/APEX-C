/** What kind of land a map shows, read from its tiles (moved here from the 3D sky in 4.10: weather, music and footsteps ask as well). */
import type { HexKey } from '../game/hex.js';
import { decodeTiles, type HexSceneData, type TileDef } from './hexScene.js';
import type { Land } from './biomes.js';

const PLANE_OF = new Map<string, Land>(Object.entries({ hell: 'hellground hellslab styx', sky: 'sky', sea: 'seafloor kelp', ember: 'magmarock firebowl', underdark: 'duskstone crystalfloor', shadow: 'shadesoil', fey: 'dreamgrass', heaven: 'sunmarble', clockwork: 'brasstile' }).flatMap(([b, l]) => l.split(' ').map((t) => [t, b as Land] as [string, Land])));
/** What kind of land surrounds the map, from its tiles. */
export function biomeOf(tiles: Map<HexKey, TileDef>): Land {
  const n = Math.max(1, tiles.size);
  // APEX 3.6 – other planes are told by their ground
  { const c = new Map<Land, number>(); for (const t of tiles.values()) { const l = PLANE_OF.get(t.id); if (l) c.set(l, (c.get(l) ?? 0) + 1); } const top = [...c].sort((a, b) => b[1] - a[1])[0]; if (top && top[1] / n > 0.14) return top[0] === 'sky' && (c.get('heaven') ?? 0) / n > 0.05 ? 'heaven' : top[0]; }
  { const c = { volcanic: 0, redrock: 0, jungle: 0, fungal: 0 }; for (const t of tiles.values()) { if (/^(ash|basalt|lava|obsidianspire|ventrock|burnttree)$/.test(t.id)) c.volcanic++; if (/^(redsand|hoodoo|rockarch)$/.test(t.id)) c.redrock++; if (/^(mossground|jungletree|bigflower|bamboo)$/.test(t.id)) c.jungle++; if (/^(mycelium|giantshroom|glowcaps)$/.test(t.id)) c.fungal++; } const [b, v] = (Object.entries(c) as Array<[Land, number]>).sort((x, y) => y[1] - x[1])[0]; if (v / n > 0.2) return b; }
  let tree = 0, water = 0, swamp = 0, sand = 0, snow = 0, cave = 0, floor = 0, rock = 0;
  for (const t of tiles.values()) {
    const id = t.id;
    if (/tree|forest|pine|birch|undergrowth|bush|hedge|fungi/.test(id)) tree++;
    if (/water|river|deep|shallow|lake/.test(id)) water++;
    if (/swamp|mud|bog|reed/.test(id)) swamp++;
    if (/sand|dune|desert|^salt$/.test(id)) sand++;
    if (/snow|ice/.test(id)) snow++;
    if (/cave|cavewall|stalag|crystalfloor/.test(id)) cave++;
    if (/floor|cobble|plank|marble|carpet|flag|wall|house|roof/.test(id)) floor++;
    if (/rock|boulder|cliff|crag/.test(id)) rock++;
  }
  const f = (x: number) => x / n;
  if (f(cave) > 0.12) return 'cave';
  if (f(snow) > 0.25) return 'snow';
  if (f(sand) > 0.25) return 'desert';
  if (f(swamp) + f(water) * 0.5 > 0.22) return 'swamp';
  if (f(water) > 0.3) return 'coast';
  if (f(floor) > 0.3) return 'town';
  if (f(tree) > 0.2) return 'forest';
  if (f(rock) > 0.15) return 'highland';
  return 'plains';
}

/** Under a roof: a crypt, a hall, a sewer – and a place where people eat and read. */
export type Inside = 'hall' | 'inn' | null;
export interface Lie { land: Land; inside: Inside; /** 0–1 */ water: number; fire: boolean }
const known = new Map<string, Lie>();
/** Land, roof, water and fire of a whole map (remembered: asked with every view). */
export function lieOf(hex: HexSceneData | undefined, land?: Land): Lie | null {
  if (!hex || hex.set !== 'battle') return null; const key = `${land ?? ''}:${hex.terrain}`, was = known.get(key); if (was) return was;
  const tiles = decodeTiles(hex), n = Math.max(1, tiles.size), share = (re: RegExp) => { let c = 0; for (const t of tiles.values()) if (re.test(t.id)) c++; return c / n; };
  const l = land ?? biomeOf(tiles), roof = !land && (l === 'town' || l === 'plains') && share(/wall|^bars$/) > 0.12 && share(/grass|dirt|meadow|flower|tree|bush|undergrowth|pine|birch|path|field|cobbles|sand|snow/) < 0.2;
  const lie: Lie = { land: l, inside: roof ? (share(/table|hearth|counter|bookshelf|shelf|keg|stool|chair|bed$/) > 0.03 && share(/coffin|sarcophagus|bones|cage|bars|slime|canalwater|throne/) < 0.02 ? 'inn' : 'hall') : null, water: share(/water|river|deep|shallow|lilies|reeds|waterfall/), fire: share(/campfire|hearth|bonfire|fireplace|firebowl|brazier|^fire$|forge/) > 0 };
  if (known.size > 80) known.clear(); known.set(key, lie); return lie;
}
