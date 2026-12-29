/**
 * APEX 2.11 – the Obelisk on the server (op `obelisk`). Players start a solo trial for their own character; the
 * server builds the fight with the same tools the GM uses (random encounter proposal → battle scene → enemies →
 * initiative → enemy AI) and moves the player there. The player's client then calls `tick`: the server checks the
 * outcome and, while the fight goes on, lets the enemy AI take one step. Scene actions that only the GM may take
 * (creating scenes, assigning players, placing and steering enemies) run as the campaign's GM profile – the player
 * never gets those rights for anything but their own trial.
 *
 * A trial does not touch campaign hit points, spell slots or timed effects: they are put back afterwards. A victory
 * opens the next tier (or a guardian's gate) and drops loot; a death throws the climb back to the last safe point and
 * tells hero and GM what happened. Leaving works only at the extraction obelisk on the map.
 */
import { restsNow } from './downtime.js';
import type { AuthUser, Repo } from './repo.js';
import type { SceneResult } from './scenes.js';
import type { GameState, Item, Token } from '../game/types.js';
import { emptyMap } from '../campaign/maps.js';
import { newHexScene } from '../campaign/hexScene.js';
import { sceneTemplate } from '../campaign/templates.js';
import { livingMap } from '../game/living.js';
import { bestiary } from '../game/bestiary.js';
import { enemiesOf } from '../game/sceneCombat.js';
import { groundItems, takeGroundItem } from '../game/groundItems.js';
import { sheetLevel } from '../game/progression.js';
import { parseStoredSheet } from './sceneLocal.js';
import { placeArrivals, rememberCurrentVision, sceneTurnRequest } from './sceneTurns.js';
import { effectsOf, addEffect, hiddenEffect, removeEffect } from '../game/combatEffects.js';
import { hpBonusOf } from '../game/gearSheet.js';
import { itemRulesOf } from '../game/items/rules.js';
import { crown, dueTricks, guardianOf, helper, type Trick } from '../game/obeliskBosses.js';
import { witness } from '../game/chronicle.js';
import { pushFx } from '../game/sceneFx.js';
import { logCombat } from '../game/sceneCombat.js';
import { recapOf, type DeathRecap } from '../game/deathRecap.js';
import { redactItem } from '../game/items/instance.js';
import { spotsAround } from '../game/groups.js';
import { downtimeOf } from '../game/downtime.js';
import type { SceneMap } from '../campaign/maps.js';
import { parseMap } from '../campaign/maps.js';
import { hexAt, hexCentre, hexReach, paintHexes, passable } from '../campaign/hexScene.js';
import { distance, hexKey, neighbors, parseKey } from '../game/hex.js';
import {
  afterClear, afterDeath, clampTier, climbOf, clockText, emptyRecord, fightOutcome, freshSheet, keysFound, MAX_ALERTS, MAX_KEYSTONES, OBELISK_MAX, obeliskLog, obeliskLoot, obeliskOf, obeliskLiving, tierPlan,
  rankTime, recordOf, restoreLost, tierLevel, type ObeliskRecord, type ObeliskRun, type ObeliskState, type SheetSnap,
} from '../game/obelisk.js';

const uuid = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x);
const rand32 = () => crypto.getRandomValues(new Uint32Array(1))[0];
const err = (status: number, error: string): SceneResult => ({ status, body: { error } });

/** The last outcome, shown to the player once. */
export interface ObeliskResult {
  outcome: 'victory' | 'defeat' | 'withdrawn' | 'recalled'; tier: number; at: string; loot?: string[];
  /** APEX 3.4 */
  boss?: string; ms?: number; place?: number; of?: number; best?: boolean; keys?: number; items?: Item[]; recap?: DeathRecap; floor?: number; gate?: number; unlocked?: number;
}
type RecordWithLast = ObeliskRecord & { last?: ObeliskResult };

/** The campaign's GM profile as an acting user (scene creation, assignment and the enemy AI need GM rights). */
export async function gmActor(user: AuthUser, repo: Repo): Promise<AuthUser | null> {
  if (user.role === 'gm') return user;
  const gm = (await repo.profiles(user.campaignId)).find((p) => p.role === 'gm' && p.active);
  return gm ? { ...user, id: gm.userId, role: 'gm', profileKey: gm.key, displayName: gm.displayName, tokenIds: [] } : null;
}

/**
 * Optimistic state update of the Obelisk part (and the tokens `fn` touches – it clones them with `own`). `fn`
 * returns an error text to refuse. Retries when someone else wrote in between.
 */
