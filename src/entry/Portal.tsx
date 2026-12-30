/** APEX 4.3 – the gate: a half-round arch of ancient blocks, a blue whirl inside. It wakes under the pointer and draws one in. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { play, unlockSound } from '../audio/sound';
import { startSwirl, type Swirl } from './swirl';

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
/** Straight-line runes of our own, in a −5 … 5 field. */
const RUNES = ['M0-6V6M0-6L4-2M0 0L-4 4', 'M-3-6V6M3-6V6M-3-2L3 2', 'M0-6L4 0L0 6L-4 0Z', 'M-4-6L4-2L-4 2L4 6', 'M0-6V6M-4-3L0 0L4-3', 'M-4-6V6M-4-6L4 0L-4 1', 'M0-6V6M-4 2L0 6L4 2M-4-6H4', 'M-4 6L0-6L4 6M-2 1H2'];
const CX = 300, CY = 262, IN = 158, OUT = 226, BASE = 470;

function Stones() {
  const blocks = useMemo(() => {
    const r = rng(77), blocks: Array<{ d: string; hi: string; tone: number; rune?: string; x: number; y: number; turn: number; i: number }> = [], j = (n: number) => (r() - 0.5) * n, N = 13;
    const poly = (p: Array<[number, number]>) => `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
    for (let i = 0; i < N; i++) { // the arch, the keystone a little larger
      const a0 = Math.PI + (i / N) * Math.PI + 0.012, a1 = Math.PI + ((i + 1) / N) * Math.PI - 0.012, key = i === 6, o = OUT + (key ? 16 : j(9)), n = IN - (key ? 7 : 0), at = (a: number, q: number): [number, number] => [CX + Math.cos(a) * q + j(3.4), CY + Math.sin(a) * q + j(3.4)], m = (a0 + a1) / 2, q = [at(a0, n), at(a0, (n + o) / 2), at(a0 + 0.02, o), at(m, o + 3), at(a1 - 0.02, o), at(a1, (n + o) / 2), at(a1, n)];
      blocks.push({ d: poly(q), hi: `M${q[1].map((v) => v.toFixed(1)).join(' ')}L${q[2].map((v) => v.toFixed(1)).join(' ')}L${q[3].map((v) => v.toFixed(1)).join(' ')}L${q[4].map((v) => v.toFixed(1)).join(' ')}`, tone: r(), rune: RUNES[i % RUNES.length], x: CX + Math.cos(m) * (IN + OUT) / 2, y: CY + Math.sin(m) * (IN + OUT) / 2, turn: (m * 180) / Math.PI + 90, i });
    }
    for (const side of [-1, 1]) { let y = CY + 3; let k = 0; while (y < BASE) { const h = Math.min(BASE - y, 44 + r() * 22), x0 = CX + side * (IN + j(3)), x1 = CX + side * (OUT + (k % 2 ? 9 : 0) + j(8)), q: Array<[number, number]> = [[x0, y], [x1, y + j(4)], [x1 + j(6), y + h * 0.5], [x1 + j(4), y + h - 3], [x0 + j(2), y + h - 3]]; blocks.push({ d: poly(q), hi: `M${q[0].map((v) => v.toFixed(1)).join(' ')}L${q[1].map((v) => v.toFixed(1)).join(' ')}`, tone: r(), rune: k < 3 ? RUNES[(k + (side > 0 ? 4 : 1)) % RUNES.length] : undefined, x: (x0 + x1) / 2, y: y + h / 2 - 1, turn: 0, i: 13 + k }); y += h; k++; } }
    return blocks;
  }, []);
  return <svg viewBox="0 0 600 560" className="gate-stones" aria-hidden="true">
    <defs>
      <linearGradient id="gate-s1" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stopColor="#5b6472" /><stop offset=".5" stopColor="#343b47" /><stop offset="1" stopColor="#1b2029" /></linearGradient>
      <linearGradient id="gate-s2" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stopColor="#4a5160" /><stop offset=".6" stopColor="#2a303b" /><stop offset="1" stopColor="#161a22" /></linearGradient>
      <linearGradient id="gate-s3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#454c59" /><stop offset="1" stopColor="#12151c" /></linearGradient>
      <filter id="gate-rough" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".045 .06" numOctaves="4" seed="8" result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale="5" result="d" /><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="3" seed="3" result="g" /><feColorMatrix in="g" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1.5 -.62" result="s" /><feComposite in="s" in2="d" operator="in" result="t" /><feMerge><feMergeNode in="d" /><feMergeNode in="t" /></feMerge></filter>
      <filter id="gate-glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="3.2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
    </defs>
    <g filter="url(#gate-rough)">
      <path d="M20 556L44 512L556 512L582 556Z" fill="url(#gate-s3)" stroke="#07090d" strokeWidth={3} /><path d="M44 512L64 488L538 488L556 512Z" fill="#3a414d" stroke="#07090d" strokeWidth={3} /><path d="M62 488L78 468L148 468L148 488ZM452 488L452 468L522 468L538 488Z" fill="#4a5260" stroke="#07090d" strokeWidth={3} />
      {blocks.map((b, i) => <g key={i}><path d={b.d} fill={`url(#gate-s${b.tone > 0.5 ? 1 : 2})`} stroke="#07090d" strokeWidth={3.4} strokeLinejoin="round" /><path d={b.hi} fill="none" stroke="#9fb0c8" strokeOpacity={0.28} strokeWidth={2.4} /></g>)}
      <path d="M118 150l14 22-7 16 12 20M470 330l-16 20 9 18-13 25M250 52l6 22-10 14" stroke="#07090d" strokeWidth={2.4} fill="none" />
    </g>
    <g className="gate-runes" filter="url(#gate-glow)">{blocks.map((b, i) => b.rune && <path key={i} d={b.rune} transform={`translate(${b.x.toFixed(1)} ${b.y.toFixed(1)}) rotate(${b.turn.toFixed(1)}) scale(2.1)`} style={{ animationDelay: `${(b.i * 0.23) % 3}s` }} />)}</g>
  </svg>;
}

export function Portal({ onEnter }: { onEnter: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), swirl = useRef<Swirl | null>(null), [dive, setDive] = useState(false), done = useRef(onEnter); done.current = onEnter;
  useEffect(() => { swirl.current = canvas.current ? startSwirl(canvas.current, { scale: 0.75 }) : null; return () => { swirl.current?.stop(); swirl.current = null; }; }, []);
  const go = () => { if (dive) return; unlockSound(); play('charge'); setDive(true); swirl.current?.set({ heat: 1, dive: 1 }); const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; setTimeout(() => play('door'), 420); setTimeout(() => done.current(), calm ? 200 : 1150); }, warm = (heat: number) => swirl.current?.set({ heat });
  return <><button type="button" className={`gate${dive ? ' is-dive' : ''}`} onClick={go} onPointerEnter={() => warm(1)} onPointerLeave={() => !dive && warm(0)} onFocus={() => warm(0.7)} onBlur={() => !dive && warm(0)} aria-label="Enter" data-testid="gate" autoFocus>
    <span className="gate-halo" aria-hidden /><span className="gate-hole" aria-hidden><canvas ref={canvas} /></span><Stones /><span className="gate-pool" aria-hidden />
  </button>{dive && <span className="gate-flash" aria-hidden />}</>;
}
/** The whirl as a quiet background (sign-in, choosing a hero). */
export function SwirlField({ grey = 0, className = '' }: { grey?: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const s = canvas.current ? startSwirl(canvas.current, { scale: 0.32, fps: 30, grey }) : null; return () => s?.stop(); }, [grey]);
  return <div className={`swirl-field ${className}`} aria-hidden><canvas ref={canvas} /></div>;
}
