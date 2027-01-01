/**
 * APEX 2.12 – downtime on the server (op `downtime`). The GM sends the party to camp (on the road) or home (each to
 * their own hideout) and back; players shape their hideout and move items between their pack and their chest.
 * Scene creation and moving players run as the GM profile (the database only lets the GM assign scenes).
 */
import type { AuthUser, Repo } from './repo.js';
import type { SceneResult, SceneSummary } from './scenes.js';
import type { GameState } from '../game/types.js';
import { emptyMap, parseMap, type SceneMap } from '../campaign/maps.js';
import { biomeDef } from '../campaign/biomes.js';
import { decodeTiles, hexAt, hexCentre, newHexScene, paintHexes, type HexPreset } from '../campaign/hexScene.js';
import { sceneTemplate } from '../campaign/templates.js';
import { isBed } from '../game/sleep.js';
import { ORIGIN, distance, hexKey, hexesInRange, parseKey, type Axial } from '../game/hex.js';
import {
  GROUP_V,
  CAMP_KEEP, DEFAULT_KEEP, KEEPSAKES, HIDEOUT_PRESETS, campPresetFor, downtimeOf, downtimePlace, emptyDowntime, parseKeep, stashPut, stashTake, stashUnworn,
  type DowntimeState, type GroupHideout, type Hideout, type Keepsake,
} from '../game/downtime.js';
import { gmActor, recallAllTrials, update } from './obelisk.js';
import { ARRIVE, FIXED, GRAVE_SPOTS, HOME_LANDS, PORTALS, RUNES, VARIANTS, isHomeLand, isVariant, mergeHome, newGroupHome, newHome, portalStep, stamp, type Variant } from '../campaign/groupHome.js';
import { heroesOf } from '../game/heroes.js';
import { giveItem } from '../game/groundItems.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { placeArrivals } from './sceneTurns.js';
import { placePc } from './sceneMotion.js';
import { sceneContext } from './sceneRuntime.js';
import { parseStoredSheet } from './sceneLocal.js';
import { wakeAll } from './dying.js';
import { CLASS_THINGS, furnish, gateOf, withHomeGate } from '../campaign/homeStyle.js';
import { classesOf } from '../game/ownNumbers.js';

const err = (status: number, error: string): SceneResult => ({ status, body: { error } });
/** How long a knock at a gate is heard. */
const KNOCK_MS = 10 * 60_000;
const rand32 = () => crypto.getRandomValues(new Uint32Array(1))[0];

/** Keepsakes around where the player arrives: the campfire close, the rest in a ring. */
export function stampKeepsakes(map: SceneMap, keep: Keepsake[]): SceneMap {
  const spawn = map.nodes.find((n) => n.kind === 'spawn');
  if (!spawn || !map.hex) return map;
  const c = hexAt(map, spawn);
  const inside = new Set(hexesInRange({ q: 0, r: 0 }, map.hex.radius).map(hexKey));
  const ring = (d: number) => hexesInRange(c, d).filter((h) => distance(h, c) === d && inside.has(hexKey(h))).sort((a, b) => Math.atan2(a.r + a.q / 2, a.q) - Math.atan2(b.r + b.q / 2, b.q));
  const r1 = ring(1), r2 = ring(2);
  let hex = map.hex;
  let i = 0;
  for (const k of keep) {
    const h = k === 'campfire' && r1.length ? r1[0] : r2[(i++ * 5) % Math.max(1, r2.length)];
    if (h) hex = paintHexes(hex, [hexKey(h)], k);
  }
  return { ...map, hex };
}

/** APEX 3.4 – the Obelisk always stands where the player rests: a figure to click on, three steps from the arrival. */
export function withObelisk(map: SceneMap): SceneMap {
  const spawn = map.nodes.find((n) => n.kind === 'spawn');
  if (!spawn || !map.hex || [...decodeTiles(map.hex).values()].some((t) => t.id === 'obelisk')) return map;
  const c = hexAt(map, spawn), tiles = decodeTiles(map.hex), inside = (h: { q: number; r: number }) => distance(h, { q: 0, r: 0 }) <= map.hex!.radius;
  const free = [3, 2, 4].flatMap((d) => hexesInRange(c, d).filter((h) => distance(h, c) === d && inside(h)));
  // open ground first (somebody's bed or tree stays)
  const at = free.find((h) => { const t = tiles.get(hexKey(h)); return !!t && t.cost !== null && !(KEEPSAKES as readonly string[]).includes(t.id); }) ?? free[0];
  return at ? { ...map, hex: paintHexes(map.hex, [hexKey(at)], 'obelisk') } : map;
}

