/**
 * Conditions, buffs and concentration on battle maps (APEX 1.3) – D&D 5e 2014 / SRD 5.1, pure rules.
 *
 * Every creature in a scene (participant id `pc-<token>` / `npc-<id>`) can carry effects: the SRD conditions
 * (blinded, prone, restrained …) and buffs/debuffs from spells, features and elite abilities (Bless, Shield, Rage,
 * Hunter's Mark …). What the rules use:
 *  - advantage / disadvantage on attack rolls (attacker and target side; both cancel, 5e),
 *  - AC bonus, a bonus die on attack rolls (Bless +1d4, Bane −1d4, Bardic Inspiration, used once),
 *  - incapacitated (no actions or reactions), speed 0, automatic critical hits for melee hits within 5 ft against
 *    paralyzed or unconscious creatures, resistance to physical damage (Rage), bonus melee damage (Rage),
 *    extra damage of a marker (Hunter's Mark, Hex) against its target.
 * Effects end at the start of a creature's turn (`untilStartOf`), after a number of that creature's turns
 * (`turns`), when concentration ends, or when the GM removes them.
 *
 * Concentration: one concentration spell per creature; a new one ends the old one. Damage forces a Constitution
 * save (DC 10 or half the damage, whichever is higher) – on a failure every effect of that spell ends.
 */
import type { GameState } from './types.js';
import { heldSpell } from './ready.js';
import { dropFromInitiative } from './sceneCombat.js';

export type ConditionId =
  | 'blinded' | 'charmed' | 'deafened' | 'frightened' | 'grappled' | 'incapacitated' | 'invisible' | 'paralyzed' | 'petrified' | 'poisoned' | 'prone' | 'restrained' | 'stunned' | 'unconscious';
export const CONDITIONS: ConditionId[] = ['blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious'];

export interface EffectMods {
  /** Advantage / disadvantage on this creature's own attack rolls. */
  attack?: 'adv' | 'dis';
  /** Advantage / disadvantage on attack rolls AGAINST this creature ('proneAware': adv within 5 ft, dis beyond). */
  attacked?: 'adv' | 'dis' | 'proneAware';
  ac?: number;
  /** Flat bonus to this creature's attack rolls. */
  toHit?: number;
  /** Bonus die to attack rolls (Bless '1d4', Bane '-1d4', Inspiration '1d8'). */
  toHitDie?: string;
  /** APEX 3.4 – bonus die on saving throws (Bless, Bane, Mind Sliver). */
  saveDie?: string;
  /** Halves elemental damage; no falling damage; one deadly blow leaves 1 HP; damage to melee attackers; gone from the map for now. */
  resistEnergy?: boolean;
  featherFall?: boolean;
  deathWard?: boolean;
  retaliate?: string;
  away?: boolean;
  /** The bonus die is used up by the next attack (Bardic Inspiration). */
  once?: boolean;
  incapacitated?: boolean;
  speedZero?: boolean;
  /** Melee hits from within 5 ft are critical hits (paralyzed, unconscious). */
  autoCritMelee?: boolean;
  /** Bludgeoning/piercing/slashing damage is halved (Rage). */
  resistPhysical?: boolean;
  /** Extra damage on this creature's melee weapon hits (Rage). */
  meleeDamage?: number;
  /** APEX 1.5 – base AC 13 + Dex for an unarmoured creature (Mage Armor); the higher of this and the normal AC. */
  acBase?: number;
  /** AC can't be lower than this (Barkskin 16). */
  acMin?: number;
  /** Walking speed bonus in feet (Longstrider +10) and a multiplier (Haste ×2). */
  speed?: number;
  speedMult?: number;
  /** APEX 1.9 – flying speed granted by the effect (Fly spell: 60 ft). */
  fly?: number;
  /** APEX 1.6 – temporary hit points at the start of each of its turns (Heroism; -1 in a spell table = the caster's spellcasting modifier). */
  tempHpTurn?: number;
  /** APEX 4.2 – on the TARGET: its source attacks it with advantage (Vow of Enmity); the next attack roll has neither advantage nor disadvantage (Restore Balance); the next hit counts double (Path to the Grave). */
  enmity?: boolean;
  straight?: boolean;
  vulnerable?: boolean;
  /** Hit point maximum raised by this much while the effect lasts (Aid) – applied to the sheet / NPC once. */
  maxHp?: number;
  /** Extra damage dice on this creature's weapon hits (Divine Favor 1d4 radiant). */
  weaponDamage?: string;
  /** On the TARGET: the marker (source actor) deals this extra damage dice on hits against it (Hunter's Mark, Hex). */
  markDamage?: string;
}

