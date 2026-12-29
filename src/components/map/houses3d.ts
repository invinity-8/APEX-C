/**
 * APEX 3.2 – houses that grow together: neighbouring hexes of the same building become one house. The outline is
 * smoothed (rows of hexes give straight walls), one roof covers everything – its height follows the distance to the
 * walls, so ridges and hips come out by themselves – and the walls get timber, windows, shutters and a door where the
 * path arrives. Everything follows from the hexes; the rules keep using them.
 */
import { STOREY_LEVELS } from '../../campaign/storeys';
import { LEVEL } from './world3d';
import { masonry } from './propMats';
import * as THREE from 'three';
import { hexKey, neighbors, parseKey, type HexKey } from '../../game/hex';
import type { Look } from '../../campaign/smartTiles';
import { HEX_SIZE, center } from './geometry';
import { std } from './world3d';

type Roof = 'thatch' | 'tile' | 'slate' | 'shingle';
interface Style { eave: number; slope: number; roof: Roof; roofs: string[]; walls: string[]; base: number; timber: string | null; diagonals?: boolean; planks?: boolean; upper?: boolean; awning?: boolean; chimney: boolean }
const STYLE: Record<string, Style> = {
  cottage: { eave: 1.75, slope: 1.15, roof: 'thatch', roofs: ['#c2a05a', '#b8965a', '#ad9058'], walls: ['#efe6d0', '#eadcc0', '#e6dccb'], base: 0.5, timber: '#5b4029', chimney: true },
  barn: { eave: 2.3, slope: 0.95, roof: 'shingle', roofs: ['#6b5a4a', '#5e5044'], walls: ['#8f4a38', '#7d5a3c', '#8a6a48'], base: 0.35, timber: '#4a3524', planks: true, chimney: false },
  timberhouse: { eave: 3.3, slope: 1.05, roof: 'tile', roofs: ['#a4543a', '#94503c', '#8a5f46', '#6f5a52'], walls: ['#efe4cc', '#e3d2b0', '#d9c6a4', '#dfe0d2'], base: 0.75, timber: '#4b3322', diagonals: true, upper: true, chimney: true },
  townhouse: { eave: 3.7, slope: 0.95, roof: 'slate', roofs: ['#5b6670', '#4f5a66', '#6a6a72'], walls: ['#cfc4b0', '#bfb4a2', '#c9b796'], base: 1.1, timber: null, upper: true, chimney: true },
  shop: { eave: 3.0, slope: 1.0, roof: 'tile', roofs: ['#9a4a3a', '#a4603c'], walls: ['#e9d8b4', '#e2cfc0'], base: 0.6, timber: '#4b3322', upper: true, awning: true, chimney: true },
};
export const isHouse = (id: string) => id in STYLE;

