/**
 * Scene combat (first version): generic enemies, the 4×4 arrival area, carried light and simple
 * attacks. Pure rules shared by the server and the tests.
 *
 *  - Enemies live per scene in the game state. The GM places, moves and removes them; players see an
 *    enemy only while its hex is visible to them (filtered on the server).
 *  - Attacks: d20 + attack bonus against AC; a natural 20 doubles the damage dice, a natural 1 misses.
 *    Players attack on their own turn (one attack per turn) within reach/range and line of sight.
 *    Advantage/disadvantage, saving throws and spells are still resolved by hand by the GM.
 *  - Enemy stats are SRD 5.1 basics (no flavour text), enough to try out a fight.
 */
import type { FigureLook } from './figure.js';
import { countedName, describeLook } from './individual.js';
import type { GameState } from './types.js';
import { BUILTIN_BESTIARY, displayName, initBonus, statBlock, type AbilityKey, type NpcArea, type NpcAttack, type StatBlock, partyLevel } from './bestiary.js';
import { concreteId } from './npcClasses.js';
import { activeEncounter } from './sceneTurns.js';
import { orderParticipants } from './sceneOperations.js';

/** Compact view of a library creature (kept for older callers). */
export interface EnemyTemplate { id: string; name: string; ac: number; hp: number; speedFt: number; init: number; attack: { name: string; bonus: number; damage: string; reachFt: number; rangeFt?: number }; color: string; icon: string; darkvisionFt: number }
const templateOf = (b: StatBlock): EnemyTemplate => ({ id: b.id, name: displayName(b), ac: b.ac, hp: b.hp, speedFt: b.speedFt, init: initBonus(b), attack: legacyAttack(b.attacks[0]), color: b.color, icon: b.icon, darkvisionFt: b.darkvisionFt });
const legacyAttack = (a: NpcAttack | undefined) => (a ? { name: a.name, bonus: a.bonus, damage: a.damage, reachFt: a.reachFt, ...(a.rangeFt ? { rangeFt: a.rangeFt } : {}) } : { name: 'Unarmed', bonus: 0, damage: '1', reachFt: 5 });
export const ENEMY_TEMPLATES: EnemyTemplate[] = BUILTIN_BESTIARY.map(templateOf);

export interface SceneEnemy {
  legendarySaves?: number;
  /** APEX 4.0 – throwing weapons it no longer holds, by name */
  thrown?: Record<string, number>;
  /** APEX 4.2 – called by a spell: goes when the caster's concentration ends */
  summon?: { actor: string; spell: string; conc: boolean };
  id: string;
  templateId: string;
  /** APEX 2.1: this figure's own low-poly look (else the stat block's, else automatic). */
  look?: FigureLook;
  name: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  ac: number;
  speedFt: number;
  init: number;
  attack: EnemyTemplate['attack'];
  /** APEX 1.2 stat block copy (older saves only have `attack`). */
  attacks?: NpcAttack[];
  multiattack?: number;
  abilities?: Record<AbilityKey, number>;
  saves?: Partial<Record<AbilityKey, number>>;
  areas?: NpcArea[];
  buffs?: import('./bestiary.js').NpcBuff[];
  /** APEX 3.8 – class and level (npcClasses.ts), and what it has spent of it in this fight (slot1 …, surge, rage …). */
  talent?: import('./npcClasses.js').NpcTalent;
  spent?: Record<string, number>;
  /** Area ability name → uses spent this encounter. */
  areaUsed?: Record<string, number>;
  elite?: boolean;
  color: string;
  icon: string;
  defeated?: boolean;
  /** APEX 3.4 – it got away (nothing lies on the map). */
  escaped?: boolean;
  /** APEX 3.6 – what it wears (GM only until the fight is won, items/enemyGear.ts). */
  gear?: import('./items/enemyGear.js').WornByEnemy[];
  /** The journal has told of its end. */
  told?: boolean;
  /** APEX: 'ally' = a GM-controlled companion fighting with the party (default 'enemy'). */
  side?: 'enemy' | 'ally';
  darkvisionFt?: number;
  /** APEX 1.9 – flying / climbing speed (from the stat block). */
  flyFt?: number;
  climbFt?: number;
  /** APEX 1.6 – temporary hit points (spent before hit points, never stack: the higher value stays). */
  tempHp?: number;
  /** APEX 2.7 – enemy AI: this creature's own tactic / mood (else the stat block's default); `off`: the GM steers it by hand. */
  ai?: { off?: boolean; tactic?: import('./enemyAi.js').Tactic; mood?: import('./enemyAi.js').Mood };
  /** APEX 3.3 – how it reacts before a fight (else by its personality, see alertness.ts). */
  temper?: import('./alertness.js').Temper;
  /** APEX 3.3 – still alive when the GM ended the fight: it keeps the peace until somebody strikes again. */
  calm?: boolean;
  /** APEX 2.6 – carries a light (torch, lantern); unset: humanoids and giants without darkvision carry one, others don't. */
  light?: boolean;
  /** APEX 2.8 – this figure as a man or a woman (else the stat block's choice, else automatic). */
  sex?: 'male' | 'female';
  /** APEX 2.9 – hidden combat fatigue and morale in this fight (see morale.ts). */
  morale?: import('./morale.js').MoraleState;
  /** APEX 2.11 – bound by the Obelisk: no morale (it neither breaks, flees nor surrenders) – it fights until it falls. */
  fearless?: boolean;
  /** APEX 2.9 – the seed of this creature's own look (coat, markings, face); older creatures use their id. */
  seed?: string;
  /** APEX 3.7 – what it looks like, in words (tooltips). */
  looks?: string;
}
/** APEX 2.6 – whether an NPC carries a light now. */
export const enemyCarriesLight = (e: Pick<SceneEnemy, 'light' | 'darkvisionFt' | 'defeated'>, type = '') => !e.defeated && (e.light ?? (/humanoid|giant/i.test(type) && !((e.darkvisionFt ?? 0) > 0)));
/** APEX 2.6 – the GM lights or puts out an NPC's light. */
export function setEnemyLight(prev: GameState, sceneId: string, id: string, on: boolean): Result {
  const e = enemiesOf(prev, sceneId).find((x) => x.id === id);
  if (!e) return { ok: false, error: 'Enemy not found.' };
  const state = structuredClone(prev);
  enemiesOf(state, sceneId).find((x) => x.id === id)!.light = on;
  return { ok: true, state, message: on ? `${e.name} carries a light.` : `${e.name} puts out its light.` };
}

