/**
 * Game server – one process holds the campaigns in memory and is the only writer.
 * Order of events: take the lease (fencing token) → load → serve. Shutdown: refuse new work → finish what runs → save → give the lease back.
 */
import { armourOn, renewOldGroup } from '../downtime.js';
import { handleApi, tidyState, type ApiRequest, type ApiResponse } from '../api.js';
import { looksLikeToken, newSessionToken, parseCookies, SESSION_COOKIE, sha256Hex } from '../auth.js';
import { copyOf, share } from '../fastCopy.js';
import type { GameState } from '../../game/types.js';
import type { Repo, SessionRecord } from '../repo.js';
import { LiveCampaign, VERSION_JUMP } from './campaign.js';
import { Lanes, type Lane } from './lanes.js';
import { createLiveRepo, type LiveHost } from './liveRepo.js';
import { Persister, SAVE_AFTER_MS, type SaveStatus } from './persister.js';
import type { GameStore } from './store.js';

/** They wait for the storage service or only concern papers: they must not hold up a fight. */
const DESK = new Set(['journal', 'journal-images', 'feedback', 'scene-assets', 'rules', 'portrait', 'beast-image', 'password']);
/** They only look at the state: everybody who asks at the same version reads the same frozen copy of it. */
const LOOK = new Set(['state', 'scene-runtime', 'party', 'sheet', 'ping']);
/** Before anybody is known. Password hashing takes its time on purpose. */
const DOOR = new Set(['login', 'setup']);

export type Role = 'starting' | 'waiting' | 'standby' | 'active' | 'stopping' | 'stopped' | 'fenced';
export interface GameEvents { version(campaignId: string): void; sheet(campaignId: string, tokenId: string): void; save(campaignId: string, status: SaveStatus): void; revoked(): void }

export interface GameServerOptions {
  /** Writes profiles, sessions, journals … at once; every request of it must carry the fencing token (`fence`). */
  base: Repo; store: GameStore; owner: string;
  ttlSeconds?: number; saveAfterMs?: number; versionJump?: number;
  /** The lease is lost for good: the process has to end. */
  onFenced?: () => void;
  log?: (line: string) => void;
}

export class GameServer {
  role: Role = 'starting';
  /** why it is not active, for /healthz */
  note: string | null = null;
  readonly lanes = new Lanes();
  readonly repo: Repo;
  /** The same repo for looking: no copies. Whoever tries to change something gets an error and is answered the careful way. */
  private readonly looking: Repo;
  private frozen = new Map<string, { version: number; of: GameState; state: GameState }>();
  readonly stats = { looked: 0, careful: 0 };
  private token = 0;
  private live = new Map<string, { campaign: LiveCampaign; persister: Persister }>();
  private known = new Map<string, SessionRecord>();
  private internals = new Map<string, { campaignId: string; userId: string }>(); private tickets = new Map<string, string>();
  private listeners = new Set<Partial<GameEvents>>();
  private renewing: ReturnType<typeof setTimeout> | null = null;
  private ready!: () => void; private readonly isReady: Promise<void>;
  private ttl: number;

  constructor(private o: GameServerOptions) {
    this.ttl = o.ttlSeconds ?? 15;
    this.isReady = new Promise((r) => { this.ready = r; });
    const host: LiveHost = {
      campaign: (id) => this.live.get(id)?.campaign,
      campaigns: () => [...this.live.values()].map((x) => x.campaign),
      changed: (c, what, now, tokenId) => {
        this.live.get(c.id)?.persister.changed(now);
        if (what === 'version') this.tell((l) => l.version?.(c.id)); else if (what === 'sheet') this.tell((l) => l.sheet?.(c.id, tokenId!));
      },
      sync: (c) => this.live.get(c.id)!.persister.sync(),
      revoked: () => this.tell((l) => l.revoked?.()),
      session: (hash) => this.known.get(hash),
      setSession: (s) => { this.known.set(s.tokenHash, s); if (this.known.size > 2000) this.known.delete(this.known.keys().next().value!); },
      sessions: () => this.known.values(),
      internal: (hash) => this.internals.get(hash),
    };
    this.repo = createLiveRepo(o.base, host);
    this.looking = new Proxy(this.repo, { get: (t, prop) => (prop === 'loadState' ? async (cid: string) => this.look(cid) : Reflect.get(t, prop, t)) });
  }
  private look(cid: string): { state: GameState; version: number } | null {
    const c = this.live.get(cid)?.campaign; if (!c?.state) return null;
    let f = this.frozen.get(cid);
    if (!f || f.version !== c.version || f.of !== c.state) {
      // the state itself often stays the same while the version moves on (positions are kept beside it)
      if (f?.of === c.state) f = { ...f, version: c.version };
      else { const state = copyOf(c.state); tidyState(state); f = { version: c.version, of: c.state, state: share(state) }; }
      this.frozen.set(cid, f);
    }
    return { state: f.state, version: f.version };
  }
  /** The current fencing token, for every other write of this process. */
  get fence() { return this.token; }
  on(l: Partial<GameEvents>) { this.listeners.add(l); return () => this.listeners.delete(l); }
  private tell(f: (l: Partial<GameEvents>) => void) { for (const l of this.listeners) try { f(l); } catch (e) { console.error('[apex-server] listener', (e as Error).message); } }
  private log(line: string) { (this.o.log ?? console.log)(`[apex-server] ${line}`); }

