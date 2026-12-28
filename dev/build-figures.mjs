/**
 * Builds public/models/figures.bin (APEX 3.2) from Quaternius' Universal Animation Library 1 + 2 (CC0, quaternius.com):
 * the man and the woman (without their heads – ours have faces and hair), 23 bones, and the movements the map needs.
 *   node dev/build-figures.mjs <folder of the packs> <folder with node_modules of the tools>
 * Format: "APXF", u32 length of the JSON head, the head, then the arrays (see figureRig.ts).
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
const [, , src, tools] = process.argv, req = createRequire(path.join(tools, 'package.json'));
const { NodeIO } = req('@gltf-transform/core'), { MeshoptSimplifier } = req('meshoptimizer');
await MeshoptSimplifier.ready;
const io = new NodeIO();
const CLIPS = { UAL1: ['Idle_Loop', 'Idle_LookAround_Loop', 'Idle_Torch_Loop', 'Idle_Talking_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sword_Idle', 'Sword_Attack', 'Spell_Simple_Idle_Loop', 'Spell_Simple_Shoot', 'Spell_Double_Shoot_Loop', 'Punch_Cross', 'Hit_Chest', 'Hit_Head', 'Death01', 'Death02', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Interact', 'Drink'],
  UAL2: ['Sword_Regular_A', 'Sword_Regular_B', 'Sword_Heavy_A', 'Sword_Block', 'Idle_Shield_Loop', 'Bow_Aim_Neutral', 'Bow_Shoot', 'OverhandThrow', 'Zombie_Idle_Loop', 'Zombie_Walk_Fwd_Loop', 'Zombie_Scratch', 'Idle_FoldArms_Loop'] };
const BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
const FPS = 20;
const chunks = []; let bytes = 0;
const put = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), at = bytes; chunks.push(b); bytes += b.length; const pad = (4 - (bytes % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); bytes += pad; } return [at, arr.length]; };

/** three.js copy of a document's node tree. */
function tree(doc) {
  const map = new Map();
  const make = (n) => { const o = new THREE.Object3D(); o.name = n.getName(); o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale()); map.set(n, o); for (const c of n.listChildren()) o.add(make(c)); return o; };
  const root = new THREE.Object3D(); for (const n of doc.getRoot().listScenes()[0].listChildren()) root.add(make(n));
  root.updateMatrixWorld(true); const by = new Map(); root.traverse((o) => by.set(o.name, o)); return { root, map, by };
}
const sampler = (ch) => { const s = ch.getSampler(), t = s.getInput().getArray(), v = s.getOutput(), q = ch.getTargetPath() === 'rotation'; return (time) => { let i = 0; while (i < t.length - 1 && t[i + 1] <= time) i++; const a = v.getElement(i, []); if (i >= t.length - 1 || s.getInterpolation() === 'STEP') return a; const k = Math.max(0, Math.min(1, (time - t[i]) / (t[i + 1] - t[i]))), b = v.getElement(i + 1, []); if (q) return new THREE.Quaternion().fromArray(a).slerp(new THREE.Quaternion().fromArray(b), k).toArray(); return a.map((x, j) => x + (b[j] - x) * k); }; };

