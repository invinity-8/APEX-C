/**
 * APEX 3.6 – which picture on the sheets belongs to an item. The pictures are rendered from 3D models (dev/items3d.ts →
 * public/thumbs/items-tall.webp and items-small.webp; three looks per base: plain, fine, ornate – by rarity). Both the
 * renderer and the app use these lists, so an index always means the same thing. New items only ever go at the end.
 */
import type { Item } from '../../game/types';
import { BASE_ITEMS, baseItem } from '../../game/items/bases';
import { UNIQUES } from '../../game/items/uniques';
import { heightOf } from '../../game/bag';

export const LOOKS = 3, SHEET_COLS = 24;
const tall = (id: string) => { const b = baseItem(id); return !!b?.equip && heightOf({ kind: 'misc', equip: b.equip } as Item) === 2; };
/** Bases first (three looks each), then the uniques (one picture each). */
/** Not on the sheets: things that came after the last rendering (APEX 4.1); itemArt.ts draws them. */
const DRAWN = /^srd-(potion-of-(greater|superior|supreme)|alchemist|acid|holy-water|arrow$|crossbow-bolt|sling-bullet|blowgun-needle|mess-kit|tinder|tinker)|^apex-(lockpick$|fire-arrow|frost-bolt|climbing-rope|wand$|rune-rod|crystal-orb)|^orb-(scrap|resin|herb|ember)$/;
const list = (t: boolean) => [...BASE_ITEMS.filter((b) => !DRAWN.test(b.id) && tall(b.id) === t).flatMap((b) => Array.from({ length: LOOKS }, (_, q) => `${b.id}#${q}`)), ...UNIQUES.filter((u) => tall(u.baseId) === t).map((u) => u.id)];
export const TALL = list(true), SMALL = list(false);
const AT = new Map<string, { sheet: 'tall' | 'small'; i: number }>([...TALL.map((id, i) => [id, { sheet: 'tall' as const, i }] as const), ...SMALL.map((id, i) => [id, { sheet: 'small' as const, i }] as const)]);

export interface Sprite { sheet: 'tall' | 'small'; col: number; row: number; rows: number }
export function spriteOf(item: Pick<Item, 'baseId' | 'rarity'> & { uniqueId?: string; grant?: Item['grant'] }): Sprite | null {
  const base = item.grant && item.grant.currency !== 'gold' ? `orb-${item.grant.currency}` : item.baseId, q = item.rarity === 'rare' || item.rarity === 'unique' || item.rarity === 'artifact' ? 2 : item.rarity === 'magic' ? 1 : 0;
  const hit = (item.uniqueId && AT.get(item.uniqueId)) || (base ? AT.get(`${base}#${q}`) : undefined); if (!hit) return null;
  return { sheet: hit.sheet, col: hit.i % SHEET_COLS, row: Math.floor(hit.i / SHEET_COLS), rows: Math.ceil((hit.sheet === 'tall' ? TALL : SMALL).length / SHEET_COLS) };
}
