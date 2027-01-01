/**
 * Game server – the database as the live repo sees it: a lease with a fencing token, one consistent load, one atomic save.
 * The functions are defined in 20270101120000_apex_game_server.sql. No secret ever appears in an error or a log line.
 */
import type { GameState } from '../../game/types.js';
import type { Role } from '../repo.js';

type Json = Record<string, unknown>;
export interface SceneRow { id: string; category: string; name: string; parent_scene_id: string | null; thumbnail_asset_id: string | null; metadata: Json; is_draft: boolean; is_legacy_arena: boolean; created_at: string; updated_at: string; revision: number; published_revision: number; archived: boolean; published_metadata: unknown }
export interface RequestRow { request_id: string; actor_id: string; payload: unknown }
/** What apex_server_load answers. */
export interface CampaignRows {
  campaign: { id: string; slug: string; name: string; sync_topic: string };
  state: GameState | null; version: number | null;
  profiles: Array<{ profile_key: string; display_name: string; character_name: string; role: Role; token_ids: string[]; user_id: string; active: boolean }>;
  credentials: string[];
  members: Array<{ user_id: string; role: Role; email: string | null; last_seen_at: string | null }>;
  assignments: Array<{ user_id: string; scene_id: string | null; revision: number; spawn_x: number | null; spawn_y: number | null }>;
  scenes: SceneRow[];
  tokens: Array<{ scene_id: string; token_id: string; x: number; y: number; version: number }>;
  ledgers: Array<{ scene_id: string; token_id: string; epoch: string; spent: number }>;
  budgets: Array<{ token_id: string; tactical_spent: number; region_spent: number }>;
  clock: { round_epoch: number; hour_epoch: number } | null;
  exploration: Array<{ scene_id: string; user_id: string; known_nodes: Record<string, unknown> }>;
  vision: Array<{ scene_id: string; user_id: string; hexes: string[] }>;
  locations: Array<{ scene_id: string; node_id: string; revision: number }>;
  travel: Array<{ scene_id: string; id: string; proposed_by: string; from_node: string; to_node: string; route_id: string; total_hours: number; elapsed_hours: number; status: 'proposed' | 'traveling' | 'complete' | 'cancelled'; version: number; scene_revision: number; created_at: string }>;
  sheets: Array<{ token_id: string; data: unknown; version: number; updated_by: string | null; updated_at: string }>;
  requests: Array<{ request_id: string; ok: boolean; error: string | null; version: number | null }>;
  actions: RequestRow[]; transitions: RequestRow[];
}

export type Acquired = { ok: true; token: number } | { ok: false; mode: 'vercel' | 'server'; waitMs: number };
export interface GameStore {
  acquire(owner: string, ttlSeconds: number): Promise<Acquired>;
  /** false: somebody else holds the lease now. */
  renew(token: number, ttlSeconds: number): Promise<boolean>;
  release(token: number): Promise<void>;
  load(campaignId: string): Promise<CampaignRows | null>;
  /** All or nothing. `json` is the finished text of the batch; the same batch id is never applied twice. */
  flush(campaignId: string, token: number, batchId: string, json: string): Promise<void>;
}

/** The database answered: this token is no longer the writer's. Nothing may be written any more. */
export class FencedError extends Error { constructor() { super('another writer has taken over'); } }
/** The database refused the content for certain (nothing was stored) – in contrast to a lost answer. */
export class RefusedError extends Error {}

export const FENCE_HEADER = 'x-apex-fence';

export class SupabaseStore implements GameStore {
  constructor(private env: { url: string; secretKey: string }, private timeoutMs = 8000) {}
  private async rpc(name: string, body: string, token?: number): Promise<unknown> {
    const res = await fetch(`${this.env.url.replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
      method: 'POST', body, signal: AbortSignal.timeout(this.timeoutMs),
      headers: { 'content-type': 'application/json', apikey: this.env.secretKey, authorization: `Bearer ${this.env.secretKey}`, ...(token === undefined ? {} : { [FENCE_HEADER]: String(token) }) },
    });
    const text = await res.text();
    if (res.ok) return text ? (JSON.parse(text) as unknown) : null;
    let e: { message?: string; code?: string } = {};
    try { e = JSON.parse(text) as typeof e; } catch { /* not from PostgREST */ }
    if (/apex:fenced/.test(e.message ?? '')) throw new FencedError();
    const said = `${name}: ${e.code ?? res.status} ${(e.message ?? '').slice(0, 200)}`.trim();
    // class 08, 40, 53, 55, 57: the database was busy or went away – that is not about the content
    if (res.status < 500 && res.status !== 408 && res.status !== 429 && e.code && !/^(08|40|53|55|57|PGRST)/.test(e.code)) throw new RefusedError(said);
    throw new Error(said);
  }
  async acquire(owner: string, ttl: number): Promise<Acquired> {
    const r = (await this.rpc('apex_server_acquire', JSON.stringify({ p_owner: owner, p_ttl: ttl }))) as { ok: boolean; mode: 'vercel' | 'server'; token?: number; waitMs?: number };
    return r.ok ? { ok: true, token: Number(r.token) } : { ok: false, mode: r.mode, waitMs: Number(r.waitMs ?? 1000) };
  }
  async renew(token: number, ttl: number) { return (await this.rpc('apex_server_renew', JSON.stringify({ p_token: token, p_ttl: ttl }))) === true; }
  async release(token: number) { await this.rpc('apex_server_release', JSON.stringify({ p_token: token })); }
  async load(campaignId: string) { return (await this.rpc('apex_server_load', JSON.stringify({ p_campaign: campaignId }))) as CampaignRows | null; }
  async flush(campaignId: string, token: number, batchId: string, json: string) {
    await this.rpc('apex_server_flush', `{"p_campaign":${JSON.stringify(campaignId)},"p_token":${token},"p_batch":${JSON.stringify(batchId)},"p_data":${json}}`, token);
  }
}

/** PostgreSQL's jsonb knows neither NUL nor half an emoji (a text cut in the middle): such a character must not stop all saving. */
export function cleanJson(text: string): string {
  return /\\u(0000|d[89a-f])/.test(text) ? text.replace(/\\(u0000|ud[89a-f][0-9a-f]{2}|.)/g, (m, e: string) => (e === 'u0000' ? '' : e.length === 5 ? '\\ufffd' : m)) : text;
}
