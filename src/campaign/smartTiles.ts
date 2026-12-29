/**
 * APEX 3.0 – tiles that react to their neighbours (inspired by games like Tiny Glade; a small rule set, no full solver).
 * Painting: a path through a wall becomes a door, over water a bridge, through a fence a gap, and climbs a height step
 * by step; a wall drawn across a path leaves a door. Drawing: `linksOf` tells walls, fences, doors and bridges where
 * they continue, so both map views can join them. Pure and deterministic.
 */
import { freeAngle, wayOf } from './ways.js';
import { neighbors, hexKey, hexesInRange, distance, parseKey, type Axial, type HexKey } from '../game/hex.js';
import { decodeTiles, heightLookup, paintHexes, setHeights, tileSetOf, type HexSceneData, type TileId } from './hexScene.js';

import { BACKED33, OPENINGS, STANDS33, WALL_KINDS } from './tiles33.js';

const PATH = new Set(['dirt', 'cobbles', 'gravelpath']);
const FLOOR = new Set(['darkwood', 'parquet', 'checkered', 'mosaic', 'terracotta', 'brickfloor', 'strawfloor', 'stone', 'wood', 'marble', 'carpet', 'cavefloor', 'dirt', 'cobbles']);
const WALLS = new Set(['wall', 'palisade', 'cavewall', 'citywall', 'timberwall', 'logwall', 'crackedwall', 'window', 'stainedglass', 'portcullis']);
/** Walls and everything set into them (doors, windows, bars): the border of a room. */
const WALLISH = new Set([...WALLS, ...WALL_KINDS, ...OPENINGS, 'gate', 'bars', 'celldoor', 'tower', 'ruinwall', 'watergate', 'cottage', 'barn', 'timberhouse', 'townhouse', 'shop']);
export const isWallish = (id: string) => WALLISH.has(id);
const OPENING: Record<string, TileId> = { wall: 'door', timberwall: 'door', logwall: 'door', bars: 'celldoor', railing: 'fencegate', palisade: 'door', cavewall: 'cavefloor', citywall: 'gate', deep: 'bridge', shallow: 'bridge', canalwater: 'bridge', swampwater: 'boardwalk', lilies: 'steppingstones', pit: 'bridge', lava: 'bridge', fence: 'fencegate', stonewall: 'fencegate', hedge: 'hedgearch', vines: 'fencegate' };
/** What a way already here becomes when this is painted over it. */
const ACROSS: Record<string, TileId> = { citywall: 'gate', wall: 'door', timberwall: 'door', logwall: 'door', bars: 'celldoor', palisade: 'door', fence: 'fencegate', stonewall: 'fencegate', vines: 'fencegate', hedge: 'hedgearch', deep: 'bridge', shallow: 'bridge', canalwater: 'bridge', swampwater: 'boardwalk', cavewall: 'minebeam' };
const PASSAGE = new Set(['doubledoor', 'irondoor', 'archway', 'curtainway', 'celldoor', 'door', 'gate', 'bridge', 'stairs', 'fencegate', 'hedgearch', 'boardwalk', 'steppingstones', 'minebeam']);
const WATER = new Set(['deep', 'shallow', 'canalwater', 'swampwater']);
export const isPath = (id: string | undefined) => !!id && PATH.has(id);

/** What a tile painted here becomes, given what lies there now. */
export function smartTile(now: string | undefined, painted: TileId): TileId {
  if (!now) return painted;
  if (PATH.has(painted)) return PASSAGE.has(now) ? now : OPENING[now] ?? painted;
  // rails lead on like a path: over water on a bridge, through rock under a beam
  if (painted === 'rails') return now === 'cavewall' || now === 'wall' ? 'minebeam' : WATER.has(now) || now === 'pit' ? 'bridge' : painted;
  if (PATH.has(now) || now === 'door' || OPENINGS.includes(now) && now !== 'window' && now !== 'stainedglass' && now !== 'crackedwall' || now === 'gate' || now === 'fencegate' || now === 'hedgearch') return ACROSS[painted] ?? painted;
  if (now === 'rails') return ACROSS[painted] ? (painted === 'wall' || painted === 'palisade' || painted === 'cavewall' ? 'minebeam' : ACROSS[painted]) : painted;
  // a stream through a wall: a barred arch; a wall across a stream the same
  if (WATER.has(painted) && (now === 'wall' || now === 'citywall' || now === 'watergate')) return 'watergate';
  if (WATER.has(now) && (painted === 'wall' || painted === 'citywall')) return 'watergate';
  if (WATER.has(painted) && PASSAGE.has(now) && now !== 'stairs') return now === 'boardwalk' || now === 'steppingstones' ? now : 'bridge';
  return painted;
}

