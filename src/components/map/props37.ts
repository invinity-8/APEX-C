/**
 * APEX 3.7 – cloth that hangs, and roofs that sit. Canvas is a surface that sags between its poles, folds where it is
 * gathered and lifts where a rope pulls; small roofs are laid in rows of shingles over a real ridge. Front = +z.
 */
import * as THREE from 'three';
import type { Kit3 } from './props33';
import { CLOTHY, STONY, WOODY } from './kitProps';

type P3 = [number, number, number];
const TAU = Math.PI * 2, DARK = '#5a3d26', WOOD = '#7d5636', ROPE = '#c9b78e', STONE = '#9a9284';
const CANVAS = ['#d9ccab', '#cbbd98', '#c4b48c', '#b9a884'], DYES = ['#8f3a30', '#3a5578', '#55703c', '#a3792e', '#6a4468', '#3f6a68'];

/** A piece of cloth, seen from both sides: `at` places the point (u, v) of it. */
export function cloth(k: Kit3, colour: string, at: (u: number, v: number) => P3, nu = 10, nv = 10, u0 = 0, u1 = 1): void {
  const P: number[] = [], I: number[] = [], row = nu + 1; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(...at(u0 + (u1 - u0) * (i / nu), j / nv));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * row + i, b = a + 1, c = a + row, d = c + 1; I.push(a, c, b, b, c, d); }
  for (const back of [false, true]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(back ? I.flatMap((_, i) => (i % 3 ? [] : [I[i], I[i + 2], I[i + 1]])) : I); g.computeVertexNormals(); k.k(g, back ? shade(colour, 0.72) : colour, CLOTHY); }
}
const shade = (c: string, f: number) => `#${new THREE.Color(c).multiplyScalar(f).getHexString()}`;
/** Strips of two colours along u. */
const striped = (k: Kit3, a: string, b: string, n: number, at: (u: number, v: number) => P3, nu = 3, nv = 10, u0 = 0, u1 = 1) => { for (let i = 0; i < n; i++) cloth(k, i % 2 ? b : a, at, nu, nv, u0 + ((u1 - u0) * i) / n, u0 + ((u1 - u0) * (i + 1)) / n); };
const peg = (k: Kit3, from: P3, x: number, z: number) => { k.ln(ROPE, from, [x, 0.06, z], 0.011, CLOTHY, 4); k.ln(WOOD, [x, 0, z], [x * 1.04, 0.16, z * 1.04], 0.022, WOODY, 5); };
/** A gable roof in rows of shingles, the ridge along x. */
export function shingles(k: Kit3, w: number, half: number, y: number, rise: number, colour: string, x = 0, z = 0): void {
  const rows = Math.max(3, Math.round(Math.hypot(half, rise) / 0.17)), lean = Math.atan2(rise, half), len = Math.hypot(half, rise) / rows;
  for (const s of [-1, 1]) {
    k.b(DARK, w * 0.96, 0.05, Math.hypot(half, rise), x, y + rise / 2 - 0.045, z + (s * half) / 2, 0, s * lean);
    for (let r = 0; r < rows; r++) { const t = (r + 0.5) / rows, n = Math.max(3, Math.round(w / 0.24)); for (let i = 0; i < n; i++) { const j = k.r(r * 13 + i * 7 + (s > 0 ? 50 : 0)); k.b(shade(colour, 0.8 + j * 0.35), w / n - 0.012, 0.035, len * 1.35, x - w / 2 + (w * (i + 0.5)) / n + (r % 2 ? 0.02 : -0.02), y + rise * (1 - t) + 0.012 + (rows - r) * 0.002, z + s * half * t, (j - 0.5) * 0.05, s * (lean - 0.1)); } }
  }
  k.b(shade(colour, 0.7), w + 0.06, 0.08, 0.13, x, y + rise + 0.03, z);
}
/** Triangles under a gable. */
const gable = (k: Kit3, x: number, half: number, y: number, rise: number, colour: string) => { const s = new THREE.Shape(); s.moveTo(-half, 0); s.lineTo(half, 0); s.lineTo(0, rise); s.closePath(); k.k(new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false }), colour, WOODY, x - 0.025, y, 0, Math.PI / 2); };

