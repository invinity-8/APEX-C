/** APEX 3.7 – the app reckons, the sheet only informs. */
import { describe, expect, it } from 'vitest';
import { classesOf, ownNumbers, proficiencyOf } from '../src/game/ownNumbers';
import { emptySheet, parseSheet, type CharacterSheet } from '../src/game/sheet';
import { combatAttacks } from '../src/game/effectiveStats';

const rogue = (level = 1): CharacterSheet => ({
  ...emptySheet(), details: [{ id: 'c', label: 'Race, class & level', value: `Level ${level} Changeling Rogue` }],
  attributes: [['Strength', 9], ['Dexterity', 18], ['Constitution', 14], ['Intelligence', 10], ['Wisdom', 11], ['Charisma', 11]].map(([name, v], i) => ({ id: `a${i}`, name: String(name), value: String(v), modifier: '+9' })),
  combat: [{ id: 'ac', label: 'Armor Class', value: '16' }, { id: 'pb', label: 'Proficiency bonus', value: '+2' }, { id: 'i', label: 'Initiative', value: '+1' }, { id: 'pp', label: 'Passive Perception', value: '30' }, { id: 'sp', label: 'Speed (walking)', value: '30ft.' }, { id: 'w', label: 'Weight carried', value: '22 lb' }],
  saves: [{ id: 's1', name: 'Dexterity save', value: '+2', proficient: true }, { id: 's2', name: 'Intelligence save', value: '+0', proficient: true }],
  skills: [{ id: 'k1', name: 'Stealth', value: '+1', proficient: true, expertise: true }, { id: 'k2', name: 'Perception', value: '+0', proficient: true }],
});
const val = (rows: Array<{ name?: string; label?: string; value: string }>, n: string) => rows.find((r) => (r.name ?? r.label)!.startsWith(n))?.value;

describe('own numbers', () => {
  it('works out modifiers, saves, skills, initiative and passive Perception from score, level and proficiency', () => {
    const s = ownNumbers(rogue(1)); expect(s.attributes[1].modifier).toBe('+4'); expect(s.saves).toHaveLength(6); expect(val(s.saves, 'Dex')).toBe('+6'); expect(val(s.saves, 'Str')).toBe('-1');
    expect(s.skills).toHaveLength(18); expect(val(s.skills, 'Stealth')).toBe('+8'); expect(val(s.combat, 'Initiative')).toBe('+4'); expect(val(s.combat, 'Passive')).toBe('12'); expect(val(s.combat, 'Speed')).toBe('30ft.');
    expect(s.combat.some((c) => /armor class|weight/i.test(c.label))).toBe(false);
    const nine = ownNumbers(rogue(9)); expect(val(nine.saves, 'Dex')).toBe('+8'); expect(val(nine.combat, 'Prof')).toBe('+4'); expect(ownNumbers(nine)).toEqual(nine);
  });
  it('spell numbers follow the class; class saves are known when the sheet names none', () => {
    const d = ownNumbers({ ...rogue(5), details: [{ id: 'c', label: 'Class & level', value: 'Druid 5' }], saves: [] }); expect(val(d.spellcasting, 'Spell save DC')).toBe(String(8 + 0 + 3)); expect(val(d.saves, 'Wis')).toBe('+3'); expect(val(d.saves, 'Dex')).toBe('+4');
    expect(classesOf(rogue())).toEqual(['rogue']); expect([1, 4, 5, 9, 13, 17, 20].map(proficiencyOf)).toEqual([2, 2, 3, 4, 5, 6, 6]);
  });
  it('a pinned number wins and survives the check; an empty sheet stays empty', () => {
    const r = rogue(); r.skills.push({ id: 'k3', name: 'Athletics', value: '+25', proficient: false, fixed: true }); const p = parseSheet(r); expect(p.ok && val(ownNumbers(p.sheet).skills, 'Athletics')).toBe('+25'); expect(ownNumbers(emptySheet())).toEqual(emptySheet());
  });
  it('a weapon in the bag is used by equipping it, not from the line of an import; bare hands always work', () => {
    const s = { ...rogue(), attacks: [{ id: 'x', name: 'Dagger', bonus: '+6', damage: '1d4+4', range: '20 ft', notes: '' }, { id: 'y', name: 'Fire Bolt', bonus: '+5', damage: '1d10 fire', range: '120 ft', notes: '' }] };
    const bag = { inventory: [{ id: 'd', name: 'Dagger', kind: 'weapon' as const, description: '', quantity: 1, equip: { kind: 'weapon' as const, damage: '1d4' } }] };
    expect(combatAttacks(s, bag as never).map((a) => a.name)).toEqual(['Fire Bolt']); expect(combatAttacks(rogue(), { inventory: [] }).map((a) => a.name)).toEqual(['Unarmed strike']);
  });
});

describe('legends have a price', () => {
  it('stands in the same sums: speed, saves, skills and Armor Class go down', async () => {
    const { itemBonuses } = await import('../src/game/equipment'), { UNIQUES } = await import('../src/game/items/uniques'), { powersOf } = await import('../src/game/gearSheet');
    const as = (id: string, slot: string) => ({ slot: slot as never, item: { id: 'u', name: id, kind: 'misc' as const, description: '', quantity: 1, uniqueId: id, equip: { kind: 'weapon' as const, damage: '1d8' }, mods: [] } });
    expect(itemBonuses([as('tyraels-might', 'chest')]).speed.value).toBe(-5); expect(itemBonuses([as('tyraels-might', 'chest')]).skills.Stealth.value).toBe(-10); expect(itemBonuses([as('harlequin-crest', 'head')]).saves.wis!.value).toBe(-3); expect(itemBonuses([as('mooncleaver', 'main1')]).ac.value).toBe(-2);
    const t = { inventory: [as('flametongue-ember', 'main1').item], equipment: { slots: { main1: 'u' }, activeSet: 1 as const, resting: false, restingKeep: [] } }; expect(powersOf(t as never, 'u').toll).toBe(2); expect(powersOf(t as never).toll).toBeUndefined();
    for (const u of UNIQUES) if (u.price) for (const l of u.price) expect(l.length).toBeGreaterThan(8);
  });
});