  campaigns(): LiveCampaign[] { return [...this.live.values()].map((x) => x.campaign); }
  campaign(id: string) { return this.live.get(id)?.campaign; }
  saving(id: string): SaveStatus | null { return this.live.get(id)?.persister.status ?? null; }
  health() {
    const all = [...this.live.values()];
    return { role: this.role, note: this.note, campaigns: all.length, views: { ...this.stats }, unsaved: all.filter((x) => x.campaign.dirty).length, saving: all.every((x) => x.persister.status.ok) ? 'ok' : 'failing', saves: all.map((x) => ({ ...x.persister.stats })) };
  }

  /** Waits for the lease as long as it takes (another instance may still be saving), loads everything and opens the doors. */
  async start(): Promise<void> {
    for (let pause = 0; this.role !== 'stopping' && this.role !== 'stopped'; ) {
      try {
        const r = await this.o.store.acquire(this.o.owner, this.ttl);
        if (r.ok) { this.token = r.token; break; }
        const next: Role = r.mode === 'server' ? 'standby' : 'waiting';
        if (this.role !== next) { this.role = next; this.note = r.mode === 'server' ? 'another instance holds the lease' : 'the writer is still Vercel'; this.log(this.note); }
        pause = r.mode === 'server' ? Math.min(500, r.waitMs + 50) : 3000;
      } catch (e) { this.note = 'the database does not answer'; this.log(`no lease: ${(e as Error).message}`); pause = 2000; }
      await new Promise((r) => setTimeout(r, pause));
    }
    if (!this.token) return;
    this.renewLater();
    for (let tries = 0; ; tries++) {
      try { await this.loadAll(); break; } catch (e) { this.log(`loading failed: ${(e as Error).message}`); if (tries >= 20) { this.fenced(); throw e; } await new Promise((r) => setTimeout(r, 1000)); }
    }
    if (this.role === 'fenced' || this.role === 'stopping' || this.role === 'stopped') return;
    for (const id of this.live.keys()) try { if (await armourOn(this.repo, id)) this.log('armour that was off without its owner knowing is on again'); } catch (e) { this.log(`armour: ${(e as Error).message}`); }
    for (const id of this.live.keys()) try { if (await renewOldGroup(this.repo, id)) this.log('the group hideout was laid out anew'); } catch (e) { this.log(`group hideout not renewed: ${(e as Error).message}`); }
    this.role = 'active'; this.note = null; this.ready(); this.log(`active, fencing token ${this.token}, ${this.live.size} campaign(s)`);
  }
  private async loadAll() {
    this.live.clear();
    for (const id of new Set((await this.o.base.profiles(null)).map((p) => p.campaignId))) {
      const rows = await this.o.store.load(id); if (!rows) continue;
      const campaign = new LiveCampaign(rows, this.o.versionJump ?? VERSION_JUMP);
      const persister = new Persister(campaign, this.o.store, this.lanes, () => this.token, { status: (s) => this.tell((l) => l.save?.(id, s)), fenced: () => this.fenced() }, this.o.saveAfterMs ?? SAVE_AFTER_MS);
      this.live.set(id, { campaign, persister });
    }
    for (const { persister } of this.live.values()) persister.changed(true); // the new version number is stored at once
  }
  private renewLater() {
    this.renewing = setTimeout(async () => {
      try { if (!(await this.o.store.renew(this.token, this.ttl))) return this.fenced(); } catch (e) { this.log(`lease not renewed: ${(e as Error).message}`); }
      if (this.renewing) this.renewLater();
    }, (this.ttl * 1000) / 3);
  }
  private stopRenewing() { if (this.renewing) clearTimeout(this.renewing); this.renewing = null; }
  private fenced() {
    if (this.role === 'fenced' || this.role === 'stopped') return;
    this.role = 'fenced'; this.note = 'the lease was lost'; this.log('the lease was lost – this process writes nothing any more'); this.stopRenewing();
    for (const { persister } of this.live.values()) persister.kill();
    this.o.onFenced?.();
  }

