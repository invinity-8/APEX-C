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
/** APEX 4.9 – what one can sit on. */
export const SEAT = /^(bench|chairs|armchair|sofa|rocker|throne|pew|campseats|log)$/;
export const isSeat = (id: string | undefined): boolean => !!id && SEAT.test(id);
export type SleepWish = 'morning' | 'evening';
export interface Sleeper { scene: string; hex: HexKey; at: number; /** the player has signed out */ out?: boolean; /** wants to sleep until morning or wait for the evening (`true`: from 4.6, morning) */ yes?: boolean | SleepWish; /** sleeps while others are up: rested at this moment (epoch ms) */ nap?: number }
export interface Night { since: number; /** heroes that lie through it */ who: string[]; until: number; /** the evening brings no rest */ kind?: SleepWish }
export interface SleepState { beds: Record<string, Sleeper>; /** whoever has to lie down, too: hero and name */ need?: Array<{ id: string; name: string }>; night?: Night }

export const EVENING = 18, DAWN = 6;
/** APEX 4.7 – however long the sleep is on the clock of the world, at the table it takes this long (about twenty seconds with the way to the server and back). */
export const SLEEP_MS = 17_000;
const nextHour = (hour: number) => (minute: number) => { const day = Math.floor(minute / DAY_MIN) * DAY_MIN; return day + hour * 60 > minute + 0.5 ? day + hour * 60 : day + DAY_MIN + hour * 60; };
/** The dawn, the evening that follows. */
export const dawnAfter = nextHour(DAWN), eveningAfter = nextHour(EVENING);
export const wishOf = (b: Sleeper | undefined): SleepWish | null => (!b?.yes ? null : b.yes === 'evening' ? 'evening' : 'morning');
export const isEvening = (minute: number) => { const h = hourOf(minute); return h >= EVENING || h < DAWN; };
/** The time runs to `until` in SLEEP_MS; from then on it runs as it really does. */
export function passTime(w: WorldTime | undefined, until: number, now = Date.now()): WorldTime { const minute = nowMinute(w ?? { minute: 20 * 60 }, now); return { ...(w ?? { season: 'summer', snow: 0 }), minute, runningSince: now, rate: Math.max(1, (until - minute) / (SLEEP_MS / 60_000)), fastUntil: until }; }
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
/** Everybody who counts lies in bed and somebody has said what for: until when (morning goes before evening). */
export function agreed(s: SleepState, need: string[]): SleepWish | null {
  if (!need.length || !need.every((id) => s.beds[id])) return null; const wishes = need.map((id) => wishOf(s.beds[id]));
  return wishes.includes('morning') ? 'morning' : wishes.includes('evening') ? 'evening' : null;
}
