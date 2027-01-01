/**
 * Equipment & derived combat statistics (APEX 0.5).
 *
 * Ownership: items always live in the character's inventory; equipment slots only REFERENCE item ids, and an item
 * can be referenced by at most one slot – except that the same weapon or shield may stand in both weapon sets.
 * Rules: an item can only be equipped once its equipment properties are defined (kind, armour values, weapon
 * damage …). APEX never invents mechanics for unknown items; the SRD tables below are offered as one-click
 * SUGGESTIONS that the player or GM confirms. A GM can lock an item's properties.
 *
 * Derived stats are a pure function of (character sheet, token equipment) and come with a step-by-step
 * explanation. The sheet's own Armor Class is never used (APEX 3.7: the app reckons, the sheet only informs).
 */
import { uniqueDef } from './items/uniques.js';
import type { CharacterSheet } from './sheet.js';
import type { Item, Token } from './types.js';
import { LEGACY_WORN_CONTAINER, containerOfItem, containersOf } from './inventory.js';
import { modifier, type Element, ELEMENTS, type SaveAbility, POWER_CAPS, type ModPower } from './items/modifiers.js';
import { DEFAULT_ITEM_RULES, type ItemRules } from './items/rules.js';
import { resistanceReduction } from './items/resistance.js';
import { combinePieces, halves, defenceOf, type Defence, type PieceInput, type PieceSlot } from './items/armour.js';
import { baseItem } from './items/bases.js';
import { featsOf, trainedWeapon } from './feats.js';
import { traitsOf } from './traits.js';
import { classLevel } from './abilities.js';

export type EquipSlot = 'head' | 'shoulders' | 'chest' | 'gloves' | 'boots' | 'cloak' | 'amulet' | 'belt' | 'ring1' | 'ring2' | 'main1' | 'off1' | 'main2' | 'off2' | 'art1' | 'art2' | 'art3';
export const EQUIP_SLOTS: EquipSlot[] = ['head', 'shoulders', 'amulet', 'cloak', 'chest', 'belt', 'gloves', 'ring1', 'ring2', 'boots', 'main1', 'off1', 'main2', 'off2', 'art1', 'art2', 'art3'];
export const ARTIFACT_SOCKETS: EquipSlot[] = ['art1', 'art2', 'art3'];
export type ItemKind = 'head' | 'shoulders' | 'armor' | 'gloves' | 'boots' | 'cloak' | 'amulet' | 'belt' | 'ring' | 'weapon' | 'shield' | 'focus' | 'artifact';
export const ITEM_KINDS: ItemKind[] = ['weapon', 'shield', 'armor', 'head', 'shoulders', 'gloves', 'boots', 'cloak', 'amulet', 'belt', 'ring', 'focus', 'artifact'];
export type ArmorType = 'light' | 'medium' | 'heavy';
export type WeaponProperty = 'finesse' | 'light' | 'heavy' | 'two-handed' | 'versatile' | 'reach' | 'thrown' | 'ranged' | 'loading' | 'ammunition';
export const WEAPON_PROPERTIES: WeaponProperty[] = ['finesse', 'light', 'heavy', 'two-handed', 'versatile', 'reach', 'thrown', 'ranged', 'loading', 'ammunition'];
export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

/** Manually defined equipment properties of an item. */
export interface ItemEquip {
  kind: ItemKind;
  /** Body armour: base AC and type (light = full Dex, medium = Dex max +2, heavy = no Dex). */
  armorType?: ArmorType;
  armorBase?: number;
  /** APEX 3.4 armour pieces: exactly one of armour, evasion or energy shield (see items/armour.ts). Copies from
   *  before 3.4 carry armour AND evasion in half-AC units; their base item decides. */
  armour?: number;
  evasion?: number;
  es?: number;
  /** Flat AC bonus while equipped (shield +2, ring of protection +1, magic armour +1 …). */
  acBonus?: number;
  /** Weapons: magic/other attack bonus, damage dice, damage type, properties, proficiency. */
  attackBonus?: number;
  damage?: string;
  /** Alternate damage dice for a versatile weapon gripped with both hands. */
  versatileDamage?: string;
  damageType?: string;
  properties?: WeaponProperty[];
  proficient?: boolean;
  /** Only the GM may change these properties. */
  gmLocked?: boolean;
}

export interface Equipment {
  slots: Partial<Record<EquipSlot, string>>;
  /** Before 4.0: versatile weapons gripped with two hands (now that is what a free hand does by itself). */
  twoHandedGrips?: string[];
  /** APEX 4.0 – versatile weapons deliberately held in one hand although the other one is free. */
  oneHandedGrips?: string[];
  activeSet: 1 | 2;
  /** Armour off: what is worn except the kept slots counts as taken off. Ends when armour is put on and at the Obelisk. */
  resting: boolean;
  restingKeep: EquipSlot[];
  /** Unarmored defence ability added to 10 + Dex (e.g. a class feature) – set manually, never guessed. */
  unarmoredAbility?: Ability | null;
  /** Other manual AC modifier (spells, features …) with a label. */
  acOther?: number;
  acOtherLabel?: string;
}

export const DEFAULT_RESTING_KEEP: EquipSlot[] = ['amulet', 'ring1', 'ring2', 'cloak', 'belt', 'art1', 'art2', 'art3'];
export const emptyEquipment = (): Equipment => ({ slots: {}, activeSet: 1, resting: false, restingKeep: [...DEFAULT_RESTING_KEEP] });
export const equipmentOf = (t: Pick<Token, 'equipment'>): Equipment => t.equipment ?? emptyEquipment();

