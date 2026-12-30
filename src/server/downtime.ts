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
import { distance, hexKey, hexesInRange, parseKey } from '../game/hex.js';
import {
  GROUP_V,
  CAMP_KEEP, DEFAULT_KEEP, KEEPSAKES, HIDEOUT_PRESETS, campPresetFor, downtimeOf, downtimePlace, emptyDowntime, isHideoutPreset, parseKeep, stashPut, stashTake, stashUnworn,
  type DowntimeState, type Hideout, type Keepsake,
} from '../game/downtime.js';
import { gmActor, recallAllTrials, update } from './obelisk.js';
import { mergeHome, moveIn, moveOut, newGroupHome, PLOTS, PLOT_R, regrow } from '../campaign/groupHome.js';
import { giveItem } from '../game/groundItems.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { placeArrivals } from './sceneTurns.js';
import { placePc } from './sceneMotion.js';
import { sceneContext } from './sceneRuntime.js';
import { parseStoredSheet } from './sceneLocal.js';
import { wakeAll } from './dying.js';
import { plotCentre } from '../campaign/groupHome.js';
import { CLASS_THINGS, furnish, withHomeGate } from '../campaign/homeStyle.js';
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
  if ([...tiles].some(([k, t]) => isBed(t.id) && (!at || distance(parseKey(k as never), c) <= PLOT_R))) return map;
  const spot = [2, 1, 3].flatMap((d) => hexesInRange(c, d).filter((h) => distance(h, c) === d)).find((h) => { const t = tiles.get(hexKey(h)); return !!t && t.cost === 1; });
  return spot ? { ...map, hex: paintHexes(map.hex, [hexKey(spot)], 'bedroll') } : map;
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
/** The maps and classes of everybody who lives on a plot. */
async function neighbours(repo: Repo, cid: string, dt: DowntimeState): Promise<Parameters<typeof regrow>[2]> {
  const profiles = await repo.profiles(cid);
  return Promise.all((dt.group?.plots ?? []).map(async (id) => { if (!id) return null; const h = dt.hideouts[id]; return { home: h ? parseMap((await repo.sceneCatalog!.get(cid, h.sceneId))?.published_metadata) : null, preset: h?.preset, cls: await classOf(repo, cid, profiles.find((p) => p.userId === id)?.tokenIds ?? []) }; }));
}
/** Whoever stands in what is now a wall or a tree steps back onto the green. */
async function seatAll(repo: Repo, by: AuthUser, sceneId: string): Promise<void> {
  const scene = await repo.sceneRuntime!.scene(by.campaignId, sceneId), map = scene && parseMap(scene.published_metadata); if (!map?.hex) return;
  const ctx = await sceneContext(repo, by.campaignId), pcs = await ctx.pcs!(sceneId, map), tiles = decodeTiles(map.hex), taken = new Set<string>(), free = hexesInRange({ q: 0, r: 0 }, 5).sort((a, b) => distance(a, { q: 1, r: 1 }) - distance(b, { q: 1, r: 1 }));
  for (const p of pcs) {
    const k = hexKey(hexAt(map, p)), t = tiles.get(k); if (t && t.cost !== null && !taken.has(k)) { taken.add(k); continue; }
    const to = free.find((h) => { const x = tiles.get(hexKey(h)); return !!x && x.cost !== null && !taken.has(hexKey(h)); }); if (!to) continue; taken.add(hexKey(to)); await placePc({ ...by, role: 'gm' }, repo, sceneId, p.tokenId, hexCentre(map, to));
  }
}
/**
 * APEX 4.5 – the group hideout in a new land: the green, the road and the borders come fresh out of the generator, everybody
 * keeps the plot, the corner of the own hideout and the gate. The map from before stays in the archive (one click back).
 */
