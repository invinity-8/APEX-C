/**
 * Game server – one campaign in memory: the rows of the database, and which of them have changed since the last save.
 * `drain()` takes everything that has changed as ONE batch; state, positions and sheets can therefore never drift apart.
 */
import type { GameState } from '../../game/types.js';
import { isShared, share } from '../fastCopy.js';
import type { Member, Profile, StoredSheet } from '../repo.js';
import { cleanJson, type CampaignRows, type RequestRow, type SceneRow } from './store.js';

type Json = Record<string, unknown>;
const TABLES = ['scenes', 'assignments', 'tokens', 'ledgers', 'budgets', 'clocks', 'exploration', 'vision', 'locations', 'travel', 'sheets', 'sessions'] as const;
export type Table = (typeof TABLES)[number];
const LISTS = ['archives', 'snapshots', 'backups', 'actions', 'transitions'] as const;
export type List = (typeof LISTS)[number];

export interface Batch { id: string; json: string; version: number; /** saved: these texts are what the database holds */ done(): void; /** refused: everything counts as unsaved again */ undo(): void }
export interface Known { state: 'pending' | 'ok' | 'failed'; version: number | null; error: string | null }

/** After a restart the version jumps: a device that saw a version which was lost in a crash must not take the new views for old ones. */
export const VERSION_JUMP = 1000;