export const SLOT_LABEL: Record<EquipSlot, string> = {
  head: 'Head',
  shoulders: 'Shoulders',
  chest: 'Armor',
  gloves: 'Gloves and arm guards',
  boots: 'Boots',
  cloak: 'Cloak',
  amulet: 'Amulet',
  belt: 'Belt',
  ring1: 'Ring',
  ring2: 'Ring',
  main1: 'Main hand',
  off1: 'Off hand',
  main2: 'Main hand',
  off2: 'Off hand',
  art1: 'Artifact',
  art2: 'Artifact',
  art3: 'Artifact',
};

const SLOT_KINDS: Record<EquipSlot, ItemKind[]> = {
  head: ['head'],
  shoulders: ['shoulders'],
  chest: ['armor'],
  gloves: ['gloves'],
  boots: ['boots'],
  cloak: ['cloak'],
  amulet: ['amulet'],
  belt: ['belt'],
  ring1: ['ring'],
  ring2: ['ring'],
  main1: ['weapon', 'focus'],
  main2: ['weapon', 'focus'],
  off1: ['weapon', 'shield', 'focus'],
  off2: ['weapon', 'shield', 'focus'],
  art1: ['artifact'],
  art2: ['artifact'],
  art3: ['artifact'],
};
/** APEX 4.1 – artifacts in use: those in the three artifact slots and every magic weapon or mail that is worn. */
export const artifactsWorn = (t: Pick<Token, 'inventory' | 'equipment'>, except?: string): Item[] => { const on = new Set(Object.values(equipmentOf(t).slots)); return t.inventory.filter((i) => on.has(i.id) && i.rarity === 'artifact' && i.id !== except); };
export const slotAccepts = (slot: EquipSlot, e: ItemEquip | undefined) => !!e && SLOT_KINDS[slot].includes(e.kind);
export const isTwoHanded = (e: ItemEquip | undefined) => !!e?.properties?.includes('two-handed');
const offOf = (main: EquipSlot): EquipSlot | null => (main === 'main1' ? 'off1' : main === 'main2' ? 'off2' : null);
const mainOf = (off: EquipSlot): EquipSlot | null => (off === 'off1' ? 'main1' : off === 'off2' ? 'main2' : null);
export const setOfSlot = (s: EquipSlot): 1 | 2 | null => (s === 'main1' || s === 'off1' ? 1 : s === 'main2' || s === 'off2' ? 2 : null);

/** Slots that count right now (active weapon set; resting takes the armour off: everything worn but the kept slots). */
export function activeSlots(eq: Equipment): EquipSlot[] {
  const set = eq.activeSet;
  return EQUIP_SLOTS.filter((s) => {
    const ws = setOfSlot(s);
    if (ws !== null) return ws === set; // weapons and shield stay in the hands, also without armour
    return !eq.resting || eq.restingKeep.includes(s);
  });
}

/** APEX 4.0 – a versatile weapon is held with both hands as long as the other hand is empty; a shield (or anything else there) takes one away. */
export function gripsBoth(eq: Equipment, slot: EquipSlot, item: Pick<Item, 'id' | 'equip'>): boolean {
  const off = offOf(slot), p = item.equip?.properties ?? []; return !!off && !eq.slots[off] && p.includes('versatile') && !p.includes('two-handed') && !!item.equip?.versatileDamage && !eq.oneHandedGrips?.includes(item.id);
}
/** Does it take both hands right now (by nature or by grip)? */
export const inBothHands = (eq: Equipment, slot: EquipSlot, item: Pick<Item, 'id' | 'equip'>) => (slot === 'main1' || slot === 'main2') && item.equip?.kind === 'weapon' && (isTwoHanded(item.equip) || gripsBoth(eq, slot, item));
/** Where an item is equipped (at most one slot). */
export const slotOfItem = (eq: Equipment, itemId: string): EquipSlot | null => EQUIP_SLOTS.find((s) => eq.slots[s] === itemId) ?? null;

// ---------------------------------------------------------------- rules applied by commands (mutating)

export type EquipError = 'noSuchItem' | 'noEquipProps' | 'wrongSlot' | 'twoHandedOff' | 'gmLocked' | 'unidentified' | 'artifactFull';

/** Equips an item into a slot; moves it if it was equipped elsewhere (never duplicates). */
export function equipItem(t: Token, itemId: string, slot: EquipSlot): EquipError | null {
  const item = t.inventory.find((i) => i.id === itemId);
  if (!item) return 'noSuchItem';
  if (!item.equip) return 'noEquipProps';
  if (item.identified === false) return 'unidentified';
  if (!slotAccepts(slot, item.equip)) return 'wrongSlot';
  const eq = structuredClone(equipmentOf(t));
  const main = mainOf(slot);
  if (item.rarity === 'artifact' && artifactsWorn(t, item.id).filter((i) => i.id !== eq.slots[slot]).length >= 3) return 'artifactFull';
  if (main && isTwoHanded(item.equip)) return 'twoHandedOff';
  if (main) {
    const mainItem = t.inventory.find((i) => i.id === eq.slots[main]);
    if (isTwoHanded(mainItem?.equip) && eq.slots[main] !== itemId) return 'twoHandedOff';
  }
  // APEX 3.4: one weapon (or shield) may serve in BOTH weapon sets – within a set it is still held in one hand
  for (const from of EQUIP_SLOTS) if (eq.slots[from] === itemId && !(setOfSlot(from) && setOfSlot(slot) && setOfSlot(from) !== setOfSlot(slot))) delete eq.slots[from];
  eq.slots[slot] = itemId;
  const off = offOf(slot);
  if (off && isTwoHanded(item.equip)) delete eq.slots[off]; // a two-handed weapon needs both hands
  t.equipment = eq;
  return null;
}

export function unequipSlot(t: Token, slot: EquipSlot): void {
  const eq = structuredClone(equipmentOf(t));
  delete eq.slots[slot];
  t.equipment = eq;
}

