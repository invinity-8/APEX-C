/**
 * Builds public/models/props.bin (APEX 3.3): furniture, wares, tools and weapons as low-poly pieces with vertex colours.
 *   node dev/build-props.mjs <folder with the unpacked packs> <folder with node_modules (@gltf-transform, sharp, meshoptimizer)>
 * The colours come from the packs' palette textures and are toned down to the earthy palette of the maps. The fourth
 * colour byte says what a corner is made of (0 as it is, 85 wood, 170 stone or metal, 255 cloth that can be dyed).
 */
import { createRequire } from 'node:module';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PIECES } from './props.list.mjs';
const [, , src, tools] = process.argv, req = createRequire(path.join(tools, 'x.js'));
const { NodeIO } = req('@gltf-transform/core'), { ALL_EXTENSIONS } = req('@gltf-transform/extensions'), sharp = req('sharp'), { MeshoptDecoder } = req('meshoptimizer');
await MeshoptDecoder.ready; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const chunks = []; let bytes = 0; const put = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), at = bytes; chunks.push(b); bytes += b.length; const pad = (4 - (bytes % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); bytes += pad; } return at; };
const texs = new Map(); const pixels = async (t) => { const img = t.getImage(), k = `${img.length}:${img[200]}:${img[img.length >> 1]}:${img[img.length - 60]}`; if (!texs.has(k)) { const { data, info } = await sharp(Buffer.from(img)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); texs.set(k, { data, w: info.width, h: info.height }); } return texs.get(k); };
const hsl = (r, g, b) => { r /= 255; g /= 255; b /= 255; const M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2, d = M - m; if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)); return [(M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6, s, l]; };
const rgb = (h, s, l) => { const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)].map((x) => Math.max(0, Math.min(255, Math.round(x * 255)))); };
/** The toys' palette → the map's: walnut instead of salmon, warm stone instead of blue plastic, dyed cloth instead of neon. */
function tone([r, g, b], cloth, wooden, stony) {
  const [h, s, l] = hsl(r, g, b);
  if (stony && s < 0.3) return [...rgb(0.09, 0.08, l * 0.62), 170];
  if (wooden && (s > 0.12 || l < 0.8)) return [...rgb(0.072, 0.38, Math.min(0.42, l * 0.52 + 0.04)), 85];
  if (cloth && s > 0.42 && !(h > 0.01 && h < 0.075 && l < 0.5 && s < 0.55)) return [...rgb(h, s * 0.62, l * 0.86), 255];
  if (h < 0.1 && s > 0.16 && l < 0.62) return [...rgb(0.074, Math.min(0.42, 0.26 + s * 0.24), l * 0.8), 85];
  if (s < 0.2) return [...rgb(0.09, l > 0.78 ? 0.16 : 0.07, l * (l > 0.78 ? 0.94 : 0.9)), l > 0.78 ? 0 : 170];
  return [...rgb(h, s * 0.72, l * 0.9), 0];
}
const head = { pieces: {} }; let tris = 0, verts = 0;
for (const [dir, scale, names] of PIECES) for (const word of names.split(/\s+/).filter(Boolean)) {
  const [from, as] = word.split('='), cloth = from.endsWith('*') || as?.endsWith('*'), wooden = from.endsWith('!'), stony = from.endsWith('%'), file = from.replace(/[*!%]/, ''), id = (as ?? file).replace(/[*!%]/, ''), p = path.join(src, dir, `${file}.glb`);
  if (!existsSync(p)) { console.log('missing', p); continue; }
  const doc = await io.read(p), P = [], N = [], C = [], I = [], seen = new Map();
  const walk = async (node, up) => {
    const m = mul(up, node.getMatrix()), mesh = node.getMesh();
    if (mesh) for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0'), mat = prim.getMaterial(), t = mat?.getBaseColorTexture(), px = t ? await pixels(t) : null, f = mat?.getBaseColorFactor() ?? [1, 1, 1, 1], ix = prim.getIndices(), n = ix ? ix.getCount() : pos.getCount(), a = [], q = [], w = [];
      const lin = (x) => Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
      for (let i = 0; i < n; i++) {
        const v = ix ? ix.getScalar(i) : i; pos.getElement(v, a); nor.getElement(v, q); let c = [lin(f[0]), lin(f[1]), lin(f[2])];
        if (px && uv) { uv.getElement(v, w); const x = Math.min(px.w - 1, Math.floor((((w[0] % 1) + 1) % 1) * px.w)), y = Math.min(px.h - 1, Math.floor((((w[1] % 1) + 1) % 1) * px.h)), o = (y * px.w + x) * 4; c = [px.data[o], px.data[o + 1], px.data[o + 2]]; }
        const col = tone(c, cloth, wooden, stony), wp = [0, 1, 2].map((r) => (m[r] * a[0] + m[4 + r] * a[1] + m[8 + r] * a[2] + m[12 + r]) * scale); let nn = [0, 1, 2].map((r) => m[r] * q[0] + m[4 + r] * q[1] + m[8 + r] * q[2]); const nl = Math.hypot(...nn) || 1; nn = nn.map((x) => x / nl);
        const key = [...wp.map((x) => Math.round(x * 400)), ...nn.map((x) => Math.round(x * 12)), ...col.map((x) => x >> 2)].join(); if (!seen.has(key)) { seen.set(key, P.length / 3); P.push(...wp); N.push(...nn); C.push(...col); } I.push(seen.get(key));
      }
    }
    for (const c of node.listChildren()) await walk(c, m);
  };
  for (const n of doc.getRoot().listScenes()[0].listChildren()) await walk(n, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  // centred, standing on 0 (things for the hand or the wall keep their own pivot in x and z only)
  const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  const mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2], size = hi.map((x, i) => x - lo[i]), k = Math.max(...size) / 32000; for (let i = 0; i < P.length; i++) P[i] = Math.round((P[i] - mid[i % 3]) / k);
  const count = P.length / 3; head.pieces[id] = { n: count, t: I.length, k: Math.round(k * 1e9) / 1e9, s: size.map((x) => Math.round(x * 100) / 100), p: put(Int16Array.from(P)), q: put(Int8Array.from(N, (x) => Math.round(x * 127))), c: put(Uint8Array.from(C)), i: put(Uint16Array.from(I)) }; tris += I.length / 3; verts += count;
}
function mul(a, b) { const o = []; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o.push([0, 1, 2, 3].reduce((s, k) => s + a[r + 4 * k] * b[k + 4 * c], 0)); return o; }
let js = Buffer.from(JSON.stringify(head)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
const h = Buffer.alloc(8); h.write('APXP'); h.writeUInt32LE(js.length, 4); writeFileSync('public/models/props.bin', Buffer.concat([h, js, ...chunks]));
console.log(Object.keys(head.pieces).length, 'pieces', Math.round(tris), 'triangles', verts, 'corners', 8 + js.length + bytes, 'bytes');
