/**
 * Small fetch wrapper for /api/apex. The session lives in an HttpOnly cookie that the browser
 * sends automatically (same origin); JavaScript never sees it. Every request carries the
 * X-APEX-CSRF header that the server requires for state-changing requests.
 */
import { applyPatch, type Packed } from '../state/delta';
import { beginAction, endAction, sceneActionLabel } from '../state/actionFeed';
import type { CharacterSheet } from '../game/sheet';
import type { AdminOverview, CampaignPayload, SessionInfo, SheetPayload, UnchangedPayload, PartyVital } from '../server/protocol';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    /** Seconds the server asks us to wait (rate limits). */
    public retryAfter?: number,
    /** Extra fields of the error answer (e.g. the current sheet on a conflict). */
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

interface RequestOptions {
  /** Abort after this many milliseconds (default 15 s; state-changing requests 25 s). */
  timeoutMs?: number;
  signal?: AbortSignal;
}

/** Random id for state-changing requests (idempotency – the server applies each id at most once). */
export const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;

/** APEX 4.6 – a question that has no answer after a while is asked a second time on the side; the first answer counts. Reading only. */
export const SECOND_TRY_MS = 5_000;
export function twice<T>(ask: () => Promise<T>, signal?: AbortSignal, wait = SECOND_TRY_MS): Promise<T> {
  return new Promise<T>((ok, fail) => {
    let open = 1, second: ReturnType<typeof setTimeout> | null = null; const stop = () => { if (second) clearTimeout(second); second = null; };
    const go = () => void ask().then((v) => { stop(); ok(v); }, (e: unknown) => { open--; if (signal?.aborted || (!open && !second)) { stop(); fail(e); } else if (!open && second) { stop(); fail(e); } });
    second = setTimeout(() => { second = null; if (signal?.aborted) return; open++; go(); }, wait); go();
  });
}

// ---- APEX 4.6: the server sends only what differs from the view this device holds (state/delta.ts)
type Kind = 'view' | 'focus'; const held: Record<Kind, Map<string, unknown>> = { view: new Map(), focus: new Map() }; let latest: Record<Kind, string | undefined> = { view: undefined, focus: undefined };
export const forgetHeld = () => { held.view.clear(); held.focus.clear(); latest = { view: undefined, focus: undefined }; };
/** The id of this device's live connection (online/live.ts): the game server does not send it the view of its own action twice. */
let liveId: string | null = null;
export const setLiveId = (id: string | null) => { liveId = id; };
export const holds = (kind: Kind) => latest[kind] ?? 'new';
/** The whole view out of an answer; null: it builds on something this device no longer has. */
export function unpack<T>(kind: Kind, r: unknown): T | null {
  const x = r as { delta?: Packed; base?: string } | null; if (!x || typeof x !== 'object') return r as T;
  let whole: unknown = r, base = x.base;
  if (x.delta) { const old = held[kind].get(x.delta.from); if (!old) { latest[kind] = undefined; return null; } whole = applyPatch(old, x.delta.patch); base = x.delta.base; } else if (base) { const { base: _b, ...rest } = x as Record<string, unknown>; void _b; whole = rest; }
  if (base) { held[kind].set(base, whole); latest[kind] = base; while (held[kind].size > 5) held[kind].delete(held[kind].keys().next().value!); }
  return whole as T;
}

