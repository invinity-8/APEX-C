/**
 * APEX 4.8 – the way a figure is seen to walk is the way it really went. Whoever sends a move notes its way here; the map
 * walks the figure along exactly these hexes, one after the other, never straight through a wall and never all at once.
 */
import type { HexKey } from '../../game/hex';

export interface Way { /** every hex entered, in order; the last one is where it ends */ keys: HexKey[]; /** in a fight every hex counts: a second move follows the first instead of cutting it short */ exact: boolean }
const ways = new Map<string, Way>(), arrivals = new Map<string, number>();
export const noteWay = (tokenId: string, way: Way) => { ways.set(tokenId, way); };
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
export const arrived = (tokenId: string): Promise<void> => new Promise((done) => {
  // two frames first: the step has to reach the map before its end is known
  setTimeout(() => setTimeout(done, Math.min(9000, Math.max(0, (arrivals.get(tokenId) ?? 0) - performance.now()))), 90);
});

/**
 * The hexes still to walk through, in order, from wherever the figure is right now. `running`: the walk it is on and the
 * index of the hex it steps to next. In a fight one way follows the other; walking about freely it turns where it is.
 */
export function planWalk(o: { running: { keys: HexKey[]; next: number } | null; from: HexKey; to: HexKey; way?: Way; cheapest: (a: HexKey, b: HexKey) => HexKey[] }): HexKey[] {
  if (!o.running) return partOf(o.way, o.from, o.to) ?? o.cheapest(o.from, o.to);
  const ahead = o.running.keys.slice(o.running.next), stop = ahead.indexOf(o.to), here = ahead[0] ?? o.from;
  if (stop >= 0) return ahead.slice(0, stop + 1);
  return o.way?.exact ? [...ahead, ...(partOf(o.way, o.from, o.to) ?? o.cheapest(o.from, o.to))] : [here, ...o.cheapest(here, o.to)];
}
