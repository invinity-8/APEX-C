/** APEX 3.8 – at home: the way to the group hideout and back, always at the top of the map. */
import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../online/api';
import type { GameApi } from '../state/gameApi';
import type { SceneMap } from '../campaign/maps';
import type { Item } from '../game/types';
import { LandPicker, useDowntime } from './Downtime';

const HideoutEditor = lazy(() => import('./Downtime').then((m) => ({ default: m.HideoutEditor })));
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function GroupHome({ game, toPortal }: { game: GameApi; /** walks to the portal of one's own hideout and through it */ toPortal?: () => void }) {
  const { status, load } = useDowntime(game.view), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [editing, setEditing] = useState<SceneMap | null>(null), [lands, setLands] = useState(false);
  const g = status?.group; if (!g?.open) return null;
  const go = async (input: Record<string, unknown>) => { setBusy(true); setSaid(''); try { const r = await api.downtimeAction(input); if (!r.message) setSaid(''); game.online?.refresh(); await load(); } catch (e) { setSaid(msg(e)); } finally { setBusy(false); } };
  const there = g.members.filter((p) => p.there && !p.me).map((p) => p.name), guest = (status?.knocks ?? [])[0];
  return (
    <div className="group-home" data-testid="group-home">
      {g.here ? <>
        <b>🏘 Group hideout</b>
        {g.member && <><button type="button" className="btn btn-gold px-3 py-1" aria-expanded={lands} disabled={busy} onClick={() => setLands(!lands)} data-testid="group-lands-open">🌍 Land</button>
          <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy || !g.map} onClick={() => setEditing(g.map as SceneMap)} data-testid="group-edit">🔨 Shape it</button></>}
        <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => void go({ action: 'goHome' })} data-testid="group-back">🏠 To my own hideout</button>
      </> : !g.guestOf && <button type="button" className="btn btn-gold px-4 py-1.5" disabled={busy} title={g.member ? 'Your figure walks through the portal' : 'A portal opens here; it stays'} onClick={() => (g.member ? (toPortal ? toPortal() : void go({ action: 'joinGroup' })) : void go({ action: 'openPortal' }))} data-testid="group-join">🌀 {g.member ? 'Through the portal to the group hideout' : 'Join Group Hideout'}{there.length ? ` · ${there.join(', ')} there` : ''}</button>}
      {g.guestOf && <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => void go({ action: 'goHome' })} data-testid="guest-back">🏠 To my own hideout</button>}
      {guest && createPortal(<div className="gate-call" role="alertdialog" aria-label="Somebody is at your portal" data-testid="gate-call"><i aria-hidden /><div><b>{guest.name} is at your portal</b><span>Let them into your own hideout?</span></div><button type="button" className="btn btn-gold px-3 py-1" disabled={busy} onClick={() => void go({ action: 'answer', id: guest.id, ok: true })} data-testid="gate-yes">Let them in</button><button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => void go({ action: 'answer', id: guest.id, ok: false })}>Not now</button></div>, document.body)}
      {said && <span role="status">{said}</span>}
      {lands && g.here && g.member && <div className="group-home-lands panel" data-testid="group-home-lands">
        <LandPicker lands={status?.lands ?? []} variants={status?.variants ?? []} biome={g.biome} variant={g.variant} busy={busy} pick={(biome, variant) => void go({ action: 'groupLand', biome, variant })} />
        <p>Square, market and portals are always in the same places. What you built beside them goes with the old land{g.back ? '; you can go back once' : ''}.</p>
        <span>{g.back && <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => void go({ action: 'groupBack' })} data-testid="group-land-back">↩ The land before</button>}<button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => { if (window.confirm('Leave the group hideout? Your portal closes; your own hideout stays as it is.')) { setLands(false); void go({ action: 'leaveGroup' }); } }}>Leave the group hideout</button></span>
      </div>}
      {editing && <Suspense fallback={null}><HideoutEditor group map={editing} onClose={() => { setEditing(null); game.online?.refresh(); void load(); }} onSaved={setSaid} /></Suspense>}
    </div>
  );
}

/** Something for a friend, from pack to pack – wherever they are (not in a fight). */
export function SendTo({ tokenId, item, friends, refresh, done }: { tokenId: string; item: Item; friends: Array<{ tokenId: string; name: string }>; refresh?: () => void; done?: (said: string) => void }) {
  const [busy, setBusy] = useState(false), [note, setNote] = useState(''), [qty, setQty] = useState(item.quantity);
  const no = item.locked ? 'Restricted by the Game Master' : item.bound ? 'Bound to this character' : ''; if (no || !friends.length) return no ? <small className="text-marble-400">✉ {no}</small> : null;
  const send = async (to: string) => { setBusy(true); try { const r = await api.downtimeAction({ action: 'sendItem', tokenId, itemId: item.id, to, quantity: Math.min(qty, item.quantity) }); refresh?.(); done?.(r.message ?? 'Sent.'); } catch (e) { setNote(msg(e)); } finally { setBusy(false); } };
  return <span className="send-to" data-testid="send-to">✉ Send
    {item.quantity > 1 && <input type="number" aria-label="How many" min={1} max={item.quantity} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(item.quantity, Math.round(Number(e.target.value)) || 1)))} />} to
    {friends.map((f) => <button key={f.tokenId} type="button" className="btn btn-ghost px-2.5 py-1" disabled={busy} title={`From your pack into ${f.name}’s`} onClick={() => void send(f.tokenId)}>{f.name}</button>)}
    {note && <small role="status">{note}</small>}
  </span>;
}
