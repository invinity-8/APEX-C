/**
 * APEX 2.11 – the Obelisk on the server (op `obelisk`). Players start a solo trial for their own character; the
 * server builds the fight with the same tools the GM uses (random encounter proposal → battle scene → enemies →
 * initiative → enemy AI) and moves the player there. The player's client then calls `tick`: the server checks the
 * outcome and, while the fight goes on, lets the enemy AI take one step. Scene actions that only the GM may take
 * (creating scenes, assigning players, placing and steering enemies) run as the campaign's GM profile – the player
 * never gets those rights for anything but their own trial.
 *
 * APEX 4.8: a trial costs what it costs – hit points, spell slots and uses stay spent until one rests. A victory
 * opens the next tier (or a guardian's gate) and drops loot; a death throws the climb back to the last safe point and
 * tells hero and GM what happened. Leaving works only at the extraction obelisk on the map.
 */
import { addToInventory } from '../game/items/loot.js';
import { biomeDef, biomeOfMap } from '../campaign/biomes.js';
import { clockOf } from '../game/sceneTurns.js';
import { obeliskHex, restsNow, stepOut } from './downtime.js';
import type { AuthUser, Repo } from './repo.js';
import type { SceneResult } from './scenes.js';
import type { GameState, Item, Token } from '../game/types.js';
import { emptyMap } from '../campaign/maps.js';
import { newHexScene } from '../campaign/hexScene.js';
import { sceneTemplate } from '../campaign/templates.js';
import { livingMap } from '../game/living.js';
import { bestiary } from '../game/bestiary.js';
import { enemiesOf, parseBonus, parseDamage, type SceneEnemy } from '../game/sceneCombat.js';
import { answered, muster, plainHero, type HeroRead, type MusterEntry } from '../game/muster.js';
import { attacksPerAction, spellSlots } from '../game/sceneActions.js';
import { combatAttacks, targetAc } from '../game/effectiveStats.js';
import { decodeTiles, heightLookup } from '../campaign/hexScene.js';
import { groundItems, takeGroundItem } from '../game/groundItems.js';
import { sheetLevel } from '../game/progression.js';
import { gearOf, parseStoredSheet } from './sceneLocal.js';
import { sceneContext } from './sceneRuntime.js';
import { battleFigures, placeArrivals, rememberCurrentVision, sceneTurnRequest, startFight } from './sceneTurns.js';
import { effectsOf, addEffect, hiddenEffect, removeEffect } from '../game/combatEffects.js';
import { hpBonusOf, shieldMax } from '../game/gearSheet.js';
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
import { distance, hexKey, neighbors, parseKey, hexesInRange, ring, ORIGIN } from '../game/hex.js';
import { sightRules } from '../campaign/hexVision.js';
import { recoverAmmo } from '../game/ammunition.js';
import { equipItem, type EquipSlot } from '../game/equipment.js';
import { npcPassivePerception, pcStealth } from '../game/perception.js';
import {
  afterClear, afterDeath, clampTier, clockText, fightOutcome, freshSheet, keysFound, MAX_ALERTS, MAX_KEYSTONES, OBELISK_MAX, obeliskLog, obeliskLoot, obeliskOf, tierPlan,
  inviteFor, MAX_PARTY, partyOf, rankTime, recordOf, restoreLost, runOf, safeFloor, tierLevel, type ObeliskInvite, type ObeliskMember, type ObeliskRecord, type ObeliskRun, type ObeliskState, type SheetSnap, emptyRecord,
} from '../game/obelisk.js';

const uuid = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x);
const rand32 = () => crypto.getRandomValues(new Uint32Array(1))[0];
const err = (status: number, error: string): SceneResult => ({ status, body: { error } });

