/**
 * APEX 3.5 – the battle map lies in a carved wooden frame, like a table somebody built by hand: six beams with a rolled
 * profile and a running ornament, brass caps on the corners, a small rosette in the middle of every side. The land
 * outside lies lower.
 */
import * as THREE from 'three';

/** How far the land beyond the frame lies below the board (world units). */
export const BOARD_LIFT = 1.5;
/** Distance of the frame's inner edge from the middle, for a map of `radius` hexes. */
export const frameInner = (radius: number) => 1.5 * radius + 1.08;
const WIDTH = 1.72;
/** Farthest corner of the frame. */
export const frameOuter = (radius: number) => (frameInner(radius) + WIDTH) / Math.cos(Math.PI / 6);

let wood: THREE.Texture | null = null, carved: THREE.Texture | null = null;
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function grain(g: CanvasRenderingContext2D, w: number, h: number, seed: number) {
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const base = g.createLinearGradient(0, 0, 0, h); base.addColorStop(0, '#7b5230'); base.addColorStop(0.5, '#8c6038'); base.addColorStop(1, '#6f4828'); g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < h * 1.6; i++) { const y = rnd() * h, a = 1 + rnd() * 3, k = Math.round(rnd() * 3 + 1); g.strokeStyle = rnd() > 0.5 ? `rgba(50,28,12,${0.05 + rnd() * 0.16})` : `rgba(210,160,100,${0.04 + rnd() * 0.1})`; g.lineWidth = 0.5 + rnd() * 1.4; g.beginPath(); for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin((x / w) * 6.283 * k + i) * a); g.stroke(); }
}
function woodTexture() { if (wood) return wood; const c = canvas(512, 128), g = c.getContext('2d')!; grain(g, 512, 128, 7); wood = new THREE.CanvasTexture(c); wood.wrapS = wood.wrapT = THREE.RepeatWrapping; wood.colorSpace = THREE.SRGBColorSpace; wood.anisotropy = 4; return wood; }
/** A wave of leaves between two lines, cut into the wood. */
function carvedTexture() {
  if (carved) return carved;
  const c = canvas(512, 128), g = c.getContext('2d')!; grain(g, 512, 128, 23);
  g.fillStyle = 'rgba(40,20,8,.42)'; g.fillRect(0, 16, 512, 96);
  const cut = (draw: () => void) => { g.save(); g.translate(0, 2.5); g.strokeStyle = 'rgba(28,14,5,.75)'; g.fillStyle = 'rgba(28,14,5,.75)'; draw(); g.restore(); g.strokeStyle = '#c08f55'; g.fillStyle = '#b5834a'; draw(); };
  g.lineCap = 'round';
  for (const y of [12, 116]) cut(() => { g.lineWidth = 3; g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); });
  cut(() => { g.lineWidth = 5; g.beginPath(); for (let x = 0; x <= 512; x += 4) g.lineTo(x, 64 + Math.sin((x / 128) * 6.283) * 22); g.stroke(); });
  for (let i = 0; i < 8; i++) { const x = 32 + i * 64, up = i % 2 ? 1 : -1; cut(() => { for (const [dx, dy, a] of [[-10, 0, 0.6], [10, 0, -0.6], [0, 14, 0]] as const) { g.save(); g.translate(x + dx, 64 - up * (4 + dy)); g.rotate(a * up + (up < 0 ? 0 : Math.PI)); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(9, 10, 0, 24); g.quadraticCurveTo(-9, 10, 0, 0); g.fill(); g.restore(); } g.beginPath(); g.arc(x, 64 + up * 22, 4.5, 0, 7); g.fill(); }); }
  carved = new THREE.CanvasTexture(c); carved.wrapS = carved.wrapT = THREE.RepeatWrapping; carved.colorSpace = THREE.SRGBColorSpace; carved.anisotropy = 4; return carved;
}

/** Cross-section from the inner lip to the outer foot: [out, up, part]. */
const PROFILE: Array<[number, number]> = [[0, -0.5], [0, 0.1], [0.05, 0.16], [0.16, 0.17], [0.22, 0.24], [0.3, 0.27], [1.02, 0.27], [1.1, 0.24], [1.16, 0.15], [1.3, 0.1], [1.4, 0], [1.44, -0.2], [1.5, -0.32], [1.62, -0.4], [WIDTH, -0.56], [WIDTH, -BOARD_LIFT - 0.25]];
const CARVED = 5; // the flat top between points 5 and 6

