/**
 * APEX 3.6 – the picture of an item: a rendered 3D model (itemSprites.ts) in front of a piece of parchment in the colour
 * of its rarity. Things without a model (story items, odd names) get the drawing of itemArt.ts.
 */
import { useId, useMemo } from 'react';
import type { Item } from '../../game/types';
import { itemArt, type ArtItem } from './itemArt';
import { spriteOf, SHEET_COLS } from './itemSprites';

type Shown = ArtItem & { identified?: boolean; grant?: Item['grant']; quest?: Item['quest'] };
const base = import.meta.env?.BASE_URL ?? '/';
/** The colour of the parchment behind an item. */
export const paperOf = (i: { rarity?: string; quest?: unknown; baseId?: string }) => (i.quest ? 'quest' : i.baseId?.startsWith('orb-') ? 'orb' : i.rarity ?? 'none');

/** `size` = its width (upright things are taller). `bare`: only the thing itself, without parchment (the grid draws it). */
export function ItemIcon({ item, size = 28, bare = false }: { item: Shown; size?: number; bare?: boolean }) {
  const s = spriteOf(item as Item), grey = item.identified === false ? { filter: 'grayscale(1) brightness(.45) contrast(1.2)' } : {};
  if (!s) return <Drawn item={item} size={size} bare={bare} />;
  const tall = s.sheet === 'tall', w = bare || !tall ? size : size * 0.545, h = tall ? (w * 176) / 96 : w;
  const pic = <i aria-hidden className="item-sprite" style={{ width: w, height: h, backgroundImage: `url(${base}thumbs/items-${s.sheet}.webp)`, backgroundSize: `${SHEET_COLS * 100}% ${s.rows * 100}%`, backgroundPosition: `${(s.col / (SHEET_COLS - 1)) * 100}% ${(s.row / Math.max(1, s.rows - 1)) * 100}%`, ...grey }} />;
  return bare ? <span className="inline-flex shrink-0" data-icon={item.equip?.kind ?? 'thing'}>{pic}</span> : <span className="item-paper inline-flex shrink-0 items-center justify-center" data-paper={paperOf(item)} data-icon={item.equip?.kind ?? 'thing'} style={{ width: size, height: size }}>{pic}</span>;
}
function Drawn({ item, size, bare }: { item: Shown; size: number; bare: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, ''), art = useMemo(() => itemArt(item, `ia${id}`), [item.baseId, item.name, item.uniqueId, item.rarity, item.equip?.kind, item.equip?.armorType, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = bare ? (size * art.h) / art.w : size;
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ${bare ? '' : 'item-paper'}`} aria-hidden data-paper={bare ? undefined : paperOf(item)} data-icon={item.equip?.kind ?? 'thing'} style={{ width: size, height: h, ...(item.identified === false ? { filter: 'grayscale(1) brightness(.75)' } : {}) }}>
      <svg width={bare ? size : size * 0.86} height={bare ? h : size * 0.86} viewBox={`0 0 ${art.w} ${art.h}`} dangerouslySetInnerHTML={{ __html: art.svg }} />
    </span>
  );
}