export async function update(repo: Repo, campaignId: string, by: string, fn: (s: GameState, ob: ObeliskState, own: (id: string) => Token) => string | void): Promise<{ ok: true; state: GameState } | { ok: false; error: string }> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const stored = await repo.loadState(campaignId);
    if (!stored) return { ok: false, error: 'The campaign has not been initialised yet.' };
    const s: GameState = { ...stored.state, tokens: { ...stored.state.tokens } };
    const ob: ObeliskState = structuredClone(obeliskOf(stored.state));
    const cloned = new Set<string>();
    const own = (id: string) => { if (!cloned.has(id)) { s.tokens[id] = structuredClone(s.tokens[id]); cloned.add(id); } return s.tokens[id]; };
    const refused = fn(s, ob, own);
    if (typeof refused === 'string') return { ok: false, error: refused };
    s.obelisk = ob;
    witness(stored.state, s);
    const v = await repo.saveState(campaignId, s, stored.version, by);
    if (v !== null) return { ok: true, state: s };
  }
  return { ok: false, error: 'The campaign changed at the same time. Please try again.' };
}

/** Sheet write with retries: `fn` gets the parsed sheet and returns the new one (or null to leave it). */
async function editSheet(repo: Repo, user: AuthUser, tokenId: string, fn: (s: ReturnType<typeof parseStoredSheet>) => ReturnType<typeof parseStoredSheet> | null): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await repo.loadSheet(user.campaignId, tokenId);
    const next = fn(parseStoredSheet(row?.data));
    if (!next) return true;
    if ((await repo.saveSheet(user.campaignId, tokenId, next, row?.version ?? 0, user.id)) !== null) return true;
  }
  return false;
}

const SCENE_KEYS = ['sceneEncounters', 'sceneClocks', 'sceneAi', 'sceneEnemies', 'sceneLights', 'sceneCombatLog', 'sceneFx', 'sceneAltitude', 'sceneUpper', 'sceneReactions', 'scenePendingCasts', 'sceneEffects', 'sceneShield', 'sceneExtend', 'sceneThings', 'sceneUsed', 'sceneAlert', 'sceneConcentration', 'scenePendingHits', 'sceneReadied', 'scenePendingMoves', 'sceneItems', 'sceneAmmo', 'sceneUndo'] as const;
/** Drops everything the trial's scene left in the shared state (enemies, effects, log …). */
function forgetScene(s: GameState, sceneId: string) {
  // thrown weapons go back to their owners
  for (const g of groundItems(s, sceneId)) { const t = g.owner ? s.tokens[g.owner] : undefined; if (t) { s.tokens[t.id] = structuredClone(t); takeGroundItem(s, sceneId, g.id, s.tokens[t.id]); } }
  for (const k of SCENE_KEYS) {
    const m = s[k] as Record<string, unknown> | undefined;
    if (m && sceneId in m) { const { [sceneId]: _gone, ...rest } = m; (s as unknown as Record<string, unknown>)[k] = rest; }
  }
}

const publicRun = (r: ObeliskRun) => ({ id: r.id, tokenId: r.tokenId, tokenIds: r.tokenIds, tier: r.tier, sceneId: r.sceneId, startedAt: r.startedAt, name: r.name, ...(r.boss ? { boss: r.boss.name } : {}), ...(r.extract ? { extract: r.extract } : {}) });
const playerRecord = (r: RecordWithLast) => ({ unlocked: r.unlocked, best: r.best, keystones: r.keystones, clears: r.clears, deaths: r.deaths, floor: r.floor ?? 1, bosses: r.bosses ?? 0, ...(r.gate ? { gate: r.gate } : {}), ...(r.last ? { last: r.last } : {}) });

export async function obeliskRequest(user: AuthUser, method: string, body: unknown, repo: Repo): Promise<SceneResult> {
  if (method === 'GET') return status(user, repo);
  if (method !== 'POST') return err(405, 'Method not allowed.');
  const v = body as Record<string, unknown> | null;
  if (!v || typeof v.action !== 'string') return err(400, 'Invalid Obelisk action.');
  if (user.role === 'gm') return gmAction(user, repo, v);
  if (v.action === 'start') return start(user, repo, v);
  if (v.action === 'tick') return tick(user, repo);
  if (v.action === 'withdraw') return withdraw(user, repo);
  return err(400, 'Invalid Obelisk action.');
}

