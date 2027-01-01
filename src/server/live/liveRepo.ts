/**
 * Game server – the Repo in memory. Everything that belongs to the game is read and written here; the database follows in the
 * background (persister.ts). The rules of the SQL functions that used to change apex_game_states directly (movement, scene change,
 * time, travel, world change, publishing) live here, with the same checks and the same answers; none of them is called any more.
 *
 * Profiles, passwords, sessions, journals, pictures, reports and own rules are written to the database at once (they are rare and
 * nobody waits for them in a fight); what every request needs of them is held in memory as well.
 */
import type { GameState } from '../../game/types.js';
import { copyOf as copy, share } from '../fastCopy.js';
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS } from '../auth.js';
import { sheetLevel } from '../../game/progression.js';
import { WorldConflictError, type ArchiveKind, type AuthBundle, type AuthUser, type CommandLogEntry, type DeployStatus, type Member, type Profile, type Repo, type RequestReservation, type SessionRecord } from '../repo.js';
import type { LocalMotionSnapshot, MotionSnapshot, SceneMotion } from '../sceneMotion.js';
import type { RuntimeScene, SceneRuntime } from '../sceneRuntime.js';
import type { SceneCatalog, SceneDefinition, SceneSummary } from '../scenes.js';
import type { SceneTravel, TravelRecord } from '../sceneTravel.js';
import type { MapNode, SceneMap } from '../../campaign/maps.js';
import { canon, keyOf, type LiveCampaign } from './campaign.js';
import type { SceneRow } from './store.js';

type Done = { ok: boolean; error?: string };
const no = (error: string): Done => ({ ok: false, error });
/** The state as it is kept: an own copy, its hexes shared with everybody who reads. */
const keep = (s: GameState): GameState => { const own = copy(s); share(own.hexes); return own; };
const iso = () => new Date().toISOString();
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
/** apex_character_sheets_size allows 400 000 stored bytes; what passes here always fits. */
const SHEET_MAX = 390_000;

export interface LiveHost {
  campaign(id: string): LiveCampaign | undefined;
  campaigns(): LiveCampaign[];
  /** Something that devices show has changed. `now`: it must be saved at once. */
  changed(c: LiveCampaign, what: 'version' | 'sheet' | 'quiet', now: boolean, tokenId?: string): void;
  /** Everything unsaved goes to the database first (rows that other tables point at, lists that are read there). */
  sync(c: LiveCampaign): Promise<void>;
  /** Access was taken away or passwords changed. */
  revoked(): void;
  session(hash: string): SessionRecord | undefined;
  setSession(s: SessionRecord): void;
  sessions(): Iterable<SessionRecord>;
  /** Sessions of the server itself (the clock that moves enemies); they never leave the process. */
  internal(hash: string): { campaignId: string; userId: string } | undefined;
}

/** What must not get lost in a crash: a fight or trial that ends, loot, trade, gifts, levels. */
export function mustNotWait(a: GameState | null, b: GameState): boolean {
  if (!a) return true;
  const fights = (s: GameState) => Object.entries(s.sceneEncounters ?? {}).filter(([, e]) => e.status === 'active').map(([id]) => id), still = new Set(fights(b));
  if (fights(a).some((id) => !still.has(id))) return true;
  const runs = (s: GameState) => Object.values(s.obelisk?.runs ?? {}).map((r) => `${r.id}:${!!r.won}`).sort().join();
  if (runs(a) !== runs(b) || JSON.stringify(a.party) !== JSON.stringify(b.party)) return true;
  if (Object.keys(a.tokens).length !== Object.keys(b.tokens).length) return true;
  const goods = (s: GameState, id: string) => { const t = s.tokens[id]; return t?.kind === 'player' ? JSON.stringify([t.inventory, t.currency, t.stash]) : ''; };
  return Object.keys(b.tokens).some((id) => goods(a, id) !== goods(b, id));
}

