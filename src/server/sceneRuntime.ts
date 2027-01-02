import { recoverable } from '../game/ammunition.js';
import { hexKeyAt } from './sceneLocal.js';
import { groundItems, type GroundItem } from '../game/groundItems.js';
import { undoRecords, undoView, type UndoView } from '../game/undo.js';
import { altitudeOf } from '../game/altitude.js';
import { STOREY_FT, cutAt, floorKey, floorUnder, heightsOfHouses, stairsBetween, storeyAt, storeysOf } from '../campaign/storeys.js';
import { goodiesFor } from './goodies.js';
import { sensesFromText } from '../game/senses.js';
import type { WorldTime } from '../game/worldTime.js';
import { statBlock } from '../game/bestiary.js';
import { parseMap, type SceneMap } from '../campaign/maps.js';
import { emptySheet } from '../game/sheet.js';
import { skyOver } from '../game/landWeather.js';
import { lieOf, type Lie } from '../campaign/landOf.js';
import { downtimeOf } from '../game/downtime.js';
import { npcPassivePerception, pcAbilityMod, pcAnimalHandling, pcPassivePerception } from '../game/perception.js';
import { effectiveAc } from '../game/combatEffects.js';
import { targetAc } from '../game/effectiveStats.js';
import { itemRulesOf } from '../game/items/rules.js';
import type { AuthUser, Repo } from './repo.js';
import type { SceneCategory, SceneResult } from './scenes.js';
import { carriedLights, clockFor, figuresFor, fogMap, motionShape, partyEyes, movementFor, parseStoredSheet, sheetOf, gearOf, visionFor, withArrivalSlots, type SceneFigure, type SceneViewContext, type ViewerMovement } from './sceneLocal.js';
import { ENEMY_TEMPLATES, enemiesOf, torchesOf, type CombatLogEntry } from '../game/sceneCombat.js';
import { fxFor, recentFx, type SceneFx } from '../game/sceneFx.js';
import { hiddenOf } from '../game/combatEffects.js';
import { reactionsOf, type ReactionOffer } from '../game/sceneActions.js';
import { fogString, sceneVision } from '../campaign/hexVision.js';
import { ORIGIN, hexKey, hexesInRange, distance } from '../game/hex.js';
import { decodeTiles, hexAt } from '../campaign/hexScene.js';
import { buildingsOf, roofsSeen } from '../campaign/rooms.js';
import { hpBonusOf, shieldMax, shieldOf } from '../game/gearSheet.js';
import { alertOf, heardView, temperFor } from './alertness.js';
import type { HeardView, Temper } from '../game/alertness.js';
import { sleepersOn } from './sleep.js';
import type { GameState, SceneClockState } from '../game/types.js';
import { initiativeForArrivals, placeArrivals, rememberCurrentVision } from './sceneTurns.js';