/** The brush with neighbour rules (battle maps); region maps are painted plainly. */
export function smartPaint(data: HexSceneData, keys: HexKey[], tile: TileId): HexSceneData {
  if (tileSetOf(data) !== 'battle') return paintHexes(data, keys, tile);
  const tiles = decodeTiles(data);
  const groups = new Map<TileId, HexKey[]>();
  for (const k of keys) { const t = smartTile(tiles.get(k)?.id, tile); groups.set(t, [...(groups.get(t) ?? []), k]); }
  let out = data;
  for (const [t, list] of groups) out = paintHexes(out, list, t);
  // a path climbs: next to an older piece of path it is at most one step (5 ft) higher or lower
  if (PATH.has(tile) && data.heights) {
    for (const k of keys) {
      const h = heightLookup({ hex: out });
      const level = Math.floor(h(k));
      const before = neighbors(parseKey(k)).map(hexKey).filter((n) => !keys.includes(n) && isPath(tiles.get(n)?.id)).map((n) => Math.floor(h(n)));
      if (!before.length) continue;
      const lo = Math.max(...before) - 1, hi = Math.min(...before) + 1;
      const want = lo > hi ? Math.round((lo + hi) / 2) : Math.max(lo, Math.min(hi, level));
      if (want !== level) out = setHeights(out, [k], () => want);
    }
  }
  return out;
}

type Ground = { id: string; cost: number | null } | undefined;
export type Look = (k: HexKey) => Ground;
/** Tiles that join up with others of the same family. */
const FAMILY: Record<string, string> = { fence: 'fence', palisade: 'wall', wall: 'wall', cavewall: 'wall', citywall: 'wall', tower: 'wall', gate: 'wall', door: 'wall', ruinwall: 'wall', pillar: 'wall', hedge: 'hedge', stonewall: 'low', timberhouse: 'wall', townhouse: 'wall', watergate: 'wall', fencegate: 'fence', hedgearch: 'hedge', cottage: 'wall', barn: 'wall', shop: 'wall', timberwall: 'wall', logwall: 'wall', doubledoor: 'wall', irondoor: 'wall', archway: 'wall', curtainway: 'wall', portcullis: 'wall', window: 'wall', stainedglass: 'wall', crackedwall: 'wall', bars: 'wall', celldoor: 'wall', railing: 'low' };
/** Do these two run into each other? Fences, low walls and hedges end at walls and houses; a garden gate fits all three. */
const joins = (me: string, other: string) => { const a = FAMILY[me], b = FAMILY[other]; return !!a && !!b && (a === b || (a !== 'wall' && b === 'wall') || ((me === 'fencegate' || me === 'hedgearch' || other === 'fencegate' || other === 'hedgearch') && a !== 'wall' && b !== 'wall')); };
/** Things that stand in the line of a wall, and things that lie along a way. */
const IN_LINE = new Set([...OPENINGS, 'celldoor', 'door', 'gate', 'fencegate', 'hedgearch', 'watergate']);
const ALONG = new Set(['bridge', 'pier', 'rails', 'minecart', 'boardwalk', 'minebeam', 'steppingstones']);
export const JOINED = new Set(['timberwall', 'logwall', 'bars', 'celldoor', 'railing', ...OPENINGS, 'fence', 'palisade', 'hedge', 'stonewall', 'door', 'gate', 'bridge', 'pier', 'rails', 'minecart', 'minebeam', 'boardwalk']);
/** Screen angle of a direction (0 = east, clockwise because y points down). */
export const dirAngle = (d: number) => (-Math.PI / 3) * d;

/**
 * How a joined tile continues: `links` – directions 0–5 with a neighbour of its family; `angle` – the line it lies on:
 * along the wall for doors and gates, along the way for bridges and piers (screen angle, null = nothing to go by).
 */
