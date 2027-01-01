/**
 * Game server – writing actions of a campaign run one after the other. Two queues per campaign: `game` for everything that
 * touches the game, `desk` for journals, pictures and reports (they wait for the storage service and must not hold up a fight).
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export type Lane = 'game' | 'desk';
const inside = new AsyncLocalStorage<Set<string>>();

export class Lanes {
  private tails = new Map<string, Promise<unknown>>();
  private waiting = 0;
  /** jobs that are queued or running */
  get busy() { return this.waiting; }
  /** Does the caller already run in this queue (then waiting for it would never end)? */
  within(campaignId: string, lane: Lane = 'game') { return inside.getStore()?.has(`${campaignId}:${lane}`) ?? false; }
  run<T>(campaignId: string, lane: Lane, job: () => Promise<T> | T): Promise<T> {
    const key = `${campaignId}:${lane}`;
    if (this.within(campaignId, lane)) return Promise.resolve().then(job);
    this.waiting++;
    const mine = new Set([...(inside.getStore() ?? []), key]);
    const p = (this.tails.get(key) ?? Promise.resolve()).then(() => inside.run(mine, async () => job()));
    const tail = p.then(() => undefined, () => undefined).then(() => { this.waiting--; if (this.tails.get(key) === tail) this.tails.delete(key); });
    this.tails.set(key, tail);
    return p;
  }
  /** Runs something that does not belong to the current action (a timer would otherwise inherit its place in the queue). */
  outside<T>(f: () => T): T { return inside.exit(f); }
  /** Until nothing is queued any more. */
  async idle() { while (this.tails.size) await Promise.all(this.tails.values()); }
}
