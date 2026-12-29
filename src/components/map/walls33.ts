/**
 * APEX 3.3 – walls of stone, timber frame and logs, and everything set into them: doors with leaves, windows with panes
 * and sills, archways, curtains, a portcullis, stained glass. An opening takes the look of the wall it stands in.
 * Local frame of an opening: x along the wall, z through it. One hex is 1.73 long, walls are 10 ft high.
 */
import * as THREE from 'three';
import { hexKey, neighbors, parseKey, type HexKey } from '../../game/hex';
import { dirAngle, linksOf, type Look } from '../../campaign/smartTiles';
import { masonry, std } from './propMats';
import { CLOTHY, STONY, WOODY, kitMaterial, tinted } from './kitProps';

export const WALL_TALL = 1.7320508 * 2;
const L = Math.sqrt(3) / 2, H = WALL_TALL;
type Rnd = (i: number) => number;
export type WallKind = 'stone' | 'timber' | 'log';
const PLASTER = '#dccfb0', BEAM = '#4f3724', LOG = '#7a5a3a', LOG2 = '#69492d', STONE = '#a59b8a', DARK = '#8a8070', IRON = '#4b4a48', GOLD = '#c79a3c';

class W {
  g = new THREE.Group();
  k(geo: THREE.BufferGeometry, colour: string, cls: number, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, to: THREE.Object3D = this.g) { const o = new THREE.Mesh(tinted(geo, colour, cls), kitMaterial()); o.position.set(x, y, z); o.rotation.set(rx, ry, rz, 'YXZ'); to.add(o); return o; }
  b(c: string, w: number, h: number, d: number, x = 0, y = 0, z = 0, cls = WOODY, rz = 0, to: THREE.Object3D = this.g) { return this.k(new THREE.BoxGeometry(w, h, d), c, cls, x, y, z, 0, 0, rz, to); }
  m(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, ry = 0, to: THREE.Object3D = this.g) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; to.add(o); return o; }
}
/** What the wall round an opening is made of. */
export function wallKind(look: Look, k: HexKey): WallKind {
  const c = { stone: 0, timber: 0, log: 0 };
  for (const n of neighbors(parseKey(k))) { const id = look(hexKey(n))?.id ?? ''; if (/^(wall|citywall|tower|townhouse|crackedwall|ruinwall)$/.test(id)) c.stone++; else if (/^(timberwall|timberhouse|shop|cottage)$/.test(id)) c.timber++; else if (/^(logwall|palisade|barn)$/.test(id)) c.log++; }
  return c.timber > c.stone && c.timber >= c.log ? 'timber' : c.log > c.stone ? 'log' : 'stone';
}