const head = { fps: FPS, bones: [], meshes: {}, clips: {} };
const docs = { UAL1: await io.read(path.join(src, 'universal-animation-library/Unreal-Godot/UAL1.glb')), UAL2: await io.read(path.join(src, 'universal-animation-library-2/Unreal-Godot/UAL2.glb')) };
const fem = await io.read(path.join(src, 'universal-animation-library-2/Female Mannequin/Unreal-Godot/Mannequin_F.glb'));
function mesh(doc, name, triangles, grip) {
  const T = tree(doc), node = doc.getRoot().listNodes().find((n) => n.getSkin()), skin = node.getSkin(), joints = skin.listJoints(), inv = skin.getInverseBindMatrices();
  const bind = joints.map((_, i) => new THREE.Matrix4().fromArray(inv.getElement(i, [])).invert());
  const names = joints.map((j) => j.getName()), keep = (n) => { for (let j = joints[names.indexOf(n)]; j; j = j.getParentNode()) if (BONES.includes(j.getName())) return j.getName(); return 'pelvis'; };
  // fingers closed round a handle, then they belong to the hand
  const posed = bind.map((m) => m.clone());
  const local = joints.map((j, i) => { const p = names.indexOf(j.getParentNode()?.getName()); return p < 0 ? bind[i].clone() : bind[p].clone().invert().multiply(bind[i]); });
  joints.forEach((j, i) => { const n = names[i], p = names.indexOf(j.getParentNode()?.getName()); if (!/index|middle|ring|pinky|thumb/.test(n) || p < 0) return; const l = local[i].clone(), q = grip(n); if (q) { const t = new THREE.Vector3(), r = new THREE.Quaternion(), s = new THREE.Vector3(); l.decompose(t, r, s); l.compose(t, q, s); } posed[i] = posed[p].clone().multiply(l); });
  const move = joints.map((_, i) => posed[i].clone().multiply(bind[i].clone().invert()));
  const P = [], N = [], J = [], W = [], I = [], seen = new Map();
  for (const prim of node.getMesh().listPrimitives()) {
    const p = prim.getAttribute('POSITION'), n = prim.getAttribute('NORMAL'), jo = prim.getAttribute('JOINTS_0'), we = prim.getAttribute('WEIGHTS_0'), at = [];
    for (let v = 0; v < p.getCount(); v++) {
      const a = new THREE.Vector3().fromArray(p.getElement(v, [])), b = new THREE.Vector3().fromArray(n.getElement(v, [])), js = jo.getElement(v, []), ws = we.getElement(v, []), pos = new THREE.Vector3(), nor = new THREE.Vector3(), sum = new Map(); let tot = 0;
      js.forEach((j, i) => { if (!ws[i]) return; tot += ws[i]; pos.addScaledVector(a.clone().applyMatrix4(move[j]), ws[i]); nor.addScaledVector(b.clone().transformDirection(move[j]), ws[i]); const k = BONES.indexOf(keep(names[j])); sum.set(k, (sum.get(k) ?? 0) + ws[i]); });
      pos.divideScalar(tot || 1); const key = [pos.x, pos.y, pos.z].map((x) => Math.round(x * 5000)).join();
      if (!seen.has(key)) { seen.set(key, P.length / 3); P.push(pos.x, pos.y, pos.z); N.push(0, 0, 0); const top = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4), s = top.reduce((q, x) => q + x[1], 0) || 1; for (let i = 0; i < 4; i++) { J.push(top[i]?.[0] ?? 0); W.push((top[i]?.[1] ?? 0) / s); } }
      const id = seen.get(key); N[id * 3] += nor.x; N[id * 3 + 1] += nor.y; N[id * 3 + 2] += nor.z; at.push(id);
    }
    const idx = prim.getIndices().getArray(); for (const i of idx) I.push(at[i]);
  }
  // our own heads: cut at the top of the neck
  const headBone = BONES.indexOf('Head'), headY = new THREE.Vector3().setFromMatrixPosition(bind[names.indexOf('Head')]).y;
  let tris = []; for (let i = 0; i < I.length; i += 3) { const t = [I[i], I[i + 1], I[i + 2]]; if (new Set(t).size < 3) continue; if (t.every((v) => P[v * 3 + 1] > headY + 0.015) && t.some((v) => J[v * 4] === headBone)) continue; tris.push(...t); }
  const [out] = MeshoptSimplifier.simplify(new Uint32Array(tris), new Float32Array(P), 3, triangles * 3, 0.02, []);
  const used = new Map(), order = []; const ix = Array.from(out, (v) => { if (!used.has(v)) { used.set(v, order.length); order.push(v); } return used.get(v); });
  const pos = new Float32Array(order.flatMap((v) => P.slice(v * 3, v * 3 + 3))), nor = new Int8Array(order.flatMap((v) => { const n = new THREE.Vector3(...N.slice(v * 3, v * 3 + 3)).normalize(); return [n.x * 127, n.y * 127, n.z * 127]; })), jj = new Uint8Array(order.flatMap((v) => J.slice(v * 4, v * 4 + 4))), ww = new Uint8Array(order.flatMap((v) => W.slice(v * 4, v * 4 + 4).map((x) => Math.round(x * 255))));
  head.meshes[name] = { position: put(pos), normal: put(nor), joints: put(jj), weights: put(ww), index: put(new Uint16Array(ix)), bind: BONES.map((b) => bind[names.indexOf(b)].toArray().map((x) => Math.round(x * 1e5) / 1e5)) };
  // how a hand holds things: y runs along a handle (towards the thumb), z towards the back of the hand, at the palm
  const hold = {}; for (const sd of ['l', 'r']) { const at = (n) => new THREE.Vector3().setFromMatrixPosition(bind[names.indexOf(`${n}_${sd}`)]), hnd = at('hand'), y = at('index_01').sub(at('pinky_01')).normalize(), f = at('middle_01').sub(hnd), x = f.clone().normalize(), z = new THREE.Vector3().crossVectors(x, y).normalize(); const palm = at('thumb_02').sub(at('middle_01')).dot(z) > 0 ? -1 : 1; z.multiplyScalar(palm); const y2 = y.clone().sub(z.clone().multiplyScalar(y.dot(z))).normalize(), x2 = new THREE.Vector3().crossVectors(y2, z); const m = new THREE.Matrix4().makeBasis(x2, y2, z).setPosition(hnd.clone().addScaledVector(f, 0.92).addScaledVector(z, -0.035)); hold[sd] = bind[names.indexOf(`hand_${sd}`)].clone().invert().multiply(m).toArray().map((v) => Math.round(v * 1e5) / 1e5); }
  head.meshes[name].hold = hold;
  console.log(name, 'vertices', order.length, 'triangles', ix.length / 3, 'head at', headY.toFixed(3));
}
// the grip: fingers of the sword stance
const T1 = tree(docs.UAL1), sword = docs.UAL1.getRoot().listAnimations().find((a) => a.getName() === 'Sword_Idle'), gripQ = new Map();
for (const c of sword.listChannels()) if (c.getTargetPath() === 'rotation') gripQ.set(c.getTargetNode().getName(), new THREE.Quaternion().fromArray(sampler(c)(0)));
// the left hand closes like the right one (mirrored in the kit's skeleton by the same local turns)
const grip = (n) => gripQ.get(n.replace(/_l$/, '_r')) && (/_l$/.test(n) ? gripQ.get(n) : gripQ.get(n));
mesh(docs.UAL1, 'male', 4200, grip); mesh(fem, 'female', 4200, grip);
// skeleton: parents and rest pose
for (const b of BONES) { const o = T1.by.get(b); let p = o.parent; while (p && !BONES.includes(p.name)) p = p.parent; head.bones.push({ name: b, parent: p ? BONES.indexOf(p.name) : -1 }); }
for (const [lib, list] of Object.entries(CLIPS)) {
  const doc = docs[lib];
  for (const name of list) {
    const a = doc.getRoot().listAnimations().find((x) => x.getName() === name); if (!a) { console.log('missing', name); continue; }
    const T = tree(doc), ch = a.listChannels().map((c) => ({ o: T.map.get(c.getTargetNode()), path: c.getTargetPath(), at: sampler(c), end: c.getSampler().getInput().getArray().at(-1) })).filter((c) => c.o), dur = Math.max(...ch.map((c) => c.end)), n = Math.max(2, Math.round(dur * FPS) + 1);
    const rot = new Int16Array(n * BONES.length * 4), hip = new Float32Array(n * 3);
    for (let f = 0; f < n; f++) {
      const t = Math.min(dur, (f / (n - 1)) * dur);
      for (const c of ch) { const v = c.at(t); if (c.path === 'rotation') c.o.quaternion.fromArray(v); else if (c.path === 'translation') c.o.position.fromArray(v); }
      T.root.updateMatrixWorld(true);
      BONES.forEach((b, i) => { const o = T.by.get(b), p = head.bones[i].parent < 0 ? null : T.by.get(BONES[head.bones[i].parent]); const q = o.getWorldQuaternion(new THREE.Quaternion()); if (p) q.premultiply(p.getWorldQuaternion(new THREE.Quaternion()).invert()); q.toArray().forEach((x, k) => { rot[(f * BONES.length + i) * 4 + k] = Math.round(x * 32767); }); });
      new THREE.Vector3().setFromMatrixPosition(T.by.get('pelvis').matrixWorld).toArray(hip, f * 3);
    }
    head.clips[name] = { frames: n, duration: Math.round(dur * 1000) / 1000, rot: put(rot), hip: put(hip) };
  }
}
let js = Buffer.from(JSON.stringify(head)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
const h = Buffer.alloc(8); h.write('APXF'); h.writeUInt32LE(js.length, 4);
writeFileSync('public/models/figures.bin', Buffer.concat([h, js, ...chunks]));
console.log('clips', Object.keys(head.clips).length, 'bytes', 8 + js.length + bytes);
