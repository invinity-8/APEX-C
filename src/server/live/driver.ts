/**
 * Game server – the clock. It moves the enemies and the trials of the Obelisk; before, a browser had to ask for every step.
 * Every step is the same request as before (`aiStep`, `tick`) through the same queue, in the same rhythm. Nothing happens while
 * nobody is there: enemies only act while somebody of the campaign is connected, a trial only while one of its heroes is.
 */
import { activeActors, reactionsOf } from '../../game/sceneActions.js';
import { partyOf, runOf, type ObeliskRun } from '../../game/obelisk.js';
import type { GameState } from '../../game/types.js';
import type { GameServer } from './gameServer.js';

export interface DriverOut { present(campaignId: string): Set<string>; toUser(campaignId: string, userId: string, m: unknown): void; toGm(campaignId: string, m: unknown): void }
const EVERY_MS = 150;
/** The rhythm the browsers had (CampaignMapDirector, ObeliskRunner), including the pause before the request. */
const STEP = { act: 1100, wait: 2150, error: 2500 } as const;
const TRIAL = { first: 1100, ready: 1100, act: 850, wait: 2000, idle: 2600, won: 5200, error: 4200 } as const;

/**
 * A fight that nobody would ever move on: an enemy fell while its reaction was still open, or a newcomer stepped into the middle of
 * the heroes' block and everybody who is left in it has ended the turn. The answer is what the GM would click: decline, next turn.
 */
export function untangle(s: GameState, sceneId: string): Record<string, unknown> | null {
  const open = reactionsOf(s, sceneId).find((r) => (r.reactor.kind === 'npc' ? !(s.sceneEnemies?.[sceneId] ?? []).some((e) => e.id === r.reactor.id && !e.defeated) : !!s.sceneDying?.[sceneId]?.[r.reactor.id]));
  if (open) return { action: 'reaction', offerId: open.id, accept: false };
  const fight = s.sceneEncounters?.[sceneId];
  return fight?.status === 'active' && fight.participants[fight.turnIndex] && !activeActors(fight).length ? { action: 'endTurn', encounterId: fight.id, turnSerial: fight.turnSerial ?? 0 } : null;
}

/** Is there anything for the AI to do on this scene? */
export function aiDue(s: GameState, sceneId: string): boolean {
  if (!s.sceneAi?.[sceneId]?.on) return false;
  if (untangle(s, sceneId)) return true;
  const foe = (id: string) => (s.sceneEnemies?.[sceneId] ?? []).find((e) => e.id === id), mine = (id: string) => { const e = foe(id); return !!e && !e.defeated && !e.ai?.off; };
  if (reactionsOf(s, sceneId).some((r) => r.reactor.kind === 'npc' && mine(r.reactor.id))) return true;
  const fight = s.sceneEncounters?.[sceneId]; if (fight?.status !== 'active') return false;
  const acting = activeActors(fight), npcs = acting.filter((a) => a.startsWith('npc-')).map((a) => a.slice(4));
  // also when the turn stands at somebody who has fled or fallen: nobody else would ever end it
  return npcs.some(mine) || (npcs.some((id) => !foe(id) || foe(id)!.defeated) && !acting.some((a) => a.startsWith('pc-')));
}

export class Driver {
  private timer: ReturnType<typeof setInterval>;
  private next = new Map<string, number>(); private running = new Set<string>();
  readonly stats = { steps: 0, ticks: 0, freed: 0, errors: 0 };
  constructor(private server: GameServer, private out: DriverOut) { this.timer = setInterval(() => this.look(), EVERY_MS); }
  stop() { clearInterval(this.timer); }

