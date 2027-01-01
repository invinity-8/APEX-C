/**
 * APEX 4.1 – the rune table. Three wheels of eight runes stand around a bowl; the right three runes (in any order) call a
 * recipe. Trying an unknown combination costs one Arcane Fragment, and what turned out to be empty is remembered. A found
 * recipe goes into the character's book and can be made as often as the materials last; the more often it was made, the
 * less it costs. What the table makes is certain – that is why its orbs cost more than what luck gives on average; the Orb of
 * Ascension cannot be made. Pure rules; the commands are in loot.ts.
 */
import type { Item, Token } from '../types.js';
import { baseItem } from './bases.js';
import { CURRENCIES, type CurrencyId } from './currency.js';
import { addOrbs, haveOrbs, spendOrbs } from './orbs.js';

export type RuneId = 'ash' | 'frost' | 'thorn' | 'root' | 'star' | 'blood' | 'iron' | 'veil';
/** The path of each rune in a 24 × 24 field (own signs). */
export const RUNES: Array<{ id: RuneId; name: string; path: string; color: string }> = [
  { id: 'ash', name: 'Ash', path: 'M12 3V21M12 8L18 4M12 8L6 4M7 21H17', color: '#f0853a' },
  { id: 'frost', name: 'Frost', path: 'M12 3V21M4 7.500L20 16.500M20 7.500L4 16.500', color: '#8fd4f5' },
  { id: 'thorn', name: 'Thorn', path: 'M8 3V21M8 7L17 12L8 17', color: '#9ec45a' },
  { id: 'root', name: 'Root', path: 'M12 3V12M12 12L5 21M12 12L19 21M12 12V21', color: '#b98a55' },
  { id: 'star', name: 'Star', path: 'M12 3L15 12L12 21L9 12ZM3 12H21', color: '#f3dc7a' },
  { id: 'blood', name: 'Blood', path: 'M12 3L18 13Q18 20 12 20Q6 20 6 13ZM12 12V16', color: '#e0504a' },
  { id: 'iron', name: 'Iron', path: 'M6 4H18M12 4V20M6 20H18M8 12H16', color: '#b9c2cc' },
  { id: 'veil', name: 'Veil', path: 'M4 12Q12 3 20 12Q12 21 4 12ZM12 9.500V14.500', color: '#b795ee' },
];
export const RUNE_IDS = RUNES.map((r) => r.id);