export const keyOf = (...parts: string[]) => parts.join(':');
/** Equal content, equal text (jsonb does not keep the order of the fields). */
export const canon = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export class LiveCampaign {
  readonly id: string;
  slug: string; name: string; syncTopic: string;
  state: GameState | null; version: number;
  profiles: Profile[]; credentials: Set<string>; members: Member[];
  readonly scenes = new Map<string, SceneRow>();
  readonly assignments = new Map<string, CampaignRows['assignments'][number]>();
  readonly tokens = new Map<string, CampaignRows['tokens'][number]>();
  readonly ledgers = new Map<string, CampaignRows['ledgers'][number]>();
  readonly budgets = new Map<string, CampaignRows['budgets'][number]>();
  clock: { round_epoch: number; hour_epoch: number };
  readonly exploration = new Map<string, CampaignRows['exploration'][number]>();
  readonly vision = new Map<string, { scene_id: string; user_id: string; hexes: Set<string> }>();
  readonly locations = new Map<string, CampaignRows['locations'][number]>();
  readonly travel = new Map<string, CampaignRows['travel'][number]>();
  readonly sheets = new Map<string, StoredSheet>();
  readonly requests = new Map<string, Known>();
  readonly actions = new Map<string, RequestRow>();
  readonly transitions = new Map<string, RequestRow>();
  /** sessions that were in contact since the last save: hash → times */
  readonly sessions = new Map<string, { token_hash: string; last_seen_at: string; expires_at: string }>();

  private changed = new Map<Table, Set<string>>(TABLES.map((t) => [t, new Set<string>()]));
  private lists = new Map<List, unknown[]>(LISTS.map((l) => [l, []]));
  /** rows of the command log; reserved requests are only saved once their outcome is known */
  private log: Json[] = [];
  readonly reserved = new Map<string, Json>();
  private keepSnapshots: number | null = null;
  private stateChanged = false; private whole = false; private versionChanged = false;
  private savedParts = new Map<string, string>();
  /** frozen parts cannot change: their text is made once */
  private texts = new WeakMap<object, string>();
  private textOf(v: unknown): string | undefined { if (!isShared(v)) return JSON.stringify(v); let t = this.texts.get(v as object); if (t === undefined) { t = JSON.stringify(v); this.texts.set(v as object, t); } return t; }
  private by: string | null = null;
  /** when the oldest unsaved change happened */
  dirtySince: number | null = null;

  constructor(rows: CampaignRows, jump = VERSION_JUMP) {
    const c = rows.campaign; this.id = c.id; this.slug = c.slug; this.name = c.name; this.syncTopic = `apex-sync-${c.sync_topic}`;
    this.state = rows.state; share(rows.state?.hexes); this.version = rows.state ? Number(rows.version) + jump : 0; this.versionChanged = !!rows.state && jump > 0;
    if (rows.state) for (const [k, v] of Object.entries(rows.state)) this.savedParts.set(k, this.textOf(v)!);
    this.profiles = rows.profiles.map((p) => ({ campaignId: c.id, key: p.profile_key, displayName: p.display_name, characterName: p.character_name, role: p.role, tokenIds: p.token_ids ?? [], userId: p.user_id, active: p.active === true }));
    this.credentials = new Set(rows.credentials);
    this.members = rows.members.map((m) => ({ campaignId: c.id, userId: m.user_id, role: m.role, email: m.email, lastSeenAt: m.last_seen_at }));
    for (const s of rows.scenes) this.scenes.set(s.id, s);
    for (const a of rows.assignments) this.assignments.set(a.user_id, a);
    for (const t of rows.tokens) this.tokens.set(keyOf(t.scene_id, t.token_id), t);
    for (const l of rows.ledgers) this.ledgers.set(keyOf(l.scene_id, l.token_id), { ...l, spent: Number(l.spent) });
    for (const b of rows.budgets) this.budgets.set(b.token_id, { ...b, tactical_spent: Number(b.tactical_spent), region_spent: Number(b.region_spent) });
    this.clock = rows.clock ?? { round_epoch: 0, hour_epoch: 0 };
    for (const e of rows.exploration) this.exploration.set(keyOf(e.scene_id, e.user_id), e);
    for (const v of rows.vision) this.vision.set(keyOf(v.scene_id, v.user_id), { ...v, hexes: new Set(v.hexes) });
    for (const l of rows.locations) this.locations.set(l.scene_id, l);
    for (const t of rows.travel) this.travel.set(t.id, { ...t, total_hours: Number(t.total_hours), elapsed_hours: Number(t.elapsed_hours) });
    for (const s of rows.sheets) this.sheets.set(s.token_id, { data: s.data, version: Number(s.version), updatedAt: s.updated_at, updatedBy: s.updated_by });
    for (const r of rows.requests) this.requests.set(r.request_id, { state: r.ok ? 'ok' : r.error === 'pending' ? 'pending' : 'failed', version: r.version === null ? null : Number(r.version), error: r.ok ? null : r.error });
    for (const a of rows.actions) this.actions.set(a.request_id, a);
    for (const a of rows.transitions) this.transitions.set(a.request_id, a);
  }

  get dirty(): boolean { return this.stateChanged || this.versionChanged || this.keepSnapshots !== null || this.log.length > 0 || [...this.changed.values()].some((s) => s.size > 0) || [...this.lists.values()].some((l) => l.length > 0); }
  private stamp() { this.dirtySince ??= Date.now(); }
  touch(table: Table, key: string) { this.changed.get(table)!.add(key); this.stamp(); }
  append(list: List, row: unknown) { this.lists.get(list)!.push(row); this.stamp(); }
  record(row: Json) { this.log.push(row); this.stamp(); }
  prune(keep: number) { this.keepSnapshots = keep; this.stamp(); }
  /** The state (or only something beside it) changed: a new version for everybody. */
  bump(by: string | null, state?: GameState, replaced = false): number {
    if (state) { this.state = state; this.stateChanged = true; this.whole ||= replaced; }
    this.version += 1; this.versionChanged = true; this.by = by; this.stamp(); return this.version;
  }

  private row(table: Table, key: string): unknown {
    switch (table) {
      case 'scenes': return this.scenes.get(key);
      case 'assignments': return this.assignments.get(key);
      case 'tokens': return this.tokens.get(key);
      case 'ledgers': return this.ledgers.get(key);
      case 'budgets': return this.budgets.get(key);
      case 'clocks': return this.clock;
      case 'exploration': return this.exploration.get(key);
      case 'vision': { const v = this.vision.get(key); return v && { ...v, hexes: [...v.hexes] }; }
      case 'locations': return this.locations.get(key);
      case 'travel': return this.travel.get(key);
      case 'sheets': { const s = this.sheets.get(key); return s && { token_id: key, data: s.data, version: s.version, updated_by: s.updatedBy, updated_at: s.updatedAt }; }
      case 'sessions': return this.sessions.get(key);
    }
  }

  /** Everything unsaved as one batch. Synchronous: nothing can change while it is being put together. */
  drain(): Batch | null {
    if (!this.dirty) return null;
    const changed = this.changed, lists = this.lists, log = this.log, keep = this.keepSnapshots, wasState = this.stateChanged, wasWhole = this.whole, wasVersion = this.versionChanged, since = this.dirtySince;
    this.changed = new Map(TABLES.map((t) => [t, new Set<string>()])); this.lists = new Map(LISTS.map((l) => [l, []])); this.log = []; this.keepSnapshots = null;
    this.stateChanged = this.whole = this.versionChanged = false; this.dirtySince = null;

    const parts: string[] = [], put = (k: string, text: string) => parts.push(`${JSON.stringify(k)}:${text}`);
    if (this.state) put('version', String(this.version));
    if (this.by) put('user', JSON.stringify(this.by));
    for (const [t, keys] of changed) if (keys.size) put(t, JSON.stringify([...keys].map((k) => this.row(t, k)).filter(Boolean)));
    for (const [l, rows] of lists) if (rows.length) put(l, JSON.stringify(rows));
    if (log.length) put('log', JSON.stringify(log));
    if (keep !== null) put('keepSnapshots', String(keep));
    const texts = new Map<string, string>();
    if (wasState && this.state) {
      for (const [k, v] of Object.entries(this.state)) { const text = this.textOf(v); if (text !== undefined) texts.set(k, text); }
      const obj = (names: string[]) => `{${names.map((k) => `${JSON.stringify(k)}:${texts.get(k)}`).join(',')}}`;
      if (wasWhole || !this.savedParts.size) put('state', obj([...texts.keys()]));
      else {
        put('set', obj([...texts.keys()].filter((k) => this.savedParts.get(k) !== texts.get(k))));
        put('unset', JSON.stringify([...this.savedParts.keys()].filter((k) => !texts.has(k))));
      }
    }
    return {
      id: crypto.randomUUID(), json: cleanJson(`{${parts.join(',')}}`), version: this.version,
      done: () => { if (texts.size) this.savedParts = texts; },
      undo: () => {
        for (const [t, keys] of changed) for (const k of keys) this.changed.get(t)!.add(k);
        for (const [l, rows] of lists) this.lists.set(l, [...rows, ...this.lists.get(l)!]);
        this.log = [...log, ...this.log]; this.keepSnapshots ??= keep; this.stateChanged ||= wasState; this.whole ||= wasWhole; this.versionChanged ||= wasVersion; this.dirtySince = since ?? this.dirtySince;
      },
    };
  }
}
