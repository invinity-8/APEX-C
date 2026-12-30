/**
 * APEX 1.0 – one source for the character's numbers at the table.
 *
 * The app reckons (ownNumbers.ts), equipment (worn items in active slots) comes on top and makes the numbers
 * players actually use: Armor Class, walking speed (with item bonuses), initiative, maximum hit points,
 * ability scores, resistances and the attacks of the equipped weapons. The character sheet overview, party
 * widgets, scene combat (enemy attacks against the character, player attacks with equipped weapons), scene and
 * Arena movement all read these values, so changing armour in the inventory changes AC everywhere.
 */
import { bareWeapon } from './weaponsAway.js';
import type { CharacterSheet, SheetAttack } from './sheet.js';
import type { Token } from './types.js';
import { deriveStats, type CalcStep, type DerivedStats } from './equipment.js';
import { DEFAULT_ITEM_RULES, type ItemRules } from './items/rules.js';
import { pace } from './items/pace.js';
import { walkingSpeed } from './resources.js';
import { ELEMENTS, type Element } from './items/modifiers.js';
import { initiativeBonus } from './sceneTurns.js';
import { findBeast } from './beastCatalog.js';
import { rangedRange, thrownRange } from './groundItems.js';
import { featsOf, trainedWeapon } from './feats.js';

export type StatsToken = Pick<Token, 'inventory' | 'equipment' | 'armorWornAt' | 'weaponsAway'> & { currency?: Token['currency']; speedFt?: number };

export interface EffectiveStats {
  ac: { value: number; steps: CalcStep[]; source: DerivedStats['ac']['source'] };
  speed: { value: number; base: number; steps: CalcStep[] };
  initiative: { value: number; base: number; bonus: number };
  maxHp: { base: number | null; bonus: number; value: number | null };
  resistances: Array<{ element: Element; points: number; reduction: number; capped: boolean }>;
  abilities: DerivedStats['abilityScores'];
  derived: DerivedStats;
}

export function effectiveStats(sheet: CharacterSheet, token: StatsToken, rules: ItemRules = DEFAULT_ITEM_RULES, nowMs = Date.now()): EffectiveStats {
  const derived = deriveStats(sheet, token, rules, nowMs);
  const b = derived.bonuses;
  const sheetSpeed = walkingSpeed(sheet);
  const speed = pace(token.speedFt ?? sheetSpeed ?? 30, b.speed.value);
  const sheetInit = initiativeBonus(sheet);
  // Dexterity raised by an item also raises initiative (5e: initiative = Dex check) when the sheet value is Dex-based
  const dexGain = (derived.abilityScores.dex?.bonus ?? 0) ? Math.floor((derived.abilityScores.dex!.value - 10) / 2) - Math.floor((derived.abilityScores.dex!.base - 10) / 2) : 0;
  const initBonus = b.initiative.value + dexGain;
  const hpMax = sheet.hitPoints?.max ?? null;
  const beast = sheet.wildShape ? findBeast(undefined, sheet.wildShape.formId) : undefined;
  if (sheet.wildShape && beast) {
    // Wild Shape: the beast's AC, speed and hit points count at the table
    return {
      ac: { value: beast.ac, steps: [{ label: `Wild Shape: ${beast.name}`, value: beast.ac, op: '=' }], source: 'derived' },
      speed: { value: beast.speed.walk, base: beast.speed.walk, steps: [{ label: `Wild Shape: ${beast.name}`, value: beast.speed.walk, op: '=' }] },
      initiative: { value: sheetInit, base: sheetInit, bonus: 0 },
      maxHp: { base: sheet.wildShape.maxHp, bonus: 0, value: sheet.wildShape.maxHp },
      resistances: ELEMENTS.map((element) => ({ element, points: 0, reduction: 0, capped: false })),
      abilities: derived.abilityScores,
      derived,
    };
  }
  return {
    ac: { value: derived.ac.value, steps: derived.ac.steps, source: derived.ac.source },
    speed: { value: speed.speedFt, base: token.speedFt ?? sheetSpeed ?? 30, steps: speed.steps },
    initiative: { value: sheetInit + initBonus, base: sheetInit, bonus: initBonus },
    maxHp: { base: hpMax, bonus: b.maxHp.value, value: hpMax === null ? null : hpMax + b.maxHp.value },
    resistances: ELEMENTS.map((element) => ({ element, points: b.resistances[element].value, reduction: b.resistances[element].reduction, capped: b.resistances[element].total > b.resistances[element].value })),
    abilities: derived.abilityScores,
    derived,
  };
}