/** APEX 3.7 – the floor that is shown, how many there are, and whether stairs lead on from here. */
/** Hexes around a hero whose ground can be made out from afar. */
const NEAR_LAND = 11;
export interface FloorView { now: number; of: number; up?: boolean; down?: boolean; stairs?: Record<string, { now: number; up: boolean; down: boolean }> }
export interface SceneSnapshot {
  floor?: FloorView;
  viewer?: { tokenId: string; name: string; color: string };
  kind: 'arena' | 'sanctuary' | 'scene'; assignmentRevision: number;
  scene?: { id: string; name: string; category: SceneCategory; revision: number; map: Omit<SceneMap, 'gmNotes'> };
  spawn?: { x: number; y: number };
  motion?: import('./sceneMotion.js').MotionSnapshot;
  travel?: import('./sceneTravel.js').TravelSnapshot;
  /** Scene-local time and light (battle/region). */
  /** APEX 2.5: with the campaign time (`world`) when it is set. */
  clock?: SceneClockState & { world?: WorldTime & { now: number } };
  /** Player fog per hex: 'v' visible, 'e' remembered, '.' unknown (terrain of unknown hexes is not sent). */
  fog?: string;
  /** The viewer's movement budget (turn / free / day). */
  movement?: ViewerMovement;
  /** Other characters and enemies the viewer can see (players: only visible hexes). */
  figures?: SceneFigure[];
  /** Open reaction prompts this viewer decides (GM: all; player: their characters'). */
  reactions?: ReactionOffer[];
  /** APEX 1.3: the viewer's own characters: effects, concentration and readied action. */
  self?: Record<string, { effects: Array<{ id: string; name: string; key: string; note?: string; mods?: import('../game/combatEffects.js').EffectMods }>; concentration?: string; readied?: { trigger: string; attackIndex?: number; kind: string; label: string; when: string }; /** pieces of shot ammunition that can be found again (APEX 3.1) */ ammoBack?: number }>;
  /** GM focus: movement left per character. */
  pcMovement?: Record<string, ViewerMovement>;
  /** GM vision mode the fog was computed for ('all' = no fog). */
  view?: string;
  /** Recent attacks on this scene. */
  combatLog?: CombatLogEntry[];
  /** The viewer carries a light. */
  torch?: boolean;
  /** APEX 1.6: recent visual combat events (animated by the client). */
  fx?: SceneFx[];
  /** APEX 3.3 – noises of enemies the viewer's characters do not see: where on the rim of their sight, how near, what it sounds like. */
  heard?: HeardView[];
  /** APEX 3.3 (GM) – the tension before a fight: on or off, attention per enemy, who hears whom. */
  alert?: { off: boolean; level: Record<string, number>; temper: Record<string, Temper>; heard: Array<{ by: string; from: string }> };
  /** APEX 3.9 – secrets that were found (GM: all of them). */
  goodies?: import('../campaign/goodies.js').GoodieView[];
  /** APEX 3.0 – thrown weapons lying on the map. */
  items?: GroundItemView[];
  /** APEX 3.0 – actions that can be taken back: the viewer's newest one; for the GM all recent ones. */
  undo?: UndoView[];
  /** APEX 3.8 – heroes at 0 hit points and their death saves (everybody sees them). GM: who is spared. */
  dying?: Record<string, import('../game/dying.js').Dying>;
  mercy?: string[];
  /** APEX 3.8 – who may rise a level. */
  rise?: string[];
  /** APEX 4.6 – who sleeps here (heroes in a bed or a tent) */
  asleep?: string[];
  /** APEX 4.9 – whoever sits on a bench or a chair */
  seated?: string[];
  /** APEX 3.5 – somebody asked to let the land go on. */
  extend?: { name: string };
  /** APEX 1.6: hit points of the party's characters on this scene (life bars on the map). */
  /** APEX 4.10 – what land this is (also where the viewer has not been yet: it is heard and seen on the horizon), and whether somebody lives here */ lie?: Lie; home?: boolean;
  /** APEX 4.10 – passive Animal Handling by token */ gentle?: Record<string, number>;
  vitals?: Record<string, { hp: number; maxHp: number; temp: number; form?: string; /** APEX 2.9 – armour class with every effect (Mage Armor, Shield of Faith …) */ ac?: number; /** APEX 3.4 – Energy Shield left / at most */ es?: number; esMax?: number }>;
}
export interface SceneAssignment { user_id: string; scene_id: string | null; revision: number; spawn_x: number | null; spawn_y: number | null }
export interface RuntimeScene { id: string; name: string; category: SceneCategory; revision: number; is_legacy_arena: boolean; is_draft: boolean; archived: boolean; published_metadata: unknown }
export interface SceneRuntime {
  assignments(campaignId: string): Promise<SceneAssignment[]>;
  assignment(campaignId: string, userId: string): Promise<SceneAssignment | null>;
  scene(campaignId: string, id: string): Promise<RuntimeScene | null>;
  transition(user: AuthUser, sceneId: string | null, targets: { userId: string; revision: number }[], requestId: string): Promise<{ ok: boolean; error?: string }>;
}
export function publicMap(value: unknown): Omit<SceneMap, 'gmNotes'> | null {
  const map = parseMap(value); if (!map) return null;
  const { gmNotes: _private, ...rest } = map; if (rest.hex?.upper) rest.hex = cutAt({ hex: rest.hex }, 0).hex; // floors above only as far as they are seen
  const nodes = map.nodes.filter(n => n.visible && n.kind !== 'spawn' && n.kind !== 'enemies' && n.kind !== 'goodie').map(({ generatedBy: _provenance, ...n }) => ({ ...n, targetScene: null }));
  const ids = new Set(nodes.map(n => n.id));
  return { ...rest, backgroundAsset: map.playerBackgroundAsset, revealBackground: false, nodes, routes: map.routes.filter(r => r.visible && ids.has(r.from) && ids.has(r.to)) };
}
/** An item lying on the map, as clients see it. */
export interface GroundItemView { id: string; name: string; x: number; y: number; mine?: boolean }
const groundView = (g: GroundItem, own: string[]): GroundItemView => ({ id: g.id, name: g.item.name, x: g.x, y: g.y, ...(g.owner && own.includes(g.owner) ? { mine: true } : {}) });