/** APEX 2.8 – the GM shows one creature as a man or a woman (null: back to the stat block's choice). */
export function setEnemySex(prev: GameState, sceneId: string, id: string, sex: 'male' | 'female' | null): Result {
  const e = enemiesOf(prev, sceneId).find((x) => x.id === id);
  if (!e) return { ok: false, error: 'Enemy not found.' };
  const state = structuredClone(prev);
  const t = enemiesOf(state, sceneId).find((x) => x.id === id)!;
  if (sex) t.sex = sex; else delete t.sex;
  return { ok: true, state };
}

export interface CombatLogEntry { id: number; at: string; text: string }

/** Carried light (torch, lantern): bright 20 ft + dim 20 ft – treated as 40 ft of light. */
export const CARRIED_LIGHT_FT = 40;

type Result = { ok: true; state: GameState; message?: string } | { ok: false; error: string };

export const enemiesOf = (state: Pick<GameState, 'sceneEnemies'>, sceneId: string): SceneEnemy[] => state.sceneEnemies?.[sceneId] ?? [];
export const torchesOf = (state: Pick<GameState, 'sceneLights'>, sceneId: string): string[] => state.sceneLights?.[sceneId] ?? [];

export function setCarriedLight(prev: GameState, sceneId: string, tokenId: string, on: boolean): Result {
  if (!prev.tokens[tokenId]) return { ok: false, error: 'Character unavailable.' };
  const current = torchesOf(prev, sceneId);
  if (current.includes(tokenId) === on) return { ok: true, state: prev };
  const state = structuredClone(prev);
  state.sceneLights = { ...(state.sceneLights ?? {}), [sceneId]: on ? [...current, tokenId] : current.filter((t) => t !== tokenId) };
  return { ok: true, state, message: on ? `${prev.tokens[tokenId].name} lights a torch.` : `${prev.tokens[tokenId].name} puts out the light.` };
}

/** APEX 3.4 – how much enemies can take: the campaign's setting (the Obelisk follows it, too). */
export const FOE_STRENGTH = { normal: { label: 'As in the book', hp: 1, toHit: 0 }, hardy: { label: 'Hardy: +20 % hit points, +1 to hit', hp: 1.2, toHit: 1 }, fierce: { label: 'Fierce: +45 % hit points, +2 to hit', hp: 1.45, toHit: 2 } } as const;
export type FoeStrength = keyof typeof FOE_STRENGTH;
const toughOf = (s: Pick<GameState, 'foeStrength'>, side: 'enemy' | 'ally') => FOE_STRENGTH[side === 'ally' ? 'normal' : s.foeStrength ?? 'hardy'];

