/**
 * APEX 4.3 – mouths one can see: two real lips with a cupid's bow, lying on the curve of the face, that close, part, smile, snarl or
 * laugh; teeth and tongue behind them. And the paint of a face: warm cheeks and nose, shade round the eyes, a beard's shadow.
 */
import * as THREE from 'three';
import type { FigureLook } from '../../game/figure';
import type { FaceShape } from './head3d';

export interface Lips { /** half width in head radii */ w: number; up: number; low: number; curve: number; gap: number; teeth: 0 | 1 | 2; lean: number; push: number }
const BASE: Lips = { w: 0.19, up: 0.05, low: 0.062, curve: 0, gap: 0, teeth: 0, lean: 0, push: 0 };
const KIND: Partial<Record<FigureLook['mouth'], Partial<Lips>>> = {
  none: { up: 0.034, low: 0.042 }, smile: { w: 0.215, curve: 0.05 }, flat: { curve: 0 }, frown: { curve: -0.045, w: 0.18 }, open: { gap: 0.06, teeth: 1, w: 0.17 }, grin: { gap: 0.034, teeth: 2, w: 0.245, curve: 0.062 }, tusks: { w: 0.24, up: 0.045, low: 0.075, curve: -0.015 }, fangs: { gap: 0.012, w: 0.2 },
  smirk: { w: 0.2, curve: 0.022, lean: 1 }, pout: { w: 0.145, up: 0.062, low: 0.08, push: 0.018 }, lips: { up: 0.068, low: 0.085, push: 0.01 }, teeth: { gap: 0.032, teeth: 2, w: 0.225 }, snarl: { gap: 0.05, teeth: 2, w: 0.225, curve: -0.035, lean: -0.6 },
  stern: { w: 0.2, up: 0.032, low: 0.042, curve: -0.014 }, laugh: { gap: 0.088, teeth: 1, w: 0.235, curve: 0.075 }, full: { w: 0.205, up: 0.074, low: 0.092, push: 0.014 }, thin: { w: 0.2, up: 0.026, low: 0.034 }, crooked: { w: 0.2, lean: -0.8, curve: -0.01 },
} as Partial<Record<FigureLook['mouth'], Partial<Lips>>>;
export const lipsOf = (look: FigureLook, g: { mouth: number; lips: number; smile: number }, fem: boolean, brute: boolean): Lips => { const l = { ...BASE, ...KIND[look.mouth] }; return { ...l, w: l.w * 1.4 * (1 + g.mouth * 0.13) * (brute ? 1.3 : fem ? 0.94 : 1), up: l.up * 1.22 * (1 + g.lips * 0.3) * (fem ? 1.28 : 1), low: l.low * 1.22 * (1 + g.lips * 0.26) * (fem ? 1.22 : 1), curve: l.curve * 1.15 + g.smile * 0.014, gap: l.gap * 1.15 }; };
const Y = -0.44;
/** Lips, teeth and the dark behind them as geometries in head units; `on(x, y, out)` is a point on the face. */
export function mouthParts(l: Lips, on: (x: number, y: number, out: number) => [number, number, number]): { lips: THREE.BufferGeometry; dark?: THREE.BufferGeometry; teeth?: THREE.BufferGeometry; tongue?: THREE.BufferGeometry; line: Array<[number, number, number]> } {
  const mid = (u: number) => Y + l.curve * (Math.abs(u) ** 1.7 - 0.32) + (l.lean ? l.lean * 0.028 * u * Math.abs(u) + l.lean * 0.012 * u : 0), part = (u: number) => l.gap * (1 - u * u) ** 0.75, N = 20;
  const strip = (rows: Array<(u: number) => [number, number]>): THREE.BufferGeometry => { const pos: number[] = [], idx: number[] = [], R = rows.length; for (let i = 0; i <= N; i++) { const u = (i / N) * 2 - 1; for (const r of rows) { const [y, o] = r(u); pos.push(...on(u * l.w, y, o)); } } for (let i = 0; i < N; i++) for (let k = 0; k < R - 1; k++) { const a = i * R + k, b = a + R; idx.push(a, a + 1, b, b, a + 1, b + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const taper = (u: number) => (1 - Math.abs(u) ** 2.4), bow = (u: number) => taper(u) * (0.8 + 0.34 * Math.exp(-(((Math.abs(u) - 0.3) / 0.2) ** 2)) - 0.14 * Math.exp(-((u / 0.12) ** 2))), full = (u: number) => taper(u) ** 0.8 * (0.86 + 0.14 * Math.cos(u * 3)), O = 0.006 + l.push, B = 0.03;
  const upper = strip([0, 0.25, 0.55, 0.8, 1].map((f) => (u) => [mid(u) + part(u) * 0.55 + l.up * bow(u) * f, O * taper(u) + B * Math.sin(Math.PI * (0.18 + f * 0.74)) * taper(u) * (l.up / 0.05) ** 0.4 + 0.002])), lower = strip([1, 0.8, 0.5, 0.22, 0].map((f) => (u) => [mid(u) - part(u) * 0.45 - l.low * full(u) * f, O * taper(u) + B * 1.2 * Math.sin(Math.PI * (0.16 + f * 0.76)) * taper(u) * (l.low / 0.06) ** 0.4 + 0.002]));
  // one geometry of both lips
  const lips = new THREE.BufferGeometry(), a = upper.attributes.position.array, b = lower.attributes.position.array, na = upper.attributes.normal.array, nb = lower.attributes.normal.array, ia = [...upper.index!.array], ib = [...lower.index!.array].map((x) => x + a.length / 3); const both = (x: ArrayLike<number>, y: ArrayLike<number>) => { const o = new Float32Array(x.length + y.length); o.set(x); o.set(y, x.length); return o; };
  lips.setAttribute('position', new THREE.BufferAttribute(both(a, b), 3)); lips.setAttribute('normal', new THREE.BufferAttribute(both(na, nb), 3)); lips.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(((a.length + b.length) / 3) * 2), 2)); lips.setIndex([...ia, ...ib]);
  // whatever way the strips were wound: seen from the front
  const face = (g: THREE.BufferGeometry) => { const p = g.attributes.position, i = Array.from(g.index!.array); let z = 0; for (let k = 0; k < i.length; k += 3) { const ax = p.getX(i[k]), ay = p.getY(i[k]); z += (p.getX(i[k + 1]) - ax) * (p.getY(i[k + 2]) - ay) - (p.getY(i[k + 1]) - ay) * (p.getX(i[k + 2]) - ax); } if (z < 0) { for (let k = 0; k < i.length; k += 3) { const t = i[k + 1]; i[k + 1] = i[k + 2]; i[k + 2] = t; } g.setIndex(i); } g.computeVertexNormals(); return g; }; face(lips);
  const out: ReturnType<typeof mouthParts> = { lips, line: Array.from({ length: 9 }, (_, i) => { const u = (i / 8) * 2 - 1; return on(u * l.w * 1.04, mid(u) + part(u) * 0.05, 0.012 * taper(u) + O * taper(u) + 0.004); }) };
  if (l.gap > 0.02) {
    out.dark = face(strip([1, 0].map((f) => (u) => [mid(u) - part(u) * 0.5 + part(u) * 1.1 * f, 0.004]))); if (l.teeth) out.teeth = face(strip([1, 0].map((f) => (u) => [mid(u) + part(u) * (0.58 - (l.teeth === 2 ? 0.95 : 0.36) * (1 - f)), 0.009 * taper(u) + 0.004]))); if (l.teeth === 1) out.tongue = face(strip([1, 0].map((f) => (u) => [mid(u) - part(u) * (0.42 - 0.32 * f) * taper(u), 0.007 * taper(u) + 0.003])));
  }
  return out;
}

export interface Paint { rosy: number; shade: number; stubble: number; hair: THREE.Color; skin: THREE.Color; nose: number; age: number }
const G = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) => Math.exp(-(((x - cx) / sx) ** 2) - (((y - cy) / sy) ** 2)), st = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The colour of every point of the head as a factor on the skin (`dirs`: the unit directions the head was made from). */
export function paintHead(geo: THREE.BufferGeometry, dirs: Float32Array, p: Paint, f: FaceShape): void {
  const n = dirs.length / 3, col = new Float32Array(n * 3), beard = new THREE.Color(p.hair.r / Math.max(0.03, p.skin.r), p.hair.g / Math.max(0.03, p.skin.g), p.hair.b / Math.max(0.03, p.skin.b)); void f;
  for (let i = 0; i < n; i++) {
    const x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2], s = Math.abs(x), face = st(0.05, 0.6, z); let r = 1, g = 1, b = 1; const mul = (R: number, Gx: number, B: number, k: number) => { r *= 1 + (R - 1) * k; g *= 1 + (Gx - 1) * k; b *= 1 + (B - 1) * k; };
    mul(0.7, 0.58, 0.58, G(s, y, 0.3, 0.05, 0.15, 0.1) * face * (0.5 + p.shade * 0.5)); mul(1.06, 0.72, 0.68, G(s, y, 0.46, -0.2, 0.17, 0.14) * face * (0.35 + p.rosy * 0.75)); mul(1.05, 0.76, 0.72, G(x, y, 0, -0.25, 0.09, 0.08) * face * (0.4 + p.nose * 0.6)); mul(0.8, 0.7, 0.68, G(s, y, 0.13, -0.29, 0.035, 0.035) * face * 0.7);
    mul(0.82, 0.74, 0.72, G(s, y, 0.52, -0.42, 0.13, 0.16) * face * (0.25 + p.age * 0.4)); mul(0.86, 0.76, 0.74, G(x, y, 0, -0.61, 0.13, 0.05) * face); mul(0.8, 0.72, 0.72, st(-0.72, -0.98, y)); mul(1.05, 1.04, 1.02, G(x, y, 0, 0.45, 0.34, 0.2) * face); mul(1.04, 0.86, 0.84, st(0.82, 0.98, s) * 0.6);
    if (p.stubble > 0) { const low = st(-0.2, -0.46, y + st(0.35, 0.75, s) * 0.12) * st(-0.25, 0.25, z), lip = 1 - G(x, y, 0, -0.45, 0.2, 0.07) * 0.9, k = Math.max(low * lip, G(x, y, 0, -0.34, 0.16, 0.05) * face) * p.stubble * 0.42; mul(beard.r * 0.8 + 0.15, beard.g * 0.8 + 0.17, beard.b * 0.8 + 0.22, Math.min(0.8, k)); }
    col[i * 3] = Math.min(1.12, Math.max(0, r)); col[i * 3 + 1] = Math.min(1.12, Math.max(0, g)); col[i * 3 + 2] = Math.min(1.12, Math.max(0, b));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
