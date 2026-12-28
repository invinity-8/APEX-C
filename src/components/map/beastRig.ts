/**
 * APEX 3.3 – animals with a real body: 17 rigged models (Quaternius, CC0, packed by dev/build-beasts.mjs) shaped into
 * some eighty species. A species says which body it starts from, how thick and long each part is (bones are stretched in
 * the resting pose, so all movements still fit), its colours and what is added – a mane, tusks, wings, a second head.
 */
import * as THREE from 'three';
import { Mover, type Clip } from './figureRig';
import type { RigFigure } from './rigHero';
import { SPECIES, type Shape, type Species } from './species3d';
import type { CreatureVariant } from '../../game/creatureKinds';
import { skin } from './kit3d';
import { patterned } from './coat3d';

export type BaseId = 'wolf' | 'fox' | 'husky' | 'shiba' | 'horse' | 'donkey' | 'bull' | 'deer' | 'stag' | 'alpaca' | 'raptor' | 'trex' | 'triceratops' | 'frog' | 'pug' | 'pig' | 'sheep';
interface RawBeast { bones: Array<{ name: string; parent: number }>; bind: number[][]; slots: Array<{ name: string; color: string }>; clips: Record<string, { frames: number; duration: number; rot: [number, number]; hip: [number, number] }>; position: [number, number]; normal: [number, number]; joints: [number, number]; weights: [number, number]; slot: [number, number]; index: [number, number] }
export interface BaseBeast { names: string[]; parents: number[]; bind: THREE.Matrix4[]; inv: THREE.Matrix4[]; slots: Array<{ part: Slot; color: string }>; position: Float32Array; normal: Float32Array; joints: Uint8Array; weights: Uint8Array; slot: Uint8Array; index: Uint16Array; clips: Record<string, Clip>; main: Uint8Array }
export type Slot = 'main' | 'light' | 'dark' | 'hair' | 'nose' | 'hoof' | 'horn' | 'eye' | 'white';

const slotOf = (id: string, n: string): Slot => {
  const own: Record<string, Record<string, Slot>> = { husky: { Material: 'main', 'Material.006': 'dark', 'Material.001': 'light', 'Material.002': 'eye', 'Material.003': 'white' }, stag: { Material: 'main', 'Material.001': 'horn', 'Material.003': 'light', 'Material.010': 'dark', 'Material.011': 'eye' }, raptor: { Brown: 'main', LightBrown: 'light', Black: 'eye' }, trex: { Green: 'main', LightGreen: 'dark', LightYellow: 'light', Red: 'nose', Black: 'eye' }, triceratops: { Purple: 'main', LightBrown: 'light', Brown: 'horn' }, frog: { Green: 'main', Yellow: 'light', Red: 'horn', Black: 'eye' }, pug: { Beige: 'main', Brown: 'dark' }, pig: { 'Material.003': 'main', Material: 'eye' }, sheep: { White: 'main', Black: 'dark' }, fox: { Black: 'nose', Grey: 'dark', Eyes: 'eye' } };
  const hit = own[id]?.[n]; if (hit) return hit;
  return /^Main$/.test(n) ? 'main' : /Light$/.test(n) ? 'light' : /Main_Dark/.test(n) ? 'dark' : /Hair/.test(n) ? 'hair' : /Hoov/.test(n) ? 'hoof' : /Horn/.test(n) ? 'horn' : /Nose|Muzzle/.test(n) ? 'nose' : /White|Lighter/.test(n) ? 'white' : 'eye';
};