export interface SceneEffect {
  id: string;
  name: string;
  /** SRD condition id, or a buff key ('bless', 'shield', 'rage' …). */
  key: string;
  mods: EffectMods;
  source?: { actor: string; name: string; spell?: string; concentration?: boolean };
  /** Ends at the start of this actor's next turn (Shield, Dodge, a war cry). */
  untilStartOf?: string;
  /** Ends after this many turns of the affected creature (Rage: 10). */
  turns?: number;
  note?: string;
  /** APEX 4.2 – it spreads around its bearer: friends who end their turn within `ft` gain these temporary hit points, or lose one of `clears`. */
  aura?: { ft: number; temp: string; clears?: string[] };
  /** Hidden: the Dexterity (Stealth) total opponents must beat with their (passive) Wisdom (Perception). */
  value?: number;
}

const C = (mods: EffectMods): EffectMods => mods;
/** SRD 5.1 conditions with their mechanical effects (what APEX applies automatically). */
export const CONDITION_MODS: Record<ConditionId, EffectMods> = {
  blinded: C({ attack: 'dis', attacked: 'adv' }),
  charmed: C({}),
  deafened: C({}),
  frightened: C({ attack: 'dis' }),
  grappled: C({ speedZero: true }),
  incapacitated: C({ incapacitated: true }),
  invisible: C({ attack: 'adv', attacked: 'dis' }),
  paralyzed: C({ incapacitated: true, speedZero: true, attacked: 'adv', autoCritMelee: true }),
  petrified: C({ incapacitated: true, speedZero: true, attacked: 'adv', resistPhysical: true }),
  poisoned: C({ attack: 'dis' }),
  prone: C({ attack: 'dis', attacked: 'proneAware' }),
  restrained: C({ speedZero: true, attack: 'dis', attacked: 'adv' }),
  stunned: C({ incapacitated: true, speedZero: true, attacked: 'adv' }),
  unconscious: C({ incapacitated: true, speedZero: true, attacked: 'adv', autoCritMelee: true }),
};
export const CONDITION_TEXT: Record<ConditionId, string> = {
  blinded: 'Can’t see; its attacks have disadvantage, attacks against it advantage.',
  charmed: 'Can’t attack the charmer (GM).',
  deafened: 'Can’t hear (GM).',
  frightened: 'Disadvantage on attacks while the source is in sight; can’t move closer (GM).',
  grappled: 'Speed 0.',
  incapacitated: 'No actions or reactions.',
  invisible: 'Its attacks have advantage, attacks against it disadvantage.',
  paralyzed: 'Incapacitated, speed 0, fails Str/Dex saves (GM); attacks against it have advantage, melee hits within 5 ft are critical.',
  petrified: 'Incapacitated, speed 0, resistance to all damage (APEX: physical halved); attacks against it have advantage.',
  poisoned: 'Disadvantage on attack rolls and ability checks.',
  prone: 'Its attacks have disadvantage; attacks within 5 ft have advantage, from farther away disadvantage. Standing up costs half its speed (GM).',
  restrained: 'Speed 0; its attacks have disadvantage, attacks against it advantage; disadvantage on Dex saves (GM).',
  stunned: 'Incapacitated, speed 0; attacks against it have advantage; fails Str/Dex saves (GM).',
  unconscious: 'Incapacitated, speed 0, prone; attacks against it have advantage, melee hits within 5 ft are critical.',
};

export const effectsOf = (state: Pick<GameState, 'sceneEffects'>, sceneId: string, actor: string): SceneEffect[] => state.sceneEffects?.[sceneId]?.[actor] ?? [];
export const has = (state: Pick<GameState, 'sceneEffects'>, sceneId: string, actor: string, pred: (m: EffectMods) => boolean) => effectsOf(state, sceneId, actor).some((e) => pred(e.mods));

