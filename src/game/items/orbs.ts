/**
 * APEX 3.6 – orbs are things. They drop one by one, lie in the backpack as stacks, can be handed on, and are used by
 * clicking them and then the item. “Store all” puts them into the case of materials (`token.currency`), where they weigh
 * nothing and take no room; from there they work exactly the same. Gold stays a purse of coins.
 */
import type { Item, Token } from '../types.js';
import { baseItem } from './bases.js';
import { CURRENCIES, MAX_CURRENCY, balanceOf, type CurrencyId } from './currency.js';
import { addMods, addableMods, canRollMods, randInt, type Rng } from './generate.js';
import { modifier, rollInfo } from './modifiers.js';

export const ORB_IDS: CurrencyId[] = ['seal', 'augment', 'ascend', 'orb', 'upheaval', 'perfection', 'tempering', 'cleansing', 'fragment', 'scrap', 'resin', 'herb', 'ember'];
/** Only for making things – nothing to click onto an item. */
export const isMaterial = (id: CurrencyId | null) => id === 'fragment' || id === 'scrap' || id === 'resin' || id === 'herb' || id === 'ember';
export const ORB_STACK = 999;
type Purse = Pick<Token, 'currency'> & { inventory?: Item[] };
export const orbOf = (i: Pick<Item, 'baseId'>): CurrencyId | null => { const id = i.baseId?.startsWith('orb-') ? (i.baseId.slice(4) as CurrencyId) : null; return id && ORB_IDS.includes(id) ? id : null; };
const inBag = (t: Purse, id: CurrencyId) => (t.inventory ?? []).reduce((n, i) => n + (orbOf(i) === id ? i.quantity : 0), 0);
/** Orbs in the case and in the backpack together. */
export const haveOrbs = (t: Purse, id: CurrencyId) => balanceOf(t, id) + (id === 'gold' ? 0 : inBag(t, id));
export function orbItem(id: CurrencyId, quantity: number, key: string): Item {
  return { id: key, baseId: `orb-${id}`, name: CURRENCIES[id].name, kind: 'misc', description: CURRENCIES[id].purpose, quantity, rev: 0 };
}
const bump = (t: Token, id: CurrencyId, value: number) => { t.currency = { ...(t.currency ?? {}), [id]: Math.max(0, Math.min(MAX_CURRENCY, value)) }; t.currencyRev = (t.currencyRev ?? 0) + 1; };

/** Found orbs go onto a stack in the backpack (gold into the purse; no room: into the case). Mutates. */
export function addOrbs(t: Token, id: CurrencyId, n: number, key: string, room = 300): void {
  if (n <= 0) return;
  if (id === 'gold') { bump(t, 'gold', balanceOf(t, 'gold') + n); return; }
  const stack = t.inventory.find((i) => orbOf(i) === id && i.quantity < ORB_STACK), fit = stack ? Math.min(n, ORB_STACK - stack.quantity) : 0;
  if (stack) { stack.quantity += fit; stack.rev = (stack.rev ?? 0) + 1; }
  if (n === fit) return;
  if (t.inventory.length >= room || t.inventory.some((i) => i.id === key)) bump(t, id, balanceOf(t, id) + n - fit);
  else t.inventory.push({ ...orbItem(id, Math.min(ORB_STACK, n - fit), key), container: t.containers?.[0]?.id ?? t.inventory.find((i) => i.container)?.container });
}
/** Uses orbs up: first those in the backpack, then the case. Mutates; false = not enough. */
export function spendOrbs(t: Token, id: CurrencyId, n = 1): boolean {
  if (haveOrbs(t, id) < n) return false;
  let left = n;
  for (const i of t.inventory) if (left && orbOf(i) === id) { const k = Math.min(left, i.quantity); i.quantity -= k; i.rev = (i.rev ?? 0) + 1; left -= k; }
  t.inventory = t.inventory.filter((i) => !(orbOf(i) === id && i.quantity <= 0));
  bump(t, id, balanceOf(t, id) - left); return true;
}
/** Everything into the case. Returns how many. Mutates. */
export function storeOrbs(t: Token): number {
  let n = 0; for (const i of t.inventory) { const id = orbOf(i); if (id) { n += i.quantity; bump(t, id, balanceOf(t, id) + i.quantity); } }
  t.inventory = t.inventory.filter((i) => !orbOf(i)); return n;
}

