/**
 * APEX 3.0 – items lying on a battle map: a thrown weapon leaves the hand and lies where it was thrown until someone
 * picks it up (from the hex itself or a neighbouring one). Picking up is the free object interaction of the turn; a
 * second one costs the action (D&D 5e, “Use an Object”). Outside initiative it is free.
 */
import type { GameState, Item, Token } from './types.js';
import { bagItemCount, isBagOfHolding } from './items/holding.js';
import { equipItem, reconcileEquipment, type EquipSlot } from './equipment.js';
import { weaponGone, weaponHere } from './weaponsAway.js';
import { welcome } from './itemIds.js';
import { canMerge, INVENTORY_LIMITS, materializeInventory } from './inventory.js';

export interface GroundItem {
  id: string;
  item: Item;
  x: number;
  y: number;
  /** Whose weapon it is (it returns to that hand slot when its owner picks it up). */
  owner?: string;
  slot?: EquipSlot;
  /** APEX 4.0 – an enemy threw it. */
  foe?: string;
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
  weaponGone(t, item);
  put(state, sceneId, [...groundItems(state, sceneId), { id: newId(), item: gone, x: at.x, y: at.y, owner: tokenId, ...(slot ? { slot } : {}) }]);
  return { drew };
}

/** Why this item cannot leave the character; null when it can (APEX 3.1). `giving`: into somebody else's hands. */
export function keepReason(t: Token, item: Item, quantity: number, giving: boolean): string | null {
  if (item.locked) return 'The Game Master has restricted this item.';
  if (item.bound) return `${item.name} is bound to ${t.name}.`;
  if (giving && item.grant) return 'This bundle belongs to the purse.';
  if (isBagOfHolding(item) && bagItemCount(t, item)) return `Empty ${item.name} first – it still holds ${bagItemCount(t, item)} item(s).`;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > item.quantity) return 'Invalid quantity.';
  return null;
}
/** Takes `quantity` pieces out of the pack (and out of the hands). Mutates the token; the piece knows no container. */
function takeOut(t: Token, item: Item, quantity: number, newId: () => string): Item {
  const all = quantity >= item.quantity;
  const { container: _c, prevContainer: _p, ...rest } = structuredClone(item);
  if (all) { t.inventory = t.inventory.filter((i) => i !== item); reconcileEquipment(t); weaponGone(t, item); } else item.quantity -= quantity;
  return { ...rest, ...(all ? {} : { id: newId() }), quantity } as Item;
}
/** Lays an item down on the map: it belongs to nobody now, everybody can pick it up. */
export function dropItem(state: GameState, sceneId: string, tokenId: string, itemId: string, quantity: number, at: { x: number; y: number }, newId: () => string): string | { name: string } {
  const t = state.tokens[tokenId], item = t?.inventory.find((i) => i.id === itemId);
  if (!t || !item) return 'This item is no longer in the inventory.';
  const no = keepReason(t, item, quantity, false);
  if (no) return no;
  put(state, sceneId, [...groundItems(state, sceneId), { id: newId(), item: takeOut(t, item, quantity, newId), x: at.x, y: at.y }]);
  return { name: quantity > 1 ? `${quantity} × ${item.name}` : item.name };
}
/** Hands an item to another character (next to each other – the caller checks the distance). */
export function giveItem(state: GameState, from: string, to: string, itemId: string, quantity: number, newId: () => string): string | { name: string } {
  const t = state.tokens[from], other = state.tokens[to], item = t?.inventory.find((i) => i.id === itemId);
  if (!t || !item) return 'This item is no longer in the inventory.';
  if (!other || other === t) return 'Choose another character.';
  const no = keepReason(t, item, quantity, true);
  if (no) return no;
  if (other.inventory.length >= INVENTORY_LIMITS.items) return `${other.name} cannot carry more items.`;
  receive(other, takeOut(t, item, quantity, newId));
  return { name: quantity > 1 ? `${quantity} × ${item.name}` : item.name };
}
/** Into the pack, onto an equal stack when there is one. */
function receive(t: Token, arriving: Item): Item {
  const item = welcome(t, arriving);
  weaponHere(t, item);
  materializeInventory(t);
  const home = { ...item, container: t.containers?.[0]?.id } as Item;
  const pile = t.inventory.find((i) => canMerge({ ...home, container: i.container }, i, t.containers));
  if (pile) { pile.quantity += item.quantity; pile.rev = (pile.rev ?? 0) + 1; } else t.inventory = [...t.inventory, item];
  materializeInventory(t); return pile ?? item;
}

/** Puts an item from the ground into a character's inventory – back into the hand it was thrown from when that is free. */
export function takeGroundItem(state: GameState, sceneId: string, groundId: string, t: Token): { name: string; inHand: boolean } | null {
  const g = groundItems(state, sceneId).find((x) => x.id === groundId);
  if (!g) return null;
  put(state, sceneId, groundItems(state, sceneId).filter((x) => x.id !== groundId));
  const pile = t.inventory.find((i) => i.name === g.item.name && i.baseId === g.item.baseId && i.quantity > 1 && !i.uniqueId && !g.item.uniqueId && !(i.mods?.length) && !(g.item.mods?.length));
  if (pile) { pile.quantity += g.item.quantity; weaponHere(t, g.item); return { name: g.item.name, inHand: false }; }
  const got = receive(t, structuredClone(g.item));
  const slot = g.owner === t.id ? g.slot : undefined;
  const inHand = !!slot && !t.equipment?.slots[slot] && !equipItem(t, got.id, slot);
  return { name: g.item.name, inHand };
}
