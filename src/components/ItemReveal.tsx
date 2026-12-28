/**
 * APEX 3.4 – loot is a moment: every new item appears big in the middle of the screen, one after the other, and stays
 * until it is acknowledged (click, space or enter). Used after an Obelisk trial and for everything that lands in the pack.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { play } from '../audio/sound';
import type { Item } from '../game/types';
import { ItemIcon } from './items/ItemIcon';
import { ItemInspect } from './items/ItemUi';
import { RARITY_STYLE } from './itemPresentation';

export function ItemReveal({ items, onDone, title = 'You receive' }: { items: Item[]; onDone: () => void; title?: string }) {
  const [n, setN] = useState(0);
  const item = items[n], last = n >= items.length - 1, button = useRef<HTMLButtonElement>(null);
  const next = useCallback(() => (last ? onDone() : setN((x) => x + 1)), [last, onDone]);
  useEffect(() => { if (!item) { onDone(); return; } play(item.rarity === 'unique' ? 'arcane' : 'coins'); button.current?.focus(); }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!item) return null;
  const tone = RARITY_STYLE[item.rarity ?? 'normal'];
  return createPortal(
    <div className="item-reveal" role="dialog" aria-modal="true" aria-label={`${title}: ${item.name}`} data-testid="item-reveal" data-rarity={item.rarity ?? 'normal'} style={{ '--reveal': tone.color } as React.CSSProperties} onClick={next}>
      <div key={item.id} className="item-reveal-card" onClick={(e) => e.stopPropagation()}>
        <div className="item-reveal-rays" aria-hidden="true" />
        <p className="font-display text-xs uppercase tracking-[0.4em] text-marble-400">{title}{items.length > 1 ? ` · ${n + 1} of ${items.length}` : ''}</p>
        <div className="item-reveal-icon"><ItemIcon item={item} size={112} /></div>
        <h2 className="font-display text-3xl font-black" style={{ color: tone.color }}>{item.identified === false ? `Unidentified ${item.name}` : item.name}{item.quantity > 1 ? ` ×${item.quantity}` : ''}</h2>
        <p className="mb-3 text-xs uppercase tracking-[0.3em]" style={{ color: tone.color }}>{tone.label}</p>
        <div className="max-h-[38vh] overflow-y-auto text-left"><ItemInspect item={item} inventory={[]} /></div>
        <button ref={button} type="button" className="btn btn-gold mt-4 px-8 py-2 text-base" onClick={next} data-testid="reveal-next">{last ? 'Take it' : 'Next'}</button>
      </div>
    </div>, document.body);
}

/** Watches the pack: what was never seen before (in pack, chest or on the ground) is celebrated. */
export function DropWatcher({ tokenId, inventory, stash, hold }: { tokenId: string | undefined; inventory: Item[] | undefined; stash: Item[] | undefined; /** an Obelisk result is on the screen */ hold: boolean }) {
  const seen = useRef<{ token: string; ids: Set<string> } | null>(null);
  const [queue, setQueue] = useState<Item[]>([]);
  useEffect(() => {
    if (!tokenId || !inventory) return;
    const all = [...inventory, ...(stash ?? [])];
    if (seen.current?.token !== tokenId) { seen.current = { token: tokenId, ids: new Set(all.map((i) => i.id)) }; return; }
    const ids = seen.current.ids, fresh = inventory.filter((i) => !ids.has(i.id));
    for (const i of all) ids.add(i.id);
    // Obelisk spoils have their own procession; splitting a stack is no find
    const finds = fresh.filter((i) => !i.id.startsWith('ob-') && !i.id.startsWith('itm') && (i.rarity || i.equip || i.quest));
    if (finds.length) setQueue((q) => [...q, ...finds].slice(-12));
  }, [tokenId, inventory, stash]);
  return queue.length && !hold ? <ItemReveal key={queue[0].id} items={queue} onDone={() => setQueue([])} title="New in your pack" /> : null;
}
