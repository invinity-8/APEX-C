/** APEX 4.10 – F1: how the game runs here. Pictures a second, the way to the server and back, memory, the graphics card. */
import { useEffect, useRef, useState } from 'react';
import { musicNow } from '../audio/sound';
import { APP_VERSION } from '../build/version';
import { notePing, perf, pings, readQuality, usePrefs, showKey } from '../state/prefs';

const MB = 1048576;
/** Asks the server for the smallest thing there is and measures the way there and back. */
async function measure() { const from = performance.now(); try { const r = await fetch('/healthz', { cache: 'no-store' }); await r.arrayBuffer(); if (r.ok) notePing(performance.now() - from, null); } catch { /* offline: the last one stays */ } }
function Line({ data, max, good, bad }: { data: number[]; max: number; good: string; bad: (v: number) => boolean }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const g = c.current?.getContext('2d'); if (!g) return; g.clearRect(0, 0, 220, 34); data.forEach((v, i) => { const h = Math.max(1, Math.min(34, (v / max) * 34)); g.fillStyle = bad(v) ? '#e0604a' : good; g.fillRect(220 - (data.length - i) * 2, 34 - h, 1.6, h); }); });
  return <canvas ref={c} width={220} height={34} className="perf-line" aria-hidden />;
}
export function PerfOverlay() {
  return usePrefs().perf ? <Overlay /> : null;
}
function Overlay() {
  const frames = useRef<number[]>([]), fps = useRef<number[]>([]), [, tick] = useState(0), key = usePrefs().keys.perf;
  useEffect(() => { let raf = 0, last = performance.now(); const f = (t: number) => { frames.current.push(t - last); last = t; if (frames.current.length > 600) frames.current.shift(); raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf); }, []);
  useEffect(() => { void measure(); const a = setInterval(() => void measure(), 2000), b = setInterval(() => { const l = frames.current.slice(-120), sum = l.reduce((x, y) => x + y, 0); fps.current.push(sum ? (l.length * 1000) / sum : 0); if (fps.current.length > 110) fps.current.shift(); tick((n) => n + 1); }, 500); return () => { clearInterval(a); clearInterval(b); }; }, []);
  const now = fps.current.at(-1) ?? 0, slow = [...frames.current].sort((a, b) => b - a), low = slow.length > 50 ? 1000 / (slow.slice(0, Math.ceil(slow.length / 100)).reduce((a, b) => a + b, 0) / Math.ceil(slow.length / 100)) : 0, ping = pings.at(-1)?.ms, ten = pings.slice(-10), mean = ten.length ? ten.reduce((n, x) => n + x.ms, 0) / ten.length : 0, jitter = ten.length > 1 ? ten.slice(1).reduce((n, x, i) => n + Math.abs(x.ms - ten[i].ms), 0) / (ten.length - 1) : 0;
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory, music = musicNow(), map3d = performance.now() - perf.at < 4000, row = (a: string, b: string, tone = '') => <tr><th scope="row">{a}</th><td className={tone}>{b}</td></tr>;
  return <aside className="perf-overlay" aria-label="Performance" data-testid="perf-overlay">
    <header><b>Performance</b><small>{key ? `${showKey(key)} closes` : ''}</small></header>
    <table><tbody>
      {row('Pictures a second', `${now.toFixed(0)}${low ? ` · worst 1 %: ${low.toFixed(0)}` : ''}`, now >= 50 ? 'ok' : now >= 28 ? 'fair' : 'poor')}</tbody></table>
    <Line data={fps.current} max={75} good="#7fc98a" bad={(v) => v < 28} />
    <table><tbody>
      {row('Ping', ping === undefined ? 'no answer yet' : `${ping.toFixed(0)} ms · mean ${mean.toFixed(0)} · jitter ${jitter.toFixed(0)}`, ping === undefined ? '' : ping < 90 ? 'ok' : ping < 200 ? 'fair' : 'poor')}</tbody></table>
    <Line data={pings.map((p) => p.ms)} max={300} good="#7fb0e0" bad={(v) => v > 200} />
    <table><tbody>
      {perf.live && row('Connection', perf.live, perf.live === 'live' ? 'ok' : 'fair')}
      {row('Memory', mem ? `${(mem.usedJSHeapSize / MB).toFixed(0)} of ${(mem.jsHeapSizeLimit / MB).toFixed(0)} MB` : 'this browser does not tell')}
      {map3d && row('Map', `${perf.frameMs.toFixed(1)} ms a picture · ${perf.calls} calls`)}
      {map3d && row('', `${(perf.triangles / 1e6).toFixed(2)} M triangles · ${perf.textures} textures`)}
      {row('Picture', `${map3d ? perf.size : `${window.innerWidth}×${window.innerHeight}`} · ${readQuality()}`)}
      {perf.gpu && row('Graphics', perf.gpu)}
      {music && row('Music', music)}
      {row('Version', APP_VERSION)}
    </tbody></table>
  </aside>;
}