export function addEnemy(prev: GameState, sceneId: string, id: string, templateId: string, at: { x: number; y: number }, name: string | undefined, roll: number | null, side: 'enemy' | 'ally' = 'enemy', /** APEX 2.9 – the land's colour (coats that blend in) */ tone?: string): Result {
  // APEX 3.8 – “follows the party” becomes the level of this moment: it stays what it was when it stepped onto the map
  templateId = concreteId(templateId, partyLevel(prev));
  const b = statBlock(prev, templateId);
  if (!b) return { ok: false, error: 'Unknown enemy.' };
  if (enemiesOf(prev, sceneId).length >= 60) return { ok: false, error: 'Too many enemies on this map.' };
  const t = templateOf(b), tough = toughOf(prev, side), hp = Math.round(b.hp * tough.hp);
  // the seed of its own look (APEX 2.9); the name says what it is, counted when there are several (APEX 3.7)
  const own = countedName(b.elite ? displayName(b) : b.name, enemiesOf(prev, sceneId).map((e) => e.name)), looks = describeLook(b, id, { ...(tone ? { tone } : {}), colour: side === 'ally' ? '#3f7fbf' : b.color, ...(b.sex && b.sex !== 'mixed' ? { sex: b.sex } : {}) });
  const enemy: SceneEnemy = {
    id, templateId, name: (name?.trim() || own.name).slice(0, 60), seed: id, ...(looks ? { looks } : {}), x: at.x, y: at.y, hp, maxHp: hp, ac: b.ac, speedFt: b.speedFt, ...(b.flyFt ? { flyFt: b.flyFt } : {}), ...(b.climbFt ? { climbFt: b.climbFt } : {}), init: t.init, attack: t.attack,
    attacks: structuredClone(b.attacks).map((a) => ({ ...a, bonus: a.bonus + tough.toHit })), multiattack: b.multiattack, abilities: { ...b.abilities }, ...(b.saves ? { saves: { ...b.saves } } : {}), ...(b.areas ? { areas: structuredClone(b.areas) } : {}), ...(b.buffs ? { buffs: structuredClone(b.buffs) } : {}), ...(b.elite ? { elite: true } : {}), ...(b.talent ? { talent: structuredClone(b.talent) } : {}),
    color: side === 'ally' ? '#3f7fbf' : b.color, icon: b.icon, darkvisionFt: b.darkvisionFt, ...(side === 'ally' ? { side } : {}),
  };
  const state = structuredClone(prev);
  if (own.rename && !name?.trim()) { const first = enemiesOf(state, sceneId).find((e) => e.name === own.rename!.from); if (first) { first.name = own.rename.to; const p = state.sceneEncounters?.[sceneId]?.participants.find((x) => x.id === `npc-${first.id}`); if (p) p.name = first.name; } }
  state.sceneEnemies = { ...(state.sceneEnemies ?? {}), [sceneId]: [...enemiesOf(state, sceneId), enemy] };
  const enc = activeEncounter(state, sceneId);
  if (enc && roll !== null) {
    const e = state.sceneEncounters![sceneId];
    const activeId = e.participants[e.turnIndex]?.id;
    e.participants = orderParticipants([...e.participants, { id: `npc-${id}`, name: enemy.name, initiative: roll + t.init, bonus: t.init, visible: true }]);
    e.turnIndex = Math.max(0, e.participants.findIndex((p) => p.id === activeId));
    e.version++;
  }
  return { ok: true, state, message: `${enemy.name} placed.` };
}

/** Temporary hit points for an NPC (the higher of the old and new value). */
export function grantEnemyTempHp(state: GameState, sceneId: string, id: string, amount: number) {
  const e = enemiesOf(state, sceneId).find((x) => x.id === id);
  if (e && amount > (e.tempHp ?? 0)) e.tempHp = amount;
}

