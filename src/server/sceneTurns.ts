/**
 * /api/apex?op=scene-turn – scene time and initiative (server-authorised, version-checked).
 *   endTurn          player (own active character) or GM
 *   startInitiative  GM: everyone assigned to the battle map rolls d20 + initiative (server dice)
 *   endInitiative    GM: free movement until initiative starts again
 *   clock            GM: region day/night, next day; battle lighting
 *   strike           attacker → target (character, enemy or ally); uses the Attack action or the bonus action
 *   standard         Dash, Disengage, Dodge, Help, Hide, Ready, Search, Use an object, other bonus action
 *   cast             cast a known spell with a chosen slot (spent on the server); attack spells roll vs AC
 *   reaction         take or skip an offered opportunity attack
 * All changes are compare-and-swap writes of the game state; scene movement re-checks the turn
 * inside the database transaction.
 */
import { extendRequest } from './sceneExtend.js';
import { remember, witness } from '../game/chronicle.js';
import { coverBetween, NO_COVER, type Cover } from '../campaign/cover.js';
import { ammoLeft, ammoOf, recoverAmmo, shoot, recoverable, ammoPiles } from '../game/ammunition.js';
import { heavyForSmall, isMounted, lanceTrouble, reachOf, weaponProblem, weaponUse } from '../game/weaponRules.js';
import { combatAttacks, effectiveStats, targetAc, type AttackExtra } from '../game/effectiveStats.js';
import { itemRulesOf } from '../game/items/rules.js';
import { dropRecord, keepRecord, revertOps, undoRecords } from '../game/undo.js';
import { heroesOf, QUILL_CHANCE, QUILL_NAME, quillItem, quillOf } from '../game/heroes.js';
import { dropItem, giveItem, groundItems, takeGroundItem, throwItem } from '../game/groundItems.js';
import { endInitiative, endTurn, initiativeBonus, joinInitiative, setClock, type InitiativeEntry } from '../game/sceneTurns.js';
import { orderParticipants } from '../game/sceneOperations.js';
import type { GameState, Token } from '../game/types.js';
import { innateLeft } from '../game/featList.js';
import type { AuthUser, Repo } from './repo.js';
import { sceneContext } from './sceneRuntime.js';
import { carriedLights, clockFor, hexKeyAt, parseStoredSheet, partyEyes, sheetOf, gearOf, visionFor, type SceneViewContext } from './sceneLocal.js';
import { type ReactionOffer, surge, itemSpell, spellSlots, STANDARD_ACTIONS, addOffers, attacksPerAction, budgetOf, characterLevel, dropOffer, firstOpportunity, activeActors, isActiveActor, npcActor, ordinal, pcActor, planSpell, reactionUsed, reactionsOf, spellNumbers, spend, spendSlot, withShillelagh, takeStandardAction, useEconomy, type Figure, type PendingHit, type StandardAction, interactionsLeft, useInteraction } from '../game/sceneActions.js';
import { bestiary, statBlock, type AbilityKey } from '../game/bestiary.js';
import { type SceneEffect, rollBonusDie, effectiveAc, effectiveSpeed, flanks, hiddenEffect, hiddenOf, reveal, CONDITIONS, type ConditionId, type EffectMods, PHYSICAL, addEffect, attackMods, conditionEffect, startConcentration, effectsOf, speedZero, concentrationDc, concentrationOf, endConcentration, incapacitated, removeEffect, resistsPhysical } from '../game/combatEffects.js';
export { incapacitated, passable };
import type { AttackOptions, SceneEnemy } from '../game/sceneCombat.js';
import { attackExtras, smiteDice } from './combatFeatures.js';
import { artifactDef } from '../game/items/artifacts.js';
import { baseByName, baseItem } from '../game/items/bases.js';
import { createItem } from '../game/items/instance.js';
import { partyOf, runOf } from '../game/obelisk.js';
import { isHome } from '../game/downtime.js';
import { goodieRequest } from './goodies.js';
import { concentrating, counterDecision, enemyCounter, npcCast, npcFeature, npcShield, shieldEffect, slotFor, spendOn, useReaction } from './npcCast.js';
import { deathSave, dropMercy, dyingOf, fell, helpFallen, idleTurn, mercyRequest, mustRoll, spared, struckDown, wake, type Threat } from './dying.js';
import { npcSpell, spellDice } from '../game/npcSpells.js';
import { areaHexes, parseArea, type AreaSpec } from '../campaign/hexArea.js';
import { abilityMods } from '../game/equipment.js';
import type { CharacterSheet } from '../game/sheet.js';
import { throwable, addEnemy, enemyCarriesLight, setEnemyLight, setEnemySex, torchesOf, enemiesOf, npcAttacks, npcReach, logCombat, parseBonus, parseDamage, parseRangeFt, resolveAttack, setCarriedLight, updateEnemy, grantEnemyTempHp } from '../game/sceneCombat.js';
import { activeEncounter } from '../game/sceneTurns.js';
import type { PathCheck } from '../campaign/climbing.js';
import { modifier } from '../game/items/modifiers.js';
import { reconcileEquipment } from '../game/equipment.js';
import { useOf } from '../game/potions.js';
import { spellKey } from '../game/spellBook.js';
import { dressEnemy, gearRules, rollEnemyGear, shareSpoils } from '../game/items/enemyGear.js';
import { blastThings, burnMeanwhile, burnOn, syncThings, thingRequest } from './sceneThings.js';
import { hpBonusOf, hurtShield, powersOf, castsOf, luckChance, slungLevel, resisted, shieldMax, shieldOf } from '../game/gearSheet.js';
import { climbFt } from '../campaign/climbing.js';
import { HAZARD_HARM, heightLookup, hexAt, hexCentre, hexMovementCost, passable, pathChecks, pathDrops, tileLookup, type MoveMode, decodeTiles, hexReach } from '../campaign/hexScene.js';
import { continuePcMove, jumpPc, placePc } from './sceneMotion.js';
import { afterMove, afterStrike, alertOf, alertRequest, listen, tense } from './alertness.js';
import { NEAR_LABEL, TEMPERS, nearness, type Heard } from '../game/alertness.js';
import { consumeReady, prepareReady, readyOffer, readyOnAttack, readyOnMove, releaseReady } from './readyAction.js';
import type { ReadiedAction } from '../game/ready.js';
import { STOREY_FT, ceilingOver, cutAt, floorKey, floorUnder, stairsAt, stairsBetween, storeyAt, storeysOf } from '../campaign/storeys.js';
import { findBuildings } from '../campaign/rooms.js';
import { sceneVision, sightRules } from '../campaign/hexVision.js';
import { feetBetween, groundFt, inReach } from '../campaign/aim.js';
import { sensesFromText } from '../game/senses.js';
import { distance, hexKey, type Axial, parseKey } from '../game/hex.js';
import { applyDamage, applyHealing, classLevel, revert, setTempHp, transform } from '../game/abilities.js';
import { battleFeatures, inspirationDie, rageDamage, spendUse } from '../game/classFeatures.js';
import { findBeast } from '../game/beastCatalog.js';
import { elementOf, fxIds, pushFx, wrapCast, type SceneFx } from '../game/sceneFx.js';
import { casterClass } from '../game/spellStyle.js';
import { callUp, drag } from './spellHelp.js';
import { auraTicks, powerRequest } from './subclassPower.js';
import { POWERS } from '../game/subclassPowers.js';
import { faunaOf, shyOf } from '../game/fauna.js';
import { traitsOf, type Traits } from '../game/traits.js';
import { planEncounter, placeEncounter, SITUATIONS, type Difficulty, type Situation } from '../game/encounters.js';
import { allGroups, singleGroup, groupTemplates, spotsAround } from '../game/groups.js';
import { defaultProfile, parseProfile, planAiStep, type AiFigure, type AiProfile, type AiSelf, type AiSpell, type AiStep } from '../game/enemyAi.js';
import { sceneTone } from '../game/individual.js';
import { offerFor } from '../game/reactionPrefs.js';
import { withMageArmor } from '../game/spells.js';
import { hitDecision, hitOffers, mayDo, saveDecision, saveOffers, settleOpen, waitFor, waitSaves, type MadeSave } from './hitReactions.js';
import { creaturePersonality, isLeader, leaderBonus, rally, rollMorale, surrenders, type MoraleSituation, type Personality } from '../game/morale.js';
import { WEATHERS, WEATHER_FX, type WeatherFx, changeWorldTime, clockText, dayOf, parseWorldTimeChange } from '../game/worldTime.js';
import { flightCost, altitudeOf, fallDice, npcSpeeds, pendingFalls, setAltitude, MAX_ALTITUDE_FT } from '../game/altitude.js';
import { npcPassivePerception, npcPerception, npcStealth, pcAbilityMod, pcAcrobatics, pcAnimalHandling, pcAthletics, pcPerception, pcStealth } from '../game/perception.js';
import { spellCount, spellEffectOf, spellHealing } from '../game/spellEffects.js';
import type { SceneMap } from '../campaign/maps.js';
import { parseMap } from '../campaign/maps.js';
import type { SceneResult } from './scenes.js';

const uuid = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x);
const d20 = () => (crypto.getRandomValues(new Uint32Array(1))[0] % 20) + 1;

/** Trials in the Obelisk have their own rewards. */
const obeliskScene = (s: GameState, sceneId: string) => Object.values(s.obelisk?.runs ?? {}).some((r) => r.sceneId === sceneId);
/** APEX 3.6 – a creature that has just come onto the map puts on what it owns. Mutates the state. */
function dress(st: GameState, sceneId: string, id: string, seed: number, rich = false) {
  const e = enemiesOf(st, sceneId).find((x) => x.id === id), b = e && statBlock(st, e.templateId); if (!e || !b || e.side === 'ally' || obeliskScene(st, sceneId)) return;
  dressEnemy(e, rollEnemyGear(b, id, seed, st.day, rich ? Math.max(1, gearRules(st)) : gearRules(st), rich));
}
const seed32 = () => crypto.getRandomValues(new Uint32Array(1))[0];

type Mutation = (state: GameState) => { ok: true; state: GameState; message?: string } | { ok: false; error: string };

/** Two numbers from 0 to 1 (tests put their own in). */
let quillDice = (): [number, number] => { const [a, b] = crypto.getRandomValues(new Uint32Array(2)); return [a / 4294967296, b / 4294967296]; };
export const setQuillDice = (f: () => [number, number]) => { const was = quillDice; quillDice = f; return () => { quillDice = was; }; };
/** APEX 4.3 – after a won fight in the wide world, very rarely, a quill lies where the last one fell. Mutates the state. */
function dropQuill(st: GameState, sceneId: string, foes: SceneEnemy[], [a, b]: [number, number]): string {
  const kind = b < QUILL_CHANCE.white ? 'white' as const : a < QUILL_CHANCE.black ? 'black' as const : null, at = foes.at(-1); if (!kind || !at) return ''; const id = `quill-${crypto.randomUUID().slice(0, 8)}`;
  st.sceneItems = { ...(st.sceneItems ?? {}), [sceneId]: [...groundItems(st, sceneId), { id, item: quillItem(kind, id), x: at.x, y: at.y }] }; const t = kind === 'black' ? 'Something black rises from the ground: a quill, and a dark light above it.' : 'A white quill hovers over the ground, and the noise of the fight is far away.'; logCombat(st, sceneId, `🪶 ${t}`); return t;
}

/** APEX 3.4 – the last enemy is down (or gave up, or got away): initiative ends by itself. Mutates the new state. */
function endWhenWon(st: GameState, was: GameState): string {
  let said = '';
  for (const [sceneId, e] of Object.entries(st.sceneEncounters ?? {})) {
    if (e.status !== 'active') continue;
    // the fallen leave the order at once: who was in it before counts
    const order = new Set([...e.participants, ...(was.sceneEncounters?.[sceneId]?.participants ?? [])].map((p) => p.id));
    const foes = (x: GameState) => enemiesOf(x, sceneId).filter((n) => n.side !== 'ally' && order.has(`npc-${n.id}`)), out = (n: SceneEnemy) => !!n.defeated || n.hp <= 0 || !!n.morale?.surrendered;
    const now = foes(st);
    if (!now.length || !now.every(out) || foes(was).every(out)) continue;
    const r = endInitiative(st, sceneId);
    if (!r.ok) continue;
    Object.assign(st, r.state);
    logCombat(st, sceneId, '✔ No enemy stands any more – initiative ends.');
    said = 'No enemy stands any more – initiative ends.';
    // APEX 4.1 – arrows and bolts are gathered at once; about half of them are still whole
    for (const id of [...order].filter((x) => x.startsWith('pc-')).map((x) => x.slice(3))) { if (!st.tokens[id] || !recoverable(st, sceneId, id)) continue; const got = recoverAmmo(st, sceneId, id, () => `it-${crypto.randomUUID().slice(0, 8)}`); logCombat(st, sceneId, `🏹 ${st.tokens[id].name} gathers ${got.length ? `${got.join(', ')} – the rest is broken or lost` : 'only broken shafts'}.`); }
    // APEX 3.6 – what the beaten wore: broken pieces become fragments, the rest is rolled for
    if (!obeliskScene(st, sceneId)) { const spoils = shareSpoils(st, sceneId, [...order].filter((id) => id.startsWith('pc-')).map((id) => id.slice(3)), Date.now()); if (spoils) { logCombat(st, sceneId, `⚒ ${spoils}`); said += ` ${spoils}`; } const q = dropQuill(st, sceneId, foes(was), quillDice()); if (q) said += ` ${q}`; }
  }
  return said;
}

export async function mutate(user: AuthUser, repo: Repo, fn: Mutation): Promise<SceneResult> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const stored = await repo.loadState(user.campaignId);
    if (!stored) return { status: 409, body: { error: 'The campaign has not been initialised yet.' } };
    const r = fn(stored.state);
    if (!r.ok) return { status: 409, body: { error: r.error } };
    if (r.state === stored.state) return { status: 200, body: { ok: true, message: r.message, version: stored.version } };
    // APEX 1.9: whoever can't stay in the air any more falls (prone, 1d6 per 10 ft)
    const falls = applyFalls(r.state);
    r.message = [r.message, endWhenWon(r.state, stored.state)].filter(Boolean).join(' ') || undefined;
    witness(stored.state, r.state);
    const version = await repo.saveState(user.campaignId, r.state, stored.version, user.id);
    if (version !== null) {
      let extra = falls.map((f) => f.text).join(' ');
      for (const f of falls) if (f.tokenId && f.damage) {
        const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: f.sceneId };
        extra += await damagePc(user, repo, ctx, f.tokenId, f.damage);
      }
      return { status: 200, body: { ok: true, message: [r.message, extra].filter(Boolean).join(' '), version } };
    }
  }
  return { status: 409, body: { error: 'The scene changed at the same time. Please try again.' } };
}

/**
 * A creature falls `ft` feet onto the ground (jumping down a cliff, pushed over an edge): 1d6 per 10 ft (max 20d6),
 * prone if it took damage. Characters lose hit points on their sheet. Returns the log text.
 */
/** This round of this fight (what is spent until the next round). */
const roundKey = (st: Pick<GameState, 'sceneEncounters'>, sceneId: string) => { const e = activeEncounter(st, sceneId); return e ? `${e.id}:${e.round}` : 'calm'; };
export async function fallDamage(user: AuthUser, repo: Repo, sceneId: string, who: Side, ft: number, why: string): Promise<string> {
  const dice = fallDice(ft);
  if (!dice) return '';
  const r = rollDice(parseDamage(dice)!);
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId };
  if (who.kind === 'pc' && powersOf(ctx.state?.tokens[who.tokenId]).noFall) return ` ${ctx.state!.tokens[who.tokenId].name} floats down unharmed.`;
  if (ctx.state && isHome(ctx.state, sceneId)) return ''; // APEX 4.0 – at home nobody breaks a leg
  const name = ctx.state ? nameOf(ctx.state, sceneId, who) : 'A creature';
  let text = `${name} falls ${ft} ft (${why}): ${r.total} bludgeoning damage (${dice})${r.total ? ' and lands prone' : ''}.`;
  if (who.kind === 'pc') text += await damagePc(user, repo, ctx, who.tokenId, r.total);
  await mutate(user, repo, (s) => {
    let st = structuredClone(s);
    if (who.kind === 'npc' && r.total) { const u = updateEnemy(st, sceneId, who.id, { hpDelta: -r.total }); if (u.ok) st = u.state; }
    if (r.total && !effectsOf(st, sceneId, actorOf(who)).some((e) => e.key === 'prone')) addEffect(st, sceneId, actorOf(who), conditionEffect('prone', undefined, () => `fx-${crypto.randomUUID().slice(0, 8)}`));
    pushFx(st, sceneId, [{ kind: 'hit', to: actorOf(who), amount: r.total, label: 'Fall', element: 'physical' }]);
    logCombat(st, sceneId, text);
    return { ok: true, state: st, message: text };
  });
  return text;
}

/** APEX 2.6 – harm from falling into a hazard after a failed jump (lava, a pit, deep water). Returns the log text. */
export async function hazardHarm(user: AuthUser, repo: Repo, sceneId: string, who: Side, tile: string): Promise<string> {
  const h = HAZARD_HARM[tile];
  if (!h) return '';
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId };
  if (ctx.state && isHome(ctx.state, sceneId)) return '';
  const name = ctx.state ? nameOf(ctx.state, sceneId, who) : 'A creature';
  const r = h.dice === '0' ? { total: 0 } : rollDice(parseDamage(h.dice)!);
  let text = `${name} ${h.text}${r.total ? `: ${r.total} ${h.type} damage (${h.dice})${h.prone ? ' and lands prone' : ''}` : ''}.`;
  if (who.kind === 'pc' && r.total) text += await damagePc(user, repo, ctx, who.tokenId, r.total, { type: h.type });
  await mutate(user, repo, (s) => {
    let st = structuredClone(s);
    if (who.kind === 'npc' && r.total) { const u = updateEnemy(st, sceneId, who.id, { hpDelta: -r.total }); if (u.ok) st = u.state; }
    if (h.prone && r.total && !effectsOf(st, sceneId, actorOf(who)).some((e) => e.key === 'prone')) addEffect(st, sceneId, actorOf(who), conditionEffect('prone', undefined, () => `fx-${crypto.randomUUID().slice(0, 8)}`));
    if (r.total) pushFx(st, sceneId, [{ kind: 'hit', to: actorOf(who), amount: r.total, label: h.type === 'fire' ? 'Lava' : 'Fall', element: h.type === 'fire' ? 'fire' : 'physical' }]);
    logCombat(st, sceneId, text);
    return { ok: true, state: st, message: text };
  });
  return text;
}

/**
 * APEX 2.6 – rolls the Athletics checks a path needs (climbing a cliff, jumping a hazard), in order. Returns where the
 * move ends when one fails (`stop`: index into [start, ...steps]; `fell`: the hazard tile it landed in) and the log.
 */
export function rollPathChecks(checks: PathCheck[], bonus: number, name: string, limit = Infinity): { stop: number | null; fell?: string; /** APEX 3.3 – slipped while climbing: feet of the fall */ slip?: number; lines: string[] } {
  const lines: string[] = [];
  for (const c of checks) {
    if (c.at >= limit) break;
    const d = die(20), total = d + bonus, ok = total >= c.dc, slip = c.kind === 'climb' && total <= c.dc - 5;
    lines.push(`${name} ${c.kind === 'climb' ? `climbs ${c.ft} ft` : c.kind === 'jump' ? `jumps ${c.ft} ft` : `vaults over the ${(c.label ?? 'obstacle').toLowerCase()}`}: Athletics d20 ${d} ${bonus >= 0 ? '+' : '−'} ${Math.abs(bonus)} = ${total} vs DC ${c.dc} – ${ok ? 'success' : slip ? 'slips and falls' : 'fails'}.`);
    if (!ok) return c.kind === 'jump' ? { stop: c.at + 1, fell: c.tile, lines } : { stop: c.at, ...(slip ? { slip: c.ft } : {}), lines };
  }
  return { stop: null, lines };
}

/**
 * Encounter generator (GM, APEX 2.0): `op: 'plan'` returns monsters for a theme, difficulty and party (nothing is
 * stored); `op: 'apply'` places the (possibly edited) list on the map for the situation – an ambush rolls Stealth and
 * hides each creature.
 */
async function encounterRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const map = parseMap(scene.published_metadata);
  if (!map?.hex) return { status: 400, body: { error: 'Encounters are placed on hex battle maps.' } };
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  if (!ctx.state) return { status: 409, body: { error: 'Campaign unavailable.' } };
  const situation = (SITUATIONS.find((x) => x.id === v.situation)?.id ?? 'camp') as Situation;
  const difficulty = (['easy', 'medium', 'hard', 'deadly'].includes(v.difficulty as string) ? v.difficulty : 'medium') as Difficulty;
  const partySize = Number.isSafeInteger(v.partySize) ? Math.max(1, Math.min(10, v.partySize as number)) : 4;
  const partyLevel = Number.isSafeInteger(v.partyLevel) ? Math.max(1, Math.min(20, v.partyLevel as number)) : 1;
  const seed = Number.isSafeInteger(v.seed) ? (v.seed as number) : 1;
  const blocks = bestiary(ctx.state);
  // APEX 2.1 – spawn the enemy group of one spawn marker (or of all markers) on the free hexes around it
  // APEX 3.3 – 'placeGroup': a group from the Enemy Library straight onto the live map
  const direct = v.op === 'placeGroup' && typeof v.groupId === 'string' && typeof v.x === 'number' && typeof v.y === 'number' ? [{ group: v.groupId, x: v.x, y: v.y, label: allGroups(ctx.state.enemyGroups).find((g) => g.id === v.groupId)?.name ?? 'Group', count: 1 }] : null;
  if (v.op === 'spawnGroup' || v.op === 'spawnAll' || direct) {
    const markers = direct ?? map.nodes.filter((n) => n.kind === 'enemies' && n.group && (v.op === 'spawnAll' || n.id === v.nodeId));
    if (!markers.length) return { status: 404, body: { error: 'No enemy spawn marker on the published map.' } };
    const groups = allGroups(ctx.state.enemyGroups);
    const pcs = await ctx.pcs!(scene.id, map);
    const occupied = new Set([...pcs.map((p) => hexKeyAt(map, p)), ...enemiesOf(ctx.state, scene.id).filter((e) => !e.defeated).map((e) => hexKeyAt(map, e))]);
    const plan: Array<{ templateId: string; at: { x: number; y: number }; alt: number }> = [];
    for (const m of markers) {
      const storey = direct ? (Number.isInteger(v.storey) ? v.storey as number : 0) : (m as { up?: number }).up ?? 0, floor = floorUnder(map, hexKeyAt(map, m), storey);
      const gr = groups.find((x) => x.id === m.group) ?? singleGroup(m.group!, blocks, m.count ?? 1);
      if (!gr) continue;
      const ids = groupTemplates(gr).filter((id) => !!statBlock(ctx.state!, id));
      const spots = spotsAround(cutAt(map, floor), m, ids.length, occupied);
      spots.forEach((at, i) => { occupied.add(hexKeyAt(map, at)); plan.push({ templateId: ids[i], at, alt: floorUnder(map, hexKeyAt(map, at), floor) * STOREY_FT }); });
    }
    if (!plan.length) return { status: 422, body: { error: 'No free hexes near the marker(s).' } };
    return mutate(user, repo, (s) => {
      let st = structuredClone(s);
      const names: string[] = [];
      for (const item of plan) {
        const newId = `en-${crypto.randomUUID().slice(0, 8)}`;
        const r = addEnemy(st, scene.id, newId, item.templateId, item.at, undefined, d20(), direct && v.side === 'ally' ? 'ally' : 'enemy', sceneTone(map.palette));
        if (!r.ok) return r;
        st = r.state;
        dress(st, scene.id, newId, seed32()); if (item.alt) setAltitude(st, scene.id, npcActor(newId), item.alt, undefined, item.alt);
        names.push(enemiesOf(st, scene.id).find((x) => x.id === newId)!.name);
      }
      const label = markers.map((m) => m.label).join(', ');
      const text = `${label}: ${names.join(', ')} appear${names.length === 1 ? 's' : ''}.`;
      logCombat(st, scene.id, text);
      return { ok: true, state: st, message: text };
    });
  }
  if (v.op === 'plan') {
    const plan = planEncounter({ theme: typeof v.theme === 'string' ? v.theme : 'bandits', situation, difficulty, partySize, partyLevel, seed, blocks });
    return { status: 200, body: { ok: true, plan } };
  }
  if (v.op !== 'apply' || !Array.isArray(v.entries)) return { status: 400, body: { error: 'Invalid encounter.' } };
  // APEX 2.9: entries may be quest characters – on the party's side (placed next to the party) and with a name
  type Item = { templateId: string; side: 'enemy' | 'ally'; name?: string; /** APEX 3.8 – where it stands (the places of “What happens”) */ at?: { x: number; y: number }; up?: number; /** APEX 4.6 – somebody of rank: better things, more of them */ rich?: boolean; /** waits unseen */ hide?: boolean };
  const items: Item[] = (v.entries as unknown[]).map((e) => e as { templateId?: unknown; side?: unknown; name?: unknown; at?: { x?: unknown; y?: unknown }; up?: unknown; rich?: unknown; hide?: unknown }).filter((e) => typeof e?.templateId === 'string' && !!statBlock(ctx.state!, e.templateId))
    .map((e) => ({ templateId: e.templateId as string, side: e.side === 'ally' ? 'ally' as const : 'enemy' as const, ...(typeof e.name === 'string' && e.name.trim() ? { name: e.name.trim().slice(0, 60) } : {}), ...(e.rich === true ? { rich: true } : {}), ...(e.hide === true ? { hide: true } : {}), ...(typeof e.at?.x === 'number' && typeof e.at.y === 'number' && Number.isFinite(e.at.x) && Number.isFinite(e.at.y) ? { at: { x: e.at.x, y: e.at.y } } : {}), ...(Number.isInteger(e.up) && (e.up as number) > 0 ? { up: Math.min(8, e.up as number) } : {}) })).slice(0, 24);
  const foes = items.filter((x) => x.side === 'enemy'), friends = items.filter((x) => x.side === 'ally');
  if (!items.length) return { status: 422, body: { error: 'Nothing to place.' } };
  const pcs = await ctx.pcs!(scene.id, map);
  const spawn = map.nodes.find((n) => n.kind === 'spawn');
  const party = pcs.length ? { x: pcs.reduce((a, p) => a + p.x, 0) / pcs.length, y: pcs.reduce((a, p) => a + p.y, 0) / pcs.length } : spawn ?? hexCentre(map, { q: 0, r: 0 });
  const occupied = new Set([...pcs.map((p) => hexKeyAt(map, p)), ...enemiesOf(ctx.state, scene.id).filter((e) => !e.defeated).map((e) => hexKeyAt(map, e))]);
  // the party's arrival hexes stay free for the characters
  if (spawn) for (const h of spotsAround(map, spawn, 4, new Set())) occupied.add(hexKeyAt(map, h));
  const allySpots = spotsAround(map, party, friends.length, new Set(occupied));
  for (const at of allySpots) occupied.add(hexKeyAt(map, at));
  const ranged = foes.map((x) => { const b = statBlock(ctx.state!, x.templateId)!; return b.attacks[0]?.kind === 'ranged'; });
  // those who have a place stand round it (on its floor), the others where the situation puts them
  const homes = foes.map((x): { x: number; y: number; alt?: number; hidden?: boolean } | null => { if (!x.at) return null; const floor = x.up ? floorUnder(map, hexKeyAt(map, x.at), x.up) : 0, s = spotsAround(floor ? cutAt(map, floor) : map, x.at, 1, occupied)[0]; if (!s) return null; occupied.add(hexKeyAt(map, s)); const alt = floor ? floorUnder(map, hexKeyAt(map, s), floor) * STOREY_FT : 0; return { ...s, ...(alt ? { alt } : {}), ...(situation === 'ambush' ? { hidden: true } : {}) }; });
  const rest = placeEncounter(map, situation, homes.filter((h) => !h).length, party, seed, occupied, ranged.filter((_, i) => !homes[i])), spots = homes.map((h) => h ?? rest.shift()).filter((h): h is NonNullable<typeof h> => !!h);
  if (spots.length < foes.length || allySpots.length < friends.length) return { status: 422, body: { error: `Only ${spots.length + allySpots.length} free spots for ${items.length} creatures on this map.` } };
  const placed: Array<Item & { at: { x: number; y: number; hidden?: boolean; alt?: number } }> = [...foes.map((x, i) => ({ ...x, at: spots[i] })), ...friends.map((x, i) => ({ ...x, at: allySpots[i] }))];
  return mutate(user, repo, (s) => {
    let st = structuredClone(s);
    const names: string[] = [];
    for (const item of placed) {
      const newId = `en-${crypto.randomUUID().slice(0, 8)}`;
      const r = addEnemy(st, scene.id, newId, item.templateId, item.at, item.name, d20(), item.side, sceneTone(map.palette));
      if (!r.ok) return r;
      st = r.state;
      dress(st, scene.id, newId, seed32(), item.rich); if (item.at.alt) setAltitude(st, scene.id, npcActor(newId), item.at.alt, undefined, item.at.alt);
      const e = enemiesOf(st, scene.id).find((x) => x.id === newId)!;
      names.push(item.side === 'ally' ? `${e.name} (with the party)` : e.name);
      if (item.at.hidden || item.hide) addEffect(st, scene.id, npcActor(newId), hiddenEffect((item.hide ? Math.max(10, die(20)) : die(20)) + npcStealth(e), () => `fx-${crypto.randomUUID().slice(0, 8)}`));
    }
    const text = `Encounter (${SITUATIONS.find((x) => x.id === situation)!.label.toLowerCase()}): ${names.join(', ')}.`;
    logCombat(st, scene.id, text);
    return { ok: true, state: st, message: text };
  });
}

const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
/**
 * Shove (5e, APEX 2.0): replaces one attack of the Attack action. Athletics against the target's Athletics or
 * Acrobatics (its choice: the higher); the target may be at most one size larger. On a success it is pushed 5 ft
 * straight away (off a cliff or into a pit: it falls) or knocked prone (in the air: it falls).
 */
