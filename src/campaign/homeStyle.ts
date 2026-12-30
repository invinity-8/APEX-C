/**
 * APEX 4.4 – how the hideouts look: a road from the edge of the land to the middle of the group hideout, borders of trees,
 * rocks and water in the land of whoever lives on a plot (instead of a fence all round), a gate on every plot that leads to
 * the owner's own hideout, and what the class of the owner needs. Only bare ground, plants and old fences are replaced;
 * whatever somebody has built stays.
 */
import { BIOMES, biomeOfMap, biomeDef, castTile, type BiomeDef } from './biomes.js';
import { decodeTiles, hexAt, hexCentre, hexLine, paintHexes, setHeights, tileDef, type HexSceneData, type TileId } from './hexScene.js';
import type { MapNode, SceneMap } from './maps.js';
import { ORIGIN, distance, hexKey, hexesInRange, neighbors, parseKey, type Axial, type HexKey } from '../game/hex.js';
import { PLOT_R, plotCentre, plotOf } from './groupHome.js';

const mix = (q: number, r: number, s: number) => { let h = (q * 374761393 + r * 668265263 + s * 1442695040 + 974711) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** What grows and lies about by itself. */
const WILD = new Set<string>(BIOMES.flatMap((b) => (['ground', 'patch', 'path', 'tree', 'bush', 'plant', 'loose', 'rock'] as const).flatMap((r) => b.tiles[r])));
export const GATE = 'oldgate';

// ---------------------------------------------------------------- the road
/** The direction of the road: out between the first and the second plot. */
const OUT = (() => { const a = neighbors(ORIGIN)[0], b = neighbors(ORIGIN)[1]; return { q: a.q + b.q, r: a.r + b.r }; })();
/** Where guests arrive: on the road, outside the plots (the same place however far the land has grown). */
export const ROAD_GATE: Axial = { q: OUT.q * 6, r: OUT.r * 6 };
export function roadOf(radius: number): Axial[] { const k = Math.floor(radius / 2), end = { q: OUT.q * k, r: OUT.r * k }; return hexLine(ORIGIN, end).filter((h) => distance(h, ORIGIN) > 3 && distance(h, ORIGIN) <= radius); }
export function layRoad(map: SceneMap): SceneMap {
  const R = map.hex!.radius, tiles = decodeTiles(map.hex!), way = roadOf(R), on = new Set(way.map(hexKey)), free = (k: HexKey) => { const t = tiles.get(k); return !!t && (WILD.has(t.id) || t.id === 'fence'); };
  // a wider place at the gate, where carts can turn
  const wide = hexesInRange(ROAD_GATE, 1).filter((h) => distance(h, ORIGIN) <= R), stones = [...way, ...wide].map(hexKey).filter((k) => free(k)); let hex = paintHexes(map.hex!, [...new Set(stones)], 'cobbles');
  // lamps along it, a post with the names at the gate
  const beside = (h: Axial, n: number) => neighbors(h).filter((x) => !on.has(hexKey(x)) && distance(x, ORIGIN) <= R && distance(x, ROAD_GATE) > 1 && free(hexKey(x)))[n]; way.forEach((h, i) => { if (i % 4 === 1) { const x = beside(h, i % 8 === 1 ? 0 : 1); if (x) hex = paintHexes(hex, [hexKey(x)], 'lamppost'); } });
  const post = neighbors(ROAD_GATE).find((x) => !on.has(hexKey(x))); if (post && free(hexKey(post))) hex = paintHexes(hex, [hexKey(post)], 'signpost');
  const at = hexCentre(map, ROAD_GATE); return { ...map, hex, nodes: map.nodes.map((n) => (n.kind === 'spawn' ? { ...n, x: at.x, y: at.y } : n)) };
}

// ---------------------------------------------------------------- borders
/** The land of a hideout as its owner shaped it. */
export const landOf = (home: SceneMap | null, preset?: string): BiomeDef => (home?.hex ? biomeDef(biomeOfMap(home.hex) ?? undefined) : undefined) ?? biomeDef(({ winter: 'snow', shipwreck: 'coast', desert: 'desert', swamp: 'swamp', highlands: 'highland', waterfall: 'highland', cave: 'cave', farmstead: 'farmland', orchard: 'farmland', forest: 'forest' } as Record<string, string>)[preset ?? ''] ?? 'meadow')!;
/** Trees, bushes, rocks and a little water round a plot; towards the middle it stays open, a few old rails are left. */
export function wildBorder(map: SceneMap, plot: number, b: BiomeDef, seed: number): SceneMap {
  const c = plotCentre(plot), R = map.hex!.radius, tiles = decodeTiles(map.hex!), road = new Set(roadOf(R).map(hexKey)), inside = (h: Axial) => distance(h, ORIGIN) <= R; let hex = map.hex!;
  const way = new Set(hexLine(ORIGIN, c).map(hexKey)), ring = hexesInRange(c, PLOT_R).filter((h) => distance(h, c) === PLOT_R && inside(h)), put = (h: Axial, t: TileId) => { if (tileDef('battle', t)) hex = paintHexes(hex, [hexKey(h)], t); }, up: HexKey[] = [];
  // a stretch of the same thing now and then: a grove, a row of rocks, a pool – not one of each
  const wet = !/desert|salt|ash|cave|redrock/.test(b.id), start = Math.floor(mix(plot, 3, seed) * ring.length), sorted = [...ring].sort((x, y) => Math.atan2(x.r - c.r + (x.q - c.q) / 2, (x.q - c.q) * 0.866) - Math.atan2(y.r - c.r + (y.q - c.q) / 2, (y.q - c.q) * 0.866));
  sorted.forEach((h, i) => {
    const k = hexKey(h), now = tiles.get(k); if (!now || road.has(k) || !(WILD.has(now.id) || now.id === 'fence')) return;
    if (way.has(k)) { put(h, castTile(b, 'path', h, seed)); return; }
    const j = (i - start + ring.length) % ring.length, n = mix(h.q, h.r, seed + 7), near = distance(h, ORIGIN) < distance(c, ORIGIN) - 1;
    if (near) { put(h, n < 0.3 ? castTile(b, 'bush', h, seed) : n < 0.55 ? castTile(b, 'plant', h, seed) : castTile(b, 'ground', h, seed)); return; }
    if (wet && j >= 2 && j <= 4) { put(h, castTile(b, 'shallow', h, seed)); return; }
    if (j >= 7 && j <= 10) { put(h, n < 0.65 ? castTile(b, 'rock', h, seed) : castTile(b, 'loose', h, seed)); up.push(k); return; }
    if (now.id === 'fence' && j >= 13 && j <= 14) return; // two old rails stay
    put(h, n < 0.5 ? castTile(b, 'tree', h, seed) : n < 0.78 ? castTile(b, 'bush', h, seed) : n < 0.92 ? castTile(b, 'plant', h, seed) : castTile(b, 'ground', h, seed));
  });
  // the land runs out into its neighbourhood: some of its plants stand one step further
  for (const h of hexesInRange(c, PLOT_R + 1)) if (distance(h, c) === PLOT_R + 1 && inside(h) && plotOf(h) === null && distance(h, ORIGIN) > 5 && !road.has(hexKey(h))) { const t = tiles.get(hexKey(h)), n = mix(h.q, h.r, seed + 19); if (t && WILD.has(t.id) && !b.tiles.path.includes(t.id) && t.id !== 'dirt' && n < 0.55) put(h, n < 0.16 ? castTile(b, 'tree', h, seed) : n < 0.3 ? castTile(b, 'bush', h, seed) : castTile(b, n < 0.42 ? 'plant' : 'patch', h, seed)); }
  // the bare ground of the plot is the ground of that land
  for (const h of hexesInRange(c, PLOT_R - 1)) { const t = tiles.get(hexKey(h)); if (t?.id === 'grass' || t?.id === 'dirt') put(h, way.has(hexKey(h)) && distance(h, c) > 1 ? castTile(b, 'path', h, seed) : mix(h.q, h.r, seed + 3) < 0.2 ? castTile(b, 'patch', h, seed) : castTile(b, 'ground', h, seed)); }
  return { ...map, hex: up.length ? setHeights(hex, up, () => 1) : hex };
}

// ---------------------------------------------------------------- gates
const bare = (tiles: ReturnType<typeof decodeTiles>, k: HexKey) => { const t = tiles.get(k); return !!t && WILD.has(t.id); };
export const gateOn = (map: SceneMap, plot: number): HexKey | null => [...decodeTiles(map.hex!)].find(([k, t]) => t.id === GATE && plotOf(parseKey(k)) === plot)?.[0] ?? null;
/** A gate on the far side of the plot (or wherever there is room). */
export function withPlotGate(map: SceneMap, plot: number): SceneMap {
  if (gateOn(map, plot)) return map; const c = plotCentre(plot), tiles = decodeTiles(map.hex!), spots = hexesInRange(c, PLOT_R - 1).filter((h) => distance(h, c) >= 2 && bare(tiles, hexKey(h))).sort((a, b) => distance(b, ORIGIN) - distance(a, ORIGIN) || a.q - b.q), at = spots[0]; return at ? { ...map, hex: paintHexes(map.hex!, [hexKey(at)], GATE) } : map;
}
/** The other end: a gate in somebody's own hideout, some steps from where they arrive. */
export function withHomeGate(map: SceneMap): SceneMap {
  const s = map.nodes.find((n) => n.kind === 'spawn'); if (!map.hex || !s) return map; const tiles = decodeTiles(map.hex); if ([...tiles.values()].some((t) => t.id === GATE)) return map;
  const c = hexAt(map, s), at = [4, 3, 5].flatMap((d) => hexesInRange(c, d).filter((h) => distance(h, c) === d && distance(h, ORIGIN) < map.hex!.radius && bare(tiles, hexKey(h)) && tiles.get(hexKey(h))!.cost !== null))[0]; return at ? { ...map, hex: paintHexes(map.hex, [hexKey(at)], GATE) } : map;
}

// ---------------------------------------------------------------- what a class needs
export const CLASS_THINGS: Record<string, { things: TileId[]; animals?: Array<{ species: string; label: string; count: number }> }> = {
  fighter: { things: ['weaponrack', 'grindstone', 'dummy', 'armorstand', 'anvil', 'archerytarget'] },
  barbarian: { things: ['totem', 'weaponpile', 'dummy', 'cookpot', 'ribcage', 'bigkeg'] },
  paladin: { things: ['armorstand', 'shrine', 'holybanner', 'weaponrack', 'prayercandles', 'dummy'] },
  ranger: { things: ['archerytarget', 'tanningrack', 'campseats', 'weaponrack', 'supplies', 'hitchingpost'], animals: [{ species: 'dog', label: 'Hound', count: 1 }, { species: 'horse', label: 'Horse', count: 1 }] },
  rogue: { things: ['worktop', 'dummy', 'trunks', 'gemdisplay', 'foldscreen', 'treasurechest'], animals: [{ species: 'housecat', label: 'Cat', count: 1 }] },
  monk: { things: ['rakedsand', 'stonelantern', 'dummy', 'windbells', 'bamboo', 'floorcandles'] },
  bard: { things: ['harp', 'lectern', 'tavernsign', 'sofa', 'bigkeg', 'standmirror'] },
  cleric: { things: ['altar', 'prayercandles', 'holybanner', 'saint', 'font', 'pew'] },
  druid: { things: ['runestone', 'fairyring', 'herbs', 'beehives', 'nest', 'oldtree', 'bigflower', 'fernery'], animals: [{ species: 'deer', label: 'Deer', count: 2 }, { species: 'fox', label: 'Fox', count: 1 }, { species: 'rabbit', label: 'Rabbits', count: 2 }] },
  wizard: { things: ['orrery', 'bookshelf', 'telescope', 'lectern', 'crystalball', 'alchemy'], animals: [{ species: 'owl', label: 'Owl', count: 1 }] },
  sorcerer: { things: ['stormcrystal', 'crystalball', 'ritual', 'runemonolith', 'magicmirror', 'floorcandles'] },
  warlock: { things: ['ritual', 'chainedtome', 'witchshelf', 'soulcage', 'skullpile', 'floorcandles'], animals: [{ species: 'raven', label: 'Raven', count: 1 }] },
  artificer: { things: ['workbench', 'golddial', 'steampiston', 'toolwall', 'forge', 'alchemy'] },
};
/** Puts the things of a class on bare ground round `c`, from `from` to `to` steps away; the ways and the gate stay free. */
export function furnish(map: SceneMap, cls: string, c: Axial, from: number, to: number, most: number, seed: number, id: string): SceneMap {
  const set = CLASS_THINGS[cls]; if (!set || !map.hex) return map; const tiles = decodeTiles(map.hex); let hex: HexSceneData = map.hex; const taken = new Set<HexKey>();
  const spots = hexesInRange(c, to).filter((h) => distance(h, c) >= from && distance(h, ORIGIN) < hex.radius && bare(tiles, hexKey(h)) && tiles.get(hexKey(h))!.cost !== null).sort((a, b) => mix(a.q, a.r, seed) - mix(b.q, b.r, seed));
  const things = set.things.filter((t) => tileDef('battle', t)).slice(0, most); for (const t of things) { const h = spots.find((x) => !taken.has(hexKey(x)) && !neighbors(x).some((n) => taken.has(hexKey(n)))) ?? spots.find((x) => !taken.has(hexKey(x))); if (!h) break; taken.add(hexKey(h)); hex = paintHexes(hex, [hexKey(h)], t); }
  const nodes: MapNode[] = (set.animals ?? []).flatMap((a, i): MapNode[] => { const h = spots.filter((x) => !taken.has(hexKey(x)))[i * 3]; if (!h || map.nodes.some((n) => n.id === `${id}-${a.species}`)) return []; const p = hexCentre(map, h); return [{ id: `${id}-${a.species}`, x: p.x, y: p.y, label: a.label, kind: 'fauna', species: a.species, count: a.count, visible: true, width: 50, height: 50, description: '', targetScene: null }]; });
  return { ...map, hex, nodes: [...map.nodes, ...nodes] };
}