/** APEX 4.0 – the own chest always stands near the arrival, and looks like one (crates that stood for it become it). */
export function withChest(map: SceneMap, at?: { q: number; r: number }): SceneMap {
  const spawn = map.nodes.find((n) => n.kind === 'spawn'); if (!map.hex || (!spawn && !at)) return map; const c = at ?? hexAt(map, spawn!), tiles = decodeTiles(map.hex), inside = (h: { q: number; r: number }) => distance(h, { q: 0, r: 0 }) <= map.hex!.radius;
  const all = [...tiles].filter(([, t]) => t.id === 'chest' || t.id === 'crates').map(([k, t]) => { const [q, r] = k.split(',').map(Number); return { k, id: t.id, d: distance({ q, r }, c) }; }).filter((x) => !at || x.d <= 3).sort((a, b) => a.d - b.d);
  if (all.some((x) => x.id === 'chest')) return map; if (all[0]) return { ...map, hex: paintHexes(map.hex, [all[0].k], 'chest') };
  const free = [2, 1, 3].flatMap((d) => hexesInRange(c, d).filter((h) => distance(h, c) === d && inside(h))), spot = free.find((h) => { const t = tiles.get(hexKey(h)); return !!t && t.cost !== null && t.cost <= 2 && !(KEEPSAKES as readonly string[]).includes(t.id); }) ?? free[0];
  return spot ? { ...map, hex: paintHexes(map.hex, [hexKey(spot)], 'chest') } : map;
}
/** APEX 4.6 – and a place to sleep: where no bed and no tent stands, a bedroll is laid out. */
export function withBed(map: SceneMap, at?: { q: number; r: number }): SceneMap {
  const spawn = map.nodes.find((n) => n.kind === 'spawn'); if (!map.hex || (!spawn && !at)) return map; const c = at ?? hexAt(map, spawn!), tiles = decodeTiles(map.hex);
  if ([...tiles].some(([k, t]) => isBed(t.id) && (!at || distance(parseKey(k as never), c) <= 4))) return map;
  const spot = [2, 1, 3].flatMap((d) => hexesInRange(c, d).filter((h) => distance(h, c) === d)).find((h) => { const t = tiles.get(hexKey(h)); return !!t && t.cost === 1; });
  return spot ? { ...map, hex: paintHexes(map.hex, [hexKey(spot)], 'bedroll') } : map;
}
/** APEX 4.9 – the rune table stands at home, too. */
export function withRunes(map: SceneMap): SceneMap {
  const spawn = map.nodes.find((n) => n.kind === 'spawn'); if (!map.hex || !spawn) return map; const c = hexAt(map, spawn), tiles = decodeTiles(map.hex); if ([...tiles.values()].some((t) => t.id === RUNES)) return map;
  const at = [3, 2, 4, 5].flatMap((d) => hexesInRange(c, d).filter((h) => distance(h, c) === d)).find((h) => { const t = tiles.get(hexKey(h)); return !!t && t.cost === 1; }); return at ? { ...map, hex: paintHexes(map.hex, [hexKey(at)], RUNES) } : map;
}
/** APEX 4.4 – the class of whoever plays this profile's hero (the first one, if there are several). */
async function classOf(repo: Repo, cid: string, tokenIds: string[]): Promise<string | undefined> { for (const id of tokenIds) { const c = classesOf(parseStoredSheet((await repo.loadSheet(cid, id))?.data)).find((x) => x in CLASS_THINGS); if (c) return c; } return undefined; }
/** The things of the class are set up once in the own hideout; what is moved or cleared away afterwards stays that way. */
async function setUpClass(repo: Repo, cid: string, userId: string, tokenIds: string[], h: Hideout, by: string): Promise<void> {
  if (h.deco) return; const cls = await classOf(repo, cid, tokenIds); if (!cls) return;
  const map = parseMap((await repo.sceneCatalog!.get(cid, h.sceneId))?.published_metadata), s = map?.nodes.find((n) => n.kind === 'spawn'); if (!map?.hex || !s) return;
  if (!(await publish(repo, cid, h.sceneId, furnish(map, cls, hexAt(map, s), 3, 6, 6, 7, 'class')))) return;
  await update(repo, cid, by, (st) => { const d = downtimeOf(st), o = d.hideouts[userId]; if (o) st.downtime = { ...d, hideouts: { ...d.hideouts, [userId]: { ...o, deco: cls } } }; });
}
/**
 * APEX 4.8 – somebody comes out where it makes sense: beside the Obelisk they came from, in front of their portal. The nearest
 * free hex round `at`, never on somebody else, and never a walk across the map.
 */
