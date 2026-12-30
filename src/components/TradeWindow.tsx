/** APEX 4.5 – the table between two heroes: things and gold on both sides, and one “agreed” each. */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Command } from '../game/commands';
import type { TokenView } from '../game/visibility';
import type { Item } from '../game/types';
import type { DispatchResult, GameApi } from '../state/gameApi';
import { balanceOf } from '../game/items/currency';
import { sideKey } from '../game/trade';
import { ItemIcon } from './items/ItemIcon';
import { ItemTip, tipOf, type TipAt } from './items/ItemTip';

export function TradeWindow({ game, me, run }: { game: GameApi; me: TokenView; run: (c: Command) => Promise<DispatchResult> }) {
  const [busy, setBusy] = useState(false), [note, setNote] = useState(''), [tip, setTip] = useState<TipAt | null>(null), trade = game.view.trade; if (!trade || !me.details) return null;
  const pack = me.details.inventory, on = new Map(trade.mine.items.map((x) => [x.id, x.n])), gold = balanceOf({ currency: me.details.currency }, 'gold');
  const go = async (c: Command) => { setTip(null); setBusy(true); setNote(''); try { const r = await run(c); if (!r.ok) setNote(r.error ?? 'That did not work.'); } finally { setBusy(false); } };
  const set = (items: Array<{ id: string; n: number }>, g = trade.mine.gold) => void go({ type: 'tradeSet', tokenId: me.id, tradeId: trade.id, items, gold: g });
  const lay = (i: Item, n: number) => set([...trade.mine.items.filter((x) => x.id !== i.id), ...(n > 0 ? [{ id: i.id, n: Math.min(n, i.quantity) }] : [])]);
  const thing = (i: Item, act: (() => void) | undefined, label: string) => <button key={i.id} type="button" className="trade-thing" disabled={busy || !act} aria-label={`${label} ${i.name}`} onClick={act} onMouseEnter={(e) => setTip(tipOf(i, e.currentTarget))} onMouseLeave={() => setTip(null)}><ItemIcon item={i} size={44} bare />{i.quantity > 1 && <b>{i.quantity}</b>}<small>{i.identified === false ? 'Unidentified' : i.name}</small></button>;
  const laid = pack.filter((i) => on.has(i.id));
  return createPortal(
    <div className="bag-overlay trade-overlay">
      <section className="panel trade-window" role="dialog" aria-modal="true" aria-label={`Trade with ${trade.with.name}`} data-testid="trade-window">
        <header><h2 className="font-display">🤝 Trade with {trade.with.name}</h2><button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void go({ type: 'tradeEnd', tokenId: me.id, tradeId: trade.id })} data-testid="trade-end">Call it off</button></header>
        <div className="trade-sides">
          <div data-ok={trade.mine.ok}><h3>You give{trade.mine.ok ? ' ✓' : ''}</h3><div className="trade-row" data-testid="trade-mine">{laid.map((i) => thing({ ...i, quantity: on.get(i.id)! }, () => lay(i, 0), 'Take back'))}{!laid.length && <p>Click things in your pack below.</p>}</div>
            {laid.filter((i) => i.quantity > 1).map((i) => <label key={i.id} className="trade-n">{i.name} <input type="number" min={1} max={i.quantity} value={on.get(i.id)} disabled={busy} onChange={(e) => lay(i, Math.max(1, Math.round(Number(e.target.value)) || 1))} /> of {i.quantity}</label>)}
            <GoldField key={trade.mine.gold} value={trade.mine.gold} max={gold} busy={busy} set={(g) => set(trade.mine.items, g)} /></div>
          <div data-ok={trade.theirs.ok}><h3>{trade.with.name} gives{trade.theirs.ok ? ' ✓' : ''}</h3><div className="trade-row" data-testid="trade-theirs">{trade.theirs.things.map((i) => thing(i, () => undefined, 'Look at'))}{!trade.theirs.things.length && !trade.theirs.gold && <p>Nothing yet.</p>}</div>{trade.theirs.gold > 0 && <p className="trade-gold">🪙 {trade.theirs.gold} gold</p>}</div>
        </div>
        <div className="trade-foot"><button type="button" className={`btn ${trade.mine.ok ? 'btn-active' : 'btn-gold'}`} disabled={busy} onClick={() => void go({ type: 'tradeOk', tokenId: me.id, tradeId: trade.id, ok: !trade.mine.ok, seen: sideKey(trade.theirs) })} data-testid="trade-ok">{trade.mine.ok ? '✓ Agreed – take it back' : 'Agree'}</button>
          <span role="status">{note || (trade.mine.ok ? `Waiting for ${trade.with.name} …` : trade.theirs.ok ? `${trade.with.name} agrees.` : 'When both agree, everything changes hands at once.')}</span></div>
        <h3>Your pack</h3><div className="trade-row trade-pack" data-testid="trade-pack">{pack.filter((i) => !on.has(i.id) && !i.bound && !i.locked).map((i) => thing(i, () => lay(i, i.quantity), 'Offer'))}</div>
      </section>
      {tip && <ItemTip at={tip} inventory={pack} equipment={me.details.equipment} rules={game.view.itemRules} gmView={false} />}
    </div>, document.body);
}
function GoldField({ value, max, busy, set }: { value: number; max: number; busy: boolean; set: (g: number) => void }) {
  const [g, setG] = useState(String(value)), n = Math.max(0, Math.min(max, Math.floor(Number(g) || 0)));
  return <form className="trade-gold" onSubmit={(e) => { e.preventDefault(); set(n); }}><label>🪙 Gold <input type="number" min={0} max={max} value={g} onChange={(e) => setG(e.target.value)} data-testid="trade-gold" /></label> of {max}{n !== value && <button type="submit" className="btn btn-gold" disabled={busy}>Lay down</button>}</form>;
}
