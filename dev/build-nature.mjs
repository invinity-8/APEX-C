/**
 * Builds public/models/nature.glb (APEX 3.2) from Quaternius' “Stylized Nature MegaKit” (CC0, quaternius.com).
 *   node dev/build-nature.mjs <folder with the kit's glTF files> <folder with node_modules of the tools>
 * Tools (not part of the app): @gltf-transform/core, extensions, functions, meshoptimizer, sharp.
 * Leaf cards are shuffled, so a low quality level can draw only the first part of them.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
const [, , src, tools] = process.argv;
const req = createRequire(path.join(tools, 'package.json'));
const { NodeIO, Document } = req('@gltf-transform/core');
const { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } = req('@gltf-transform/extensions');
const { dedup, prune, quantize, weld, simplifyPrimitive, mergeDocuments, unpartition } = req('@gltf-transform/functions');
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = req('meshoptimizer');
const sharp = req('sharp');
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
// model → [share of the leaf cards kept, share of the wood's triangles kept]
const PICK = {
  ...Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`CommonTree_${i}`, [0.5, 0.22]])),
  ...Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`Pine_${i}`, [0.7, 0.2]])),
  Birch_1: [0.45, 0.18], Birch_3: [0.45, 0.18], Birch_5: [0.5, 0.18], CherryBlossom_2: [0.22, 0.12], CherryBlossom_5: [0.22, 0.12],
  TwistedTree_2: [0.3, 0.16], TwistedTree_4: [0.3, 0.16], GiantPine_1: [0.45, 0.16], GiantPine_4: [0.45, 0.16], TallThick_1: [0.4, 0.15], TallThick_5: [0.4, 0.15],
  DeadTree_1: [1, 0.2], DeadTree_2: [1, 0.2], DeadTree_3: [1, 0.2], DeadTree_4: [1, 0.2],
  Bush_Common: [0.5, 1], Bush_Common_Flowers: [0.5, 0.6], Bush_Large: [0.55, 1], Bush_Large_Flowers: [0.55, 0.6], Bush_Long_1: [1, 1],
  Clover_1: [1, 0.4], Fern_1: [1, 1], Fern_2: [1, 1], Plant_1: [1, 1], Plant_1_Big: [1, 1], Plant_2: [1, 1], Plant_4: [1, 0.5], Plant_5: [1, 0.35], Plant_7: [1, 1], Plant_7_Big: [1, 1],
  Flower_1_Group: [1, 0.2], Flower_2_Group: [1, 0.3], Flower_3_Group: [1, 0.4], Flower_4_Group: [1, 0.2], Flower_6: [1, 1], Flower_7_Group: [1, 0.3],
  Grass_Common_Short: [1, 0.5], Grass_Common_Tall: [1, 0.4], Grass_Wheat: [1, 0.25], Grass_Wide_Short: [1, 0.4], Grass_Wispy_Short: [1, 0.25], Grass_Wispy_Tall: [1, 0.25],
  Mushroom_Common: [1, 0.4], Mushroom_Laetiporus: [1, 0.15], Mushroom_Oyster: [1, 0.3], Mushroom_RedCap: [1, 0.4],
  ...Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`Pebble_Round_${i}`, [1, 0.7]])), Pebble_Square_1: [1, 1], Pebble_Square_4: [1, 1], Pebble_Square_6: [1, 1],
  RockPath_Round_Small_1: [1, 0.3], RockPath_Round_Small_2: [1, 0.3], RockPath_Round_Small_3: [1, 0.3], RockPath_Round_Wide: [1, 0.2], RockPath_Square_Small_1: [1, 0.4], RockPath_Square_Small_2: [1, 0.5], RockPath_Square_Wide: [1, 0.25],
  Rock_Big_1: [1, 0.6], Rock_Big_2: [1, 0.6], Rock_Medium_1: [1, 1], Rock_Medium_2: [1, 1], Rock_Medium_3: [1, 1], Rock_Medium_4: [1, 1],
};
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** Connected pieces of a mesh (leaf cards), shuffled; keeps the given share. */
function thin(prim, keep) {
  const idx = prim.getIndices(), a = Array.from(idx.getArray()), n = prim.getAttribute('POSITION').getCount(), up = Array.from({ length: n }, (_, i) => i);
  const find = (x) => { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; };
  for (let i = 0; i < a.length; i += 3) { up[find(a[i])] = find(a[i + 1]); up[find(a[i + 1])] = find(a[i + 2]); }
  const parts = new Map(); for (let i = 0; i < a.length; i += 3) { const r = find(a[i]); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(a[i], a[i + 1], a[i + 2]); }
  const list = [...parts.values()]; for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  const out = []; for (const p of list) { if (out.length / a.length >= keep) break; out.push(...p); }
  idx.setArray(n > 65535 ? new Uint32Array(out) : new Uint16Array(out));
  return list.length;
}
/** Trunks and branches: far fewer triangles. Texture seams would forbid that, so the wood gets simple new coordinates. */
function bark(doc, prim, ratio) {
  const src = prim.getAttribute('POSITION'), idx = prim.getIndices().getArray(), map = new Map(), pos = [], re = [];
  for (let i = 0; i < src.getCount(); i++) { const v = src.getElement(i, []), k = v.map((x) => Math.round(x * 2000)).join(); if (!map.has(k)) { map.set(k, pos.length / 3); pos.push(...v); } re.push(map.get(k)); }
  const P = new Float32Array(pos), I = Uint32Array.from(idx, (i) => re[i]);
  const [out] = MeshoptSimplifier.simplify(I, P, 3, Math.max(300, Math.floor((I.length * ratio) / 3) * 3), 0.03, []);
  const N = new Float32Array(P.length);
  for (let i = 0; i < out.length; i += 3) { const [a, b, c] = [out[i] * 3, out[i + 1] * 3, out[i + 2] * 3]; const u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), w = [0, 1, 2].map((k) => P[c + k] - P[a + k]); const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const x of [a, b, c]) for (let k = 0; k < 3; k++) N[x + k] += n[k]; }
  const UV = new Float32Array((P.length / 3) * 2);
  for (let i = 0; i < P.length / 3; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) N[i * 3 + k] /= l; UV[i * 2] = Math.abs(Math.atan2(N[i * 3], N[i * 3 + 2])) / Math.PI; UV[i * 2 + 1] = P[i * 3 + 1] * 0.12; }
  const buf = doc.getRoot().listBuffers()[0], acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buf);
  prim.setAttribute('POSITION', acc('VEC3', P)).setAttribute('NORMAL', acc('VEC3', N)).setAttribute('TEXCOORD_0', acc('VEC2', UV)).setIndices(acc('SCALAR', new Uint16Array(out)));
}
const doc = new Document(); doc.createBuffer();
for (const [name, [leaf, wood]] of Object.entries(PICK)) {
  const d = await io.read(path.join(src, `${name}.gltf`));
  await d.transform(weld());
  for (const mesh of d.getRoot().listMeshes()) { mesh.setName(name); for (const p of mesh.listPrimitives()) {
    const m = p.getMaterial(), leafy = /Leaves|Grass|Flowers/.test(m.getName());
    p.setAttribute('COLOR_0', null); if (m.getName() === 'Grass') m.setBaseColorTexture(null); p.setAttribute('TEXCOORD_1', null); m.setNormalTexture(null);
    const was = p.getIndices().getCount() / 3; let pieces = 0;
    if (leafy && /Tree|Pine|Birch|Cherry|Thick|Bush/.test(name)) pieces = thin(p, leaf);
    else if (/Bark/.test(m.getName())) bark(d, p, wood);
    else if (wood < 1) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: wood, error: 0.06, lockBorder: false });
    if (process.env.LOG) console.log(name, m.getName(), was, '→', p.getIndices().getCount() / 3, pieces);
  } }
  mergeDocuments(doc, d);
}
const root = doc.getRoot(), scene = doc.createScene('nature');
for (const s of root.listScenes()) if (s !== scene) { for (const n of s.listChildren()) { n.setName(n.getMesh()?.getName() ?? n.getName()); scene.addChild(n); } s.dispose(); }
await doc.transform(dedup(), prune(), unpartition());
// one material per texture, textures 512 px webp
doc.createExtension(EXTTextureWebP).setRequired(true);
for (const t of root.listTextures()) { const n = t.getName() || t.getURI(); const size = /Leaves_|Leaf_|Grass/.test(t.getURI()) ? 256 : 512; let im = sharp(Buffer.from(t.getImage())).resize(size, size);
  // leaves of trees and bushes are masks: their colour comes from the map (season, colour scheme, single tree)
  if (/Leaves_|Leaf_/.test(t.getURI())) { const { data, info } = await im.ensureAlpha().raw().toBuffer({ resolveWithObject: true }); for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255; im = sharp(data, { raw: info }); }
  t.setImage(new Uint8Array(await im.webp({ quality: 82, alphaQuality: 90 }).toBuffer())); t.setMimeType('image/webp'); t.setName(n); }
let tris = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
await doc.transform(quantize({ quantizePosition: 13, quantizeNormal: 8, quantizeTexcoord: 11 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write('public/models/nature.glb', doc);
console.log('models', root.listMeshes().length, 'materials', root.listMaterials().map((m) => m.getName()).join(' '), 'textures', root.listTextures().length, 'triangles', tris);
