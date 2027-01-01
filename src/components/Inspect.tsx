/** APEX 4.9 – right-click a companion: what they wear and hold, to look at only. */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type InspectedHero } from '../online/api';
import { ARTIFACT_SOCKETS, SLOT_LABEL, equipmentOf, type EquipSlot } from '../game/equipment';
import { HeroFigure, SlotIcon } from './EquipmentPanel';
import { ItemIcon, paperOf } from './items/ItemIcon';
import { ItemTip, tipOf, type TipAt } from './items/ItemTip';
import { RARITY_STYLE } from './itemPresentation';

const WORN: EquipSlot[] = ['shoulders', 'head', 'amulet', 'cloak', 'chest', 'gloves', 'belt', 'boots', 'ring1', 'ring2'];
export function Inspect({ token, onClose }: { token: { id: string; name: string }; onClose: () => void }) {
  const [hero, setHero] = useState<InspectedHero | null>(null), [bad, setBad] = useState(''), [hover, setHover] = useState<TipAt | null>(null);
  useEffect(() => { let on = true; api.heroesAction({ action: 'inspect', tokenId: token.id }).then((r) => { if (on && r.hero) setHero(r.hero); }).catch((e) => { if (on) setBad(e instanceof Error ? e.message : String(e)); }); return () => { on = false; }; }, [token.id]);
  useEffect(() => { const off = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }; window.addEventListener('keydown', off, true); return () => window.removeEventListener('keydown', off, true); }, [onClose]);
  const eq = equipmentOf({ equipment: hero?.equipment }), by = new Map((hero?.inventory ?? []).map((i) => [i.id, i]));
  const socket = (slot: EquipSlot, area?: string) => { const item = eq.slots[slot] ? by.get(eq.slots[slot]!) : undefined; return <span key={slot} className={`bag-socket ${['ring1', 'ring2', 'amulet', 'belt'].includes(slot) ? 'bag-socket-1' : ''} ${item ? 'bag-socket-full' : ''}`} data-paper={item ? paperOf(item) : undefined} style={{ ...(area ? { gridArea: area } : {}), '--rarity': RARITY_STYLE[item?.rarity ?? 'normal'].color } as React.CSSProperties} role="img" aria-label={`${SLOT_LABEL[slot]}: ${item?.name ?? 'empty'}`} onMouseEnter={(e) => { if (item) setHover(tipOf(item, e.currentTarget)); }} onMouseLeave={() => setHover(null)}>{item ? <ItemIcon item={item} size={44} bare /> : <span className="bag-empty"><SlotIcon slot={slot} /></span>}</span>; };
  return createPortal(<div className="bag-overlay inspect" role="dialog" aria-modal="true" aria-label={`What ${token.name} wears`} onClick={onClose} data-testid="inspect"><div className="panel p-3" onClick={(e) => e.stopPropagation()}>
    <header><div><h3>{token.name}</h3><small>{hero?.title}</small></div><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={onClose} aria-label="Close">✕</button></header>
    {bad ? <p role="alert">{bad}</p> : !hero ? <p className="text-sm text-marble-400">…</p> : <>
      {eq.resting && <p className="text-xs text-marble-300">The armour is off at the moment.</p>}
      <div className="bag-doll"><div className="bag-doll-back" aria-hidden="true"><HeroFigure worn={{}} /></div>{WORN.map((x) => socket(x, x))}</div>
      <div className="inspect-rows">{([1, 2] as const).map((n) => <div key={n}><small>Set {n === 1 ? 'I' : 'II'}{eq.activeSet === n ? ' · in hand' : ''}</small><span>{socket(n === 1 ? 'main1' : 'main2')}{socket(n === 1 ? 'off1' : 'off2')}</span></div>)}<div><small>Artifacts</small><span>{ARTIFACT_SOCKETS.map((x) => socket(x))}</span></div></div></>}
    {hover && <ItemTip at={hover} inventory={hero?.inventory ?? []} equipment={hero?.equipment} />}</div></div>, document.body);
}
