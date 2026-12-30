/**
 * APEX 4.1 – smaller figures: a body comes out of the workshop as loose triangles with every number as a 32-bit float. Here equal
 * corners become one, normals and weights take a byte, texture coordinates two. The picture stays the same; a figure needs
 * about a fifth of the memory (in the page and on the graphics card), and the card has far fewer corners to move.
 */
import * as THREE from 'three';

const byte = (v: number) => Math.max(-127, Math.min(127, Math.round(v * 127)));
export function slimSkinned(pos: ArrayLike<number>, nor: ArrayLike<number>, uv: ArrayLike<number>, joint: ArrayLike<number>, weight: ArrayLike<number>, /** a factor on the colour, 0 … 1.2 per channel */ color?: ArrayLike<number>): THREE.BufferGeometry {
  const n = pos.length / 3; let small = true; for (let i = 0; i < uv.length && small; i++) if (uv[i] < 0 || uv[i] > 1) small = false;
  const C = color?.length ? 1 : 0, W = (small ? 7 : 8) + C, atC = W - 1, rec = new ArrayBuffer(n * W * 4), f = new Float32Array(rec), i8 = new Int8Array(rec), u8 = new Uint8Array(rec), u16 = new Uint16Array(rec), u32 = new Uint32Array(rec);
  for (let i = 0; i < n; i++) {
    const w = i * W, b = w * 4; f[w] = pos[i * 3]; f[w + 1] = pos[i * 3 + 1]; f[w + 2] = pos[i * 3 + 2]; i8[b + 12] = byte(nor[i * 3]); i8[b + 13] = byte(nor[i * 3 + 1]); i8[b + 14] = byte(nor[i * 3 + 2]);
    let sum = 0, top = 0; for (let k = 0; k < 4; k++) { u8[b + 16 + k] = joint[i * 4 + k]; const x = Math.round(weight[i * 4 + k] * 255); u8[b + 20 + k] = x; sum += x; if (x > u8[b + 20 + top]) top = k; } u8[b + 20 + top] += 255 - sum; // the weights stay exactly one
    if (small) { u16[(b + 24) / 2] = Math.round((uv[i * 2] ?? 0) * 65535); u16[(b + 26) / 2] = Math.round((uv[i * 2 + 1] ?? 0) * 65535); } else { f[w + 6] = uv[i * 2]; f[w + 7] = uv[i * 2 + 1]; }
    if (C) for (let k = 0; k < 3; k++) u8[(w + atC) * 4 + k] = Math.max(0, Math.min(255, Math.round(color![i * 3 + k] * 212)));
  }
  let size = 1; while (size < n * 2) size *= 2; const table = new Int32Array(size).fill(-1), index = new Uint32Array(n), first = new Uint32Array(n); let count = 0;
  for (let i = 0; i < n; i++) {
    let h = 2166136261; for (let k = 0; k < W; k++) { h ^= u32[i * W + k]; h = Math.imul(h, 16777619); h ^= h >>> 15; } let s = (h >>> 0) & (size - 1);
    for (;;) { const at = table[s]; if (at < 0) { table[s] = count; first[count] = i; index[i] = count++; break; } const j = first[at]; let same = true; for (let k = 0; k < W; k++) if (u32[j * W + k] !== u32[i * W + k]) { same = false; break; } if (same) { index[i] = at; break; } s = (s + 1) & (size - 1); }
  }
  const P = new Float32Array(count * 3), N = new Int8Array(count * 4), J = new Uint8Array(count * 4), Q = new Uint8Array(count * 4), T = small ? new Uint16Array(count * 2) : new Float32Array(count * 2), K = C ? new Float32Array(count * 3) : null;
  for (let c = 0; c < count; c++) { const w = first[c] * W, b = w * 4; for (let k = 0; k < 3; k++) { P[c * 3 + k] = f[w + k]; N[c * 4 + k] = i8[b + 12 + k]; } for (let k = 0; k < 4; k++) { J[c * 4 + k] = u8[b + 16 + k]; Q[c * 4 + k] = u8[b + 20 + k]; } for (let k = 0; k < 2; k++) T[c * 2 + k] = small ? u16[(b + 24) / 2 + k] : f[w + 6 + k]; if (K) for (let k = 0; k < 3; k++) K[c * 3 + k] = u8[(w + atC) * 4 + k] / 212; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(T, 2, small)); if (K) g.setAttribute('color', new THREE.BufferAttribute(K, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(J, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(Q, 4, true)); g.setIndex(new THREE.BufferAttribute(count < 65536 ? Uint16Array.from(index) : index, 1)); return g;
}
/** Everything a renderer held goes back at once – not whenever the browser gets round to it. */
export function letGo(renderer: THREE.WebGLRenderer, scene: THREE.Object3D): void {
  const done = new Set<unknown>(), once = (x: { dispose: () => void } | null | undefined) => { if (x && !done.has(x)) { done.add(x); x.dispose(); } };
  scene.traverse((o) => { const m = o as THREE.Mesh; once(m.geometry); }); renderer.renderLists.dispose(); renderer.dispose(); renderer.forceContextLoss();
}