/** A ridge tent: two walls of canvas over a pole, the door flaps thrown open. */
function ridgeTent(k: Kit3, colour: string, band: string): void {
  const H = 1.72, W = 0.86, L = 0.8, sag = 0.1;
  const wall = (s: number) => (u: number, v: number): P3 => {
    const z = (u - 0.5) * 2 * L, ridge = H - sag * Math.sin(Math.PI * u), belly = Math.sin(Math.PI * v), hem = v > 0.9 ? Math.abs(Math.sin(u * TAU * 1.5)) * 0.045 : 0;
    return [s * (W * v - 0.09 * belly) + s * 0.014 * Math.sin(u * 17) * v, Math.max(0.02, ridge * (1 - v) - 0.07 * belly + hem), z + (v - 0.5) * 0.05 * Math.sin(u * 9)];
  };
  for (const s of [-1, 1]) cloth(k, colour, wall(s), 18, 9);
  // a woven band along the ridge and above the hem
  for (const s of [-1, 1]) for (const [v0, v1] of [[0.03, 0.1], [0.78, 0.86]]) cloth(k, band, (u, v) => { const [x, y, z] = wall(s)(u, v0 + (v1 - v0) * v); return [x + s * 0.014, y + 0.008, z]; }, 18, 2);
  // the closed back and the flaps of the door
  cloth(k, shade(colour, 0.93), (u, v) => { const w = (u - 0.5) * 2, y = (H - 0.02) * (1 - v); return [w * W * v * 0.97, Math.max(0.02, y), -L + 0.03 + 0.05 * Math.sin(u * 20) * v]; }, 14, 8);
  for (const s of [-1, 1]) cloth(k, shade(colour, 0.97), (u, v) => { const open = 0.34 + 0.6 * u, y = (H - 0.05) * (1 - v); return [s * (W * v) * open * 0.98 + s * 0.02 * Math.sin(v * 9), Math.max(0.03, y), L + (1 - u) * 0.3 * v + 0.035 * Math.sin(u * 14) * v]; }, 8, 9);
  for (const z of [-L - 0.02, L + 0.02]) k.ln(DARK, [0, 0, z], [0, H + 0.14, z], 0.032, WOODY, 7); k.ln(DARK, [0, H, -L], [0, H, L], 0.026, WOODY, 7);
  peg(k, [0, H + 0.05, L], 0.12, L + 0.42); peg(k, [0, H + 0.05, -L], -0.12, -L - 0.3); for (const s of [-1, 1]) for (const z of [-0.5, 0.5]) peg(k, [s * 0.6, 0.55, z], s * 1.02, z * 1.1);
  // inside: a mat, a blanket, a pack
  k.b('#3b3126', 1.3, 0.02, 1.45, 0, 0.02, 0, 0, 0, 0, CLOTHY); cloth(k, k.pick(DYES, 9), (u, v) => [-0.42 + u * 0.42, 0.09 + 0.05 * Math.sin(u * Math.PI) + 0.015 * Math.sin(v * 17), -0.6 + v * 1.0], 7, 10); k.s3('#8a7350', 0.17, 0.33, 0.15, -0.35, [1, 0.9, 0.8], CLOTHY, 2);
}
/** A round tent hanging from one mast: the roof curves like a rope between mast and eave, the wall falls in folds. */
export function bellTent(k: Kit3, a: string, b: string, R: number, H: number, eave: number, n: number, flag: string): void {
  const door = 0.36, roofR = R + 0.05, fold = (t: number, v: number) => 0.022 * Math.sin(t * n * 2) * v;
  const ang = (u: number) => u * TAU + Math.PI / 2;
  striped(k, a, b, n, (u, v) => { const t = ang(u), r = 0.05 + (roofR - 0.05) * v, y = eave + (H - eave) * Math.pow(1 - v, 1.55), hang = 0.045 * (1 - Math.cos((u * n * TAU) / 1)) * v * v; return [Math.cos(t) * r, y - hang, Math.sin(t) * r]; }, 4, 9);
  // the wall, open in front (u = 0 is +z)
  const g = door / TAU; striped(k, shade(a, 0.96), shade(b, 0.96), n, (u, v) => { const t = ang(u), r = R + fold(t, 1) + 0.06 * v * v; return [Math.cos(t) * r, eave * (1 - v) + 0.02, Math.sin(t) * r]; }, 5, 4, g, 1 - g);
  for (const s of [-1, 1]) cloth(k, a, (u, v) => { const t = Math.PI / 2 + s * (door + 0.02 - u * 0.13 * (1 - Math.abs(v - 0.45) * 1.2)), r = R + 0.03 + u * 0.14; return [Math.cos(t) * r, (eave - 0.02) * (1 - v) + 0.02, Math.sin(t) * r + 0.02 * Math.sin(v * 8)]; }, 4, 7);
  // a scalloped edge over the wall
  const m = n * 2; for (let i = 0; i < m; i++) cloth(k, i % 2 ? b : a, (u, v) => { const t = ang((i + u) / m), r = roofR + 0.012 + 0.02 * v; return [Math.cos(t) * r, eave - 0.06 - v * 0.17 * Math.sin(Math.PI * u) - 0.03 * v, Math.sin(t) * r]; }, 4, 2);
  k.ln(DARK, [0, 0, 0], [0, H + 0.42, 0], 0.035, WOODY, 7); k.s3('#c79a3c', 0.055, 0, H + 0.45, 0, [1, 1, 1], STONY, 1); cloth(k, flag, (u, v) => [0.03 + u * 0.46, H + 0.4 - v * 0.24 * (1 - u * 0.75) - u * 0.05, 0.05 * Math.sin(u * 7)], 7, 3);
  for (let i = 0; i < 6; i++) { const t = (i / 6) * TAU + 0.5, c = Math.cos(t), s = Math.sin(t); peg(k, [c * roofR, eave, s * roofR], c * (R + 0.34), s * (R + 0.34)); }
  k.k(new THREE.CircleGeometry(R * 0.97, 20), '#40342a', CLOTHY, 0, 0.022, 0, 0, -Math.PI / 2);
}
/** The striped roof of a market stall: sagging between front and back, with scallops in front. */
export function awning(k: Kit3, colour: string, w = 1.8, y1 = 2.92, y0 = 2.5, z1 = -0.72, z0 = 0.86, light = '#e6dcc4'): void {
  const at = (u: number, v: number): P3 => [(u - 0.5) * w, y1 + (y0 - y1) * v - 0.11 * Math.sin(Math.PI * v) - 0.035 * Math.sin(Math.PI * ((u * 4) % 1)) * Math.sin(Math.PI * v), z1 + (z0 - z1) * v];
  striped(k, colour, light, 8, at, 2, 8);
  for (let i = 0; i < 8; i++) cloth(k, i % 2 ? light : colour, (u, v) => [((i + u) / 8 - 0.5) * w, y0 - v * (0.13 + 0.09 * Math.sin(Math.PI * u)), z0 + 0.01 + 0.03 * v + 0.02 * Math.sin(((i + u) / 8) * 19) * v], 5, 3);
  for (const s of [-1, 1]) cloth(k, shade(colour, 0.85), (u, v) => { const [, y, z] = at(0, u); return [s * (w / 2 + 0.004), y - v * 0.12, z]; }, 8, 1);
}