async function regrowGroup(repo: Repo, by: AuthUser, biome: string): Promise<boolean> {
  const cid = by.campaignId, dt = downtimeOf((await repo.loadState(cid))!.state), g = dt.group; if (!g) return false;
  const cur = parseMap((await repo.sceneCatalog!.get(cid, g.sceneId))?.published_metadata), map = furnishedGroup(regrow(biome, rand32() % 100000, await neighbours(repo, cid, dt)), g.plots);
  let last = g.last; if (cur) { const keep = last && (await repo.sceneCatalog!.get(cid, last.sceneId)) && g.v === GROUP_V ? last.sceneId : null; const id = keep && (await publish(repo, cid, keep, cur)) ? keep : await createScene(repo, cid, 'Group hideout – before', cur); if (id) { last = { sceneId: id, biome: g.biome }; const sc = await repo.sceneCatalog!.get(cid, id); if (sc && !sc.archived) await repo.sceneCatalog!.update(cid, id, sc.revision, { archived: true }).catch(() => null); } }
  return setGroup(repo, by, map, biome, last);
}
async function setGroup(repo: Repo, by: AuthUser, map: SceneMap, biome: string, last?: { sceneId: string; biome: string }): Promise<boolean> {
  const cid = by.campaignId, id = downtimeOf((await repo.loadState(cid))!.state).group?.sceneId; if (!id || !(await publish(repo, cid, id, map))) return false;
  // what burned, stood open or lay open there belongs to the old land
  await update(repo, cid, by.id, (s) => { const d = downtimeOf(s); if (d.group?.sceneId === id) s.downtime = { ...d, group: { ...d.group, biome, v: GROUP_V, ...(last ? { last } : {}) } }; if (s.sceneThings?.[id]) { s.sceneThings = { ...s.sceneThings }; delete s.sceneThings[id]; } });
  await seatAll(repo, by, id).catch(() => undefined); return true;
}
/** A group hideout from an older generator is set up anew – once, whoever comes first. */
async function renewGroup(repo: Repo, by: AuthUser, dt: DowntimeState): Promise<void> {
  const g = dt.group; if (!g || g.v === GROUP_V) return; let mine = false;
  await update(repo, by.campaignId, by.id, (s) => { const d = downtimeOf(s); mine = !!d.group && d.group.v !== GROUP_V; if (mine) s.downtime = { ...d, group: { ...d.group!, v: GROUP_V, last: undefined } }; });
  if (mine && !(await regrowGroup(repo, by, g.biome).catch(() => false))) await update(repo, by.campaignId, by.id, (s) => { const d = downtimeOf(s); if (d.group) s.downtime = { ...d, group: { ...d.group, v: g.v } }; });
}
const furnished = (map: SceneMap) => withBed(withChest(withObelisk(map)));
/** The common ground: the Obelisk, and a chest on every plot somebody lives on. */
const furnishedGroup = (map: SceneMap, plots: Array<string | null>) => plots.reduce((m, p, i) => (p ? withBed(withChest(m, plotCentre(i)), plotCentre(i)) : m), withObelisk(map));
/** Whoever comes home is alive again: the dead rise, the dying wake, with at least half of their hit points. */
export async function reviveAtHome(user: AuthUser, repo: Repo, tokenIds: string[]): Promise<void> {
  const state = (await repo.loadState(user.campaignId))?.state; if (!state) return;
  for (const id of tokenIds) for (let i = 0; i < 4; i++) {
    const row = await repo.loadSheet(user.campaignId, id), sheet = parseStoredSheet(row?.data), hp = sheet.hitPoints; if (!row || !hp || hp.current > 0 || hp.max <= 0) break;
    if ((await repo.saveSheet(user.campaignId, id, { ...sheet, hitPoints: { ...hp, current: Math.max(1, Math.ceil(hp.max / 2)) } }, row.version, user.id)) !== null) break;
  }
  if (tokenIds.some((id) => Object.values(state.sceneDying ?? {}).some((l) => l[id]))) await update(repo, user.campaignId, user.id, (s) => { for (const k of ['sceneDying', 'sceneEffects', 'sceneCombatLog', 'sceneFx'] as const) if (s[k]) (s as unknown as Record<string, unknown>)[k] = structuredClone(s[k]); for (const id of tokenIds) wakeAll(s, id); });
}

