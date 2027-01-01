/**
 * APEX 4.2 – travelling merchants out of the box. One click: the kind of trader decides what lies on the carpet, the level of the party how
 * good it is, what the heroes wear and shoot what fits them; prices follow the reference values with a little haggling, the purse
 * grows with the level. The GM can add or change anything afterwards.
 */
import type { GameState, Item, Token } from '../types.js';
import { ammoOf } from '../ammunition.js';
import { ARTIFACTS } from './artifacts.js';
import { BASE_ITEMS, baseItem, type BaseItem } from './bases.js';
import { canRollMods, seededRng } from './generate.js';
import { createItem } from './instance.js';
import { uniqueItem } from './loot.js';
import { itemValue, MERCHANT_LIMITS, plainWorth, type MerchantStock } from './merchant.js';

export type TradeId = 'wanderer' | 'smith' | 'alchemist' | 'arcanist' | 'hunter' | 'shade';
export const TRADE_IDS: TradeId[] = ['wanderer', 'smith', 'alchemist', 'arcanist', 'hunter', 'shade'];
export const TRADES: Record<TradeId, { label: string; icon: string; text: string; names: string[]; /** gold on hand and what it pays, against the usual */ purse: number; pays: number; /** dearer or cheaper than the reference */ markup: number }> = {
  wanderer: { label: 'Wandering trader', icon: '🦙', text: 'A bit of everything: potions, travel gear, ammunition, one or two good pieces.', names: ['Aurelio the Wanderer', 'Tamsin Farroad', 'Old Beniko', 'Marcellus Dusthem'], purse: 1, pays: 50, markup: 1 },
  smith: { label: 'Armourer', icon: '⚒', text: 'Weapons and armour, among them pieces that fit what your heroes carry.', names: ['Brunhild Anvilsong', 'Durgan Coalbeard', 'Vulca of the Red Forge', 'Tiberius Ironhand'], purse: 1.4, pays: 55, markup: 1.05 },
  alchemist: { label: 'Alchemist', icon: '⚗', text: 'Healing potions for the whole party, flasks to throw, herbs and embers.', names: ['Mother Sallow', 'Ysolde Greenflask', 'Pellin Quicksilver', 'Doctor Verbena'], purse: 0.8, pays: 40, markup: 1 },
  arcanist: { label: 'Dealer in the arcane', icon: '🔮', text: 'Orbs, fragments, wands and robes – and artifacts, from the levels on that can bear them.', names: ['Ismeril Nightglass', 'Zaharan of the Seven Seals', 'The Violet Magpie', 'Orontes the Curious'], purse: 1.6, pays: 45, markup: 1.15 },
  hunter: { label: 'Fletcher & trapper', icon: '🏹', text: 'Bows, arrows and bolts in quantity, leather, hoods, boots, rope and rations.', names: ['Wren Longstride', 'Rook Thornfield', 'Sorrel Fenwalker', 'Hedda Swiftarrow'], purse: 0.8, pays: 50, markup: 0.95 },
  shade: { label: 'Dealer in the shadows', icon: '🗡', text: 'Daggers, poisons, rings nobody asks about, unidentified finds at a discount. Buys well, sells dear.', names: ['Nobody in Particular', 'The Lady with the Lamp', 'Quill', 'Seven-Coin Sable'], purse: 1.2, pays: 65, markup: 1.2 },
};

type Rng = () => number;
interface Want { base?: string; art?: string; n?: number; rarity?: 'normal' | 'magic' | 'rare'; hidden?: boolean }
const pick = <T,>(rng: Rng, l: T[]): T => l[Math.floor(rng() * l.length) % l.length];
const some = <T,>(rng: Rng, l: T[], n: number): T[] => { const rest = [...l], out: T[] = []; while (out.length < n && rest.length) out.push(...rest.splice(Math.floor(rng() * rest.length) % rest.length, 1)); return out; };
/** What a party of this level typically has in its purse is about what a merchant can pay out. */
export const purseFor = (level: number) => Math.round((90 + 55 * level ** 1.75) / 10) * 10;
const ART_PRICE: Record<string, [number, number]> = { uncommon: [250, 500], rare: [1800, 4500], 'very rare': [9000, 18000], legendary: [40000, 60000] };
/** Artifacts appear from these levels on. */
const ART_LEVEL: Record<string, number> = { uncommon: 3, rare: 6, 'very rare': 11 };

