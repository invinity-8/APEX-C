/**
 * APEX 3.0 – tiles that react to their neighbours (inspired by games like Tiny Glade; a small rule set, no full solver).
 * Painting: a path through a wall becomes a door, over water a bridge, through a fence a gap, and climbs a height step
 * by step; a wall drawn across a path leaves a door. Drawing: `linksOf` tells walls, fences, doors and bridges where
 * they continue, so both map views can join them. Pure and deterministic.
 */
import { neighbors, hexKey, parseKey, type HexKey } from '../game/hex.js';
import { decodeTiles, heightLookup, paintHexes, setHeights, tileSetOf, type HexSceneData, type TileId } from './hexScene.js';

const PATH = new Set(['dirt', 'cobbles']);
const FLOOR = new Set(['stone', 'wood', 'marble', 'carpet', 'cavefloor', 'dirt', 'cobbles']);
const WALLS = new Set(['wall', 'palisade', 'cavewall', 'citywall']);
const OPENING: Record<string, TileId> = { wall: 'door', palisade: 'door', cavewall: 'cavefloor', citywall: 'gate', deep: 'bridge', shallow: 'bridge', canalwater: 'bridge', swampwater: 'bridge', pit: 'bridge', lava: 'bridge' };
export const isPath = (id: string | undefined) => !!id && PATH.has(id);

/** What a tile painted here becomes, given what lies there now. */
export function smartTile(now: string | undefined, painted: TileId): TileId {
  if (!now) return painted;
  if (PATH.has(painted)) return now === 'door' || now === 'gate' || now === 'bridge' || now === 'stairs' ? now : OPENING[now] ?? painted;
  if (PATH.has(now) || now === 'door' || now === 'gate') { if (painted === 'citywall') return 'gate'; if (painted === 'wall' || painted === 'palisade') return 'door'; }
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
const FAMILY: Record<string, string> = { fence: 'fence', palisade: 'wall', wall: 'wall', cavewall: 'wall', citywall: 'wall', tower: 'wall', gate: 'wall', door: 'wall', ruinwall: 'wall', pillar: 'wall', hedge: 'hedge', stonewall: 'low', timberhouse: 'wall', townhouse: 'wall' };
export const JOINED = new Set(['fence', 'palisade', 'hedge', 'stonewall', 'door', 'gate', 'bridge', 'pier']);
/** Screen angle of a direction (0 = east, clockwise because y points down). */
export const dirAngle = (d: number) => (-Math.PI / 3) * d;

/**
 * How a joined tile continues: `links` – directions 0–5 with a neighbour of its family; `angle` – the line it lies on:
 * along the wall for doors and gates, along the way for bridges and piers (screen angle, null = nothing to go by).
 */
export function linksOf(look: Look, k: HexKey): { links: number[]; angle: number | null } {
  const me = look(k)?.id ?? '';
  const around = neighbors(parseKey(k)).map((n) => look(hexKey(n)));
  if (me === 'bridge' || me === 'pier') {
    const solid = around.map((t) => (!t ? 0 : PATH.has(t.id) ? 3 : t.id === me ? 2 : t.cost !== null && !/water|shallow|lilies|boat/.test(t.id) ? 1 : 0));
    let best = 0, dir: number | null = null;
    for (let d = 0; d < 3; d++) { const a = solid[d], b = solid[d + 3], s = a + b + (a && b ? 4 : 0); if (s > best) { best = s; dir = d; } }
    return { links: [], angle: dir === null ? null : dirAngle(dir) };
  }
  const family = FAMILY[me];
  const links = around.flatMap((t, d) => (t && family && (FAMILY[t.id] === family || (family !== 'wall' && FAMILY[t.id] === 'wall')) ? [d] : []));
  if (me !== 'door' && me !== 'gate') return { links, angle: null };
  // the wall runs between the two neighbours furthest apart
  let far = 0, pair: [number, number] | null = null;
  for (const a of links) for (const b of links) { const gap = Math.min((b - a + 6) % 6, (a - b + 6) % 6); if (gap > far) { far = gap; pair = [a, b]; } }
  if (pair) { const [a, b] = pair.map(dirAngle); return { links, angle: Math.atan2(Math.sin(a) - Math.sin(b), Math.cos(a) - Math.cos(b)) }; }
  if (links.length) return { links, angle: dirAngle(links[0]) };
  // a door on its own: at right angles to the path that leads to it
  const way = around.findIndex((t) => !!t && (PATH.has(t.id) || FLOOR.has(t.id)));
  return { links, angle: way < 0 ? null : dirAngle(way) + Math.PI / 2 };
}
/** Directions in which a neighbour passes the test. */
export const beside = (look: Look, k: HexKey, test: (id: string) => boolean): number[] => neighbors(parseKey(k)).flatMap((n, d) => { const t = look(hexKey(n)); return t && test(t.id) ? [d] : []; });
export const isWall = (id: string) => WALLS.has(id);
/** Living ground: what creeps over the edge of a path and up a wall. */
export const isGreen = (id: string) => /grass|undergrowth|flowers|^tree$|pine|bush|orchard|birch|hedge|boulder|fence|stonewall|moss/.test(id);
