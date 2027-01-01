/**
 * APEX 3.2 – the skeleton behind the figures: a man and a woman with 22 bones and 32 movements (idle, walk, sword, bow,
 * spells, hits, deaths, sneaking, the undead) from Quaternius' Universal Animation Library (CC0, quaternius.com), packed
 * by dev/build-figures.mjs. This module loads the file and moves skeletons; rigHero.ts dresses them.
 */
import * as THREE from 'three';

export const BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'] as const;
export type BoneName = (typeof BONES)[number];
export const boneIndex = (n: BoneName) => BONES.indexOf(n);
export interface RigBody { position: Float32Array; normal: Int8Array; joints: Uint8Array; weights: Uint8Array; index: Uint16Array; bind: THREE.Matrix4[]; hold: Record<'l' | 'r', THREE.Matrix4> }
export interface Clip { frames: number; duration: number; rot: Int16Array; hip: Float32Array }
interface Head { fps: number; bones: Array<{ name: string; parent: number }>; meshes: Record<string, Record<'position' | 'normal' | 'joints' | 'weights' | 'index', [number, number]> & { bind: number[][]; hold: Record<'l' | 'r', number[]> }>; clips: Record<string, { frames: number; duration: number; rot: [number, number]; hip: [number, number] }> }
export interface RigData { /** APEX 3.3 – animals: the body bone moves by its distance from here instead of by leg length */ bodyAt?: THREE.Vector3; parents: number[]; bodies: Record<'male' | 'female', RigBody>; clips: Record<string, Clip> }

export function parseRig(buf: ArrayBuffer): RigData {
  const v = new DataView(buf);
  if (String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)) !== 'APXF') throw new Error('Not a figure file');
  const n = v.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as Head, at = 8 + n;
  const arr = <T,>(C: new (b: ArrayBuffer, o: number, l: number) => T, [o, l]: [number, number]) => new C(buf, at + o, l);
  const bodies = Object.fromEntries(Object.entries(head.meshes).map(([k, m]) => [k, { position: arr(Float32Array, m.position), normal: arr(Int8Array, m.normal), joints: arr(Uint8Array, m.joints), weights: arr(Uint8Array, m.weights), index: arr(Uint16Array, m.index), bind: m.bind.map((x) => new THREE.Matrix4().fromArray(x)), hold: { l: new THREE.Matrix4().fromArray(m.hold.l), r: new THREE.Matrix4().fromArray(m.hold.r) } }]));
  return { parents: head.bones.map((b) => b.parent), bodies: bodies as RigData['bodies'], clips: Object.fromEntries(Object.entries(head.clips).map(([k, c]) => [k, { frames: c.frames, duration: c.duration, rot: arr(Int16Array, c.rot), hip: arr(Float32Array, c.hip) }])) };
}

