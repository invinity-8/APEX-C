/**
 * APEX 4.8 – what a long rest takes: something to lie on and something to eat. The bedding stays (and can carry modifiers of
 * its own), the meal is eaten. Better things make the night shorter and the morning a little better – never much.
 */
import { modifier } from './items/modifiers.js';
import type { Item, Token } from './types.js';

export interface RestBonus { /** the sleep is over so much sooner (%) */ fast: number; /** temporary hit points in the morning */ temp: number; /** Hit Dice that come back on top */ dice: number }
const B = (fast: number, temp: number, dice = 0): RestBonus => ({ fast, temp, dice });
/** Bedding by base item, worst first. */
export const BEDDING: Record<string, RestBonus> = { 'srd-bedroll': B(0, 0), 'apex-wool-bedroll': B(10, 0), 'apex-ranger-swag': B(15, 2), 'apex-down-sleeping-bag': B(25, 4), 'apex-silken-camp-bed': B(35, 6, 1) };
/** Meals by base item, plainest first. */
export const MEALS: Record<string, RestBonus> = { 'srd-rations-1-day': B(0, 0), 'apex-dried-fruit-and-nuts': B(5, 0), 'apex-smoked-venison': B(0, 2), 'apex-hearty-stew': B(0, 1, 1), 'apex-honey-cakes': B(10, 2), 'apex-elven-waybread': B(10, 3, 1), 'apex-feast-of-the-road': B(5, 5, 1), 'apex-banquet-of-heroes': B(10, 8, 2) };
export const REST_CAPS: RestBonus = { fast: 60, temp: 20, dice: 4 };

const named = (i: Pick<Item, 'name' | 'baseId'>, re: RegExp, id: string) => i.baseId ?? (re.test(i.name) ? id : '');
export const beddingOf = (i: Pick<Item, 'name' | 'baseId' | 'mods' | 'identified'>): RestBonus | null => {
  const own = BEDDING[named(i, /^bedroll/i, 'srd-bedroll')]; if (!own) return null; const out = { ...own };
  if (i.identified !== false) for (const m of i.mods ?? []) { const e = modifier(m.modId)?.effect; if (e?.type !== 'power') continue; if (e.power === 'restFast') out.fast += m.value; if (e.power === 'restTemp') out.temp += m.value; if (e.power === 'restDice') out.dice += m.value; }
  return out;
};
export const mealOf = (i: Pick<Item, 'name' | 'baseId'>): RestBonus | null => MEALS[named(i, /^rations/i, 'srd-rations-1-day')] ?? null;
const worth = (b: RestBonus) => b.fast / 5 + b.temp + b.dice * 2;
export const sumRest = (...l: Array<RestBonus | null | undefined>): RestBonus => { const n = (k: keyof RestBonus) => Math.min(REST_CAPS[k], l.reduce((x, b) => x + (b?.[k] ?? 0), 0)); return { fast: n('fast'), temp: n('temp'), dice: n('dice') }; };
export const restWords = (b: RestBonus): string => [b.fast ? `${b.fast} % shorter sleep` : '', b.temp ? `+${b.temp} temporary HP in the morning` : '', b.dice ? `+${b.dice} Hit ${b.dice > 1 ? 'Dice' : 'Die'} back` : ''].filter(Boolean).join(' · ') || 'does the job';

type Who = Pick<Token, 'inventory'> & { stash?: Item[]; quick?: Quick };
/** Everything at hand for the night: the pack, and the chest when one is at home. Best bedding first, plainest meal first. */
export const restThings = (t: Who): { beds: Item[]; meals: Item[] } => { const all = [...t.inventory, ...(t.stash ?? [])].filter((i) => i.quantity > 0); return { beds: all.filter(beddingOf).sort((a, b) => worth(beddingOf(b)!) - worth(beddingOf(a)!)), meals: all.filter(mealOf).sort((a, b) => worth(mealOf(a)!) - worth(mealOf(b)!)) }; };
/** What was asked for, else what lies in the slots, else the best bedding and the plainest meal. */
export function chooseKit(t: Who, want: { bed?: unknown; food?: unknown } = {}): { bed: Item; food: Item } | { missing: string } {
  const { beds, meals } = restThings(t), bed = beds.find((i) => i.id === want.bed) ?? beds.find((i) => i.id === t.quick?.bed) ?? beds[0], food = meals.find((i) => i.id === want.food) ?? meals.find((i) => i.name === t.quick?.food) ?? meals[0];
  return bed && food ? { bed, food } : { missing: !bed && !food ? 'bedding and something to eat' : bed ? 'something to eat' : 'bedding' };
}

// ---------------------------------------------------------------- the quick slots
/** What lies ready: three potions (by name, they come in piles), which of them the button drinks, and what one sleeps and eats with. */
export interface Quick { potions?: Array<string | null>; use?: number; bed?: string; food?: string }
export const POTION_SLOTS = 3;
export type QuickSlot = 'p0' | 'p1' | 'p2' | 'bed' | 'food';
export const QUICK_SLOTS: QuickSlot[] = ['p0', 'p1', 'p2', 'bed', 'food'];
/** The three potions at hand; whoever has never chosen finds the kinds they carry, the weakest first. */
export function potionSlots(t: { inventory: Item[]; quick?: Quick }, heals: (i: Item) => boolean): Array<string | null> { const l = t.quick?.potions ?? [...new Set([...t.inventory].filter(heals).sort((a, b) => strength(a) - strength(b)).map((i) => i.name))]; return Array.from({ length: POTION_SLOTS }, (_, i) => l[i] ?? null); }
const strength = (i: Item) => ['Potion of Healing', 'Potion of Greater Healing', 'Potion of Superior Healing', 'Potion of Supreme Healing'].indexOf(i.name);
/** Puts a thing into a slot (null: takes it out). Returns what is wrong, or null. Mutates the token. */
export function setQuick(t: Pick<Token, 'inventory'> & { quick?: Quick }, slot: QuickSlot, item: Item | null, heals: (i: Item) => boolean): string | null {
  const q: Quick = { ...(t.quick ?? {}) };
  if (slot === 'bed') { if (item && !beddingOf(item)) return 'That is nothing to sleep on.'; if (item) q.bed = item.id; else delete q.bed; }
  else if (slot === 'food') { if (item && !mealOf(item)) return 'That is nothing to eat.'; if (item) q.food = item.name; else delete q.food; }
  else { const n = Number(slot[1]), l = potionSlots(t, heals); if (item && !heals(item)) return 'Only healing potions belong here.'; const was = item ? l.indexOf(item.name) : -1; if (was >= 0) l[was] = l[n]; l[n] = item?.name ?? null; q.potions = l; if (item && !l[q.use ?? 0]) q.use = n; }
  t.quick = q; return null;
}
