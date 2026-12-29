/**
 * APEX 4.2 – stones instead of painted ellipses. Paving and river pebbles are grown on the picture itself: every stone has its own
 * outline (cells around scattered points), a domed top lit from one side, a dark joint and a worn edge; loose pebbles on earth and
 * rock are real little stones that throw a shadow.
 */
import * as THREE from 'three';

type Rnd = () => number;
/** Tightly laid stones over the whole picture, seamless. `n` stones per side; `joint` how wide the gaps are; `flat` 0 = domes, 1 = slabs. */
export function layStones(g: CanvasRenderingContext2D, W: number, rnd: Rnd, o: { n: number; joint: number; flat: number; gap: [number, number, number]; tone: [number, number]; warm?: number }): void {
  const N = o.n, cell = W / N, px = new Float32Array(N * N), py = new Float32Array(N * N), tone = new Float32Array(N * N), warm = new Float32Array(N * N), tilt = new Float32Array(N * N * 2);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; px[i] = (x + (y % 2) * 0.5 + 0.5 + (rnd() - 0.5) * 0.52) * cell; py[i] = (y + 0.5 + (rnd() - 0.5) * 0.52) * cell; tone[i] = o.tone[0] + rnd() * (o.tone[1] - o.tone[0]); warm[i] = (rnd() - 0.4) * (o.warm ?? 12); tilt[i * 2] = (rnd() - 0.5) * 0.35; tilt[i * 2 + 1] = (rnd() - 0.5) * 0.35; }
  const H = new Float32Array(W * W), id = new Uint16Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    // a little wobble keeps the outlines from being straight
    const wx = x + Math.sin((y / W) * 43.98) * 1.6 + Math.sin((x / W) * 25.13 + (y / W) * 62.8) * 1.2, wy = y + Math.sin((x / W) * 37.7) * 1.6; const cx = Math.floor(x / cell), cy = Math.floor(y / cell); let a = 1e9, b = 1e9, who = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const gx = (cx + i + N * 2) % N, gy = (cy + j + N * 2) % N, k = gy * N + gx; let dx = Math.abs(px[k] - wx), dy = Math.abs(py[k] - wy); dx = dx % W; dy = dy % W; if (dx > W / 2) dx = W - dx; if (dy > W / 2) dy = W - dy; const d = Math.sqrt(dx * dx + dy * dy); if (d < a) { b = a; a = d; who = k; } else if (d < b) b = d; }
    const e = Math.max(0, Math.min(1, (b - a - o.joint * cell * 0.5) / (cell * (0.62 - o.flat * 0.42)))), p = y * W + x; id[p] = who; H[p] = b - a < o.joint * cell * 0.5 ? 0 : 0.25 + 0.75 * Math.sqrt(1 - (1 - e) * (1 - e));
  }
  const img = g.getImageData(0, 0, W, W), D = img.data, at = (x: number, y: number) => H[((y + W) % W) * W + ((x + W) % W)];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, h = H[p], k = id[p], q = p * 4; const lit = (at(x + 1, y) - at(x - 1, y)) * -1.0 + (at(x, y + 1) - at(x, y - 1)) * -1.0, grain = (rnd() - 0.5) * 9;
    if (h <= 0) { const s = Math.max(0, at(x - 2, y - 2)) * 16; D[q] = o.gap[0] - s + grain; D[q + 1] = o.gap[1] - s + grain; D[q + 2] = o.gap[2] - s + grain; continue; }
    const v = tone[k] * (0.72 + 0.28 * h) - lit * 150 * -1 + tilt[k * 2] * 26 + grain, sh = Math.max(20, Math.min(255, v)); D[q] = Math.min(255, sh + warm[k] * 0.5); D[q + 1] = sh; D[q + 2] = Math.max(0, sh - warm[k] * 0.7);
  }
  g.putImageData(img, 0, 0);
}
/** One loose stone with its own outline, a lit side, a dark side and a shadow. */
export function looseStone(g: CanvasRenderingContext2D, W: number, rnd: Rnd, r: number, tone: number): void {
  const x = rnd() * W, y = rnd() * W, n = 7 + Math.floor(rnd() * 3), turn = rnd() * 6.283, flat = 0.68 + rnd() * 0.3, pts = Array.from({ length: n }, (_, i) => { const a = turn + (i / n) * 6.283, q = r * (0.8 + rnd() * 0.32); return [Math.cos(a) * q, Math.sin(a) * q * flat] as const; });
  const path = (s: number, ox: number, oy: number) => { g.beginPath(); for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2; if (!i) { const l = pts[n - 1]; g.moveTo(ox + ((l[0] + p[0]) / 2) * s, oy + ((l[1] + p[1]) / 2) * s); } g.quadraticCurveTo(ox + p[0] * s, oy + p[1] * s, ox + mx * s, oy + my * s); } g.closePath(); };
  for (const ox of [-W, 0, W]) for (const oy of [-W, 0, W]) {
    const X = x + ox, Y = y + oy; if (X < -r * 2 || X > W + r * 2 || Y < -r * 2 || Y > W + r * 2) continue;
    g.fillStyle = 'rgba(40,34,28,.38)'; path(1.12, X + r * 0.28, Y + r * 0.34); g.fill();
    const l = g.createLinearGradient(X - r, Y - r, X + r, Y + r), c = (v: number) => `rgb(${Math.min(255, v + 4)},${Math.min(255, v)},${Math.min(255, v - 8)})`; l.addColorStop(0, c(tone + 34)); l.addColorStop(0.5, c(tone)); l.addColorStop(1, c(tone - 62)); g.fillStyle = l; path(1, X, Y); g.fill();
    g.fillStyle = `rgba(255,252,244,.38)`; path(0.5, X - r * 0.24, Y - r * 0.24); g.fill();
  }
}