/** The last outcome, shown to the player once. */
export interface ObeliskResult {
  outcome: 'victory' | 'defeat' | 'withdrawn' | 'recalled'; tier: number; at: string; loot?: string[];
  /** APEX 3.4 */
  boss?: string; ms?: number; place?: number; of?: number; best?: boolean; keys?: number; items?: Item[]; recap?: DeathRecap; floor?: number; gate?: number; unlocked?: number;
  /** APEX 4.0 – the run it belongs to, and how many went in. */
  run?: string; party?: number;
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

const SCENE_KEYS = ['sceneEncounters', 'sceneClocks', 'sceneAi', 'sceneEnemies', 'sceneLights', 'sceneCombatLog', 'sceneFx', 'sceneAltitude', 'sceneUpper', 'sceneReactions', 'scenePendingCasts', 'scenePendingSaves', 'sceneEffects', 'sceneShield', 'sceneExtend', 'sceneThings', 'sceneUsed', 'sceneAlert', 'sceneConcentration', 'scenePendingHits', 'sceneReadied', 'scenePendingMoves', 'sceneItems', 'sceneAmmo', 'sceneUndo', 'sceneDying', 'sceneMercy', 'sceneGoodies'] as const;
/** Drops everything the trial's scene left in the shared state (enemies, effects, log …). */
function forgetScene(s: GameState, sceneId: string) {
  for (const k of SCENE_KEYS) {
    const m = s[k] as Record<string, unknown> | undefined;
    if (m && sceneId in m) { const { [sceneId]: _gone, ...rest } = m; (s as unknown as Record<string, unknown>)[k] = rest; }
  }
}
/**
 * APEX 4.0 – a trial costs no gear: weapons thrown, arrows shot and things laid down inside come back (potions and scrolls do not: APEX 4.4), and what was in the hands
 * before is in the hands again. `last`: nobody stays behind, so things without an owner go along, too.
 */
export function bringBack(s: GameState, run: ObeliskRun, ids: string[], last: boolean, own: (id: string) => Token) {
  const id = () => `it-${crypto.randomUUID().slice(0, 8)}`;
  for (const g of groundItems(s, run.sceneId)) {
    const to = g.owner && ids.includes(g.owner) ? g.owner : last && !g.owner && !g.foe ? ids[0] : null;
    if (to && s.tokens[to]) takeGroundItem(s, run.sceneId, g.id, own(to));
  }
  for (const who of ids) {
    if (!s.tokens[who]) continue; const t = own(who);
    recoverAmmo(s, run.sceneId, who, id, true);
    // APEX 4.4 – what was drunk, thrown as a flask or read inside is gone: potions are no longer free in a trial
    const was = run.gear?.[who];
    if (was) for (const [slot, itemId] of Object.entries(was.slots)) if (!t.equipment?.slots[slot as EquipSlot] && t.inventory.some((i) => i.id === itemId) && !Object.values(t.equipment?.slots ?? {}).includes(itemId)) equipItem(t, itemId, slot as EquipSlot);
  }
}

const publicRun = (r: ObeliskRun, s?: GameState) => ({ id: r.id, tokenId: r.tokenId, tokenIds: r.tokenIds, tier: r.tier, sceneId: r.sceneId, startedAt: r.startedAt, name: r.name, ...(r.boss ? { boss: r.boss.name } : {}), ...(r.extract ? { extract: r.extract } : {}),
  ...(r.phase ? { phase: r.phase } : {}), ...(r.phase === 'count' ? { goIn: Math.max(0, (r.goAt ?? 0) - Date.now()) } : {}), ...(r.won ? { won: true } : {}), party: partyOf(r).map((m) => ({ userId: m.userId, name: s?.tokens[m.tokenId]?.name ?? 'A hero', ready: !r.phase || (r.ready ?? []).includes(m.userId) })) });
const playerRecord = (r: RecordWithLast) => ({ unlocked: r.unlocked, best: r.best, keystones: r.keystones, clears: r.clears, deaths: r.deaths, floor: r.floor ?? 1, bosses: r.bosses ?? 0, slain: r.slain ?? [], ...(r.owed ? { owed: r.owed } : {}), ...(r.gate ? { gate: r.gate } : {}), ...(r.last ? { last: r.last } : {}) });
/** APEX 4.10 – the guardian as everybody sees him: how much life is left, what he has done, whether the fight is on. */
const bossNow = (s: GameState, r: ObeliskRun) => { const e = enemiesOf(s, r.sceneId).find((x) => x.id === r.boss!.enemyId); return { id: r.boss!.id, name: r.boss!.name, share: e ? Math.max(0, Math.min(1, Math.round((e.hp / Math.max(1, e.maxHp)) * 200) / 200)) : 1, done: r.boss!.done, fighting: !r.phase && !r.won && !e?.defeated && s.sceneEncounters?.[r.sceneId]?.status === 'active', ...(e ? { enemyId: e.id } : {}) }; };
/** The player's own view of the Obelisk in the shared state (invitations, readiness): what the client listens to. */
export const trialView = (s: GameState, userId: string) => { const run = runOf(s, userId), invites = inviteFor(s, userId); return run || invites.length ? { ...(run ? { run: { id: run.id, phase: run.phase ?? null, ready: run.ready ?? [], won: !!run.won, size: partyOf(run).length, ...(run.boss ? { boss: bossNow(s, run) } : {}) } } : {}), ...(invites.length ? { invites } : {}) } : null; };

export async function obeliskRequest(user: AuthUser, method: string, body: unknown, repo: Repo): Promise<SceneResult> {
  if (method === 'GET') return status(user, repo);
  if (method !== 'POST') return err(405, 'Method not allowed.');
  const v = body as Record<string, unknown> | null;
  if (!v || typeof v.action !== 'string') return err(400, 'Invalid Obelisk action.');
  if (user.role === 'gm') return gmAction(user, repo, v);
  if (v.action === 'start') return start(user, repo, v);
  if (v.action === 'ready') return ready(user, repo);
  if (v.action === 'tick') return tick(user, repo, v.lead === true);
  if (v.action === 'withdraw') return withdraw(user, repo);
  if (v.action === 'invite' || v.action === 'answer' || v.action === 'uninvite') return inviteRequest(user, repo, v);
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
  if (user.role === 'gm') return { status: 200, body: { keystonesRequired: !!ob.keystonesRequired, fresh: !!ob.fresh, anytime: !!ob.anytime, downtime: !!s.downtime?.active, characters, runs: Object.values(ob.runs ?? {}).map((x) => publicRun(x, s)), alerts: ob.alerts ?? [], log: ob.log ?? [], board: ob.board ?? [] } };
  const run = runOf(s, user.id), here = run ? [] : await companions(user, repo, s);
  return { status: 200, body: { userId: user.id, together: here !== null, friends: here ?? [], invites: inviteFor(s, user.id), keystonesRequired: !!ob.keystonesRequired, fresh: !!ob.fresh, anytime: !!ob.anytime, downtime: await restsNow(repo, user.campaignId, user.id, s), characters, run: run ? publicRun(run, s) : null, max: OBELISK_MAX, board: ob.board ?? [] } };
}

/** APEX 4.6 – a hero as the Obelisk sees them: with everything they wear. */
function readHero(sheet: ReturnType<typeof parseStoredSheet>, token: Token, rules: ReturnType<typeof itemRulesOf>): HeroRead {
  const level = sheetLevel(sheet) ?? 1, blows = attacksPerAction(sheet), p = plainHero(level), dice = (d: string) => { const x = parseDamage(d); return x ? (x.count * (x.sides + 1)) / 2 + x.mod : 0; };
  const best = combatAttacks(sheet, token, rules, false).map((a) => ({ hit: parseBonus(a.bonus) ?? 0, dmg: dice(a.damage) })).sort((a, b) => b.dmg - a.dmg)[0], sword = best ? best.dmg * blows * 1.25 : 0; // smites, surges, a second hand
  const magic = spellSlots(sheet).length >= 1 ? p.dpr * 0.9 : 0;
  return { level, ac: targetAc(sheet, token, rules), hp: (sheet.hitPoints?.max ?? p.hp) + hpBonusOf(sheet, token, rules) + shieldMax(sheet, token, rules), hit: best && sword >= magic ? best.hit : p.hit, dpr: Math.round(Math.max(sword, magic, 4)), attacks: sword >= magic ? blows : 1 };
}
/** Sharper steel against heroes in good armour. */
const steel = (e: SceneEnemy, n: number): SceneEnemy => (n ? { ...e, ...(e.attacks ? { attacks: e.attacks.map((a) => ({ ...a, bonus: a.bonus + n })) } : {}), attack: { ...e.attack, bonus: e.attack.bonus + n } } : e);
/** A guardian who knows how strong the heroes are: he lasts longer, and his blows find their way – more so from gate to gate; the first two are gentler. */
function answer(e: SceneEnemy, heroes: HeroRead[], tier: number): SceneEnemy {
  const p = plainHero(tierLevel(tier)), share = answered(tier), more = heroes.length - 1, dealt = heroes.reduce((n, h) => n + h.dpr, 0) / heroes.length / p.dpr, k = (tier < 5 ? 0.55 : tier < 9 ? 0.8 : 1) * (1 + more * 0.8) * (1 + Math.max(0, Math.min(2.5, dealt) - 1) * share), ac = heroes.reduce((n, h) => n + h.ac, 0) / heroes.length, hp = Math.round(e.maxHp * k);
  const soft = tier < 5 ? 0.6 : tier < 9 ? 0.85 : 1, eased = soft === 1 ? e : { ...e, attacks: e.attacks?.map((a) => ({ ...a, damage: easier(a.damage, soft) })), attack: { ...e.attack, damage: easier(e.attack.damage, soft) } };
  return steel({ ...eased, hp, maxHp: hp }, Math.round(Math.max(0, Math.min(6, ac - 12 - e.attack.bonus)) * share));
}
/** The same blow with a part of its strength. */
const easier = (d: string, k: number): string => { const x = parseDamage(d); if (!x) return d; const avg = ((x.count * (x.sides + 1)) / 2 + x.mod) * k, n = Math.max(1, Math.round(avg / 4.5)), mod = Math.max(0, Math.round(avg - n * 3.5)); return `${n}d6${mod ? `+${mod}` : ''}`; };
/** Where an archer waits: high up or beside cover, 40 to 80 ft from the arrival, apart from each other. */
function nestsFor(map: SceneMap, n: number): Array<{ x: number; y: number }> {
  const spawn = map.nodes.find((x) => x.kind === 'spawn'); if (!n || !spawn || !map.hex) return []; const c = hexAt(map, spawn), tiles = decodeTiles(map.hex), high = heightLookup(map), sight = sightRules(map), out: ReturnType<typeof parseKey>[] = [];
  const list = [...hexReach(map, spawn, 5000).keys()].map(parseKey).filter((h) => { const d = distance(h, c); return d >= 8 && d <= 16 && passable(map, h); }).map((h) => ({ h, v: high(hexKey(h)) * 1.5 + Math.min(3, neighbors(h).filter((x) => tiles.get(hexKey(x))?.blocksSight).length) + (sight.line(h, c) ? 1 : 0) + (rand32() % 100) / 80 })).sort((a, b) => b.v - a.v);
  for (const { h } of list) { if (out.length >= n) break; if (out.every((o) => distance(o, h) >= 6)) out.push(h); }
  return out.map((h) => hexCentre(map, h));
}
const COUNT_MS = 3800;
/** A place for a band that is not right in front of the arrival: at least 45 ft away. */
function apart(map: SceneMap, spot: { x: number; y: number; up?: number }): { x: number; y: number; up?: number } {
  const spawn = map.nodes.find((n) => n.kind === 'spawn'); if (!spawn || spot.up) return spot; const start = hexAt(map, spawn), at = hexAt(map, spot); if (distance(start, at) >= 9) return spot;
  const best = [...hexReach(map, spawn, 5000).keys()].map(parseKey).filter((h) => distance(h, start) >= 9 && passable(map, h) && neighbors(h).filter((n) => passable(map, n)).length >= 4).sort((a, b) => distance(a, at) - distance(b, at))[0];
  return best ? hexCentre(map, best) : spot;
}
/** Who stands with this player at the Obelisk of the group hideout (null: not there). */
async function companions(user: AuthUser, repo: Repo, s: GameState): Promise<Array<{ userId: string; name: string; tokenId: string }> | null> {
  const group = downtimeOf(s).group?.sceneId; if (!group || !repo.sceneRuntime) return null; const all = await repo.sceneRuntime.assignments(user.campaignId); if (all.find((a) => a.user_id === user.id)?.scene_id !== group) return null;
  const here = new Set(all.filter((a) => a.scene_id === group).map((a) => a.user_id));
  return (await repo.profiles(user.campaignId)).filter((p) => p.active && p.role === 'player' && p.userId !== user.id && here.has(p.userId) && !runOf(s, p.userId)).flatMap((p) => { const t = p.tokenIds.find((id) => s.tokens[id]?.kind === 'player'); return t ? [{ userId: p.userId, name: s.tokens[t].name, tokenId: t }] : []; });
}
async function inviteRequest(user: AuthUser, repo: Repo, v: Record<string, unknown>): Promise<SceneResult> {
  const stored = await repo.loadState(user.campaignId); if (!stored) return err(409, 'The campaign has not been initialised yet.'); let said = '';
  if (v.action === 'uninvite') { const r = await update(repo, user.campaignId, user.id, (_s, ob) => { const { [user.id]: _x, ...rest } = ob.invites ?? {}; void _x; ob.invites = rest; }); return r.ok ? { status: 200, body: { ok: true, message: 'Invitation withdrawn.' } } : err(409, r.error); }
  if (v.action === 'answer') {
    const r = await update(repo, user.campaignId, user.id, (s, ob) => { const inv = ob.invites?.[String(v.from)], g = inv?.guests.find((x) => x.userId === user.id); if (!inv || !g) return 'The invitation is no longer open.'; if (v.yes === true && runOf(s, user.id)) return 'You are inside the Obelisk already.'; g.answer = v.yes === true ? 'yes' : 'no'; if (typeof v.tokenId === 'string' && user.tokenIds.includes(v.tokenId)) g.tokenId = v.tokenId; said = v.yes === true ? `You go in with ${inv.name}.` : 'Not this time.'; });
    return r.ok ? { status: 200, body: { ok: true, message: said } } : err(409, r.error);
  }
  if (typeof v.tokenId !== 'string' || !user.tokenIds.includes(v.tokenId) || !Number.isSafeInteger(v.tier)) return err(400, 'Choose a tier.');
  const here = await companions(user, repo, stored.state); if (!here) return err(409, 'Friends come along from the Obelisk of the group hideout.'); if (runOf(stored.state, user.id)) return err(409, 'A trial is already running.');
  const asked = here.filter((x) => Array.isArray(v.userIds) && v.userIds.includes(x.userId)).slice(0, MAX_PARTY - 1); if (!asked.length) return err(409, 'Nobody you chose is here.');
  const tier = clampTier(v.tier as number), boss = v.boss === true, rec = recordOf(stored.state, v.tokenId); if (boss ? rec.gate !== tier : tier > rec.unlocked) return err(403, 'This tier is still sealed for you.');
  const inv: ObeliskInvite = { id: crypto.randomUUID(), userId: user.id, tokenId: v.tokenId, name: stored.state.tokens[v.tokenId]?.name ?? user.displayName, tier, boss, at: new Date().toISOString(), guests: asked };
  const r = await update(repo, user.campaignId, user.id, (_s, ob) => { ob.invites = { ...(ob.invites ?? {}), [user.id]: inv }; });
  return r.ok ? { status: 200, body: { ok: true, message: `Invited: ${asked.map((x) => x.name).join(', ')}.` } } : err(409, r.error);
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
  if (runOf(state, user.id)) return err(409, 'A trial is already running.');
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
  // APEX 4.0 – alone, or with the friends who accepted at the Obelisk of the group hideout
  const invite = v.party === true ? ob.invites?.[user.id] : undefined, profiles = await repo.profiles(user.campaignId), all = await repo.sceneRuntime.assignments(user.campaignId);
  const inOf = (id: string) => all.find((x) => x.user_id === id) ?? null, tokensOf = (ids: string[]) => ids.filter((id) => state.tokens[id]?.kind === 'player');
  const party: ObeliskMember[] = [{ userId: user.id, tokenId: token.id, tokenIds: tokensOf(user.tokenIds), prevSceneId: inOf(user.id)?.scene_id ?? null }];
  if (v.party === true) {
    if (!invite) return err(409, 'The invitation is no longer open.');
    for (const g of invite.guests.filter((x) => x.answer === 'yes').slice(0, MAX_PARTY - 1)) {
      const p = profiles.find((x) => x.userId === g.userId && x.active && x.role === 'player'), mine = tokensOf(p?.tokenIds ?? []), at = inOf(g.userId)?.scene_id ?? null;
      if (!p || !mine.length || runOf(state, g.userId) || at !== party[0].prevSceneId) continue; // gone meanwhile
      party.push({ userId: p.userId, tokenId: g.tokenId && mine.includes(g.tokenId) ? g.tokenId : mine[0], tokenIds: mine, prevSceneId: at });
    }
    if (party.length < 2) return err(409, 'Nobody has accepted yet.');
  }
  const tokens = party.flatMap((m) => m.tokenIds);
  if (Object.entries(state.sceneEncounters ?? {}).some(([id, e]) => e.status === 'active' && party.some((m) => m.prevSceneId === id && e.participants.some((p) => m.tokenIds.some((t) => p.tokenId === t || p.id === `pc-${t}`))))) return err(409, 'Finish the fight you are in first.');
  const sheets = await Promise.all(tokens.map(async (id) => parseStoredSheet((await repo.loadSheet(user.campaignId, id))?.data)));
  const faint = tokens.find((_, n) => sheets[n].hitPoints && sheets[n].hitPoints!.max > 0 && sheets[n].hitPoints!.current <= 0 && !sheets[n].wildShape); if (faint && !ob.fresh) return err(409, `${state.tokens[faint].name} has no hit points left. Rest first.`);
  const bare = tokens.find((_, n) => !sheets[n].hitPoints || sheets[n].hitPoints!.max <= 0); if (bare) return err(409, party.length > 1 ? `${state.tokens[bare].name}’s character sheet needs hit points first.` : 'Your character sheet needs hit points before you can enter the Obelisk.');

  // ---- the fight: proposal → scene → enemies → AI
  const seed = rand32();
  const guard = boss ? guardianOf(tier) : null, 
    heroes = tokens.map((id, i) => readHero(sheets[i], state.tokens[id], itemRulesOf(state))), blocks = bestiary({ ...state, party: { level: tierPlan(tier).partyLevel } }), found = muster(tier, heroes, seed, blocks);
  // APEX 4.6 – the later guardians have people of rank at their side
  const court: MusterEntry[] = guard ? found.entries.filter((e) => e.as).slice(0, (tier >= 24 ? 2 : tier >= 12 ? 1 : 0) + (tokens.length > 1 && tier >= 8 ? 1 : 0)) : [];
  const proposal: { name: string; entries: MusterEntry[] } = guard ? { name: `${guard.name}, ${guard.title}`, entries: [{ templateId: guard.template, name: guard.name, cr: '1', xp: 0, role: 'leader', spot: -1 }, ...court.map((e) => ({ ...e, spot: -1 }))] } : { name: found.name, entries: found.entries };
  const name = `Obelisk · ${guard ? `Guardian ${tier / 4}` : `Tier ${tier}`} · ${token.name}`.slice(0, 120);
  const created = await repo.sceneCatalog.create(user.campaignId, { category: 'battle', name });
  const base = sceneTemplate('hex-battle', 'battle', seed) ?? emptyMap('battle');
  const live = guard ? null : livingMap(base, found, (seed ^ 0x5bd1e995) >>> 0);
  const arena = live?.map ?? newHexScene(base, guard?.land ?? 'stonecircle', 16, (seed ^ 0x5bd1e995) >>> 0, 'battle');
  const den = guard ? guardianLair(arena, guard.id) : null;
  const { map, extract } = withExit(den?.map ?? arena, seed);
  const scene = await repo.sceneCatalog.update(user.campaignId, created.id, created.revision, { metadata: map, is_draft: false, published_metadata: map, published_revision: 1 });
  if (!scene) return err(409, 'The trial could not be prepared. Please try again.');
  const sceneId = scene.id;
  const scrap = async () => { const s2 = await repo.sceneCatalog!.get(user.campaignId, sceneId); if (s2) await repo.sceneCatalog!.update(user.campaignId, sceneId, s2.revision, { archived: true }).catch(() => null); };
  const spots = live?.spots.map((x) => apart(map, x)) ?? [], nests = nestsFor(map, proposal.entries.filter((e) => e.hide).length); let nest = 0;
  const placed = await sceneTurnRequest(gm, 'POST', { sceneId, action: 'encounter', op: 'apply', situation: 'lair', seed, entries: proposal.entries.map((e, i) => ({ templateId: e.templateId, side: 'enemy', ...(e.as ? { name: e.as.name, rich: true } : {}), ...(e.hide ? { hide: true } : {}), ...(den && i === 0 ? { at: den.at } : e.hide && nests[nest] ? { at: nests[nest++] } : spots[e.spot] ? { at: spots[e.spot], up: spots[e.spot].up } : {}) })) }, repo);
  if (placed.status !== 200) { await scrap(); return err(409, (placed.body as { error?: string }).error ?? 'The enemies could not be placed.'); }
  // APEX 4.8 – not every trial lies in daylight: darkvision and light are worth something from the fourth tier on
  const gloom = tier < 4 ? 0 : ((seed >>> 7) % 100) + (map.hex && biomeDef(biomeOfMap(map.hex) ?? undefined)?.family === 'Below' ? 45 : 0), lighting = gloom >= 88 ? 'dark' : gloom >= 62 ? 'dim' : null;
  if (lighting) await update(repo, user.campaignId, gm.id, (s) => { s.sceneClocks = { ...(s.sceneClocks ?? {}), [sceneId]: { ...clockOf(s, sceneId), lighting, followTime: false } }; });
  await sceneTurnRequest(gm, 'POST', { sceneId, action: 'ai', on: true }, repo);
  // a lone foe fights until it falls; a band may lose its nerve and run for the extraction obelisk. Guardians are crowned.
  let bossId: string | undefined;
  await update(repo, user.campaignId, gm.id, (s) => {
    const list = s.sceneEnemies?.[sceneId] ?? [];
    s.sceneEnemies = { ...(s.sceneEnemies ?? {}), [sceneId]: list.map((e, n) => {
      if (guard && !n) { bossId = e.id; return answer(crown(e, guard, tier), heroes, tier); }
      const as = proposal.entries.find((x) => x.as?.name === e.name)?.as; return steel({ ...e, ...(as ? { elite: true, ...(as.role === 'sniper' ? { temper: 'cunning' as const } : {}) } : {}), ...(as && as === proposal.entries[0].as || list.length < 2 ? { fearless: true } : {}) }, as ? found.edge.named : found.edge.troop);
    }) };
  });

  // ---- the run (and the keystone) before the player moves: a failed move takes it back
  const run: ObeliskRun = { id: crypto.randomUUID(), userId: user.id, tokenId: token.id, tokenIds: tokens, tier, sceneId, prevSceneId: party[0].prevSceneId, party, phase: 'ready', ready: [], startedAt: new Date().toISOString(), name: proposal.name, ...(ob.fresh ? {} : { spends: true }), snapshot: {}, gear: Object.fromEntries(tokens.map((id) => [id, { slots: { ...(state.tokens[id].equipment?.slots ?? {}) } as Record<string, string>, ...(state.tokens[id].equipment?.activeSet ? { activeSet: state.tokens[id].equipment!.activeSet } : {}) }])), ...(guard ? { boss: { id: guard.id, name: guard.name, ...(bossId ? { enemyId: bossId } : {}), done: [] } } : {}), ...(extract ? { extract } : {}) };
  sheets.forEach((sh, i) => { const snap: SheetSnap = { hitPoints: sh.hitPoints, resources: sh.resources, spellEffects: sh.spellEffects, ...(sh.wildShape ? { wildShape: sh.wildShape } : {}), ...(sh.beastHp ? { beastHp: sh.beastHp } : {}) }; run.snapshot[tokens[i]] = structuredClone(snap); });
  const saved = await update(repo, user.campaignId, user.id, (_s, o, own) => {
    // nobody steps in front of the Obelisk without the armour they own
    for (const id of run.tokenIds) { const t = own(id); if (t?.equipment?.resting) t.equipment = { ...t.equipment, resting: false }; }
    if (party.some((m) => runOf({ obelisk: o }, m.userId))) return 'A trial is already running.';
    const r = recordOf({ obelisk: o }, token.id);
    if (r.keystones < price) return 'The Obelisk asks for a key.';
    r.keystones -= price;
    o.records[token.id] = r;
    o.runs = { ...(o.runs ?? {}), [user.id]: run };
    if (o.invites?.[user.id]) { const { [user.id]: _done, ...rest } = o.invites; void _done; o.invites = rest; }
    obeliskLog(o, run.startedAt, `${party.map((m) => state.tokens[m.tokenId].name).join(', ')} ${party.length > 1 ? 'enter' : 'enters'} the Obelisk – ${guard ? 'the gate after ' : ''}tier ${tier} (${proposal.name}).`);
  });
  if (!saved.ok) { await scrap(); return err(409, saved.error); }
  // APEX 4.8 – one goes in as one is: wounded, with the slots that are left. Only on the GM's wish at full strength
  if (ob.fresh) for (const id of tokens) await editSheet(repo, user, id, (s) => { const f = freshSheet(s, hpBonusOf(s, state.tokens[id], itemRulesOf(state))); const { wildShape: _w, beastHp: _b, ...rest } = f; void _b; return { ...rest, spellEffects: [] }; });
  const moved = await repo.sceneRuntime.transition(gm, sceneId, party.map((m) => ({ userId: m.userId, revision: inOf(m.userId)?.revision ?? 0 })), crypto.randomUUID());
  if (!moved.ok) {
    await finish(gm, repo, run, 'recalled', false);
    return err(409, moved.error ?? 'You could not be moved to the Obelisk.');
  }
  await placeArrivals(gm, repo, sceneId).catch(() => undefined);
  await rememberCurrentVision(gm, repo, sceneId).catch(() => undefined);
  return { status: 200, body: { ok: true, run: publicRun(run, saved.state), message: `The Obelisk awakens: ${proposal.name}.${guard ? ` ${guard.hint}` : ''}${lighting === 'dark' ? ' It is dark in there: light a torch, or trust your darkvision.' : ''}` } };
}

/** “I am ready.” When everybody is, the count of three begins. */
async function ready(user: AuthUser, repo: Repo): Promise<SceneResult> {
  let run: ObeliskRun | undefined;
  const r = await update(repo, user.campaignId, user.id, (s, ob) => { run = Object.values(ob.runs ?? {}).find((x) => partyOf(x).some((m) => m.userId === user.id)); if (!run) return 'You are not in a trial.'; if (run.phase !== 'ready') return; run.ready = [...new Set([...(run.ready ?? []), user.id])]; if (partyOf(run).every((m) => run!.ready!.includes(m.userId))) { run.phase = 'count'; run.goAt = Date.now() + COUNT_MS; } void s; });
  return r.ok ? { status: 200, body: { ok: true, run: publicRun(run!, r.state) } } : err(409, r.error);
}
/** The trial begins: everybody sneaks in; only enemies within 15 ft with a clear view and sharp eyes notice them at once. */
async function goLive(gm: AuthUser, repo: Repo, run: ObeliskRun): Promise<string> {
  const ctx = { ...(await sceneContext(repo, gm.campaignId)), sceneId: run.sceneId }, d20 = () => (rand32() % 20) + 1, totals: Record<string, number> = {};
  for (const id of run.tokenIds) totals[id] = d20() + pcStealth(await gearOf(ctx, id));
  const mine = await update(repo, gm.campaignId, gm.id, (s, ob) => {
    const x = ob.runs?.[run.userId]; if (!x || x.phase !== 'count') return 'begun'; delete x.phase; delete x.goAt; delete x.ready; x.startedAt = new Date().toISOString();
    for (const id of run.tokenIds) { addEffect(s, run.sceneId, `pc-${id}`, hiddenEffect(totals[id], () => `fx-${crypto.randomUUID().slice(0, 8)}`)); logCombat(s, run.sceneId, `${s.tokens[id]?.name ?? 'A hero'} enters unseen: Stealth ${totals[id]}.`); }
  });
  if (!mine.ok) return '';
  const scene = await repo.sceneRuntime!.scene(gm.campaignId, run.sceneId), map = scene && parseMap(scene.published_metadata); if (!scene || !map?.hex) return '';
  const rules = sightRules(map), figures = await battleFigures({ ...ctx, state: mine.state } as typeof ctx, run.sceneId, map), pcs = figures.filter((f) => f.kind === 'pc');
  for (const e of enemiesOf(mine.state, run.sceneId).filter((x) => !x.defeated)) {
    const by = pcs.find((f) => distance(hexAt(map, f), hexAt(map, e)) <= 3 && rules.line(hexAt(map, e), hexAt(map, f)) && npcPassivePerception(mine.state, e) >= (totals[f.id] ?? 0));
    if (by) return startFight(gm, repo, scene, { text: `${e.name} stands right in front of you – initiative!` });
  }
  return 'Nobody has noticed you yet. Sneak closer, or strike first.';
}

/** One beat of a trial: the outcome, or one step of the enemy AI. */
async function tick(user: AuthUser, repo: Repo, lead: boolean): Promise<SceneResult> {
  const stored = await repo.loadState(user.campaignId);
  const run = stored ? runOf(stored.state, user.id) : undefined;
  if (!stored || !run) return { status: 200, body: { run: null } };
  const me = partyOf(run).find((m) => m.userId === user.id)!, show = (more: Record<string, unknown> = {}): SceneResult => ({ status: 200, body: { run: publicRun(run, stored.state), ai: { idle: true, wait: false, done: false }, ...more } });
  const gm = await gmActor(user, repo);
  if (!gm || !repo.sceneRuntime) return err(503, 'The campaign has no active GM profile.');
  const a = await repo.sceneRuntime.assignment(user.campaignId, user.id);
  if (a?.scene_id !== run.sceneId) return depart(gm, repo, run, [me], 'recalled', false);
  // “Are you ready?” – everybody, or a minute and a half; then the count of three
  if (run.phase === 'ready') { if (Date.now() - Date.parse(run.startedAt) < 90_000) return show(); await update(repo, user.campaignId, gm.id, (_s, ob) => { const x = ob.runs?.[run.userId]; if (x?.phase === 'ready') { x.phase = 'count'; x.goAt = Date.now() + COUNT_MS; } }); return show(); }
  if (run.phase === 'count') { if (Date.now() < (run.goAt ?? 0)) return show(); const said = await goLive(gm, repo, run); return show(said ? { message: said } : {}); }
  const heroes = await Promise.all(run.tokenIds.map(async (id) => { const sh = parseStoredSheet((await repo.loadSheet(user.campaignId, id))?.data); return { current: sh.hitPoints?.current ?? 0, wildShape: !!sh.wildShape }; }));
  const outcome = fightOutcome({ foes: enemiesOf(stored.state, run.sceneId), heroes });
  if (run.won) return outcome === 'defeat' ? depart(gm, repo, run, partyOf(run), 'left', true) : show({ won: true });
  if (outcome) return finish(gm, repo, run, outcome, true, user.id);
  // one client moves the enemies (another one takes over when that one is silent)
  if (!lead && partyOf(run)[0].userId !== user.id) return show({ beat: `${stored.state.sceneEncounters?.[run.sceneId]?.turnSerial ?? 0}:${stored.state.sceneCombatLog?.[run.sceneId]?.at(-1)?.id ?? ''}` });
  if (run.boss) { const said = await playTricks(gm, repo, run, stored.state, heroes); if (said) return { status: 200, body: { run: publicRun(run, stored.state), message: said, ai: { idle: false, wait: false, step: 'trick', done: false } } }; }
  // the fight goes on: initiative must run, then the AI takes a step
  // APEX 4.0 – before the first blow nobody has initiative: the party sneaks and looks for its enemies
  const fight = stored.state.sceneEncounters?.[run.sceneId]; if (!fight) return show();
  if (fight.status !== 'active') await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'startInitiative' }, repo);
  if (!stored.state.sceneAi?.[run.sceneId]?.on) await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'ai', on: true }, repo);
  const r = await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'aiStep' }, repo);
  const b = (r.body ?? {}) as { message?: string; ai?: { idle?: boolean; wait?: boolean; step?: string; done?: boolean } };
  // the hidden morale rolls stay with the GM
  return { status: 200, body: { run: publicRun(run, stored.state), ...(b.message ? { message: b.message } : {}), ai: b.ai ? { idle: !!b.ai.idle, wait: !!b.ai.wait, step: b.ai.step, done: !!b.ai.done } : { idle: true } } };
}

