/**
 * APEX modifier repository (APEX 0.6) – original affixes for a D&D-flavoured tabletop game.
 *
 * Concepts (inspired by action-RPG itemisation in general, not copied from any game's database):
 *  - prefix / suffix: a magic item has at most one of each, a rare item at most two of each;
 *  - family: an item can carry at most ONE modifier of a family (no "+1 to hit" twice on one sword);
 *  - tiers (APEX 3.6): shown as T1 (best) downwards, each with its own range (`rollInfo`); in the data they are listed
 *    from weak to strong. Each tier has a minimum item level, a value range and a roll weight – higher item levels unlock
 *    stronger tiers but never remove the weaker ones, so higher rarity widens combinations rather than
 *    multiplying numbers;
 *  - tags: which base items may roll the modifier (weapons, armour, jewellery …);
 *  - local: the effect applies to the item itself (a weapon's to-hit or bonus damage) instead of the character.
 * Changing tiers/values requires bumping MODIFIER_VERSION; rolled items store the version they were rolled with.
 */
import type { ModTag } from './bases.js';

export type Element = 'fire' | 'cold' | 'lightning' | 'poison' | 'necrotic' | 'radiant';
export const ELEMENTS: Element[] = ['fire', 'cold', 'lightning', 'poison', 'necrotic', 'radiant'];
export type SaveAbility = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export type DamageKind = 'physical' | 'fire' | 'cold' | 'lightning' | 'poison' | 'necrotic' | 'radiant';
export type Creature = 'beasts' | 'undead' | 'fiends' | 'constructs' | 'dragons' | 'giants' | 'elementals' | 'aberrations';
/** APEX 3.6 – effects the fight applies by itself (gearSheet.ts → powersOf); each has a cap for all worn items together. */
export type ModPower = 'regenLow' | 'shieldRegen' | 'lifeOnHit' | 'lifeOnKill' | 'spellDamage' | 'ward' | 'critGuard' | 'healPlus' | 'firstStrike' | 'executioner' | 'startTemp' | 'focus' | 'endurance' | 'swift' | 'mana' | 'climb' | 'darkvision' | /** APEX 4.7 */ 'hitMelee' | 'hitRanged' | 'retort' | /** APEX 4.8 – on bedding (restKit.ts) */ 'restFast' | 'restTemp' | 'restDice';
export const POWER_CAPS: Record<ModPower, number> = { restFast: 60, restTemp: 20, restDice: 4, hitMelee: 2, hitRanged: 2, retort: 10, endurance: 60, swift: 100, mana: 180, climb: 1, darkvision: 60, regenLow: 3, shieldRegen: 3, lifeOnHit: 2, lifeOnKill: 12, spellDamage: 4, ward: 2, critGuard: 8, healPlus: 6, firstStrike: 6, executioner: 5, startTemp: 12, focus: 3 };
export const POWER_LABEL: Record<ModPower, string> = { restFast: 'Shorter sleep (%)', restTemp: 'Temporary HP in the morning', restDice: 'Hit Dice back after a long rest', hitMelee: 'To hit in melee', hitRanged: 'To hit at range', retort: 'Retort (after a miss)', endurance: 'Endurance', swift: 'Attack speed', mana: 'Spellslinging', climb: 'Spider climb', darkvision: 'Darkvision (ft)', regenLow: 'Regeneration (below half HP)', shieldRegen: 'Energy Shield per turn', lifeOnHit: 'Life per hit', lifeOnKill: 'Life per kill', spellDamage: 'Spell damage', ward: 'Damage taken from blows', critGuard: 'Damage from critical hits', healPlus: 'Healing received', firstStrike: 'Damage in the first round', executioner: 'Damage below half HP', startTemp: 'Temporary HP per fight', focus: 'Concentration' };