async function shoveRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const attacker = sideOf(v.attacker), target = sideOf(v.target);
  const mode = v.mode === 'prone' ? 'prone' : 'push';
  if (!attacker || !target) return { status: 400, body: { error: 'Invalid shove.' } };
  if (!controls(user, attacker)) return { status: 403, body: { error: 'This is not your creature.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  const map = parseMap(scene.published_metadata);
  if (!map?.hex) return { status: 400, body: { error: 'Shoving works on hex battle maps.' } };
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  if (!ctx.state) return { status: 409, body: { error: 'Campaign unavailable.' } };
  const state = ctx.state;
  const figures = await battleFigures(ctx, scene.id, map);
  const a = positionOf(figures, attacker), t = positionOf(figures, target);
  if (!a || !t || t.down) return { status: 404, body: { error: 'Target or attacker not on the map.' } };
  if (feetBetween(map)(a, t) > 5) return { status: 422, body: { error: `${t.name} is not within 5 ft.` } };
  const sizeOf = (s: Side) => s.kind === 'pc' ? 2 : SIZES.indexOf((statBlock(state, enemiesOf(state, scene.id).find((e) => e.id === s.id)?.templateId ?? '')?.size ?? 'medium').toLowerCase());
  if (sizeOf(target) > sizeOf(attacker) + 1) return { status: 422, body: { error: `${t.name} is too big to shove.` } };
  const pre = useEconomy(activeEncounter(structuredClone(state), scene.id), actorOf(attacker), 'attack', { gm: user.role === 'gm', attacksAllowed: attacker.kind === 'npc' ? enemiesOf(state, scene.id).find((x) => x.id === attacker.id)?.multiattack ?? 1 : attacksPerAction(await sheetOf(ctx, attacker.tokenId)) });
  if (pre) return { status: 409, body: { error: pre } };
  const mod = (n: number) => Math.floor((n - 10) / 2);
  const athletics = async (s: Side) => s.kind === 'pc' ? pcAthletics(await gearOf(ctx, s.tokenId)) : (() => { const e = enemiesOf(state, scene.id).find((x) => x.id === s.id); return e?.abilities ? mod(e.abilities.str) : 0; })();
  const defence = async (s: Side) => s.kind === 'pc' ? Math.max(pcAthletics(await gearOf(ctx, s.tokenId)), pcAcrobatics(await gearOf(ctx, s.tokenId))) : (() => { const e = enemiesOf(state, scene.id).find((x) => x.id === s.id); return e?.abilities ? Math.max(mod(e.abilities.str), mod(e.abilities.dex)) : 0; })();
  const ab = await athletics(attacker), db = await defence(target);
  // an incapacitated creature can't resist: the shove succeeds
  const ra = die(20), rd = incapacitated(state, scene.id, actorOf(target)) ? 0 : die(20);
  const won = ra + ab >= rd + db || rd === 0;
  let text = `${a.name} shoves ${t.name} (${mode === 'prone' ? 'knock prone' : 'push 5 ft'}): Athletics d20 ${ra} ${ab >= 0 ? '+' : '−'} ${Math.abs(ab)} = ${ra + ab} vs ${rd === 0 ? 'incapacitated' : `d20 ${rd} ${db >= 0 ? '+' : '−'} ${Math.abs(db)} = ${rd + db}`} → ${won ? 'success' : 'fails'}.`;
  // where a push goes: one hex straight away from the attacker
  let dest: { x: number; y: number } | null = null, fallFt = 0;
  if (won && mode === 'push') {
    const ha = hexAt(map, a), ht = hexAt(map, t);
    const to = { q: 2 * ht.q - ha.q, r: 2 * ht.r - ha.r };
    const tile = tileLookup(map)(hexKey(to));
    const altT = altitudeOf(state, scene.id, actorOf(target));
    const occupied = figures.some((f) => !f.down && hexKeyAt(map, f) === hexKey(to) && (f.z ?? 0) - groundFt(map)(f) === altT);
    if (!tile || tile.id === 'wall' || tile.id === 'cavewall' || occupied || (distance(ha, to) !== 2)) text += ` ${t.name} can't be pushed there (blocked) – it stays put.`;
    else {
      dest = hexCentre(map, to);
      const h = heightLookup(map);
      const drop = (h(hexKey(ht)) - h(hexKey(to))) * 5 + (tile.id === 'pit' ? 20 : 0);
      if (altT === 0 && drop >= 10) fallFt = drop;
      text += ` ${t.name} is pushed 5 ft${fallFt ? ` – over the edge!` : '.'}`;
    }
  }
  const res = await mutate(user, repo, (s) => {
    let st = structuredClone(s);
    const e = st.sceneEncounters?.[scene.id];
    const err = useEconomy(e?.status === 'active' ? e : null, actorOf(attacker), 'attack', { gm: user.role === 'gm', attacksAllowed: 99 });
    if (err) return { ok: false, error: err };
    if (won && mode === 'prone' && !effectsOf(st, scene.id, actorOf(target)).some((x) => x.key === 'prone')) addEffect(st, scene.id, actorOf(target), conditionEffect('prone', { actor: actorOf(attacker), name: a.name }, () => `fx-${crypto.randomUUID().slice(0, 8)}`));
    if (dest && target.kind === 'npc') { const u = updateEnemy(st, scene.id, target.id, dest); if (u.ok) st = u.state; }
    reveal(st, scene.id, actorOf(attacker));
    pushFx(st, scene.id, [{ kind: won ? 'debuff' : 'miss', from: actorOf(attacker), to: actorOf(target), label: won ? (mode === 'prone' ? 'Prone' : 'Shoved') : 'Shove', element: 'physical' }]);
    if (e?.status === 'active') e.version++;
    logCombat(st, scene.id, text);
    return { ok: true, state: st, message: text };
  });
  if (res.status !== 200) return res;
  if (dest && target.kind === 'pc') await placePc(user, repo, scene.id, target.tokenId, dest);
  if (fallFt) { const f = await fallDamage(user, repo, scene.id, target, fallFt, 'pushed over the edge'); (res.body as { message?: string }).message = `${text} ${f}`; }
  return res;
}

/** Falls of creatures that can't stay in the air (state step inside a write; characters' damage is applied after). */
function applyFalls(state: GameState): Array<{ sceneId: string; tokenId?: string; damage: number; text: string }> {
  const out: Array<{ sceneId: string; tokenId?: string; damage: number; text: string }> = [];
  for (const sceneId of Object.keys(state.sceneAltitude ?? {})) {
    for (const f of pendingFalls(state, sceneId)) {
      const dice = fallDice(f.ft);
      const rolled = dice ? rollDice(parseDamage(dice)!) : { rolls: [], total: 0 };
      setAltitude(state, sceneId, f.actor, f.floor, undefined, f.floor); if (isHome(state, sceneId)) continue;
      if (!effectsOf(state, sceneId, f.actor).some((e) => e.key === 'prone')) addEffect(state, sceneId, f.actor, conditionEffect('prone', undefined, () => `fx-${crypto.randomUUID().slice(0, 8)}`));
      const name = f.actor.startsWith('pc-') ? state.tokens[f.actor.slice(3)]?.name ?? 'A character' : enemiesOf(state, sceneId).find((e) => `npc-${e.id}` === f.actor)?.name ?? 'A creature';
      const text = `${name} falls ${f.ft} ft (${f.why})${rolled.total ? `: ${rolled.total} bludgeoning damage (${dice})` : ''} and lands prone.`;
      if (f.actor.startsWith('npc-') && rolled.total) {
        const u = updateEnemy(state, sceneId, f.actor.slice(4), { hpDelta: -rolled.total });
        if (u.ok) Object.assign(state, u.state);
      }
      pushFx(state, sceneId, [{ kind: rolled.total ? 'hit' : 'debuff', to: f.actor, ...(rolled.total ? { amount: rolled.total } : {}), label: 'Fall', element: 'physical' }]);
      logCombat(state, sceneId, text);
      out.push({ sceneId, ...(f.actor.startsWith('pc-') ? { tokenId: f.actor.slice(3) } : {}), damage: rolled.total, text });
    }
  }
  return out;
}

/** Characters of the given players that are assigned to the scene, with server-rolled initiative. */
async function rollFor(user: AuthUser, repo: Repo, sceneId: string, userIds?: string[]): Promise<InitiativeEntry[]> {
  const [assignments, profiles, ctx] = await Promise.all([repo.sceneRuntime!.assignments(user.campaignId), repo.profiles(user.campaignId), sceneContext(repo, user.campaignId)]);
  const here = new Set(assignments.filter((a) => a.scene_id === sceneId).map((a) => a.user_id));
  const tokenIds = [...new Set(profiles.filter((p) => p.active && p.role === 'player' && here.has(p.userId) && (!userIds || userIds.includes(p.userId))).flatMap((p) => p.tokenIds))];
  const out: InitiativeEntry[] = [];
  for (const id of tokenIds) {
    const token = ctx.state?.tokens[id];
    if (!token) continue;
    const sheet = await sheetOf(ctx, id);
    out.push({ tokenId: id, name: token.name, roll: d20(), bonus: ctx.state ? effectiveStats(sheet, token, itemRulesOf(ctx.state)).initiative.value : initiativeBonus(sheet) });
  }
  return out;
}

/**
 * Stores what every player on the scene sees right now (arrival, or before light/time changes), so
 * the remembered map does not depend on having moved.
 */
export async function rememberCurrentVision(user: AuthUser, repo: Repo, sceneId: string): Promise<void> {
  if (!repo.sceneRuntime || !repo.sceneMotion) return;
  const scene = await repo.sceneRuntime.scene(user.campaignId, sceneId);
  const map = scene ? parseMap(scene.published_metadata) : null;
  if (!scene || !map?.hex) return;
  const [assignments, profiles, ctx] = await Promise.all([repo.sceneRuntime.assignments(user.campaignId), repo.profiles(user.campaignId), sceneContext(repo, user.campaignId)]);
  const clock = clockFor(ctx.state, sceneId);
  for (const a of assignments.filter((x) => x.scene_id === sceneId)) {
    const p = profiles.find((x) => x.userId === a.user_id && x.active && x.role === 'player');
    if (!p) continue;
    const tokenIds = p.tokenIds.filter((id) => ctx.state?.tokens[id]);
    const local = await repo.sceneMotion.localSnapshot(user.campaignId, sceneId, p.userId, tokenIds);
    const positions = tokenIds.map((id) => local.tokens.find((t) => t.tokenId === id) ?? (a.spawn_x !== null && a.spawn_y !== null ? { tokenId: id, x: a.spawn_x, y: a.spawn_y } : null)).filter((x): x is { tokenId: string; x: number; y: number } => !!x);
    const pcs = ctx.pcs ? await ctx.pcs(sceneId, map) : [];
    if (positions.length) await repo.sceneMotion.rememberVision(user.campaignId, sceneId, p.userId, [...(await visionFor(ctx, map, clock, ctx.state ? partyEyes(ctx.state, sceneId, pcs, positions.map((x) => pcs.find((q) => q.tokenId === x.tokenId) ?? x)) : positions, ctx.state ? carriedLights(ctx.state, sceneId, pcs) : [], sceneId))]);
  }
}

/**
 * Arrival area: characters without a stored position on the scene are placed on free hexes around the
 * spawn (≈ 4 × 4), never on walls or on top of each other. Reports when the area is full.
 */
export async function placeArrivals(user: AuthUser, repo: Repo, sceneId: string): Promise<string | undefined> {
  if (!repo.sceneRuntime || !repo.sceneMotion) return undefined;
  const scene = await repo.sceneRuntime.scene(user.campaignId, sceneId);
  const map = scene ? parseMap(scene.published_metadata) : null;
  if (!scene || !map?.hex) return undefined;
  const ctx = await sceneContext(repo, user.campaignId);
  const pcs = await ctx.pcs!(sceneId, map);
  const waiting = pcs.filter((p) => !p.stored);
  const spawn = map.nodes.find((n) => n.kind === 'spawn');
  let crowded = false;
  for (const p of waiting) {
    if (spawn && hexKeyAt(map, p) === hexKeyAt(map, spawn) && pcs.filter((q) => hexKeyAt(map, q) === hexKeyAt(map, p)).length > 1) crowded = true;
    const input = { action: 'place', sceneId, sceneRevision: scene.revision, tokenId: p.tokenId, tokenVersion: 0, assignmentRevision: 0, epoch: 0, x: p.x, y: p.y, requestId: crypto.randomUUID() };
    await repo.sceneMotion.localWrite(user, input, 0, 0, 'free', [], []);
  }
  // APEX 3.4 – the journal notes where one arrives (camps, hideouts and trials tell themselves)
  if (waiting.length && !/^(Camp|Hideout|Obelisk) · /.test(scene.name)) await mutate(user, repo, (s) => {
    const st = structuredClone(s);
    for (const p of waiting) { const t = st.tokens[p.tokenId]; if (t) remember(t, { id: `place-${sceneId.slice(0, 8)}-${st.day}`, day: st.day, kind: 'place', what: [scene.name] }); }
    return { ok: true, state: st };
  });
  return crowded ? 'The arrival area is full – some characters share the spawn hex. Place them by hand.' : undefined;
}

/** Everybody on the battle map rolls: characters, enemies and allies. `surprised` ones lose their first turn (APEX 3.3). */
export async function beginInitiative(user: AuthUser, repo: Repo, scene: Scene, how: { text?: string; surprised?: string[]; opened?: string } = {}): Promise<SceneResult> {
  const sceneId = scene.id;
  if (scene.category !== 'battle') return { status: 400, body: { error: 'Initiative runs on battle maps.' } };
  const entries = await rollFor(user, repo, sceneId);
  if (!entries.length) return { status: 409, body: { error: 'No characters are assigned to this battle map.' } };
  const encounterId = crypto.randomUUID();
  const enemyRolls = new Map<string, number>();
  let began = false;
  const done = await mutate(user, repo, (s) => {
    const fresh = s.sceneEncounters?.[sceneId]?.status !== 'active';
    if (!fresh && how.text) return { ok: true, state: s }; // somebody else started it a moment ago
    began = fresh;
    const r = joinInitiative(s, sceneId, encounterId, entries);
    if (!r.ok) return r;
    // Living enemies on the map roll as well.
    const st = r.state === s ? structuredClone(s) : r.state;
    // APEX 2.9: a new fight starts with fresh nerves; APEX 3.3: and nobody listens for steps any more
    if (fresh) { for (const enemy of enemiesOf(st, sceneId)) { delete enemy.morale; delete enemy.calm; delete enemy.spent; } if (st.sceneAlert?.[sceneId]) st.sceneAlert = { ...st.sceneAlert, [sceneId]: st.sceneAlert[sceneId].off ? { off: true } : {} }; }
    const e = st.sceneEncounters?.[sceneId];
    if (e?.status === 'active') {
      for (const enemy of enemiesOf(st, sceneId).filter((x) => !x.defeated && !e.participants.some((p) => p.id === `npc-${x.id}`))) {
        if (!enemyRolls.has(enemy.id)) enemyRolls.set(enemy.id, d20());
        const activeId = e.participants[e.turnIndex]?.id;
        e.participants = orderParticipants([...e.participants, { id: `npc-${enemy.id}`, name: enemy.name, initiative: enemyRolls.get(enemy.id)! + enemy.init, bonus: enemy.init, visible: true }]);
        e.turnIndex = Math.max(0, e.participants.findIndex((p) => p.id === activeId));
      }
      if (fresh) {
        // a fight that starts now starts with the highest roll, not with the first character
        e.turnIndex = 0;
        if (how.opened) e.opened = how.opened;
        const names: string[] = [];
        for (const id of how.surprised ?? []) { const p = e.participants.find((x) => x.id === id); if (!p) continue; names.push(p.name); addEffect(st, sceneId, id, { id: `fx-${crypto.randomUUID().slice(0, 8)}`, name: 'Surprised', key: 'surprised', mods: { incapacitated: true, speedZero: true }, note: 'Cannot move, act or react until its first turn is over.' }); }
        if (how.text) logCombat(st, sceneId, `⚔ ${how.text}${names.length ? ` Surprised: ${names.join(', ')}.` : ''}`);
      }
    }
    return { ok: true, state: st, message: how.text ?? r.message ?? 'Initiative rolled.' };
  });
  // APEX 3.6 – “Rested”: temporary hit points at the start of a fight
  if (began && done.status === 200) {
    const ctx = await sceneContext(repo, user.campaignId);
    for (const { tokenId } of entries) {
      const n = powersOf(ctx.state?.tokens[tokenId]).startTemp ?? 0; if (!n) continue;
      const row = await repo.loadSheet(user.campaignId, tokenId), sheet = row ? parseStoredSheet(row.data) : null; if (!sheet?.hitPoints || sheet.wildShape || sheet.hitPoints.temp >= n) continue;
      const t = setTempHp(sheet, 'grant', n); if (t.ok) await repo.saveSheet(user.campaignId, tokenId, t.sheet, row?.version ?? 0, user.id);
    }
  }
  return done;
}
/** APEX 3.3 – a fight breaks out by itself. Returns the text for the one who caused it. */
export async function startFight(user: AuthUser, repo: Repo, scene: Scene, how: { text: string; surprised?: string[]; opened?: string }): Promise<string> {
  const r = await beginInitiative(user, repo, scene, how);
  return r.status === 200 && (r.body as { message?: string }).message ? `⚔ ${how.text}` : '';
}

/** Called after a successful transfer to a battle map. Returns a short status line. */
export async function initiativeForArrivals(user: AuthUser, repo: Repo, sceneId: string, userIds: string[]): Promise<string | undefined> {
  if (!userIds.length) return undefined;
  const now = (await repo.loadState(user.campaignId))?.state;
  if (now && !activeEncounter(now, sceneId)) {
    // APEX 3.3: nobody fights yet – free movement until an enemy notices the party (or the GM starts initiative)
    const scene = await repo.sceneRuntime!.scene(user.campaignId, sceneId), map = scene && parseMap(scene.published_metadata);
    if (!scene || !map?.hex || !tense(now, sceneId)) return undefined;
    const ctx = await sceneContext(repo, user.campaignId, now), here = await ctx.pcs!(sceneId, map);
    for (const p of here) { const text = await afterMove(user, repo, scene, map, { kind: 'pc', id: p.tokenId }, [hexAt(map, p)]); if (text) return text; }
    return undefined;
  }
  const entries = await rollFor(user, repo, sceneId, userIds);
  if (!entries.length) return undefined;
  const encounterId = crypto.randomUUID();
  const r = await mutate(user, repo, (s) => joinInitiative(s, sceneId, encounterId, entries));
  return r.status === 200 ? ((r.body as { message?: string }).message ?? undefined) : undefined;
}

export async function sceneTurnRequest(user: AuthUser, method: string, body: unknown, repo: Repo): Promise<SceneResult> {
  if (method !== 'POST') return { status: 405, body: { error: 'Method not allowed.' } };
  if (!repo.sceneRuntime) return { status: 503, body: { error: 'Scenes are unavailable.' } };
  const v = body as Record<string, unknown> | null;
  if (!v || !uuid(v.sceneId) || typeof v.action !== 'string') return { status: 400, body: { error: 'Invalid scene action.' } };
  const scene = await repo.sceneRuntime.scene(user.campaignId, v.sceneId);
  if (!scene || scene.is_legacy_arena || scene.is_draft || scene.archived) return { status: 404, body: { error: 'Published scene not found.' } };
  const sceneId = scene.id;

  if (v.action === 'endTurn') {
    if (typeof v.encounterId !== 'string' || v.encounterId.length > 64 || !Number.isSafeInteger(v.turnSerial)) return { status: 400, body: { error: 'Invalid turn.' } };
    if (user.role !== 'gm') {
      const a = await repo.sceneRuntime.assignment(user.campaignId, user.id);
      if (a?.scene_id !== sceneId) return { status: 409, body: { error: 'You are not in this scene.' } };
    }
    const controls = (tokenId: string) => user.role === 'gm' || user.tokenIds.includes(tokenId);
    // the GM's "Next turn" ends the whole turn (block); ending one figure's turn ends only its part
    const only = typeof v.actor === 'string' ? v.actor : undefined;
    let newRound = false; const e0 = activeEncounter((await repo.loadState(user.campaignId))?.state ?? ({} as GameState), sceneId), ended = e0 ? activeActors(e0) : [];
    if (e0 && (e0.turnSerial ?? 0) === v.turnSerial && (user.role === 'gm' || ended.some((a) => user.tokenIds.some((t) => pcActor(t) === a)))) { const now = { ...(await sceneContext(repo, user.campaignId)), sceneId }; if (now.state?.scenePendingHits?.[sceneId]?.length) await settleOpen(user, repo, now, sceneId); }
    // APEX 3.8 – a dying hero whose turn ends without the death save rolls it now
    { const st0 = (await repo.loadState(user.campaignId))?.state; if (st0?.sceneDying?.[sceneId] && (activeEncounter(st0, sceneId)?.turnSerial ?? 0) === v.turnSerial) for (const id of mustRoll(st0, sceneId)) if (controls(id) && (!only || only === pcActor(id))) await deathSave(user, repo, scene, id); }
    const res = await mutate(user, repo, (s) => {
      const r = endTurn(s, sceneId, v.encounterId as string, v.turnSerial as number, controls, user.role === 'gm' && !only && v.force !== false, only);
      if (r.ok && (activeEncounter(r.state, sceneId)?.turnSerial ?? 0) !== (activeEncounter(s, sceneId)?.turnSerial ?? 0)) turnStartNpcs(r.state, sceneId);
      newRound = r.ok && (activeEncounter(r.state, sceneId)?.round ?? 0) > (activeEncounter(s, sceneId)?.round ?? 0) && !!Object.keys(s.sceneThings?.[sceneId]?.fire ?? {}).length;
      return r;
    });
    if (res.status === 200) await turnStartSheets(user, repo, sceneId, v.turnSerial as number);
    // APEX 4.2 – the turn ended inside a friend's aura
    if (res.status === 200 && ended.length) { const e1 = activeEncounter((await repo.loadState(user.campaignId))?.state ?? ({} as GameState), sceneId), still = e1 && (e1.turnSerial ?? 0) === v.turnSerial ? activeActors(e1) : []; await auraTicks(user, repo, scene, ended.filter((a) => !still.includes(a))); }
    // APEX 3.8 – nobody waits for the turn of the stable and the dead
    if (res.status === 200) { const now = (await repo.loadState(user.campaignId))?.state, e2 = now && activeEncounter(now, sceneId); if (now && e2 && (e2.turnSerial ?? 0) !== v.turnSerial && idleTurn(now, sceneId)) { const gm = { ...user, role: 'gm' as const }; await sceneTurnRequest(gm, 'POST', { sceneId, action: 'endTurn', encounterId: e2.id, turnSerial: e2.turnSerial ?? 0 }, repo); } }
    // APEX 3.6 – a new round: fire spreads and burns
    if (res.status === 200 && newRound) await burnOn(user, repo, scene);
    return res;
  }
  if (v.action === 'torch' && typeof v.enemyId === 'string') {
    // APEX 2.6 – the GM lights or puts out an NPC's light
    if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM controls NPC lights.' } };
    if (typeof v.on !== 'boolean') return { status: 400, body: { error: 'Invalid light.' } };
    await rememberCurrentVision(user, repo, sceneId).catch(() => undefined);
    return mutate(user, repo, (s) => setEnemyLight(s, sceneId, v.enemyId as string, v.on as boolean));
  }
  if (v.action === 'npcSex') {
    // APEX 2.8 – the GM shows one creature as a man or a woman
    if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM changes NPC figures.' } };
    if (typeof v.enemyId !== 'string' || !(v.sex === null || v.sex === 'male' || v.sex === 'female')) return { status: 400, body: { error: 'Invalid figure.' } };
    return mutate(user, repo, (s) => setEnemySex(s, sceneId, v.enemyId as string, v.sex as 'male' | 'female' | null));
  }
  if (v.action === 'ping') {
    // APEX 4.1 – pointing at a hex; everybody in the scene sees it. Costs nothing.
    const map = parseMap(scene.published_metadata), at = typeof v.hex === 'string' && /^-?\d{1,3},-?\d{1,3}$/.test(v.hex) ? parseKey(v.hex) : null;
    if (!map?.hex || !at || distance(at, { q: 0, r: 0 }) > map.hex.radius) return { status: 400, body: { error: 'Invalid spot.' } };
    if (user.role !== 'gm' && !(await playerInScene(user, repo, sceneId))) return { status: 409, body: { error: 'You are not in this scene.' } };
    return mutate(user, repo, (s) => { const who = user.role === 'gm' ? null : s.tokens[user.tokenIds[0]]; const st = { ...s }; pushFx(st, sceneId, [{ kind: 'ping', point: hexCentre(map, at), label: who?.name ?? 'Game Master', color: who?.accent ?? who?.color ?? '#ffe39a', element: 'none' as never }]); return { ok: true, state: st }; });
  }
  if (v.action === 'pet') {
    // APEX 4.7 – a hand for the animals that live here. Costs nothing, brings nothing but a friend for a moment.
    const map = parseMap(scene.published_metadata), n = map?.hex ? map.nodes.find((x) => x.id === v.node && x.kind === 'fauna' && x.visible) : undefined, f = faunaOf(n?.species);
    if (!map?.hex || !n || !f || f.behaviour === 'fly' || typeof v.tokenId !== 'string' || !user.tokenIds.includes(v.tokenId)) return { status: 400, body: { error: 'There is no animal to pet.' } };
    if (!(await playerInScene(user, repo, sceneId))) return { status: 409, body: { error: 'You are not in this scene.' } };
    const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId }; if (ctx.state && activeEncounter(ctx.state, sceneId)) return { status: 409, body: { error: 'Not in the middle of a fight – it is far too scared.' } };
    const me = (await battleFigures(ctx, sceneId, map)).find((x) => x.kind === 'pc' && x.id === v.tokenId); if (!me || distance(hexAt(map, me), hexAt(map, n)) > 4) return { status: 422, body: { error: 'Go closer first.' } };
    // APEX 4.10 – who has the knack for it is trusted at once (passive Animal Handling); the others have to win it over
    const bonus = pcAnimalHandling(await gearOf(ctx, v.tokenId)), dc = shyOf(n.species), d = (crypto.getRandomValues(new Uint32Array(1))[0] % 20) + 1, won = 10 + bonus >= dc || d + bonus >= dc;
    if (!won) return mutate(user, repo, (s) => { const st = { ...s }; pushFx(st, sceneId, [{ kind: 'act', from: pcActor(v.tokenId as string), to: pcActor(v.tokenId as string), label: 'too shy', element: 'physical' }]); return { ok: true, state: st, message: `It shies away from ${me.name} (Animal Handling ${d + bonus} against ${dc}).` }; });
    return mutate(user, repo, (s) => { const st = { ...s }; pushFx(st, sceneId, [{ kind: 'pet', to: pcActor(v.tokenId as string), point: { x: n.x, y: n.y }, label: n.species, element: 'radiant' }]); return { ok: true, state: st, message: `${me.name} makes a friend: ${f.label.toLowerCase()}.` }; });
  }
  if (v.action === 'hold') {
    // APEX 4.2 – a spell held ready in the hand: everybody who sees the caster sees it. Costs nothing, promises nothing.
    if (typeof v.tokenId !== 'string' || (v.spellId !== null && typeof v.spellId !== 'string')) return { status: 400, body: { error: 'Invalid spell.' } };
    if (user.role !== 'gm' && !user.tokenIds.includes(v.tokenId)) return { status: 403, body: { error: 'This is not your character.' } };
    if (!(await playerInScene(user, repo, sceneId))) return { status: 409, body: { error: 'You are not in this scene.' } };
    const row = v.spellId ? await repo.loadSheet(user.campaignId, v.tokenId) : null, sheet = row ? parseStoredSheet(row.data) : null, spell = sheet?.spells.find((x) => x.id === v.spellId), actor = pcActor(v.tokenId);
    if (v.spellId && !spell && !/^(item|power)-/.test(v.spellId)) return { status: 404, body: { error: 'This spell is not on the sheet.' } };
    const power = typeof v.spellId === 'string' && v.spellId.startsWith('power-') ? POWERS.find((x) => x.id === (v.spellId as string).slice(6)) : undefined, name = spell?.name ?? (power ? power.like ?? power.name : v.spellId ? 'Magic' : '');
    return mutate(user, repo, (s) => { const st = { ...s }; pushFx(st, sceneId, [{ kind: 'hold', from: actor, label: name, element: elementOf(name, true), ...(name ? { spell: { name, level: spell?.level, cls: casterClass(sheet) } } : {}) }]); return { ok: true, state: st }; });
  }
  if (v.action === 'torch') {
    // Players switch their own light on or off (no item check – the GM rules it by hand).
    if (typeof v.tokenId !== 'string' || typeof v.on !== 'boolean') return { status: 400, body: { error: 'Invalid light.' } };
    if (user.role !== 'gm' && !user.tokenIds.includes(v.tokenId)) return { status: 403, body: { error: 'This is not your character.' } };
    if (user.role !== 'gm' && (await repo.sceneRuntime.assignment(user.campaignId, user.id))?.scene_id !== sceneId) return { status: 409, body: { error: 'You are not in this scene.' } };
    await rememberCurrentVision(user, repo, sceneId).catch(() => undefined);
    return mutate(user, repo, (s) => setCarriedLight(s, sceneId, v.tokenId as string, v.on as boolean));
  }
  if (v.action === 'attack') return attackRequest(user, repo, scene, v);
  if (v.action === 'shove') return shoveRequest(user, repo, scene, v);
  if (v.action === 'strike') {
    const attacker = sideOf(v.attacker), target = sideOf(v.target);
    if (!attacker || !target || (v.attackIndex !== undefined && !Number.isSafeInteger(v.attackIndex))) return { status: 400, body: { error: 'Invalid attack.' } };
    return strikeRequest(user, repo, scene, attacker, target, v.attackIndex as number | undefined, v.bonus === true, v.adv, Number.isSafeInteger(v.smite) ? (v.smite as number) : undefined, false, v.sneak === false ? false : undefined, typeof v.ammo === 'string' ? v.ammo : undefined);
  }
  if (v.action === 'standard') return standardRequest(user, repo, scene, v);
  if (v.action === 'cast') return castRequest(user, repo, scene, v);
  if (v.action === 'reaction') return reactionRequest(user, repo, scene, v);
  if (v.action === 'feature') return featureRequest(user, repo, scene, v);
  if (v.action === 'deathSave' && typeof v.tokenId === 'string') return deathSave(user, repo, scene, v.tokenId);
  if (v.action === 'stabilise' || v.action === 'raise') return helpFallen(user, repo, scene, v);
  if (v.action === 'hide') return hideRequest(user, repo, scene, v);
  if (v.action === 'useItem') return useItemRequest(user, repo, scene, v);
  if (v.action === 'jump') return jumpRequest(user, repo, scene, v);
  if (v.action === 'thing' || v.action === 'thingsReset') { const st = (await repo.loadState(user.campaignId))?.state; if (st) await burnMeanwhile(user, repo, scene, st); return thingRequest(user, repo, (await repo.sceneRuntime.scene(user.campaignId, sceneId)) ?? scene, v); }
  if (v.action === 'extendAsk' || v.action === 'extendDecide') return extendRequest(user, repo, scene as never, v);
  if (v.action === 'undo' || v.action === 'undoMove' || v.action === 'undoDecide') {
    const was = (await repo.loadState(user.campaignId))?.state, before = was && structuredClone(was), done = await undoRequest(user, repo, scene, v), now = (await repo.loadState(user.campaignId))?.state;
    if (before && now && done.status === 200 && (before.sceneThings?.[scene.id] || now.sceneThings?.[scene.id])) await syncThings(repo, user.campaignId, scene, before, now);
    return done;
  }
  if (v.action === 'goodie') return goodieRequest(user, repo, scene, v);
  if (v.action === 'pickup') return pickupRequest(user, repo, scene, v);
  if (v.action === 'dropItem' || v.action === 'giveItem') return handOverRequest(user, repo, scene, v);
  if (v.action === 'partySneak') {
    // GM: the whole party sneaks (everyone rolls Stealth) or stops sneaking
    if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM starts a party sneak.' } };
    const map = parseMap(scene.published_metadata);
    const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId };
    if (!map?.hex || !ctx.state) return { status: 400, body: { error: 'Needs a battle map.' } };
    const pcs = (await battleFigures(ctx, sceneId, map)).filter((f) => f.kind === 'pc' && !f.down);
    const rolls: Array<{ actor: string; name: string; total: number }> = [];
    if (v.on === true) for (const f of pcs) { const b = pcStealth(await gearOf(ctx, f.id)); const d = powersOf(ctx.state?.tokens[f.id]).quiet ? Math.max(die(20), die(20)) : die(20); rolls.push({ actor: pcActor(f.id), name: f.name, total: d + b }); }
    return mutate(user, repo, (s) => {
      const st = structuredClone(s);
      for (const f of pcs) reveal(st, sceneId, pcActor(f.id));
      for (const r of rolls) addEffect(st, sceneId, r.actor, hiddenEffect(r.total, () => `fx-${crypto.randomUUID().slice(0, 8)}`));
      const text = v.on === true ? `The party sneaks: ${rolls.map((r) => `${r.name} Stealth ${r.total}`).join(', ')}.` : 'The party stops sneaking.';
      logCombat(st, sceneId, text);
      return { ok: true, state: st, message: text };
    });
  }
  if (v.action === 'ready') {
    return prepareReady(user, repo, scene, v);
  }
  if (v.action === 'release') {
    // the trigger happened: the readied action uses the reaction
    const who = sideOf(v.actor), target = v.target ? sideOf(v.target) : null;
    if (!who || (v.target && !target)) return { status: 400, body: { error: 'Invalid release.' } };
    return releaseReady(user, repo, scene, who, target, v);
  }
  if (v.action === 'condition') {
    // GM: add/remove a condition; players may only stand up from prone (it costs movement – the GM rules it)
    const who = sideOf(v.target);
    const cond = CONDITIONS.find((c) => c === v.condition);
    if (!who || (!cond && typeof v.effectId !== 'string')) return { status: 400, body: { error: 'Invalid condition.' } };
    const actor = actorOf(who);
    const stand = v.add === false && cond === 'prone';
    if (user.role !== 'gm' && !(stand && controls(user, who))) return { status: 403, body: { error: 'Only the GM sets conditions.' } };
    let lostMax = 0;
    const res = await mutate(user, repo, (s) => {
      const st = structuredClone(s);
      const name = nameOf(st, sceneId, who);
      lostMax = 0;
      if (v.add === true && cond) { addEffect(st, sceneId, actor, conditionEffect(cond, undefined, () => `fx-${crypto.randomUUID().slice(0, 8)}`)); logCombat(st, sceneId, `${name} is ${cond}.`); return { ok: true, state: st, message: `${name}: ${cond}.` }; }
      const list = effectsOf(st, sceneId, actor).filter((e) => (typeof v.effectId === 'string' ? e.id === v.effectId : e.key === cond));
      if (!list.length) return { ok: false, error: 'Not on this creature.' };
      // APEX 4.0 – getting up: half the speed for heroes, the bonus action for everybody the GM leads (in their own turn)
      const enc = stand && activeEncounter(st, sceneId) ? st.sceneEncounters![sceneId] : null;
      if (enc && isActiveActor(enc, actor)) {
        if (incapacitated(st, sceneId, actor)) return { ok: false, error: `${name} cannot get up now.` };
        if (who.kind === 'npc') { const no = useEconomy(enc, actor, 'bonus', { gm: false }); if (no) return { ok: false, error: `${name} needs its bonus action to stand up.` }; } else spend(enc, actor, { stood: true });
        enc.version++;
      } else if (enc && user.role !== 'gm') return { ok: false, error: 'You get up on your own turn.' };
      if (stand) { pushFx(st, sceneId, [{ kind: 'act', from: actor, to: actor, label: 'stands up', element: 'physical' }]); for (const e of list) removeEffect(st, sceneId, actor, e.id); logCombat(st, sceneId, `${name} stands up.`); return { ok: true, state: st, message: `${name} stands up.` }; }
      for (const e of list) removeEffect(st, sceneId, actor, e.id);
      // Aid ends: the raised hit point maximum goes back down
      lostMax = list.reduce((n, e) => n + (e.mods.maxHp ?? 0), 0);
      if (lostMax && who.kind === 'npc') { const en = enemiesOf(st, sceneId).find((x) => x.id === who.id); if (en) { en.maxHp = Math.max(1, en.maxHp - lostMax); en.hp = Math.min(en.hp, en.maxHp); } }
      logCombat(st, sceneId, `${name}: ${list.map((e) => e.name).join(', ')} ends.`);
      return { ok: true, state: st, message: `${list.map((e) => e.name).join(', ')} removed.` };
    });
    if (res.status === 200 && lostMax && who.kind === 'pc') await lowerMaxHp(user, repo, who.tokenId, lostMax);
    return res;
  }
  if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM can do that.' } };
  if (v.action === 'encounter') return encounterRequest(user, repo, scene, v);
  if (v.action === 'enemyAdd' || v.action === 'enemyMove') {
    const map = parseMap(scene.published_metadata);
    if (!map?.hex || typeof v.x !== 'number' || typeof v.y !== 'number') return { status: 400, body: { error: 'Choose a hex on a published hex map.' } };
    const h = hexAt(map, { x: v.x, y: v.y });
    const ctx = await sceneContext(repo, user.campaignId);
    // APEX 1.9: a flyer may hover over water, trees or a creature – figures only share a hex at different altitudes
    const floors = storeysOf(map), wantFloor = Number.isInteger(v.storey) ? Math.max(0, Math.min(floors, v.storey as number)) : 0;
    const moverAlt = v.action === 'enemyAdd' ? floorUnder(map, hexKey(h), wantFloor) * STOREY_FT : v.action === 'enemyMove' && typeof v.id === 'string' && ctx.state ? (typeof v.alt === 'number' ? Math.max(0, Math.round(v.alt / 5) * 5) : altitudeOf(ctx.state, sceneId, npcActor(v.id))) : 0;
    if (!passable(floors ? cutAt(map, Math.floor(moverAlt / STOREY_FT)) : map, h) && !(moverAlt > 0 && tileLookup(map)(hexKey(h))?.id !== 'wall')) return { status: 422, body: { error: 'That hex cannot hold a figure.' } };
    const at = hexCentre(map, h);
    const pcs = await ctx.pcs!(sceneId, map);
    const key = hexKeyAt(map, at);
    const altOf = (actor: string) => (ctx.state ? altitudeOf(ctx.state, sceneId, actor) : 0);
    if (pcs.some((p) => hexKeyAt(map, p) === key && altOf(pcActor(p.tokenId)) === moverAlt) || (ctx.state ? enemiesOf(ctx.state, sceneId) : []).some((e) => !e.defeated && e.id !== v.id && hexKeyAt(map, e) === key && altOf(npcActor(e.id)) === moverAlt)) return { status: 409, body: { error: 'Another figure is at that spot.' } };
    if (v.action === 'enemyAdd') {
      if (typeof v.templateId !== 'string' || !statBlock(ctx.state ?? {}, v.templateId)) return { status: 400, body: { error: 'Unknown enemy.' } };
      const id = `en-${crypto.randomUUID().slice(0, 8)}`, roll = d20(), seed = seed32();
      return mutate(user, repo, (s) => { const r = addEnemy(s, sceneId, id, v.templateId as string, at, typeof v.name === 'string' ? v.name : undefined, roll, v.side === 'ally' ? 'ally' : 'enemy', sceneTone(map.palette)); if (r.ok) { dress(r.state, sceneId, id, seed); if (moverAlt) setAltitude(r.state, sceneId, npcActor(id), moverAlt, undefined, moverAlt); } return r; });
    }
    if (typeof v.id !== 'string') return { status: 400, body: { error: 'Invalid enemy.' } };
    return moveNpc(user, repo, scene, map, v.id, at, [], typeof v.alt === 'number' ? v.alt : undefined, v.careful === true, v.storey);
  }
  if (v.action === 'ai' || v.action === 'npcAi' || v.action === 'aiStep') return aiRequest(user, repo, scene, v);
  if (v.action === 'enemyRemove' || v.action === 'enemyHp') {
    if (typeof v.id !== 'string' || (v.action === 'enemyHp' && (!Number.isSafeInteger(v.delta) || Math.abs(v.delta as number) > 1000))) return { status: 400, body: { error: 'Invalid enemy change.' } };
    return mutate(user, repo, (s) => {
      const r = updateEnemy(s, sceneId, v.id as string, v.action === 'enemyRemove' ? { remove: true } : { hpDelta: v.delta as number });
      if (r.ok && v.action === 'enemyHp') { const e = enemiesOf(r.state, sceneId).find((x) => x.id === v.id); if (e) logCombat(r.state, sceneId, `GM: ${e.name} ${(v.delta as number) < 0 ? `takes ${-(v.delta as number)} damage` : `heals ${v.delta}`} (${e.hp}/${e.maxHp}${e.defeated ? ', defeated' : ''}).`); }
      return r;
    });
  }
  if (v.action === 'enemyAttack') return enemyAttackRequest(user, repo, scene, v);
  if (v.action === 'mercy') return mercyRequest(user, repo, scene, v);
  if (v.action === 'npcCast') return npcCast(user, repo, scene, v);
  if (v.action === 'npcFeature') return npcFeature(user, repo, scene, v);
  if (v.action === 'npcArea') return npcAreaRequest(user, repo, scene, v);
  if (v.action === 'npcRally') {
    // APEX 2.9 – a leader steadies the wavering troops it can see (bonus action)
    if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM steers NPCs.' } };
    if (typeof v.id !== 'string') return { status: 400, body: { error: 'Invalid creature.' } };
    const map = parseMap(scene.published_metadata);
    if (!map?.hex) return { status: 400, body: { error: 'Needs a battle map.' } };
    const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId };
    const npc = ctx.state ? enemiesOf(ctx.state, sceneId).find((e) => e.id === v.id && !e.defeated) : undefined;
    if (!npc || !ctx.state) return { status: 404, body: { error: 'Creature not found.' } };
    const lead = personalityFor(ctx.state, npc);
    if (!isLeader(lead)) return { status: 409, body: { error: `${npc.name} is no leader (Inspire 6+ in the library).` } };
    const troops = rallyTargets(ctx.state, sceneId, map, npc, false).map((e) => e.id);
    const actor = npcActor(npc.id);
    return mutate(user, repo, (s) => {
      const st = structuredClone(s);
      const e = st.sceneEncounters?.[sceneId];
      const err = useEconomy(e?.status === 'active' ? e : null, actor, 'bonus', { gm: true });
      if (err) return { ok: false, error: err };
      const names: string[] = [];
      for (const t of enemiesOf(st, sceneId).filter((x) => troops.includes(x.id))) { if (t.morale) t.morale = rally(personalityFor(st, t), t.morale, lead); names.push(t.name); }
      if (e) e.version++;
      const text = names.length ? `${npc.name} rallies the troops – ${names.join(', ')} ${names.length === 1 ? 'steadies itself' : 'steady themselves'}.` : `${npc.name} shouts orders.`;
      logCombat(st, sceneId, text);
      return { ok: true, state: st, message: text };
    });
  }
  if (v.action === 'npcBuff') {
    // elite support ability: allies within the radius get the buff until the creature's next turn
    if (typeof v.id !== 'string' || !Number.isSafeInteger(v.buff)) return { status: 400, body: { error: 'Invalid ability.' } };
    const map = parseMap(scene.published_metadata);
    if (!map?.hex) return { status: 400, body: { error: 'Needs a battle map.' } };
    const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId };
    const npc = ctx.state ? enemiesOf(ctx.state, sceneId).find((e) => e.id === v.id && !e.defeated) : undefined;
    const buff = npc?.buffs?.[v.buff as number];
    if (!npc || !buff) return { status: 404, body: { error: 'Unknown ability.' } };
    if (buff.uses && (npc.areaUsed?.[buff.name] ?? 0) >= buff.uses) return { status: 409, body: { error: `${buff.name} is used up for this encounter.` } };
    const figures = await battleFigures(ctx, sceneId, map);
    const me = positionOf(figures, { kind: 'npc', id: npc.id })!;
    const allies = figures.filter((f) => !f.down && f.side === me.side && (buff.self || f !== me) && feetBetween(map)(f, me) <= buff.radiusFt);
    const actor = npcActor(npc.id);
    return mutate(user, repo, (s) => {
      const st = structuredClone(s);
      const e = st.sceneEncounters?.[sceneId];
      const err = useEconomy(e?.status === 'active' ? e : null, actor, buff.cost, { gm: true });
      if (err) return { ok: false, error: err };
      for (const f of allies) addEffect(st, sceneId, f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id), { id: `fx-${crypto.randomUUID().slice(0, 8)}`, name: buff.name, key: `buff-${npc.id}`, mods: { ...(buff.toHit ? { toHit: buff.toHit } : {}), ...(buff.ac ? { ac: buff.ac } : {}), ...(buff.advantage ? { attack: 'adv' as const } : {}) }, untilStartOf: actor, source: { actor, name: npc.name } });
      const me2 = enemiesOf(st, sceneId).find((x) => x.id === npc.id);
      if (me2) me2.areaUsed = { ...(me2.areaUsed ?? {}), [buff.name]: (me2.areaUsed?.[buff.name] ?? 0) + 1 };
      if (e) e.version++;
      const text = `${npc.name}: ${buff.name} – ${allies.length ? allies.map((f) => f.name).join(', ') : 'no ally in range'}${buff.toHit ? ` +${buff.toHit} to hit` : ''}${buff.ac ? ` +${buff.ac} AC` : ''}${buff.advantage ? ' advantage on attacks' : ''} until its next turn.`;
      logCombat(st, sceneId, text);
      return { ok: true, state: st, message: text };
    });
  }
  if (v.action === 'startInitiative') return beginInitiative(user, repo, scene);
  if (v.action === 'alert') return alertRequest(user, repo, sceneId, v, TEMPERS);
  if (v.action === 'endInitiative') return mutate(user, repo, (s) => endInitiative(s, sceneId));
  if (v.action === 'clock') {
    if (!Number.isSafeInteger(v.expectedVersion)) return { status: 400, body: { error: 'Invalid version.' } };
    const phase = v.phase === 'day' || v.phase === 'night' ? v.phase : undefined;
    const lighting = v.lighting === 'bright' || v.lighting === 'dim' || v.lighting === 'dark' ? v.lighting : undefined;
    const weather = WEATHERS.find((w) => w === v.weather);
    const weatherFx = Array.isArray(v.weatherFx) && v.weatherFx.every((x) => (WEATHER_FX as readonly string[]).includes(x as string)) ? [...new Set(v.weatherFx as WeatherFx[])] : undefined;
    const followTime = typeof v.followTime === 'boolean' ? v.followTime : undefined;
    if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM changes time and weather.' } };
    if (!phase && !lighting && !weather && !weatherFx && followTime === undefined && v.nextDay !== true) return { status: 400, body: { error: 'Nothing to change.' } };
    await rememberCurrentVision(user, repo, sceneId).catch(() => undefined);
    return mutate(user, repo, (s) => setClock(s, sceneId, v.expectedVersion as number, { phase, lighting, nextDay: v.nextDay === true, weather, weatherFx, followTime }));
  }
  if (v.action === 'time') {
    // APEX 2.5 – campaign time (dial, real time, skip to dawn), season and snow – GM only
    if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM changes the time.' } };
    const c = parseWorldTimeChange(v);
    if (typeof c === 'string') return { status: 400, body: { error: c } };
    await rememberCurrentVision(user, repo, sceneId).catch(() => undefined);
    return mutate(user, repo, (s) => {
      const st = structuredClone(s);
      st.worldTime = changeWorldTime(s.worldTime, c);
      const m = st.worldTime.minute;
      const text = c.skipTo !== undefined ? `Time skips to day ${dayOf(m)}, ${clockText(m)}.` : c.season ? `Season: ${c.season}.` : c.snow !== undefined ? `Snow: ${Math.round(c.snow * 100)} %.` : c.run !== undefined ? (c.run ? `Time runs (×${st.worldTime.rate ?? 1}).` : `Time stops at ${clockText(m)}.`) : `Time: day ${dayOf(m)}, ${clockText(m)}.`;
      return { ok: true, state: st, message: text };
    });
  }
  return { status: 400, body: { error: 'Invalid scene action.' } };
}