let bases: Record<string, BaseBeast> | null = null, state: 'none' | 'loading' | 'done' = 'none';
const waiting = new Set<() => void>();
export const beastsReady = () => !!bases;
export const baseBeast = (id: BaseId) => bases?.[id];
export function parseBeasts(buf: ArrayBuffer): Record<string, BaseBeast> {
  const v = new DataView(buf), n = v.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as { beasts: Record<string, RawBeast> }, at = 8 + n;
  const arr = <T,>(C: new (b: ArrayBuffer, o: number, l: number) => T, [o, l]: [number, number]) => new C(buf, at + o, l);
  return Object.fromEntries(Object.entries(head.beasts).map(([id, b]) => {
    const bind = b.bind.map((m) => new THREE.Matrix4().fromArray(m)), position = arr(Float32Array, b.position), joints = arr(Uint8Array, b.joints), weights = arr(Uint8Array, b.weights), index = arr(Uint16Array, b.index), slot = arr(Uint8Array, b.slot);
    const count = position.length / 3, main = new Uint8Array(count);
    for (let i = 0; i < count; i++) { let best = 0; for (let k = 1; k < 4; k++) if (weights[i * 4 + k] > weights[i * 4 + best]) best = k; main[i] = joints[i * 4 + best]; }
    const made = { names: b.bones.map((x) => x.name), parents: b.bones.map((x) => x.parent), bind, inv: bind.map((m) => m.clone().invert()), slots: b.slots.map((s) => ({ part: slotOf(id, s.name), color: s.color })), position, normal: Float32Array.from(arr(Int8Array, b.normal), (x) => x / 127), joints, weights, slot, index, main, clips: Object.fromEntries(Object.entries(b.clips).map(([k, c]) => [k, { frames: c.frames, duration: c.duration, rot: arr(Int16Array, c.rot), hip: arr(Float32Array, c.hip) }])) } as BaseBeast;
    if (!made.clips.walk && id !== 'frog') made.clips = { ...selfMade(made), ...made.clips };
    return [id, made];
  }));
}
export const setBeasts = (b: Record<string, BaseBeast> | null) => { bases = b; state = b ? 'done' : 'none'; };
export function loadBeasts(then?: () => void): () => void {
  if (bases) { then?.(); return () => undefined; }
  if (then) waiting.add(then);
  if (state === 'none' && typeof fetch === 'function' && typeof document !== 'undefined') {
    state = 'loading';
    void fetch(`${import.meta.env?.BASE_URL ?? '/'}models/beasts.bin`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => { bases = parseBeasts(b); for (const f of waiting) f(); }).catch(() => undefined).finally(() => { state = 'done'; waiting.clear(); });
  }
  return () => { if (then) waiting.delete(then); };
}

/** Which part of the body a bone belongs to. */
type Region = 'body' | 'neck' | 'head' | 'ear' | 'fore' | 'hind' | 'foot' | 'tail';
const regionOf = (n: string): Region => (/^Ear/.test(n) ? 'ear' : /^Head/.test(n) ? 'head' : /^Neck/.test(n) ? 'neck' : /^Tail/.test(n) ? 'tail' : /^(FF|IK|FrontFoot|BackFoot)/.test(n) ? 'foot' : /^Front/.test(n) ? 'fore' : /^Back(Leg|Up|Low|Sh|Hip)/.test(n) ? 'hind' : 'body');
/** Bones of a region in a base, for attaching things. */
export interface Built { at: (bone: string) => THREE.Vector3; box: (r: Region | RegExp) => THREE.Box3; fix: (o: THREE.Object3D, bone: string) => void; hang: (o: THREE.Object3D, bone: string, rest?: (o: THREE.Object3D) => void) => void; /** the front third of the head */ muzzle: () => THREE.Box3; bone: (re: RegExp) => string; colour: (s: Slot) => string; length: number; seed: number; copy: (re: RegExp, move: THREE.Matrix4) => void; wings: THREE.Group[]; variant?: CreatureVariant }

interface Pattern { meshes: Array<[THREE.BufferGeometry, THREE.Material]>; bind: THREE.Matrix4[]; inverse: THREE.Matrix4[]; parents: number[]; names: string[]; clips: Record<string, Clip>; at0: THREE.Vector3; hip0: number; scale: number; height: number; head: THREE.Vector3; seat: THREE.Vector3; hung: Array<{ make: (air: boolean) => THREE.Object3D; bone: number }> }
const patterns = new Map<string, Pattern>();

const S0: Shape = {};
function shapeOf(sp: Species, r: Region, v?: CreatureVariant): [number, number] {
  const s = sp.shape ?? S0; let [a, b] = s[r] ?? [1, 1];
  if (r === 'foot') { const l = s.foot ?? [(s.fore ?? [1, 1])[0], 1]; [a, b] = l; }
  if (v === 'young') { if (r === 'head') { a *= 1.28; b *= 1.12; } if (r === 'body') a *= 0.92; if (r === 'fore' || r === 'hind') b *= 0.94; if (r === 'ear') { a *= 1.1; b *= 1.1; } if (r === 'tail') b *= 0.8; }
  if (v === 'female' && r === 'neck') a *= 0.92;
  return [a, b];
}

