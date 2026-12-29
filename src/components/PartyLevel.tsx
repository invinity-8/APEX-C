/** APEX 3.8 – levels: the GM's dialog, the player's great moment, and the buttons on the character page. */
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type PartyLevelStatus } from '../online/api';
import type { GameApi } from '../state/gameApi';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** GM: who stands where, who may rise, who asks. */
export function ManageParty({ game }: { game: GameApi }) {
  const [open, setOpen] = useState(false), [s, setS] = useState<PartyLevelStatus | null>(null), [said, setSaid] = useState(''), [busy, setBusy] = useState(false), asks = Object.keys(game.view.party?.asks ?? {}).length;
  const load = useCallback(async () => { try { setS(await api.partyLevel()); } catch (e) { setSaid(msg(e)); } }, []); useEffect(() => { if (open) void load(); }, [open, load, game.view.party]);
  const act = async (input: Record<string, unknown>) => { setBusy(true); try { const r = await api.partyLevelAction(input); setSaid(r.message ?? ''); game.online?.refresh(); await load(); } catch (e) { setSaid(msg(e)); } finally { setBusy(false); } };
  return <>
    <button type="button" className="btn btn-gold w-full" onClick={() => setOpen(true)} data-testid="manage-party">⬆ Manage Party Level{asks ? <span className="party-asks">{asks}</span> : null}</button>
    {open && createPortal(<div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/70 p-3" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div role="dialog" aria-modal="true" aria-label="Manage party level" className="panel party-level">
        <header><h2>Party level</h2><button type="button" aria-label="Close" onClick={() => setOpen(false)}>✕</button></header>
        <p>Players can only take a level you grant. Everybody sees the golden light on the map; the arrow stays over a hero until the level is taken.</p>
        {s && <>
          <div className="party-level-top"><label>Party level <input type="number" min={1} max={20} value={s.level} disabled={busy} onChange={(e) => { const n = Number(e.target.value); if (n >= 1 && n <= 20) void act({ action: 'setLevel', level: n }); }} data-testid="party-level" /></label><small>Enemies with a class, random encounters and leaders of bands are measured by it.</small>
            <button type="button" className="btn btn-gold px-4 py-2" disabled={busy} onClick={() => void act({ action: 'grant' })} data-testid="grant-all">✨ Level up for everybody</button></div>
          <ul>{s.heroes.map((h) => <li key={h.tokenId}>
            <b>{h.name}</b><span>{h.level === null ? 'no level on the sheet' : `Level ${h.level}`}{h.allowed ? <em> → may rise to {h.allowed}</em> : null}{h.respec !== null ? <em> · may be made anew</em> : null}</span>
            {h.level !== null && h.level < 20 && <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'grant', tokenIds: [h.tokenId] })}>⬆ Level up</button>}
            {h.respec === null && h.level !== null && <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} title="Build this hero anew, up to the same level. A backup of the sheet is kept." onClick={() => void act({ action: 'respec', tokenId: h.tokenId })}>↺ Allow respec</button>}
            {(h.allowed !== null || h.respec !== null) && <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'revoke', tokenId: h.tokenId })}>Take back</button>}
            {h.ask && <p data-testid="level-ask">{h.ask.kind === 'respec' ? '↺ asks for a respec' : '⬆ asks for a level-up'}{h.ask.note ? `: “${h.ask.note}”` : ''} <button type="button" className="btn btn-gold px-2 py-0.5" disabled={busy} onClick={() => void act(h.ask!.kind === 'respec' ? { action: 'respec', tokenId: h.tokenId } : { action: 'grant', tokenIds: [h.tokenId] })}>Allow</button> <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'unask', tokenId: h.tokenId })}>Not now</button></p>}
          </li>)}</ul></>}
        {said && <p role="status" className="text-gold-200">{said}</p>}
      </div></div>, document.body)}
  </>;
}

/** The moment itself: “LEVEL UP” across the screen, once per grant, never in the way of a click. */
export function LevelBanner({ game }: { game: GameApi }) {
  const cheer = game.view.party?.cheer, mine = game.view.role === 'player' ? cheer?.tokens.filter((id) => game.view.party!.rise[id] && game.view.tokens.some((t) => t.id === id && !!t.details)) ?? [] : [], [show, setShow] = useState<number | null>(null), key = cheer && mine.length ? cheer.at : 0;
  useEffect(() => {
    if (!key) return; const seen = Number(localStorage.getItem('apex.cheer') ?? 0); if (seen >= key) return; localStorage.setItem('apex.cheer', String(key)); setShow(key); const t = window.setTimeout(() => setShow(null), 5200); return () => window.clearTimeout(t);
  }, [key]);
  if (!show || !mine.length) return null; const name = game.view.tokens.find((t) => t.id === mine[0])?.name ?? '';
  return createPortal(<div className="level-banner" role="status" data-testid="level-banner"><i aria-hidden /><b>Level Up</b><span>{name} may rise to level {game.view.party!.rise[mine[0]]} – on the character page</span></div>, document.body);
}

/** On the character page: rise when allowed, else ask. */
export function LevelButtons({ game, tokenId, isGm, onLevel, onRespec }: { game: GameApi; tokenId: string; isGm: boolean; onLevel: () => void; onRespec: () => void }) {
  const p = game.view.party, to = p?.rise[tokenId], again = p?.respec[tokenId], ask = p?.asks[tokenId], [open, setOpen] = useState(false), [note, setNote] = useState(''), [said, setSaid] = useState('');
  const act = async (input: Record<string, unknown>) => { try { const r = await api.partyLevelAction({ tokenId, ...input }); setSaid(r.message ?? ''); setOpen(false); setNote(''); game.online?.refresh(); } catch (e) { setSaid(msg(e)); } };
  if (isGm) return <button className="btn btn-gold" onClick={onLevel} data-testid="level-up">▲ Level up</button>;
  return <span className="level-buttons">
    {to ? <button className="btn btn-gold level-ready" onClick={onLevel} data-testid="level-up">⬆ Level up to {to}</button> : null}
    {again !== undefined && !to ? <button className="btn btn-gold level-ready" onClick={onRespec} data-testid="respec">↺ Build anew (up to level {again})</button> : null}
    {!to && again === undefined && (ask ? <button className="btn btn-ghost" title="Your GM has been asked. Click to take it back." onClick={() => void act({ action: 'unask' })}>⏳ {ask === 'respec' ? 'Respec' : 'Level-up'} requested ✕</button> : <button className="btn btn-ghost" onClick={() => setOpen(!open)} data-testid="level-ask-open">⬆ Request …</button>)}
    {open && <span className="level-ask-box"><input value={note} maxLength={300} placeholder="A word to your GM (optional)" aria-label="A word to your GM" onChange={(e) => setNote(e.target.value)} /><button className="btn btn-gold px-3 py-1" onClick={() => void act({ action: 'ask', kind: 'level', note })} data-testid="ask-level">Request level-up</button><button className="btn btn-ghost px-3 py-1" title="Choose class, abilities and spells again; same level as now" onClick={() => void act({ action: 'ask', kind: 'respec', note })} data-testid="ask-respec">Request respec</button></span>}
    {said && <small role="status">{said}</small>}
  </span>;
}
