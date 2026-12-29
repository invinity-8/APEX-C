/**
 * APEX 1.0 itemization: armour pieces (armour / evasion → AC), attributes from items, encumbrance in percent,
 * one set of effective numbers for sheet + scene combat, upgrade comparison, base drop levels.
 */
import { describe, expect, it } from 'vitest';
import { deriveStats } from '../src/game/equipment';
import { combatAttacks, effectiveStats, targetAc } from '../src/game/effectiveStats';
import { compareItem, averageDamage } from '../src/game/itemCompare';
import { BASE_ITEMS, baseItem } from '../src/game/items/bases';
import { seededRng } from '../src/game/items/generate';
import { createItem } from '../src/game/items/instance';
import { basesOf } from '../src/game/items/lootDraft';
import { DEFAULT_ITEM_RULES } from '../src/game/items/rules';
import { encumberedSpeed } from '../src/game/items/weight';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import type { ArmorType, EquipSlot } from '../src/game/equipment';
import type { Item, RolledMod } from '../src/game/types';

const sheet = (dex: number, str = 14): CharacterSheet => ({
  ...emptySheet(),
  attributes: [
    { id: 's', name: 'Strength', value: String(str), modifier: '' },
    { id: 'd', name: 'Dexterity', value: String(10 + dex * 2), modifier: '' },
    { id: 'c', name: 'Constitution', value: '12', modifier: '' },
  ],
  combat: [
    { id: 'ac', label: 'Armor Class', value: '11' },
    { id: 'pb', label: 'Proficiency bonus', value: '+2' },
    { id: 'sp', label: 'Speed (walking)', value: '30 ft.' },
    { id: 'in', label: 'Initiative', value: `+${dex}` },
  ],
});
const make = (baseId: string, id: string, mods: RolledMod[] = [], rarity: 'normal' | 'magic' | 'rare' = 'normal'): Item => ({ ...createItem(baseItem(baseId)!, { id, rarity, itemLevel: 25, rng: seededRng(1), mods }), container: 'backpack' });
const wearing = (items: Array<[EquipSlot, Item]>, extra: Item[] = []) => ({ inventory: [...items.map(([, i]) => i), ...extra], equipment: { slots: Object.fromEntries(items.map(([s, i]) => [s, i.id])), activeSet: 1 as const, resting: false, restingKeep: [] } });
const SET: Record<ArmorType, string[]> = {
  light: ['apex-quilted-jerkin', 'apex-leather-cap', 'apex-leather-gloves', 'apex-soft-boots'],
  medium: ['apex-ringed-hauberk', 'apex-iron-helm', 'apex-studded-gloves', 'apex-marching-caligae'],
  heavy: ['apex-iron-cuirass', 'apex-crested-galea', 'apex-iron-gauntlets', 'apex-iron-sabatons'],
};
const SLOTS: EquipSlot[] = ['chest', 'head', 'gloves', 'boots'];
const fullSet = (w: ArmorType) => wearing(SET[w].map((id, n) => [SLOTS[n], make(id, `${w}-${n}`)] as [EquipSlot, Item]));