let data: RigData | null = null, state: 'none' | 'loading' | 'done' = 'none';
const waiting = new Set<() => void>();
export const rigData = () => data;
/** For tests and tools: use this file. */
export const setRigData = (d: RigData | null) => { data = d; state = d ? 'done' : 'none'; };
/** Loads the figures once; `then` runs when they are there (never without the file – the simple figures stay). */
export function loadRig(then?: () => void): () => void {
  if (data) { then?.(); return () => undefined; }
  if (then) waiting.add(then);
  if (state === 'none' && typeof fetch === 'function' && typeof document !== 'undefined') {
    state = 'loading';
    void fetch(`${import.meta.env?.BASE_URL ?? '/'}models/figures.bin`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => { data = parseRig(b); for (const f of waiting) f(); }).catch(() => undefined).finally(() => { state = 'done'; waiting.clear(); });
  }
  return () => { if (then) waiting.delete(then); };
}

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), va = new THREE.Vector3();
/** One figure's movement: a loop underneath, single movements on top, soft changes between them. */
export class Mover {
  private loop: Clip; private loopName: string; private t = 0; private speed = 1;
  private once: { clip: Clip; t: number; speed: number; hold: boolean; out: number } | null = null;
  private fade: { q: THREE.Quaternion[]; hip: THREE.Vector3; t: number; dur: number } | null = null;
  /** `rest`: where the hip bone stands in the bind pose (own proportions), `hip0` in the file's; `lean`: extra turns per bone. */
  constructor(private rig: RigData, private bones: THREE.Bone[], private rest: THREE.Vector3, private hip0: number, idle: string, private lean: Map<number, THREE.Quaternion> = new Map(), phase = 0) {
    this.loopName = rig.clips[idle] ? idle : 'Idle_Loop'; this.loop = rig.clips[this.loopName]; this.t = (phase % 1) * this.loop.duration; this.apply();
  }
  get playing() { return !!this.once || (!!this.after && this.blow < 1); }
  /** APEX 3.9 – leads the arms after the recorded movement (long weapons in both hands, polePose.ts). */
  after: ((strike: number | null, n: number, weight: number) => void) | null = null;
  private blows = 0; private grip = 1; private blow = 1;
  /** The movement that repeats (standing, walking, sneaking …). */
  setLoop(name: string, speed = 1, fade = 0.22) { this.speed = speed; if (name === this.loopName || !this.rig.clips[name]) return; this.freeze(fade); this.loopName = name; this.loop = this.rig.clips[name]; this.t = 0; }
  /** A movement that plays once; `hold` stays in its last pose (falling). */
  play(name: string, o: { speed?: number; hold?: boolean; from?: number } = {}) { const c = this.rig.clips[name]; if (!c) return; this.freeze(0.1); this.once = { clip: c, t: (o.from ?? 0) * c.duration, speed: o.speed ?? 1, hold: !!o.hold, out: 0.22 }; this.onceName = name; if (/^(Sword|Punch)/.test(name) && name !== 'Sword_Block') { this.blows++; this.blow = 0; } }
  /** APEX 4.9 – 0 stands, 1 sits: hips down, thighs forward, shins straight down (there is no recorded clip for it). */
  sit = 0;
  private bend() {
    const P = this.rig.parents, hip = this.bones[0], world = (j: number): THREE.Quaternion => { const q = new THREE.Quaternion(); for (let i = j; i >= 0; i = P[i]) q.premultiply(this.bones[i].quaternion); return q; };
    hip.position.y -= this.rest.y * 0.46 * this.sit; const turn = (x: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), x), w0 = world(0);
    for (const thigh of [14, 18]) { const r = turn(-1.5 * this.sit), a = w0.clone().invert().multiply(r).multiply(w0); this.bones[thigh].quaternion.premultiply(a); const w1 = world(thigh), c = w1.clone().invert().multiply(turn(1.5 * this.sit)).multiply(w1); this.bones[thigh + 1].quaternion.premultiply(c); }
  }
  private onceName = '';
  private freeze(dur: number) { this.fade = { q: this.bones.map((b) => b.quaternion.clone()), hip: this.bones[0].position.clone(), t: 0, dur }; }
  update(dt: number) {
    this.t = (this.t + dt * this.speed) % this.loop.duration;
    if (this.once) { this.once.t += dt * this.once.speed; if (this.once.t >= this.once.clip.duration - (this.once.hold ? 0 : this.once.out)) { if (this.once.hold) this.once.t = this.once.clip.duration; else { this.freeze(this.once.out); this.once = null; } } }
    if (this.fade) { this.fade.t += dt; if (this.fade.t >= this.fade.dur) this.fade = null; }
    this.apply(); if (this.sit > 0.001 && this.bones.length === 22) this.bend(); this.lead(dt);
  }
  /** Both hands on the pole – not while falling, casting, throwing or drinking. */
  lead(dt = 1) {
    if (!this.after) return; const free = !!this.once && !/^(Sword|Punch|Hit)/.test(this.onceName); if (free) this.blow = 1;
    // a blow with a long pole takes its time, longer than the recorded cut
    this.blow = Math.min(1, this.blow + dt / 0.72); this.grip += Math.max(-dt * 7, Math.min(dt * 5, (free ? 0 : 1) - this.grip)); this.after(this.blow < 1 ? this.blow : null, this.blows, this.grip * this.grip * (3 - 2 * this.grip));
  }
  private apply() {
    const c = this.once?.clip ?? this.loop, t = this.once ? this.once.t : this.t, f = Math.min(c.frames - 1.0001, (t / c.duration) * (c.frames - 1)), i = Math.max(0, Math.floor(f)), k = f - i, n = this.bones.length, a = i * n * 4, b = (i + 1) * n * 4;
    const mix = this.fade ? Math.min(1, this.fade.t / this.fade.dur) : 1, e = mix * mix * (3 - 2 * mix);
    for (let j = 0; j < n; j++) {
      qa.fromArray(c.rot as unknown as number[], a + j * 4).normalize(); qb.fromArray(c.rot as unknown as number[], b + j * 4).normalize(); qa.slerp(qb, k);
      const l = this.lean.get(j); if (l) qa.multiply(l);
      if (this.fade) { qb.copy(this.fade.q[j]).slerp(qa, e); this.bones[j].quaternion.copy(qb); } else this.bones[j].quaternion.copy(qa);
    }
    // the hip goes up and down with the step, scaled to this figure's legs (sideways steps of the clip are left out)
    const s = this.rest.y / this.hip0, y = (c.hip[i * 3 + 1] + (c.hip[(i + 1) * 3 + 1] - c.hip[i * 3 + 1]) * k) * s, x = (c.hip[i * 3] + (c.hip[(i + 1) * 3] - c.hip[i * 3]) * k) * s, z = (c.hip[i * 3 + 2] + (c.hip[(i + 1) * 3 + 2] - c.hip[i * 3 + 2]) * k) * s;
    va.set(x, y, z); const o = this.rig.bodyAt; if (o) va.divideScalar(s || 1).sub(o).add(this.rest); if (this.fade) va.lerpVectors(this.fade.hip, va.clone(), e); this.bones[0].position.copy(va);
  }
}
