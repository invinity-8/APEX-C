/** The database of the game server, imitated: lease, fencing, atomic batches – the contract of 20270101120000_apex_game_server.sql
 * (that file itself is checked against PostgreSQL by supabase/tests/game_server_check.sql). Profiles, sessions … come from MemoryRepo. */
import type { GameState } from '../src/game/types';
import { createDemoState } from '../src/data/demo';
import type { ApiRequest } from '../src/server/api';
import { GameServer, type GameServerOptions } from '../src/server/live/gameServer';
import { FencedError, type Acquired, type CampaignRows, type GameStore } from '../src/server/live/store';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

type Row = Record<string, unknown>;
const KEYS: Record<string, string[]> = { assignments: ['user_id'], tokens: ['scene_id', 'token_id'], ledgers: ['scene_id', 'token_id'], budgets: ['token_id'], exploration: ['scene_id', 'user_id'], vision: ['scene_id', 'user_id'], locations: ['scene_id'], travel: ['id'], sheets: ['token_id'], scenes: ['id'], actions: ['request_id'], transitions: ['request_id'] };

export class LiveDb implements GameStore {
  mode: 'vercel' | 'server' = 'server'; token = 0; owner: string | null = null; expires = 0;
  rows = new Map<string, CampaignRows>(); private last = new Map<string, string>();
  /** Test hooks: before a batch is applied (throw: the database is away); after it (throw: the answer gets lost). */
  before: (() => unknown) | null = null; after: (() => void) | null = null;
  batches: Array<{ campaignId: string; data: Row }> = [];
  constructor(readonly repo: MemoryRepo) {}
  async acquire(owner: string, ttl: number): Promise<Acquired> {
    if (this.mode !== 'server') return { ok: false, mode: 'vercel', waitMs: 50 };
    if (this.expires > Date.now() && this.owner !== owner) return { ok: false, mode: 'server', waitMs: this.expires - Date.now() };
    this.owner = owner; this.expires = Date.now() + ttl * 1000; return { ok: true, token: ++this.token };
  }
  async renew(token: number, ttl: number) { if (this.mode !== 'server' || token !== this.token) return false; this.expires = Date.now() + ttl * 1000; return true; }
  async release(token: number) { if (token === this.token) { this.token++; this.expires = 0; this.owner = null; } }
  async load(id: string): Promise<CampaignRows | null> {
    const r = this.rows.get(id); if (!r) return null;
    return structuredClone({ ...r, profiles: this.repo.profileList.filter((p) => p.campaignId === id).map((p) => ({ profile_key: p.key, display_name: p.displayName, character_name: p.characterName, role: p.role, token_ids: p.tokenIds, user_id: p.userId, active: p.active })),
      credentials: [...this.repo.credentials.keys()].filter((k) => k.startsWith(`${id}:`)).map((k) => k.slice(id.length + 1)), members: this.repo.memberList.filter((m) => m.campaignId === id).map((m) => ({ user_id: m.userId, role: m.role, email: m.email, last_seen_at: null })) });
  }
  async flush(id: string, token: number, batch: string, json: string) {
    await this.before?.();
    if (this.mode !== 'server' || token !== this.token) throw new FencedError();
    if (this.last.get(id) !== batch) { this.apply(id, JSON.parse(json) as Row); this.last.set(id, batch); }
    this.after?.();
  }
  private apply(id: string, d: Row) {
    const r = this.rows.get(id)! as unknown as Record<string, Row[]> & CampaignRows; this.batches.push({ campaignId: id, data: d });
    for (const [t, keys] of Object.entries(KEYS)) for (const row of (d[t] as Row[] | undefined) ?? []) { const list = r[t] as Row[], i = list.findIndex((x) => keys.every((k) => x[k] === row[k])); if (i < 0) list.push(row); else list[i] = row; }
    if (d.clocks) r.clock = (d.clocks as CampaignRows['clock'][])[0];
    for (const l of (d.log as Row[] | undefined) ?? []) if (l.request_id) r.requests.push(l as never);
    for (const b of (d.backups as Row[] | undefined) ?? []) void this.repo.backupSheet(id, b.token_id as string, b.data, b.version as number, b.reason as string);
    for (const s of (d.snapshots as Row[] | undefined) ?? []) void this.repo.createSnapshot(id, s.state as GameState, s.version as number, s.label as string);
    for (const a of (d.archives as Row[] | undefined) ?? []) this.repo.archives.unshift({ id: a.id as string, campaignId: id, name: a.name as string, description: a.description as string, kind: a.kind as 'manual', createdAt: a.created_at as string, stateVersion: a.state_version as number, worldName: a.world_name as string | null, seed: a.seed as number, radius: a.radius as number, day: a.day as number, phase: a.phase as string, state: a.state as GameState });
    if (d.state) r.state = d.state as GameState; else if (d.set) { const s = { ...(r.state as unknown as Row) }; for (const k of d.unset as string[]) delete s[k]; r.state = { ...s, ...(d.set as Row) } as unknown as GameState; }
    if (d.version) r.version = d.version as number;
  }
}

export const CID = 'c0000000-0000-4000-8000-000000000001';
/** A campaign with the GM and two players who can sign in. */
export async function liveWorld(state?: GameState) {
  const repo = new MemoryRepo(), db = new LiveDb(repo);
  repo.campaigns.push({ id: CID, slug: 'main', name: 'Campaign' }); seedProfiles(repo, CID);
  for (const k of ['gm', 'hannah', 'jean']) { await activate(repo, CID, k, `${k}-test-password`); const p = repo.profileList.find((x) => x.key === k)!; await repo.upsertMember({ campaignId: CID, userId: p.userId, email: null, role: p.role }); }
  const arena = Object.assign(repo.sceneRows[0], { parent_scene_id: null, thumbnail_asset_id: null, published_revision: 0 });
  db.rows.set(CID, { campaign: { id: CID, slug: 'main', name: 'Campaign', sync_topic: 't' }, state: state ?? createDemoState({ radius: 12, seed: 5 }), version: 10, profiles: [], credentials: [], members: [],
    assignments: repo.sceneAssignments.map(({ campaign_id: _c, ...a }) => a), scenes: [{ ...arena, parent_scene_id: null, thumbnail_asset_id: null, published_revision: 0, published_metadata: null }],
    tokens: [], ledgers: [], budgets: [], clock: null, exploration: [], vision: [], locations: [], travel: [], sheets: [], requests: [], actions: [], transitions: [] } as CampaignRows);
  const cookies: Record<string, string> = {}; let n = 0;
  const boot = async (o: Partial<GameServerOptions> = {}) => { const s = new GameServer({ base: repo, store: db, owner: `test-${++n}`, log: () => undefined, saveAfterMs: 60, ...o }); await s.start(); return s; };
  const ask = (s: GameServer, who: string, op: string, body?: unknown, query: ApiRequest['query'] = {}) => s.handle({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.9', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[who] } });
  const signIn = async (s: GameServer, ...who: string[]) => { for (const k of who) cookies[k] = (await ask(s, k, 'login', { username: k, password: `${k}-test-password` })).cookies![0].split(';')[0]; };
  const user = (k: string) => repo.profileList.find((p) => p.key === k)!;
  return { repo, db, cookies, boot, ask, signIn, user };
}
