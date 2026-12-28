/**
 * APEX 3.3 – carpets that lie the way someone would lay them: neighbouring rug hexes become one rug (with the furniture
 * that stands on it), turned along the room, with border, pattern and fringe; corners and odd shapes get a fitted carpet
 * with a trim. No more tiles of carpet criss-cross.
 */
import * as THREE from 'three';
import { hexKey, neighbors, parseKey, type HexKey } from '../../game/hex';
import { standsOn, dirAngle, isWallish, type Look } from '../../campaign/smartTiles';
import { clusters } from './houses3d';
import { CLOTHY, kitMaterial, tinted } from './kitProps';

export const RUGS = new Set(['rug', 'carpet', 'wovenrug', 'roundrug', 'furrug']);
type P2 = { x: number; z: number };
const PALETTES: Record<string, string[][]> = {
  rug: [['#6e2f3c', '#c9a252', '#3a4a66', '#e0cfa4'], ['#31496b', '#c7a868', '#7a3340', '#e4d8b8'], ['#4a5b3c', '#d0b070', '#7a4030', '#e6dab8']],
  carpet: [['#7c2a30', '#c9a04c', '#5e1e26', '#d8b86a']],
  wovenrug: [['#8f4a34', '#d9c08a', '#3f5a5c', '#c98a4a'], ['#4d6a6a', '#dccb9c', '#8a4a3a', '#b8903e'], ['#7a5a8a', '#dfd0a8', '#b86a4a', '#4a6a52']],
  roundrug: [['#46597c', '#dccb9f', '#8a3f3a', '#c2a35a'], ['#7a3f3a', '#e0cfa2', '#3f5f5a', '#c2a35a']],
};
const texs = new Map<string, THREE.Texture>();
function weave(id: string, w: number, h: number, pal: string[], round = false): THREE.Texture {
  const key = `${id}|${w.toFixed(1)}|${h.toFixed(1)}|${pal[0]}`, hit = texs.get(key); if (hit) return hit;
  const S = Math.min(110, 900 / Math.max(w, h)), cv = document.createElement('canvas'); cv.width = Math.round(w * S); cv.height = Math.round(h * S); const g = cv.getContext('2d')!, W = cv.width, H = cv.height, [a, b, c, d] = pal, u = S;
  g.fillStyle = a; g.fillRect(0, 0, W, H);
  const diamond = (x: number, y: number, r: number, col: string, ry = r) => { g.fillStyle = col; g.beginPath(); g.moveTo(x, y - ry); g.lineTo(x + r, y); g.lineTo(x, y + ry); g.lineTo(x - r, y); g.closePath(); g.fill(); };
  if (round) {
    const R = W / 2; [[1, a], [0.93, b], [0.88, a], [0.7, c], [0.66, b], [0.62, a], [0.3, d], [0.26, c]].forEach(([r, col]) => { g.fillStyle = col as string; g.beginPath(); g.arc(R, R, R * (r as number), 0, 7); g.fill(); });
    for (let i = 0; i < 16; i++) { const t = (i / 16) * 6.283; diamond(R + Math.cos(t) * R * 0.79, R + Math.sin(t) * R * 0.79, R * 0.055, d); if (i % 2) diamond(R + Math.cos(t) * R * 0.46, R + Math.sin(t) * R * 0.46, R * 0.09, b); }
  } else if (id === 'wovenrug') {
    const stripe = 0.22 * u; for (let y = 0, i = 0; y < W; y += stripe, i++) { const col = [a, c, a, d, a, b][i % 6]; g.fillStyle = col; g.fillRect(y, 0, stripe + 1, H); if (i % 6 === 2 || i % 6 === 4) for (let z = 0.12 * u; z < H; z += 0.24 * u) diamond(y + stripe / 2, z, stripe * 0.42, b); if (i % 6 === 1) for (let z = 0; z < H; z += 0.18 * u) { g.fillStyle = b; g.fillRect(y + stripe * 0.35, z, stripe * 0.3, 0.09 * u); } }
  } else {
    const band = (m: number, t: number, col: string) => { g.strokeStyle = col; g.lineWidth = t * u; g.strokeRect((m + t / 2) * u, (m + t / 2) * u, W - (2 * m + t) * u, H - (2 * m + t) * u); };
    band(0.05, 0.05, b); band(0.14, id === 'carpet' ? 0.05 : 0.15, id === 'carpet' ? b : c); if (id !== 'carpet') { band(0.33, 0.035, b); for (let x = 0.3 * u; x < W - 0.2 * u; x += 0.2 * u) for (const y of [0.215 * u, H - 0.215 * u]) diamond(x, y, 0.05 * u, d); for (let y = 0.3 * u; y < H - 0.2 * u; y += 0.2 * u) for (const x of [0.215 * u, W - 0.215 * u]) diamond(x, y, 0.05 * u, d); }
    const long = W >= H, n = Math.max(1, Math.round(Math.max(w, h) / Math.max(1.1, Math.min(w, h) * 0.95))), r = Math.min(W, H) * (id === 'carpet' ? 0.16 : 0.27);
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = long ? W * t : W / 2, y = long ? H / 2 : H * t; if (id === 'carpet') { diamond(x, y, r * 0.8, d); diamond(x, y, r * 0.5, a); continue; } diamond(x, y, r * 1.25, c, r); diamond(x, y, r * 1.02, b, r * 0.82); diamond(x, y, r * 0.9, a, r * 0.72); for (let k = 0; k < 8; k++) { const q = (k / 8) * 6.283; diamond(x + Math.cos(q) * r * 0.42, y + Math.sin(q) * r * 0.36, r * 0.12, d); } diamond(x, y, r * 0.2, b); }
    if (id !== 'carpet') for (const [x, y] of [[0.55, 0.55], [W / u - 0.55, 0.55], [0.55, H / u - 0.55], [W / u - 0.55, H / u - 0.55]]) { diamond(x * u, y * u, 0.13 * u, c); diamond(x * u, y * u, 0.07 * u, d); }
  }
  // wool: fine rows, a little worn in the middle
  for (let y = 0; y < H; y += 2) { g.fillStyle = `rgba(${y % 4 ? '255,245,225' : '30,18,10'},.055)`; g.fillRect(0, y, W, 1); } const gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) / 2); gr.addColorStop(0, 'rgba(255,240,215,.10)'); gr.addColorStop(1, 'rgba(40,20,10,.10)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; texs.set(key, t); if (texs.size > 60) { const old = texs.keys().next().value as string; texs.get(old)!.dispose(); texs.delete(old); } return t;
}
const mats = new WeakMap<THREE.Texture, THREE.MeshStandardMaterial>();
const wool = (t: THREE.Texture) => { let m = mats.get(t); if (!m) { m = new THREE.MeshStandardMaterial({ map: t, roughness: 1 }); mats.set(t, m); } return m; };

