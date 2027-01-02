/**
 * APEX 2.7 – enemy AI: NPCs steer themselves on their turn. Pure planning (no dice, no state changes): given the
 * map, everybody on it and what the creature has left this turn, `planAiStep` returns ONE step – move, attack, use an
 * area ability or a war cry, Dash / Dodge / Disengage, or end the turn. The server carries the step out through the
 * same rules the GM's clicks go through and asks again until the turn ends.
 *
 * A creature's behaviour has two parts, preset per creature and changeable by the GM:
 *  - TACTIC – how it fights: `pack` (gang up, flank), `brute` (the nearest, head-on), `skirmisher` (shoot and keep
 *    away), `caster` (stay back, areas on clusters), `ambusher` (the wounded and the lone), `guardian` (holds its
 *    post), `support` (war cries first), `soldier` (disciplined: focus the weakest in reach), `mindless` (the nearest,
 *    never flees).
 *  - MOOD – its temper: `aggressive` (Dash to close in, never runs), `cautious` (retreats badly hurt, Dodge rather
 *    than a reckless Dash), `curious` (comes close and watches; fights once it or a friend is hurt), `cowardly`
 *    (runs when bloodied or alone), `defensive` (stands its ground: fights what comes to it).
 */
import type { SceneMap } from '../campaign/maps.js';
import { areaHexes } from '../campaign/hexArea.js';
import { hexAt, hexCentre, hexMovementCost, hexReach, tileLookup, type MoveMode } from '../campaign/hexScene.js';
import { sightRules } from '../campaign/hexVision.js';
import type { NpcArea, NpcAttack, NpcBuff } from './bestiary.js';
import { distance, hexKey, parseKey, type Axial, type HexKey } from './hex.js';
import type { Trait } from './morale.js';
import type { NpcSpellKind } from './npcSpells.js';

export const TACTICS = ['pack', 'brute', 'skirmisher', 'caster', 'ambusher', 'guardian', 'support', 'soldier', 'mindless'] as const;
export type Tactic = (typeof TACTICS)[number];
export const MOODS = ['aggressive', 'cautious', 'curious', 'cowardly', 'defensive'] as const;
export type Mood = (typeof MOODS)[number];
export interface AiProfile { tactic: Tactic; mood: Mood }
export const TACTIC_LABEL: Record<Tactic, string> = { pack: '🐺 Pack – gang up and flank', brute: '🪓 Brute – the nearest, head-on', skirmisher: '🏹 Skirmisher – shoot and keep away', caster: '✨ Caster – stay back, areas on groups', ambusher: '🕷 Ambusher – the wounded and the lone', guardian: '🛡 Guardian – holds its post', support: '📯 Support – war cries, then fight', soldier: '⚔ Soldier – disciplined, focus fire', mindless: '💀 Mindless – the nearest, never flees' };
export const MOOD_LABEL: Record<Mood, string> = { aggressive: 'Aggressive', cautious: 'Cautious', curious: 'Curious', cowardly: 'Cowardly', defensive: 'Defensive' };

/** The behaviour a creature has out of the box, from its type, name, traits and attacks. */
export function defaultProfile(b: { id?: string; name: string; type: string; attacks: NpcAttack[]; areas?: NpcArea[]; buffs?: NpcBuff[]; traits?: Array<{ name: string }>; abilities?: { int: number }; talent?: { cls: string } }): AiProfile {
  const byClass: Record<string, AiProfile> = { fighter: { tactic: 'soldier', mood: 'aggressive' }, barbarian: { tactic: 'brute', mood: 'aggressive' }, paladin: { tactic: 'guardian', mood: 'aggressive' }, ranger: { tactic: 'skirmisher', mood: 'cautious' }, rogue: { tactic: 'ambusher', mood: 'cautious' }, monk: { tactic: 'ambusher', mood: 'aggressive' }, cleric: { tactic: 'caster', mood: 'defensive' }, druid: { tactic: 'caster', mood: 'cautious' }, bard: { tactic: 'caster', mood: 'cautious' }, sorcerer: { tactic: 'caster', mood: 'aggressive' }, warlock: { tactic: 'caster', mood: 'aggressive' }, wizard: { tactic: 'caster', mood: 'cautious' } };
  if (b.talent && byClass[b.talent.cls] && (!b.buffs?.length || b.talent.cls === 'bard')) return byClass[b.talent.cls];
  const t = `${b.id ?? ''} ${b.name} ${b.type}`.toLowerCase();
  const has = (re: RegExp) => re.test(t);
  const packTrait = !!b.traits?.some((x) => /pack tactics/i.test(x.name));
  const rangedOnly = b.attacks.length > 0 && b.attacks[0].kind !== 'melee';
  const shoots = b.attacks.some((a) => a.kind !== 'melee');
  if (b.buffs?.length) return { tactic: 'support', mood: 'aggressive' };
  if (has(/zombie|skeleton|ooze|pudding|jelly|gelatinous|golem|animated|shambling|awakened|carnivorous|myconid|elemental|purple worm/)) return { tactic: 'mindless', mood: 'aggressive' };
  if (has(/commoner|noble|sheep|cow\b|deer|elk|goat|pony|riding horse|mule|camel|raven|\bcat\b|eagle|weasel|badger|frog/)) return { tactic: 'brute', mood: 'cowardly' };
  if (has(/mage|fanatic|beholder|aboleth|lich|sorcer|wizard|warlock|will-o|nothic/)) return { tactic: 'caster', mood: 'cautious' };
  if (has(/priest|acolyte|shaman|druid/)) return { tactic: 'caster', mood: 'defensive' };
  if (has(/archer|scout|sling|manticore/)) return { tactic: 'skirmisher', mood: 'cautious' };
  if (has(/kobold|goblin\b|pirate|jackal|giant rat/)) return { tactic: 'pack', mood: 'cowardly' };
  if (has(/assassin|spider|panther|tiger|crocodile|snake|mimic|darkmantle|roper|cloaker|ghost|specter|wraith|shadow|banshee|ghoul|ghast|displacer|grell|carrion|imp|quasit|intellect/)) return { tactic: 'ambusher', mood: has(/imp|quasit|ghost|specter/) ? 'cautious' : 'aggressive' };
  if (has(/guard\b|knight|golem|gargoyle|treant|mastiff|warhorse/)) return { tactic: 'guardian', mood: 'defensive' };
  if (has(/veteran|hobgoblin|gladiator|captain|soldier|legion|lizardfolk/)) return { tactic: 'soldier', mood: 'aggressive' };
  if (packTrait || has(/wolf|worg|hyena|gnoll|bandit|thug|cultist|orc\b|lion|hawk|vulture|hell hound|bugbear/)) return { tactic: 'pack', mood: 'aggressive' };
  if (has(/pseudodragon|blink dog|unicorn|pegasus|flumph/)) return { tactic: 'skirmisher', mood: 'curious' };
  if (b.areas?.length && rangedOnly) return { tactic: 'caster', mood: 'cautious' };
  if (rangedOnly) return { tactic: 'skirmisher', mood: 'cautious' };
  if (has(/beast/) && (b.abilities?.int ?? 10) <= 3) return { tactic: 'brute', mood: 'aggressive' };
  return { tactic: shoots && !has(/giant|dragon|ogre|troll|minotaur|berserker|owlbear|bear/) ? 'soldier' : 'brute', mood: 'aggressive' };
}
export function parseProfile(v: unknown): Partial<AiProfile> | null {
  const o = v as { tactic?: unknown; mood?: unknown } | null;
  if (!o || typeof o !== 'object') return null;
  const out: Partial<AiProfile> = {};
  if (o.tactic !== undefined) { if (!TACTICS.includes(o.tactic as Tactic)) return null; out.tactic = o.tactic as Tactic; }
  if (o.mood !== undefined) { if (!MOODS.includes(o.mood as Mood)) return null; out.mood = o.mood as Mood; }
  return out;
}

