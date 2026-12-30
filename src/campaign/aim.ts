/**
 * APEX 4.6 – can this be hit from here? One rule for the server (which decides) and for the browser (which asks first, so
 * that a bow or a spell without a line of sight never starts and is taken back a second later).
 */
import { distance, hexKey } from '../game/hex.js';
import { distance3d } from '../game/altitude.js';
import { heightLookup, hexAt } from './hexScene.js';
import { sightRules } from './hexVision.js';
import type { SceneMap } from './maps.js';

export interface Spot { x: number; y: number; /** feet above zero; missing: on the ground */ z?: number }
export const groundFt = (map: SceneMap) => { const h = heightLookup(map); return (p: { x: number; y: number }) => h(hexKey(hexAt(map, p))) * 5; };
/** Feet between two points – 3D when they carry a height `z` (the larger of horizontal and vertical, APEX 1.9). */
export const feetBetween = (map: SceneMap) => { const ground = groundFt(map); return (a: Spot, b: Spot) => distance3d(distance(hexAt(map, a), hexAt(map, b)) * 5, a.z ?? ground(a), b.z ?? ground(b)); };
export const inReach = (map: SceneMap, from: Spot, to: Spot, reachFt: number, rangeFt?: number) => {
  const d = feetBetween(map)(from, to), ground = groundFt(map), near = d <= (rangeFt ?? reachFt);
  // flying creatures look from (and are seen at) their altitude
  const eye = { a: ((from.z ?? ground(from)) - ground(from)) / 5, b: ((to.z ?? ground(to)) - ground(to)) / 5 };
  const seen = sightRules(map).line(hexAt(map, from), hexAt(map, to), eye);
  return { ok: near && seen, distanceFt: d, near, seen };
};

/** What the browser knows of a creature. `alt`: feet above the ground. */
interface Seen { id: string; kind: 'pc' | 'enemy'; tokenId?: string; name: string; x: number; y: number; alt?: number }
/**
 * Why this shot or spell cannot be sent from `me` (null: it can). Only what is certain: further than its longest range, or no
 * line of sight. Melee is left to the server (reach has too many exceptions), and so is everything unknown.
 */
export function aimProblem(map: Omit<SceneMap, 'gmNotes'>, me: Spot & { alt?: number }, targets: Array<{ kind: 'pc'; tokenId: string } | { kind: 'npc'; id: string }>, figures: Seen[], selfId: string, what: string, rangeFt: number): string | null {
  if (!map.hex || rangeFt <= 10) return null;
  const full = map as SceneMap, ground = groundFt(full), at = (p: { x: number; y: number; alt?: number }) => ({ x: p.x, y: p.y, z: ground(p) + (p.alt ?? 0) });
  for (const t of targets) {
    if (t.kind === 'pc' && t.tokenId === selfId) continue;
    const f = figures.find((x) => (t.kind === 'pc' ? x.kind === 'pc' && x.tokenId === t.tokenId : x.kind === 'enemy' && x.id === t.id)); if (!f) continue;
    const r = inReach(full, at(me), at(f), rangeFt);
    if (!r.near) return `${f.name} is ${r.distanceFt} ft away – ${what} reaches ${rangeFt} ft.`;
    if (!r.seen) return `No line of sight to ${f.name}. Step to where you can see it, then use ${what}.`;
  }
  return null;
}