/** The part of another animal as a plain object (a bull's head for a minotaur, a tyrant lizard's for a dragon). */
export function borrow(id: BaseId, part: RegExp, m: (s: Slot, colour: string) => THREE.Material | null, scale = 1): { obj: THREE.Group; pivot: THREE.Vector3 } | null {
  const b = bases?.[id]; if (!b) return null;
  const g = new THREE.Group(), by = new Map<number, number[]>(), pivot = new THREE.Vector3().setFromMatrixPosition(b.bind[b.names.findIndex((n) => part.test(n))]);
  for (let i = 0; i < b.index.length; i += 3) { const t = [b.index[i], b.index[i + 1], b.index[i + 2]]; if (!t.every((x) => part.test(b.names[b.main[x]]))) continue; const s = b.slot[t[0]]; const l = by.get(s) ?? []; for (const x of t) l.push(x); by.set(s, l); }
  for (const [s, l] of by) { const mat = m(b.slots[s].part, b.slots[s].color); if (!mat) continue; const geo = new THREE.BufferGeometry(), p: number[] = [], n: number[] = []; for (const x of l) { p.push((b.position[x * 3] - pivot.x) * scale, (b.position[x * 3 + 1] - pivot.y) * scale, (b.position[x * 3 + 2] - pivot.z) * scale); n.push(b.normal[x * 3], b.normal[x * 3 + 1], b.normal[x * 3 + 2]); } geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.add(new THREE.Mesh(geo, mat)); }
  return { obj: g, pivot };
}