// ---------------------------------------------------------------- surfaces
const texs = new Map<string, THREE.Texture>();
function tex(kind: Roof | 'plaster' | 'planks'): THREE.Texture {
  const hit = texs.get(kind); if (hit) return hit;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d')!;
  let s = kind.length * 331 + 5; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  if (kind === 'thatch') {
    g.fillStyle = '#cfcfcb'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) { const x = rnd() * 256, y = rnd() * 256, l = 14 + rnd() * 26, v = rnd() > 0.45 ? 255 : 110; g.strokeStyle = `rgba(${v},${v - 6},${v - 20},${0.1 + rnd() * 0.16})`; g.lineWidth = 0.7 + rnd(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 5, y + l); g.stroke(); }
    for (let r = 0; r < 4; r++) { const gr = g.createLinearGradient(0, r * 64 + 46, 0, r * 64 + 64); gr.addColorStop(0, 'rgba(70,50,20,0)'); gr.addColorStop(1, 'rgba(70,50,20,.35)'); g.fillStyle = gr; g.fillRect(0, r * 64 + 46, 256, 18); }
  } else if (kind === 'plaster') {
    g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) { const x = rnd() * 256, y = rnd() * 256, r = 10 + rnd() * 34, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rnd() > 0.5 ? 'rgba(255,255,255,.25)' : 'rgba(150,130,100,.13)'); gr.addColorStop(1, 'rgba(200,190,170,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    const gr = g.createLinearGradient(0, 180, 0, 256); gr.addColorStop(0, 'rgba(110,90,60,0)'); gr.addColorStop(1, 'rgba(110,90,60,.22)'); g.fillStyle = gr; g.fillRect(0, 180, 256, 76);
  } else if (kind === 'planks') {
    for (let x = 0; x < 256; x += 32) { const v = 205 + rnd() * 45; g.fillStyle = `rgb(${v},${v - 4},${v - 10})`; g.fillRect(x, 0, 32, 256); for (let i = 0; i < 9; i++) { g.strokeStyle = `rgba(70,45,25,${0.08 + rnd() * 0.12})`; g.beginPath(); const u = x + rnd() * 32; g.moveTo(u, 0); g.lineTo(u + (rnd() - 0.5) * 4, 256); g.stroke(); } g.fillStyle = 'rgba(30,18,8,.55)'; g.fillRect(x, 0, 2.5, 256); }
  } else {
    // rows of tiles, slates or shingles; each a little different, lower edge in shadow
    g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, 256, 256);
    const rows = 8, w = kind === 'tile' ? 21.33 : 32, h = 256 / rows;
    for (let r = 0; r <= rows; r++) for (let c = -1; c < 256 / w + 1; c++) {
      const x = c * w + (r % 2 ? w / 2 : 0), y = r * h, v = 186 + rnd() * 66, k = rnd() * 14;
      for (const ox of [0]) { g.fillStyle = `rgb(${v},${v - k},${v - k * 1.4})`; g.beginPath(); if (kind === 'tile') g.roundRect(x + ox + 0.8, y - 6, w - 1.6, h + 4, [0, 0, 10, 10]); else g.roundRect(x + ox + 0.8, y - 3 + (kind === 'shingle' ? rnd() * 4 : 0), w - 1.6, h + 1, 2); g.fill(); }
      const gr = g.createLinearGradient(0, y + h - 9, 0, y + h); gr.addColorStop(0, 'rgba(20,15,10,0)'); gr.addColorStop(1, 'rgba(20,15,10,.42)'); g.fillStyle = gr; g.fillRect(x, y + h - 9, w, 9);
    }
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 6; texs.set(kind, t); return t;
}
const mats = new Map<string, THREE.MeshStandardMaterial>();
const surf = (kind: Parameters<typeof tex>[0], color: string) => { const k = `${kind}${color}`; let m = mats.get(k); if (!m) { m = new THREE.MeshStandardMaterial({ map: tex(kind), color, roughness: 0.95, side: THREE.DoubleSide }); mats.set(k, m); } return m; };

