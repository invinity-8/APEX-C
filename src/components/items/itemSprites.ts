/**
 * APEX 3.6 – which picture on the sheets belongs to an item. The pictures are rendered from 3D models (dev/items3d.ts →
 * public/thumbs/items-tall.webp and items-small.webp; three looks per base: plain, fine, ornate – by rarity). Both the
 * renderer and the app use these lists, so an index always means the same thing. After a new item both sheets are rendered again (4.8: nothing is drawn flat any more).
 */
import type { Item } from '../../game/types';
import { BASE_ITEMS, baseItem } from '../../game/items/bases';
import { UNIQUES } from '../../game/items/uniques';
import { heightOf } from '../../game/bag';

export const LOOKS = 3, SHEET_COLS = 24;
const tall = (id: string) => { const b = baseItem(id); return !!b?.equip && heightOf({ kind: 'misc', equip: b.equip } as Item) === 2; };
/** Bases first (three looks each), then the uniques (one picture each). */
const list = (t: boolean) => [...BASE_ITEMS.filter((b) => tall(b.id) === t).flatMap((b) => Array.from({ length: LOOKS }, (_, q) => `${b.id}#${q}`)), ...UNIQUES.filter((u) => tall(u.baseId) === t).map((u) => u.id), /* APEX 4.10 – money has no base: its picture stands at the very end */ ...(t ? [] : ['gold-pieces'])];
export const TALL = list(true), SMALL = list(false);
const AT = new Map<string, { sheet: 'tall' | 'small'; i: number }>([...TALL.map((id, i) => [id, { sheet: 'tall' as const, i }] as const), ...SMALL.map((id, i) => [id, { sheet: 'small' as const, i }] as const)]);

export interface Sprite { sheet: 'tall' | 'small'; col: number; row: number; rows: number }
/** APEX 4.8 – things without a base (written by hand, from a story): the closest model, by name, then by what they are for. */
const LIKE: Array<[RegExp, string]> = [[/supreme heal/i, 'srd-potion-of-supreme-healing'], [/superior heal/i, 'srd-potion-of-superior-healing'], [/greater heal/i, 'srd-potion-of-greater-healing'], [/potion|elixir|trank|philt/i, 'srd-potion-of-healing'], [/vial|flask|poison|gift|oil\b/i, 'srd-acid-vial'], [/arrow|pfeil/i, 'srd-arrow'], [/bolt\b|bolzen/i, 'srd-crossbow-bolt'], [/ration|bread|brot|food|cheese|meat/i, 'srd-rations-1-day'], [/bedroll|blanket|sleeping/i, 'srd-bedroll'], [/torch|fackel|candle/i, 'srd-torch'], [/lantern|lamp/i, 'srd-lantern-hooded'], [/rope|seil/i, 'srd-rope-hempen-50-feet'], [/key|schl(ü|ue)ssel|pick\b/i, 'apex-lockpick'], [/wand\b|zauberstab/i, 'apex-wand'], [/rod\b/i, 'apex-rune-rod'], [/orb|crystal|kristall|sphere|gem\b|stone|stein/i, 'apex-crystal-orb'], [/dust|powder|staub/i, 'apex-arcane-dust'], [/herb|flower|root|leaf|kraut/i, 'orb-herb'], [/ingot|bar\b|ore\b/i, 'apex-iron-ingot'], [/tool|kit\b|werkzeug/i, 'srd-tinker-s-tools'], [/bag|sack|pouch|beutel/i, 'srd-bag-of-holding'], [/ring\b/i, 'apex-silver-ring'], [/amulet|necklace|pendant|medal/i, 'apex-imperial-medallion']];
const KIND: Partial<Record<string, string>> = { weapon: 'srd-shortsword', armor: 'srd-leather-armor', shield: 'srd-shield', ring: 'apex-silver-ring', amulet: 'apex-imperial-medallion', cloak: 'apex-travelling-cloak', head: 'apex-leather-cap', gloves: 'apex-leather-gloves', boots: 'apex-soft-boots', belt: 'apex-leather-belt', shoulders: 'apex-leather-shoulder-guards', focus: 'apex-wand' };
const byName = new Map(BASE_ITEMS.map((b) => [b.name.toLowerCase(), b.id]));
const closest = (i: { name?: string; equip?: Item['equip'] }): string => byName.get((i.name ?? '').toLowerCase()) ?? (i.equip ? KIND[i.equip.kind] : undefined) ?? LIKE.find(([re]) => re.test(i.name ?? ''))?.[1] ?? 'apex-quest-token';
const at = (hit: { sheet: 'tall' | 'small'; i: number }): Sprite => ({ sheet: hit.sheet, col: hit.i % SHEET_COLS, row: Math.floor(hit.i / SHEET_COLS), rows: Math.ceil((hit.sheet === 'tall' ? TALL : SMALL).length / SHEET_COLS) });
export function spriteOf(item: Pick<Item, 'baseId' | 'rarity'> & { name?: string; equip?: Item['equip']; uniqueId?: string; grant?: Item['grant'] }): Sprite | null {
  const gold = item.grant?.currency === 'gold' || /^(gold( pieces?| coins?)?|coins?|\d+ ?gp|gp|gold(stücke|münzen))$/i.test((item.name ?? '').trim()) ? AT.get('gold-pieces') : undefined; if (gold) return at(gold);
  const base = item.grant && item.grant.currency !== 'gold' ? `orb-${item.grant.currency}` : item.baseId && baseItem(item.baseId) ? item.baseId : closest(item), q = item.rarity === 'rare' || item.rarity === 'unique' || item.rarity === 'artifact' ? 2 : item.rarity === 'magic' ? 1 : 0;
  const hit = (item.uniqueId && AT.get(item.uniqueId)) || (base ? AT.get(`${base}#${q}`) : undefined); return hit ? at(hit) : null;
}
