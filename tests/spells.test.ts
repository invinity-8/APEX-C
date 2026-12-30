import { describe, expect, it } from 'vitest';
import { longRest } from '../src/game/rest';
import { deriveStats, emptyEquipment, isWearingArmor } from '../src/game/equipment';
import { emptySheet, parseSheet } from '../src/game/sheet';
import { activeMageArmor, castMageArmor } from '../src/game/spells';
import type { CharacterSheet } from '../src/game/sheet';
import type { Item, Token } from '../src/game/types';

const mageArmor: CharacterSheet['spells'][number] = {
  id: 'mage-armor', name: 'Mage Armor', level: 1, prepared: true, source: 'Wizard', notes: '', school: 'Abjuration',
  castingTime: '1 action', range: 'Touch', components: 'V, S, M', duration: '8 hours', concentration: false, ritual: false,
  description: 'Base AC 13 + Dexterity while unarmored.',
};
const sheet: CharacterSheet = {
  ...emptySheet(),
  attributes: [{ id: 'dex', name: 'Dexterity', value: '16', modifier: '+3' }],
  combat: [{ id: 'ac', label: 'Armor Class', value: '14' }],
  spells: [mageArmor],
  resources: [{ id: 'slot-1', name: 'Spell slots (level 1)', current: 2, max: 2 }],
};
const token: Pick<Token, 'inventory' | 'equipment' | 'armorWornAt'> = { inventory: [], equipment: emptyEquipment() };

describe('Mage Armor spell rules', () => {
  it('consumes one level 1 slot and creates one effect until the long rest, without stacking', () => {
    const now = Date.parse('2026-11-06T12:00:00.000Z');
    const first = castMageArmor(sheet, mageArmor.id, now);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.sheet.resources[0].current).toBe(1);
    expect(first.sheet.spellEffects).toEqual([{ id: 'mage-armor', kind: 'mageArmor', spellId: mageArmor.id, castAt: new Date(now).toISOString(), expiresAt: expect.any(String) }]);
    expect(activeMageArmor(first.sheet, now + 90 * 86_400_000)).toBeTruthy(); expect(activeMageArmor(longRest(first.sheet, 0).sheet, now)).toBeNull();
    const again = castMageArmor(first.sheet, mageArmor.id, now + 1000);
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.sheet.resources[0].current).toBe(0);
    expect(again.sheet.spellEffects).toHaveLength(1);
    expect(again.sheet.spellEffects[0].castAt).toBe(new Date(now + 1000).toISOString());
  });

  it('requires a prepared spell and a slot; armour does not matter (house rule)', () => {
    expect(castMageArmor({ ...sheet, spells: [{ ...mageArmor, prepared: false }] }, mageArmor.id, 1).ok).toBe(false);
    expect(castMageArmor({ ...sheet, resources: [{ ...sheet.resources[0], current: 0 }] }, mageArmor.id, 1).ok).toBe(false);
    const armoredItem: Item = { id: 'plate', name: 'Plate armor', kind: 'armor', description: '', quantity: 1, equip: { kind: 'armor', armorType: 'heavy', armorBase: 18 } };
    const armored = { inventory: [armoredItem], equipment: { ...emptyEquipment(), slots: { chest: armoredItem.id } } };
    expect(isWearingArmor(armored)).toBe(true);
    expect(castMageArmor(sheet, mageArmor.id, 1).ok).toBe(true);
  });

  it('applies 13 + Dexterity + half Intelligence, also under armour – the higher value counts', () => {
    const now = Date.parse('2026-11-06T12:00:00.000Z'), bright = { ...sheet, attributes: [...sheet.attributes, { id: 'int', name: 'Intelligence', value: '18', modifier: '+4' }] };
    const cast = castMageArmor(sheet, mageArmor.id, now), wise = castMageArmor(bright, mageArmor.id, now); if (!cast.ok || !wise.ok) throw new Error('no cast');
    expect(deriveStats(cast.sheet, token, undefined, now).ac).toMatchObject({ value: 16, source: 'derived' });
    expect(deriveStats(cast.sheet, token, undefined, now).ac.steps[0].label).toContain('Mage Armor');
    expect(deriveStats(wise.sheet, token, undefined, now).ac.value).toBe(18);
    const suit = (armorType: 'light' | 'heavy', armorBase: number) => { const item: Item = { id: 'a', name: 'Armour', kind: 'armor', description: '', quantity: 1, equip: { kind: 'armor', armorType, armorBase } }; return { inventory: [item], equipment: { ...emptyEquipment(), slots: { chest: 'a' } }, armorWornAt: new Date(now + 1000).toISOString() }; };
    expect(deriveStats(cast.sheet, suit('heavy', 18), undefined, now + 2000).ac.value).toBe(16); // the ward is better than this plate (15)
    expect(deriveStats(sheet, suit('heavy', 18), undefined, now + 2000).ac.value).toBe(15);
    expect(deriveStats({ ...cast.sheet, attributes: [{ id: 'dex', name: 'Dexterity', value: '10', modifier: '+0' }] }, suit('heavy', 18), undefined, now + 2000).ac.value).toBe(15); // here the plate is
  });

  it('normalises active effects and defaults missing effect data for old sheet saves', () => {
    const old = { ...emptySheet() } as Record<string, unknown>;
    delete old.spellEffects;
    const parsedOld = parseSheet(old);
    expect(parsedOld.ok && parsedOld.sheet.spellEffects).toEqual([]);
    expect(parseSheet({ ...emptySheet(), spellEffects: [{ id: 'e', kind: 'mageArmor', spellId: 'mage-armor', castAt: 'not-a-date', expiresAt: 'also-not-a-date' }] }).ok).toBe(false);
  });
});