async function status(user: AuthUser, repo: Repo): Promise<SceneResult> {
  const stored = await repo.loadState(user.campaignId);
  if (!stored) return { status: 200, body: { characters: [], run: null, keystonesRequired: false } };
  const s = stored.state, ob = obeliskOf(s);
  const ids = user.role === 'gm' ? Object.values(s.tokens).filter((t) => t.kind === 'player').map((t) => t.id) : user.tokenIds.filter((id) => s.tokens[id]?.kind === 'player');
  const characters = await Promise.all(ids.slice(0, 40).map(async (id) => {
    const sheet = parseStoredSheet((await repo.loadSheet(user.campaignId, id).catch(() => null))?.data);
    const r = recordOf(s, id) as RecordWithLast;
    return { tokenId: id, name: s.tokens[id].name, level: sheetLevel(sheet), record: user.role === 'gm' ? r : playerRecord(r) };
  }));
  if (user.role === 'gm') return { status: 200, body: { keystonesRequired: !!ob.keystonesRequired, anytime: !!ob.anytime, downtime: !!s.downtime?.active, characters, runs: Object.values(ob.runs ?? {}).map(publicRun), alerts: ob.alerts ?? [], log: ob.log ?? [], board: ob.board ?? [] } };
  const run = ob.runs?.[user.id];
  return { status: 200, body: { keystonesRequired: !!ob.keystonesRequired, anytime: !!ob.anytime, downtime: await restsNow(repo, user.campaignId, user.id, s), characters, run: run ? publicRun(run) : null, max: OBELISK_MAX, board: ob.board ?? [] } };
}

