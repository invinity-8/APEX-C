/**
 * APEX 3.2 – figures with a real body that moves: the man or woman of figureRig.ts, shaped by ancestry, build and the
 * player's proportions, dressed from the FigureLook. Clothes are the body's own surface, cut cleanly (neckline, cuffs,
 * hems) and pushed out; robes, coats, skirts and cloaks are cloth hung on the bones; heads, hair, hats and weapons come
 * from hero3d.ts / gear3d.ts. Everything of one material is one mesh. Old looks stay valid.
 */
import * as THREE from 'three';
import type { BeastHead, FigureLook } from '../../game/figure';
import { polePose, poleOf } from './polePose';
import type { OutfitPart } from '../../game/outfit';
import { beastsReady, borrow, type BaseId } from './beastRig';
import { BONES, Mover, boneIndex, rigData, type BoneName, type RigBody } from './figureRig';
import { heroParts, type HeroParts, type LowPolyFigure } from './hero3d';
import { wing } from './creatures3d';
import { blob, claw, mixHex, skin, tone, tube } from './kit3d';

/** Units of the map per metre of the rig: a person of 1.8 m is as tall as the figures were. */
const UNIT = 1.1;
type Acc = { pos: number[]; nor: number[]; uv: number[]; ji: number[]; jw: number[] };
type V = { p: THREE.Vector3; n: THREE.Vector3; j: number[]; w: number[]; arm: number; leg: number; y: number };
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const seg = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => { const d = b.clone().sub(a); return p.clone().sub(a).dot(d) / d.lengthSq(); };

/** Which looks can use the moving body (bones only, riders and the like keep the older figures). */
/** APEX 3.3 – the head of an animal in human size (its own model, beastRig.ts). */
const HEADS: Record<BeastHead, [base: BaseId, size: number, part: RegExp]> = { wolf: ['wolf', 1.3, /^(Head|Neck3|Neck2|Ear)/], hyena: ['wolf', 1.22, /^(Head|Neck3|Ear)/], rat: ['fox', 1.2, /^(Head|Neck3|Ear)/], boar: ['pig', 1.05, /^Head/], tiger: ['husky', 1.12, /^(Head|Neck3|Ear)/], bear: ['wolf', 1.42, /^(Head|Neck3|Neck2)/], bull: ['bull', 0.95, /^(Head|Neck3)/], goat: ['deer', 0.95, /^(Head|Neck3|Ear)/], lizard: ['raptor', 1.5, /^(Head|Neck)/], stag: ['stag', 0.85, /^(Head|Neck3)/] };
function beastHead(kind: BeastHead, fur: string): THREE.Group | null {
  const [base, size, part] = HEADS[kind], light = mixHex(fur, '#efe4cc', 0.45), dark = tone(fur, 0.5);
  const h = borrow(base, part, (s, c) => (s === 'main' ? skin(fur, { surface: kind === 'lizard' ? 'scales' : 'fur', rough: 0.95 }) : s === 'light' ? skin(light, { surface: kind === 'lizard' ? 'scales' : 'fur', rough: 0.95 }) : s === 'dark' || s === 'hair' ? skin(dark, { surface: 'fur', rough: 0.95 }) : s === 'eye' ? skin(kind === 'boar' ? '#1a120c' : '#e0a030', { rough: 0.2, glow: kind === 'wolf' ? 0.5 : 0 }) : s === 'nose' ? skin('#1c1512', { rough: 0.45 }) : skin(c, { rough: 0.6 })), size); if (!h) return null;
  if (kind === 'tiger' || kind === 'hyena') h.obj.scale.set(1.15, 1.05, 0.82); if (kind === 'bear') h.obj.scale.set(1.25, 1.1, 0.78);
  const g = new THREE.Group(); g.add(h.obj);
  // APEX 3.4 – the borrowed head is open where its own neck went on: a skull behind it, a throat and (furry ones) a mane close it
  const bx = new THREE.Box3().setFromObject(h.obj), w = bx.max.x - bx.min.x, t = bx.max.y - bx.min.y, scaly = kind === 'lizard', fine = { surface: scaly ? 'scales' as const : 'fur' as const, rough: 0.95 };
  const hide = skin(fur, fine), r = Math.min(w, t) * 0.36, y = bx.min.y + t * 0.42, z = bx.min.z + r * 0.72;
  blob(g, [r * 1.02, r * 1.12, r * 1.05], hide, [0, y, z]);
  tube(g, [[0, y, z - r * 0.1], [0, y - t * 0.3, z - r * 0.25], [0, bx.min.y - 0.035, Math.min(z, 0.02) - r * 0.2]], (u) => r * (0.92 + u * 0.12), hide, { sides: 14, steps: 8 });
  if (!scaly && kind !== 'rat') { const ruff = skin(tone(fur, 0.72), fine); for (let row = 0; row < 3; row++) for (let i = 0; i < 9; i++) { const a = Math.PI * (0.06 + (i / 8) * 0.88); claw(g, [Math.cos(a) * r * 0.84, y - row * r * 0.42 + Math.sin(a) * r * (0.72 - row * 0.12), z - r * (0.25 + row * 0.2)], [Math.cos(a) * 0.55, 0.12 - row * 0.3 + Math.sin(a) * 0.3, -1], r * 0.95, r * 0.26, ruff, 0.5); } }
  return g;
}
export const canRig = (look: FigureLook) => !!rigData() && look.body !== 'skeleton' && (!look.mount || look.mount === 'none');

export interface RigFigure extends LowPolyFigure { mover: Mover; /** movements for this figure's weapon */ moves: { idle: string; guard: string; walk: string; strike: string[]; shoot: string; cast: string } }

/** What is the same for everybody with this look (kept, so a wound does not mean sewing all clothes again). */
interface Pattern { meshes: Array<[THREE.BufferGeometry, THREE.Material]>; bind: THREE.Matrix4[]; inverse: THREE.Matrix4[]; scale: number; height: number; headUp: number; pelvis0: number; hold: Record<'l' | 'r', THREE.Matrix4> }
const patterns = new Map<string, Pattern>(); const KEEP = 48;

export function buildRigHero(look: FigureLook, seed = 0): RigFigure {
  const key = JSON.stringify(look) + (look.beast ? beastsReady() : ''); let p = patterns.get(key);
  if (p) patterns.delete(key); else p = sew(look);
  patterns.set(key, p); if (patterns.size > KEEP) patterns.delete(patterns.keys().next().value as string);
  const rig = rigData()!, bones = BONES.map((n) => { const b = new THREE.Bone(); b.name = n; return b; }), body = new THREE.Group();
  bones.forEach((b, i) => { const up = rig.parents[i], l = up < 0 ? p.bind[i].clone() : p.inverse[up].clone().multiply(p.bind[i]); l.decompose(b.position, b.quaternion, b.scale); (up < 0 ? body : bones[up]).add(b); });
  const skeleton = new THREE.Skeleton(bones, p.inverse.map((m) => m.clone()));
  for (const [g, m] of p.meshes) { const mesh = new THREE.SkinnedMesh(g, m); mesh.bind(skeleton, new THREE.Matrix4()); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; body.add(mesh); }
  body.scale.setScalar(p.scale);
  const group = new THREE.Group(); group.add(body);
  const moves = movesFor(look, seed), mover = new Mover(rig, bones, new THREE.Vector3().setFromMatrixPosition(p.bind[0]), p.pelvis0, moves.idle, new Map(), (Math.abs(seed) % 97) / 97);
  group.updateMatrixWorld(true);
  const pole = look.body === 'zombie' ? null : poleOf(look.main, look.off); if (pole) { mover.after = polePose(pole, bones, body, p.hold); mover.lead(); }
  const head = new THREE.Object3D(); head.position.set(0, p.headUp, 0); bones[boneIndex('Head')].add(head);
  return { group, height: p.height, head, mover, moves };
}