async function request<T>(
  method: 'GET' | 'POST',
  op: string,
  query: Record<string, string | undefined> = {},
  body?: unknown,
  opts: RequestOptions = {},
): Promise<T> {
  const params = new URLSearchParams({ op });
  for (const [k, v] of Object.entries(query)) if (v) params.set(k, v);
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort('timeout'), opts.timeoutMs ?? (method === 'POST' ? 25_000 : 15_000));
  const onAbort = () => ctrl.abort('cancelled');
  opts.signal?.addEventListener('abort', onAbort);
  let res: Response, text = '';
  // `no-store`: Firefox otherwise lets equal GETs wait for each other (its cache lock), one slow answer then holds up all of them
  const send = () => fetch(`/api/apex?${params}`, {
      cache: 'no-store',
      method,
      credentials: 'same-origin',
      headers: { 'x-apex-csrf': '1', ...(liveId && method === 'POST' ? { 'x-apex-live': liveId } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    }).then(async (r) => ({ r, text: await r.text() })); // the body belongs to the time limit, too
  try {
    const got = method === 'GET' ? await twice(send, ctrl.signal) : await send(); res = got.r; text = got.text;
  } catch {
    if (ctrl.signal.reason === 'cancelled') throw new ApiError(0, 'Request cancelled.', 'cancelled');
    if (ctrl.signal.reason === 'timeout') throw new ApiError(0, 'The APEX server did not answer in time.', 'timeout');
    throw new ApiError(0, 'Cannot reach the APEX server. Check your connection.', 'network');
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener('abort', onAbort);
  }
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) {
    const err = (json ?? {}) as { error?: string; code?: string; retryAfter?: number } & Record<string, unknown>;
    const fallback =
      res.status === 404 ? 'The APEX server (/api/apex) was not found on this deployment.' : `The APEX server answered with an error (${res.status}).`;
    throw new ApiError(res.status, err.error ?? fallback, err.code, typeof err.retryAfter === 'number' ? err.retryAfter : undefined, err);
  }
  return json as T;
}

/**
 * APEX 3.0 – the online game registers here. Scene actions then ask for the new view together with their answer, hand it
 * over at once, and report their progress to the action feed: one request per action instead of two to four.
 */
export interface ViewSync {
  follow(): { as?: string; hexes?: string };
  /** An own action is on its way: live pings wait until its answer (which already carries the new view) is here. */
  begin(): void;
  end(payload: CampaignPayload | null): void;
}
let viewSync: ViewSync | null = null;
export const setViewSync = (s: ViewSync | null) => { viewSync = s; };

/** GM: the scene shown on the live table and what to do with its new snapshot. */
export interface FocusSync { focus: string; view?: string; storey?: string; onFocus: (snapshot: import('../server/sceneRuntime').SceneSnapshot, version: number) => void }
let focusSync: (() => FocusSync | null) | null = null;
export const setFocusSync = (f: (() => FocusSync | null) | null) => { focusSync = f; };

export interface SceneReply { ok: boolean; message?: string; error?: string; paused?: boolean; /** The new view was part of the answer – no refresh needed. */ synced?: boolean }
async function sceneCall(op: 'scene-turn' | 'scene-motion', input: Record<string, unknown>): Promise<SceneReply> {
  const label = sceneActionLabel(input);
  const note = label ? beginAction(label) : null;
  const sync = viewSync;
  const focus = focusSync?.() ?? null;
  sync?.begin();
  let payload: CampaignPayload | null = null;
  try {
    const r = await request<SceneReply & { payload?: CampaignPayload; focus?: import('../server/sceneRuntime').SceneSnapshot }>('POST', op, {}, sync ? { ...input, follow: { base: holds('view'), ...sync.follow(), ...(focus ? { focusBase: holds('focus'), focus: focus.focus, view: focus.view, storey: focus.storey } : {}) } } : input);
    payload = r.payload ? unpack<CampaignPayload>('view', r.payload) : null;
    if (r.focus) r.focus = unpack<import('../server/sceneRuntime').SceneSnapshot>('focus', r.focus) ?? undefined;
    if (r.focus && payload && focus) focus.onFocus(r.focus, payload.version);
    if (note) endAction(note, true, r.message);
    const { payload: _p, focus: _f, ...rest } = r;
    return { ...rest, synced: !!payload && (!focus || !!r.focus) };
  } catch (e) {
    if (note) endAction(note, false, e instanceof Error ? e.message : String(e));
    throw e;
  } finally {
    sync?.end(payload);
  }
}

/** Asks naming the view held; when that no longer fits, once more for all of it. */
async function whole<T>(kind: Kind, ask: (base: string) => Promise<unknown>): Promise<T> { return unpack<T>(kind, await ask(holds(kind))) ?? (unpack<T>(kind, await ask('new')) as T); }