/** A new battle map of a land, with the keepsakes. */
function landMap(preset: HexPreset, radius: number, keep: Keepsake[]): SceneMap {
  const seed = rand32();
  const base = sceneTemplate('hex-battle', 'battle', seed) ?? emptyMap('battle');
  return furnished(stampKeepsakes(newHexScene(base, preset, radius, seed, 'battle'), keep));
}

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
    return { status: 200, body: { active: rests, mode: dt.mode, presets: HIDEOUT_PRESETS, hideout: own ? { ...own, map: sc?.published_metadata ?? null } : null, obeliskOpen: rests || !!stored.state.obelisk?.anytime, friends: friendsOf(stored.state, user), knocks: (dt.knocks ?? []).filter((k) => k.to === user.id && Date.now() - k.at < KNOCK_MS).map(({ id, name }) => ({ id, name })), group: await groupView(repo, cid, dt, user, rests) } };
  }
  if (method !== 'POST') return err(405, 'Method not allowed.');
  const v = body as Record<string, unknown> | null;
  if (!v || typeof v.action !== 'string') return err(400, 'Invalid downtime action.');
  return user.role === 'gm' ? gmAction(user, repo, v, stored.state) : playerAction(user, repo, v, stored.state);
}

/** The other heroes one can send things to. */
const friendsOf = (s: GameState, user: AuthUser) => Object.values(s.tokens).filter((t) => t.kind === 'player' && !user.tokenIds.includes(t.id)).map((t) => ({ tokenId: t.id, name: t.name }));
async function groupView(repo: Repo, cid: string, dt: DowntimeState, user: AuthUser, rests: boolean) {
  const g = dt.group, sc = g ? await repo.sceneCatalog!.get(cid, g.sceneId) : null, list = await players(repo, cid), names = new Map(list.map(({ p }) => [p.userId, p.displayName])), here = list.find(({ p }) => p.userId === user.id)?.a?.scene_id;
  const live = sc && !sc.archived ? g : undefined, mine = live ? live.plots.indexOf(user.id) : -1;
  const at = Object.entries(dt.hideouts).find(([id, h]) => id !== user.id && h.sceneId === here)?.[0];
  return { open: rests && dt.mode === 'home', ...(at ? { guestOf: names.get(at) ?? 'Somebody' } : {}), here: !!live && here === live.sceneId, plot: mine < 0 ? null : mine, plots: Array.from({ length: PLOTS }, (_, i) => { const id = live?.plots[i]; return id ? { name: names.get(id) ?? 'Somebody', there: list.some(({ p, a }) => p.userId === id && a?.scene_id === live!.sceneId) } : null; }), ...(live && here === live.sceneId ? { map: sc!.published_metadata } : {}) };
}