  /** SIGTERM. true: everything is in the database. */
  async stop(graceMs = 25_000): Promise<boolean> {
    if (this.role === 'fenced' || this.role === 'stopped') return false;
    const wasActive = this.role === 'active'; this.role = 'stopping'; const deadline = Date.now() + graceMs;
    let saved = true;
    if (wasActive) {
      await Promise.race([this.lanes.idle(), new Promise((r) => setTimeout(r, graceMs / 2))]);
      saved = (await Promise.all([...this.live.values()].map(({ persister }) => persister.close(deadline)))).every(Boolean);
    }
    this.stopRenewing();
    // the lease only goes back when nothing is left behind; otherwise it runs out by itself
    if (this.token && saved) await this.o.store.release(this.token).catch(() => undefined);
    this.role = 'stopped'; this.log(saved ? 'stopped, everything saved' : 'stopped WITH UNSAVED CHANGES'); return saved;
  }
  /** Tests: as if the process had died at this moment. */
  kill() { this.role = 'stopped'; this.stopRenewing(); for (const { persister } of this.live.values()) persister.kill(); }

  /** A request of the server itself in the name of a profile (the clock that moves enemies): same checks, same rules, same queue. */
  async as(campaignId: string, userId: string, op: string, body: Record<string, unknown>): Promise<ApiResponse> {
    const key = `${campaignId}:${userId}`; let ticket = this.tickets.get(key);
    if (!ticket) { ticket = newSessionToken(); this.tickets.set(key, ticket); this.internals.set(await sha256Hex(ticket), { campaignId, userId }); }
    return this.handle({ method: 'POST', op, query: {}, body, headers: { 'x-apex-csrf': '1', cookie: `${SESSION_COOKIE}=${ticket}` }, ip: null });
  }

  async handle(req: ApiRequest): Promise<ApiResponse> {
    if (this.role !== 'active' && !(await this.opened())) return { status: 503, body: { error: this.role === 'waiting' ? 'The game server is not in use yet.' : 'The game server is restarting. Please wait a moment.', code: 'restarting' } };
    const run = async () => (this.role === 'active' || this.role === 'stopping' ? handleApi(req, this.repo) : { status: 503, body: { error: 'The game server is restarting. Please wait a moment.', code: 'restarting' } });
    if (req.method === 'GET' && LOOK.has(req.op)) {
      this.stats.looked++; const r = await handleApi(req, this.looking); if (r.status !== 500) return r;
      this.stats.careful++; return run();
    }
    if (req.method !== 'POST' || DOOR.has(req.op)) return run();
    const where = await this.campaignOf(req.headers.cookie); if (!where) return run(); // refused by the sign-in check
    const lane: Lane = DESK.has(req.op) ? 'desk' : 'game';
    return this.lanes.run(where, lane, run);
  }
  /** During a deployment requests wait for the new instance instead of failing. */
  private async opened(): Promise<boolean> {
    if (this.role === 'starting' || this.role === 'standby') await Promise.race([this.isReady, new Promise((r) => setTimeout(r, 18_000))]);
    return (this.role as Role) === 'active';
  }
  private async campaignOf(cookie: string | undefined): Promise<string | null> {
    const token = parseCookies(cookie)[SESSION_COOKIE]; if (!looksLikeToken(token)) return null;
    const hash = await sha256Hex(token), own = this.internals.get(hash); if (own) return own.campaignId;
    return (await this.repo.session(hash).catch(() => null))?.campaignId ?? null;
  }
  /** Who is this cookie? Same checks as for every request. */
  async who(cookie: string | undefined) {
    const token = parseCookies(cookie)[SESSION_COOKIE]; if (!looksLikeToken(token) || this.role !== 'active') return null;
    const b = await this.repo.authBundle(await sha256Hex(token)).catch(() => null);
    return b && b.passwordSet && b.profile.active && b.profile.userId === b.session.userId ? { campaignId: b.profile.campaignId, userId: b.profile.userId, role: b.profile.role, hash: b.session.tokenHash } : null;
  }
}