/** Removes references to items that no longer exist or no longer fit their slot. */
export function reconcileEquipment(t: Token): void {
  if (!t.equipment) return;
  const eq = t.equipment;
  for (const s of EQUIP_SLOTS) {
    const id = eq.slots[s];
    if (!id) continue;
    const item = t.inventory.find((i) => i.id === id);
    if (!item || !slotAccepts(s, item.equip)) delete eq.slots[s];
  }
  for (const off of ['off1', 'off2'] as EquipSlot[]) {
    const main = mainOf(off)!;
    const m = t.inventory.find((i) => i.id === eq.slots[main]);
    if (eq.slots[off] && isTwoHanded(m?.equip)) delete eq.slots[off];
  }
  if (eq.twoHandedGrips) {
    const valid = new Set((['main1', 'main2'] as const).flatMap((slot) => {
      const item = t.inventory.find((i) => i.id === eq.slots[slot]);
      return item?.equip?.kind === 'weapon' && item.equip.properties?.includes('versatile') && !item.equip.properties.includes('two-handed') && item.equip.versatileDamage ? [item.id] : [];
    }));
    eq.twoHandedGrips = eq.twoHandedGrips.filter((id) => valid.has(id));
  }
}

// ---------------------------------------------------------------- SRD suggestions (confirmed by a person)

/** D&D 5e SRD 5.1 (CC BY 4.0) armour – offered as suggestions only. */
export const ARMOR_PRESETS: Record<string, ItemEquip> = {
  'Padded armor': { kind: 'armor', armorType: 'light', armorBase: 11 },
  'Leather armor': { kind: 'armor', armorType: 'light', armorBase: 11 },
  'Studded leather armor': { kind: 'armor', armorType: 'light', armorBase: 12 },
  'Hide armor': { kind: 'armor', armorType: 'medium', armorBase: 12 },
  'Chain shirt': { kind: 'armor', armorType: 'medium', armorBase: 13 },
  'Scale mail': { kind: 'armor', armorType: 'medium', armorBase: 14 },
  Breastplate: { kind: 'armor', armorType: 'medium', armorBase: 14 },
  'Half plate': { kind: 'armor', armorType: 'medium', armorBase: 15 },
  'Ring mail': { kind: 'armor', armorType: 'heavy', armorBase: 14 },
  'Chain mail': { kind: 'armor', armorType: 'heavy', armorBase: 16 },
  'Splint armor': { kind: 'armor', armorType: 'heavy', armorBase: 17 },
  'Plate armor': { kind: 'armor', armorType: 'heavy', armorBase: 18 },
  Shield: { kind: 'shield', acBonus: 2 },
};

/** D&D 5e SRD 5.1 weapons (selection) – suggestions only. */
export const WEAPON_PRESETS: Record<string, ItemEquip> = {
  Club: { kind: 'weapon', damage: '1d4', damageType: 'bludgeoning', properties: ['light'] },
  Dagger: { kind: 'weapon', damage: '1d4', damageType: 'piercing', properties: ['finesse', 'light', 'thrown'] },
  Greatclub: { kind: 'weapon', damage: '1d8', damageType: 'bludgeoning', properties: ['two-handed'] },
  Handaxe: { kind: 'weapon', damage: '1d6', damageType: 'slashing', properties: ['light', 'thrown'] },
  Javelin: { kind: 'weapon', damage: '1d6', damageType: 'piercing', properties: ['thrown'] },
  Mace: { kind: 'weapon', damage: '1d6', damageType: 'bludgeoning', properties: [] },
  Quarterstaff: { kind: 'weapon', damage: '1d6', versatileDamage: '1d8', damageType: 'bludgeoning', properties: ['versatile'] },
  Sickle: { kind: 'weapon', damage: '1d4', damageType: 'slashing', properties: ['light'] },
  Spear: { kind: 'weapon', damage: '1d6', versatileDamage: '1d8', damageType: 'piercing', properties: ['thrown', 'versatile'] },
  Shortbow: { kind: 'weapon', damage: '1d6', damageType: 'piercing', properties: ['ranged', 'two-handed', 'ammunition'] },
  'Light crossbow': { kind: 'weapon', damage: '1d8', damageType: 'piercing', properties: ['ranged', 'two-handed', 'loading', 'ammunition'] },
  Scimitar: { kind: 'weapon', damage: '1d6', damageType: 'slashing', properties: ['finesse', 'light'] },
  Shortsword: { kind: 'weapon', damage: '1d6', damageType: 'piercing', properties: ['finesse', 'light'] },
  Longsword: { kind: 'weapon', damage: '1d8', versatileDamage: '1d10', damageType: 'slashing', properties: ['versatile'] },
  Rapier: { kind: 'weapon', damage: '1d8', damageType: 'piercing', properties: ['finesse'] },
  Warhammer: { kind: 'weapon', damage: '1d8', versatileDamage: '1d10', damageType: 'bludgeoning', properties: ['versatile'] },
  Battleaxe: { kind: 'weapon', damage: '1d8', versatileDamage: '1d10', damageType: 'slashing', properties: ['versatile'] },
  Greatsword: { kind: 'weapon', damage: '2d6', damageType: 'slashing', properties: ['heavy', 'two-handed'] },
  Greataxe: { kind: 'weapon', damage: '1d12', damageType: 'slashing', properties: ['heavy', 'two-handed'] },
  Longbow: { kind: 'weapon', damage: '1d8', damageType: 'piercing', properties: ['ranged', 'heavy', 'two-handed', 'ammunition'] },
};

