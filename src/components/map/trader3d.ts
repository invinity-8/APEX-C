/**
 * APEX 4.1 – the travelling merchant: a hooded figure in a deep blue robe with two pack llamas on a rope. When the GM opens the shop
 * they come walking into the group hideout, put up their tents, and the merchant sits down on a carpet; when the shop closes they
 * pack up and leave the way they came. Everything is built here from simple bodies (own models).
 */
import * as THREE from 'three';

type V = [number, number, number];
const mats = new Map<string, THREE.MeshStandardMaterial>();
const mat = (c: string, rough = 0.85) => { const k = `${c}${rough}`; let m = mats.get(k); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, flatShading: true }); mats.set(k, m); } return m; };
const box = (c: string, s: V, at: V, to: THREE.Object3D, rot?: V) => { const m = new THREE.Mesh(new THREE.BoxGeometry(...s), mat(c)); m.position.set(...at); if (rot) m.rotation.set(...rot); m.castShadow = true; to.add(m); return m; };
const cone = (c: string, r: number, h: number, seg: number, at: V, to: THREE.Object3D) => { const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat(c)); m.position.set(...at); m.castShadow = true; to.add(m); return m; };
const pole = (c: string, r: number, h: number, at: V, to: THREE.Object3D, rot?: V) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 7), mat(c)); m.position.set(...at); if (rot) m.rotation.set(...rot); m.castShadow = true; to.add(m); return m; };
const joint = (at: V, to: THREE.Object3D) => { const g = new THREE.Group(); g.position.set(...at); to.add(g); return g; };

interface Walker { root: THREE.Group; legs: THREE.Group[]; head: THREE.Group; body: THREE.Group; arms?: THREE.Group[] }
const BLUE = '#26468c', DEEP = '#1a2f63', RED = '#a8323a', GOLD = '#d9a83f', SKIN = '#b98260';