export async function stepOut(by: AuthUser, repo: Repo, sceneId: string, tokenIds: string[], at: Axial): Promise<void> {
  const scene = await repo.sceneRuntime!.scene(by.campaignId, sceneId), map = scene && parseMap(scene.published_metadata); if (!map?.hex) return;
  const ctx = await sceneContext(repo, by.campaignId), pcs = await ctx.pcs!(sceneId, map), tiles = decodeTiles(map.hex), taken = new Set(pcs.filter((p) => !tokenIds.includes(p.tokenId)).map((p) => hexKey(hexAt(map, p))));
  const free = hexesInRange(at, 4).sort((a, b) => distance(a, at) - distance(b, at) || distance(a, ORIGIN) - distance(b, ORIGIN));
  for (const id of tokenIds) { const to = free.find((h) => { const t = tiles.get(hexKey(h)); return !!t && t.cost !== null && !taken.has(hexKey(h)); }); if (!to) return; taken.add(hexKey(to)); await placePc({ ...by, role: 'gm' }, repo, sceneId, id, hexCentre(map, to)); }
}
/** Where the Obelisk of a map stands. */
export const obeliskHex = (map: SceneMap | null): Axial | null => { const k = map?.hex && [...decodeTiles(map.hex)].find(([, t]) => t.id === 'obelisk')?.[0]; return k ? parseKey(k) : null; };
/** Whoever stands in what is now a wall or a tree steps back onto the square. */
async function seatAll(repo: Repo, by: AuthUser, sceneId: string): Promise<void> {
  const scene = await repo.sceneRuntime!.scene(by.campaignId, sceneId), map = scene && parseMap(scene.published_metadata); if (!map?.hex) return;
  const ctx = await sceneContext(repo, by.campaignId), pcs = await ctx.pcs!(sceneId, map), tiles = decodeTiles(map.hex), taken = new Set<string>();
  for (const p of pcs) { const k = hexKey(hexAt(map, p)), t = tiles.get(k); if (t && t.cost !== null && !taken.has(k)) { taken.add(k); continue; } await stepOut(by, repo, sceneId, [p.tokenId], ARRIVE); }
}
/** APEX 4.9 – in the world one is known by the name of one's hero, never by the name of the player. */
const heroName = (state: GameState, p: { tokenIds: string[]; displayName: string } | undefined): string => p?.tokenIds.map((id) => state.tokens[id]?.name).find(Boolean) ?? 'Somebody';
/** The names of the portals, in the order of the members. */
async function portalNames(repo: Repo, cid: string, members: string[]): Promise<string[]> { const [all, st] = await Promise.all([repo.profiles(cid), repo.loadState(cid)]); return members.map((id) => heroName(st!.state, all.find((p) => p.userId === id))); }
/** Names and everything that has to stand there are brought up to date (another hero is played, a new thing came into the plan). */
async function tendGroup(repo: Repo, cid: string, g: GroupHideout): Promise<boolean> { const names = await portalNames(repo, cid, g.members); for (let i = 0; i < 3; i++) { const cur = parseMap((await repo.sceneCatalog!.get(cid, g.sceneId))?.published_metadata), put = cur && stamp(cur, names); if (!put || put === cur) return false; if (await publish(repo, cid, g.sceneId, put)) return true; } return false; }
/** APEX 4.5 – the group hideout in a new land, after the same plan. The map from before stays in the archive (one click back). */
async function regrowGroup(repo: Repo, by: AuthUser, biome: string, variant: Variant): Promise<boolean> {
  const cid = by.campaignId, g = downtimeOf((await repo.loadState(cid))!.state).group; if (!g) return false;
  const cur = parseMap((await repo.sceneCatalog!.get(cid, g.sceneId))?.published_metadata), map = newGroupHome(biome, rand32() % 100000, variant, await portalNames(repo, cid, g.members));
  // only a map of the same plan can come back
  let last = g.v === GROUP_V ? g.last : undefined; if (cur && g.v === GROUP_V) { const keep = last && (await repo.sceneCatalog!.get(cid, last.sceneId)) ? last.sceneId : null, id = keep && (await publish(repo, cid, keep, cur)) ? keep : await createScene(repo, cid, 'Group hideout – before', cur); if (id) { last = { sceneId: id, biome: g.biome, ...(g.variant ? { variant: g.variant } : {}) }; const sc = await repo.sceneCatalog!.get(cid, id); if (sc && !sc.archived) await repo.sceneCatalog!.update(cid, id, sc.revision, { archived: true }).catch(() => null); } }
  return setGroup(repo, by, map, biome, variant, last);
}
async function setGroup(repo: Repo, by: AuthUser, map: SceneMap, biome: string, variant: string | undefined, last?: GroupHideout['last']): Promise<boolean> {
  const cid = by.campaignId, state = (await repo.loadState(cid))!.state, id = downtimeOf(state).group?.sceneId; if (!id) return false;
  // the chests of the fallen keep their row
  const graves = (heroesOf(state).graves ?? []).filter((x) => x.hex), row = new Map(graves.slice(0, GRAVE_SPOTS.length).map((x, i) => [x.id, hexKey(GRAVE_SPOTS[i])])); let hex = map.hex!; for (const k of row.values()) hex = paintHexes(hex, [k], 'chest');
  if (!(await publish(repo, cid, id, { ...map, hex }))) return false;
  // what burned, stood open or lay open there belongs to the old land
  await update(repo, cid, by.id, (s) => {
    const d = downtimeOf(s); if (d.group?.sceneId === id) { const { last: _l, variant: _v, ...g } = d.group; void _l; void _v; s.downtime = { ...d, group: { ...g, biome, ...(variant ? { variant } : {}), v: GROUP_V, ...(last ? { last } : {}) } }; }
    if (row.size && s.heroes?.graves) s.heroes = { ...s.heroes, graves: s.heroes.graves.map((x) => (row.has(x.id) ? { ...x, hex: row.get(x.id)! } : x)) };
    if (s.sceneThings?.[id]) { s.sceneThings = { ...s.sceneThings }; delete s.sceneThings[id]; }
  });
  await seatAll(repo, by, id).catch(() => undefined); return true;
}
/** A group hideout from an older plan is laid out anew – once, whoever comes first. */
async function renewGroup(repo: Repo, by: AuthUser, dt: DowntimeState): Promise<void> {
  const g = dt.group; if (!g || g.v === GROUP_V) return; let mine = false;
  await update(repo, by.campaignId, by.id, (s) => { const d = downtimeOf(s); mine = !!d.group && d.group.v !== GROUP_V; if (mine) s.downtime = { ...d, group: { ...d.group!, v: GROUP_V, last: undefined } }; });
  // the map from before is kept in the archive (Scenes)
  if (mine) { const old = parseMap((await repo.sceneCatalog!.get(by.campaignId, g.sceneId))?.published_metadata), id = old && (await createScene(repo, by.campaignId, 'Group hideout – before 4.8', old).catch(() => null)), sc = id ? await repo.sceneCatalog!.get(by.campaignId, id) : null; if (sc) await repo.sceneCatalog!.update(by.campaignId, sc.id, sc.revision, { archived: true }).catch(() => null); }
  if (mine && !(await setGroup(repo, by, newGroupHome(g.biome, rand32() % 100000, 'open', await portalNames(repo, by.campaignId, g.members)), g.biome, 'open').catch(() => false))) await update(repo, by.campaignId, by.id, (s) => { const d = downtimeOf(s); if (d.group) s.downtime = { ...d, group: { ...d.group, v: g.v } }; });
}
/** The game server asks this once when it opens: nobody has to look at the hideout first. */
export async function renewOldGroup(repo: Repo, campaignId: string): Promise<boolean> {
  const s = (await repo.loadState(campaignId))?.state, dt = s && downtimeOf(s); if (!s || !dt || !repo.sceneCatalog) return false;
  // APEX 4.9 – the hideouts carry the names of the heroes
  const all = await repo.profiles(campaignId); for (const [userId, h] of Object.entries(dt.hideouts)) { const name = `Hideout · ${heroName(s, all.find((x) => x.userId === userId))}`, sc = h.name !== name && !name.endsWith('Somebody') ? await repo.sceneCatalog.get(campaignId, h.sceneId) : null; if (!sc) continue; await repo.sceneCatalog.update(campaignId, sc.id, sc.revision, { name }); await update(repo, campaignId, userId, (st) => { const d = downtimeOf(st), o = d.hideouts[userId]; if (o) st.downtime = { ...d, hideouts: { ...d.hideouts, [userId]: { ...o, name } } }; }); }
  if (dt.group?.v === GROUP_V) await tendGroup(repo, campaignId, dt.group);
  if (!dt.group || dt.group.v === GROUP_V) return false;
  const p = (await repo.profiles(campaignId)).find((x) => x.role === 'gm' && x.active); if (!p) return false;
  await renewGroup(repo, { id: p.userId, campaignId, role: 'gm', profileKey: p.key, displayName: p.displayName, tokenIds: [] } as unknown as AuthUser, dt); return downtimeOf((await repo.loadState(campaignId))!.state).group?.v === GROUP_V;
}
/** APEX 4.9 – “armour off” used to take the weapons, too, and was easy to overlook: with this version it is on again, once. */
export async function armourOn(repo: Repo, campaignId: string): Promise<boolean> {
  const s = (await repo.loadState(campaignId))?.state; if (!s || s.armourRev) return false; let any = false;
  await update(repo, campaignId, (await repo.profiles(campaignId)).find((x) => x.role === 'gm')?.userId ?? '', (st, _ob, own) => { any = false; st.armourRev = 1; for (const t of Object.values(st.tokens)) if (t.equipment?.resting) { const o = own(t.id); o.equipment = { ...o.equipment!, resting: false }; any = true; } }); return any;
}
const furnished = (map: SceneMap) => withRunes(withBed(withChest(withObelisk(map))));
/** Whoever comes home is alive again: the dead rise, the dying wake, with one hit point – the rest takes sleep. */
export async function reviveAtHome(user: AuthUser, repo: Repo, tokenIds: string[]): Promise<void> {
  const state = (await repo.loadState(user.campaignId))?.state; if (!state) return;
  for (const id of tokenIds) for (let i = 0; i < 4; i++) {
    const row = await repo.loadSheet(user.campaignId, id), sheet = parseStoredSheet(row?.data), hp = sheet.hitPoints; if (!row || !hp || hp.current > 0 || hp.max <= 0) break;
    if ((await repo.saveSheet(user.campaignId, id, { ...sheet, hitPoints: { ...hp, current: 1 } }, row.version, user.id)) !== null) break;
  }
  if (tokenIds.some((id) => Object.values(state.sceneDying ?? {}).some((l) => l[id]))) await update(repo, user.campaignId, user.id, (s) => { for (const k of ['sceneDying', 'sceneEffects', 'sceneCombatLog', 'sceneFx'] as const) if (s[k]) (s as unknown as Record<string, unknown>)[k] = structuredClone(s[k]); for (const id of tokenIds) wakeAll(s, id); });
}