/** The extraction obelisk: a far corner the hero can walk to. */
// Footprint, cover, and ritual markings for the eight guardian arenas.
const LAIRS: Record<string, [string, string, string, string]> = {
  gatewolf: ['The hunting hollow', 'dirt', 'tree', 'bones'],
  bonewarden: ['The ossuary', 'stone', 'pillar', 'gravestone'],
  spidermother: ['The silk vault', 'cavefloor', 'boulder', 'web'],
  forgemaster: ['The crucible', 'cobbles', 'brazier', 'rubble'],
  hagqueen: ['The drowned lodge', 'wood', 'tree', 'mushrooms'],
  ironking: ['The throne room', 'marble', 'throne', 'stone'],
  dragon: ['The volcanic aerie', 'cavefloor', 'crystals', 'bones'],
  lich: ['The last chapel', 'marble', 'altar', 'gravestone'],
};
export function guardianLair(map: SceneMap, id: string) {
  const spawn = map.nodes.find(n => n.kind === 'spawn');
  if (!spawn || !map.hex) return null;
  const start = hexAt(map, spawn), reach = hexReach(map, spawn, 5000);
  const choices = [...reach.keys()].map(parseKey).filter(h => distance(h, start) >= 9 && distance(h, ORIGIN) <= map.hex!.radius - 4);
  const centre = choices.sort((a,b) => distance(a, ORIGIN) - distance(b, ORIGIN))[0];
  if (!centre) return null;
  const [, floor, cover, trim] = LAIRS[id] ?? LAIRS.gatewolf;
  const paint = (hex: typeof map.hex, cells: typeof choices, tile: string) => paintHexes(hex!, cells.map(hexKey), tile);
  const base = paint(map.hex, hexesInRange(centre, 3), floor);
  const outer = ring(centre, 3);
  const marked = paint(base, outer.filter((_, i) => i % 3 === 1), trim);
  const dressed = paint(marked, outer.filter((_, i) => i % 3 === 0), cover);
  const room = { ...map, hex: dressed };
  const at = hexCentre(map, centre);
  // Keep the open floor if the decorations seal a narrow cave entrance.
  return { map: hexReach(room, spawn, 5000).has(hexKey(centre)) ? room : { ...map, hex: base }, at };
}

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
  if (!trick) {
    const fight = state.sceneEncounters?.[run.sceneId];
    if (fight?.status !== 'active') return '';
    const round = fight.round, lair = round === 2 || round === 5;
    const legendary = round === 3 || round === 6;
    if ((!lair && !legendary) || run.tier < 12) return ''; // APEX 4.7 – the first guardians fight without it
    const key = `guardian-pulse-${round}`;
    if (run.boss!.done.includes(key)) return '';
    const title = LAIRS[g.id]?.[0] ?? g.title;
    const message = lair ? `${title} closes in. Half movement for one turn.` : `${boss.name} uses Legendary Action · Battle Focus (+2 to hit for one turn).`;
    const fired = await update(repo, gm.campaignId, gm.id, (s, ob) => {
      const current = ob.runs?.[run.userId], encounter = s.sceneEncounters?.[run.sceneId];
      if (!current?.boss || current.id !== run.id || current.boss.done.includes(key) || encounter?.round !== round || encounter.status !== 'active' ||
          !enemiesOf(s, run.sceneId).some(e => e.id === boss.id && !e.defeated)) return 'stale';
      current.boss.done.push(key);
      const source = { actor, name: boss.name };
      for (const target of lair ? current.tokenIds.map(t => `pc-${t}`) : [actor]) {
        addEffect(s, run.sceneId, target, { id: crypto.randomUUID(), name: lair ? title : 'Battle Focus', key, turns: 1, source, mods: lair ? { speedMult: 0.5 } : { toHit: 2 } });
      }
      logCombat(s, run.sceneId, message);
    });
    return fired.ok ? message : '';
  }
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
    const taken = new Set([...list.filter((e) => !e.defeated), ...local.tokens].map((x) => hexKey(hexAt(map, x)))), calls = run.tier < 9 ? Math.min(trick.templates.length, Math.max(1, run.tokenIds.length)) : trick.templates.length, spots = spotsAround(map, boss, calls, taken); // APEX 4.7 – the first two guardians call one helper per hero
    for (const [n, at] of spots.entries()) await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'enemyAdd', templateId: trick.templates[n], x: at.x, y: at.y }, repo);
    await update(repo, gm.campaignId, gm.id, (s) => { s.sceneEnemies = { ...s.sceneEnemies, [run.sceneId]: enemiesOf(s, run.sceneId).map((e) => (before.has(e.id) ? e : helper(e, run.tier))) }; });
  }
  return trick.say;
}