describe('APEX 3.4 – every piece has one defence; armour and evasion compete', () => {
  const ARCANE = ['apex-acolyte-robe', 'apex-acolyte-cowl', 'apex-acolyte-wraps', 'apex-acolyte-slippers'];
  const TOP = { heavy: ['apex-praetorian-plate', 'apex-praetorian-helm', 'apex-praetorian-gauntlets', 'apex-praetorian-sabatons'], light: ['apex-shadowweave-coat', 'apex-silk-circlet', 'apex-silk-wraps', 'apex-shadowstep-boots'] };
  const outfit = (ids: string[]) => wearing(ids.map((id, n) => [SLOTS[n], make(id, `x${n}`)] as [EquipSlot, Item]));
  it('full sets: helmet, gloves and boots add their part; both ways end close to each other', () => {
    expect(deriveStats(sheet(0), { inventory: [] }).ac.value).toBe(10); // nothing worn
    expect(deriveStats(sheet(0), fullSet('heavy')).ac.value).toBe(16); expect(deriveStats(sheet(5), fullSet('heavy')).ac.value).toBe(16); // no Dexterity on top
    expect(deriveStats(sheet(3), fullSet('light')).ac.value).toBe(15);
    expect(deriveStats(sheet(1), outfit(TOP.heavy)).ac.value).toBe(18); expect(deriveStats(sheet(5), outfit(TOP.light)).ac.value).toBe(18);
  });
  it('a mix does not add up: the higher way counts and the rest is wasted', () => {
    const d = deriveStats(sheet(4), wearing([['chest', make('apex-iron-cuirass', 'b')], ['head', make('apex-leather-cap', 'h')]]));
    expect(d.armour).toMatchObject({ armour: 3, evasion: 0.5, byArmour: 13, byEvasion: 14, kind: 'evasion' }); expect(d.ac.value).toBe(14);
    // Javi: Dexterity +4 in studded leather is 10 + 4 + 2 – what the tooltip says is what counts
    expect(deriveStats(sheet(4), wearing([['chest', { id: 's', name: 'Studded Leather', kind: 'misc', description: '', quantity: 1, equip: { kind: 'armor', armorType: 'light', armorBase: 12 } } as Item]])).ac.value).toBe(16);
    expect(d.ac.steps.some((s) => /compete/.test(s.label))).toBe(true);
  });
  it('half plate is only the chest: the other slots raise it', () => {
    const only = deriveStats(sheet(2), wearing([['chest', make('srd-half-plate', 'p')]])), more = deriveStats(sheet(2), wearing([['chest', make('srd-half-plate', 'p')], ['head', make('apex-crested-galea', 'h')], ['gloves', make('apex-iron-gauntlets', 'g')], ['boots', make('apex-iron-sabatons', 'f')]]));
    expect(only.ac.value).toBe(14); expect(more.ac.value).toBe(17);
  });
  it('arcane cloth: no Armor Class, but an Energy Shield', () => {
    const d = deriveStats(sheet(2), outfit(ARCANE)); expect(d.energyShield.value).toBe(8); expect(d.ac.value).toBe(12); expect(deriveStats(sheet(2), fullSet('heavy')).energyShield.value).toBe(0);
    const ring = make('apex-silver-ring', 'r', [{ modId: 'energy-shield', tier: 1, value: 3 }], 'magic'); expect(deriveStats(sheet(2), wearing([['ring1', ring]])).energyShield.value).toBe(3);
  });
  it('every armour base has exactly one defence, better with its tier; old copies follow their base', () => {
    for (const b of BASE_ITEMS.filter((x) => ['armor', 'head', 'gloves', 'boots'].includes(x.category))) expect(['armour', 'evasion', 'es'].filter((k) => (b.equip as unknown as Record<string, number>)[k]), b.id).toHaveLength(1);
    const t1 = baseItem('apex-iron-cuirass')!, t3 = baseItem('apex-praetorian-plate')!; expect(t3.equip!.armour!).toBeGreaterThan(t1.equip!.armour!); expect(t3.dropLevel).toBe(16);
    expect(basesOf('armor', 5).some((b) => b.id === 'apex-praetorian-plate')).toBe(false); expect(basesOf('armor', 16).some((b) => b.id === 'apex-praetorian-plate')).toBe(true); expect(basesOf('armor', 1).some((b) => b.category === 'head')).toBe(true);
    const old = { ...make('apex-iron-cuirass', 'o'), equip: { kind: 'armor' as const, armorType: 'heavy' as const, armour: 8, evasion: 0 } }; expect(deriveStats(sheet(0), wearing([['chest', old]])).ac.value).toBe(13);
  });
});

