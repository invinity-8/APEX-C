/**
 * APEX magical currency (APEX 0.6) – original names. Balances live on the character token
 * (`token.currency`) and only ever change through server-validated commands.
 */
export type CurrencyId = 'gold' | 'seal' | 'orb' | 'augment' | 'ascend' | 'fragment' | 'upheaval' | 'perfection' | 'tempering' | 'cleansing' | 'scrap' | 'resin' | 'herb' | 'ember';
/** APEX 0.7: Gold Pieces – the coin used at the GM Merchant – live in the same server-validated purse. */
export const CURRENCY_IDS: CurrencyId[] = ['gold', 'seal', 'orb', 'augment', 'ascend', 'fragment', 'upheaval', 'perfection', 'tempering', 'cleansing', 'scrap', 'resin', 'herb', 'ember'];
export const MAX_CURRENCY = 99999;

export const CURRENCIES: Record<CurrencyId, { name: string; plural: string; purpose: string; color: string }> = {
  gold: { name: 'Gold Piece', plural: 'Gold Pieces', purpose: 'Coin of the Empire – spent and earned at the merchant.', color: '#e3b341' },
  seal: { name: 'Seal of Revelation', plural: 'Seals of Revelation', purpose: 'Identifies one unidentified item.', color: '#e3c25b' },
  orb: { name: 'Orb of Renewal', plural: 'Orbs of Renewal', purpose: 'Rerolls every modifier of one identified Magic or Rare item.', color: '#7da2ff' },
  augment: { name: 'Orb of Augmentation', plural: 'Orbs of Augmentation', purpose: 'Adds one random eligible modifier to an identified Magic or Rare item with a free affix slot.', color: '#5fc6a8' },
  ascend: { name: 'Orb of Ascension', plural: 'Orbs of Ascension', purpose: 'Raises an identified item one rarity step (Normal → Magic → Rare), keeping its modifiers.', color: '#e08a4a' },
  upheaval: { name: 'Orb of Upheaval', plural: 'Orbs of Upheaval', purpose: 'Replaces one random modifier of a Magic or Rare item with another one.', color: '#d2574a' },
  perfection: { name: 'Orb of Perfection', plural: 'Orbs of Perfection', purpose: 'Rolls the values of all modifiers again – each within the range of its tier.', color: '#f2e6b0' },
  tempering: { name: 'Orb of Tempering', plural: 'Orbs of Tempering', purpose: 'Raises one random modifier by one tier, as far as the item level allows.', color: '#ff9a4a' },
  cleansing: { name: 'Orb of Cleansing', plural: 'Orbs of Cleansing', purpose: 'Washes all modifiers off a Magic or Rare item: it becomes a Normal one again.', color: '#bfe4ee' },
  // APEX 4.1 – materials of the rune table (crafting.ts)
  scrap: { name: 'Scrap', plural: 'Scrap', purpose: 'Bent metal, buckles and nails. From salvaged Normal equipment, broken gear and smashed things. For the rune table.', color: '#a9b2bb' },
  resin: { name: 'Resin', plural: 'Resin', purpose: 'Sticky amber resin. From felled trees and smashed wood. For the rune table.', color: '#d9902f' },
  herb: { name: 'Moonwort', plural: 'Moonwort', purpose: 'A pale herb that closes wounds. From searched bushes and flowers, and after a long rest. For the rune table.', color: '#8fc46a' },
  ember: { name: 'Everember', plural: 'Everembers', purpose: 'A coal that does not go out. From doused fires, braziers and the Obelisk. For the rune table.', color: '#f0703a' },
  fragment: { name: 'Arcane Fragment', plural: 'Arcane Fragments', purpose: 'Salvaged from equipment; combine them into orbs or use them at the rune table.', color: '#b48ce6' },
};

export const currencyLabel = (id: CurrencyId, n: number) => `${n} ${n === 1 ? CURRENCIES[id].name : CURRENCIES[id].plural}`;
export const balanceOf = (t: { currency?: Partial<Record<CurrencyId, number>> }, id: CurrencyId) => Math.max(0, Math.floor(t.currency?.[id] ?? 0));