export function updateEnemy(prev: GameState, sceneId: string, id: string, change: { x?: number; y?: number; hpDelta?: number; remove?: boolean }): Result {
  const list = enemiesOf(prev, sceneId);
  const enemy = list.find((e) => e.id === id);
  if (!enemy) return { ok: false, error: 'Enemy not found.' };
  const state = structuredClone(prev);
  const enemies = enemiesOf(state, sceneId);
  if (change.remove) {
    state.sceneEnemies![sceneId] = enemies.filter((e) => e.id !== id);
    dropFromInitiative(state, sceneId, `npc-${id}`);
    return { ok: true, state, message: `${enemy.name} removed.` };
  }
  const e = enemies.find((x) => x.id === id)!;
  if (change.x !== undefined && change.y !== undefined) { e.x = change.x; e.y = change.y; }
  if (change.hpDelta) {
    let delta = change.hpDelta;
    if (delta < 0 && e.tempHp) { const soak = Math.min(e.tempHp, -delta); e.tempHp -= soak; delta += soak; if (!e.tempHp) delete e.tempHp; }
    e.hp = Math.max(0, Math.min(e.maxHp, e.hp + delta));
    e.defeated = e.hp === 0;
    if (e.defeated) dropFromInitiative(state, sceneId, `npc-${id}`);
  }
  return { ok: true, state };
}

export function dropFromInitiative(state: GameState, sceneId: string, participantId: string) {
  const enc = activeEncounter(state, sceneId);
  if (!enc || !enc.participants.some((p) => p.id === participantId)) return;
  const e = state.sceneEncounters![sceneId];
  const activeId = e.participants[e.turnIndex]?.id;
  e.participants = e.participants.filter((p) => p.id !== participantId);
  const idx = e.participants.findIndex((p) => p.id === activeId);
  if (idx >= 0) e.turnIndex = idx;
  else { e.turnIndex = Math.min(e.turnIndex, Math.max(0, e.participants.length - 1)); e.turnSerial = (e.turnSerial ?? 0) + 1; }
  e.version++;
}

export function logCombat(state: GameState, sceneId: string, text: string) {
  const log = state.sceneCombatLog?.[sceneId] ?? [];
  const id = (log[log.length - 1]?.id ?? 0) + 1;
  state.sceneCombatLog = { ...(state.sceneCombatLog ?? {}), [sceneId]: [...log, { id, at: new Date().toISOString(), text: text.slice(0, 700) }].slice(-40) };
}

// ---------------------------------------------------------------- dice

