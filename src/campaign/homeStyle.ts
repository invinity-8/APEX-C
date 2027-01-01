/**
 * APEX 4.4 – what stands in a hideout of one's own: the portal to the group hideout (4.8: it opens with the first visit and has
 * its name above it) and what the class of the owner needs. Only bare ground and plants are replaced; what was built stays.
 */
import { BIOMES } from './biomes.js';
import { decodeTiles, hexAt, hexCentre, paintHexes, tileDef, type HexSceneData, type TileId } from './hexScene.js';
import type { MapNode, SceneMap } from './maps.js';
import { ORIGIN, distance, hexKey, hexesInRange, neighbors, parseKey, type Axial, type HexKey } from '../game/hex.js';
import { GATE } from './groupHome.js';

export { GATE };
const mix = (q: number, r: number, s: number) => { let h = (q * 374761393 + r * 668265263 + s * 1442695040 + 974711) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** What grows and lies about by itself. */
const WILD = new Set<string>(BIOMES.flatMap((b) => (['ground', 'patch', 'path', 'tree', 'bush', 'plant', 'loose', 'rock'] as const).flatMap((r) => b.tiles[r])));
const bare = (tiles: ReturnType<typeof decodeTiles>, k: HexKey) => { const t = tiles.get(k); return !!t && WILD.has(t.id); };
export const gateOf = (map: SceneMap): Axial | null => { const g = map.hex && [...decodeTiles(map.hex)].find(([, t]) => t.id === GATE); return g ? parseKey(g[0]) : null; };
/** The portal to the group hideout, some steps from where one arrives. */
export function withHomeGate(map: SceneMap): SceneMap {
  const s = map.nodes.find((n) => n.kind === 'spawn'); if (!map.hex || !s) return map; const tiles = decodeTiles(map.hex), c = hexAt(map, s);
  const at = gateOf(map) ?? [3, 4, 2, 5].flatMap((d) => hexesInRange(c, d).filter((h) => distance(h, c) === d && distance(h, ORIGIN) < map.hex!.radius && bare(tiles, hexKey(h)) && tiles.get(hexKey(h))!.cost !== null))[0]; if (!at) return map;
  const p = hexCentre(map, at), named = map.nodes.some((n) => n.id === 'portal-group' && Math.hypot(n.x - p.x, n.y - p.y) < 2), there = tiles.get(hexKey(at))?.id === GATE; if (named && there) return map;
  const sign = { id: 'portal-group', x: p.x, y: p.y, label: 'Group hideout', description: '', kind: 'label', visible: true, width: 50, height: 50, targetScene: null } as MapNode;
  return { ...map, hex: there ? map.hex : paintHexes(map.hex, [hexKey(at)], GATE), nodes: [...map.nodes.filter((n) => n.id !== 'portal-group'), sign] };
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