export type ModEffect =
  | { type: 'resistance'; element: Element }
  | { type: 'flatDamage'; damage: DamageKind }
  | { type: 'toHit' }
  | { type: 'ac' }
  | { type: 'maxHp' }
  /** APEX 3.4 */
  | { type: 'energyShield' }
  | { type: 'save'; ability: SaveAbility }
  | { type: 'skill'; skill: string }
  | { type: 'initiative' }
  | { type: 'speed' }
  | { type: 'bane'; creature: Creature }
  | { type: 'critDamage' }
  /** APEX 0.7: spell attack rolls (bounded, tiny, rare). */
  | { type: 'spellAttack' }
  /** APEX 0.7: spell save DC (extremely rare, capped at +1 overall). */
  | { type: 'spellDc' }
  /** APEX 0.7: +1 to one ability score (capped per ability, never above 20 from items). */
  | { type: 'ability'; ability: SaveAbility }
  /** APEX 0.7: retaliatory damage – see the trigger in the text. */
  | { type: 'thorns' }
  | { type: 'power'; power: ModPower }
  /** APEX 0.7: applies only in a narrow situation the GM adjudicates – shown, never added automatically. */
  | { type: 'situational' }
  /** APEX 0.7: no mechanical effect at all. */
  | { type: 'cosmetic' };

export interface ModTier {
  tier: number;
  /** Minimum item level. */
  ilvl: number;
  min: number;
  max: number;
  weight: number;
}

export interface ModDef {
  id: string;
  /** Affix name shown on magic items, e.g. "Smouldering" or "of Ash". */
  name: string;
  affix: 'prefix' | 'suffix';
  family: string;
  tags: ModTag[];
  tiers: ModTier[];
  effect: ModEffect;
  local?: boolean;
  /** APEX 0.7 flavour: 'situational' (GM-adjudicated) or 'cosmetic' (no effect). Shown as such on the item. */
  flavor?: 'situational' | 'cosmetic';
  /** Line shown on the identified item, `{v}` = rolled value. */
  text: string;
  description: string;
}

const t = (tier: number, ilvl: number, min: number, max: number, weight: number): ModTier => ({ tier, ilvl, min, max, weight });
const DEFENSIVE_SLOTS: ModTag[] = ['armour', 'shield', 'jewellery', 'cloak', 'head', 'shoulders', 'hands', 'feet', 'belt'];
const RES_NAMES: Record<Element, string> = { fire: 'of Ash', cold: 'of the North Wind', lightning: 'of Grounding', poison: 'of the Antidote', necrotic: 'of the Living', radiant: 'of Shade' };
const resistance = (e: Element): ModDef => ({
  id: `res-${e}`,
  name: RES_NAMES[e],
  affix: 'suffix',
  family: `res-${e}`,
  tags: DEFENSIVE_SLOTS,
  tiers: [t(1, 1, 4, 8, 90), t(2, 5, 9, 13, 75), t(3, 10, 14, 18, 60), t(4, 15, 19, 24, 45), t(5, 21, 25, 30, 28), t(6, 26, 31, 36, 14)],
  effect: { type: 'resistance', element: e },
  text: `+{v} ${e[0].toUpperCase()}${e.slice(1)} Resistance`,
  description: `APEX resistance points against ${e} damage (100 points = 50 % reduction).`,
});
const FLAT_NAMES: Record<DamageKind, string> = { physical: 'Honed', fire: 'Smouldering', cold: 'Frostbitten', lightning: 'Stormcharged', poison: 'Venomous', necrotic: 'Withering', radiant: 'Consecrated' };
const flat = (d: DamageKind): ModDef => ({
  id: `dmg-${d}`,
  name: FLAT_NAMES[d],
  affix: 'prefix',
  family: 'flat-damage',
  tags: ['weapon'],
  tiers: [t(1, 1, 1, 1, 600), t(2, 10, 1, 2, 400), t(3, 18, 2, 3, 200), t(4, 26, 3, 4, 80)],
  effect: { type: 'flatDamage', damage: d },
  local: true,
  text: `+{v} ${d} damage`,
  description: `Adds {v} ${d} damage to each hit with this weapon.`,
});
const SKILLS: Array<[string, string]> = [
  ['Perception', 'of the Watch'],
  ['Stealth', 'of Hushed Steps'],
  ['Athletics', 'of the Legion'],
  ['Survival', 'of the Wilds'],
  ['Insight', 'of Discernment'],
  ['Persuasion', 'of the Senate'],
  ['Arcana', 'of the Archive'], ['History', 'of the Annals'], ['Investigation', 'of the Inquirer'], ['Nature', 'of the Grove'], ['Religion', 'of the Rites'], ['Medicine', 'of the Healer'],
  ['Animal Handling', 'of the Drover'], ['Deception', 'of Many Faces'], ['Intimidation', 'of Dread'], ['Performance', 'of the Stage'], ['Sleight of Hand', 'of the Cutpurse'],
];
const SAVES: Array<[SaveAbility, string, string]> = [
  ['con', 'Constitution', 'of Fortitude'],
  ['dex', 'Dexterity', 'of Reflexes'],
  ['wis', 'Wisdom', 'of Resolve'],
  ['str', 'Strength', 'of the Ox'],
  ['int', 'Intelligence', 'of the Scholar'],
  ['cha', 'Charisma', 'of Presence'],
];