  private look() {
    if (this.server.role !== 'active') return;
    const seen = new Set<string>();
    for (const c of this.server.campaigns()) {
      const s = c.state, here = this.out.present(c.id); if (!s || !here.size) continue;
      const runs = Object.values(s.obelisk?.runs ?? {}), trials = new Set(runs.map((r) => r.sceneId));
      const gm = c.profiles.find((p) => p.role === 'gm' && p.active);
      if (gm) for (const sceneId of Object.keys(s.sceneAi ?? {})) if (!trials.has(sceneId) && aiDue(s, sceneId)) { const key = `ai:${c.id}:${sceneId}`; seen.add(key); this.due(key, STEP.act, () => this.step(c.id, gm.userId, sceneId)); }
      for (const run of runs) {
        const party = partyOf(run), lead = party.find((m) => here.has(m.userId)); if (!lead) continue;
        const key = `run:${c.id}:${run.id}`; seen.add(key);
        // everybody is ready: the count of three ends on time
        if (run.phase === 'count' && run.goAt && (this.next.get(key) ?? 0) > run.goAt + 60) this.next.set(key, run.goAt + 60);
        // whoever was sent elsewhere by the GM leaves the trial
        const gone = party.find((m) => c.assignments.get(m.userId)?.scene_id !== run.sceneId);
        this.due(key, TRIAL.first, () => this.tick(c.id, run, (gone ?? lead).userId));
      }
    }
    for (const k of this.next.keys()) if (!seen.has(k) && !this.running.has(k)) this.next.delete(k);
  }
  private due(key: string, first: number, job: () => Promise<number>) {
    if (this.running.has(key)) return;
    const at = this.next.get(key); if (at === undefined) { this.next.set(key, Date.now() + first); return; }
    if (Date.now() < at) return;
    this.running.add(key);
    void job().catch((e: unknown) => { this.stats.errors++; console.error('[apex-server] clock', (e as Error).message); return STEP.error; }).then((ms) => { this.next.set(key, Date.now() + ms); this.running.delete(key); });
  }

  private async free(campaignId: string, gmId: string | undefined, sceneId: string): Promise<boolean> {
    const s = this.server.campaign(campaignId)?.state, way = s && gmId ? untangle(s, sceneId) : null; if (!way) return false;
    this.stats.freed++; return (await this.server.as(campaignId, gmId!, 'scene-turn', { sceneId, ...way })).status === 200;
  }
  private async step(campaignId: string, gmId: string, sceneId: string): Promise<number> {
    this.stats.steps++;
    if (await this.free(campaignId, gmId, sceneId)) return STEP.act;
    const r = await this.server.as(campaignId, gmId, 'scene-turn', { sceneId, action: 'aiStep' });
    if (r.status !== 200) {
      // a reaction the rules do not allow any more (the creature was stunned meanwhile) is let go
      const s = this.server.campaign(campaignId)?.state, offer = r.status === 409 && s ? reactionsOf(s, sceneId).find((o) => o.reactor.kind === 'npc') : undefined;
      if (offer) await this.server.as(campaignId, gmId, 'scene-turn', { sceneId, action: 'reaction', offerId: offer.id, accept: false }); if (r.status >= 500) this.stats.errors++; return STEP.error; }
    const b = r.body as { message?: string; ai?: { wait?: boolean; idle?: boolean; morale?: string; danger?: unknown } };
    // the hidden morale rolls and the warning before a deadly blow are for the GM only
    this.out.toGm(campaignId, { t: 'ai', sceneId, message: b.message, morale: b.ai?.morale, danger: b.ai?.danger ?? null });
    return b.ai?.wait || b.ai?.idle ? STEP.wait : STEP.act;
  }

  private async tick(campaignId: string, run: ObeliskRun, userId: string): Promise<number> {
    this.stats.ticks++;
    if (!run.phase && !run.won && await this.free(campaignId, this.server.campaign(campaignId)?.profiles.find((p) => p.role === 'gm' && p.active)?.userId, run.sceneId)) return TRIAL.act;
    const r = await this.server.as(campaignId, userId, 'obelisk', { action: 'tick', lead: true });
    if (r.status !== 200) { if (r.status >= 500) this.stats.errors++; return TRIAL.error; }
    const b = r.body as { run?: { phase?: string; goIn?: number } | null; outcome?: string; won?: boolean; message?: string; ai?: { idle?: boolean; wait?: boolean } };
    this.out.toUser(campaignId, userId, { t: 'trial', runId: run.id, reply: b });
    // the others learn that something happened; what it brought them they ask for themselves
    const now = this.server.campaign(campaignId)?.state;
    for (const m of partyOf(run)) if (m.userId !== userId) {
      const inside = !!now && !!runOf(now, m.userId); if (inside && !b.run) continue;
      this.out.toUser(campaignId, m.userId, { t: 'trial', runId: run.id, reply: inside ? { run: b.run, won: b.won, ai: b.ai, ...(b.outcome ? {} : { message: b.message }) } : { run: null } });
    }
    if (b.run?.phase === 'count') return Math.max(150, (b.run.goIn ?? 0) + 60);
    if (b.run?.phase === 'ready') return TRIAL.ready;
    if (b.won) return TRIAL.won;
    return b.ai && !b.ai.idle && !b.ai.wait ? TRIAL.act : b.ai?.wait ? TRIAL.wait : TRIAL.idle;
  }
}