/** Suggestion for an item by its name (exact or "[Breastplate]"-style), or null – never applied automatically. */
export function suggestEquip(name: string): { preset: string; equip: ItemEquip } | null {
  const n = name.replace(/[[\]]/g, '').trim().toLowerCase();
  for (const table of [ARMOR_PRESETS, WEAPON_PRESETS]) {
    for (const [k, v] of Object.entries(table)) if (n === k.toLowerCase() || n === k.toLowerCase().replace(/ armor$/, '')) return { preset: k, equip: structuredClone(v) };
  }
  return null;
}

// ---------------------------------------------------------------- derived statistics

export interface CalcStep {
  label: string;
  value: number;
  /** '=' base value, '+' added, 'cap' capped */
  op: '=' | '+' | 'cap';
}

export interface DerivedStats {
  ac: { value: number; steps: CalcStep[]; source: 'derived' };
  /** APEX 3.4 – what each way gives and which one counts (null: nothing with a defence is worn). */
  armour: { armour: number; evasion: number; byArmour: number; byEvasion: number; kind: 'armour' | 'evasion'; pieces: Array<{ slot: PieceSlot; name: string | null; defence: Defence | null }> } | null;
  /** APEX 3.4 – Energy Shield: extra hit points that are lost first and return after a fight. */
  energyShield: { value: number; steps: CalcStep[] };
  attacks: Array<{ slot: EquipSlot; itemId: string; name: string; toHit: number | null; damage: string; twoHandedGrip: boolean; steps: CalcStep[]; properties: WeaponProperty[]; extra: string[] }>;
  /** APEX 0.6: character-wide bonuses from modifiers on equipped, identified items of the active set. */
  bonuses: ItemBonuses;
  /** Ability modifiers INCLUDING equipped ability bonuses (score capped at 20). */
  abilityMods: Partial<Record<Ability, number>>;
  /** Sheet score, item bonus and effective score per ability. */
  abilityScores: Partial<Record<Ability, { base: number; bonus: number; value: number }>>;
  proficiency: number | null;
  resting: boolean;
  activeSet: 1 | 2;
}

export interface BonusLine {
  total: number;
  /** after the bounded-accuracy cap */
  value: number;
  cap: number;
  steps: CalcStep[];
}
export interface ItemBonuses {
  resistances: Record<Element, BonusLine & { reduction: number }>;
  ac: BonusLine;
  maxHp: BonusLine;
  /** APEX 3.4 */
  energyShield: BonusLine;
  initiative: BonusLine;
  speed: BonusLine;
  saves: Partial<Record<SaveAbility, BonusLine>>;
  /** APEX 0.7 */
  spellAttack: BonusLine;
  spellDc: BonusLine;
  abilities: Partial<Record<SaveAbility, BonusLine>>;
  thorns: BonusLine;
  /** APEX 3.6 – what the fight applies by itself (weapons: only with that weapon). */
  powers: Partial<Record<ModPower, BonusLine>>;
  skills: Record<string, BonusLine>;
  /** APEX 4.1 – ability scores an artifact lifts to a fixed value */
  floor?: Partial<Record<Ability, number>>;
}

const line = (cap: number): BonusLine => ({ total: 0, value: 0, cap, steps: [] });
const addTo = (l: BonusLine, label: string, v: number) => {
  l.total += v;
  l.steps.push({ label, value: v, op: '+' });
};
const finish = (l: BonusLine) => {
  l.value = Math.min(l.total, l.cap);
  if (l.total > l.cap) l.steps.push({ label: `Capped at ${l.cap}`, value: l.cap, op: 'cap' });
  return l;
};

