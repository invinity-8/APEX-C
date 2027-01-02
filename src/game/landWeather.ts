/**
 * APEX 4.10 – the sky over a map nobody has set a weather for (the trials of the Obelisk, generated maps, the hideouts): it fits
 * the land, and is another one on another day. Atmosphere only – rules (light, sight) keep asking the stored weather, so mist is
 * its own thing here and not the fog that limits sight.
 */
import type { Season, Sky, WeatherFx } from './worldTime.js';

export interface SkyOver { weather: Sky; weatherFx: WeatherFx[]; /** mist on the ground, 0–1 */ mist: number }
/** [weight, sky, rain / snow, mist] */
type Row = [number, Sky, WeatherFx | null, number];
const MILD: Row[] = [[5, 'clear', null, 0], [5, 'fleecy', null, 0.1], [3, 'cloudy', null, 0.25], [3, 'dark', 'rain', 0.35], [2, 'cloudy', null, 0.85]];
const ROWS: Record<string, Row[]> = {
  plains: MILD, town: MILD, forest: [[4, 'fleecy', null, 0.25], [2, 'clear', null, 0.2], [3, 'cloudy', null, 0.8], [4, 'dark', 'rain', 0.5]], jungle: [[3, 'fleecy', null, 0.5], [5, 'dark', 'rain', 0.6], [2, 'cloudy', null, 0.9]], swamp: [[5, 'cloudy', null, 1], [3, 'dark', 'rain', 0.8], [1, 'fleecy', null, 0.7]],
  snow: [[6, 'cloudy', 'snow', 0.4], [3, 'dark', 'snow', 0.6], [2, 'fleecy', null, 0.2], [2, 'clear', null, 0.15]], highland: [[3, 'fleecy', null, 0.3], [3, 'cloudy', 'snow', 0.4], [3, 'dark', 'rain', 0.4], [2, 'cloudy', null, 1]], coast: [[4, 'fleecy', null, 0.15], [3, 'clear', null, 0], [3, 'dark', 'rain', 0.3], [2, 'cloudy', null, 0.8]],
  desert: [[7, 'clear', null, 0], [2, 'fleecy', null, 0]], redrock: [[6, 'clear', null, 0], [3, 'fleecy', null, 0]], volcanic: [[6, 'dark', null, 0.35], [2, 'cloudy', null, 0.3]], ember: [[1, 'dark', null, 0.25]], hell: [[1, 'dark', null, 0.45]], shadow: [[3, 'dark', null, 1], [2, 'dark', 'rain', 0.8]], fey: [[3, 'fleecy', null, 0.5], [1, 'clear', null, 0.4]],
  sky: [[2, 'fleecy', null, 0.3], [1, 'cloudy', null, 0.5]], heaven: [[1, 'fleecy', null, 0.4]], cave: [[3, 'clear', null, 0.35], [2, 'clear', null, 0.7]], underdark: [[1, 'clear', null, 0.6]], fungal: [[1, 'clear', null, 0.7]], sea: [[1, 'clear', null, 0]], clockwork: [[1, 'clear', null, 0.3]],
};
const roll = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
/** `seed`: the scene and the day. At home the rain is the exception. */
export function skyOver(land: string | null | undefined, seed: string, o: { season?: Season; home?: boolean } = {}): SkyOver {
  let rows = ROWS[land ?? 'plains'] ?? MILD; if (o.home) rows = rows.map(([w, s, fx, m]): Row => [fx === 'rain' ? w * 0.4 : w, s, fx, m * 0.6]);
  const all = rows.reduce((n, r) => n + r[0], 0); let x = roll(seed) * all, row = rows[rows.length - 1]; for (const r of rows) { x -= r[0]; if (x < 0) { row = r; break; } }
  const cold = o.season === 'winter' && row[2] === 'rain' && !['jungle', 'shadow', 'swamp'].includes(land ?? '');
  return { weather: row[1], weatherFx: row[2] ? [cold ? 'snow' : row[2]] : [], mist: row[3] };
}
