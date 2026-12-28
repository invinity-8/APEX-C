/** APEX 3.5 – the picture of an item in a frame of its rarity (drawings: itemArt.ts). */
import { useId, useMemo } from 'react';
import { itemArt, type ArtItem } from './itemArt';

const FRAME: Record<string, string> = { normal: '#6b6f78', magic: '#5b8cff', rare: '#e8c547', unique: '#a0622f', none: '#3c4049' };

/** The picture of an item; `size` = its width (upright things are taller). `bare`: without its own frame (the grid draws one). */
export function ItemIcon({ item, size = 28, bare = false }: { item: ArtItem & { identified?: boolean }; size?: number; bare?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, ''), art = useMemo(() => itemArt(item, `ia${id}`), [item.baseId, item.name, item.uniqueId, item.rarity, item.equip?.kind, item.equip?.armorType, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const frame = FRAME[item.rarity ?? 'none'], h = bare ? (size * art.h) / art.w : size;
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-md" aria-hidden data-icon={item.equip?.kind ?? 'thing'}
      style={{ width: size, height: h, ...(item.identified === false ? { filter: 'grayscale(1) brightness(.75)' } : {}), ...(bare ? {} : { background: 'radial-gradient(circle at 35% 30%, #2a2e36, #121418)', boxShadow: `inset 0 0 0 1.5px ${frame}` }) }}>
      <svg width={bare ? size : size * 0.86} height={bare ? h : size * 0.86} viewBox={`0 0 ${art.w} ${art.h}`} dangerouslySetInnerHTML={{ __html: art.svg }} />
    </span>
  );
}