/** Armor Class a creature attacks against. */
export const targetAc = (sheet: CharacterSheet, token: StatsToken, rules?: ItemRules) => effectiveStats(sheet, token, rules).ac.value;

/**
 * Attacks offered in scene combat: the equipped weapons of the active set (derived to-hit and damage, including
 * weapon modifiers) first, then the attacks written on the sheet. Indices are stable for a given sheet + equipment.
 */
export function combatAttacks(sheet: CharacterSheet, token: StatsToken, rules: ItemRules = DEFAULT_ITEM_RULES, withOtherSet = true): Array<SheetAttack & AttackExtra & { source: 'equipment' | 'sheet' | 'beast'; otherSet?: boolean }> {
  // Wild Shape: the beast's attacks replace yours (equipment merges into the form)
  const beast = sheet.wildShape ? findBeast(undefined, sheet.wildShape.formId) : undefined;
  if (sheet.wildShape) return (beast?.attacks ?? []).map((a, i) => ({ id: `beast-${i}`, name: `${a.name} (${sheet.wildShape!.formName})`, bonus: a.toHit >= 0 ? `+${a.toHit}` : `${a.toHit}`, damage: a.damage, range: /(\d+\/\d+)\s*ft|reach\s*\d+/i.exec(a.notes ?? '')?.[0] ?? '5 ft', notes: a.notes ?? '', source: 'beast' as const }));
  const base = gearAttacks(sheet, token, rules);
  // the inactive weapon set comes last (indices of the active list stay stable); using it switches weapons
  const eq = token.equipment;
  const other = withOtherSet && eq ? gearAttacks(sheet, { ...token, equipment: { ...eq, activeSet: eq.activeSet === 1 ? 2 : 1 } }, rules).map((a) => ({ ...a, id: `${a.id}-other`, name: a.name.replace(' (equipped)', ` (set ${eq.activeSet === 1 ? 'II' : 'I'})`), otherSet: true })) : [];
  // APEX 3.0: the other ways to use the weapon in hand – with both hands, or thrown (last, so older indices stay valid)
  // APEX 3.7: a weapon that lies in the bag is used by equipping it – the line an import wrote for it would count twice
  const owned = token.inventory.filter((i) => i.equip?.kind === 'weapon').map((i) => bare(i.name));
  // APEX 4.0: a weapon that was thrown, dropped or given away is gone – its line on the sheet strikes with nothing
  const lost = token.weaponsAway ?? [], own = sheet.attacks.filter((a) => !noWeapon(a) && !owned.includes(bare(a.name)) && !lost.includes(bare(a.name)));
  const all = [...base, ...own.map((a) => ({ ...a, source: 'sheet' as const })), ...other, ...weaponUses(sheet, token, rules)];
  return all.length ? all : [fist(sheet)];
}

const bare = bareWeapon;
/** APEX 4.6 – an import wrote jewellery and clothes down as attacks (“Amulet, −1”): a line without any dice that is no weapon strikes nobody. */
const noWeapon = (a: SheetAttack) => !/\d\s*d\s*\d/i.test(a.damage ?? '') && /amulet|necklace|ring\b|cloak|cape|robe|boots|gloves|belt|hat\b|helm|circlet|clothes|bracers|brooch|pendant|medallion|charm/i.test(a.name);
/** Bare hands: 1 + Strength, always at hand. */
function fist(sheet: CharacterSheet): SheetAttack & { source: 'sheet' } {
  const score = Number(/\d+/.exec(sheet.attributes.find((a) => /^str/i.test(a.name.trim()))?.value ?? '')?.[0]) || 10, m = Math.floor((score - 10) / 2), pb = Number(/\d+/.exec(sheet.combat.find((c) => /^proficiency/i.test(c.label))?.value ?? '')?.[0]) || 2;
  return { id: 'unarmed', name: 'Unarmed strike', bonus: m + pb >= 0 ? `+${m + pb}` : `${m + pb}`, damage: `1d1${m > 0 ? `+${m}` : m < 0 ? `${m}` : ''} bludgeoning`, range: '5 ft', notes: '', source: 'sheet' };
}