export const MODIFIERS: ModDef[] = [
  // ---------- prefixes
  ...(['physical', 'fire', 'cold', 'lightning', 'poison', 'necrotic', 'radiant'] as DamageKind[]).map(flat),
  {
    id: 'to-hit',
    name: 'Disciplined',
    affix: 'prefix',
    family: 'to-hit',
    tags: ['weapon'],
    tiers: [t(1, 12, 1, 1, 120), t(2, 24, 2, 2, 30)],
    effect: { type: 'toHit' },
    local: true,
    text: '+{v} to attack rolls with this weapon',
    description: 'Bounded accuracy: at most +2 from modifiers on one weapon.',
  },
  {
    id: 'ac',
    name: 'Bulwark',
    affix: 'prefix',
    family: 'ac',
    tags: ['armour', 'shield'],
    tiers: [t(1, 14, 1, 1, 100)],
    effect: { type: 'ac' },
    text: '+{v} Armour Class',
    description: 'Bounded accuracy: at most +2 AC from all equipped modifiers together.',
  },
  {
    id: 'max-hp',
    name: 'Hale',
    affix: 'prefix',
    family: 'max-hp',
    tags: ['armour', 'shield', 'belt', 'jewellery', 'head'],
    tiers: [t(1, 1, 1, 3, 260), t(2, 5, 4, 5, 220), t(3, 10, 6, 8, 180), t(4, 15, 9, 11, 120), t(5, 20, 12, 14, 70), t(6, 25, 15, 18, 35)],
    effect: { type: 'maxHp' },
    text: '+{v} maximum hit points',
    description: 'Extra hit points while equipped (shown next to the sheet value, never written into it).',
  },
  {
    id: 'energy-shield',
    name: 'Warded',
    affix: 'prefix',
    family: 'energy-shield',
    // never on armour or evasion pieces: a piece has one defence
    tags: ['arcane', 'jewellery'],
    tiers: [t(1, 1, 1, 2, 500), t(2, 6, 3, 4, 400), t(3, 12, 5, 6, 280), t(4, 18, 7, 9, 160), t(5, 24, 10, 12, 70)],
    effect: { type: 'energyShield' },
    text: '+{v} Energy Shield',
    description: 'Extra hit points that are lost first and return after every fight.',
  },
  ...(['beasts', 'undead', 'fiends', 'constructs', 'dragons', 'giants', 'elementals', 'aberrations'] as Creature[]).map(
    (c): ModDef => ({
      id: `bane-${c}`,
      name: `${c[0].toUpperCase()}${c.slice(1, -1)}-bane`,
      affix: 'prefix',
      family: 'bane',
      tags: ['weapon'],
      tiers: [t(1, 4, 1, 2, 100), t(2, 12, 3, 4, 70), t(3, 20, 5, 6, 40)],
      effect: { type: 'bane', creature: c },
      local: true,
      text: `+{v} damage against ${c}`,
      description: `Extra damage per hit against ${c} (the GM decides which creatures count).`,
    }),
  ),
  // ---------- suffixes
  ...ELEMENTS.map(resistance),
  ...SAVES.map(
    ([a, label, name]): ModDef => ({
      id: `save-${a}`,
      name,
      affix: 'suffix',
      family: 'save',
      tags: ['jewellery', 'cloak', 'belt', 'shield'],
      tiers: [t(1, 8, 1, 1, 150), t(2, 22, 2, 2, 40)],
      effect: { type: 'save', ability: a },
      text: `+{v} to ${label} saving throws`,
      description: 'At most +2 per ability from all equipped modifiers.',
    }),
  ),
  ...SKILLS.map(
    ([skill, name]): ModDef => ({
      id: `skill-${skill.toLowerCase()}`,
      name,
      affix: 'suffix',
      family: 'skill',
      tags: ['jewellery', 'head', 'shoulders', 'hands', 'feet', 'cloak', 'belt'],
      tiers: [t(1, 1, 1, 1, 32), t(2, 15, 2, 2, 16)],
      effect: { type: 'skill', skill },
      text: `+{v} to ${skill}`,
      description: 'At most +2 per skill from all equipped modifiers.',
    }),
  ),
  {
    id: 'initiative',
    name: 'of Alacrity',
    affix: 'suffix',
    family: 'initiative',
    tags: ['feet', 'hands', 'jewellery', 'weapon'],
    tiers: [t(1, 6, 1, 1, 250), t(2, 20, 2, 2, 80)],
    effect: { type: 'initiative' },
    text: '+{v} to initiative',
    description: 'At most +2 from all equipped modifiers.',
  },
  {
    id: 'crit-damage',
    name: 'of Ruin',
    affix: 'suffix',
    family: 'crit-damage',
    tags: ['weapon'],
    tiers: [t(1, 1, 1, 2, 500), t(2, 7, 3, 4, 400), t(3, 13, 5, 6, 260), t(4, 19, 7, 8, 140), t(5, 25, 9, 11, 60)],
    effect: { type: 'critDamage' },
    local: true,
    text: '+{v} damage on a critical hit with this weapon',
    description: 'Added once to the total damage of a critical hit (not doubled).',
  },
  {
    id: 'speed',
    name: 'of the March',
    affix: 'suffix',
    family: 'speed',
    tags: ['feet'],
    tiers: [t(1, 5, 5, 5, 220), t(2, 18, 10, 10, 90)],
    effect: { type: 'speed' },
    text: '+{v} ft walking speed',
    description: 'Walking speed in scenes, on the character sheet and in scene combat (Arena movement points stay a GM decision).',
  },
  // ---------- APEX 0.7 – additional families (rare, capped; see ITEMIZATION_BALANCE.md §14)
  {
    id: 'spell-attack',
    name: 'Channeling',
    affix: 'prefix',
    family: 'spell-attack',
    tags: ['jewellery', 'weapon', 'arcane'],
    tiers: [t(1, 12, 1, 1, 70)],
    effect: { type: 'spellAttack' },
    text: '+{v} to spell attack rolls',
    description: 'Bounded accuracy: at most +1 from all equipped items.',
  },
  {
    id: 'spell-dc',
    name: 'Commanding',
    affix: 'prefix',
    family: 'spell-dc',
    tags: ['jewellery', 'arcane'],
    tiers: [t(1, 16, 1, 1, 35)],
    effect: { type: 'spellDc' },
    text: '+{v} to your spell save DC',
    description: 'Extremely rare. At most +1 from all equipped items.',
  },
  ...SAVES.map(
    ([a, label]): ModDef => ({
      id: `attr-${a}`,
      name: `of ${label === 'Strength' ? 'Might' : label === 'Dexterity' ? 'Grace' : label === 'Constitution' ? 'Vigour' : label === 'Intelligence' ? 'Insight' : label === 'Wisdom' ? 'the Sage' : 'Majesty'}`,
      affix: 'suffix',
      family: 'attribute',
      // APEX 1.0: attribute bonuses on every worn slot; APEX 4.7: +1 from item level 4, +2 from item level 18, and more often
      tags: ['jewellery', 'belt', 'head', 'shoulders', 'hands', 'feet', 'cloak', 'armour'],
      tiers: [t(1, 4, 1, 1, 95), t(2, 18, 2, 2, 28)],
      effect: { type: 'ability', ability: a },
      text: `+{v} ${label}`,
      description: 'At most +2 per ability from all equipped items, and never above 20 through items. Raises the modifier used for AC, attacks and initiative.',
    }),
  ),
  {
    id: 'thorns',
    name: 'of Thorns',
    affix: 'suffix',
    family: 'thorns',
    tags: ['armour', 'shield', 'shoulders'],
    tiers: [t(1, 1, 1, 1, 200), t(2, 10, 2, 2, 140), t(3, 20, 3, 4, 60)],
    effect: { type: 'thorns' },
    text: 'Thorns: once per turn, when a creature within 5 ft hits you with a melee attack, it takes {v} piercing damage',
    description: 'Total from all items at most 4. Thorns damage never triggers thorns (no recursion); the GM applies it.',
  },
  {
    id: 'skill-acrobatics',
    name: 'of the Tumbler',
    affix: 'suffix',
    family: 'skill',
    tags: ['feet', 'hands', 'cloak'],
    tiers: [t(1, 1, 1, 1, 300), t(2, 15, 2, 2, 120)],
    effect: { type: 'skill', skill: 'Acrobatics' },
    text: '+{v} to Acrobatics',
    description: 'At most +2 per skill from all equipped modifiers.',
  },
  // ---------- APEX 3.6 – effects the fight applies by itself; all of them small and capped (POWER_CAPS)
  ...([
    ['regrowth', 'Troll-blooded', 'prefix', 'regenLow', ['armour', 'belt', 'jewellery'], [t(1, 12, 1, 1, 60), t(2, 24, 2, 2, 14)], 'Regain {v} hit points at the start of your turn in a fight while you are below half', 'Closes wounds up to half of your hit points, never at 0. At most 3 per turn from all items.'],
    ['rested', 'Rested', 'prefix', 'startTemp', ['armour', 'belt', 'cloak', 'head'], [t(1, 1, 1, 3, 130), t(2, 8, 4, 6, 95), t(3, 16, 7, 9, 60), t(4, 24, 10, 12, 28)], 'Start every fight with {v} temporary hit points', 'Granted when initiative is rolled; does not add to temporary hit points you already have. At most 12.'],
    ['stalwart', 'Stalwart', 'prefix', 'ward', ['armour', 'shield'], [t(1, 16, 1, 1, 45), t(2, 27, 2, 2, 10)], 'Blows hurt you {v} less', 'Weapon and spell attacks that hit you deal less damage, never less than 1. At most 2.'],
    ['runed', 'Runed', 'prefix', 'spellDamage', ['jewellery', 'arcane'], [t(1, 6, 1, 1, 160), t(2, 14, 2, 2, 80), t(3, 24, 3, 3, 25)], '+{v} damage with damaging spells', 'Added once per damage roll of a spell. At most 4 from all items.'],
    ['ambusher', 'Ambusher’s', 'prefix', 'firstStrike', ['weapon'], [t(1, 4, 1, 2, 220), t(2, 12, 3, 4, 130), t(3, 20, 5, 6, 55)], '+{v} damage with this weapon in the first round of a fight', 'Every hit in round one.'],
    ['merciless', 'Merciless', 'prefix', 'executioner', ['weapon'], [t(1, 8, 1, 2, 170), t(2, 17, 3, 4, 85), t(3, 26, 5, 5, 25)], '+{v} damage with this weapon against enemies below half of their hit points', 'Applied by the fight.'],
    ['reaper', 'of the Reaper', 'suffix', 'lifeOnKill', ['weapon'], [t(1, 2, 1, 3, 320), t(2, 9, 4, 6, 220), t(3, 17, 7, 9, 110), t(4, 25, 10, 12, 45)], 'Regain {v} hit points when you slay an enemy with this weapon', 'At most 12.'],
    // APEX 4.1
    ['enduring', 'Enduring', 'prefix', 'endurance', ['armour', 'shield', 'shoulders', 'belt', 'feet', 'hands', 'head'], [t(1, 1, 4, 7, 260), t(2, 7, 8, 12, 200), t(3, 14, 13, 17, 130), t(4, 22, 18, 24, 60)], '+{v} Endurance', 'Less damage from bludgeoning, piercing and slashing blows: 2 points = 1 %. At most 60 points (30 %) from all items.'],
    ['swift', 'Swift', 'prefix', 'swift', ['hands', 'jewellery', 'weapon', 'cloak'], [t(1, 3, 8, 14, 190), t(2, 10, 15, 22, 130), t(3, 18, 23, 30, 70), t(4, 26, 31, 38, 28)], '+{v} Attack Speed', 'At the start of each of your turns in a fight: a chance of one more weapon attack this turn. 5 points = 2 %, at most 60 % from all worn items.'],
    ['lucid', 'Lucid', 'prefix', 'mana', ['arcane', 'jewellery', 'head'], [t(1, 3, 8, 14, 170), t(2, 10, 15, 22, 120), t(3, 18, 23, 30, 60), t(4, 26, 31, 38, 25)], '+{v} Spellslinging', 'At the start of each of your turns in a fight: a chance that one spell this turn needs no slot. 5 points = 2 %, at most 60 %. Spells up to 1st level; from 60 points 2nd, from 120 points 3rd. Only for characters who cast with slots.'],
    // APEX 4.7
    // APEX 4.8 – bedding
    ['drowsy', 'Drowsy', 'prefix', 'restFast', ['bedding'], [t(1, 1, 5, 10, 300), t(2, 8, 11, 18, 200), t(3, 16, 19, 28, 90)], 'Long rests take {v} % less time', 'At most 60 % together with the bedding itself and the meal.'],
    ['warming', 'Warming', 'prefix', 'restTemp', ['bedding'], [t(1, 1, 1, 3, 300), t(2, 8, 4, 6, 200), t(3, 16, 7, 10, 90)], '+{v} temporary hit points in the morning after a long rest', 'At most 20 together with the meal.'],
    ['deep-sleep', 'of Deep Sleep', 'suffix', 'restDice', ['bedding'], [t(1, 1, 1, 1, 280), t(2, 12, 2, 2, 110)], '{v} more Hit Dice come back after a long rest', 'At most 4 together with the meal.'],
    ['short-nights', 'of Short Nights', 'suffix', 'restFast', ['bedding'], [t(1, 1, 4, 8, 260), t(2, 9, 9, 15, 160), t(3, 18, 16, 22, 70)], 'Long rests take {v} % less time', 'At most 60 % together with the bedding itself and the meal.'],
    ['duelling', 'Duellist’s', 'prefix', 'hitMelee', ['hands', 'jewellery', 'belt'], [t(1, 6, 1, 1, 130), t(2, 20, 2, 2, 28)], '+{v} to melee weapon attack rolls', 'With every melee weapon. At most +2 from all worn items.'],
    ['marksman', 'Marksman’s', 'prefix', 'hitRanged', ['hands', 'jewellery', 'head', 'cloak'], [t(1, 6, 1, 1, 130), t(2, 20, 2, 2, 28)], '+{v} to ranged weapon attack rolls', 'With bows, crossbows and everything thrown from afar. At most +2 from all worn items.'],
    ['retort', 'of Retort', 'suffix', 'retort', ['armour', 'shield', 'hands', 'shoulders', 'jewellery'], [t(1, 1, 1, 2, 240), t(2, 8, 3, 4, 160), t(3, 16, 5, 6, 80), t(4, 24, 7, 8, 32)], 'Retort: a melee attack that misses you costs the attacker {v} damage', 'Every miss within reach. At most 10 from all worn items.'],
    ['spider', 'of the Spider', 'suffix', 'climb', ['hands', 'feet'], [t(1, 12, 1, 1, 26)], 'Spider climb: you climb as fast as you walk', 'Walls, trees and cliffs need no check. Rare.'],
    ['owl', 'of the Owl', 'suffix', 'darkvision', ['head', 'jewellery'], [t(1, 6, 30, 30, 55), t(2, 18, 60, 60, 20)], '+{v} ft darkvision', 'Adds to darkvision you already have. At most 60 ft.'],
    ['leech', 'of the Leech', 'suffix', 'lifeOnHit', ['weapon'], [t(1, 14, 1, 1, 55), t(2, 26, 2, 2, 12)], 'Regain {v} hit points per hit with this weapon', 'At most 2 per hit.'],
    ['unbroken', 'of the Unbroken', 'suffix', 'critGuard', ['head', 'armour', 'shield'], [t(1, 3, 1, 2, 260), t(2, 11, 3, 4, 170), t(3, 19, 5, 6, 80)], 'Critical hits against you deal {v} less damage', 'Never less than 1 damage. At most 8 from all items.'],
    ['mending', 'of Mending', 'suffix', 'healPlus', ['jewellery', 'hands', 'belt'], [t(1, 3, 1, 1, 260), t(2, 13, 2, 3, 150), t(3, 23, 4, 5, 60)], 'Potions and healing spells give you {v} more hit points', 'At most 6 from all items.'],
    ['kindling', 'of Kindling', 'suffix', 'shieldRegen', ['arcane', 'jewellery'], [t(1, 1, 1, 1, 220), t(2, 9, 2, 2, 110)], 'Energy Shield recharge: +{v} at the start of each of your turns', 'Several pieces add up, at most 3 per turn. After a fight the shield is full again anyway.'],
    ['clear-thought', 'of Clear Thought', 'suffix', 'focus', ['jewellery', 'head', 'arcane'], [t(1, 5, 1, 1, 170), t(2, 14, 2, 2, 80), t(3, 25, 3, 3, 25)], '+{v} to saving throws that keep concentration', 'At most 3 from all items.'],
  ] as Array<[string, string, 'prefix' | 'suffix', ModPower, ModTag[], ModTier[], string, string]>).map(([id, name, affix, power, tags, tiers, text, description]): ModDef => ({ id, name, affix, family: `power-${power}`, tags, tiers, effect: { type: 'power', power }, text, description, ...(tags.includes('weapon') && power !== 'swift' ? { local: true } : {}) })),
  // ---------- APEX 0.7 flavour: low impact, common – more variety, fewer "perfect" rares
  {
    id: 'glimmering',
    name: 'Glimmering',
    affix: 'prefix',
    family: 'glow',
    tags: ['weapon', 'jewellery', 'head'],
    tiers: [t(1, 1, 5, 5, 450)],
    effect: { type: 'cosmetic' },
    flavor: 'cosmetic',
    text: 'Sheds a faint glow in a {v} ft radius on command (cosmetic, not bright enough to see by)',
    description: 'Purely atmospheric.',
  },
  {
    id: 'engraved',
    name: 'Engraved',
    affix: 'prefix',
    family: 'engraving',
    tags: ['weapon', 'armour', 'shield', 'jewellery'],
    tiers: [t(1, 1, 1, 3, 500)],
    effect: { type: 'cosmetic' },
    flavor: 'cosmetic',
    text: 'Masterwork imperial engraving (quality {v}) – cosmetic only',
    description: 'No mechanical effect.',
  },
  {
    id: 'forager',
    name: 'of the Forager',
    affix: 'suffix',
    family: 'forage',
    tags: ['hands', 'belt', 'cloak'],
    tiers: [t(1, 1, 1, 1, 550)],
    effect: { type: 'situational' },
    flavor: 'situational',
    text: '+{v} to Survival checks made to forage',
    description: 'Situational – the GM adds it when foraging.',
  },
  {
    id: 'climber',
    name: 'of the Climber',
    affix: 'suffix',
    family: 'climb',
    tags: ['hands', 'feet'],
    tiers: [t(1, 1, 1, 1, 550)],
    effect: { type: 'situational' },
    flavor: 'situational',
    text: '+{v} to Athletics checks made to climb',
    description: 'Situational – the GM adds it when climbing.',
  },
  {
    id: 'hearth',
    name: 'of the Hearth',
    affix: 'suffix',
    family: 'env-cold',
    tags: ['cloak', 'armour', 'head'],
    tiers: [t(1, 1, 5, 10, 500)],
    effect: { type: 'situational' },
    flavor: 'situational',
    text: '+{v} Cold Resistance against environmental cold only (weather, icy water) – not against attacks or spells',
    description: 'Situational – not added to the Cold Resistance total.',
  },
  {
    id: 'long-road',
    name: 'of the Long Road',
    affix: 'suffix',
    family: 'travel',
    tags: ['feet', 'cloak'],
    tiers: [t(1, 1, 1, 1, 450)],
    effect: { type: 'situational' },
    flavor: 'situational',
    text: 'Once per day, ignore {v} level of exhaustion from a forced march (GM)',
    description: 'Situational – travel fatigue only.',
  },
];