describe('attributes, speed and the numbers used at the table', () => {
  it('a Dexterity item raises the modifier used for AC (never above 20)', () => {
    const ring = make('apex-silver-ring', 'r', [{ modId: 'attr-dex', tier: 2, value: 2 }], 'magic');
    const gear = wearing([['chest', make('apex-quilted-jerkin', 'b')], ['ring1', ring]]);
    const d = deriveStats(sheet(2), gear); // Dex 14 → 16
    expect(d.abilityScores.dex).toEqual({ base: 14, bonus: 2, value: 16 });
    expect(d.abilityMods.dex).toBe(3);
    const capped = deriveStats(sheet(5), gear); // Dex 20 stays 20
    expect(capped.abilityScores.dex).toEqual({ base: 20, bonus: 0, value: 20 });
  });

  it('encumbrance slows by percent (APEX default), speed items count', () => {
    expect(DEFAULT_ITEM_RULES.encumbranceVariant).toBe(2);
    expect(encumberedSpeed(30, 0, 'ok', 2).speedFt).toBe(30);
    expect(encumberedSpeed(30, 0, 'encumbered', 2).speedFt).toBe(20); // 22.5 → 20 (5-ft steps)
    expect(encumberedSpeed(30, 10, 'encumbered', 2).speedFt).toBe(30);
    expect(encumberedSpeed(30, 0, 'heavily', 2).speedFt).toBe(15);
    expect(encumberedSpeed(30, 0, 'over', 2).speedFt).toBe(0);
    expect(encumberedSpeed(30, 0, 'encumbered', 1).speedFt).toBe(20); // SRD variant −10 ft
    expect(encumberedSpeed(30, 0, 'encumbered', 0).speedFt).toBe(30);
  });

  it('effective stats: AC, speed, resistances and initiative follow the equipment', () => {
    const boots = make('apex-soft-boots', 'f', [{ modId: 'speed', tier: 1, value: 5 }, { modId: 'res-fire', tier: 3, value: 24 }], 'magic');
    const gloves = make('apex-leather-gloves', 'g', [{ modId: 'initiative', tier: 1, value: 1 }], 'magic');
    const token = { ...fullSet('heavy'), currency: {} };
    token.inventory = token.inventory.filter((i) => !i.id.endsWith('-3') && !i.id.endsWith('-2'));
    token.inventory.push(boots, gloves);
    token.equipment.slots = { ...token.equipment.slots, boots: 'f', gloves: 'g' };
    const e = effectiveStats(sheet(1, 16), token);
    expect(e.speed.value).toBe(35);
    expect(e.resistances.find((r) => r.element === 'fire')).toMatchObject({ points: 24, reduction: 0.12 });
    expect(e.initiative).toMatchObject({ base: 1, bonus: 1, value: 2 });
    expect(e.ac.value).toBe(targetAc(sheet(1, 16), token));
    expect(e.ac.value).not.toBe(11);
  });

  it('scene combat offers the equipped weapon with derived numbers', () => {
    const sword = make('srd-longsword', 'w', [{ modId: 'dmg-fire', tier: 2, value: 2 }], 'magic');
    const list = combatAttacks(sheet(1, 16), wearing([['main1', sword]]));
    expect(list[0]).toMatchObject({ name: `${sword.name} (equipped)`, bonus: '+5', damage: '1d8+5 slashing', source: 'equipment' });
  });
});

describe('upgrade comparison', () => {
  it('rates better armour as an upgrade and worse as a downgrade', () => {
    const worn = make('apex-quilted-jerkin', 'j');
    const better = make('apex-ringed-hauberk', 'h2');
    const st = { inventory: [worn, better], equipment: { slots: { chest: 'j' }, activeSet: 1 as const, resting: false, restingKeep: [] } };
    const up = compareItem(sheet(0), st, 'h2');
    expect('verdict' in up && up.verdict).toBe('upgrade');
    const st2 = { inventory: [worn, better], equipment: { slots: { chest: 'h2' }, activeSet: 1 as const, resting: false, restingKeep: [] } };
    const down = compareItem(sheet(0), st2, 'j');
    expect('verdict' in down && down.verdict).toBe('downgrade');
    expect('lines' in down && down.lines.find((l) => l.label === 'Armor Class')!.delta).toBeLessThan(0);
  });

  it('averages damage text', () => {
    expect(averageDamage('2d6+3 slashing + 2 fire')).toBe(12);
    expect(averageDamage('—')).toBeNull();
  });
});