/** How an attack uses the weapon: `itemId` is set for weapons in hand; `thrown` leaves it on the map. */
export interface AttackExtra { itemId?: string; thrown?: boolean; twoHanded?: boolean }

/** “Spear (two-handed)” when the other hand is free, “Spear (throw)” for thrown weapons. */
function weaponUses(sheet: CharacterSheet, token: StatsToken, rules: ItemRules): Array<SheetAttack & AttackExtra & { source: 'equipment' }> {
  const slots = token.equipment?.slots ?? {};
  return deriveStats(sheet, token, rules).attacks.flatMap((a) => {
    const item = token.inventory.find((i) => i.id === a.itemId), e = item?.equip && trainedWeapon(item.equip, item.name, item.baseId, featsOf(sheet)).equip;
    const base = gearAttack(a, item);
    if (!e || !base || !e.damage) return [];
    const withDice = (dice: string) => base.damage.replace(/^\d{1,2}d\d{1,3}/, dice);
    const out: Array<SheetAttack & AttackExtra & { source: 'equipment' }> = [];
    const off = a.slot === 'main1' ? slots.off1 : a.slot === 'main2' ? slots.off2 : 'none';
    if (a.properties.includes('versatile') && e.versatileDamage && !a.twoHandedGrip && !off) out.push({ ...base, id: `eq-${a.slot}-two`, name: `${a.name} (two-handed)`, damage: withDice(e.versatileDamage), twoHanded: true });
    if (a.properties.includes('thrown') && !a.properties.includes('ranged')) out.push({ ...base, id: `eq-${a.slot}-throw`, name: `${a.name} (throw)`, damage: withDice(a.twoHandedGrip && e.versatileDamage ? e.versatileDamage : e.damage), range: thrownRange(a.name), thrown: true, ...(a.twoHandedGrip ? { twoHanded: true } : {}) });
    return out;
  });
}

type GearAttack = DerivedStats['attacks'][number];
function gearAttack(a: GearAttack, item: StatsToken['inventory'][number] | undefined): (SheetAttack & AttackExtra & { source: 'equipment' }) | null {
  if (a.toHit === null) return null;
  const props = a.properties;
  const dart = props.includes('ranged') && props.includes('thrown');
  const range = dart ? thrownRange(a.name) : props.includes('ranged') ? rangedRange(a.name) : props.includes('reach') ? 'Reach 10 ft' : '5 ft';
  // flat bonus damage of weapon modifiers is folded into the damage modifier so the scene dice can roll it
  const flat = [...a.damage.matchAll(/\+ (\d+) (physical|fire|cold|lightning)/g)].reduce((s, m) => s + Number(m[1]), 0);
  const dice = /(\d{1,2}d\d{1,3})([+-]\d+)?/.exec(a.damage);
  const mod = (dice?.[2] ? Number(dice[2]) : 0) + flat;
  const damage = dice ? `${dice[1]}${mod ? (mod > 0 ? `+${mod}` : `${mod}`) : ''}${item?.equip?.damageType ? ` ${item.equip.damageType}` : ''}` : a.damage;
  return { id: `eq-${a.slot}`, name: `${a.name} (equipped)`, bonus: a.toHit >= 0 ? `+${a.toHit}` : `${a.toHit}`, damage, range, notes: a.extra.join('; '), source: 'equipment', itemId: a.itemId, ...(dart ? { thrown: true } : {}), ...(a.twoHandedGrip ? { twoHanded: true } : {}) };
}

function gearAttacks(sheet: CharacterSheet, token: StatsToken, rules: ItemRules): Array<SheetAttack & AttackExtra & { source: 'equipment' }> {
  return deriveStats(sheet, token, rules).attacks.flatMap((a) => gearAttack(a, token.inventory.find((i) => i.id === a.itemId)) ?? []);
}