export function linksOf(look: Look, k: HexKey): { links: number[]; angle: number | null } {
  const me = look(k)?.id ?? '';
  const around = neighbors(parseKey(k)).map((n) => look(hexKey(n)));
  if (ALONG.has(me)) {
    const w = wayOf(look, k); if (w) return { links: [], angle: w.angle };
    const same = me === 'rails' || me === 'minecart' || me === 'minebeam' ? /^(rails|minecart|minebeam)$/ : null;
    const solid = around.map((t) => (!t ? 0 : same?.test(t.id) ? 4 : PATH.has(t.id) ? 3 : t.id === me ? 2 : t.cost !== null && !/water|shallow|lilies|boat/.test(t.id) ? 1 : 0));
    let best = 0, dir: number | null = null;
    for (let d = 0; d < 3; d++) { const a = solid[d], b = solid[d + 3], s = a + b + (a && b ? 4 : 0); if (s > best) { best = s; dir = d; } }
    return { links: [], angle: dir === null ? null : dirAngle(dir) };
  }
  const links = around.flatMap((t, d) => (t && joins(me, t.id) ? [d] : []));
  if (!IN_LINE.has(me)) return { links, angle: null };
  // the wall runs between the two neighbours furthest apart
  let far = 0, pair: [number, number] | null = null;
  for (const a of links) for (const b of links) { const gap = Math.min((b - a + 6) % 6, (a - b + 6) % 6); if (gap > far) { far = gap; pair = [a, b]; } }
  if (pair) { const [a, b] = pair.map(dirAngle); return { links, angle: Math.atan2(Math.sin(a) - Math.sin(b), Math.cos(a) - Math.cos(b)) }; }
  // APEX 3.9 – a gate between rocks or at the end of a wall: any angle that closes the gap
  const free = freeAngle(look, k); if (free !== null) return { links, angle: free };
  if (links.length) return { links, angle: dirAngle(links[0]) };
  // a door on its own: at right angles to the path that leads to it
  const way = around.findIndex((t) => !!t && (PATH.has(t.id) || FLOOR.has(t.id)));
  return { links, angle: way < 0 ? null : dirAngle(way) + Math.PI / 2 };
}
/** Directions in which a neighbour passes the test. */
export const beside = (look: Look, k: HexKey, test: (id: string) => boolean): number[] => neighbors(parseKey(k)).flatMap((n, d) => { const t = look(hexKey(n)); return t && test(t.id) ? [d] : []; });
/** APEX 3.2 – things that stand on a floor: they take the ground of what is around them (a pillar on marble, a barrel on grass). */
const STANDS = new Set('pillar statue table crates barrels bed altar brazier campfire counter bookshelf chest hearth forge weaponrack throne sarcophagus cage urns stall fountain lamppost bench planter banner well cart woodpile trough scarecrow dummy totem shrine tent bedroll ladder signpost brokenpillar pedestal candelabra desk wardrobe alchemy cauldron winerack harp globe loom bath feasttable stools wartable coffin skullpile treasure chains eggs ritual lever portal laundry coop doghouse oven noticeboard handcart coveredwagon sundial obelisk lionstatue equestrian belltower pavilion yurt cookpot supplies stakes watchpost catapult ballista ram archerytarget weaponpile stocks gallows crystals stalagmite bones web circle mushrooms rug anthill nest fencegate gate hedgearch fence palisade hedge stonewall'.split(' ').concat(STANDS33));
export const standsOn = (id: string) => STANDS.has(id);
const ringAt = (c: Axial, d: number) => hexesInRange(c, d).filter((h) => distance(c, h) === d);
/** Furniture that belongs with its back to a wall. */
const BACKED = new Set('bookshelf wardrobe winerack alchemy desk bed hearth weaponrack throne chest loom counter altar forge banner coop laundry noticeboard oven harp portal'.split(' ').concat(BACKED33));
/** APEX 3.7 – things one sits on, and what people sit down in front of. */
const SEATS = new Set(['chairs', 'armchair', 'sofa', 'rocker', 'stools', 'bench', 'campseats']), FOCUS = /^(altar|pulpit|throne|bloodaltar|organ|campfire|hearth|firebowl|fountain|stage|ritual|circle|cookpot|gallows|feasttable|harp|stonelantern|pavilion)$/;
const alongRow = (a: number, x: number, y: number) => { const f = Math.atan2(-Math.sin(a), Math.cos(a)); return Math.sin(f) * x + Math.cos(f) * y >= 0 ? f : f + Math.PI; };
/**
 * Which way a thing faces (rotation about the vertical, 0 = towards the viewer): away from the wall behind it, in a row
 * with its neighbours of the same kind, else on one of the six directions. null = as it comes.
 */
