/**
 * Cover (5e, APEX 3.1): half cover +2, three-quarters cover +5 to AC and Dexterity saves. Read from the map:
 *  - walls, trees … (tiles that block sight) hide part of the target's hex → half or three-quarters;
 *  - solid things one can shoot past (boulder, crates, low wall, statue …) or another creature on the line → half.
 * An obstacle right in front of the attacker does not help the target: one leans over or around it.
 */
import { distance, fromPixel, hexCorners, hexKey, toPixel, type Axial } from '../game/hex.js';
import { hexAt, hexLine, tileLookup } from './hexScene.js';
import type { SceneMap } from './maps.js';

export interface Cover { ac: 0 | 2 | 5; why: string }
export const NO_COVER: Cover = { ac: 0, why: '' };
const LOW = new Set(['table', 'stonewall', 'bench']);
const FLAT = /waves|water|pit|lava|fire|carpet|web|trap|circle/;

type P = { x: number; y: number; z?: number };
/** `others`: standing creatures except the two. Points are map pixels; `z` in feet only matters for flyers. */
export function coverBetween(map: Pick<SceneMap, 'hex' | 'width' | 'height'>, from: P, to: P, others: Array<P & { name?: string }> = []): Cover {
  if (!map.hex) return NO_COVER;
  const a = hexAt(map, from), b = hexAt(map, to), far = distance(a, b);
  if (far < 2) return NO_COVER;
  // from high above, neither walls nor bystanders are in the way
  if (Math.abs((from.z ?? 0) - (to.z ?? 0)) >= far * 5) return NO_COVER;
  const tiles = tileLookup(map);
  // walls and trunks: how many corners of the target's hex are hidden from the attacker's centre
  const R = 1;
  const pa = toPixel(a, R), pb = toPixel(b, R);
  const hides = (h: Axial) => !!tiles(hexKey(h))?.blocksSight;
  const corners = hexCorners(pb.x, pb.y, R * 0.8).split(' ').map((s) => { const [x, y] = s.split(',').map(Number); return { x, y }; });
  let hidden = 0;
  for (const c of corners) {
    const n = Math.ceil(Math.hypot(c.x - pa.x, c.y - pa.y) / 0.2);
    for (let i = 1; i < n; i++) {
      const h = fromPixel(pa.x + ((c.x - pa.x) * i) / n, pa.y + ((c.y - pa.y) * i) / n, R);
      if ((h.q === a.q && h.r === a.r) || (h.q === b.q && h.r === b.r)) continue;
      if (hides(h)) { hidden++; break; }
    }
  }
  if (hidden >= 5) return { ac: 5, why: 'three-quarters cover' };
  if (hidden >= 3) return { ac: 2, why: 'half cover' };
  const line = [...hexLine(a, b, 1e-6), ...hexLine(a, b, -1e-6)].filter((h) => !(h.q === a.q && h.r === a.r) && !(h.q === b.q && h.r === b.r));
  for (const h of line) {
    const t = tiles(hexKey(h));
    if (!t || t.blocksSight || distance(h, b) > distance(h, a)) continue;
    if ((t.cost === null && !FLAT.test(t.style ?? '') && t.group !== 'Water' && t.id !== 'deep') || LOW.has(t.id)) return { ac: 2, why: `half cover: ${t.label.toLowerCase()}` };
  }
  const between = others.find((o) => line.some((h) => { const k = hexAt(map, o); return k.q === h.q && k.r === h.r; }) && Math.abs((o.z ?? from.z ?? 0) - (from.z ?? 0)) <= 10);
  return between ? { ac: 2, why: `half cover: ${between.name ?? 'a creature'} in the way` } : NO_COVER;
}
