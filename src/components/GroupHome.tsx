/** APEX 3.8 – at home: the way to the group hideout and back, always at the top of the map. */
import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../online/api';
import type { GameApi } from '../state/gameApi';
import type { SceneMap } from '../campaign/maps';
import type { Item } from '../game/types';
import { useDowntime } from './Downtime';

const HideoutEditor = lazy(() => import('./Downtime').then((m) => ({ default: m.HideoutEditor })));
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function GroupHome({ game }: { game: GameApi }) {
  const { status, load } = useDowntime(game.view), [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [editing, setEditing] = useState<SceneMap | null>(null), [plot, setPlot] = useState<number | null>(null);
  const g = status?.group; if (!g?.open) return null;
  const go = async (input: Record<string, unknown>) => { setBusy(true); setSaid(''); try { const r = await api.downtimeAction(input); setSaid(r.message ?? ''); setAsking(false); game.online?.refresh(); await load(); } catch (e) { setSaid(msg(e)); } finally { setBusy(false); } };
  const people = g.plots.filter((p) => !!p).length;
  const guest = (status?.knocks ?? [])[0];
  return (
    <div className="group-home" data-testid="group-home">
      {g.here ? <>
        <b>🏘 Group hideout</b>
        <button type="button" className="btn btn-gold px-3 py-1" disabled={busy || !g.map} onClick={() => setEditing(g.map as SceneMap)} data-testid="group-edit">🔨 Shape it</button>
        <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => void go({ action: 'goHome' })} data-testid="group-back">🏠 To my own hideout</button>
        <button type="button" className="btn btn-ghost px-2 py-1" disabled={busy} title="Your plot becomes free; your own hideout stays as it is" onClick={() => { if (window.confirm('Move out? What you built on your plot here is cleared. Your own hideout stays as it is.')) void go({ action: 'leaveGroup' }); }}>Move out</button>
      </> : <button type="button" className="btn btn-gold px-4 py-1.5" disabled={busy} onClick={() => (g.plot !== null ? void go({ action: 'joinGroup' }) : setAsking(true))} data-testid="group-join">🏘 {g.plot !== null ? 'Go to the group hideout' : 'Join Group Hideout'}{people ? ` · ${people}` : ''}</button>}
      {g.guestOf && <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => void go({ action: 'goHome' })} data-testid="guest-back">🏠 To my own hideout</button>}
      {guest && createPortal(<div className="gate-call" role="alertdialog" aria-label="Somebody is at your gate" data-testid="gate-call"><i aria-hidden /><div><b>{guest.name} is at your gate</b><span>Let them into your own hideout?</span></div><button type="button" className="btn btn-gold px-3 py-1" disabled={busy} onClick={() => void go({ action: 'answer', id: guest.id, ok: true })} data-testid="gate-yes">Let them in</button><button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => void go({ action: 'answer', id: guest.id, ok: false })}>Not now</button></div>, document.body)}
      {said && <span role="status">{said}</span>}
      {asking && createPortal(<div className="fixed inset-0 z-[90] grid place-items-center bg-black/70 p-3" onClick={(e) => { if (e.target === e.currentTarget) setAsking(false); }}>
        <div role="dialog" aria-modal="true" aria-label="Join the group hideout" className="panel max-w-lg space-y-3 p-5 text-sm text-marble-200">
          <h2 className="font-display text-xl text-gold-200">Join the group hideout?</h2>
          <p>Six plots lie round a common green with the Obelisk. Your corner – what stands closest to your arrival at home – is set up on your plot, with your own chest. Everybody shapes the green, only you your plot. The more of you live there, the bigger it grows.</p>
          <div className="group-plots" role="radiogroup" aria-label="Your plot">{g.plots.map((p, i) => <button key={i} type="button" role="radio" aria-checked={!p && (plot ?? g.plots.findIndex((x) => !x)) === i} disabled={!!p} style={{ ['--turn' as string]: `${i * 60}deg` }} onClick={() => setPlot(i)}>{p ? p.name : `Plot ${i + 1}`}</button>)}<i aria-hidden>🔥</i></div>
          <p className="text-xs text-marble-400">Your own hideout stays; you can go back at any time.</p>
          <span className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={() => setAsking(false)}>Not now</button><button type="button" className="btn btn-gold" disabled={busy} onClick={() => void go({ action: 'joinGroup', ...(plot !== null ? { plot } : {}) })} data-testid="group-yes">{busy ? 'Moving in …' : 'Move in'}</button></span>
        </div></div>, document.body)}
      {editing && <Suspense fallback={null}><HideoutEditor group map={editing} onClose={() => { setEditing(null); game.online?.refresh(); void load(); }} onSaved={setSaid} /></Suspense>}
    </div>
  );
}

/** Something for a friend, from pack to pack – wherever they are (not in a fight). */
export function SendTo({ tokenId, item, refresh, done }: { tokenId: string; item: Item; refresh?: () => void; done?: (said: string) => void }) {
  const [friends, setFriends] = useState<Array<{ tokenId: string; name: string }> | null>(null), [busy, setBusy] = useState(false), [note, setNote] = useState(''), [qty, setQty] = useState(1);
  const no = item.locked ? 'Restricted by the Game Master' : item.bound ? 'Bound to this character' : '';
  const open = async () => { setNote(''); try { const l = (await api.downtime()).friends ?? []; setFriends(l); if (!l.length) setNote('Nobody else is in the party yet.'); } catch (e) { setNote(msg(e)); } };
  const send = async (to: string) => { setBusy(true); try { const r = await api.downtimeAction({ action: 'sendItem', tokenId, itemId: item.id, to, quantity: Math.min(qty, item.quantity) }); refresh?.(); done?.(r.message ?? 'Sent.'); setFriends(null); } catch (e) { setNote(msg(e)); } finally { setBusy(false); } };
  return <span className="send-to" data-testid="send-to">
    {!friends?.length ? <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={!!no} title={no || 'From your pack into theirs'} onClick={() => void open()} data-testid="send-open">✉ Send to …</button> : <>
      {item.quantity > 1 && <label>How many <input type="number" min={1} max={item.quantity} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(item.quantity, Math.round(Number(e.target.value)) || 1)))} /></label>}
      {friends.map((f) => <button key={f.tokenId} type="button" className="btn btn-gold px-2 py-0.5" disabled={busy} onClick={() => void send(f.tokenId)}>Send to {f.name}</button>)}<button type="button" className="text-marble-400" aria-label="Cancel" onClick={() => setFriends(null)}>✕</button></>}
    {note && <small role="status">{note}</small>}
  </span>;
}