async function start(user: AuthUser, repo: Repo, v: Record<string, unknown>): Promise<SceneResult> {
  if (user.role !== 'player') return err(403, 'Only players enter the Obelisk.');
  if (typeof v.tokenId !== 'string' || !user.tokenIds.includes(v.tokenId)) return err(403, 'This is not your character.');
  if (!Number.isSafeInteger(v.tier)) return err(400, 'Choose a tier.');
  const tier = clampTier(v.tier as number);
  if (!repo.sceneCatalog || !repo.sceneRuntime) return err(503, 'Scenes are unavailable.');
  const stored = await repo.loadState(user.campaignId);
  if (!stored) return err(409, 'The campaign has not been initialised yet.');
  const state = stored.state, ob = obeliskOf(state), token = state.tokens[v.tokenId];
  if (!token || token.kind !== 'player') return err(404, 'Character not found.');
  if (ob.runs?.[user.id]) return err(409, 'A trial is already running.');
  const rec = recordOf(state, token.id);
  const boss = v.boss === true;
  if (boss && rec.gate !== tier) return err(403, 'No guardian waits for you there.');
  if (tier > rec.unlocked) return err(403, 'This tier is still sealed. Clear a lower one first.');
  const price = boss || ob.keystonesRequired ? 1 : 0;
  if (rec.keystones < price) return err(409, boss ? 'The guardian’s gate needs an Obelisk key. Clear tiers to find one.' : 'The Obelisk asks for a key. Clear tiers to find one, or ask your GM.');
  // APEX 2.12 – the Obelisk opens during downtime (unless the GM keeps it open at all times)
  if (!ob.anytime && !(await restsNow(repo, user.campaignId, user.id, state))) return err(409, 'The Obelisk opens during downtime – when the GM sends you to camp or home.');
  const gm = await gmActor(user, repo);
  if (!gm) return err(503, 'The campaign has no active GM profile.');
  const a = await repo.sceneRuntime.assignment(user.campaignId, user.id);
  const prevSceneId = a?.scene_id ?? null;
  const tokens = user.tokenIds.filter((id) => state.tokens[id]?.kind === 'player');
  if (prevSceneId) {
    const e = state.sceneEncounters?.[prevSceneId];
    if (e?.status === 'active' && e.participants.some((p) => tokens.some((id) => p.tokenId === id || p.id === `pc-${id}`))) return err(409, 'Finish the fight you are in first.');
  }
  const sheets = await Promise.all(tokens.map(async (id) => parseStoredSheet((await repo.loadSheet(user.campaignId, id))?.data)));
  if (sheets.some((s) => !s.hitPoints || s.hitPoints.max <= 0)) return err(409, 'Your character sheet needs hit points before you can enter the Obelisk.');

  // ---- the fight: proposal → scene → enemies → AI
  const seed = rand32();
  const guard = boss ? guardianOf(tier) : null, found = obeliskLiving(tier, tokens.length, seed, bestiary({ ...state, party: { level: tierPlan(tier).partyLevel } }));
  const proposal = guard ? { name: `${guard.name}, ${guard.title}`, entries: [{ templateId: guard.template, spot: -1 }] } : { name: found.name, entries: found.entries };
  const name = `Obelisk · ${guard ? `Guardian ${tier / 4}` : `Tier ${tier}`} · ${token.name}`.slice(0, 120);
  const created = await repo.sceneCatalog.create(user.campaignId, { category: 'battle', name });
  const base = sceneTemplate('hex-battle', 'battle', seed) ?? emptyMap('battle');
  const live = guard ? null : livingMap(base, found, (seed ^ 0x5bd1e995) >>> 0), { map, extract } = withExit(live?.map ?? newHexScene(base, guard?.land ?? 'stonecircle', 11, (seed ^ 0x5bd1e995) >>> 0, 'battle'), seed);
  const scene = await repo.sceneCatalog.update(user.campaignId, created.id, created.revision, { metadata: map, is_draft: false, published_metadata: map, published_revision: 1 });
  if (!scene) return err(409, 'The trial could not be prepared. Please try again.');
  const sceneId = scene.id;
  const scrap = async () => { const s2 = await repo.sceneCatalog!.get(user.campaignId, sceneId); if (s2) await repo.sceneCatalog!.update(user.campaignId, sceneId, s2.revision, { archived: true }).catch(() => null); };
  const placed = await sceneTurnRequest(gm, 'POST', { sceneId, action: 'encounter', op: 'apply', situation: 'lair', seed, entries: proposal.entries.map((e) => ({ templateId: e.templateId, side: 'enemy', ...(live?.spots[e.spot] ? { at: live.spots[e.spot], up: live.spots[e.spot].up } : {}) })) }, repo);
  if (placed.status !== 200) { await scrap(); return err(409, (placed.body as { error?: string }).error ?? 'The enemies could not be placed.'); }
  await sceneTurnRequest(gm, 'POST', { sceneId, action: 'ai', on: true }, repo);
  // a lone foe fights until it falls; a band may lose its nerve and run for the extraction obelisk. Guardians are crowned.
  let bossId: string | undefined;
  await update(repo, user.campaignId, gm.id, (s) => {
    const list = s.sceneEnemies?.[sceneId] ?? [];
    s.sceneEnemies = { ...(s.sceneEnemies ?? {}), [sceneId]: guard ? list.map((e, n) => { if (n) return e; bossId = e.id; return crown(e, guard, tier); }) : list.length < 2 ? list.map((e) => ({ ...e, fearless: true })) : list };
  });

  // ---- the run (and the keystone) before the player moves: a failed move takes it back
  const run: ObeliskRun = { id: crypto.randomUUID(), userId: user.id, tokenId: token.id, tokenIds: tokens, tier, sceneId, prevSceneId, startedAt: new Date().toISOString(), name: proposal.name, snapshot: {}, ...(guard ? { boss: { id: guard.id, name: guard.name, ...(bossId ? { enemyId: bossId } : {}), done: [] } } : {}), ...(extract ? { extract } : {}) };
  sheets.forEach((sh, i) => { const snap: SheetSnap = { hitPoints: sh.hitPoints, resources: sh.resources, spellEffects: sh.spellEffects, ...(sh.wildShape ? { wildShape: sh.wildShape } : {}) }; run.snapshot[tokens[i]] = structuredClone(snap); });
  const saved = await update(repo, user.campaignId, user.id, (_s, o) => {
    if (o.runs?.[user.id]) return 'A trial is already running.';
    const r = climbOf({ ...emptyRecord(), ...(o.records[token.id] ?? {}) });
    if (r.keystones < price) return 'The Obelisk asks for a key.';
    r.keystones -= price;
    o.records[token.id] = r;
    o.runs = { ...(o.runs ?? {}), [user.id]: run };
    obeliskLog(o, run.startedAt, `${token.name} enters the Obelisk – ${guard ? 'the gate after ' : ''}tier ${tier} (${proposal.name}).`);
  });
  if (!saved.ok) { await scrap(); return err(409, saved.error); }
  // full strength for the trial (the campaign values come back afterwards)
  for (const id of tokens) await editSheet(repo, user, id, (s) => { const f = freshSheet(s, hpBonusOf(s, state.tokens[id], itemRulesOf(state))); const { wildShape: _w, ...rest } = f; return { ...rest, spellEffects: [] }; });
  const moved = await repo.sceneRuntime.transition(gm, sceneId, [{ userId: user.id, revision: a?.revision ?? 0 }], crypto.randomUUID());
  if (!moved.ok) {
    await finish(gm, repo, run, 'recalled', false);
    return err(409, moved.error ?? 'You could not be moved to the Obelisk.');
  }
  await placeArrivals(gm, repo, sceneId).catch(() => undefined);
  // a fresh fight: everybody rolls – the hero and every enemy on the map
  const rolled = await sceneTurnRequest(gm, 'POST', { sceneId, action: 'startInitiative' }, repo).catch(() => null);
  const init = (rolled?.body as { message?: string } | undefined)?.message;
  await rememberCurrentVision(gm, repo, sceneId).catch(() => undefined);
  return { status: 200, body: { ok: true, run: publicRun(run), message: `The Obelisk awakens: ${proposal.name}. ${guard ? `${guard.hint} ` : ''}${init ?? ''}`.trim() } };
}