// ---------------------------------------------------------------- outline
export interface P2 { x: number; z: number }
const worldOf = (k: HexKey): P2 => { const c = center(parseKey(k)); return { x: c.x / HEX_SIZE, z: c.y / HEX_SIZE }; };
const off = (i: number) => { const a = (Math.PI / 180) * (60 * i - 30); return { x: Math.cos(a), z: Math.sin(a) }; };
const pk = (p: P2) => `${Math.round(p.x * 100)},${Math.round(p.z * 100)}`;
/** Connected groups of hexes that pass `same`. */
export function clusters(keys: HexKey[], same: (a: HexKey, b: HexKey) => boolean): HexKey[][] {
  const left = new Set(keys), out: HexKey[][] = [];
  for (const k of keys) { if (!left.delete(k)) continue; const g = [k]; for (let i = 0; i < g.length; i++) for (const n of neighbors(parseKey(g[i])).map(hexKey)) if (left.has(n) && same(g[i], n)) { left.delete(n); g.push(n); } out.push(g); }
  return out;
}
/** The outline(s) of a group of hexes, smoothed and with straight runs joined; clockwise seen from above. `hex`: outside neighbour per side. */
export function outline(group: HexKey[]): Array<Array<P2 & { out: HexKey }>> {
  const inside = new Set(group), next = new Map<string, { to: string; p: P2; out: HexKey }>(), count = new Map<string, { n: number; p: P2; sum: P2 }>();
  for (const k of group) { const w = worldOf(k); for (let i = 0; i < 6; i++) { const o = off(i), p = { x: w.x + o.x, z: w.z + o.z }, c = count.get(pk(p)) ?? { n: 0, p, sum: { x: 0, z: 0 } }; c.n++; c.sum.x += w.x; c.sum.z += w.z; count.set(pk(p), c); } }
  const pull = group.length === 1 ? 0.08 : 0.25;
  const moved = (key: string): P2 => { const c = count.get(key)!; if (c.n >= 3) return c.p; const tx = c.n === 1 ? c.sum.x : c.p.x * 3 - c.sum.x, tz = c.n === 1 ? c.sum.z : c.p.z * 3 - c.sum.z; return { x: c.p.x + (tx - c.p.x) * pull, z: c.p.z + (tz - c.p.z) * pull }; };
  for (const k of group) { const w = worldOf(k), ns = neighbors(parseKey(k)).map(hexKey); for (let i = 0; i < 6; i++) { const n = ns[(6 - i) % 6]; if (inside.has(n)) continue; const a = off(i), b = off((i + 1) % 6); const ka = pk({ x: w.x + a.x, z: w.z + a.z }), kb = pk({ x: w.x + b.x, z: w.z + b.z }); next.set(ka, { to: kb, p: moved(ka), out: n }); } }
  const loops: Array<Array<P2 & { out: HexKey }>> = [];
  while (next.size) {
    const start = next.keys().next().value as string, raw: Array<P2 & { out: HexKey }> = [];
    for (let at = start; next.has(at);) { const e = next.get(at)!; next.delete(at); raw.push({ ...e.p, out: e.out }); at = e.to; }
    // join runs that go straight on
    const keep = raw.filter((p, i) => { const a = raw[(i + raw.length - 1) % raw.length], b = raw[(i + 1) % raw.length], u = Math.atan2(p.z - a.z, p.x - a.x), v = Math.atan2(b.z - p.z, b.x - p.x); return Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))) > 0.14; });
    loops.push(keep.length >= 3 ? keep : raw);
  }
  return loops;
}
/** Distance from a point to the outline. */
export function toWall(p: P2, loops: P2[][]): number {
  let best = Infinity;
  for (const l of loops) l.forEach((a, i) => { const b = l[(i + 1) % l.length], dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t)); });
  return best;
}

// ---------------------------------------------------------------- building
const box = (g: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rz = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.set(0, ry, rz); o.castShadow = o.receiveShadow = true; g.add(o); return o; };

