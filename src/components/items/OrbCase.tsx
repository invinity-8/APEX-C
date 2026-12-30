/**
 * APEX 3.6 – the case of materials beside the backpack: folds open and shut, holds every kind of orb in its own dent.
 * Click an orb, then the item it shall change. Right-click takes one back into the backpack (Shift: ten).
 */
import { useState } from 'react';
import type { Item } from '../../game/types';
import { CURRENCIES, balanceOf, type CurrencyId } from '../../game/items/currency';
import { isMaterial, ORB_IDS, haveOrbs, orbItem } from '../../game/items/orbs';
import { transmuteTable } from '../../game/items/loot';
import { DEFAULT_ITEM_RULES, type ItemRules } from '../../game/items/rules';
import { ItemIcon } from './ItemIcon';

const OPEN = 'apex.orbcase';
export function OrbCase({ currency, inventory, rules = DEFAULT_ITEM_RULES, using, onUse, onCraft, onTake, onStore, onForge }: {
  currency: Partial<Record<CurrencyId, number>> | undefined; inventory: Item[]; rules?: ItemRules; using: CurrencyId | null; onUse: (id: CurrencyId | null) => void;
  onCraft?: () => void; onTake: (id: CurrencyId, n: number) => void; onStore: () => void; onForge: (kind: 'combine' | 'transmute', sets: number) => void;
}) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN) !== '0'; } catch { return true; } }), [sets, setSets] = useState(1);
  const toggle = () => { setOpen(!open); try { localStorage.setItem(OPEN, open ? '0' : '1'); } catch { /* private mode */ } };
  const purse = { currency, inventory }, loose = ORB_IDS.reduce((n, id) => n + haveOrbs(purse, id) - balanceOf(purse, id), 0), shards = haveOrbs(purse, 'fragment'), per = rules.fragmentsPerSeal, perRandom = rules.fragmentsPerRandomOrb;
  const max = Math.floor(shards / per), maxRandom = Math.floor(shards / perRandom), table = transmuteTable(rules), all = table.reduce((n, x) => n + x.weight, 0) || 1;
  return (
    <aside className="orb-case" data-open={open} aria-label="Materials" data-testid="orb-case">
      <button type="button" className="orb-case-tab" aria-expanded={open} onClick={toggle} title={open ? 'Close the case' : 'Open the case of materials'} data-testid="orb-case-toggle"><span aria-hidden>{open ? '❯' : '❮'}</span> Materials</button>
      {open && (
        <div className="orb-case-body">
          <button type="button" className="btn btn-gold w-full px-2 py-1 text-xs" disabled={!loose} onClick={onStore} data-testid="store-orbs">{loose ? `Store all orbs (${loose})` : 'Nothing to store'}</button>
          <div className="orb-dents">
            {ORB_IDS.map((id) => { const n = balanceOf(purse, id), bag = haveOrbs(purse, id) - n, c = CURRENCIES[id], usable = !isMaterial(id); return (
              <button key={id} type="button" className={`orb-dent ${n + bag ? '' : 'is-empty'}`} aria-pressed={using === id} aria-label={`${c.plural}: ${n}${bag ? ` and ${bag} in the backpack` : ''}`} style={{ '--orb': c.color } as React.CSSProperties} title={`${c.name} – ${c.purpose}${usable ? '\nClick: use it on an item. Right-click: take one out (Shift: ten).' : ''}`}
                onClick={() => usable && n + bag > 0 && onUse(using === id ? null : id)} onContextMenu={(e) => { e.preventDefault(); if (n) onTake(id, Math.min(n, e.shiftKey ? 10 : 1)); }} data-currency={id}>
                <ItemIcon item={orbItem(id, 1, id)} bare size={46} /><b data-testid={`balance-${id}`}>{n}</b><small>{c.name.replace('Orb of ', '').replace('Seal of ', '').replace('Arcane ', '')}</small>
              </button>); })}
          </div>
          {onCraft && <button type="button" className="btn btn-gold w-full px-2 py-1.5 text-sm" onClick={onCraft} data-testid="open-craft">⬡ Rune table</button>}
          <div className="orb-forge">
            <span>{per} fragments make a Seal of Revelation, {perRandom} a random orb.</span>
            <label>How many <input type="number" min={1} max={Math.max(1, maxRandom, max)} value={sets} onChange={(e) => setSets(Math.max(1, Math.min(500, Math.round(Number(e.target.value) || 1))))} /></label>
            <span className="flex gap-1">
              <button type="button" className="btn btn-ghost px-2 py-0.5 text-[11px]" disabled={maxRandom < sets} title={table.filter((x) => x.weight).map((x) => `${CURRENCIES[x.value].name} ${Math.round((x.weight / all) * 100)} %`).join('\n')} onClick={() => onForge('transmute', sets)} data-testid="orb-transmute">✦ Random</button>
              <button type="button" className="btn btn-ghost px-2 py-0.5 text-[11px]" disabled={max < sets} onClick={() => onForge('combine', sets)} data-testid="orb-combine">Revelation</button>
            </span>
          </div>
        </div>
      )}
    </aside>
  );
}