/** A new battle map of a land, with the keepsakes. */
function landMap(preset: HexPreset, radius: number, keep: Keepsake[]): SceneMap {
  const seed = rand32();
  const base = sceneTemplate('hex-battle', 'battle', seed) ?? emptyMap('battle');
  return furnished(stampKeepsakes(newHexScene(base, preset, radius, seed, 'battle'), keep));
}

/** A hideout of one's own in a land of one's choice, with what one always wants there. */
const homeMap = (biome: string, variant: Variant, keep: Keepsake[]): SceneMap => furnished(stampKeepsakes(newHome(biome, variant, rand32() % 100000), keep));

async function createScene(repo: Repo, cid: string, name: string, map: SceneMap): Promise<string | null> {
  const created = await repo.sceneCatalog!.create(cid, { category: 'battle', name: name.slice(0, 120) });
  const scene = await repo.sceneCatalog!.update(cid, created.id, created.revision, { metadata: map, is_draft: false, published_metadata: map, published_revision: 1 });
  return scene?.id ?? null;
}
async function publish(repo: Repo, cid: string, sceneId: string, map: SceneMap): Promise<boolean> {
  const sc = await repo.sceneCatalog!.get(cid, sceneId);
  if (!sc) return false;
  return !!(await repo.sceneCatalog!.update(cid, sceneId, sc.revision, { metadata: map, published_metadata: map }));
}

async function players(repo: Repo, cid: string) {
  const [profiles, assignments, members] = await Promise.all([repo.profiles(cid), repo.sceneRuntime!.assignments(cid), repo.members(cid)]);
  // only players who have joined the campaign can be moved (the database checks the membership)
  return profiles.filter((p) => p.active && p.role === 'player' && members.some((m) => m.userId === p.userId && m.role === 'player')).map((p) => ({ p, a: assignments.find((x) => x.user_id === p.userId) ?? null }));
}

/** Is this player in the camp or at home right now? (also asked by the Obelisk) */
export async function restsNow(repo: Repo, cid: string, userId: string, state: GameState): Promise<boolean> {
  const dt = downtimeOf(state);
  if (!dt.active || !repo.sceneRuntime) return false;
  const a = (await repo.sceneRuntime.assignments(cid)).find((x) => x.user_id === userId);
  return downtimePlace(dt, userId, a?.scene_id) !== 'away';
}

export async function downtimeRequest(user: AuthUser, method: string, body: unknown, repo: Repo): Promise<SceneResult> {
  if (!repo.sceneCatalog || !repo.sceneRuntime) return err(503, 'Scenes are unavailable.');
  const cid = user.campaignId;
  const stored = await repo.loadState(cid);
  if (!stored) return err(409, 'The campaign has not been initialised yet.');
  let dt = downtimeOf(stored.state);
  if (method === 'GET') {
    if (dt.group && dt.group.v !== GROUP_V) { await renewGroup(repo, user, dt).catch(() => undefined); dt = downtimeOf((await repo.loadState(cid))?.state ?? stored.state); }
    if (dt.group?.v === GROUP_V) await tendGroup(repo, cid, dt.group).catch(() => false);
    if (user.role === 'gm') {
      const list = await players(repo, cid);
      return { status: 200, body: { ...dt, active: list.some(({ p, a }) => downtimePlace(dt, p.userId, a?.scene_id) !== 'away'), presets: HIDEOUT_PRESETS, players: list.map(({ p, a }) => ({ userId: p.userId, name: p.displayName, tokenIds: p.tokenIds, sceneId: a?.scene_id ?? null, place: downtimePlace(dt, p.userId, a?.scene_id) })) } };
    }
    const own = dt.hideouts[user.id];
    const sc = own ? await repo.sceneCatalog.get(cid, own.sceneId) : null;
    const rests = await restsNow(repo, cid, user.id, stored.state);
    // APEX 3.4 – a hideout from before gets its Obelisk the first time its owner looks at it
    const cur = sc && parseMap(sc.published_metadata), put = cur && furnished(cur);
    if (own && put && put !== cur) { await publish(repo, cid, own.sceneId, put); sc!.published_metadata = put as never; }
    return { status: 200, body: { active: rests, mode: dt.mode, lands: HOME_LANDS, variants: VARIANTS, hideout: own ? { ...own, map: sc?.published_metadata ?? null } : null, obeliskOpen: rests || !!stored.state.obelisk?.anytime, friends: friendsOf(stored.state, user), knocks: (dt.knocks ?? []).filter((k) => k.to === user.id && Date.now() - k.at < KNOCK_MS).map(({ id, name }) => ({ id, name })), group: await groupView(repo, cid, dt, user, rests, stored.state) } };
  }
  if (method !== 'POST') return err(405, 'Method not allowed.');
  const v = body as Record<string, unknown> | null;
  if (!v || typeof v.action !== 'string') return err(400, 'Invalid downtime action.');
  return user.role === 'gm' ? gmAction(user, repo, v, stored.state) : playerAction(user, repo, v, stored.state);
}

/** The other heroes one can send things to. */
const friendsOf = (s: GameState, user: AuthUser) => Object.values(s.tokens).filter((t) => t.kind === 'player' && !user.tokenIds.includes(t.id)).map((t) => ({ tokenId: t.id, name: t.name }));
async function groupView(repo: Repo, cid: string, dt: DowntimeState, user: AuthUser, rests: boolean, state: GameState) {
  const g = dt.group, sc = g ? await repo.sceneCatalog!.get(cid, g.sceneId) : null, list = await players(repo, cid), names = new Map(list.map(({ p }) => [p.userId, heroName(state, p)])), here = list.find(({ p }) => p.userId === user.id)?.a?.scene_id;
  const live = sc && !sc.archived ? g : undefined, at = Object.entries(dt.hideouts).find(([id, h]) => id !== user.id && h.sceneId === here)?.[0];
  return { open: rests && dt.mode === 'home', ...(at ? { guestOf: names.get(at) ?? 'Somebody' } : {}), here: !!live && here === live.sceneId, member: !!live?.members.includes(user.id), members: (live?.members ?? []).map((id) => ({ name: names.get(id) ?? 'Somebody', there: list.some(({ p, a }) => p.userId === id && a?.scene_id === live!.sceneId), ...(id === user.id ? { me: true } : {}) })), ...(live ? { biome: live.biome, variant: live.variant ?? 'open', back: !!live.last } : {}), ...(live && here === live.sceneId ? { map: sc!.published_metadata } : {}) };
}