/** "1d8+3", "2d6 - 1", "+5 slashing" → dice and modifier (null if unreadable). */
export function parseDamage(text: string): { count: number; sides: number; mod: number } | null {
  const m = /(\d{1,2})\s*d\s*(\d{1,3})\s*(?:([+\-−])\s*(\d{1,3}))?/i.exec(text);
  if (m) return { count: Number(m[1]), sides: Number(m[2]), mod: m[3] ? (m[3] === '+' ? 1 : -1) * Number(m[4]) : 0 };
  const flat = /^\s*(\d{1,3})\b/.exec(text);
  return flat ? { count: 0, sides: 0, mod: Number(flat[1]) } : null;
}
export function parseBonus(text: string): number | null {
  const m = /([+\-−])\s*(\d{1,2})/.exec(text);
  return m ? (m[1] === '+' ? 1 : -1) * Number(m[2]) : /^\s*(\d{1,2})\b/.test(text) ? Number(/^\s*(\d{1,2})/.exec(text)![1]) : null;
}
/** Normal range in feet from "80/320 ft.", "Reach 10 ft", "5 ft." (default: melee 5 ft). */
export function parseRangeFt(text: string): { reachFt: number; rangeFt?: number; longRangeFt?: number } {
  const ranged = /(\d{2,3})\s*\/\s*(\d{2,4})/.exec(text);
  if (ranged) return { reachFt: 5, rangeFt: Number(ranged[1]), longRangeFt: Number(ranged[2]) };
  const reach = /reach\s*(\d{1,2})/i.exec(text);
  if (reach) return { reachFt: Math.max(5, Number(reach[1])) };
  // "120 ft.", "Range 150 feet", "60 ft" – up to three digits (spells and thrown weapons)
  const plain = /(?:range\s*)?(\d{1,3})\s*(?:ft|feet|')/i.exec(text);
  const ft = plain ? Number(plain[1]) : 5;
  return ft > 15 ? { reachFt: 5, rangeFt: ft } : { reachFt: Math.max(5, ft) };
}

export interface AttackRoll { d20: number; d20s: number[]; total: number; hit: boolean; crit: boolean; damage: number; rolls: number[]; text: string; mode: 'normal' | 'adv' | 'dis' }
export interface AttackOptions {
  mode?: 'normal' | 'adv' | 'dis';
  reasons?: string[];
  /** Bonus dice on the attack roll (Bless "1d4", Bane "-1d4"). */
  toHitDice?: string[];
  toHitFlat?: number;
  /** Melee hit within 5 ft of a paralyzed / unconscious target. */
  autoCrit?: boolean;
  /** Extra damage dice on a hit (Sneak Attack, Hunter's Mark, Smite …), doubled on a critical hit. */
  extraDice?: Array<{ dice: string; label: string }>;
  /** Flat extra damage on a hit (Rage). */
  extraFlat?: Array<{ value: number; label: string }>;
  /** APEX 3.4 – critical hits from this number on (uniques), extra damage once on a critical hit. */
  critFrom?: number;
  critFlat?: number;
  /** APEX 4.4 – weapon dice that only a critical hit adds (Brutal Critical, Savage Attacks); a 1 is rolled again (halflings); a third die with advantage (Elven Accuracy); the weapon dice twice, the better counts (Savage Attacker) */
  critDice?: Array<{ n: number; label: string }>;
  lucky?: boolean;
  third?: boolean;
  savage?: boolean;
  /** Halve the damage (resistance, e.g. a raging target hit by a physical attack). */
  halve?: string;
}
/** Resolves one attack with the given random source (1..sides). Advantage/disadvantage roll two d20. */
export function resolveAttack(attacker: string, target: string, weapon: string, bonus: number, damage: { count: number; sides: number; mod: number }, ac: number, die: (sides: number) => number, o: AttackOptions = {}): AttackRoll {
  const mode = o.mode ?? 'normal';
  const throwIt = () => { const n = die(20); return o.lucky && n === 1 ? die(20) : n; };
  const d20s = mode === 'normal' ? [throwIt()] : mode === 'adv' && o.third ? [throwIt(), throwIt(), throwIt()] : [throwIt(), throwIt()];
  const d20 = mode === 'adv' ? Math.max(...d20s) : mode === 'dis' ? Math.min(...d20s) : d20s[0];
  const bonusDice = (o.toHitDice ?? []).map((spec) => { const m = /^(-)?(\d{1,2})d(\d{1,3})$/.exec(spec.trim()); if (!m) return 0; let t = 0; for (let i = 0; i < Number(m[2]); i++) t += die(Number(m[3])); return m[1] ? -t : t; });
  const extra = bonusDice.reduce((a, b) => a + b, 0) + (o.toHitFlat ?? 0);
  const total = d20 + bonus + extra;
  const natural = d20 >= Math.min(20, o.critFrom ?? 20);
  const hit = d20 === 20 || (d20 !== 1 && total >= ac);
  const crit = d20 === 20 || (hit && natural) || (hit && !!o.autoCrit);
  const mult = crit ? 2 : 1;
  const cast = () => Array.from({ length: damage.count * mult }, () => die(damage.sides)), sumOf = (l: number[]) => l.reduce((a, b) => a + b, 0);
  let rolls = hit ? cast() : [], better = 0; if (hit && o.savage) { const again = cast(); if (sumOf(again) > sumOf(rolls)) { better = sumOf(again) - sumOf(rolls); rolls = again; } }
  let dmg = hit ? Math.max(1, rolls.reduce((a, b) => a + b, 0) + damage.mod) : 0;
  const extras: string[] = [];
  if (hit) {
    if (better) extras.push(`+${better} Savage Attacker`);
    if (crit) for (const x of o.critDice ?? []) { const v = sumOf(Array.from({ length: x.n }, () => die(damage.sides))); dmg += v; extras.push(`+${v} ${x.label}`); }
    for (const x of o.extraDice ?? []) {
      const flat = /^(?:\d{1,2}d\d{1,3}\+)?(\d{1,3})$/.exec(x.dice), m = /^(\d{1,2})d(\d{1,3})/.exec(x.dice);
      if (flat) { dmg += Number(flat[1]); extras.push(`+${flat[1]} ${x.label}`); }
      if (!m) continue;
      const r = Array.from({ length: Number(m[1]) * mult }, () => die(Number(m[2])));
      const v = r.reduce((a, b) => a + b, 0);
      dmg += v;
      extras.push(`+${v} ${x.label}`);
    }
    if (crit && o.critFlat) { dmg += o.critFlat; extras.push(`+${o.critFlat} critical`); }
    for (const x of o.extraFlat ?? []) { dmg += x.value; extras.push(`+${x.value} ${x.label}`); }
    if (o.halve) { dmg = Math.floor(dmg / 2); extras.push(`halved (${o.halve})`); }
  }
  const sign = bonus >= 0 ? '+' : '−';
  const rollText = mode === 'normal' ? `d20 ${d20}` : `d20 ${d20} (${mode === 'adv' ? 'advantage' : 'disadvantage'}: ${d20s.join(', ')})`;
  const bonusText = extra ? ` ${extra >= 0 ? '+' : '−'} ${Math.abs(extra)} (${[...(o.toHitDice ?? []), ...(o.toHitFlat ? [String(o.toHitFlat)] : [])].join(', ')})` : '';
  const why = o.reasons?.length ? ` [${o.reasons.join('; ')}]` : '';
  const text = `${attacker} attacks ${target} with ${weapon}: ${rollText} ${sign} ${Math.abs(bonus)}${bonusText} = ${total} vs AC ${ac} → ${crit ? 'CRITICAL HIT' : hit ? 'hit' : d20 === 1 ? 'natural 1, miss' : 'miss'}${hit ? `, ${dmg} damage (${rolls.join('+') || '0'}${damage.mod ? `${damage.mod > 0 ? '+' : '−'}${Math.abs(damage.mod)}` : ''}${extras.length ? ` ${extras.join(' ')}` : ''})` : ''}.${why}`;
  return { d20, d20s, total, hit, crit, damage: dmg, rolls, text, mode };
}

/** Records that a character used its attack in the current turn (one attack per turn). */
export function attackUsed(state: Pick<GameState, 'sceneEncounters'>, sceneId: string, tokenId: string): boolean {
  const e = activeEncounter(state, sceneId);
  return !!e && e.attacked?.[tokenId] === (e.turnSerial ?? 0);
}
export function markAttack(state: GameState, sceneId: string, tokenId: string) {
  const e = state.sceneEncounters?.[sceneId];
  if (e && e.status === 'active') e.attacked = { ...(e.attacked ?? {}), [tokenId]: e.turnSerial ?? 0 };
}

/** Attacks of an NPC (stat block copy, or the single attack of older saves). */
/** APEX 4.0 – how many of a throwing weapon a creature carries. */
const STOCK: Array<[RegExp, number, string]> = [[/javelin/i, 4, 'Javelin'], [/\bdart/i, 6, 'Dart'], [/dagger/i, 2, 'Dagger'], [/hand ?axe/i, 2, 'Handaxe'], [/light hammer/i, 2, 'Light Hammer'], [/spear/i, 1, 'Spear'], [/trident/i, 1, 'Trident']];
/** The weapon of an attack that leaves the hand when it is thrown (its name in the item list), and how many there are. */
export const throwable = (name: string): { item: string; stock: number } | null => { const x = /claw|spine|tail|quill/i.test(name) ? undefined : STOCK.find(([re]) => re.test(name)); return x ? { item: x[2], stock: x[1] } : null; };
/** The attacks a creature has left: what it threw away it cannot strike with. */
export function npcAttacks(e: Pick<SceneEnemy, 'attacks' | 'attack'> & { thrown?: Record<string, number> }): NpcAttack[] {
  const all = allAttacks(e); if (!e.thrown) return all; const left = all.filter((a) => { const w = throwable(a.name); return !w || (e.thrown![w.item] ?? 0) < w.stock; }); if (left.length) return left;
  const b = all[0], mod = /[+-]\d+$/.exec(b.damage)?.[0] ?? ''; return [{ name: 'Fists', kind: 'melee', bonus: b.bonus, damage: `1d4${mod}`, damageType: 'bludgeoning', reachFt: 5 }];
}
function allAttacks(e: Pick<SceneEnemy, 'attacks' | 'attack'>): NpcAttack[] {
  if (e.attacks?.length) return e.attacks;
  return [{ name: e.attack.name, kind: e.attack.rangeFt ? 'ranged' : 'melee', bonus: e.attack.bonus, damage: e.attack.damage, damageType: '', reachFt: e.attack.reachFt || 5, ...(e.attack.rangeFt ? { rangeFt: e.attack.rangeFt } : {}) }];
}
/** Melee reach of an NPC (for opportunity attacks): its longest melee reach, 5 ft by default. */
export const npcReach = (e: Pick<SceneEnemy, 'attacks' | 'attack'>) => Math.max(5, ...npcAttacks(e).filter((a) => a.kind === 'melee').map((a) => a.reachFt));