/** `y` = the ground of the board. */
export function buildFrame(radius: number, y: number): THREE.Group {
  const group = new THREE.Group(); group.name = 'frame';
  const inner = frameInner(radius), k = 1 / Math.cos(Math.PI / 6), at = (i: number, out: number) => { const a = (Math.PI / 3) * i, r = (inner + out) * k; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
  const parts = { plain: { p: [] as number[], u: [] as number[] }, carved: { p: [] as number[], u: [] as number[] } };
  for (let i = 0; i < 6; i++) for (let j = 0; j < PROFILE.length - 1; j++) {
    const [o0, y0] = PROFILE[j], [o1, y1] = PROFILE[j + 1], a0 = at(i, o0), b0 = at(i + 1, o0), a1 = at(i, o1), b1 = at(i + 1, o1), b = j === CARVED ? parts.carved : parts.plain;
    const len = inner * k, n = Math.max(1, Math.round(len / 4.6)), v0 = j === CARVED ? 1 : j * 0.21, v1 = j === CARVED ? 0 : v0 + Math.hypot(o1 - o0, y1 - y0) * 0.8, uu = j === CARVED ? n : len / 5;
    const e0 = (o0 - PROFILE[CARVED][0]) / len * uu * 0.5, e1 = (o1 - PROFILE[CARVED][0]) / len * uu * 0.5;
    const q = [[a0, y0, -e0, v0], [b0, y0, uu + e0, v0], [b1, y1, uu + e1, v1], [a1, y1, -e1, v1]] as Array<[{ x: number; z: number }, number, number, number]>;
    for (const t of [0, 1, 2, 0, 2, 3]) { b.p.push(q[t][0].x, y + q[t][1], q[t][0].z); b.u.push(q[t][2], q[t][3]); }
  }
  const mesh = (b: { p: number[]; u: number[] }, m: THREE.Material) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2)); g.computeVertexNormals(); const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; group.add(o); };
  mesh(parts.plain, new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.62, side: THREE.DoubleSide }));
  mesh(parts.carved, new THREE.MeshStandardMaterial({ map: carvedTexture(), bumpMap: carvedTexture(), bumpScale: 1.4, roughness: 0.6, side: THREE.DoubleSide }));
  // the board under the land: what shows where a hill is opened to look through
  const board = new THREE.Mesh(new THREE.CircleGeometry((inner + 0.6) * k, 6), new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 1, map: woodTexture() })); board.rotation.x = -Math.PI / 2; board.position.y = y - 1.15; group.add(board);
  const brass = new THREE.MeshStandardMaterial({ color: 0xb48a43, metalness: 0.75, roughness: 0.38 }), dark = new THREE.MeshStandardMaterial({ color: 0x5b3a1f, roughness: 0.7 });
  const mid = (PROFILE[CARVED][0] + PROFILE[CARVED + 1][0]) / 2, top = y + 0.27;
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, yy: number, z: number, ry = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, yy, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; group.add(o); };
  const plate = new THREE.CylinderGeometry(0.74, 0.8, 0.12, 6), dome = new THREE.SphereGeometry(0.34, 18, 8, 0, 6.283, 0, 1.45), stud = new THREE.SphereGeometry(0.07, 8, 5), rose = new THREE.CylinderGeometry(0.46, 0.5, 0.09, 24), petal = new THREE.SphereGeometry(1, 8, 6);
  for (let i = 0; i < 6; i++) {
    const c = at(i, mid), a = -(Math.PI / 3) * i;
    add(plate, brass, c.x, top + 0.03, c.z, a + Math.PI / 6); add(dome, brass, c.x, top + 0.06, c.z);
    for (let s = 0; s < 6; s++) add(stud, dark, c.x + Math.cos(s * Math.PI / 3 + (Math.PI / 3) * i) * 0.56, top + 0.1, c.z + Math.sin(s * Math.PI / 3 + (Math.PI / 3) * i) * 0.56);
    const n = at(i + 1, mid), m = { x: (c.x + n.x) / 2, z: (c.z + n.z) / 2 };
    add(rose, dark, m.x, top + 0.02, m.z); add(stud, brass, m.x, top + 0.1, m.z);
    for (let s = 0; s < 8; s++) { const t = s * Math.PI / 4, o = new THREE.Mesh(petal, brass); o.scale.set(0.16, 0.035, 0.055); o.position.set(m.x + Math.cos(t) * 0.24, top + 0.075, m.z + Math.sin(t) * 0.24); o.rotation.y = -t; group.add(o); }
  }
  return group;
}
export function disposeFrame(g: THREE.Group) { g.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.geometry.dispose(); (m.material as THREE.Material).dispose(); }); }