export const RECIPES37: Record<string, (k: Kit3) => void> = {
  tent: (k) => { const c = k.pick([...CANVAS, '#8a6d4a', '#6f7a54', ...DYES, '#b0683a', '#7f8f4a'], 1), band = k.pick([...DYES, '#c79a3c', '#e2d6b8'], 5); if (k.r(4) > 0.4) ridgeTent(k, c, band); else bellTent(k, c, k.r(6) > 0.45 ? '#e4d9bf' : shade(c, 0.88), 0.74, 1.85, 0.8, 12, band); },
  pavilion: (k) => bellTent(k, k.pick(DYES, 1), '#e8dfc8', 0.84, 2.7, 1.35, 12, k.pick(['#c79a3c', '#a83a2e', '#3a5578'], 3)),
  yurt: (k) => {
    const R = 0.86, E = 1.12, felt = k.pick(['#d8c9a4', '#cdbb93', '#c9b9a0'], 1), dye = k.pick(['#8c3a2e', '#35557a', '#5d6f38'], 2);
    cloth(k, felt, (u, v) => { const t = u * TAU, r = R + 0.018 * Math.sin(t * 13) + 0.02 * Math.sin(v * Math.PI); return [Math.cos(t) * r, E * (1 - v), Math.sin(t) * r]; }, 44, 5);
    cloth(k, shade(felt, 0.92), (u, v) => { const t = u * TAU, r = 0.16 + (R + 0.1 - 0.16) * v; return [Math.cos(t) * r, E - 0.03 + 0.72 * Math.cos((v * Math.PI) / 2.05) + 0.012 * Math.sin(t * 9) * v, Math.sin(t) * r]; }, 40, 9);
    k.t3(DARK, 0.17, 0.035, 0, E + 0.7, 0); for (let i = 0; i < 4; i++) k.ln(DARK, [Math.cos(i * 0.785) * 0.17, E + 0.71, Math.sin(i * 0.785) * 0.17], [-Math.cos(i * 0.785) * 0.17, E + 0.71, -Math.sin(i * 0.785) * 0.17], 0.014, WOODY, 4);
    for (const y of [0.3, 0.72, 1.02]) k.t3(y > 1 ? dye : ROPE, R + 0.035, y > 1 ? 0.035 : 0.014, 0, y, 0, true, CLOTHY); for (let i = 0; i < 12; i++) { const t = (i / 12) * TAU; k.s3(i % 2 ? dye : '#e8d9a8', 0.055, Math.cos(t) * (R + 0.04), 0.88, Math.sin(t) * (R + 0.04), [1, 1.3, 1], CLOTHY, 1); }
    k.b(DARK, 0.66, 1.08, 0.1, 0, 0.54, R - 0.01); k.b(dye, 0.52, 0.96, 0.06, 0, 0.49, R + 0.045); k.b('#c79a3c', 0.4, 0.05, 0.03, 0, 0.7, R + 0.08, 0, 0, 0, STONY); k.b('#c79a3c', 0.4, 0.05, 0.03, 0, 0.3, R + 0.08, 0, 0, 0, STONY);
  },
  laundry: (k) => {
    for (const x of [-0.8, 0.8]) { k.ln(DARK, [x, 0, 0], [x * 1.02, 1.95, 0], 0.045, WOODY, 7); k.b(DARK, 0.06, 0.06, 0.42, x, 1.85, 0); }
    const line = (t: number) => 1.86 - 0.15 * Math.sin(Math.PI * t); let p: P3 = [-0.8, line(0), 0]; for (let i = 1; i <= 8; i++) { const q: P3 = [-0.8 + i * 0.2, line(i / 8), 0]; k.ln(ROPE, p, q, 0.012, CLOTHY, 4); p = q; }
    let x = 0.05; for (let i = 0; i < 4; i++) { const w = 0.16 + k.r(i + 3) * 0.08, h = 0.55 + k.r(i + 8) * 0.55, x0 = x, c = k.pick(['#efe9da', '#7a92a8', '#c9a27a', '#a8544a', '#e2d7bd', '#6f7f5a'], i + 20), f = k.r(i + 40) * 6; cloth(k, c, (u, v) => { const t = x0 + u * w; return [-0.8 + t * 1.6, line(t) - v * h - 0.03 * Math.sin(Math.PI * u) * (1 - v), (0.05 * Math.sin(u * 11 + f) + 0.09 * Math.sin(v * 2.4 + f)) * v]; }, 9, 8); for (const u of [0.1, 0.9]) k.b(WOOD, 0.022, 0.08, 0.03, -0.8 + (x0 + u * w) * 1.6, line(x0 + u * w) + 0.01, 0); x += w + 0.03; }
  },
  banner: (k) => {
    k.b(STONE, 0.46, 0.2, 0.46, 0, 0.1, 0, 0, 0, 0, STONY); k.ln(DARK, [0, 0.1, 0], [0, 3.85, 0], 0.05, WOODY, 8); k.s3('#c79a3c', 0.1, 0, 3.95, 0, [1, 1.5, 1], STONY, 1); k.ln(DARK, [-0.52, 3.5, 0.06], [0.52, 3.5, 0.06], 0.032, WOODY, 6); for (const x of [-0.52, 0.52]) k.s3('#c79a3c', 0.05, x, 3.5, 0.06, [1, 1, 1], STONY, 1);
    const c = k.pick(DYES, 1), at = (u: number, v: number): P3 => [(u - 0.5) * 0.94 * (1 - 0.04 * v), 3.5 - v * (2.0 - 0.42 * (1 - Math.abs(u - 0.5) * 2)), 0.09 + 0.07 * Math.sin(u * 8 + v * 3) * v + 0.1 * v * Math.sin(v * 3)];
    cloth(k, c, at, 14, 14); const over = (f: (u: number, v: number) => P3) => (u: number, v: number): P3 => { const [x, y, z] = f(u, v); return [x, y, z + 0.012]; };
    for (const s of [0.03, 0.9]) cloth(k, '#d8b45c', over((u, v) => at(s + u * 0.07, v)), 2, 14); cloth(k, '#ead9a4', over((u, v) => { const t = u * TAU, r = 0.24 * v; return at(0.5 + Math.cos(t) * r, 0.36 + Math.sin(t) * r * 0.5); }), 20, 3); cloth(k, shade(c, 0.6), over(over((u, v) => { const t = u * TAU, r = 0.15 * v * (0.72 + 0.28 * Math.cos(t * 4)); return at(0.5 + Math.cos(t) * r, 0.36 + Math.sin(t) * r * 0.5); })), 24, 3);
  },
  well: (k) => {
    for (let r = 0; r < 4; r++) for (let i = 0; i < 11; i++) { const t = ((i + (r % 2) * 0.5) / 11) * TAU, j = k.r(r * 17 + i); k.b(shade(STONE, 0.78 + j * 0.4), 0.33, 0.185, 0.2 + j * 0.03, Math.cos(t) * 0.6, 0.1 + r * 0.19, Math.sin(t) * 0.6, -t + Math.PI / 2, 0, (j - 0.5) * 0.05, STONY); }
    for (let i = 0; i < 9; i++) { const t = (i / 9) * TAU; k.b(shade('#aaa294', 0.9 + k.r(i + 70) * 0.2), 0.46, 0.1, 0.31, Math.cos(t) * 0.6, 0.84, Math.sin(t) * 0.6, -t + Math.PI / 2, 0, 0, STONY); }
    k.k(new THREE.CylinderGeometry(0.47, 0.47, 0.7, 18, 1, true).scale(-1, 1, 1), '#4a463f', STONY, 0, 0.45, 0); k.k(new THREE.CircleGeometry(0.47, 18), '#274a5c', 0, 0, 0.42, 0, 0, -Math.PI / 2);
    for (const x of [-0.62, 0.62]) { k.b(DARK, 0.13, 1.95, 0.13, x, 1.15, 0); k.ln(DARK, [x, 1.55, 0], [x, 2.05, 0.42], 0.035, WOODY, 6); k.ln(DARK, [x, 1.55, 0], [x, 2.05, -0.42], 0.035, WOODY, 6); k.b(DARK, 0.1, 0.08, 1.15, x, 2.08, 0); gable(k, x, 0.52, 2.12, 0.46, WOOD); }
    k.c3(WOOD, 0.085, 0.085, 1.2, 0, 1.55, 0, 0, Math.PI / 2, WOODY, 10); for (let i = 0; i < 5; i++) k.t3(ROPE, 0.095, 0.02, -0.06 + i * 0.035, 1.55, 0, false, CLOTHY).rotation.set(0, Math.PI / 2, 0); k.ln(DARK, [0.72, 1.55, 0], [0.72, 1.33, 0.14], 0.022, WOODY, 6); k.ln(DARK, [0.72, 1.33, 0.14], [0.88, 1.33, 0.14], 0.022, WOODY, 6);
    k.ln(ROPE, [0.02, 1.5, 0.08], [0.02, 1.22, 0.08], 0.013, CLOTHY, 5); k.c3('#8a6238', 0.13, 0.1, 0.22, 0.02, 1.08, 0.08, 0, 0, WOODY, 12); k.t3('#55534f', 0.128, 0.012, 0.02, 1.15, 0.08); k.c3('#8a6238', 0.14, 0.11, 0.24, 0.72, 0.12, 0.55, 0, 0, WOODY, 12);
    shingles(k, 1.62, 0.66, 2.08, 0.56, '#8a4a36');
  },
  belltower: (k) => {
    for (const x of [-0.6, 0.6]) for (const z of [-0.42, 0.42]) k.ln(DARK, [x, 0, z], [x * 0.78, 2.75, z * 0.78], 0.07, WOODY, 7); for (const y of [0.9, 1.8]) for (const z of [-1, 1]) k.ln(WOOD, [-0.58 + y * 0.05, y, z * (0.42 - y * 0.03)], [0.58 - y * 0.05, y, z * (0.42 - y * 0.03)], 0.04, WOODY, 6);
    for (const s of [-1, 1]) k.ln(WOOD, [-0.55, 0.9, s * 0.4], [0.5, 1.8, s * 0.36], 0.035, WOODY, 6); k.b(WOOD, 1.12, 0.1, 0.78, 0, 2.76, 0); for (const x of [-0.42, 0.42]) gable(k, x, 0.38, 2.82, 0.4, WOOD); shingles(k, 1.42, 0.62, 2.78, 0.62, '#7a4636');
    k.k(new THREE.LatheGeometry([[0, 0.5], [0.09, 0.5], [0.15, 0.42], [0.18, 0.2], [0.24, 0.06], [0.3, 0], [0.27, 0], [0.14, 0.18]].map(([x, y]) => new THREE.Vector2(x, y)), 18), '#b48a3e', STONY, 0, 2.1, 0); k.s3('#55534f', 0.05, 0, 2.08, 0, [1, 1, 1], STONY, 1); k.ln(ROPE, [0.1, 2.05, 0.1], [0.2, 0.75, 0.2], 0.014, CLOTHY, 5);
  },
  coop: (k) => { for (const x of [-0.42, 0.42]) for (const z of [-0.3, 0.3]) k.b(DARK, 0.08, 0.5, 0.08, x, 0.25, z); for (let i = 0; i < 5; i++) for (const z of [-0.38, 0.38]) k.b(shade(WOOD, 0.85 + k.r(i + z * 9) * 0.3), 1.0, 0.135, 0.05, 0, 0.56 + i * 0.14, z); for (const x of [-0.48, 0.48]) { k.b(WOOD, 0.05, 0.7, 0.76, x, 0.84, 0); gable(k, x, 0.4, 1.19, 0.32, WOOD); } k.b('#241a12', 0.26, 0.34, 0.02, -0.2, 0.74, 0.41); k.b(DARK, 0.3, 0.03, 0.75, -0.2, 0.28, 0.7, 0, 0.62); for (let i = 0; i < 4; i++) k.b(WOOD, 0.28, 0.03, 0.03, -0.2, 0.42 - i * 0.1, 0.52 + i * 0.135, 0, 0.62); shingles(k, 1.18, 0.52, 1.17, 0.42, '#8a5a3a'); },
  doghouse: (k) => { for (let i = 0; i < 4; i++) k.b(shade(WOOD, 0.85 + k.r(i) * 0.3), 0.92, 0.165, 0.88, 0, 0.09 + i * 0.168, 0); for (const x of [-0.42, 0.42]) gable(k, x, 0.44, 0.67, 0.36, WOOD); k.k(new THREE.CircleGeometry(0.22, 16), '#1d1510', 0, 0, 0.34, 0.446); k.b('#1d1510', 0.44, 0.34, 0.01, 0, 0.17, 0.445); shingles(k, 1.1, 0.58, 0.66, 0.46, '#7a4636'); k.p('bowl', 0.6, 0, 0.6, 0, 1); },
};