/** Modifiers of items that are worn in an ACTIVE slot and identified (unidentified items grant nothing yet). */
export function itemBonuses(worn: Array<{ slot: EquipSlot; item: Item }>, rules: ItemRules = DEFAULT_ITEM_RULES): ItemBonuses {
  const b: ItemBonuses = {
    resistances: Object.fromEntries(ELEMENTS.map((e) => [e, { ...line(rules.resistanceCap), reduction: 0 }])) as ItemBonuses['resistances'],
    ac: line(rules.acCap),
    maxHp: line(rules.maxHpCap),
    energyShield: line(Infinity),
    initiative: line(rules.initiativeCap),
    speed: line(rules.speedCap),
    saves: {},
    skills: {},
    powers: {},
    spellAttack: line(rules.spellAttackCap),
    spellDc: line(rules.spellDcCap),
    abilities: {},
    thorns: line(rules.thornsCap),
  };
  for (const { item } of worn) {
    if (item.identified === false) continue;
    // APEX 3.7 – the price of a legend stands in the same sums
    const def0 = item.uniqueId ? uniqueDef(item.uniqueId) : undefined, curse = def0?.curse, wonder = item.rarity === 'artifact';
    if (wonder) {
      // an artifact stands above the caps of rolled modifiers
      for (const [a, v] of Object.entries(def0?.powers?.setAbility ?? {})) b.floor = { ...(b.floor ?? {}), [a]: Math.max(b.floor?.[a as Ability] ?? 0, v!) };
      if (def0?.powers?.spellHit) { b.spellAttack.cap += def0.powers.spellHit; addTo(b.spellAttack, item.name, def0.powers.spellHit); }
      if (curse?.ac) { b.ac.cap += curse.ac; addTo(b.ac, item.name, curse.ac); }
      for (const [a, v] of Object.entries(curse?.saves ?? {})) { const l = (b.saves[a as SaveAbility] ??= line(rules.saveCap)); l.cap += v!; addTo(l, item.name, v!); }
      for (const [k, v] of Object.entries(curse?.skills ?? {})) { const l = (b.skills[k] ??= line(rules.skillCap)); l.cap += v; addTo(l, item.name, v); }
    } else if (curse) {
      if (curse.ac) addTo(b.ac, `${item.name} (price)`, curse.ac); if (curse.speed) addTo(b.speed, `${item.name} (price)`, curse.speed); if (curse.initiative) addTo(b.initiative, `${item.name} (price)`, curse.initiative);
      for (const [a, v] of Object.entries(curse.saves ?? {})) addTo((b.saves[a as SaveAbility] ??= line(rules.saveCap)), `${item.name} (price)`, v!);
      for (const [k, v] of Object.entries(curse.skills ?? {})) addTo((b.skills[k] ??= line(rules.skillCap)), `${item.name} (price)`, v);
    }
    for (const m of item.mods ?? []) {
      const def = modifier(m.modId);
      if (!def) continue;
      const e = def.effect;
      if (e.type === 'power') addTo((b.powers[e.power] ??= line(POWER_CAPS[e.power])), item.name, m.value);
      if (def.local) continue;
      if (e.type === 'resistance') addTo(b.resistances[e.element], item.name, m.value);
      else if (e.type === 'ac') addTo(b.ac, item.name, m.value);
      else if (e.type === 'maxHp') addTo(b.maxHp, item.name, m.value);
      else if (e.type === 'energyShield') addTo(b.energyShield, item.name, m.value);
      else if (e.type === 'initiative') addTo(b.initiative, item.name, m.value);
      else if (e.type === 'speed') addTo(b.speed, item.name, m.value);
      else if (e.type === 'save') addTo((b.saves[e.ability] ??= line(rules.saveCap)), item.name, m.value);
      else if (e.type === 'skill') addTo((b.skills[e.skill] ??= line(rules.skillCap)), item.name, m.value);
      else if (e.type === 'spellAttack') addTo(b.spellAttack, item.name, m.value);
      else if (e.type === 'spellDc') addTo(b.spellDc, item.name, m.value);
      else if (e.type === 'ability') addTo((b.abilities[e.ability] ??= line(rules.abilityCap)), item.name, m.value);
      else if (e.type === 'thorns') addTo(b.thorns, item.name, m.value);
    }
  }
  for (const el of ELEMENTS) {
    const r = b.resistances[el];
    finish(r);
    r.reduction = resistanceReduction(r.value, rules.resistanceCap);
  }
  [b.ac, b.maxHp, b.initiative, b.speed, b.spellAttack, b.spellDc, b.thorns, ...Object.values(b.saves), ...Object.values(b.skills), ...Object.values(b.abilities), ...Object.values(b.powers)].forEach((l) => l && finish(l));
  return b;
}

/** Weapon-local modifiers of one weapon: to-hit (capped), flat damage (capped, all types together), banes. */
export function weaponMods(item: Item, rules: ItemRules = DEFAULT_ITEM_RULES): { toHit: number; toHitTotal: number; flat: Array<{ damage: string; value: number }>; flatCapped: boolean; banes: string[] } {
  const out = { toHit: 0, toHitTotal: 0, flat: [] as Array<{ damage: string; value: number }>, flatCapped: false, banes: [] as string[] };
  if (item.identified === false) return out;
  let flatLeft = rules.flatDamageCap;
  for (const m of item.mods ?? []) {
    const def = modifier(m.modId);
    if (!def?.local) continue;
    const e = def.effect;
    if (e.type === 'toHit') out.toHitTotal += m.value;
    else if (e.type === 'flatDamage') {
      const v = Math.min(m.value, flatLeft);
      if (v < m.value) out.flatCapped = true;
      flatLeft -= v;
      if (v > 0) out.flat.push({ damage: e.damage, value: v });
    } else if (e.type === 'bane') out.banes.push(`+${m.value} vs ${e.creature}`);
    else if (e.type === 'critDamage') out.banes.push(`+${m.value} on a critical hit`);
  }
  out.toHit = Math.min(out.toHitTotal, rules.toHitCap);
  return out;
}

const ABILITY_NAMES: Record<Ability, RegExp> = { str: /^str/i, dex: /^dex/i, con: /^con/i, int: /^int/i, wis: /^wis/i, cha: /^cha/i };
const num = (s: string | undefined): number | null => {
  const m = /([+-]?\d+)/.exec(s ?? '');
  return m ? Number(m[1]) : null;
};

export function abilityMods(sheet: CharacterSheet): Partial<Record<Ability, number>> {
  const out: Partial<Record<Ability, number>> = {};
  for (const a of Object.keys(ABILITY_NAMES) as Ability[]) {
    const attr = sheet.attributes.find((x) => ABILITY_NAMES[a].test(x.name.trim()));
    if (!attr) continue;
    const score = num(attr.value);
    out[a] = score !== null ? Math.floor((score - 10) / 2) : (num(attr.modifier) ?? undefined)!;
    if (out[a] === undefined) delete out[a];
  }
  return out;
}

/** Ability scores from the sheet plus equipped ability bonuses (items never raise a score above 20). */
export function effectiveAbilities(sheet: CharacterSheet, bonuses: ItemBonuses): { mods: Partial<Record<Ability, number>>; scores: Partial<Record<Ability, { base: number; bonus: number; value: number }>> } {
  const mods = abilityMods(sheet);
  const scores: Partial<Record<Ability, { base: number; bonus: number; value: number }>> = {};
  for (const a of Object.keys(ABILITY_NAMES) as Ability[]) {
    const attr = sheet.attributes.find((x) => ABILITY_NAMES[a].test(x.name.trim()));
    const base = attr ? num(attr.value) : null;
    if (base === null) continue;
    const bonus = bonuses.abilities[a]?.value ?? 0;
    const value = Math.max(bonus > 0 ? Math.max(base, Math.min(20, base + bonus)) : base, bonuses.floor?.[a] ?? 0);
    scores[a] = { base, bonus: value - base, value };
    mods[a] = Math.floor((value - 10) / 2);
  }
  return { mods, scores };
}