export async function sceneSnapshot(user: AuthUser, runtime?: SceneRuntime, motionStore?: import('./sceneMotion.js').SceneMotion, travelStore?: import('./sceneTravel.js').SceneTravel, ctx?: SceneViewContext): Promise<SceneSnapshot> {
  if (!runtime) return { kind: 'arena', assignmentRevision: 0 };
  const a = await runtime.assignment(user.campaignId, user.id);
  // The migration explicitly backfills existing memberships. Missing/new assignments are safe Sanctuary.
  if (!a) return { kind: 'sanctuary', assignmentRevision: 0 };
  if (!a.scene_id) return { kind: 'sanctuary', assignmentRevision: a.revision };
  const s = await runtime.scene(user.campaignId, a.scene_id);
  if (!s || s.archived || s.is_draft) return { kind: 'sanctuary', assignmentRevision: a.revision };
  if (s.is_legacy_arena) return { kind: 'arena', assignmentRevision: a.revision };
  const map = publicMap(s.published_metadata);
  if (!map) return { kind: 'sanctuary', assignmentRevision: a.revision };
  const full = parseMap(s.published_metadata)!;
  const local = ctx && motionStore && (s.category === 'battle' || s.category === 'region') ? await motionStore.localSnapshot(user.campaignId, s.id, user.id, user.tokenIds) : null;
  const motion = local ? motionShape(local, ctx!.state, s.id) : await motionStore?.snapshot(user.campaignId, s.id, user.id, user.tokenIds);
  let extra: Pick<SceneSnapshot, 'clock' | 'fog' | 'floor' | 'movement' | 'figures' | 'combatLog' | 'torch' | 'reactions' | 'self' | 'fx' | 'vitals' | 'items' | 'undo' | 'heard' | 'goodies' | 'dying' | 'rise' | 'asleep' | 'gentle' | 'lie' | 'home'> = {};
  if (local && ctx?.state) {
    const clock = clockFor(ctx.state, s.id);
    const pcs = ctx.pcs ? await ctx.pcs(s.id, full) : [];
    const positions = user.tokenIds.map(id => pcs.find(p => p.tokenId === id) ?? local.tokens.find(t => t.tokenId === id) ?? (a.spawn_x !== null && a.spawn_y !== null ? { tokenId: id, x: a.spawn_x, y: a.spawn_y } : null)).filter((p): p is { tokenId: string; x: number; y: number } => !!p);
    if (motion) for (const p of positions) if (!motion.tokens.some(t => t.tokenId === p.tokenId)) motion.tokens.push({ tokenId: p.tokenId, x: p.x, y: p.y, version: 0, tacticalSpent: 0, regionSpent: 0 });
    extra = { clock: skyFor(ctx.state, s.id, full, clock), ...lieFor(ctx.state, s.id, full), combatLog: (ctx.state.sceneCombatLog?.[s.id] ?? []).slice(-8), torch: user.tokenIds.some(id => torchesOf(ctx.state!, s.id).includes(id)) };
    let visible: Set<string> | null = null, floorNow = 0;
    if (full.hex) {
      // Server-side fog: unknown hexes are removed from the map before it leaves the server.
      // APEX 3.9 – the party shares what it sees: everybody on the scene who is awake looks for everybody (the own ones always)
      visible = await visionFor(ctx, full, clock, partyEyes(ctx.state, s.id, pcs, positions), carriedLights(ctx.state, s.id, pcs), s.id);
      const lead = positions[0], view = lead ? storeyAt(full, hexKeyAt(full, lead), altitudeOf(ctx.state, s.id, `pc-${lead.tokenId}`)) : 0; floorNow = view;
      if (storeysOf(full)) { extra.floor = { now: view, of: storeysOf(full), ...(lead ? { up: stairsBetween(full, hexKeyAt(full, lead), view, view + 1), down: stairsBetween(full, hexKeyAt(full, lead), view, view - 1) } : {}) }; }
      // APEX 4.0 – the lie of the land near the party can be made out before anybody has been there (shapes only: creatures and
      // secrets stay unseen); what is farther away and never explored is fog. In steps of four hexes: not every step uncovers more.
      const near = view ? [] : hexesInRange(ORIGIN, full.hex.radius).filter((h) => positions.some((p) => { const c = hexAt(full, p); return distance(h, { q: Math.round(c.q / 4) * 4, r: Math.round(c.r / 4) * 4 }) <= NEAR_LAND || distance(h, c) <= NEAR_LAND - 3; })).map(hexKey);
      const fogged = fogMap(full, visible, [...near, ...local.seen, ...(ctx.state.sceneUpper?.[s.id] ?? [])], view);
      if (fogged) {
        map.hex = fogged.hex; extra.fog = fogged.fog;
        // APEX 3.3 – the roofs of houses seen from outside (only which hexes they cover)
        const ground = cutAt(full, view).hex!, all = decodeTiles(ground), fog = fogged.fog, open = new Set(hexesInRange(ORIGIN, full.hex.radius).map(hexKey).filter((_, i) => fog[i] !== '.')), roofs = roofsSeen(all, (k) => open.has(k), buildingsOf(`${ground.set ?? ''}:${ground.radius}:${ground.terrain}`, () => all));
        if (roofs.length) map.roofs = roofs;
      }
    }
    // Allies and enemies only where the player can see them.
    // hidden enemies are only seen when one of the viewer's characters notices them (passive Perception)
    let passive = 0;
    for (const id of new Set([...user.tokenIds, ...pcs.map((p) => p.tokenId)])) passive = Math.max(passive, pcPassivePerception(await gearOf(ctx, id)));
    extra.figures = figuresFor(ctx.state, s.id, full, pcs, user.tokenIds, visible, false, { side: 'party', passive }, floorNow);
    extra.reactions = reactionsOf(ctx.state, s.id).filter((r) => r.reactor.kind === 'pc' && user.tokenIds.includes(r.reactor.id));
    extra.vitals = await vitalsOf(ctx, pcs.map((p) => p.tokenId), s.id);
    const gentle = await gentleOf(ctx, full, pcs.map((p) => p.tokenId)); if (gentle) extra.gentle = gentle;
    Object.assign(extra, sleepersOn(ctx.state, s.id, full, pcs));
    if (Object.keys(ctx.state.party?.allowed ?? {}).length) extra.rise = Object.keys(ctx.state.party!.allowed!);
    if (Object.keys(ctx.state.sceneDying?.[s.id] ?? {}).length) extra.dying = ctx.state.sceneDying![s.id];
    // combat feedback only between creatures this viewer can see (or its own characters)
    const seen = new Set([...user.tokenIds.map((id) => `pc-${id}`), ...extra.figures.map((f) => (f.kind === 'pc' ? `pc-${f.tokenId}` : `npc-${f.id}`))]);
    extra.fx = fxFor(recentFx(ctx.state, s.id), seen, (p) => !visible || visible.has(hexKeyAt(full, p)), (a) => !!hiddenOf(ctx.state!, s.id, a));
    // APEX 3.0: thrown weapons on hexes in sight (own ones always), and the viewer's newest action that can be taken back
    const items = groundItems(ctx.state, s.id).filter((g) => !visible || (g.owner && user.tokenIds.includes(g.owner)) || visible.has(hexKeyAt(full, g))).map((g) => groundView(g, user.tokenIds));
    if (items.length) extra.items = items;
    const heard = heardView(ctx.state, s.id, full, positions, visible, new Set(extra.figures.map((f) => f.id)), passive);
    if (heard.length) extra.heard = heard;
    const secrets = goodiesFor(ctx.state, s.id, full, false, visible, user.tokenIds); if (secrets.length) extra.goodies = secrets;
    const mine = undoRecords(ctx.state, s.id).filter((r) => r.by === user.id).at(-1);
    if (mine) extra.undo = [undoView(mine)];
    extra.self = Object.fromEntries(user.tokenIds.map((id) => {
      const fxl = (ctx.state!.sceneEffects?.[s.id]?.[`pc-${id}`] ?? []).map((e) => ({ id: e.id, name: e.name, key: e.key, mods: e.mods }));
      const c = ctx.state!.sceneConcentration?.[s.id]?.[`pc-${id}`];
      const r = ctx.state!.sceneReadied?.[s.id]?.[`pc-${id}`];
      return [id, { effects: fxl, ...(c ? { concentration: c.spell } : {}), ...(r ? { readied: { trigger: r.trigger, attackIndex: r.attackIndex, kind: r.kind, label: r.label ?? 'attack', when: r.when ?? 'custom' } } : {}), ...(recoverable(ctx.state!, s.id, id) ? { ammoBack: recoverable(ctx.state!, s.id, id) } : {}) }];
    }));
    const tokenId = user.tokenIds.find(id => ctx.state!.tokens[id]);
    if (tokenId) extra.movement = movementFor(ctx.state, s.id, s.category as 'battle' | 'region', tokenId, user.role === 'gm', await sheetOf(ctx, tokenId), local);
    // the client counts height from the floor it looks at
    if (extra.movement?.alt && floorNow) { const alt = extra.movement.alt - floorNow * STOREY_FT; if (alt > 0) extra.movement.alt = alt; else delete extra.movement.alt; }
  }
  if (motion) {
    const known = motion.known.filter(n => n.kind !== 'spawn').map(n => ({ ...n, targetScene: null, discoverable: false }));
    map.nodes = [...known.filter(n => !map.nodes.some(current => current.id === n.id)), ...map.nodes];
    const ids = new Set(map.nodes.map(n => n.id));
    map.routes = (parseMap(s.published_metadata)?.routes ?? []).filter(r => r.visible && ids.has(r.from) && ids.has(r.to));
  }
  const travel = s.category === 'world' ? await travelStore?.snapshot(user, s.id) : undefined;
  if (travel) { const known = new Set(map.nodes.map(n => n.id)); if (!known.has(travel.partyNode ?? '')) travel.partyNode = null; travel.proposals = travel.proposals.filter(p => known.has(p.from_node) && known.has(p.to_node)); }
  return { kind: 'scene', assignmentRevision: a.revision, scene: { id: s.id, name: s.name, category: s.category, revision: s.revision, map }, motion, travel, ...extra, ...(a.spawn_x !== null && a.spawn_y !== null ? { spawn: { x: a.spawn_x, y: a.spawn_y } } : {}) };
}

