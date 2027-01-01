/** APEX 4.8 – the artificer's bench: what can be put into which plain thing, and what is in something already. */
import { useState } from 'react';
import type { CharacterSheet } from '../game/sheet';
import type { Item } from '../game/types';
import { classLevel } from '../game/abilities';
import { INFUSIONS, infusion, infusionProblem, infusionsAt } from '../game/infusions';
import { api } from '../online/api';
import { ItemIcon } from './items/ItemIcon';

export const canInfuse = (sheet: CharacterSheet | null | undefined) => !!sheet && infusionsAt(classLevel(sheet, 'artificer') ?? 0) > 0;
export function Infusions({ tokenId, sheet, items, refresh, onClose }: { tokenId: string; sheet: CharacterSheet; items: Item[]; refresh?: () => void; onClose: () => void }) {
  const lvl = classLevel(sheet, 'artificer') ?? 0, most = infusionsAt(lvl), mine = items.filter((i) => i.infusion?.by === tokenId), [open, setOpen] = useState<string | null>(null), [said, setSaid] = useState(''), [busy, setBusy] = useState(false);
  const go = async (input: Record<string, unknown>) => { setBusy(true); try { const r = await api.restAction({ tokenId, ...input }); setSaid(r.message ?? ''); setOpen(null); refresh?.(); } catch (e) { setSaid(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  return <div className="bag-overlay" role="dialog" aria-modal="true" aria-label="Infusions" onClick={onClose}><div className="panel infusions" onClick={(e) => e.stopPropagation()} data-testid="infusions">
    <header><h2>Infusions <small>{mine.length} of {most}</small></h2><button type="button" aria-label="Close" onClick={onClose}>✕</button></header>
    <p>Your magic goes into plain, common things only. That is why good white gear is worth keeping. Infused things can be lent to friends; the magic leaves when you end it.</p>
    {mine.length > 0 && <ul className="infused">{mine.map((i) => <li key={i.id}><ItemIcon item={i} bare size={34} /><span><b>{i.name}</b><small>{infusion(i.infusion!.id)?.name}</small></span><button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void go({ action: 'unfuse', itemId: i.id })}>End</button></li>)}</ul>}
    <div className="infusion-list">{INFUSIONS.map((x) => { const fits = items.filter((i) => !infusionProblem(x, i, lvl)), locked = lvl < x.level, used = mine.some((i) => i.infusion!.id === x.id);
      return <section key={x.id} data-locked={locked || undefined}><button type="button" aria-expanded={open === x.id} disabled={locked || used || mine.length >= most} onClick={() => setOpen(open === x.id ? null : x.id)}><i aria-hidden>{x.icon}</i><span><b>{x.name}</b><small>{locked ? `From artificer level ${x.level}` : x.text}</small></span><em>{used ? 'in use' : locked ? '' : fits.length ? `${fits.length} fit` : 'nothing fits'}</em></button>
        {open === x.id && (fits.length ? <ul>{fits.map((i) => <li key={i.id}><button type="button" disabled={busy} onClick={() => void go({ action: 'infuse', itemId: i.id, infusion: x.id })}><ItemIcon item={i} bare size={30} />{i.name}</button></li>)}</ul> : <p>No plain thing in your pack fits. Merchants sell them, and they drop everywhere.</p>)}</section>; })}</div>
    {said && <p role="status" className="text-gold-200">{said}</p>}
  </div></div>;
}
