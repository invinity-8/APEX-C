/**
 * APEX 3.9 – where the opponents look: every hex one of them has in clear view, and the part of it where even a sneaking
 * creature is noticed when its Stealth does not beat the passive Perception (awareness radius of stealth.ts). Drawn red on
 * the map; the same rule tells whether a spot is good for hiding. Uses only what the viewer's client already knows.
 */
import type { SceneMap } from '../campaign/maps.js';
import { hexAt } from '../campaign/hexScene.js';
import { BRIGHT_SIGHT_FT, sightRules, type Lighting } from '../campaign/hexVision.js';
import { distance, hexKey, hexesInRange, type Axial, type HexKey } from './hex.js';
import { awarenessFt, stealthOf, type StealthFigure } from './stealth.js';

export interface Watcher { id: string; name: string; x: number; y: number; alt: number; passive: number; at: Axial; /** ft in which it sees at all */ sightFt: number; /** ft in which it notices somebody sneaking badly */ careFt: number }
const OUT = /unconscious|incapacitated|stunned|paralyzed|petrified|blinded|asleep/;
/** The awake opponents of `side` among the figures the viewer sees. */
export function watchersOf(map: Pick<SceneMap, 'hex' | 'width' | 'height' | 'unitsPerCell'>, figures: StealthFigure[], lighting: Lighting, /** the one who hides carries a light */ lit = false): Watcher[] {
  return figures.filter((f) => f.kind === 'enemy' && f.side !== 'ally' && f.condition !== 'down' && !(f.effects ?? []).some((e) => OUT.test(e.key)) && stealthOf(f) === null).map((f) => {
    const passive = f.perception ?? 10, dark = f.darkvisionFt ?? 0, light: Lighting = lit ? 'bright' : lighting;
    return { id: f.id, name: f.name, x: f.x, y: f.y, alt: f.alt ?? 0, passive, at: hexAt(map as SceneMap, f), sightFt: light === 'bright' ? BRIGHT_SIGHT_FT : light === 'dim' ? Math.max(30, dark) : Math.max(5, dark), careFt: awarenessFt(passive, light, dark) };
  });
}
export interface WatchField { /** hexes in clear view */ seen: Set<HexKey>; /** hexes where a poor Stealth is noticed, with the best passive Perception there */ care: Map<HexKey, number> }
export function watchField(map: Pick<SceneMap, 'hex' | 'width' | 'height' | 'unitsPerCell'>, watchers: Watcher[], known: (k: HexKey) => boolean): WatchField {
  const seen = new Set<HexKey>(), care = new Map<HexKey, number>(), unit = map.unitsPerCell || 5, rules = sightRules(map);
  for (const w of watchers) for (const h of hexesInRange(w.at, Math.ceil(Math.max(w.sightFt, w.careFt) / unit))) {
    const k = hexKey(h), ft = distance(w.at, h) * unit; if (!known(k)) continue;
    const near = ft <= w.careFt && (care.get(k) ?? -1) < w.passive; if (seen.has(k) && !near) continue;
    if (ft > unit && !rules.line(w.at, h, { a: w.alt / 5, b: 0 })) continue;
    if (ft <= w.sightFt) seen.add(k); if (near) care.set(k, w.passive);
  }
  return { seen, care };
}
/** What a spot is worth to somebody who wants to stay unseen. */
export interface HideSpot { /** they have it in clear view: no Hide in a fight */ seenBy: string[]; /** they would notice a Stealth total up to their passive Perception */ careBy: Array<{ name: string; passive: number }>; /** 0 … 1: chance that a fresh Stealth roll beats all of them */ chance: number }
export function hideSpot(map: Pick<SceneMap, 'hex' | 'width' | 'height' | 'unitsPerCell'>, watchers: Watcher[], at: Axial, stealth: number): HideSpot {
  const unit = map.unitsPerCell || 5, rules = sightRules(map), seenBy: string[] = [], careBy: HideSpot['careBy'] = [];
  for (const w of watchers) { const ft = distance(w.at, at) * unit; if (ft > Math.max(w.sightFt, w.careFt) || (ft > unit && !rules.line(w.at, at, { a: w.alt / 5, b: 0 }))) continue; if (ft <= w.sightFt) seenBy.push(w.name); if (ft <= w.careFt) careBy.push({ name: w.name, passive: w.passive }); }
  const best = Math.max(0, ...careBy.map((w) => w.passive));
  return { seenBy, careBy, chance: careBy.length ? Math.max(0, Math.min(1, (20 + stealth - best) / 20)) : 1 };
}