export const die = (sides: number) => (crypto.getRandomValues(new Uint32Array(1))[0] % Math.max(1, sides)) + 1;
export { feetBetween, groundFt, inReach };

// ---------------------------------------------------------------- combat actions (APEX 1.1)

export type Ctx = SceneViewContext & { sceneId?: string };
export type Side = { kind: 'pc'; tokenId: string } | { kind: 'npc'; id: string };
export const actorOf = (s: Side) => (s.kind === 'pc' ? pcActor(s.tokenId) : npcActor(s.id));
export const sideOf = (x: unknown): Side | null => {
  const o = x as { kind?: unknown; tokenId?: unknown; id?: unknown } | null;
  if (o?.kind === 'pc' && typeof o.tokenId === 'string' && o.tokenId.length <= 64) return { kind: 'pc', tokenId: o.tokenId };
  if (o?.kind === 'npc' && typeof o.id === 'string' && o.id.length <= 64) return { kind: 'npc', id: o.id };
  return null;
};

/** Everybody on the battle map as rule figures (positions, side, melee reach). */
export async function battleFigures(ctx: Ctx, sceneId: string, map: SceneMap): Promise<Figure[]> {
  const state = ctx.state!;
  const pcs = await ctx.pcs!(sceneId, map);
  const ground = groundFt(map);
  const out: Figure[] = pcs.map((p) => ({ kind: 'pc', id: p.tokenId, name: state.tokens[p.tokenId]?.name ?? 'Character', side: 'party', x: p.x, y: p.y, z: ground(p) + altitudeOf(state, sceneId, pcActor(p.tokenId)), reachFt: state.tokens[p.tokenId] ? reachOf(state.tokens[p.tokenId]) : 5 }));
  for (const e of enemiesOf(state, sceneId)) out.push({ kind: 'npc', id: e.id, name: e.name, side: e.side === 'ally' ? 'party' : 'enemy', x: e.x, y: e.y, z: ground(e) + altitudeOf(state, sceneId, npcActor(e.id)), reachFt: npcReach(e), down: e.defeated });
  return out;
}
/**
 * Altitude for a move (APEX 1.9): the requested altitude above the destination's ground (or the current one), the
 * movement mode (flying while in the air or taking off, climbing with a climb speed) and the vertical feet it costs.
 */
export function planAltitude(map: SceneMap, from: { x: number; y: number }, to: { x: number; y: number }, current: number, wanted: number | undefined, speeds: { fly: number; climb: number }): { from: number; to: number; verticalFt: number; mode: MoveMode; verb: string } | string {
  const asked = Math.max(0, Math.min(MAX_ALTITUDE_FT, Math.round((typeof wanted === 'number' && Number.isFinite(wanted) ? wanted : speeds.fly ? current : 0) / 5) * 5));
  // APEX 3.3 – without wings up a tree, a wall or a roof, at most to its top; every foot costs one more (none with a climbing speed)
  if (!speeds.fly && (asked > 0 || current > 0)) {
    const goal = hexKeyAt(map, to), top = climbFt(tileLookup(map)(goal)?.id), target = Math.min(asked, top), here = goal === hexKeyAt(map, from), feet = here ? Math.abs(target - current) : target + current;
    if (asked > 0 && !top) return 'cannot fly (no flying speed), and there is nothing to climb there.';
    return { from: current, to: target, verticalFt: feet * (speeds.climb ? 1 : 2), mode: { athletics: true, ...(target ? { into: goal, ...(here && target <= current ? {} : { rise: target }) } : {}), ...(speeds.climb ? { climb: true } : {}) }, verb: target ? 'climbs up' : 'climbs down' };
  }
  const target = asked;
  const flying = speeds.fly > 0 && (current > 0 || target > 0);
  const ground = groundFt(map);
  const verticalFt = flying ? Math.abs(ground(to) + target - (ground(from) + current)) : 0;
  return { from: current, to: flying ? target : 0, verticalFt, mode: { ...(flying ? { fly: true } : { athletics: true }), ...(speeds.climb ? { climb: true } : {}) }, verb: flying ? (target === 0 ? 'lands after flying' : 'flies') : 'moves' };
}

/** APEX 3.7 – the floor a move happens on: the map cut open there, the altitude above that floor, and back again. */
export interface FloorMove { map: SceneMap; floor: number; alt: number; asked: number | undefined; abs: (p: { x: number; y: number }, alt: number) => number; /** by the stairs */ stairs?: { from: number; to: number } }
export function floorMove(full: SceneMap, from: { x: number; y: number }, to: { x: number; y: number }, alt: number, asked: number | undefined, storey: unknown, flies: boolean): FloorMove | string {
  const kf = hexKeyAt(full, from), kt = hexKeyAt(full, to), own = storeyAt(full, kf, alt);
  if (Number.isInteger(storey) && storey !== own) {
    const goal = storey as number; if (kf !== kt || !stairsBetween(full, kf, own, goal)) return 'needs stairs or a ladder here to change floors.';
    return { map: cutAt(full, goal), floor: goal, alt: 0, asked: 0, abs: () => goal * STOREY_FT, stairs: { from: own, to: goal } };
  }
  // a flyer from outside may land on an open floor above (a tower top), not under a roof
  let floor = own; if (flies && storeysOf(full) && typeof asked === 'number' && asked + own * STOREY_FT >= STOREY_FT) { const up = floorUnder(full, kt, Math.floor((asked + own * STOREY_FT) / STOREY_FT)); if (up > own) { if (!openAbove(full, kt, up)) return 'cannot get through the roof.'; floor = up; } }
  const map = cutAt(full, floor), base = floorUnder(full, kt, floor), here = alt - floorUnder(full, kf, floor) * STOREY_FT;
  let want = typeof asked === 'number' ? asked + own * STOREY_FT - base * STOREY_FT : undefined; if (typeof want === 'number' && own === floor) want = asked;
  if (flies && want && want > 5 && !openAbove(full, kt, base)) want = 5;
  return { map, floor, alt: Math.max(0, here), asked: want === undefined ? undefined : Math.max(0, want), abs: (p, a) => floorUnder(full, hexKeyAt(full, p), floor) * STOREY_FT + a };
}
/** Whether the sky is over a floor of a hex: no floor above it and no roofed room round it. */
function openAbove(full: SceneMap, k: string, s: number): boolean { if (!storeysOf(full)) return true; return !ceilingOver(full, k, s) && (s === 0 && !ceilingOver(full, k, 0) || !findBuildings(decodeTiles(cutAt(full, s).hex!)).some((b) => b.roof && b.rooms.some((r) => r.includes(k)))); }
/** Hexes an area covers on the floor of its point, and who of the figures is in it. */
export function areaOn(map: SceneMap, origin: { x: number; y: number; z?: number }, point: { x: number; y: number; z?: number }, area: Parameters<typeof areaHexes>[3]): { keys: Set<string>; has: (f: { x: number; y: number; z?: number }) => boolean } {
  if (!storeysOf(map)) { const keys = new Set(areaHexes(map, origin, point, area)); return { keys, has: (f) => keys.has(hexKeyAt(map, f)) }; }
  const g = groundFt(map), at = (p: { x: number; y: number; z?: number }) => storeyAt(map, hexKeyAt(map, p), (p.z ?? g(p)) - g(p)), s = area.fromSelf ? at(origin) : at(point), keys = new Set(areaHexes(cutAt(map, s), origin, point, area));
  return { keys, has: (f) => keys.has(hexKeyAt(map, f)) && floorUnder(map, hexKeyAt(map, f), s) === at(f) };
}
/** A point on the floor its maker stands on (where that floor reaches), `alt` feet above it. */
export const pointOn = (map: SceneMap, me: { x: number; y: number; z?: number } | null | undefined, p: { x: number; y: number }, alt: number) => { const g = groundFt(map), s = me ? storeyAt(map, hexKeyAt(map, me), (me.z ?? g(me)) - g(me)) : 0; return { x: p.x, y: p.y, z: g(p) + floorUnder(map, hexKeyAt(map, p), s) * STOREY_FT + alt }; };

/** Cover of `to` against `from` with everybody else standing around (APEX 3.1). */
export const coverFor = (map: SceneMap, figures: Figure[], from: Figure | null, to: Figure): Cover => (from ? coverBetween(map, from, to, figures.filter((f) => f !== from && f !== to && !f.down)) : NO_COVER);

/** Visual feedback of one attack roll (APEX 1.6). */
/** APEX 3.9 – a Sneak Attack or a Smite is called by its name when it lands. */
const named = <T extends { name: string }>(strike: T, dice: Array<{ label?: string }> | undefined, hit: boolean): T => { const x = hit ? dice?.map((d) => d.label ?? '').filter((l) => /^(sneak attack|divine smite)/i.test(l)) ?? [] : []; return x.length ? { ...strike, name: `${strike.name} + ${x.join(' + ')}` } : strike; };
const strikeFx = (strike: Pick<Strike, 'name' | 'kind' | 'damageType' | 'reachFt'>, attacker: Side | undefined, target: string, roll: { hit: boolean; crit?: boolean; damage: number }): Omit<SceneFx, 'id' | 'at'> => ({
  kind: roll.hit ? (roll.crit ? 'crit' : 'hit') : 'miss', ...(attacker ? { from: actorOf(attacker) } : {}), to: target, ...(roll.hit ? { amount: roll.damage } : {}),
  label: strike.name, element: elementOf(`${strike.damageType ?? ''} ${strike.name}`, strike.kind === 'spell'), ranged: strike.kind === 'ranged' || strike.kind === 'spell' || strike.reachFt > 10,
});

interface Strike { name: string; bonus: number; damage: { count: number; sides: number; mod: number }; reachFt: number; rangeFt?: number; label?: string; kind?: 'melee' | 'ranged' | 'spell'; damageType?: string; longRangeFt?: number; finesse?: boolean; /** the attack uses the inactive weapon set: switch to it */ switchSet?: boolean; /** weapon in the inventory */ itemId?: string; /** APEX 3.0 – thrown: this item leaves the hand and lies on the map */ thrownItem?: string }

/** Attack numbers of an attacker: a character's attack (equipment + sheet) or an NPC's attack. */
export async function strikeOf(ctx: Ctx, attacker: Side, attackIndex: number | undefined): Promise<Strike | string> {
  const state = ctx.state!;
  if (attacker.kind === 'npc') {
    const e = enemiesOf(state, ctx.sceneId!).find((x) => x.id === attacker.id && !x.defeated);
    if (!e) return 'That creature cannot attack.';
    const a = npcAttacks(e)[attackIndex ?? 0];
    if (!a) return 'Choose one of the creature’s attacks.';
    const dmg = parseDamage(a.damage);
    return dmg ? { name: a.name, bonus: a.bonus, damage: dmg, reachFt: a.reachFt, ...(a.kind !== 'melee' && a.rangeFt ? { rangeFt: a.rangeFt, ...(a.longRangeFt ? { longRangeFt: a.longRangeFt } : {}) } : {}), kind: a.kind, damageType: a.damageType } : 'Unreadable damage.';
  }
  const sheet = await sheetOf(ctx, attacker.tokenId);
  const attack = withShillelagh(combatAttacks(sheet, state.tokens[attacker.tokenId], itemRulesOf(state)), sheet, !sheet.wildShape && effectsOf(state, ctx.sceneId!, pcActor(attacker.tokenId)).some((e) => e.key === 'shillelagh'))[attackIndex ?? 0];
  if (!attack) return 'Choose an attack from your character sheet.';
  const switchSet = !!(attack as { otherSet?: boolean }).otherSet;
  const use = attack as AttackExtra;
  const bonus = parseBonus(attack.bonus), damage = parseDamage(attack.damage);
  if (bonus === null || !damage) return `“${attack.name}” has no readable attack bonus or damage (e.g. +5, 1d8+3). Resolve it by hand.`;
  const range = parseRangeFt(`${attack.range} ${attack.notes}`);
  return { name: attack.name, bonus, damage, reachFt: range.reachFt, rangeFt: range.rangeFt, ...(range.longRangeFt ? { longRangeFt: range.longRangeFt } : {}), kind: range.rangeFt ? 'ranged' : 'melee', damageType: /(bludgeoning|piercing|slashing|fire|cold|lightning|thunder|acid|poison|necrotic|radiant|force|psychic)/i.exec(attack.damage)?.[1]?.toLowerCase(), finesse: /finesse|dagger|rapier|shortsword|scimitar|whip/i.test(`${attack.name} ${attack.notes}`), ...(switchSet ? { switchSet: true } : {}), ...(use.thrown && use.itemId ? { thrownItem: use.itemId } : {}), ...(use.itemId ? { itemId: use.itemId } : {}) };
}

/**
 * Rolls an attack and applies the damage: characters lose hit points on their sheet, NPCs on the scene. Returns
 * the log text and a state mutation (the NPC hit points) to run inside the compare-and-swap write.
 */
/** Concentration check after damage (Constitution save, DC 10 or half the damage): text and whether it broke. */
export async function concentrationCheck(ctx: Ctx, actor: string, damage: number): Promise<{ text: string; broken: boolean } | null> {
  const state = ctx.state!, sceneId = ctx.sceneId!;
  const c = concentrationOf(state, sceneId, actor);
  if (!c || damage <= 0) return null;
  let bonus = 0;
  if (actor.startsWith('pc-')) bonus = pcSaveBonus(await gearOf(ctx, actor.slice(3)), 'con') + (powersOf(state.tokens[actor.slice(3)]).focus ?? 0);
  else { const e = enemiesOf(state, sceneId).find((x) => `npc-${x.id}` === actor); bonus = e?.saves?.con ?? (e?.abilities ? Math.floor((e.abilities.con - 10) / 2) : 0); }
  const dc = concentrationDc(damage);
  const own = actor.startsWith('pc-') ? await traitsAt(ctx, actor.slice(3)) : null, one = () => { const n = die(20); return own?.lucky && n === 1 ? die(20) : n; };
  const d = own?.steady ? Math.max(one(), one()) : one();
  const broken = d + bonus < dc;
  return { text: ` Concentration (${c.spell}): Con save d20 ${d} ${bonus >= 0 ? '+' : '−'} ${Math.abs(bonus)} = ${d + bonus} vs DC ${dc} → ${broken ? 'lost' : 'kept'}.`, broken };
}

/** Effects that act at the start of a creature's turn: temporary hit points (Heroism) – NPCs in the state write. */
function turnStartNpcs(state: GameState, sceneId: string) {
  const e = activeEncounter(state, sceneId);
  if (!e) return;
  for (const id of activeActors(e)) {
    if (!id.startsWith('npc-')) continue;
    const t = effectsOf(state, sceneId, id).reduce((n, x) => Math.max(n, x.mods.tempHpTurn ?? 0), 0);
    if (t > 0) { grantEnemyTempHp(state, sceneId, id.slice(4), t); logCombat(state, sceneId, `${nameOf(state, sceneId, { kind: 'npc', id: id.slice(4) })} gains ${t} temporary hit points (Heroism).`); }
  }
}

/** APEX 4.8 – the luck of a turn, rolled once per hero and turn: Attack Speed and Spellslinging from what is worn. */
async function turnLuck(user: AuthUser, repo: Repo, sceneId: string) {
  const ctx = await sceneContext(repo, user.campaignId), e = ctx.state ? activeEncounter(ctx.state, sceneId) : null; if (!ctx.state || !e) return;
  for (const id of activeActors(e)) {
    if (!id.startsWith('pc-') || budgetOf(e, id).luck) continue; const tokenId = id.slice(3), own = powersOf(ctx.state.tokens[tokenId]), fast = luckChance(own.swift ?? 0); let sling = luckChance(own.mana ?? 0);
    if (sling && !spellSlots(await sheetOf(ctx, tokenId)).length) sling = 0; if (!fast && !sling) continue;
    const quick = die(100) <= fast, slung = die(100) <= sling ? slungLevel(own.mana ?? 0) : 0;
    await mutate(user, repo, (s) => {
      const st = structuredClone(s), now = activeEncounter(st, sceneId); if (!now || (now.turnSerial ?? 0) !== (e.turnSerial ?? 0) || budgetOf(now, id).luck) return { ok: true, state: st };
      spend(now, id, { luck: true, ...(quick ? { quick: true } : {}), ...(slung ? { slung } : {}) }); const who = st.tokens[tokenId]?.name ?? 'A hero';
      if (quick) { logCombat(st, sceneId, `${who} is quick: one more weapon attack this turn (Attack Speed, ${fast} %).`); pushFx(st, sceneId, [{ kind: 'buff', from: id, to: id, label: 'One more attack!', element: 'physical' }]); }
      if (slung) { logCombat(st, sceneId, `${who} feels the magic flow: one spell up to level ${slung} needs no slot this turn (Spellslinging, ${sling} %).`); pushFx(st, sceneId, [{ kind: 'buff', from: id, to: id, label: 'Spellslinging!', element: 'arcane' }]); }
      return { ok: true, state: st };
    });
  }
}
/** …and characters on their sheets, once per new turn (after the turn changed). */
async function turnStartSheets(user: AuthUser, repo: Repo, sceneId: string, previousSerial: number) {
  const ctx = await sceneContext(repo, user.campaignId);
  const e = ctx.state ? activeEncounter(ctx.state, sceneId) : null;
  if (!ctx.state || !e || (e.turnSerial ?? 0) === previousSerial) return;
  await turnLuck(user, repo, sceneId);
  for (const id of activeActors(e)) {
    if (!id.startsWith('pc-')) continue;
    const t = effectsOf(ctx.state, sceneId, id).reduce((n, x) => Math.max(n, x.mods.tempHpTurn ?? 0), 0);
    const tokenId = id.slice(3), own = powersOf(ctx.state.tokens[tokenId]), regen = own.regen;
    if (regen) await healPc(user, repo, { ...ctx, sceneId }, tokenId, regen, true);
    if (own.drain) await pay(user, repo, { ...ctx, sceneId }, tokenId, own.drain, 'hungers');
    // APEX 3.6 – rolled regeneration closes wounds only up to half, and never wakes the dying
    if (own.regenLow) {
      const g = await gearOf(ctx, tokenId), hp = g.hitPoints, room = hp && !g.wildShape && hp.current > 0 ? Math.min(own.regenLow, Math.floor(hp.max / 2) - hp.current) : 0;
      if (room > 0) { const now = await healPc(user, repo, { ...ctx, sceneId }, tokenId, room, true); await mutate(user, repo, (s) => { const st = structuredClone(s); logCombat(st, sceneId, `${st.tokens[tokenId]?.name ?? 'A hero'} regenerates ${room} hit points${now}.`); return { ok: true, state: st }; }); }
    }
    if (own.shieldRegen) { const pool = shieldMax(await sheetOf(ctx, tokenId), ctx.state.tokens[tokenId], itemRulesOf(ctx.state)); if (pool && shieldOf(ctx.state, sceneId, tokenId, pool).value < pool) await mutate(user, repo, (s) => { const st = structuredClone(s); hurtShield(st, sceneId, tokenId, -own.shieldRegen!, pool); return { ok: true, state: st }; }); }
    if (t <= 0) continue;
    const row = await repo.loadSheet(user.campaignId, tokenId);
    const sheet = row ? parseStoredSheet(row.data) : null;
    if (!sheet?.hitPoints || sheet.hitPoints.temp >= t) continue;
    const r = setTempHp(sheet, 'grant', t);
    if (r.ok) await repo.saveSheet(user.campaignId, tokenId, r.sheet, row?.version ?? 0, user.id);
  }
}

/** Aid ends: the character's hit point maximum (and current HP above it) go back down. */
async function lowerMaxHp(user: AuthUser, repo: Repo, tokenId: string, by: number) {
  const row = await repo.loadSheet(user.campaignId, tokenId);
  const sheet = row ? parseStoredSheet(row.data) : null;
  if (!sheet?.hitPoints) return;
  sheet.hitPoints.max = Math.max(1, sheet.hitPoints.max - by);
  sheet.hitPoints.current = Math.min(sheet.hitPoints.current, sheet.hitPoints.max);
  await repo.saveSheet(user.campaignId, tokenId, sheet, row?.version ?? 0, user.id);
}

/** Visual: a druid pops back out of the beast form. */
async function recordFx(user: AuthUser, repo: Repo, ctx: Ctx, tokenId: string, formName: string) {
  if (!ctx.sceneId) return;
  await mutate(user, repo, (s) => { const st = structuredClone(s); pushFx(st, ctx.sceneId!, [{ kind: 'debuff', to: pcActor(tokenId), label: `${formName} → normal form`, element: 'force' }]); return { ok: true, state: st }; }).catch(() => undefined);
}

/** Damage to a character's sheet (temporary HP, Wild Shape and hit points). */
export async function damagePc(user: AuthUser, repo: Repo, ctx: Ctx, tokenId: string, amount: number, o: { type?: string; /** a blow (wards of uniques weaken it) */ blow?: boolean; crit?: boolean; by?: string } = {}): Promise<string> {
  if (amount <= 0) return '';
  if (ctx.state && isHome(ctx.state, ctx.sceneId) && !activeEncounter(ctx.state, ctx.sceneId!)) return ' (at home nobody is hurt)';
  const row = await repo.loadSheet(user.campaignId, tokenId);
  const sheet = row ? parseStoredSheet(row.data) : await sheetOf(ctx, tokenId), token = ctx.state?.tokens[tokenId], rules = ctx.state ? itemRulesOf(ctx.state) : undefined;
  if (!sheet.hitPoints) return ' (no hit points on the sheet – apply by hand)';
  // APEX 3.8 – struck while down: a failed death save (unless the GM has mercy)
  if (ctx.sceneId && ctx.state && !sheet.wildShape && sheet.hitPoints.current <= 0 && sheet.hitPoints.temp <= 0) {
    if (spared(ctx.state, ctx.sceneId, tokenId)) return '';
    const max = sheet.hitPoints.max; let said = ''; await mutate(user, repo, (s) => { const st = structuredClone(s); said = struckDown(st, ctx.sceneId!, tokenId, amount, max, o.crit); return { ok: true, state: st }; }); return said;
  }
  // APEX 3.4 – what is worn: resistances of the element, the ward of a unique, then the Energy Shield
  const notes: string[] = [], powers = sheet.wildShape ? { names: [] } as ReturnType<typeof powersOf> : powersOf(token);
  // APEX 3.7 – the price of a legend: weak to an element, frail to blows
  const raw = amount; for (const w of powers.weak ?? []) if (new RegExp(w.element, 'i').test(o.type ?? '')) amount += Math.floor((raw * w.pct) / 100); if (amount > raw) notes.push(`weakness +${amount - raw}`);
  // APEX 4.4 – blood and feats: immune, resistant, a master of heavy armour (Protection from Energy has halved it already)
  const born = traitsOf(sheet), kind = (o.type ?? '').toLowerCase(), halvedBefore = !!ctx.state && !!ctx.sceneId && effectsOf(ctx.state, ctx.sceneId, pcActor(tokenId)).some((e) => e.mods.resistEnergy);
  if (kind && born.immune.includes(kind)) return ` (immune to ${kind})`;
  if (kind && born.resist.includes(kind) && !halvedBefore) { const n = Math.floor(amount / 2); notes.push(`resistant to ${kind} −${amount - n}`); amount = n; }
  if (o.blow && born.heavyMaster && !sheet.wildShape && (!kind || PHYSICAL.test(kind)) && wearsHeavy(token)) { const n = Math.min(3, amount); amount -= n; notes.push(`Heavy Armor Master −${n}`); }
  let left = resisted(sheet, token, amount, o.type, rules);
  if (left < amount) notes.push(`resistance −${amount - left}`);
  if (o.blow && powers.frail && left > 0) { left += powers.frail; notes.push(`frail +${powers.frail}`); }
  if (o.blow && powers.ward && left > 0) { const w = Math.min(left - 1, powers.ward); if (w > 0) { left -= w; notes.push(`ward −${w}`); } }
  const pool = shieldMax(sheet, token, rules);
  if (pool && ctx.sceneId && left > 0) {
    let took = 0;
    await mutate(user, repo, (s) => { took = Math.min(left, shieldOf(s, ctx.sceneId!, tokenId, pool).value); if (!took) return { ok: true, state: s }; const st = structuredClone(s); hurtShield(st, ctx.sceneId!, tokenId, took, pool); return { ok: true, state: st }; });
    if (took) { left -= took; notes.push(`Energy Shield −${took}`); }
  }
  if (powers.displaced && left > 0 && ctx.sceneId) await mutate(user, repo, (s) => { const st = structuredClone(s); markUsed(st, ctx.sceneId!, `${tokenId}:displaced`, roundKey(st, ctx.sceneId!)); return { ok: true, state: st }; });
  let hurt = applyDamage(sheet, left);
  if (!hurt.ok) return ' (apply by hand)';
  if (powers.cheatDeath && ctx.sceneId && (hurt.sheet.hitPoints?.current ?? 1) <= 0 && sheet.hitPoints.current > 0) {
    let saved = false; const fight = (ctx.state && activeEncounter(ctx.state, ctx.sceneId)?.id) || 'free';
    await mutate(user, repo, (s) => { saved = s.sceneUsed?.[ctx.sceneId!]?.[`${tokenId}:cheatDeath`] !== fight; if (!saved) return { ok: true, state: s }; const st = structuredClone(s); markUsed(st, ctx.sceneId!, `${tokenId}:cheatDeath`, fight); return { ok: true, state: st }; });
    if (saved) { hurt = { ...hurt, sheet: { ...hurt.sheet, hitPoints: { ...hurt.sheet.hitPoints!, current: 1 } } }; notes.push(`death is cheated – ${powers.names.join(', ')}`); }
  }
  if (ctx.sceneId && ctx.state && (hurt.sheet.hitPoints?.current ?? 1) <= 0 && sheet.hitPoints.current > 0) {
    const wardFx = effectsOf(ctx.state, ctx.sceneId, pcActor(tokenId)).find((e) => e.mods.deathWard);
    if (wardFx) { hurt = { ...hurt, sheet: { ...hurt.sheet, hitPoints: { ...hurt.sheet.hitPoints!, current: 1 } } }; notes.push('Death Ward'); await mutate(user, repo, (s) => { const st = structuredClone(s); removeEffect(st, ctx.sceneId!, pcActor(tokenId), wardFx.id); return { ok: true, state: st }; }); }
  }
  // APEX 4.4 – Relentless Endurance: once per long rest a half-orc stands at 1 instead of falling (unless the blow kills outright)
  if (born.relentless && !hurt.sheet.wildShape && (hurt.sheet.hitPoints?.current ?? 1) <= 0 && sheet.hitPoints.current > 0 && left - sheet.hitPoints.current - sheet.hitPoints.temp < sheet.hitPoints.max) {
    const once = spendUse(hurt.sheet, { id: 'power:relentless' as never, name: 'Relentless Endurance', cost: 'free', resource: 'Relentless Endurance', max: 1, current: null, text: '' });
    if (typeof once !== 'string') { hurt = { ...hurt, sheet: { ...once, hitPoints: { ...once.hitPoints!, current: 1 } } }; notes.push('Relentless Endurance: 1 hit point left'); if (ctx.sceneId) await mutate(user, repo, (s) => { const st = structuredClone(s); pushFx(st, ctx.sceneId!, [{ kind: 'buff', to: pcActor(tokenId), label: 'Relentless Endurance!', element: 'force' }]); return { ok: true, state: st }; }); }
  }
  const stored = await repo.saveSheet(user.campaignId, tokenId, hurt.sheet, row?.version ?? 0, user.id);
  // APEX 3.8 – down: dying, and everybody sees it
  if (stored !== null && ctx.sceneId && ctx.state && !hurt.sheet.wildShape && (hurt.sheet.hitPoints?.current ?? 1) <= 0 && sheet.hitPoints.current > 0) { const over = Math.max(0, left - sheet.hitPoints.current - sheet.hitPoints.temp), max = sheet.hitPoints.max; await mutate(user, repo, (s) => { const st = structuredClone(s); fell(st, ctx.sceneId!, tokenId, { over, max, by: o.by }); return { ok: true, state: st }; }); }
  const reverted = sheet.wildShape && !hurt.sheet.wildShape ? ` – the ${sheet.wildShape.formName} drops to 0 hit points and ${token?.name ?? 'the druid'} reverts to normal form` : '';
  if (stored !== null && reverted) await recordFx(user, repo, ctx, tokenId, sheet.wildShape!.formName);
  const max = (hurt.sheet.hitPoints?.max ?? 0) + hpBonusOf(hurt.sheet, token, rules);
  return stored === null ? ' (the sheet changed meanwhile – apply the damage by hand)' : `${reverted} (${notes.length ? `${notes.join(', ')}; ` : ''}${hurt.sheet.wildShape ? `${hurt.sheet.wildShape.formName} ${hurt.sheet.wildShape.hp}/${hurt.sheet.wildShape.maxHp}, ` : ''}${hurt.sheet.hitPoints?.current}/${max} HP)`;
}
const wearsHeavy = (t: Token | undefined) => { const id = t?.equipment?.slots.chest, x = id ? t!.inventory.find((i) => i.id === id) : undefined; return (x?.equip?.armorType ?? baseItem(x?.baseId)?.equip?.armorType) === 'heavy'; };
/** The price of a legend in hit points: never the last one, no resistance helps. Returns the sentence. */
async function pay(user: AuthUser, repo: Repo, ctx: Ctx, tokenId: string, n: number, how: string): Promise<string> {
  const row = await repo.loadSheet(user.campaignId, tokenId), sheet = row ? parseStoredSheet(row.data) : null; if (!sheet?.hitPoints || sheet.wildShape) return '';
  const lost = Math.min(n, sheet.hitPoints.current - 1); if (lost <= 0) return '';
  if ((await repo.saveSheet(user.campaignId, tokenId, { ...sheet, hitPoints: { ...sheet.hitPoints, current: sheet.hitPoints.current - lost } }, row?.version ?? 0, user.id)) === null) return '';
  const text = ` ${powersOf(ctx.state?.tokens[tokenId]).names.join(', ')} ${how}: ${ctx.state?.tokens[tokenId]?.name ?? 'the wearer'} loses ${lost}.`;
  if (how === 'hungers' && ctx.sceneId) await mutate(user, repo, (s) => { const st = structuredClone(s); logCombat(st, ctx.sceneId!, text.trim()); return { ok: true, state: st }; });
  return text;
}
/** Marks a once-per-fight power of a unique as used. */
function markUsed(st: GameState, sceneId: string, key: string, fight: string) { st.sceneUsed = { ...(st.sceneUsed ?? {}), [sceneId]: { ...(st.sceneUsed?.[sceneId] ?? {}), [key]: fight } }; }
/** Heals a character on its sheet, up to the maximum with the worn items. Returns “ (12/20 HP)” or ''. */
export async function healPc(user: AuthUser, repo: Repo, ctx: Ctx, tokenId: string, amount: number, /** the wearer's own regeneration: “of Mending” does not add to it */ plain = false, revive = false): Promise<string> {
  if (ctx.sceneId && ctx.state && dyingOf(ctx.state, ctx.sceneId, tokenId)?.dead && !revive) return ' (dead – only magic that raises the dead helps now)';
  if (!plain && amount > 0) { const p = powersOf(ctx.state?.tokens[tokenId]); amount = Math.max(1, Math.floor((amount + (p.healPlus ?? 0)) * (1 - Math.min(0.9, p.healCut ?? 0)))); }
  const row = await repo.loadSheet(user.campaignId, tokenId), sheet = row ? parseStoredSheet(row.data) : null;
  if (!sheet?.hitPoints || amount <= 0) return '';
  const extra = hpBonusOf(sheet, ctx.state?.tokens[tokenId], ctx.state ? itemRulesOf(ctx.state) : undefined), h = applyHealing(sheet, amount, extra);
  if (!h.ok || (await repo.saveSheet(user.campaignId, tokenId, h.sheet, row?.version ?? 0, user.id)) === null) return ' (apply by hand)';
  return ` (${h.sheet.wildShape ? `${h.sheet.wildShape.hp}/${h.sheet.wildShape.maxHp}` : `${h.sheet.hitPoints?.current}/${(h.sheet.hitPoints?.max ?? 0) + extra}`} HP)`;
}

/**
 * Rolls an attack and applies the damage: characters lose hit points on their sheet, NPCs on the scene. Effects
 * (advantage, Bless, Shield AC, resistance, extra dice) come in `o`; concentration of a damaged creature is checked.
 * Whoever can still change the hit (hitReactions.ts) is asked first – the damage waits for the decision.
 */