export type Mat = 'fragment' | 'scrap' | 'resin' | 'herb' | 'ember';
export const MATERIALS: Mat[] = ['fragment', 'scrap', 'resin', 'herb', 'ember'];
/** Where a material comes from (shown at the table). */
export const MAT_SOURCE: Record<Mat, string> = {
  fragment: 'Salvage Magic and Rare equipment, enemies’ broken gear, the Obelisk.',
  scrap: 'Salvage Normal equipment, broken gear after a fight, smashed metal and furniture.',
  resin: 'Fell trees; smash barrels, crates and wooden things.',
  herb: 'Search bushes, flowers and mushrooms on the map; every long rest brings a few.',
  ember: 'Put out fires and search braziers; elementals and fiends leave it behind; the Obelisk.',
};
export interface Recipe { id: string; runes: [RuneId, RuneId, RuneId]; /** made per go */ makes: { base?: string; orb?: CurrencyId; n: number }; cost: Partial<Record<Mat, number>>; group: 'Ammunition' | 'Potions & flasks' | 'Supplies' | 'Orbs & seals' }
const R = (id: string, runes: string, makes: Recipe['makes'], group: Recipe['group'], cost: Recipe['cost']): Recipe => ({ id, runes: runes.split(' ') as Recipe['runes'], makes, group, cost });
export const RECIPES: Recipe[] = [
  R('arrow', 'iron root thorn', { base: 'srd-arrow', n: 10 }, 'Ammunition', { fragment: 1, scrap: 1, resin: 1 }),
  R('bolt', 'iron iron root', { base: 'srd-crossbow-bolt', n: 10 }, 'Ammunition', { fragment: 1, scrap: 2, resin: 1 }),
  R('bullet', 'iron iron iron', { base: 'srd-sling-bullet', n: 10 }, 'Ammunition', { fragment: 1, scrap: 2 }),
  R('needle', 'thorn thorn thorn', { base: 'srd-blowgun-needle', n: 10 }, 'Ammunition', { fragment: 1, scrap: 1 }),
  R('fire-arrow', 'ash root thorn', { base: 'apex-fire-arrow', n: 5 }, 'Ammunition', { fragment: 3, resin: 2, ember: 2 }),
  R('frost-bolt', 'frost iron root', { base: 'apex-frost-bolt', n: 5 }, 'Ammunition', { fragment: 3, scrap: 2, herb: 2 }),
  R('healing', 'blood root root', { base: 'srd-potion-of-healing', n: 1 }, 'Potions & flasks', { fragment: 2, herb: 3 }),
  R('healing-2', 'blood blood root', { base: 'srd-potion-of-greater-healing', n: 1 }, 'Potions & flasks', { fragment: 7, herb: 6 }),
  R('healing-3', 'blood blood star', { base: 'srd-potion-of-superior-healing', n: 1 }, 'Potions & flasks', { fragment: 20, herb: 12, resin: 3 }),
  R('healing-4', 'blood blood blood', { base: 'srd-potion-of-supreme-healing', n: 1 }, 'Potions & flasks', { fragment: 55, herb: 24, ember: 6 }),
  R('fire-flask', 'ash ash veil', { base: 'srd-alchemist-s-fire-flask', n: 1 }, 'Potions & flasks', { fragment: 2, resin: 1, ember: 2 }),
  R('acid', 'thorn thorn veil', { base: 'srd-acid-vial', n: 1 }, 'Potions & flasks', { fragment: 3, scrap: 1, herb: 2 }),
  R('holy-water', 'frost star star', { base: 'srd-holy-water-flask', n: 1 }, 'Potions & flasks', { fragment: 3, herb: 1, ember: 1 }),
  R('torch', 'ash root root', { base: 'srd-torch', n: 5 }, 'Supplies', { fragment: 1, resin: 2 }),
  R('rations', 'root root root', { base: 'srd-rations-1-day', n: 3 }, 'Supplies', { fragment: 1, herb: 2 }),
  R('healers-kit', 'blood root veil', { base: 'srd-healer-s-kit', n: 1 }, 'Supplies', { fragment: 2, herb: 4, resin: 1 }),
  R('lockpick', 'iron thorn veil', { base: 'apex-lockpick', n: 3 }, 'Supplies', { fragment: 1, scrap: 2 }),
  R('seal', 'star veil veil', { orb: 'seal', n: 1 }, 'Orbs & seals', { fragment: 2, resin: 1 }),
  R('renewal', 'star star veil', { orb: 'orb', n: 1 }, 'Orbs & seals', { fragment: 14, ember: 1 }),
  R('cleansing', 'frost star veil', { orb: 'cleansing', n: 1 }, 'Orbs & seals', { fragment: 20, herb: 4 }),
  R('upheaval', 'ash star thorn', { orb: 'upheaval', n: 1 }, 'Orbs & seals', { fragment: 26, ember: 4 }),
  R('augment', 'iron star star', { orb: 'augment', n: 1 }, 'Orbs & seals', { fragment: 30, scrap: 6 }),
  R('perfection', 'star star star', { orb: 'perfection', n: 1 }, 'Orbs & seals', { fragment: 36, scrap: 4, ember: 4 }),
  R('tempering', 'ash iron star', { orb: 'tempering', n: 1 }, 'Orbs & seals', { fragment: 80, scrap: 12, ember: 10 }),
];
const BY_ID = new Map(RECIPES.map((r) => [r.id, r]));
export const recipeById = (id: string) => BY_ID.get(id);
/** The order of the wheels does not matter. */
export const runeKey = (runes: readonly string[]) => [...runes].sort().join('+');
const BY_KEY = new Map(RECIPES.map((r) => [runeKey(r.runes), r]));
export const recipeOf = (runes: readonly string[]) => BY_KEY.get(runeKey(runes));
export const recipeName = (r: Recipe) => (r.makes.orb ? CURRENCIES[r.makes.orb].name : baseItem(r.makes.base)?.name ?? r.id);
/** Different combinations of eight runes on three wheels. */
export const COMBINATIONS = 120;

/** The book of one character. */
export interface CraftBook { known: Record<string, number>; empty: string[] }
export const bookOf = (t: Pick<Token, 'craft'>): CraftBook => t.craft ?? { known: {}, empty: [] };
/** Made so often → level 1–5; each level takes a tenth off the price. */
export const LEVELS = [0, 5, 15, 40, 100];
export const levelOf = (made: number) => LEVELS.filter((n) => made >= n).length;
/** Price of one go (at least 1 of everything it needs). */
export function costOf(r: Recipe, made: number, times = 1): Partial<Record<Mat, number>> {
  const k = 1 - 0.1 * (levelOf(made) - 1); return Object.fromEntries(Object.entries(r.cost).map(([m, n]) => [m, Math.max(times, Math.round(n! * k * times))]));
}
export const missing = (t: Parameters<typeof haveOrbs>[0], cost: Partial<Record<Mat, number>>): Mat[] => (Object.keys(cost) as Mat[]).filter((m) => haveOrbs(t, m) < cost[m]!);

