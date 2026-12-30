/**
 * APEX 4.4 – hair, new from the ground up. Every style is grown: strands start on the scalp inside a real hairline, leave it in the
 * direction the cut gives them, fall, and slide along the head and the shoulders instead of through them. A thin cap under
 * them closes the gaps. Gathered hair runs to its knot and goes on from there as a tail, a bun or a plait. Each strand is a
 * tapered ribbon with a rounded back; roots are darker than tips. One mesh for all strands of a head.
 */
import * as THREE from 'three';

export type HeadShape = 'round' | 'square' | 'oval' | 'long' | 'wide' | 'pointed';
/** A point of the head surface for a direction, in head radii. */
export type HeadSurface = (x: number, y: number, z: number) => THREE.Vector3;
export const HAIR_STYLES = ['none', 'buzz', 'short', 'messy', 'spiky', 'mohawk', 'bob', 'long', 'ponytail', 'bun', 'topknot', 'braids', 'curly', 'wild', 'sidecut', 'pigtails',
  'slicked', 'undercut', 'afro', 'dreads', 'mullet', 'shaggy', 'flowing', 'tonsure', 'braid', 'crest', 'pageboy', 'swept', 'wavy', 'pixie', 'sidepart', 'cornrows', 'highpony', 'spacebuns', 'halfup', 'mane'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

type V = THREE.Vector3; const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rng = (s: number) => { let a = s >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const UP = V(0, 1, 0), DOWN = V(0, -1, 0);

// ---------------------------------------------------------------- the material
let streaks: THREE.Texture | null = null;
/** Fine lines along a strand (light and dark); the same picture is its relief. */
function streakMap(): THREE.Texture | null {
  if (streaks || typeof document === 'undefined') return streaks; const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'); if (!g) return null; const r = rng(7);
  g.fillStyle = '#d2d2d2'; g.fillRect(0, 0, 128, 64); for (let i = 0; i < 90; i++) { const x = r() * 128, v = Math.round(130 + r() * 125); g.strokeStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.45})`; g.lineWidth = 0.7 + r() * 1.8; for (const o of [-128, 0, 128]) { g.beginPath(); g.moveTo(x + o, 0); g.bezierCurveTo(x + o + (r() - 0.5) * 5, 20, x + o + (r() - 0.5) * 5, 44, x + o, 64); g.stroke(); } }
  streaks = new THREE.CanvasTexture(c); streaks.wrapS = streaks.wrapT = THREE.RepeatWrapping; streaks.colorSpace = THREE.SRGBColorSpace; streaks.anisotropy = 4; return streaks;
}
const mats = new Map<string, THREE.MeshStandardMaterial>();
export function hairMaterial(color: string): THREE.MeshStandardMaterial {
  let m = mats.get(color); if (m) return m; const map = streakMap(), c = new THREE.Color(color), l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
  m = new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(1.22), vertexColors: true, roughness: 0.5, metalness: 0, side: THREE.DoubleSide, emissive: c.clone().multiplyScalar(0.05 + l * 0.05), ...(map ? { map, bumpMap: map, bumpScale: 0.9 } : {}) }); mats.set(color, m); return m;
}

/** A curve through the points in n even steps (the quick way: hundreds of strands per head). */
function smooth(p: V[], n: number): V[] { const out: V[] = [], L = p.length - 1; for (let i = 0; i <= n; i++) { const x = (i / n) * L, k = Math.min(L - 1, Math.floor(x)), t = x - k, a = p[Math.max(0, k - 1)], b = p[k], c = p[k + 1], d = p[Math.min(L, k + 2)], q = (e: number, f: number, g: number, h: number) => 0.5 * (2 * f + (g - e) * t + (2 * e - 5 * f + 4 * g - h) * t * t + (3 * f - e - 3 * g + h) * t * t * t); out.push(V(q(a.x, b.x, c.x, d.x), q(a.y, b.y, c.y, d.y), q(a.z, b.z, c.z, d.z))); } return out; }
// ---------------------------------------------------------------- strands into one mesh
class Sheaf {
  pos: number[] = []; col: number[] = []; uv: number[] = []; idx: number[] = [];
  /** A strand along `pts`: `w` half width, `flat` thickness ÷ width, `tip` how early it narrows (small = early), light = colour factor. */
  strand(raw: V[], w: number, o: { flat?: number; tip?: number; light?: number; root?: number; round?: boolean; blunt?: boolean; centre?: V } = {}) {
    if (raw.length < 3) return; const pts = raw.length < 13 ? smooth(raw, Math.round(raw.length * 1.35)) : raw, n = pts.length, S = o.round ? 6 : 6, last = V(0, 0, 0), base = this.pos.length / 3, flat = o.flat ?? 0.28, tip = o.tip ?? 2.2, light = o.light ?? 1, T = V(0, 0, 0), N = V(0, 0, 0), B = V(0, 0, 0), p = V(0, 0, 0), c = o.centre; let run = 0;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1); T.copy(pts[Math.min(n - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize(); if (i) run += pts[i].distanceTo(pts[i - 1]);
      N.copy(pts[i]); if (c) N.sub(c); N.normalize(); N.addScaledVector(T, -N.dot(T)); if (i) N.addScaledVector(last, 0.55); N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-4) N.set(0.1, 0.4, -1).addScaledVector(T, -(T.x * 0.1 + T.y * 0.4 - T.z)); N.normalize(); last.copy(N); B.crossVectors(T, N);
      const k = (o.round ? 0.75 + 0.25 * Math.min(1, t * 5) : 0.3 + 0.7 * Math.sin(Math.min(1, t * 3) * 1.571)) * (o.blunt ? 1 - 0.55 * t ** 6 : Math.max(0.03, (1 - t ** tip) ** 0.75)), hw = w * k, th = hw * flat + 0.004;
      const lum = light * ((o.root ?? 0.55) + (1 - (o.root ?? 0.55)) * ss(0, 0.45, t)) * (1 + 0.12 * ss(0.55, 1, t));
      for (let s = 0; s < S; s++) { const a = (s / S) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), up = y > 0 ? y : y * (o.round ? 1 : 0.35); p.copy(pts[i]).addScaledVector(B, x * hw).addScaledVector(N, up * th); this.pos.push(p.x, p.y, p.z); const q = lum * (0.62 + 0.38 * (y * 0.5 + 0.5)); this.col.push(q, q, q); this.uv.push((s / S) * 1.1 + base * 0.137, run * 1.2); }
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < S; s++) { const a = base + i * S + s, b = base + i * S + ((s + 1) % S); this.idx.push(a, b, a + S, b, b + S, a + S); }
  }
  mesh(m: THREE.Material, hr: number): THREE.Mesh | null {
    if (!this.pos.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos.map((x) => x * hr), 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setIndex(this.idx); g.computeVertexNormals(); const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.name = 'strands'; return o;
  }
}

// ---------------------------------------------------------------- the head under it
const FRONT: Array<[number, number]> = [[0, 0.63], [0.35, 0.65], [0.62, 0.56], [0.9, 0.4], [1.12, 0.2], [1.26, -0.12], [1.42, -0.16], [1.55, 0.1], [1.78, 0.02], [2.1, -0.3], [2.6, -0.5], [3.15, -0.56]];
/** How far a direction lies inside the hair (positive) or outside it: a real hairline with temples, sideburns, free ears and nape. */
export function hairline(d: V): number { const a = Math.atan2(Math.abs(d.x), d.z); let y = FRONT[FRONT.length - 1][1]; for (let i = 1; i < FRONT.length; i++) if (a <= FRONT[i][0]) { const [a0, y0] = FRONT[i - 1], [a1, y1] = FRONT[i]; y = y0 + (y1 - y0) * ss(a0, a1, a); break; } return d.y - y; }
const sphere = (surf?: HeadSurface): HeadSurface => surf ?? ((x, y, z) => V(x * 0.86, y * 1.02, z * 0.96));

interface Cut {
  /** strands; half width; lengths on top, at the sides, at the back (head radii) */ n: number; w: number; top: number; side: number; back: number;
  /** how far it stands off at the root, how stiff it is (0 falls at once, 1 stands) */ lift: number; stiff: number;
  /** which way it leaves the scalp: away from the crown, back, down from a parting, forward, up, straight out */ flow: 'crown' | 'back' | 'part' | 'forward' | 'up' | 'out' | 'across';
  /** the parting (x of the scalp) */ part?: number; /** waves: how wide, how many */ curl?: [number, number]; wild?: number; tip?: number; flat?: number; blunt?: boolean;
  /** strands over the forehead: how long */ fringe?: number; /** where hair is long at all (the rest is shaved close) */ keep?: (d: V) => number; /** nothing at all on the shaved part */ bare?: boolean; cap?: number; round?: boolean;
  /** gathered at these points */ knots?: V[]; /** only the upper part is gathered */ half?: boolean;
}
const SOFT: Cut = { n: 120, w: 0.1, top: 0.6, side: 0.45, back: 0.45, lift: 0.35, stiff: 0.45, flow: 'crown' };
const C = (o: Partial<Cut>): Cut => ({ ...SOFT, ...o });
const strip = (w: number) => (d: V) => w - Math.abs(d.x) - (d.y < 0 ? 0.05 : 0), upper = (y: number) => (d: V) => d.y - y - (d.z < 0 ? 0.05 : 0), HIGH = V(0, 0.98, -0.52), BACK = V(0, 0.35, -1.08), TOP = V(0, 1.1, -0.14);
const CUTS: Record<string, Cut> = {
  buzz: C({ n: 0, cap: 1.014 }), tonsure: C({ n: 90, top: 0.3, side: 0.3, back: 0.32, w: 0.075, lift: 0.2, keep: (d) => 0.62 - d.y, bare: true }),
  short: C({ n: 130, top: 0.52, side: 0.3, back: 0.3, w: 0.095, fringe: 0.3 }), messy: C({ n: 140, top: 0.62, side: 0.42, back: 0.42, lift: 0.6, wild: 0.55, fringe: 0.4, w: 0.09 }),
  spiky: C({ n: 110, top: 0.62, side: 0.32, back: 0.36, lift: 1.3, stiff: 0.95, flow: 'up', wild: 0.35, w: 0.105, tip: 1.3 }), pixie: C({ n: 140, top: 0.6, side: 0.36, back: 0.3, flow: 'across', part: 0.42, fringe: 0.5, lift: 0.3, w: 0.085 }),
  sidepart: C({ n: 140, top: 0.75, side: 0.36, back: 0.32, flow: 'across', part: 0.42, lift: 0.42, stiff: 0.6, w: 0.095 }), swept: C({ n: 130, top: 0.95, side: 0.4, back: 0.45, flow: 'back', lift: 0.75, stiff: 0.72, w: 0.105 }),
  slicked: C({ n: 130, top: 1.1, side: 0.7, back: 0.45, flow: 'back', lift: 0.06, stiff: 0.6, w: 0.085, flat: 0.3 }), undercut: C({ n: 95, top: 1.0, side: 0.4, back: 0.4, flow: 'back', lift: 0.7, stiff: 0.7, w: 0.105, keep: upper(0.5) }),
  sidecut: C({ n: 120, top: 1.3, side: 1.2, back: 1.2, flow: 'across', part: 0.55, lift: 0.35, stiff: 0.2, w: 0.105, curl: [0.05, 1.2], keep: (d) => Math.max(d.y - 0.62, 0.3 - d.x) }),
  mohawk: C({ n: 85, top: 0.95, side: 0.8, back: 0.75, flow: 'up', lift: 1.6, stiff: 1, w: 0.12, tip: 1.5, keep: strip(0.2), wild: 0.12 }), crest: C({ n: 90, top: 0.7, side: 0.6, back: 0.6, flow: 'up', lift: 1.6, stiff: 1, w: 0.1, blunt: true, keep: strip(0.15) }),
  bob: C({ n: 150, top: 1.55, side: 1.05, back: 0.95, flow: 'part', part: 0.1, lift: 0.28, stiff: 0.05, w: 0.1, tip: 5, blunt: true }), pageboy: C({ n: 150, top: 1.4, side: 0.9, back: 0.85, flow: 'crown', lift: 0.25, stiff: 0.05, fringe: 0.62, w: 0.1, blunt: true }),
  long: C({ n: 160, top: 2.5, side: 2.0, back: 1.8, flow: 'part', part: 0, lift: 0.26, stiff: 0.05, w: 0.105 }), flowing: C({ n: 170, top: 2.9, side: 2.4, back: 2.3, flow: 'back', lift: 0.5, stiff: 0.14, w: 0.11, curl: [0.07, 1.1] }),
  wavy: C({ n: 165, top: 2.3, side: 1.8, back: 1.7, flow: 'part', part: 0.28, lift: 0.4, stiff: 0.08, w: 0.105, curl: [0.11, 2.2] }), shaggy: C({ n: 160, top: 1.15, side: 0.95, back: 1.0, lift: 0.55, stiff: 0.18, wild: 0.45, fringe: 0.55, w: 0.095 }),
  mullet: C({ n: 140, top: 0.6, side: 0.4, back: 1.35, lift: 0.5, stiff: 0.25, fringe: 0.38, w: 0.1 }), wild: C({ n: 170, top: 1.5, side: 1.25, back: 1.45, flow: 'back', lift: 1.0, stiff: 0.4, wild: 0.65, w: 0.115, curl: [0.07, 1.6] }),
  mane: C({ n: 180, top: 1.9, side: 1.6, back: 2.0, flow: 'back', lift: 1.0, stiff: 0.3, wild: 0.35, w: 0.13, curl: [0.08, 1.2] }), curly: C({ n: 190, top: 0.95, side: 0.75, back: 0.8, lift: 0.95, stiff: 0.35, wild: 0.4, w: 0.075, round: true, flat: 0.8, curl: [0.13, 2.6], fringe: 0.45 }),
  afro: C({ n: 330, top: 0.62, side: 0.56, back: 0.58, flow: 'out', lift: 3, stiff: 1, wild: 0.3, w: 0.075, round: true, flat: 0.9, curl: [0.08, 3], cap: 1.32 }), dreads: C({ n: 85, top: 1.8, side: 1.35, back: 1.55, flow: 'back', lift: 0.5, stiff: 0.1, w: 0.062, round: true, flat: 1, blunt: true, curl: [0.03, 3] }),
  cornrows: C({ n: 0, cap: 1.012 }),
  ponytail: C({ n: 120, w: 0.09, lift: 0.05, knots: [BACK] }), highpony: C({ n: 120, w: 0.09, lift: 0.05, knots: [HIGH] }), bun: C({ n: 120, w: 0.09, lift: 0.05, knots: [V(0, 0.55, -1.02)] }), braid: C({ n: 120, w: 0.09, lift: 0.05, knots: [V(0, 0.0, -1.05)] }),
  topknot: C({ n: 80, w: 0.09, lift: 0.05, knots: [TOP], keep: upper(0.38) }), pigtails: C({ n: 130, w: 0.09, lift: 0.05, knots: [V(0.86, 0.28, -0.42), V(-0.86, 0.28, -0.42)] }), braids: C({ n: 130, w: 0.09, lift: 0.05, knots: [V(0.72, -0.22, -0.5), V(-0.72, -0.22, -0.5)] }),
  spacebuns: C({ n: 130, w: 0.09, lift: 0.05, knots: [V(0.58, 0.95, -0.1), V(-0.58, 0.95, -0.1)] }), halfup: C({ n: 170, top: 2.2, side: 1.8, back: 1.8, w: 0.1, lift: 0.2, stiff: 0.05, flow: 'part', knots: [V(0, 0.62, -0.98)], half: true }),
};

interface Grown { sheaf: Sheaf; surf: HeadSurface; r: () => number }
/** Keeps a point outside the head and off the shoulders. */
function outside(p: V, surf: HeadSurface, pad: number): void {
  const l = p.length(); if (l < 2.2 && l > 1e-4) { const s = surf(p.x / l, p.y / l, p.z / l).length() * 1.0 + pad; if (l < s && p.y > -0.95) p.multiplyScalar(s / l); }
  // neck and shoulders
  if (p.y < -0.75) { const nx = p.x / 0.62, nz = (p.z + 0.12) / 0.62, q = Math.hypot(nx, nz); if (q < 1 && p.y > -1.5 && q > 1e-3) { p.x /= q; p.z = (p.z + 0.12) / q - 0.12; } const sx = p.x / 2.25, sy = (p.y + 2.75) / 1.25, sz = (p.z + 0.1) / 1.02, m = Math.hypot(sx, sy, sz); if (m < 1 && m > 1e-3) { p.y = -2.75 + (sy / m) * 1.25; p.z = (sz / m) * 1.02 - 0.1; p.x = (sx / m) * 2.25; } }
}
/** Even points on a sphere. */
const spread = (n: number, i: number) => { const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996; return V(Math.cos(a) * r, y, Math.sin(a) * r); };
function grow(g: Grown, d: V, cut: Cut, o: { len: number; flow: V; lift: number; layer: number; fringe?: boolean }): V[] {
  const root = g.surf(d.x, d.y, d.z).clone(), n = root.clone().normalize(), K = Math.max(6, Math.min(13, Math.round(5 + o.len * 3.6))), seg = o.len / K, dir = o.flow.clone().addScaledVector(n, -o.flow.dot(n)).normalize().addScaledVector(n, o.lift);
  const w = (cut.wild ?? 0) + 0.12; dir.x += (g.r() - 0.5) * w; dir.y += (g.r() - 0.5) * w; dir.z += (g.r() - 0.5) * w; dir.normalize(); const p = root.clone().addScaledVector(n, -0.02), out = [p.clone()], pad = 0.035 + o.layer * 0.075, hold = cut.stiff, side = Math.sign(d.x) || 1;
  for (let i = 1; i <= K; i++) {
    const t = i / K; dir.addScaledVector(DOWN, (1 - hold) * (0.28 + 0.5 * t) * Math.min(1, 0.45 / Math.max(0.2, 1 - hold) + 0.4)); if (i < 3) dir.addScaledVector(o.flow, 0.25); dir.normalize(); p.addScaledVector(dir, seg);
    // the face stays free: what is no fringe goes round it
    if (!o.fringe && p.z > 0.2 && p.y < 0.62) { const free = 0.6 + 0.14 * ss(0.5, -0.3, p.y); if (Math.abs(p.x) < free) { p.x += (side * free - p.x) * 0.75; p.z -= 0.05; } }
    const before = p.clone(); outside(p, g.surf, pad);
    // it lies on the head, as thick as the cut wants it; only stiff hair stands off
    if (hold < 0.9) { const l = p.length(), y = p.y / l; if (y > -0.42) { const s = g.surf(p.x / l, y, p.z / l).length() + pad + (0.04 + 0.17 * Math.min(1.1, o.lift) * Math.sin(Math.min(1, t * 1.6 + 0.12) * 2.6)) * ss(-0.42, 0.1, y) + ss(0.1, -0.42, y) * 0.35; if (l > s) p.multiplyScalar(s / l); } } if (before.distanceToSquared(p) > 1e-6) { dir.copy(p).sub(out[out.length - 1]).normalize(); } out.push(p.clone());
  }
  const c = cut.curl; if (c) { const ph = g.r() * 6.28, T = V(0, 0, 0), B = V(0, 0, 0); for (let i = 1; i < out.length; i++) { const t = i / (out.length - 1), a = ph + t * c[1] * 6.28 * Math.max(0.6, o.len * 0.6), k = c[0] * ss(0, 0.35, t); T.copy(out[i]).sub(out[i - 1]).normalize(); const N = out[i].clone().normalize(); B.crossVectors(T, N).normalize(); out[i].addScaledVector(B, Math.sin(a) * k).addScaledVector(N, (Math.cos(a) + 1) * k * 0.6); } }
  return out;
}
/** Finer steps on a path. */
const fine = smooth;

/** A plait along a path: three strands that cross over each other. */
function plait(s: Sheaf, path: V[], r: number, light = 1, n = 44, turns = 1) {
  const c = new THREE.CatmullRomCurve3(path), len = c.getLength(), waves = (len / r) * 0.21 * turns; for (let k = 0; k < 3; k++) { const pts: V[] = []; for (let i = 0; i <= n; i++) { const t = i / n, p = c.getPoint(t), T = c.getTangent(t), N = p.clone(); N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-5) N.set(0, 0, -1); N.normalize(); const B = V(0, 0, 0).crossVectors(T, N), a = t * waves * 6.283 + (k * 6.283) / 3, q = r * (1 - 0.45 * t * t); pts.push(p.addScaledVector(B, Math.sin(a) * q * 0.85).addScaledVector(N, Math.sin(a * 2) * q * 0.38)); } s.strand(pts, r * 0.72, { round: true, flat: 0.85, blunt: true, light: light * (0.9 + k * 0.08), root: 0.8, tip: 8 }); }
}
function tie(head: THREE.Group, at: V, dir: V, r: number, hr: number, m: THREE.Material) { const t = new THREE.Mesh(new THREE.TorusGeometry(r * hr, r * 0.34 * hr, 8, 18), m); t.position.copy(at).multiplyScalar(hr); t.quaternion.setFromUnitVectors(V(0, 0, 1), dir.clone().normalize()); t.castShadow = true; head.add(t); }

/** The cap: hair lying close to the scalp, thin at the hairline, under it on the face. */
function cap(surf: HeadSurface, thick: number, keep: (d: V) => number, tone: (d: V) => number, hr: number, m: THREE.Material): THREE.Mesh {
  const g = new THREE.SphereGeometry(1, 48, 34), p = g.attributes.position, v = V(0, 0, 0), col = new Float32Array(p.count * 3), uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const k = keep(v), h = Math.min(k, 0.4), s = surf(v.x, v.y, v.z), out = k < -0.03 ? 0.9 : 0.985 + (thick - 0.985) * ss(-0.03, 0.09, h), q = tone(v); p.setXYZ(i, s.x * out * hr, s.y * out * hr, s.z * out * hr); col.set([q, q, q], i * 3); uv.setXY(i, uv.getX(i) * 14, uv.getY(i) * 2); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.name = 'cap'; return o;
}

/**
 * Builds the hair of a figure into its head group. `cover`: 'brim' under caps and helmets (only what comes out below), 'full'
 * under hoods (what frames the face).
 */
export function buildHair(head: THREE.Group, style: string, hr: number, _shape: HeadShape, mats: { hair: THREE.Material; dark: THREE.Material; shaved: THREE.Material; tie: THREE.Material }, cover: 'none' | 'brim' | 'full', surf0?: HeadSurface) {
  const cut = CUTS[style]; if (!cut) return; const surf = sphere(surf0), seed = [...style].reduce((n, c) => n * 31 + c.charCodeAt(0), 7), g: Grown = { sheaf: new Sheaf(), surf, r: rng(seed) }, S = g.sheaf, covered = cover !== 'none';
  const long = (d: V) => (cut.keep ? cut.keep(d) : 1);
  // the shaved part: a shadow of hair; the long part: a thicker cap in the dark of the roots
  if (!cut.bare || !cut.keep) head.add(cap(surf, cut.keep ? 1.012 : Math.min(cut.cap ?? 1.035, covered ? 1.02 : 9), hairline, () => 0.52, hr, cut.keep || style === 'buzz' ? mats.shaved : mats.hair));
  if (cut.keep) head.add(cap(surf, 1.03, (d) => Math.min(hairline(d), long(d)), () => 0.52, hr, mats.hair));
  const crown = V(0.06, 0.93, -0.36), flowAt = (d: V): V => {
    if (cut.flow === 'crown') { const q = d.clone().sub(crown); return q.lengthSq() < 0.05 ? V(d.x, 0, -1) : q.normalize(); } if (cut.flow === 'back') return V(d.x * 0.55, 0.12 - (1 - d.y) * 0.7, -1); if (cut.flow === 'up') return V(d.x * 0.25, 1, -0.12); if (cut.flow === 'out') return V(d.x, d.y + 0.05, d.z); if (cut.flow === 'forward') return V(0, 0, 1);
    const x = d.x - (cut.part ?? 0), s = x >= 0 ? 1 : -1; return cut.flow === 'across' ? V(s * (x >= 0 ? 0.6 : 1.3), -0.15 - (1 - d.y) * 0.8, d.z > 0.2 ? -0.25 : -0.5) : d.z < -0.25 ? V(d.x * 0.5, -1, -0.25) : V(s * 1.15, -0.25 - (1 - d.y), d.z > 0.35 ? -0.35 : -0.15);
  };
  const total = Math.round(cut.n * (cut.round ? 1.8 : 2.15)); let layer = 0;
  for (let i = 0; i < total; i++) {
    const d = spread(total, i); if (hairline(d) < 0.01 || long(d) < 0) continue; layer = (layer + 1) % 3;
    if (cover === 'brim' && d.y > 0.34) continue; if (cover === 'full' && (d.z < 0.1 || d.y > 0.72)) continue;
    const top = ss(0.4, 0.8, d.y), back = ss(0.15, -0.55, d.z) * (1 - top), fringe = !covered && !!cut.fringe && d.z > 0.42 && d.y > 0.55 && Math.abs(d.x) < 0.52, light = 0.82 + g.r() * 0.36;
    const knot = cut.knots && (!cut.half || d.y > 0.42) && !covered ? [...cut.knots].sort((a, b) => a.distanceToSquared(d) - b.distanceToSquared(d))[0] : null;
    if (knot) { // combed along the scalp to the knot
      const a = surf(d.x, d.y, d.z).clone(), n = a.clone().normalize(), e = knot.clone().normalize(), pts: V[] = []; for (let k = 0; k <= 9; k++) { const t = k / 9, q = n.clone().lerp(e, t); if (q.lengthSq() < 1e-4) q.copy(UP); q.normalize(); const s = surf(q.x, q.y, q.z).length() + 0.02 + 0.05 * Math.sin(t * 3.14) + (layer * 0.012), far = knot.length(); pts.push(q.multiplyScalar(t > 0.85 ? s + (far - s) * ((t - 0.85) / 0.15) * 0.7 : s)); } S.strand(pts, cut.w * 1.35, { light, blunt: true, flat: 0.22, root: 0.72 }); continue;
    }
    const len = (cut.top * top + cut.back * back + cut.side * (1 - top - back)) * (0.82 + g.r() * 0.36); if (cut.keep && cut.n && len <= 0) continue;
    const flow = fringe ? V((cut.part ? -Math.sign(cut.part) * 0.55 : d.x * 0.5) + (g.r() - 0.5) * 0.4, -0.35, 1) : flowAt(d);
    S.strand(grow(g, d, cut, { len: fringe ? cut.fringe! * (0.85 + g.r() * 0.35) : covered ? Math.min(len, cut.side > 0.9 ? len : 0.5) : len, flow, lift: covered ? 0.05 : fringe ? cut.lift * 0.8 : cut.lift * (0.75 + top * 0.5), layer: covered ? 0 : layer, fringe }), cut.w * (cut.round ? 0.92 : 1.5) * (0.75 + g.r() * 0.5) * (d.y < 0 ? 0.85 : 1), { light, tip: cut.tip, flat: cut.flat, blunt: cut.blunt, round: cut.round });
  }
  // under a hat something always shows: two locks before the ears, some at the nape
  if (covered && !['buzz', 'tonsure', 'mohawk', 'topknot', 'crest'].includes(style)) { const l = Math.max(0.45, Math.min(1.7, cut.side || 0.6)); for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const d = V(s * (0.86 - i * 0.02), 0.22 - i * 0.05, 0.42 - i * 0.12).normalize(); S.strand(grow(g, d, { ...cut, wild: 0.1, stiff: 0.05 }, { len: l * (0.8 + g.r() * 0.4), flow: V(s * 0.1, -1, 0.02), lift: 0.12, layer: i % 2 }), Math.max(0.07, cut.w * 0.85), { light: 0.85 + g.r() * 0.3, tip: cut.tip, round: cut.round, flat: cut.flat }); } if (cover === 'brim') for (let i = 0; i < 11; i++) { const a = (i / 10 - 0.5) * 2.1, d = V(Math.sin(a) * 0.95, -0.02, -Math.cos(a) * 0.95).normalize(); S.strand(grow(g, d, { ...cut, wild: 0.1, stiff: 0.05 }, { len: Math.max(0.4, Math.min(2, cut.back)) * (0.85 + g.r() * 0.3), flow: V(0, -1, 0), lift: 0.12, layer: i % 2 }), Math.max(0.08, cut.w * 0.95), { light: 0.85 + g.r() * 0.3, tip: cut.tip, round: cut.round, flat: cut.flat }); } }
  // ---- from the knots on
  if (cut.knots && cover !== 'full') for (const [ki, k0] of cut.knots.entries()) {
    const k = cover === 'brim' ? V(k0.x, Math.min(k0.y, -0.1), k0.z < -0.3 ? -1.02 : k0.z) : k0, out = k.clone().normalize(), s = Math.sign(k.x);
    const tail = (len: number, n: number, w: number, dir: V, curl = 0.05) => { for (let i = 0; i < n; i++) { const a = i * 2.4, q = Math.sqrt((i + 0.5) / n) * 0.11, side = V(0, 0, 0).crossVectors(out, UP).normalize(), up = V(0, 0, 0).crossVectors(side, out), p = k.clone().addScaledVector(side, Math.cos(a) * q).addScaledVector(up, Math.sin(a) * q), v = dir.clone().addScaledVector(side, Math.cos(a) * 0.32).addScaledVector(up, Math.sin(a) * 0.32).normalize(), pts = [p.clone()], K = 11, l = len * (0.8 + g.r() * 0.3); for (let j = 1; j <= K; j++) { v.addScaledVector(DOWN, 0.3).normalize(); p.addScaledVector(v, l / K); outside(p, surf, 0.06 + q * 0.6); pts.push(p.clone().addScaledVector(side, Math.sin(j * 0.75 + a) * curl * (j / K))); } S.strand(pts, w, { light: 0.84 + g.r() * 0.34, tip: 2.4, root: 0.7, centre: k.clone().multiplyScalar(0.6) }); } };
    const bun = (r: number) => { const c = k.clone().addScaledVector(out, r * 0.2), side = V(0, 0, 0).crossVectors(out, Math.abs(out.y) > 0.9 ? V(0, 0, 1) : UP).normalize(), up = V(0, 0, 0).crossVectors(side, out); for (let i = 0; i < 15; i++) { const h = (i / 14 - 0.42) * 1.5, rr = r * Math.sqrt(Math.max(0.06, 1 - (h * 0.82) ** 2)), pts: V[] = [], a0 = i * 1.9; for (let j = 0; j <= 12; j++) { const a = a0 + (j / 12) * 4.6; pts.push(c.clone().addScaledVector(side, Math.cos(a) * rr).addScaledVector(up, Math.sin(a) * rr).addScaledVector(out, r * h * 0.85 + Math.sin(a * 2 + i) * r * 0.1)); } S.strand(pts, r * 0.3, { light: 0.84 + g.r() * 0.32, root: 0.85, blunt: true, flat: 0.55, centre: c }); } const core = new THREE.SphereGeometry(r * 0.86 * hr, 16, 12); core.setAttribute('color', new THREE.BufferAttribute(new Float32Array(core.attributes.position.count * 3).fill(0.7), 3)); const o = new THREE.Mesh(core, mats.hair); o.position.copy(c).multiplyScalar(hr); o.castShadow = true; head.add(o); };
    if (style === 'ponytail') { tail(1.9, 26, 0.095, V(0, 0.15, -1)); tie(head, k.clone().addScaledVector(out, 0.03), out, 0.13, hr, mats.tie); }
    else if (style === 'highpony') { tail(2.4, 28, 0.1, V(0, 0.9, -0.8), 0.08); tie(head, k.clone().addScaledVector(out, 0.03), out, 0.14, hr, mats.tie); }
    else if (style === 'pigtails') { tail(1.7, 18, 0.09, V(s * 1, 0.25, -0.2), 0.07); tie(head, k.clone().addScaledVector(out, 0.03), out, 0.11, hr, mats.tie); }
    else if (style === 'bun' || style === 'halfup') { bun(style === 'bun' ? 0.36 : 0.24); tie(head, k.clone().addScaledVector(out, 0.02), out, style === 'bun' ? 0.2 : 0.13, hr, mats.tie); }
    else if (style === 'topknot') { bun(0.27); tie(head, k.clone(), out, 0.13, hr, mats.tie); } else if (style === 'spacebuns') { bun(0.3); tie(head, k.clone(), out, 0.15, hr, mats.tie); }
    else { const path = style === 'braid' ? [k.clone(), V(0, -0.35, -1.12), V(0.04, -0.95, -1.05), V(0.1, -1.6, -1.2), V(0.16, -2.3, -1.28)] : [k.clone(), V(s * 0.88, -0.6, -0.2), V(s * 0.95, -1.1, 0.25), V(s * 0.85, -1.65, 0.85), V(s * 0.78, -2.25, 1.02)]; plait(S, path, style === 'braid' ? 0.19 : 0.145, 1, 56); const end = path[4], dir = end.clone().sub(path[3]).normalize(); tie(head, end, dir, 0.085, hr, mats.tie); for (let i = 0; i < 8; i++) { const a = i * 0.8; S.strand([0, 0.4, 0.75, 1].map((t) => end.clone().addScaledVector(dir, t * 0.34).add(V(Math.cos(a) * 0.07 * (t + 0.4), 0, Math.sin(a) * 0.07 * (t + 0.4)))), 0.055, { root: 0.9, centre: end }); } }
    void ki;
  }
  if (style === 'cornrows' && cover !== 'full') for (let i = 0; i < 9; i++) { const x = (i / 8 - 0.5) * 1.5, pts: V[] = []; for (let j = 0; j <= 9; j++) { const t = j / 9, a = 0.75 + t * 2.35, c = Math.sqrt(Math.max(0.05, 1 - x * x)), d = V(x, Math.sin(a) * c, Math.cos(a) * c).normalize(); if (hairline(d) < 0 && t < 0.4) continue; if (cover === 'brim' && d.y > 0.3) continue; const q = surf(d.x, d.y, d.z).clone(); pts.push(q.addScaledVector(q.clone().normalize(), 0.03)); } if (pts.length > 2) { const e = pts[pts.length - 1]; pts.push(e.clone().add(V(0, -0.35, -0.05)), e.clone().add(V(0, -0.7, -0.02))); pts.forEach((q) => outside(q, surf, 0.03)); plait(S, pts, 0.062, 0.95, 40, 0.8); } }
  const m = S.mesh(mats.hair, hr); if (m) head.add(m);
}

// ---------------------------------------------------------------- beards
export interface BeardMats { hair: THREE.Material; skinMix: THREE.Material; gold: THREE.Material }
/** Where a beard grows: below a line from the ears over the cheeks round the mouth. */
export const beardline = (d: V): number => { const x = Math.abs(d.x), line = d.z < 0.1 ? -0.1 : -0.42 + 0.62 * ss(0.42, 0.95, x); let k = line - d.y; if (d.z < -0.12) k = Math.min(k, (d.z + 0.3) * 0.8); if (d.y < -0.93) k = Math.min(k, (d.y + 1.02) * 1.5); const lips = 1 - Math.hypot(d.x / 0.27, (d.y + 0.44) / 0.1); return d.z > 0 ? Math.min(k, -lips * 0.3 + 0.02) : k; };
export function buildBeard(head: THREE.Group, style: string, hr: number, _shape: HeadShape, _faceZ: number, m: BeardMats, surf0?: HeadSurface) {
  if (style === 'none' || style === 'stubble') return; const surf = sphere(surf0), g: Grown = { sheaf: new Sheaf(), surf, r: rng(style.length * 977 + 5) }, S = g.sheaf, r = g.r;
  const chinOnly = (d: V) => 0.27 - Math.abs(d.x), sides = (d: V) => Math.abs(d.x) - 0.34, area: Record<string, (d: V) => number> = { goatee: chinOnly, chin: (d) => Math.min(0.2 - Math.abs(d.x), -0.6 - d.y), mutton: sides };
  const where = (d: V) => (style === 'moustache' || style === 'handlebar' ? -1 : Math.min(beardline(d), area[style]?.(d) ?? 9)), len = ({ full: 0.42, long: 1.75, forked: 1.35, braided: 1.0, goatee: 0.5, chin: 0.5, mutton: 0.34 } as Record<string, number>)[style] ?? 0.4;
  if (len && style !== 'moustache' && style !== 'handlebar') {
    head.add(cap(surf, 1.03, where, () => 0.55, hr, m.hair)); const N = style === 'chin' ? 900 : style === 'goatee' ? 700 : 420;
    for (let i = 0; i < N; i++) { const d = spread(N, i); if (d.y > 0.2 || where(d) < 0.015) continue; const c = 1 - Math.min(1, Math.abs(d.x) / 0.75), l = len * (style === 'full' || style === 'mutton' ? 0.75 + c * 0.45 : 0.35 + 0.75 * c ** 1.3) * (0.8 + r() * 0.4), root = surf(d.x, d.y, d.z).clone(), n = root.clone().normalize(), v = V(-d.x * (style === 'full' ? 0.1 : 0.55), -1, 0.12).addScaledVector(n, 0.4).normalize(), p = root.clone(), pts = [p.clone()], K = l > 0.8 ? 9 : 6;
      if (style === 'forked' && l > 0.6) v.x += Math.sign(d.x || 1) * 0.42; for (let j = 1; j <= K; j++) { v.addScaledVector(DOWN, 0.22).normalize(); if (style === 'long') v.x -= p.x * 0.09; p.addScaledVector(v, l / K); if (p.y < -1.2 && p.z < 0.72) p.z += (0.72 - p.z) * 0.4; pts.push(p.clone().add(V(Math.sin(j * 1.1 + i) * 0.018, 0, 0))); } S.strand(pts, 0.075 * (0.8 + r() * 0.4), { light: 0.82 + r() * 0.36, tip: 2, root: 0.62, centre: V(0, -0.5, 0) }); }
    if (style === 'braided') { const a = surf(0, -0.82, 0.57).clone(), path = [a, V(0, -1.35, a.z + 0.1), V(0, -1.85, a.z + 0.16), V(0, -2.3, a.z + 0.14)]; plait(S, path, 0.16, 1, 40); tie(head, path[3], DOWN, 0.09, hr, m.gold); tie(head, path[1], DOWN, 0.19, hr, m.gold); }
    if (style === 'forked') for (const s of [-1, 1]) tie(head, V(s * 0.36, -1.62, 0.92), V(s * 0.3, -1, 0.1), 0.085, hr, m.gold);
  }
  // the moustache: strands from under the nose to both sides
  if (['moustache', 'handlebar', 'full', 'long', 'forked', 'braided', 'goatee'].includes(style)) { const big = style === 'handlebar' || style === 'long' || style === 'braided' ? 1 : 0; for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const x0 = 0.02 + i * 0.02, y0 = -0.345 - (i % 3) * 0.018, on = (x: number, y: number, o: number) => { const z = Math.sqrt(Math.max(0, 1 - x * x - y * y)), q = surf(x, y, z).clone(); return q.addScaledVector(q.clone().normalize(), o); }; const pts = [on(s * x0, y0, 0.01), on(s * (x0 + 0.07), y0 - 0.02, 0.05), on(s * (0.2 + i * 0.008), y0 - 0.055, 0.05), on(s * (0.29 + i * 0.006), -0.45 - i * 0.004, 0.035)]; if (big) { const e = pts[3]; if (style === 'handlebar') pts.push(e.clone().add(V(s * 0.12, -0.02, -0.01)), e.clone().add(V(s * 0.22, 0.07, -0.05)), e.clone().add(V(s * 0.24, 0.17, -0.07))); else pts.push(e.clone().add(V(s * 0.03, -0.2, 0.03)), e.clone().add(V(s * 0.0, -0.5, 0.06))); } S.strand(fine(pts, 9), 0.05, { light: 0.86 + r() * 0.3, root: 0.8, tip: big ? 2.6 : 2, centre: V(0, -0.35, 0) }); } }
  const o = S.mesh(m.hair, hr); if (o) head.add(o);
}