function make(sp: Species, v: CreatureVariant | undefined, seed: number): Pattern {
  const B = bases![sp.base], n = B.names.length, s = sp.shape ?? S0, reg = B.names.map(regionOf);
  // every individual is a little different in build
  const rnd = (i: number) => { const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return x - Math.floor(x); }, own = seed ? 1 + (rnd(1) - 0.5) * 0.14 : 1, ownLeg = seed ? 1 + (rnd(2) - 0.5) * 0.08 : 1;
  const S = B.names.map((_, i) => { let [t, l] = shapeOf(sp, reg[i], v); if (reg[i] === 'body') t *= own; if (reg[i] === 'fore' || reg[i] === 'hind') l *= ownLeg; return new THREE.Vector3(t, l, t); });
  // stretch the skeleton: a bone's children move with its length (local y) and thickness (x, z)
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const bind: THREE.Matrix4[] = [], turned = new Map<number, THREE.Quaternion>();
  for (let i = 0; i < n; i++) { const p = B.parents[i]; B.bind[i].decompose(pos, q, sc); if (p < 0) { bind.push(new THREE.Matrix4().compose(pos, q, one)); continue; } const l = B.inv[p].clone().multiply(B.bind[i]); l.decompose(pos, q, sc); pos.multiply(S[p]); const bend = sp.tilt?.find(([re]) => re.test(B.names[i]))?.[1]; if (bend) { const pw = new THREE.Quaternion().setFromRotationMatrix(bind[p]), r = pw.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), bend)).multiply(pw); q.premultiply(r); turned.set(i, r); } bind.push(bind[p].clone().multiply(new THREE.Matrix4().compose(pos, q, one))); }
  const M = bind.map((b, i) => b.clone().multiply(new THREE.Matrix4().makeScale(S[i].x, S[i].y, S[i].z)).multiply(B.inv[i]));
  const count = B.position.length / 3, P = new Float32Array(count * 3), a = new THREE.Vector3(), out = new THREE.Vector3(), tmp = new THREE.Vector3();
  // the head in its own axes: the snout is what lies in front of the eyes
  const hi = B.names.findIndex((x) => /^Head/.test(x)), hp = new THREE.Vector3().setFromMatrixPosition(B.bind[hi]);
  let zMax = -9; for (let i = 0; i < count; i++) if (B.main[i] === hi) zMax = Math.max(zMax, B.position[i * 3 + 2]);
  const eye = hp.z + (zMax - hp.z) * (sp.eyeAt ?? 0.42), [snL, snT] = s.snout ?? [1, 1];
  for (let i = 0; i < count; i++) {
    a.fromArray(B.position, i * 3);
    if (B.main[i] === hi && a.z > eye && (snL !== 1 || snT !== 1)) { const f = Math.min(1, (a.z - eye) / (zMax - eye)), cy = hp.y + (s.snoutDrop ?? 0) * f; a.set(a.x * (1 + (snT - 1) * Math.min(1, f * 2)), cy + (a.y - hp.y) * (1 + (snT - 1) * Math.min(1, f * 1.6)), eye + (a.z - eye) * snL); }
    out.set(0, 0, 0); for (let k = 0; k < 4; k++) { const w = B.weights[i * 4 + k] / 255; if (w) out.addScaledVector(tmp.copy(a).applyMatrix4(M[B.joints[i * 4 + k]]), w); }
    if (s.belly && reg[B.main[i]] === 'body') { const c = bind[B.main[i]].elements[13]; if (out.y < c) out.y = c + (out.y - c) * s.belly; }
    out.toArray(P, i * 3);
  }
  // back on its feet
  let low = 9; for (let i = 0; i < count; i++) low = Math.min(low, P[i * 3 + 1]);
  for (let i = 0; i < count; i++) P[i * 3 + 1] -= low; for (const m of bind) m.elements[13] -= low;

  // ---------------------------------------------------------------- triangles per material, smooth but for hard edges
  const col = (x: Slot) => sp.col?.[x] ?? (x === 'dark' || x === 'hair' ? sp.col?.main && !sp.keep ? shade(sp.col.main, 0.55) : undefined : undefined), slotCol = B.slots.map((x) => col(x.part) ?? x.color);
  const surf = sp.surface ?? 'fur', glow = sp.glow ? { glow: sp.glow } : {}, op = sp.opacity ? { opacity: sp.opacity } : {};
  const ext = new THREE.Box3().setFromArray(P);
  const mats = new Map<string, THREE.Material>(), matFor = (part: Slot, c: string) => {
    const kind = part === 'main' || part === 'light' || part === 'dark' || part === 'hair' ? surf : null, key = `${part === 'light' || part === 'dark' || part === 'hair' ? part : part === 'main' ? 'main' : c}`;
    let m = mats.get(key); if (!m) { m = part === 'eye' && sp.eyes ? skin(sp.eyes, { glow: 1.4 }) : skin(c, { rough: part === 'eye' ? 0.15 : part === 'nose' ? 0.5 : 0.9, ...(kind ? { surface: kind, surfaceScale: 2.2 } : {}), ...(kind ? { ...glow, ...op } : op) } as never); if (part === 'main' && sp.mark) { m = patterned(m as THREE.MeshStandardMaterial, new THREE.Color(c), new THREE.Color(sp.mark.mark), sp.mark.kind, ext.getSize(new THREE.Vector3()), ext.min.y, false); m.userData = { ...m.userData, marking: sp.mark }; } mats.set(key, m); }
    return m;
  };
  type Acc = { p: number[]; n: number[]; j: number[]; w: number[] };
  const accs = new Map<THREE.Material, Acc>(), acc = (m: THREE.Material) => { let x = accs.get(m); if (!x) { x = { p: [], n: [], j: [], w: [] }; accs.set(m, x); } return x; };
  const drop = sp.drop, tri: number[][] = [];
  for (let i = 0; i < B.index.length; i += 3) { const t = [B.index[i], B.index[i + 1], B.index[i + 2]]; if (drop && t.every((x) => drop.test(B.names[B.main[x]]) || drop.test(`slot:${B.slots[B.slot[x]].part}`))) continue; tri.push(t); }
  const sums = new Map<string, THREE.Vector3>(), key = (x: number) => `${Math.round(P[x * 3] * 900)},${Math.round(P[x * 3 + 1] * 900)},${Math.round(P[x * 3 + 2] * 900)}`, faces = tri.map((t) => { const A = new THREE.Vector3().fromArray(P, t[0] * 3), e = new THREE.Vector3().fromArray(P, t[1] * 3).sub(A), f = new THREE.Vector3().fromArray(P, t[2] * 3).sub(A), nn = e.cross(f); for (const x of t) { const k = key(x), y = sums.get(k); if (y) y.add(nn); else sums.set(k, nn.clone()); } return nn.clone().normalize(); });
  tri.forEach((t, f) => { const sl = B.slot[t[0]], A = acc(matFor(B.slots[sl].part, slotCol[sl])); for (const x of t) { A.p.push(P[x * 3], P[x * 3 + 1], P[x * 3 + 2]); const sm = tmp.copy(sums.get(key(x))!).normalize(), hard = sm.dot(faces[f]) < 0.45; if (hard) sm.copy(faces[f]); else sm.lerp(faces[f], 0.18).normalize(); A.n.push(sm.x, sm.y, sm.z); for (let k = 0; k < 4; k++) { A.j.push(B.joints[x * 4 + k]); A.w.push(B.weights[x * 4 + k] / 255); } } });

  // ---------------------------------------------------------------- additions
  const boneOf = (name: string) => { const i = B.names.indexOf(name); return i < 0 ? 0 : i; }, hung: Pattern['hung'] = [];
  const fix = (o: THREE.Object3D, bone: string) => { o.updateMatrixWorld(true); const b = boneOf(bone), vv = new THREE.Vector3(), nm = new THREE.Matrix3(); o.traverse((x) => { const m = x as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return; const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; if (!g.attributes.normal) g.computeVertexNormals(); const A = acc(m.material), pp = g.attributes.position, nn = g.attributes.normal, order = m.matrixWorld.determinant() < 0 ? [0, 2, 1] : [0, 1, 2]; nm.getNormalMatrix(m.matrixWorld); for (let i = 0; i < pp.count; i += 3) for (const k of order) { vv.fromBufferAttribute(pp, i + k).applyMatrix4(m.matrixWorld); A.p.push(vv.x, vv.y, vv.z); vv.fromBufferAttribute(nn, i + k).applyMatrix3(nm).normalize(); A.n.push(vv.x, vv.y, vv.z); A.j.push(b, 0, 0, 0); A.w.push(1, 0, 0, 0); } }); };
  const box = (r: Region | RegExp) => { const bx = new THREE.Box3(); for (let i = 0; i < count; i++) if (typeof r === 'string' ? reg[B.main[i]] === r : r.test(B.names[B.main[i]])) bx.expandByPoint(tmp.fromArray(P, i * 3)); return bx; };
  const copy = (re: RegExp, move: THREE.Matrix4) => { const nm = new THREE.Matrix3().getNormalMatrix(move); for (const [i, t] of tri.entries()) { if (!t.every((x) => re.test(B.names[B.main[x]]))) continue; const sl = B.slot[t[0]], A = acc(matFor(B.slots[sl].part, slotCol[sl])); void i; for (const x of t) { tmp.fromArray(P, x * 3).applyMatrix4(move); A.p.push(tmp.x, tmp.y, tmp.z); tmp.copy(sums.get(key(x))!).normalize().applyMatrix3(nm).normalize(); A.n.push(tmp.x, tmp.y, tmp.z); for (let k = 0; k < 4; k++) { A.j.push(B.joints[x * 4 + k]); A.w.push(B.weights[x * 4 + k] / 255); } } } };
  let height = 0; for (let i = 0; i < count; i++) height = Math.max(height, P[i * 3 + 1]);
  const wings: THREE.Group[] = [];
  sp.extra?.({ at: (b) => new THREE.Vector3().setFromMatrixPosition(bind[boneOf(b)]), box, fix, hang: (o, b, rest) => { hung.push({ make: (air) => { const c = o.clone(true); if (!air) rest?.(c); return c; }, bone: boneOf(b) }); }, muzzle: () => { const h = box('head'), r = new THREE.Box3(); for (let i = 0; i < count; i++) if (reg[B.main[i]] === 'head' && P[i * 3 + 2] > h.max.z - (h.max.z - h.min.z) * 0.3) r.expandByPoint(tmp.fromArray(P, i * 3)); return r; }, bone: (re) => B.names.find((x) => re.test(x)) ?? B.names[0], colour: (x) => slotCol[B.slots.findIndex((y) => y.part === x)] ?? slotCol[0], length: 1, seed, copy, wings, variant: v });
  const inverse = bind.map((m) => m.clone().invert()), meshes: Pattern['meshes'] = [];
  for (const [m, A] of accs) { if (!A.p.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(A.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(A.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(A.p.length / 3 * 2), 2)); g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(A.j, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(A.w, 4)); meshes.push([g, m]); }
  // the length without the tail sets the scale: a long-tailed cat is not a small cat
  const b1 = box(/^(?!Tail)/), len = b1.max.z - b1.min.z, vs = v === 'young' ? 0.58 : v === 'female' ? 0.93 : 1, scale = ((sp.len ?? 1.3) / len) * vs;
  const hb = box('head'), tb = box('body');
  return { meshes, bind, inverse, parents: B.parents, names: B.names, clips: aliases(turned.size ? bent(B.clips, n, turned) : B.clips), at0: new THREE.Vector3().setFromMatrixPosition(B.bind[0]), hip0: B.bind[0].elements[13] || 1, scale, height: Math.max(height, hb.max.y), head: hb.getCenter(new THREE.Vector3()), seat: new THREE.Vector3(0, tb.max.y, tb.getCenter(new THREE.Vector3()).z + 0.03), hung };
}
/** The clips with some joints held differently (a raised neck): the same turn in front of every frame. */
function bent(c: Record<string, Clip>, bones: number, turned: Map<number, THREE.Quaternion>): Record<string, Clip> {
  const q = new THREE.Quaternion();
  return Object.fromEntries(Object.entries(c).map(([k, x]) => { const rot = x.rot.slice(); for (const [i, r] of turned) for (let f = 0; f < x.frames; f++) { const o = (f * bones + i) * 4; q.set(rot[o] / 32767, rot[o + 1] / 32767, rot[o + 2] / 32767, rot[o + 3] / 32767).premultiply(r); q.toArray().forEach((v, j) => { rot[o + j] = Math.round(v * 32767); }); } return [k, { ...x, rot }]; }));
}
/** Steps and a fall for the few bodies whose file has none (pig, sheep, pug): the resting pose with swinging legs. */
function selfMade(b: Pick<BaseBeast, 'names' | 'parents' | 'bind' | 'inv' | 'clips'>): Record<string, Clip> {
  const n = b.names.length, X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), base = b.clips.idle, p0 = new THREE.Vector3().setFromMatrixPosition(b.bind[0]);
  const clip = (frames: number, duration: number, turn: (name: string, u: number) => [THREE.Vector3, number] | null, body: (u: number) => [number, number, number]): Clip => {
    const rot = new Int16Array(frames * n * 4), hip = new Float32Array(frames * 3), q = new THREE.Quaternion(), pw = new THREE.Quaternion();
    for (let f = 0; f < frames; f++) { const u = f / (frames - 1); for (let i = 0; i < n; i++) { const o = i * 4; q.set(base.rot[o] / 32767, base.rot[o + 1] / 32767, base.rot[o + 2] / 32767, base.rot[o + 3] / 32767); const t = turn(b.names[i], u); if (t) { if (b.parents[i] < 0) pw.identity(); else pw.setFromRotationMatrix(b.bind[b.parents[i]]); q.premultiply(pw.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(t[0], t[1])).multiply(pw)); } q.toArray().forEach((v, j) => { rot[(f * n + i) * 4 + j] = Math.round(v * 32767); }); } const d = body(u); hip.set([p0.x + d[0], p0.y + d[1], p0.z + d[2]], f * 3); }
    return { frames, duration, rot, hip };
  };
  const step = (amp: number) => (name: string, u: number): [THREE.Vector3, number] | null => { const m = /^(Front|Back)UpLeg([LR])/.exec(name), k = /^(Front|Back)LowLeg([LR])/.exec(name), a = (m ?? k); if (!a) return name === 'Head' ? [X, Math.sin(u * 12.57) * 0.05] : null; const ph = u * 6.283 + ((a[1] === 'Front') === (a[2] === 'L') ? 0 : Math.PI); return m ? [X, Math.sin(ph) * amp] : [X, Math.max(0, Math.cos(ph)) * amp * 0.8]; };
  return { walk: clip(17, 0.95, step(0.42), (u) => [0, Math.abs(Math.sin(u * 6.283)) * 0.012, 0]), run: clip(13, 0.55, step(0.75), (u) => [0, Math.abs(Math.sin(u * 6.283)) * 0.05, 0]), death: clip(13, 0.9, (name, u) => { const e = Math.min(1, u * 1.15), k = e * e; return name === 'Body' ? [Z, k * 1.5] : /UpLeg/.test(name) ? [X, (/^Front/.test(name) ? -0.35 : 0.3) * k] : null; }, (u) => { const e = Math.min(1, u * 1.15), k = e * e; return [0, -k * (p0.y - 0.15), 0]; }) };
}
const shade = (c: string, k: number) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;
/** The movement names the map uses for people, answered by the animal's own. */
function aliases(c: Record<string, Clip>): Record<string, Clip> {
  const idle = c.idle, walk = c.walk ?? c.jump ?? idle, run = c.run ?? c.jump ?? walk;
  return { ...c, Idle_Loop: idle, Idle_LookAround_Loop: c.idle2 ?? idle, Walk_Loop: walk, Jog_Fwd_Loop: run, Crouch_Idle_Loop: c.low ?? idle, Crouch_Fwd_Loop: walk, Hit_Chest: c.hit ?? idle, Hit_Head: c.hit2 ?? c.hit ?? idle, Sword_Block: c.hit ?? idle, Death01: c.death ?? idle, Death02: c.death ?? idle, Bite: c.bite ?? c.jump ?? idle, Kick: c.kick ?? c.bite ?? idle, Graze: c.graze ?? idle };
}