export async function rollAgainst(user: AuthUser, repo: Repo, ctx: Ctx, attackerName: string, strike: Strike, target: Side, extraText = '', o: AttackOptions & { attacker?: Side; quiet?: boolean; cover?: Cover } = {}): Promise<{ text: string; apply: (s: GameState) => GameState; hit?: boolean; damage?: number } | string> {
  const state = ctx.state!;
  const sceneId = ctx.sceneId!;
  const targetActor = actorOf(target);
  const shelter = o.cover?.ac ?? 0;
  if (shelter) o = { ...o, reasons: [...(o.reasons ?? []), `${o.cover!.why} (+${shelter} AC)`] };
  const physical = PHYSICAL.test(strike.damageType ?? strike.name) || (!strike.damageType && strike.kind !== 'spell');
  const halve = resistsPhysical(state, sceneId, targetActor) && physical ? 'resistance' : undefined;
  if (target.kind === 'npc') {
    const e = enemiesOf(state, sceneId).find((x) => x.id === target.id && !x.defeated);
    if (!e) return 'Target not found.';
    const acNow = effectiveAc(state, sceneId, targetActor, e.ac, e.abilities ? Math.floor((e.abilities.dex - 10) / 2) : 0) + shelter;
    const roll = resolveAttack(attackerName, e.name, strike.name, strike.bonus, strike.damage, acNow, die, { ...o, halve });
    // APEX 3.8 – its own reactions: Shield when it turns the hit into a miss, a rogue's Uncanny Dodge against a heavy blow
    const alert = aiControls(state, sceneId, e) && roll.hit, shielded = alert && roll.d20 !== 20 && !roll.crit && roll.total < acNow + 5 && npcShield(state, sceneId, e), dodged = alert && !shielded && !!e.talent?.uncanny && roll.damage >= Math.min(12, e.hp / 3) && !reactionUsed(activeEncounter(state, sceneId), targetActor) && !incapacitated(state, sceneId, targetActor);
    if (shielded) { roll.hit = false; roll.damage = 0; roll.text += ` – ${e.name} casts Shield (AC ${acNow} → ${acNow + 5}): the blow glances off.`; }
    if (dodged) { const n = Math.floor(roll.damage / 2); roll.text += ` – ${e.name} rolls with it (Uncanny Dodge): ${n} instead of ${roll.damage}.`; roll.damage = n; }
    const grave = roll.hit ? effectsOf(state, sceneId, targetActor).find((x) => x.mods.vulnerable) : undefined; if (grave) { roll.damage *= 2; roll.text += ` ×2 (${grave.name}): ${roll.damage}.`; }
    const conc = roll.hit ? await concentrationCheck(ctx, targetActor, roll.damage) : null;
    const text = roll.text + extraText + (conc?.text ?? '');
    return {
      text,
      hit: roll.hit, damage: roll.damage,
      apply: (s) => {
        const r = roll.hit ? updateEnemy(s, sceneId, e.id, { hpDelta: -roll.damage }) : { ok: true as const, state: structuredClone(s) };
        const st = r.ok ? r.state : structuredClone(s);
        if (shielded) { spendOn(st, sceneId, e.id, `slot${slotFor(e, npcSpell('shield')!) ?? 1}`); addEffect(st, sceneId, targetActor, shieldEffect(targetActor, e.name)); pushFx(st, sceneId, [{ kind: 'buff', to: targetActor, label: 'Shield!', element: 'force' }]); }
        if (shielded || dodged) useReaction(st, sceneId, e.id); if (grave) removeEffect(st, sceneId, targetActor, grave.id);
        pushFx(st, sceneId, [strikeFx(named(strike, o.extraDice, roll.hit), o.attacker, targetActor, roll)]);
        const after = enemiesOf(st, sceneId).find((x) => x.id === e.id);
        if (conc?.broken || after?.defeated) endConcentration(st, sceneId, targetActor);
        if (!o.quiet) logCombat(st, sceneId, text + (after?.defeated ? ` ${e.name} is defeated.` : ''));
        return st;
      },
    };
  }
  const token = state.tokens[target.tokenId];
  if (!token) return 'Target not found.';
  const sheet = await sheetOf(ctx, target.tokenId);
  const ac = effectiveAc(state, sceneId, targetActor, targetAc(sheet, token, itemRulesOf(state)), pcAbilityMod(sheet, /^dex/i)) + shelter;
  let roll = resolveAttack(attackerName, token.name, strike.name, strike.bonus, strike.damage, ac, die, { ...o, halve });
  // APEX 3.8 – the GM's quiet mercy: fate rolls again until the hero stays up
  const spare = spared(state, sceneId, target.tokenId), life = (sheet.wildShape?.hp ?? 0) + (sheet.hitPoints ? sheet.hitPoints.current + sheet.hitPoints.temp : 999), wouldFell = spare && roll.hit && roll.damage >= life;
  if (wouldFell) { for (let i = 0; i < 300 && roll.hit && roll.damage >= life; i++) roll = resolveAttack(attackerName, token.name, strike.name, strike.bonus, strike.damage, ac, die, { ...o, halve }); if (roll.hit && roll.damage >= life) roll = resolveAttack(attackerName, token.name, strike.name, strike.bonus, strike.damage, ac, (n) => (n === 20 ? 1 : die(n)), { ...o, halve }); }
  // APEX 4.5 – whoever could change this hit (Shield, Uncanny Dodge, Silvery Barbs) decides first; the damage waits
  if (roll.hit) {
    const by: PendingHit['attacker'] = { kind: o.attacker?.kind ?? 'npc', id: o.attacker ? (o.attacker.kind === 'pc' ? o.attacker.tokenId : o.attacker.id) : '', name: attackerName };
    const plain = roll.crit ? resolveAttack('', '', '', 0, strike.damage, -99, (n) => (n === 20 ? 10 : die(n)), { ...o, mode: 'normal', toHitDice: [], autoCrit: false, critFrom: 20, halve }).damage : roll.damage;
    const hit: PendingHit = { id: `hit-${crypto.randomUUID().slice(0, 8)}`, attacker: by, target: { kind: 'pc', id: target.tokenId, name: token.name }, total: roll.total, ac, crit: roll.crit, natural20: roll.d20 === 20, ...(strike.damageType ? { damageType: strike.damageType } : {}), damage: roll.damage, plain, d20: roll.d20, ...(o.autoCrit ? { always: true } : {}), text: roll.text + extraText, ...(strike.kind !== 'ranged' && strike.kind !== 'spell' && !strike.rangeFt ? { melee: true } : {}), turnSerial: activeEncounter(state, sceneId)?.turnSerial ?? 0 };
    const offers = await hitOffers(user, repo, ctx, hit);
    if (offers.length) {
      const text = `${roll.text}${extraText} – ${mayDo(offers)} (reaction).`;
      return { text, hit: true, apply: (s) => { const st = structuredClone(s); if (wouldFell) dropMercy(st, sceneId, target.tokenId); waitFor(st, sceneId, hit, offers); if (!o.quiet) logCombat(st, sceneId, text); return st; } };
    }
  }
  // APEX 3.6 – “of the Unbroken”: critical hits lose some of their sting
  const guard = roll.hit && roll.crit && !sheet.wildShape ? Math.min(Math.max(0, roll.damage - 1), powersOf(token).critGuard ?? 0) : 0; if (guard) { roll.damage -= guard; roll.text += ` (−${guard} critical guard)`; }
  const hp = roll.hit ? await damagePc(user, repo, ctx, target.tokenId, roll.damage, { type: strike.damageType, blow: true, crit: roll.crit, by: attackerName }) : '';
  const conc = roll.hit ? await concentrationCheck(ctx, targetActor, roll.damage) : null;
  const text = roll.text + hp + extraText + (conc?.text ?? '');
  return { text, hit: roll.hit, damage: roll.damage, apply: (s) => { const st = structuredClone(s); if (wouldFell) dropMercy(st, sceneId, target.tokenId); pushFx(st, sceneId, [strikeFx(named(strike, o.extraDice, roll.hit), o.attacker, targetActor, roll)]); if (conc?.broken) endConcentration(st, sceneId, targetActor); if (!o.quiet) logCombat(st, sceneId, text); return st; } };
}

export const positionOf = (figures: Figure[], s: Side) => figures.find((f) => (s.kind === 'pc' ? f.kind === 'pc' && f.id === s.tokenId : f.kind === 'npc' && f.id === s.id));
export const nameOf = (state: GameState, sceneId: string, s: Side) => (s.kind === 'pc' ? state.tokens[s.tokenId]?.name : enemiesOf(state, sceneId).find((e) => e.id === s.id)?.name) ?? 'Creature';

/** Who may command an attacker: the GM always, a player only their own character. */
export const controls = (user: AuthUser, s: Side) => user.role === 'gm' || (s.kind === 'pc' && user.tokenIds.includes(s.tokenId));

export async function playerInScene(user: AuthUser, repo: Repo, sceneId: string) {
  return user.role === 'gm' || (await repo.sceneRuntime!.assignment(user.campaignId, user.id))?.scene_id === sceneId;
}

/**
 * An attack on the battle map: a character (player on its turn, or the GM) or an NPC (GM) attacks a target.
 * Uses the Attack action (Extra Attack allows several) or, with `bonus`, the bonus action.
 */
export async function strikeRequest(user: AuthUser, repo: Repo, scene: Scene, attacker: Side, target: Side, attackIndex: number | undefined, viaBonus: boolean, adv?: unknown, smite?: number, asReaction = false, sneakWanted?: boolean, ammoPile?: string): Promise<SceneResult> {
  const econ = asReaction ? 'reaction' : viaBonus ? 'bonus' : 'attack';
  const map = parseMap(scene.published_metadata);
  if (!map?.hex || scene.category !== 'battle') return { status: 400, body: { error: 'Attacks happen on battle maps.' } };
  if (!controls(user, attacker)) return { status: 403, body: { error: 'This is not your character.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  if (attacker.kind === 'pc' && !asReaction) await turnLuck(user, repo, scene.id);
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  if (!ctx.state) return { status: 409, body: { error: 'Campaign unavailable.' } };
  if (attacker.kind === 'pc' && target.kind === 'pc') return { status: 422, body: { error: 'Characters do not attack each other here – the GM resolves that by hand.' } };
  const sheet = attacker.kind === 'pc' ? await sheetOf(ctx, attacker.tokenId) : null;
  const allowed = attacker.kind === 'npc' ? (enemiesOf(ctx.state, scene.id).find((x) => x.id === attacker.id)?.multiattack ?? 1) : attacksPerAction(sheet);
  // pre-check the economy before rolling (the write re-checks it)
  const pre = useEconomy(activeEncounter(structuredClone(ctx.state), scene.id), actorOf(attacker), econ, { gm: user.role === 'gm', attacksAllowed: allowed, haste: econ === 'attack' && hasted(ctx.state, scene.id, actorOf(attacker)) });
  if (pre) return { status: 409, body: { error: pre } };
  const strike = await strikeOf(ctx, attacker, attackIndex);
  if (typeof strike === 'string') return { status: 422, body: { error: strike } };
  // APEX 3.1: Loading, Two-Weapon Fighting, Heavy and the ammunition in the pack
  const token = attacker.kind === 'pc' ? ctx.state.tokens[attacker.tokenId] : undefined;
  const use0 = token ? weaponUse(token, strike.itemId, strike.name) : null;
  // APEX 4.8 – Repeating Shot: no ammunition, no loading
  const repeats = token?.inventory.find((x) => x.id === strike.itemId)?.infusion?.id === 'repeating', ammo = token && !sheet?.wildShape && strike.kind === 'ranged' && !repeats ? ammoOf(strike.name) : null, use = use0 && repeats ? { ...use0, properties: use0.properties.filter((x) => x !== 'loading') } : use0;
  if (token) {
    const enc = activeEncounter(ctx.state, scene.id), eq = token.equipment;
    const problem = weaponProblem(use, econ, enc ? budgetOf(enc, actorOf(attacker)) : null, sheet, weaponUse(token, eq?.slots[eq.activeSet === 2 ? 'main2' : 'main1'], ''));
    if (problem) return { status: 422, body: { error: problem } };
    if (ammo && ammoLeft(token, ammo, !!strike.itemId) === 0) return { status: 422, body: { error: `No ${ammo.label} left. Gather some after the fight or add them to the inventory.` } };
  }
  const figures = await battleFigures(ctx, scene.id, map);
  const from = positionOf(figures, attacker), to = positionOf(figures, target);
  if (!from || !to || to.down) return { status: 404, body: { error: 'Target or attacker not on the map.' } };
  if (effectsOf(ctx.state, scene.id, actorOf(target)).some((e) => e.mods.away)) return { status: 422, body: { error: `${to.name} is not here right now (banished).` } };
  const born = sheet && !sheet.wildShape ? traitsOf(sheet) : null; if (born?.reach && !strike.rangeFt && !asReaction) strike.reachFt += born.reach;
  const reach = inReach(map, from, to, strike.reachFt, strike.longRangeFt ?? strike.rangeFt);
  if (!reach.ok) return { status: 422, body: { error: `${to.name} is out of reach or not in line of sight (${reach.distanceFt} ft, ${strike.name}: ${strike.longRangeFt ?? strike.rangeFt ?? strike.reachFt} ft).` } };
  if (incapacitated(ctx.state, scene.id, actorOf(attacker))) return { status: 409, body: { error: `${from.name} is incapacitated.` } };
  const melee = strike.kind ? strike.kind === 'melee' : !strike.rangeFt;
  // hex flanking: an ally of the attacker on the opposite side of the target (both adjacent)
  const flanking = melee && reach.distanceFt <= 5 && figures.some((f) => f !== from && f !== to && !f.down && f.side === from.side && f.reachFt >= 5 && !incapacitated(ctx.state!, scene.id, f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id)) && flanks(hexAt(map, from), hexAt(map, to), hexAt(map, f)));
  const mods = attackMods(ctx.state, scene.id, {
    attacker: actorOf(attacker), target: actorOf(target), melee, distanceFt: reach.distanceFt, flanking,
    longRange: !!strike.rangeFt && reach.distanceFt > strike.rangeFt && !born?.farShot, heavy: heavyForSmall(use, sheet), awkward: lanceTrouble(use, isMounted(token), reach.distanceFt),
    hostileAdjacent: !born?.closeShot && figures.some((f) => !f.down && f.side !== from.side && feetBetween(map)(f, from) <= 5 && !incapacitated(ctx.state!, scene.id, f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id))),
    manual: adv === 'adv' || adv === 'dis' ? adv : undefined,
  });
  // APEX 4.1 – Cloak of Displacement: the blow goes a little to the left, as long as nobody has found the right spot this round
  if (target.kind === 'pc' && powersOf(ctx.state.tokens[target.tokenId]).displaced && ctx.state.sceneUsed?.[scene.id]?.[`${target.tokenId}:displaced`] !== roundKey(ctx.state, scene.id)) { mods.mode = mods.mode === 'adv' ? 'normal' : 'dis'; mods.reasons.push('− target displaced'); }
  // APEX 4.4 – Pack Tactics: a friend stands next to the target
  if (born?.pack && mods.mode !== 'adv' && figures.some((f) => f !== from && f !== to && !f.down && f.side === from.side && feetBetween(map)(f, to) <= 5 && !incapacitated(ctx.state!, scene.id, f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id)))) { mods.mode = mods.mode === 'dis' ? 'normal' : 'adv'; mods.reasons.push('+ Pack Tactics'); }
  const extras = await attackExtras(ctx, map, attacker, target, strike, melee, mods, figures, sheet, smite, sneakWanted !== false);
  if (typeof extras === 'string') return { status: 422, body: { error: extras } };
  const seenCover = coverFor(map, figures, from, to), cover: Cover = born?.noCover && strike.rangeFt ? { ...seenCover, ac: 0 } : seenCover;
  // APEX 3.4 – what the weapon and the worn uniques add: banes, critical damage, extra dice, fury
  const armed = attacker.kind === 'pc' && !sheet?.wildShape ? ctx.state.tokens[attacker.tokenId] : undefined, powers = powersOf(armed, strike.itemId), weapon = armed?.inventory.find((x) => x.id === strike.itemId);
  const foe = target.kind === 'npc' ? enemiesOf(ctx.state, scene.id).find((x) => x.id === target.id) : undefined, foeType = foe ? `${statBlock(ctx.state, foe.templateId)?.type ?? ''}` : '';
  let critFlat = 0;
  for (const m of weapon?.identified === false ? [] : weapon?.mods ?? []) {
    const eff = modifier(m.modId)?.effect;
    if (eff?.type === 'critDamage') critFlat += m.value;
    if (eff?.type === 'bane' && new RegExp(eff.creature.replace(/s$/, ''), 'i').test(foeType)) extras.flat.push({ value: m.value, label: `bane of ${eff.creature}` });
  }
  for (const h of powers.hitDice ?? []) extras.dice.push(h);
  if (powers.critDice) critFlat += rollDice(parseDamage(powers.critDice)!).total;
  if (powers.thrownDice && strike.thrownItem) extras.dice.push({ dice: powers.thrownDice, label: 'thrown' });
  if (powers.bowDamage && ammo?.id === 'arrow') extras.flat.push({ value: powers.bowDamage, label: 'Bracers of Archery' });
  // APEX 4.1 – a special arrow or bolt
  if (ammo && token) { const piles = ammoPiles(token, ammo), pile = piles.find((x) => x.id === ammoPile) ?? piles[0], more = baseItem(pile?.baseId)?.ammoDice; if (more) extras.dice.push({ dice: more.dice, label: pile.name, type: more.type } as never); }
  if (powers.firstStrike && activeEncounter(ctx.state, scene.id)?.round === 1) extras.flat.push({ value: powers.firstStrike, label: 'first round' });
  if (powers.executioner && foe && foe.hp * 2 < foe.maxHp) extras.flat.push({ value: powers.executioner, label: 'merciless' });
  if (powers.fury && armed && sheet?.hitPoints && sheet.hitPoints.current * 2 <= sheet.hitPoints.max && mods.mode !== 'adv') { mods.mode = mods.mode === 'dis' ? 'normal' : 'adv'; mods.reasons.push(`+ fury (${powers.names.join(', ')})`); }
  // APEX 4.4 – blood and feats on the blow
  const blows = strike.damageType ?? '', critDice = born ? born.crit.filter((x) => (melee || x.any) && (!x.type || x.type === blows)).map(({ n, label }) => ({ n, label })) : [], fightNow = activeEncounter(ctx.state, scene.id), savageKey = `${fightNow?.id ?? 'free'}:${fightNow?.turnSerial ?? 0}`, savage = !!born?.savage && melee && ctx.state.sceneUsed?.[scene.id]?.[`${actorOf(attacker)}:savage`] !== savageKey;
  if (born?.surprise && fightNow?.round === 1 && effectsOf(ctx.state, scene.id, actorOf(target)).some((e) => e.key === 'surprised')) extras.dice.push({ dice: '2d6', label: 'Surprise Attack' });
  const r = await rollAgainst(user, repo, ctx, from.name, strike, target, asReaction ? ' (readied, reaction)' : viaBonus ? ' (bonus action)' : '', { mode: mods.mode, reasons: mods.reasons, toHitDice: mods.toHitDice, toHitFlat: mods.toHit, autoCrit: mods.autoCrit, extraDice: extras.dice, extraFlat: extras.flat, attacker, cover, ...(powers.critFrom ? { critFrom: powers.critFrom } : {}), ...(critFlat ? { critFlat } : {}), ...(critDice.length ? { critDice } : {}), ...(born?.lucky ? { lucky: true } : {}), ...(born?.elvenAccuracy && (strike.finesse || strike.kind !== 'melee') ? { third: true } : {}), ...(savage ? { savage: true } : {}) });
  if (typeof r === 'string') return { status: 404, body: { error: r } };
  let after = '';
  if (r.hit && armed && attacker.kind === 'pc') {
    const slain = !!foe && (r.damage ?? 0) >= foe.hp + (foe.tempHp ?? 0), back = (powers.lifeOnHit ?? 0) + (slain ? powers.lifeOnKill ?? 0 : 0);
    if (powers.toll) after += await pay(user, repo, ctx, attacker.tokenId, powers.toll, 'takes its toll');
    if (back) after += ` ${from.name} regains ${back} hit points${await healPc(user, repo, ctx, attacker.tokenId, back, true)}.`;
  }
  // thorns and burning shields strike back at melee attackers
  // APEX 4.7 – and a blow that goes wide is answered (Retort)
  const retort = !r.hit && melee ? retortOf(ctx, target) : 0, sting = r.hit && melee ? await thornsOf(ctx, target) : retort;
  if (sting) after += ` ${from.name} takes ${sting} damage from ${to.name}’s ${retort ? 'retort' : 'thorns'}${attacker.kind === 'pc' ? await damagePc(user, repo, ctx, attacker.tokenId, sting) : ''}.`;
  // APEX 3.8 – a monk's Stunning Strike
  const monk = attacker.kind === 'npc' ? enemiesOf(ctx.state, scene.id).find((x) => x.id === attacker.id) : undefined, serialNow = (activeEncounter(ctx.state, scene.id)?.turnSerial ?? 0) + 1;
  let stunned = false;
  if (r.hit && melee && monk?.talent?.stun && (monk.spent?.stun ?? 0) < Math.ceil(monk.talent.level / 3) && monk.spent?.stunSerial !== serialNow) { const sv = await rollSave(ctx, target, 'con'), dc = 8 + monk.talent.prof + 3; stunned = sv.total < dc; after += ` Stunning Strike: ${sv.text} vs DC ${dc} → ${stunned ? `${to.name} is stunned until ${from.name}’s next turn` : 'shaken off'}.`; }
  const stunTried = after.includes('Stunning Strike');
  // Divine Smite: the slot is spent only when the attack hits
  if (extras.smiteSlot && r.hit && attacker.kind === 'pc' && sheet) {
    const row = await repo.loadSheet(user.campaignId, attacker.tokenId);
    await repo.saveSheet(user.campaignId, attacker.tokenId, spendSlot(sheet, extras.smiteSlot), row?.version ?? 0, user.id);
  }
  // APEX 4.7 – a paladin's hit may become a Divine Smite; a Sentinel answers whoever strikes at somebody else beside them
  const smites = attacker.kind === 'pc' && r.hit && melee && !extras.smiteSlot ? smiteOffer(ctx, sheet, attacker.tokenId, from.name, target, to.name, strike.name, /CRITICAL HIT/.test(r.text)) : [];
  const guards = attacker.kind === 'npc' && activeEncounter(ctx.state, scene.id) ? (await sentinelsOf(ctx)).filter((a) => a !== actorOf(target) && !reactionUsed(activeEncounter(ctx.state!, scene.id)!, a) && !incapacitated(ctx.state!, scene.id, a) && offerFor(ctx.state!.tokens[a.slice(3)]?.reactionPrefs, 'opportunity') !== 'skip' && figures.some((f) => f.kind === 'pc' && pcActor(f.id) === a && !f.down && feetBetween(map)(f, from) <= 5)) : [];
  const calm = !asReaction && !activeEncounter(ctx.state, scene.id), wasHidden = !!hiddenOf(ctx.state, scene.id, actorOf(attacker));
  const done = await mutate(user, repo, (s) => {
    let st = r.apply(s);
    if (sting && attacker.kind === 'npc') { const w = updateEnemy(st, scene.id, attacker.id, { hpDelta: -sting }); if (w.ok) st = w.state; }
    if (after) logCombat(st, scene.id, after.trim());
    if (stunTried && monk) { spendOn(st, scene.id, monk.id, 'stun'); const x = enemiesOf(st, scene.id).find((y) => y.id === monk.id); if (x) x.spent = { ...x.spent, stunSerial: serialNow }; if (stunned) { addEffect(st, scene.id, actorOf(target), { ...conditionEffect('stunned', { actor: npcActor(monk.id), name: monk.name }, () => `fx-${crypto.randomUUID().slice(0, 8)}`), untilStartOf: npcActor(monk.id) }); pushFx(st, scene.id, [{ kind: 'debuff', from: npcActor(monk.id), to: actorOf(target), label: 'Stunned!', element: 'arcane' }]); } }
    const err = useEconomy(st.sceneEncounters?.[scene.id]?.status === 'active' ? st.sceneEncounters[scene.id] : null, actorOf(attacker), econ, { gm: user.role === 'gm', attacksAllowed: allowed, haste: econ === 'attack' && hasted(st, scene.id, actorOf(attacker)) });
    if (err) return { ok: false, error: err };
    if (asReaction) {
      if (!st.sceneReadied?.[scene.id]?.[actorOf(attacker)]) return { ok: false, error: 'Nothing is readied.' };
      consumeReady(st, scene.id, actorOf(attacker));
    }
    for (const id of mods.onceUsed) removeEffect(st, scene.id, actorOf(attacker), id);
    if (reveal(st, scene.id, actorOf(attacker))) logCombat(st, scene.id, `${from.name} is no longer hidden (attacked).`);
    if (r.hit) extras.after(st);
    if (savage && r.hit) st.sceneUsed = { ...(st.sceneUsed ?? {}), [scene.id]: { ...(st.sceneUsed?.[scene.id] ?? {}), [`${actorOf(attacker)}:savage`]: savageKey } };
    if (r.hit && born && target.kind === 'npc' && enemiesOf(st, scene.id).some((x) => x.id === target.id && !x.defeated)) {
      const crit = /CRITICAL HIT/.test(r.text), put = (key: string, name: string, m: SceneEffect['mods']) => addEffect(st, scene.id, actorOf(target), { id: `fx-${crypto.randomUUID().slice(0, 8)}`, key, name, mods: m, source: { actor: actorOf(attacker), name: from.name }, untilStartOf: actorOf(attacker) } as SceneEffect);
      if (born.slasher && blows === 'slashing') { put('hamstrung', 'Slowed (Slasher)', { speed: -10 }); if (crit) put('grievous', 'Grievous wound (Slasher)', { attack: 'dis' }); }
      if (born.crusher && blows === 'bludgeoning') { const shove = drag(map, figures, [target], from, -5); if (shove) { shove.apply(st, scene.id); logCombat(st, scene.id, shove.text); } if (crit) put('reeling', 'Reeling (Crusher)', { attacked: 'adv' }); }
      if (born.sentinel && asReaction) put('pinned', 'Held in place (Sentinel)', { speedZero: true });
    }
    if (smites.length && enemiesOf(st, scene.id).some((x) => target.kind === 'npc' && x.id === target.id && !x.defeated)) addOffers(st, scene.id, smites);
    if (guards.length && attacker.kind === 'npc') addOffers(st, scene.id, guards.map((a) => ({ id: `ro-${crypto.randomUUID().slice(0, 8)}`, kind: 'opportunity' as const, what: 'sentinel', victim: to.name, reactor: { kind: 'pc' as const, id: a.slice(3), name: st.tokens[a.slice(3)]?.name ?? 'A hero' }, target: { kind: 'npc' as const, id: attacker.id, name: from.name }, turnSerial: activeEncounter(st, scene.id)?.turnSerial ?? 0, at: new Date().toISOString(), from: { x: from.x, y: from.y } })));
    // drawing the other weapon set is part of the attack (free object interaction)
    if (strike.switchSet && attacker.kind === 'pc') {
      const t = st.tokens[attacker.tokenId];
      const live = activeEncounter(st, scene.id) ? st.sceneEncounters![scene.id] : null; if (live && user.role !== 'gm' && !useInteraction(live, actorOf(attacker))) return { ok: false, error: 'Both quick interactions of this turn are used – no hand is free to change weapons.' };
      if (t?.equipment) { t.equipment = { ...t.equipment, activeSet: t.equipment.activeSet === 1 ? 2 : 1 }; logCombat(st, scene.id, `${t.name} switches to weapon set ${t.equipment.activeSet === 1 ? 'I' : 'II'}.`); }
    }
    // APEX 3.0: a thrown weapon lies where the target stands until someone picks it up
    let thrown = '';
    if (use?.properties.includes('loading') && econ === 'attack' && activeEncounter(st, scene.id)) spend(st.sceneEncounters![scene.id], actorOf(attacker), { loaded: true });
    const shot = ammo && attacker.kind === 'pc' ? shoot(st, scene.id, attacker.tokenId, ammo, ammoPile) : null;
    if (shot && shot.left <= 5) thrown = shot.left ? ` ${shot.left} ${ammo!.label} left.` : ` That was the last of the ${ammo!.label}.`;
    if (strike.thrownItem && powers.returns) thrown = ` The ${strike.name.replace(/ \(.*$/, '')} flies back into the hand.`;
    else if (strike.thrownItem && attacker.kind === 'pc') {
      const enc = activeEncounter(st, scene.id), mine = actorOf(attacker);
      const what = st.tokens[attacker.tokenId]?.inventory.find((i) => i.id === strike.thrownItem)?.name;
      if (what) {
        const { drew } = throwItem(st, scene.id, attacker.tokenId, strike.thrownItem, { x: to.x, y: to.y }, () => `gi-${crypto.randomUUID().slice(0, 8)}`, !enc || interactionsLeft(budgetOf(enc, mine)) > 0);
        if (drew && enc) useInteraction(st.sceneEncounters![scene.id], mine);
        thrown = ` The ${what} lies next to ${to.name}${drew ? ` – ${from.name} draws another one` : ''}.`;
        logCombat(st, scene.id, thrown.trim());
      }
    }
    // APEX 4.0 – an enemy's spear lies there, too: whoever picks it up has it
    if (attacker.kind === 'npc') {
      const w = throwable(strike.name), e = enemiesOf(st, scene.id).find((x) => x.id === attacker.id), base = w && baseByName(w.item), far = feetBetween(map)(from, to) > Math.max(5, strike.reachFt);
      if (w && e && base && far) {
        const n = (e.thrown?.[w.item] ?? 0) + 1; e.thrown = { ...(e.thrown ?? {}), [w.item]: n }; const item = createItem(base, { id: `gi-${crypto.randomUUID().slice(0, 8)}`, rarity: 'normal', itemLevel: 1, rng: Math.random });
        st.sceneItems = { ...(st.sceneItems ?? {}), [scene.id]: [...groundItems(st, scene.id), { id: item.id, item, x: to.x, y: to.y, foe: e.name }] };
        thrown = ` The ${w.item.toLowerCase()} lies next to ${to.name}${n >= w.stock ? ` – ${e.name} has none left` : ''}.`; logCombat(st, scene.id, thrown.trim());
      }
    }
    readyOnAttack(st, scene.id, map, figures, actorOf(attacker));
    if (st.sceneEncounters?.[scene.id]) st.sceneEncounters[scene.id].version++;
    return { ok: true, state: st, message: r.text + after + thrown };
  });
  return calm ? opening(user, repo, scene, map, attacker, wasHidden, done) : done;
}

export type Scene = NonNullable<Awaited<ReturnType<NonNullable<Repo['sceneRuntime']>['scene']>>>;

/** Damage a creature gives back to whoever hits it in melee: item thorns, uniques, Fire Shield, Armor of Agathys. */
/** APEX 4.7 – damage for a melee attacker who misses this character. */
export const retortOf = (ctx: Pick<Ctx, 'state'>, who: Side): number => (who.kind === 'pc' ? powersOf(ctx.state?.tokens[who.tokenId]).retort ?? 0 : 0);
async function thornsOf(ctx: Ctx, who: Side): Promise<number> {
  let n = 0;
  if (who.kind === 'pc') {
    const token = ctx.state!.tokens[who.tokenId], sheet = await sheetOf(ctx, who.tokenId);
    if (token?.equipment && !sheet.wildShape) n += effectiveStats(sheet, token, itemRulesOf(ctx.state!)).derived.bonuses.thorns.value + (powersOf(token).thorns ?? 0);
    if (sheet.hitPoints?.temp && effectsOf(ctx.state!, ctx.sceneId!, actorOf(who)).some((e) => e.key === 'armor-of-agathys')) n += 5;
  }
  for (const e of effectsOf(ctx.state!, ctx.sceneId!, actorOf(who))) if (e.mods.retaliate) n += rollDice(parseDamage(e.mods.retaliate)!).total;
  return n;
}

/** APEX 3.3 – a blow outside initiative starts the fight. */
async function opening(user: AuthUser, repo: Repo, scene: Scene, map: SceneMap, who: Side, wasHidden: boolean, done: SceneResult): Promise<SceneResult> {
  if (done.status !== 200 || scene.category !== 'battle') return done;
  const text = await afterStrike(user, repo, scene, map, who.kind === 'pc' ? { kind: 'pc', id: who.tokenId } : { kind: 'npc', id: who.id }, wasHidden);
  return text ? { ...done, body: { ...(done.body as object), message: `${(done.body as { message?: string }).message ?? ''} ${text}`.trim() } } : done;
}

/** Old request shape: a character attacks an enemy. */
async function attackRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (typeof v.tokenId !== 'string' || typeof v.enemyId !== 'string' || !Number.isSafeInteger(v.attackIndex)) return { status: 400, body: { error: 'Invalid attack.' } };
  return strikeRequest(user, repo, scene, { kind: 'pc', tokenId: v.tokenId }, { kind: 'npc', id: v.enemyId }, v.attackIndex as number, v.bonus === true);
}

/** Old request shape: the GM lets an enemy attack a character. */
async function enemyAttackRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (typeof v.id !== 'string' || typeof v.tokenId !== 'string') return { status: 400, body: { error: 'Invalid attack.' } };
  return strikeRequest(user, repo, scene, { kind: 'npc', id: v.id }, { kind: 'pc', tokenId: v.tokenId }, undefined, false);
}

