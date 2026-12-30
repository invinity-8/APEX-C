/** APEX 4.6: two things never share an id – not after a group run, not after a trade, and what is stored already is set right. */
import { describe, expect, it } from 'vitest';
import { createDemoState } from '../src/data/demo';
import { executeCommand, type Command } from '../src/game/commands';
import { combatAttacks } from '../src/game/effectiveStats';
import { uniqueItems } from '../src/game/itemIds';
import { obeliskLoot } from '../src/game/obelisk';
import { emptySheet } from '../src/game/sheet';
import type { GameState, Item } from '../src/game/types';

const thing = (id: string, name: string, kind: string): Item => ({ id, name, kind: 'misc', description: '', quantity: 1, rev: 0, container: 'backpack', equip: { kind, ...(kind === 'armor' ? { armorType: 'heavy', armorBase: 18 } : {}) } }) as unknown as Item;
const state = () => { const s = createDemoState({ radius: 6, seed: 1 }); for (const t of Object.values(s.tokens)) t.inventory = []; return s; };
const run = (s: GameState, tokenId: string, c: Record<string, unknown>) => { const r = executeCommand(s, { role: 'player', tokenId }, { tokenId, ...c } as unknown as Command); if (!r.ok) throw new Error(r.error); return r.state; };
const ids = (s: GameState) => Object.values(s.tokens).flatMap((t) => [...t.inventory, ...(t.stash ?? [])].map((i) => i.id));

describe('ids of items', () => {
  it('heroes of one group get rewards with different ids', () => {
    const s = state(); for (const id of ['sinna', 'aster', 'elwin']) for (let n = 0; n < 3; n++) obeliskLoot(s.tokens[id], 8, 77 + n, 1, `run0000${n}`);
    expect(new Set(ids(s)).size).toBe(ids(s).length); expect(ids(s).length).toBeGreaterThan(6);
  });
  it('the accident at the table: armour and belt with one id are traded – both stay what they are', () => {
    let s = state(); s.tokens.sinna.inventory = [thing('ob-1-4', 'Plate', 'armor')]; s.tokens.elwin.inventory = [thing('ob-1-4', 'Leather Belt', 'belt')]; s.tokens.elwin.equipment = { slots: { belt: 'ob-1-4' }, activeSet: 1, resting: false, restingKeep: [] };
    s = run(s, 'sinna', { type: 'tradeOpen', to: 'elwin', tradeId: 't1' }); s = run(s, 'sinna', { type: 'tradeSet', tradeId: 't1', items: [{ id: 'ob-1-4', n: 1 }], gold: 0 }); s = run(s, 'sinna', { type: 'tradeOk', tradeId: 't1', ok: true }); s = run(s, 'elwin', { type: 'tradeOk', tradeId: 't1', ok: true });
    const pack = s.tokens.elwin.inventory, plate = pack.find((i) => i.name === 'Plate')!; expect(pack.map((i) => i.name).sort()).toEqual(['Leather Belt', 'Plate']); expect(plate.id).not.toBe('ob-1-4');
    s = run(s, 'elwin', { type: 'equipItem', itemId: plate.id, slot: 'chest' }); expect(s.tokens.elwin.equipment!.slots).toMatchObject({ belt: 'ob-1-4', chest: plate.id }); s = run(s, 'elwin', { type: 'invRemoveItem', itemId: 'ob-1-4', rev: 0 }); expect(s.tokens.elwin.inventory.map((i) => i.name)).toEqual(['Plate']);
  });
  it('what is stored already: every thing its own id, worn things stay worn in the slot that fits, always the same result', () => {
    const bad = () => { const s = state(); s.tokens.elwin.inventory = [thing('x', 'Plate', 'armor'), thing('x', 'Leather Belt', 'belt'), thing('y', 'Cloak', 'cloak')]; s.tokens.elwin.equipment = { slots: { belt: 'x', chest: 'x', cloak: 'y' }, activeSet: 1, resting: false, restingKeep: [] }; s.tokens.sinna.inventory = [thing('y', 'Ring', 'ring')]; s.tokens.sinna.stash = [thing('x', 'Rations', 'ring')]; s.tokens.sinna.equipment = { slots: { ring1: 'y' }, activeSet: 1, resting: false, restingKeep: [] }; return s; };
    const a = bad(), b = bad(); expect(uniqueItems(a)).toBe(3); uniqueItems(b); expect(a).toEqual(b); expect(new Set(ids(a)).size).toBe(5); expect(uniqueItems(a)).toBe(0);
    const worn = (id: string, slot: string) => a.tokens[id].inventory.find((i) => i.id === (a.tokens[id].equipment!.slots as Record<string, string>)[slot])?.name;
    expect([worn('elwin', 'belt'), worn('elwin', 'chest'), worn('elwin', 'cloak'), worn('sinna', 'ring1')]).toEqual(['Leather Belt', 'Plate', 'Cloak', 'Ring']);
  });
});
it('an amulet from an old sheet is no attack', () => {
  const line = (name: string, damage: string) => ({ id: name, name, bonus: '-1 vs AC', damage, range: '5 ft', notes: '' }), names = (l: ReturnType<typeof line>[]) => combatAttacks({ ...emptySheet(), attacks: l }, { inventory: [] }).map((a) => a.name);
  expect(names([line('Amulet', '-1'), line('Claws', '1d6'), line('Ring of Fire', '2d6 fire')])).toEqual(['Claws', 'Ring of Fire']); expect(names([line('Amulet', '-1')])).toEqual(['Unarmed strike']);
});