/** Game state + sheet loader for scene-local rules (vision, darkvision, speed, initiative). */
export async function sceneContext(repo: Repo, campaignId: string, state?: import('../game/types.js').GameState | null): Promise<SceneViewContext> {
  const s = state === undefined ? (await repo.loadState(campaignId))?.state ?? null : state;
  return {
    state: s,
    loadSheet: async (tokenId) => { const row = await repo.loadSheet(campaignId, tokenId); return row ? parseStoredSheet(row.data) : null; },
    pcs: async (sceneId, map) => {
      if (!repo.sceneRuntime) return [];
      const [assignments, profiles] = await Promise.all([repo.sceneRuntime.assignments(campaignId), repo.profiles(campaignId)]);
      const rows = assignments.filter(a => a.scene_id === sceneId).flatMap(a => {
        const p = profiles.find(x => x.userId === a.user_id && x.active && x.role === 'player');
        return p ? p.tokenIds.filter(id => !!s?.tokens[id]).map(id => ({ tokenId: id, userId: p.userId })) : [];
      });
      const local = rows.length && repo.sceneMotion ? await repo.sceneMotion.localSnapshot(campaignId, sceneId, rows[0].userId, rows.map(r => r.tokenId), true) : { tokens: [] as Array<{ tokenId: string; x: number; y: number }> };
      const spawn = map.nodes.find(n => n.kind === 'spawn') ?? null;
      const stored = (id: string) => { const t = local.tokens.find(x => x.tokenId === id); return t ? { x: t.x, y: t.y } : undefined; };
      return withArrivalSlots(map, spawn, rows.map(r => ({ ...r, stored: stored(r.tokenId) })), s ? enemiesOf(s, sceneId).filter(e => !e.defeated) : []);
    },
  };
}