/** One beat of a trial: the outcome, or one step of the enemy AI. */
async function tick(user: AuthUser, repo: Repo): Promise<SceneResult> {
  const stored = await repo.loadState(user.campaignId);
  const run = stored ? obeliskOf(stored.state).runs?.[user.id] : undefined;
  if (!stored || !run) return { status: 200, body: { run: null } };
  const gm = await gmActor(user, repo);
  if (!gm || !repo.sceneRuntime) return err(503, 'The campaign has no active GM profile.');
  const a = await repo.sceneRuntime.assignment(user.campaignId, user.id);
  if (a?.scene_id !== run.sceneId) return finish(gm, repo, run, 'recalled', false);
  const heroes = await Promise.all(run.tokenIds.map(async (id) => { const sh = parseStoredSheet((await repo.loadSheet(user.campaignId, id))?.data); return { current: sh.hitPoints?.current ?? 0, wildShape: !!sh.wildShape }; }));
  const outcome = fightOutcome({ foes: enemiesOf(stored.state, run.sceneId), heroes });
  if (outcome) return finish(gm, repo, run, outcome, true);
  if (run.boss) { const said = await playTricks(gm, repo, run, stored.state, heroes); if (said) return { status: 200, body: { run: publicRun(run), message: said, ai: { idle: false, wait: false, step: 'trick', done: false } } }; }
  // the fight goes on: initiative must run, then the AI takes a step
  if (stored.state.sceneEncounters?.[run.sceneId]?.status !== 'active') await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'startInitiative' }, repo);
  if (!stored.state.sceneAi?.[run.sceneId]?.on) await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'ai', on: true }, repo);
  const r = await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'aiStep' }, repo);
  const b = (r.body ?? {}) as { message?: string; ai?: { idle?: boolean; wait?: boolean; step?: string; done?: boolean } };
  // the hidden morale rolls stay with the GM
  return { status: 200, body: { run: publicRun(run), ...(b.message ? { message: b.message } : {}), ai: b.ai ? { idle: !!b.ai.idle, wait: !!b.ai.wait, step: b.ai.step, done: !!b.ai.done } : { idle: true } } };
}

/** The extraction obelisk: a far corner the hero can walk to. */
function withExit(map: SceneMap, seed: number): { map: SceneMap; extract?: { x: number; y: number } } {
  const spawn = map.nodes.find((n) => n.kind === 'spawn');
  if (!spawn || !map.hex) return { map };
  const start = hexAt(map, spawn), reach = [...hexReach(map, spawn, 5000).keys()].map(parseKey);
  const far = reach.filter((h) => passable(map, h) && neighbors(h).filter((n) => passable(map, n)).length >= 4).map((h) => ({ h, d: distance(h, start) })).sort((a, b) => b.d - a.d);
  if (!far.length) return { map };
  const good = far.filter((x) => x.d >= far[0].d * 0.7), pick = good[seed % good.length].h;
  return { map: { ...map, hex: paintHexes(map.hex, [hexKey(pick)], 'obelisk') }, extract: hexCentre(map, pick) };
}