export function createLiveRepo(base: Repo, host: LiveHost): Repo {
  const need = (cid: string) => { const c = host.campaign(cid); if (!c) throw new Error('unknown campaign'); return c; };
  const profileOf = (c: LiveCampaign, userId: string) => c.profiles.find((p) => p.userId === userId && p.active);
  const reloadProfiles = async (c: LiveCampaign) => { c.profiles = (await base.profiles(c.id)); };

  // ---------------------------------------------------------------- scenes
  const summary = (s: SceneRow): SceneSummary => ({ id: s.id, category: s.category as SceneSummary['category'], name: s.name, is_draft: s.is_draft, is_legacy_arena: s.is_legacy_arena, created_at: s.created_at, updated_at: s.updated_at, revision: s.revision, published_revision: s.published_revision, archived: s.archived, parent_scene_id: s.parent_scene_id, thumbnail_asset_id: s.thumbnail_asset_id, hex: (s.metadata?.hex ?? null) as SceneSummary['hex'], palette: (s.metadata?.palette ?? null) as SceneSummary['palette'] });
  const definition = (s: SceneRow): SceneDefinition => { const { hex: _h, palette: _p, ...rest } = summary(s); void _h; void _p; return copy({ ...rest, metadata: s.metadata, published_metadata: s.published_metadata }) as SceneDefinition; };
  const sceneCatalog: SceneCatalog = {
    list: async (cid, offset, f = {}) => {
      const text = f.search?.toLowerCase();
      const rows = [...need(cid).scenes.values()].filter((s) => (!f.category || s.category === f.category) && (f.archived === undefined || s.archived === f.archived) && (!text || s.name.toLowerCase().includes(text)));
      rows.sort((a, b) => (f.sort === 'name' ? a.name.localeCompare(b.name) : Date.parse(b.updated_at) - Date.parse(a.updated_at)) || (a.id < b.id ? -1 : 1));
      return copy(rows.slice(offset, offset + 50).map(summary));
    },
    get: async (cid, id) => { const s = need(cid).scenes.get(id); return s ? definition(s) : null; },
    create: async (cid, scene) => {
      const c = need(cid), now = iso(); if (!scene.name.trim() || scene.name.length > 120) throw new Error('scene create: invalid name');
      const row: SceneRow = { id: crypto.randomUUID(), category: scene.category, name: scene.name, parent_scene_id: null, thumbnail_asset_id: null, metadata: {}, is_draft: true, is_legacy_arena: false, created_at: now, updated_at: now, revision: 1, published_revision: 0, archived: false, published_metadata: null };
      c.scenes.set(row.id, row); c.touch('scenes', row.id); host.changed(c, 'quiet', false); return definition(row);
    },
    // apex_update_scene + the triggers that protect assigned scenes and announce a publication
    update: async (cid, id, revision, patch) => {
      const c = need(cid), old = c.scenes.get(id); if (!old || old.revision !== revision) return null;
      const p = copy(patch), next: SceneRow = { ...old, revision: old.revision + 1, updated_at: iso() };
      if ('name' in p) next.name = p.name as string;
      if ('metadata' in p) next.metadata = p.metadata as SceneRow['metadata'];
      if ('published_metadata' in p) { next.published_metadata = p.published_metadata; next.published_revision = old.published_revision + 1; }
      if ('is_draft' in p) next.is_draft = p.is_draft as boolean;
      if ('archived' in p) next.archived = p.archived as boolean;
      if ('parent_scene_id' in p) next.parent_scene_id = (p.parent_scene_id as string | null) ?? null;
      if ('thumbnail_asset_id' in p) next.thumbnail_asset_id = (p.thumbnail_asset_id as string | null) ?? null;
      if (typeof next.name !== 'string' || !next.name.trim() || next.name.length > 120 || !next.metadata || typeof next.metadata !== 'object' || Array.isArray(next.metadata)) throw new Error('scene update: invalid scene');
      if (next.parent_scene_id && !c.scenes.has(next.parent_scene_id)) throw new Error('scene update: unknown parent scene');
      if (old.is_legacy_arena && next.is_draft) throw new Error('scene update: the Arena cannot be a draft');
      if (next.archived && !old.archived && [...c.assignments.values()].some((a) => a.scene_id === id)) throw new Error('scene update: Return assigned players to Sanctuary before archiving.');
      c.scenes.set(id, next); c.touch('scenes', id);
      const told = next.published_revision !== old.published_revision || next.name !== old.name || next.archived !== old.archived;
      if (told && c.state) c.bump(null);
      host.changed(c, told ? 'version' : 'quiet', false); return definition(next);
    },
  };

  const sceneRuntime: SceneRuntime = {
    assignments: async (cid) => copy([...need(cid).assignments.values()].slice(0, 100)),
    assignment: async (cid, userId) => copy(need(cid).assignments.get(userId) ?? null),
    scene: async (cid, id) => {
      const s = need(cid).scenes.get(id); if (!s) return null;
      return copy({ id: s.id, name: s.name, category: s.category, revision: s.published_revision, published_revision: s.published_revision, is_draft: s.is_draft, is_legacy_arena: s.is_legacy_arena, archived: s.archived, published_metadata: s.published_metadata }) as RuntimeScene;
    },
    // apex_assign_scene
    transition: async (user, sceneId, targets, requestId) => {
      const c = need(user.campaignId); if (profileOf(c, user.id)?.role !== 'gm') return no('GM permission required.');
      if (!c.state) return no('Campaign is not initialized.');
      const payload = { scene: sceneId, targets }, was = c.transitions.get(requestId);
      if (was) return was.actor_id === user.id && canon(was.payload) === canon(payload) ? { ok: true } : no('Request ID already used.');
      if (!Array.isArray(targets) || targets.length < 1 || targets.length > 100) return no('Invalid selection.');
      if (new Set(targets.map((t) => t.userId)).size !== targets.length) return no('Duplicate player.');
      let spawn: { x: number; y: number } | null = null;
      if (sceneId !== null) {
        const s = c.scenes.get(sceneId); if (!s || s.is_draft || s.archived) return no('Destination is unavailable.');
        if (!s.is_legacy_arena) {
          if (!s.published_metadata) return no('Destination has no published map.');
          spawn = (s.published_metadata as SceneMap).nodes?.find((n) => n.kind === 'spawn') ?? null; if (!spawn) return no('Publish a valid spawn point first.');
        }
      }
      for (const t of targets) {
        const p = profileOf(c, t.userId); if (p?.role !== 'player' || !c.members.some((m) => m.userId === t.userId && m.role === 'player')) return no('Player is not active in this campaign.');
        if ((c.assignments.get(t.userId)?.revision ?? 0) !== t.revision) return no('Player assignment changed. Refresh the selection.');
      }
      for (const t of targets) { c.assignments.set(t.userId, { user_id: t.userId, scene_id: sceneId, revision: (c.assignments.get(t.userId)?.revision ?? 0) + 1, spawn_x: spawn?.x ?? null, spawn_y: spawn?.y ?? null }); c.touch('assignments', t.userId); }
      const row = { request_id: requestId, actor_id: user.id, payload: copy(payload) }; c.transitions.set(requestId, row); c.append('transitions', row);
      c.bump(user.id); host.changed(c, 'version', false); return { ok: true };
    },
  };

  // ---------------------------------------------------------------- movement
  /** A request id of a scene action counts once; the same one again is only confirmed. */
  const repeated = (c: LiveCampaign, requestId: string, actor: string, payload: unknown): Done | null => { const was = c.actions.get(requestId); if (!was) return null; const same = was.actor_id === actor && canon(was.payload) === canon(payload); return same ? { ok: true } : no('Request ID already used.'); };
  const acted = (c: LiveCampaign, requestId: string, actor: string, payload: unknown) => { const row = { request_id: requestId, actor_id: actor, payload: copy(payload) }; c.actions.set(requestId, row); c.append('actions', row); };
  const ownerOf = (c: LiveCampaign, tokenId: string) => { const p = c.profiles.find((x) => x.role === 'player' && x.tokenIds.includes(tokenId)); return p && c.members.some((m) => m.userId === p.userId) ? p : undefined; };
  const learn = (c: LiveCampaign, sceneId: string, userId: string, nodes: MapNode[]) => {
    const key = keyOf(sceneId, userId), old = c.exploration.get(key); if (old && !nodes.length) return;
    c.exploration.set(key, { scene_id: sceneId, user_id: userId, known_nodes: { ...old?.known_nodes, ...Object.fromEntries(nodes.map((n) => [n.id, copy(n)])) } }); c.touch('exploration', key);
  };
  const see = (c: LiveCampaign, sceneId: string, userId: string, seen: string[]) => {
    const key = keyOf(sceneId, userId), old = c.vision.get(key), fresh = old ? seen.filter((h) => !old.hexes.has(h)) : seen; if (old && !fresh.length) return;
    const row = old ?? { scene_id: sceneId, user_id: userId, hexes: new Set<string>() }; for (const h of fresh) row.hexes.add(h); c.vision.set(key, row); c.touch('vision', key);
  };
  /** The checks that every movement has in common; a text: refused. */
  const mayMove = (c: LiveCampaign, user: AuthUser, v: Record<string, unknown>): { profile: Profile; scene: SceneRow; tokenId: string; key: string; version: number } | Done => {
    const profile = profileOf(c, user.id); if (!profile) return no('Profile unavailable.');
    if (!c.state) return no('Campaign unavailable.');
    const was = repeated(c, v.requestId as string, user.id, v); if (was) return was;
    const tokenId = v.tokenId as string, gm = profile.role === 'gm';
    if (!c.state.tokens[tokenId]) return no('Character unavailable.');
    if (!gm && (!profile.tokenIds.includes(tokenId) || v.action !== 'move')) return no('Character is not controlled by you.');
    const scene = c.scenes.get(v.sceneId as string), map = scene?.published_metadata as SceneMap | null | undefined;
    if (!scene || !map || scene.is_legacy_arena || scene.archived || scene.is_draft || !['battle', 'region'].includes(scene.category) || scene.published_revision !== v.sceneRevision) return no('Scene changed.');
    if (!gm) { const a = c.assignments.get(user.id); if (!a || a.scene_id !== scene.id || a.revision !== v.assignmentRevision) return no('Assignment changed.'); }
    const x = v.x as number, y = v.y as number; if (!(x >= 0 && x <= map.width && y >= 0 && y <= map.height)) return no('Invalid position.');
    const key = keyOf(scene.id, tokenId), version = c.tokens.get(key)?.version ?? 0; if (version !== v.tokenVersion) return no('Token changed.');
    return { profile, scene, tokenId, key, version };
  };
  const put = (c: LiveCampaign, m: { scene: SceneRow; tokenId: string; key: string; version: number }, v: Record<string, unknown>) => { c.tokens.set(m.key, { scene_id: m.scene.id, token_id: m.tokenId, x: v.x as number, y: v.y as number, version: m.version + 1 }); c.touch('tokens', m.key); };
  const budget = (c: LiveCampaign, id: string) => c.budgets.get(id) ?? { token_id: id, tactical_spent: 0, region_spent: 0 };

  const sceneMotion: SceneMotion = {
    localSnapshot: async (cid, sceneId, userId, ids): Promise<LocalMotionSnapshot> => {
      const c = need(cid), key = keyOf(sceneId, userId);
      const tokens = ids.flatMap((id) => { const k = keyOf(sceneId, id), t = c.tokens.get(k), l = c.ledgers.get(k); return t ? [{ tokenId: id, x: t.x, y: t.y, version: t.version, epoch: l?.epoch ?? null, spent: l?.spent ?? 0 }] : []; });
      return { tokens, known: copy(Object.values(c.exploration.get(key)?.known_nodes ?? {})) as MapNode[], seen: [...(c.vision.get(key)?.hexes ?? [])] };
    },
    snapshot: async (cid, sceneId, userId, ids): Promise<MotionSnapshot> => {
      const c = need(cid), spent = (id: string) => { const b = budget(c, id); return { tacticalSpent: b.tactical_spent, regionSpent: b.region_spent }; };
      return {
        tokens: ids.flatMap((id) => { const t = c.tokens.get(keyOf(sceneId, id)); return t ? [{ tokenId: id, x: t.x, y: t.y, version: t.version, ...spent(id) }] : []; }),
        round: c.clock.round_epoch, hour: c.clock.hour_epoch,
        known: copy(Object.values(c.exploration.get(keyOf(sceneId, userId))?.known_nodes ?? {})) as MapNode[],
        budgets: Object.fromEntries(ids.filter((id) => c.budgets.has(id)).map((id) => [id, spent(id)])),
      };
    },
    rememberVision: async (cid, sceneId, userId, seen) => {
      const c = need(cid); if (!c.scenes.has(sceneId) || !c.members.some((m) => m.userId === userId)) return;
      see(c, sceneId, userId, seen); host.changed(c, 'quiet', false);
    },
    // apex_write_scene_motion_v3
    localWrite: async (user, v, cost, allowance, epoch, discovered, seen) => {
      const c = need(user.campaignId), m = mayMove(c, user, v); if ('ok' in m) return m;
      const s = c.state!, gm = m.profile.role === 'gm';
      if (v.action !== 'place') {
        const fight = s.sceneEncounters?.[m.scene.id];
        if (m.scene.category === 'region') { if (epoch !== `d:${s.sceneClocks?.[m.scene.id]?.day ?? 1}`) return no('The scene day changed. Refresh before moving.'); }
        else if (epoch === 'free') { if (fight?.status === 'active') return no('Initiative started. Wait for your turn.'); }
        else {
          if (fight?.status !== 'active' || epoch !== `t:${fight.id}:${fight.turnSerial ?? 0}`) return no('The turn changed. Refresh before moving.');
          if (!gm) {
            // characters that follow each other in the order act together; whoever ended its part waits for the next round
            let ok = false;
            for (let i = fight.turnIndex; i < fight.participants.length && fight.participants[i].tokenId; i++) if (fight.participants[i].tokenId === m.tokenId && !fight.blockDone?.includes(`pc-${m.tokenId}`)) ok = true;
            if (!ok) return no('It is not your turn.');
          }
        }
        const l = c.ledgers.get(m.key), spent = l?.epoch === epoch ? l.spent : 0;
        if (!(cost > 0) || cost > 1_000_000 || !(allowance >= 0) || spent + cost > allowance + 0.000001) return no('Movement exceeds what is left this turn or day.');
        c.ledgers.set(m.key, { scene_id: m.scene.id, token_id: m.tokenId, epoch, spent: spent + cost }); c.touch('ledgers', m.key);
      }
      put(c, m, v);
      const owner = ownerOf(c, m.tokenId); if (owner) { learn(c, m.scene.id, owner.userId, discovered ?? []); see(c, m.scene.id, owner.userId, seen ?? []); }
      acted(c, v.requestId as string, user.id, v); c.bump(user.id); host.changed(c, 'version', false); return { ok: true };
    },
    // apex_write_scene_motion (the older budgets per campaign)
    write: async (user, v, cost, discovered) => {
      const c = need(user.campaignId), m = mayMove(c, user, v); if ('ok' in m) return m;
      const t = c.state!.tokens[m.tokenId], battle = m.scene.category === 'battle', b = { ...budget(c, m.tokenId) };
      const allowance = ((t.speedFt ?? 30) * (battle ? 1 : 600 / 5280)) / (t.sneaking ? 2 : 1), spent = battle ? b.tactical_spent : b.region_spent;
      if (v.action !== 'place') {
        if ((battle ? c.clock.round_epoch : c.clock.hour_epoch) !== v.epoch || !(cost > 0) || cost > 1_000_000 || spent + cost > allowance + 0.000001) return no('Movement exceeds the remaining interval budget or the interval changed.');
        if (battle) b.tactical_spent += cost; else b.region_spent += cost;
        c.budgets.set(m.tokenId, b); c.touch('budgets', m.tokenId);
      }
      put(c, m, v);
      const owner = ownerOf(c, m.tokenId); if (owner) learn(c, m.scene.id, owner.userId, discovered ?? []);
      acted(c, v.requestId as string, user.id, v); c.bump(user.id); host.changed(c, 'version', false); return { ok: true };
    },
    // apex_advance_scene_interval
    advance: async (user, interval, expected, requestId) => {
      const c = need(user.campaignId); if (profileOf(c, user.id)?.role !== 'gm') return no('GM permission required.');
      if (!c.state) return no('Campaign unavailable.');
      const payload = { action: 'advance', interval, expected }, was = repeated(c, requestId, user.id, payload); if (was) return was;
      if (interval !== 'round' && interval !== 'hour') return no('Invalid interval.');
      if ((interval === 'round' ? c.clock.round_epoch : c.clock.hour_epoch) !== expected) return no('Movement interval already advanced.');
      if (interval === 'round') c.clock.round_epoch++; else c.clock.hour_epoch++; c.touch('clocks', 'one');
      for (const [id, b] of c.budgets) { c.budgets.set(id, interval === 'round' ? { ...b, tactical_spent: 0 } : { ...b, region_spent: 0 }); c.touch('budgets', id); }
      acted(c, requestId, user.id, payload); c.bump(user.id); host.changed(c, 'version', false); return { ok: true };
    },
  };

  // ---------------------------------------------------------------- travel on the world map (apex_world_travel_action)
  const sceneTravel: SceneTravel = {
    snapshot: async (user, sceneId) => {
      const c = need(user.campaignId), at = c.locations.get(sceneId);
      const rows = [...c.travel.values()].filter((t) => t.scene_id === sceneId && (user.role === 'gm' || t.proposed_by === user.id || t.status === 'traveling' || t.status === 'complete')).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || (a.id < b.id ? -1 : 1)).slice(0, 50);
      return { partyNode: at?.node_id ?? null, revision: at?.revision ?? 0, proposals: rows.map(({ scene_id: _s, created_at: _c, ...t }) => ({ ...t, proposed_by: user.role === 'gm' || t.proposed_by === user.id ? t.proposed_by : '' }) as TravelRecord) };
    },
    action: async (user, sceneId, v) => {
      const c = need(user.campaignId), profile = profileOf(c, user.id), action = v.action, gm = profile?.role === 'gm';
      if (!profile) return no('Profile unavailable.');
      if (!gm && action !== 'propose') return no('GM permission required.');
      if (!c.state) return no('Campaign unavailable.');
      const payload = { ...v, sceneId }, was = repeated(c, v.requestId as string, user.id, payload); if (was) return was;
      const s = c.scenes.get(sceneId), map = s?.published_metadata as SceneMap | null | undefined;
      if (!s || !map || s.category !== 'world' || s.is_draft || s.archived || s.published_revision !== v.sceneRevision) return no('World scene changed.');
      if (!gm) { const a = c.assignments.get(user.id); if (a?.scene_id !== sceneId || a.revision !== v.assignmentRevision) return no('Assignment changed.'); }
      const at = c.locations.get(sceneId), under = [...c.travel.values()].some((t) => t.scene_id === sceneId && t.status === 'traveling');
      const arrive = (node: string) => { c.locations.set(sceneId, { scene_id: sceneId, node_id: node, revision: (c.locations.get(sceneId)?.revision ?? 0) + 1 }); c.touch('locations', sceneId); };
      if ((action === 'locate' || action === 'propose') && (at?.revision ?? 0) !== v.partyRevision) return no('Party location changed.');
      if (action === 'locate') {
        if (!map.nodes.some((n) => n.id === v.nodeId && n.kind === 'location')) return no('Choose a location node.');
        if (under) return no('Cancel or complete the current journey first.');
        arrive(v.nodeId as string);
      } else if (action === 'propose') {
        if (!at) return no('The GM must set the party location first.');
        if (under) return no('The party is already traveling.');
        const route = map.routes.find((r) => r.id === v.routeId && r.visible); if (!route || (at.node_id !== route.from && at.node_id !== route.to)) return no('Route unavailable.');
        const to = at.node_id === route.from ? route.to : route.from, known = c.exploration.get(keyOf(sceneId, user.id))?.known_nodes ?? {};
        if (![at.node_id, to].every((id) => map.nodes.some((n) => n.id === id && (n.visible || id in known)))) return no('Destination is not known or accessible.');
        const id = v.requestId as string; c.travel.set(id, { scene_id: sceneId, id, proposed_by: user.id, from_node: at.node_id, to_node: to, route_id: route.id, total_hours: route.hours, elapsed_hours: 0, status: 'proposed', version: 1, scene_revision: s.published_revision, created_at: iso() }); c.touch('travel', id);
      } else if (action === 'confirm' || action === 'progress' || action === 'cancel') {
        const old = c.travel.get(v.proposalId as string); if (!old || old.scene_id !== sceneId || old.version !== v.version) return no('Journey changed.');
        const j = { ...old, version: old.version + 1 };
        if (action === 'confirm') {
          if (j.status !== 'proposed' || j.scene_revision !== s.published_revision || at?.node_id !== j.from_node) return no('Proposal is no longer valid.');
          if (under) return no('Another journey is already active.');
          j.status = j.total_hours === 0 ? 'complete' : 'traveling';
        } else if (action === 'progress') {
          const hours = v.hours as number; if (j.status !== 'traveling' || j.scene_revision !== s.published_revision || !(hours > 0)) return no('Journey is not active or the world map changed.');
          j.elapsed_hours = Math.min(j.total_hours, j.elapsed_hours + hours); if (j.elapsed_hours >= j.total_hours) j.status = 'complete';
        } else { if (j.status !== 'proposed' && j.status !== 'traveling') return no('Journey already finished.'); j.status = 'cancelled'; }
        c.travel.set(j.id, j); c.touch('travel', j.id); if (j.status === 'complete') arrive(j.to_node);
      } else return no('Unknown travel action.');
      acted(c, v.requestId as string, user.id, payload); c.bump(user.id); host.changed(c, 'version', false); return { ok: true };
    },
  };

  // ---------------------------------------------------------------- worlds
  const archiveRow = (c: LiveCampaign, a: { name: string; description: string; kind: ArchiveKind }, by: string) => {
    const s = c.state!, int = (v: unknown) => (Number.isSafeInteger(v) ? v : null);
    return { id: crypto.randomUUID(), name: (a.name.trim() || 'Archived world').slice(0, 120), description: a.description.slice(0, 2000), kind: a.kind, state: copy(s), state_version: c.version, world_id: s.world?.id ?? null, world_name: s.world?.name ?? null, seed: int(s.config.seed), radius: int(s.config.mapRadius), day: int(s.day), phase: s.phase, created_by: by, created_at: iso() };
  };
  const sheetsOf = (cid: string, field: 'hitPoints' | 'details') => Object.fromEntries([...need(cid).sheets].map(([id, s]) => [id, copy((s.data as Record<string, unknown> | null)?.[field] ?? null)]));
  let deploy: { at: number; status: DeployStatus } | null = null, asking: Promise<DeployStatus> | null = null;
  const askDeploy = () => (asking ??= base.deployStatus().then((status) => { deploy = { at: Date.now(), status }; return status; }).finally(() => { asking = null; }));

  const bundle = (s: SessionRecord, c: LiveCampaign): AuthBundle | null => { const p = c.profiles.find((x) => x.key === s.profileKey); return p ? { session: { ...s }, profile: { ...p, tokenIds: [...p.tokenIds] }, passwordSet: c.credentials.has(p.key), campaign: { name: c.name, syncTopic: c.syncTopic } } : null; };

  const own: Partial<Repo> = {
    sceneCatalog, sceneRuntime, sceneMotion, sceneTravel,
    warm: undefined,
    stateWarm: () => true,

    // ---- identity (held in memory, written at once)
    profiles: async (cid) => (cid ? [need(cid)] : host.campaigns()).flatMap((c) => c.profiles.map((p) => ({ ...p, tokenIds: [...p.tokenIds] }))),
    updateProfile: async (cid, key, patch) => { await base.updateProfile(cid, key, patch); const c = need(cid); c.profiles = c.profiles.map((p) => (p.key === key ? { ...p, ...copy(patch) } : p)); host.revoked(); },
    createProfile: async (cid, p) => { await base.createProfile(cid, p); await reloadProfiles(need(cid)); },
    setCredential: async (cid, key, hash, by) => { const c = need(cid); if (hash === null) { c.credentials.delete(key); host.revoked(); } await base.setCredential(cid, key, hash, by); if (hash !== null) c.credentials.add(key); },
    createSession: async (s) => { await base.createSession(s); const now = iso(); host.setSession({ tokenHash: s.tokenHash, campaignId: s.campaignId, profileKey: s.profileKey, userId: s.userId, expiresAt: s.expiresAt, createdAt: now, lastSeenAt: now, revokedAt: null }); },
    session: async (hash) => { const s = host.session(hash) ?? (await base.session(hash)); if (s) host.setSession(s); return s ? { ...s } : null; },
    authBundle: async (hash) => {
      const inner = host.internal(hash);
      if (inner) { const c = need(inner.campaignId), p = c.profiles.find((x) => x.userId === inner.userId), now = iso(); return p ? { session: { tokenHash: hash, campaignId: c.id, profileKey: p.key, userId: p.userId, createdAt: now, lastSeenAt: now, expiresAt: now, revokedAt: null }, profile: { ...p, tokenIds: [...p.tokenIds] }, passwordSet: true, campaign: { name: c.name, syncTopic: c.syncTopic } } : null; }
      let s = host.session(hash); if (!s) { s = (await base.session(hash)) ?? undefined; if (!s) return null; host.setSession(s); }
      const now = Date.now(), born = Date.parse(s.createdAt), c = host.campaign(s.campaignId);
      if (!c || s.revokedAt || Date.parse(s.expiresAt) <= now || born + SESSION_ABSOLUTE_MS <= now) return null;
      const b = bundle(s, c);
      if (now - Date.parse(s.lastSeenAt) > 30_000) {
        s.lastSeenAt = new Date(now).toISOString(); s.expiresAt = new Date(Math.min(now + SESSION_IDLE_MS, born + SESSION_ABSOLUTE_MS)).toISOString();
        c.sessions.set(hash, { token_hash: hash, last_seen_at: s.lastSeenAt, expires_at: s.expiresAt }); c.touch('sessions', hash); host.changed(c, 'quiet', false);
      }
      return b;
    },
    revokeSession: async (hash) => { const s = host.session(hash); if (s) s.revokedAt ??= iso(); host.revoked(); await base.revokeSession(hash); },
    revokeProfileSessions: async (cid, key, except) => { for (const s of host.sessions()) if (s.campaignId === cid && s.profileKey === key && s.tokenHash !== except) s.revokedAt ??= iso(); host.revoked(); return base.revokeProfileSessions(cid, key, except); },
    syncTopic: async (cid) => need(cid).syncTopic,
    rotateSyncTopic: async (cid) => { await base.rotateSyncTopic(cid); need(cid).syncTopic = await base.syncTopic(cid); },
    campaignsById: async (ids) => host.campaigns().filter((c) => ids.includes(c.id)).map(({ id, slug, name }) => ({ id, slug, name })),
    members: async (cid) => copy(need(cid).members),
    upsertMember: async (m: Member) => {
      await base.upsertMember(m); const c = need(m.campaignId); c.members = [...c.members.filter((x) => x.userId !== m.userId), { ...m }];
      // the trigger of the database does the same: a new player waits in the Sanctuary
      if (m.role === 'player' && !c.assignments.has(m.userId)) c.assignments.set(m.userId, { user_id: m.userId, scene_id: null, revision: 0, spawn_x: null, spawn_y: null });
    },
    // the schema does not change while the server runs, and a slow database must not stop the game for this question
    deployStatus: async () => { if (!deploy) return askDeploy(); if (Date.now() - deploy.at > 60_000) void askDeploy().catch(() => undefined); return deploy.status; },

    // ---- state
    loadState: async (cid) => { const c = need(cid); return c.state ? { state: copy(c.state), version: c.version } : null; },
    stateVersion: async (cid) => { const c = need(cid); return c.state ? c.version : null; },
    saveState: async (cid, state, expected, by) => {
      const c = need(cid); if (!c.state || c.version !== expected) return null;
      const now = mustNotWait(c.state, state), v = c.bump(by, keep(state)); host.changed(c, 'version', now); return v;
    },
    replaceState: async (cid, state, by) => { const c = need(cid), v = c.bump(by, keep(state), true); host.changed(c, 'version', true); return v; },
    // apex_world_transition
    worldTransition: async (cid, expected, next, archive, by) => {
      const c = need(cid); if (!c.state) throw new Error('world transition: apex:no_world');
      if (expected !== null && c.version !== expected) throw new WorldConflictError();
      const row = archiveRow(c, archive, by); c.append('archives', row);
      if (next) c.bump(by, keep(next), true);
      host.changed(c, next ? 'version' : 'quiet', true); return { archiveId: row.id, version: c.version };
    },
    listArchives: async (cid) => { await host.sync(need(cid)); return base.listArchives(cid); },
    loadArchive: async (cid, id) => { await host.sync(need(cid)); return base.loadArchive(cid, id); },
    createSnapshot: async (cid, state, version, label, by) => { const c = need(cid); c.append('snapshots', { version, label, state: copy(state), created_by: by, created_at: iso() }); host.changed(c, 'quiet', false); },
    pruneSnapshots: async (cid, keep) => { const c = need(cid); c.prune(keep); host.changed(c, 'quiet', false); },
    listSnapshots: async (cid, limit) => { await host.sync(need(cid)); return base.listSnapshots(cid, limit); },
    loadSnapshot: async (cid, id) => { await host.sync(need(cid)); return base.loadSnapshot(cid, id); },

    // ---- sheets
    loadSheet: async (cid, id) => copy(need(cid).sheets.get(id) ?? null),
    loadSheetVitals: async (cid) => sheetsOf(cid, 'hitPoints'),
    loadSheetDetails: async (cid) => sheetsOf(cid, 'details'),
    saveSheet: async (cid, id, data, expected, by) => {
      const c = need(cid), old = c.sheets.get(id); if ((old?.version ?? 0) !== expected) return null;
      if (!/^[A-Za-z0-9_.-]{1,64}$/.test(id) || JSON.stringify(data).length > SHEET_MAX) throw new Error('save sheet: the sheet is too large');
      c.sheets.set(id, { data: copy(data), version: expected + 1, updatedAt: iso(), updatedBy: by }); c.touch('sheets', id);
      const level = (d: unknown) => { const l = (d as { details?: unknown } | null)?.details; return Array.isArray(l) ? sheetLevel({ details: l }) : null; };
      host.changed(c, 'sheet', level(old?.data) !== level(data), id); return expected + 1;
    },
    backupSheet: async (cid, id, data, version, reason, by) => { const c = need(cid); c.append('backups', { token_id: id, data: copy(data), version, reason, created_by: by, created_at: iso() }); host.changed(c, 'quiet', false); },
    listSheetBackups: async (cid, id, limit) => { await host.sync(need(cid)); return base.listSheetBackups(cid, id, limit); },
    loadSheetBackup: async (cid, id) => { await host.sync(need(cid)); return base.loadSheetBackup(cid, id); },

    // ---- commands: a request id and what it changed are saved together, so a retry after a crash is always right
    logCommand: async (e: CommandLogEntry) => { const c = need(e.campaignId); c.record({ user_id: e.userId, role: e.role, command: copy(e.command), ok: e.ok, error: e.error ?? null, version: e.version ?? null, request_id: null, created_at: iso() }); host.changed(c, 'quiet', false); },
    reserveRequest: async (e): Promise<RequestReservation> => {
      const c = need(e.campaignId), was = c.requests.get(e.requestId); if (was) return { kind: 'existing', ...was };
      c.requests.set(e.requestId, { state: 'pending', version: null, error: null }); c.reserved.set(e.requestId, { user_id: e.userId, role: e.role, command: copy(e.command), request_id: e.requestId, created_at: iso() }); return { kind: 'reserved' };
    },
    finishRequest: async (cid, id, ok, error, version) => {
      const c = need(cid), row = c.reserved.get(id); c.requests.set(id, { state: ok ? 'ok' : 'failed', version, error }); c.reserved.delete(id);
      if (row) { c.record({ ...row, ok, error, version }); host.changed(c, 'quiet', false); }
    },
    requestStatus: async (cid, id) => { const was = need(cid).requests.get(id); return was ? { kind: 'existing', ...was } : null; },
  };

  // rows that point at a scene wait until that scene is stored
  if (base.journalStore) { const j = base.journalStore; own.journalStore = { ...j, save: async (user, id, version, draft) => { if (isUuid(draft.scene_id)) await host.sync(need(user.campaignId)); return j.save(user, id, version, draft); } }; }
  if (base.sceneAssets) { const a = base.sceneAssets; own.sceneAssets = { ...a, upload: async (user, ...rest) => { await host.sync(need(user.campaignId)); return a.upload(user, ...rest); } }; }

  return new Proxy(base, {
    get(t, prop) {
      if (prop in own) return own[prop as keyof Repo];
      const v = Reflect.get(t, prop, t) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
    },
    has: (t, prop) => prop in own || prop in t,
  });
}