export interface AiFigure {
  /** Actor key: `pc-<token>` or `npc-<id>`. */
  id: string;
  name: string;
  side: 'party' | 'enemy';
  x: number;
  y: number;
  /** Altitude above the ground in feet. */
  alt: number;
  /** 0 … 1. */
  hp: number;
  down?: boolean;
  /** Hidden from the acting creature (its passive Perception does not reach the Stealth). */
  unseen?: boolean;
  /** APEX 3.8 – holds a spell with its mind; conditions and effects on it (keys). */
  focus?: boolean; fx?: string[];
  /** APEX 2.9 – carries a torch or lantern (light-shy animals keep away). */
  light?: boolean;
}
/** A spell in the hand of the planner. */
export interface AiSpell { id: string; name: string; level: number; slot: number; kind: NpcSpellKind; cost: 'action' | 'bonus' | 'reaction'; rangeFt: number; /** average damage or healing of one bolt / one target */ dmg: number; shots: number; shape?: NpcArea['shape']; sizeFt?: number; fromSelf?: boolean; condition?: string; key?: string; conc?: boolean; targets?: number; none?: boolean }
export interface AiSelf extends AiFigure {
  /** APEX 3.9 – about where an opponent was heard that nobody on its side sees. */ rumour?: { x: number; y: number };
  profile: AiProfile;
  attacks: NpcAttack[];
  /** Attacks of the Attack action still open this turn (multiattack). */
  attacksLeft: number;
  actionFree: boolean;
  bonusFree: boolean;
  dashed: boolean;
  /** Feet of movement left this turn (walking, or flying when it can fly). */
  moveLeft: number;
  flyFt?: number;
  climbFt?: number;
  areas: Array<NpcArea & { index: number; left: number | null }>;
  buffs: Array<NpcBuff & { index: number; left: number | null }>;
  /** Disengage or Hide as a bonus action (Nimble Escape, Cunning Action). */
  nimble?: boolean;
  /** Somebody of its side was hurt or went down (wakes the curious). */
  provoked?: boolean;
  /** APEX 2.9 – personality traits (0–10) and morale in this fight (see morale.ts). */
  traits?: Partial<Record<Trait, number>>;
  morale?: 'steady' | 'shaken' | 'broken' | 'surrendered';
  lightShy?: boolean;
  /** A leader: comrades in its sight that need rallying (bonus action). */
  rallyable?: number;
  /** APEX 3.4 – a way out of here (the extraction obelisk of a trial): who flees runs there. */
  escape?: { x: number; y: number };
  /** APEX 3.8 – a class: spells it can cast now (slot chosen, dice known), features left, the save DC and attack bonus. */
  spells?: AiSpell[];
  dc?: number; toHit?: number;
  /** Concentrates on something already; round of the fight; bonus-action spells with a slot rule out others. */
  concentrating?: boolean; round?: number; slotCast?: boolean;
  can?: { rage?: boolean; raging?: boolean; reckless?: boolean; surge?: boolean; secondWind?: boolean; layOnHands?: number; flurry?: boolean; hide?: boolean; hidden?: boolean; readied?: boolean };
  /** Broken and cornered, it would lay down its arms. */
  canSurrender?: boolean;
}
export type AiStep =
    | { kind: 'standUp'; why: string }