/** Adds an effect (mutates a cloned state). A buff with the same key and source replaces the old one. */
export function addEffect(state: GameState, sceneId: string, actor: string, effect: SceneEffect) {
  const scene = { ...(state.sceneEffects?.[sceneId] ?? {}) };
  scene[actor] = [...(scene[actor] ?? []).filter((e) => !(e.key === effect.key && e.source?.actor === effect.source?.actor)), effect];
  state.sceneEffects = { ...(state.sceneEffects ?? {}), [sceneId]: scene };
}
export function removeEffect(state: GameState, sceneId: string, actor: string, id: string) {
  const scene = { ...(state.sceneEffects?.[sceneId] ?? {}) };
  scene[actor] = (scene[actor] ?? []).filter((e) => e.id !== id);
  state.sceneEffects = { ...(state.sceneEffects ?? {}), [sceneId]: scene };
}
export const conditionEffect = (id: ConditionId, source?: SceneEffect['source'], makeId = () => `fx-${Math.random().toString(36).slice(2, 10)}`): SceneEffect => ({ id: makeId(), name: id[0].toUpperCase() + id.slice(1), key: id, mods: { ...CONDITION_MODS[id] }, ...(source ? { source } : {}) });

/** Turn start of `actor`: its untilStartOf effects end (also those it put on others), its turn counters tick. */
export function onTurnStart(state: GameState, sceneId: string, actor: string): string[] {
  const ended: string[] = [];
  const scene = state.sceneEffects?.[sceneId];
  if (!scene) return ended;
  const next: Record<string, SceneEffect[]> = {};
  for (const [who, list] of Object.entries(scene)) {
    next[who] = list.flatMap((e) => {
      if (e.untilStartOf === actor) { ended.push(`${e.name} ends`); return []; }
      if (who === actor && e.turns !== undefined) {
        if (e.turns <= 1) { ended.push(`${e.name} ends`); return []; }
        return [{ ...e, turns: e.turns - 1 }];
      }
      return [e];
    });
  }
  state.sceneEffects = { ...(state.sceneEffects ?? {}), [sceneId]: next };
  return ended;
}

// ---------------------------------------------------------------- concentration

export interface Concentration { spell: string; since: string }
export const concentrationOf = (state: Pick<GameState, 'sceneConcentration'>, sceneId: string, actor: string): Concentration | null => state.sceneConcentration?.[sceneId]?.[actor] ?? null;

/** Ends a creature's concentration: every effect of it disappears. */
export function endConcentration(state: GameState, sceneId: string, actor: string): string | null {
  const c = concentrationOf(state, sceneId, actor);
  if (!c) return null;
  const scene = state.sceneEffects?.[sceneId] ?? {};
  const next: Record<string, SceneEffect[]> = {};
  for (const [who, list] of Object.entries(scene)) next[who] = list.filter((e) => !(e.source?.actor === actor && e.source.concentration));
  state.sceneEffects = { ...(state.sceneEffects ?? {}), [sceneId]: next };
  // APEX 4.2 – what the spell had called goes with it
  const called = (state.sceneEnemies?.[sceneId] ?? []).filter((x) => x.summon?.conc && x.summon.actor === actor);
  if (called.length) { state.sceneEnemies = { ...state.sceneEnemies, [sceneId]: state.sceneEnemies![sceneId].filter((x) => !called.includes(x)) }; for (const x of called) dropFromInitiative(state, sceneId, `npc-${x.id}`); }
  const conc = { ...(state.sceneConcentration?.[sceneId] ?? {}) };
  delete conc[actor];
  state.sceneConcentration = { ...(state.sceneConcentration ?? {}), [sceneId]: conc };
  // APEX 3.1 – a readied spell is held with concentration: without it the spell is gone
  const ready = state.sceneReadied?.[sceneId]?.[actor];
  if (ready?.kind === 'spell' && c.spell === heldSpell(ready.label)) {
    const rest = { ...state.sceneReadied![sceneId] };
    delete rest[actor];
    state.sceneReadied = { ...state.sceneReadied, [sceneId]: rest };
  }
  return c.spell;
}
export function startConcentration(state: GameState, sceneId: string, actor: string, spell: string): string | null {
  const old = endConcentration(state, sceneId, actor);
  state.sceneConcentration = { ...(state.sceneConcentration ?? {}), [sceneId]: { ...(state.sceneConcentration?.[sceneId] ?? {}), [actor]: { spell, since: new Date().toISOString() } } };
  return old;
}
/** Concentration save DC after taking damage. */
export const concentrationDc = (damage: number) => Math.max(10, Math.floor(damage / 2));