/** Dash, Disengage, Dodge, Help, Hide, Ready, Search, Use an object – or a generic bonus action. */
async function standardRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const actor = sideOf(v.actor);
  if (!actor) return { status: 400, body: { error: 'Invalid actor.' } };
  if (!controls(user, actor)) return { status: 403, body: { error: 'This is not your character.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  const viaBonus = v.viaBonus === true;
  if (v.act === 'bonusOther') {
    const note = typeof v.note === 'string' ? v.note.trim().slice(0, 80) : '';
    return mutate(user, repo, (s) => {
      const st = structuredClone(s);
      const e = activeEncounter(st, scene.id);
      if (!e) return { ok: false, error: 'Actions are tracked while initiative runs.' };
      const err = useEconomy(st.sceneEncounters![scene.id], actorOf(actor), 'bonus', { gm: user.role === 'gm' });
      if (err) return { ok: false, error: err };
      st.sceneEncounters![scene.id].version++;
      const text = `${nameOf(st, scene.id, actor)} uses the bonus action${note ? `: ${note}` : ''}.`;
      logCombat(st, scene.id, text);
      return { ok: true, state: st, message: text };
    });
  }
  if (!STANDARD_ACTIONS.some((a) => a.id === v.act)) return { status: 400, body: { error: 'Unknown action.' } };
  if (v.act === 'hide') return hideRequest(user, repo, scene, { actor: v.actor, viaBonus });
  // Search: an active Perception check finds hidden opponents in sight
  let search: Awaited<ReturnType<typeof searchFor>> | null = null;
  if (v.act === 'search') {
    const map = parseMap(scene.published_metadata);
    const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
    if (map?.hex && ctx.state) search = await searchFor(ctx, map, actor);
  }
  return mutate(user, repo, (s) => {
    let r = takeStandardAction(s, scene.id, actorOf(actor), nameOf(s, scene.id, actor), v.act as StandardAction, viaBonus, user.role === 'gm', hasted(s, scene.id, actorOf(actor)));
    if (!r.ok && search && !activeEncounter(s, scene.id)) r = { ok: true, state: structuredClone(s) }; // searching is free outside initiative
    if (r.ok && search) {
      for (const a of search.found) reveal(r.state, scene.id, a);
      r.message = search.lines.join(' ');
      if (actor.kind === 'pc' && !activeEncounter(r.state, scene.id)) { const a = alertOf(r.state, scene.id); r.state.sceneAlert = { ...(r.state.sceneAlert ?? {}), [scene.id]: { ...a, heard: [...(a.heard ?? []).filter((h) => h.by !== actor.tokenId || !search.heard.some((x) => x.from === h.from)), ...search.heard].slice(-60) } }; }
    }
    if (r.ok && r.message) logCombat(r.state, scene.id, r.message);
    if (r.ok) pushFx(r.state, scene.id, [{ kind: 'act', from: actorOf(actor), to: actorOf(actor), label: STANDARD_ACTIONS.find((a) => a.id === v.act)?.label ?? String(v.act), element: 'arcane' }]);
    return r;
  });
}

/** Hasted: one extra limited action per turn (APEX 1.6). */
const hasted = (state: GameState, sceneId: string, actor: string) => effectsOf(state, sceneId, actor).some((e) => e.key === 'haste');

const CONCENTRATION_SPELLS = new Set(['bless', 'bane', 'shield of faith', "hunter's mark", 'hex', 'hold person', 'hold monster', 'faerie fire', 'web', 'entangle', 'invisibility', 'blur', 'tasha’s hideous laughter', 'barkskin', 'haste', 'stoneskin', 'greater invisibility', 'heroism', 'divine favor', 'fly']);

/** A saving throw with everything on it (Bless, Bane, Mind Sliver …). */
export async function rollSave(ctx: Ctx, who: Side, ability: AbilityKey, extra = 0, /** APEX 4.4 – against what: peoples and feats know better */ about: { magic?: boolean; poison?: boolean; condition?: string } = {}): Promise<{ total: number; text: string; d20: number }> {
  const born = who.kind === 'pc' ? await traitsAt(ctx, who.tokenId) : null, why = born?.save(ability, about) ?? null, one = () => { const n = die(20); return born?.lucky && n === 1 ? die(20) : n; }, first = one(), d = why ? Math.max(first, one()) : first;
  const b = (await saveOf(ctx, who, ability)) + extra, fx = effectsOf(ctx.state!, ctx.sceneId!, actorOf(who)).filter((e) => e.mods.saveDie);
  const dice = fx.map((e) => ({ name: e.name.replace(/ \(.*/, ''), n: rollBonusDie(e.mods.saveDie!, die) })), total = d + b + dice.reduce((n, x) => n + x.n, 0);
  return { total, d20: d, text: `${ability.toUpperCase()} save d20 ${d}${why ? ` (advantage: ${why})` : ''} ${b >= 0 ? '+' : '−'} ${Math.abs(b)}${dice.map((x) => ` ${x.n >= 0 ? '+' : '−'} ${Math.abs(x.n)} ${x.name}`).join('')} = ${total}` };
}
/** APEX 4.4 – what blood and feats do for this character; a beast's body (Wild Shape) keeps only what the mind has. */
export async function traitsAt(ctx: Ctx, tokenId: string): Promise<Traits> { return traitsOf(await sheetOf(ctx, tokenId)); }
/** Saving throw bonus of any creature on the scene. */
async function saveOf(ctx: Ctx, who: Side, ability: AbilityKey): Promise<number> {
  if (who.kind === 'pc') return pcSaveBonus(await gearOf(ctx, who.tokenId), ability);
  const e = enemiesOf(ctx.state!, ctx.sceneId!).find((x) => x.id === who.id);
  return e?.saves?.[ability] ?? (e?.abilities ? Math.floor((e.abilities[ability] - 10) / 2) : 0);
}

/**
 * Cast a spell: a known (prepared or cantrip) spell with a slot of its level or higher (spent on the server).
 * Attack spells roll vs AC (one roll per ray/beam), Magic Missile hits automatically, saving-throw spells roll for
 * every target, areas hit everyone inside, healing heals, buffs/conditions/marks become effects – concentration
 * spells start concentration (ending the previous one).
 */
export async function castRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>, held?: ReadiedAction): Promise<SceneResult> {
  if (typeof v.tokenId !== 'string' || typeof v.spellId !== 'string' || !Number.isSafeInteger(v.slotLevel)) return { status: 400, body: { error: 'Invalid spell.' } };
  const myId: string = v.tokenId;
  const caster: Side = { kind: 'pc', tokenId: myId };
  const casterActor = actorOf(caster);
  if (!controls(user, caster)) return { status: 403, body: { error: 'This is not your character.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  const map = parseMap(scene.published_metadata);
  if (!map?.hex) return { status: 400, body: { error: 'Spells are cast on hex maps.' } };
  if (!held) await turnLuck(user, repo, scene.id);
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  if (!ctx.state?.tokens[myId]) return { status: 404, body: { error: 'Character unavailable.' } };
  if (incapacitated(ctx.state, scene.id, casterActor)) return { status: 409, body: { error: 'Incapacitated creatures cannot cast spells.' } };
  const row = await repo.loadSheet(user.campaignId, myId);
  let sheet = await sheetOf(ctx, myId);
  if (sheet.wildShape) return { status: 409, body: { error: `No spellcasting in Wild Shape (${sheet.wildShape.formName}).` } };
  const lvl = characterLevel(sheet);
  // APEX 4.1 – the spell inside a wand or another artifact: its own level and numbers, a charge instead of a slot
  const wonder = typeof v.itemId === 'string' ? castsOf(ctx.state.tokens[myId]).find((x) => x.item.id === v.itemId) : undefined, inside = wonder?.def.casts;
  if (v.itemId !== undefined && !inside) return { status: 422, body: { error: 'Hold or wear the item to use it.' } };
  if (wonder && !wonder.left) return { status: 422, body: { error: `${wonder.item.name} has no charge left – a long rest brings them back.` } };
  if (inside) { v = { ...v, spellId: `item-${wonder!.item.id}`, slotLevel: inside.level }; sheet = { ...sheet, spells: [itemSpell(`item-${wonder!.item.id}`, inside.spell, inside.level)], resources: [{ id: 'charge', name: `Spell slots (level ${inside.level})`, current: 1, max: 1 }] as never }; }
  // a readied spell already paid its slot when it was readied; APEX 3.4: so did one that still runs (Spiritual Weapon,
  // Moonbeam …), and the Stone of Jordan pays the first one of every fight
  const wanted = sheet.spells.find((x) => x.id === v.spellId), running = wanted && spellEffectOf(wanted)?.repeat ? effectsOf(ctx.state, scene.id, casterActor).find((e) => e.key === `again-${spellKey(wanted.name)}`) : undefined;
  const powers = powersOf(ctx.state.tokens[myId]), fight = activeEncounter(ctx.state, scene.id)?.id;
  const gift = !held && !running && !!powers.freeSpell && !!fight && (v.slotLevel as number) > 0 && ctx.state.sceneUsed?.[scene.id]?.[`${myId}:freeSpell`] !== fight && spellSlots(sheet).some((x) => x.level === v.slotLevel);
  if (running) v = { ...v, slotLevel: running.value ?? v.slotLevel };
  // APEX 4.8 – Spellslinging: this turn one spell up to this level needs no slot
  const mana = !held && !running && !inside && !gift && (v.slotLevel as number) > 0 && spellSlots(sheet).length > 0 && (v.slotLevel as number) <= (budgetOf(activeEncounter(ctx.state, scene.id), casterActor).slung ?? 0);
  // APEX 4.4 – a spell of blood or a feat: once per rest without a slot, before any slot is touched
  const born = !held && !running && !inside && wanted && wanted.level > 0 && v.slotLevel === wanted.level ? innateLeft(sheet, wanted.name) : null;
  const free = !!held || !!running || gift || mana || !!inside || !!born;
  const plan = planSpell(free ? { ...sheet, resources: [...sheet.resources.map((x) => (/slot/i.test(x.name) ? { ...x, current: Math.max(1, x.current) } : x)), ...(born && !spellSlots(sheet).some((x) => x.level === wanted!.level) ? [{ id: 'innate', name: `Spell slots (level ${wanted!.level})`, current: 1, max: 1 }] : [])] } : sheet, v.spellId as string, v.slotLevel as number, lvl);
  if ('error' in plan) return { status: 422, body: { error: plan.error } };
  const def = spellEffectOf(plan.spell);
  const figures = await battleFigures(ctx, scene.id, map);
  const me = positionOf(figures, caster);
  // targets: `targets` (several, repeats allowed for rays), or `target`
  const rawTargets = Array.isArray(v.targets) ? (v.targets as unknown[]).slice(0, 12) : v.target ? [v.target] : [];
  const targets: Side[] = [];
  for (const t of rawTargets) { const sd = sideOf(t); if (!sd) return { status: 400, body: { error: 'Invalid target.' } }; targets.push(sd); }
  const count = def ? spellCount(def, plan.spell.level, plan.slotLevel || plan.spell.level, lvl) : 1;
  if (def && targets.length > count) return { status: 422, body: { error: `${plan.spell.name} affects at most ${count} target${count > 1 ? 's' : ''} at this level.` } };
  const there = targets.map((t) => positionOf(figures, t));
  if (there.some((f) => !f || f.down)) return { status: 404, body: { error: 'Target not on the map.' } };
  const aim = v.point as { x?: unknown; y?: unknown; alt?: unknown } | undefined;
  // APEX 1.9: the point may lie in the air (a Fireball's centre `alt` feet above the ground there)
  const pointAlt = aim && typeof aim.alt === 'number' && Number.isFinite(aim.alt) ? Math.max(0, Math.min(MAX_ALTITUDE_FT, Math.round(aim.alt / 5) * 5)) : 0;
  const point = aim && typeof aim.x === 'number' && typeof aim.y === 'number' ? pointOn(map, me, { x: aim.x, y: aim.y }, pointAlt) : null;
  if (me && point && plan.rangeFt !== null && !/^self/i.test(plan.spell.range.trim()) && feetBetween(map)(me, point) > plan.rangeFt) return { status: 422, body: { error: `That point is out of range (${plan.spell.name}: ${plan.rangeFt} ft).` } };
  if (me && plan.rangeFt !== null) for (const f of there) {
    const reach = inReach(map, me, f!, Math.max(5, plan.rangeFt));
    if (!reach.ok) return { status: 422, body: { error: `${f!.name} is out of range or not in line of sight (${reach.distanceFt} ft, ${plan.spell.name}: ${plan.rangeFt} ft).` } };
  }
  const kind = held || plan.reaction ? 'reaction' : plan.bonusAction ? 'bonus' : 'action';
  const pre = useEconomy(activeEncounter(structuredClone(ctx.state), scene.id), casterActor, kind, { gm: user.role === 'gm' });
  if (pre) return { status: 409, body: { error: pre } };
  // the slot is spent first – a failed sheet write (changed elsewhere) stops the cast
  if (plan.slotLevel && !free) {
    const saved = await repo.saveSheet(user.campaignId, myId, spendSlot(sheet, plan.slotLevel), row?.version ?? 0, user.id);
    if (saved === null) return { status: 409, body: { error: 'The character sheet changed meanwhile – try again.' } };
  }
  if (born) { const next = structuredClone(sheet), r = next.resources.find((x) => x.id === born.id); if (r && (r.max ?? 1) < 90) r.current = Math.max(0, r.current - 1); if ((await repo.saveSheet(user.campaignId, myId, next, row?.version ?? 0, user.id)) === null) return { status: 409, body: { error: 'The character sheet changed meanwhile – try again.' } }; }
  // APEX 3.8 – an enemy caster in sight may break the spell
  const broken = me && activeEncounter(ctx.state, scene.id) ? enemyCounter(ctx, map, figures, me, plan.slotLevel || plan.spell.level, (x) => aiControls(ctx.state!, scene.id, x)) : null;
  if (broken) {
    const line = `${ctx.state.tokens[myId].name} casts ${plan.spell.name} – ${broken.e.name} answers with Counterspell${broken.text}: ${broken.ok ? 'the spell fizzles out' : 'it holds'}.`;
    const said = await mutate(user, repo, (s) => {
      const st = structuredClone(s), e = st.sceneEncounters?.[scene.id]; spendOn(st, scene.id, broken.e.id, `slot${broken.slot}`); useReaction(st, scene.id, broken.e.id);
      if (broken.ok) { const err = useEconomy(e?.status === 'active' ? e : null, casterActor, kind, { gm: user.role === 'gm' }); if (err) return { ok: false, error: err }; if (held) consumeReady(st, scene.id, casterActor); if (e) e.version++; }
      pushFx(st, scene.id, [{ kind: 'act', from: casterActor, to: casterActor, label: `✨ ${plan.spell.name}`, element: elementOf(plan.spell.name, true) }, { kind: broken.ok ? 'debuff' : 'resist', from: npcActor(broken.e.id), to: casterActor, label: broken.ok ? 'Countered!' : 'Counterspell fails', element: 'force', ranged: true }]);
      logCombat(st, scene.id, line); return { ok: true, state: st, message: line };
    });
    if (said.status !== 200 || broken.ok) return said;
  }
  const eff = effectiveStats(sheet, ctx.state.tokens[myId], itemRulesOf(ctx.state));
  const nums = spellNumbers(await gearOf(ctx, myId));
  const bonus = inside?.attack ?? (nums.attack ?? 0) + eff.derived.bonuses.spellAttack.value;
  const dc = inside?.dc ?? (nums.dc !== null ? nums.dc + eff.derived.bonuses.spellDc.value : null);
  const casterName = ctx.state.tokens[myId].name;
  const slotText = inside ? '' : born ? ' (innate, no slot)' : plan.slotLevel ? ` (${ordinal(plan.slotLevel)}-level slot${plan.slotLevel > plan.spell.level ? ', upcast' : ''})` : ' (cantrip)';
  const conc = !running && (plan.spell.concentration || CONCENTRATION_SPELLS.has(plan.spell.name.trim().toLowerCase()));
  const lines: string[] = [`${casterName} casts ${plan.spell.name}${slotText}${held ? ' – readied, with the reaction' : ''}${conc ? ' – concentration' : ''}${running ? ' – it still runs, no slot' : gift ? ` – no slot (${powers.names.join(', ')})` : mana ? ' – from worn mana' : inside ? ` from the ${wonder!.item.name}` : ''}.`];
  const steps: Array<(st: GameState) => GameState> = [];
  // One charge per failed control save, committed alongside the spell.
  const reserved = new Map<string, number>();
  const resistControl = (target: Side) => {
    if (target.kind !== 'npc') return false;
    const foe = enemiesOf(ctx.state!, scene.id).find(x => x.id === target.id);
    const used = reserved.get(target.id) ?? 0;
    if (!foe || (foe.legendarySaves ?? 0) <= used) return false;
    reserved.set(target.id, used + 1);
    lines.push(`${foe.name} uses Legendary Resistance (${foe.legendarySaves! - used - 1} left).`);
    steps.push(st => {
      const current = enemiesOf(st, scene.id).find(x => x.id === target.id);
      if (current?.legendarySaves) current.legendarySaves--;
      return st;
    });
    return true;
  };
  const raw = plan.damage ? parseDamage(plan.damage) : null, dmg = raw && powers.spellDamage ? { ...raw, mod: raw.mod + powers.spellDamage } : raw, element = /[a-z]+$/.exec(plan.damage ?? '')?.[0];
  const area = parseArea(`${plan.spell.range} ${plan.spell.description}`);
  const heal = spellHealing(plan.spell, plan.slotLevel || plan.spell.level);
  const source = { actor: casterActor, name: casterName, spell: plan.spell.name, concentration: conc };
  const spellMod = (nums.attack ?? 0) - (Number(/[+-]?\d+/.exec(sheet.combat.find((c) => /proficiency/i.test(c.label))?.value ?? '')?.[0]) || 2);
  let blown = null as { keys: Set<string>; total: number; type: string } | null;
  const upcast = Math.max(0, (plan.slotLevel || plan.spell.level) - plan.spell.level);
  /** Numbers that depend on the caster or the slot: Heroism's temporary HP, Aid's hit points. */
  const modsOf = (m: EffectMods = {}): EffectMods => ({ ...m, ...(m.tempHpTurn === -1 ? { tempHpTurn: Math.max(1, spellMod) } : {}), ...(m.maxHp ? { maxHp: m.maxHp + (def?.maxHpPerSlot ?? 0) * upcast } : {}) });
  const makeEffect = (d: NonNullable<NonNullable<typeof def>['effect']>) => (d.condition ? { ...conditionEffect(d.condition, source, () => `fx-${crypto.randomUUID().slice(0, 8)}`), name: d.name } : { id: `fx-${crypto.randomUUID().slice(0, 8)}`, name: d.mods?.maxHp ? `${d.name} (+${modsOf(d.mods).maxHp} max HP)` : d.name, key: d.key, mods: modsOf(d.mods), source, ...(d.untilStartOfCaster ? { untilStartOf: casterActor } : {}), ...(d.turns ? { turns: d.turns } : {}) });
  /** Effect with an optional saving throw for one creature. */
  const affect = async (who: Side, name: string) => {
    if (!def?.effect) return;
    if (def.save && dc !== null) {
      const r = await rollSave(ctx, who, def.save), ok = r.total >= dc || resistControl(who);
      lines.push(`${name}: ${r.text} vs DC ${dc} → ${ok ? 'resists' : `${def.effect.name}`}.`);
      if (ok && r.total >= dc && who.kind === 'npc') made.push({ npcId: who.id, d20: r.d20, total: r.total, dc, extra: 0, effects: [makeEffect(def.effect)] });
      if (ok) { steps.push((st) => { pushFx(st, scene.id, [{ kind: 'resist', from: casterActor, to: actorOf(who), label: plan.spell.name, element: elementOf(plan.spell.name, true), ranged: true }]); return st; }); return; }
    } else lines.push(`${name}: ${def.effect.name}.`);
    steps.push((st) => { pushFx(st, scene.id, [{ kind: def.targeting === 'enemy' || def.targeting === 'point' ? 'debuff' : 'buff', from: casterActor, to: actorOf(who), label: def.effect!.name, element: def.targeting === 'enemy' || def.targeting === 'point' ? elementOf(plan.spell.name, true) : 'radiant', ranged: true }]); return st; });
    // APEX 4.5 – Mage Armor on a character lives on the sheet: it comes along to every map, until the long rest
    if (def.effect.key === 'mage-armor' && who.kind === 'pc') { for (let i = 0; i < 4; i++) { const row = await repo.loadSheet(user.campaignId, who.tokenId); if (!row) break; if ((await repo.saveSheet(user.campaignId, who.tokenId, withMageArmor(parseStoredSheet(row.data), plan.spell.id), row.version, user.id)) !== null) return; } }
    const fx = makeEffect(def.effect);
    steps.push((st) => { addEffect(st, scene.id, actorOf(who), fx); return st; });
  };

  /** Buffs and support (APEX 1.5): the effect, temporary hit points, ending a condition. */
  const support = async (who: Side, name: string) => {
    const had = def?.effect ? effectsOf(ctx.state!, scene.id, actorOf(who)).some((x) => x.key === def.effect!.key) : false;
    // Aid on a creature that already has it: nothing changes (it does not stack)
    if (def?.effect && !(had && def.effect.mods?.maxHp)) await affect(who, name);
    // Aid: maximum and current hit points rise (once – a second Aid does not stack)
    const raise = def?.effect?.mods?.maxHp ? modsOf(def.effect.mods).maxHp! : 0;
    if (raise && !had) {
      if (who.kind === 'pc') {
        const trow = await repo.loadSheet(user.campaignId, who.tokenId);
        const ts = structuredClone(await sheetOf(ctx, who.tokenId));
        if (ts.hitPoints) { ts.hitPoints.max += raise; ts.hitPoints.current += raise; await repo.saveSheet(user.campaignId, who.tokenId, ts, trow?.version ?? 0, user.id); }
        lines.push(`${name}: hit point maximum +${raise}${ts.hitPoints ? ` (${ts.hitPoints.current}/${ts.hitPoints.max} HP)` : ''}.`);
      } else {
        lines.push(`${name}: hit point maximum +${raise}.`);
        steps.push((st) => { const en = enemiesOf(st, scene.id).find((x) => x.id === who.id); if (en) { en.maxHp += raise; en.hp += raise; } return st; });
      }
    } else if (raise) lines.push(`(${name} already has ${def!.effect!.name} – it does not stack.)`);
    if (def?.tempHp) {
      const base = def.tempHp.amount === 'mod' ? Math.max(1, spellMod) : (() => { const d = parseDamage(def.tempHp!.amount); return d ? rollDice(d).total : Number(def.tempHp!.amount) || 0; })();
      const amount = base + (def.tempHp.perSlot ?? 0) * Math.max(0, (plan.slotLevel || plan.spell.level) - plan.spell.level);
      if (who.kind === 'pc') {
        const trow = await repo.loadSheet(user.campaignId, who.tokenId);
        const ts = await sheetOf(ctx, who.tokenId);
        const r = setTempHp(ts, 'grant', amount);
        if (r.ok) await repo.saveSheet(user.campaignId, who.tokenId, r.sheet, trow?.version ?? 0, user.id);
        steps.push((st) => { pushFx(st, scene.id, [{ kind: 'buff', from: casterActor, to: actorOf(who), amount, label: 'temp HP', element: 'force', ranged: true }]); return st; });
      lines.push(`${name} gains ${amount} temporary hit points${r.ok ? ` (temporary HP ${r.sheet.hitPoints?.temp})` : ' (apply by hand)'}.`);
      } else { lines.push(`${name} gains ${amount} temporary hit points.`); steps.push((st) => { grantEnemyTempHp(st, scene.id, who.id, amount); return st; }); }
    }
    if (def?.removes) {
      const actor = actorOf(who);
      const found = effectsOf(ctx.state!, scene.id, actor).find((x) => (def.removes as string[]).includes(x.key));
      if (found) { lines.push(`${name} is no longer ${found.key}.`); steps.push((st) => { removeEffect(st, scene.id, actor, found.id); return st; }); }
      else lines.push(`${name}: no condition this spell ends (${def.removes.join(', ')}).`);
    }
  };

  /** Damage on one creature (saves were rolled before). */
  const made: MadeSave[] = [];
  const hurtOne = async (t: Side, amount: number): Promise<string> => {
    const n = energyHalved(ctx.state!, scene.id, actorOf(t), element, amount);
    if (n <= 0) return ' no damage';
    const hp = t.kind === 'pc' ? await damagePc(user, repo, ctx, t.tokenId, n, { type: element }) : '', c = await concentrationCheck(ctx, actorOf(t), n);
    if (t.kind === 'npc') steps.push((st) => { const u = updateEnemy(st, scene.id, t.id, { hpDelta: -n }); return u.ok ? u.state : st; });
    steps.push((st) => { pushFx(st, scene.id, [{ kind: 'hit', from: casterActor, to: actorOf(t), amount: n, label: plan.spell.name, element: elementOf(`${element ?? ''} ${plan.spell.name}`, true), ranged: true }]); if (c?.broken) endConcentration(st, scene.id, actorOf(t)); return st; });
    return ` ${n} ${element ?? ''} damage${hp}${c?.text ?? ''}`.replace('  ', ' ');
  };
  const rider = (t: Side) => { if (!def?.effect) return; const fx = makeEffect(def.effect); lines.push(`${positionOf(figures, t)?.name ?? 'Target'}: ${def.effect.name}.`); steps.push((st) => { addEffect(st, scene.id, actorOf(t), fx); return st; }); };
  const npcOf = (t: Side) => (t.kind === 'npc' ? enemiesOf(ctx.state!, scene.id).find((x) => x.id === t.id) : undefined);
  const hpNow = async (t: Side) => npcOf(t)?.hp ?? (t.kind === 'pc' ? (await sheetOf(ctx, t.tokenId)).hitPoints?.current ?? 0 : 0);

  if (def?.teleport) {
    if (!point) return { status: 422, body: { error: `Choose where ${plan.spell.name} takes you.` } };
    if (me && feetBetween(map)(me, point) > def.teleport) return { status: 422, body: { error: `${plan.spell.name} reaches ${def.teleport} ft.` } };
    const goal = hexKeyAt(map, point);
    if (!passable(map, hexAt(map, point)) || figures.some((f) => !f.down && hexKeyAt(map, f) === goal)) return { status: 422, body: { error: 'There is no room to appear there.' } };
    const go = await placePc(user, repo, scene.id, myId, { x: point.x, y: point.y });
    if (go.status !== 200) return go;
    lines.push(`${casterName} vanishes and appears ${me ? feetBetween(map)(me, point) : ''} ft away.`);
    steps.push((st) => { { const here = st.sceneAltitude?.[scene.id]?.[casterActor]?.floor ?? 0; setAltitude(st, scene.id, casterActor, here, undefined, here); } pushFx(st, scene.id, [{ kind: 'buff', from: casterActor, to: casterActor, label: plan.spell.name, element: 'force' }]); return st; });
  } else if (def?.summon) {
    if (!point) return { status: 422, body: { error: `Choose where ${def.summon.name} appears.` } };
    const call = callUp(ctx.state, scene.id, map, figures, point, def.summon, { actor: casterActor, spell: plan.spell.name, conc }, plan.slotLevel || plan.spell.level, bonus); if (typeof call === 'string') return { status: 422, body: { error: call } };
    lines.push(call.text); steps.push(call.apply);
  } else if (def?.transfer) {
    if (!targets.length || targets[0].kind !== 'pc' || targets[0].tokenId === myId) return { status: 422, body: { error: `Choose a friend for ${plan.spell.name}.` } };
    const lost = Array.from({ length: 1 + (def.transfer.perSlot ? upcast : 0) }, (_, i) => rollDice(parseDamage(i ? def.transfer!.perSlot! : def.transfer!.dice)!).total).reduce((x, y) => x + y, 0), n = lost * def.transfer.times, t = targets[0], said = await damagePc(user, repo, ctx, myId, lost, { type: 'necrotic' }), hp = await healPc(user, repo, ctx, t.tokenId, n);
    lines.push(`${casterName} gives ${lost} hit points${said}; ${positionOf(figures, t)!.name} regains ${n}${hp}.`);
    steps.push((st) => { pushFx(st, scene.id, [{ kind: 'hit', from: casterActor, to: casterActor, amount: lost, label: plan.spell.name, element: 'necrotic' }, { kind: 'heal', from: casterActor, to: actorOf(t), amount: n, label: plan.spell.name, element: 'heal', ranged: true }]); return st; });
  } else if (def?.light) {
    steps.push((st) => { const r = setCarriedLight(st, scene.id, myId, true); return r.ok ? structuredClone(r.state) : st; });
    lines.push(`${casterName} sheds light.`);
  } else if (def?.pool) {
    if (!area || !point || !me) return { status: 422, body: { error: `Choose the area of ${plan.spell.name}.` } };
    let left = rollDice(parseDamage(def.pool)!).total + (def.poolPerSlot ? Array.from({ length: upcast }, () => rollDice(parseDamage(def.poolPerSlot!)!).total).reduce((x, y) => x + y, 0) : 0);
    const zone = areaOn(map, me, point, area), inside = figures.filter((f) => !f.down && f !== me && zone.has(f)), pool = left;
    const withHp = await Promise.all(inside.map(async (f) => { const t: Side = f.kind === 'pc' ? { kind: 'pc', tokenId: f.id } : { kind: 'npc', id: f.id }; return { f, t, hp: await hpNow(t), undead: /undead|construct/i.test(statBlock(ctx.state!, npcOf(t)?.templateId ?? '')?.type ?? '') }; }));
    lines.push(`It overcomes up to ${pool} hit points.`);
    for (const x of withHp.filter((y) => !y.undead).sort((p1, p2) => p1.hp - p2.hp)) { if (x.hp > left) break; left -= x.hp; rider(x.t); }
  } else if (def?.hpAtMost) {
    if (!targets.length) return { status: 422, body: { error: `Choose a target for ${plan.spell.name}.` } };
    for (const t of targets) {
      const tname = positionOf(figures, t)!.name;
      if ((await hpNow(t)) > def.hpAtMost) { lines.push(`${tname} has more than ${def.hpAtMost} hit points – no effect.`); continue; }
      if (!def.slays) { rider(t); continue; }
      const n = await hpNow(t); lines.push(`${tname} dies.`);
      if (t.kind === 'pc') await damagePc(user, repo, ctx, t.tokenId, n + 1000); else steps.push((st) => { const w = updateEnemy(st, scene.id, t.id, { hpDelta: -(n + 1000) }); return w.ok ? w.state : st; });
    }
  } else if (def?.dispels) {
    if (!targets.length) return { status: 422, body: { error: `Choose a target for ${plan.spell.name}.` } };
    for (const t of targets) {
      const tname = positionOf(figures, t)!.name, act = actorOf(t), gone = effectsOf(ctx.state, scene.id, act).filter((x) => x.source?.spell), c = concentrationOf(ctx.state, scene.id, act);
      lines.push(gone.length || c ? `${tname}: ${[...gone.map((x) => x.name), ...(c ? [`concentration on ${c.spell}`] : [])].join(', ')} ends.` : `${tname}: no spell to end.`);
      steps.push((st) => { for (const x of gone) removeEffect(st, scene.id, act, x.id); endConcentration(st, scene.id, act); return st; });
    }
  } else if (def?.healFlat || def?.revives) {
    for (const t of targets.length ? targets : [caster]) {
      const tname = nameOf(ctx.state, scene.id, t), n = def.revives ?? def.healFlat! + (def.healFlatPerSlot ?? 0) * upcast;
      if (def.revives && (await hpNow(t)) > 0) { lines.push(`${tname} is not dying.`); continue; }
      const hp = t.kind === 'pc' ? await healPc(user, repo, ctx, t.tokenId, n, false, !!def.revives) : '';
      if (def.revives && t.kind === 'pc') { const id = t.tokenId; steps.push((st) => { wake(st, scene.id, id); return st; }); }
      if (t.kind === 'npc') steps.push((st) => { const w = updateEnemy(st, scene.id, t.id, { hpDelta: n }); return w.ok ? w.state : st; });
      lines.push(def.revives ? `${tname} comes back${hp}.` : `${tname} is healed${hp}.`);
      steps.push((st) => { pushFx(st, scene.id, [{ kind: 'heal', from: casterActor, to: actorOf(t), ...(n < 900 ? { amount: n } : {}), label: plan.spell.name, element: 'heal', ranged: true }]); for (const x of effectsOf(st, scene.id, actorOf(t)).filter((y) => (def.removes as string[] | undefined)?.includes(y.key))) removeEffect(st, scene.id, actorOf(t), x.id); return st; });
    }
  } else if (def?.projectiles) {
    // several rays / darts / beams – each is its own attack (or hits automatically)
    if (!targets.length) return { status: 422, body: { error: `Choose up to ${count} target${count > 1 ? 's' : ''} for the ${def.projectiles.label}s.` } };
    const list = targets.length === count ? targets : Array.from({ length: count }, (_, i) => targets[i % targets.length]);
    const pd = parseDamage(def.projectiles.damage)!;
    for (const [i, t] of list.entries()) {
      const tname = positionOf(figures, t)!.name;
      if (def.projectiles.autoHit) {
        const r = rollDice(pd);
        const dmgText = t.kind === 'pc' ? await damagePc(user, repo, ctx, t.tokenId, r.total, { type: plan.damage ?? '' }) : '';
        const c = await concentrationCheck(ctx, actorOf(t), r.total);
        lines.push(`${def.projectiles.label} ${i + 1} → ${tname}: ${r.total} damage${dmgText}.${c?.text ?? ''}`);
        if (t.kind === 'npc') steps.push((st) => { const u = updateEnemy(st, scene.id, t.id, { hpDelta: -r.total }); return u.ok ? u.state : st; });
        steps.push((st) => { pushFx(st, scene.id, [{ kind: 'hit', from: casterActor, to: actorOf(t), amount: r.total, label: plan.spell.name, element: elementOf(`${def.projectiles!.damage} ${plan.spell.name}`, true), ranged: true }]); return st; });
        if (c?.broken) steps.push((st) => { endConcentration(st, scene.id, actorOf(t)); return st; });
      } else {
        const tf = positionOf(figures, t)!;
        const mods = attackMods(ctx.state, scene.id, { attacker: casterActor, target: actorOf(t), melee: false, distanceFt: me ? feetBetween(map)(me, tf) : 30, manual: v.adv === 'adv' || v.adv === 'dis' ? v.adv : undefined });
        const r = await rollAgainst(user, repo, ctx, casterName, { name: `${plan.spell.name} (${def.projectiles.label} ${i + 1})`, bonus, damage: pd, reachFt: 5, kind: 'spell', damageType: /[a-z]+$/.exec(plan.damage ?? '')?.[0] }, t, '', { mode: mods.mode, reasons: mods.reasons, toHitDice: mods.toHitDice, attacker: caster, quiet: true, cover: coverFor(map, figures, me ?? null, positionOf(figures, t)!) });
        if (typeof r === 'string') return { status: 404, body: { error: r } };
        lines.push(r.text);
        steps.push((st) => r.apply(st));
      }
    }
  } else if (heal) {
    const who = targets.length ? targets : [caster];
    const mod = (nums.attack ?? 0) - (Number(/[+-]?\d+/.exec(sheet.combat.find((c) => /proficiency/i.test(c.label))?.value ?? '')?.[0]) || 2);
    for (const t of who.slice(0, count)) {
      const r = rollDice(parseDamage(heal.dice)!);
      const amount = Math.max(1, r.total + (heal.addMod ? mod : 0));
      const tname = positionOf(figures, t)?.name ?? casterName;
      if (t.kind === 'pc') {
        const healed = await healPc(user, repo, ctx, t.tokenId, amount);
        steps.push((st) => { pushFx(st, scene.id, [{ kind: 'heal', from: casterActor, to: actorOf(t), amount, label: plan.spell.name, element: 'heal', ranged: true }]); return st; });
        lines.push(`${tname} regains ${amount} hit points${healed}.`);
      } else {
        lines.push(`${tname} regains ${amount} hit points.`);
        steps.push((st) => { pushFx(st, scene.id, [{ kind: 'heal', from: casterActor, to: actorOf(t), amount, label: plan.spell.name, element: 'heal', ranged: true }]); return st; });
        steps.push((st) => { const u = updateEnemy(st, scene.id, t.id, { hpDelta: amount }); return u.ok ? u.state : st; });
      }
    }
  } else if (def && def.targeting === 'self' && (def.effect || def.tempHp || def.removes)) {
    await support(caster, casterName);
  } else if (def?.effect && def.targeting === 'point' && area && point && me && !(plan.mode === 'save' && dmg && dc !== null)) {
    const zone = areaOn(map, me, point, area);
    const inside = figures.filter((f) => !f.down && zone.has(f));
    lines.push(`${area.sizeFt}-ft ${area.shape}: ${inside.length ? inside.map((f) => f.name).join(', ') : 'nobody inside'}.`);
    for (const f of inside) await affect(f.kind === 'pc' ? { kind: 'pc', tokenId: f.id } : { kind: 'npc', id: f.id }, f.name);
  } else if (plan.mode === 'save' && dmg && !area && dc !== null) {
    // one damage roll, every target saves (Sacred Flame, Mind Sliver, Blight …)
    if (!targets.length) return { status: 422, body: { error: `Choose ${count > 1 ? `up to ${count} targets` : 'a target'} for ${plan.spell.name}.` } };
    const rolled = rollDice(dmg), ability = (plan.save?.slice(0, 3) ?? 'dex') as AbilityKey;
    for (const t of targets) {
      const tf = positionOf(figures, t)!, r = await rollSave(ctx, t, ability, ability === 'dex' && me ? coverBetween(map, me, tf).ac : 0), ok = r.total >= dc, n = ok ? (plan.half ? Math.floor(rolled.total / 2) : 0) : rolled.total;
      lines.push(`${tf.name}: ${r.text} vs DC ${dc} → ${ok ? 'saves' : 'fails'},${await hurtOne(t, n)}.`);
      if (!n) steps.push((st) => { pushFx(st, scene.id, [{ kind: 'resist', from: casterActor, to: actorOf(t), label: plan.spell.name, element: elementOf(`${element ?? ''} ${plan.spell.name}`, true), ranged: true }]); return st; });
      if (!ok) rider(t);
      else if (t.kind === 'npc') made.push({ npcId: t.id, d20: r.d20, total: r.total, dc, extra: Math.max(0, energyHalved(ctx.state!, scene.id, actorOf(t), element, rolled.total) - energyHalved(ctx.state!, scene.id, actorOf(t), element, n)), element, effects: def?.effect ? [makeEffect(def.effect)] : [] });
    }
  } else if (plan.mode !== 'attack' && def && (def.targeting === 'ally' || def.targeting === 'enemy') && (def.effect || def.tempHp || def.removes)) {
    if (!targets.length) return { status: 422, body: { error: `Choose ${count > 1 ? `up to ${count} targets` : 'a target'} for ${plan.spell.name}.` } };
    if (def.pull && me) { const how = drag(map, figures, targets, me, def.pull); if (how) steps.push((st) => how.apply(st, scene.id)); }
    for (const t of targets) await (def.targeting === 'ally' ? support(t, positionOf(figures, t)!.name) : affect(t, positionOf(figures, t)!.name));
  } else if (area && plan.mode === 'save' && point && me && dc !== null) {
    // area damage spell aimed at a point: every creature in the area saves, damage is applied
    const r = await resolveArea(user, repo, ctx, map, me, point, { name: `${plan.spell.name}${slotText}`, area, save: (plan.save?.slice(0, 3) ?? 'dex') as AbilityKey, dc, damage: plan.damage ?? '0', damageType: element ?? '', source: casterName, none: !!dmg && !plan.half, sourceActor: casterActor, ...(powers.spellDamage && dmg ? { plus: powers.spellDamage } : {}) });
    lines.splice(0, lines.length, ...r.lines);
    blown = { keys: r.keys, total: r.total, type: element ?? '' };
    steps.push((st) => r.apply(st, true));
    if (def?.effect) for (const t of r.failed) rider(t);
    made.push(...r.made.map((m) => ({ ...m, effects: def?.effect ? [...m.effects, makeEffect(def.effect)] : m.effects })));
    if (def?.pull) { const how = drag(map, figures, r.failed, area.shape === 'line' || area.shape === 'cone' ? me : point, def.pull); if (how) { lines.push(how.text); steps.push((st) => how.apply(st, scene.id)); } }
  } else if (plan.mode === 'attack' && targets[0] && nums.attack !== null && dmg) {
    const tf = positionOf(figures, targets[0])!;
    const mods = attackMods(ctx.state, scene.id, { attacker: casterActor, target: actorOf(targets[0]), melee: /melee spell attack/i.test(plan.spell.description), distanceFt: me ? feetBetween(map)(me, tf) : 30, hostileAdjacent: !!me && figures.some((f) => !f.down && f.side !== 'party' && feetBetween(map)(f, me) <= 5), manual: v.adv === 'adv' || v.adv === 'dis' ? v.adv : undefined });
    const r = await rollAgainst(user, repo, ctx, casterName, { name: plan.spell.name, bonus, damage: dmg, reachFt: 5, kind: 'spell', damageType: /[a-z]+$/.exec(plan.damage ?? '')?.[0] }, targets[0], slotText, { mode: mods.mode, reasons: mods.reasons, toHitDice: mods.toHitDice, attacker: caster, quiet: true, cover: coverFor(map, figures, me ?? null, positionOf(figures, targets[0])!) });
    if (typeof r === 'string') return { status: 404, body: { error: r } };
    lines.splice(0, lines.length, r.text);
    steps.push((st) => r.apply(st));
    if (r.hit) rider(targets[0]);
    if (r.hit && def?.drain) { const n = Math.floor((r.damage ?? 0) / 2); if (n) lines.push(`${casterName} regains ${n} hit points${await healPc(user, repo, ctx, myId, n, true)}.`); }
  } else {
    if (plan.mode === 'attack' && nums.attack === null) return { status: 422, body: { error: 'No spell attack bonus on the character sheet.' } };
    if (plan.mode !== 'utility' && !targets.length && !point) return { status: 422, body: { error: area ? `Choose where to aim ${plan.spell.name}.` : `Choose a target for ${plan.spell.name}.` } };
    // a condition the text names, on a failed save
    const named = plan.mode === 'save' && dc !== null ? (CONDITIONS as string[]).find((c) => new RegExp(`(?:be|is|becomes?|are|knocked|fall(?:s)?) ${c}\\b`, 'i').test(plan.spell.description)) as ConditionId | undefined : undefined;
    const inside = area && point && me ? (() => { const zone = areaOn(map, me, point, area); return figures.filter((f) => !f.down && zone.has(f)).map((f): Side => (f.kind === 'pc' ? { kind: 'pc', tokenId: f.id } : { kind: 'npc', id: f.id })); })() : targets;
    if (named) for (const t of inside) {
      const r = await rollSave(ctx, t, (plan.save?.slice(0, 3) ?? 'wis') as AbilityKey), ok = r.total >= dc! || resistControl(t);
      lines.push(`${nameOf(ctx.state, scene.id, t)}: ${r.text} vs DC ${dc} → ${ok ? 'resists' : named}.`);
      const fx = { ...conditionEffect(named, source, () => `fx-${crypto.randomUUID().slice(0, 8)}`), name: `${named[0].toUpperCase()}${named.slice(1)} (${plan.spell.name})` };
      if (ok && r.total >= dc! && t.kind === 'npc') made.push({ npcId: t.id, d20: r.d20, total: r.total, dc: dc!, extra: 0, effects: [fx] });
      if (!ok) { steps.push((st) => { addEffect(st, scene.id, actorOf(t), fx); return st; }); }
    } else {
      // no number to roll: the spell runs, visibly, on its target or the caster
      const on = targets.length ? targets : [caster], fx = { name: plan.spell.name, key: `spell-${spellKey(plan.spell.name)}`, mods: {}, source, ...(conc ? {} : { turns: 10 }) };
      if (targets.length) lines.push(`On ${on.map((t) => nameOf(ctx.state!, scene.id, t)).join(', ')}.`);
      if (!/instant/i.test(plan.spell.duration)) for (const t of on) steps.push((st) => { addEffect(st, scene.id, actorOf(t), { ...fx, id: `fx-${crypto.randomUUID().slice(0, 8)}` }); return st; });
      steps.push((st) => { pushFx(st, scene.id, on.map((t) => ({ kind: 'buff' as const, from: casterActor, to: actorOf(t), label: plan.spell.name, element: 'arcane' as const, ranged: true }))); return st; });
    }
  }
  if (def?.repeat && !running) steps.push((st) => { addEffect(st, scene.id, casterActor, { id: `fx-${crypto.randomUUID().slice(0, 8)}`, name: `${plan.spell.name} – again without a slot`, key: `again-${spellKey(plan.spell.name)}`, mods: {}, value: plan.slotLevel, source, ...(conc ? {} : { turns: 10 }) }); return st; });
  if (mana) steps.push((st) => { const e = st.sceneEncounters?.[scene.id]; if (e?.status === 'active') spend(e, casterActor, { slung: 0 }); return st; });
  if (inside) steps.push((st) => { const i = st.tokens[myId].inventory.find((x) => x.id === wonder!.item.id); if (i) i.used = (i.used ?? 0) + 1; return st; });
  if (gift) steps.push((st) => { markUsed(st, scene.id, `${myId}:freeSpell`, fight!); return st; });
  const text = lines.join(' ');
  // APEX 3.3 – a spell that harms or binds an enemy outside initiative is the first blow
  const calm = !held && !activeEncounter(ctx.state, scene.id), wasHidden = !!hiddenOf(ctx.state, scene.id, casterActor);
  const strain = (st: GameState) => new Map(enemiesOf(st, scene.id).filter((x) => x.side !== 'ally').map((x) => [x.id, x.hp + (x.tempHp ?? 0) - 1000 * effectsOf(st, scene.id, npcActor(x.id)).length]));
  let struck = targets.some((t) => t.kind === 'npc' && ctx.state && enemiesOf(ctx.state, scene.id).some((x) => x.id === t.id && x.side !== 'ally')) && plan.mode !== undefined;
  const second = made.length ? await saveOffers(user, repo, ctx, myId, plan.spell.name, made) : null;
  const done = await mutate(user, repo, (s) => {
    let st = structuredClone(s);
    const e = st.sceneEncounters?.[scene.id];
    const err = useEconomy(e?.status === 'active' ? e : null, casterActor, kind, { gm: user.role === 'gm' });
    if (err) return { ok: false, error: err };
    if (held) {
      if (!st.sceneReadied?.[scene.id]?.[casterActor]) return { ok: false, error: 'Nothing is readied.' };
      consumeReady(st, scene.id, casterActor);
    }
    if (conc) { const old = startConcentration(st, scene.id, casterActor, plan.spell.name); if (old) lines.push(`(${old} ends.)`); }
    if (!plan.reaction && reveal(st, scene.id, casterActor)) lines.push(`${casterName} is no longer hidden.`);
    const fxBefore = fxIds(st, scene.id);
    for (const step of steps) st = step(st);
    wrapCast(st, scene.id, fxBefore, { from: casterActor, spell: { name: plan.spell.name, level: plan.slotLevel || plan.spell.level, cls: casterClass(sheet), targets: targets.map(actorOf), ...(area ? { shape: area.shape } : {}), ...(def?.teleport && me ? { leap: { x: me.x, y: me.y } } : {}) }, element: elementOf(`${element ?? ''} ${plan.spell.name}`, true), ...(point ? { point: { x: point.x, y: point.y } } : {}), ...(area ? { sizeFt: area.sizeFt } : {}) });
    readyOnAttack(st, scene.id, map, figures, casterActor);
    if (second) waitSaves(st, scene.id, second);
    const enc = st.sceneEncounters?.[scene.id];
    if (enc?.status === 'active') { spend(enc, casterActor, { last: 'spell' }); enc.version++; }
    logCombat(st, scene.id, lines.join(' '));
    if (calm) { const was = strain(s); for (const [id, n] of strain(st)) if (n < (was.get(id) ?? n)) struck = true; }
    return { ok: true, state: st, message: text };
  });
  if (done.status === 200 && powers.spellToll && !free && (v.slotLevel as number) > 0) { const said = await pay(user, repo, ctx, myId, powers.spellToll, 'takes its toll'); if (said) (done.body as { message?: string }).message = `${(done.body as { message?: string }).message ?? ''}${said}`; }
  if (done.status === 200 && blown) { const more = await blastThings(user, repo, scene, map, blown.keys, blown.total, blown.type); if (more) (done.body as { message?: string }).message = `${(done.body as { message?: string }).message ?? ''}${more}`; }
  return calm && struck ? opening(user, repo, scene, map, caster, wasHidden, done) : done;
}

function rollDice(d: { count: number; sides: number; mod: number }) {
  const rolls = Array.from({ length: d.count }, () => die(d.sides));
  return { rolls, total: Math.max(0, rolls.reduce((a, b) => a + b, 0) + d.mod) };
}

/**
 * Path check for opportunity attacks (battle map, initiative): where the move must stop because a hostile may
 * react. `points` = start followed by every entered hex. Returns null when the move can run to the end.
 */
/** Characters with the feat Sentinel. */
async function sentinelsOf(ctx: Ctx): Promise<string[]> { const ids = Object.values(ctx.state?.tokens ?? {}).filter((t) => t.kind === 'player').map((t) => t.id), sheets = await Promise.all(ids.map((id) => sheetOf(ctx, id))); return ids.filter((_, i) => !sheets[i].wildShape && traitsOf(sheets[i]).sentinel).map(pcActor); }
export async function planInterruption(repo: Repo, campaignId: string, sceneId: string, map: SceneMap, mover: Side, points: Array<{ x: number; y: number }>, declined: string[] = []): Promise<Interruption | null> {
  const ctx = { ...(await sceneContext(repo, campaignId)), sceneId };
  if (!ctx.state || !activeEncounter(ctx.state, sceneId)) return null;
  // APEX 4.9 – whoever lies dying, is dead or cannot act is not asked
  const st = ctx.state, out = (f: Figure) => f.kind === 'pc' && (!!st.sceneDying?.[sceneId]?.[f.id] || incapacitated(st, sceneId, pcActor(f.id)));
  const figures = (await battleFigures(ctx, sceneId, map)).filter((f) => (f.kind === mover.kind && f.id === (mover.kind === 'pc' ? mover.tokenId : mover.id)) || !out(f));
  const me = positionOf(figures, mover);
  if (!me) return null;
  // APEX 2.9: characters who never want to be asked for an opportunity attack are not offered one
  const never = Object.entries(ctx.state.tokens).filter(([, t]) => offerFor(t.reactionPrefs, 'opportunity') === 'skip').map(([id]) => pcActor(id));
  const leaves = firstOpportunity({ ...me, ...points[0] }, points, figures.filter((f) => f !== me), feetBetween(map), activeEncounter(ctx.state, sceneId), [...declined, ...never], await sentinelsOf(ctx));
  // APEX 3.1: a readied action whose trigger the mover sets off on the way
  const ready = readyOnMove(ctx.state, sceneId, map, me, points, figures, declined);
  return ready && (!leaves || ready.stop <= leaves.stop) ? { ...ready, kind: 'ready', last: ready.stop === points.length - 1 } : leaves && { ...leaves, kind: 'opportunity' };
}
/** Where a move is interrupted, by whom and why. `last`: the mover had arrived anyway (nothing left to continue). */
export interface Interruption { stop: number; reactors: Figure[]; kind: 'opportunity' | 'ready'; last?: boolean }
export const pauseText = (name: string, stop: Interruption) => { const who = stop.reactors.map((r) => r.name).join(', '); return stop.kind === 'ready' ? `${name} ${stop.last ? 'arrives' : 'stops'} – ${who} may use a readied action.` : `${name} stops – ${who} may make an opportunity attack.`; };

/** Stores the offers and the paused move (state write). */
export function registerInterruption(state: GameState, sceneId: string, mover: Side, moverName: string, stopAt: { x: number; y: number }, to: { x: number; y: number }, stop: Interruption, declined: string[], way?: string[]): GameState {
  const st = structuredClone(state);
  const e = activeEncounter(st, sceneId);
  const moveId = `mv-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const target = { kind: mover.kind, id: mover.kind === 'pc' ? mover.tokenId : mover.id, name: moverName };
  const reactors = stop.reactors;
  if (stop.kind === 'ready') {
    addOffers(st, sceneId, reactors.map((r) => readyOffer(st, sceneId, r, target, stopAt, stop.last ? undefined : moveId)));
    logCombat(st, sceneId, `${moverName} sets off a readied action.`);
  } else addOffers(st, sceneId, reactors.map((r) => ({ id: `ro-${crypto.randomUUID().slice(0, 8)}`, kind: 'opportunity' as const, reactor: { kind: r.kind, id: r.id, name: r.name }, target, turnSerial: e?.turnSerial ?? 0, at: now, from: stopAt, moveId })));
  if (stop.last) { if (e) st.sceneEncounters![sceneId].version++; return st; }
  const pending = (st.scenePendingMoves?.[sceneId] ?? []).filter((m) => m.turnSerial === (e?.turnSerial ?? 0));
  st.scenePendingMoves = { ...(st.scenePendingMoves ?? {}), [sceneId]: [...pending, { id: moveId, mover: target, to, declined, turnSerial: e?.turnSerial ?? 0, ...(way?.length ? { way } : {}) }].slice(-10) };
  if (stop.kind === 'opportunity') for (const r of reactors) logCombat(st, sceneId, `${moverName} leaves the reach of ${r.name} – movement paused for an opportunity attack (reaction).`);
  if (e) st.sceneEncounters![sceneId].version++;
  return st;
}

/** A creature with a paused move cannot start another one until the reactions are decided. */
export const pausedMoveOf = (state: GameState, sceneId: string, mover: Side) => (state.scenePendingMoves?.[sceneId] ?? []).find((m) => m.turnSerial === (state.sceneEncounters?.[sceneId]?.turnSerial ?? 0) && m.mover.kind === mover.kind && m.mover.id === (mover.kind === 'pc' ? mover.tokenId : mover.id) && reactionsOf(state, sceneId).some((o) => o.moveId === m.id));

/**
 * The GM moves an NPC along the cheapest path. In initiative only on its own turn and within its speed (Dash
 * doubles it); leaving a hostile's reach pauses the move for an opportunity attack.
 */
export async function moveNpc(user: AuthUser, repo: Repo, scene: Scene, full: SceneMap, npcId: string, at: { x: number; y: number }, declined: string[] = [], alt?: number, careful = false, storey?: unknown): Promise<SceneResult> {
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  const state = ctx.state;
  const npc = state ? enemiesOf(state, scene.id).find((e) => e.id === npcId) : undefined;
  if (!state || !npc || npc.defeated) return { status: 404, body: { error: 'Creature not found.' } };
  const e = activeEncounter(state, scene.id);
  const actor = npcActor(npc.id);
  if (e && !isActiveActor(e, actor)) return { status: 409, body: { error: `Wait for ${npc.name}'s turn – only the creature whose turn it is can move.` } };
  if (pausedMoveOf(state, scene.id, { kind: 'npc', id: npc.id }) && !declined.length) return { status: 409, body: { error: 'Decide the reaction first.' } };
  // APEX 1.9: flying (altitude) and climbing
  const speeds = npcSpeeds(npc, effectsOf(state, scene.id, actor));
  const floor = floorMove(full, npc, at, altitudeOf(state, scene.id, actor), alt, storey, speeds.fly > 0);
  if (typeof floor === 'string') return { status: 422, body: { error: `${npc.name} ${floor}` } };
  const map = floor.map, air = planAltitude(map, npc, at, floor.alt, floor.asked, speeds);
  if (typeof air === 'string') return { status: 422, body: { error: `${npc.name} ${air}` } };
  if (floor.stairs) { air.verticalFt = STOREY_FT; air.verb = floor.stairs.to > floor.stairs.from ? 'goes up the stairs,' : 'goes down the stairs,'; }
  // APEX 2.7 – the AI moves carefully: no cliff climbs or lava jumps that need a check
  if (careful) delete air.mode.athletics;
  const path = hexMovementCost(map, npc, at, air.mode);
  if (!path.ok) return { status: 422, body: { error: path.error } };
  const b = budgetOf(e, actor);
  if (speedZero(state, scene.id, actor)) return { status: 422, body: { error: `${npc.name} cannot move (speed 0: ${effectsOf(state, scene.id, actor).filter((x) => x.mods.speedZero).map((x) => x.name).join(', ')}).` } };
  const allowance = effectiveSpeed(state, scene.id, actor, air.mode.fly ? speeds.fly : npc.speedFt) * (b.dash ? 2 : 1);
  const total = air.mode.fly ? flightCost(path.cost, air.verticalFt) : path.cost + air.verticalFt;
  if (e && (b.moved ?? 0) + total > allowance + 1e-9) return { status: 422, body: { error: `${npc.name} has only ${Math.max(0, allowance - (b.moved ?? 0))} ft of movement left this turn${air.verticalFt ? ` (this move: ${total} ft – ${path.cost} ft across, ${air.verticalFt} ft up/down)` : ''}.` } };
  const ground = groundFt(map);
  const points = [{ x: npc.x, y: npc.y, z: ground(npc) + air.from }, ...path.steps.map((p, i) => ({ ...p, z: ground(p) + (air.mode.fly || i === path.steps.length - 1 ? air.to : 0) }))];
  let stop = floor.stairs ? null : await planInterruption(repo, user.campaignId, scene.id, full, { kind: 'npc', id: npc.id }, points, declined);
  // APEX 2.6 – climbing a cliff or jumping a hazard on the way: Athletics checks (Strength)
  const checks = pathChecks(map, path.path, hexAt(map, npc), air.mode);
  if (typeof checks === 'string') return { status: 422, body: { error: checks } };
  const athletics = rollPathChecks(checks, npc.abilities ? Math.floor((npc.abilities.str - 10) / 2) : 0, npc.name, stop ? stop.stop : Infinity);
  if (athletics.stop !== null) stop = null;
  const dest = athletics.stop !== null ? points[athletics.stop] : stop ? points[stop.stop] : path.to;
  const cost = athletics.stop !== null ? (athletics.stop === 0 ? 0 : path.steps[athletics.stop - 1].cost) : stop && !stop.last ? (stop.stop === 0 ? 0 : path.steps[stop.stop - 1].cost) : total;
  const endAlt = stop && stop.stop === 0 ? air.from : (stop && !stop.last && !air.mode.fly) || athletics.stop !== null ? 0 : air.to;
  // APEX 2.0: jumping down cliffs on the way (walking only)
  const walkedTo = athletics.stop !== null ? athletics.stop : stop ? stop.stop : path.path.length;
  const drops = air.mode.fly || air.mode.climb ? [] : pathDrops(map, path.path.slice(0, walkedTo), hexAt(map, npc));
  const moved = await mutate(user, repo, (s) => {
    let st = structuredClone(s);
    if (cost > 0 || !stop) {
      const r = updateEnemy(st, scene.id, npc.id, dest);
      if (!r.ok) return r;
      st = r.state;
    }
    const enc = st.sceneEncounters?.[scene.id];
    if (enc?.status === 'active') spend(enc, actor, { moved: (budgetOf(enc, actor).moved ?? 0) + cost });
    setAltitude(st, scene.id, actor, floor.abs(dest, endAlt), endAlt ? speeds.flySource : undefined, floor.abs(dest, 0));
    // APEX 3.1: the way it really took, so that every client can walk the figure along it
    if (cost > 0) pushFx(st, scene.id, [{ kind: 'move', to: actor, path: points.slice(0, walkedTo + 1).map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })), amount: cost, element: 'physical' }]);
    if (stop) st = registerInterruption(st, scene.id, { kind: 'npc', id: npc.id }, npc.name, dest, path.to, stop, declined);
    for (const l of athletics.lines) logCombat(st, scene.id, l);
    const climbText = athletics.lines.length ? ` ${athletics.lines.join(' ')}` : '';
    return { ok: true, state: st, message: stop ? `${pauseText(npc.name, stop)}${climbText}` : `${npc.name} ${air.verb} ${cost} ft${endAlt ? ` (${endAlt} ft above the ground)` : ''}.${climbText}` };
  });
  if (moved.status === 200 && athletics.fell) { const t = await hazardHarm(user, repo, scene.id, { kind: 'npc', id: npc.id }, athletics.fell); if (t) (moved.body as { message?: string }).message = `${(moved.body as { message?: string }).message ?? ''} ${t}`; }
  if (moved.status === 200 && athletics.slip) { const t = await fallDamage(user, repo, scene.id, { kind: 'npc', id: npc.id }, athletics.slip, 'slips while climbing'); if (t) (moved.body as { message?: string }).message = `${(moved.body as { message?: string }).message ?? ''} ${t}`; }
  if (moved.status === 200) for (const ft of drops) { const t = await fallDamage(user, repo, scene.id, { kind: 'npc', id: npc.id }, ft, 'jumps down a cliff'); if (t) (moved.body as { message?: string }).message = `${(moved.body as { message?: string }).message ?? ''} ${t}`; }
  // APEX 3.3 – outside initiative the characters may hear it, and it may notice them
  if (moved.status === 200 && !e && npc.side !== 'ally') { const t = await afterMove(user, repo, scene, full, { kind: 'npc', id: npc.id }, [hexAt(map, dest)]); if (t) (moved.body as { message?: string }).message = `${(moved.body as { message?: string }).message ?? ''} ${t}`; }
  return moved;
}