export function facing(id: string, look: Look, k: HexKey, roll: number): number | null {
  if (!STANDS.has(id)) return null;
  const dirs = (test: (n: string) => boolean) => beside(look, k, test).map(dirAngle);
  const away = (l: number[]) => { const x = l.reduce((s, a) => s + Math.cos(a), 0), y = l.reduce((s, a) => s + Math.sin(a), 0); return Math.hypot(x, y) < 0.3 ? null : Math.atan2(-x, -y); };
  if (BACKED.has(id)) { const w = away(dirs((n) => isWallish(n) && !/door|archway|curtainway|^gate/.test(n))); if (w !== null) return w; }
  const row = dirs((n) => n === id);
  // APEX 3.7 – whoever sits looks at something: a table beside it, else the fire, the stage or the altar of the place
  if (SEATS.has(id)) {
    const me = parseKey(k), seen = (h: Axial) => look(hexKey(h))?.id ?? '';
    for (let d = 1; d <= 9; d++) { const near = ringAt(me, d).filter((h) => (d === 1 ? /table|desk|counter|worktop|campfire|hearth/ : FOCUS).test(seen(h))); if (!near.length) continue; const x = near.reduce((s, h) => s + h.q - me.q + (h.r - me.r) / 2, 0), y = near.reduce((s, h) => s + (h.r - me.r) * 0.866, 0); if (Math.hypot(x, y) > 0.2) return id === 'bench' && row.length ? alongRow(row[0], x, y) : Math.atan2(x, y); }
  }
  // APEX 3.3 – pews look at the altar (or whoever preaches), chairs at the table next to them
  if (id === 'pew' || id === 'chairs') {
    const me = parseKey(k), goal = id === 'chairs' ? /table|desk|counter/ : /^(altar|pulpit|throne|bloodaltar|organ)$/; let to: { x: number; y: number } | null = null;
    for (let d = 1; d <= (id === 'pew' ? 16 : 1) && !to; d++) for (const h of ringAt(me, d)) if (goal.test(look(hexKey(h))?.id ?? '')) { to = { x: h.q - me.q + (h.r - me.r) / 2, y: (h.r - me.r) * 0.866 }; break; }
    if (to) { if (id === 'chairs') return Math.atan2(to.x, to.y); const a = row.length ? row[0] : Math.round(Math.atan2(to.y, to.x) / (Math.PI / 3) + 1.5) * (Math.PI / 3), f = Math.atan2(-Math.sin(a), Math.cos(a)); return Math.sin(f) * to.x + Math.cos(f) * to.y >= 0 ? f : f + Math.PI; }
  }
  // beds, chests and cupboards without a wall beside them stand square to the nearest one, in the open to the path
  if (!row.length) for (let d = 2; d <= 4; d++) {
    const me = parseKey(k), w = ringAt(me, d).filter((h) => { const t = look(hexKey(h))?.id ?? ''; return BACKED.has(id) || SEATS.has(id) ? isWallish(t) && !/door|archway|^gate/.test(t) : PATH.has(t); }); if (!w.length) continue;
    const x = w.reduce((s, h) => s + h.q - me.q + (h.r - me.r) / 2, 0), y = w.reduce((s, h) => s + (h.r - me.r) * 0.866, 0); if (Math.hypot(x, y) < 0.3) continue; const s = BACKED.has(id) || SEATS.has(id) ? -1 : 1; return Math.round(Math.atan2(x * s, y * s) / (Math.PI / 6)) * (Math.PI / 6);
  }
  if (row.length) return Math.atan2(-Math.sin(row[0]), Math.cos(row[0])) + (roll > 0.5 && row.length < 2 ? Math.PI : 0);
  return Math.floor(roll * 6) * (Math.PI / 3) + Math.PI / 6;
}
export const isWall = (id: string) => WALLS.has(id);
/** Living ground: what creeps over the edge of a path and up a wall. */
export const isGreen = (id: string) => /grass|undergrowth|flowers|^tree$|youngtree|giantoak|pine|bush|orchard|birch|hedge|boulder|fence|stonewall|moss/.test(id);
