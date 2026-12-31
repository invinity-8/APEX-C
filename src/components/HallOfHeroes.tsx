/** APEX 4.3 – the Hall of Heroes: everybody may walk through it; whoever led a hero writes what shall be remembered. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApexEmblem } from './brand';
import { DEFAULT_LOOK } from '../game/figure';
import { DEED, DEEDS, EPITAPH } from '../game/heroes';
import { api, type HallEntry, type HeroesStatus } from '../online/api';
import type { HallView } from './map/hall3d';
import '../entry/entry.css';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export function HallOfHeroes({ start, onClose, inside = false }: { /** whose niche one comes to first */ start?: string; onClose?: () => void; /** as a page of the game */ inside?: boolean }) {
  const [s, setS] = useState<HeroesStatus | null>(null), [error, setError] = useState(''), [at, setAt] = useState(0), [edit, setEdit] = useState<{ epitaph: string; deeds: string } | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), canvas = useRef<HTMLCanvasElement>(null), view = useRef<HallView | null>(null), drag = useRef<{ x: number; moved: number } | null>(null);
  const load = useCallback(async () => { try { setS(await api.heroes()); setError(''); } catch (e) { setError(msg(e)); } }, []); useEffect(() => { void load(); }, [load]);
  const list = s?.hall ?? [], key = list.map((h) => h.id).join(), f: HallEntry | undefined = list[at], go = (i: number) => { if (!list.length) return; view.current?.look(Math.max(0, Math.min(list.length - 1, i))); setEdit(null); setSaid(''); }, step = (d: number) => go((view.current?.at() ?? at) + d);
  useEffect(() => {
    if (!list.length || !canvas.current) return; let live = true, watch: ResizeObserver | null = null; const el = canvas.current;
    void Promise.all([import('./map/hall3d'), import('./map/figureSnapshot').then((m) => m.portraitsReady())]).then(([m]) => { if (!live) return; view.current = m.openHall(el, list.map((h) => ({ id: h.id, name: h.name, line: h.line || h.title, look: h.look ?? DEFAULT_LOOK })), Math.max(0, start ? list.findIndex((h) => h.id === start) : list.length - 1), setAt); watch = new ResizeObserver(() => view.current?.resize()); watch.observe(el); }).catch((e) => setError(msg(e)));
    return () => { live = false; watch?.disconnect(); view.current?.dispose(); view.current = null; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined); keys.current = (e) => { if (/^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement)?.tagName)) return; if (/^(ArrowRight|d)$/.test(e.key)) step(1); if (/^(ArrowLeft|a)$/.test(e.key)) step(-1); if (e.key === 'Escape') onClose?.(); };
  useEffect(() => { const k = (e: KeyboardEvent) => keys.current(e); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  const act = async (input: Record<string, unknown>) => { setBusy(true); try { const r = await api.heroesAction(input); setSaid(r.message ?? ''); setEdit(null); await load(); } catch (e) { setSaid(msg(e)); } finally { setBusy(false); } };
  return <main className={`hall${inside ? ' is-inside' : ''}`} data-testid="hall">
    {list.length > 0 && <canvas key={key} ref={canvas} aria-label="The Hall of Heroes" onPointerDown={(e) => { drag.current = { x: e.clientX, moved: 0 }; }} onPointerMove={(e) => { const d = drag.current; if (!d) return; const dx = e.clientX - d.x; d.x = e.clientX; d.moved += Math.abs(dx); view.current?.nudge(-dx * 0.0016); }}
      onPointerUp={(e) => { const d = drag.current; drag.current = null; const b = e.currentTarget.getBoundingClientRect(); if (d && d.moved < 6) { const i = view.current?.pick(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); if (typeof i === 'number') go(i); } }} onPointerLeave={() => { drag.current = null; }} onWheel={(e) => { const w = e.currentTarget as HTMLCanvasElement & { t?: number }, now = Date.now(); if (now - (w.t ?? 0) < 320) return; w.t = now; step(e.deltaY + e.deltaX > 0 ? 1 : -1); }} />}
    <header><h1>Hall of Heroes</h1>{onClose && <button type="button" className="btn btn-ghost" onClick={onClose} data-testid="hall-close">← Back to the living</button>}</header>
    {!s && !error && <div className="hall-empty"><ApexEmblem loading className="h-28 w-28 grayscale" /></div>}{error && <p role="alert" className="hall-empty">{error}</p>}
    {s && !list.length && <div className="hall-empty"><p>The niches are empty. May it stay so for a long time.</p></div>}
    {list.length > 1 && <nav aria-label="Niches"><button type="button" aria-label="Previous" disabled={at <= 0} onClick={() => step(-1)}>‹</button><span>{at + 1} / {list.length}</span><button type="button" aria-label="Next" disabled={at >= list.length - 1} onClick={() => step(1)}>›</button></nav>}
    {f && <aside key={f.id} data-testid="hall-entry"><h2>{f.name}</h2><p className="hall-line">{f.line || f.title}{f.player ? ` · led by ${f.player}` : ''}</p><p className="hall-fell">{f.retired ? 'Laid down their arms on day' : 'Fell on day'} {f.day}{f.where ? ` in ${f.where}` : ''}{f.by ? `, slain by ${f.by}` : ''}.</p>
      {edit ? <form onSubmit={(e) => { e.preventDefault(); void act({ action: 'inscribe', id: f.id, epitaph: edit.epitaph, deeds: edit.deeds.split('\n') }); }}><label>Words over the niche<textarea rows={2} maxLength={EPITAPH} value={edit.epitaph} onChange={(e) => setEdit({ ...edit, epitaph: e.target.value })} data-testid="hall-epitaph" /></label><label>Deeds, one per line (up to {DEEDS})<textarea rows={7} maxLength={DEEDS * (DEED + 1)} value={edit.deeds} onChange={(e) => setEdit({ ...edit, deeds: e.target.value })} data-testid="hall-deeds" /></label><span><button className="btn btn-gold px-3 py-1" disabled={busy}>Carve it in stone</button><button type="button" className="btn btn-ghost px-2 py-1" onClick={() => setEdit(null)}>Cancel</button></span></form>
        : <>{f.epitaph && <blockquote>“{f.epitaph}”</blockquote>}<dl>{([['Fights won', f.record.fights], ['Foes', f.record.foes], ['Treasures', f.record.finds], ['Obelisk', f.record.tier ? `tier ${f.record.tier}` : 0]] as const).map(([l, n]) => (n ? <div key={l}><dt>{l}</dt><dd>{n}</dd></div> : null))}</dl>{f.deeds.length > 0 && <><h3>Deeds</h3><ul>{f.deeds.map((d, i) => <li key={i}>{d}</li>)}</ul></>}
          <span>{f.mine && <button type="button" className="btn btn-ghost px-3 py-1" onClick={() => setEdit({ epitaph: f.epitaph, deeds: f.deeds.join('\n') })} data-testid="hall-edit">✎ Write</button>}{(s?.role === 'gm' || (f.retired && f.mine)) && <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => { if (window.confirm(`${f.retired ? `Call ${f.name} back?` : `Bring ${f.name} back to life?`} The chest with the gear stays where it is.`)) void act({ action: 'fromHall', id: f.id }); }}>{f.retired ? 'Call back' : 'Bring back to life'}</button>}</span></>}
      {said && <p role="status" className="text-amber-100">{said}</p>}</aside>}
  </main>;
}
