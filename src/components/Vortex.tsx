/**
 * APEX 4.0 – the way into the Obelisk (and out of it): the screen winds itself shut in a spiral – black, with blue and
 * turquoise light along the blades –, holds while the other side loads, and winds itself open again.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { play } from '../audio/sound';
import { paintPassage } from './passages';

/** spiral: the Obelisk · gate: blue rune ring · mist, ink, blades (great wings close), burn (the picture burns away) */
export type Passage = 'spiral' | 'gate' | 'mist' | 'ink' | 'blades' | 'burn';
interface Run { done: () => boolean; kind: Passage; /** starts shut: the new place is there already and only has to show itself */ shut?: boolean }
let begin: ((r: Run) => void) | null = null, running = false;
export const vortexRunning = () => running;
/** Starts the spiral; it opens again as soon as `until` holds (at the latest after 14 seconds). */
export function playVortex(until: () => boolean) { playPassage('spiral', until); }
export function playPassage(kind: Passage, until: () => boolean, shut = false) { if (!running) begin?.({ done: until, kind, shut }); }
const LANDS: Passage[] = ['mist', 'ink', 'blades', 'burn', 'gate'];
/** Every place has its own way in (always the same one). */
export const passageOf = (sceneId: string): Passage => LANDS[[...sceneId].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % LANDS.length];
/** APEX 4.3 – another scene is on the table: it opens out of mist, ink, wings, fire or a rune ring. */
export function useScenePassage(sceneId: string | null | undefined, seen = true) {
  const was = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => { const old = was.current; was.current = sceneId; if (!seen || !sceneId || !old || old === sceneId || running) return; const at = performance.now(); playPassage(passageOf(sceneId), () => performance.now() - at > 650, true); }, [sceneId]); // eslint-disable-line react-hooks/exhaustive-deps
}

const CLOSE = 1050, OPEN = 1150, MAX = 14_000, ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2);

export function Vortex() {
  const [until, setUntil] = useState<Run | null>(null), canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => { const mine = (r: Run) => { running = true; setUntil(r); play(r.kind === 'blades' ? 'swing' : r.kind === 'burn' ? 'fire' : 'door'); }, before = begin; begin = mine; return () => { if (begin === mine) begin = before; running = false; }; }, []);
  useLayoutEffect(() => {
    if (!until) return; const c = canvas.current!, g = c.getContext('2d')!, calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, scale = 0.6;
    c.width = Math.round(window.innerWidth * scale); c.height = Math.round(window.innerHeight * scale);
    const W = c.width, H = c.height, R = Math.hypot(W, H) / 2 + 20, t0 = performance.now() - (until.shut ? CLOSE : 0); let opened = 0, raf = 0;
    const draw = (now: number) => {
      const t = now - t0; if (!opened && t > CLOSE + (until.shut ? 0 : 250) && (until.done() || t > MAX)) opened = now;
      const shut = opened ? 1 - ease(Math.min(1, (now - opened) / OPEN)) : ease(Math.min(1, t / CLOSE)); // 0 open … 1 shut
      g.clearRect(0, 0, W, H);
      if (calm) { g.fillStyle = `rgba(2,4,9,${shut})`; g.fillRect(0, 0, W, H); }
      else if (until.kind !== 'spiral') paintPassage(until.kind, g, W, H, shut, now / 1000);
      else {
        g.save(); g.translate(W / 2, H / 2); const spin = now / 900 + shut * 3.4, hole = (1 - shut) * R * 1.15, ARMS = 7, N = 280;
        const edge = (a: number) => { const x = ((((a - spin) / (Math.PI * 2)) * ARMS) % 1 + 1) % 1; return hole * (0.62 + 0.5 * x); };
        // everything outside the spiral edge is night
        g.beginPath(); g.rect(-W, -H, W * 2, H * 2); for (let i = 0; i <= N; i++) { const a = -(i / N) * Math.PI * 2, r = edge(a); if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r); else g.moveTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath();
        const night = g.createRadialGradient(0, 0, Math.max(0, hole * 0.5), 0, 0, R); night.addColorStop(0, '#04121c'); night.addColorStop(0.35, '#02070d'); night.addColorStop(1, '#000'); g.fillStyle = night; g.fill('evenodd');
        // the blades of light, thinner towards the rim
        g.globalCompositeOperation = 'lighter';
        for (let arm = 0; arm < ARMS; arm++) for (let k = 0; k < 2; k++) {
          g.beginPath(); for (let i = 0; i <= 60; i++) { const f = i / 60, a = spin + (arm / ARMS) * Math.PI * 2 + k * 0.16 + f * 2.7, r = Math.max(hole * 0.62, 5) + f * f * R * 1.05; if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r); else g.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
          const glow = g.createRadialGradient(0, 0, hole * 0.6, 0, 0, R); glow.addColorStop(0, k ? 'rgba(80,250,235,1)' : 'rgba(50,125,255,.85)'); glow.addColorStop(0.4, k ? 'rgba(35,185,205,.55)' : 'rgba(25,70,215,.42)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
          g.strokeStyle = glow; g.lineWidth = (k ? 2.2 : 9) * (0.4 + shut) * (W / 860); g.globalAlpha = Math.min(1, shut * 1.8); g.stroke();
        }
        if (shut > 0.85) { const e = (shut - 0.85) / 0.15, core = g.createRadialGradient(0, 0, 0, 0, 0, 46); core.addColorStop(0, `rgba(190,255,250,${0.8 * e})`); core.addColorStop(0.3, `rgba(50,190,225,${0.35 * e})`); core.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = 1; g.fillStyle = core; g.fillRect(-60, -60, 120, 120); }
        g.restore();
      }
      if (opened && now - opened >= OPEN) { running = false; setUntil(null); return; }
      raf = requestAnimationFrame(draw);
    };
    draw(performance.now()); return () => cancelAnimationFrame(raf);
  }, [until]);
  return until && createPortal(<canvas ref={canvas} className="vortex" aria-hidden data-testid="vortex" />, document.body);
}