/** The player leaves a trial: only next to the extraction obelisk. */
async function withdraw(user: AuthUser, repo: Repo): Promise<SceneResult> {
  const stored = await repo.loadState(user.campaignId);
  const run = stored ? runOf(stored.state, user.id) : undefined;
  if (!run) return err(409, 'You are not in a trial.');
  const me = partyOf(run).find((m) => m.userId === user.id)!;
  const gm = await gmActor(user, repo);
  if (!gm) return err(503, 'The campaign has no active GM profile.');
  // APEX 4.0 – once the foes are beaten the way out is open everywhere
  if (run.won) return depart(gm, repo, run, [me], 'left', true);
  const scene = await repo.sceneRuntime?.scene(user.campaignId, run.sceneId), map = scene ? parseMap(scene.published_metadata) : null;
  if (run.extract && map?.hex && repo.sceneMotion) {
    const local = await repo.sceneMotion.localSnapshot(user.campaignId, run.sceneId, user.id, me.tokenIds), door = hexAt(map, run.extract);
    const there = me.tokenIds.some((id) => { const t = local.tokens.find((x) => x.tokenId === id); return !!t && distance(hexAt(map, t), door) <= 1; });
    if (!there) return err(409, 'Only the extraction obelisk lets you out. Reach it – it glows somewhere on this map.');
  }
  return depart(gm, repo, run, [me], 'withdrawn', true);
}