/** APEX 4.1 – the group hideout is there before the first one moves in: the GM waits there, merchants come by. */
export async function foundGroup(gm: AuthUser, repo: Repo, state: GameState): Promise<string | null> {
  const cid = gm.campaignId, g = downtimeOf(state).group, sc = g ? await repo.sceneCatalog!.get(cid, g.sceneId) : null; if (g && sc && !sc.archived) { await renewGroup(repo, gm, downtimeOf(state)); return g.sceneId; }
  const id = await createScene(repo, cid, 'Group hideout', newGroupHome('meadow', rand32() % 100000)); if (!id) return null; let now = id;
  const r = await update(repo, cid, gm.id, (s) => { const d = downtimeOf(s); if (d.group && d.group.sceneId !== g?.sceneId) { now = d.group.sceneId; return; } s.downtime = { ...d, group: { sceneId: id, members: [], biome: 'meadow', variant: 'open', v: GROUP_V } }; }); return r.ok ? now : null;
}
/** Battle maps on which nobody stands go into the archive (they can be brought back); fights that were left running there end. */
async function archiveOthers(gm: AuthUser, repo: Repo, state: GameState): Promise<SceneResult> {
  const cid = gm.campaignId, dt = downtimeOf(state), stay = new Set<string>([dt.campSceneId, dt.group?.sceneId, ...Object.values(dt.hideouts).map((h) => h.sceneId), ...Object.values(state.obelisk?.runs ?? {}).map((r) => r.sceneId), ...(await repo.sceneRuntime!.assignments(cid)).map((a) => a.scene_id)].filter((x): x is string => !!x));
  // the whole list first: archiving while one turns the pages would skip some
  const gone: string[] = [], all: SceneSummary[] = []; for (let i = 0; i < 40; i++) { const page = await repo.sceneCatalog!.list(cid, all.length, { category: 'battle', archived: false }); const fresh = page.filter((x) => !all.some((y) => y.id === x.id)); all.push(...fresh); if (!fresh.length) break; }
  for (const s of all) if (!s.is_legacy_arena && !stay.has(s.id) && (await repo.sceneCatalog!.update(cid, s.id, s.revision, { archived: true }).catch(() => null))) gone.push(s.id);
  if (gone.length) await update(repo, cid, gm.id, (s) => { const e = { ...(s.sceneEncounters ?? {}) }; let hit = false; for (const id of gone) if (e[id]) { delete e[id]; hit = true; } if (hit) s.sceneEncounters = e; });
  return { status: 200, body: { ok: true, message: gone.length ? `${gone.length} map${gone.length === 1 ? '' : 's'} archived. Bring them back in Scenes whenever you want.` : 'There is no other map to archive.' } };
}

/** APEX 4.5 – the group hideout in another land with one click, and back: the GM (any land), and every member (4.8: the lands a hideout may lie in). */
async function groupLand(gm: AuthUser, repo: Repo, v: Record<string, unknown>, state: GameState, anyLand = true): Promise<SceneResult> {
  const cid = gm.campaignId, busy = err(409, 'The group hideout changed meanwhile. Try again.');
  if (v.action === 'groupLand') {
    const b = typeof v.biome === 'string' && (anyLand || isHomeLand(v.biome)) ? biomeDef(v.biome) : null, variant = v.variant === undefined ? 'open' : v.variant; if (!b || !isVariant(variant)) return err(400, 'Unknown land.');
    const id = await foundGroup(gm, repo, state); if (!id) return err(409, 'The group hideout could not be founded.');
    return (await regrowGroup(repo, gm, b.id, variant)) ? { status: 200, body: { ok: true, message: `The group hideout now lies here: ${b.label}, ${VARIANTS.find((x) => x.id === variant)!.label.toLowerCase()}.`, sceneId: id } } : busy;
  }
  const g = downtimeOf(state).group, old = g?.last ? parseMap((await repo.sceneCatalog!.get(cid, g.last.sceneId))?.published_metadata) : null; if (!g?.last || !old) return err(404, 'There is no earlier group hideout.');
  const now = parseMap((await repo.sceneCatalog!.get(cid, g.sceneId))?.published_metadata); if (now) await publish(repo, cid, g.last.sceneId, now);
  return (await setGroup(repo, gm, stamp(old, await portalNames(repo, cid, g.members)), g.last.biome, g.last.variant, { sceneId: g.last.sceneId, biome: g.biome, ...(g.variant ? { variant: g.variant } : {}) })) ? { status: 200, body: { ok: true, message: 'The group hideout is as it was before.', sceneId: g.sceneId } } : busy;
}

