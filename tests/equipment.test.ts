import { describe, expect, it } from 'vitest';
import { createDemoState } from '../src/data/demo';
import { executeCommand, type Command } from '../src/game/commands';
import { ARMOR_PRESETS, WEAPON_PRESETS, deriveStats, previewEquipStats, suggestEquip, EQUIP_SLOTS } from '../src/game/equipment';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import { parseCommand } from '../src/server/validate';
import type { GameState } from '../src/game/types';

/** Sinna (sinna.pdf): STR 11, DEX 11, WIS 18, PB +2, imported AC 16 (Breastplate + Shield). */
const sheet: CharacterSheet = {
  ...emptySheet(),
  attributes: [
    { id: 'a1', name: 'Strength', value: '11', modifier: '+0' },
    { id: 'a2', name: 'Dexterity', value: '11', modifier: '+0' },
    { id: 'a3', name: 'Constitution', value: '12', modifier: '+1' },
    { id: 'a4', name: 'Intelligence', value: '9', modifier: '-1' },
    { id: 'a5', name: 'Wisdom', value: '18', modifier: '+4' },
    { id: 'a6', name: 'Charisma', value: '9', modifier: '-1' },
  ],
  combat: [
    { id: 'c1', label: 'Armor Class', value: '16' },
    { id: 'c2', label: 'Proficiency bonus', value: '+2' },
  ],
};