/** One roof over a group of hexes: its height follows the distance to the outline, so ridges and hips come out by themselves. */
function raiseRoof(g: THREE.Group, group: HexKey[], loops: P2[][], sides: Side[], eave: number, slope: number, kind: Roof, roofM: THREE.Material, wood: THREE.Material, over = 0.26): { rise: (p: P2) => number } {
  // ---- the roof: every hex cut into small triangles, height by the distance to the walls
  const pos: number[] = [], uvs: number[] = [], rise = (p: P2) => eave + Math.min(toWall(p, loops), 2.3) * slope;
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)); if (n.y < 0) { [b, c] = [c, b]; n.negate(); } if (n.length() < 1e-6) return; n.normalize();
    // rows of tiles run along the nearest wall
    const m = { x: (a.x + b.x + c.x) / 3, z: (a.z + b.z + c.z) / 3 }, near = sides.reduce<{ d: number; x: number; z: number }>((best, s) => { const ux = (s.b.x - s.a.x) / s.len, uz = (s.b.z - s.a.z) / s.len, along = Math.max(0, Math.min(s.len, (m.x - s.a.x) * ux + (m.z - s.a.z) * uz)), d = Math.hypot(m.x - s.a.x - ux * along, m.z - s.a.z - uz * along); return d < best.d - 1e-4 ? { d, x: uz, z: -ux } : best; }, { d: Infinity, x: 0, z: 1 });
    const down = new THREE.Vector2(near.x, near.z); const steep = 1 / Math.max(0.35, n.y);
    for (const q of [a, b, c]) { pos.push(q.x, q.y, q.z); uvs.push((-q.x * down.y + q.z * down.x) * 0.42, -(q.x * down.x + q.z * down.y) * steep * 0.42); }
  };
  const smooth = new Map<string, P2>(); // corners of the hexes, moved like the outline
  { const cnt = new Map<string, { n: number; p: P2; s: P2 }>(); for (const k of group) { const w = worldOf(k); for (let i = 0; i < 6; i++) { const o = off(i), p = { x: w.x + o.x, z: w.z + o.z }, c = cnt.get(pk(p)) ?? { n: 0, p, s: { x: 0, z: 0 } }; c.n++; c.s.x += w.x; c.s.z += w.z; cnt.set(pk(p), c); } }
    const pull = group.length === 1 ? 0.08 : 0.25; for (const [key, c] of cnt) { if (c.n >= 3) { smooth.set(key, c.p); continue; } const tx = c.n === 1 ? c.s.x : c.p.x * 3 - c.s.x, tz = c.n === 1 ? c.s.z : c.p.z * 3 - c.s.z; smooth.set(key, { x: c.p.x + (tx - c.p.x) * pull, z: c.p.z + (tz - c.p.z) * pull }); } }
  const v3 = (p: P2) => new THREE.Vector3(p.x, rise(p), p.z), mid = (a: P2, b: P2, t = 0.5): P2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  for (const k of group) { const w = worldOf(k); for (let i = 0; i < 6; i++) {
    const a = off(i), b = off((i + 1) % 6), pa = smooth.get(pk({ x: w.x + a.x, z: w.z + a.z }))!, pb = smooth.get(pk({ x: w.x + b.x, z: w.z + b.z }))!, m = mid(pa, pb), ca = mid(w, pa), cb = mid(w, pb), cm = mid(w, m);
    for (const [x, y, z] of [[w, ca, cm], [w, cm, cb], [ca, pa, m], [ca, m, cm], [cm, m, cb], [cb, m, pb]]) tri(v3(x), v3(y), v3(z));
  } }
  // overhanging eaves with a board underneath
  for (const l of loops) {
    const n = l.length, out = l.map((p, i) => { const a = l[(i + n - 1) % n], b = l[(i + 1) % n], u = { x: p.x - a.x, z: p.z - a.z }, v = { x: b.x - p.x, z: b.z - p.z }, lu = Math.hypot(u.x, u.z), lv = Math.hypot(v.x, v.z); const n1 = { x: u.z / lu, z: -u.x / lu }, n2 = { x: v.z / lv, z: -v.x / lv }, d = Math.max(0.35, 1 + n1.x * n2.x + n1.z * n2.z); return { x: p.x + ((n1.x + n2.x) / d) * over, z: p.z + ((n1.z + n2.z) / d) * over }; });
    l.forEach((p, i) => { const j = (i + 1) % n, q = l[j], y1 = eave, y0 = eave - over * slope, A = new THREE.Vector3(p.x, y1, p.z), B = new THREE.Vector3(q.x, y1, q.z), C = new THREE.Vector3(out[j].x, y0, out[j].z), D = new THREE.Vector3(out[i].x, y0, out[i].z); tri(A, B, C); tri(A, C, D);
      const len = Math.hypot(C.x - D.x, C.z - D.z); box(g, kind === 'thatch' ? roofM : wood, len, kind === 'thatch' ? 0.2 : 0.1, 0.09, (C.x + D.x) / 2, y0 - (kind === 'thatch' ? 0.06 : 0.02), (C.z + D.z) / 2, -Math.atan2(C.z - D.z, C.x - D.x)); });
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); rg.computeVertexNormals();
  const roof = new THREE.Mesh(rg, roofM); roof.castShadow = roof.receiveShadow = true; g.add(roof);
  return { rise };
}
interface Side { a: P2; b: P2; len: number }
const insideOf = (loops: P2[][], p: P2) => { let hit = false; for (const l of loops) for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const a = l[i], b = l[j]; if ((a.z > p.z) !== (b.z > p.z) && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hit = !hit; } return hit; };
/** APEX 3.7 – the outside of the floors above the one that is shown, with windows, and a roof or a parapet on top. */
export function buildTall(group: HexKey[], from: number, top: number, open: boolean, seed: number, timber: boolean): THREE.Group {
  const g = open ? new THREE.Group() : buildRoof(group, top, seed), loops = outline(group), wall = timber ? std('#d9c8a4', { roughness: 0.95 }) : masonry(), beam = std(timber ? '#5b4029' : '#6f695f', { roughness: 1 }), glass = std('#2b3440', { roughness: 0.3 }), glow = std('#f2c873', { emissive: new THREE.Color('#e8a548'), emissiveIntensity: 0.7 });
  const shutter = std(['#5f7a56', '#7a3b34', '#3f5f78', '#7d6a3e'][Math.abs(seed) % 4], { roughness: 1 }), leaf = std('#4f7a34', { roughness: 1 }), flowers = ['#c9474a', '#e2b04a', '#d98ac0'].map((c) => std(c, { roughness: 1 }));
  const step = STOREY_LEVELS * LEVEL, rows: number[] = []; for (let y = top - (open ? 0 : step * 0.95); y > from - step * 0.5; y -= step) rows.push(y);
  let n = seed; const rnd = () => { n = (n * 48271 + 7) % 2147483647; return Math.abs(n / 2147483647); };
  for (const l of loops) l.forEach((a, i) => {
    const b = l[(i + 1) % l.length], len = Math.hypot(b.x - a.x, b.z - a.z), ry = -Math.atan2(b.z - a.z, b.x - a.x), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2; if (len < 0.05) return; const h = top - from;
    { const wg = new THREE.BoxGeometry(len, h, 0.3); if (!timber) { const uv = wg.attributes.uv; for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getX(q) * len / 2, uv.getY(q) * h / 1.7); } const wm = new THREE.Mesh(wg, wall); wm.position.set(mx, from + h / 2, mz); wm.rotation.y = ry; wm.castShadow = wm.receiveShadow = true; g.add(wm); } for (const y of rows) if (y > from + 0.1) box(g, beam, len + 0.1, 0.16, 0.4, mx, y, mz, ry); box(g, beam, 0.34, h, 0.42, a.x, from + h / 2, a.z, ry);
    if (timber) for (let w = 1, m = Math.max(1, Math.round(len / 1.05)); w < m; w++) { const t = w / m; box(g, beam, 0.13, h, 0.36, a.x + (b.x - a.x) * t, from + h / 2, a.z + (b.z - a.z) * t, ry); }
    const count = Math.max(len > 1.4 ? 1 : 0, Math.floor(len / 2.1)); for (let f = 0; f < Math.max(1, Math.round(h / step)); f++) for (let w = 0; w < count; w++) { if (rnd() < 0.2) continue; const t = (w + 0.5) / count, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = from + step * (f + 0.55); if (y > top - 0.4) continue; box(g, beam, 0.86, 1.06, 0.38, x, y, z, ry); box(g, rnd() < 0.4 ? glow : glass, 0.62, 0.82, 0.42, x, y, z, ry);
      // shutters, a cross of lead, flowers, now and then a lantern or washing
      const nx = Math.sin(ry), nz = Math.cos(ry), out = toWall({ x: x + nx * 0.4, z: z + nz * 0.4 }, loops) > 0.3 && !insideOf(loops, { x: x + nx * 0.4, z: z + nz * 0.4 }) ? 1 : -1, ax = Math.cos(ry), az = -Math.sin(ry), put = (m: THREE.Material, w2: number, h2: number, d2: number, along: number, up: number, off: number, rz = 0) => box(g, m, w2, h2, d2, x + ax * along + nx * out * off, y + up, z + az * along + nz * out * off, ry, rz);
      put(beam, 0.04, 0.82, 0.03, 0, 0, 0.22); put(beam, 0.62, 0.04, 0.03, 0, 0.05, 0.22); if (timber || rnd() < 0.35) for (const s of [-1, 1]) { put(shutter, 0.3, 0.94, 0.05, s * 0.6, 0, 0.21); for (const q of [-0.28, 0, 0.28]) put(beam, 0.24, 0.03, 0.03, s * 0.6, q, 0.245); }
      put(beam, 0.98, 0.07, 0.22, 0, -0.55, 0.24); if (timber && rnd() < 0.6) { put(beam, 0.86, 0.16, 0.2, 0, -0.44, 0.33); for (let q = 0; q < 6; q++) put(rnd() < 0.55 ? leaf : flowers[Math.floor(rnd() * 3)], 0.12, 0.13, 0.12, -0.36 + q * 0.145, -0.32 + rnd() * 0.06, 0.33 + (rnd() - 0.5) * 0.08, rnd() * 3); } }
    if (open) { box(g, beam, len, 0.5, 0.34, mx, top + 0.25, mz, ry); const m = Math.max(1, Math.round(len / 1.2)); for (let w = 0; w < m; w += 2) { const t = (w + 0.5) / m; box(g, wall, len / m, 0.45, 0.36, a.x + (b.x - a.x) * t, top + 0.7, a.z + (b.z - a.z) * t, ry); } }
  });
  if (open) for (const l of loops) { const s = new THREE.Shape(); l.forEach((p, i) => (i ? s.lineTo(p.x, -p.z) : s.moveTo(p.x, -p.z))); const f = new THREE.Mesh(new THREE.ShapeGeometry(s), std('#8b867c', { roughness: 1, side: THREE.DoubleSide })); f.rotation.x = -Math.PI / 2; f.position.y = top; f.receiveShadow = true; g.add(f); }
  return g;
}
/** APEX 3.3 – a roof on its own, over rooms built from walls (rooms.ts). `eave`: height of the walls' top. */
export function buildRoof(group: HexKey[], eave: number, seed: number): THREE.Group {
  const g = new THREE.Group(), loops = outline(group), sides: Side[] = loops.flatMap((l) => l.map((a, i) => { const b = l[(i + 1) % l.length]; return { a, b, len: Math.hypot(b.x - a.x, b.z - a.z) }; }));
  const [kind, colour] = ([['tile', '#a4543a'], ['thatch', '#b8965a'], ['slate', '#5b6670'], ['shingle', '#6b5a4a'], ['tile', '#8a5f46']] as Array<[Roof, string]>)[Math.abs(seed) % 5];
  const wood = std('#5b4029', { roughness: 1 }), { rise } = raiseRoof(g, group, loops, sides, eave + 0.1, 0.8, kind, surf(kind, colour), wood, 0.2);
  if (group.length > 9) { const w = worldOf(group.reduce((b, k) => (toWall(worldOf(k), loops) > toWall(worldOf(b), loops) ? k : b), group[0])), y = rise(w); box(g, std('#8f8678', { roughness: 1, flatShading: true }), 0.55, 1.5, 0.55, w.x + 0.5, y + 0.25, w.z + 0.3); }
  return g;
}