/** APEX 4.1 – the group hideout is there before the first one moves in: the GM waits there, merchants come by. */
export async function foundGroup(gm: AuthUser, repo: Repo, state: GameState): Promise<string | null> {
  const cid = gm.campaignId, g = downtimeOf(state).group, sc = g ? await repo.sceneCatalog!.get(cid, g.sceneId) : null; if (g && sc && !sc.archived) { await renewGroup(repo, gm, downtimeOf(state)); return g.sceneId; }
  const id = await createScene(repo, cid, 'Group hideout', newGroupHome('meadow', rand32() % 100000)); if (!id) return null; let now = id;
  const r = await update(repo, cid, gm.id, (s) => { const d = downtimeOf(s); if (d.group && d.group.sceneId !== g?.sceneId) { now = d.group.sceneId; return; } s.downtime = { ...d, group: { sceneId: id, plots: Array(PLOTS).fill(null), biome: 'meadow', v: GROUP_V } }; }); return r.ok ? now : null;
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

async function gmAction(gm: AuthUser, repo: Repo, v: Record<string, unknown>, state: GameState): Promise<SceneResult> {
  const cid = gm.campaignId, rt = repo.sceneRuntime!;
  const dt = downtimeOf(state);
  if (v.action === 'group') { const id = await foundGroup(gm, repo, state); return id ? { status: 200, body: { ok: true, message: 'The group hideout is ready.', sceneId: id } } : err(409, 'The group hideout could not be founded.'); }
  // ---- APEX 4.5: the group hideout in another land with one click, and back
  if (v.action === 'groupLand') {
    const b = typeof v.biome === 'string' ? biomeDef(v.biome) : null; if (!b) return err(400, 'Unknown land.');
    const id = await foundGroup(gm, repo, state); if (!id) return err(409, 'The group hideout could not be founded.');
    return (await regrowGroup(repo, gm, b.id)) ? { status: 200, body: { ok: true, message: `The group hideout now lies here: ${b.label}. Everybody kept their plot.`, sceneId: id } } : err(409, 'The group hideout changed meanwhile. Try again.');
  }
  if (v.action === 'groupBack') {
    const g = dt.group, old = g?.last ? parseMap((await repo.sceneCatalog!.get(cid, g.last.sceneId))?.published_metadata) : null; if (!g?.last || !old) return err(404, 'There is no earlier group hideout.');
    const now = parseMap((await repo.sceneCatalog!.get(cid, g.sceneId))?.published_metadata); if (now) await publish(repo, cid, g.last.sceneId, now);
    return (await setGroup(repo, gm, old, g.last.biome, { sceneId: g.last.sceneId, biome: g.biome })) ? { status: 200, body: { ok: true, message: 'The group hideout is as it was before.', sceneId: g.sceneId } } : err(409, 'The group hideout changed meanwhile. Try again.');
  }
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
          const id = await createScene(repo, cid, `Hideout · ${p.displayName}`, landMap(preset, 8, keep));
          if (!id) { failed.push(p.displayName); continue; }
          h = { sceneId: id, preset, keep, name: `Hideout · ${p.displayName}` };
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
  if (v.action === 'preset' || v.action === 'keep') {
    const preset = v.action === 'preset' ? v.preset : own?.preset ?? 'forest';
    const keep = v.action === 'keep' ? parseKeep(v.keep) : own?.keep ?? DEFAULT_KEEP;
    if (!isHideoutPreset(preset) || !keep) return err(400, 'Invalid hideout.');
    let sceneId = own?.sceneId && (await repo.sceneRuntime!.scene(cid, own.sceneId)) ? own.sceneId : null;
    let map: SceneMap;
    if (v.action === 'keep' && sceneId) {
      // the keepsakes move, the land stays as the player shaped it
      const sc = await repo.sceneCatalog!.get(cid, sceneId);
      const cur = parseMap(sc?.published_metadata) ?? landMap(preset, 8, []);
      map = furnished(stampKeepsakes(cur, keep));
    } else map = landMap(preset, 8, keep);
    if (sceneId) { if (!(await publish(repo, cid, sceneId, map))) return err(409, 'The hideout changed meanwhile. Try again.'); }
    else { sceneId = await createScene(repo, cid, `Hideout · ${user.displayName}`, map); if (!sceneId) return err(409, 'The hideout could not be made.'); }
    const h: Hideout = { sceneId, preset, keep, name: own?.name ?? `Hideout · ${user.displayName}`, ...(v.action === 'keep' && own?.deco ? { deco: own.deco } : {}) };
    const r = await update(repo, cid, user.id, (s) => { const d = downtimeOf(s); s.downtime = { ...d, hideouts: { ...d.hideouts, [user.id]: h } }; }); if (r.ok) await setUpClass(repo, cid, user.id, user.tokenIds, h, user.id);
    return r.ok ? { status: 200, body: { ok: true, message: v.action === 'preset' ? 'Your hideout has a new land.' : 'Your hideout is arranged.' } } : err(409, r.error);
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
    const clean: SceneMap = furnished({ ...map, gmNotes: '', nodes: [...map.nodes.filter((n) => n.kind !== 'enemies' && n.kind !== 'spawn' && n.kind !== 'goodie'), spawn], backgroundAsset: null, playerBackgroundAsset: null });
    return (await publish(repo, cid, own.sceneId, clean)) ? { status: 200, body: { ok: true, message: 'Hideout saved.' } } : err(409, 'The hideout changed meanwhile. Reload it.');
  }
  // ---- APEX 3.8: the group hideout
  if (v.action === 'joinGroup' || v.action === 'goHome' || v.action === 'leaveGroup') {
    if (dt.mode !== 'home' || !(await restsNow(repo, cid, user.id, state))) return err(409, 'The group hideout is open when the GM sends everyone home.');
    const gm = await gmActor(user, repo); if (!gm) return err(503, 'The campaign has no active GM profile.');
    const a = (await repo.sceneRuntime!.assignments(cid)).find((x) => x.user_id === user.id), scene = dt.group ? await repo.sceneCatalog!.get(cid, dt.group.sceneId) : null; let group = scene && !scene.archived ? dt.group : undefined, target: string;
    if (v.action === 'joinGroup' && group) await renewGroup(repo, user, dt);
    if (v.action === 'joinGroup') {
      const home = own ? parseMap((await repo.sceneCatalog!.get(cid, own.sceneId))?.published_metadata) : null;
      if (!group) { const map = newGroupHome('meadow', rand32() % 100000), id = await createScene(repo, cid, 'Group hideout', map); if (!id) return err(409, 'The group hideout could not be founded.'); group = { sceneId: id, plots: Array(PLOTS).fill(null), biome: 'meadow', v: GROUP_V }; }
      let plot = group.plots.indexOf(user.id);
      if (plot < 0) {
        plot = Number.isInteger(v.plot) && (v.plot as number) >= 0 && (v.plot as number) < PLOTS && !group.plots[v.plot as number] ? (v.plot as number) : group.plots.findIndex((x) => !x); if (plot < 0) return err(409, 'All six plots are taken.');
        // the plot is taken first: two who arrive at once do not get the same one
        let got = -1; const made = group; const r = await update(repo, cid, user.id, (s) => { const d = downtimeOf(s), g = d.group && d.group.sceneId === made.sceneId ? d.group : d.group && dt.group?.sceneId !== d.group.sceneId ? d.group : made; got = g.plots.indexOf(user.id); if (got < 0) got = g.plots[plot] ? g.plots.findIndex((x) => !x) : plot; if (got < 0) return 'All six plots are taken.'; group = { ...g, plots: g.plots.map((x, i) => (i === got ? user.id : x)) }; s.downtime = { ...d, group }; }); if (!r.ok) return err(409, r.error); plot = got;
        const people = group.plots.filter(Boolean).length; for (let i = 0; i < 4; i++) { const cur = parseMap((await repo.sceneCatalog!.get(cid, group.sceneId))?.published_metadata); if (cur?.hex && (await publish(repo, cid, group.sceneId, moveIn(cur, plot, home, people, { preset: own?.preset, cls: await classOf(repo, cid, user.tokenIds), biome: group.biome })))) break; }
      }
      target = group.sceneId; if (own && home) { const put = withHomeGate(home); if (put !== home) await publish(repo, cid, own.sceneId, put); }
    } else {
      if (!own) return err(409, 'You have no hideout of your own yet.'); target = own.sceneId;
      if (v.action === 'leaveGroup' && group && group.plots.includes(user.id)) { const plot = group.plots.indexOf(user.id), cur = parseMap((await repo.sceneCatalog!.get(cid, group.sceneId))?.published_metadata); if (cur?.hex) await publish(repo, cid, group.sceneId, moveOut(cur, plot, group.biome)); await update(repo, cid, user.id, (s) => { const d = downtimeOf(s); if (d.group) s.downtime = { ...d, group: { ...d.group, plots: d.group.plots.map((x) => (x === user.id ? null : x)) } }; }); }
    }
    // APEX 4.0 – groups from before get their chests, and whoever comes here dead does not stay so
    if (group && target === group.sceneId) { const cur = parseMap((await repo.sceneCatalog!.get(cid, target))?.published_metadata), put = cur && furnishedGroup(cur, group.plots); if (put && put !== cur) await publish(repo, cid, target, put); }
    await reviveAtHome(gm, repo, user.tokenIds);
    if (a?.scene_id !== target) { const moved = await repo.sceneRuntime!.transition(gm, target, [{ userId: user.id, revision: a?.revision ?? 0 }], crypto.randomUUID()); if (!moved.ok) return err(409, moved.error ?? 'You could not be moved.'); await placeArrivals(gm, repo, target).catch(() => undefined); }
    return { status: 200, body: { ok: true, message: v.action === 'joinGroup' ? 'Welcome to the group hideout. Your corner stands on your plot.' : v.action === 'goHome' ? 'Back in your own hideout.' : 'You moved out. Your plot is free again.' } };
  }
  // ---- APEX 4.4: the gates on the plots – one's own leads home, at somebody else's one knocks
  if (v.action === 'gate') {
    if (dt.mode !== 'home' || !(await restsNow(repo, cid, user.id, state))) return err(409, 'The gate sleeps. It wakes when the GM sends everyone home.');
    const owner = Number.isInteger(v.plot) ? dt.group?.plots[v.plot as number] : undefined; if (!owner) return err(404, 'This gate leads nowhere yet.');
    if (owner === user.id) return playerAction(user, repo, { action: 'goHome' }, state);
    const p = (await players(repo, cid)).find((x) => x.p.userId === owner); if (!p || !dt.hideouts[owner]) return err(409, 'Nobody lives behind this gate at the moment.');
    if (dt.knocks?.some((k) => k.from === user.id && k.to === owner && Date.now() - k.at < KNOCK_MS)) return { status: 200, body: { ok: true, message: `You have knocked. ${p.p.displayName} has not answered yet.` } };
    const r = await update(repo, cid, user.id, (s) => { const d = downtimeOf(s); s.downtime = { ...d, knocks: [...(d.knocks ?? []).filter((k) => k.from !== user.id && Date.now() - k.at < KNOCK_MS), { id: crypto.randomUUID().slice(0, 8), from: user.id, name: user.displayName, to: owner, at: Date.now() }] }; });
    return r.ok ? { status: 200, body: { ok: true, message: `You knock at ${p.p.displayName}’s gate.` } } : err(409, r.error);
  }
  if (v.action === 'answer') {
    const k = dt.knocks?.find((x) => x.id === v.id && x.to === user.id); if (!k) return err(404, 'Nobody is at the gate any more.'); const drop = () => update(repo, cid, user.id, (s) => { const d = downtimeOf(s); s.downtime = { ...d, knocks: (d.knocks ?? []).filter((x) => x.id !== k.id) }; });
    if (v.ok !== true) { await drop(); return { status: 200, body: { ok: true, message: `${k.name} stays outside.` } }; }
    if (!own) return err(409, 'You have no hideout of your own yet.'); if (Date.now() - k.at > KNOCK_MS) { await drop(); return err(409, `${k.name} has gone away again.`); }
    if (dt.mode !== 'home' || !(await restsNow(repo, cid, k.from, state))) { await drop(); return err(409, `${k.name} is not at home any more.`); }
    const gm = await gmActor(user, repo); if (!gm) return err(503, 'The campaign has no active GM profile.'); const a = (await repo.sceneRuntime!.assignments(cid)).find((x) => x.user_id === k.from);
    const moved = await repo.sceneRuntime!.transition(gm, own.sceneId, [{ userId: k.from, revision: a?.revision ?? 0 }], crypto.randomUUID()); if (!moved.ok) return err(409, moved.error ?? 'The gate does not open.'); await placeArrivals(gm, repo, own.sceneId).catch(() => undefined); await drop();
    return { status: 200, body: { ok: true, message: `${k.name} comes through the gate.` } };
  }
  if (v.action === 'saveGroup') {
    const g = dt.group, base = parseMap(v.base), next = parseMap(v.map); if (!g || !g.plots.includes(user.id)) return err(403, 'Move in first.'); if (!base?.hex || !next?.hex) return err(400, 'Invalid map.');
    for (let i = 0; i < 4; i++) {
      const cur = parseMap((await repo.sceneCatalog!.get(cid, g.sceneId))?.published_metadata); if (!cur?.hex) return err(409, 'The group hideout is gone.');
      const m = mergeHome(cur, base, next, g.plots.indexOf(user.id), new Set(g.plots.flatMap((x, n) => (x ? [n] : [])))); if (!m) return err(409, 'The hideout grew meanwhile. Close the editor and open it again.');
      if (await publish(repo, cid, g.sceneId, furnishedGroup(m.map, g.plots))) return { status: 200, body: { ok: true, message: `Group hideout saved.${m.refused ? ` ${m.refused} hex${m.refused === 1 ? '' : 'es'} on other people’s plots stayed as they are.` : ''}` } };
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