// ---------------------------------------------------------------- attack roll modifiers

export interface AttackContext {
  /** A small creature swings a heavy weapon (APEX 3.1). */
  heavy?: boolean;
  /** APEX 4.8 – anything else that makes this weapon awkward here, in words (a lance on foot) */
  awkward?: string | null;
  attacker: string;
  target: string;
  melee: boolean;
  /** Distance attacker → target in feet. */
  distanceFt: number;
  /** Beyond the normal range (long range of a ranged weapon). */
  longRange?: boolean;
  /** A hostile, not incapacitated creature is within 5 ft of the attacker (ranged attacks have disadvantage). */
  hostileAdjacent?: boolean;
  /** Manual choice (GM ruling or a feature the rules don't track). */
  manual?: 'adv' | 'dis';
  /** An ally of the attacker stands directly opposite on the other side of the target (hex flanking). */
  flanking?: boolean;
}
export interface AttackMods { mode: 'normal' | 'adv' | 'dis'; reasons: string[]; toHit: number; toHitDice: string[]; autoCrit: boolean; onceUsed: string[] }

export function attackMods(state: Pick<GameState, 'sceneEffects' | 'sceneEncounters'>, sceneId: string, ctx: AttackContext): AttackMods {
  const adv: string[] = [], dis: string[] = [];
  const mine = effectsOf(state, sceneId, ctx.attacker), theirs = effectsOf(state, sceneId, ctx.target);
  for (const e of mine) { if (e.mods.attack === 'adv') adv.push(e.name); if (e.mods.attack === 'dis') dis.push(e.name); }
  for (const e of theirs) {
    if (e.mods.enmity && e.source?.actor === ctx.attacker) adv.push(e.name);
    const a = e.mods.attacked;
    if (a === 'adv') adv.push(`target ${e.name.toLowerCase()}`);
    else if (a === 'dis') dis.push(`target ${e.name.toLowerCase()}`);
    else if (a === 'proneAware') (ctx.distanceFt <= 5 ? adv : dis).push(`target prone${ctx.distanceFt <= 5 ? ' (within 5 ft)' : ' (from afar)'}`);
  }
  if (ctx.flanking) adv.push('flanking');
  if (ctx.longRange) dis.push('long range');
  if (ctx.heavy) dis.push('heavy weapon, small creature');
  if (ctx.awkward) dis.push(ctx.awkward);
  if (!ctx.melee && ctx.hostileAdjacent) dis.push('ranged attack with a hostile within 5 ft');
  if (ctx.manual === 'adv') adv.push('GM / situational');
  if (ctx.manual === 'dis') dis.push('GM / situational');
  const even = mine.find((e) => e.mods.straight), mode = even ? 'normal' : adv.length && !dis.length ? 'adv' : dis.length && !adv.length ? 'dis' : 'normal';
  const reasons = [...adv.map((r) => `+ ${r}`), ...dis.map((r) => `− ${r}`)];
  if (even) reasons.push(even.name); else if (adv.length && dis.length) reasons.push('advantage and disadvantage cancel');
  const toHit = mine.reduce((s, e) => s + (e.mods.toHit ?? 0), 0);
  const toHitDice = mine.filter((e) => e.mods.toHitDie).map((e) => e.mods.toHitDie!);
  const onceUsed = mine.filter((e) => e.mods.once && (e.mods.toHitDie || e.mods.toHit || e.mods.attack || e.mods.straight)).map((e) => e.id);
  const autoCrit = ctx.melee && ctx.distanceFt <= 5 && theirs.some((e) => e.mods.autoCritMelee);
  return { mode, reasons, toHit, toHitDice, autoCrit, onceUsed };
}