export type TryResult = { ok: false; error: string } | { ok: true; found: Recipe | null; message: string };
/** Three runes are tried. Mutates the token. */
export function tryRunes(t: Token, runes: readonly RuneId[]): TryResult {
  const key = runeKey(runes), book = bookOf(t), r = BY_KEY.get(key);
  if (r && book.known[r.id] !== undefined) return { ok: false, error: `You know this one: ${recipeName(r)}.` };
  if (book.empty.includes(key)) return { ok: false, error: 'You already know that this is empty.' };
  if (!spendOrbs(t, 'fragment', 1)) return { ok: false, error: 'Trying costs 1 Arcane Fragment.' };
  t.craft = r ? { ...book, known: { ...book.known, [r.id]: 0 } } : { ...book, empty: [...book.empty, key] };
  return { ok: true, found: r ?? null, message: r ? `The runes answer: ${recipeName(r)}! It is in your recipe book now.` : 'Nothing happens. You remember that this is empty.' };
}
/** Makes a known recipe `times` times. Mutates the token. */
export function craft(t: Token, id: string, times: number, key: string): { ok: false; error: string } | { ok: true; message: string } {
  const r = BY_ID.get(id), book = bookOf(t); if (!r || book.known[id] === undefined) return { ok: false, error: 'This recipe is not in your book.' };
  const made = book.known[id], cost = costOf(r, made, times), lack = missing(t, cost); if (lack.length) return { ok: false, error: `Not enough: ${lack.map((m) => `${cost[m]} ${CURRENCIES[m].plural}`).join(', ')}.` };
  const n = r.makes.n * times, name = recipeName(r), base = baseItem(r.makes.base);
  if (!r.makes.orb && !base) return { ok: false, error: 'This cannot be made.' };
  const pile = base && t.inventory.find((i) => i.baseId === base.id && !i.bound && !i.locked && !i.equip);
  if (base && !pile && t.inventory.length >= 300) return { ok: false, error: 'The backpack is full.' };
  for (const m of Object.keys(cost) as Mat[]) spendOrbs(t, m, cost[m]!);
  if (r.makes.orb) addOrbs(t, r.makes.orb, n, key);
  else { const p = t.inventory.find((i) => i.id === pile?.id); if (p) { p.quantity += n; p.rev = (p.rev ?? 0) + 1; } else t.inventory.push({ id: key, name: base!.name, baseId: base!.id, kind: base!.category === 'consumable' ? 'consumable' : 'tool', description: base!.description ?? '', quantity: n, rev: 0, container: t.containers?.[0]?.id } as Item); }
  if (base?.ammo && t.ammoOut) t.ammoOut = t.ammoOut.filter((x) => x !== base.ammo);
  t.craft = { ...book, known: { ...book.known, [id]: made + times } };
  const up = levelOf(made + times) > levelOf(made); return { ok: true, message: `Made ${n > 1 ? `${n} × ` : ''}${name}.${up ? ` The recipe is level ${levelOf(made + times)} now and costs less.` : ''}` };
}

/** APEX 4.6 – a recipe (or the whole book) is shown to a friend: it stands in their book, too, at level 1. Mutates `to`. Returns what was new. */
export function teach(from: Pick<Token, 'craft'>, to: Token, id: string): Recipe[] {
  const mine = bookOf(from), book = bookOf(to), fresh = RECIPES.filter((r) => (id === 'all' || r.id === id) && mine.known[r.id] !== undefined && book.known[r.id] === undefined);
  if (fresh.length) to.craft = { ...book, known: { ...book.known, ...Object.fromEntries(fresh.map((r) => [r.id, 0])) } }; return fresh;
}

/** What a thing on the map leaves behind when it is broken, felled, searched or put out. */
export function matsOf(tileId: string, deed: string, rnd: () => number): Array<{ m: Mat; n: number }> {
  const two = () => 1 + Math.floor(rnd() * 2);
  if (deed === 'fell') return [{ m: 'resin', n: 1 + two() }];
  if (deed === 'douse') return [{ m: 'ember', n: 1 }];
  if (deed === 'search' && /bush|flower|fern|herb|mushroom|reed|vine|hedge|berry|moss|garden|crop|heather|lavender/.test(tileId)) return rnd() < 0.75 ? [{ m: 'herb', n: two() }] : [];
  if (deed === 'search' && /brazier|campfire|firepit|hearth|forge|fireplace|embers?/.test(tileId)) return rnd() < 0.6 ? [{ m: 'ember', n: 1 }] : [];
  if (deed === 'smash') return /iron|metal|anvil|cage|armou?r|weapon|forge|statue|lantern|chain|cannon|cart|wagon|machine|rail/.test(tileId) ? [{ m: 'scrap', n: 1 + two() }] : [{ m: 'resin', n: two() }, ...(rnd() < 0.35 ? [{ m: 'scrap' as const, n: 1 }] : [])];
  return [];
}
