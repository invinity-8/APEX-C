/**
 * APEX 3.4 – the backpack as a grid (10 wide, like the chest of an action RPG): weapons, armour and other big things are
 * upright and take two fields, jewels, potions and papers one. Pure: sizes, packing, and which socket a click means.
 */
import type { Item, Token } from './types';
import { EQUIP_SLOTS, activeSlots, equipmentOf, slotAccepts, slotOfItem, type EquipSlot } from './equipment';

export const BAG_COLS = 10, BAG_ROWS = 6;
export interface Cell { x: number; y: number }
export interface Placed { item: Item; x: number; y: number; h: 1 | 2 }

/** 2 fields for what you wear or wield, 1 for jewellery, belts, potions, currency, papers. */
export const heightOf = (i: Pick<Item, 'equip' | 'kind'>): 1 | 2 => (i.equip && !['ring', 'amulet', 'belt', 'shoulders', 'ammunition', 'other'].includes(i.equip.kind) ? 2 : 1);

/**
 * Places every item: first where it was put (`at`), then the rest in order, column by column from the left like a
 * well-kept bag. More than 60 fields: the bag grows downwards – nothing is ever hidden.
 */
export function packBag(items: Item[], at: Record<string, Cell> = {}, cols = BAG_COLS, rows = BAG_ROWS): { placed: Placed[]; rows: number } {
  const taken = new Set<string>(), k = (x: number, y: number) => `${x},${y}`, placed: Placed[] = [];
  let height = rows;
  const free = (x: number, y: number, h: number) => x >= 0 && x < cols && y >= 0 && y + h <= height && !taken.has(k(x, y)) && (h === 1 || !taken.has(k(x, y + 1)));
  const put = (item: Item, x: number, y: number, h: 1 | 2) => { taken.add(k(x, y)); if (h === 2) taken.add(k(x, y + 1)); placed.push({ item, x, y, h }); };
  const rest: Item[] = [];
  for (const item of items) { const p = at[item.id], h = heightOf(item); if (p && free(p.x, p.y, h)) put(item, p.x, p.y, h); else rest.push(item); }
  for (const item of rest) {
    const h = heightOf(item);
    let done = false;
    while (!done) {
      // big things on even rows, so that no single gaps are left between them
      for (let y = 0; y + h <= height && !done; y += h) for (let x = 0; x < cols && !done; x++) if (free(x, y, h)) { put(item, x, y, h); done = true; }
      if (!done && h === 2) for (let y = 1; y + h <= height && !done; y += 2) for (let x = 0; x < cols && !done; x++) if (free(x, y, h)) { put(item, x, y, h); done = true; }
      if (!done) height += 2;
    }
  }
  return { placed, rows: height };
}

/** The socket a right-click means: an empty fitting one of the active set first, else the first that fits (`other`: the second). */
export function bestSlot(token: Pick<Token, 'equipment'>, item: Item, other = false): EquipSlot | null {
  const eq = equipmentOf(token), active = new Set(activeSlots(eq)), off = eq.activeSet === 1 ? ['main2', 'off2'] : ['main1', 'off1'];
  const fits = EQUIP_SLOTS.filter((s) => !off.includes(s) && slotAccepts(s, item.equip));
  if (!fits.length) return null;
  if (other) return fits[1] ?? fits[0];
  return fits.find((s) => active.has(s) && !eq.slots[s] && !(s.startsWith('off') && item.equip?.kind === 'weapon')) ?? fits[0];
}
export const isWorn = (token: Pick<Token, 'equipment'>, id: string) => !!slotOfItem(equipmentOf(token), id);
