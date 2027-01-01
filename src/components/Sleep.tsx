/**
 * APEX 4.6 – the card of the sleepers: the time, who is ready for the night, getting up and signing out. The Game Master sees
 * who sleeps and sets the pace of a night that passes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../online/api';
import type { GameApi } from '../state/gameApi';
import { RestKit, type Kit } from './RestKit';
import { kitOwner } from './Rest';
import { SLEEP_MS, wishOf } from '../game/sleep';
import { clockText, nowMinute } from '../game/worldTime';

const CHECK_MS = 15_000, FLY_MS = 2500;
/** The world minute, ticking twice a second while the time runs fast. */
function useMinute(game: GameApi, on: boolean, fast: boolean) { const w = game.view.worldTime, [, tick] = useState(0); useEffect(() => { if (!on || (!w?.runningSince && !fast)) return; const t = window.setInterval(() => tick((n) => n + 1), fast ? 250 : 5000); return () => window.clearInterval(t); }, [on, fast, w?.runningSince, w?.rate]); return w ? nowMinute(w) : null; }

export function SleepCard({ game }: { game: GameApi }) {
  const s = game.view.sleep, gm = game.view.role === 'gm', mine = gm ? [] : game.view.tokens.filter((t) => t.kind === 'player' && !!t.details && s?.beds[t.id]).map((t) => t.id), lying = mine.length > 0, night = s?.night;
  const [busy, setBusy] = useState(false), [packing, setPacking] = useState<{ at: number; kits: Record<string, Kit> } | null>(null), [said, setSaid] = useState(''), minute = useMinute(game, !!s, !!night || mine.some((id) => !!s!.beds[id].nap)), refresh = game.online?.refresh;
  const act = useCallback(async (input: Record<string, unknown>, quiet = false) => { if (!quiet) setBusy(true); try { const r = await api.restAction(input); if (r.message) { setSaid(r.message); refresh?.(); } } catch (e) { if (!quiet) setSaid(e instanceof Error ? e.message : String(e)); } finally { if (!quiet) setBusy(false); } }, [refresh]);
  // back again: whoever signed out in bed gets up – unless the night is passing just now
  const first = useRef(true), known = !!game.view.tokens.length;
  useEffect(() => { if (!first.current || !known) return; first.current = false; if (!gm && !night && mine.some((id) => s!.beds[id].out)) void act({ action: 'wake' }, true); }, [known]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = night && minute !== null ? ((night.until - minute) / Math.max(1, game.view.worldTime?.rate ?? 1)) * 60_000 : null, nap = mine.map((id) => s!.beds[id].nap ?? 0).filter(Boolean).sort((a, b) => a - b)[0];
  const flying = !!night || !!nap, watch = lying || !!night; useEffect(() => { if (!watch) return; const t = window.setInterval(() => void act({ action: 'nightCheck' }, true), flying ? FLY_MS : CHECK_MS); return () => window.clearInterval(t); }, [watch, flying, act]);
  // the moment it is over: whoever sees it first brings the morning
  const ends = night ? `n${night.since}` : nap ? `a${nap}` : ''; useEffect(() => { if (!ends) return; const ms = night ? Math.max(0, left ?? 0) : Math.max(0, nap - Date.now()); const t = window.setTimeout(() => void act({ action: 'nightCheck' }, true), ms + 250 + Math.random() * 500); return () => window.clearTimeout(t); }, [ends]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!said) return; const t = window.setTimeout(() => setSaid(''), 8000); return () => window.clearTimeout(t); }, [said]);
  const here = Object.entries(s?.beds ?? {}).filter(([, b]) => !b.out), ready = here.filter(([, b]) => wishOf(b) && !b.nap);
  if (!lying && !night && !ready.length && !said) return null;
  const wish = mine.map((id) => wishOf(s!.beds[id])).find(Boolean) ?? null, name = (id: string) => game.view.tokens.find((t) => t.id === id)?.name ?? s?.need?.find((n) => n.id === id)?.name ?? 'A hero', others = (s?.need ?? []).filter((n) => !s!.beds[n.id]);
  const need = (s?.need ?? []).map((n) => <li key={n.id} data-on={!!s!.beds[n.id] || undefined}>{s!.beds[n.id] ? '✓' : '…'} {n.name}</li>), evening = night ? night.kind === 'evening' : wish === 'evening', total = SLEEP_MS, gone = night ? 1 - Math.max(0, left ?? 0) / total : nap ? 1 - Math.max(0, nap - Date.now()) / total : 0;
  if (!lying && !night) return createPortal(<div className="sleep-card is-small" role="status" data-testid="sleep-hint">{ready.length ? <><b>🌙 {ready.map(([id]) => name(id)).join(', ')}</b> {ready.some(([, b]) => wishOf(b) === 'morning') ? 'would like to sleep until morning.' : 'would like to wait for the evening.'}{gm ? '' : ' Lie down in a bed or a tent of the hideout, too.'}<ul>{need}</ul></> : said}</div>, document.body);
  const flies = !!night || !!nap;
  return createPortal(<div className="sleep-card" role="group" aria-label="Sleep" data-testid="sleep-card">
    <b>{night ? (evening ? 'The day passes' : 'Everybody sleeps') : nap ? `${mine.map(name).join(', ')} ${mine.length > 1 ? 'sleep' : 'sleeps'}` : `${mine.map(name).join(', ')} ${mine.length > 1 ? 'lie' : 'lies'} in bed`}</b>
    {minute !== null && <time>{clockText(minute)}</time>}
    {flies ? <><div className="sleep-bar"><i style={{ width: `${Math.max(0, Math.min(100, gone * 100))}%` }} /></div><p>{night ? (evening ? `In a moment it is ${clockText(night.until)}.` : `In a moment it is ${clockText(night.until)}, and a long rest takes effect.`) : 'In a moment you are rested. The others are up, so the clock of the world stays.'}</p></>
      : <><p>{wish === 'evening' ? 'The evening comes as soon as everybody who is online lies down.' : others.length ? 'Sleep alone and wake up rested – or lie down together, then the time flies for everybody.' : 'It takes a few moments, whatever the hour.'}</p>{(s?.need ?? []).length > 1 && <ul>{need}</ul>}</>}
    <div className="sleep-do">
      {!gm && !flies && <><button type="button" className="btn btn-gold px-3 py-1" disabled={busy} onClick={() => setPacking({ at: 0, kits: {} })} data-testid="sleep-agree">🌙 Sleep until morning</button>
        <button type="button" className={`btn ${wish === 'evening' ? 'btn-active' : 'btn-ghost'} px-3 py-1`} disabled={busy} title="No rest: only the time passes, for everybody" onClick={() => void act({ action: 'agree', yes: wish === 'evening' ? false : 'evening' })} data-testid="sleep-evening">🌇 Wait until evening</button></>}
      {lying && <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} title={night ? 'The time stops flying for everybody, without a long rest' : undefined} onClick={() => void act({ action: 'wake' })} data-testid="sleep-wake">Get up</button>}
      {lying && !flies && game.online && <button type="button" className="btn btn-ghost px-3 py-1" onClick={game.online.signOut} data-testid="sleep-out">Sign out, asleep</button>}
      {gm && night && <><button type="button" className="btn btn-gold px-3 py-1" disabled={busy} onClick={() => void act({ action: 'nightRate', rate: 'dawn' })} data-testid="night-dawn">{evening ? 'Evening now' : 'Morning now'}</button><button type="button" className="btn btn-ghost px-2 py-1" disabled={busy} onClick={() => void act({ action: 'nightRate', rate: 0 })}>Stop</button></>}
    </div>
    {said && <small role="status">{said}</small>}
    {packing && (() => { const id = mine[packing.at], who = id && kitOwner(game, id); if (!who) return null; return <RestKit key={id} who={who} busy={busy} title={mine.length > 1 ? `${who.name} goes to bed` : 'Good night'} onClose={() => setPacking(null)} onGo={(kit) => { const kits = kit ? { ...packing.kits, [id]: kit } : packing.kits; if (packing.at + 1 < mine.length) setPacking({ at: packing.at + 1, kits }); else { setPacking(null); void act({ action: 'agree', yes: 'morning', kits }); } }} />; })()}
  </div>, document.body);
}
