/**
 * Game server – saving in the background. At most one batch is under way per campaign. An answer that got lost is asked for again
 * with the SAME batch (the database applies it once); a batch that was refused for certain is put together anew.
 */
import { FencedError, RefusedError, type GameStore } from './store.js';
import type { Batch, LiveCampaign } from './campaign.js';
import type { Lanes } from './lanes.js';

/** A change is on its way to the database after this many ms at the latest (the promise is two seconds). */
export const SAVE_AFTER_MS = 1000;
const RETRY_MS = [500, 1000, 2000, 4000, 5000];

export interface SaveStatus { ok: boolean; /** ISO time since when changes are waiting */ since: string | null; failures: number; /** short reason, without any content */ reason: string | null; lastSaved: string | null }

export class Persister {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<boolean> | null = null;
  private stuck: Batch | null = null;
  private stuckSince: number | null = null;
  private failures = 0; private reason: string | null = null; private lastSaved: number | null = null;
  private stopped = false;
  /** numbers for /healthz and the load test */
  readonly stats = { batches: 0, bytes: 0, failed: 0, maxMs: 0, maxAgeMs: 0 };

  constructor(private live: LiveCampaign, private store: GameStore, private lanes: Lanes, private token: () => number, private on: { status(s: SaveStatus): void; fenced(): void }, private after = SAVE_AFTER_MS) {}

  get status(): SaveStatus {
    const since = this.stuckSince ?? this.live.dirtySince;
    return { ok: this.failures === 0, since: since === null ? null : new Date(since).toISOString(), failures: this.failures, reason: this.reason, lastSaved: this.lastSaved === null ? null : new Date(this.lastSaved).toISOString() };
  }
  /** Something changed. `now`: it must not wait (end of a fight, loot, trade, level, world). */
  changed(now: boolean) {
    if (this.stopped || this.failures > 0) return; // while the database is away the retry timer decides
    if (now) return this.plan(0);
    if (!this.timer && !this.running) this.plan(this.after);
  }
  private plannedFor = Infinity;
  private plan(ms: number) {
    const at = Date.now() + ms; if (this.timer && this.plannedFor <= at) return;
    if (this.timer) clearTimeout(this.timer);
    this.plannedFor = at; this.timer = this.lanes.outside(() => setTimeout(() => { this.timer = null; this.plannedFor = Infinity; void this.save(); }, ms));
  }
  /**
   * Saves what is there now. true: everything that existed at the time of the call is in the database.
   * `direct`: the caller is an action itself and holds the queue – the batch is cut where it stands instead of waiting for the queue.
   */
  async save(direct = false): Promise<boolean> {
    while (this.running) { if (direct && this.early) { this.cut(); this.early(); } if (!(await this.running)) return false; }
    if (!this.live.dirty && !this.stuck) return true;
    this.running = this.once(direct).finally(() => { this.running = null; });
    return this.running;
  }
  private early: (() => void) | null = null;
  private cut() { if (this.stuck) return; const since = this.live.dirtySince; this.stuck = this.live.drain(); if (this.stuck) this.stuckSince = since; }
  /** Puts the next batch together between two actions, never in the middle of one. */
  private async nextBatch(direct: boolean): Promise<Batch | null> {
    if (direct) this.cut();
    if (this.stuck) return this.stuck;
    let over = false;
    const turn = this.lanes.run(this.live.id, 'game', () => { if (!over) this.cut(); });
    await Promise.race([turn, new Promise<void>((r) => { this.early = r; })]);
    over = true; this.early = null; return this.stuck;
  }
  private async once(direct: boolean): Promise<boolean> {
    while (!this.stopped) {
      const batch = await this.nextBatch(direct);
      if (!batch) return true;
      const from = Date.now();
      try {
        await this.store.flush(this.live.id, this.token(), batch.id, batch.json);
        batch.done(); this.stuck = null; this.lastSaved = Date.now();
        this.stats.batches++; this.stats.bytes += batch.json.length; this.stats.maxMs = Math.max(this.stats.maxMs, this.lastSaved - from); if (this.stuckSince !== null) this.stats.maxAgeMs = Math.max(this.stats.maxAgeMs, this.lastSaved - this.stuckSince);
        this.stuckSince = null;
        if (this.failures) { this.failures = 0; this.reason = null; this.on.status(this.status); continue; } // what piled up meanwhile goes at once
        if (this.live.dirty) this.plan(Math.max(0, (this.live.dirtySince ?? Date.now()) + this.after - Date.now()));
        return true;
      } catch (e) {
        if (e instanceof FencedError) { this.stopped = true; this.on.fenced(); return false; }
        if (e instanceof RefusedError) { batch.undo(); this.stuck = null; }
        this.failures++; this.stats.failed++; this.reason = e instanceof RefusedError ? 'the database refused the data' : 'the database does not answer';
        console.error(`[apex-server] saving failed (${this.failures}): ${(e as Error).message}`);
        this.on.status(this.status);
        if (this.timer) { clearTimeout(this.timer); this.timer = null; this.plannedFor = Infinity; }
        this.plan(RETRY_MS[Math.min(this.failures, RETRY_MS.length) - 1]);
        return false;
      }
    }
    return false;
  }
  /** For reads that need the newest rows of the database: throws when they cannot be saved. */
  async sync() {
    if ((this.live.dirty || this.stuck) && !(await this.save(this.lanes.within(this.live.id)))) throw new Error('database timeout: changes are not saved yet');
  }
  /** Shutdown: tries until everything is saved or the time is up. */
  async close(deadline: number): Promise<boolean> {
    const over = new Promise<false>((r) => setTimeout(() => r(false), Math.max(0, deadline - Date.now())).unref());
    while (!this.stopped && Date.now() < deadline) {
      if (await Promise.race([this.save(), over]) && !this.live.dirty) break;
      if (this.failures) await Promise.race([new Promise((r) => setTimeout(r, 500)), over]);
    }
    if (this.stopped) return false;
    this.stopped = true; if (this.timer) clearTimeout(this.timer);
    return !this.live.dirty && !this.stuck;
  }
  /** Tests: the process is gone, nothing is saved any more. */
  kill() { this.stopped = true; if (this.timer) clearTimeout(this.timer); }
}