export async function runtimeRequest(user: AuthUser, method: string, query: Record<string, string | undefined>, body: unknown, repo: Repo): Promise<SceneResult> {
  if (!repo.sceneRuntime) return { status: 503, body: { error: 'Scene runtime unavailable.' } };
  if (method === 'GET') {
    if (user.role !== 'gm') return { status: 200, body: await sceneSnapshot(user, repo.sceneRuntime, repo.sceneMotion, repo.sceneTravel, await sceneContext(repo, user.campaignId)) };
    const profiles = (await repo.profiles(user.campaignId)).filter(p => p.active && p.role === 'player');
    if (query.focus) {
      if (!/^[0-9a-f-]{36}$/i.test(query.focus)) return { status: 400, body: { error: 'Invalid focus scene.' } };
      const focus = await repo.sceneRuntime.scene(user.campaignId, query.focus);
      // GM focus always uses the published revision. A private draft cannot accidentally
      // become live to players just because the GM opens the Map page.
      if (!focus || focus.is_legacy_arena || focus.archived || focus.is_draft) return { status: 404, body: { error: 'Published scene not found.' } };
      const map = parseMap(focus.published_metadata);
      if (!map) return { status: 404, body: { error: 'Published scene is unavailable.' } };
      const [assignments, profiles, stored] = await Promise.all([
        repo.sceneRuntime.assignments(user.campaignId),
        repo.profiles(user.campaignId),
        repo.loadState(user.campaignId),
      ]);
      const assignedProfiles = profiles.filter(p => p.active && p.role === 'player' && assignments.some(a => a.user_id === p.userId && a.scene_id === focus.id));
      const tokenIds = [...new Set(assignedProfiles.flatMap(p => p.tokenIds))].filter(id => !!stored?.state.tokens[id]).slice(0, 100);
      const local = tokenIds.length && repo.sceneMotion && (focus.category === 'battle' || focus.category === 'region')
        ? await repo.sceneMotion.localSnapshot(user.campaignId, focus.id, user.id, tokenIds) : null;
      const motion = local ? motionShape(local, stored?.state ?? null, focus.id) : tokenIds.length && repo.sceneMotion
        ? await repo.sceneMotion.snapshot(user.campaignId, focus.id, user.id, tokenIds)
        : undefined;
      const storeyShown = Math.max(0, Math.min(storeysOf(map), Math.floor(Number(query.storey) || 0)));
      const focusMap = { ...(storeysOf(map) ? cutAt(map, storeyShown) : map), playerBackgroundAsset: map.backgroundAsset ?? map.playerBackgroundAsset };
      return { status: 200, body: {
        kind: 'scene', assignmentRevision: 0,
        scene: { id: focus.id, name: focus.name, category: focus.category, revision: focus.revision, map: map.hex && storeysOf(map) ? { ...focusMap, hex: { ...focusMap.hex!, tall: heightsOfHouses(map.hex) } } : focusMap },
        ...(motion ? { motion } : {}),
        clock: skyFor(stored?.state ?? null, focus.id, map, clockFor(stored?.state ?? null, focus.id)), ...lieFor(stored?.state ?? null, focus.id, map),
        ...(stored && (focus.category === 'battle' || focus.category === 'region') ? await (async () => {
          const ctx = await sceneContext(repo, user.campaignId, stored.state), floorView = storeyShown;
          const pcs = await ctx.pcs!(focus.id, map);
          // GM vision modes: everything, the party's combined sight, the enemies' combined sight, or one figure's sight
          const view = typeof query.view === 'string' ? query.view.slice(0, 80) : 'all';
          let visible: Set<string> | null = null;
          let fog: string | undefined;
          if (map.hex && view !== 'all') {
            const npcs = enemiesOf(stored.state, focus.id).filter((e) => !e.defeated);
            const pcViewers = pcs.map((p) => ({ tokenId: p.tokenId, x: p.x, y: p.y }));
            const npcViewers = (side: 'enemy' | 'ally' | null, id?: string) => npcs.filter((e) => (id ? e.id === id : (e.side ?? 'enemy') === side)).map((e) => ({ at: { x: e.x, y: e.y }, darkvisionFt: Math.max(e.darkvisionFt ?? ENEMY_TEMPLATES.find((t) => t.id === e.templateId)?.darkvisionFt ?? 0, sensesFromText(statBlock(stored.state, e.templateId)?.senses).darkvisionFt), blindFt: sensesFromText(statBlock(stored.state, e.templateId)?.senses).blindFt, altFt: altitudeOf(stored.state, focus.id, `npc-${e.id}`) }));
            const clock = clockFor(stored.state, focus.id);
            const lights = carriedLights(stored.state, focus.id, pcs);
            const partySight = async () => new Set([...await visionFor(ctx, map, clock, pcViewers, lights, focus.id), ...sceneVision(map, clock, npcViewers('ally'), lights)]);
            const all = new Set(hexesInRange({ q: 0, r: 0 }, map.hex.radius).map(hexKey));
            // one figure: bright = it sees, grey = its side sees (could call out), dark = nobody on its side sees
            let side: Set<string> = all;
            if (view === 'party') visible = await partySight();
            else if (view === 'enemies') visible = sceneVision(map, clock, npcViewers('enemy'), lights);
            else if (view.startsWith('pc-')) { visible = await visionFor(ctx, map, clock, pcViewers.filter((p) => `pc-${p.tokenId}` === view), lights, focus.id); side = await partySight(); }
            else {
              visible = sceneVision(map, clock, npcViewers(null, view), lights);
              const me = npcs.find((e) => e.id === view);
              side = me?.side === 'ally' ? await partySight() : sceneVision(map, clock, npcViewers('enemy'), lights);
            }
            const own = (l: Set<string>) => (storeysOf(map) ? new Set([...all].filter((k) => l.has(floorKey(k, floorUnder(map, k, floorView))))) : l); fog = fogString(map.hex.radius, own(visible), side === all ? all : own(side));
          }
          // group / figure views: hidden creatures of the other side only when the viewers notice them
          let notice: { side: 'party' | 'enemy'; passive: number } | undefined;
          if (view !== 'all') {
            const npcList = enemiesOf(stored.state, focus.id).filter((e) => !e.defeated);
            const pcPassive = async (ids: string[]) => { let m = 0; for (const id of ids) m = Math.max(m, pcPassivePerception(await gearOf(ctx, id).catch(() => emptySheet()))); return m; };
            const npcPassive = (list: typeof npcList) => Math.max(0, ...list.map((e) => npcPassivePerception(stored.state, e)));
            if (view === 'party') notice = { side: 'party', passive: Math.max(await pcPassive(pcs.map((p) => p.tokenId)), npcPassive(npcList.filter((e) => e.side === 'ally'))) };
            else if (view === 'enemies') notice = { side: 'enemy', passive: npcPassive(npcList.filter((e) => (e.side ?? 'enemy') === 'enemy')) };
            else if (view.startsWith('pc-')) notice = { side: 'party', passive: await pcPassive([view.slice(3)]) };
            else { const me = npcList.find((e) => e.id === view); if (me) notice = { side: me.side === 'ally' ? 'party' : 'enemy', passive: npcPassivePerception(stored.state, me) }; }
          }
          const figures = figuresFor(stored.state, focus.id, map, pcs, [], visible, true, notice, floorView);
          // movement left of every character (GM acts for characters: reach area and budget)
          let pcMovement: Record<string, ViewerMovement> = {};
          try {
            if (local) pcMovement = Object.fromEntries(await Promise.all(pcs.map(async (p) => [p.tokenId, movementFor(stored.state, focus.id, focus.category as 'battle' | 'region', p.tokenId, true, await sheetOf(ctx, p.tokenId).catch(() => emptySheet()), local)] as const)));
          } catch { pcMovement = {}; }
          const who = (id: string) => profiles.find((p) => p.userId === id)?.displayName;
          const al = alertOf(stored.state, focus.id), alert = { off: !!al.off, level: al.level ?? {}, temper: Object.fromEntries(enemiesOf(stored.state, focus.id).filter((e) => !e.defeated && e.side !== 'ally').map((e) => [e.id, e.calm ? 'peaceful' as const : temperFor(stored.state, e)])), heard: (al.heard ?? []).map((h) => ({ by: h.by, from: h.from })) };
          const secrets = goodiesFor(stored.state, focus.id, map, true, null);
          return { figures, ...sleepersOn(stored.state, focus.id, map, pcs), ...(secrets.length ? { goodies: secrets } : {}), ...(Object.keys(stored.state.party?.allowed ?? {}).length ? { rise: Object.keys(stored.state.party!.allowed!) } : {}), ...(Object.keys(stored.state.sceneDying?.[focus.id] ?? {}).length ? { dying: stored.state.sceneDying![focus.id] } : {}), ...(Object.keys(stored.state.sceneMercy?.[focus.id]?.heroes ?? {}).length ? { mercy: Object.keys(stored.state.sceneMercy![focus.id].heroes!) } : {}), ...(storeysOf(map) ? { floor: { now: floorView, of: storeysOf(map), stairs: Object.fromEntries([...pcs.map((p) => [`pc-${p.tokenId}`, p] as const), ...enemiesOf(stored.state, focus.id).map((e) => [`npc-${e.id}`, e] as const)].flatMap(([a, p]) => { const k = hexKeyAt(map, p), s0 = storeyAt(map, k, altitudeOf(stored.state, focus.id, a)); return stairsBetween(map, k, s0, s0 + 1) || stairsBetween(map, k, s0, s0 - 1) ? [[a, { now: s0, up: stairsBetween(map, k, s0, s0 + 1), down: stairsBetween(map, k, s0, s0 - 1) }]] : []; })) } } : {}), alert, items: groundItems(stored.state, focus.id).map((g) => groundView(g, [])), undo: undoRecords(stored.state, focus.id).map((r) => undoView(r, who)), ...(stored.state.sceneExtend?.[focus.id] ? { extend: { name: stored.state.sceneExtend[focus.id].name } } : {}), ...(fog ? { fog, view } : {}), combatLog: (stored.state.sceneCombatLog?.[focus.id] ?? []).slice(-12), reactions: reactionsOf(stored.state, focus.id), pcMovement, fx: recentFx(stored.state, focus.id), vitals: await vitalsOf(ctx, pcs.map((p) => p.tokenId), focus.id) };
        })() : {}),
      } };
    }
    if (query.player) {
      const p = profiles.find(p => p.userId === query.player);
      if (!p) return { status: 404, body: { error: 'Player not found.' } };
      const snapshot = await sceneSnapshot({ ...user, id: p.userId, role: 'player', tokenIds: p.tokenIds }, repo.sceneRuntime, repo.sceneMotion, repo.sceneTravel, await sceneContext(repo, user.campaignId));
      const state = await repo.loadState(user.campaignId);
      const character = state?.state.tokens[p.tokenIds[0]];
      if (character) snapshot.viewer = { tokenId: character.id, name: character.name, color: character.color };
      return { status: 200, body: snapshot };
    }
    const [assignments, members] = await Promise.all([repo.sceneRuntime.assignments(user.campaignId), repo.members(user.campaignId)]);
    // Only campaign members can be assigned (apex_assign_scene joins apex_campaign_members). A player
    // profile that never signed in is listed, but marked so the GM is not offered a transfer that must fail.
    const players = profiles.slice(0, 100).map(p => { const a = assignments.find(a => a.user_id === p.userId); return { userId: p.userId, name: p.displayName, tokenIds: p.tokenIds, sceneId: a?.scene_id ?? null, revision: a?.revision ?? 0, inheritedArena: false, joined: members.some(m => m.userId === p.userId && m.role === 'player') }; });
    return { status: 200, body: { players } };
  }
  if (method !== 'POST') return { status: 405, body: { error: 'Method not allowed.' } };
  if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM can assign scenes.' } };
  const v = body as Record<string, unknown> | null;
  const uuid = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
  if (!v || (v.sceneId !== null && !uuid(v.sceneId)) || !uuid(v.requestId) || !Array.isArray(v.targets) || !v.targets.length || v.targets.length > 100) return { status: 400, body: { error: 'Invalid transition.' } };
  const targets: { userId: string; revision: number }[] = [];
  for (const item of v.targets) {
    if (!item || typeof item !== 'object' || !uuid(item.userId) || !Number.isSafeInteger(item.revision) || item.revision < 0 || targets.some(t => t.userId === item.userId)) return { status: 400, body: { error: 'Invalid target revision.' } };
    targets.push({ userId: item.userId, revision: item.revision });
  }
  const result = await repo.sceneRuntime.transition(user, v.sceneId as string | null, targets, v.requestId);
  // Arriving on a battle map starts (or joins) initiative: order is rolled on the server.
  let initiative: string | undefined;
  if (result.ok && typeof v.sceneId === 'string') {
    const destination = await repo.sceneRuntime.scene(user.campaignId, v.sceneId);
    const crowded = destination && (destination.category === 'battle' || destination.category === 'region') ? await placeArrivals(user, repo, destination.id).catch(() => undefined) : undefined;
    if (destination?.category === 'battle' && !destination.is_legacy_arena) initiative = await initiativeForArrivals(user, repo, destination.id, targets.map(t => t.userId)).catch(() => 'Initiative could not be rolled – start it in Scene tools.');
    if (crowded) initiative = [initiative, crowded].filter(Boolean).join(' ');
    if (destination && (destination.category === 'battle' || destination.category === 'region')) await rememberCurrentVision(user, repo, destination.id).catch(() => undefined);
  }
  return { status: result.ok ? 200 : 409, body: { ...result, ...(initiative ? { initiative } : {}) } };
}