| { kind: 'move'; x: number; y: number; alt?: number; /** APEX 3.7 – by the stairs to this floor */ storey?: number; why: string }
  | { kind: 'attack'; target: string; attackIndex: number; viaBonus?: boolean; why: string }
  | { kind: 'cast'; spell: string; slot: number; targets?: string[]; x?: number; y?: number; why: string }
  | { kind: 'feature'; feature: 'rage' | 'reckless' | 'surge' | 'secondWind' | 'layOnHands'; target?: string; why: string }
  | { kind: 'ready'; attackIndex: number; why: string }
  | { kind: 'area'; area: number; x: number; y: number; why: string }
  | { kind: 'buff'; buff: number; why: string }
  | { kind: 'standard'; act: 'dash' | 'dodge' | 'disengage' | 'hide'; viaBonus?: boolean; why: string }
  | { kind: 'rally'; why: string }
  | { kind: 'surrender'; why: string }
  | { kind: 'escape'; why: string }
  | { kind: 'end'; why: string };

const avg = (dice: string): number => { const m = /^(\d+)d(\d+)([+-]\d+)?$/.exec(dice.replace(/\s/g, '')); return m ? Number(m[1]) * (Number(m[2]) + 1) / 2 + Number(m[3] ?? 0) : Number(dice) || 0; };

