/**
 * APEX 3.3 – furniture, wares, tools and weapons as real low-poly pieces (public/models/props.bin, packed by
 * dev/build-props.mjs from CC0 packs by Kay and Isa Lousberg). One material for all of them: the colour of every corner
 * is in the geometry, its fourth byte says what it is made of (wood grain, stone speckle, woven cloth in the shader).
 */
import * as THREE from 'three';
import { installPatches } from './surface3d';

interface Raw { n: number; t: number; k: number; s: [number, number, number]; p: number; q: number; c: number; i: number }
export interface Paint { /** cloth */ c?: string; /** wood */ w?: string; /** stone, metal */ m?: string }
interface Pieces { buf: ArrayBuffer; at: number; raw: Record<string, Raw> }
let pieces: Pieces | null = null, state: 'none' | 'loading' | 'done' = 'none';
const waiting = new Set<() => void>();
export const propsReady = () => !!pieces;
export const pieceSize = (id: string): [number, number, number] => pieces?.raw[id]?.s ?? [0.5, 0.5, 0.5];
export const pieceIds = () => Object.keys(pieces?.raw ?? {});
export function parseProps(buf: ArrayBuffer): Pieces { const n = new DataView(buf).getUint32(4, true); return { buf, at: 8 + n, raw: (JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as { pieces: Record<string, Raw> }).pieces }; }
export const setProps = (p: Pieces | null) => { pieces = p; state = p ? 'done' : 'none'; geos.clear(); };
export function loadProps(then?: () => void): () => void {
  if (pieces) { then?.(); return () => undefined; }
  if (then) waiting.add(then);
  if (state === 'none' && typeof fetch === 'function' && typeof document !== 'undefined') {
    state = 'loading';
    void fetch(`${import.meta.env?.BASE_URL ?? '/'}models/props.bin`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => { pieces = parseProps(b); for (const f of waiting) f(); }).catch(() => undefined).finally(() => { state = 'done'; waiting.clear(); });
  }
  return () => { if (then) waiting.delete(then); };
}

export const WOODY = 85, STONY = 170, CLOTHY = 255;
const geos = new Map<string, THREE.BufferGeometry>(), lum = (r: number, g: number, b: number) => (r * 0.3 + g * 0.59 + b * 0.11) / 255;
const REF = { [WOODY]: 0.3, [STONY]: 0.45, [CLOTHY]: 0.42 } as Record<number, number>;
/** The geometry of a piece, dyed (cached). */
export function pieceGeometry(id: string, paint?: Paint): THREE.BufferGeometry | null {
  const r = pieces?.raw[id]; if (!pieces || !r) return null;
  const key = `${id}|${paint?.c ?? ''}|${paint?.w ?? ''}|${paint?.m ?? ''}`; let g = geos.get(key); if (g) return g;
  const src = new Int16Array(pieces.buf, pieces.at + r.p, r.n * 3), pos = new Float32Array(r.n * 3); for (let i = 0; i < pos.length; i++) pos[i] = src[i] * r.k;
  let col = new Uint8Array(pieces.buf, pieces.at + r.c, r.n * 4);
  if (paint) { col = col.slice(); const dye: Record<number, THREE.Color | undefined> = { [WOODY]: paint.w ? new THREE.Color().setStyle(paint.w, THREE.LinearSRGBColorSpace) : undefined, [STONY]: paint.m ? new THREE.Color().setStyle(paint.m, THREE.LinearSRGBColorSpace) : undefined, [CLOTHY]: paint.c ? new THREE.Color().setStyle(paint.c, THREE.LinearSRGBColorSpace) : undefined }; for (let i = 0; i < col.length; i += 4) { const d = dye[col[i + 3]]; if (!d) continue; const k = Math.min(1.5, 0.35 + 0.65 * lum(col[i], col[i + 1], col[i + 2]) / REF[col[i + 3]]); col[i] = Math.min(255, d.r * 255 * k); col[i + 1] = Math.min(255, d.g * 255 * k); col[i + 2] = Math.min(255, d.b * 255 * k); } }
  g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(pieces.buf, pieces.at + r.q, r.n * 3), 3, true)); g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(pieces.buf, pieces.at + r.i, r.t), 1));
  geos.set(key, g); return g;
}
/** Any geometry as part of the kit: one colour, one substance. */
export function tinted(g: THREE.BufferGeometry, colour: string, cls = 0): THREE.BufferGeometry { const n = g.attributes.position.count, c = new Uint8Array(n * 4), k = new THREE.Color().setStyle(colour, THREE.LinearSRGBColorSpace); for (let i = 0; i < n; i++) c.set([k.r * 255, k.g * 255, k.b * 255, cls], i * 4); g.setAttribute('color', new THREE.BufferAttribute(c, 4, true)); g.deleteAttribute('uv'); return g; }

