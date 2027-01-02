/**
 * APEX 4.8 – the way a figure is seen to walk is the way it really went. Whoever sends a move notes its way here; the map
 * walks the figure along exactly these hexes, one after the other, never straight through a wall and never all at once.
 */
import type { HexKey } from '../../game/hex';

export interface Way { /** every hex entered, in order; the last one is where it ends */ keys: HexKey[]; /** in a fight every hex counts: a second move follows the first instead of cutting it short */ exact: boolean }
const ways = new Map<string, Way>(), arrivals = new Map<string, number>(), orders = new Map<string, number>();
export const noteWay = (tokenId: string, way: Way) => { ways.set(tokenId, way); orders.set(tokenId, (orders.get(tokenId) ?? 0) + 1); };
export const wayFor = (tokenId: string) => ways.get(tokenId);

/** Ms per hex: a walk, a little quicker the further it is (never a leap across the map). */
export const pace = (hexes: number) => Math.round(Math.max(135, 260 - Math.max(0, hexes - 6) * 9));

/**
 * The hexes between where the figure was going (`from`) and where it stands now (`to`), out of the noted way. Null: the
 * noted way has nothing to do with this step.
 */
export function partOf(way: Way | undefined, from: HexKey, to: HexKey): HexKey[] | null {
  if (!way) return null; const end = way.keys.lastIndexOf(to); if (end < 0) return null;
  const start = way.keys.lastIndexOf(from, end); return way.keys.slice(start + 1, end + 1);
}

/** When the walk on the map is over, for whatever waits until one has really arrived. */
export const noteArrival = (tokenId: string, at: number) => { arrivals.set(tokenId, at); };
/** APEX 4.11 – resolves when the figure stands there: true – or false when it has been sent somewhere else meanwhile. */
export const arrived = (tokenId: string): Promise<boolean> => new Promise((done) => {
  const order = orders.get(tokenId) ?? 0, until = performance.now() + 60_000;
  // two frames first: the step has to reach the map before its end is known; then the end is asked again, a way can grow
  const look = () => { if ((orders.get(tokenId) ?? 0) !== order) return done(false); const left = (arrivals.get(tokenId) ?? 0) - performance.now(); if (left <= 0 || performance.now() > until) return done(true); setTimeout(look, Math.min(250, Math.max(16, left))); };
  setTimeout(look, 90);
});

/**
 * The hexes still to walk through, in order, from wherever the figure is right now. `running`: the walk it is on and the
 * index of the hex it steps to next. APEX 4.11: a new way follows the one that is being walked, in a fight and outside; only
 * where the new goal lies on the rest of the way it simply stops there.
 */
export function planWalk(o: { running: { keys: HexKey[]; next: number } | null; from: HexKey; to: HexKey; way?: Way; cheapest: (a: HexKey, b: HexKey) => HexKey[] }): HexKey[] {
  const on = () => partOf(o.way, o.from, o.to) ?? o.cheapest(o.from, o.to); if (!o.running) return on();
  const ahead = o.running.keys.slice(o.running.next), stop = ahead.indexOf(o.to);
  return stop >= 0 ? ahead.slice(0, stop + 1) : [...ahead, ...on()];
}