/** Body armour of metal or leather – arcane cloth (Energy Shield) is none. */
export function isWearingArmor(token: Pick<Token, 'inventory' | 'equipment'>): boolean { const eq = equipmentOf(token), id = activeSlots(eq).includes('chest') ? eq.slots.chest : undefined, e = token.inventory.find((i) => i.id === id)?.equip; return e?.kind === 'armor' && e.es === undefined; }

export function deriveStats(sheet: CharacterSheet, token: Pick<Token, 'inventory' | 'equipment' | 'armorWornAt'>, rules: ItemRules = DEFAULT_ITEM_RULES, nowMs = Date.now()): DerivedStats {
  const eq = equipmentOf(token);
  const pb = num(sheet.combat.find((c) => /^proficiency bonus$/i.test(c.label))?.value);
  const items = new Map(token.inventory.map((i) => [i.id, i]));
  const worn = activeSlots(eq)
    .map((s) => ({ slot: s, item: eq.slots[s] ? items.get(eq.slots[s]!) : undefined }))
    .filter((x): x is { slot: EquipSlot; item: Item } => !!x.item?.equip);
  const pieceOf = (slot: EquipSlot, kind: ItemKind) => worn.find((w) => w.slot === slot && w.item.equip!.kind === kind)?.item;
  const pieces: PieceInput[] = ([['body', pieceOf('chest', 'armor')], ['head', pieceOf('head', 'head')], ['shoulders', pieceOf('shoulders', 'shoulders')], ['hands', pieceOf('gloves', 'gloves')], ['feet', pieceOf('boots', 'boots')]] as Array<[PieceSlot, Item | undefined]>)
    .map(([slot, item]) => ({ slot, name: item?.name, defence: item ? defenceOf(slot, item.equip, baseItem(item.baseId)?.equip) : null }));
  const armor = !!pieces[0].name && pieces[0].defence?.kind !== 'es';
  const mageArmor = sheet.spellEffects.find((effect) => effect.kind === 'mageArmor');
  const mageArmorActive = !!mageArmor && Date.parse(mageArmor.expiresAt) > nowMs;
  const bonuses = itemBonuses(worn, rules);
  const { mods, scores } = effectiveAbilities(sheet, bonuses);
  const anyPiece = pieces.some((p) => p.defence);
  // ---- Armor Class
  let ac: DerivedStats['ac'];
  let armourView: DerivedStats['armour'] = null;
  {
    const steps: CalcStep[] = [];
    const dex = mods.dex ?? 0;
    const r = combinePieces(pieces, dex), named = (k: 'armour' | 'evasion') => pieces.filter((p) => p.defence?.kind === k).map((p) => `${p.name} +${halves(p.defence!.value)}`).join(', ');
    if (anyPiece) armourView = { armour: r.armour, evasion: r.evasion, byArmour: r.byArmour, byEvasion: r.byEvasion, kind: r.kind, pieces: pieces.map((p) => ({ slot: p.slot, name: p.name ?? null, defence: p.defence })) };
    // every way to an Armor Class; the highest one counts (they never add up)
    const ways: Array<{ value: number; steps: CalcStep[] }> = [];
    if (r.armour) ways.push({ value: r.byArmour, steps: [{ label: 'Base 10', value: 10, op: '=' }, { label: `Armour: ${named('armour')}`, value: r.armour, op: '+' }, { label: 'Dexterity does not count with armour', value: 0, op: 'cap' }] });
    ways.push({ value: r.byEvasion, steps: [{ label: eq.resting ? 'Unarmored (resting): 10' : 'Base 10', value: 10, op: '=' }, { label: 'Dexterity modifier', value: dex, op: '+' }, ...(r.evasion ? [{ label: `Evasion: ${named('evasion')}`, value: Math.floor(r.evasion), op: '+' as const }] : [])] });
    if (mageArmorActive) { const half = Math.max(0, Math.floor((mods.int ?? 0) / 2)); ways.push({ value: 13 + dex + half, steps: [{ label: 'Mage Armor (until your long rest): 13', value: 13, op: '=' }, { label: 'Dexterity modifier', value: dex, op: '+' }, ...(half ? [{ label: 'Half your Intelligence modifier', value: half, op: '+' as const }] : [])] }); }
    // APEX 4.4 – scales (lizardfolk, Dragon Hide) and the bare skin of barbarians and monks
    const born = traitsOf(sheet), shielded = worn.some((w) => w.item.equip!.kind === 'shield');
    if (born.naturalArmor) ways.push({ value: born.naturalArmor + dex, steps: [{ label: `Natural armour: ${born.naturalArmor}`, value: born.naturalArmor, op: '=' }, { label: 'Dexterity modifier', value: dex, op: '+' }] });
    if (!armor) for (const [cls, a] of [['barbarian', 'con'], ['monk', 'wis']] as const) if (classLevel(sheet, cls) && !(cls === 'monk' && shielded)) { const n = mods[a] ?? 0; ways.push({ value: 10 + dex + n, steps: [{ label: 'Unarmored Defense: 10', value: 10, op: '=' }, { label: 'Dexterity modifier', value: dex, op: '+' }, { label: `${a === 'con' ? 'Constitution' : 'Wisdom'} modifier (${cls})`, value: n, op: '+' }] }); }
    const extra = eq.unarmoredAbility ? mods[eq.unarmoredAbility] : undefined;
    if (!armor && extra !== undefined) ways.push({ value: 10 + dex + extra, steps: [{ label: 'Unarmored: 10', value: 10, op: '=' }, { label: 'Dexterity modifier', value: dex, op: '+' }, { label: `Unarmored defence (${eq.unarmoredAbility!.toUpperCase()} modifier, set manually)`, value: extra, op: '+' }] });
    const way = ways.reduce((a, b) => (b.value > a.value ? b : a));
    let value = way.value;
    steps.push(...way.steps);
    const wasted = r.armour && r.evasion ? (r.kind === 'armour' ? `evasion would give ${r.byEvasion}` : `armour would give ${r.byArmour}`) : '';
    if (wasted) steps.push({ label: `Mixed pieces compete – the higher way counts (${wasted})`, value: 0, op: 'cap' });
    for (const w of worn) {
      const b = w.item.equip!.acBonus;
      if (!b) continue;
      if (w.item.equip!.kind === 'shield' && w.slot !== 'off1' && w.slot !== 'off2') continue;
      value += b;
      steps.push({ label: `${w.item.name}${w.item.equip!.kind === 'shield' ? ' (shield)' : ''}`, value: b, op: '+' });
    }
    if (way.steps.some((x) => /^(Armour|Evasion):/.test(x.label)) && armor && featsOf(sheet).defense) { value += 1; steps.push({ label: 'Fighting style: Defense', value: 1, op: '+' }); }
    if (!armor && !worn.some((w) => w.item.equip!.kind === 'shield')) for (const w of worn) { const n = w.item.identified === false ? 0 : uniqueDef(w.item.uniqueId)?.powers?.bareAc ?? 0; if (n) { value += n; steps.push({ label: w.item.name, value: n, op: '+' }); } }
    if (born.dualWielder && worn.filter((w) => w.item.equip!.kind === 'weapon').length > 1) { value += 1; steps.push({ label: 'Dual Wielder', value: 1, op: '+' }); }
    if (eq.acOther) {
      value += eq.acOther;
      steps.push({ label: eq.acOtherLabel || 'Other modifiers', value: eq.acOther, op: '+' });
    }
    if (bonuses.ac.value) {
      value += bonuses.ac.value;
      steps.push({ label: `Item modifiers${bonuses.ac.total > bonuses.ac.value ? ` (capped at +${bonuses.ac.cap})` : ''}`, value: bonuses.ac.value, op: '+' });
    }
    ac = { value, steps, source: 'derived' };
  }
  // ---- Energy Shield
  const esSteps: CalcStep[] = pieces.filter((p) => p.defence?.kind === 'es').map((p) => ({ label: p.name!, value: p.defence!.value, op: '+' }));
  for (const st of bonuses.energyShield.steps) esSteps.push(st);
  const energyShield = { value: esSteps.reduce((n, x) => n + (x.op === 'cap' ? 0 : x.value), 0), steps: esSteps };

  // ---- attacks of the active weapon set
  const attacks: DerivedStats['attacks'] = [], feats = featsOf(sheet);
  for (const w of worn) {
    if (w.slot !== 'main1' && w.slot !== 'main2' && w.slot !== 'off1' && w.slot !== 'off2') continue;
    if (w.item.equip!.kind !== 'weapon') continue;
    const trained = trainedWeapon({ ...w.item.equip!, ...(w.item.uniqueId ? uniqueDef(w.item.uniqueId)?.equip : undefined) }, w.item.name, w.item.baseId, feats), e = trained.equip;
    const props = e.properties ?? [];
    const str = mods.str;
    const dexM = mods.dex;
    let ability: 'str' | 'dex' = props.includes('ranged') ? 'dex' : 'str';
    if (props.includes('finesse') && dexM !== undefined && (str === undefined || dexM > str)) ability = 'dex';
    const m = mods[ability];
    const steps: CalcStep[] = [];
    let toHit: number | null = null;
    if (m !== undefined) {
      toHit = m;
      steps.push({ label: `${ability.toUpperCase()} modifier${props.includes('finesse') ? ' (finesse: higher of STR/DEX)' : ''}`, value: m, op: '=' });
      if (e.proficient !== false && pb !== null) {
        toHit += pb;
        steps.push({ label: 'Proficiency bonus', value: pb, op: '+' });
      }
      if (e.attackBonus) {
        toHit += e.attackBonus;
        steps.push({ label: 'Item bonus', value: e.attackBonus, op: '+' });
      }
    }
    if (toHit !== null && trained.toHit) { toHit += trained.toHit; steps.push({ label: trained.why, value: trained.toHit, op: '+' }); }
    const wm = weaponMods(w.item, rules);
    if (toHit !== null && wm.toHit) {
      toHit += wm.toHit;
      steps.push({ label: `Weapon modifiers${wm.toHitTotal > wm.toHit ? ` (capped at +${rules.toHitCap})` : ''}`, value: wm.toHit, op: '+' });
    }
    // APEX 4.7 – worn things that steady the hand
    const aim = bonuses.powers[props.includes('ranged') ? 'hitRanged' : 'hitMelee']?.value ?? 0; if (toHit !== null && aim) { toHit += aim; steps.push({ label: props.includes('ranged') ? 'Worn items (ranged)' : 'Worn items (melee)', value: aim, op: '+' }); }
    const isOff = w.slot === 'off1' || w.slot === 'off2';
    const other = worn.find((x) => x !== w && x.item.equip!.kind === 'weapon'), duel = feats.dueling && !other && !props.includes('ranged') && !props.includes('two-handed') && !gripsBoth(eq, w.slot, w.item) ? 2 : 0;
    const dmgMod = (m !== undefined && !(isOff && m > 0 && !feats.twoWeapon) ? m : 0) + (e.attackBonus ?? 0) + duel;
    const twoHandedGrip = gripsBoth(eq, w.slot, w.item);
    const damageDice = twoHandedGrip ? e.versatileDamage : e.damage;
    const dmg = damageDice ? `${damageDice}${dmgMod ? (dmgMod > 0 ? `+${dmgMod}` : `${dmgMod}`) : ''}${e.damageType ? ` ${e.damageType}` : ''}` : '—';
    const flat = wm.flat.map((f) => ` + ${f.value} ${f.damage}`).join('');
    const extra = [...wm.banes, ...(wm.flatCapped ? [`Flat damage capped at ${rules.flatDamageCap}`] : [])];
    attacks.push({ slot: w.slot, itemId: w.item.id, name: w.item.name, toHit, damage: dmg + flat + (isOff ? ' (off hand)' : ''), twoHandedGrip, steps, properties: props, extra });
  }
  return { ac, armour: armourView, energyShield, attacks, bonuses, abilityMods: mods, abilityScores: scores, proficiency: pb, resting: eq.resting, activeSet: eq.activeSet };
}

