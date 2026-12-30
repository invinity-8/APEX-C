/**
 * APEX 4.6 – sleeping. Somebody lies down in a bed or a tent of a camp or a hideout (also by signing out there). In the
 * evening everybody who is online can agree to sleep: then the night passes faster, and at dawn a long rest takes effect.
 * Pure rules; the server part is server/sleep.ts.
 */
import { hexCentre, decodeTiles } from '../campaign/hexScene.js';
import type { SceneMap } from '../campaign/maps.js';
import { distance, hexesInRange, hexKey, parseKey, type Axial, type HexKey } from './hex.js';
import { DAY_MIN, hourOf, nowMinute, type WorldTime } from './worldTime.js';

/** Everything one can sleep in. */
export const BED = /^(bed|doublebed|noblebed|bunkbed|cot|bedroll|tent|yurt|pavilion)$/;
export const isBed = (id: string | undefined): boolean => !!id && BED.test(id);
export interface Sleeper { scene: string; hex: HexKey; at: number; /** the player has signed out */ out?: boolean; /** ready to sleep until morning */ yes?: boolean }
export interface Night { since: number; /** heroes that sleep through it */ who: string[]; until: number }
export interface SleepState { beds: Record<string, Sleeper>; /** whoever has to agree right now: hero and name */ need?: Array<{ id: string; name: string }>; night?: Night }

export const EVENING = 18, DAWN = 6;
export const isEvening = (minute: number) => { const h = hourOf(minute); return h >= EVENING || h < DAWN - 1; };
/** How fast the night may pass (the players' ×6 and ×12, and an hour a minute for a table that wants to go on). */
export const NIGHT_RATES = [6, 12, 60] as const;
export const NIGHT_RATE = 12;
/** The dawn that follows. */
export const dawnAfter = (minute: number) => { const day = Math.floor(minute / DAY_MIN) * DAY_MIN; return day + DAWN * 60 > minute + 0.5 ? day + DAWN * 60 : day + DAY_MIN + DAWN * 60; };
/** The night passes `rate` times as fast until `until`; from then on the time runs as it really does. */
export function passNight(w: WorldTime | undefined, rate: number, until: number | undefined, now = Date.now()): WorldTime { const minute = nowMinute(w ?? { minute: 20 * 60 }, now); return { ...(w ?? { season: 'summer', snow: 0 }), minute, runningSince: now, rate, fastUntil: until ?? dawnAfter(minute) }; }
/** Real time from here on. */
export function calm(w: WorldTime, now = Date.now()): WorldTime { const { fastUntil: _f, ...rest } = w; return { ...rest, minute: nowMinute(w, now), runningSince: now, rate: 1 }; }

/**
 * Where to lie down: the bed asked for, else the nearest free one within `near` of `home`, else the spot one stands on. One
 * lies on a bed and in front of what cannot be entered (a tent).
 */
export function bedFor(map: SceneMap, from: Axial, taken: ReadonlySet<string>, asked?: HexKey, home?: { c: Axial; r: number }): HexKey {
  const tiles = decodeTiles(map.hex!), free = (k: HexKey) => !taken.has(k) && tiles.get(k)?.cost != null;
  const lie = (k: HexKey): HexKey | null => (free(k) ? k : hexesInRange(parseKey(k), 1).map(hexKey).filter((x) => x !== k && free(x)).sort((a, b) => distance(parseKey(a), from) - distance(parseKey(b), from))[0] ?? null);
  if (asked && isBed(tiles.get(asked)?.id)) { const k = lie(asked); if (k) return k; }
  const beds = [...tiles].filter(([, t]) => isBed(t.id)).map(([k]) => ({ k, own: !!home && distance(parseKey(k), home.c) <= home.r, d: distance(parseKey(k), from) })).sort((a, b) => Number(b.own) - Number(a.own) || a.d - b.d);
  for (const b of beds) { if (home && !b.own) break; const k = lie(b.k); if (k) return k; }
  return hexKey(from);
}
export const spotOf = (map: SceneMap, k: HexKey) => hexCentre(map, parseKey(k));
/** Everybody who counts has said yes, and it is evening. */
export const allAsleep = (s: SleepState, need: string[], minute: number) => need.length > 0 && isEvening(minute) && need.every((id) => s.beds[id]?.yes || s.beds[id]?.out);