async function gmAction(gm: AuthUser, repo: Repo, v: Record<string, unknown>, state: GameState): Promise<SceneResult> {
  const cid = gm.campaignId, rt = repo.sceneRuntime!;
  const dt = downtimeOf(state);
  if (v.action === 'group') { const id = await foundGroup(gm, repo, state); return id ? { status: 200, body: { ok: true, message: 'The group hideout is ready.', sceneId: id } } : err(409, 'The group hideout could not be founded.'); }
  if (v.action === 'groupLand' || v.action === 'groupBack') return groupLand(gm, repo, v, state);
  if (v.action === 'archiveOthers') return archiveOthers(gm, repo, state);
  if (v.action === 'start') {
    if (v.mode !== 'road' && v.mode !== 'home') return err(400, 'Choose on the road or at home.');
    const list = await players(repo, cid);
    // everybody left meanwhile (moved by hand): that downtime is over
    if (dt.active && list.some(({ p, a }) => downtimePlace(dt, p.userId, a?.scene_id) !== 'away')) return err(409, 'Downtime is already running – end it first.');
    if (!list.length) return err(409, 'No active player profiles.');
    const from: Record<string, string | null> = Object.fromEntries(list.map(({ p, a }) => [p.userId, a?.scene_id ?? null]));
    const next: DowntimeState = { ...emptyDowntime(), hideouts: { ...dt.hideouts }, ...(dt.group ? { group: dt.group } : {}), active: true, mode: v.mode, since: new Date().toISOString(), from };
    const failed: string[] = [];
    if (v.mode === 'road') {
      // the land the party stopped in: the scene most of them stand on
      const counts = new Map<string, number>();
      for (const { a } of list) if (a?.scene_id) counts.set(a.scene_id, (counts.get(a.scene_id) ?? 0) + 1);
      const here = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0];
      const cur = here ? await rt.scene(cid, here) : null;
      const curMap = cur ? parseMap(cur.published_metadata) : null;
      const preset = curMap?.hex ? campPresetFor([...decodeTiles(curMap.hex).values()].map((t) => t.id)) : 'forest';
      const label = HIDEOUT_PRESETS.find((p) => p.id === preset)?.label ?? 'Wilds';
      const campId = await createScene(repo, cid, `Camp · ${label}`, landMap(preset, 9, CAMP_KEEP));
      if (!campId) return err(409, 'The camp could not be made.');
      next.campSceneId = campId;
      const moved = await rt.transition(gm, campId, list.map(({ p, a }) => ({ userId: p.userId, revision: a?.revision ?? 0 })), crypto.randomUUID());
      if (!moved.ok) return err(409, moved.error ?? 'The party could not be moved to the camp.');
      await placeArrivals(gm, repo, campId).catch(() => undefined);
    } else {
      for (const { p, a } of list) {
        let h = next.hideouts[p.userId];
        if (!h || !(await rt.scene(cid, h.sceneId))) {
          const preset: HexPreset = h?.preset ?? 'forest', keep = h?.keep ?? DEFAULT_KEEP;
          const id = await createScene(repo, cid, `Hideout · ${heroName(state, p)}`, homeMap(h?.biome ?? 'forest', isVariant(h?.variant) ? h.variant : 'open', keep));
          if (!id) { failed.push(p.displayName); continue; }
          h = { sceneId: id, preset, keep, name: `Hideout · ${heroName(state, p)}`, biome: h?.biome ?? 'forest', variant: h?.variant ?? 'open' };
          next.hideouts[p.userId] = h;
        } else {
          // hideouts from before 3.4 get their Obelisk (and a chest, if somebody painted over it)
          const cur = parseMap((await repo.sceneCatalog!.get(cid, h.sceneId))?.published_metadata), put = cur && furnished(cur);
          if (put && put !== cur) await publish(repo, cid, h.sceneId, put);
        }
        const moved = await rt.transition(gm, h.sceneId, [{ userId: p.userId, revision: a?.revision ?? 0 }], crypto.randomUUID());
        if (!moved.ok) failed.push(p.displayName);
        else { await placeArrivals(gm, repo, h.sceneId).catch(() => undefined); await reviveAtHome(gm, repo, p.tokenIds); }
      }
    }
    const saved = await update(repo, cid, gm.id, (s) => { s.downtime = next; });
    if (!saved.ok) return err(409, saved.error);
    if (v.mode === 'home') for (const { p } of list) { const h = next.hideouts[p.userId]; if (h) await setUpClass(repo, cid, p.userId, p.tokenIds, h, gm.id); }
    // APEX 4.1 – the GM goes along: to the group hideout, or into the camp
    const goes = v.mode === 'road' ? next.campSceneId : (await foundGroup(gm, repo, { ...state, downtime: next })) ?? undefined;
    const where = v.mode === 'road' ? 'The party makes camp.' : 'Everyone travels home to their hideout.';
    return { status: 200, body: { ok: true, message: failed.length ? `${where} Not moved: ${failed.join(', ')}.` : where, ...(goes ? { sceneId: goes } : {}) } };
  }
  if (v.action === 'end') {
    if (!dt.active) return err(409, 'There is no downtime to end.');
    if (v.sceneId !== undefined && v.sceneId !== null && (typeof v.sceneId !== 'string' || !(await rt.scene(cid, v.sceneId)))) return err(400, 'Unknown scene.');
    await recallAllTrials(gm, repo);
    const list = await players(repo, cid);
    const away = new Set([dt.campSceneId, dt.group?.sceneId, ...Object.values(dt.hideouts).map((h) => h.sceneId)].filter(Boolean) as string[]);
    for (const { p, a } of list) {
      if (!a || !a.scene_id || !away.has(a.scene_id)) continue; // the GM moved them meanwhile
      const target = v.sceneId !== undefined ? (v.sceneId as string | null) : dt.from[p.userId] ?? null;
      const sc = target ? await rt.scene(cid, target) : null;
      const dest = sc && !sc.archived && !sc.is_draft ? sc.id : null;
      const moved = await rt.transition(gm, dest, [{ userId: p.userId, revision: a.revision }], crypto.randomUUID());
      if (moved.ok && dest) await placeArrivals(gm, repo, dest).catch(() => undefined);
    }
    if (dt.campSceneId) { const sc = await repo.sceneCatalog!.get(cid, dt.campSceneId); if (sc && !sc.archived) await repo.sceneCatalog!.update(cid, sc.id, sc.revision, { archived: true }).catch(() => null); }
    const saved = await update(repo, cid, gm.id, (s) => { s.downtime = { ...downtimeOf(s), active: false, from: {}, campSceneId: undefined }; });
    return saved.ok ? { status: 200, body: { ok: true, message: 'Downtime ends – back to the adventure.' } } : err(409, saved.error);
  }
  return err(400, 'Invalid downtime action.');
}