export interface EquipmentPreview {
  slot: EquipSlot;
  currentItem: Item | null;
  candidateItem: Item;
  current: DerivedStats;
  candidate: DerivedStats;
}

/** Compute an equip comparison locally through the same slot and derived-stat rules as the live character sheet. */
export function previewEquipStats(
  sheet: CharacterSheet,
  token: Pick<Token, 'inventory' | 'equipment' | 'armorWornAt'>,
  itemId: string,
  rules: ItemRules = DEFAULT_ITEM_RULES,
  nowMs = Date.now(),
): EquipmentPreview | { reason: string } {
  const item = token.inventory.find((candidate) => candidate.id === itemId);
  if (!item) return { reason: 'This item is no longer in the inventory.' };
  if (!item.equip) return { reason: 'This item has no equipment properties.' };
  if (item.identified === false) return { reason: 'Identify this item to compare its hidden modifiers.' };
  const equipment = equipmentOf(token);
  if (slotOfItem(equipment, itemId)) return { reason: 'This item is already equipped.' };
  const activeSet = equipment.activeSet;
  const handSlots: EquipSlot[] = activeSet === 1 ? ['main1', 'off1'] : ['main2', 'off2'];
  const preferredSlots: EquipSlot[] = item.equip.kind === 'weapon' || item.equip.kind === 'focus'
    ? handSlots
    : item.equip.kind === 'shield' ? [handSlots[1]]
      : item.equip.kind === 'armor' ? ['chest']
        : item.equip.kind === 'artifact' ? ARTIFACT_SOCKETS : item.equip.kind === 'ring' ? ['ring1', 'ring2']
          : [item.equip.kind];
  const occupiedSlot = preferredSlots.find((candidateSlot) => activeSlots(equipment).includes(candidateSlot) && equipment.slots[candidateSlot] && token.inventory.find((candidate) => candidate.id === equipment.slots[candidateSlot])?.equip?.kind === item.equip?.kind);
  const slot = occupiedSlot ?? suggestSlot(equipment, item);
  if (!slot) return { reason: 'There is no compatible active equipment slot for this item.' };

  const current = deriveStats(sheet, token, rules, nowMs);
  const trial = {
    inventory: structuredClone(token.inventory),
    equipment: structuredClone(equipment),
    armorWornAt: token.armorWornAt,
  } as Token;
  const error = equipItem(trial, itemId, slot);
  if (error) return { reason: error === 'twoHandedOff' ? 'This weapon does not fit the active hand slot.' : 'This item cannot be equipped in a matching active slot.' };
  const currentItemId = equipment.slots[slot];
  return {
    slot,
    currentItem: currentItemId ? token.inventory.find((candidate) => candidate.id === currentItemId) ?? null : null,
    candidateItem: item,
    current,
    candidate: deriveStats(sheet, trial, rules, nowMs),
  };
}

