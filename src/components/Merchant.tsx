/**
 * GM Merchant UI (APEX 0.7). Rules and every check live on the server (src/game/items/merchant.ts); offers shown
 * here are previews of the same pure functions.
 */
import { TRADE_IDS, TRADES } from '../game/items/traders';
import { useState } from 'react';
import type { Command } from '../game/commands';
import { CURRENCIES, CURRENCY_IDS, type CurrencyId } from '../game/items/currency';
import { itemValue, MERCHANT_LIMITS, type Merchant } from '../game/items/merchant';
import type { Item, Token } from '../game/types';
import type { DispatchResult } from '../state/gameApi';
import { ItemBadges } from './itemPresentation';

type Run = (cmd: Command) => Promise<DispatchResult>;
const input = 'rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-sm text-marble-50 focus:border-gold-400 focus:outline-none';
const clampInt = (v: string, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(Number(v) || lo)));


// ---------------------------------------------------------------- GM controls (Arsenal)

/** APEX 4.4 – one of several merchants at a time. */
export function MerchantAdmin({ merchant, merchants = [], staged, run }: { merchant: Merchant; merchants?: Merchant[]; staged: Item[]; run: Run }) {
  const all = [...(merchant.active ? [merchant] : []), ...merchants.filter((m) => m.active)], [id, setId] = useState<string | undefined>(undefined), one = merchants.find((m) => m.id === id) ?? (merchant.active ? merchant : all[0] ?? merchant), send: Run = (c) => run(one.id && c.type.startsWith('merchant') && !(c.type === 'merchantSpawn' && !c.wares) ? ({ ...c, merchantId: one.id } as typeof c) : c);
  return <div className="space-y-2"><section className="panel p-3"><TraderPicker merchant={one} all={all} run={send} onPick={setId} /></section><OneMerchant key={one.id ?? 'first'} merchant={one} staged={staged} run={send} /></div>;
}
function OneMerchant({ merchant, staged, run }: { merchant: Merchant; staged: Item[]; run: Run }) {
  const [name, setName] = useState(merchant.name);
  const [gold, setGold] = useState(String(merchant.gold));
  const [rate, setRate] = useState(String(merchant.buyRate));
  const [pick, setPick] = useState('');
  const [price, setPrice] = useState<Record<string, string>>({});
  const [cur, setCur] = useState<Record<string, CurrencyId>>({});
  const sellable = staged.filter((i) => !i.grant);
  const chosen = sellable.find((i) => i.id === pick) ?? sellable[0];
  const suggested = chosen ? (itemValue(chosen) ?? 1) : 1;
  return (
    <section className="panel space-y-2 p-3" aria-label="Merchant settings">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="panel-title flex-1">Merchant</h3>
        <label className="inline-flex items-center gap-1.5 text-xs text-marble-300">
          <input type="checkbox" checked={merchant.active} onChange={(e) => void run({ type: 'merchantSetup', active: e.target.checked })} />
          Open for players
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-2 text-xs text-marble-300">
        <label className="flex flex-col gap-0.5">
          Name
          <input className={input} aria-label="Merchant name" maxLength={MERCHANT_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-0.5">
          Gold
          <input className={`${input} w-24`} type="number" min={0} max={MERCHANT_LIMITS.gold} aria-label="Merchant gold" value={gold} onChange={(e) => setGold(e.target.value)} />
        </label>
        <label className="flex flex-col gap-0.5">
          Pays % of value
          <input className={`${input} w-20`} type="number" min={0} max={100} aria-label="Buy rate in percent" value={rate} onChange={(e) => setRate(e.target.value)} />
        </label>
        <button className="btn btn-ghost" onClick={() => void run({ type: 'merchantSetup', name, gold: clampInt(gold, 0, MERCHANT_LIMITS.gold), buyRate: clampInt(rate, 0, 100) })}>
          Save
        </button>
      </div>
      <div className="flex flex-wrap items-end gap-2 border-t border-ink-700 pt-2 text-xs text-marble-300">
        <label className="flex min-w-[12rem] flex-1 flex-col gap-0.5">
          Offer an item from the Arsenal tray
          <select className={input} aria-label="Tray item to offer" value={chosen?.id ?? ''} onChange={(e) => setPick(e.target.value)} disabled={!sellable.length}>
            {!sellable.length && <option value="">The tray is empty</option>}
            {sellable.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
                {i.quantity > 1 ? ` × ${i.quantity}` : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5">
          Price each
          <input className={`${input} w-24`} type="number" min={1} aria-label="Price for the new offer" placeholder={String(suggested)} value={price.new ?? ''} onChange={(e) => setPrice({ ...price, new: e.target.value })} />
        </label>
        <CurrencySelect value={cur.new ?? 'gold'} onChange={(c) => setCur({ ...cur, new: c })} label="Currency for the new offer" />
        <button
          className="btn btn-gold"
          disabled={!chosen}
          onClick={async () => {
            const r = await run({ type: 'merchantStockAdd', stagedId: chosen!.id, price: clampInt(price.new ?? String(suggested), 1, MERCHANT_LIMITS.price), currency: cur.new ?? 'gold' });
            if (r.ok) setPrice({ ...price, new: '' });
          }}
        >
          Offer
        </button>
      </div>
      {merchant.stock.length > 0 && (
        <ul className="space-y-1" aria-label="Merchant stock">
          {merchant.stock.map((s) => (
            <li key={s.id} data-stock={s.id} className="flex flex-wrap items-center gap-2 rounded border border-ink-700 bg-ink-900/50 px-2 py-1 text-xs">
              <span className="min-w-0 basis-full">
                <ItemBadges item={s.item} />
                {s.item.quantity > 1 && <span className="ml-1 text-marble-500">× {s.item.quantity}</span>}{s.lot && s.lot > 1 ? <span className="ml-1 text-marble-500">(price for {s.lot})</span> : null}
              </span>
              <input className={`${input} w-20`} type="number" min={1} aria-label={`Price of ${s.item.name}`} value={price[s.id] ?? String(s.price)} onChange={(e) => setPrice({ ...price, [s.id]: e.target.value })} />
              <CurrencySelect value={cur[s.id] ?? s.currency} onChange={(c) => setCur({ ...cur, [s.id]: c })} label={`Currency of ${s.item.name}`} />
              <button className="btn btn-ghost px-2 py-0.5" onClick={() => void run({ type: 'merchantStockUpdate', stockId: s.id, price: clampInt(price[s.id] ?? String(s.price), 1, MERCHANT_LIMITS.price), currency: cur[s.id] ?? s.currency })}>
                Set price
              </button>
              <button className="btn btn-ghost px-2 py-0.5" onClick={() => void run({ type: 'merchantStockRemove', stockId: s.id })}>
                Back to tray
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-marble-500">Stock is moved from and to the Arsenal tray – nothing is duplicated. Players sell for the reference value (SRD price × 1 / 3 / 8 for normal / magic / rare) × the rate above; sold items appear in the stock.</p>
    </section>
  );
}

function CurrencySelect({ value, onChange, label }: { value: CurrencyId; onChange: (c: CurrencyId) => void; label: string }) {
  return (
    <select className={input} aria-label={label} value={value} onChange={(e) => onChange(e.target.value as CurrencyId)}>
      {CURRENCY_IDS.map((c) => (
        <option key={c} value={c}>
          {CURRENCIES[c].plural}
        </option>
      ))}
    </select>
  );
}

/** APEX 4.2 – one click and somebody comes: the wares, the prices and the purse fit the party. */
function TraderPicker({ merchant, all, run, onPick }: { merchant: Merchant; all: Merchant[]; run: Run; onPick: (id: string | undefined) => void }) {
  const [busy, setBusy] = useState(false), go = async (c: Parameters<Run>[0]) => { setBusy(true); try { await run(c); } finally { setBusy(false); } }, here = merchant.active && merchant.kind ? TRADES[merchant.kind] : null;
  return (
    <div className="space-y-2" data-testid="trader-picker">
      <h3 className="panel-title">Send a merchant</h3>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(9.5rem, 1fr))' }}>
        {TRADE_IDS.map((k) => <button key={k} type="button" disabled={busy} aria-pressed={all.some((m) => m.kind === k)} title={TRADES[k].text} className={`rounded-lg border p-2 text-left ${all.some((m) => m.kind === k) ? 'border-gold-300 bg-gold-400/15' : 'border-ink-600 bg-ink-900/60 hover:border-gold-500'}`} onClick={() => { const there = all.find((m) => m.kind === k); if (there) onPick(there.id); else void go({ type: 'merchantSpawn', kind: k }); }} data-testid={`trader-${k}`}><b className="block text-[13px] text-marble-50"><span aria-hidden>{TRADES[k].icon}</span> {TRADES[k].label}</b><small className="block text-[11px] leading-snug text-marble-300">{TRADES[k].text}</small></button>)}
      </div>
      {all.length > 1 && <div className="flex flex-wrap gap-1" role="tablist" aria-label="Merchants here">{all.map((m) => <button key={m.id ?? 'first'} type="button" role="tab" aria-selected={m.id === merchant.id} className={`btn px-2 py-0.5 text-xs ${m.id === merchant.id ? 'btn-active' : 'btn-ghost'}`} onClick={() => onPick(m.id)}>{m.kind ? TRADES[m.kind].icon : '🏛'} {m.name}</button>)}</div>}
      {here && <div className="flex flex-wrap items-center gap-1.5 text-xs text-marble-200"><span className="flex-1"><b>{merchant.name}</b> · {merchant.stock.length} offers · {merchant.gold} gold · pays {merchant.buyRate} %</span><button type="button" className="btn btn-ghost px-2 py-1" disabled={busy} onClick={() => void go({ type: 'merchantSpawn', kind: merchant.kind!, wares: true })} data-testid="trader-wares">🎲 New wares</button><button type="button" className="btn btn-ghost px-2 py-1" disabled={busy} onClick={() => void go({ type: 'merchantSetup', active: false })} data-testid="trader-leave">👋 Send away</button></div>}
      <p className="text-[11px] text-marble-500">Wares, prices and purse follow the level of the party and what the heroes wear. Up to four may camp at once; in the Group Hideout they walk in and put up their tents. What you lay out yourself below stays.</p>
    </div>
  );
}

export type { Token };