export interface BeastModel { group: THREE.Group; height: number; wings: THREE.Object3D[]; head: [number, number, number]; seat: [number, number, number]; mover: Mover; moves: RigFigure['moves'] }
export const hasSpecies = (kind: string) => !!bases && kind in SPECIES;
export function buildBeast(kind: string, tint?: string, variant?: CreatureVariant, seed = 0, airborne = false): BeastModel | null {
  const raw = SPECIES[kind]; if (!raw || !bases?.[raw.base]) return null;
  const sp = raw.tinted ? raw.tinted(tint) : raw, look = seed ? (seed % 7) + 1 : 0; // eight builds per species are plenty
  const key = `${kind}|${tint ?? ''}|${variant ?? ''}|${look}`; let p = patterns.get(key);
  if (!p) { p = make(sp, variant, look); patterns.set(key, p); if (patterns.size > 60) patterns.delete(patterns.keys().next().value as string); }
  const bones = p.names.map((n) => { const b = new THREE.Bone(); b.name = n; return b; }), body = new THREE.Group(), P = p;
  bones.forEach((b, i) => { const up = P.parents[i], l = up < 0 ? P.bind[i].clone() : P.inverse[up].clone().multiply(P.bind[i]); l.decompose(b.position, b.quaternion, b.scale); (up < 0 ? body : bones[up]).add(b); });
  const skeleton = new THREE.Skeleton(bones, p.inverse.map((m) => m.clone()));
  for (const [g, m] of p.meshes) { const mesh = new THREE.SkinnedMesh(g, m); mesh.bind(skeleton, new THREE.Matrix4()); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; body.add(mesh); }
  const wings: THREE.Object3D[] = [];
  for (const h of p.hung) { const o = h.make(airborne), hold = new THREE.Group(); hold.applyMatrix4(P.inverse[h.bone]); hold.add(o); bones[h.bone].add(hold); o.traverse((x) => { if (x.userData.flapZ) { x.userData.amp = airborne ? 0.55 : 0.06; wings.push(x); } }); }
  body.scale.setScalar(p.scale); const group = new THREE.Group(); group.add(body);
  const grazes = !!sp.graze, moves: RigFigure['moves'] = { idle: grazes && seed % 3 === 0 ? 'Graze' : seed % 2 ? 'Idle_LookAround_Loop' : 'Idle_Loop', guard: 'Idle_Loop', walk: 'Walk_Loop', strike: ['Bite', 'Bite', 'Kick'], shoot: 'Bite', cast: 'Bite' };
  const mover = new Mover({ clips: p.clips, bodyAt: p.at0 } as never, bones, new THREE.Vector3().setFromMatrixPosition(p.bind[0]), p.hip0, moves.idle, new Map(), (seed % 97) / 97);
  group.updateMatrixWorld(true);
  const k = p.scale;
  return { group, height: p.height * k, wings, head: [p.head.x * k, p.head.y * k, p.head.z * k], seat: [0, p.seat.y * k, p.seat.z * k], mover, moves };
}