/** AC bonus from effects (Shield +5, Shield of Faith +2 …). */
export const acBonus = (state: Pick<GameState, 'sceneEffects'>, sceneId: string, actor: string) => effectsOf(state, sceneId, actor).reduce((s, e) => s + (e.mods.ac ?? 0), 0);
/**
 * AC with effects: Mage Armor (13 + Dex, if higher), Barkskin (at least 16), then flat bonuses (Shield, Haste,
 * Shield of Faith). `dexMod` is the creature's Dexterity modifier.
 */
export function acWith(effects: Array<Pick<SceneEffect, 'mods'>>, base: number, dexMod: number): number {
  let ac = base;
  for (const e of effects) if (e.mods.acBase) ac = Math.max(ac, e.mods.acBase + dexMod);
  for (const e of effects) if (e.mods.acMin) ac = Math.max(ac, e.mods.acMin);
  return ac + effects.reduce((s, e) => s + (e.mods.ac ?? 0), 0);
}
export const effectiveAc = (state: Pick<GameState, 'sceneEffects'>, sceneId: string, actor: string, base: number, dexMod: number) => acWith(effectsOf(state, sceneId, actor), base, dexMod);
/** Walking speed with effects: speed 0 wins, then bonuses (Longstrider), then the highest multiplier (Haste). */
export function speedWith(effects: Array<Pick<SceneEffect, 'mods'>>, base: number): number {
  if (effects.some((e) => e.mods.speedZero)) return 0;
  const plus = effects.reduce((s, e) => s + (e.mods.speed ?? 0), 0);
  const slow = Math.min(1, ...effects.map((e) => e.mods.speedMult ?? 1)), mult = Math.max(1, ...effects.map((e) => e.mods.speedMult ?? 1)) * slow;
  return Math.max(0, (base + plus) * mult);
}
export const effectiveSpeed = (state: Pick<GameState, 'sceneEffects'>, sceneId: string, actor: string, base: number) => speedWith(effectsOf(state, sceneId, actor), base);
export const incapacitated = (state: Pick<GameState, 'sceneEffects'>, sceneId: string, actor: string) => has(state, sceneId, actor, (m) => !!m.incapacitated);
export const speedZero = (state: Pick<GameState, 'sceneEffects'>, sceneId: string, actor: string) => has(state, sceneId, actor, (m) => !!m.speedZero);
export const resistsPhysical = (state: Pick<GameState, 'sceneEffects'>, sceneId: string, actor: string) => has(state, sceneId, actor, (m) => !!m.resistPhysical);
export const PHYSICAL = /bludgeoning|piercing|slashing/i;

/** Signed dice "1d4" / "-1d4" → rolled value. */
export function rollBonusDie(spec: string, die: (sides: number) => number): number {
  const m = /^(-)?(\d{1,2})d(\d{1,3})$/.exec(spec.trim());
  if (!m) return 0;
  let t = 0;
  for (let i = 0; i < Number(m[2]); i++) t += die(Number(m[3]));
  return m[1] ? -t : t;
}

// ---------------------------------------------------------------- hiding

export const hiddenOf = (state: Pick<GameState, 'sceneEffects'>, sceneId: string, actor: string) => effectsOf(state, sceneId, actor).find((e) => e.key === 'hidden') ?? null;
export function hiddenEffect(total: number, makeId: () => string): SceneEffect {
  return { id: makeId(), name: `Hidden (Stealth ${total})`, key: 'hidden', mods: { attack: 'adv', attacked: 'dis' }, value: total };
}
/** Removes Hidden (attacking, casting, being found). Returns whether it was hidden. */
export function reveal(state: GameState, sceneId: string, actor: string): boolean {
  const h = hiddenOf(state, sceneId, actor);
  if (h) removeEffect(state, sceneId, actor, h.id);
  return !!h;
}
/** Hex flanking: the ally stands on the hex exactly opposite the attacker, both adjacent to the target. */
export function flanks(attacker: { q: number; r: number }, target: { q: number; r: number }, ally: { q: number; r: number }): boolean {
  const dq = attacker.q - target.q, dr = attacker.r - target.r;
  const adjacent = (a: { q: number; r: number }) => { const x = a.q - target.q, y = a.r - target.r; return Math.max(Math.abs(x), Math.abs(y), Math.abs(x + y)) === 1; };
  return adjacent(attacker) && ally.q === target.q - dq && ally.r === target.r - dr;
}