// ---------------------------------------------------------------- what the newer orbs do
export type NewOrb = 'upheaval' | 'perfection' | 'tempering' | 'cleansing';
export const NEW_ORBS: NewOrb[] = ['upheaval', 'perfection', 'tempering', 'cleansing'];
/** The next better tier of a modifier the item level allows. */
const better = (m: { modId: string; tier: number; value: number }, ilvl: number) => { const d = modifier(m.modId); if (!d || d.flavor) return null; const at = d.tiers.length - rollInfo(d, m).rank, x = d.tiers[at + 1]; return x && x.ilvl <= ilvl ? x : null; };
/** Why an orb cannot be used on an item, or null. */
export function orbProblem(orb: NewOrb, item: Item): string | null {
  const base = baseItem(item.baseId), name = CURRENCIES[orb].name;
  if (!item.rarity || !base || !canRollMods(base)) return `${name}: only equipment with modifiers.`;
  if (item.identified === false) return 'Identify this item first.';
  if (item.rarity !== 'magic' && item.rarity !== 'rare') return item.rarity === 'unique' ? 'Unique items cannot be changed.' : 'This item has no modifiers.';
  const mods = item.mods ?? [], ilvl = item.itemLevel ?? 1; if (!mods.length) return 'This item has no modifiers.';
  if (orb === 'perfection' && !mods.some((m) => { const d = modifier(m.modId); if (!d) return false; const r = rollInfo(d, m); return r.max > r.min; })) return 'None of its modifiers has a range to reroll.';
  if (orb === 'tempering' && !mods.some((m) => better(m, ilvl))) return `Every modifier already has the best tier for item level ${ilvl}.`;
  return null;
}
/** Applies one of the newer orbs to an item (already checked). Mutates; returns what happened. */
export function applyOrb(orb: NewOrb, item: Item, rng: Rng): string {
  const base = baseItem(item.baseId)!, mods = [...(item.mods ?? [])], ilvl = item.itemLevel ?? 1, rarity = item.rarity as 'magic' | 'rare', label = (m: { modId: string }) => modifier(m.modId)?.name ?? 'a modifier';
  if (orb === 'cleansing') { item.mods = []; item.rarity = 'normal'; item.name = base.name; return 'all modifiers washed away'; }
  if (orb === 'perfection') { item.mods = mods.map((m) => { const d = modifier(m.modId); if (!d) return m; const r = rollInfo(d, m), top = d.tiers[d.tiers.length - r.rank]; return { ...m, value: randInt(rng, top.min, top.max) }; }); return 'every value rolled again within its tier'; }
  if (orb === 'tempering') { const can = mods.filter((m) => better(m, ilvl)), m = can[Math.floor(rng() * can.length) % can.length], x = better(m, ilvl)!; item.mods = mods.map((y) => (y === m ? { ...y, tier: x.tier, value: randInt(rng, x.min, x.max) } : y)); return `“${label(m)}” rose one tier`; }
  const out = mods.splice(Math.floor(rng() * mods.length) % mods.length, 1)[0], pool = addableMods(base, rarity, ilvl, mods).filter((d) => d.id !== out.modId);
  let next = addMods(base, rarity, ilvl, mods, 1, rng); for (let i = 0; i < 6 && pool.length && next.some((m) => m.modId === out.modId); i++) next = addMods(base, rarity, ilvl, mods, 1, rng);
  item.mods = next; return `“${label(out)}” gave way to “${label(next.find((m) => !mods.includes(m)) ?? out)}”`;
}