export const api = {
  journalImage: (id: string) => request<{ url:string; mime:string; expiresIn:number }>('GET','journal-images',{ id }),
  journalImageUpload: (entryId:string,image:string,thumbnail:string) => request<{ id:string }>('POST','journal-images',{}, { entryId,image,thumbnail }),
  /** APEX 2.11 – the Obelisk: status (players: their characters; GM: everyone, trials and alerts) and actions. */
  obelisk: () => request<ObeliskStatus>('GET', 'obelisk'),
  /** APEX 2.13 – GM: the campaign's colours and fonts for everybody. */
  saveTheme: (theme: import('../ui/theme').UiTheme) => request<{ ok: boolean }>('POST', 'theme', {}, theme),
  /** APEX 2.12 – downtime: status (GM: everything; players: their hideout) and actions (start/end, chest, hideout). */
  /** APEX 3.8 – levels: the GM's overview and gifts, a player's requests. */
  partyLevel: () => request<PartyLevelStatus>('GET', 'party-level'),
  partyLevelAction: (input: Record<string, unknown>) => request<{ ok?: boolean; message?: string }>('POST', 'party-level', {}, input),
  /** APEX 3.9 – resting: the heroes as they stand; vote, grant, give back. */
  rest: () => request<RestStatus>('GET', 'rest'),
  restAction: (input: Record<string, unknown>) => request<{ ok?: boolean; message?: string }>('POST', 'rest', {}, input),
  /** APEX 4.3 – the heroes of a player, quills, the Hall of Heroes. */
  heroes: () => request<HeroesStatus>('GET', 'heroes'),
  heroesAction: (input: Record<string, unknown>) => request<{ ok?: boolean; message?: string; rolls?: number[][]; tokenId?: string; roll?: number; hero?: InspectedHero }>('POST', 'heroes', {}, input, { timeoutMs: 45_000 }),
  downtime: () => request<DowntimeStatus>('GET', 'downtime'),
  downtimeAction: (input: Record<string, unknown>) => request<{ ok?: boolean; message?: string }>('POST', 'downtime', {}, input, { timeoutMs: 45_000 }),
  obeliskAction: (input: Record<string, unknown>) => request<ObeliskReply>('POST', 'obelisk', {}, input, { timeoutMs: 30_000 }),
  sanctuary: () => request<import('../server/sanctuary').SanctuarySettings>('GET', 'sanctuary'),
  sanctuarySave: (settings: import('../server/sanctuary').SanctuarySettings) => request<import('../server/sanctuary').SanctuarySettings>('POST', 'sanctuary', {}, settings),
  sceneTravelState: (sceneId: string) => request<import('../server/sceneTravel').TravelSnapshot>('GET', 'scene-travel', { sceneId }),
  sceneTravelAction: (input: Record<string, unknown>) => request<{ ok: boolean; error?: string }>('POST', 'scene-travel', {}, input),
  /** Scene time and initiative: endTurn (players: own turn), startInitiative / endInitiative / clock (GM). */
  /** APEX 3.7 – the rules library (cached by online/rules.ts). */
  rules: <T>(query: Record<string, string | undefined>) => request<T>('GET', 'rules', query),
  rulesWrite: <T>(body: unknown) => request<T>('POST', 'rules', {}, body),
  sceneTurn: (input: Record<string, unknown>) => sceneCall('scene-turn', input),
  sceneMove: (input: Record<string, unknown>) => sceneCall('scene-motion', input),
  playerScenePreview: (player: string) => request<import('../server/sceneRuntime').SceneSnapshot>('GET', 'scene-runtime', { player }),
  sceneFocus: (sceneId: string, view?: string, storey = 0) => whole<import('../server/sceneRuntime').SceneSnapshot>('focus', (base) => request('GET', 'scene-runtime', { focus: sceneId, base, ...(view && view !== 'all' ? { view } : {}), ...(storey ? { storey: String(storey) } : {}) })),
  mapImage: (id: string, thumbnail = false) => request<{ url: string; expiresIn: number }>('GET', 'scene-assets', { id, thumbnail: thumbnail ? '1' : undefined }),
  mapUpload: (sceneId: string, audience: 'gm' | 'players', image: string, thumbnail: string) => request<{ id: string; width: number; height: number }>('POST', 'scene-assets', {}, { sceneId, audience, image, thumbnail }, { timeoutMs: 30_000 }),
  scenePlayers: () => request<{ players: { userId: string; name: string; tokenIds: string[]; sceneId: string | null; revision: number; inheritedArena: boolean; joined?: boolean }[] }>('GET', 'scene-runtime'),
  sceneMotionState: (sceneId: string, tokenId: string) => request<import('../server/sceneMotion').MotionSnapshot>('GET', 'scene-motion', { sceneId, tokenId }),
  sceneAssign: (sceneId: string | null, targets: { userId: string; revision: number }[], requestId: string) => request<{ ok: boolean; error?: string }>('POST', 'scene-runtime', {}, { sceneId, targets, requestId }),
  sceneAction: (id: string, revision: number, action: string, fields: Record<string, unknown> = {}) => request<{ scene: import('../server/scenes').SceneDefinition }>('POST', 'scenes', {}, { ...fields, id, revision, action }),
  journalList: (offset = 0, mine = false, filters:import('../server/journals').JournalFilters={}) => request<{ entries: import('../server/journals').JournalEntry[]; nextOffset: number | null; ownerId: string }>('GET', 'journal', { offset: String(offset), mine: mine ? '1' : undefined, ...filters }),
  journalBacklinks: (id: string, offset = 0) => request<{ entries: import('../server/journals').JournalEntry[]; nextOffset: number | null }>('GET', 'journal', { backlinks: id, offset: String(offset) }),
  journalRead: (id: string) => request<{ entry: import('../server/journals').JournalEntry }>('GET', 'journal', { id }),
  journalSave: (id: string, version: number, entry: import('../server/journals').JournalDraft) => request<{ entry: import('../server/journals').JournalEntry }>('POST', 'journal', {}, { action: 'save', id, version, entry }),
  journalDelete: (id: string, version: number) => request<{ deleted: boolean }>('POST', 'journal', {}, { action: 'delete', id, version }),
  sceneList: (offset=0,filters:import('../server/scenes').SceneFilters={}) => request<{scenes:import('../server/scenes').SceneSummary[];nextOffset:number|null}>('GET','scenes',{offset:String(offset),category:filters.category,search:filters.search,archived:filters.archived===undefined?undefined:filters.archived?'1':'0',sort:filters.sort}),
  scenePreview: (id: string) => request<{ scene: import('../server/scenes').SceneDefinition }>('GET', 'scenes', { id }),
  kenneyPreview: (sceneId: string) => request<{ assets: { ground: string; tree: string; bush: string }; expiresIn: number }>('GET', 'kenney-preview', { sceneId }),
  sceneCreate: (name: string, category: import('../server/scenes').SceneCategory, template?: string) => request<{ scene: import('../server/scenes').SceneDefinition }>('POST', 'scenes', {}, { name, category, template }),
  login: (username: string, password: string) => request<{ ok: true; profile: string }>('POST', 'login', {}, { username, password }),
  setup: (code: string, password: string) => request<{ ok: true; profile: string }>('POST', 'setup', {}, { code, password }),
  logout: () => request<{ ok: true }>('POST', 'logout', {}, {}),
  changePassword: (current: string, next: string) => request<{ ok: true }>('POST', 'password', {}, { current, next }),
  health: () => request<import('../server/repo').HealthReport>('GET', 'health'),
  ping: (campaign: string, signal?: AbortSignal) => request<{ version: number; syncTopic: string }>('GET', 'ping', { campaign }, undefined, { timeoutMs: 10_000, signal }),
  session: () => request<SessionInfo>('GET', 'session'),
  /** since = version the client already has → the server answers {unchanged:true} instead of the full state. */
  state: (campaign: string, as?: string, since?: number, signal?: AbortSignal, hexes?: string) =>
    whole<CampaignPayload | UnchangedPayload>('view', (base) => request('GET', 'state', { campaign, as, since: since && base !== 'new' ? String(since) : undefined, hexes: base === 'new' ? undefined : hexes, base }, undefined, { signal })),
  command: (campaignId: string, command: unknown, requestId: string, as?: string, worldId?: string | null, sceneRevision = 0) =>
    request<unknown>('POST', 'command', {}, { campaignId, command, as, requestId, sceneRevision, base: holds('view'), ...(worldId !== undefined ? { worldId } : {}) }).then((r) => unpack<CampaignPayload>('view', r) ?? api.state(campaignId, as) as Promise<CampaignPayload>),
  commandStatus: (requestId: string) =>
    request<{ state: 'ok' | 'failed' | 'pending' | 'unknown'; version: number | null; error: string | null }>('GET', 'command-status', { requestId }, undefined, { timeoutMs: 10_000 }),
  admin: <T = AdminOverview>(campaignId: string, action: Record<string, unknown>, opts?: RequestOptions) =>
    request<T>('POST', 'admin', {}, { campaignId, ...action }, opts),
  uploadPortrait: (tokenId: string, image: string) =>
    request<{ tokenId: string; portraitV: number; version: number }>('POST', 'portrait', {}, { tokenId, image }, { timeoutMs: 30_000 }),
  sheet: (tokenId: string) => request<SheetPayload>('GET', 'sheet', { token: tokenId }),
  party: () => request<{ members: PartyVital[] }>('GET', 'party'),
  saveSheet: (tokenId: string, sheet: CharacterSheet, expectedVersion: number, reason: 'edit' | 'import-merge' | 'import-replace' | 'import-levelup' = 'edit') =>
    request<SheetPayload>('POST', 'sheet', {}, { action: 'save', tokenId, sheet, expectedVersion, reason }),
  adjustSheet: (tokenId: string, target: 'hp' | 'hpTemp' | 'resource', delta: number, resourceId?: string) =>
    request<SheetPayload>('POST', 'sheet', {}, { action: 'adjust', tokenId, target, delta, resourceId }),
  sheetAbility: (tokenId: string, body: Record<string, unknown>) => request<SheetPayload>('POST', 'sheet', {}, { ...body, tokenId }),
  uploadBeastImage: (tokenId: string, formId: string, image: string) => request<{ v: number }>('POST', 'beast-image', {}, { tokenId, formId, image }, { timeoutMs: 30_000 }),
  /** APEX 0.7 – GM character archive (snapshots). */
  characterArchive: <T>(body: Record<string, unknown>) => request<T>('POST', 'character-archive', {}, body),
  /** APEX 0.7 – feedback reports (players: own + shared, GM: all). */
  feedbackList: () => request<{ feedback: import('../server/repo').FeedbackRow[] }>('GET', 'feedback'),
  feedback: <T>(body: Record<string, unknown>) => request<T>('POST', 'feedback', {}, body, { timeoutMs: 30_000 }),
};