/** How somebody stands and fights, by what is in the hands. */
function movesFor(look: FigureLook, seed: number): RigFigure['moves'] {
  const shield = ['towershield', 'roundshield', 'kiteshield', 'buckler'].includes(look.off), heavy = ['greatsword', 'greataxe', 'warhammer', 'halberd', 'scythe'].includes(look.main), magic = ['staff', 'wand'].includes(look.main) || look.off === 'orb' || look.off === 'book', none = look.main === 'none', archer = look.main === 'bow';
  if (look.body === 'zombie') return { idle: 'Zombie_Idle_Loop', guard: 'Zombie_Idle_Loop', walk: 'Zombie_Walk_Fwd_Loop', strike: ['Zombie_Scratch'], shoot: 'OverhandThrow', cast: 'Spell_Simple_Shoot' };
  return { idle: look.main === 'torch' || look.main === 'staff' ? 'Idle_Torch_Loop' : ['Idle_Loop', 'Idle_LookAround_Loop', 'Idle_Loop'][Math.floor(Math.abs(seed)) % 3], guard: archer || none ? 'Idle_Loop' : shield ? 'Idle_Shield_Loop' : look.main === 'staff' ? 'Idle_Torch_Loop' : magic ? 'Idle_LookAround_Loop' : 'Sword_Idle', walk: 'Walk_Loop',
    strike: none ? ['Punch_Cross'] : heavy ? ['Sword_Heavy_A', 'Sword_Attack'] : ['Sword_Regular_A', 'Sword_Regular_B', 'Sword_Attack'], shoot: archer ? 'Bow_Shoot' : magic ? 'Spell_Simple_Shoot' : 'OverhandThrow', cast: 'Spell_Simple_Shoot' };
}