/** Take or skip an offered reaction (opportunity attack); a paused move continues once all its offers are decided. */
/** APEX 4.7 – asked after a melee weapon hit: which slot, if any, goes into a Divine Smite. */
function smiteOffer(ctx: Ctx, sheet: CharacterSheet | null, tokenId: string, name: string, target: Side, foe: string, weapon: string, crit: boolean): ReactionOffer[] {
  if (!sheet || sheet.wildShape || target.kind !== 'npc' || !sheet.abilities.some((a) => /divine smite/i.test(a.name)) || /unarmed/i.test(weapon)) return [];
  const n = spellSlots(sheet).reduce((x, s) => x + Math.max(0, s.current), 0); if (!n || offerFor(ctx.state!.tokens[tokenId]?.reactionPrefs, 'smite', n) === 'skip') return [];
  return [{ id: `ro-${crypto.randomUUID().slice(0, 8)}`, kind: 'smite', what: weapon, ...(crit ? { crit: true } : {}), reactor: { kind: 'pc', id: tokenId, name }, target: { kind: 'npc', id: target.id, name: foe }, turnSerial: ctx.state!.sceneEncounters?.[ctx.sceneId!]?.turnSerial ?? 0, at: new Date().toISOString(), from: { x: 0, y: 0 } }];
}
async function smiteDecision(user: AuthUser, repo: Repo, ctx: Ctx, sceneId: string, offer: ReactionOffer, accept: boolean, level: unknown): Promise<SceneResult> {
  const drop = (st: GameState) => { if (st.sceneReactions?.[sceneId]) st.sceneReactions = { ...st.sceneReactions, [sceneId]: st.sceneReactions[sceneId].filter((o) => o.id !== offer.id) }; };
  if (!accept) return mutate(user, repo, (s) => { const st = structuredClone(s); drop(st); return { ok: true, state: st, message: 'No smite this time.' }; });
  const id = offer.reactor.id, sheet = await sheetOf(ctx, id), slot = spellSlots(sheet).find((x) => x.current > 0 && (level === undefined || x.level === level)), foe = enemiesOf(ctx.state!, sceneId).find((e) => e.id === offer.target.id);
  if (!slot) return { status: 422, body: { error: 'No such spell slot is left.' } }; if (!foe || foe.defeated) return { status: 409, body: { error: 'The target is already down.' } };
  const row = await repo.loadSheet(user.campaignId, id); if ((await repo.saveSheet(user.campaignId, id, spendSlot(sheet, slot.level), row?.version ?? 0, user.id)) === null) return { status: 409, body: { error: 'The character sheet changed meanwhile – try again.' } };
  const d = parseDamage(smiteDice(slot.level, /undead|fiend/i.test(statBlock(ctx.state!, foe.templateId)?.type ?? '')))!, r = rollDice({ ...d, count: d.count * (offer.crit ? 2 : 1) });
  const text = `${offer.reactor.name}: Divine Smite (${ordinal(slot.level)}-level slot${offer.crit ? ', critical' : ''}) – ${r.total} radiant damage to ${foe.name} (${r.rolls.join('+')}).`;
  return mutate(user, repo, (s) => {
    if (!reactionsOf(s, sceneId).some((o) => o.id === offer.id)) return { ok: false, error: 'This smite was already decided.' };
    const w = updateEnemy(structuredClone(s), sceneId, foe.id, { hpDelta: -r.total }); if (!w.ok) return w; const st = w.state; drop(st);
    pushFx(st, sceneId, [{ kind: 'hit', from: pcActor(id), to: npcActor(foe.id), amount: r.total, label: 'Divine Smite', element: 'radiant' }]);
    const down = enemiesOf(st, sceneId).find((e) => e.id === foe.id)?.defeated, said = `${text}${down ? ` ${foe.name} is defeated.` : ''}`; logCombat(st, sceneId, said); return { ok: true, state: st, message: said };
  });
}
async function reactionRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (typeof v.offerId !== 'string' || typeof v.accept !== 'boolean') return { status: 400, body: { error: 'Invalid reaction.' } };
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  if (!ctx.state) return { status: 409, body: { error: 'Campaign unavailable.' } };
  const offer = reactionsOf(ctx.state, scene.id).find((o) => o.id === v.offerId);
  if (!offer) return { status: 409, body: { error: 'This reaction is no longer available.' } };
  const reactor: Side = offer.reactor.kind === 'pc' ? { kind: 'pc', tokenId: offer.reactor.id } : { kind: 'npc', id: offer.reactor.id };
  const target: Side = offer.target.kind === 'pc' ? { kind: 'pc', tokenId: offer.target.id } : { kind: 'npc', id: offer.target.id };
  if (!controls(user, reactor)) return { status: 403, body: { error: 'Only the reacting creature’s controller can decide.' } };
  if (offer.kind === 'smite') return smiteDecision(user, repo, ctx, scene.id, offer, v.accept, v.slot);
  if (offer.kind === 'counter') return counterDecision(user, repo, ctx, scene, offer, v.accept);
  if (offer.kind === 'shield' || offer.kind === 'barbs' || offer.kind === 'uncanny') return hitDecision(user, repo, ctx, scene, offer, v.accept);
  if (offer.kind === 'barbsSave') return saveDecision(user, repo, ctx, scene, offer, v.accept);
  if (v.accept && incapacitated(ctx.state, scene.id, actorOf(reactor))) return { status: 409, body: { error: `${offer.reactor.name} is incapacitated.` } };
  let result: SceneResult;
  if (offer.kind === 'ready') {
    result = v.accept ? await releaseReady(user, repo, scene, reactor, target, offer.to && user.role === 'gm' ? { ...v, to: offer.to } : v)
      : await mutate(user, repo, (s) => { const st = structuredClone(s); dropOffer(st, scene.id, offer.id); if (reactor.kind === 'pc') logCombat(st, scene.id, `${offer.reactor.name} keeps waiting.`); return { ok: true, state: st, message: 'The readied action stays ready.' }; });
  } else if (!v.accept) {
    result = await mutate(user, repo, (s) => { const st = structuredClone(s); dropOffer(st, scene.id, offer.id); logCombat(st, scene.id, `${offer.reactor.name} lets ${offer.target.name} go.`); return { ok: true, state: st, message: 'Reaction skipped.' }; });
  } else {
    const strike = await strikeOf(ctx, reactor, Number.isSafeInteger(v.attackIndex) ? (v.attackIndex as number) : undefined);
    if (typeof strike === 'string') return { status: 422, body: { error: strike } };
    if (strike.rangeFt && strike.rangeFt > 15) return { status: 422, body: { error: 'An opportunity attack is a melee attack – choose a melee weapon.' } };
    if (reactionUsed(activeEncounter(ctx.state, scene.id), actorOf(reactor))) return { status: 409, body: { error: 'The reaction was already used this round.' } };
    const r = await rollAgainst(user, repo, ctx, offer.reactor.name, strike, target, offer.what === 'sentinel' ? ' (Sentinel)' : ' (opportunity attack)');
    if (typeof r === 'string') return { status: 404, body: { error: r } };
    const own = reactor.kind === 'pc' ? await sheetOf(ctx, reactor.tokenId) : null, smites = own && r.hit ? smiteOffer(ctx, own, offer.reactor.id, offer.reactor.name, target, offer.target.name, strike.name, /CRITICAL HIT/.test(r.text)) : [], holds = !!own && r.hit && target.kind === 'npc' && traitsOf(own).sentinel;
    result = await mutate(user, repo, (s) => {
      if (!reactionsOf(s, scene.id).some((o) => o.id === offer.id)) return { ok: false, error: 'This reaction is no longer available.' };
      const st = r.apply(s);
      dropOffer(st, scene.id, offer.id);
      if (st.sceneReactions?.[scene.id]) st.sceneReactions = { ...st.sceneReactions, [scene.id]: st.sceneReactions[scene.id].filter((o) => !(o.kind === 'ready' && o.reactor.id === offer.reactor.id)) }; // one reaction only
      const e = st.sceneEncounters?.[scene.id];
      const err = useEconomy(e?.status === 'active' ? e : null, actorOf(reactor), 'reaction', { gm: user.role === 'gm' });
      if (err) return { ok: false, error: err };
      if (e) e.version++;
      if (target.kind === 'npc' && enemiesOf(st, scene.id).some((x) => x.id === target.id && !x.defeated)) {
        if (smites.length) addOffers(st, scene.id, smites);
        if (holds) addEffect(st, scene.id, actorOf(target), { id: `fx-${crypto.randomUUID().slice(0, 8)}`, key: 'pinned', name: 'Held in place (Sentinel)', mods: { speedZero: true }, source: { actor: actorOf(reactor), name: offer.reactor.name }, untilStartOf: actorOf(target) } as SceneEffect);
      }
      return { ok: true, state: st, message: r.text };
    });
  }
  if (result.status !== 200 || !offer.moveId) return result;
  // all offers of the paused move decided → the move continues (if the mover can still move)
  const after = await repo.loadState(user.campaignId);
  if (!after || reactionsOf(after.state, scene.id).some((o) => o.moveId === offer.moveId)) return result;
  const pending = (after.state.scenePendingMoves?.[scene.id] ?? []).find((m) => m.id === offer.moveId);
  if (!pending) return result;
  const declined = [...pending.declined, ...reactionsOf(ctx.state, scene.id).filter((o) => o.moveId === offer.moveId).map((o) => `${o.kind === 'ready' ? 'ready:' : ''}${o.reactor.kind === 'pc' ? pcActor(o.reactor.id) : npcActor(o.reactor.id)}`)];
  await mutate(user, repo, (s) => { const st = structuredClone(s); st.scenePendingMoves = { ...(st.scenePendingMoves ?? {}), [scene.id]: (st.scenePendingMoves?.[scene.id] ?? []).filter((m) => m.id !== pending.id) }; return { ok: true, state: st }; });
  const map = parseMap(scene.published_metadata)!;
  let cont: SceneResult;
  if (pending.mover.kind === 'npc') {
    const alive = enemiesOf(after.state, scene.id).some((x) => x.id === pending.mover.id && !x.defeated);
    cont = alive ? await moveNpc(user, repo, scene, map, pending.mover.id, pending.to, declined) : { status: 200, body: { ok: true } };
  } else {
    const sheet = await sheetOf({ ...ctx, state: after.state }, pending.mover.id);
    const down = !!sheet.hitPoints && sheet.hitPoints.current <= 0;
    cont = down ? { status: 200, body: { ok: true } } : await continuePcMove(user, repo, scene.id, pending.mover.id, pending.to, declined, pending.way);
  }
  const msg = (result.body as { message?: string }).message ?? '';
  const contMsg = cont.status === 200 ? ((cont.body as { message?: string }).message ?? `${offer.target.name} continues moving.`) : `The move could not continue: ${(cont.body as { error?: string }).error ?? 'blocked'}.`;
  return { status: 200, body: { ...(result.body as object), message: `${msg} ${contMsg}`.trim() } };
}

// ---------------------------------------------------------------- areas of effect (APEX 1.2)

const ABILITY_NAME: Record<AbilityKey, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

/** Saving throw bonus of a character from the sheet (save row, else the ability modifier). */
function pcSaveBonus(sheet: CharacterSheet, ability: AbilityKey): number {
  const row = sheet.saves.find((x) => x.name.toLowerCase().startsWith(ABILITY_NAME[ability].toLowerCase().slice(0, 3)));
  const m = row ? /([+-]?\d{1,2})/.exec(row.value) : null;
  if (m) return Number(m[1]);
  return abilityMods(sheet)[ability] ?? 0;
}

/** Protection from Energy and its like: half of elemental damage. */
function energyHalved(state: GameState, sceneId: string, actor: string, type: string | undefined, dmg: number) { return /acid|cold|fire|lightning|thunder|force|necrotic|radiant|psychic|poison/i.test(type ?? '') && effectsOf(state, sceneId, actor).some((e) => e.mods.resistEnergy) ? Math.floor(dmg / 2) : dmg; }

interface AreaEffect { name: string; area: AreaSpec; save: AbilityKey; dc: number; damage: string; damageType: string; source: string; condition?: ConditionId; sourceActor?: string; /** APEX 3.8 – this side is spared, and the caster itself (npc id) */ spare?: 'party' | 'enemy'; self?: string; /** nothing on a successful save */ none?: boolean; plus?: number }

/**
 * Resolves an area: one damage roll, every creature in the area saves (d20 + its save bonus vs DC): full damage on
 * a failure, half on a success. NPC hit points change on the scene, characters' on their sheets.
 */