type How = 'victory' | 'defeat' | 'withdrawn' | 'recalled';
/**
 * The end of the fight. Victory: the rewards are given and the party stays as long as it likes. Everything else: the
 * outcome is written down and everybody goes back.
 */
async function finish(gm: AuthUser, repo: Repo, run: ObeliskRun, how: How, moveBack: boolean, forUser?: string): Promise<SceneResult> {
  if (how !== 'victory') return depart(gm, repo, run, partyOf(run), how, moveBack, forUser);
  const cid = gm.campaignId, at = new Date().toISOString();
  await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'endInitiative' }, repo).catch(() => undefined);
  const day = (await repo.loadState(cid))?.state.day ?? 1, seed = rand32(), ms = Math.max(0, Date.parse(at) - Date.parse(run.startedAt)), boss = !!run.boss, party = partyOf(run), rolls = party.map(() => rand32() / 2 ** 32);
  let text = '';
  const done = await update(repo, cid, gm.id, (s, ob, own) => {
    const live = ob.runs?.[run.userId]; if (live?.id !== run.id || live.won) return 'told';
    live.won = at; const where = boss ? `${run.boss!.name}, the guardian after tier ${run.tier},` : `tier ${run.tier}`, names = party.map((m) => s.tokens[m.tokenId]?.name ?? 'A hero').join(', '); let nth = 0; const allLoot: string[] = [];
    for (const [n, m] of party.entries()) {
      const loot: string[] = [], items: Item[] = [], r = afterClear(recordOf({ obelisk: ob }, m.tokenId), run.tier, boss), keys = keysFound(r, rolls[n], boss);
      r.keystones = Math.min(MAX_KEYSTONES, r.keystones + keys);
      for (const id of m.tokenIds) if (s.tokens[id]) { loot.push(...obeliskLoot(own(id), run.tier, (seed + nth * 0x85ebca6b) >>> 0, day, `${run.id}${nth}`, boss, items)); nth++; }
      // APEX 4.6 – what somebody of rank wore: one good piece of it is taken along
      if (!n) { const worn = enemiesOf(s, run.sceneId).filter((e) => e.elite && e.defeated && e.gear?.length).flatMap((e) => e.gear!.map((g) => ({ g, e }))).filter(({ g }) => g.item.rarity !== 'normal'), x = worn[seed % Math.max(1, worn.length)], prize = x && { ...structuredClone(x.g.item), id: `ob-${run.id.slice(0, 8)}-${m.tokenId.slice(-10)}-prize` }; if (x && prize && !addToInventory(own(m.tokenId), prize)) { items.push(prize); loot.push(`${x.g.item.name} (from ${x.e.name})`); } }
      const last: ObeliskResult = { run: run.id, outcome: 'victory', tier: run.tier, at, ms, ...(boss ? { boss: run.boss!.name } : {}), party: party.length, ...(party.length === 1 ? rankTime(ob, { tokenId: m.tokenId, name: s.tokens[m.tokenId]?.name ?? 'A hero', tier: run.tier, ...(boss ? { boss: true } : {}), ms, at }) : party.length === 2 ? rankTime(ob, { party: 2, tokenId: party.map((x) => x.tokenId).sort().join('+'), name: party.map((x) => s.tokens[x.tokenId]?.name ?? 'A hero').join(' & '), tier: run.tier, ...(boss ? { boss: true } : {}), ms, at }) : {}), keys, loot, items: items.map(redactItem), floor: r.floor, unlocked: r.unlocked, ...(r.gate ? { gate: r.gate } : {}) };
      ob.records[m.tokenId] = { ...r, last } as RecordWithLast;
      if (loot.length) allLoot.push(`${s.tokens[m.tokenId]?.name ?? 'Hero'} → ${loot.join(', ')}`);
    }
    text = `${names} ${boss ? (party.length > 1 ? 'slay' : 'slays') : party.length > 1 ? 'clear' : 'clears'} ${where} in ${clockText(ms)}${allLoot.length ? ` – loot: ${allLoot.join(', ')}` : ''}.`; obeliskLog(ob, at, text);
  });
  const now = (await repo.loadState(cid))?.state, me = party.find((m) => m.userId === forUser) ?? party[0]; if (!now || (!done.ok && done.error !== 'told')) return err(409, done.ok ? 'Campaign unavailable.' : done.error);
  const live = runOf(now, me.userId), last = (recordOf(now, me.tokenId) as RecordWithLast).last;
  return { status: 200, body: { ok: true, won: true, run: live ? publicRun(live, now) : null, ...(last ?? { outcome: 'victory', tier: run.tier }), ...(text ? { message: text } : {}) } };
}

