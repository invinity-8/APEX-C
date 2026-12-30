/** APEX 4.3 – quills: how they look, how one burns away, and the little window in which a found one gets its owner. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type HeroesStatus } from '../online/api';
import type { GameApi } from '../state/gameApi';
import { QUILL_NAME, type Quill } from '../game/heroes';
import { play } from '../audio/sound';

/** A single, heavy feather with a metal nib. `state`: held, spent (only its ash is left) or an empty place. */
export function QuillIcon({ kind, state = 'held', size = 56 }: { kind: Quill; state?: 'held' | 'spent' | 'empty'; size?: number }) {
  const dark = kind === 'black', vane = 'M34 74C20 66 12 50 15 33C18 18 30 6 47 1C44 9 46 13 51 14C46 18 46 21 50 24C45 28 46 32 48 36C47 52 43 65 34 74Z', shaft = 'M47 1C36 22 33 48 32 78C31 86 28 92 24 98';
  if (state !== 'held') return <svg viewBox="4 0 52 100" width={size * 0.56} height={size} aria-hidden className={`quill is-${state}`}><path d={vane} fill="none" stroke="#8d8474" strokeWidth="1.4" strokeDasharray={state === 'empty' ? '3 4' : undefined} opacity={state === 'empty' ? 0.45 : 0.6} />{state === 'spent' && <><path d={shaft} stroke="#8d8474" strokeWidth="1" opacity=".5" fill="none" />{[[24, 82], [33, 86], [28, 93], [38, 91], [19, 91], [43, 82]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.6" fill="#a39885" opacity=".75" />)}</>}</svg>;
  const lines = Array.from({ length: 15 }, (_, i) => { const f = i / 14, x = 45 - f * 12.5 - Math.sin(f * 3) * 1.5, y = 7 + f * 63; return `M${x.toFixed(1)} ${y.toFixed(1)}q${(-6 - Math.sin(f * 3.1) * 9).toFixed(1)} ${(-1 - f * 3).toFixed(1)} ${(-9 - Math.sin(f * 3.1) * 13).toFixed(1)} ${(7 - f * 6).toFixed(1)}M${x.toFixed(1)} ${y.toFixed(1)}q${(3 + Math.sin(f * 3) * 5).toFixed(1)} -3 ${(4 + Math.sin(f * 3) * 11).toFixed(1)} -5`; }).join('');
  return <svg viewBox="4 0 52 100" width={size * 0.56} height={size} aria-hidden className={`quill is-${kind}`}>
    <defs><linearGradient id={`q-${kind}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={dark ? '#5a5070' : '#ffffff'} /><stop offset=".45" stopColor={dark ? '#17131f' : '#e2eaf2'} /><stop offset="1" stopColor={dark ? '#050409' : '#a9b7c8'} /></linearGradient><clipPath id={`qc-${kind}`}><path d={vane} /></clipPath></defs>
    <path d={vane} fill={`url(#q-${kind})`} stroke={dark ? '#8a76b4' : '#fff'} strokeWidth="1.1" strokeLinejoin="round" /><path d={lines} clipPath={`url(#qc-${kind})`} stroke={dark ? '#7b6d9c' : '#8fa2b8'} strokeWidth=".75" opacity=".7" fill="none" /><path d="M13 44L22 45L15 50ZM17 58L26 57L21 63Z" fill={dark ? '#0b0910' : '#5c6b7d'} opacity={dark ? 1 : 0.35} />
    <path d={shaft} stroke={dark ? '#c3b2ea' : '#6d8199'} strokeWidth="1.9" fill="none" strokeLinecap="round" /><path d="M33.6 78L29 77C28 86 26 92 22 99C28 95 32 88 33.6 78Z" fill="#d2ab5c" stroke="#4a3517" strokeWidth=".8" />
  </svg>;
}

/** The quill writes one glowing line, crumbles and drifts away; then `done`. */
export function QuillBurn({ kind = 'black', done }: { kind?: Quill; done: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), end = useRef(done); end.current = done;
  useEffect(() => {
    const c = canvas.current!, g = c.getContext('2d')!, W = (c.width = 520), H = (c.height = 420), t0 = performance.now(), dark = kind === 'black', calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, LIFE = calm ? 700 : 3000; let raf = 0; play('page'); setTimeout(() => play('fire'), calm ? 0 : 1250);
    const line = (f: number) => ({ x: 120 + f * 280, y: 250 + Math.sin(f * 19) * 16 * (1 - f * 0.4) + Math.sin(f * 7) * 9 }), P = Array.from({ length: 260 }, (_, i) => { const r = (n: number) => { const x = Math.sin(i * 91.7 + n * 47.3) * 9871.3; return x - Math.floor(x); }, h = r(1); return { h, x: (r(2) - 0.5) * 42 * Math.sin(Math.PI * Math.min(1, h * 1.1 + 0.08)), y: -h * 190, vx: (r(3) - 0.3) * 130, vy: -40 - r(4) * 130, s: 1.4 + r(5) * 3.6, w: r(6) * 6 }; });
    const draw = (now: number) => {
      const t = Math.min(1, (now - t0) / LIFE), wr = Math.min(1, t / 0.42), br = Math.max(0, (t - 0.42) / 0.58); g.clearRect(0, 0, W, H); const tip = line(wr);
      g.lineCap = 'round'; g.globalCompositeOperation = 'lighter'; for (const [w, a] of [[9, 0.16], [3, 0.9]] as const) { g.beginPath(); for (let i = 0; i <= 80 * wr; i++) { const p = line(i / 80); if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); } g.strokeStyle = dark ? `rgba(186,150,255,${a * (1 - br * 0.9)})` : `rgba(235,246,255,${a * (1 - br * 0.9)})`; g.lineWidth = w; g.stroke(); } g.globalCompositeOperation = 'source-over';
      g.save(); g.translate(tip.x, tip.y); g.rotate(0.42 + Math.sin(now / 90) * 0.03 * (1 - br));
      for (const p of P) { const go = Math.max(0, br * 1.55 - (1 - p.h) * 0.55), x = p.x + p.vx * go * go + Math.sin(go * 6 + p.w) * 14 * go, y = p.y - 18 + p.vy * go, a = Math.max(0, 1 - go * 1.15); if (!a) continue; const hot = go > 0 && go < 0.22; g.globalAlpha = a; g.fillStyle = hot ? '#ffb45a' : dark ? (p.w > 3 ? '#1a1524' : '#3b334d') : p.w > 3 ? '#e9f0f7' : '#b9c6d6'; g.beginPath(); g.ellipse(x, y, p.s * (go ? 1 : 1.7), p.s * 0.7, p.w + go * 5, 0, 6.3); g.fill(); }
      g.globalAlpha = 1 - br; g.strokeStyle = dark ? '#a897cf' : '#8397ad'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-6, -100, 4, -200 * (1 - br * 0.6)); g.stroke(); g.fillStyle = '#c9a45a'; g.beginPath(); g.moveTo(-3.4, -20); g.lineTo(0, 1); g.lineTo(3.4, -20); g.fill(); g.restore(); g.globalAlpha = 1;
      if (t >= 1) { end.current(); return; } raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf);
  }, [kind]);
  return createPortal(<div className="quill-burn" role="status" aria-label="The quill is spent" data-testid="quill-burn"><canvas ref={canvas} /></div>, document.body);
}

/** Somebody picked up a quill: everybody sees it, and one is chosen. */
export function FoundQuills({ game }: { game: GameApi }) {
  const found = game.view.found ?? [], f = found[0], [s, setS] = useState<HeroesStatus | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [later, setLater] = useState('');
  useEffect(() => { if (!f) return; let live = true; setSaid(''); void api.heroes().then((r) => live && setS(r)).catch(() => undefined); return () => { live = false; }; }, [f?.id]);
  if (!f) return null; const who = game.view.tokens.find((t) => t.id === f.by)?.name ?? 'Somebody';
  if (later === f.id) return createPortal(<button type="button" className="quill-wait" title="A quill waits for its owner" onClick={() => setLater('')}><QuillIcon kind={f.kind} size={34} /></button>, document.body);
  const give = async (to: string) => { setBusy(true); try { setSaid((await api.heroesAction({ action: 'assign', id: f.id, to })).message ?? ''); game.online?.refresh(); } catch (e) { setSaid(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  return createPortal(<div className="quill-found" role="dialog" aria-label="A quill was found" data-testid="quill-found"><div><QuillIcon kind={f.kind} size={120} /><h2>{QUILL_NAME[f.kind]}</h2><p>{f.kind === 'black' ? 'It writes a new hero into the world. Once.' : 'It strikes out one death. Once.'}</p><p>{who} found it. Decide together: whose shall it be?</p>
    <span>{(s?.party ?? []).map((p) => <button key={p.key} type="button" className="btn btn-gold px-3 py-1.5" disabled={busy} onClick={() => void give(p.key)}>{p.name}</button>)}</span>{said && <p role="status" className="text-gold-200">{said}</p>}<button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setLater(f.id)}>Decide later</button></div></div>, document.body);
}