export async function resolveArea(user: AuthUser, repo: Repo, ctx: Ctx, map: SceneMap, origin: { x: number; y: number; z?: number }, point: { x: number; y: number; z?: number }, fx: AreaEffect): Promise<{ lines: string[]; failed: Side[]; /** APEX 4.5 – enemies that made the save, and what more a failure would do */ made: MadeSave[]; dealt: number; /** the hexes and the full damage (for the things in them) */ keys: Set<string>; total: number; apply: (s: GameState, quiet?: boolean) => GameState }> {
  const failed: Side[] = [], made: MadeSave[] = []; let dealt = 0;
  const sceneId = ctx.sceneId!;
  const state = ctx.state!;
  const zone = areaOn(map, origin, point, fx.area), keys = zone.keys;
  // APEX 1.9 – 3D: a sphere reaches as far up and down as sideways (from its centre's height); cones, cubes and lines
  // cover the area's size above their origin's height (a ground-level fire doesn't reach a creature 60 ft up)
  const ground = groundFt(map);
  const centreZ = fx.area.shape === 'sphere' && !fx.area.fromSelf ? point.z ?? ground(point) : origin.z ?? ground(origin);
  const reachUp = fx.area.sizeFt;
  const figures = (await battleFigures(ctx, sceneId, map)).filter((f) => (!f.down || (f.kind === 'pc' && !!dyingOf(state, sceneId, f.id) && !dyingOf(state, sceneId, f.id)!.dead)) && zone.has(f) && f.side !== fx.spare && !(fx.self && f.kind === 'npc' && f.id === fx.self && (fx.area.shape !== 'sphere' || fx.area.fromSelf)) && Math.abs((f.z ?? ground(f)) - centreZ) <= reachUp);
  const dice = parseDamage(fx.damage);
  let rolled = dice ? rollDice({ ...dice, mod: dice.mod + (fx.plus ?? 0) }) : { rolls: [], total: 0 };
  // APEX 3.8 – the GM's quiet mercy: a gentler fire, and a luckier leap aside
  const lives = new Map<string, number>(); for (const f of figures) if (f.kind === 'pc' && dice && spared(state, sceneId, f.id)) { const hp = (await sheetOf(ctx, f.id)).hitPoints; if (hp && hp.current > 0) lives.set(f.id, hp.current + hp.temp); }
  if (lives.size && !fx.none) for (let i = 0; i < 200 && Math.floor(rolled.total / 2) >= Math.min(...lives.values()); i++) rolled = rollDice({ ...dice!, mod: dice!.mod + (fx.plus ?? 0) });
  const mercied: string[] = [];
  const lines = [`${fx.source}: ${fx.name} – ${fx.area.sizeFt}-ft ${fx.area.shape}, DC ${fx.dc} ${ABILITY_NAME[fx.save]} save${rolled.total ? `, ${rolled.total} ${fx.damageType} damage (${rolled.rolls.join('+')}${dice?.mod ? `+${dice.mod}` : ''})` : ''}${fx.condition ? `, ${fx.condition} on a failure` : ''}.${figures.length ? '' : ' Nobody is in the area.'}`];
  const blast = fx.area.shape === 'cone' || fx.area.shape === 'line' ? origin : point;
  const npcHits: Array<{ id: string; dmg: number }> = [];
  const conditionHits: Array<{ actor: string; name: string }> = [];
  const hitsFx: Array<{ actor: string; dmg: number }> = [];
  for (const f of figures) {
    const side: Side = f.kind === 'pc' ? { kind: 'pc', tokenId: f.id } : { kind: 'npc', id: f.id };
    // APEX 3.1: cover from the centre of the blast (or the caster of a cone / line) helps Dexterity saves
    const shelter = fx.save === 'dex' ? coverBetween(map, blast, f).ac : 0;
    const about = { magic: fx.sourceActor?.startsWith('npc-') !== false, poison: /poison/i.test(fx.damageType), condition: fx.condition }; let roll = await rollSave(ctx, side, fx.save, shelter, about); const life = lives.get(f.id);
    if (life !== undefined && roll.total < fx.dc && rolled.total >= life) { mercied.push(f.id); for (let i = 0; i < 200 && roll.total < fx.dc; i++) roll = await rollSave(ctx, side, fx.save, shelter, about); }
    const saved = roll.total >= fx.dc;
    if (!saved) failed.push(side);
    const savedNow = saved && f.kind === 'npc' ? roll : null;
    const evades = fx.save === 'dex' && (f.kind === 'npc' ? !!enemiesOf(state, sceneId).find((x) => x.id === f.id)?.talent?.evasion : (await sheetOf(ctx, f.id)).abilities.some((a) => /^evasion$/i.test(a.name.trim())));
    const dmg = energyHalved(state, sceneId, actorOf(side), fx.damageType, saved ? (fx.none || evades ? 0 : Math.floor(rolled.total / 2)) : evades ? Math.floor(rolled.total / 2) : rolled.total);
    dealt += dmg;
    if (savedNow) made.push({ npcId: f.id, d20: savedNow.d20, total: savedNow.total, dc: fx.dc, extra: Math.max(0, energyHalved(state, sceneId, actorOf(side), fx.damageType, evades ? Math.floor(rolled.total / 2) : rolled.total) - dmg), element: fx.damageType, effects: fx.condition ? [conditionEffect(fx.condition, fx.sourceActor ? { actor: fx.sourceActor, name: fx.source } : undefined, () => 'fx')] : [] });
    let hp = '';
    if (f.kind === 'npc') npcHits.push({ id: f.id, dmg });
    else if (dmg > 0) {
      hp = await damagePc(user, repo, ctx, f.id, dmg, { type: fx.damageType, by: fx.source });
    }
    const noDamage = !dice || rolled.total === 0;
    hitsFx.push({ actor: f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id), dmg: noDamage ? 0 : dmg });
    if (!saved && fx.condition) conditionHits.push({ actor: f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id), name: f.name });
    lines.push(`${f.name}: ${roll.text}${shelter ? ` (cover +${shelter})` : ''} → ${saved ? (noDamage || fx.none ? 'saved' : 'saved, half') : 'failed'}${noDamage || (saved && fx.none) ? '' : `: ${dmg} damage${hp}`}${!saved && fx.condition ? ` – ${fx.condition}` : ''}.`);
  }
  return {
    lines, failed, made, dealt, keys, total: rolled.total,
    apply: (s, quiet = false) => {
      let st = structuredClone(s);
      for (const id of mercied) dropMercy(st, sceneId, id);
      for (const h of npcHits) {
        if (!h.dmg) continue;
        const r = updateEnemy(st, sceneId, h.id, { hpDelta: -h.dmg });
        if (r.ok) st = r.state;
        const after = enemiesOf(st, sceneId).find((x) => x.id === h.id);
        if (after?.defeated) lines.push(`${after.name} is defeated.`);
      }
      pushFx(st, sceneId, [
        { kind: 'area', ...(fx.sourceActor ? { from: fx.sourceActor } : {}), point, hexes: [...keys], sizeFt: fx.area.sizeFt, label: fx.name, element: elementOf(`${fx.damageType} ${fx.name}`, true), ranged: true },
        ...hitsFx.map((h) => ({ kind: (h.dmg > 0 ? 'hit' : 'resist') as SceneFx['kind'], to: h.actor, ...(h.dmg > 0 ? { amount: h.dmg } : {}), element: elementOf(`${fx.damageType} ${fx.name}`, true) })),
      ]);
      for (const c of conditionHits) addEffect(st, sceneId, c.actor, conditionEffect(fx.condition!, fx.sourceActor ? { actor: fx.sourceActor, name: fx.source } : undefined, () => `fx-${crypto.randomUUID().slice(0, 8)}`));
      if (!quiet) for (const l of lines) logCombat(st, sceneId, l);
      return st;
    },
  };
}

/** GM: an NPC uses an area ability of its stat block (on its turn, uses per encounter counted). */
async function npcAreaRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (typeof v.id !== 'string' || !Number.isSafeInteger(v.area) || typeof (v.point as { x?: unknown })?.x !== 'number' || typeof (v.point as { y?: unknown })?.y !== 'number') return { status: 400, body: { error: 'Invalid area ability.' } };
  const map = parseMap(scene.published_metadata);
  if (!map?.hex) return { status: 400, body: { error: 'Areas need a battle map.' } };
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  const npc = ctx.state ? enemiesOf(ctx.state, scene.id).find((e) => e.id === v.id && !e.defeated) : undefined;
  const area = npc?.areas?.[v.area as number];
  if (!npc || !area) return { status: 404, body: { error: 'Unknown area ability.' } };
  if (area.uses && (npc.areaUsed?.[area.name] ?? 0) >= area.uses) return { status: 409, body: { error: `${area.name} is used up for this encounter.` } };
  const raw = v.point as { x: number; y: number; alt?: unknown };
  const npcAt = { x: npc.x, y: npc.y, z: groundFt(map)(npc) + altitudeOf(ctx.state!, scene.id, npcActor(npc.id)) };
  const point = pointOn(map, npcAt, raw, typeof raw.alt === 'number' && Number.isFinite(raw.alt) ? Math.max(0, Math.min(MAX_ALTITUDE_FT, Math.round(raw.alt / 5) * 5)) : 0);
  if (area.rangeFt && feetBetween(map)(npcAt, point) > area.rangeFt) return { status: 422, body: { error: `Out of range (${area.rangeFt} ft).` } };
  const figuresNow = await battleFigures(ctx, scene.id, map);
  const pre = useEconomy(activeEncounter(structuredClone(ctx.state!), scene.id), npcActor(npc.id), 'action', { gm: true });
  if (pre) return { status: 409, body: { error: pre } };
  const r: Awaited<ReturnType<typeof resolveArea>> = await resolveArea(user, repo, ctx, map, npcAt, point, { name: area.name, area: { shape: area.shape, sizeFt: area.sizeFt }, save: area.save, dc: area.dc, damage: area.damage, damageType: area.damageType, source: npc.name, condition: area.condition, sourceActor: npcActor(npc.id) });
  const hitIt = await mutate(user, repo, (s) => {
    const st = r.apply(s);
    const e = st.sceneEncounters?.[scene.id];
    const err = useEconomy(e?.status === 'active' ? e : null, npcActor(npc.id), 'action', { gm: true });
    if (err) return { ok: false, error: err };
    const me = enemiesOf(st, scene.id).find((x) => x.id === npc.id);
    readyOnAttack(st, scene.id, map, figuresNow, npcActor(npc.id));
    if (me) me.areaUsed = { ...(me.areaUsed ?? {}), [area.name]: (me.areaUsed?.[area.name] ?? 0) + 1 };
    if (e) e.version++;
    return { ok: true, state: st, message: r.lines.join(' ') };
  });
  if (hitIt.status === 200) { const more = await blastThings(user, repo, scene, map, r.keys, r.total, area.damageType); if (more) (hitIt.body as { message?: string }).message += more; }
  return hitIt;
}

/** Class features in battle: Action Surge, Second Wind, Rage, Wild Shape / revert, Lay on Hands, Bardic Inspiration. */
async function featureRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (typeof v.feature === 'string' && v.feature.startsWith('power:')) return powerRequest(user, repo, scene, v);
  if (typeof v.tokenId !== 'string' || typeof v.feature !== 'string') return { status: 400, body: { error: 'Invalid feature.' } };
  const me: Side = { kind: 'pc', tokenId: v.tokenId };
  const actor = actorOf(me);
  if (!controls(user, me)) return { status: 403, body: { error: 'This is not your character.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  const map = parseMap(scene.published_metadata);
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  if (!ctx.state?.tokens[v.tokenId] || !map) return { status: 404, body: { error: 'Character unavailable.' } };
  if (incapacitated(ctx.state, scene.id, actor)) return { status: 409, body: { error: 'Incapacitated.' } };
  const row = await repo.loadSheet(user.campaignId, v.tokenId);
  const sheet = await sheetOf(ctx, v.tokenId);
  const info = battleFeatures(sheet).find((f) => f.id === v.feature);
  if (!info) return { status: 422, body: { error: 'This feature is not on the character sheet.' } };
  const name = ctx.state.tokens[v.tokenId].name;
  const e = activeEncounter(ctx.state, scene.id);
  const econ = info.cost === 'action' ? 'action' : info.cost === 'bonus' ? 'bonus' : null;
  if (econ) { const pre = useEconomy(activeEncounter(structuredClone(ctx.state), scene.id), actor, econ, { gm: user.role === 'gm' }); if (pre) return { status: 409, body: { error: pre } }; }
  else if (e && !isActiveActor(e, actor)) return { status: 409, body: { error: 'Only on your turn.' } };
  let next: CharacterSheet | string = sheet;
  let text = '';
  const steps: Array<(st: GameState) => void> = [];
  const save = async (sh: CharacterSheet) => (await repo.saveSheet(user.campaignId, v.tokenId as string, sh, row?.version ?? 0, user.id)) !== null;
  const fighter = classLevel(sheet, 'fighter') ?? 1, barb = classLevel(sheet, 'barbarian') ?? 1, bard = classLevel(sheet, 'bard') ?? 1;
  switch (info.id) {
    case 'actionSurge': {
      if (budgetOf(e, actor).surged) return { status: 409, body: { error: 'Action Surge was already used this turn.' } };
      next = spendUse(sheet, info);
      text = `${name} uses Action Surge – ${budgetOf(e, actor).action ? 'one more action' : 'two actions'} this turn.`;
      steps.push((st) => { const enc = st.sceneEncounters?.[scene.id]; if (enc?.status === 'active') surge(enc, actor); });
      break;
    }
    case 'secondWind': {
      next = spendUse(sheet, info);
      if (typeof next !== 'string') {
        const r = rollDice({ count: 1, sides: 10, mod: fighter });
        const healed = next.hitPoints ? applyHealing(next, r.total, hpBonusOf(next, ctx.state?.tokens[v.tokenId as string], ctx.state ? itemRulesOf(ctx.state) : undefined)) : null;
        if (healed?.ok) next = healed.sheet;
        steps.push((st) => pushFx(st, scene.id, [{ kind: 'heal', to: actor, amount: r.total, label: 'Second Wind', element: 'heal' }]));
        text = `${name} uses Second Wind: +${r.total} HP (${r.rolls[0]}+${fighter})${healed?.ok ? ` → ${healed.sheet.hitPoints?.current}/${healed.sheet.hitPoints?.max}` : ''}.`;
      }
      break;
    }
    case 'rage': {
      next = spendUse(sheet, info);
      steps.push((st) => pushFx(st, scene.id, [{ kind: 'buff', to: actor, label: 'Rage', element: 'fire' }]));
      text = `${name} rages! Resistance to bludgeoning, piercing and slashing damage, +${rageDamage(barb)} melee damage for 10 rounds.`;
      steps.push((st) => addEffect(st, scene.id, actor, { id: `fx-rage-${crypto.randomUUID().slice(0, 6)}`, name: 'Raging', key: 'rage', mods: { resistPhysical: true, meleeDamage: rageDamage(barb) }, turns: 10, source: { actor, name } }));
      break;
    }
    case 'wildShape': {
      const form = typeof v.formId === 'string' ? findBeast(ctx.state.customBeasts, v.formId) : undefined;
      if (!form) return { status: 422, body: { error: 'Choose a beast form.' } };
      const r = transform(sheet, form);
      if (!r.ok) return { status: 422, body: { error: r.error } };
      next = r.sheet;
      text = `${name} turns into a ${form.name} (AC ${form.ac}, ${r.sheet.wildShape!.hp}${r.sheet.wildShape!.hp < form.hp ? ` of ${form.hp}` : ''} HP).`;
      if (concentrationOf(ctx.state, scene.id, actor)) text += ' (Concentration continues – no new spells in beast form.)';
      break;
    }
    case 'revertShape': {
      const r = revert(sheet);
      if (!r.ok) return { status: 422, body: { error: r.error } };
      next = r.sheet;
      text = `${name} returns to normal form.`;
      break;
    }
    case 'layOnHands':
    case 'bardicInspiration': {
      const target = sideOf(v.target) ?? me;
      const figures = await battleFigures(ctx, scene.id, map);
      const from = positionOf(figures, me), to = positionOf(figures, target);
      if (!from || !to || to.down && info.id === 'bardicInspiration') return { status: 404, body: { error: 'Target not on the map.' } };
      if (feetBetween(map)(from, to) > (info.rangeFt ?? 5)) return { status: 422, body: { error: `${to.name} is out of range (${info.rangeFt} ft).` } };
      if (info.id === 'layOnHands') {
        if (target.kind === 'pc' && dyingOf(ctx.state, scene.id, target.tokenId)?.dead) return { status: 422, body: { error: `${to.name} is dead – this does not help any more.` } };
        const amount = Number.isSafeInteger(v.amount) ? Math.max(1, v.amount as number) : 5;
        next = spendUse(sheet, info, amount);
        if (typeof next === 'string') break;
        if (target.kind === 'pc' && target.tokenId !== v.tokenId) {
          const trow = await repo.loadSheet(user.campaignId, target.tokenId);
          const ts = await sheetOf(ctx, target.tokenId);
          const h = ts.hitPoints ? applyHealing(ts, amount) : null;
          if (h?.ok) await repo.saveSheet(user.campaignId, target.tokenId, h.sheet, trow?.version ?? 0, user.id);
        } else if (target.kind === 'pc') { const h = next.hitPoints ? applyHealing(next, amount) : null; if (h?.ok) next = h.sheet; }
        else steps.push((st) => { const u = updateEnemy(st, scene.id, target.id, { hpDelta: amount }); if (u.ok) Object.assign(st, u.state); });
        steps.push((st) => pushFx(st, scene.id, [{ kind: 'heal', from: actor, to: actorOf(target), amount, label: 'Lay on Hands', element: 'heal' }]));
        text = `${name} lays hands on ${to.name}: +${amount} HP.`;
      } else {
        if (target.kind === 'pc' && target.tokenId === v.tokenId) return { status: 422, body: { error: 'Bardic Inspiration goes to another creature.' } };
        next = spendUse(sheet, info);
        const d = inspirationDie(bard);
        steps.push((st) => pushFx(st, scene.id, [{ kind: 'buff', from: actor, to: actorOf(target), label: 'Inspired', element: 'radiant', ranged: true }]));
        text = `${name} inspires ${to.name}: +1${d} on its next attack roll.`;
        steps.push((st) => addEffect(st, scene.id, actorOf(target), { id: `fx-insp-${crypto.randomUUID().slice(0, 6)}`, name: `Inspired (1${d})`, key: 'inspired', mods: { toHitDie: `1${d}`, once: true }, source: { actor, name } }));
      }
      break;
    }
  }
  if (typeof next === 'string') return { status: 422, body: { error: next } };
  if (next !== sheet && !(await save(next))) return { status: 409, body: { error: 'The character sheet changed meanwhile – try again.' } };
  return mutate(user, repo, (s) => {
    const st = structuredClone(s);
    const enc = st.sceneEncounters?.[scene.id];
    if (econ) { const err = useEconomy(enc?.status === 'active' ? enc : null, actor, econ, { gm: user.role === 'gm' }); if (err) return { ok: false, error: err }; }
    for (const f of steps) f(st);
    if (enc) enc.version++;
    logCombat(st, scene.id, text);
    return { ok: true, state: st, message: text };
  });
}

/**
 * Hide (Stealth): in initiative it takes the action (or the bonus action with Cunning Action / Nimble Escape);
 * outside initiative it is free. `off` stops sneaking. Opponents notice a hidden creature when their passive
 * Perception reaches the Stealth total (vision is filtered on the server) or when they Search.
 */
/** Remembers a move that shall be taken back. */
async function undoMoveRecord(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<{ result: SceneResult; id?: string }> {
  if (typeof v.tokenId !== 'string' || ![v.x, v.y, v.ft].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0) || (v.ft as number) > 1000) return { result: { status: 400, body: { error: 'Invalid move.' } } };
  if (!controls(user, { kind: 'pc', tokenId: v.tokenId })) return { result: { status: 403, body: { error: 'This is not your character.' } } };
  const tokenId = v.tokenId;
  const recordId = `u-${crypto.randomUUID().slice(0, 12)}`;
  const result = await mutate(user, repo, (s) => {
    const st = structuredClone(s);
    const name = st.tokens[tokenId]?.name ?? 'The character';
    keepRecord(st, scene.id, { id: recordId, by: user.id, label: `${name} moved ${Math.round(v.ft as number)} ft.`, at: Date.now(), ops: [], move: { tokenId, x: v.x as number, y: v.y as number, ft: v.ft as number }, asked: true });
    return { ok: true, state: st, message: 'The GM was asked to take your move back.' };
  });
  return { result, ...(result.status === 200 ? { id: recordId } : {}) };
}

/**
 * APEX 3.0 – take back an action. Players ask (`undo` for their newest recorded action, `undoMove` for their last walk);
 * the GM answers with `undoDecide` or takes back any record directly.
 */
async function undoRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  // APEX 3.4 – alone in the Obelisk a player takes things back at once: nobody is there to ask
  const trial = user.role === 'gm' ? undefined : runOf((await repo.loadState(user.campaignId))?.state ?? {}, user.id), alone = trial?.sceneId === scene.id && partyOf(trial).length < 2;
  if (alone && v.action === 'undoMove') {
    // nobody checks it: a step back is never longer than the steps that were made
    const map = parseMap(scene.published_metadata), local = typeof v.tokenId === 'string' && repo.sceneMotion ? (await repo.sceneMotion.localSnapshot(user.campaignId, scene.id, user.id, [v.tokenId])).tokens[0] : undefined;
    if (!map?.hex || !local || typeof v.x !== 'number' || typeof v.y !== 'number' || feetBetween(map)(local, { x: v.x, y: v.y }) > Number(v.ft)) return { status: 409, body: { error: 'This move can no longer be taken back.' } };
    const kept = await undoMoveRecord(user, repo, scene, v);
    if (kept.id === undefined) return kept.result;
    return undoRequest(user, repo, scene, { ...v, action: 'undo', id: kept.id });
  }
  const gm = user.role === 'gm' || (alone && typeof v.id === 'string' && undoRecords((await repo.loadState(user.campaignId))!.state, scene.id).some((x) => x.id === v.id && x.by === user.id));
  if (v.action === 'undoMove') return (await undoMoveRecord(user, repo, scene, v)).result;
  if (typeof v.id !== 'string') return { status: 400, body: { error: 'Invalid request.' } };
  const id = v.id;
  if (v.action === 'undo' && !gm) return mutate(user, repo, (s) => {
    const st = structuredClone(s);
    const r = undoRecords(st, scene.id).find((x) => x.id === id && x.by === user.id);
    if (!r) return { ok: false, error: 'This action can no longer be taken back.' };
    if (v.cancel === true) { delete r.asked; return { ok: true, state: st, message: 'Request withdrawn.' }; }
    r.asked = true;
    return { ok: true, state: st, message: `The GM was asked to take back: ${r.label}` };
  });
  if (!gm) return { status: 403, body: { error: 'Only the GM decides this.' } };
  const stored = await repo.loadState(user.campaignId);
  const r = stored ? undoRecords(stored.state, scene.id).find((x) => x.id === id) : undefined;
  if (!r) return { status: 409, body: { error: 'This action can no longer be taken back.' } };
  if (v.action === 'undoDecide' && v.accept !== true) return mutate(user, repo, (s) => {
    const st = structuredClone(s);
    const x = undoRecords(st, scene.id).find((y) => y.id === id);
    if (x?.move) dropRecord(st, scene.id, id); else if (x) delete x.asked;
    logCombat(st, scene.id, `The GM lets it stand: ${r.label}`);
    return { ok: true, state: st, message: 'It stands.' };
  });
  if (r.move) {
    const placed = await placePc(user, repo, scene.id, r.move.tokenId, r.move);
    if (placed.status !== 200) return placed;
  }
  let kept = 0;
  const res = await mutate(user, repo, (s) => {
    const st = structuredClone(s);
    const x = undoRecords(st, scene.id).find((y) => y.id === id);
    if (!x) return { ok: false, error: 'This action was already taken back.' };
    kept = revertOps(st, x.ops);
    // APEX 4.3 – a quill that lies there again is no longer in anybody's hand; one that has found its owner does not come back
    const lay = new Set(groundItems(s, scene.id).map((g) => g.id)), back = groundItems(st, scene.id).filter((g) => !lay.has(g.id) && quillOf(g.item)), found = heroesOf(st).found ?? [];
    if (back.length) { const gone = new Set(back.filter((g) => !found.some((f) => f.id === g.id)).map((g) => g.id)); st.sceneItems = { ...st.sceneItems, [scene.id]: groundItems(st, scene.id).filter((g) => !gone.has(g.id)) }; st.heroes = { ...heroesOf(st), found: found.filter((f) => !back.some((g) => g.id === f.id)) }; kept += gone.size; }
    const e = activeEncounter(st, scene.id);
    if (x.move && e) spend(st.sceneEncounters![scene.id], pcActor(x.move.tokenId), { refund: (budgetOf(e, pcActor(x.move.tokenId)).refund ?? 0) + x.move.ft });
    dropRecord(st, scene.id, id);
    if (st.sceneEncounters?.[scene.id]) st.sceneEncounters[scene.id].version++;
    logCombat(st, scene.id, `↶ Taken back: ${r.label}`);
    return { ok: true, state: st, message: `Taken back: ${r.label}` };
  });
  if (res.status !== 200) return res;
  for (const sh of r.sheets ?? []) for (let i = 0; i < 4; i++) {
    const row = await repo.loadSheet(user.campaignId, sh.tokenId);
    const sheet = parseStoredSheet(row?.data);
    kept += revertOps(sheet, sh.ops);
    if ((await repo.saveSheet(user.campaignId, sh.tokenId, sheet, row?.version ?? 0, user.id)) !== null) break;
  }
  if (kept) (res.body as { message: string }).message += ' (Some of it had already changed again and was left as it is.)';
  return res;
}

/** Whether an opponent sees this character clearly: in line of sight, and near enough for the light. */
async function watchedBy(ctx: Ctx, sceneId: string, map: SceneMap, who: Side): Promise<boolean> {
  const state = ctx.state!;
  const figures = await battleFigures(ctx, sceneId, map);
  const me = positionOf(figures, who);
  if (!me || effectsOf(state, sceneId, actorOf(who)).some((e) => e.key === 'invisible')) return false;
  const lighting = clockFor(state, sceneId).lighting;
  const lit = who.kind === 'pc' && torchesOf(state, sceneId).includes(who.tokenId);
  return figures.some((f) => {
    if (f.down || f.side === me.side || f.kind !== 'npc' || incapacitated(state, sceneId, npcActor(f.id)) || effectsOf(state, sceneId, npcActor(f.id)).some((e) => e.key === 'blinded')) return false;
    const e = enemiesOf(state, sceneId).find((x) => x.id === f.id);
    const dark = Math.max(e?.darkvisionFt ?? 0, statBlock(state, e?.templateId ?? '')?.darkvisionFt ?? 0);
    const ft = lit || lighting === 'bright' ? 600 : lighting === 'dim' ? Math.max(30, dark) : Math.max(5, dark);
    return inReach(map, f, me, ft).ok;
  });
}

/**
 * APEX 3.1 – lay an item from the inventory down on the own hex (`dropItem`, free) or hand it to a character within
 * 5 ft (`giveItem`: the free object interaction of the turn, a second one takes the action). Outside initiative: free.
 */
async function handOverRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const give = v.action === 'giveItem', quantity = v.quantity === undefined ? 1 : Number(v.quantity);
  if (typeof v.tokenId !== 'string' || typeof v.itemId !== 'string' || (give && typeof v.to !== 'string')) return { status: 400, body: { error: 'Invalid item.' } };
  const who: Side = { kind: 'pc', tokenId: v.tokenId };
  if (!controls(user, who)) return { status: 403, body: { error: 'This is not your character.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  const map = parseMap(scene.published_metadata);
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  if (!map?.hex || scene.category !== 'battle' || !ctx.state) return { status: 409, body: { error: 'Items are laid down and handed over on battle maps.' } };
  const figures = await battleFigures(ctx, scene.id, map);
  const me = positionOf(figures, who), other = give ? positionOf(figures, { kind: 'pc', tokenId: v.to as string }) : null;
  if (!me || (give && !other)) return { status: 404, body: { error: 'That character is not on this map.' } };
  if (other && feetBetween(map)(me, other) > 5) return { status: 422, body: { error: `${other.name} is ${feetBetween(map)(me, other)} ft away – stand next to each other.` } };
  const actor = actorOf(who), newId = () => `it-${crypto.randomUUID().slice(0, 8)}`;
  return mutate(user, repo, (s) => {
    const st = structuredClone(s);
    const enc = activeEncounter(st, scene.id) ? st.sceneEncounters![scene.id] : null;
    if (incapacitated(st, scene.id, actor)) return { ok: false, error: `${me.name} is incapacitated.` };
    if (enc) {
      if (!isActiveActor(enc, actor)) return { ok: false, error: 'Wait for your turn – only the creature whose turn it is can act.' };
      if (give && !useInteraction(enc, actor)) {
        const err = useEconomy(enc, actor, 'action', { gm: user.role === 'gm', haste: hasted(st, scene.id, actor) });
        if (err) return { ok: false, error: 'Both quick interactions of this turn are used; handing something over now needs your action, which is used too.' };
      }
      enc.version++;
    }
    const r = give ? giveItem(st, who.tokenId, v.to as string, v.itemId as string, quantity, newId) : dropItem(st, scene.id, who.tokenId, v.itemId as string, quantity, { x: me.x, y: me.y }, newId);
    if (typeof r === 'string') return { ok: false, error: r };
    const text = give ? `${me.name} hands ${r.name} to ${other!.name}.` : `${me.name} lays ${r.name} down.`;
    logCombat(st, scene.id, text);
    return { ok: true, state: st, message: text };
  });
}

/** APEX 3.0 – pick up an item from the map (`itemId`), or outside initiative all of the character's own thrown weapons (`all`). */
async function pickupRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (typeof v.tokenId !== 'string' || (v.all !== true && typeof v.itemId !== 'string')) return { status: 400, body: { error: 'Invalid item.' } };
  const who: Side = { kind: 'pc', tokenId: v.tokenId };
  if (!controls(user, who)) return { status: 403, body: { error: 'This is not your character.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  const map = parseMap(scene.published_metadata);
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  if (!map?.hex || !ctx.state) return { status: 409, body: { error: 'Campaign unavailable.' } };
  const me = positionOf(await battleFigures(ctx, scene.id, map), who);
  if (!me) return { status: 404, body: { error: 'Your character is not on the map.' } };
  const actor = actorOf(who);
  return mutate(user, repo, (s) => {
    const st = structuredClone(s);
    const t = st.tokens[who.tokenId as string];
    const e = activeEncounter(st, scene.id);
    const near = (g: { x: number; y: number }) => feetBetween(map)(g, me) <= 5;
    if (incapacitated(st, scene.id, actor)) return { ok: false, error: `${me.name} is incapacitated.` };
    if (v.all === true) {
      if (e) return { ok: false, error: 'During initiative you pick up one weapon at a time, from a neighbouring hex.' };
      const mine = groundItems(st, scene.id).filter((g) => g.owner === who.tokenId);
      const shot = recoverable(st, scene.id, who.tokenId as string), ammo = recoverAmmo(st, scene.id, who.tokenId as string, () => `it-${crypto.randomUUID().slice(0, 8)}`);
      if (!mine.length && !ammo.length && !shot) return { ok: false, error: 'None of your weapons lies on this map.' };
      const names = [...mine.map((g) => takeGroundItem(st, scene.id, g.id, t)!.name), ...ammo];
      const text = names.length ? `${me.name} gathers ${names.join(', ')}${shot && ammo.length ? ' – the rest is broken or lost' : ''}.` : `${me.name} finds only broken shafts.`;
      logCombat(st, scene.id, text);
      return { ok: true, state: st, message: text };
    }
    const g = groundItems(st, scene.id).find((x) => x.id === v.itemId);
    if (!g) return { ok: false, error: 'Someone else already took it.' };
    if (!near(g)) return { ok: false, error: `The ${g.item.name} is ${feetBetween(map)(g, me)} ft away – go next to it first.` };
    let cost = '';
    if (e) {
      const enc = st.sceneEncounters![scene.id];
      if (!isActiveActor(enc, actor)) return { ok: false, error: 'Wait for your turn – only the creature whose turn it is can act.' };
      if (!useInteraction(enc, actor)) {
        const err = useEconomy(enc, actor, 'action', { gm: user.role === 'gm', haste: hasted(st, scene.id, actor) });
        if (err) return { ok: false, error: 'Both quick interactions of this turn are used; one more needs your action, which is used, too.' };
        cost = ' (action – both quick interactions were used)';
      }
      enc.version++;
    }
    // APEX 4.3 – a quill goes into nobody's pack: only the finder may collect it
    const quill = quillOf(g.item); if (quill) {
      st.sceneItems = { ...st.sceneItems, [scene.id]: groundItems(st, scene.id).filter((x) => x !== g) }; const h = heroesOf(st); st.heroes = { ...h, found: [...(h.found ?? []), { id: g.id, kind: quill, by: t.id }] };
      const text = `🪶 ${me.name} holds a ${QUILL_NAME[quill].toLowerCase()}.`; logCombat(st, scene.id, text); return { ok: true, state: st, message: text };
    }
    const got = takeGroundItem(st, scene.id, g.id, t)!;
    const text = `${me.name} picks up the ${got.name}${got.inHand ? ' and has it in hand again' : ''}${cost}.`;
    logCombat(st, scene.id, text);
    return { ok: true, state: st, message: text };
  });
}

async function hideRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const who = sideOf(v.actor);
  if (!who) return { status: 400, body: { error: 'Invalid creature.' } };
  if (!controls(user, who)) return { status: 403, body: { error: 'This is not your character.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id };
  if (!ctx.state) return { status: 409, body: { error: 'Campaign unavailable.' } };
  const actor = actorOf(who);
  const name = nameOf(ctx.state, scene.id, who);
  if (v.off === true) return mutate(user, repo, (s) => { const st = structuredClone(s); reveal(st, scene.id, actor); logCombat(st, scene.id, `${name} stops sneaking.`); return { ok: true, state: st, message: `${name} stops sneaking.` }; });
  let bonus = 0;
  let cunning = false;
  if (who.kind === 'pc') { const sh = await gearOf(ctx, who.tokenId); bonus = pcStealth(sh); cunning = sh.abilities.some((a) => /cunning action|nimble escape/i.test(a.name)) || /\bgoblin\b/i.test(sh.details.find((d) => /race/i.test(d.label))?.value ?? ''); }
  else { const e = enemiesOf(ctx.state, scene.id).find((x) => x.id === who.id); if (!e) return { status: 404, body: { error: 'Creature not found.' } }; bonus = npcStealth(e); cunning = !!e.talent?.nimble || /nimble escape/i.test(statBlock(ctx.state, e.templateId)?.traits.map((t) => t.name).join(' ') ?? ''); }
  const viaBonus = v.viaBonus === true;
  if (viaBonus && !cunning && user.role !== 'gm') return { status: 422, body: { error: 'Hiding as a bonus action needs Cunning Action.' } };
  // APEX 3.0 (SRD): nobody hides from a creature that sees them clearly
  if (who.kind === 'pc' && user.role !== 'gm' && activeEncounter(ctx.state, scene.id)) {
    const map = parseMap(scene.published_metadata);
    if (map?.hex && (await watchedBy(ctx, scene.id, map, who))) return { status: 422, body: { error: 'An enemy sees you clearly. Break its line of sight first (behind a wall, a tree or in the dark) – then Hide.' } };
  }
  const worn = who.kind === 'pc' ? powersOf(ctx.state.tokens[who.tokenId]) : null, d = worn?.quiet ? Math.max(die(20), die(20)) : die(20), total = d + bonus + (worn?.blend ? 5 : 0);
  return mutate(user, repo, (s) => {
    const st = structuredClone(s);
    const e = activeEncounter(st, scene.id);
    if (e) {
      const err = useEconomy(st.sceneEncounters![scene.id], actor, viaBonus ? 'bonus' : 'action', { gm: user.role === 'gm', haste: !viaBonus && hasted(st, scene.id, actor) });
      if (err) return { ok: false, error: err };
      spend(st.sceneEncounters![scene.id], actor, { last: 'hide' });
      st.sceneEncounters![scene.id].version++;
    }
    addEffect(st, scene.id, actor, hiddenEffect(total, () => `fx-${crypto.randomUUID().slice(0, 8)}`));
    const text = `${name} ${e ? 'hides' : 'sneaks'}: Stealth d20 ${d} ${bonus >= 0 ? '+' : '−'} ${Math.abs(bonus)} = ${total}.`;
    logCombat(st, scene.id, text);
    return { ok: true, state: st, message: `${text} Enemies with a passive Perception up to ${total - 1} do not notice you until you attack, cast or stop sneaking.` };
  });
}

/** Search: an active Wisdom (Perception) check against every hidden opponent in sight; found ones are revealed. */
export async function searchFor(ctx: Ctx, map: SceneMap, searcher: Side): Promise<{ lines: string[]; found: string[]; heard: Heard[] }> {
  const state = ctx.state!, sceneId = ctx.sceneId!;
  const figures = await battleFigures(ctx, sceneId, map);
  const me = positionOf(figures, searcher);
  if (!me) return { lines: [], found: [], heard: [] };
  let bonus = 0;
  if (searcher.kind === 'pc') bonus = pcPerception(await gearOf(ctx, searcher.tokenId));
  else { const e = enemiesOf(state, sceneId).find((x) => x.id === searcher.id); if (e) bonus = npcPerception(state, e); }
  const d = die(20), total = d + bonus;
  const hidden = figures.filter((f) => f.side !== me.side && !f.down && hiddenOf(state, sceneId, f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id)));
  const found = hidden.filter((f) => (hiddenOf(state, sceneId, f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id))!.value ?? 0) <= total && inReach(map, me, f, 600).ok);
  // APEX 3.3 – what it cannot see it may still hear (outside initiative): only a direction, never who or where exactly
  const rules = sightRules(map), sees = (a: Axial, b: Axial) => rules.line(a, b), unseen = figures.filter((f) => f.kind === 'npc' && f.side !== me.side && !f.down && !found.includes(f) && (!sees(hexAt(map, me), hexAt(map, f)) || hidden.includes(f)));
  const heard = searcher.kind === 'pc' && !activeEncounter(state, sceneId) ? listen(state, sceneId, map, searcher.tokenId, hexAt(map, me), total, enemiesOf(state, sceneId).filter((e) => unseen.some((f) => f.id === e.id)), sees, true) : [];
  const ears = heard.length ? ` – hears something (${heard.sort((a, b) => a.ft - b.ft).slice(0, 2).map((h) => `${h.sound}, ${NEAR_LABEL[nearness(h.ft)]}`).join('; ')})` : '';
  return { lines: [`${me.name} searches: Perception d20 ${d} ${bonus >= 0 ? '+' : '−'} ${Math.abs(bonus)} = ${total}${found.length ? ` – finds ${found.map((f) => f.name).join(', ')}` : heard.length ? '' : ' – finds nothing'}${ears}.`], found: found.map((f) => (f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id))), heard };
}

// ---------------------------------------------------------------- enemy AI (APEX 2.7)

/** The behaviour of an NPC: its own setting, else its stat block's default. */
export function aiProfileOf(state: GameState, e: SceneEnemy): AiProfile {
  const block = statBlock(state, e.templateId);
  const base = block ? defaultProfile(block) : defaultProfile({ name: e.name, type: '', attacks: npcAttacks(e), areas: e.areas, buffs: e.buffs });
  return { tactic: e.ai?.tactic ?? base.tactic, mood: e.ai?.mood ?? base.mood };
}
export const aiControls = (state: GameState, sceneId: string, e: SceneEnemy | undefined) => !!e && !e.defeated && !!state.sceneAi?.[sceneId]?.on && !e.ai?.off;