/** Some (or all) of the party leave: campaign values and gear come back, then the way home. The last one closes the place. */
async function depart(gm: AuthUser, repo: Repo, run: ObeliskRun, who: ObeliskMember[], how: Exclude<How, 'victory'> | 'left', moveBack: boolean, forUser?: string): Promise<SceneResult> {
  const cid = gm.campaignId, at = new Date().toISOString(), staying = partyOf(run).filter((m) => !who.some((x) => x.userId === m.userId)), end = !staying.length;
  if (run.won && how !== 'left') how = 'left';
  if (end) await sceneTurnRequest(gm, 'POST', { sceneId: run.sceneId, action: 'endInitiative' }, repo).catch(() => undefined);
  for (const id of who.flatMap((m) => m.tokenIds)) {
    const snap = run.snapshot[id];
    // what the trial cost stays spent, and what was healed or rested meanwhile stays healed (4.10: however one got out – who was
    // called back used to get the numbers of the way in again, over a rest taken at home); whoever fell is carried out with one hit point
    if (snap && run.spends) { await editSheet(repo, gm, id, (s) => { const hp = s.hitPoints, { wildShape: _w, beastHp: _b, ...rest } = s; void _b; return hp && hp.current <= 0 ? { ...rest, hitPoints: { ...hp, current: 1 } } : s; }); continue; }
    if (snap) await editSheet(repo, gm, id, (s) => { const { wildShape: _w, beastHp: _b, ...rest } = s; void _b; return { ...rest, ...structuredClone(snap) }; });
  }
  let text = ''; const results: Record<string, ObeliskResult> = {}, ms = Math.max(0, Date.parse(at) - Date.parse(run.startedAt)), boss = !!run.boss;
  const done = await update(repo, cid, gm.id, (s, ob, own) => {
    const live = ob.runs?.[run.userId]; if (live?.id !== run.id || !who.every((m) => partyOf(live).some((x) => x.userId === m.userId))) return 'This trial has already ended.';
    const where = boss ? `${run.boss!.name}, the guardian after tier ${run.tier},` : `tier ${run.tier}`, ids = who.flatMap((m) => m.tokenIds); text = '';
    for (const m of who) {
      const name = s.tokens[m.tokenId]?.name ?? 'A hero'; let r = recordOf({ obelisk: ob }, m.tokenId) as RecordWithLast;
      if (how === 'left') { if (r.last) results[m.userId] = r.last; ob.records[m.tokenId] = r; continue; }
      const last: ObeliskResult = { run: run.id, outcome: how, tier: run.tier, at, ms, ...(boss ? { boss: run.boss!.name } : {}) };
      if (how === 'defeat') {
        r = afterDeath(r) as RecordWithLast; const recap = recapOf(s, run.sceneId, m.tokenId), id = crypto.randomUUID(); last.recap = recap;
        ob.alerts = [{ id, at, tokenId: m.tokenId, name, tier: run.tier, count: 0, lossId: id, killer: recap.killer }, ...(ob.alerts ?? [])].slice(0, MAX_ALERTS);
        text += `${name} falls at ${where} of the Obelisk${recap.killer ? ` – slain by ${recap.killer}` : ''}. The climb begins again at tier ${r.unlocked}. `;
      } else text += how === 'withdrawn' ? `${name} leaves ${where} through the extraction obelisk. ` : `${name} is called back from ${where} of the Obelisk. `;
      // a key paid for a guardian nobody could finish comes back
      if (how === 'recalled' && boss && m.userId === run.userId) r.keystones += 1;
      Object.assign(last, { floor: r.floor, unlocked: r.unlocked, ...(r.gate ? { gate: r.gate } : {}) });
      ob.records[m.tokenId] = { ...r, last } as RecordWithLast; results[m.userId] = last;
    }
    if (text) obeliskLog(ob, at, text.trim());
    bringBack(s, live, ids, end, own);
    if (end) { const { [run.userId]: _ended, ...runs } = ob.runs ?? {}; void _ended; ob.runs = runs; forgetScene(s, run.sceneId); }
    else {
      live.party = staying; live.tokenIds = staying.flatMap((m) => m.tokenIds); live.ready = (live.ready ?? []).filter((x) => staying.some((m) => m.userId === x));
      const e = s.sceneEncounters?.[run.sceneId]; if (e?.status === 'active') { const gone = new Set(ids.map((x) => `pc-${x}`)), on = e.participants[e.turnIndex]?.id, left = e.participants.filter((p) => !gone.has(p.id)), next = left.findIndex((p) => p.id === on); s.sceneEncounters = { ...s.sceneEncounters, [run.sceneId]: { ...e, participants: left, turnIndex: next >= 0 ? next : Math.min(e.turnIndex, left.length - 1), turnSerial: (e.turnSerial ?? 0) + (next >= 0 ? 0 : 1), blockDone: [], version: e.version + 1 } }; }
    }
  });
  if (!done.ok) return err(409, done.error);
  // back where the players were – unless someone else (the GM) has moved them already
  if (repo.sceneRuntime) for (const m of who) {
    const a = await repo.sceneRuntime.assignment(cid, m.userId); if (a?.scene_id !== run.sceneId) continue;
    // home, if there is one: the hideout is where a climb begins and ends (or the group's, for those who set out from there)
    const dt = downtimeOf(done.state), home = dt.active ? (dt.group && dt.group.sceneId === m.prevSceneId ? m.prevSceneId : dt.hideouts[m.userId]?.sceneId) : undefined;
    const from = home && (await repo.sceneRuntime.scene(cid, home)) ? home : m.prevSceneId, prev = from ? await repo.sceneRuntime.scene(cid, from) : null, target = prev && !prev.archived && !prev.is_draft ? prev.id : null;
    let back = await repo.sceneRuntime.transition(gm, target, [{ userId: m.userId, revision: a.revision }], crypto.randomUUID());
    if (!back.ok && target) back = await repo.sceneRuntime.transition(gm, null, [{ userId: m.userId, revision: a.revision }], crypto.randomUUID());
    // APEX 4.8 – out of the Obelisk one comes out of the Obelisk
    if (back.ok && target && moveBack) { const ob = obeliskHex(parseMap(prev!.published_metadata)); if (ob) await stepOut(gm, repo, target, m.tokenIds, ob).catch(() => undefined); await placeArrivals(gm, repo, target).catch(() => undefined); }
  }
  if (end && repo.sceneCatalog) {
    // The existing campaign lock + assigned-scene trigger guard this single
    // revision-checked write. Never compact an edited or hand-built scene.
    const sc = await repo.sceneCatalog.get(cid, run.sceneId);
    if (sc && !sc.archived && sc.category === 'battle' && !sc.is_legacy_arena && sc.name.startsWith('Obelisk · ')) {
      const compact = sc.revision === 2 && sc.published_revision === 1 && !sc.parent_scene_id && !sc.thumbnail_asset_id;
      const patch = compact ? { archived: true, is_draft: true, metadata: emptyMap('battle'), published_metadata: null } : { archived: true };
      try {
        if (!await repo.sceneCatalog.update(cid, sc.id, sc.revision, patch)) text += ' Scene changed during cleanup.';
      } catch { text += ' Archive pending. Check scene assignments.'; }
    }
  }
  const mine = results[forUser ?? who[0].userId];
  return { status: 200, body: { ok: true, run: null, ...(how === 'left' ? { left: true } : mine ?? { outcome: how, tier: run.tier }), ...(text ? { message: text.trim() } : {}) } };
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
    case 'fresh':
      if (typeof v.on !== 'boolean') return err(400, 'Invalid setting.');
      return say(await update(repo, user.campaignId, user.id, (_s, ob) => { ob.fresh = v.on as boolean; }), v.on ? 'For trying things out: everybody enters at full strength, and nothing is spent.' : 'A trial costs hit points and spell slots again.');
    case 'anytime':
      if (typeof v.on !== 'boolean') return err(400, 'Invalid setting.');
      return say(await update(repo, user.campaignId, user.id, (_s, ob) => { ob.anytime = v.on as boolean; }), v.on ? 'The Obelisk is open at any time.' : 'The Obelisk opens during downtime only.');
    case 'keystones': {
      if (!Number.isSafeInteger(v.delta) || Math.abs(v.delta as number) > MAX_KEYSTONES) return err(400, 'Invalid amount.');
      let name = '';
      const r = await update(repo, user.campaignId, user.id, (s, ob) => {
        const t = player(s, v.tokenId); if (!t) return 'Character not found.';
        name = t.name;
        const rec = recordOf({ obelisk: ob }, t.id);
        ob.records[t.id] = { ...rec, keystones: Math.max(0, Math.min(MAX_KEYSTONES, rec.keystones + (v.delta as number))) };
      });
      return say(r, `${name}: ${(v.delta as number) >= 0 ? '+' : ''}${v.delta} key${Math.abs(v.delta as number) === 1 ? '' : 's'}.`);
    }
    case 'reset': {
      // APEX 4.1 – one hero (or everybody) begins again at tier 1; keys stay unless told otherwise, lost things can still be given back
      if (v.tokenId !== null && typeof v.tokenId !== 'string') return err(400, 'Choose a hero.'); let who = '';
      const r = await update(repo, user.campaignId, user.id, (s, ob) => {
        const ids = v.tokenId === null ? Object.values(s.tokens).filter((t) => t.kind === 'player').map((t) => t.id) : [v.tokenId as string]; if (ids.some((id) => s.tokens[id]?.kind !== 'player')) return 'Character not found.';
        if (Object.values(ob.runs ?? {}).some((x) => partyOf(x).some((m) => ids.includes(m.tokenId)))) return 'There is still a trial running – end it first.';
        for (const id of ids) { const was = ob.records[id]; ob.records[id] = { ...emptyRecord(), slain: [], keystones: was?.keystones ?? emptyRecord().keystones, ...(was?.losses?.length ? { losses: was.losses } : {}) }; }
        ob.board = (ob.board ?? []).filter((b) => !b.tokenId.split('+').some((id) => ids.includes(id))); who = v.tokenId === null ? 'Everybody' : s.tokens[v.tokenId as string].name; obeliskLog(ob, new Date().toISOString(), `${who}: the climb begins anew (GM).`);
      });
      return say(r, `${who || 'The climb'} begins again at tier 1.`);
    }
    case 'unlock': {
      if (!Number.isSafeInteger(v.unlocked)) return err(400, 'Invalid tier.');
      const r = await update(repo, user.campaignId, user.id, (s, ob) => {
        const t = player(s, v.tokenId); if (!t) return 'Character not found.';
        const { gate: _g, owed: _o, ...rec } = recordOf({ obelisk: ob }, t.id), n = clampTier(v.unlocked as number); void _g; void _o;
        // the GM's word counts for the guardians below, too
        const slain = Array.from({ length: Math.floor((n - 1) / 4) }, (_, i) => (i + 1) * 4); ob.records[t.id] = { ...rec, unlocked: n, slain, bosses: slain.length, floor: safeFloor(slain) };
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