export function buildHouse(id: string, group: HexKey[], floor: number, look: Look, stone: THREE.Material): THREE.Group {
  const st = STYLE[id], g = new THREE.Group();
  const seed = group.reduce((n, k) => { const h = parseKey(k); return n + h.q * 37 + h.r * 91; }, 7), rnd = (i: number) => { const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); };
  const pick = <T,>(l: T[], i: number) => l[Math.floor(rnd(i) * l.length)];
  const wallC = pick(st.walls, 1), roofC = pick(st.roofs, 2), wallM = surf(st.planks ? 'planks' : 'plaster', wallC), roofM = surf(st.roof, roofC), wood = std(st.timber ?? '#6a5240', { roughness: 0.95 }), trim = std('#cbbfa8', { roughness: 1 });
  const eave = floor + st.eave * (0.94 + rnd(3) * 0.14), loops = outline(group);
  const glass = std(0x33424c, { roughness: 0.25, metalness: 0.2 }), lit = std(0xffd58a, { emissive: 0xffb84a, emissiveIntensity: 0.9 }), shutter = std(pick(['#5c7458', '#7a4a3a', '#4f6577', '#7a6a3c'], 4), { roughness: 0.9 });

  // the side the path comes to gets the door
  const sides = loops.flatMap((l, li) => l.map((a, i) => { const b = l[(i + 1) % l.length]; return { a, b, li, len: Math.hypot(b.x - a.x, b.z - a.z), out: a.out }; }));
  const welcome = (s: (typeof sides)[number]) => { let v = Math.min(2, s.len) * 0.3; const n = look(s.out); if (!n || n.cost === null) return -1; if (/dirt|cobbles|door|stone/.test(n.id)) v += 3; return v + (s.a.x + s.a.z) * 0.001; };
  const doorSide = sides.filter((s) => s.len > 0.95).sort((x, y) => welcome(y) - welcome(x))[0];

  for (const s of sides) {
    const dx = (s.b.x - s.a.x) / s.len, dz = (s.b.z - s.a.z) / s.len, turn = -Math.atan2(dz, dx);
    const f = new THREE.Group(); f.position.set(s.a.x, 0, s.a.z); f.rotation.y = turn; g.add(f); // local x along the wall, +z = inside?
    const h0 = floor - 0.3, wh = eave - h0 - 0.02;
    // wall with texture coordinates that keep their size
    const wg = new THREE.PlaneGeometry(s.len, wh); const uv = wg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s.len * 0.5, uv.getY(i) * (st.planks ? 1 : wh / 3.2));
    const w = new THREE.Mesh(wg, wallM); w.position.set(s.len / 2, h0 + wh / 2, 0); w.rotation.y = Math.PI; w.castShadow = w.receiveShadow = true; f.add(w);
    const face = 0; // outside is −z in this frame (outline runs clockwise)
    // stone foot
    const foot = box(f, stone, s.len + 0.12, st.base + 0.3, 0.14, s.len / 2, floor + st.base / 2 - 0.15, face - 0.03); const fuv = foot.geometry.attributes.uv; for (let i = 0; i < fuv.count; i++) fuv.setXY(i, (foot.geometry.attributes.position.getX(i) + s.a.x) / 2, foot.geometry.attributes.position.getY(i) / 1.7);
    const isDoor = s === doorSide, bays = Math.max(1, Math.round(s.len / 1.05)), bay = s.len / bays, doorBay = isDoor ? Math.floor(bays / 2) : -1;
    if (st.timber) {
      for (let i = 0; i <= bays; i++) box(f, wood, 0.13, eave - floor - st.base - 0.22, 0.1, Math.min(s.len - 0.03, Math.max(0.03, i * bay)), (eave + floor + st.base - 0.22) / 2, face - 0.05);
      box(f, wood, s.len, 0.12, 0.11, s.len / 2, floor + st.base + 0.05, face - 0.055); box(f, wood, s.len, 0.13, 0.11, s.len / 2, eave - 0.3, face - 0.055);
      if (st.upper) box(f, wood, s.len + 0.1, 0.16, 0.16, s.len / 2, floor + (eave - floor) * 0.55, face - 0.07);
      if (st.diagonals) for (let i = 0; i < bays; i++) { if (i === doorBay || rnd(60 + i + s.len * 7) > 0.42) continue; const lo = floor + (eave - floor) * 0.56, h = eave - lo - 0.1, l = Math.hypot(bay, h); box(f, wood, l, 0.1, 0.08, (i + 0.5) * bay, lo + h / 2, face - 0.045, 0, (rnd(i + 80) > 0.5 ? 1 : -1) * Math.atan2(h, bay)); }
    } else { for (const x of [0.05, s.len - 0.05]) for (let y = 0, i = 0; y < eave - floor - 0.2; y += 0.34, i++) box(f, trim, i % 2 ? 0.34 : 0.22, 0.3, 0.12, x + (x < 1 ? 1 : -1) * (i % 2 ? 0.1 : 0.05), floor + y + 0.16, face - 0.04); box(f, trim, s.len, 0.1, 0.14, s.len / 2, floor + (eave - floor) * 0.52, face - 0.05); }
    // windows, floor by floor
    const storeys = st.upper ? [0.3, 0.76] : [st.base > 0.45 ? 0.6 : 0.55];
    storeys.forEach((sy, fl) => { for (let i = 0; i < bays; i++) {
      if ((i === doorBay && fl === 0) || bay < 0.7 || rnd(20 + i * 3 + fl * 11 + s.a.x * 3) < (st.planks ? 0.72 : 0.22)) continue;
      const x = (i + 0.5) * bay, y = floor + (eave - floor) * sy + 0.06, ww = 0.42, hh = 0.52, on = rnd(40 + i + fl * 5 + s.a.z) > 0.72;
      box(f, wood, ww + 0.13, hh + 0.13, 0.07, x, y, face - 0.06); box(f, on ? lit : glass, ww, hh, 0.05, x, y, face - 0.085);
      box(f, trim, 0.03, hh, 0.04, x, y, face - 0.105); box(f, trim, ww, 0.03, 0.04, x, y, face - 0.105); box(f, wood, ww + 0.22, 0.06, 0.16, x, y - hh / 2 - 0.06, face - 0.1);
      if (!st.planks && bay > 0.95) for (const sd of [-1, 1]) box(f, shutter, 0.17, hh + 0.04, 0.05, x + sd * (ww / 2 + 0.15), y, face - 0.09);
      if (rnd(90 + i + fl) > 0.6 && fl === 0) { box(f, wood, ww + 0.1, 0.1, 0.14, x, y - hh / 2 - 0.13, face - 0.17); for (let q = 0; q < 5; q++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.06, 0), std(['#d8637a', '#f0c85a', '#b07ad0', '#5f8a40', '#e8e0d0'][Math.floor(rnd(q + i * 7) * 5)], { roughness: 1 })); b.position.set(x - ww / 2 + (q + 0.5) * (ww / 5), y - hh / 2 - 0.05, face - 0.18); f.add(b); } }
    } });
    if (isDoor) {
      const x = (doorBay + 0.5) * bay, big = st.planks, dw = big ? Math.min(1.1, bay * 0.9) : 0.56, dh = big ? 1.7 : 1.32;
      box(f, wood, dw + 0.18, dh + 0.12, 0.12, x, floor + dh / 2 + 0.04, face - 0.07); box(f, std(pick(['#6a4526', '#4f5f4a', '#5a3540', '#3f5566'], 6), { roughness: 0.9 }), dw, dh, 0.08, x, floor + dh / 2 + 0.03, face - 0.12);
      if (big) { for (const r of [-1, 1]) box(f, trim, Math.hypot(dw, dh) * 0.94, 0.07, 0.03, x, floor + dh / 2, face - 0.17, 0, r * Math.atan2(dh, dw)); } else { box(f, std('#c9a24a', { metalness: 0.7, roughness: 0.4 }), 0.05, 0.05, 0.05, x + dw * 0.34, floor + dh * 0.48, face - 0.18); box(f, lit, 0.1, 0.16, 0.1, x + dw / 2 + 0.2, floor + dh + 0.02, face - 0.2); }
      box(f, stone, dw + 0.36, 0.12, 0.34, x, floor + 0.04, face - 0.24);
      if (st.awning) { const a = box(f, std(pick(['#b5483a', '#3f6a8a', '#5f7f3a'], 7), { roughness: 1 }), Math.min(s.len, 1.9), 0.05, 0.6, x, floor + dh + 0.42, face - 0.34); a.rotation.x = -0.42; box(f, wood, 0.05, 0.05, 0.5, x + dw, floor + dh + 0.75, face - 0.3); box(f, std('#d9b35c', { metalness: 0.5, roughness: 0.5 }), 0.05, 0.3, 0.36, x + dw, floor + dh + 0.52, face - 0.42); }
    }
  }

  const { rise } = raiseRoof(g, group, loops, sides, eave, st.slope, st.roof, roofM, wood);
  // chimney on the inner side of the ridge
  if (st.chimney) { const k = pick(group, 9), w = worldOf(k), p = { x: w.x + (rnd(11) - 0.5) * 0.7, z: w.z + (rnd(12) - 0.5) * 0.7 }, y = rise(p); box(g, stone, 0.4, 1.3, 0.4, p.x, y + 0.2, p.z, rnd(13)); box(g, trim, 0.5, 0.1, 0.5, p.x, y + 0.88, p.z, rnd(13)); for (const s of [-0.09, 0.09]) box(g, std('#a8654a', { roughness: 1 }), 0.12, 0.18, 0.12, p.x + s, y + 1.0, p.z, rnd(13)); }
  return g;
}