/** A guardian's tricks: what his hit points have set off since the last beat. Returns what is said. */
async function playTricks(gm: AuthUser, repo: Repo, run: ObeliskRun, state: GameState, heroes: Array<{ current: number }>): Promise<string> {
  void heroes;
  const g = guardianOf(run.tier), list = enemiesOf(state, run.sceneId), boss = list.find((e) => e.id === run.boss!.enemyId);
  if (!boss || boss.defeated) return '';
  const actor = `npc-${boss.id}`, warded = effectsOf(state, run.sceneId, actor).find((e) => e.key === 'guardian-ward');
  if (warded && !list.some((e) => e.id !== boss.id && !e.defeated)) {
    await update(repo, gm.campaignId, gm.id, (s) => { removeEffect(s, run.sceneId, actor, warded.id); logCombat(s, run.sceneId, `${boss.name} stands alone – his ward breaks.`); });
    return `${boss.name} stands alone – his ward breaks.`;
  }
  const trick: Trick | undefined = dueTricks(g, boss.hp / boss.maxHp, run.boss!.done)[0];
  if (!trick) return '';
  const scene = await repo.sceneRuntime!.scene(gm.campaignId, run.sceneId), map = scene && parseMap(scene.published_metadata);
  if (!map?.hex) return '';
  const local = repo.sceneMotion ? await repo.sceneMotion.localSnapshot(gm.campaignId, run.sceneId, run.userId, run.tokenIds) : { tokens: [] as Array<{ x: number; y: number }> };
  const near = local.tokens.some((t) => distance(hexAt(map, t), hexAt(map, boss)) <= 1), before = new Set(list.map((e) => e.id));
  // taken first: a second beat at the same time must not play it again
  const mine = await update(repo, gm.campaignId, gm.id, (s, ob) => {
    const r = ob.runs?.[run.userId]; if (!r?.boss || r.boss.done.includes(trick.id)) return 'played';
    r.boss = { ...r.boss, done: [...r.boss.done, trick.id] };
    const id = () => `fx-${crypto.randomUUID().slice(0, 8)}`, source = { actor, name: boss.name };
    logCombat(s, run.sceneId, `⚜ ${trick.say}`);
    const me = () => { s.sceneEnemies = { ...s.sceneEnemies, [run.sceneId]: enemiesOf(s, run.sceneId).map((e) => (e.id === boss.id ? { ...e } : e)) }; return enemiesOf(s, run.sceneId).find((e) => e.id === boss.id)!; };
    if (trick.kind === 'rage') { addEffect(s, run.sceneId, actor, { id: id(), name: 'Fury', key: 'guardian-rage', mods: { toHit: trick.toHit, meleeDamage: 1 + Math.round(tierLevel(run.tier) / 4) } }); }
    if (trick.kind === 'ward') addEffect(s, run.sceneId, actor, { id: id(), name: 'Ward (weapons do half while a helper stands)', key: 'guardian-ward', mods: { resistPhysical: true } });
    if (trick.kind === 'vanish') addEffect(s, run.sceneId, actor, hiddenEffect(14 + Math.round(tierLevel(run.tier) / 2), id));
    if (trick.kind === 'hex') for (const t of run.tokenIds) addEffect(s, run.sceneId, `pc-${t}`, { id: id(), name: 'Hexed (slow, disadvantage)', key: 'guardian-hex', mods: { attack: 'dis', speedMult: 0.5 }, turns: 2, source });
    if (trick.kind === 'mend') { if (near) logCombat(s, run.sceneId, 'You are too close – he cannot mend.'); else { const e = me(), n = Math.round(e.maxHp * trick.share); e.hp = Math.min(e.maxHp, e.hp + n); logCombat(s, run.sceneId, `${e.name} regains ${n} hit points.`); } }
    pushFx(s, run.sceneId, [{ kind: 'buff', from: actor, to: actor, label: trick.kind === 'mend' && near ? 'interrupted' : trick.kind, element: trick.kind === 'mend' ? 'heal' : 'necrotic' }]);
  });
  if (!mine.ok) return '';
  if (trick.kind === 'call' || trick.kind === 'ward') {
    const taken = new Set([...list.filter((e) => !e.defeated), ...local.tokens].map((x) => hexKey(hexAt(map, x)))), spots = spotsAround(map, boss, trick.templates.length, taken);
    for (const [n, at] of spots.entries()) await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'enemyAdd', templateId: trick.templates[n], x: at.x, y: at.y }, repo);
    await update(repo, gm.campaignId, gm.id, (s) => { s.sceneEnemies = { ...s.sceneEnemies, [run.sceneId]: enemiesOf(s, run.sceneId).map((e) => (before.has(e.id) ? e : helper(e, run.tier))) }; });
  }
  return trick.say;
}

/** The player leaves a trial: only next to the extraction obelisk. */
async function withdraw(user: AuthUser, repo: Repo): Promise<SceneResult> {
  const stored = await repo.loadState(user.campaignId);
  const run = stored ? obeliskOf(stored.state).runs?.[user.id] : undefined;
  if (!run) return err(409, 'You are not in a trial.');
  const gm = await gmActor(user, repo);
  if (!gm) return err(503, 'The campaign has no active GM profile.');
  const scene = await repo.sceneRuntime?.scene(user.campaignId, run.sceneId), map = scene ? parseMap(scene.published_metadata) : null;
  if (run.extract && map?.hex && repo.sceneMotion) {
    const local = await repo.sceneMotion.localSnapshot(user.campaignId, run.sceneId, user.id, run.tokenIds), door = hexAt(map, run.extract);
    const there = run.tokenIds.some((id) => { const t = local.tokens.find((x) => x.tokenId === id); return !!t && distance(hexAt(map, t), door) <= 1; });
    if (!there) return err(409, 'Only the extraction obelisk lets you out. Reach it – it glows somewhere on this map.');
  }
  return finish(gm, repo, run, 'withdrawn', true);
}

/**
 * Ends a trial: initiative off, campaign values back on the sheets, the reward or the wipe, the player back where
 * they were (when the trial still holds them), the scene archived and forgotten.
 */