/** APEX 2.9 – a creature's personality: the stat block's preset plus what the GM changed in the library. */
export function personalityFor(state: GameState, e: SceneEnemy): Personality {
  const p = creaturePersonality(statBlock(state, e.templateId), { name: e.name, ...(e.elite ? { elite: true } : {}), ...(e.abilities ? { abilities: e.abilities } : {}) });
  // APEX 2.11 – creatures of the Obelisk know no fear (no morale rolls, no surrender, no rally)
  return e.fearless ? { ...p, style: 'horde' } : p;
}
const sameSide = (a: SceneEnemy, b: SceneEnemy) => (a.side ?? 'enemy') === (b.side ?? 'enemy');
const sightOn = (map: SceneMap) => { const rules = sightRules(map); return (a: { x: number; y: number }, b: { x: number; y: number }) => rules.line(hexAt(map, a), hexAt(map, b)); };
/** Comrades a leader sees within 30 ft (`needy`: only those whose nerve is going). */
function rallyTargets(state: GameState, sceneId: string, map: SceneMap, leader: SceneEnemy, needy: boolean): SceneEnemy[] {
  const ft = feetBetween(map), sees = sightOn(map);
  return enemiesOf(state, sceneId).filter((t) => t.id !== leader.id && sameSide(t, leader) && !t.defeated && !t.morale?.surrendered && personalityFor(state, t).style !== 'horde'
    && ft(t, leader) <= 30 && sees(leader, t) && (!needy || (t.morale?.broken || (t.morale?.fatigue ?? 0) >= 2)));
}
/** What a creature takes in of the fight at the start of its turn (for its morale check). */
function moraleSituation(state: GameState, sceneId: string, map: SceneMap, npc: SceneEnemy, figures: Figure[]): MoraleSituation {
  const ft = feetBetween(map), sees = sightOn(map);
  const comrades = enemiesOf(state, sceneId).filter((e) => e.id !== npc.id && sameSide(e, npc));
  const standing = comrades.filter((e) => !e.defeated && e.hp > 0 && !e.morale?.surrendered);
  const mySide = npc.side === 'ally' ? 'party' : 'enemy';
  const foes = figures.filter((f) => f.side !== mySide && !f.down);
  const torches = torchesOf(state, sceneId);
  const lit = (f: Figure) => (f.kind === 'pc' ? torches.includes(f.id) : (() => { const e = enemiesOf(state, sceneId).find((x) => x.id === f.id); return !!e && enemyCarriesLight(e, statBlock(state, e.templateId)?.type); })());
  const near = (p: { x: number; y: number }, r: number) => ft(p, npc) <= r;
  const leaders = standing.filter((e) => near(e, 60) && sees(npc, e)).map((e) => leaderBonus(personalityFor(state, e)));
  return {
    alliesDown: comrades.filter((e) => e.defeated || e.hp <= 0).length,
    leaderDown: comrades.some((e) => (e.defeated || e.hp <= 0) && isLeader(personalityFor(state, e))),
    hp: Math.max(0, npc.hp / Math.max(1, npc.maxHp)),
    isolated: !standing.some((e) => near(e, 30) || sees(npc, e)),
    outnumbered: foes.filter((f) => near(f, 30)).length > standing.filter((e) => near(e, 30)).length + 1,
    lightNear: foes.some((f) => near(f, 15) && lit(f)),
    leaderBonus: Math.max(0, ...leaders),
    wisSave: npc.saves?.wis ?? Math.floor(((npc.abilities?.wis ?? 10) - 10) / 2),
  };
}

/**
 * Enemy AI (GM): `ai` switches it on or off for the scene, `npcAi` sets one creature's tactic / mood or takes it
 * out of the AI's hands, `aiStep` lets the AI do ONE thing (answer an opportunity attack, or one step of the turn of
 * an NPC whose turn it is). The GM's client calls `aiStep` while the AI is on; every step goes through the normal
 * rules (movement left, action economy, reach, range, line of sight), so the AI cannot do what the GM could not.
 */
/** APEX 3.8 – could this step fell a hero, or kill one for good? (GM only: the client asks for mercy.) */
const publicThreat = (t: Threat) => ({ id: t.id, kind: t.kind, tokenId: t.tokenId, name: t.name, by: t.by, what: t.what, until: t.until });
async function threatOf(ctx: Ctx, map: SceneMap, npc: SceneEnemy, step: AiStep): Promise<Threat | null> {
  if (npc.side === 'ally') return null;
  const state = ctx.state!, sceneId = ctx.sceneId!, most = (d: string) => { const x = parseDamage(d); return x ? x.count * x.sides + x.mod : 0; };
  let ids: string[] = [], dmg = 0, what = '';
  if (step.kind === 'attack') { const a = npcAttacks(npc)[step.attackIndex]; ids = [step.target]; what = a?.name ?? 'attack'; dmg = a ? most(a.damage) + (npc.talent?.sneak ?? 0) * 6 + (npc.talent?.smite ? 16 : 0) : 0; }
  else if (step.kind === 'cast') { const s = npcSpell(step.spell), d = s && npc.talent ? spellDice(s, step.slot, npc.talent.level, npc.talent.castMod) : null; if (!s || !d?.damage) return null; what = s.name; dmg = most(d.damage) * d.shots; if (s.kind === 'area') { const o = { x: npc.x, y: npc.y, z: groundFt(map)(npc) }, z = areaOn(map, o, { x: step.x!, y: step.y! }, { shape: s.shape!, sizeFt: s.sizeFt!, ...(s.fromSelf && s.shape === 'sphere' ? { fromSelf: true } : {}) } as never); ids = (await battleFigures(ctx, sceneId, map)).filter((f) => f.kind === 'pc' && z.has(f)).map((f) => pcActor(f.id)); } else ids = s.kind === 'heal' || s.kind === 'buff' ? [] : step.targets ?? []; }
  else if (step.kind === 'area') { const a = npc.areas?.[step.area]; if (!a) return null; what = a.name; dmg = most(a.damage); const z = areaOn(map, { x: npc.x, y: npc.y, z: groundFt(map)(npc) }, { x: step.x, y: step.y }, { shape: a.shape, sizeFt: a.sizeFt }); ids = (await battleFigures(ctx, sceneId, map)).filter((f) => f.kind === 'pc' && z.has(f)).map((f) => pcActor(f.id)); }
  let worst: Threat | null = null;
  for (const id of ids.filter((x) => x.startsWith('pc-')).map((x) => x.slice(3))) {
    const sheet = await sheetOf(ctx, id), hp = sheet.hitPoints, x = dyingOf(state, sceneId, id); if (!hp || sheet.wildShape || x?.dead || spared(state, sceneId, id)) continue;
    const down = hp.current <= 0, life = hp.current + hp.temp, kind = down ? (x && x.fail >= 2 ? 'death' as const : null) : dmg >= life + hp.max ? 'death' as const : dmg >= life ? 'down' as const : null;
    if (kind && (!worst || (kind === 'death' && worst.kind !== 'death'))) worst = { id: `thr-${crypto.randomUUID().slice(0, 8)}`, kind, tokenId: id, name: state.tokens[id]?.name ?? 'A hero', by: npc.name, what, until: Date.now() + (kind === 'death' ? 12000 : 4000) };
  }
  return worst;
}
async function aiRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM controls the enemy AI.' } };
  const sceneId = scene.id;
  if (v.action === 'ai') {
    if (typeof v.on !== 'boolean') return { status: 400, body: { error: 'Invalid AI switch.' } };
    return mutate(user, repo, (s) => { const st = structuredClone(s); st.sceneAi = { ...(st.sceneAi ?? {}), [sceneId]: { on: v.on as boolean } }; const text = v.on ? 'Enemy AI on: NPCs act on their own turns.' : 'Enemy AI off: the GM steers the NPCs.'; logCombat(st, sceneId, text); return { ok: true, state: st, message: text }; });
  }
  if (v.action === 'npcAi') {
    const profile = v.profile === undefined ? {} : parseProfile(v.profile);
    if (typeof v.id !== 'string' || !profile || (v.off !== undefined && typeof v.off !== 'boolean')) return { status: 400, body: { error: 'Invalid AI setting.' } };
    return mutate(user, repo, (s) => {
      const st = structuredClone(s);
      const e = enemiesOf(st, sceneId).find((x) => x.id === v.id);
      if (!e) return { ok: false, error: 'Creature not found.' };
      e.ai = { ...(e.ai ?? {}), ...profile, ...(v.off !== undefined ? { off: v.off as boolean } : {}) };
      if (!e.ai.off) delete e.ai.off;
      const p = aiProfileOf(st, e);
      return { ok: true, state: st, message: `${e.name}: ${e.ai.off ? 'steered by the GM' : `${p.tactic}, ${p.mood}`}.` };
    });
  }
  // ---- one AI step
  const map = parseMap(scene.published_metadata);
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId };
  const state = ctx.state;
  const idle = (why: string, wait = false): SceneResult => ({ status: 200, body: { ok: true, ai: { idle: !wait, wait, why } } });
  if (!state || !map?.hex) return idle('no battle map');
  if (!state.sceneAi?.[sceneId]?.on) return idle('AI is off');
  const call = (input: Record<string, unknown>) => sceneTurnRequest(user, 'POST', { sceneId, ...input }, repo);
  // opportunity attacks offered to AI creatures: take them (the cowardly let go)
  const offers = reactionsOf(state, sceneId);
  const mine = offers.find((o) => o.reactor.kind === 'npc' && (o.kind !== 'ready' || state.sceneReadied?.[sceneId]?.[npcActor(o.reactor.id)]?.kind === 'attack') && aiControls(state, sceneId, enemiesOf(state, sceneId).find((e) => e.id === o.reactor.id)));
  if (mine) {
    const e = enemiesOf(state, sceneId).find((x) => x.id === mine.reactor.id)!;
    const accept = mine.kind !== 'shield' && aiProfileOf(state, e).mood !== 'cowardly' && !e.morale?.broken && !e.morale?.surrendered && personalityFor(state, e).traits.mercy < 7;
    const r = await call({ action: 'reaction', offerId: mine.id, accept });
    return { ...r, body: { ...(r.body as object), ai: { actor: npcActor(e.id), step: 'reaction' } } };
  }
  if (offers.length) return idle('waiting for a reaction to be decided', true);
  const enc = activeEncounter(state, sceneId);
  if (!enc) return idle('no initiative');
  const actor = activeActors(enc).find((a) => a.startsWith('npc-') && aiControls(state, sceneId, enemiesOf(state, sceneId).find((e) => npcActor(e.id) === a)));
  // APEX 4.6 – the turn stands at somebody who has fled or fallen: nobody would ever end it
  if (!actor) {
    const gone = activeActors(enc).find((a) => { const e = a.startsWith('npc-') ? enemiesOf(state, sceneId).find((x) => npcActor(x.id) === a) : null; return e !== null && (!e || !!e.defeated); });
    if (gone && !activeActors(enc).some((a) => a.startsWith('pc-'))) { const r = await call({ action: 'endTurn', encounterId: enc.id, turnSerial: enc.turnSerial ?? 0 }); return { ...r, body: { ...(r.body as object), ai: { actor: gone, step: 'end', why: 'gone', done: true } } }; }
    return idle('no AI creature is on turn');
  }
  const npc = enemiesOf(state, sceneId).find((e) => npcActor(e.id) === actor)!;
  if (pausedMoveOf(state, sceneId, { kind: 'npc', id: npc.id })) return idle('waiting for an opportunity attack', true);
  // the last enemy gave up or fled: the fight is over, there is no turn left to end
  const end = async (_why: string): Promise<SceneResult> => { const now = (await repo.loadState(user.campaignId))?.state; return now && !activeEncounter(now, sceneId) ? { status: 200, body: { ok: true } } : call({ action: 'endTurn', encounterId: enc.id, turnSerial: enc.turnSerial ?? 0, actor }); };
  // APEX 3.8 – waiting for the GM's word (or for the moment to pass)
  const waitFor = state.sceneMercy?.[sceneId]?.threat; if (waitFor && !waitFor.decided && Date.now() < waitFor.until && waitFor.turn === `${enc.id}:${enc.turnSerial ?? 0}:${actor}`) return { status: 200, body: { ok: true, ai: { idle: false, wait: true, why: 'the GM is warned', danger: publicThreat(waitFor) } } };
  // runaway guard: a turn is at most 18 AI steps
  const turnKey = `${enc.id}:${enc.turnSerial ?? 0}:${actor}`;
  const steps = state.sceneAi[sceneId].turn === turnKey ? state.sceneAi[sceneId].steps ?? 0 : 0;
  await mutate(user, repo, (s) => { const st = structuredClone(s); if (st.sceneAi?.[sceneId]) st.sceneAi[sceneId] = { ...st.sceneAi[sceneId], turn: turnKey, steps: steps + 1 }; return { ok: true, state: st }; });
  let step: AiStep;
  let moraleNote = '';
  // APEX 3.8 – a warned blow: the GM had a moment to be merciful, now it falls
  const warned = state.sceneMercy?.[sceneId]?.threat?.turn === turnKey ? state.sceneMercy[sceneId].threat! : null;
  if (warned) { step = warned.step as AiStep; await mutate(user, repo, (s) => { const st = structuredClone(s); if (st.sceneMercy?.[sceneId]) delete st.sceneMercy[sceneId].threat; return { ok: true, state: st }; }); }
  else if (steps < 18 && !incapacitated(state, sceneId, actor) && !budgetOf(enc, actor).bonus && effectsOf(state, sceneId, actor).some((e) => e.key === 'prone' && !e.mods.incapacitated)) step = { kind: 'standUp', why: 'gets up' };
  else if (steps >= 18 || incapacitated(state, sceneId, actor)) step = { kind: 'end', why: steps >= 18 ? 'out of ideas' : 'incapacitated' };
  else {
    // everybody on the map as the planner sees them
    const figures = await battleFigures(ctx, sceneId, map);
    // APEX 2.9 – morale: what shook it since its last turn (hidden; the GM reads the rolls)
    const pers = personalityFor(state, npc);
    if (steps === 0 && pers.style !== 'horde' && !npc.morale?.surrendered) {
      const res = rollMorale(pers, npc.morale ?? { fatigue: 0 }, moraleSituation(state, sceneId, map, npc, figures), d20);
      const changed = JSON.stringify(res.state) !== JSON.stringify(npc.morale ?? { fatigue: 0 });
      if (changed) {
        await mutate(user, repo, (s) => {
          const st = structuredClone(s);
          const t = enemiesOf(st, sceneId).find((x) => x.id === npc.id);
          if (t) t.morale = res.state;
          if (res.broke) logCombat(st, sceneId, `${npc.name} loses its nerve and breaks!`);
          return { ok: true, state: st };
        });
        npc.morale = res.state;
      }
      moraleNote = res.lines.length ? `${npc.name} – ${res.lines.join('; ')}` : '';
    }
    const ground = groundFt(map);
    const passive = npcPassivePerception(state, npc);
    const others: AiFigure[] = [];
    let friendHurt = false;
    for (const f of figures) {
      const key = f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id);
      if (key === actor) continue;
      let hp = 1, down = !!f.down;
      if (f.kind === 'pc') { const hpNow = (await sheetOf(ctx, f.id)).hitPoints; if (hpNow && hpNow.max > 0) { hp = Math.max(0, hpNow.current / hpNow.max); down = hpNow.current <= 0; } }
      else { const e = enemiesOf(state, sceneId).find((x) => x.id === f.id); if (e) hp = Math.max(0, e.hp / Math.max(1, e.maxHp)); }
      const hidden = hiddenOf(state, sceneId, key);
      const side = f.side;
      if (side === (npc.side === 'ally' ? 'party' : 'enemy') && (hp < 1 || down)) friendHurt = true;
      const lit = f.kind === 'pc' ? torchesOf(state, sceneId).includes(f.id) : (() => { const e = enemiesOf(state, sceneId).find((x) => x.id === f.id); return !!e && enemyCarriesLight(e, statBlock(state, e.templateId)?.type); })();
      others.push({ id: key, name: f.name, side, x: f.x, y: f.y, alt: (f.z ?? ground(f)) - ground(f), hp, ...(down ? { down: true } : {}), ...(hidden && (hidden.value ?? 0) > passive ? { unseen: true } : {}), ...(lit ? { light: true } : {}), ...(concentrating(state, sceneId, key) ? { focus: true } : {}), fx: effectsOf(state, sceneId, key).map((e) => e.key) });
    }
    let lost: { x: number; y: number; ft: number } | null = null;
    // APEX 3.9 – fair play: it only knows who its side sees right now (light, darkvision and walls count), who stands near
    // enough to be heard, or whoever hurt it a moment ago; the rest is unknown to it
    {
      const list = enemiesOf(state, sceneId).filter((e) => !e.defeated && (e.side ?? 'enemy') === (npc.side ?? 'enemy') && !incapacitated(state, sceneId, npcActor(e.id))), pcsHere = figures.filter((f) => f.kind === 'pc').map((f) => ({ tokenId: f.id, userId: '', stored: false, x: f.x, y: f.y }));
      const eyes = list.map((e) => { const se = sensesFromText(statBlock(state, e.templateId)?.senses); return { at: { x: e.x, y: e.y }, darkvisionFt: Math.max(e.darkvisionFt ?? 0, statBlock(state, e.templateId)?.darkvisionFt ?? 0, se.darkvisionFt), blindFt: se.blindFt, altFt: altitudeOf(state, sceneId, npcActor(e.id)) }; });
      const view = sceneVision(map, clockFor(state, sceneId), eyes, carriedLights(state, sceneId, pcsHere));
      for (const f of others) if (f.side !== (npc.side === 'ally' ? 'party' : 'enemy') && !f.unseen) { const k = hexKeyAt(map, f), ft = distance(hexAt(map, f), hexAt(map, npc)) * (map.unitsPerCell || 5); if (!view.has(floorKey(k, storeyAt(map, k, f.alt))) && ft > passive * 3) { f.unseen = true; if (!lost || ft < lost.ft) lost = { x: f.x, y: f.y, ft }; } }
    }
    const b = budgetOf(enc, actor);
    const speeds = npcSpeeds(npc, effectsOf(state, sceneId, actor));
    const base = speedZero(state, sceneId, actor) ? 0 : effectiveSpeed(state, sceneId, actor, speeds.fly ? Math.max(speeds.fly, 0) : npc.speedFt) * (b.dash ? 2 : 1);
    const multi = Math.max(1, npc.multiattack ?? 1);
    const attacksLeft = !b.action ? multi : b.attackAction ? Math.max(0, multi - (b.attacks ?? 0)) : 0;
    const traits = (statBlock(state, npc.templateId)?.traits ?? []).map((t) => t.name).join(' ');
    const used = (name: string, uses?: number | null) => (uses ? Math.max(0, uses - (npc.areaUsed?.[name] ?? 0)) : null);
    const me: AiSelf = {
      id: actor, name: npc.name, side: npc.side === 'ally' ? 'party' : 'enemy', x: npc.x, y: npc.y, alt: altitudeOf(state, sceneId, actor), hp: Math.max(0, npc.hp / Math.max(1, npc.maxHp)),
      profile: aiProfileOf(state, npc), attacks: npcAttacks(npc), attacksLeft, actionFree: !b.action, bonusFree: !b.bonus, dashed: !!b.dash, moveLeft: Math.max(0, base - (b.moved ?? 0)),
      ...(speeds.fly ? { flyFt: speeds.fly } : {}), ...(speeds.climb ? { climbFt: speeds.climb } : {}),
      areas: (npc.areas ?? []).map((a, index) => ({ ...a, index, left: used(a.name, a.uses) })), buffs: (npc.buffs ?? []).map((x, index) => ({ ...x, index, left: used(x.name, x.uses) })),
      ...(/nimble escape|cunning action/i.test(traits) || npc.talent?.nimble ? { nimble: true } : {}), provoked: friendHurt || npc.hp < npc.maxHp,
      traits: pers.traits, lightShy: pers.lightShy, morale: npc.morale?.surrendered ? 'surrendered' : npc.morale?.broken ? 'broken' : (npc.morale?.fatigue ?? 0) > 0 ? 'shaken' : 'steady',
      ...(isLeader(pers) ? { rallyable: rallyTargets(state, sceneId, map, npc, true).length } : {}),
      ...(surrenders(pers, npc.abilities?.int ?? 10) ? { canSurrender: true } : {}),
    };
    // APEX 3.8 – the class: spells with a slot left, what is unspent
    const tal = npc.talent, spentOf = (k: string) => npc.spent?.[k] ?? 0, mine2 = effectsOf(state, sceneId, actor);
    if (lost) { const l = lost as { x: number; y: number }; me.rumour = { x: l.x, y: l.y }; }
    me.round = enc.round; me.fx = mine2.map((e) => e.key);
    if (tal) {
      Object.assign(me, { dc: tal.dc, toHit: tal.toHit, concentrating: concentrating(state, sceneId, actor), slotCast: npc.spent?.castSerial === (enc.turnSerial ?? 0) + 1 });
      me.spells = tal.spells.flatMap((id): AiSpell[] => { const s = npcSpell(id), slot = s && s.cost !== 'reaction' ? slotFor(npc, s) : null; if (!s || slot === null) return []; const d = spellDice(s, slot, tal.level, tal.castMod), x = d.damage ? parseDamage(d.damage) : null; return [{ id: s.id, name: s.name, level: s.level, slot, kind: s.kind, cost: s.cost, rangeFt: s.rangeFt, dmg: x ? (x.count * (x.sides + 1)) / 2 + x.mod : 0, shots: d.shots, shape: s.shape, sizeFt: s.sizeFt, fromSelf: s.fromSelf, condition: s.condition, key: s.effect?.key, conc: s.conc, targets: s.targets, none: s.none }]; });
      me.can = { rage: (tal.rage ?? 0) > spentOf('rage'), raging: mine2.some((e) => e.key === 'rage'), reckless: !!tal.reckless && !mine2.some((e) => e.key === 'reckless'), surge: (tal.surge ?? 0) > spentOf('surge') && !b.surged, secondWind: (tal.secondWind ?? 0) > spentOf('secondWind'), layOnHands: (tal.layOnHands ?? 0) - spentOf('layOnHands'), flurry: tal.flurry, hide: tal.nimble };
    } else if (me.nimble) me.can = { hide: true };
    if (me.can) Object.assign(me.can, { hidden: !!hiddenOf(state, sceneId, actor), readied: !!state.sceneReadied?.[sceneId]?.[actor] });
    const trial = Object.values(state.obelisk?.runs ?? {}).find((x) => x.sceneId === sceneId);
    if (trial?.extract) me.escape = trial.extract;
    const mineFloor = storeyAt(map, hexKeyAt(map, npc), me.alt), onFloor = (f: { x: number; y: number; alt: number }) => storeyAt(map, hexKeyAt(map, f), f.alt);
    if (!storeysOf(map)) step = planAiStep(map, me, others);
    else {
      // APEX 3.7 – it plans on its own floor; if everybody it is after is on another one, it takes the stairs
      const rules = sightRules(map), rel = (f: { x: number; y: number; alt: number }) => Math.max(0, f.alt - floorUnder(map, hexKeyAt(map, f), mineFloor) * STOREY_FT), foes = others.filter((f) => f.side !== me.side && !f.down);
      const near = foes.filter((f) => onFloor(f) === mineFloor || rules.line(hexAt(map, npc), hexAt(map, f), { a: me.alt / 5, b: f.alt / 5 })), cut = cutAt(map, mineFloor);
      const goal = near.length || !foes.length ? null : onFloor(foes.reduce((a, f) => (distance(hexAt(map, f), hexAt(map, npc)) < distance(hexAt(map, a), hexAt(map, npc)) ? f : a)));
      const steps = goal === null ? [] : goal > mineFloor ? stairsAt(map, mineFloor) : stairsAt(map, mineFloor - 1), next = goal === null ? 0 : goal > mineFloor ? mineFloor + 1 : mineFloor - 1, here = hexKeyAt(map, npc);
      const taken = new Set(others.filter((f) => !f.down && onFloor(f) === mineFloor).map((f) => hexKeyAt(map, f)));
      if (steps.includes(here) && me.moveLeft >= STOREY_FT) step = { kind: 'move', x: npc.x, y: npc.y, storey: next, why: next > mineFloor ? 'goes up the stairs' : 'goes down the stairs' };
      else {
        const reach = steps.length && me.moveLeft >= 5 ? hexReach(cut, npc, me.moveLeft) : null, far = steps.length && reach && !steps.some((k) => reach.has(k)) ? hexReach(cut, npc, 400) : null;
        const best = reach ? [...reach.keys()].filter((k) => k !== here && !taken.has(k)).sort((a, b) => { const d = (k: string) => Math.min(...steps.filter((s) => !far || far.has(s)).map((s) => distance(parseKey(k), parseKey(s)))); return d(a) - d(b); })[0] : undefined, close = (k: string) => Math.min(...steps.map((s) => distance(parseKey(k), parseKey(s))));
        if (best && close(best) < close(here)) { const c = hexCentre(map, parseKey(best)); step = { kind: 'move', x: c.x, y: c.y, why: 'makes for the stairs' }; }
        else step = planAiStep(cut, { ...me, alt: rel(me) }, others.filter((f) => f.side === me.side || near.includes(f)).filter((f) => onFloor(f) <= mineFloor || near.includes(f)).map((f) => ({ ...f, alt: floorUnder(map, hexKeyAt(map, f), mineFloor) > onFloor(f) ? STOREY_FT : rel(f) })));
      }
    }
  }
  const side = (id: string) => (id.startsWith('pc-') ? { kind: 'pc', tokenId: id.slice(3) } : { kind: 'npc', id: id.slice(4) });
  if (!warned && !obeliskScene(state, sceneId)) {
    const threat = await threatOf(ctx, map, npc, step);
    if (threat) { await mutate(user, repo, (s) => { const st = structuredClone(s); st.sceneMercy = { ...(st.sceneMercy ?? {}), [sceneId]: { ...(st.sceneMercy?.[sceneId] ?? {}), threat: { ...threat, step, turn: turnKey } } }; return { ok: true, state: st }; }); return { status: 200, body: { ok: true, ai: { idle: false, wait: true, why: 'the GM is warned', danger: publicThreat(threat) } } }; }
  }
  let r: SceneResult;
  switch (step.kind) {
    case 'move': r = await call({ action: 'enemyMove', id: npc.id, x: step.x, y: step.y, ...(step.alt !== undefined ? { alt: step.alt } : {}), ...(step.storey !== undefined ? { storey: step.storey } : {}), careful: true }); break;
    case 'attack': r = await call({ action: 'strike', attacker: { kind: 'npc', id: npc.id }, target: side(step.target), attackIndex: step.attackIndex, ...(step.viaBonus ? { bonus: true } : {}) }); break;
    case 'cast': r = await call({ action: 'npcCast', id: npc.id, spell: step.spell, slot: step.slot, ...(step.targets ? { targets: step.targets.map(side) } : {}), ...(step.x !== undefined ? { point: { x: step.x, y: step.y } } : {}) }); break;
    case 'feature': r = await call({ action: 'npcFeature', id: npc.id, feature: step.feature, ...(step.target ? { target: step.target.slice(4) } : {}) }); break;
    case 'ready': r = await call({ action: 'ready', actor: { kind: 'npc', id: npc.id }, kind: 'attack', attackIndex: step.attackIndex, when: 'reach' }); break;
    case 'area': r = await call({ action: 'npcArea', id: npc.id, area: step.area, point: { x: step.x, y: step.y } }); break;
    case 'buff': r = await call({ action: 'npcBuff', id: npc.id, buff: step.buff }); break;
    case 'rally': r = await call({ action: 'npcRally', id: npc.id }); break;
    case 'surrender': {
      await mutate(user, repo, (s) => {
        const st = structuredClone(s);
        const t = enemiesOf(st, sceneId).find((x) => x.id === npc.id);
        if (t) { t.morale = { ...(t.morale ?? { fatigue: 0 }), surrendered: true }; delete t.morale.broken; }
        logCombat(st, sceneId, `🏳 ${npc.name} throws down its weapons and surrenders.`);
        return { ok: true, state: st };
      });
      r = await end('surrendered');
      break;
    }
    case 'escape': {
      await mutate(user, repo, (s) => {
        const st = structuredClone(s), t = enemiesOf(st, sceneId).find((x) => x.id === npc.id);
        if (t) { t.defeated = true; t.escaped = true; }
        logCombat(st, sceneId, `🏃 ${npc.name} ${step.why}.`);
        return { ok: true, state: st };
      });
      r = await end('escaped');
      break;
    }
    case 'standUp': r = await call({ action: 'condition', target: { kind: 'npc', id: npc.id }, condition: 'prone', add: false }); break;
    case 'standard': r = await call({ action: 'standard', actor: { kind: 'npc', id: npc.id }, act: step.act, ...(step.viaBonus ? { viaBonus: true } : {}) }); break;
    default: r = await end(step.why);
  }
  // a step the rules refuse ends the turn instead of trying it again and again
  let done = step.kind === 'end' || step.kind === 'surrender' || step.kind === 'escape';
  if (r.status !== 200 && step.kind !== 'end') { const refused = (r.body as { error?: string }).error ?? 'refused'; r = await end(refused); done = true; if (r.status === 200) (r.body as { message?: string }).message = `${npc.name} (AI) ends its turn – ${refused}`; }
  return { ...r, body: { ...(r.body as object), ai: { actor, step: step.kind, why: step.why, done, ...(moraleNote ? { morale: moraleNote } : {}) } } };
}

// ---------------------------------------------------------------- APEX 3.4: using things, jumping

/** Drink a potion (or pour it into an ally next to you), throw a flask: takes the action, uses one up. */
async function useItemRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (typeof v.tokenId !== 'string' || typeof v.itemId !== 'string') return { status: 400, body: { error: 'Choose an item.' } };
  const me: Side = { kind: 'pc', tokenId: v.tokenId }, actor = actorOf(me), itemId = v.itemId;
  if (!controls(user, me)) return { status: 403, body: { error: 'This is not your character.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  const map = parseMap(scene.published_metadata), ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id }, token = ctx.state?.tokens[me.tokenId], item = token?.inventory.find((x) => x.id === itemId), use = item && useOf(item);
  if (!ctx.state || !token || !map?.hex) return { status: 404, body: { error: 'Character unavailable.' } };
  // APEX 4.1 – Pearl of Power: a spent slot comes back
  const pearl = item && artifactDef(item.uniqueId)?.slotBack;
  if (item && pearl) {
    if (!castsOf(token).some((x) => x.item.id === item.id && x.left)) return { status: 422, body: { error: `${item.name} is empty until the next long rest, or not in an artifact slot.` } };
    const row = await repo.loadSheet(user.campaignId, me.tokenId), sheet = await sheetOf(ctx, me.tokenId), back = spellSlots(sheet).filter((x) => x.level <= pearl && x.max !== null && x.current < x.max).at(-1);
    if (!back) return { status: 422, body: { error: `No spell slot of up to level ${pearl} is spent.` } };
    const no = useEconomy(activeEncounter(structuredClone(ctx.state), scene.id), actor, 'action', { gm: user.role === 'gm' }); if (no) return { status: 409, body: { error: no } };
    if ((await repo.saveSheet(user.campaignId, me.tokenId, { ...sheet, resources: sheet.resources.map((r) => (r.id === back.id ? { ...r, current: r.current + 1 } : r)) }, row?.version ?? 0, user.id)) === null) return { status: 409, body: { error: 'The character sheet changed meanwhile – try again.' } };
    const text = `${token.name} closes a hand around the ${item.name}: a level ${back.level} spell slot returns.`;
    return mutate(user, repo, (s) => { const st = structuredClone(s), live = activeEncounter(st, scene.id) ? st.sceneEncounters![scene.id] : null; useEconomy(live, actor, 'action', { gm: user.role === 'gm' }); if (live) live.version++; const i = st.tokens[me.tokenId].inventory.find((x) => x.id === itemId); if (i) i.used = 1; logCombat(st, scene.id, text); return { ok: true, state: st, message: text }; });
  }
  if (!item || !use) return { status: 422, body: { error: 'That cannot be used up.' } };
  if (incapacitated(ctx.state, scene.id, actor)) return { status: 409, body: { error: `${token.name} is incapacitated.` } };
  const target = sideOf(v.target) ?? (use.kind === 'throw' ? null : me);
  if (!target) return { status: 422, body: { error: `Choose a target for ${item.name}.` } };
  const figures = await battleFigures(ctx, scene.id, map), mine = positionOf(figures, me), at = positionOf(figures, target);
  if (!mine || !at) return { status: 404, body: { error: 'Target not on the map.' } };
  // APEX 3.9 – a healing potion can be thrown over: 20 ft, half of it finds the mouth
  const thrown = v.thrown === true && use.kind === 'heal' && actorOf(target) !== actor, far = feetBetween(map)(mine, at), limit = use.kind === 'throw' || thrown ? 20 : 5;
  if (far > limit) return { status: 422, body: { error: `${at.name} is ${far} ft away – ${item.name} reaches ${limit} ft.` } };
  // healing goes to friends; a drink is quick for those with Fast Hands
  // APEX 4.1 (house rule): drinking, giving and throwing are a bonus action; once that is spent, the action does it, too
  const quick = use.kind !== 'stabilise', kind = quick && !budgetOf(activeEncounter(ctx.state, scene.id), actor).bonus ? 'bonus' as const : 'action' as const;
  const pre = useEconomy(activeEncounter(structuredClone(ctx.state), scene.id), actor, kind, { gm: user.role === 'gm', haste: kind === 'action' && hasted(ctx.state, scene.id, actor) });
  if (pre) return { status: 409, body: { error: pre } };
  const full = use.dice ? rollDice(parseDamage(use.dice)!).total : 0, rolled = thrown ? Math.max(1, Math.ceil(full / 2)) : full;
  // the item goes first: a second click finds it gone
  let text = '';
  const done = await mutate(user, repo, (s) => {
    const st = structuredClone(s), t = st.tokens[me.tokenId], it = t.inventory.find((x) => x.id === itemId);
    if (!it) return { ok: false, error: `${item.name} is used up.` };
    // APEX 4.0 – inside the Obelisk it is noted: it comes back afterwards
    if (it.quantity > 1) it.quantity -= 1; else { t.inventory = t.inventory.filter((x) => x.id !== itemId); reconcileEquipment(t); }
    const e = st.sceneEncounters?.[scene.id];
    const err = useEconomy(e?.status === 'active' ? e : null, actor, kind, { gm: user.role === 'gm', haste: kind === 'action' && hasted(st, scene.id, actor) });
    if (err) return { ok: false, error: err };
    if (e?.status === 'active') { spend(e, actor, { last: item.name }); e.version++; }
    const self = actorOf(target) === actor;
    text = `${token.name} ${use.kind === 'throw' ? `throws ${item.name} at ${at.name}: ${rolled} ${use.type} damage` : use.kind === 'heal' ? `${self ? 'drinks' : thrown ? `throws ${at.name}` : `gives ${at.name}`} ${item.name}: +${rolled} hit points${thrown ? ` (half of ${full})` : ''}` : `uses ${item.name}${self ? '' : ` on ${at.name}`}`}`;
    if (target.kind === 'npc' && rolled) { const w = updateEnemy(st, scene.id, target.id, { hpDelta: use.kind === 'throw' ? -rolled : rolled }); if (w.ok) Object.assign(st, w.state); }
    pushFx(st, scene.id, [{ kind: use.kind === 'throw' ? 'hit' : 'heal', from: actor, to: actorOf(target), ...(rolled ? { amount: rolled } : {}), label: item.name, element: use.kind === 'throw' ? elementOf(use.type) : 'heal', ranged: far > 5 }]);
    if (use.kind === 'throw' && reveal(st, scene.id, actor)) text += ' (no longer hidden)';
    return { ok: true, state: st, message: text };
  });
  if (done.status !== 200) return done;
  let hp = '';
  if (target.kind === 'pc') {
    if (use.kind === 'heal') hp = await healPc(user, repo, ctx, target.tokenId, rolled);
    else if (use.kind === 'throw') hp = await damagePc(user, repo, ctx, target.tokenId, rolled, { type: use.type });
    else if (use.kind === 'stabilise' && ((await sheetOf(ctx, target.tokenId)).hitPoints?.current ?? 1) <= 0) hp = await healPc(user, repo, ctx, target.tokenId, 1);
  }
  const line = `${text}${hp}.`;
  await mutate(user, repo, (s) => { const st = structuredClone(s); logCombat(st, scene.id, line); return { ok: true, state: st }; });
  const said: SceneResult = { ...done, body: { ...(done.body as object), message: line } };
  return use.kind === 'throw' && !activeEncounter(ctx.state, scene.id) ? opening(user, repo, scene, map, me, !!hiddenOf(ctx.state, scene.id, actor), said) : said;
}

/** Jump: a leap straight ahead, over gaps, water and low obstacles (Athletics when it is far or dangerous). */
async function jumpRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const p = v.point as { x?: unknown; y?: unknown } | undefined;
  if (typeof v.tokenId !== 'string' || typeof p?.x !== 'number' || typeof p.y !== 'number') return { status: 400, body: { error: 'Choose where to jump.' } };
  if (!controls(user, { kind: 'pc', tokenId: v.tokenId })) return { status: 403, body: { error: 'This is not your character.' } };
  if (!(await playerInScene(user, repo, scene.id))) return { status: 409, body: { error: 'You are not in this scene.' } };
  return jumpPc(user, repo, scene.id, v.tokenId, { x: p.x, y: p.y });
}
