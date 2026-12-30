/** APEX 4.3 – the pictures of the ways between places (Vortex.tsx runs them). `shut`: 0 the place is open … 1 all is covered. */
import type { Passage } from './Vortex';
import { blade } from './eagle';

type G = CanvasRenderingContext2D;
const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }, TAU = Math.PI * 2, mix = (a: number, b: number, t: number) => a + (b - a) * t, sm = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
let puff: HTMLCanvasElement | null = null;
/** One soft, lumpy cloud. */
function cloud() {
  if (puff) return puff; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  for (let i = 0; i < 26; i++) { const a = rnd(i) * TAU, q = rnd(i + 40) * 34, r = 14 + rnd(i + 80) * 20, x = 64 + Math.cos(a) * q, y = 64 + Math.sin(a) * q, o = g.createRadialGradient(x, y, 0, x, y, r); o.addColorStop(0, 'rgba(255,255,255,.34)'); o.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = o; g.fillRect(0, 0, 128, 128); }
  g.globalCompositeOperation = 'source-atop'; const sh = g.createLinearGradient(0, 20, 0, 110); sh.addColorStop(0, '#cfdcec'); sh.addColorStop(1, '#56657c'); g.fillStyle = sh; g.fillRect(0, 0, 128, 128); return (puff = c);
}
function mist(g: G, W: number, H: number, k: number, t: number) {
  const c = cloud(); g.globalAlpha = 1; for (let i = 0; i < 46; i++) { const side = i % 2 ? 1 : -1, s = H * (0.75 + rnd(i) * 0.75), y = rnd(i + 9) * H * 1.2 - H * 0.1, come = sm(k * 1.5 - rnd(i + 3) * 0.5), x = W / 2 + side * mix(W * 0.75 + s * 0.6, rnd(i + 21) * W * 0.55, come) + Math.sin(t * 0.7 + i) * H * 0.03; g.globalAlpha = 0.9 * sm(k * 2); g.save(); g.translate(x, y); g.rotate(rnd(i + 5) * 6 + t * 0.05 * side); g.drawImage(c, -s / 2, -s / 2, s, s); g.restore(); }
  g.globalAlpha = sm((k - 0.72) / 0.28); const f = g.createLinearGradient(0, 0, 0, H); f.addColorStop(0, '#9fb0c6'); f.addColorStop(1, '#4d5b71'); g.fillStyle = f; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
}
function ink(g: G, W: number, H: number, k: number, t: number) {
  g.fillStyle = '#07060a'; const D = Math.hypot(W, H);
  for (let i = 0; i < 17; i++) { const x = rnd(i) * W, y = rnd(i + 30) * H, late = rnd(i + 60) * 0.42, q = sm((k - late) / (1 - late)), R = q * D * (0.24 + rnd(i + 90) * 0.2); if (R < 1) continue; g.beginPath(); for (let a = 0; a <= 44; a++) { const w = (a / 44) * TAU, r = R * (1 + 0.1 * Math.sin(w * 5 + i * 2 + t) + 0.07 * Math.sin(w * 11 + i) + 0.16 * Math.max(0, Math.sin(w * 7 + i * 3)) ** 6); if (a) g.lineTo(x + Math.cos(w) * r, y + Math.sin(w) * r); else g.moveTo(x + r, y); } g.fill(); for (let d = 0; d < 7; d++) { const a = rnd(i * 9 + d) * TAU, r = R * (1.15 + rnd(i + d * 5) * 0.4); g.beginPath(); g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, R * 0.035 * (0.4 + rnd(d + i)), 0, TAU); g.fill(); } }
  g.globalAlpha = sm((k - 0.8) / 0.2); g.fillRect(0, 0, W, H); g.globalAlpha = 1;
}
const FEATHER = typeof Path2D === 'undefined' ? null : new Path2D(blade([0, 0], [100, 0], 26, 0.07));
function blades(g: G, W: number, H: number, k: number) {
  const n = 9, L = Math.hypot(W, H) * 0.62; if (!FEATHER) return;
  for (let lay = 0; lay < 2; lay++) for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
    const f = i / (n - 1), q = sm(k * 1.45 - f * 0.4 - lay * 0.05), x = side < 0 ? 0 : W, y = mix(-H * 0.12, H * 1.12, f), a = mix(side < 0 ? -1.35 : Math.PI + 1.35, side < 0 ? mix(-0.3, 0.3, f) : Math.PI - mix(-0.3, 0.3, f), q);
    g.save(); g.translate(x - (-side) * L * 0.12 + side * L * (1 - q) * 0.85, y + lay * H * 0.06); g.rotate(a); g.scale(L / 100, (H * 0.0078)); const c = g.createLinearGradient(0, -14, 0, 14); c.addColorStop(0, lay ? '#4b4232' : '#2c2822'); c.addColorStop(0.5, lay ? '#241f18' : '#17140f'); c.addColorStop(1, '#0a0907'); g.fillStyle = c; g.fill(FEATHER); g.strokeStyle = lay ? '#c9a45a' : '#7d6233'; g.lineWidth = 0.7; g.stroke(FEATHER); g.beginPath(); g.moveTo(2, 0); g.lineTo(94, -1.4); g.strokeStyle = 'rgba(255,226,160,.28)'; g.stroke(); g.restore();
  }
  g.globalAlpha = sm((k - 0.86) / 0.14) * 0.9; g.fillStyle = '#0b0a08'; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
}
let sheet: { c: HTMLCanvasElement; g: G; d: ImageData; n: Float32Array } | null = null;
const BW = 176, BH = 99;
function noise() { // three octaves of value noise, 0 … 1
  const v = (x: number, y: number, o: number) => rnd(x * 57 + y * 131 + o * 977), at = (x: number, y: number, o: number) => { const i = Math.floor(x), j = Math.floor(y), a = sm(x - i), b = sm(y - j); return mix(mix(v(i, j, o), v(i + 1, j, o), a), mix(v(i, j + 1, o), v(i + 1, j + 1, o), a), b); }, n = new Float32Array(BW * BH);
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) n[y * BW + x] = at(x / 26, y / 26, 1) * 0.55 + at(x / 10, y / 10, 2) * 0.3 + at(x / 4, y / 4, 3) * 0.15; return n;
}
function burn(g: G, W: number, H: number, k: number, t: number) {
  if (!sheet) { const c = document.createElement('canvas'); c.width = BW; c.height = BH; const q = c.getContext('2d')!; sheet = { c, g: q, d: q.createImageData(BW, BH), n: noise() }; }
  const { d, n } = sheet, p = d.data, cut = k * 1.12 - 0.04;
  for (let i = 0; i < n.length; i++) { const x = (i % BW) / BW - 0.5, y = Math.floor(i / BW) / BH - 0.5, v = n[i] * 0.75 + Math.hypot(x, y) * 0.36, e = cut - v, o = i * 4; if (e < -0.03) { p[o + 3] = 0; continue; } const fl = 0.8 + 0.2 * Math.sin(t * 13 + i * 0.37), hot = e < 0.075 ? 1 - Math.max(0, e) / 0.075 : 0; p[o] = mix(9, 255, Math.min(1, hot * 1.5) * fl); p[o + 1] = mix(6, 176, hot * hot * fl); p[o + 2] = mix(5, 60, hot ** 4); p[o + 3] = e < 0 ? mix(0, 255, (e + 0.03) / 0.03) : 255; }
  sheet.g.putImageData(d, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(sheet.c, 0, 0, W, H);
  g.globalCompositeOperation = 'lighter'; for (let i = 0; i < 40; i++) { const q = (t * (0.3 + rnd(i) * 0.4) + rnd(i + 7)) % 1; g.fillStyle = `rgba(255,${150 + rnd(i) * 80},60,${(1 - q) * Math.sin(k * Math.PI)})`; g.fillRect(rnd(i + 3) * W + Math.sin(t * 2 + i) * 12, H * (1 - q), 2.4, 2.4); } g.globalCompositeOperation = 'source-over';
}
const RUNES = ['M0-6V6M0-6L4-2M0 0L-4 4', 'M-3-6V6M3-6V6M-3-2L3 2', 'M0-6L4 0L0 6L-4 0Z', 'M-4-6L4-2L-4 2L4 6', 'M0-6V6M-4-3L0 0L4-3', 'M-4 6L0-6L4 6M-2 1H2'].map((d) => (typeof Path2D === 'undefined' ? null : new Path2D(d)));
function gate(g: G, W: number, H: number, k: number, t: number) {
  const R = Math.hypot(W, H) / 2 + 30, r = (1 - k) * R; g.save(); g.translate(W / 2, H / 2); g.beginPath(); g.rect(-W, -H, W * 2, H * 2); g.arc(0, 0, Math.max(0, r), 0, TAU, true); const n = g.createRadialGradient(0, 0, r, 0, 0, R * 1.05); n.addColorStop(0, '#0d3b7c'); n.addColorStop(0.2, '#071c44'); n.addColorStop(1, '#02060f'); g.fillStyle = n; g.fill();
  g.globalCompositeOperation = 'lighter'; for (const [w, a] of [[26, 0.12], [12, 0.3], [3, 1]] as const) { g.beginPath(); g.arc(0, 0, r + 5, 0, TAU); g.strokeStyle = `rgba(130,215,255,${a})`; g.lineWidth = w; g.stroke(); }
  for (let ring = 0; ring < 2; ring++) { const q = r + 34 + ring * 40, m = 18 + ring * 8; for (let i = 0; i < m; i++) { const p = RUNES[(i * 5 + ring) % RUNES.length]; if (!p) break; g.save(); g.rotate((i / m) * TAU + t * (ring ? -0.5 : 0.8)); g.translate(0, -q); g.scale(2.1, 2.1); g.strokeStyle = `rgba(150,225,255,${0.85 - ring * 0.35})`; g.lineWidth = 1.1; g.stroke(p); g.restore(); } }
  if (k > 0.75) { const e = (k - 0.75) / 0.25, c = g.createRadialGradient(0, 0, 0, 0, 0, H * 0.3); c.addColorStop(0, `rgba(210,245,255,${0.75 * e})`); c.addColorStop(0.3, `rgba(80,170,255,${0.3 * e})`); c.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = c; g.fillRect(-W, -H, W * 2, H * 2); } g.restore();
}
export function paintPassage(kind: Exclude<Passage, 'spiral'>, g: G, W: number, H: number, shut: number, t: number) { if (shut <= 0.001) return; ({ mist, ink, blades, burn, gate })[kind](g, W, H, shut, t); }