async function finish(gm: AuthUser, repo: Repo, run: ObeliskRun, how: 'victory' | 'defeat' | 'withdrawn' | 'recalled', moveBack: boolean): Promise<SceneResult> {
  const cid = gm.campaignId, at = new Date().toISOString();
  await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'endInitiative' }, repo).catch(() => undefined);
  for (const id of run.tokenIds) {
    const snap = run.snapshot[id];
    if (snap) await editSheet(repo, gm, id, (s) => { const { wildShape: _w, ...rest } = s; return { ...rest, ...structuredClone(snap) }; });
  }
  let loot: string[] = [], items: Item[] = [], text = '', last: ObeliskResult | null = null;
  const day = (await repo.loadState(cid))?.state.day ?? 1;
  const seed = rand32(), roll = rand32() / 2 ** 32, ms = Math.max(0, Date.parse(at) - Date.parse(run.startedAt)), boss = !!run.boss;
  const done = await update(repo, cid, gm.id, (s, ob, own) => {
    if (ob.runs?.[run.userId]?.id !== run.id) return 'This trial has already ended.';
    const { [run.userId]: _ended, ...runs } = ob.runs ?? {};
    ob.runs = runs;
    loot = []; items = [];
    const leadName = s.tokens[run.tokenId]?.name ?? 'A hero', where = boss ? `${run.boss!.name}, the guardian after tier ${run.tier},` : `tier ${run.tier}`;
    let r = climbOf({ ...emptyRecord(), ...(ob.records[run.tokenId] ?? {}) });
    last = { outcome: how, tier: run.tier, at, ms, ...(boss ? { boss: run.boss!.name } : {}) };
    if (how === 'victory') {
      r = afterClear(r, run.tier, boss);
      const keys = keysFound(r, roll, boss);
      r.keystones = Math.min(MAX_KEYSTONES, r.keystones + keys);
      run.tokenIds.forEach((id, i) => { if (s.tokens[id]) loot.push(...obeliskLoot(own(id), run.tier, (seed + i * 0x85ebca6b) >>> 0, day, `${run.id}${i}`, boss, items)); });
      const rank = rankTime(ob, { tokenId: run.tokenId, name: leadName, tier: run.tier, ...(boss ? { boss: true } : {}), ms, at });
      Object.assign(last, rank, { keys, loot, items: items.map(redactItem) });
      text = `${leadName} ${boss ? 'slays' : 'clears'} ${where} in ${clockText(ms)}${loot.length ? ` – loot: ${loot.join(', ')}` : ''}${keys ? ` and ${keys} key` : ''}.`;
    } else if (how === 'defeat') {
      r = afterDeath(r);
      const recap = recapOf(s, run.sceneId, run.tokenId);
      last.recap = recap;
      const id = crypto.randomUUID();
      ob.alerts = [{ id, at, tokenId: run.tokenId, name: leadName, tier: run.tier, count: 0, lossId: id, killer: recap.killer }, ...(ob.alerts ?? [])].slice(0, MAX_ALERTS);
      text = `${leadName} falls at ${where} of the Obelisk${recap.killer ? ` – slain by ${recap.killer}` : ''}. The climb begins again at tier ${r.floor}.`;
    } else text = how === 'withdrawn' ? `${leadName} leaves ${where} through the extraction obelisk.` : `${leadName} is called back from ${where} of the Obelisk.`;
    // a key paid for a guardian nobody could finish comes back
    if (how === 'recalled' && boss) r.keystones += 1;
    Object.assign(last, { floor: r.floor, unlocked: r.unlocked, ...(r.gate ? { gate: r.gate } : {}) });
    ob.records[run.tokenId] = { ...r, last } as RecordWithLast;
    obeliskLog(ob, at, text);
    forgetScene(s, run.sceneId);
  });
  if (!done.ok) return err(409, done.error);
  // back where the player was – unless someone else (the GM) has moved them already
  if (repo.sceneRuntime) {
    const a = await repo.sceneRuntime.assignment(cid, run.userId);
    if (a?.scene_id === run.sceneId) {
      // home, if there is one: the hideout is where a climb begins and ends
      const st = (await repo.loadState(cid))?.state, home = st && downtimeOf(st).active ? downtimeOf(st).hideouts[run.userId]?.sceneId : undefined;
      const from = home && (await repo.sceneRuntime.scene(cid, home)) ? home : run.prevSceneId;
      const prev = from ? await repo.sceneRuntime.scene(cid, from) : null;
      const target = prev && !prev.archived && !prev.is_draft ? prev.id : null;
      let back = await repo.sceneRuntime.transition(gm, target, [{ userId: run.userId, revision: a.revision }], crypto.randomUUID());
      if (!back.ok && target) back = await repo.sceneRuntime.transition(gm, null, [{ userId: run.userId, revision: a.revision }], crypto.randomUUID());
      if (back.ok && target && moveBack) await placeArrivals(gm, repo, target).catch(() => undefined);
    }
  }
  const sc = await repo.sceneCatalog?.get(cid, run.sceneId);
  if (sc && !sc.archived) await repo.sceneCatalog!.update(cid, run.sceneId, sc.revision, { archived: true }).catch(() => null);
  return { status: 200, body: { ok: true, run: null, ...(last as ObeliskResult | null ?? { outcome: how, tier: run.tier }), message: text } };
}

