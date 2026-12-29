/** APEX 3.8 – shoulders as a slot of their own, every item with its own look, Appearance without armour. */
import { describe, expect, it } from 'vitest';
import { deriveStats, slotAccepts } from '../src/game/equipment';
import { civil, DEFAULT_LOOK, parseLook } from '../src/game/figure';
import { gearLook, showsGear } from '../src/game/gearLook';
import { BASE_ITEMS } from '../src/game/items/bases';
import { MODIFIERS } from '../src/game/items/modifiers';
import { createDemoState } from '../src/data/demo';
import { spriteOf } from '../src/components/items/itemSprites';
import { emptySheet } from '../src/game/sheet';
import type { Item } from '../src/game/types';

const base = (id: string) => BASE_ITEMS.find((b) => b.id === id)!;
const item = (id: string, baseId: string): Item => ({ id, name: base(baseId).name, kind: 'misc', description: '', quantity: 1, baseId, equip: base(baseId).equip } as Item);
const ac = (worn: Record<string, string>) => {
  const s = createDemoState({ radius: 6, seed: 3 }), t = Object.values(s.tokens).find((x) => x.kind === 'player')!;
  t.inventory = Object.entries(worn).map(([slot, b]) => item(slot, b)); t.equipment = { slots: Object.fromEntries(Object.keys(worn).map((k) => [k, k])), activeSet: 1, resting: false, restingKeep: [] };
  return deriveStats(emptySheet(), t).ac.value;
};

describe('shoulders', () => {
  it('twelve finds for all four kinds, each only for its slot, each with a picture', () => {
    const list = BASE_ITEMS.filter((b) => b.category === 'shoulders'); expect(list).toHaveLength(12);
    for (const b of list) { expect(slotAccepts('shoulders', b.equip)).toBe(true); expect(slotAccepts('chest', b.equip)).toBe(false); expect(spriteOf({ baseId: b.id, rarity: 'rare' })?.sheet).toBe('small'); }
    expect(list.every((b) => (b.dropLevel ?? 1) > 1)).toBe(true);
    expect(MODIFIERS.filter((m) => (m.tags as string[]).includes('shoulders') || (m.tags as string[]).includes('any')).length).toBeGreaterThan(5);
  });
  it('body armour alone brings none along; a pair of pauldrons is worth exactly one point', () => {
    const body = { chest: 'apex-iron-cuirass', head: 'apex-crested-galea', gloves: 'apex-iron-gauntlets', boots: 'apex-iron-sabatons' };
    expect(ac({ ...body, shoulders: 'apex-iron-pauldrons' }) - ac(body)).toBe(1);
  });
});

describe('what is worn shows', () => {
  const w = (slot: string, i: Partial<Item> & { name: string }) => ({ slot, active: true, item: i }) as never;
  it('every slot dresses only its own part', () => {
    const only = gearLook({ ...DEFAULT_LOOK }, [w('chest', item('a', 'srd-half-plate'))]);
    expect(only).toMatchObject({ torso: 'plate', shoulders: 'none', boots: 'boots' }); expect(only.outfit?.gloves).toBeUndefined();
    expect(gearLook({ ...DEFAULT_LOOK }, [w('shoulders', item('b', 'apex-spiked-pauldrons'))]).shoulders).toBe('spiked');
  });
  it('two found half plates differ, one and the same never does', () => {
    const cuts = new Set(Array.from({ length: 24 }, (_, n) => { const o = gearLook(undefined, [w('chest', item(`found-${n}`, 'srd-half-plate'))]).outfit!.chest!; return `${o.cut}${o.metal}`; }));
    expect(cuts.size).toBeGreaterThan(6);
    expect(gearLook(undefined, [w('chest', item('x', 'srd-half-plate'))]).outfit).toEqual(gearLook(undefined, [w('chest', item('x', 'srd-half-plate'))]).outfit);
  });
  it('is on by itself as soon as something is worn and can be switched off; clients cannot send an outfit', () => {
    const s = createDemoState({ radius: 6, seed: 3 }), t = Object.values(s.tokens).find((x) => x.kind === 'player')!; t.inventory = [item('c', 'srd-half-plate')];
    t.equipment = { slots: {}, activeSet: 1, resting: false, restingKeep: [] }; expect(showsGear(t)).toBe(false);
    t.equipment.slots.chest = 'c'; expect(showsGear(t)).toBe(true); expect(showsGear({ ...t, figureGear: false })).toBe(false);
    expect(parseLook({ ...DEFAULT_LOOK, outfit: { chest: {} } })).not.toHaveProperty('outfit');
  });
  it('Appearance is the person and their clothes', () => {
    expect(civil({ ...DEFAULT_LOOK, torso: 'plate', hat: 'winged', legs: 'greaves', boots: 'armored', shoulders: 'spiked', hair: 'braid' })).toMatchObject({ torso: 'tunic', hat: 'none', legs: 'trousers', boots: 'boots', shoulders: 'none', hair: 'braid' });
  });
});
