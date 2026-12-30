/**
 * APEX 4.6 – the card of the sleepers: the time, who is ready for the night, getting up and signing out. The Game Master sees
 * who sleeps and sets the pace of a night that passes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../online/api';
import type { GameApi } from '../state/gameApi';
import { NIGHT_RATES, isEvening } from '../game/sleep';
import { clockText, nowMinute } from '../game/worldTime';

const CHECK_MS = 15_000;
/** The world minute, ticking twice a second while the time runs fast. */
function useMinute(game: GameApi, on: boolean) { const w = game.view.worldTime, [, tick] = useState(0); useEffect(() => { if (!on || !w?.runningSince) return; const t = window.setInterval(() => tick((n) => n + 1), (w.rate ?? 1) > 1 ? 500 : 5000); return () => window.clearInterval(t); }, [on, w?.runningSince, w?.rate]); return w ? nowMinute(w) : null; }

export function SleepCard({ game }: { game: GameApi }) {
  const s = game.view.sleep, gm = game.view.role === 'gm', mine = gm ? [] : game.view.tokens.filter((t) => t.kind === 'player' && !!t.details && s?.beds[t.id]).map((t) => t.id), lying = mine.length > 0, night = s?.night;
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(''), minute = useMinute(game, !!s), refresh = game.online?.refresh;
  const act = useCallback(async (input: Record<string, unknown>, quiet = false) => { if (!quiet) setBusy(true); try { const r = await api.restAction(input); if (r.message) { setSaid(r.message); refresh?.(); } } catch (e) { if (!quiet) setSaid(e instanceof Error ? e.message : String(e)); } finally { if (!quiet) setBusy(false); } }, [refresh]);
  // back again: whoever signed out in bed gets up – unless the night is passing just now
  const first = useRef(true), known = !!game.view.tokens.length;
  useEffect(() => { if (!first.current || !known) return; first.current = false; if (!gm && !night && mine.some((id) => s!.beds[id].out)) void act({ action: 'wake' }, true); }, [known]); // eslint-disable-line react-hooks/exhaustive-deps
  const dawnIn = night && minute !== null ? (night.until - minute) / Math.max(1, game.view.worldTime?.rate ?? 1) : null, over = dawnIn !== null && dawnIn <= 0;
  const watch = lying || !!night; useEffect(() => { if (!watch) return; const t = window.setInterval(() => void act({ action: 'nightCheck' }, true), CHECK_MS); return () => window.clearInterval(t); }, [watch, act]);
  useEffect(() => { if (!over) return; const t = window.setTimeout(() => void act({ action: 'nightCheck' }, true), 300 + Math.random() * 1500); return () => window.clearTimeout(t); }, [over, act]);
  useEffect(() => { if (!said) return; const t = window.setTimeout(() => setSaid(''), 8000); return () => window.clearTimeout(t); }, [said]);
  const here = Object.entries(s?.beds ?? {}).filter(([, b]) => !b.out), ready = here.some(([, b]) => b.yes);
  if (!lying && !night && !ready && !said) return null;
  const evening = minute !== null && isEvening(minute), yes = mine.some((id) => s!.beds[id].yes), name = (id: string) => game.view.tokens.find((t) => t.id === id)?.name ?? s?.need?.find((n) => n.id === id)?.name ?? 'A hero';
  const need = (s?.need ?? []).map((n) => <li key={n.id} data-on={!!(s!.beds[n.id]?.yes || s!.beds[n.id]?.out) || undefined}>{s!.beds[n.id]?.yes || s!.beds[n.id]?.out ? '✓' : '…'} {n.name}</li>);
  if (!lying && !night) return createPortal(<div className="sleep-card is-small" role="status" data-testid="sleep-hint">{ready ? <><b>🌙 {here.filter(([, b]) => b.yes).map(([id]) => name(id)).join(', ')}</b> {gm ? 'would like to sleep until morning.' : 'would like to sleep until morning. Lie down in a bed or a tent of the hideout, too.'}<ul>{need}</ul></> : said}</div>, document.body);
  return createPortal(<div className="sleep-card" role="group" aria-label="Sleep" data-testid="sleep-card">
    <b>{night ? 'The night passes' : `${mine.map(name).join(', ')} ${mine.length > 1 ? 'lie' : 'lies'} in bed`}</b>
    {minute !== null && <time>{clockText(minute)}</time>}
    {night ? <><div className="sleep-bar"><i style={{ width: `${Math.max(0, Math.min(100, 100 - ((night.until - (minute ?? 0)) / (12 * 60)) * 100))}%` }} /></div><p>×{game.view.worldTime?.rate ?? 1} · dawn at {clockText(night.until)}{dawnIn !== null && dawnIn > 0 ? `, in ${dawnIn >= 1 ? `${Math.ceil(dawnIn)} min` : 'a moment'}` : ''} · then a long rest takes effect</p></>
      : evening ? <><p>When everybody who is here sleeps, the night passes quickly and you wake rested.</p><ul>{need}</ul></> : <p>It is still day. The night’s sleep begins at 18:00. You can stay in bed or sign out.</p>}
    <div className="sleep-do">
      {!gm && !night && evening && <button type="button" className={`btn ${yes ? 'btn-ghost' : 'btn-gold'} px-3 py-1`} disabled={busy} onClick={() => void act({ action: 'agree', yes: !yes })} data-testid="sleep-agree">{yes ? 'Not yet after all' : '🌙 Sleep until morning'}</button>}
      {lying && <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} title={night ? 'The night ends for everybody, without a long rest' : undefined} onClick={() => void act({ action: 'wake' })} data-testid="sleep-wake">Get up</button>}
      {lying && game.online && <button type="button" className="btn btn-ghost px-3 py-1" onClick={game.online.signOut} data-testid="sleep-out">Sign out, asleep</button>}
      {gm && night && <>{NIGHT_RATES.map((r) => <button key={r} type="button" className={`btn ${game.view.worldTime?.rate === r ? 'btn-active' : 'btn-ghost'} px-2 py-1`} disabled={busy} onClick={() => void act({ action: 'nightRate', rate: r })}>×{r}</button>)}<button type="button" className="btn btn-gold px-3 py-1" disabled={busy} onClick={() => void act({ action: 'nightRate', rate: 'dawn' })} data-testid="night-dawn">Morning now</button><button type="button" className="btn btn-ghost px-2 py-1" disabled={busy} onClick={() => void act({ action: 'nightRate', rate: 0 })}>Stop the night</button></>}
    </div>
    {said && <small role="status">{said}</small>}
  </div>, document.body);
}