export function rollTrader(state: Pick<GameState, 'tokens' | 'party' | 'day'>, kind: TradeId, seed: number): { name: string; gold: number; buyRate: number; stock: MerchantStock[] } {
  const rng = seededRng(seed), T = TRADES[kind], level = Math.max(1, Math.min(20, state.party?.level ?? 1)), ilvl = Math.max(1, Math.min(26, level + (rng() > 0.6 ? 1 : 0))), heroes = Object.values(state.tokens).filter((t): t is Token => t.kind === 'player'), team = Math.max(1, heroes.length);
  const worn = heroes.flatMap((h) => Object.values(h.equipment?.slots ?? {}).flatMap((id) => { const i = h.inventory.find((x) => x.id === id); return i?.baseId ? [i.baseId] : []; })), bases = worn.flatMap((id) => baseItem(id) ?? []), ok = (b: BaseItem) => (b.dropLevel ?? 1) <= ilvl && (b.price ?? 0) <= 60 + 90 * level ** 1.4;
  const cat = (re: RegExp, f: (b: BaseItem) => boolean = () => true) => BASE_ITEMS.filter((b) => re.test(b.category) && ok(b) && f(b)).map((b) => b.id), grade = (up = 0): Want['rarity'] => { const x = rng() + up; return level >= 4 && x > 0.86 ? 'rare' : x > 0.42 ? 'magic' : 'normal'; };
  // what fits the heroes: the same kind of weapon and armour, better
  const theirs = (re: RegExp, n: number): Want[] => some(rng, [...new Set(bases.filter((b) => re.test(b.category) && canRollMods(b)).map((b) => b.id))], n).map((base) => ({ base, rarity: level >= 4 && rng() > 0.55 ? 'rare' : 'magic' }));
  const shots = (n: number): Want[] => { const kinds = [...new Set(bases.flatMap((b) => { const a = ammoOf(b.name); return a ? [a.label] : []; }))], all: Record<string, string> = { arrows: 'srd-arrow', bolts: 'srd-crossbow-bolt', 'sling bullets': 'srd-sling-bullet', needles: 'srd-blowgun-needle' }, ids = kinds.length ? kinds.flatMap((k) => all[k] ?? []) : ['srd-arrow', 'srd-crossbow-bolt']; return (ids.length ? ids : ['srd-arrow']).map((base) => ({ base, n })); };
  const potions = (per: number): Want[] => [{ base: 'srd-potion-of-healing', n: Math.max(2, Math.round(team * per)) }, ...(level >= 4 ? [{ base: 'srd-potion-of-greater-healing', n: Math.max(1, Math.round(team * per * 0.6)) }] : []), ...(level >= 9 ? [{ base: 'srd-potion-of-superior-healing', n: Math.max(1, Math.round(per)) }] : []), ...(level >= 14 ? [{ base: 'srd-potion-of-supreme-healing', n: 1 }] : [])];
  const arts = (n: number, chance: number): Want[] => some(rng, ARTIFACTS.filter((a) => level >= (ART_LEVEL[a.artifact ?? ''] ?? 99)), n).filter(() => rng() < chance).map((a) => ({ art: a.id }));
  const plain = (ids: string[], n = 1): Want[] => ids.map((base) => ({ base, n })), good = (ids: string[], n: number, up = 0): Want[] => some(rng, ids.filter((id) => canRollMods(baseItem(id)!)), n).map((base) => { const r = grade(up); return { base, rarity: r === 'normal' && !/^(weapon|armor|shield|focus)$/.test(baseItem(base)!.category) ? 'magic' as const : r }; });
  const ACC = /^(ring|amulet|cloak|belt|gloves|boots|head|shoulders)$/, LIGHT = /leather|scout|shadow|soft|runner|hood|cloak|bracer/;
  const list: Want[] = ({
    wanderer: () => [...potions(1), ...shots(20), ...plain(some(rng, ['srd-rope-hempen-50-feet', 'srd-torch', 'srd-crowbar', 'srd-lantern-hooded', 'srd-waterskin', 'apex-climbing-rope'], 4), 3), { base: 'srd-rations-1-day', n: 6 }, { base: 'srd-bedroll', n: 1 }, ...some(rng, ['apex-dried-fruit-and-nuts', 'apex-smoked-venison', 'apex-hearty-stew', 'apex-honey-cakes', 'apex-elven-waybread', 'apex-feast-of-the-road'], 2).map((base) => ({ base, n: 2 })), ...good(['apex-wool-bedroll', 'apex-ranger-swag', 'apex-down-sleeping-bag'].filter((id) => (baseItem(id)!.dropLevel ?? 1) <= ilvl), 1, 0.15), { base: 'srd-healer-s-kit', n: 2 }, ...theirs(/weapon|armor|shield/, 1), ...good(cat(/^(weapon|armor|shield)$/), 2), ...good(cat(ACC), 3, 0.15), ...arts(1, 0.35)],
    smith: () => [...theirs(/weapon/, 2), ...theirs(/armor|shield/, 2), ...good(cat(/^weapon$/), 4), ...good(cat(/^armor$/), 2), ...good(cat(/^shield$/), 1), ...good(cat(/^(head|gloves|boots|shoulders)$/, (b) => /iron|legion|plate|lamellar|montef|galea|manica|ring|praet|spik/.test(b.id)), 3), { base: 'orb-scrap', n: 12 }, { base: 'orb-tempering', n: 1 }],
    alchemist: () => [...potions(1.8), { base: 'srd-alchemist-s-fire-flask', n: 3 }, { base: 'srd-acid-vial', n: 3 }, { base: 'srd-holy-water-flask', n: 2 }, { base: 'srd-healer-s-kit', n: 3 }, { base: 'orb-herb', n: 15 }, { base: 'orb-ember', n: 6 }, { base: 'orb-resin', n: 8 }, ...good(cat(/^amulet$|^belt$/), 1, 0.2)],
    arcanist: () => [{ base: 'orb-seal', n: 4 }, { base: 'orb-orb', n: 3 }, { base: 'orb-augment', n: 2 }, { base: 'orb-upheaval', n: 2 }, { base: 'orb-cleansing', n: 1 }, ...(level >= 5 ? [{ base: 'orb-perfection', n: 1 }] : []), ...(level >= 8 ? [{ base: 'orb-ascend', n: 1 }] : []), { base: 'orb-fragment', n: 20 }, ...good(cat(/^focus$/), 2, 0.3), ...good(cat(/.*/, (b) => /acolyte|runewoven|archmage|silk/.test(b.id)), 3, 0.25), ...good(cat(/^(ring|amulet)$/), 2, 0.3), ...arts(3, 0.85)],
    hunter: () => [...shots(40), { base: 'apex-fire-arrow', n: 5 }, { base: 'apex-frost-bolt', n: 5 }, ...good(cat(/^weapon$/, (b) => /bow|sling|blowgun|spear|javelin|handaxe/.test(b.id)), 4, 0.1), ...good(cat(/^(armor|head|gloves|boots|shoulders|cloak)$/, (b) => LIGHT.test(b.id)), 5, 0.1), ...plain(['srd-rope-hempen-50-feet'], 1), ...plain(['srd-rations-1-day', 'apex-smoked-venison'], 5), { base: 'srd-bedroll', n: 1 }, ...good(['apex-wool-bedroll', 'apex-ranger-swag'].filter((id) => (baseItem(id)!.dropLevel ?? 1) <= ilvl), 1, 0.2), { base: 'srd-potion-of-healing', n: 2 }],
    shade: () => [...good(cat(/^weapon$/, (b) => /dagger|rapier|shortsword|hand-crossbow|whip|dart/.test(b.id)), 3, 0.25), ...good(cat(/^(ring|amulet|cloak|gloves|boots)$/), 4, 0.3).map((w): Want => (w.rarity !== 'normal' && rng() > 0.45 ? { ...w, hidden: true } : w)), { base: 'srd-thieves-tools' }, { base: 'srd-acid-vial', n: 2 }, { base: 'orb-seal', n: 2 }, ...shots(15), { base: 'srd-potion-of-healing', n: 2 }, ...arts(2, 0.5)],
  } satisfies Record<TradeId, () => Want[]>)[kind]();
  const seen = new Set<string>(), stock: MerchantStock[] = [], round = (n: number) => (n >= 1000 ? Math.round(n / 50) * 50 : n >= 200 ? Math.round(n / 10) * 10 : n >= 50 ? Math.round(n / 5) * 5 : Math.max(1, Math.round(n)));
  for (const w of list) {
    if (stock.length >= MERCHANT_LIMITS.stock - 4) break; const id = `tr-${seed.toString(36)}-${stock.length}`, key = `${w.base ?? w.art}:${w.n ?? 1}:${w.rarity ?? ''}`; if ((w.n || w.art) && seen.has(key)) continue; seen.add(key);
    let item: Item | null, worth: number;
    if (w.art) { item = uniqueItem(id, w.art, state.day); const [lo, hi] = ART_PRICE[ARTIFACTS.find((a) => a.id === w.art)?.artifact ?? 'uncommon'] ?? ART_PRICE.uncommon; worth = lo + rng() * (hi - lo); }
    else { const base = baseItem(w.base); if (!base) continue; item = createItem(base, { id, rarity: canRollMods(base) ? w.rarity ?? 'normal' : 'normal', itemLevel: ilvl, rng, identified: !w.hidden, quantity: w.n ?? 1, source: { kind: 'merchant', label: T.label, day: state.day } }); if (item.identified === false) item.name = base.name;
      // modifiers are worth more on a higher level; what nobody has looked at yet is cheaper
      worth = item.rarity && item.rarity !== 'normal' ? itemValue(item) ?? 1 : base.equip ? plainWorth(base.price ?? 1) : base.price ?? 1; if (w.hidden) worth *= 0.6; }
    // small things go by the bundle, not one by one for a whole gold piece
    const lot = !w.art && worth < 0.5 && (w.n ?? 1) >= 10 ? 10 : 1; if (lot > 1) worth = Math.max(1, worth * lot);
    if (!item) continue; item.history = [{ day: state.day, text: `Brought by a ${T.label.toLowerCase()}` }];
    stock.push({ id, item, price: Math.min(MERCHANT_LIMITS.price, round(worth * T.markup * (0.9 + rng() * 0.22))), currency: 'gold', rolled: true, ...(lot > 1 ? { lot } : {}) });
  }
  return { name: pick(rng, T.names), gold: Math.min(MERCHANT_LIMITS.gold, round(purseFor(level) * T.purse * (0.85 + rng() * 0.3))), buyRate: T.pays, stock };
}