const BY_ID = new Map(MODIFIERS.map((m) => [m.id, m]));
export const modifier = (id: string): ModDef | undefined => BY_ID.get(id);

/** Modifiers a base item may roll at an item level (each with its eligible tiers). */
export function eligibleMods(tags: ModTag[], itemLevel: number): Array<{ def: ModDef; tiers: ModTier[] }> {
  if (!tags.length) return [];
  const out: Array<{ def: ModDef; tiers: ModTier[] }> = [];
  for (const def of MODIFIERS) {
    if (def.flavor) continue; // APEX 4.0 – words without an effect are no longer rolled
    if (!def.tags.some((tg) => tags.includes(tg))) continue;
    const tiers = def.tiers.filter((tr) => tr.ilvl <= itemLevel);
    if (tiers.length) out.push({ def, tiers });
  }
  return out;
}

/** APEX 3.6 – where a roll stands: T1 is the best tier of a modifier, `min`–`max` the range it was rolled in. */
export function rollInfo(def: ModDef, m: { tier: number; value: number }): { rank: number; of: number; min: number; max: number; /** 0–1 within the range */ luck: number } {
  const own = def.tiers.find((x) => x.tier === m.tier && m.value >= x.min && m.value <= x.max), i = own ? def.tiers.indexOf(own) : Math.max(0, def.tiers.reduce((b, x, n) => (m.value >= x.min ? n : b), 0)), x = def.tiers[i];
  return { rank: def.tiers.length - i, of: def.tiers.length, min: x.min, max: Math.max(x.max, m.value), luck: x.max > x.min ? Math.min(1, (m.value - x.min) / (x.max - x.min)) : 1 };
}
/** Rank of a tier for display (T1 = best). */
export const tierRank = (def: ModDef, tier: number) => def.tiers.length + 1 - tier;

/** APEX 4.0 – purely decorative modifiers of older items are not listed any more. */
export const shownMod = (id: string) => modifier(id)?.effect.type !== 'cosmetic';
export const modText = (def: ModDef, value: number) => def.text.replace('{v}', String(value));