let pebble: THREE.BufferGeometry | null = null;
const pebbleGeo = () => { if (pebble) return pebble; const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + Math.sin(x * 5.1 + y * 3.3) * 0.09 + Math.sin(z * 6.7 - x * 2.1) * 0.08; p.setXYZ(i, x * n * 1.18, Math.max(-0.35, y * n * 0.66), z * n); } g.computeVertexNormals(); return (pebble = g); };
/** Loose pebbles in little families; `at` gives the place of each hex, `y` the ground. */
export function pebbles(spots: Array<{ x: number; z: number; seed: number; colour: string; many: number }>, y: (i: number, dx: number, dz: number) => number): THREE.InstancedMesh | null {
  const M: THREE.Matrix4[] = [], C: THREE.Color[] = [], q = new THREE.Quaternion(), e = new THREE.Euler();
  spots.forEach((s, i) => { const r = (k: number) => { const v = Math.sin(s.seed * 91.7 + k * 37.719) * 43758.5453; return v - Math.floor(v); }; if (r(1) > 0.62) return; const ca = r(2) * 6.283, cd = r(3) * 0.5; for (let k = 0; k < s.many; k++) { const a = r(k * 5 + 9) * 6.283, d = Math.pow(r(k * 5 + 10), 0.8) * 0.42, dx = Math.cos(ca) * cd + Math.cos(a) * d, dz = Math.sin(ca) * cd + Math.sin(a) * d, size = 0.028 + Math.pow(r(k * 5 + 11), 2.4) * 0.085; M.push(new THREE.Matrix4().compose(new THREE.Vector3(s.x + dx, y(i, dx, dz) + size * 0.16, s.z + dz), q.clone().setFromEuler(e.set((r(k + 70) - 0.5) * 0.5, r(k + 80) * 6.283, (r(k + 90) - 0.5) * 0.5)), new THREE.Vector3(size, size, size))); C.push(new THREE.Color(s.colour).lerp(new THREE.Color('#a39c90'), 0.62).multiplyScalar(0.78 + r(k + 60) * 0.5)); } });
  if (!M.length) return null; const m = new THREE.InstancedMesh(pebbleGeo().clone(), new THREE.MeshStandardMaterial({ roughness: 0.92 }), M.length); M.forEach((x, i) => { m.setMatrixAt(i, x); m.setColorAt(i, C[i]); }); m.castShadow = m.receiveShadow = true; return m;
}