/** APEX 4.10 – somebody's hideout, the one of the group, or the camp. */
const isHome = (state: GameState | null, id: string) => { const d = state ? downtimeOf(state) : null; return !!d && (Object.values(d.hideouts).some((h) => h?.sceneId === id) || d.group?.sceneId === id || d.campSceneId === id); };
const lieFor = (state: GameState | null, id: string, map: SceneMap): { lie?: Lie; home?: boolean } => { const lie = lieOf(map.hex, map.land); return lie ? { lie, ...(isHome(state, id) ? { home: true } : {}) } : {}; };
/** The sky over a map whose weather nobody has set: it fits the land and changes with the days. Only to look at and to listen to. */
function skyFor<T extends SceneClockState & { world?: WorldTime }>(state: GameState | null, id: string, map: SceneMap, clock: T): T {
  if (clock.weather !== undefined || clock.weatherFx?.length) return clock; const lie = lieOf(map.hex, map.land); if (!lie) return clock;
  if (lie.inside) return { ...clock, mist: lie.inside === 'hall' ? 0.45 : 0 }; return { ...clock, ...skyOver(lie.land, `${id}:${clock.day}`, { season: clock.world?.season, home: isHome(state, id) }) };
}
/** APEX 4.10 – passive Animal Handling of everybody here, where there are animals. */
async function gentleOf(ctx: SceneViewContext, map: Pick<SceneMap, 'nodes'>, tokenIds: string[]): Promise<Record<string, number> | undefined> {
  if (!map.nodes.some((n) => n.kind === 'fauna') || !tokenIds.length) return undefined;
  return Object.fromEntries(await Promise.all(tokenIds.map(async (id) => [id, 10 + pcAnimalHandling(await gearOf(ctx, id))] as const)));
}
/** Hit points (and temporary HP) of characters from their sheets – Wild Shape shows the beast's hit points. */
async function vitalsOf(ctx: SceneViewContext, tokenIds: string[], sceneId?: string): Promise<Record<string, { hp: number; maxHp: number; temp: number; form?: string; ac?: number; es?: number; esMax?: number }>> {
  const out: Record<string, { hp: number; maxHp: number; temp: number; form?: string; ac?: number; es?: number; esMax?: number }> = {};
  const sheets = await Promise.all(tokenIds.map((id) => ctx.loadSheet(id).catch(() => null)));
  for (const [i, id] of tokenIds.entries()) {
    const sheet = sheets[i];
    // APEX 2.9: the armour class as attacks see it (sheet, equipment and every effect) – shown when hovering the figure
    const token = ctx.state?.tokens[id];
    const ac = sheet && token && ctx.state && sceneId ? effectiveAc(ctx.state, sceneId, `pc-${id}`, targetAc(sheet, token, itemRulesOf(ctx.state)), pcAbilityMod(sheet, /^dex/i)) : undefined;
    if (sheet?.wildShape) out[id] = { hp: sheet.wildShape.hp, maxHp: sheet.wildShape.maxHp, temp: sheet.hitPoints?.temp ?? 0, form: sheet.wildShape.formName, ...(ac !== undefined ? { ac } : {}) };
    else if (sheet?.hitPoints) out[id] = { hp: Math.max(0, sheet.hitPoints.current), maxHp: sheet.hitPoints.max + hpBonusOf(sheet, token, ctx.state ? itemRulesOf(ctx.state) : undefined), temp: sheet.hitPoints.temp, ...(ac !== undefined ? { ac } : {}) };
    // APEX 3.4 – Energy Shield
    const pool = sheet && token && ctx.state && sceneId ? shieldMax(sheet, token, itemRulesOf(ctx.state)) : 0;
    if (pool && out[id]) { const sh = shieldOf(ctx.state!, sceneId!, id, pool); out[id].es = sh.value; out[id].esMax = sh.max; }
  }
  return out;
}
