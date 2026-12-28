/**
 * Builds public/models/beasts.bin (APEX 3.3): animals with skeleton and movements, all CC0 by Quaternius
 * (“Ultimate Animated Animals”, “Farm Animals”, dinosaurs, frog and pug from his free packs).
 *   node dev/build-beasts.mjs <folder: animals/*.gltf, nf/*.glb, farm/*.fbx> <folder with node_modules of the tools>
 * Same container as figures.bin ("APXF"); every animal: mesh with colour slots, bones, bind pose, clips.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
const [, , src, tools] = process.argv; void createRequire(path.join(tools ?? '.', 'x.js'));
globalThis.self ??= globalThis; globalThis.ProgressEvent ??= class { constructor(t, o) { Object.assign(this, { type: t }, o); } }; globalThis.window ??= globalThis;
const FPS = 12, chunks = []; let bytes = 0;
const put = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), at = bytes; chunks.push(b); bytes += b.length; const pad = (4 - (bytes % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); bytes += pad; } return [at, arr.length]; };
// clip of the file → our name
const Q = { idle: /^Idle$/, idle2: /^Idle_2$/, graze: /^Eating$/, low: /HeadLow$/i, walk: /^Walk$/, run: /^Gallop$/, bite: /^Attack(_Headbutt)?$/, kick: /^Attack_Kick$/, hit: /HitReact_Left$/, hit2: /HitReact_Right$/, death: /^Death$/, jump: /^Gallop_Jump$/ };
const D = { idle: /Idle$/, walk: /Walk$/, run: /Run$/, bite: /Attack$/, death: /Death$/, jump: /Jump$/ };
const LIST = [['wolf', 'animals/Wolf.gltf', Q], ['fox', 'animals/Fox.gltf', Q], ['husky', 'animals/Husky.gltf', Q], ['shiba', 'animals/ShibaInu.gltf', Q], ['horse', 'animals/Horse.gltf', Q], ['donkey', 'animals/Donkey.gltf', Q], ['bull', 'animals/Bull.gltf', Q], ['deer', 'animals/Deer.gltf', Q], ['stag', 'animals/Stag.gltf', Q], ['alpaca', 'animals/Alpaca.gltf', Q],
  ['raptor', 'nf/raptor.glb', D], ['trex', 'nf/trex.glb', D], ['triceratops', 'nf/triceratops.glb', D], ['frog', 'nf/frog.glb', D], ['pug', 'nf/pug.glb', D], ['pig', 'farm/Pig.fbx', D], ['sheep', 'farm/Sheep.fbx', D]];
const FEET = [[/^(FF|IKFrontLeg)\.?([LR])/, 'FrontLowerLeg'], [/^(FFB|IKBackLeg)\.?([LR])/, 'BackLowerLeg'], [/^FrontFoot\.?([LR])/, 'FrontLowLeg'], [/^BackFoot\.?([LR])/, 'BackLowLeg']];
const clean = (n) => n.replace(/[.\s]/g, '').replace(/001$/, 'R');
const load = async (f) => { const b = readFileSync(path.join(src, f)), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); if (/fbx$/.test(f)) { const g = new FBXLoader().parse(ab, ''); return { scene: g, animations: g.animations }; } return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(/gltf$/.test(f) ? b.toString() : ab, ''); };
const head = { beasts: {} };
for (const [id, file, map] of LIST) {
  const g = await load(file), root = g.scene; root.updateMatrixWorld(true);
  const skinned = [], loose = []; root.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); else if (o.isMesh) loose.push(o); });
  const skel = skinned[0].skeleton, bones = skel.bones, names = bones.map((b) => clean(b.name));
    // everything in the pose the file opens with (quantised files hide their scale in the inverse bind matrices)
  const bindW = bones.map((b) => b.matrixWorld.clone()), skinM = bindW.map((m, i) => m.clone().multiply(skel.boneInverses[i]));
  // which bones carry anything
  const used = new Set(), P = [], N = [], J = [], W = [], S = [], I = [], slots = [], seen = new Map(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  const slot = (m) => { const n = m.name || 'x', c = m.color.clone(); let i = slots.findIndex((s) => s.name === n); if (i < 0) { i = slots.length; slots.push({ name: n, color: `#${c.getHexString()}` }); } return i; };
  const add = (mesh, fixed) => {
    const geo = mesh.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, ji = geo.attributes.skinIndex, wi = geo.attributes.skinWeight, M = mesh.matrixWorld;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material], groups = geo.groups.length && Array.isArray(mesh.material) ? geo.groups : [{ start: 0, count: geo.index?.count ?? pos.count, materialIndex: 0 }];
    for (const gr of groups) { const sl = slot(mats[gr.materialIndex ?? 0]); for (let k = gr.start; k < gr.start + gr.count; k++) {
      const i = geo.index ? geo.index.getX(k) : k, n = new THREE.Vector3().fromBufferAttribute(nor, i);
      const js = [], ws = []; if (fixed !== undefined) { js.push(fixed, 0, 0, 0); ws.push(1, 0, 0, 0); } else for (let q = 0; q < 4; q++) { js.push(ji.getComponent(i, q)); ws.push(wi.getComponent(i, q)); }
      const sum = ws.reduce((a, b) => a + b, 0) || 1; js.forEach((j, q) => { if (ws[q] > 0.001) used.add(j); });
      const V = new THREE.Matrix4(); if (fixed === undefined) { V.elements.fill(0); js.forEach((j, q) => { if (ws[q] > 0) for (let e = 0; e < 16; e++) V.elements[e] += skinM[j].elements[e] * ws[q] / sum; }); V.multiply(mesh.bindMatrix); } else V.copy(M); v.fromBufferAttribute(pos, i).applyMatrix4(V); n.applyMatrix3(nm.getNormalMatrix(V)).normalize();
      const key = [v.x, v.y, v.z, n.x, n.y, n.z].map((x) => Math.round(x * 500)).join() + sl; if (!seen.has(key)) { seen.set(key, P.length / 3); P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); J.push(...js); W.push(...ws.map((x) => x / sum)); S.push(sl); } I.push(seen.get(key));
    } }
  };
  for (const m of skinned) add(m);
  for (const m of loose) { let b = m.parent; while (b && !b.isBone) b = b.parent; const i = bones.indexOf(b); if (i >= 0) add(m, i); }
  const idx = (n) => names.indexOf(n), parentOf = (i) => { for (const [re, to] of FEET) { const m = re.exec(names[i]); if (m) { const p = idx(`${to}${m[m.length - 1]}`); if (p >= 0 && p !== i) return p; } } let b = bones[i].parent; while (b && !(b.isBone && bones.includes(b))) b = b.parent; return b ? bones.indexOf(b) : -1; };
  const keep = new Set(); for (const i of used) for (let k = i; k >= 0 && !keep.has(k); k = parentOf(k)) keep.add(k);
  const rootI = idx('Body') >= 0 ? idx('Body') : [...keep][0]; for (const k of [...keep]) if (/^root$/i.test(names[k]) && k !== rootI) keep.delete(k);
  // parents first, the body bone at the front
  const order = [rootI]; for (let i = 0; i < order.length; i++) for (const k of keep) if (!order.includes(k) && parentOf(k) === order[i]) order.push(k); for (const k of keep) if (!order.includes(k)) order.push(k);
  const at = new Map(order.map((k, i) => [k, i])), par = order.map((k, i) => (i === 0 ? -1 : at.get(parentOf(k)) ?? 0));
  // size: 1 = nose to tail; feet on 0
  const box = new THREE.Box3().setFromArray(P), z = box.getSize(new THREE.Vector3()), k = 1 / Math.max(z.x, z.z), cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, fix = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-cx, -box.min.y, -cz));
  const pose = (m) => { const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); fix.clone().multiply(m).decompose(p, q, s); return { p, q }; };
  const bind = order.map((b) => { const { p, q } = pose(bindW[b]); return new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)).toArray().map((x) => Math.round(x * 1e5) / 1e5); });
  const pp = new Float32Array(P.length); for (let i = 0; i < P.length; i += 3) { v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(fix); pp[i] = v.x; pp[i + 1] = v.y; pp[i + 2] = v.z; }
  const out = { bones: order.map((b, i) => ({ name: names[b], parent: par[i] })), bind, slots, position: put(pp), normal: put(Int8Array.from(N, (x) => Math.round(x * 127))), joints: put(Uint8Array.from(J, (j, q) => (W[q] > 0.001 ? at.get(j) ?? 0 : 0))), weights: put(Uint8Array.from(W, (x) => Math.round(x * 255))), slot: put(Uint8Array.from(S)), index: put(new Uint16Array(I)), clips: {} };
  const mixer = new THREE.AnimationMixer(root);
  for (const [name, re] of Object.entries(map)) {
    const a = g.animations.find((x) => re.test(x.name.split('|').pop())); if (!a) { if (map === D && name !== 'walk') continue; console.log(id, 'no', name, g.animations.map((x) => x.name).join()); continue; }
    mixer.stopAllAction(); const act = mixer.clipAction(a); act.play();
    const n = Math.max(2, Math.round(a.duration * FPS) + 1), rot = new Int16Array(n * order.length * 4), hip = new Float32Array(n * 3);
    for (let f = 0; f < n; f++) {
      mixer.setTime(Math.min(a.duration - 1e-4, (f / (n - 1)) * a.duration)); root.updateMatrixWorld(true);
      const now = order.map((b) => pose(bones[b].matrixWorld)); now.forEach(({ p, q }, i) => { const r = par[i] < 0 ? q : now[par[i]].q.clone().invert().multiply(q); r.normalize().toArray().forEach((x, c) => { rot[(f * order.length + i) * 4 + c] = Math.round(x * 32767); }); if (i === 0) p.toArray(hip, f * 3); });
    }
    out.clips[name] = { frames: n, duration: Math.round(a.duration * 1000) / 1000, rot: put(rot), hip: put(hip) };
  }
  head.beasts[id] = out; console.log(id, 'v', P.length / 3, 't', I.length / 3, 'bones', order.length, 'size', z.toArray().map((x) => (x * k).toFixed(2)).join('x'), slots.map((s) => s.name + s.color).join(' '), Object.keys(out.clips).length);
}
let js = Buffer.from(JSON.stringify(head)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
const h = Buffer.alloc(8); h.write('APXF'); h.writeUInt32LE(js.length, 4); writeFileSync('public/models/beasts.bin', Buffer.concat([h, js, ...chunks])); console.log('bytes', 8 + js.length + bytes);