async function playerAction(user: AuthUser, repo: Repo, v: Record<string, unknown>, state: GameState): Promise<SceneResult> {
  const cid = user.campaignId;
  const dt = downtimeOf(state);
  // ---- the chest
  if (v.action === 'stashPut' || v.action === 'stashTake' || v.action === 'stashUnworn') {
    if (typeof v.tokenId !== 'string' || !user.tokenIds.includes(v.tokenId)) return err(403, 'This is not your character.');
    if (!state.obelisk?.anytime && !(await restsNow(repo, cid, user.id, state))) return err(409, 'Your chest is at your camp or home – it opens during downtime.');
    if (v.action !== 'stashUnworn' && typeof v.itemId !== 'string') return err(400, 'Choose an item.');
    let n = 0;
    const r = await update(repo, cid, user.id, (_s, _ob, own) => {
      const t = own(v.tokenId as string);
      if (!t) return 'Character not found.';
      if (v.action === 'stashUnworn') { n = stashUnworn(t, new Set(Object.values(t.equipment?.slots ?? {}).filter(Boolean) as string[])); return; }
      return (v.action === 'stashPut' ? stashPut(t, v.itemId as string) : stashTake(t, v.itemId as string)) ?? undefined;
    });
    if (!r.ok) return err(409, r.error);
    return { status: 200, body: { ok: true, message: v.action === 'stashUnworn' ? `${n} item${n === 1 ? '' : 's'} put in the chest.` : v.action === 'stashPut' ? 'Put in the chest.' : 'Taken from the chest.' } };
  }
  // ---- the hideout (the player's own place)
  const own: Hideout | undefined = dt.hideouts[user.id];
  const gated = (m: SceneMap) => (dt.group?.members.includes(user.id) ? withHomeGate(m) : m);
  if (v.action === 'land' || v.action === 'keep') {
    const biome = v.action === 'land' ? v.biome : own?.biome ?? 'forest', variant = v.action === 'land' ? v.variant ?? 'open' : own?.variant ?? 'open', keep = v.action === 'keep' ? parseKeep(v.keep) : own?.keep ?? DEFAULT_KEEP;
    if (!isHomeLand(biome) || !isVariant(variant) || !keep) return err(400, 'Invalid hideout.');
    let sceneId = own?.sceneId && (await repo.sceneRuntime!.scene(cid, own.sceneId)) ? own.sceneId : null;
    // the keepsakes move, the land stays as the player shaped it
    const cur = v.action === 'keep' && sceneId ? parseMap((await repo.sceneCatalog!.get(cid, sceneId))?.published_metadata) : null, map = gated(cur ? furnished(stampKeepsakes(cur, keep)) : homeMap(biome, variant, keep));
    if (sceneId) { if (!(await publish(repo, cid, sceneId, map))) return err(409, 'The hideout changed meanwhile. Try again.'); }
    else { sceneId = await createScene(repo, cid, `Hideout · ${heroName(state, user)}`, map); if (!sceneId) return err(409, 'The hideout could not be made.'); }
    const h: Hideout = { sceneId, preset: own?.preset ?? 'forest', keep, name: own?.name ?? `Hideout · ${heroName(state, user)}`, ...(cur && !own?.biome ? {} : { biome, variant }), ...(v.action === 'keep' && own?.deco ? { deco: own.deco } : {}) };
    const r = await update(repo, cid, user.id, (s) => { const d = downtimeOf(s); s.downtime = { ...d, hideouts: { ...d.hideouts, [user.id]: h } }; }); if (r.ok) await setUpClass(repo, cid, user.id, user.tokenIds, h, user.id);
    if (r.ok && !cur) { const gm = await gmActor(user, repo); if (gm) await seatAll(repo, gm, sceneId).catch(() => undefined); }
    return r.ok ? { status: 200, body: { ok: true, message: v.action === 'land' ? 'Your hideout has a new land.' : 'Your hideout is arranged.' } } : err(409, r.error);
  }
  if (v.action === 'save') {
    if (!own) return err(409, 'Choose a land for your hideout first.');
    const map = parseMap(v.map);
    if (!map?.hex || map.unit !== 'feet') return err(400, 'Invalid hideout map.');
    const sc = await repo.sceneCatalog!.get(cid, own.sceneId);
    const before = parseMap(sc?.published_metadata);
    // the player shapes the land and its lights and labels – no enemies, no hidden GM notes, the arrival stays
    const spawn = map.nodes.find((n) => n.kind === 'spawn') ?? before?.nodes.find((n) => n.kind === 'spawn');
    if (!spawn) return err(400, 'The hideout needs an arrival point.');
    const clean: SceneMap = gated(furnished({ ...map, gmNotes: '', nodes: [...map.nodes.filter((n) => n.kind !== 'enemies' && n.kind !== 'spawn' && n.kind !== 'goodie'), spawn], backgroundAsset: null, playerBackgroundAsset: null }));
    return (await publish(repo, cid, own.sceneId, clean)) ? { status: 200, body: { ok: true, message: 'Hideout saved.' } } : err(409, 'The hideout changed meanwhile. Reload it.');
  }
  // ---- APEX 4.8: the group hideout. The first time a portal opens in the own hideout; from then on one walks through it.
  if (v.action === 'openPortal' || v.action === 'joinGroup' || v.action === 'goHome' || v.action === 'leaveGroup') {
    if (dt.mode !== 'home' || !(await restsNow(repo, cid, user.id, state))) return err(409, 'The portals sleep. They wake when the GM sends everyone home.');
    const gm = await gmActor(user, repo); if (!gm) return err(503, 'The campaign has no active GM profile.');
    const names = async () => portalNames(repo, cid, downtimeOf((await repo.loadState(cid))!.state).group?.members ?? []);
    const signed = async (id: string) => { const list = await names(); for (let i = 0; i < 4; i++) { const cur = parseMap((await repo.sceneCatalog!.get(cid, id))?.published_metadata), put = cur && stamp(cur, list); if (!put || put === cur || (await publish(repo, cid, id, put))) return; } };
    const a = (await repo.sceneRuntime!.assignments(cid)).find((x) => x.user_id === user.id); let target: string, at: Axial | null = null;
    if (v.action === 'openPortal' || v.action === 'joinGroup') {
      const id = await foundGroup(gm, repo, state); if (!id) return err(409, 'The group hideout could not be founded.');
      // the place in the arc is taken first: two who arrive at once do not get the same portal
      let mine = -1; const r = await update(repo, cid, user.id, (s) => { const d = downtimeOf(s); if (!d.group) return 'The group hideout is gone.'; mine = d.group.members.indexOf(user.id); if (mine < 0) { if (d.group.members.length >= PORTALS) return 'The arc of portals is full.'; mine = d.group.members.length; s.downtime = { ...d, group: { ...d.group, members: [...d.group.members, user.id] } }; } }); if (!r.ok) return err(409, r.error);
      await signed(id);
      if (own) { const home = parseMap((await repo.sceneCatalog!.get(cid, own.sceneId))?.published_metadata), put = home && withHomeGate(home); if (put && put !== home) await publish(repo, cid, own.sceneId, put); }
      if (v.action === 'openPortal') return { status: 200, body: { ok: true, message: 'A portal opens. It leads to the group hideout.' } };
      target = id; at = portalStep(mine);
    } else {
      if (!own) return err(409, 'You have no hideout of your own yet.'); target = own.sceneId;
      if (v.action === 'leaveGroup' && dt.group) {
        await update(repo, cid, user.id, (s) => { const d = downtimeOf(s); if (d.group) s.downtime = { ...d, group: { ...d.group, members: d.group.members.filter((x) => x !== user.id) } }; }); await signed(dt.group.sceneId);
        const home = parseMap((await repo.sceneCatalog!.get(cid, own.sceneId))?.published_metadata), g = home && gateOf(home); if (home?.hex && g) await publish(repo, cid, own.sceneId, { ...home, hex: paintHexes(home.hex, [hexKey(g)], 'flowers'), nodes: home.nodes.filter((n) => n.id !== 'portal-group') });
      }
      at = gateOf(parseMap((await repo.sceneCatalog!.get(cid, target))?.published_metadata)!);
    }
    await reviveAtHome(gm, repo, user.tokenIds);
    if (a?.scene_id !== target) { const moved = await repo.sceneRuntime!.transition(gm, target, [{ userId: user.id, revision: a?.revision ?? 0 }], crypto.randomUUID()); if (!moved.ok) return err(409, moved.error ?? 'You could not be moved.'); if (at) await stepOut(gm, repo, target, user.tokenIds, at).catch(() => undefined); await placeArrivals(gm, repo, target).catch(() => undefined); }
    return { status: 200, body: { ok: true, message: v.action === 'joinGroup' ? 'Welcome to the group hideout.' : v.action === 'goHome' ? 'Back in your own hideout.' : 'You left the group hideout. Your portal has closed.' } };
  }
  if (v.action === 'groupLand' || v.action === 'groupBack') {
    if (!dt.group?.members.includes(user.id)) return err(403, 'Only members shape the group hideout.');
    const gm = await gmActor(user, repo); return gm ? groupLand(gm, repo, v, state, false) : err(503, 'The campaign has no active GM profile.');
  }
  // ---- APEX 4.4: the portals – one's own leads home, at somebody else's one knocks
  if (v.action === 'gate') {
    if (dt.mode !== 'home' || !(await restsNow(repo, cid, user.id, state))) return err(409, 'The portal sleeps. It wakes when the GM sends everyone home.');
    const owner = Number.isInteger(v.portal) ? dt.group?.members[v.portal as number] : undefined; if (!owner) return err(404, 'This portal leads nowhere yet.');
    if (owner === user.id) return playerAction(user, repo, { action: 'goHome' }, state);
    const p = (await players(repo, cid)).find((x) => x.p.userId === owner); if (!p || !dt.hideouts[owner]) return err(409, 'Nobody lives behind this portal at the moment.');
    if (dt.knocks?.some((k) => k.from === user.id && k.to === owner && Date.now() - k.at < KNOCK_MS)) return { status: 200, body: { ok: true, message: `You have knocked. ${heroName(state, p.p)} has not answered yet.` } };
    const r = await update(repo, cid, user.id, (s) => { const d = downtimeOf(s); s.downtime = { ...d, knocks: [...(d.knocks ?? []).filter((k) => k.from !== user.id && Date.now() - k.at < KNOCK_MS), { id: crypto.randomUUID().slice(0, 8), from: user.id, name: heroName(state, user), to: owner, at: Date.now() }] }; });
    return r.ok ? { status: 200, body: { ok: true, message: `You knock at ${heroName(state, p.p)}’s portal.` } } : err(409, r.error);
  }
  if (v.action === 'answer') {
    const k = dt.knocks?.find((x) => x.id === v.id && x.to === user.id); if (!k) return err(404, 'Nobody is at the gate any more.'); const drop = () => update(repo, cid, user.id, (s) => { const d = downtimeOf(s); s.downtime = { ...d, knocks: (d.knocks ?? []).filter((x) => x.id !== k.id) }; });
    if (v.ok !== true) { await drop(); return { status: 200, body: { ok: true, message: `${k.name} stays outside.` } }; }
    if (!own) return err(409, 'You have no hideout of your own yet.'); if (Date.now() - k.at > KNOCK_MS) { await drop(); return err(409, `${k.name} has gone away again.`); }
    if (dt.mode !== 'home' || !(await restsNow(repo, cid, k.from, state))) { await drop(); return err(409, `${k.name} is not at home any more.`); }
    const gm = await gmActor(user, repo); if (!gm) return err(503, 'The campaign has no active GM profile.'); const a = (await repo.sceneRuntime!.assignments(cid)).find((x) => x.user_id === k.from);
    const moved = await repo.sceneRuntime!.transition(gm, own.sceneId, [{ userId: k.from, revision: a?.revision ?? 0 }], crypto.randomUUID()); if (!moved.ok) return err(409, moved.error ?? 'The portal does not open.'); const guest = (await players(repo, cid)).find((x) => x.p.userId === k.from), door = gateOf(parseMap((await repo.sceneCatalog!.get(cid, own.sceneId))?.published_metadata)!); if (guest && door) await stepOut(gm, repo, own.sceneId, guest.p.tokenIds, door).catch(() => undefined); await placeArrivals(gm, repo, own.sceneId).catch(() => undefined); await drop();
    return { status: 200, body: { ok: true, message: `${k.name} comes through the gate.` } };
  }
  if (v.action === 'saveGroup') {
    const g = dt.group, base = parseMap(v.base), next = parseMap(v.map); if (!g || !g.members.includes(user.id)) return err(403, 'Open your portal first.'); if (!base?.hex || !next?.hex) return err(400, 'Invalid map.'); const list = await portalNames(repo, cid, g.members);
    // the chests of the fallen stay, too
    const fixed = new Set([...FIXED, ...(heroesOf(state).graves ?? []).flatMap((x) => (x.hex ? [x.hex as ReturnType<typeof hexKey>] : []))]);
    for (let i = 0; i < 4; i++) {
      const cur = parseMap((await repo.sceneCatalog!.get(cid, g.sceneId))?.published_metadata); if (!cur?.hex) return err(409, 'The group hideout is gone.');
      const m = mergeHome(cur, base, next, fixed); if (!m) return err(409, 'The group hideout was laid out anew meanwhile. Close the editor and open it again.');
      if (await publish(repo, cid, g.sceneId, stamp(m.map, list))) return { status: 200, body: { ok: true, message: `Group hideout saved.${m.refused ? ' The Obelisk, chests, market, portals and the road stay where they are.' : ''}` } };
    }
    return err(409, 'Somebody else saved at the same moment. Try again.');
  }
  // ---- APEX 3.8: something for a friend, from pack to pack
  if (v.action === 'sendItem') {
    if (typeof v.tokenId !== 'string' || !user.tokenIds.includes(v.tokenId)) return err(403, 'This is not your character.'); if (typeof v.itemId !== 'string' || typeof v.to !== 'string') return err(400, 'Choose an item and somebody.');
    const quantity = v.quantity === undefined ? 1 : Number(v.quantity); if (!Number.isSafeInteger(quantity) || quantity < 1) return err(400, 'Invalid quantity.'); let said = '';
    const r = await update(repo, cid, user.id, (s, ob, own2) => {
      const id = v.tokenId as string, to = v.to as string; if (s.tokens[to]?.kind !== 'player') return 'Choose another hero.'; if (Object.values(ob.runs ?? {}).some((x) => x.tokenIds?.includes(id))) return 'Not from inside the Obelisk.';
      if (Object.keys(s.sceneEncounters ?? {}).some((k) => activeEncounter(s, k)?.participants.some((p) => p.tokenId === id))) return 'In a fight things go from hand to hand: stand next to each other and use “Give to”.';
      own2(id); own2(to); const x = giveItem(s, id, to, v.itemId as string, quantity, () => `it-${crypto.randomUUID().slice(0, 8)}`); if (typeof x === 'string') return x; said = `${x.name} sent to ${s.tokens[to].name}.`;
    });
    return r.ok ? { status: 200, body: { ok: true, message: said } } : err(409, r.error);
  }
  return err(400, 'Invalid downtime action.');
}