const P = { role: 'player' as const, tokenId: 'sinna' };
const GM = { role: 'gm' as const };
function run(s: GameState, cmd: Command, actor: typeof P | typeof GM = P) {
  const r = executeCommand(s, actor, cmd);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function setup() {
  let s = createDemoState({ radius: 6, seed: 1 });
  s.tokens.sinna.inventory = [];
  s.tokens.sinna.equipment = undefined;
  for (const [id, name] of [['bp', 'Breastplate'], ['sh', 'Shield'], ['qs', 'Quarterstaff'], ['dg', 'Dagger'], ['gs', 'Greatsword']])
    s = run(s, { type: 'invAddItem', tokenId: 'sinna', itemId: id, name }, GM);
  for (const [id, preset] of [['bp', ARMOR_PRESETS.Breastplate], ['sh', ARMOR_PRESETS.Shield], ['qs', WEAPON_PRESETS.Quarterstaff], ['dg', WEAPON_PRESETS.Dagger], ['gs', WEAPON_PRESETS.Greatsword]] as const)
    s = run(s, { type: 'setItemEquip', tokenId: 'sinna', itemId: id, rev: 0, equip: preset }, GM);
  return s;
}
const slotsUsing = (s: GameState, id: string) => EQUIP_SLOTS.filter((k) => s.tokens.sinna.equipment?.slots[k] === id);

describe('equipment rules (server-authoritative)', () => {
  it('previews the active-slot replacement with authoritative derived stats without mutating inventory', () => {
    let s = setup();
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'qs', slot: 'main1' });
    const token = s.tokens.sinna;
    const before = structuredClone({ inventory: token.inventory, equipment: token.equipment });
    const preview = previewEquipStats(sheet, token, 'dg');
    expect(preview).toMatchObject({ slot: 'main1', currentItem: { id: 'qs', name: 'Quarterstaff' }, candidateItem: { id: 'dg', name: 'Dagger' } });
    if (!('slot' in preview)) return;
    expect(preview.current.attacks.find((attack) => attack.slot === 'main1')).toMatchObject({ name: 'Quarterstaff', toHit: 2, damage: '1d8 bludgeoning' });
    expect(preview.candidate.attacks.find((attack) => attack.slot === 'main1')).toMatchObject({ name: 'Dagger', toHit: 2, damage: '1d4 piercing' });
    expect({ inventory: token.inventory, equipment: token.equipment }).toEqual(before);
  });

  it('does not disclose unidentified modifiers through an equipment comparison', () => {
    const s = setup();
    const hidden = { ...s.tokens.sinna.inventory.find((item) => item.id === 'dg')!, id: 'hidden-dagger', identified: false, mods: [{ modId: 'to-hit', tier: 1, value: 1 }] };
    s.tokens.sinna.inventory.push(hidden);
    expect(previewEquipStats(sheet, s.tokens.sinna, hidden.id)).toEqual({ reason: 'Identify this item to compare its hidden modifiers.' });
    expect(JSON.stringify(previewEquipStats(sheet, s.tokens.sinna, hidden.id))).not.toContain('to-hit');
  });

  it('equips armour + shield: the derived AC comes with an explanation', () => {
    let s = setup();
    expect(deriveStats(sheet, s.tokens.sinna).ac).toMatchObject({ value: 10, source: 'derived' }); // the 16 on the sheet informs nobody (APEX 3.7)
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'bp', slot: 'chest' });
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'sh', slot: 'off1' });
    const ac = deriveStats(sheet, s.tokens.sinna).ac;
    expect(ac).toMatchObject({ value: 15, source: 'derived' });
    expect(ac.steps.map((x) => x.label)).toEqual(['Base 10', 'Armour: Breastplate +3', 'Dexterity does not count with armour', 'Shield (shield)']);
  });

  it('armour ignores Dexterity (APEX 3.4); plate is worth more than a breastplate', () => {
    let s = setup();
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'bp', slot: 'chest' });
    const dex18 = { ...sheet, attributes: sheet.attributes.map((a) => (a.name === 'Dexterity' ? { ...a, value: '18' } : a)) };
    expect(deriveStats(dex18, s.tokens.sinna).ac.value).toBe(14); // Dexterity 18 alone beats 10 + 3
    s = run(s, { type: 'setItemEquip', tokenId: 'sinna', itemId: 'bp', rev: 1, equip: ARMOR_PRESETS['Plate armor'] }, GM);
    expect(deriveStats(dex18, s.tokens.sinna).ac.value).toBe(15); // plate alone, without helmet, gloves and boots
  });

  it('weapon sets: only the active set counts; switching never duplicates an item', () => {
    let s = setup();
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'qs', slot: 'main1' });
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'sh', slot: 'off1' });
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'dg', slot: 'main2' });
    let d = deriveStats(sheet, s.tokens.sinna);
    expect(d.attacks.map((a) => [a.name, a.toHit, a.damage])).toEqual([['Quarterstaff', 2, '1d6 bludgeoning']]);
    s = run(s, { type: 'setWeaponSet', tokenId: 'sinna', set: 2 });
    d = deriveStats(sheet, s.tokens.sinna);
    expect(d.attacks.map((a) => a.name)).toEqual(['Dagger']);
    expect(d.ac.value).toBe(10); // shield is in set 1 → not held now
    // APEX 3.4: the same dagger may serve in both weapon sets
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'dg', slot: 'off1' });
    expect(slotsUsing(s, 'dg')).toEqual(['off1', 'main2']);
    expect(slotsUsing(s, 'sh')).toEqual([]);
    expect(s.tokens.sinna.inventory.filter((i) => i.id === 'dg')).toHaveLength(1);
  });

  it('versatile grip uses the alternate die and makes the off hand unavailable', () => {
    let s = setup();
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'qs', slot: 'main1' });
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'sh', slot: 'off1' });
    expect(deriveStats(sheet, s.tokens.sinna).attacks[0].damage).toBe('1d6 bludgeoning');

    s = run(s, { type: 'setWeaponGrip', tokenId: 'sinna', itemId: 'qs', twoHanded: true });
    expect(deriveStats(sheet, s.tokens.sinna).attacks[0]).toMatchObject({ damage: '1d8 bludgeoning', twoHandedGrip: true });
    expect(slotsUsing(s, 'sh')).toEqual([]);

    s = run(s, { type: 'setWeaponGrip', tokenId: 'sinna', itemId: 'qs', twoHanded: false });
    expect(deriveStats(sheet, s.tokens.sinna).attacks[0]).toMatchObject({ damage: '1d6 bludgeoning', twoHandedGrip: false });
    expect(slotsUsing(s, 'sh')).toEqual([]); // the shield stays in inventory and must be re-equipped explicitly
    expect(executeCommand(s, P, { type: 'setWeaponGrip', tokenId: 'sinna', itemId: 'dg', twoHanded: true }).ok).toBe(false);
  });

  it('two-handed weapons occupy both hands', () => {
    let s = setup();
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'sh', slot: 'off1' });
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'gs', slot: 'main1' });
    expect(s.tokens.sinna.equipment!.slots.off1).toBeUndefined();
    expect(executeCommand(s, P, { type: 'equipItem', tokenId: 'sinna', itemId: 'sh', slot: 'off1' }).ok).toBe(false);
    expect(executeCommand(s, P, { type: 'equipItem', tokenId: 'sinna', itemId: 'gs', slot: 'off2' }).ok).toBe(false);
  });

  it('equips one physical weapon from a stack and safely reuses it on a retried command', () => {
    let s = run(setup(), { type: 'invAddItem', tokenId: 'sinna', itemId: 'stacked', name: 'Quarterstaff', quantity: 2 }, GM);
    s = run(s, { type: 'setItemEquip', tokenId: 'sinna', itemId: 'stacked', rev: 0, equip: WEAPON_PRESETS.Quarterstaff }, GM);
    const equip = { type: 'equipItem', tokenId: 'sinna', itemId: 'stacked', slot: 'main1' } as const;
    s = run(s, equip);
    const firstCopyId = s.tokens.sinna.equipment!.slots.main1;
    expect(s.tokens.sinna.inventory.find((i) => i.id === 'stacked')?.quantity).toBe(1);
    expect(s.tokens.sinna.inventory.find((i) => i.id === firstCopyId)?.quantity).toBe(1);
    s = run(s, equip);
    expect(s.tokens.sinna.inventory).toHaveLength(7);
    expect(s.tokens.sinna.inventory.filter((i) => i.id === firstCopyId)).toHaveLength(1);
    expect(s.tokens.sinna.equipment!.slots.main1).toBe(firstCopyId);
  });

  it('armour off: only what is worn as armour counts as removed, shield and weapons stay in the hands; switching back or putting armour on ends it', () => {
    let s = setup();
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'bp', slot: 'chest' });
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'sh', slot: 'off1' });
    const before = { mp: s.tokens.sinna.movePoints, inv: structuredClone(s.tokens.sinna.inventory.length) };
    s = run(s, { type: 'setResting', tokenId: 'sinna', resting: true });
    expect(deriveStats(sheet, s.tokens.sinna).ac).toMatchObject({ value: 12 });
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'bp', slot: 'chest' }); expect(s.tokens.sinna.equipment!.resting).toBe(false); s = run(s, { type: 'setResting', tokenId: 'sinna', resting: true });
    expect({ mp: s.tokens.sinna.movePoints, inv: s.tokens.sinna.inventory.length }).toEqual(before); // no rest benefits granted
    s = run(s, { type: 'setResting', tokenId: 'sinna', resting: false });
    expect(deriveStats(sheet, s.tokens.sinna).ac.value).toBe(15);
    expect(s.tokens.sinna.equipment!.slots).toMatchObject({ chest: 'bp', off1: 'sh' });
  });

  it('wrong slots, undefined properties and removed items are handled safely', () => {
    let s = setup();
    s = run(s, { type: 'invAddItem', tokenId: 'sinna', itemId: 'rope', name: 'Rope' }, GM);
    expect(executeCommand(s, P, { type: 'equipItem', tokenId: 'sinna', itemId: 'rope', slot: 'main1' }).ok).toBe(false);
    expect(executeCommand(s, P, { type: 'equipItem', tokenId: 'sinna', itemId: 'bp', slot: 'main1' }).ok).toBe(false);
    s = run(s, { type: 'equipItem', tokenId: 'sinna', itemId: 'bp', slot: 'chest' });
    s = run(s, { type: 'invRemoveItem', tokenId: 'sinna', itemId: 'bp', rev: 1 });
    expect(s.tokens.sinna.equipment!.slots.chest).toBeUndefined();
  });

  it('permissions: players only for their own character; GM-locked properties', () => {
    let s = setup();
    expect(executeCommand(s, { role: 'player', tokenId: 'aster' }, { type: 'equipItem', tokenId: 'sinna', itemId: 'bp', slot: 'chest' }).ok).toBe(false);
    expect(executeCommand(s, P, { type: 'setItemEquip', tokenId: 'sinna', itemId: 'bp', rev: 0, equip: { kind: 'armor', armorBase: 25 } }).ok).toBe(false);
    expect(executeCommand(s, P, { type: 'setEquipConfig', tokenId: 'sinna', acOther: 50 }).ok).toBe(false);
    s = run(s, { type: 'setItemEquip', tokenId: 'sinna', itemId: 'bp', rev: 1, equip: { kind: 'armor', armorType: 'medium', armorBase: 15 }, gmLocked: true }, GM);
    expect(s.tokens.sinna.inventory.find((i) => i.id === 'bp')!.equip!.gmLocked).toBe(true);
    expect(executeCommand(s, P, { type: 'setItemEquip', tokenId: 'sinna', itemId: 'bp', rev: 2, equip: { kind: 'armor', armorBase: 25 } }).ok).toBe(false);
    // a player can still equip a locked item
    expect(executeCommand(s, P, { type: 'equipItem', tokenId: 'sinna', itemId: 'bp', slot: 'chest' }).ok).toBe(true);
  });

  it('validation rejects malformed equipment payloads', () => {
    expect(parseCommand({ type: 'setItemEquip', tokenId: 'sinna', itemId: 'bp', rev: 0, equip: { kind: 'armor', armorBase: 99 } }).ok).toBe(false);
    expect(parseCommand({ type: 'setItemEquip', tokenId: 'sinna', itemId: 'bp', rev: 0, equip: { kind: 'weapon', damage: 'rm -rf' } }).ok).toBe(false);
    expect(parseCommand({ type: 'setItemEquip', tokenId: 'sinna', itemId: 'bp', rev: 0, equip: { kind: 'weapon', evil: 1 } }).ok).toBe(false);
    expect(parseCommand({ type: 'setItemEquip', tokenId: 'sinna', itemId: 'qs', rev: 0, equip: { kind: 'weapon', damage: '1d6', versatileDamage: '1d10', properties: ['versatile'] } }).ok).toBe(true);
    expect(parseCommand({ type: 'setItemEquip', tokenId: 'sinna', itemId: 'qs', rev: 0, equip: { kind: 'weapon', damage: '1d6', versatileDamage: '1d10' } }).ok).toBe(false);
    expect(parseCommand({ type: 'setItemEquip', tokenId: 'sinna', itemId: 'qs', rev: 0, equip: { kind: 'weapon', damage: '1d6', versatileDamage: '1d10', properties: ['versatile', 'two-handed'] } }).ok).toBe(false);
    expect(parseCommand({ type: 'setWeaponGrip', tokenId: 'sinna', itemId: 'qs', twoHanded: 'true' }).ok).toBe(false);
    expect(parseCommand({ type: 'equipItem', tokenId: 'sinna', itemId: 'bp', slot: 'tail' }).ok).toBe(false);
    expect(parseCommand({ type: 'setItemEquip', tokenId: 'sinna', itemId: 'bp', rev: 0, equip: WEAPON_PRESETS.Longsword }).ok).toBe(true);
  });

  it('suggestions are only suggestions (by name, incl. Aurora "[Breastplate]")', () => {
    expect(suggestEquip('[Breastplate]')?.preset).toBe('Breastplate');
    expect(suggestEquip('Mysterious Orb')).toBeNull();
  });
});

