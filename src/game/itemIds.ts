/**
 * APEX 4.6 – every item has an id of its own. Slots, trades, orbs and the backpack find things by id, so two things with one id
 * in the same pack turn into each other: armour lands in the belt slot, a ring becomes rations, both vanish at once. That
 * happened after group runs in the Obelisk (every hero's reward counted from 1 with the same prefix). New things get a free id
 * here, and what is stored already is set right whenever the state is read – the same way every time, until it is saved.
 */
import { EQUIP_SLOTS, slotAccepts } from './equipment.js';
import type { GameState, Item, Token } from './types.js';

type Pack = Pick<Token, 'inventory' | 'stash'>;
const has = (t: Pack, id: string) => t.inventory.some((i) => i.id === id) || !!t.stash?.some((i) => i.id === id);
/** This id, or one like it that nothing in the pack or chest has. */
export function freeId(taken: (id: string) => boolean, id: string): string { if (!taken(id)) return id; const stem = id.slice(0, 52); for (let n = 2; ; n++) if (!taken(`${stem}-x${n}`)) return `${stem}-x${n}`; }
/** The item as it may enter this pack. */
export const welcome = (t: Pack, item: Item): Item => { const id = freeId((x) => has(t, x), item.id); return id === item.id ? item : { ...item, id }; };

/** Gives every second bearer of an id a new one. Slots keep the thing that fits them. Returns how many were changed. */
export function uniqueItems(s: Pick<GameState, 'tokens' | 'heroes'>): number {
  const all = new Map<string, number>(), owners = [...Object.values(s.tokens ?? {}), ...Object.values(s.heroes?.bench ?? {}).map((b) => b.token), ...Object.values(s.heroes?.void ?? {}).map((b) => b.token)].filter((t) => t.inventory);
  for (const t of owners) for (const i of [...t.inventory, ...(t.stash ?? [])]) all.set(i.id, (all.get(i.id) ?? 0) + 1);
  if (![...all.values()].some((n) => n > 1)) return 0;
  const used = new Set<string>(); let changed = 0;
  for (const t of owners.sort((a, b) => (a.id < b.id ? -1 : 1))) {
    // of two with one id in a pack, the worn slot belongs to the one that fits it
    const slots = t.equipment?.slots ?? {}, wearer = new Map<Item, string[]>();
    for (const slot of EQUIP_SLOTS) { const id = slots[slot]; if (!id) continue; const same = t.inventory.filter((i) => i.id === id), it = same.find((i) => slotAccepts(slot, i.equip)) ?? same[0]; if (it) wearer.set(it, [...(wearer.get(it) ?? []), slot]); }
    const own = [...t.inventory].sort((a, b) => Number(wearer.has(b)) - Number(wearer.has(a)));
    for (const i of [...own, ...(t.stash ?? [])]) {
      const id = freeId((x) => used.has(x) || (x !== i.id && all.has(x)), i.id); used.add(id); if (id === i.id) continue;
      for (const slot of wearer.get(i) ?? []) (slots as Record<string, string>)[slot] = id;
      if (t.equipment?.twoHandedGrips?.includes(i.id) && wearer.has(i)) t.equipment.twoHandedGrips = t.equipment.twoHandedGrips.map((x) => (x === i.id ? id : x));
      i.id = id; i.rev = (i.rev ?? 0) + 1; changed++;
    }
  }
  return changed;
}