/** One step of a creature's turn. */
export function planAiStep(map: SceneMap, me: AiSelf, others: AiFigure[]): AiStep {
  if (!map.hex) return { kind: 'end', why: 'no battle map' };
  const unit = map.unitsPerCell || 5;
  const here = hexAt(map, me);
  const pos = (f: { x: number; y: number }) => hexAt(map, f);
  const feet = (a: Axial, aAlt: number, b: Axial, bAlt: number) => Math.max(distance(a, b) * unit, Math.abs(aAlt - bAlt));
  const foes = others.filter((f) => f.side !== me.side && !f.down && !f.unseen);
  const friends = others.filter((f) => f.side === me.side && !f.down);
  const { tactic, mood } = me.profile, can = me.can ?? {}, book = (me.spells ?? []).filter((s) => (s.cost === 'bonus' ? me.bonusFree : me.actionFree) && !(s.level && me.slotCast) && !(s.conc && me.concentrating));
  if (me.morale === 'surrendered') return { kind: 'end', why: 'has surrendered' };
  const tr = (k: Trait) => me.traits?.[k] ?? 0;
  // a leader steadies its troops first (bonus action)
  if ((me.rallyable ?? 0) > 0 && me.bonusFree && me.morale !== 'broken') return { kind: 'rally', why: `rallies ${me.rallyable} wavering ${me.rallyable === 1 ? 'comrade' : 'comrades'}` };
  if (!foes.length) {
    // APEX 3.9 – nobody in sight: it goes where they were heard last, without knowing the exact spot
    const goal = me.rumour && me.moveLeft >= unit && mood !== 'cowardly' && me.morale !== 'broken' ? pos(me.rumour) : null; if (!goal || distance(here, goal) <= 2) return { kind: 'end', why: me.rumour ? 'listens – they must be near' : 'sees no opponent' };
    const taken = new Set(others.filter((f) => !f.down).map((f) => hexKey(pos(f)))), way = hexReach(map, me, me.moveLeft, { ...(me.flyFt ? { fly: true } : {}), ...(me.climbFt ? { climb: true } : {}) });
    let best: HexKey | null = null, score = distance(here, goal); for (const [k, r] of way) { if (taken.has(k)) continue; const d = distance(parseKey(k), goal) + r.cost * 0.001; if (d < score - 0.5) { score = d; best = k; } }
    if (!best) return { kind: 'end', why: 'listens – they must be near' }; const c = hexCentre(map, parseKey(best)); return { kind: 'move', x: c.x, y: c.y, why: 'searches for the intruders' };
  }
  const rules = sightRules(map);
  const sees = (from: Axial, fromAlt: number, f: AiFigure) => rules.line(from, pos(f), { a: fromAlt / 5, b: f.alt / 5 });
  const dToMe = (f: AiFigure) => feet(here, me.alt, pos(f), f.alt);
  const nearest = foes.reduce((a, b) => (dToMe(a) <= dToMe(b) ? a : b));
  const occupied = new Set(others.filter((f) => !f.down).map((f) => hexKey(pos(f))));
  const flying = !!me.flyFt;
  const mode: MoveMode = { ...(flying ? { fly: true } : {}), ...(me.climbFt ? { climb: true } : {}) };
  const reach = me.moveLeft > 0 ? hexReach(map, me, me.moveLeft, mode) : new Map<HexKey, { cost: number; prev: HexKey | null }>();
  const look = tileLookup(map);
  const standable = (k: HexKey) => { const t = look(k); return !!t && (t.cost !== null || flying) && !occupied.has(k); };
  const adjacentFoes = foes.filter((f) => dToMe(f) <= 5);

  // ---- the curious watch from a few steps away until they (or a friend) are hurt
  if (mood === 'curious' && !me.provoked && me.hp >= 1 && me.morale !== 'broken') {
    const d = dToMe(nearest);
    if (d <= 20 || me.moveLeft <= 0) return { kind: 'end', why: `watches ${nearest.name}` };
    const spot = approach(nearest, 15, false);
    return spot ? { kind: 'move', ...spot, why: `comes closer to look at ${nearest.name}` } : { kind: 'end', why: `watches ${nearest.name}` };
  }

  // ---- APEX 3.8: what keeps it and its friends alive comes first
  if (can.secondWind && me.bonusFree && me.hp <= 0.5) return { kind: 'feature', feature: 'secondWind', why: 'catches its breath' };
  if (me.morale !== 'broken') {
    const hurt = [me as AiFigure, ...friends].filter((f) => f.hp <= 0.4 && f.hp > 0).sort((a, b) => a.hp - b.hp);
    if (hurt.length) {
      const inRange = (s: AiSpell, f: AiFigure) => f.id === me.id || (dToMe(f) <= Math.max(5, s.rangeFt) && sees(here, me.alt, f));
      const heals = book.filter((s) => s.kind === 'heal').sort((a, b) => Number(a.cost !== 'bonus') - Number(b.cost !== 'bonus') || a.level - b.level);
      for (const s of heals) {
        const who = hurt.filter((f) => inRange(s, f)); if (!who.length || ((s.targets ?? 1) > 2 && who.length < 2) || (s.cost === 'action' && who[0].hp > 0.25)) continue;
        return { kind: 'cast', spell: s.id, slot: s.slot, targets: who.slice(0, s.targets ?? 1).map((f) => f.id), why: `heals ${who[0].id === me.id ? 'itself' : who[0].name}` };
      }
      const touch = (can.layOnHands ?? 0) > 0 && me.actionFree ? hurt.find((f) => f.hp <= 0.3 && (f.id === me.id || dToMe(f) <= 5)) : undefined;
      if (touch) return { kind: 'feature', feature: 'layOnHands', target: touch.id, why: `lays hands on ${touch.id === me.id ? 'itself' : touch.name}` };
    }
  }

  // ---- morale: run when it is time to run
  const alone = !friends.some((f) => feet(here, me.alt, pos(f), f.alt) <= 30);
  // APEX 2.9: a broken creature (morale) flees whatever its temper
  const flee = me.morale === 'broken' || (tactic !== 'mindless' && ((mood === 'cowardly' && (me.hp <= 0.5 || (alone && foes.length > 1 && me.hp < 1))) || (mood === 'cautious' && me.hp <= 0.25) || (tactic === 'pack' && mood !== 'aggressive' && alone && me.hp <= 0.5)));
  if (flee) {
    const why = me.morale === 'broken' ? 'panics and flees' : 'flees';
    if (adjacentFoes.length && me.actionFree && !me.nimble) return { kind: 'standard', act: 'disengage', why: 'breaks away' };
    if (adjacentFoes.length && me.nimble && me.bonusFree) return { kind: 'standard', act: 'disengage', viaBonus: true, why: 'slips away' };
    if (me.escape) {
      const door = hexAt(map, me.escape);
      if (distance(here, door) <= 1) return { kind: 'escape', why: 'lays a hand on the obelisk and is gone' };
      // the hex in reach that lies closest to the way out
      const mode: MoveMode = me.flyFt ? { fly: true } : me.climbFt ? { climb: true } : {}, taken = new Set(others.filter((o) => !o.down).map((o) => hexKey(pos(o))));
      let best: { h: Axial; d: number } | null = null; const now = distance(here, door);
      for (const [k, r] of hexReach(map, { x: me.x, y: me.y }, me.moveLeft, mode)) { if (taken.has(k) || !r.cost) continue; const h = parseKey(k), d = distance(h, door) + r.cost * 0.01; if (d < now && (!best || d < best.d)) best = { h, d }; }
      if (best) return { kind: 'move', ...hexCentre(map, best.h), why: `${why} towards the obelisk` };
    }
    const away = farthest();
    if (away) return { kind: 'move', ...away, why };
    if (me.actionFree && !me.dashed && me.moveLeft <= 0) return { kind: 'standard', act: 'dash', why: 'runs for it' };
    // 4.10 – out of breath is not cornered: it stands where its legs have brought it and runs on in its next turn
    if (me.moveLeft < map.unitsPerCell && !adjacentFoes.length) return { kind: 'end', why: me.escape ? 'is not at the obelisk yet' : 'runs on next turn' };
    // where the only way out is the obelisk nobody lays down arms: cornered, it fights
    if (me.morale === 'broken' && me.canSurrender && !me.escape) return { kind: 'surrender', why: 'cornered, it throws down its weapons' };
    // cornered and unwilling to give up: fights on (a cornered animal)
    if (me.morale !== 'broken' || !adjacentFoes.length) return { kind: 'end', why: 'cowers' };
  }

  const canAttack = me.attacksLeft > 0;
  if (canAttack || me.bonusFree) {
    // ---- war cries and other support abilities: when friends are close enough to profit
    for (const b of me.buffs) {
      if (b.left === 0 || (b.cost === 'bonus' ? !me.bonusFree : !me.actionFree)) continue;
      const near = friends.filter((f) => feet(here, me.alt, pos(f), f.alt) <= b.radiusFt).length + (b.self ? 1 : 0);
      if (near >= (tactic === 'support' ? 1 : 2)) return { kind: 'buff', buff: b.index, why: `${b.name} for ${near} of its side` };
    }
  }
  // what one attack is worth against a foe, from where the creature would stand
  // light-shy animals keep away from torches unless the pack outnumbers the foes around
  const friendsNear = friends.filter((a) => feet(here, me.alt, pos(a), a.alt) <= 30).length + 1;
  const foesNear = foes.filter((f) => dToMe(f) <= 30).length;
  const fearsLight = !!me.lightShy && (friendsNear <= foesNear || me.morale === 'shaken');
  const weight = (f: AiFigure) => {
    let w = 1 + (1 - f.hp) * 0.5;
    const fp = pos(f);
    // APEX 2.9 – personality: the opportunist and the savage go for the bleeding and the lone, the honourable for the strong
    if (tr('opportunism') >= 7) w += (1 - f.hp) * 0.6 + (foes.some((o) => o !== f && feet(pos(o), o.alt, fp, f.alt) <= 10) ? 0 : 0.4);
    if (tr('savagery') >= 7) w += (1 - f.hp) * 0.4;
    if (tr('honor') >= 7) w += f.hp * 0.5 - (1 - f.hp) * 0.4;
    if (fearsLight && f.light) w *= 0.35;
    // who holds a spell with the mind is worth a blow
    if (f.focus) w += 0.4;
    if (tactic === 'pack' || tactic === 'soldier') w += 0.35 * friends.filter((a) => feet(pos(a), a.alt, fp, f.alt) <= 5).length;
    if (tactic === 'ambusher') w += (1 - f.hp) * 0.6 + (foes.some((o) => o !== f && feet(pos(o), o.alt, fp, f.alt) <= 10) ? 0 : 0.5);
    if (tactic === 'soldier') w += (1 - f.hp) * 0.4;
    if (tactic === 'brute' || tactic === 'mindless') w += Math.max(0, 1 - dToMe(f) / 60) * 0.6;
    return w;
  };
  const strike = (a: NpcAttack, from: Axial, fromAlt: number, f: AiFigure, crowded: boolean): number => {
    const d = feet(from, fromAlt, pos(f), f.alt);
    const dmg = Math.max(1, avg(a.damage));
    if (a.kind === 'melee') return d <= a.reachFt ? dmg * weight(f) : 0;
    const max = a.longRangeFt ?? a.rangeFt ?? a.reachFt;
    if (d > max || !sees(from, fromAlt, f)) return 0;
    return dmg * weight(f) * (crowded ? 0.55 : 1) * (a.rangeFt && d > a.rangeFt ? 0.6 : 1);
  };
  let bestNow: { v: number; target: AiFigure; index: number } | null = null;
  // fighters with a blade in hand do not waste turns on throws at long range (disadvantage) – they close in
  const meleeMinded = tactic !== 'skirmisher' && tactic !== 'caster' && me.attacks.some((a) => a.kind === 'melee');
  if (canAttack) for (const [i, a] of me.attacks.entries()) for (const f of foes) {
    if (meleeMinded && a.kind !== 'melee' && a.rangeFt && dToMe(f) > a.rangeFt) continue;
    const v = strike(a, here, me.alt, f, adjacentFoes.length > 0);
    if (v > 0 && (!bestNow || v > bestNow.v)) bestNow = { v, target: f, index: i };
  }

  // ---- APEX 3.8: spells and features of its class
  const magic = me.spells?.length ? pickSpell() : null;
  if (magic) return magic;
  const closeBy = bestNow && me.attacks[bestNow.index].kind === 'melee';
  if (can.rage && !can.raging && me.bonusFree && dToMe(nearest) <= Math.max(10, me.moveLeft + 5)) return { kind: 'feature', feature: 'rage', why: 'flies into a rage' };
  if (can.reckless && closeBy && canAttack && me.hp > 0.35 && me.actionFree) return { kind: 'feature', feature: 'reckless', why: 'throws caution to the wind' };
  if (can.surge && !me.actionFree && !canAttack && foes.some((f) => me.attacks.some((a) => strike(a, here, me.alt, f, adjacentFoes.length > 0) > 0))) return { kind: 'feature', feature: 'surge', why: 'strikes again without a pause' };
  if (can.flurry && !me.actionFree && !canAttack && me.bonusFree && adjacentFoes.length) { const f = adjacentFoes.reduce((a, b) => (weight(a) >= weight(b) ? a : b)), i = me.attacks.findIndex((a) => a.kind === 'melee'); if (i >= 0) return { kind: 'attack', target: f.id, attackIndex: i, viaBonus: true, why: `Flurry of Blows → ${f.name}` }; }

  // ---- area abilities: on a group, or when they beat a round of attacks
  if (me.actionFree && canAttack) {
    let bestArea: { v: number; index: number; x: number; y: number; n: number; name: string } | null = null;
    for (const ar of me.areas) {
      if (ar.left === 0) continue;
      const aims = ar.shape === 'sphere' && ar.rangeFt <= 5 ? [me as AiFigure] : foes.filter((f) => !ar.rangeFt || feet(here, me.alt, pos(f), f.alt) <= ar.rangeFt);
      for (const aim of aims) {
        const hexes = new Set(areaHexes(map, me, aim, { shape: ar.shape, sizeFt: ar.sizeFt }));
        const n = foes.filter((f) => hexes.has(hexKey(pos(f)))).length, own = friends.filter((f) => hexes.has(hexKey(pos(f)))).length;
        if (!n) continue;
        const v = (Math.max(2, avg(ar.damage)) * 0.75 + (ar.condition ? 5 : 0)) * (n - own * 1.5);
        if (!bestArea || v > bestArea.v) bestArea = { v, index: ar.index, x: aim.x, y: aim.y, n, name: ar.name };
      }
    }
    const round = (bestNow?.v ?? 0) * Math.max(1, me.attacksLeft);
    if (bestArea && bestArea.v > 0 && (bestArea.n >= 2 || bestArea.v > round)) return { kind: 'area', area: bestArea.index, x: bestArea.x, y: bestArea.y, why: `${bestArea.name} on ${bestArea.n}` };
  }

  // ---- move into a better spot first? (melee: next to the prey; shooters: out of arm's reach)
  // shooters with a clear shot and nobody close stay where they are
  const settled = !!bestNow && (tactic === 'skirmisher' || tactic === 'caster') && dToMe(nearest) > 10;
  if (canAttack && me.moveLeft > 0 && !settled) {
    let bestMove: { v: number; k: HexKey; alt: number; target: AiFigure } | null = null;
    const melee = me.attacks.filter((a) => a.kind === 'melee');
    const keepsAway = (tactic === 'skirmisher' || tactic === 'caster') && me.attacks.some((a) => a.kind !== 'melee');
    for (const [k, info] of reach) {
      if (!standable(k) || k === hexKey(here)) continue;
      const h = parseKey(k);
      for (const f of foes) {
        const alt = flying ? Math.min(f.alt + 5, 120) : 0;
        const crowded = foes.some((o) => feet(h, alt, pos(o), o.alt) <= 5);
        let v = 0;
        for (const a of keepsAway ? me.attacks.filter((x) => x.kind !== 'melee') : melee.length ? melee : me.attacks) v = Math.max(v, strike(a, h, alt, f, crowded));
        if (v <= 0) continue;
        if (keepsAway) v *= crowded ? 0.5 : 1 + Math.min(30, Math.min(...foes.map((o) => feet(h, alt, pos(o), o.alt)))) / 100;
        // pack: stand opposite a friend (flank); everyone: do not walk further than needed
        if (tactic === 'pack') { const fp = pos(f); if (friends.some((a) => { const ap = pos(a); return ap.q - fp.q === fp.q - h.q && ap.r - fp.r === fp.r - h.r; })) v *= 1.25; }
        v *= 1 - Math.min(0.2, (info.cost * unit) / 400);
        if (!bestMove || v > bestMove.v) bestMove = { v, k, alt, target: f };
      }
    }
    // leaving a foe's reach draws an opportunity attack: only for a clearly better spot (shooters: when not hemmed in)
    const leaving = adjacentFoes.length > 0;
    const worth = bestMove && bestMove.v > (bestNow?.v ?? 0) * (leaving ? 1.6 : 1.12);
    if (bestMove && worth && !(mood === 'defensive' && distance(here, parseKey(bestMove.k)) * unit > 15 && bestNow)) {
      if (leaving && me.nimble && me.bonusFree) return { kind: 'standard', act: 'disengage', viaBonus: true, why: 'slips out of reach' };
      const c = hexCentre(map, parseKey(bestMove.k));
      return { kind: 'move', x: c.x, y: c.y, ...(flying ? { alt: bestMove.alt } : {}), why: `closes in on ${bestMove.target.name}` };
    }
  }
  if (bestNow) return { kind: 'attack', target: bestNow.target.id, attackIndex: bestNow.index, why: `${me.attacks[bestNow.index].name} → ${bestNow.target.name}` };

  // ---- nothing to hit this turn
  if (canAttack) {
    // APEX 3.8 – the disciplined ready an attack for whoever comes into reach instead of standing about
    const waits = me.actionFree && !can.readied && me.morale !== 'shaken' && (me.round ?? 0) > 0;
    if (waits && (mood === 'defensive' || tactic === 'guardian' || (me.moveLeft <= 0 && (tactic === 'soldier' || tactic === 'skirmisher' || tactic === 'caster' || tactic === 'ambusher')))) {
      const far = me.attacks.findIndex((a) => a.kind !== 'melee'), i = far >= 0 && (tactic === 'skirmisher' || tactic === 'caster') ? far : me.attacks.findIndex((a) => a.kind === 'melee');
      if (i >= 0 && (me.can || tactic === 'guardian' || tactic === 'soldier') && dToMe(nearest) <= (me.attacks[i].kind === 'melee' ? 45 : 200)) return { kind: 'ready', attackIndex: i, why: `waits with ${me.attacks[i].name}` };
    }
    if (mood === 'defensive' || tactic === 'guardian') return me.actionFree ? { kind: 'standard', act: 'dodge', why: 'holds its ground' } : { kind: 'end', why: 'holds its ground' };
    if (me.moveLeft > 0) {
      const ranged = me.attacks.find((a) => a.kind !== 'melee');
      const spot = approach(nearest, ranged && (tactic === 'skirmisher' || tactic === 'caster') ? Math.max(10, (ranged.rangeFt ?? 30) - 5) : 5, true);
      if (spot) return { kind: 'move', ...spot, why: `advances on ${nearest.name}` };
    }
    if (me.actionFree && !me.dashed && me.moveLeft <= 0 && me.morale !== 'shaken' && !fearsLight && (mood === 'aggressive' || tactic === 'brute' || tactic === 'pack' || tactic === 'mindless')) return { kind: 'standard', act: 'dash', why: `charges towards ${nearest.name}` };
    if (me.actionFree && mood === 'cautious') return { kind: 'standard', act: 'dodge', why: 'stays wary' };
    return { kind: 'end', why: 'cannot reach anyone' };
  }

  // ---- APEX 3.8: strike, slip away, vanish – and strike out of hiding next time
  if (can.hide && me.bonusFree && !can.hidden && !adjacentFoes.length && mood !== 'defensive') {
    const watched = (h: Axial) => foes.some((f) => sees(h, me.alt, f));
    if (!watched(here)) return { kind: 'standard', act: 'hide', viaBonus: true, why: 'melts into the shadows' };
    if (me.moveLeft >= 5) {
      const near = [...reach].filter(([k, r]) => r.cost > 0 && standable(k)).sort((a, b) => a[1].cost - b[1].cost).slice(0, 70);
      for (const [k] of near) { const h = parseKey(k); if (foes.every((f) => feet(h, me.alt, pos(f), f.alt) > 5) && !watched(h)) return { kind: 'move', ...hexCentre(map, h), why: 'slips behind cover' }; }
    }
  }
  // ---- after the attacks: shooters and the wary step back when nobody holds them
  if ((tactic === 'skirmisher' || tactic === 'caster' || (tactic === 'ambusher' && mood === 'cautious')) && me.moveLeft > 0 && dToMe(nearest) <= 15) {
    if (adjacentFoes.length && me.nimble && me.bonusFree) return { kind: 'standard', act: 'disengage', viaBonus: true, why: 'slips away' };
    if (!adjacentFoes.length) { const away = farthest(30); if (away) return { kind: 'move', ...away, why: 'falls back' }; }
  }
  return { kind: 'end', why: 'done' };

  /** The spell worth casting now, or none: areas wait for a crowd, great slots for a great moment. */
  function pickSpell(): AiStep | null {
    const dist = (f: AiFigure) => dToMe(f), clear = (f: AiFigure) => sees(here, me.alt, f), hitChance = Math.max(0.35, Math.min(0.9, 0.35 + (me.toHit ?? 5) * 0.045)), failChance = Math.max(0.35, Math.min(0.75, 0.25 + ((me.dc ?? 13) - 10) * 0.05));
    const desperate = me.hp <= 0.45, late = (me.round ?? 1) >= 4, alive = foes.length, pressed = adjacentFoes.length > 0;
    // out of a melee: a caster steps through the mist
    const step = book.find((s) => s.kind === 'step');
    if (step && pressed && tactic === 'caster') {
      const spots = [...hexesNear(here, Math.floor(step.rangeFt / unit))].filter((h) => standable(hexKey(h))).map((h) => ({ h, d: Math.min(...foes.map((f) => feet(h, 0, pos(f), f.alt))) })).filter((x) => x.d >= 15).sort((a, b) => b.d - a.d)[0];
      if (spots) return { kind: 'cast', spell: step.id, slot: step.slot, ...hexCentre(map, spots.h), why: 'steps out of the melee' };
    }
    // marks and wards with the bonus action, before the blows
    const reachable = foes.filter((f) => dist(f) <= 90 && clear(f)).sort((a, b) => weight(b) - weight(a));
    for (const s of book) {
      if (s.cost !== 'bonus' || s.kind !== 'buff') continue;
      if (s.key === 'hunters-mark' || s.key === 'hex') { const f = bestNow?.target ?? reachable[0]; if (f && canAttack) return { kind: 'cast', spell: s.id, slot: s.slot, targets: [f.id], why: `marks ${f.name}` }; }
      else if (dToMe(nearest) <= 60) return { kind: 'cast', spell: s.id, slot: s.slot, targets: [me.id], why: s.name };
    }
    const options: Array<{ v: number; step: AiStep }> = [], cost = (s: AiSpell) => 1 - 0.05 * s.slot;
    for (const s of book) {
      if (s.kind === 'heal' || s.kind === 'step' || (s.cost === 'bonus' && s.kind !== 'bolt')) continue;
      if (s.kind === 'area') {
        const a = bestAim(s); if (!a) continue;
        const each = s.dmg ? s.dmg * (failChance + (s.none ? 0 : (1 - failChance) / 2)) : 0, bind = s.condition || s.key ? failChance * (s.condition === 'incapacitated' ? 14 : s.condition === 'restrained' || s.condition === 'frightened' ? 9 : 5) : 0;
        let v = (each + bind) * (a.n - a.own * 1.5);
        // patience: one lone foe is not worth a Fireball while the others still stand apart – they will bunch up around its friends
        if (a.n === 1 && alive > 1 && s.level >= 2 && !desperate && !late) v *= 0.4; else if (a.n === 1 && s.level >= 3 && !desperate) v *= 0.7;
        options.push({ v: v * cost(s), step: { kind: 'cast', spell: s.id, slot: s.slot, x: a.x, y: a.y, why: `${s.name} on ${a.n}` } });
      } else if (s.kind === 'bolt' || s.kind === 'missiles' || s.kind === 'curse') {
        for (const f of foes) {
          if (dist(f) > Math.max(5, s.rangeFt) || !clear(f)) continue;
          const chance = s.kind === 'missiles' ? 1 : s.kind === 'curse' ? failChance + (s.none ? 0 : (1 - failChance) / 2) : hitChance * (pressed && s.rangeFt > 5 ? 0.6 : 1), has = s.condition && f.fx?.includes(s.condition);
          let v = s.dmg * s.shots * chance * (0.8 + weight(f) * 0.2);
          // binding one of them pays when friends can make use of it
          if (s.condition === 'paralyzed') v += has ? -99 : failChance * (12 + 5 * friends.filter((a) => feet(pos(a), a.alt, pos(f), f.alt) <= 35).length) * (0.5 + f.hp / 2); else if (s.condition) v += has ? -99 : 4 * failChance;
          if (s.key && !s.dmg) v += f.fx?.includes(s.key) ? -99 : 5;
          if (f.focus && s.kind === 'missiles') v *= 1.25;
          const many = s.targets ?? 1, others2 = many > 1 ? foes.filter((o) => o !== f && dist(o) <= s.rangeFt && clear(o)).slice(0, many - 1) : [];
          options.push({ v: (v + others2.length * 4) * cost(s), step: { kind: 'cast', spell: s.id, slot: s.slot, targets: [f.id, ...others2.map((o) => o.id)], why: `${s.name} → ${f.name}` } });
        }
      } else if (s.kind === 'buff') {
        const inR = friends.filter((f) => dist(f) <= Math.max(5, s.rangeFt) && !f.fx?.includes(s.key ?? '') && clear(f)); if (me.fx?.includes(s.key ?? '')) continue;
        const war = dToMe(nearest) <= 70, early = (me.round ?? 1) <= 2;
        if (s.key === 'bless') { const on = [...inR, me as AiFigure].slice(0, 3); if (war && on.length >= 2) options.push({ v: (early ? 5 : 2.5) * on.length, step: { kind: 'cast', spell: s.id, slot: s.slot, targets: on.map((f) => f.id), why: `blesses ${on.length} of its side` } }); }
        else if (s.key === 'haste') { const f = inR.sort((a, b) => b.hp - a.hp)[0]; if (f && war) options.push({ v: early ? 17 : 8, step: { kind: 'cast', spell: s.id, slot: s.slot, targets: [f.id], why: `hastens ${f.name}` } }); }
        else if (war && dToMe(nearest) <= 40) options.push({ v: pressed ? 13 : 8, step: { kind: 'cast', spell: s.id, slot: s.slot, targets: [me.id], why: s.name } });
      }
    }
    const best = options.sort((a, b) => b.v - a.v)[0]; if (!best || best.v <= 0) return null;
    const bonus = book.find((s) => best.step.kind === 'cast' && s.id === best.step.spell)?.cost === 'bonus';
    // weapons first when they are the better choice (a paladin's hammer against its little spells)
    if (!bonus && bestNow && best.v < bestNow.v * hitChance * Math.max(1, me.attacksLeft)) { const b2 = options.find((o) => book.find((s) => o.step.kind === 'cast' && s.id === o.step.spell)?.cost === 'bonus'); return b2?.step ?? null; }
    // a fighter closes in rather than throwing a trifle from afar
    if (!bonus && !bestNow && meleeMinded && best.v < 6 && me.moveLeft > 0) return null;
    return best.step;
  }
  function* hexesNear(c: Axial, n: number): Generator<Axial> { for (let dq = -n; dq <= n; dq++) for (let dr = Math.max(-n, -dq - n); dr <= Math.min(n, -dq + n); dr++) yield { q: c.q + dq, r: c.r + dr }; }
  /** Where an area catches the most foes and the fewest friends. */
  function bestAim(s: AiSpell): { x: number; y: number; n: number; own: number } | null {
    const range = s.fromSelf ? 0 : s.rangeFt, r = Math.max(1, Math.round((s.sizeFt ?? 5) / unit / (s.shape === 'cube' ? 2 : 1)));
    const score = (at: { x: number; y: number }) => { const hs = new Set(areaHexes(map, me, at, { shape: s.shape!, sizeFt: s.sizeFt!, ...(s.fromSelf && s.shape === 'sphere' ? { fromSelf: true } : {}) } as Parameters<typeof areaHexes>[3])), on = (f: AiFigure) => hs.has(hexKey(pos(f))) && Math.abs(f.alt - (s.fromSelf ? me.alt : 0)) <= (s.sizeFt ?? 5); return { n: foes.filter(on).length, own: s.id === 'spirit-guardians' ? 0 : friends.filter(on).length + (!s.fromSelf && hs.has(hexKey(here)) ? 2 : 0) }; };
    if (s.fromSelf && s.shape === 'sphere') { const c = hexCentre(map, here), x = score(c); return x.n ? { ...c, ...x } : null; }
    let spots: Axial[] = foes.map(pos);
    if (!s.fromSelf) {
      // rough count by distance first, the exact shape only for the best few
      const seen = new Map<HexKey, { h: Axial; v: number }>();
      for (const f of foes) for (const h of hexesNear(pos(f), Math.min(4, r))) { const k = hexKey(h); if (seen.has(k) || distance(h, here) * unit > range || !look(k)) continue; seen.set(k, { h, v: foes.filter((o) => distance(pos(o), h) <= r).length - 1.5 * friends.filter((o) => distance(pos(o), h) <= r).length - (distance(here, h) <= r ? 3 : 0) }); }
      spots = [...seen.values()].sort((a, b) => b.v - a.v).slice(0, 6).filter((x) => x.v > 0 && rules.line(here, x.h, { a: me.alt / 5 + 1, b: 1 })).map((x) => x.h);
    }
    let best: { x: number; y: number; n: number; own: number } | null = null;
    for (const h of spots) { const c = hexCentre(map, h), x = score(c); if (x.n && (!best || x.n - 1.5 * x.own > best.n - 1.5 * best.own)) best = { ...c, ...x }; }
    return best;
  }
  /** A free hex within `within` feet of the target on the cheapest path – as far along it as the movement goes. */
  function approach(target: AiFigure, within: number, partial: boolean): { x: number; y: number; alt?: number } | null {
    const tp = pos(target);
    let best: { cost: number; steps: Array<{ x: number; y: number; cost: number }> } | null = null;
    const ring = Math.max(1, Math.round(within / unit));
    for (let dq = -ring; dq <= ring; dq++) for (let dr = Math.max(-ring, -dq - ring); dr <= Math.min(ring, -dq + ring); dr++) {
      const h = { q: tp.q + dq, r: tp.r + dr }, k = hexKey(h);
      if ((dq === 0 && dr === 0) || !standable(k)) continue;
      const r = hexMovementCost(map, me, hexCentre(map, h), mode);
      if (r.ok && (!best || r.cost < best.cost)) best = { cost: r.cost, steps: r.steps };
    }
    if (!best) return null;
    if (best.cost > me.moveLeft + 1e-9 && !partial) return null;
    let stop: { x: number; y: number; cost: number } | null = null;
    for (const s of best.steps) if (s.cost <= me.moveLeft + 1e-9 && standable(hexKey(hexAt(map, s)))) stop = s;
    if (!stop || hexKey(hexAt(map, stop)) === hexKey(here)) return null;
    return { x: stop.x, y: stop.y, ...(flying ? { alt: Math.min(target.alt + 5, 120) } : {}) };
  }
  /** The reachable hex farthest from every foe (at least a little farther than now). */
  function farthest(cap = 999): { x: number; y: number; alt?: number } | null {
    const alt = flying ? Math.max(me.alt, 20) : 0;
    const safety = (h: Axial) => Math.min(cap, ...foes.map((f) => feet(h, alt, pos(f), f.alt)));
    let best: { k: HexKey; s: number } | null = null;
    const now = safety(here);
    for (const [k] of reach) { if (!standable(k)) continue; const s = safety(parseKey(k)); if (s > now + 4 && (!best || s > best.s)) best = { k, s }; }
    if (!best) return null;
    const c = hexCentre(map, parseKey(best.k));
    return { x: c.x, y: c.y, ...(flying ? { alt } : {}) };
  }
}
