import { it, expect } from 'vitest'; import { spriteOf } from '../src/components/items/itemSprites'; import { BASE_ITEMS } from '../src/game/items/bases'; import { ARTIFACTS } from '../src/game/items/artifacts'; import { UNIQUES } from '../src/game/items/uniques';
it('APEX 4.8 – every thing has a rendered picture, also what somebody has written by hand', () => {
  for (const b of BASE_ITEMS) expect(spriteOf({ name: b.name, baseId: b.id }), b.id).toBeTruthy(); const cells = BASE_ITEMS.map((b) => { const s = spriteOf({ name: b.name, baseId: b.id })!; return `${s.sheet}${s.col},${s.row}`; }); expect(new Set(cells).size).toBe(cells.length); for (const u of [...UNIQUES, ...ARTIFACTS]) expect(spriteOf({ name: u.name, uniqueId: u.id, baseId: u.baseId, rarity: 'unique' } as never), u.id).toBeTruthy();
  for (const name of ['Old iron key', 'Potion of Greater Healing', 'Strange letter', 'Blue stone', 'Arrow']) expect(spriteOf({ name } as never), name).toBeTruthy();
  for (const k of ['weapon','armor','ring','amulet','cloak','head','gloves','boots','belt','shoulders','focus','shield','artifact']) expect(spriteOf({ name: 'xyz', equip: { kind: k } } as never), k).toBeTruthy();
});
