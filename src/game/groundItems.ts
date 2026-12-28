/**
 * APEX 3.0 – items lying on a battle map: a thrown weapon leaves the hand and lies where it was thrown until someone
 * picks it up (from the hex itself or a neighbouring one). Picking up is the free object interaction of the turn; a
 * second one costs the action (D&D 5e, “Use an Object”). Outside initiative it is free.
 */
import type { GameState, Item, Token } from './types.js';
import { equipItem, type EquipSlot } from './equipment.js';
import { materializeInventory } from './inventory.js';

export interface GroundItem {
  id: string;
  item: Item;
  x: number;
  y: number;
  /** Whose weapon it is (it returns to that hand slot when its owner picks it up). */
  owner?: string;
  slot?: EquipSlot;
}
export const groundItems = (state: Pick<GameState, 'sceneItems'>, sceneId: string): GroundItem[] => state.sceneItems?.[sceneId] ?? [];
const put = (state: GameState, sceneId: string, list: GroundItem[]) => { state.sceneItems = { ...(state.sceneItems ?? {}), [sceneId]: list }; };

/** Range (normal / long, feet) of a thrown weapon; the 5e table, 20/60 for everything else. */
export const thrownRange = (name: string) => (/javelin/i.test(name) ? '30/120 ft' : '20/60 ft');
/** Range of a bow, crossbow, sling … by its name (5e table). */
export function rangedRange(name: string): string {
  if (/longbow|long bow/i.test(name)) return '150/600 ft';
  if (/heavy crossbow/i.test(name)) return '100/400 ft';
  if (/hand crossbow|sling|\bnet\b/i.test(name)) return /net/i.test(name) ? '5/15 ft' : '30/120 ft';
  if (/blowgun/i.test(name)) return '25/100 ft';
  return '80/320 ft';
}

/**
 * Takes one piece of a thrown weapon out of the character's hands and lays it down at `at`. The next weapon of the same
 * kind from the pack goes into the hand when `draw` is allowed. Mutates `state` and its (already cloned) token.
 */
export function throwItem(state: GameState, sceneId: string, tokenId: string, itemId: string, at: { x: number; y: number }, newId: () => string, draw: boolean): { drew: boolean } {
  const t = state.tokens[tokenId];
  const item = t?.inventory.find((i) => i.id === itemId);
  if (!t || !item) return { drew: false };
  const slot = (Object.entries(t.equipment?.slots ?? {}).find(([, id]) => id === itemId)?.[0] ?? undefined) as EquipSlot | undefined;
  const stack = item.quantity > 1;
  const gone: Item = stack ? { ...structuredClone(item), id: newId(), quantity: 1 } : structuredClone(item);
  let drew = false;
  if (stack) item.quantity -= 1;
  else {
    t.inventory = t.inventory.filter((i) => i.id !== itemId);
    if (slot && t.equipment) {
      const slots = { ...t.equipment.slots };
      delete slots[slot];
      t.equipment = { ...t.equipment, slots };
      const worn = new Set(Object.values(slots));
      const next = draw ? t.inventory.find((i) => i.equip?.kind === 'weapon' && !worn.has(i.id) && i.name === item.name) : undefined;
      if (next) drew = !equipItem(t, next.id, slot);
    }
  }
  put(state, sceneId, [...groundItems(state, sceneId), { id: newId(), item: gone, x: at.x, y: at.y, owner: tokenId, ...(slot ? { slot } : {}) }]);
  return { drew };
}

/** Puts an item from the ground into a character's inventory – back into the hand it was thrown from when that is free. */
export function takeGroundItem(state: GameState, sceneId: string, groundId: string, t: Token): { name: string; inHand: boolean } | null {
  const g = groundItems(state, sceneId).find((x) => x.id === groundId);
  if (!g) return null;
  put(state, sceneId, groundItems(state, sceneId).filter((x) => x.id !== groundId));
  const pile = t.inventory.find((i) => i.name === g.item.name && i.baseId === g.item.baseId && i.quantity > 1 && !i.uniqueId && !g.item.uniqueId && !(i.mods?.length) && !(g.item.mods?.length));
  if (pile) { pile.quantity += g.item.quantity; return { name: g.item.name, inHand: false }; }
  t.inventory = [...t.inventory, structuredClone(g.item)];
  materializeInventory(t);
  const slot = g.owner === t.id ? g.slot : undefined;
  const inHand = !!slot && !t.equipment?.slots[slot] && !equipItem(t, g.item.id, slot);
  return { name: g.item.name, inHand };
}