// ---------------------------------------------------------------- plain runs
/** Half a hex of timber-framed wall along +x: stone foot, plaster, beams. */
function timberArm(w: W, to: THREE.Object3D, d: number, rnd: Rnd) {
  w.b(STONE, L + 0.01, 0.42, 0.42, L / 2, 0.21, 0, STONY, 0, to); w.b(PLASTER, L + 0.01, H - 0.42, 0.26, L / 2, (H + 0.42) / 2, 0, 0, 0, to);
  for (const y of [0.5, H * 0.52, H - 0.1]) w.b(BEAM, L + 0.02, 0.17, 0.36, L / 2, y, 0, WOODY, 0, to);
  w.b(BEAM, 0.15, H - 0.45, 0.35, L - 0.02, H / 2 + 0.2, 0, WOODY, 0, to);
  if (rnd(d * 11 + 3) > 0.45) { const s = rnd(d + 9) > 0.5 ? 1 : -1, lo = rnd(d + 14) > 0.5; const h = H * 0.42, y = lo ? H * 0.31 : H * 0.75; w.b(BEAM, 0.12, Math.hypot(h, L - 0.2), 0.33, L / 2, y, 0, WOODY, s * Math.atan2(L - 0.22, h), to); }
}
function logArm(w: W, to: THREE.Object3D, corner: boolean) {
  const n = 9, h = H / n; for (let i = 0; i < n; i++) { const g = new THREE.CylinderGeometry(h * 0.54, h * 0.54, L + (corner ? 0.3 : 0.02), 9); w.k(g, i % 2 ? LOG : LOG2, WOODY, (L - (corner ? 0.28 : 0)) / 2, h * (i + 0.5), 0, 0, 0, Math.PI / 2, to); }
}
export function woodRun(id: 'timberwall' | 'logwall', links: number[], rnd: Rnd): THREE.Object3D {
  const w = new W(), straight = links.length === 2 && (links[0] + 3) % 6 === links[1] % 6;
  const arms = links.length ? links : [0, 3];
  for (const d of arms) { const arm = new THREE.Group(); arm.rotation.y = -dirAngle(d); w.g.add(arm); if (id === 'timberwall') timberArm(w, arm, d, rnd); else logArm(w, arm, !straight); }
  if (id === 'timberwall') { const t = arms.length ? -dirAngle(arms[0]) : 0; w.k(new THREE.BoxGeometry(0.4, H + 0.06, 0.4), BEAM, WOODY, 0, H / 2 + 0.03, 0, t); }
  return w.g;
}
/** Iron bars from floor to ceiling. */
export function barsRun(look: Look, k: HexKey): THREE.Object3D {
  const { links } = linksOf(look, k), w = new W(), arms = links.length ? links : [0, 3];
  for (const d of arms) { const arm = new THREE.Group(); arm.rotation.y = -dirAngle(d); w.g.add(arm); for (let i = 0; i < 5; i++) w.k(new THREE.CylinderGeometry(0.028, 0.028, H - 0.2, 7), IRON, STONY, 0.09 + i * 0.173, H / 2, 0, 0, 0, 0, arm); for (const y of [0.08, H * 0.5, H - 0.1]) w.b(IRON, L + 0.02, 0.07, 0.09, L / 2, y, 0, STONY, 0, arm); }
  w.b(IRON, 0.12, H, 0.12, 0, H / 2, 0, STONY); return w.g;
}
/** A stone balustrade. */
export function railingRun(look: Look, k: HexKey): THREE.Object3D {
  const { links } = linksOf(look, k), w = new W(), arms = links.length ? links : [0, 3], prof = [[0.05, 0], [0.09, 0.05], [0.05, 0.14], [0.1, 0.32], [0.045, 0.55], [0.08, 0.62]].map(([x, y]) => new THREE.Vector2(x, y));
  for (const d of arms) { const arm = new THREE.Group(); arm.rotation.y = -dirAngle(d); w.g.add(arm); w.b(STONE, L + 0.01, 0.12, 0.34, L / 2, 0.06, 0, STONY, 0, arm); w.b(STONE, L + 0.01, 0.12, 0.32, L / 2, 0.84, 0, STONY, 0, arm); for (let i = 0; i < 3; i++) w.k(new THREE.LatheGeometry(prof, 9), '#b5ab9a', STONY, 0.2 + i * 0.27, 0.14, 0, 0, 0, 0, arm); }
  if (!(links.length === 2 && (links[0] + 3) % 6 === links[1] % 6)) { w.b(STONE, 0.42, 0.95, 0.42, 0, 0.47, 0, STONY); w.b('#b5ab9a', 0.5, 0.1, 0.5, 0, 0.98, 0, STONY); }
  return w.g;
}

