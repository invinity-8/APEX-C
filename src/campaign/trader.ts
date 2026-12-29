/** APEX 4.1 – where guests of the group hideout stand: open common ground near the middle. The travelling merchant takes the first place, others stay free. */
import { decodeTiles, type HexSceneData } from './hexScene.js';
import { ORIGIN, distance, hexKey, hexesInRange, neighbors, type Axial } from '../game/hex.js';
import { plotOf } from './groupHome.js';

const open = (tiles: ReturnType<typeof decodeTiles>, h: Axial) => { const t = tiles.get(hexKey(h)); return !!t && t.cost !== null && t.cost <= 2; };
/** Up to `n` places with room around them, at least five steps apart. */
export function guestSpots(hex: HexSceneData, n = 4): Axial[] {
  const tiles = decodeTiles(hex), out: Axial[] = [];
  const list = hexesInRange(ORIGIN, Math.min(hex.radius - 2, 9)).filter((h) => distance(h, ORIGIN) >= 5 && plotOf(h) === null && open(tiles, h)).map((h) => ({ h, room: neighbors(h).filter((x) => open(tiles, x) && plotOf(x) === null).length, d: distance(h, ORIGIN) })).sort((a, b) => b.room - a.room || a.d - b.d || a.h.q - b.h.q || a.h.r - b.h.r);
  for (const x of list) if (out.length < n && out.every((o) => distance(o, x.h) >= 5)) out.push(x.h); return out;
}
export const traderSpot = (hex: HexSceneData): Axial | null => guestSpots(hex, 1)[0] ?? null;