let mat: THREE.MeshStandardMaterial | null = null;
/** The one material of the kit. */
export function kitMaterial(): THREE.MeshStandardMaterial {
  if (mat) return mat;
  mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 }); mat.userData.kit = true;
  installPatches(mat, [{ key: 'kit33', apply: (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vKit;').replace('#include <project_vertex>', '#include <project_vertex>\nvKit = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vKit;
float kHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float kNoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(kHash(i), kHash(i + vec3(1,0,0)), f.x), mix(kHash(i + vec3(0,1,0)), kHash(i + vec3(1,1,0)), f.x), f.y), mix(mix(kHash(i + vec3(0,0,1)), kHash(i + vec3(1,0,1)), f.x), mix(kHash(i + vec3(0,1,1)), kHash(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2)); // the palette is stored the way it looks
{ float cls = vColor.a, k = 1.0;
  if (cls > 0.2 && cls < 0.5) { float a = kNoise(vKit * vec3(5.0, 22.0, 5.0)), b = kNoise(vKit * 2.3); k = 0.84 + 0.22 * a + 0.12 * b; }
  else if (cls > 0.5 && cls < 0.8) { float a = kNoise(vKit * 26.0), b = kNoise(vKit * 4.0); k = 0.88 + 0.12 * a + 0.14 * b; }
  else if (cls > 0.8) { float far = clamp(1.0 - length(fwidth(vKit)) * 45.0, 0.0, 1.0); k = 0.95 + 0.07 * far * sin(vKit.x * 70.0) * sin((vKit.y + vKit.z) * 70.0) + 0.08 * kNoise(vKit * 5.0); }
  else k = 0.96 + 0.08 * kNoise(vKit * 8.0);
  diffuseColor.rgb *= k; }`);
  } }]);
  return mat;
}
/** Merges all pieces under a group that wear the kit's material into one mesh and takes them out of it (one draw call). */
export function mergeKit(root: THREE.Object3D, own: (m: THREE.Material) => THREE.Material = (m) => m, dye?: ((rgb: [number, number, number]) => [number, number, number]) | null): THREE.Mesh | null {
  const list: THREE.Mesh[] = []; root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material === mat) list.push(m); });
  if (!list.length) return null;
  let nv = 0, ni = 0; for (const m of list) { const p = m.geometry.attributes.position.count; nv += p; ni += m.geometry.index?.count ?? p; }
  const P = new Float32Array(nv * 3), N = new Int8Array(nv * 4), C = new Uint8Array(nv * 4), I = new Uint32Array(ni), v = new THREE.Vector3(), nm = new THREE.Matrix3(); let a = 0, b = 0;
  for (const m of list) {
    const g = m.geometry, p = g.attributes.position, q = g.attributes.normal, c = g.attributes.color as THREE.BufferAttribute, n = p.count, flip = m.matrixWorld.determinant() < 0; nm.getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).toArray(P, (a + i) * 3); v.fromBufferAttribute(q, i).applyMatrix3(nm).normalize(); N[(a + i) * 4] = v.x * 127; N[(a + i) * 4 + 1] = v.y * 127; N[(a + i) * 4 + 2] = v.z * 127; }
    C.set(c.array as Uint8Array, a * 4);
    if (dye && !m.userData.wild) for (let i = a * 4; i < (a + n) * 4; i += 4) { const o = dye([C[i], C[i + 1], C[i + 2]]); C[i] = o[0]; C[i + 1] = o[1]; C[i + 2] = o[2]; }
    const x = g.index, cnt = x?.count ?? n; for (let i = 0; i < cnt; i += 3) { const t = [0, 1, 2].map((j) => a + (x ? x.getX(i + j) : i + j)); I[b++] = t[0]; I[b++] = flip ? t[2] : t[1]; I[b++] = flip ? t[1] : t[2]; }
    a += n;
  }
  for (const m of list) m.removeFromParent();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('color', new THREE.BufferAttribute(C, 4, true)); g.setIndex(new THREE.BufferAttribute(I, 1));
  const out = new THREE.Mesh(g, own(kitMaterial())); out.castShadow = out.receiveShadow = true; return out;
}