// ---------------------------------------------------------------- openings
interface Hole { w: number; y0: number; y1: number; arch?: 'round' | 'pointed' }
const HOLE: Record<string, Hole> = { doorshut: { w: 1.05, y0: 0, y1: 1.75, arch: 'round' }, dooropen: { w: 1.05, y0: 0, y1: 1.75, arch: 'round' }, shutters: { w: 0.86, y0: 1.05, y1: 2.2 }, door: { w: 1.05, y0: 0, y1: 1.75, arch: 'round' }, irondoor: { w: 1.05, y0: 0, y1: 2.25 }, doubledoor: { w: 1.44, y0: 0, y1: 1.8, arch: 'round' }, archway: { w: 1.4, y0: 0, y1: 1.85, arch: 'round' }, curtainway: { w: 1.2, y0: 0, y1: 2.3 }, portcullis: { w: 1.4, y0: 0, y1: 1.85, arch: 'round' }, window: { w: 0.86, y0: 1.05, y1: 2.2 }, stainedglass: { w: 0.86, y0: 0.75, y1: 1.95, arch: 'pointed' }, crackedwall: { w: 0, y0: 0, y1: 0 } };
const top = (h: Hole) => h.y1 + (h.arch === 'round' ? h.w / 2 : h.arch === 'pointed' ? h.w * 0.95 : 0);
function trace(s: THREE.Path, h: Hole) { const a = h.w / 2; s.lineTo(a, h.y1); if (h.arch === 'round') s.absarc(0, h.y1, a, 0, Math.PI, false); else if (h.arch === 'pointed') { s.quadraticCurveTo(a * 0.95, h.y1 + a * 1.1, 0, top(h)); s.quadraticCurveTo(-a * 0.95, h.y1 + a * 1.1, -a, h.y1); } else s.lineTo(-a, h.y1); }
/** The wall itself with its hole. */
function panel(h: Hole, depth: number, x0 = L + 0.01, y0 = 0, y1 = H): THREE.BufferGeometry {
  const s = new THREE.Shape(), a = h.w / 2;
  if (h.y0 <= y0 && h.w) { s.moveTo(-x0, y0); s.lineTo(-x0, y1); s.lineTo(x0, y1); s.lineTo(x0, y0); s.lineTo(a, y0); trace(s, h); s.lineTo(-a, y0); s.closePath(); }
  else { s.moveTo(-x0, y0); s.lineTo(-x0, y1); s.lineTo(x0, y1); s.lineTo(x0, y0); s.closePath(); if (h.w) { const p = new THREE.Path(); p.moveTo(-a, h.y0); p.lineTo(a, h.y0); trace(p, h); p.lineTo(-a, h.y0); s.holes.push(p); } }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 9 }); g.translate(0, 0, -depth / 2);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2, uv.getY(i) / 1.7); return g;
}
const paneMats = new Map<string, THREE.MeshStandardMaterial>();
const pane = (c: string, glow = 0.12) => { const k = c + glow; let m = paneMats.get(k); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, transparent: true, opacity: 0.42 + glow, roughness: 0.12, metalness: 0.05, side: THREE.DoubleSide, emissive: new THREE.Color(c), emissiveIntensity: glow }); paneMats.set(k, m); } return m; };