/** Ends every trial in progress without reward or loss (the downtime ends). */
export async function recallAllTrials(gm: AuthUser, repo: Repo): Promise<number> {
  const stored = await repo.loadState(gm.campaignId);
  const runs = Object.values(obeliskOf(stored?.state ?? ({} as GameState)).runs ?? {});
  for (const run of runs) await finish(gm, repo, run, 'recalled', true);
  return runs.length;
}

async function gmAction(user: AuthUser, repo: Repo, v: Record<string, unknown>): Promise<SceneResult> {
  const say = (r: Awaited<ReturnType<typeof update>>, message: string): SceneResult => (r.ok ? { status: 200, body: { ok: true, message } } : err(409, r.error));
  const player = (s: GameState, id: unknown) => (typeof id === 'string' && s.tokens[id]?.kind === 'player' ? s.tokens[id] : null);
  switch (v.action) {
    case 'required':
      if (typeof v.on !== 'boolean') return err(400, 'Invalid setting.');
      return say(await update(repo, user.campaignId, user.id, (_s, ob) => { ob.keystonesRequired = v.on as boolean; }), v.on ? 'Every trial now costs one key.' : 'Trials are free – only the guardians’ gates cost a key.');
    case 'anytime':
      if (typeof v.on !== 'boolean') return err(400, 'Invalid setting.');
      return say(await update(repo, user.campaignId, user.id, (_s, ob) => { ob.anytime = v.on as boolean; }), v.on ? 'The Obelisk is open at any time.' : 'The Obelisk opens during downtime only.');
    case 'keystones': {
      if (!Number.isSafeInteger(v.delta) || Math.abs(v.delta as number) > MAX_KEYSTONES) return err(400, 'Invalid amount.');
      let name = '';
      const r = await update(repo, user.campaignId, user.id, (s, ob) => {
        const t = player(s, v.tokenId); if (!t) return 'Character not found.';
        name = t.name;
        const rec = climbOf({ ...emptyRecord(), ...(ob.records[t.id] ?? {}) });
        ob.records[t.id] = { ...rec, keystones: Math.max(0, Math.min(MAX_KEYSTONES, rec.keystones + (v.delta as number))) };
      });
      return say(r, `${name}: ${(v.delta as number) >= 0 ? '+' : ''}${v.delta} key${Math.abs(v.delta as number) === 1 ? '' : 's'}.`);
    }
    case 'unlock': {
      if (!Number.isSafeInteger(v.unlocked)) return err(400, 'Invalid tier.');
      const r = await update(repo, user.campaignId, user.id, (s, ob) => {
        const t = player(s, v.tokenId); if (!t) return 'Character not found.';
        const { gate: _g, ...rec } = climbOf({ ...emptyRecord(), ...(ob.records[t.id] ?? {}) }), n = clampTier(v.unlocked as number); void _g;
        ob.records[t.id] = { ...rec, unlocked: n, floor: Math.floor((n - 1) / 4) * 4 + 1 };
      });
      return say(r, `Tiers up to ${clampTier(v.unlocked as number)} are open.`);
    }
    case 'restore': {
      if (!uuid(v.lossId) || (v.itemId !== null && typeof v.itemId !== 'string')) return err(400, 'Invalid item.');
      let name = '';
      const r = await update(repo, user.campaignId, user.id, (s, ob, own) => {
        const t = player(s, v.tokenId); if (!t) return 'Character not found.';
        name = t.name;
        return restoreLost(ob, own(t.id), v.lossId as string, v.itemId as string | null) ?? undefined;
      });
      return say(r, v.itemId ? `Item given back to ${name}.` : `Everything given back to ${name}.`);
    }
    case 'dismiss':
      return say(await update(repo, user.campaignId, user.id, (_s, ob) => { ob.alerts = typeof v.id === 'string' ? (ob.alerts ?? []).filter((x) => x.id !== v.id) : []; }), 'Alert dismissed.');
    case 'end': {
      const stored = await repo.loadState(user.campaignId);
      const run = stored && typeof v.userId === 'string' ? obeliskOf(stored.state).runs?.[v.userId] : undefined;
      if (!run) return err(404, 'No such trial.');
      return finish(user, repo, run, 'recalled', true);
    }
  }
  return err(400, 'Invalid Obelisk action.');
}
