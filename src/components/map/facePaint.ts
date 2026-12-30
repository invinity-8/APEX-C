/**
 * APEX 4.4 – painted faces. The sculpted head (head3d.ts) carries a picture seen from the front: living skin with warm cheeks, nose and
 * ears, eyes with a real iris, a wet edge and lashes, brows made of single hairs, lips with a cupid's bow, the shadow of a
 * beard, freckles, what the years leave. Beside the colour a second picture says what shines: eyes and lips do, skin a little.
 * Coordinates are the directions of head3d (x right, y up, −1 … 1).
 */
import * as THREE from 'three';
import type { FigureLook } from '../../game/figure';
import { mixHex, tone } from './kit3d';

export const EYE = { x: 0.355, y: 0.025, w: 0.152 };
export interface FaceArt {
  skin: string; hair: string; iris: string; fem: boolean; kind: string; zombie: boolean; old: number; rosy: number; stubble: number; freckles: number; bags: number;
  eye: { size: number; open: number; tilt: number; lid: number; dx: number; dy: number }; eyes: FigureLook['eyes'];
  brow: { style: FigureLook['brows']; lift: number; tilt: number; thick: number; arch: number };
  lips: { w: number; up: number; low: number; curve: number; gap: number; teeth: 0 | 1 | 2; lean: number }; lipstick: string | null; liner: boolean; nose: number; seed: number; mark: string; extra: string;
}
const N = 640, R = 256;
const rng = (s: number) => { let a = s >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const rgba = (hex: string, a: number) => { const c = parseInt(hex.slice(1), 16); return `rgba(${c >> 16},${(c >> 8) & 255},${c & 255},${a})`; };

function draw(o: FaceArt, c: CanvasRenderingContext2D, S: number) {
  const r = rng(o.seed), X = (x: number) => (x * 0.5 + 0.5) * S, Y = (y: number) => (0.5 - y * 0.5) * S, U = S / 2, dark = parseInt(o.skin.slice(1), 16), lum = ((dark >> 16) * 0.3 + ((dark >> 8) & 255) * 0.59 + (dark & 255) * 0.11) / 255, odd = ['orc', 'goblin', 'ogre'].includes(o.kind) || o.zombie, demon = o.kind === 'tiefling';
  const soft = (x: number, y: number, rx: number, ry: number, col: string, a: number) => { c.save(); c.translate(X(x), Y(y)); c.scale(rx * U, ry * U); const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, rgba(col, a)); g.addColorStop(0.45, rgba(col, a * 0.62)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore(); };
  const both = (x: number, y: number, rx: number, ry: number, col: string, a: number) => { soft(x, y, rx, ry, col, a); soft(-x, y, rx, ry, col, a); };
  const blood = odd ? mixHex(o.skin, '#5a4a2a', 0.5) : demon ? tone(o.skin, 0.72) : mixHex(o.skin, lum > 0.45 ? '#d2503c' : '#8a2c1c', 0.5), shade = mixHex(tone(o.skin, 0.62), odd ? '#2c3420' : demon ? tone(o.skin, 0.3) : '#8a3a1c', 0.3), light = mixHex(o.skin, '#ffe9c8', 0.34);
  c.fillStyle = o.skin; c.fillRect(0, 0, S, S);
  // planes of the face: light on brow, bridge, cheekbones and chin; shade under the bones, along the jaw, in the sockets
  soft(0, 0.46, 0.42, 0.22, light, 0.3); soft(0, -0.06, 0.05, 0.2, light, 0.34); soft(0, -0.72, 0.13, 0.08, light, 0.24); both(0.46, -0.1, 0.15, 0.075, light, 0.32); both(0.74, -0.34, 0.2, 0.3, shade, 0.17); both(0.5, -0.46, 0.13, 0.17, shade, 0.07); both(0.78, 0.3, 0.16, 0.24, shade, 0.2); soft(0, -0.98, 0.7, 0.2, shade, 0.26);
  both(EYE.x - 0.1, EYE.y + 0.075, 0.13, 0.08, shade, 0.34); both(EYE.x + 0.02, EYE.y + 0.02, 0.25, 0.15, shade, 0.2 + o.bags * 0.12); both(0.12, -0.13, 0.045, 0.15, shade, 0.11); soft(0, -0.605, 0.15, 0.045, shade, 0.34); soft(0, -0.355, 0.03, 0.05, shade, 0.16);
  if (!o.zombie) { both(0.47, -0.2, 0.2, 0.15, blood, 0.2 + o.rosy * 0.26); soft(0, -0.245, 0.12, 0.1, blood, 0.3 + o.rosy * 0.2); soft(0, -0.76, 0.14, 0.09, blood, 0.12); both(0.93, 0, 0.12, 0.3, blood, 0.35); both(EYE.x, EYE.y - 0.09, 0.14, 0.035, blood, 0.2 + o.bags * 0.2); }
  // pores: skin is never one colour
  for (let i = 0; i < 1500; i++) { const x = r() * S, y = r() * S; c.fillStyle = rgba(r() < 0.5 ? shade : r() < 0.6 ? light : blood, 0.03 + r() * 0.05); const q = (0.5 + r() * 1.5) * (S / 640); c.fillRect(x, y, q, q); }
  if (demon) { for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { c.strokeStyle = rgba(tone(o.skin, 0.5), 0.3); c.lineWidth = S * 0.006; c.beginPath(); c.moveTo(X(s * (0.08 + i * 0.05)), Y(0.36 + i * 0.05)); c.quadraticCurveTo(X(s * (0.26 + i * 0.05)), Y(0.42 + i * 0.07), X(s * (0.4 + i * 0.07)), Y(0.36 + i * 0.09)); c.stroke(); } both(0.62, -0.02, 0.2, 0.1, tone(o.skin, 0.6), 0.28); }
  // ---- the shadow of a beard
  if (o.stubble > 0) { const h = mixHex(o.hair, '#2a2422', 0.35); both(0.4, -0.56, 0.34, 0.26, h, 0.13 * o.stubble); soft(0, -0.74, 0.4, 0.2, h, 0.18 * o.stubble); soft(0, -0.36, 0.2, 0.05, h, 0.14 * o.stubble); const n = Math.round(1700 * Math.min(1.4, o.stubble)); for (let i = 0; i < n; i++) { const x = (r() - 0.5) * 1.7, y = -0.3 - r() * 0.68, a = Math.abs(x), line = -0.42 + 0.5 * Math.max(0, Math.min(1, (a - 0.42) / 0.5)); if (y > line && !(a < 0.2 && y < -0.32 && y > -0.4)) continue; if (a < 0.26 && y > -0.55 && y < -0.4) continue; c.strokeStyle = rgba(h, 0.22 + r() * 0.3); c.lineWidth = S * 0.0016; c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(x + (r() - 0.5) * 0.008), Y(y - 0.012)); c.stroke(); } }
  // ---- what the years leave
  if (o.old > 0.12) { const k = Math.min(1, o.old), fold = (p: number[][], w: number, a: number) => { for (const [d, col, al] of [[0, shade, a], [0.008, light, a * 0.5]] as const) { c.strokeStyle = rgba(col, al); c.lineWidth = S * w; c.lineCap = 'round'; c.beginPath(); c.moveTo(X(p[0][0]), Y(p[0][1] - d)); c.quadraticCurveTo(X(p[1][0]), Y(p[1][1] - d), X(p[2][0]), Y(p[2][1] - d)); c.stroke(); } }; for (const s of [-1, 1]) { fold([[s * 0.13, -0.24], [s * 0.24, -0.32], [s * 0.27, -0.46]], 0.008, 0.6 * k); for (const d of [-0.03, 0.005, 0.045]) fold([[s * (EYE.x + 0.18), 0.02 + d * 0.5], [s * (EYE.x + 0.22), 0.02 + d], [s * (EYE.x + 0.27), 0.015 + d * 1.9]], 0.004, 0.55 * k); fold([[s * 0.045, 0.2], [s * 0.05, 0.25], [s * 0.04, 0.3]], 0.005, 0.5 * k); } for (const y of [0.4, 0.49, 0.57]) fold([[-0.3, y - 0.02], [0, y + 0.02], [0.3, y - 0.02]], 0.004, 0.42 * k); }
  if (o.freckles) for (let i = 0; i < 90 * o.freckles; i++) { const x = (r() + r() - 1) * 0.62, y = -0.12 - r() * 0.2 + (Math.abs(x) < 0.12 ? 0.05 : 0) - Math.abs(x) * 0.1; c.fillStyle = rgba(mixHex(o.skin, '#7a3a1c', 0.6), 0.25 + r() * 0.35); c.beginPath(); c.ellipse(X(x), Y(y), S * (0.0016 + r() * 0.0024), S * (0.0015 + r() * 0.002), 0, 0, 7); c.fill(); }
  // ---- nostrils and the edge of the nose
  for (const s of [-1, 1]) { const w = o.nose; soft(s * 0.062 * w, -0.302, 0.036 * w, 0.02, '#1c0d0a', lum > 0.3 ? 0.75 : 0.9); c.strokeStyle = rgba(shade, 0.5); c.lineWidth = S * 0.006; c.beginPath(); c.arc(X(s * 0.098 * w), Y(-0.262), S * 0.02 * w, s > 0 ? -1.2 : Math.PI + 1.2, s > 0 ? 1.4 : Math.PI - 1.4, s < 0); c.stroke(); }
  mouth(o, c, S, X, Y, soft, shade, lum, odd); for (const s of [-1, 1]) eye(o, c, S, X, Y, s, shade, light, lum, r); brows(o, c, S, X, Y, r);
  // ---- marks
  if (o.extra === 'warpaint') for (const s of [-1, 1]) { c.strokeStyle = rgba('#8e1c14', 0.82); c.lineCap = 'round'; for (const [d, w] of [[0, 0.03], [0.075, 0.02]]) { c.lineWidth = S * w; c.beginPath(); c.moveTo(X(s * (0.2 + d)), Y(-0.1 - d * 0.6)); c.lineTo(X(s * (0.6 + d * 0.4)), Y(-0.27 - d)); c.stroke(); } }
  if (o.extra === 'tattoos' || o.mark === 'facetattoo') { c.strokeStyle = rgba('#1f3350', 0.72); c.lineWidth = S * 0.009; c.lineCap = 'round'; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(X(s * 0.56), Y(0.3)); c.bezierCurveTo(X(s * 0.74), Y(0.12), X(s * 0.7), Y(-0.16), X(s * 0.5), Y(-0.3)); c.stroke(); c.beginPath(); c.moveTo(X(s * 0.64), Y(0.02)); c.quadraticCurveTo(X(s * 0.54), Y(-0.1), X(s * 0.6), Y(-0.2)); c.stroke(); } c.beginPath(); c.moveTo(X(0), Y(0.56)); c.lineTo(X(0), Y(0.28)); c.stroke(); for (const s of [-1, 1]) { c.beginPath(); c.moveTo(X(0), Y(0.42)); c.quadraticCurveTo(X(s * 0.08), Y(0.46), X(s * 0.12), Y(0.55)); c.stroke(); } }
  if (o.extra === 'scar' || o.mark === 'cheekscar' || o.eyes === 'scarred') { const p = o.eyes === 'scarred' ? [[0.3, 0.32], [0.37, 0.05], [0.33, -0.24]] : [[-0.62, 0.02], [-0.5, -0.18], [-0.36, -0.4]]; for (const [w, col, a] of [[0.02, blood, 0.5], [0.009, light, 0.85]] as const) { c.strokeStyle = rgba(col, a); c.lineWidth = S * w; c.lineCap = 'round'; c.beginPath(); c.moveTo(X(p[0][0]), Y(p[0][1])); c.quadraticCurveTo(X(p[1][0]), Y(p[1][1]), X(p[2][0]), Y(p[2][1])); c.stroke(); } }
  if (o.mark === 'beautymark') { c.fillStyle = '#2a1410'; c.beginPath(); c.arc(X(0.27), Y(-0.36), S * 0.0055, 0, 7); c.fill(); }
}
type Map2 = (v: number) => number;
function mouth(o: FaceArt, c: CanvasRenderingContext2D, S: number, X: Map2, Y: Map2, soft: (x: number, y: number, rx: number, ry: number, col: string, a: number) => void, shade: string, lum: number, odd: boolean) {
  const L = o.lips, y0 = -0.445, mid = (u: number) => y0 + L.curve * (Math.abs(u) ** 1.7 - 0.32) + (L.lean ? L.lean * 0.03 * u : 0), gap = (u: number) => L.gap * Math.max(0, 1 - u * u) ** 0.75, tp = (u: number) => 1 - Math.abs(u) ** 2.2, K = 26;
  const base = o.lipstick ?? (odd ? mixHex(o.skin, '#4a2a24', 0.42) : o.kind === 'tiefling' ? tone(o.skin, 0.62) : mixHex(o.skin, lum > 0.45 ? '#c03c3c' : '#8a3230', o.fem ? 0.7 : 0.45)), upc = tone(base, 0.82), hi = mixHex(base, '#ffe4d8', 0.45);
  const line = (f: (u: number) => number, back = false) => { for (let i = 0; i <= K; i++) { const u = ((back ? K - i : i) / K) * 2 - 1; c.lineTo(X(u * L.w), Y(f(u))); } }, bow = (u: number) => tp(u) * (0.78 + 0.36 * Math.exp(-(((Math.abs(u) - 0.27) / 0.2) ** 2)) - 0.2 * Math.exp(-((u / 0.11) ** 2))), full = (u: number) => tp(u) ** 0.8;
  const top = (u: number) => mid(u) + gap(u) * 0.55, low = (u: number) => mid(u) - gap(u) * 0.45;
  // a breath of colour round the lips, so that they grow out of the skin
  soft(0, y0, L.w * 1.25, (L.up + L.low) * 1.5, base, 0.28);
  if (L.gap > 0.02) { c.beginPath(); line(top); line(low, true); c.closePath(); c.fillStyle = '#250c0c'; c.fill(); c.save(); c.clip(); if (L.teeth) { c.fillStyle = o.zombie ? '#b9ac7c' : '#f3ead9'; c.beginPath(); line(top); line((u) => top(u) - gap(u) * (L.teeth === 2 ? 0.92 : 0.36), true); c.closePath(); c.fill(); c.strokeStyle = 'rgba(80,50,40,.35)'; c.lineWidth = S * 0.0022; for (let i = -5; i <= 5; i++) { const x = i * 0.034 + Math.sign(i) * 0.002; c.beginPath(); c.moveTo(X(x), Y(top(x / L.w) + 0.01)); c.lineTo(X(x), Y(top(x / L.w) - gap(x / L.w))); c.stroke(); } if (L.teeth === 2) { c.beginPath(); line((u) => mid(u) + gap(u) * 0.04); c.stroke(); } } if (L.teeth === 1) soft(0, y0 - L.gap * 0.5, L.w * 0.55, L.gap * 0.36, '#b04a4a', 0.9); c.restore(); }
  const g1 = c.createLinearGradient(0, Y(y0 + L.up), 0, Y(y0)); g1.addColorStop(0, base); g1.addColorStop(1, upc); c.beginPath(); line(top); line((u) => top(u) + L.up * bow(u), true); c.closePath(); c.fillStyle = g1; c.globalAlpha = 0.9; c.fill(); const g2 = c.createLinearGradient(0, Y(y0), 0, Y(y0 - L.low)); g2.addColorStop(0, upc); g2.addColorStop(0.35, base); g2.addColorStop(1, mixHex(base, o.skin, 0.25)); c.beginPath(); line(low); line((u) => low(u) - L.low * full(u), true); c.closePath(); c.fillStyle = g2; c.fill(); c.globalAlpha = 1;
  // fine folds and a wet light on the lower lip
  c.strokeStyle = rgba(tone(base, 0.7), 0.18); c.lineWidth = S * 0.0018; for (let i = -7; i <= 7; i++) { const u = i / 8.5; c.beginPath(); c.moveTo(X(u * L.w), Y(low(u))); c.lineTo(X(u * L.w * 1.02), Y(low(u) - L.low * full(u) * 0.8)); c.stroke(); } soft(0.02, y0 - L.gap * 0.45 - L.low * 0.46, L.w * 0.42, L.low * 0.3, hi, o.fem || o.lipstick ? 0.75 : 0.42); soft(0, y0 + L.gap * 0.55 + L.up * 0.98, L.w * 0.3, L.up * 0.25, hi, 0.3);
  if (L.gap <= 0.02) { c.strokeStyle = rgba(mixHex(tone(base, 0.32), '#1c0808', 0.4), 0.92); c.lineCap = 'round'; c.beginPath(); for (let i = 0; i <= K; i++) { const u = (i / K) * 2 - 1, y = mid(u) - 0.004 * Math.exp(-((u / 0.16) ** 2)); if (i) c.lineTo(X(u * L.w * 1.03), Y(y)); else c.moveTo(X(u * L.w * 1.03), Y(y)); } c.lineWidth = S * 0.006; c.stroke(); }
  for (const s of [-1, 1]) soft(s * L.w * 1.05, mid(s) - 0.002, 0.026, 0.022, shade, 0.7);
}
function eye(o: FaceArt, c: CanvasRenderingContext2D, S: number, X: Map2, Y: Map2, s: number, shade: string, light: string, lum: number, r: () => number) {
  const E = o.eye, W = EYE.w * E.size * (S / 2), H = W * 0.62 * Math.min(1.35, E.open / 0.66), cat = o.eyes === 'catlike' || o.kind === 'tiefling', glow = o.eyes === 'glowing', shut = E.open < 0.12; c.save(); c.translate(X(s * (EYE.x + E.dx)), Y(EYE.y + E.dy)); c.scale(s, 1); c.rotate(-E.tilt);
  const almond = () => { c.beginPath(); c.moveTo(-W, H * 0.2); c.bezierCurveTo(-W * 0.62, -H * 1.12, W * 0.3, -H * 1.32, W, -H * 0.12); c.bezierCurveTo(W * 0.62, H * 0.82, -W * 0.4, H * 0.96, -W, H * 0.2); c.closePath(); }, upper = (dy = 0, k = 1) => { c.beginPath(); c.moveTo(-W * 1.02, H * 0.2 + dy); c.bezierCurveTo(-W * 0.62 * k, -H * 1.12 + dy, W * 0.3, -H * 1.32 + dy, W * 1.03, -H * 0.12 + dy); };
  const ink = mixHex(o.hair, '#140c0a', 0.72);
  if (shut) { c.strokeStyle = ink; c.lineWidth = W * 0.09; c.lineCap = 'round'; c.beginPath(); c.moveTo(-W, 0); c.quadraticCurveTo(0, W * 0.42, W, -W * 0.04); c.stroke(); c.strokeStyle = rgba(shade, 0.5); c.lineWidth = W * 0.05; c.beginPath(); c.moveTo(-W * 0.9, -W * 0.36); c.quadraticCurveTo(0, -W * 0.62, W, -W * 0.3); c.stroke(); for (let i = 0; i < 9; i++) { const t = i / 8, x = -W + 2 * W * t, y = 4 * t * (1 - t) * W * 0.21; c.strokeStyle = ink; c.lineWidth = W * 0.035; c.beginPath(); c.moveTo(x, y); c.lineTo(x + W * (t - 0.3) * 0.22, y + W * 0.17); c.stroke(); } c.restore(); return; }
  // make-up and the soft fold of the lid
  if (o.lipstick || o.liner) { const g = c.createRadialGradient(W * 0.2, -H * 0.7, 0, W * 0.2, -H * 0.7, W * 1.2); g.addColorStop(0, rgba(o.lipstick ? mixHex(o.lipstick, '#3a1a3a', 0.4) : '#2a1a22', 0.45)); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(-W * 1.6, -H * 2.6, W * 3.2, H * 2.6); }
  almond(); c.save(); c.clip();
  if (glow) { const g = c.createRadialGradient(0, 0, W * 0.08, 0, 0, W); g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, mixHex(o.iris, '#ffffff', 0.55)); g.addColorStop(0.75, o.iris); g.addColorStop(1, tone(o.iris, 0.45)); c.fillStyle = g; c.fillRect(-W, -H * 1.5, W * 2, H * 3); }
  else {
    const white = o.zombie ? '#c6c090' : o.kind === 'tiefling' ? tone(mixHex(o.iris, '#2a1618', 0.55), 0.9) : lum < 0.3 ? '#efe4d2' : '#f8f1e6', g = c.createLinearGradient(0, -H * 1.1, 0, H * 0.9); g.addColorStop(0, mixHex(white, '#6a4a48', 0.55)); g.addColorStop(0.42, white); g.addColorStop(1, mixHex(white, '#d89a8a', 0.22)); c.fillStyle = g; c.fillRect(-W, -H * 1.5, W * 2, H * 3); c.fillStyle = rgba('#d0776a', 0.55); c.beginPath(); c.ellipse(-W * 0.93, H * 0.2, W * 0.12, H * 0.2, 0, 0, 7); c.fill();
    const ir = Math.min(W * 0.6, H * 0.98), ix = -W * 0.03, iy = -H * 0.14, gi = c.createRadialGradient(ix, iy + ir * 0.25, ir * 0.1, ix, iy, ir); gi.addColorStop(0, mixHex(o.iris, '#ffe9b0', 0.55)); gi.addColorStop(0.5, o.iris); gi.addColorStop(0.82, tone(o.iris, 0.62)); gi.addColorStop(1, tone(o.iris, 0.18)); c.fillStyle = gi; c.beginPath(); c.arc(ix, iy, ir, 0, 7); c.fill();
    c.lineWidth = ir * 0.04; for (let i = 0; i < 38; i++) { const a = r() * 6.283, q = 0.42 + r() * 0.14; c.strokeStyle = rgba(r() < 0.55 ? mixHex(o.iris, '#fff2c8', 0.6) : tone(o.iris, 0.4), 0.34); c.beginPath(); c.moveTo(ix + Math.cos(a) * ir * q, iy + Math.sin(a) * ir * q); c.lineTo(ix + Math.cos(a) * ir * (0.75 + r() * 0.2), iy + Math.sin(a) * ir * (0.75 + r() * 0.2)); c.stroke(); }
    c.fillStyle = '#0a0606'; c.beginPath(); if (cat) c.ellipse(ix, iy, ir * 0.16, ir * 0.72, 0, 0, 7); else c.arc(ix, iy, ir * 0.42, 0, 7); c.fill();
    // the lid throws its shadow; the light of the sky stands in the eye
    const sh = c.createLinearGradient(0, -H * 1.1, 0, -H * 0.1); sh.addColorStop(0, 'rgba(20,8,10,.72)'); sh.addColorStop(1, 'rgba(20,8,10,0)'); c.fillStyle = sh; c.fillRect(-W, -H * 1.4, W * 2, H * 1.5); c.fillStyle = 'rgba(255,255,255,.96)'; c.beginPath(); c.ellipse(ix - s * ir * 0.32, iy - ir * 0.34, ir * 0.2, ir * 0.24, 0, 0, 7); c.fill(); c.fillStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.arc(ix + s * ir * 0.34, iy + ir * 0.42, ir * 0.11, 0, 7); c.fill();
  }
  c.restore();
  // lower edge: wet, then a few short lashes; upper lid: fold, lash line, lashes
  c.strokeStyle = rgba(mixHex(o.skin, '#e8a090', 0.4), 0.85); c.lineWidth = W * 0.045; c.beginPath(); c.moveTo(-W, H * 0.24); c.bezierCurveTo(-W * 0.4, H * 0.99, W * 0.62, H * 0.86, W, -H * 0.08); c.stroke(); c.strokeStyle = rgba(ink, 0.42); c.lineWidth = W * 0.032; c.beginPath(); c.moveTo(-W * 0.7, H * 0.62); c.bezierCurveTo(-W * 0.2, H * 1.0, W * 0.66, H * 0.86, W * 1.02, -H * 0.06); c.stroke();
  c.strokeStyle = rgba(shade, 0.55 + E.lid * 0.2); c.lineWidth = W * (0.05 + E.lid * 0.03); upper(-W * (0.17 - E.lid * 0.05), 1); c.stroke(); c.strokeStyle = rgba(light, 0.35); c.lineWidth = W * 0.07; upper(-W * 0.09, 1); c.stroke();
  // the lash line grows thicker outwards
  c.fillStyle = ink; c.beginPath(); c.moveTo(-W * 1.0, H * 0.16); c.bezierCurveTo(-W * 0.62, -H * 1.1, W * 0.3, -H * 1.3, W * 1.04, -H * 0.1); const th = (o.fem ? 0.13 : 0.075) + (o.liner ? 0.07 : 0); c.lineTo(W * (1.06 + (o.fem ? 0.07 : 0) + (o.liner ? 0.12 : 0)), -H * 0.1 - W * th * (o.fem ? 1.6 : 0.8)); c.bezierCurveTo(W * 0.3, -H * 1.3 - W * th, -W * 0.62, -H * 1.12 - W * th * 0.45, -W * 1.0, H * 0.16); c.closePath(); c.fill();
  if (o.fem) { c.strokeStyle = ink; c.lineCap = 'round'; for (let i = 0; i < 11; i++) { const t = 0.3 + (i / 10) * 0.7, u = 1 - t, x = u * u * u * -W + 3 * u * u * t * -W * 0.62 + 3 * u * t * t * W * 0.3 + t * t * t * W * 1.03, y = u * u * u * H * 0.18 + 3 * u * u * t * -H * 1.12 + 3 * u * t * t * -H * 1.32 + t * t * t * -H * 0.12; c.lineWidth = W * 0.032; c.beginPath(); c.moveTo(x, y - W * 0.03); c.quadraticCurveTo(x + W * 0.06 * t, y - W * 0.14, x + W * (0.05 + 0.2 * t), y - W * (0.17 + 0.08 * t)); c.stroke(); } }
  c.restore();
}
function brows(o: FaceArt, c: CanvasRenderingContext2D, S: number, X: Map2, Y: Map2, r: () => number) {
  const B = o.brow; if (B.style === 'none') return; const col = mixHex(o.hair, '#1c100c', 0.42);
  for (const s of [-1, 1]) {
    const a = [0.135, 0.185 + B.lift - B.tilt], m = [0.33, 0.25 + B.lift + B.arch], e = [0.56, 0.17 + B.lift + B.tilt * 0.6], at = (t: number) => [(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * m[0] + t * t * e[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * m[1] + t * t * e[1]], n = Math.round(70 * (0.6 + B.thick * 16));
    // a soft ground, then single hairs that turn from upright to lying along
    c.strokeStyle = rgba(col, 0.34); c.lineCap = 'round'; for (let i = 0; i < 14; i++) { const t = i / 14, p = at(t), q = at(t + 1 / 14); c.lineWidth = S * B.thick * (0.72 - Math.abs(t - 0.32) * 0.75) * 0.95; c.beginPath(); c.moveTo(X(s * p[0]), Y(p[1])); c.lineTo(X(s * q[0]), Y(q[1])); c.stroke(); }
    for (let i = 0; i < n; i++) { const t = r() ** 0.9 * 0.98; if (B.style === 'split' && s > 0 && t > 0.6 && t < 0.7) continue; const p = at(t), w = B.thick * (1 - Math.abs(t - 0.32) * 0.95), o2 = (r() - 0.5) * w * 1.25, ang = 1.25 - t * 1.35 + (r() - 0.5) * 0.4, l = 0.032 + r() * 0.026; c.strokeStyle = rgba(r() < 0.25 ? o.hair : col, 0.5 + r() * 0.4); c.lineWidth = S * (0.0016 + r() * 0.0018); const x = p[0], y = p[1] + o2 - 0.008; c.beginPath(); c.moveTo(X(s * x), Y(y)); c.quadraticCurveTo(X(s * (x + Math.cos(ang) * l * 0.6)), Y(y + Math.sin(ang) * l * 0.62), X(s * (x + Math.cos(ang * 0.7) * l)), Y(y + Math.sin(ang * 0.7) * l * 0.8)); c.stroke(); }
  }
  if (B.style === 'unibrow') for (let i = 0; i < 40; i++) { const x = (r() - 0.5) * 0.3, y = 0.185 + B.lift + (r() - 0.5) * 0.03; c.strokeStyle = rgba(col, 0.6); c.lineWidth = S * 0.0024; c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(x + (r() - 0.5) * 0.02), Y(y + 0.03)); c.stroke(); }
}
/** What shines (green channel of a roughness map): wet eyes, moist lips, a little on nose and brow. */
function shine(o: FaceArt, c: CanvasRenderingContext2D, S: number) {
  const X = (x: number) => (x * 0.5 + 0.5) * S, Y = (y: number) => (0.5 - y * 0.5) * S, g = (v: number) => `rgb(0,${Math.round(v * 255)},0)`; c.fillStyle = g(0.66); c.fillRect(0, 0, S, S);
  for (const [x, y, rx, ry] of [[0, 0.45, 0.36, 0.16], [0, -0.16, 0.06, 0.16], [0.45, -0.1, 0.12, 0.07], [-0.45, -0.1, 0.12, 0.07]]) { c.fillStyle = 'rgba(0,120,0,.35)'; c.beginPath(); c.ellipse(X(x), Y(y), rx * S / 2, ry * S / 2, 0, 0, 7); c.fill(); }
  c.fillStyle = g(o.lipstick ? 0.22 : 0.38); c.beginPath(); c.ellipse(X(0), Y(-0.45), o.lips.w * S / 2, (o.lips.up + o.lips.low + o.lips.gap) * 0.55 * S / 2, 0, 0, 7); c.fill(); if (o.eye.open > 0.12) for (const s of [-1, 1]) { c.fillStyle = g(0.08); c.save(); c.translate(X(s * (EYE.x + o.eye.dx)), Y(EYE.y + o.eye.dy)); c.rotate(-s * o.eye.tilt); const w = EYE.w * o.eye.size * S / 2; c.beginPath(); c.ellipse(0, -w * 0.05, w * 0.92, w * 0.5 * Math.min(1.3, o.eye.open / 0.66), 0, 0, 7); c.fill(); c.restore(); }
}

const cache = new Map<string, THREE.MeshStandardMaterial>(), KEEP = 64;
/** The material of a painted head. Without a canvas (tests) null: the plain skin is used. */
export function faceMaterial(o: FaceArt): THREE.MeshStandardMaterial | null {
  if (typeof document === 'undefined') return null; const key = JSON.stringify(o); let m = cache.get(key); if (m) { cache.delete(key); cache.set(key, m); return m; }
  const pic = (S: number, fn: (c: CanvasRenderingContext2D) => void, srgb: boolean) => { const v = document.createElement('canvas'); v.width = v.height = S; const c = v.getContext('2d'); if (!c) return null; fn(c); const t = new THREE.CanvasTexture(v); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const map = pic(N, (c) => draw(o, c, N), true), rough = pic(R, (c) => shine(o, c, R), false); if (!map || !rough) return null;
  // light that has gone through skin comes back warm: the shaded side is never grey
  const glow = o.eyes === 'glowing' ? pic(128, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 128, 128); for (const s of [-1, 1]) { const x = (s * (EYE.x + o.eye.dx) * 0.5 + 0.5) * 128, y = (0.5 - (EYE.y + o.eye.dy) * 0.5) * 128, g = c.createRadialGradient(x, y, 0, x, y, 11); g.addColorStop(0, '#fff'); g.addColorStop(0.6, o.iris); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(x - 12, y - 6, 24, 12); } }, true) : null;
  m = new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0, ...(glow ? { emissiveMap: glow, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1.7 } : { emissive: new THREE.Color(o.skin).lerp(new THREE.Color('#ff5a32'), 0.3).multiplyScalar(0.25 + new THREE.Color(o.skin).g), emissiveIntensity: o.zombie ? 0 : 0.09 }) });
  cache.set(key, m); if (cache.size > KEEP) { const [k, old] = cache.entries().next().value as [string, THREE.MeshStandardMaterial]; cache.delete(k); old.map?.dispose(); old.roughnessMap?.dispose(); old.emissiveMap?.dispose(); old.dispose(); }
  return m;
}
