/**
 * APEX 3.3 – rooms and buildings on a battle map, found from the tiles alone: ground closed in by walls, doors and
 * windows, with an indoor floor. Rooms that share a wall are one building; a building that stands outdoors gets a roof
 * in the 3D view (caves and dungeons do not). Pure and shared (3D view, area filling, light).
 */
import { hexKey, neighbors, parseKey, type HexKey } from '../game/hex.js';
import { standsOn, isWallish } from './smartTiles.js';

export const INDOOR = new Set('wood stone marble carpet darkwood parquet checkered mosaic terracotta brickfloor strawfloor furrug roundrug wovenrug rug'.split(' '));
const DEEP = /^(cavefloor|cavewall|deep|pit|lava|canalwater)$/;
export interface Building { /** ground inside, per room */ rooms: HexKey[][]; /** walls, doors, windows round and between them */ walls: HexKey[]; /** stands in the open: gets a roof */ roof: boolean }
type Tiles = ReadonlyMap<HexKey, { id: string }>;
const around = (k: HexKey) => neighbors(parseKey(k)).map(hexKey);

export function findRooms(tiles: Tiles): HexKey[][] {
  const seen = new Set<HexKey>(), out: HexKey[][] = [];
  for (const [k, t] of tiles) {
    if (seen.has(k) || isWallish(t.id)) continue;
    const g = [k]; seen.add(k); let open = false;
    for (let i = 0; i < g.length; i++) for (const n of around(g[i])) { const tn = tiles.get(n); if (!tn) { open = true; continue; } if (seen.has(n) || isWallish(tn.id)) continue; seen.add(n); g.push(n); }
    if (open || g.length > 160) continue;
    const ground = g.filter((x) => !standsOn(tiles.get(x)!.id) || INDOOR.has(tiles.get(x)!.id)), inside = ground.filter((x) => INDOOR.has(tiles.get(x)!.id)).length;
    if (ground.length ? inside >= ground.length * 0.6 : g.length <= 7) out.push(g);
  }
  return out;
}
export function findBuildings(tiles: Tiles): Building[] {
  const rooms = findRooms(tiles), wallsOf = rooms.map((r) => new Set(r.flatMap((k) => around(k).filter((n) => isWallish(tiles.get(n)?.id ?? '')))));
  // corners of the walls belong to them as well (a hex wall can turn without touching the room)
  const used = new Set<number>(), out: Building[] = [];
  for (let i = 0; i < rooms.length; i++) {
    if (used.has(i)) continue; used.add(i); const mine = [i], walls = new Set(wallsOf[i]);
    for (let a = 0; a < mine.length; a++) for (let j = 0; j < rooms.length; j++) if (!used.has(j) && [...wallsOf[j]].some((w) => walls.has(w))) { used.add(j); mine.push(j); for (const w of wallsOf[j]) walls.add(w); }
    const inside = new Set(mine.flatMap((x) => rooms[x])), outer = new Set([...walls].flatMap(around).filter((n) => !walls.has(n) && !inside.has(n)));
    const free = [...outer].filter((n) => { const t = tiles.get(n); return !!t && !isWallish(t.id) && !INDOOR.has(t.id) && !DEEP.test(t.id); }).length;
    out.push({ rooms: mine.map((x) => rooms[x]), walls: [...walls], roof: outer.size > 0 && free >= outer.size * 0.5 });
  }
  return out;
}
/** The houses of the newest maps, by what stands on them (`of`: a text that says all of it). */
const HOUSES = new Map<string, readonly Building[]>();
export function buildingsOf(of: string, tiles: () => Tiles): readonly Building[] {
  let b = HOUSES.get(of); if (b) HOUSES.delete(of); else b = findBuildings(tiles());
  HOUSES.set(of, b); if (HOUSES.size > 24) HOUSES.delete(HOUSES.keys().next().value!); return b;
}
/**
 * Roofs for a player: a house seen from outside shows its whole roof (its footprint, nothing of what is under it).
 * Houses the player knows completely need no help – their own map has them.
 */
export function roofsSeen(tiles: Tiles, known: (k: HexKey) => boolean, houses: readonly Building[] = findBuildings(tiles)): Array<Array<[number, number, number]>> {
  return houses.filter((b) => b.roof && b.walls.some(known) && [...b.rooms.flat(), ...b.walls].some((k) => !known(k))).map((b) => [...b.rooms.flat().map((k): [number, number, number] => { const h = parseKey(k); return [h.q, h.r, 0]; }), ...b.walls.map((k): [number, number, number] => { const h = parseKey(k); return [h.q, h.r, 1]; })]);
}