export const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/** One-click equip from the inventory: a fitting slot of the ACTIVE weapon set, free slots first. */
export function suggestSlot(eq: Equipment, item: Pick<Item, 'id' | 'equip'>): EquipSlot | null {
  if (!item.equip) return null;
  const cands = EQUIP_SLOTS.filter((s) => {
    if (!slotAccepts(s, item.equip)) return false;
    const set = setOfSlot(s);
    if (set !== null && set !== eq.activeSet) return false;
    return !(mainOf(s) && isTwoHanded(item.equip));
  });
  return cands.find((s) => !eq.slots[s]) ?? cands[0] ?? null;
}


// ---------------------------------------------------------------- APEX 1.0: worn = the paper doll, nothing else

/** @deprecated pre-1.0 container id; kept so old saves can be read. */
export const EQUIPPED_CONTAINER = LEGACY_WORN_CONTAINER;

/**
 * Equipment slots are the single source of truth for "worn". There is no worn container any more: an equipped item
 * keeps its home container (where it returns when taken off). This removes the legacy "Equipped / Worn" container
 * from old saves and puts its items back where they came from. Mutates `t` – call it on a copy inside commands.
 */
export function syncEquipmentLocations(t: Token): void {
  const legacy = t.containers?.some((c) => c.id === LEGACY_WORN_CONTAINER) || t.inventory.some((i) => i.container === LEGACY_WORN_CONTAINER || i.prevContainer);
  if (!legacy) return;
  const containers = containersOf(t);
  for (const i of t.inventory) {
    i.container = containerOfItem(i, containers);
    delete i.prevContainer;
  }
  t.containers = containers;
}

/** Items on the paper doll, in slot order (active and inactive weapon set). */
export function wornItems(t: Pick<Token, 'inventory' | 'equipment'>): Array<{ slot: EquipSlot; item: Item; active: boolean }> {
  const eq = equipmentOf(t);
  const active = new Set(activeSlots(eq));
  const byId = new Map(t.inventory.map((i) => [i.id, i]));
  return EQUIP_SLOTS.flatMap((slot) => {
    const item = eq.slots[slot] ? byId.get(eq.slots[slot]!) : undefined;
    return item ? [{ slot, item, active: active.has(slot) }] : [];
  });
}