function merchant(): Walker {
  const root = new THREE.Group(), body = joint([0, 0.62, 0], root), legs = [-0.12, 0.12].map((x) => { const l = joint([x, 0.62, 0], root); box('#3a2a20', [0.17, 0.5, 0.2], [0, -0.28, 0], l); box('#2a1d16', [0.19, 0.12, 0.32], [0, -0.56, 0.05], l); return l; });
  box(BLUE, [0.54, 0.78, 0.36], [0, 0.32, 0], body); box(BLUE, [0.6, 0.42, 0.42], [0, -0.16, 0], body); box(RED, [0.62, 0.07, 0.44], [0, -0.35, 0], body); box(GOLD, [0.14, 0.95, 0.02], [0, 0.18, 0.21], body); box(RED, [0.56, 0.1, 0.38], [0, 0.03, 0], body); box(GOLD, [0.12, 0.12, 0.03], [0, 0.03, 0.2], body);
  for (const [x, y] of [[-0.16, 0.5], [0.16, 0.5], [-0.16, 0.25], [0.16, 0.25]]) box(GOLD, [0.05, 0.05, 0.02], [x, y, 0.19], body);
  const head = joint([0, 0.74, 0], body); box(SKIN, [0.34, 0.38, 0.32], [0, 0.18, 0.01], head); box(SKIN, [0.09, 0.17, 0.12], [0, 0.11, 0.21], head); box('#5b3a26', [0.34, 0.12, 0.05], [0, 0.02, 0.17], head); for (const x of [-0.09, 0.09]) { box('#f2eee2', [0.08, 0.05, 0.01], [x, 0.23, 0.175], head); box('#2f6b52', [0.04, 0.05, 0.012], [x * 0.85, 0.23, 0.178], head); } box('#4a2c1c', [0.26, 0.035, 0.02], [0, 0.29, 0.175], head);
  // the hood and its gold rim
  box(BLUE, [0.46, 0.18, 0.44], [0, 0.42, -0.03], head); box(BLUE, [0.46, 0.46, 0.14], [0, 0.2, -0.2], head); for (const x of [-0.21, 0.21]) box(BLUE, [0.05, 0.4, 0.34], [x, 0.18, -0.03], head); box(GOLD, [0.47, 0.05, 0.03], [0, 0.35, 0.19], head); cone(DEEP, 0.19, 0.24, 4, [0, 0.58, -0.1], head).rotation.y = Math.PI / 4;
  const arms = [-1, 1].map((s) => { const a = joint([s * 0.34, 0.62, 0], body); box(BLUE, [0.19, 0.5, 0.23], [0, -0.22, 0], a); box(RED, [0.21, 0.07, 0.25], [0, -0.46, 0], a); box(SKIN, [0.13, 0.13, 0.15], [0, -0.55, 0], a); return a; });
  box('#7a4c28', [0.4, 0.44, 0.24], [0, 0.34, -0.31], body); box('#94602f', [0.42, 0.1, 0.27], [0, 0.55, -0.31], body); pole('#c8b48a', 0.09, 0.5, [0, 0.67, -0.31], body, [0, 0, Math.PI / 2]);
  return { root, legs, head, body, arms };
}
function llama(coat: string, dark: string, rug: [string, string, string]): Walker {
  const root = new THREE.Group(), body = joint([0, 0.98, 0], root), legs = ([[-0.17, 0.33], [0.17, 0.33], [-0.17, -0.33], [0.17, -0.33]] as const).map(([x, z]) => { const l = joint([x, 0.78, z], root); box(coat, [0.17, 0.4, 0.18], [0, -0.16, 0], l); box(dark, [0.12, 0.38, 0.13], [0, -0.53, 0], l); box('#3a2f28', [0.14, 0.08, 0.17], [0, -0.74, 0.01], l); return l; });
  box(coat, [0.56, 0.52, 0.98], [0, 0, 0], body); box(coat, [0.5, 0.12, 0.84], [0, 0.3, -0.02], body); box(coat, [0.2, 0.22, 0.16], [0, 0.14, -0.54], body);
  // the rug: three stripes and fringes, on it the packs
  box(rug[0], [0.6, 0.5, 0.62], [0, 0.05, 0.02], body); box(rug[1], [0.615, 0.44, 0.14], [0, 0.05, 0.02], body); for (const z of [-0.21, 0.25]) box(rug[2], [0.613, 0.47, 0.06], [0, 0.05, z], body); box(rug[0], [0.58, 0.04, 0.62], [0, 0.375, 0.02], body); box(rug[1], [0.585, 0.042, 0.14], [0, 0.376, 0.02], body);
  for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) box(rug[2], [0.02, 0.09, 0.05], [s * 0.305, -0.24, -0.22 + i * 0.12], body); box('#8a5a30', [0.2, 0.34, 0.42], [s * 0.4, 0.06, 0.02], body); box('#a87440', [0.215, 0.08, 0.44], [s * 0.4, 0.2, 0.02], body); box(GOLD, [0.02, 0.07, 0.07], [s * 0.505, 0.1, 0.02], body); }
  pole('#c9b98d', 0.1, 0.62, [0, 0.47, 0.02], body, [0, 0, Math.PI / 2]); pole(RED, 0.085, 0.5, [0, 0.62, 0.06], body, [0, 0, Math.PI / 2]);
  const neck = joint([0, 0.16, 0.42], body); box(coat, [0.27, 0.74, 0.27], [0, 0.36, 0.06], neck, [0.1, 0, 0]); const head = joint([0, 0.74, 0.12], neck); box(coat, [0.29, 0.27, 0.32], [0, 0.06, 0.02], head); box(dark, [0.19, 0.16, 0.2], [0, 0.0, 0.26], head); box('#3a2a24', [0.09, 0.04, 0.02], [0, 0.05, 0.365], head); for (const s of [-1, 1]) { box(coat, [0.07, 0.22, 0.06], [s * 0.1, 0.29, -0.03], head, [0, 0, s * -0.12]); box('#e0a9a0', [0.035, 0.15, 0.02], [s * 0.1, 0.29, 0.005], head, [0, 0, s * -0.12]); box('#17120f', [0.02, 0.06, 0.05], [s * 0.147, 0.09, 0.08], head); } box(coat, [0.24, 0.12, 0.2], [0, 0.23, 0.05], head); box(rug[0], [0.31, 0.05, 0.05], [0, 0.02, 0.17], head); pole(GOLD, 0.035, 0.05, [0, 0.03, 0.24], neck);
  return { root, legs, head, body };
}
function tent(c: string, stripe: string, size: number): THREE.Group {
  const g = new THREE.Group(), n = 8, h = 2.1 * size, r = 1.25 * size;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2; if (i === 1) continue; const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), lo = 0.95 * size, q = [P(Math.cos(a) * r, 0, Math.sin(a) * r), P(Math.cos(b) * r, 0, Math.sin(b) * r), P(Math.cos(b) * r * 0.94, lo, Math.sin(b) * r * 0.94), P(Math.cos(a) * r * 0.94, lo, Math.sin(a) * r * 0.94)], geo = new THREE.BufferGeometry().setFromPoints([q[0], q[2], q[1], q[0], q[3], q[2]]); geo.computeVertexNormals(); const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: i % 2 ? c : stripe, side: THREE.DoubleSide, roughness: 0.9, flatShading: true })); m.castShadow = true; g.add(m); }
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2, e = r * 1.1, y = 0.9 * size, geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(Math.cos(a) * e, y, Math.sin(a) * e), new THREE.Vector3(0, h, 0), new THREE.Vector3(Math.cos(b) * e, y, Math.sin(b) * e)]); geo.computeVertexNormals(); const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: i % 2 ? stripe : c, side: THREE.DoubleSide, roughness: 0.9, flatShading: true })); m.castShadow = true; g.add(m); cone(i % 2 ? GOLD : RED, 0.07 * size, 0.16 * size, 4, [Math.cos((a + b) / 2) * e * 0.93, y - 0.07 * size, Math.sin((a + b) / 2) * e * 0.93], g).rotation.x = Math.PI; }
  pole('#5a3c22', 0.04, h + 0.35, [0, (h + 0.35) / 2, 0], g); cone(GOLD, 0.09, 0.2, 6, [0, h + 0.42, 0], g); return g;
}
function wares(): THREE.Group {
  const g = new THREE.Group(); box('#7a2c34', [1.9, 0.03, 1.25], [0, 0.02, 0], g); box(GOLD, [1.7, 0.034, 0.06], [0, 0.022, 0.5], g); box(GOLD, [1.7, 0.034, 0.06], [0, 0.022, -0.5], g); box('#2b4a84', [1.2, 0.036, 0.6], [0, 0.022, 0], g);
  for (const [x, z, c] of [[-0.75, 0.75, '#c0392b'], [-0.55, 0.8, '#2f7fd0'], [-0.35, 0.74, '#37a064']] as const) { pole(c, 0.07, 0.16, [x, 0.12, z], g); pole('#cfe0ea', 0.03, 0.09, [x, 0.24, z], g); }
  box('#7a4c28', [0.42, 0.28, 0.3], [0.78, 0.16, 0.72], g); box('#94602f', [0.44, 0.08, 0.32], [0.78, 0.33, 0.7], g, [-0.5, 0, 0]); for (let i = 0; i < 4; i++) box(GOLD, [0.06, 0.04, 0.06], [0.66 + i * 0.08, 0.32, 0.76], g); pole('#c8b48a', 0.05, 0.4, [0.2, 0.08, 0.84], g, [0, 0, Math.PI / 2]); pole('#d9c79a', 0.05, 0.34, [0.18, 0.08, 0.96], g, [0, 0.4, Math.PI / 2]); return g;
}