/** The rugs of a map: groups of rug hexes of one kind plus the furniture in their middle. */
export function rugGroups(keys: HexKey[], look: Look): Array<{ id: string; group: HexKey[] }> {
  const out: Array<{ id: string; group: HexKey[] }> = [], id = (k: HexKey) => look(k)?.id ?? '';
  const taken = new Set<HexKey>();
  for (const kind of RUGS) {
    const own = keys.filter((k) => id(k) === kind); if (!own.length) continue;
    // a table that stands among rugs stands on the rug
    const on = keys.filter((k) => !taken.has(k) && !RUGS.has(id(k)) && standsOn(id(k)) && !isWallish(id(k)) && neighbors(parseKey(k)).filter((n) => id(hexKey(n)) === kind).length >= (kind === 'carpet' ? 3 : 2));
    on.forEach((k) => taken.add(k)); for (const group of clusters([...own, ...on], () => true)) if (group.some((k) => id(k) === kind)) out.push({ id: kind, group });
  }
  return out;
}
export function buildRug(id: string, group: HexKey[], at: (k: HexKey) => P2 & { y: number }, look: Look, seed: number): THREE.Group {
  const g = new THREE.Group(), pts = group.map(at), y = Math.max(...pts.map((p) => p.y)) + 0.012, pal = PALETTES[id]?.[Math.abs(seed) % PALETTES[id].length] ?? PALETTES.rug[0];
  const mid = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, z: pts.reduce((s, p) => s + p.z, 0) / pts.length };
  if (id === 'furrug') { for (const p of pts) { const o = bearskin(); o.position.set(p.x, p.y + 0.01, p.z); o.rotation.y = ((Math.abs(seed) + Math.round(p.x * 7)) % 6) * (Math.PI / 3); g.add(o); } return g; }
  if (id === 'roundrug') {
    const r = group.length === 1 ? 0.8 : Math.max(...pts.map((p) => Math.hypot(p.x - mid.x, p.z - mid.z))) + 0.62, m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.024, 48), wool(weave(id, r * 2, r * 2, pal, true))); m.position.set(mid.x, y, mid.z); m.receiveShadow = true; g.add(m);
    for (let i = 0; i < Math.round(r * 40); i++) { const a = (i / Math.round(r * 40)) * 6.283, f = new THREE.Mesh(tinted(new THREE.BoxGeometry(0.1, 0.012, 0.02), pal[1], CLOTHY), kitMaterial()); f.position.set(mid.x + Math.cos(a) * (r + 0.03), y - 0.004, mid.z + Math.sin(a) * (r + 0.03)); f.rotation.y = -a; g.add(f); }
    return g;
  }
  // the turn that needs the least cloth; a single rug follows the wall next to it
  let best = { area: Infinity, a: 0, w: 1, h: 1, x: mid.x, z: mid.z };
  const wallSide = group.length === 1 ? neighbors(parseKey(group[0])).findIndex((n) => isWallish(look(hexKey(n))?.id ?? '')) : -1;
  const more = id === 'carpet' ? 0.74 : 0.66;
  for (let i = 0; i < 6; i++) {
    const a = i * (Math.PI / 6), c = Math.cos(a), s = Math.sin(a), u = pts.map((p) => p.x * c + p.z * s), v = pts.map((p) => -p.x * s + p.z * c), u0 = Math.min(...u) - more, u1 = Math.max(...u) + more, v0 = Math.min(...v) - more, v1 = Math.max(...v) + more, w = u1 - u0, h = v1 - v0;
    if (w * h < best.area - 0.05) { const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2; best = { area: w * h, a, w, h, x: cu * c - cv * s, z: cu * s + cv * c }; }
  }
  if (group.length === 1) { best.w = id === 'carpet' ? 1.7 : 1.62; best.h = id === 'carpet' ? 1.4 : 1.1; best.a = wallSide >= 0 ? dirAngle(wallSide) + Math.PI / 2 : 0; best.x = mid.x; best.z = mid.z; }
  if (group.length > 1 && (group.length * 2.6) / best.area < 0.62) return fitted(g, group, at, y, pal);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(best.w, 0.024, best.h), wool(weave(id, best.w, best.h, pal))); slab.position.set(best.x, y, best.z); slab.rotation.y = -best.a; slab.receiveShadow = true; g.add(slab);
  if (id !== 'carpet') { const long = best.w >= best.h, side = long ? best.h : best.w, n = Math.round(side / 0.075); const f = new THREE.Group(); f.position.set(best.x, y, best.z); f.rotation.y = -best.a; g.add(f); for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const t = -side / 2 + ((i + 0.5) * side) / n, o = new THREE.Mesh(tinted(new THREE.BoxGeometry(long ? 0.11 : 0.022, 0.012, long ? 0.022 : 0.11), pal[3], CLOTHY), kitMaterial()); o.position.set(long ? s * (best.w / 2 + 0.05) : t, -0.004, long ? t : s * (best.h / 2 + 0.05)); o.rotation.y = Math.sin(i * 7.3) * 0.2; f.add(o); } }
  return g;
}
/** Corners and odd shapes: a carpet cut to the hexes, with a gold trim along the edge. */
function fitted(g: THREE.Group, group: HexKey[], at: (k: HexKey) => P2 & { y: number }, y: number, pal: string[]): THREE.Group {
  const inside = new Set(group), R = 1.005;
  for (const k of group) { const p = at(k), s = new THREE.Mesh(tinted(new THREE.CylinderGeometry(R, R, 0.024, 6), pal[0], CLOTHY), kitMaterial()); s.position.set(p.x, y, p.z); g.add(s); neighbors(parseKey(k)).forEach((n, d) => { if (inside.has(hexKey(n))) return; const a = dirAngle(d); for (const [r, w, c, h] of [[0.83, 0.06, pal[1], 0.03], [0.7, 0.03, pal[1], 0.028]] as const) { const o = new THREE.Mesh(tinted(new THREE.BoxGeometry(w, h, r * 1.17), c, CLOTHY), kitMaterial()); o.position.set(p.x + Math.cos(a) * r, y, p.z + Math.sin(a) * r); o.rotation.y = -a; g.add(o); } }); }
  return g;
}
function bearskin(): THREE.Group {
  const g = new THREE.Group(), s = new THREE.Shape(), half: Array<[number, number]> = [[0.0, 0.62], [0.16, 0.56], [0.3, 0.42], [0.62, 0.6], [0.76, 0.5], [0.66, 0.32], [0.4, 0.18], [0.38, -0.16], [0.62, -0.36], [0.74, -0.58], [0.58, -0.66], [0.32, -0.46], [0.1, -0.52], [0.0, -0.6]];
  half.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); half.slice(1, -1).reverse().forEach(([x, y]) => s.lineTo(-x, y)); s.closePath();
  const hide = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.015, bevelSegments: 1 }); hide.rotateX(-Math.PI / 2); g.add(new THREE.Mesh(tinted(hide, '#5f4029', CLOTHY), kitMaterial()));
  const ball = (r: number, x: number, y: number, z: number, c: string, sx = 1, sy = 1, sz = 1) => { const b = new THREE.IcosahedronGeometry(r, 2); b.scale(sx, sy, sz); const o = new THREE.Mesh(tinted(b, c, 0), kitMaterial()); o.position.set(x, y, z); g.add(o); };
  ball(0.19, 0, 0.14, -0.72, '#5f4029', 1, 0.8, 1.1); ball(0.1, 0, 0.1, -0.92, '#7d5a3c', 0.9, 0.75, 1.2); ball(0.035, 0, 0.13, -1.03, '#1c1410'); for (const x of [-1, 1]) { ball(0.06, x * 0.13, 0.27, -0.66, '#5f4029', 1, 1, 0.6); ball(0.02, x * 0.075, 0.19, -0.89, '#100c08'); }
  return g;
}