type Mats = Record<'metal' | 'metalD' | 'trim' | 'leather' | 'leatherD' | 'cloth' | 'glow', THREE.Material>;
/** APEX 3.8 – one shoulder of a pair: bowls, lames, spikes, scales, pelts, mantles – cut and size by the item. */
function shoulderPiece(g: THREE.Group, side: number, kind: FigureLook['shoulders'], s: OutfitPart, m: Mats, k: number, shell: (m: THREE.Material, r: number, dy: number, dx: number, flat?: number) => void) {
  const rim = (r: number, dy: number, dx: number) => { const o = new THREE.Mesh(new THREE.TorusGeometry(r * 1.05, 0.0075, 6, 26), m.trim); o.rotation.order = 'ZYX'; o.rotation.set(Math.PI / 2, 0, -side * 0.55); o.position.set(side * dx, dy, 0); g.add(o); };
  if (s.make === 'fur' || kind === 'fur') { const f = skin(tone(s.cloth, 0.8), { surface: 'fur', rough: 0.95 }); shell(f, 0.135 * k, -0.015, 0, 0.8); for (let i = 0; i < 7; i++) { const a = (i / 6 - 0.5) * 2.6; claw(g, [side * (0.09 + Math.cos(a) * 0.03) * k, -0.03, Math.sin(a) * 0.11 * k], [side * 0.7, -0.9, Math.sin(a) * 0.4], 0.075 * k, 0.026, f, 0.2); } if (s.fine) rim(0.05, 0.075, 0.01); return; }
  if (s.make === 'cloth') { shell(m.cloth, 0.122 * k, 0, 0.0, 0.62); shell(m.cloth, 0.132 * k, -0.035, 0.02, 0.5); rim(0.128 * k, -0.034, 0.02); if (s.fine) { const o = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), m.glow); o.position.set(side * 0.05, 0.09 * k, 0.03); g.add(o); } return; }
  if (s.make === 'leather') { shell(m.leather, 0.112 * k, 0, 0.01); shell(m.leatherD, 0.112 * k, -0.035, 0.035); if (s.cut % 2) shell(m.leather, 0.108 * k, -0.068, 0.058); for (let i = 0; i < 4; i++) blob(g, [0.009, 0.009, 0.009], m.trim, [side * 0.075 * k, 0.045 * k, (i - 1.5) * 0.045]); return; }
  if (s.make === 'scale') { for (let r = 0; r < 4; r++) shell(r % 2 ? m.metalD : m.metal, (0.118 - r * 0.004) * k, -r * 0.027, r * 0.02, 0.72); rim(0.112 * k, -0.082, 0.062); return; }
  const lames = 1 + (s.cut % 3); shell(m.metal, 0.12 * k, 0, 0, s.cut > 2 ? 0.95 : 0.78); for (let i = 1; i <= lames; i++) shell(i % 2 ? m.metalD : m.metal, (0.12 - i * 0.008) * k, -i * 0.034, i * 0.028); rim((0.119 - lames * 0.008) * k, -lames * 0.034 - 0.004, lames * 0.028); if (s.fine || s.cut === 1) rim(0.119 * k, -0.002, 0);
  if (kind === 'spiked') for (let i = 0; i < 1 + (s.cut % 3); i++) claw(g, [side * (0.03 + i * 0.045) * k, (0.095 - i * 0.025) * k, 0], [side * (0.35 + i * 0.35), 1, 0], (0.15 - i * 0.03) * k, 0.024, m.trim, 0.1);
  if (s.cut === 4 || s.fine === 2) { const o = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.014, 16), m.glow); o.rotation.set(Math.PI / 2 - 0.35, 0, -side * 0.4); o.position.set(side * 0.055 * k, 0.045 * k, 0.092 * k); g.add(o); }
  if (s.cut === 5) { const o = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.085, 18, 1, true, side > 0 ? -0.4 : 2.3, 1.7), m.metal); (o.material as THREE.Material).side = THREE.DoubleSide; o.position.set(-side * 0.02, 0.1 * k, 0); g.add(o); }
}
function sew(look: FigureLook): Pattern {
  const rig = rigData()!, H = heroParts(look), src: RigBody = rig.bodies[H.fem ? 'female' : 'male'];
  const { anc, build } = H, fit = look.outfit, mats = { ...H.mats }, shp = look.shape ?? {}, armoured = ['chain', 'scale', 'plate'].includes(look.torso);
  const at0 = (n: BoneName) => new THREE.Vector3().setFromMatrixPosition(src.bind[boneIndex(n)]);

  // APEX 3.8 – every worn item in its own metal, leather and trim (game/outfit.ts)
  const ore = (c: string, fine = 0) => skin(c, { surface: 'metal', metal: 0.72, rough: 0.52 - fine * 0.12 }), hide = (c: string) => skin(c, { surface: 'leather', rough: 0.72 }), weave = (c: string) => skin(c, { surface: 'cloth', rough: 0.85 });
  const own = (o: OutfitPart) => ({ metal: ore(o.metal, o.fine), metalD: ore(tone(o.metal, 0.62), o.fine), trim: ore(o.fine ? o.trim : tone(o.trim, 0.7), o.fine), leather: hide(o.make === 'leather' ? o.cloth : tone(o.cloth, 0.7)), leatherD: hide(tone(o.cloth, 0.55)), cloth: weave(o.cloth), glow: o.fine === 2 ? skin(o.trim, { glow: 1.1 }) : ore(o.trim, 1) });
  const suit = fit?.chest && own(fit.chest), pads = fit?.shoulders && own(fit.shoulders), hands = fit?.gloves && own(fit.gloves), feet = fit?.boots && own(fit.boots), girdle = fit?.belt && own(fit.belt), cape = fit?.cloak && own(fit.cloak);
  if (suit) { mats.metal = suit.metal; mats.metalD = suit.metalD; mats.leather = suit.leather; mats.leatherD = suit.leatherD; if (fit!.chest!.make === 'mail') mats.chain = skin(fit!.chest!.metal, { surface: 'chain', metal: 0.6, rough: 0.55 }); if (fit!.chest!.make === 'scale') mats.scale = skin(fit!.chest!.metal, { surface: 'scales', metal: 0.6, rough: 0.5 }); }
  if (feet && look.boots !== 'armored') mats.boot = feet.leather;

  // ---------------------------------------------------------------- the body's shape
  const wide = anc.w * build.w * (1 + (shp.mass ?? 0) * 0.12), deep = 1 + (wide - 1) * 0.75 + build.belly * 1.6, legK = anc.leg * build.leg * (1 + (shp.legs ?? 0) * 0.07);
  const armK = Math.sqrt(anc.limb) * build.arm ** 0.7 * (1 + (shp.mass ?? 0) * 0.1), thighK = anc.limb ** 0.6 * Math.sqrt(build.w) * (1 + (shp.mass ?? 0) * 0.07), shoulder = 1 + (shp.shoulders ?? 0) * 0.1 + (build.delt ? 0.05 : 0);
  const hip = at0('thigh_l').y, chest = at0('spine_03'), neck = at0('neck_01'), pelvis = at0('pelvis');
  const J = { sl: at0('upperarm_l'), el: at0('lowerarm_l'), hl: at0('hand_l'), sr: at0('upperarm_r'), er: at0('lowerarm_r'), hr: at0('hand_r'), tl: at0('thigh_l'), cl: at0('calf_l'), fl: at0('foot_l'), tr: at0('thigh_r'), cr: at0('calf_r'), fr: at0('foot_r') };
  const legs = (y: number) => (y < hip ? y * legK : y + hip * (legK - 1));
  /** Torso: wider and deeper round the spine, a belly in front. */
  const torso = (p: THREE.Vector3) => { const up = smooth(hip - 0.1, chest.y, p.y), sx = 1 + (wide * (1 + (shoulder - 1) * up) - 1) * (p.y > neck.y + 0.02 ? 0.35 : 1), belly = build.belly * 1.7 * Math.exp(-(((p.y - pelvis.y - 0.1) / 0.14) ** 2)); const z0 = 0.0; return new THREE.Vector3(p.x * sx, legs(p.y), z0 + (p.z - z0) * deep + (p.z > 0 ? belly : belly * 0.2)); };
  const moveBy = (j: THREE.Vector3, p: THREE.Vector3) => { const d = torso(j).sub(j); return p.clone().add(d); };
  const round = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, k: number) => { const t = Math.max(0, Math.min(1, seg(p, a, b))), c = a.clone().lerp(b, t); return c.add(p.clone().sub(c).multiplyScalar(k)); };
  /** Moves a point of the bind pose; `aw`/`lw`: how much it belongs to an arm / leg. */
  const shape = (p: THREE.Vector3, aw: number, lw: number) => {
    const L = p.x > 0, out = torso(p);
    if (aw > 0) { const s = L ? J.sl : J.sr, e = L ? J.el : J.er, h = L ? J.hl : J.hr; const onHand = Math.abs(p.x) > Math.abs(h.x); const q = moveBy(s, onHand ? h.clone().add(p.clone().sub(h).multiplyScalar(Math.sqrt(anc.limb))) : Math.abs(p.x) < Math.abs(e.x) ? round(p, s, e, armK) : round(p, e, h, armK)); out.lerp(q, aw); }
    if (lw > 0) { const t = L ? J.tl : J.tr, c = L ? J.cl : J.cr, f = L ? J.fl : J.fr; const q = p.y > c.y ? round(p, t, c, thighK) : p.y > f.y ? round(p, c, f, thighK) : p.clone(); const dx = t.x * (Math.min(1.25, wide) - 1); out.lerp(new THREE.Vector3(q.x + dx, legs(q.y), q.z), lw); }
    return out;
  };
  const armBones = new Set(['upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r'].map((n) => boneIndex(n as BoneName))), legBones = new Set(['thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'].map((n) => boneIndex(n as BoneName)));
  const bind = src.bind.map((m, i) => { const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); m.decompose(p, q, s); return new THREE.Matrix4().compose(shape(p, armBones.has(i) ? 1 : 0, legBones.has(i) ? 1 : 0), q, new THREE.Vector3(1, 1, 1)); });
  const pos = (n: BoneName) => new THREE.Vector3().setFromMatrixPosition(bind[boneIndex(n)]);

  const count = src.position.length / 3, verts: V[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const p = new THREE.Vector3().fromArray(src.position, i * 3), n = new THREE.Vector3().fromArray(src.normal as unknown as number[], i * 3).normalize(), j: number[] = [], w: number[] = []; let aw = 0, lw = 0, tot = 0;
    for (let k = 0; k < 4; k++) { const b = src.joints[i * 4 + k], x = src.weights[i * 4 + k] / 255; j.push(b); w.push(x); tot += x; if (armBones.has(b)) aw += x; if (legBones.has(b)) lw += x; }
    aw /= tot; lw /= tot; for (let k = 0; k < 4; k++) w[k] /= tot;
    const L = p.x > 0, s = L ? J.sl : J.sr, e = L ? J.el : J.er, h = L ? J.hl : J.hr, t = L ? J.tl : J.tr, c = L ? J.cl : J.cr, f = L ? J.fl : J.fr;
    // along the arm: 0 shoulder, 1 elbow, 2 wrist, 3 finger tips; along the leg: 0 hip, 1 knee, 2 ankle, 3 sole
    const arm = aw < 0.35 ? -1 + aw : Math.abs(p.x) < Math.abs(e.x) ? seg(p, s, e) : Math.abs(p.x) < Math.abs(h.x) ? 1 + seg(p, e, h) : 2 + Math.min(1, (Math.abs(p.x) - Math.abs(h.x)) / 0.18);
    const leg = p.y > hip + 0.06 ? -1 : p.y > c.y ? (t.y - p.y) / (t.y - c.y) : p.y > f.y ? 1 + (c.y - p.y) / (c.y - f.y) : 2 + (f.y - p.y) / f.y;
    verts[i] = { p: shape(p, aw, lw), n, j, w, arm, leg, y: p.y };
  }

  // ---------------------------------------------------------------- collecting geometry per material
  const accs = new Map<THREE.Material, Acc>();
  const acc = (m: THREE.Material) => { let a = accs.get(m); if (!a) { a = { pos: [], nor: [], uv: [], ji: [], jw: [] }; accs.set(m, a); } return a; };
  const push = (a: Acc, v: V, up: number) => { a.pos.push(v.p.x + v.n.x * up, v.p.y + v.n.y * up, v.p.z + v.n.z * up); a.nor.push(v.n.x, v.n.y, v.n.z); a.uv.push(v.p.x * 2, v.p.y * 2); a.ji.push(...v.j); a.jw.push(...v.w); };
  const between = (a: V, b: V, t: number): V => { const m = new Map<number, number>(); a.j.forEach((j, i) => m.set(j, (m.get(j) ?? 0) + a.w[i] * (1 - t))); b.j.forEach((j, i) => m.set(j, (m.get(j) ?? 0) + b.w[i] * t)); const top = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4), s = top.reduce((q, x) => q + x[1], 0); while (top.length < 4) top.push([0, 0]); return { p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), j: top.map((x) => x[0]), w: top.map((x) => x[1] / s), arm: a.arm + (b.arm - a.arm) * t, leg: a.leg + (b.leg - a.leg) * t, y: a.y + (b.y - a.y) * t }; };
  /** The part of the body where `keep` > 0, cut exactly there, pushed out by `up`; the cut edge gets a rolled rim. */
  const layer = (m: THREE.Material, up: number | ((v: V) => number), keep: (v: V) => number) => {
    const a = acc(m), lift = typeof up === 'number' ? () => up : up, f = verts.map(keep);
    for (let i = 0; i < src.index.length; i += 3) {
      const t = [src.index[i], src.index[i + 1], src.index[i + 2]], s = t.map((x) => f[x]);
      if (s.every((x) => x <= 0)) continue;
      if (s.every((x) => x > 0)) { for (const x of t) push(a, verts[x], lift(verts[x])); continue; }
      const poly: V[] = [], cut: V[] = [];
      for (let k = 0; k < 3; k++) { const A = verts[t[k]], B = verts[t[(k + 1) % 3]], x = s[k], y = s[(k + 1) % 3]; if (x > 0) poly.push(A); if (x > 0 !== y > 0) { const c = between(A, B, x / (x - y)); poly.push(c); cut.push(c); } }
      for (let k = 1; k < poly.length - 1; k++) for (const v of [poly[0], poly[k], poly[k + 1]]) push(a, v, lift(v));
      // the edge folds in to the body: cloth has a thickness
      if (cut.length === 2) { const [c, d] = cut, hc = lift(c), hd = lift(d); for (const [v, h] of [[c, hc], [d, hd], [c, 0], [d, hd], [d, 0], [c, 0]] as Array<[V, number]>) push(a, v, h); for (const [v, h] of [[d, hd], [c, hc], [c, 0], [d, hd], [c, 0], [d, 0]] as Array<[V, number]>) push(a, v, h); }
    }
  };
  /** Any object fixed to one bone, given in the bind pose's space. */
  const fix = (o: THREE.Object3D, bone: BoneName) => {
    o.updateMatrixWorld(true); const b = boneIndex(bone), v = new THREE.Vector3(), nm = new THREE.Matrix3();
    o.traverse((x) => { const m = x as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return; const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; if (!g.attributes.normal) g.computeVertexNormals(); const a = acc(m.material), P = g.attributes.position, N = g.attributes.normal; nm.getNormalMatrix(m.matrixWorld); const flip = m.matrixWorld.determinant() < 0, order = flip ? [0, 2, 1] : [0, 1, 2]; for (let i = 0; i < P.count; i += 3) for (const k of order) { v.fromBufferAttribute(P, i + k).applyMatrix4(m.matrixWorld); a.pos.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i + k).applyMatrix3(nm).normalize(); a.nor.push(v.x, v.y, v.z); a.uv.push(0, 0); a.ji.push(b, 0, 0, 0); a.jw.push(1, 0, 0, 0); } m.geometry.dispose(); });
  };

  /** Six cuts of a breastplate: smooth, ridged, banded, muscled, quilted with plates, with a crest – half plates with bare hips. */
  const breastplate = () => {
    const c = fit!.chest!, low = look.legs === 'greaves' ? hem + 0.02 : waist - 0.04, on = all(collar(neckline - 0.02), body, down(low), cuff(0.05)), m = suit!, mid = (v: V) => Math.abs(v.p.x), y01 = (v: V) => (v.y - waist) / (neckline - waist);
    layer(m.metal, (v) => { const f = v.p.z > 0 ? 1 : 0.4; switch (c.cut) { case 1: return 0.027 + Math.max(0, 1 - mid(v) / 0.05) * 0.022 * f; case 2: return 0.026 + ((((v.y - waist) / 0.062) % 1) + 1) % 1 * 0.013; case 3: return 0.026 + (Math.exp(-(((mid(v) - 0.075) / 0.05) ** 2) - (((y01(v) - 0.62) / 0.16) ** 2)) * 0.02 + (y01(v) < 0.4 ? Math.max(0, Math.cos(v.y * 90)) * Math.max(0, 1 - mid(v) / 0.09) * 0.006 : 0)) * f; case 4: return 0.026 + (Math.abs(((v.p.x * 14) % 1 + 1) % 1 - 0.5) < 0.42 ? 0.008 : 0); case 5: return 0.027 + Math.max(0, 1 - Math.abs(mid(v) - 0.05 - y01(v) * 0.07) / 0.02) * 0.012 * f; default: return 0.028; } }, on);
    layer(m.metalD, 0.034, all(collar(neckline + 0.02), down(neckline - 0.03), (v) => (v.arm >= 0 ? -1 : 1)));
    if (c.cut !== 2) layer(c.fine ? m.trim : m.metalD, 0.036, (v) => (v.arm >= 0 ? -1 : 0.012 - Math.abs(v.y - low - 0.012)));
    if (c.fine || c.cut === 5) crest = m.glow;
  };
  let crest: THREE.Material | null = null;
  // ---------------------------------------------------------------- clothes
  const neckZ = neck.z;
  const waist = at0('spine_01').y + 0.03, neckline = neck.y - 0.01, hem = hip - 0.02, cuff = (c: number) => (v: V) => (v.arm < 0 ? 1 : c - v.arm), down = (y: number) => (v: V) => v.y - y, 
    // (never higher than the throat: the body's own chin must not wear the shirt)
    // below this height – or outside the column of the neck (the slope of the shoulders is covered)
    collar = (y: number) => (v: V) => v.y > neck.y + 0.052 && v.p.z > neckZ + 0.02 ? Math.min(y - v.y, neck.y + 0.052 - v.y) : Math.max(y - v.y, v.arm > -0.4 || v.y < neck.y - 0.06 ? 0.05 : Math.hypot(v.p.x, (v.p.z - neckZ) * 0.85) - (y < neck.y - 0.02 ? 0.105 : 0.082));
  const all = (...f: Array<(v: V) => number>) => (v: V) => Math.min(...f.map((g) => g(v) ));
  const body = (v: V) => (v.leg >= 0 && v.y < hip - 0.1 ? -1 : 1);
  const robe = ['robe', 'cultrobe', 'dress'].includes(look.torso), bare = look.torso === 'bare', plate = look.torso === 'plate';
  // APEX 3.3 – the neck, but not the body's own jaw: it stood in front of the sculpted face and hid mouth and chin
  layer(mats.skin, 0, (v) => (v.y < neck.y + 0.045 || v.p.z < neckZ + 0.01 ? 1 : 0.062 - Math.hypot(v.p.x, (v.p.z - neckZ - 0.012) * 0.95)));
  // legs
  const bareLegs = mats.leg === mats.skin;
  if (!bareLegs) layer(mats.leg, 0.007, (v) => (v.arm >= 0 ? -1 : Math.min(waist + 0.02 - v.y, 2.05 - v.leg)));
  else layer(mats.leather, 0.006, (v) => (v.arm >= 0 ? -1 : Math.min(waist - v.y, 0.28 - v.leg)));
  if (look.legs === 'greaves' && !fit) layer(mats.metal, 0.02, (v) => Math.min(v.leg - 1.08, 1.93 - v.leg));
  // a suit of plate guards the thighs; the shins are the boots' business
  if (look.legs === 'greaves' && fit) { layer(mats.metal, 0.018, (v) => (v.arm >= 0 ? -1 : Math.min(v.leg - 0.24, 0.86 - v.leg))); layer(suit!.trim, 0.023, (v) => (v.arm >= 0 ? -1 : 0.025 - Math.abs(v.leg - 0.84))); }
  // feet
  if (look.boots !== 'bare') {
    const top = { boots: 1.52, tall: 1.12 + (fit?.boots ? (fit.boots.cut % 3) * 0.12 : 0), armored: 1.1, sandals: 2.25, wraps: 1.45, bare: 9 }[look.boots];
    if (feet && look.boots === 'armored') { const bands = fit!.boots!.cut % 2; layer(feet.metal, (v) => 0.032 + (bands ? (((v.leg * 9) % 1) + 1) % 1 * 0.008 : v.p.z > 0.02 && Math.abs(v.leg - 1.5) < 0.4 ? 0.006 : 0), (v) => Math.min(v.leg - 1.08, 1.95 - v.leg)); layer(feet.metalD, 0.02, (v) => v.leg - 2.02); layer(feet.trim, 0.042, (v) => 0.03 - Math.abs(v.leg - 1.12)); }
    else if (feet && look.boots === 'tall') { layer(feet.leatherD, 0.036, (v) => 0.05 - Math.abs(v.leg - top - 0.05)); if (fit!.boots!.make !== 'cloth') layer(fit!.boots!.fine ? feet.trim : feet.leatherD, 0.033, (v) => 0.02 - Math.abs(v.leg - 1.72)); }
    layer(look.boots === 'armored' && feet ? feet.leatherD : look.boots === 'wraps' ? mats.boot : look.boots === 'sandals' ? mats.leatherD : mats.boot, (v) => (v.leg > 2 ? 0.012 : 0.016 + smooth(top + 0.16, top, v.leg) * 0.012), (v) => v.leg - top);
  }
  // upper body
  if (!bare) {
    const sleeves = mats.sleeve === mats.skin ? 0.12 : robe || look.torso === 'coat' ? 1.92 : mats.fore === mats.skin ? 0.72 : 1.9, guard = fit?.gloves && fit.gloves.make !== 'cloth' ? (fit.gloves.make === 'leather' ? 1.6 : 1.42) : 9;
    const loose = robe ? 0.022 : look.torso === 'coat' ? 0.018 : 0.011;
    layer(mats.torso, (v) => loose + (v.arm > 1 && (robe || look.torso === 'coat') ? (v.arm - 1) * 0.022 : 0), all(collar(look.torso === 'vest' || look.torso === 'dress' ? neckline - 0.05 : neckline), body, down(hem), cuff(Math.min(sleeves, guard))));
    if (look.torso === 'chain') layer(mats.chain, 0.022, all(collar(neckline + 0.01), body, down(hip - 0.06), cuff(0.62)));
    if (look.torso === 'scale') layer(mats.scale, 0.024, all(collar(neckline), body, down(hip - 0.05), cuff(0.4)));
    if (look.torso === 'leather' || look.torso === 'studded') { layer(mats.leather, 0.02, all(collar(neckline - 0.03), body, down(waist - 0.05), cuff(0.02))); layer(mats.leatherD, 0.026, all(collar(waist + 0.06), down(waist + 0.035), (v) => (v.arm >= 0 ? -1 : 1))); }
    if (plate && fit) breastplate();
    else if (plate) { const ring = (v: V) => 0.026 + ((((v.y - waist) / 0.062) % 1) + 1) % 1 * 0.012; layer(mats.metal, ring, all(collar(neckline - 0.02), body, down(waist - 0.06), cuff(0.05))); layer(mats.metalD, 0.03, all(collar(neckline + 0.02), down(neckline - 0.035), (v) => (v.arm >= 0 ? -1 : 1))); }
    if (look.torso === 'vest') layer(mats.prim, 0.02, (v) => Math.min(neckline - 0.02 - v.y, v.y - waist + 0.06, 0.06 - v.arm, v.arm >= 0.06 ? -1 : v.p.z > 0.02 ? Math.abs(v.p.x) - 0.045 : 1));
    if (look.torso === 'furs') layer(mats.fur, (v) => 0.034 + Math.sin(v.p.x * 90) * Math.sin(v.y * 80) * 0.008, all(collar(neckline + 0.03), down(chest.y - 0.02 + 0), cuff(0.28)));
    if (look.torso === 'apron') layer(mats.leather, 0.02, (v) => Math.min(chest.y + 0.1 - v.y, v.y - hip, v.arm >= 0 ? -1 : 1, v.p.z - 0.01));
  }
  if (!fit && ['plate', 'leather', 'studded', 'chain', 'scale'].includes(look.torso)) layer(plate ? mats.metal : mats.leatherD, 0.013, (v) => Math.min(v.arm - 1.3, 1.92 - v.arm)); // bracers
  if (!fit && plate && look.boots === 'armored') layer(mats.metalD, 0.007, (v) => v.arm - 1.95);
  if (hands) {
    // gloves and arm guards: the reach up the arm, the make and the cut are the item's own
    const g = fit!.gloves!, heavy = g.make === 'plate' || g.make === 'scale' || g.make === 'mail', up = heavy ? 1.22 + (g.cut % 3) * 0.08 : g.make === 'cloth' ? 1.45 : 1.55 - (g.cut % 3) * 0.16, m = heavy ? hands.metal : g.make === 'cloth' ? hands.cloth : hands.leather;
    layer(heavy ? hands.leatherD : m, 0.007, (v) => v.arm - 1.94); layer(m, (v) => (heavy ? 0.022 + smooth(1.5, up, v.arm) * 0.014 + (g.cut % 2 ? (((v.arm * 7) % 1) + 1) % 1 * 0.007 : 0) : 0.013 + smooth(1.7, up, v.arm) * 0.012), (v) => Math.min(v.arm - up, 2.0 - v.arm));
    layer(hands.trim, heavy ? 0.041 : 0.028, (v) => 0.026 - Math.abs(v.arm - up - 0.02)); if (heavy) layer(hands.metal, 0.014, (v) => Math.min(v.arm - 2.02, 2.42 - v.arm)); else if (g.cut > 2) for (const a of [1.7, 1.84]) layer(hands.leatherD, 0.024, (v) => 0.014 - Math.abs(v.arm - a));
  }
  // belt
  const beltM = girdle ? girdle.leather : look.belt === 'sash' ? mats.sec : look.belt === 'rope' ? skin('#b8a37a', { surface: 'cloth', rough: 0.9 }) : mats.leatherD, bodyUp = plate ? 0.044 : armoured ? 0.034 : 0.03;
  if (look.belt !== 'none' || armoured) { const w = look.belt === 'rope' ? 0.014 : look.belt === 'sash' ? 0.034 : 0.022; layer(beltM, bodyUp, (v) => (v.arm >= 0 ? -1 : w - Math.abs(v.y - (waist - 0.03)))); }

  // ---------------------------------------------------------------- cloth hanging from the bones
  const front = (y: number, side: number) => { let best = 0; for (const v of verts) if (v.arm < 0 && Math.abs(v.p.y - y) < 0.03 && Math.abs(v.p.x) < 0.05) best = side > 0 ? Math.max(best, v.p.z) : Math.min(best, v.p.z); return best; };
  const girth = (y: number) => { let x = 0; for (const v of verts) if (v.arm < 0 && Math.abs(v.p.y - y) < 0.025) x = Math.max(x, Math.abs(v.p.x)); return x; };
  const HIP = legs(hip), KNEE = pos('calf_l').y, WAIST = legs(waist);
  const iP = boneIndex('pelvis'), iTL = boneIndex('thigh_l'), iTR = boneIndex('thigh_r'), iCL = boneIndex('calf_l'), iCR = boneIndex('calf_r'), iS = boneIndex('spine_03');
  /** Rings of cloth from `y0` to `y1`; `arc` < 2π leaves it open (coat in front, cloak round the back). */
  const cloth = (m: THREE.Material, y0: number, y1: number, r0: [number, number], r1: [number, number], o: { z0?: number; z1?: number; folds?: number; depth?: number; arc?: number; centre?: number; back?: boolean; hem?: number } = {}) => {
    const a = acc(m), rings = 12, seg2 = 36, arc = o.arc ?? Math.PI * 2, mid = o.centre ?? 0, grid: V[][] = [];
    for (let i = 0; i <= rings; i++) {
      const t = i / rings, e = t * t * (3 - 2 * t), row: V[] = [];
      for (let k = 0; k <= seg2; k++) {
        const ang = mid + (k / seg2 - 0.5) * arc, fold = 1 + (o.depth ?? 0.06) * t * Math.sin(ang * (o.folds ?? 9) + 0.6) + (i === rings && o.hem ? Math.sin(ang * 17) * o.hem : 0);
        const x = Math.sin(ang) * (r0[0] + (r1[0] - r0[0]) * e) * fold, z = (o.z0 ?? 0) + ((o.z1 ?? 0) - (o.z0 ?? 0)) * t + Math.cos(ang) * (r0[1] + (r1[1] - r0[1]) * e) * fold, y = y0 + (y1 - y0) * t;
        const left = smooth(-0.09, 0.09, x); let j: number[], w: number[];
        if (o.back) { const low = smooth(WAIST, HIP - 0.25, y) * 0; void low; const d = smooth(WAIST + 0.1, KNEE, y), l = d * 0.45; j = [iS, iP, iTL, iTR]; w = [1 - smooth(pos('spine_03').y, WAIST - 0.05, y), 0, l * left, l * (1 - left)]; w[1] = Math.max(0, 1 - w[0] - w[2] - w[3]); }
        else { const d = smooth(HIP + 0.05, HIP - 0.22, y), c = smooth(KNEE + 0.1, KNEE - 0.16, y) * 0.8; const top = [[iP, 1 - d], [iTL, d * left * (1 - c)], [iTR, d * (1 - left) * (1 - c)], [left > 0.5 ? iCL : iCR, d * c]] as Array<[number, number]>; j = top.map((q) => q[0]); w = top.map((q) => q[1]); const s = w.reduce((q, r) => q + r, 0); w = w.map((q) => q / s); }
        row.push({ p: new THREE.Vector3(x, y, z), n: new THREE.Vector3(), j, w, arm: -1, leg: 0, y });
      }
      grid.push(row);
    }
    const closed = arc > 6.28;
    for (let i = 0; i <= rings; i++) for (let k = 0; k <= seg2; k++) { const l = grid[i][k > 0 ? k - 1 : closed ? seg2 - 1 : 0].p, r = grid[i][k < seg2 ? k + 1 : closed ? 1 : seg2].p, u = grid[Math.max(0, i - 1)][k].p, d = grid[Math.min(rings, i + 1)][k].p; grid[i][k].n = r.clone().sub(l).cross(d.clone().sub(u)).normalize().negate(); }
    for (let i = 0; i < rings; i++) for (let k = 0; k < seg2; k++) { const [p, q, r, s] = [grid[i][k], grid[i][k + 1], grid[i + 1][k + 1], grid[i + 1][k]]; for (const v of [p, s, q, q, s, r]) push(a, v, 0); for (const v of [p, q, s, q, r, s]) push(a, { ...v, n: v.n.clone().negate() }, 0.004); }
  };
  const hx = Math.max(girth(HIP - 0.02), girth(HIP + 0.05)), hz = (front(HIP + 0.05, 1) - front(HIP, -1)) / 2 + 0.01, cz = (front(HIP + 0.05, 1) + front(HIP, -1)) / 2, wx = girth(WAIST - 0.03) + 0.022, wz = (front(WAIST, 1) - front(WAIST, -1)) / 2 + 0.028, wc = (front(WAIST, 1) + front(WAIST, -1)) / 2, z = { z0: wc, z1: cz };
  const rag = look.legs === 'rags' || look.torso === 'rags';
  if (robe || look.legs === 'robe') cloth(mats.prim, WAIST - 0.02, 0.05, [wx, wz], [hx * 1.95, hz * 2.0], { ...z, folds: 9, depth: 0.09 });
  else if (look.torso === 'coat') cloth(mats.prim, WAIST - 0.02, KNEE - 0.1, [wx, wz], [hx * 1.55, hz * 1.7], { ...z, arc: 5.5, centre: Math.PI, folds: 7, depth: 0.07 });
  else if (look.legs === 'skirt' || look.legs === 'kilt') cloth(look.legs === 'kilt' ? mats.sec : mats.prim, WAIST - 0.03, look.legs === 'skirt' ? KNEE - 0.12 : KNEE + 0.08, [wx, wz], [hx * 1.5, hz * 1.6], { ...z, folds: 11, depth: 0.08 });
  else if (rag) cloth(mats.primD, WAIST - 0.04, KNEE + 0.1, [wx, wz], [hx * 1.35, hz * 1.4], { ...z, folds: 7, depth: 0.12, hem: 0.12 });
  else if (['tunic', 'shirt', 'chain', 'scale'].includes(look.torso)) cloth(look.torso === 'chain' ? mats.chain : look.torso === 'scale' ? mats.scale : mats.torso, WAIST - 0.03, HIP - 0.17, [wx, wz], [hx * 1.3, hz * 1.4], { ...z, folds: 9, depth: 0.05 });
  if (look.torso === 'apron') cloth(mats.leather, WAIST, KNEE - 0.05, [wx, wz + 0.01], [hx * 1.2, hz * 1.45], { ...z, arc: 2.0, folds: 3, depth: 0.03 });
  // strips of leather over a soldier's hips
  if (armoured || look.torso === 'leather' || look.torso === 'studded') for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283, x = Math.sin(a), c = Math.cos(a), s = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.2, 0.012), mats.leatherD); s.position.set(x * (hx + 0.028), HIP - 0.05, cz + c * (hz + 0.032)); s.rotation.set(-c * 0.1, a, x * 0.1, 'YXZ'); const o = new THREE.Group(); o.add(s); fix(o, Math.abs(x) > 0.35 ? (x > 0 ? 'thigh_l' : 'thigh_r') : 'pelvis'); }
  const cloakM = cape ? (look.cloak === 'fur' ? mats.fur : cape.cloth) : look.cloak === 'cape' ? mats.sec : look.cloak === 'fur' ? mats.fur : mats.primD;
  if (look.cloak !== 'none') {
    const sy = pos('upperarm_l').y + 0.07, sx = Math.abs(pos('upperarm_l').x) + 0.05, short = look.cloak === 'short' || look.cloak === 'mantle';
    cloth(cloakM, sy, short ? HIP - 0.02 : 0.1, [sx * 0.95, 0.15], [sx * (short ? 1.35 : 1.75), short ? 0.22 : 0.34], { z0: -0.02, z1: short ? -0.06 : -0.14, arc: look.cloak === 'mantle' ? 5.2 : 3.5, centre: Math.PI, folds: 10, depth: 0.1, back: true, hem: look.cloak === 'tattered' ? 0.14 : 0 });
    layer(look.cloak === 'fur' ? mats.fur : cloakM, look.cloak === 'fur' ? 0.05 : 0.032, all(collar(neckline + 0.02), down(neck.y - 0.12), cuff(0.18)));

    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, cape ? [14, 4, 6, 3, 8, 5][fit!.cloak!.cut] : 14), cape ? cape.trim : mats.gold); pin.rotation.x = Math.PI / 2; pin.position.set(0.09, legs(neck.y - 0.08), front(legs(neck.y - 0.08), 1) + 0.045); fix(pin, 'spine_03');
  }
  if (look.hat === 'hood' || look.hat === 'cowl' || look.torso === 'cultrobe') layer(mats.hood, 0.036, all(collar(neckline + 0.05), down(neck.y - 0.13), cuff(0.3)));
  // shoulders
  for (const side of [-1, 1] as const) {
    const bone = side > 0 ? 'upperarm_l' : 'upperarm_r', p = pos(bone), g = new THREE.Group(); g.position.set(p.x, p.y + 0.015, p.z);
    const shell = (m: THREE.Material, r: number, dy: number, dx: number, flat = 0.75) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 8, 0, 6.283, 0, 1.5), m); o.scale.set(1.05, flat, 1.05); o.position.set(side * dx, dy, 0); o.rotation.z = -side * 0.55; g.add(o); };
    const k = armK;
    if (pads) { const s = fit!.shoulders!, big = 1 + (s.cut % 3) * 0.08; shoulderPiece(g, side, look.shoulders, s, pads, k * big, shell); }
    else if (look.shoulders === 'plate' || look.shoulders === 'spiked') { shell(mats.metal, 0.118 * k, 0.0, 0.0); shell(mats.metalD, 0.108 * k, -0.035, 0.03); shell(mats.metal, 0.098 * k, -0.07, 0.055); }
    if (!pads && look.shoulders === 'spiked') { const s = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.15, 8), mats.metalD); s.position.set(side * 0.06, 0.12, 0); s.rotation.z = -side * 0.5; g.add(s); }
    if (!pads && look.shoulders === 'pads') shell(mats.leather, 0.108 * k, 0, 0.01);
    if (!pads && look.shoulders === 'fur') shell(mats.fur, 0.14 * k, -0.02, 0, 0.8);
    if (g.children.length) fix(g, side > 0 ? 'clavicle_l' : 'clavicle_r');
  }
  // small things on belt and back
  const thing = (geo: THREE.BufferGeometry, m: THREE.Material, p: [number, number, number], bone: BoneName, r: [number, number, number] = [0, 0, 0], s: [number, number, number] = [1, 1, 1]) => { const o = new THREE.Mesh(geo, m); o.position.set(...p); o.rotation.set(...r); o.scale.set(...s); fix(o, bone); };
  if (crest) { const y = legs(chest.y + 0.045), z0 = front(y, 1) + 0.046, c = fit!.chest!; thing(c.cut % 3 === 0 ? new THREE.OctahedronGeometry(0.034, 0) : c.cut % 3 === 1 ? new THREE.CylinderGeometry(0.036, 0.036, 0.012, 20) : new THREE.TorusGeometry(0.032, 0.008, 6, 20), crest, [0, y, z0], 'spine_03', c.cut % 3 === 1 ? [Math.PI / 2, 0, 0] : [0, 0, 0], [1, 1, c.cut % 3 ? 1 : 0.5]); }
  if (look.belt === 'belt' || armoured) thing(girdle ? [new THREE.BoxGeometry(0.05, 0.045, 0.014), new THREE.CylinderGeometry(0.032, 0.032, 0.014, 18).rotateX(Math.PI / 2), new THREE.CylinderGeometry(0.036, 0.036, 0.014, 6).rotateX(Math.PI / 2), new THREE.BoxGeometry(0.075, 0.035, 0.014), new THREE.TorusGeometry(0.026, 0.008, 6, 18), new THREE.OctahedronGeometry(0.032, 0)][fit!.belt!.cut] : new THREE.BoxGeometry(0.05, 0.045, 0.014), girdle ? girdle.trim : mats.gold, [0, legs(waist - 0.03), front(legs(waist - 0.03), 1) + bodyUp + 0.006], 'spine_01');
  if (look.belt === 'pouches') for (const s of [-1, 1]) thing(new THREE.SphereGeometry(0.05, 10, 8), mats.leather, [s * wx * 0.85, HIP + 0.05, wc + wz * 0.6], 'pelvis', [0, 0, 0], [1, 1.1, 0.7]);
  const by = legs(chest.y + 0.05), bz = front(by, -1) - 0.04;
  if (look.back === 'backpack') { thing(new THREE.BoxGeometry(0.28, 0.34, 0.16), mats.leather, [0, by - 0.03, bz - 0.07], 'spine_03'); thing(new THREE.CylinderGeometry(0.055, 0.055, 0.36, 10), mats.sec, [0, by + 0.18, bz - 0.07], 'spine_03', [0, 0, Math.PI / 2]); }
  if (look.back === 'quiver') { thing(new THREE.CylinderGeometry(0.05, 0.042, 0.5, 10), mats.leather, [-0.03, by, bz - 0.03], 'spine_03', [0, 0, 0.45]); for (let i = 0; i < 4; i++) thing(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 5), mats.sec, [-0.14 + i * 0.016, by + 0.28 - i * 0.006, bz - 0.03 + (i % 2) * 0.02], 'spine_03', [0, 0, 0.45]); }
  if (look.back === 'bedroll') thing(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 12), mats.sec, [0, by + 0.12, bz - 0.06], 'spine_03', [0, 0, Math.PI / 2]);
  if (look.back === 'scabbard') thing(new THREE.BoxGeometry(0.055, 0.75, 0.02), mats.leatherD, [0, by - 0.05, bz - 0.01], 'spine_03', [0, 0, -0.6]);
  if (look.back === 'banner') { thing(new THREE.CylinderGeometry(0.012, 0.012, 1.3, 6), mats.leatherD, [0.13, by + 0.55, bz], 'spine_03'); thing(new THREE.BoxGeometry(0.36, 0.5, 0.008), mats.prim, [0.31, by + 0.9, bz], 'spine_03'); }
  if (/wings$/.test(look.back)) { const kind = look.back === 'wings' ? 'feather' : look.back === 'fairywings' ? 'insect' : 'membrane', c1 = look.back === 'wings' ? '#e8e2d4' : look.back === 'dragonwings' ? look.primary : tone(look.primary, 0.5), c2 = look.back === 'wings' ? '#d8ccb4' : look.back === 'fairywings' ? '#c8e8ff' : look.back === 'dragonwings' ? look.secondary : tone(look.primary, 0.7); for (const s of [-1, 1]) { const w = wing([s * 0.07, by + 0.06, bz], s, look.back === 'fairywings' ? 0.75 : 1.05, kind, c1, c2); w.rotation.y = s * 0.55; w.rotation.z = s * 0.35; const o = new THREE.Group(); o.add(w); fix(o, 'spine_03'); } }
  if (look.extra === 'scarf') layer(mats.sec, 0.04, all(collar(neck.y + 0.045), down(neck.y - 0.02)));
  if (look.extra === 'necklace' || look.extra === 'amulet') thing([new THREE.OctahedronGeometry(0.026, 0), new THREE.SphereGeometry(0.022, 12, 8), new THREE.TorusGeometry(0.02, 0.006, 6, 16), new THREE.ConeGeometry(0.02, 0.045, 5).rotateX(Math.PI), new THREE.BoxGeometry(0.03, 0.04, 0.012), new THREE.IcosahedronGeometry(0.024, 0)][fit?.amulet?.cut ?? 0], fit?.amulet ? own(fit.amulet).glow : mats.gold, [0, legs(chest.y + 0.06), front(legs(chest.y + 0.06), 1) + (plate ? 0.055 : 0.034)], 'spine_03');
  if (look.tail || ['tiefling', 'dragonborn', 'lizardfolk'].includes(look.body)) { const thick = look.body !== 'tiefling', y = HIP + 0.02, b = front(HIP, -1); const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, y, b + 0.03), new THREE.Vector3(0, y - 0.22, b - 0.2), new THREE.Vector3(0.06, thick ? 0.14 : y - 0.42, b - 0.5), new THREE.Vector3(-0.03, thick ? 0.06 : y - 0.3, b - 0.8)]), n = 14, r0 = thick ? 0.085 : 0.024; for (let i = 0; i < n; i++) { const p = c.getPoint(i / n), q = c.getPoint((i + 1) / n), l = p.distanceTo(q), m = new THREE.Mesh(new THREE.CylinderGeometry(r0 * (1 - (i + 1) / n * 0.85), r0 * (1 - (i / n) * 0.85), l * 1.08, 9), mats.skin); m.position.copy(p).lerp(q, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()); fix(m, 'pelvis'); } }

  // ---------------------------------------------------------------- head and hands
  const headBone = pos('Head'), hs = (0.112 / 0.116) * (H.fem ? 0.97 : 1), hg = new THREE.Group(), wild = look.beast ? beastHead(look.beast, look.skin) : null; if (wild) { wild.position.set(0, -0.02, -0.03); hg.add(wild); } else hg.add(H.head); H.head.scale.setScalar(hs); hg.position.set(headBone.x, headBone.y + H.hr * hs * 0.78, headBone.z + 0.018 + H.hr * 0.12); fix(hg, 'Head');
  const inHand = (o: THREE.Object3D | null, side: 'l' | 'r', turn = 0) => { if (!o) return; const g = new THREE.Group(), bone = side === 'l' ? 'hand_l' : 'hand_r'; g.applyMatrix4(bind[boneIndex(bone)].clone().multiply(src.hold[side])); const k = Math.sqrt(anc.limb) * 0.95; o.scale.multiplyScalar(Math.max(0.85, k)); o.rotation.y += turn; g.add(o); fix(g, bone); };
  const archer = look.main === 'bow';
  // a staff or torch stands upright in the raised left hand; what the other hand held changes sides
  const upright = look.main === 'staff' || look.main === 'torch';
  inHand(H.main, archer || upright ? 'l' : 'r', archer ? Math.PI / 2 : 0); if (!archer) inHand(H.off, upright ? 'r' : 'l');

  const meshes: Pattern['meshes'] = [];
  for (const [m, a] of accs) {
    if (!a.pos.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2)); g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(a.ji, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(a.jw, 4));
    meshes.push([g, m]);
  }
  const scale = anc.s * (1 + (shp.height ?? 0) * 0.07) * UNIT, headUp = H.hr * hs * 0.78;
  return { meshes, bind, inverse: bind.map((m) => m.clone().invert()), scale, headUp, pelvis0: pelvis.y, hold: src.hold, height: (headBone.y + headUp + H.hatH) * scale };
}
export type { HeroParts };