export function opening(id: string, kind: WallKind, rnd: Rnd): THREE.Group {
  const w = new W(), h = HOLE[id] ?? HOLE.door, a = h.w / 2, T = top(h), depth = kind === 'stone' ? 0.78 : kind === 'timber' ? 0.26 : 0.36;
  const plank = ['#7d5636', '#6b4a30', '#59653f', '#5a4a5c'][Math.floor(rnd(3) * 4) % 4];
  if (kind === 'stone') {
    w.m(panel(h, depth), masonry()); const crown = new THREE.Group(); crown.name = 'crown'; w.g.add(crown); for (const x of [-0.65, -0.215, 0.215, 0.65]) w.b('#b3a993', 0.42, 0.15, 0.94, x, H + 0.07, 0, STONY, 0, crown);
    for (const s of [-1, 1]) { const len = h.w ? L - a : 0; if (h.y0 === 0 && len > 0) w.b(DARK, len, 0.26, depth + 0.14, s * (a + len / 2), 0.13, 0, STONY); } if (h.y0 > 0 || !h.w) w.b(DARK, L * 2, 0.26, depth + 0.14, 0, 0.13, 0, STONY);
    // dressed stones round the opening
    if (h.w) { for (const s of [-1, 1]) for (let y = h.y0 + 0.16, i = 0; y < h.y1 - 0.05; y += 0.32, i++) w.b('#b5ab98', i % 2 ? 0.14 : 0.2, 0.28, depth + 0.1, s * (a + (i % 2 ? 0.06 : 0.09)), y, 0, STONY);
      if (h.arch) { const n = 7; for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * Math.PI, r = a + 0.1, pt = h.arch === 'pointed'; w.b(i === 3 ? '#c4baa6' : '#b0a693', 0.2, (Math.PI * r) / n + 0.02, depth + 0.1, Math.cos(t) * r, h.y1 + Math.sin(t) * (pt ? T - h.y1 + 0.1 : r), 0, STONY, t); } } else w.b('#b5ab98', h.w + 0.4, 0.22, depth + 0.1, 0, h.y1 + 0.11, 0, STONY); }
  } else if (kind === 'timber') {
    const p = panel(h, depth, L + 0.01, 0.0, H); w.k(p, PLASTER, 0);
    for (const s of [-1, 1]) { const len = h.y0 === 0 ? L - a : L; w.b(STONE, len, 0.42, 0.42, s * (L - len / 2), 0.21, 0, STONY); w.b(BEAM, 0.17, h.y0 ? T - h.y0 + 0.3 : T + 0.1, 0.38, s * (a + 0.075), h.y0 ? (T + h.y0) / 2 : T / 2 + 0.05, 0); w.b(BEAM, 0.13, H - 0.45, 0.35, s * (L - 0.02), H / 2 + 0.2, 0); if (h.y0 === 0) w.b(BEAM, L - a, 0.16, 0.34, s * (a + (L - a) / 2), 0.5, 0); }
    if (h.arch) { const n = 6; for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * Math.PI, r = a + 0.06; w.b(BEAM, 0.14, (Math.PI * r) / n + 0.05, 0.38, Math.cos(t) * r, h.y1 + Math.sin(t) * (h.arch === 'pointed' ? T - h.y1 : r), 0, WOODY, t); } } else w.b(BEAM, h.w + 0.42, 0.18, 0.4, 0, T + 0.08, 0);
    if (h.y0) { w.b(BEAM, L * 2, 0.16, 0.36, 0, 0.5, 0); } w.b(BEAM, L * 2 + 0.02, 0.17, 0.36, 0, H - 0.1, 0);
  } else {
    const n = 9, lh = H / n; for (let i = 0; i < n; i++) { const y = lh * (i + 0.5), hit = h.w && y > h.y0 - 0.05 && y < T + 0.02; const c = i % 2 ? LOG : LOG2; if (!hit) w.k(new THREE.CylinderGeometry(lh * 0.54, lh * 0.54, L * 2 + 0.02, 9), c, WOODY, 0, y, 0, 0, 0, Math.PI / 2); else for (const s of [-1, 1]) w.k(new THREE.CylinderGeometry(lh * 0.54, lh * 0.54, L - a, 9), c, WOODY, s * (a + (L - a) / 2), y, 0, 0, 0, Math.PI / 2); }
    for (const s of [-1, 1]) w.b(BEAM, 0.14, T - h.y0 + 0.1, 0.46, s * (a + 0.03), (T + h.y0) / 2, 0); w.b(BEAM, h.w + 0.3, 0.16, 0.48, 0, T + 0.06, 0); if (h.y0) w.b(BEAM, h.w + 0.3, 0.14, 0.52, 0, h.y0 - 0.05, 0);
  }
  // ---- what fills it
  const leaf = (side: number, width: number, open: number, tall: number, iron = false) => {
    const f = new THREE.Group(); f.position.set(-side * a * (id === 'doubledoor' ? 1 : 0.98), 0, 0); f.rotation.y = side * open; w.g.add(f); const c = iron ? '#4e3a28' : plank, n = Math.round(width / 0.2);
    for (let i = 0; i < n; i++) w.b(c, width / n - 0.012, tall, 0.09, side * (i + 0.5) * (width / n), tall / 2 + 0.03, 0, WOODY, 0, f);
    for (const y of iron ? [0.3, 0.85, 1.4, 1.95] : [0.42, tall - 0.42]) { w.b(IRON, width * (iron ? 1 : 0.82), 0.085, 0.125, side * width * (iron ? 0.5 : 0.41), y, 0, STONY, 0, f); if (iron) for (let i = 0; i < 4; i++) for (const z of [-0.07, 0.07]) w.k(new THREE.IcosahedronGeometry(0.03, 0), '#8a8a88', STONY, side * width * (0.14 + i * 0.24), y, z, 0, 0, 0, f); }
    for (const z of [-0.09, 0.09]) { w.k(new THREE.TorusGeometry(0.075, 0.018, 5, 12), GOLD, STONY, side * (width - 0.16), 1.05, z, 0, 0, 0, f); }
  };
  const floor = () => w.b(kind === 'stone' ? '#8f8678' : BEAM, h.w, 0.06, depth + 0.3, 0, 0.03, 0, kind === 'stone' ? STONY : WOODY);
  if (id === 'door') { leaf(1, 1.0, 0.75, 2.05); floor(); }
  else if (id === 'irondoor') { leaf(1, 1.0, 0.35, 2.2, true); floor(); }
  else if (id === 'doubledoor') { leaf(1, 0.7, 1.05, 2.15); leaf(-1, 0.7, 0.8, 2.15); floor(); }
  else if (id === 'doorshut') { leaf(1, 1.0, 0, 2.05); floor(); for (const z of [-0.12, 0.12]) w.b('#4a3322', 1.1, 0.13, 0.07, 0, 1.25, z, WOODY); }
  else if (id === 'dooropen') { leaf(1, 1.0, 1.95, 2.05); floor(); }
  else if (id === 'shutters') { const sh = ['#5c7458', '#7a4a3a', '#4f6577', '#8a6a3c'][Math.floor(rnd(8) * 4) % 4], mid = (h.y0 + h.y1) / 2, hh = h.y1 - h.y0; for (const z of [-0.06, 0.06]) { for (let i = 0; i < 4; i++) w.b(sh, h.w / 4 - 0.012, hh, 0.05, -a + (i + 0.5) * (h.w / 4), mid, z, WOODY); for (const y of [0.25, 0.75]) w.b('#3f3a36', h.w, 0.06, 0.07, 0, h.y0 + hh * y, z, STONY); } }
  else if (id === 'archway') floor();
  else if (id === 'curtainway') { const c = ['#7a2a36', '#3a4f78', '#4a6340', '#6a4a7a'][Math.floor(rnd(4) * 4) % 4]; w.k(new THREE.CylinderGeometry(0.03, 0.03, h.w + 0.1, 7), GOLD, STONY, 0, T - 0.06, 0, 0, 0, Math.PI / 2); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const x = s * (a - 0.06 - i * 0.12); w.k(new THREE.CylinderGeometry(0.07, 0.085, T - 0.1, 7), c, CLOTHY, x, T / 2, (i % 2) * 0.05 - 0.02, 0, 0, s * i * 0.018); } }
  else if (id === 'portcullis') { for (let i = 0; i < 6; i++) { const x = -a + 0.12 + (i * (h.w - 0.24)) / 5, y = h.y1 + Math.sqrt(Math.max(0, a * a - x * x)); w.b(IRON, 0.07, y, 0.07, x, y / 2, 0, STONY); w.k(new THREE.ConeGeometry(0.05, 0.14, 5), '#8a8a88', STONY, x, 0.06, 0, 0, Math.PI); } for (let y = 0.4; y < T - 0.2; y += 0.42) { const half = y < h.y1 ? a : Math.sqrt(Math.max(0, a * a - (y - h.y1) ** 2)); w.b(IRON, half * 2, 0.06, 0.09, 0, y, 0, STONY); } }
  else if (id === 'window') {
    const f = kind === 'stone' ? '#6a4c30' : '#5a3f28', mid = (h.y0 + h.y1) / 2, hh = h.y1 - h.y0; w.m(new THREE.PlaneGeometry(h.w, hh), pane('#cfe0dc', 0.14), 0, mid, 0);
    for (const s of [-1, 1]) w.b(f, 0.07, hh, 0.12, s * (a - 0.03), mid, 0); for (const y of [h.y0 + 0.03, h.y1 - 0.03]) w.b(f, h.w, 0.07, 0.12, 0, y, 0); w.b(f, 0.05, hh, 0.09, 0, mid, 0); for (const t of [0.34, 0.67]) w.b(f, h.w, 0.035, 0.08, 0, h.y0 + hh * t, 0);
    for (const s of [-1, 1]) w.b(kind === 'stone' ? '#b5ab98' : BEAM, h.w + 0.3, 0.08, 0.2, 0, h.y0 - 0.04, s * (depth / 2 + 0.05), kind === 'stone' ? STONY : WOODY);
    const sh = ['#5c7458', '#7a4a3a', '#4f6577', '#8a6a3c'][Math.floor(rnd(8) * 4) % 4]; if (kind !== 'stone' || rnd(9) > 0.4) for (const s of [-1, 1]) for (let i = 0; i < 2; i++) w.b(sh, 0.18, hh, 0.05, s * (a + 0.12 + i * 0.185), mid, depth / 2 + 0.05 + (kind === 'timber' ? 0.06 : 0));
    if (rnd(10) > 0.45) { w.b('#6a4c30', h.w, 0.16, 0.2, 0, h.y0 - 0.12, depth / 2 + 0.17); for (let i = 0; i < 7; i++) { w.k(new THREE.IcosahedronGeometry(0.075, 0), '#5a7f3c', 0, -a + 0.1 + i * 0.12, h.y0 + 0.0, depth / 2 + 0.17); w.k(new THREE.IcosahedronGeometry(0.045, 0), ['#d8596a', '#ecd56a', '#efe8f0'][i % 3], 0, -a + 0.1 + i * 0.12, h.y0 + 0.08, depth / 2 + 0.21); } }
  } else if (id === 'stainedglass') {
    const cols = ['#b8303f', '#2f5fae', '#d8a52a', '#3f9a5a', '#7a4ab0', '#d87a2a'], rows = 7, hgt = T - h.y0, half = (y: number) => (y < h.y1 ? a : a * Math.pow(Math.max(0, 1 - (y - h.y1) / (T - h.y1)), 0.62));
    for (let r = 0; r < rows; r++) for (let c = 0; c < 3; c++) { const y0 = h.y0 + (r * hgt) / rows, y1 = y0 + hgt / rows, xa = -1 + c * (2 / 3), xb = xa + 2 / 3, q = [[xa * half(y0), y0], [xb * half(y0), y0], [xb * half(y1), y1], [xa * half(y1), y1]], g = new THREE.BufferGeometry(), v = [0, 1, 2, 0, 2, 3].flatMap((i) => [q[i][0], q[i][1], 0]); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12), 2)); g.computeVertexNormals(); w.m(g, pane(c === 1 && r > 1 && r < 5 ? cols[(r + 1) % 3 === 0 ? 2 : 1] : cols[Math.floor(rnd(r * 3 + c + 20) * 6) % 6], 0.42)); }
    for (let r = 1; r < rows; r++) { const y = h.y0 + (r * hgt) / rows; w.b(IRON, half(y) * 2, 0.025, 0.05, 0, y, 0, STONY); } for (const x of [-1, 1]) w.b(IRON, 0.025, h.y1 - h.y0, 0.05, (x * a) / 3, (h.y0 + h.y1) / 2, 0, STONY); w.k(new THREE.TorusGeometry(0.2, 0.025, 5, 20), IRON, STONY, 0, h.y0 + hgt * 0.62, 0);
  } else if (id === 'crackedwall') {
    for (const s of [-1, 1]) { let x = -0.1, y = 0.3; for (let i = 0; i < 9; i++) { const nx = x + (rnd(i + 3) - 0.45) * 0.4, ny = y + 0.18 + rnd(i + 13) * 0.2; w.b('#2a2520', 0.05 + 0.05 * Math.sin(i), Math.hypot(nx - x, ny - y) + 0.05, 0.02, (x + nx) / 2, (y + ny) / 2, s * (depth / 2 + 0.006), 0, -Math.atan2(nx - x, ny - y)); if (i % 3 === 1) w.b('#2a2520', 0.035, 0.34, 0.02, x + 0.14, y + 0.05, s * (depth / 2 + 0.006), 0, -1); x = nx; y = ny; } }
    for (let i = 0; i < 8; i++) { const r = 0.08 + rnd(i + 40) * 0.12; w.k(new THREE.DodecahedronGeometry(r, 0), i % 2 ? STONE : DARK, STONY, (rnd(i + 50) - 0.5) * 1.3, r * 0.6, (rnd(i + 60) > 0.5 ? 1 : -1) * (depth / 2 + 0.15 + rnd(i + 70) * 0.25), rnd(i) * 3); }
  }
  void std; return w.g;
}
/** The open leaf of barred cells. */
export function cellDoor(): THREE.Group {
  const w = new W(); w.b(IRON, L * 2, 0.08, 0.1, 0, H - 0.1, 0, STONY); for (const s of [-1, 1]) { w.b(IRON, 0.1, H, 0.1, s * 0.62, H / 2, 0, STONY); for (const x of [0.72, 0.82]) w.k(new THREE.CylinderGeometry(0.028, 0.028, H - 0.1, 7), IRON, STONY, s * x, H / 2, 0); } w.b(IRON, 1.24, 0.08, 0.09, 0, 2.3, 0, STONY); for (let i = 0; i < 6; i++) w.k(new THREE.CylinderGeometry(0.025, 0.025, H - 2.35, 7), IRON, STONY, -0.52 + i * 0.208, (H + 2.25) / 2, 0);
  const f = new THREE.Group(); f.position.set(-0.58, 0, 0); f.rotation.y = 0.95; w.g.add(f); for (let i = 0; i < 6; i++) w.k(new THREE.CylinderGeometry(0.026, 0.026, 2.15, 7), IRON, STONY, 0.08 + i * 0.2, 1.12, 0, 0, 0, 0, f); for (const y of [0.1, 1.1, 2.2]) w.b(IRON, 1.12, 0.07, 0.08, 0.58, y, 0, STONY, 0, f); w.b('#6a6a6c', 0.2, 0.26, 0.12, 1.02, 1.1, 0, STONY, 0, f); return w.g;
}