/** APEX 2.11 – what the Obelisk op returns. */
export interface ObeliskCharacter { tokenId: string; name: string; level: number | null; record: import('../game/obelisk').ObeliskRecord & { last?: import('../server/obelisk').ObeliskResult } }
export interface ObeliskRunInfo { id: string; tokenId: string; tokenIds: string[]; tier: number; sceneId: string; startedAt: string; name: string; boss?: string; extract?: { x: number; y: number }; phase?: 'ready' | 'count'; goIn?: number; won?: boolean; party?: Array<{ userId: string; name: string; ready: boolean }> }
export interface ObeliskStatus { userId?: string; /** at the Obelisk of the group hideout: friends who stand here, too */ together?: boolean; friends?: Array<{ userId: string; name: string; tokenId: string }>; invites?: import('../game/obelisk').ObeliskInvite[]; board?: import('../game/obelisk').ObeliskTime[]; keystonesRequired: boolean; fresh?: boolean; anytime?: boolean; downtime?: boolean; characters: ObeliskCharacter[]; run?: ObeliskRunInfo | null; runs?: ObeliskRunInfo[]; alerts?: import('../game/obelisk').ObeliskAlert[]; log?: Array<{ at: string; text: string }>; max?: number }
export interface ObeliskReply extends Partial<Omit<import('../server/obelisk').ObeliskResult, 'outcome' | 'tier' | 'loot' | 'run' | 'party'>> { ok?: boolean; message?: string; run?: ObeliskRunInfo | null; outcome?: import('../server/obelisk').ObeliskResult['outcome']; tier?: number; loot?: string[]; /** the foes are beaten, the party may stay */ won?: boolean; left?: boolean; beat?: string; ai?: { idle: boolean; wait: boolean; step?: string; done: boolean } }
export interface HeroCard { tokenId: string; name: string; title: string; color: string; active: boolean; level: number | null; line: string; look: import('../game/figure').FigureLook | null; fallen?: 'dead' | 'dying' }
export type HallEntry = Omit<import('../game/heroes').FallenHero, 'token'> & { mine: boolean };
export interface HeroesStatus {
  role: 'gm' | 'player'; me: { key: string; name: string }; heroes: HeroCard[]; quills: import('../game/heroes').Quills | null; draft: { rolls: number[][]; at: string } | null; max: number;
  party: Array<{ key: string; name: string; quills: import('../game/heroes').Quills; heroes: Array<{ id: string; name: string; fallen: 'dead' | 'dying' | null; rests?: boolean }> }>;
  /** APEX 4.7 – sent away, to be called back */ void?: Array<{ id: string; name: string; color: string; look: import('../game/figure').FigureLook | null; at: string; player: string }>;
  hall: HallEntry[]; graves: import('../game/heroes').Grave[]; found: Array<{ id: string; kind: 'black' | 'white'; by: string }>;
}
/** APEX 4.9 – what somebody wears. */
export interface InspectedHero { tokenId: string; name: string; title: string; equipment?: import('../game/equipment').Equipment; inventory: import('../game/types').Item[] }
export interface RestStatus { /** GM: a fight is running where heroes stand */ fight?: boolean; heroes: Array<{ fallen?: 'dead' | 'dying'; tokenId: string; name: string; hp: { current: number; max: number } | null; slots: Array<{ level: number; current: number; max: number }>; hitDice: { die: number; total: number; left: number } }> }
export interface PartyLevelStatus { level: number; heroes: Array<{ tokenId: string; name: string; level: number | null; allowed: number | null; ask: { kind: 'level' | 'respec'; note?: string; at: number } | null; respec: number | null }> }
export interface GroupHome { /** APEX 4.4 – a guest in somebody else's hideout */ guestOf?: string; open: boolean; here: boolean; /** APEX 4.8 – has a portal of one's own */ member: boolean; members: Array<{ name: string; there: boolean; me?: boolean }>; biome?: string; variant?: string; /** the land before the last one can come back */ back?: boolean; map?: unknown }
export interface DowntimeStatus { /** APEX 4.4 – who stands at your gate */ knocks?: Array<{ id: string; name: string }>; /** APEX 3.8 */ friends?: Array<{ tokenId: string; name: string }>; group?: GroupHome; active: boolean; mode: 'road' | 'home'; presets?: Array<{ id: string; label: string }>; lands?: Array<{ id: string; label: string; icon: string }>; variants?: Array<{ id: string; label: string; icon: string }>; hideout?: (import('../game/downtime').Hideout & { map: unknown }) | null; obeliskOpen?: boolean; hideouts?: Record<string, import('../game/downtime').Hideout>; players?: Array<{ userId: string; name: string; place?: string; tokenIds: string[]; sceneId: string | null }>; campSceneId?: string; from?: Record<string, string | null> }
