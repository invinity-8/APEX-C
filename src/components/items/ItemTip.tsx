/** APEX 4.4 – the description of an item right beside it: to its right, or to its left where there is no room. Hold Alt: what every line means. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Equipment } from '../../game/equipment';
import type { ItemRules } from '../../game/items/rules';
import type { Item } from '../../game/types';
import { ItemInspect } from './ItemUi';

export interface TipAt { item: Item; box: { left: number; right: number; top: number; bottom: number } }
export const tipOf = (item: Item, el: Element): TipAt => { const { left, right, top, bottom } = el.getBoundingClientRect(); return { item, box: { left, right, top, bottom } }; };
/** Where a tip of w × h goes beside a box: 6 px away, never over the thing itself, always inside the window. */
export function placeTip(b: TipAt['box'], w: number, h: number, W: number, H: number): { left: number; top: number } {
  const gap = 6, right = b.right + gap + w <= W - 4, left = b.left - gap - w >= 4, clamp = (n: number, max: number) => Math.max(4, Math.min(n, max));
  if (right || left) return { left: right ? b.right + gap : b.left - gap - w, top: clamp(b.top, H - h - 4) };
  return { left: clamp((b.left + b.right - w) / 2, W - w - 4), top: b.bottom + gap + h <= H - 4 ? b.bottom + gap : Math.max(4, b.top - gap - h) };
}
/** Is Alt held? Only listened to while a tip is open; the browser's own menu stays shut meanwhile. */
function useAlt(): boolean {
  const [alt, setAlt] = useState(false);
  useEffect(() => { const on = (e: KeyboardEvent) => { if (e.key === 'Alt') { e.preventDefault(); setAlt(e.type === 'keydown'); } }, off = () => setAlt(false); window.addEventListener('keydown', on); window.addEventListener('keyup', on); window.addEventListener('blur', off); return () => { window.removeEventListener('keydown', on); window.removeEventListener('keyup', on); window.removeEventListener('blur', off); }; }, []);
  return alt;
}
export function ItemTip({ at, inventory, equipment, rules, gmView }: { at: TipAt; inventory: Item[]; equipment?: Equipment; rules?: ItemRules; gmView?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), alt = useAlt(), [pos, setPos] = useState<{ left: number; top: number } | null>(null), { left, right, top, bottom } = at.box;
  useLayoutEffect(() => { const el = ref.current; if (!el) return; const p = placeTip({ left, right, top, bottom }, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight); setPos((o) => (o && o.left === p.left && o.top === p.top ? o : p)); }, [left, right, top, bottom, alt, at.item]);
  // straight under the body: a panel with a blur or a transform would shift anything that is placed by the window
  return createPortal(<div ref={ref} className="bag-tip" data-testid="item-tip" data-alt={alt || undefined} style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }} aria-hidden="true"><ItemInspect item={at.item} inventory={inventory} equipment={equipment} rules={rules} gmView={gmView} explain={alt} /></div>, document.body);
}