export interface Trader { group: THREE.Group; /** true while something moves */ step: (now: number) => boolean; leave: (now: number) => void; gone: boolean; dispose: () => void }
const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); }, WALK_MS = 15000, CAMP_MS = 3500;
/** `path`: from the edge of the land to the place, on the ground. `settled`: they have been here for a while. */
export function buildTrader(path: THREE.Vector3[], settled: boolean, now: number, /** what they look at once they sit */ towards?: THREE.Vector3): Trader {
  const group = new THREE.Group(), man = merchant(), a = llama('#e9dcc0', '#b9a37e', ['#2f5fa8', '#e2b64a', '#b43a3e']), b = llama('#8f6a4a', '#5e4430', ['#a8323a', '#2f8f7a', '#e9dcc0']), S = 0.95; for (const w of [man, a, b]) { w.root.scale.setScalar(S); group.add(w.root); }
  const end = path[path.length - 1], from = path[Math.max(0, path.length - 2)], dir = end.clone().sub(from).setY(0).normalize(); if (!dir.lengthSq()) dir.set(0, 0, 1); const look = (towards ?? end.clone().add(dir)).clone().sub(end).setY(0).normalize(), back = look.clone().negate(), side = new THREE.Vector3(-look.z, 0, look.x);
  const camp = new THREE.Group(), t1 = tent('#e8dcc2', BLUE, 1), t2 = tent('#e8dcc2', RED, 0.8), rug = wares(); t1.position.copy(end).addScaledVector(back, 1.5).addScaledVector(side, 1.35); t2.position.copy(end).addScaledVector(back, 1.3).addScaledVector(side, -1.5); rug.position.copy(end); const face = Math.atan2(look.x, look.z); t1.rotation.y = face; t2.rotation.y = face + 0.5; rug.rotation.y = face; camp.add(t1, t2, rug); group.add(camp);
  const len: number[] = [0]; for (let i = 1; i < path.length; i++) len.push(len[i - 1] + path[i].distanceTo(path[i - 1])); const total = len[len.length - 1] || 1;
  const at = (d: number): { p: THREE.Vector3; r: number } => { const x = Math.max(0, Math.min(total, d)); let i = 1; while (i < len.length - 1 && len[i] < x) i++; const p0 = path[i - 1], p1 = path[i] ?? p0, k = (x - len[i - 1]) / Math.max(1e-6, len[i] - len[i - 1]); return { p: p0.clone().lerp(p1, k), r: Math.atan2(p1.x - p0.x, p1.z - p0.z) }; };
  const ropes = [0, 1].map(() => { const l = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#6b4a2a' })); l.frustumCulled = false; group.add(l); return l; });
  const rest: Array<[THREE.Vector3, number]> = [[end.clone(), face], [end.clone().addScaledVector(side, 2.6).addScaledVector(look, 0.7), face - 0.7], [end.clone().addScaledVector(side, -2.6).addScaledVector(look, 0.6), face + 0.8]];
  let born = settled ? now - WALK_MS - CAMP_MS : now, left: number | null = null, last = -1; const self: Trader = { group, gone: false, step: () => false, leave: (n) => { if (left === null) left = n; born = Math.min(born, n - WALK_MS - CAMP_MS); }, dispose: () => { group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const x = m.material as THREE.Material | undefined; if (x && ![...mats.values()].includes(x as THREE.MeshStandardMaterial)) x.dispose(); }); } };
  const gait = (w: Walker, t: number, on: number) => { w.legs.forEach((l, i) => { l.rotation.x = Math.sin(t * 6 + (i % 3 === 0 ? 0 : Math.PI)) * 0.5 * on; }); w.body.position.y += Math.abs(Math.sin(t * 6)) * 0.03 * on; };
  self.step = (n) => {
    const walkIn = Math.min(1, (n - born) / WALK_MS), settle = smooth((n - born - WALK_MS) / CAMP_MS), pack = left === null ? 0 : smooth((n - left) / 2500), out = left === null ? 0 : Math.max(0, (n - left - 2500) / WALK_MS); if (out >= 1) { self.gone = true; return false; }
    const here = settle * (1 - pack), moving = (walkIn < 1 || out > 0) ? 1 : 0, t = n / 1000, dist = out > 0 ? total * (1 - out) : total * walkIn; const parts = [man, a, b];
    parts.forEach((w, i) => { const gap = i * 1.75, q = at(out > 0 ? dist - 0 + gap * 0 : dist - gap), back = out > 0 ? at(dist + gap) : q, use = out > 0 ? back : q; const p = use.p.clone().lerp(rest[i][0], here), r = out > 0 ? use.r + Math.PI : use.r; w.root.position.copy(p); let d = rest[i][1] - r; d = Math.atan2(Math.sin(d), Math.cos(d)); w.root.rotation.y = r + d * here; w.body.position.y = i ? 0.98 : 0.62; gait(w, t + i * 0.4, moving); w.head.rotation.y = Math.sin(t * 0.5 + i * 2) * 0.35 * (1 - moving); w.head.rotation.x = i && !moving ? Math.max(0, Math.sin(t * 0.33 + i)) * 0.35 : 0; w.root.visible = out > 0 || i === 0 || dist - gap > -0.2 || walkIn >= 1; });
    // the merchant sits down cross-legged and waves now and then
    man.root.position.y -= 0.42 * here; man.legs.forEach((l, i) => { l.rotation.x = l.rotation.x * (1 - here) - 1.45 * here; l.rotation.z = (i ? -0.55 : 0.55) * here; }); man.arms!.forEach((x, i) => { x.rotation.x = -0.75 * here + (moving ? Math.sin(t * 6 + i * Math.PI) * 0.35 : 0); x.rotation.z = 0; }); const wave = here > 0.95 ? Math.max(0, Math.sin(t * 0.6)) ** 6 : 0; man.arms![1].rotation.x -= 1.7 * wave; man.arms![1].rotation.z = Math.sin(t * 9) * 0.35 * wave;
    camp.visible = here > 0.01; camp.children.forEach((c, i) => c.scale.set(0.3 + 0.7 * here, Math.max(0.02, smooth(here * 1.5 - i * 0.2)), 0.3 + 0.7 * here));
    const hand = (w: Walker, y: number, z: number) => new THREE.Vector3(0, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), w.root.rotation.y).add(w.root.position); ropes.forEach((l, i) => { l.visible = here < 0.5 && b.root.visible; l.geometry.setFromPoints([hand(i ? a : man, i ? 1.1 : 0.95, i ? -0.5 : -0.1), hand(i ? b : a, 1.6, 0.6)]); });
    const busy = moving > 0 || (settle > 0 && settle < 1) || (pack > 0 && pack < 1) || left !== null; if (busy) return true; if (n - last > 90) { last = n; return true; } return false;
  };
  self.step(now); return self;
}
