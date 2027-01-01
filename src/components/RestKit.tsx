/** APEX 4.8 – before a long rest: which bedding, which meal. Click or drag; the best bedding and the plainest meal lie ready. */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Item, Token } from '../game/types';
import { beddingOf, chooseKit, mealOf, restThings, restWords, sumRest, type Quick } from '../game/restKit';
import { ItemIcon } from './items/ItemIcon';

type Who = { id: string; name: string; inventory: Item[]; stash?: Item[]; quick?: Quick };
export type Kit = { bed: string; food: string };
const DND = 'text/apex-rest';
export function RestKit({ who, busy, title, onClose, onGo }: { who: Who; busy?: boolean; title: string; onClose: () => void; onGo: (kit: Kit | undefined) => void }) {
  const first = chooseKit(who as unknown as Token), { beds, meals } = restThings(who as unknown as Token), [bed, setBed] = useState('missing' in first ? beds[0]?.id ?? '' : first.bed.id), [food, setFood] = useState('missing' in first ? meals[0]?.id ?? '' : first.food.id);
  const b = beds.find((i) => i.id === bed), f = meals.find((i) => i.id === food), sum = sumRest(b && beddingOf(b), f && mealOf(f)), none = !b && !f;
  const socket = (label: string, item: Item | undefined, list: Item[], set: (id: string) => void, note: (i: Item) => string) => (
    <section aria-label={label}>
      <h3>{label}</h3>
      <div className="rest-socket" data-empty={!item || undefined} onDragOver={(e) => { if (e.dataTransfer.types.includes(DND)) e.preventDefault(); }} onDrop={(e) => { const id = e.dataTransfer.getData(DND); if (list.some((i) => i.id === id)) { e.preventDefault(); set(id); } }}>{item ? <><ItemIcon item={item} bare size={64} /><b>{item.name}</b><small>{note(item)}</small></> : <small>nothing</small>}</div>
      <ul>{list.map((i) => <li key={i.id}><button type="button" aria-pressed={i.id === item?.id} draggable onDragStart={(e) => e.dataTransfer.setData(DND, i.id)} onClick={() => set(i.id)}><ItemIcon item={i} bare size={34} /><span><b>{i.name}{i.quantity > 1 ? ` ×${i.quantity}` : ''}</b><small>{i.identified === false ? 'sealed: its powers are unknown' : note(i)}</small></span></button></li>)}{!list.length && <li><small>You have none.</small></li>}</ul>
    </section>);
  return createPortal(<div className="bag-overlay" onClick={onClose}><div role="dialog" aria-modal="true" aria-label={title} className="panel rest-kit" onClick={(e) => e.stopPropagation()} data-testid="rest-kit">
    <header><h2>{title}</h2><button type="button" aria-label="Close" onClick={onClose}>✕</button></header>
    <p>A night takes bedding and a meal. The bedding stays, the meal is eaten. Things from your chest count, too.</p>
    <div className="rest-kit-two">{socket('Bedding', b, beds, setBed, (i) => restWords(beddingOf(i)!))}{socket('Meal', f, meals, setFood, (i) => restWords(mealOf(i)!))}</div>
    <footer><span>{none ? 'You have neither yet. For the first night a plain pack is found for you.' : b && f ? <>In the morning: everything restored{restWords(sum) === 'does the job' ? '.' : <> · <b>{restWords(sum)}</b></>}</> : `You still need ${b ? 'something to eat' : 'bedding'}. Merchants sell both, the rune table makes rations out of herbs.`}</span>
      <button type="button" className="btn btn-gold px-4 py-1.5" disabled={busy} onClick={() => onGo(b && f ? { bed: b.id, food: f.id } : undefined)} data-testid="rest-kit-go">🌙 Rest</button></footer>
  </div></div>, document.body);
}
