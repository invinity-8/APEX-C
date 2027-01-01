/**
 * APEX 3.2 – trees, bushes, ferns, flowers, mushrooms, grass and rocks for the 3D map: models of Quaternius' “Stylized
 * Nature MegaKit” (CC0, quaternius.com), made small by dev/build-nature.mjs. One draw call per model and material however
 * many stand on the map (instancing); leaves sway, take the season's and the map's colours, and every plant differs a
 * little. Until the file is there (or without it) the map uses the simple built-in plants.
 */
import * as THREE from 'three';

export interface NaturePart { geo: THREE.BufferGeometry; mat: string; leafy: boolean; count: number }
export interface NatureModel { parts: NaturePart[]; height: number; radius: number }
const models = new Map<string, NatureModel>();
const textures = new Map<string, THREE.Texture | null>();
let state: 'none' | 'loading' | 'ready' | 'failed' = 'none';
const waiting = new Set<() => void>();
export const natureReady = () => state === 'ready';
/** Loads the plants once; `then` is called when they are there (never when the file is missing). */
export function loadNature(then?: () => void): () => void {
  if (state === 'ready') { then?.(); return () => undefined; }
  if (then) waiting.add(then);
  if (state === 'none' && typeof document !== 'undefined') {
    state = 'loading';
    void (async () => {
      try {
        const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
        const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${import.meta.env?.BASE_URL ?? '/'}models/nature.glb`);
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh; if (!m.isMesh) return;
          const mat = m.material as THREE.MeshStandardMaterial;
          if (!textures.has(mat.name)) { const t = mat.map; if (t) { t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace; } textures.set(mat.name, t); }
          // plain floats in model space (the file stores small integers)
          const geo = new THREE.BufferGeometry(), src = m.geometry;
          for (const a of ['position', 'normal', 'uv'] as const) { const s = src.getAttribute(a); if (!s) continue; const f = new Float32Array(s.count * s.itemSize); for (let i = 0; i < s.count; i++) for (let k = 0; k < s.itemSize; k++) f[i * s.itemSize + k] = s.getComponent(i, k); geo.setAttribute(a, new THREE.BufferAttribute(f, s.itemSize)); }
          geo.setIndex(src.index); geo.applyMatrix4(m.matrixWorld);
          // a primitive of a group: the model's name is on the group
          const name = (/_\d+$/.test(m.name) && o.parent && o.parent !== gltf.scene ? o.parent.name : m.name) || o.parent!.name;
          const hit = models.get(name) ?? { parts: [], height: 0, radius: 0 };
          hit.parts.push({ geo, mat: mat.name, leafy: /Leaves|Leaf|Grass|Flowers/.test(mat.name), count: geo.index!.count });
          geo.computeBoundingBox(); hit.height = Math.max(hit.height, geo.boundingBox!.max.y); hit.radius = Math.max(hit.radius, geo.boundingBox!.max.x, -geo.boundingBox!.min.x);
          models.set(name, hit);
        });
        state = 'ready'; for (const f of waiting) f();
      } catch { state = 'failed'; }
      waiting.clear();
    })();
  }
  return () => { if (then) waiting.delete(then); };
}
export const natureModel = (name: string) => models.get(name);
export const natureNames = () => [...models.keys()];

/** Leaves between the camera and one of these points (figures, the hex under the pointer) become see-through. */
const WATCH = 12;
export const watched = { points: { value: Array.from({ length: WATCH }, () => new THREE.Vector3(0, -999, 0)) }, count: { value: 0 } };
export function watch(points: THREE.Vector3[]) { watched.count.value = Math.min(WATCH, points.length); for (let i = 0; i < watched.count.value; i++) watched.points.value[i].copy(points[i]); }

/** How rocks look: mossy in the green, bare in caves and snow, sandstone in the desert. */
export type RockLook = 'moss' | 'bare' | 'sand' | 'snow';

/** Material of a part. Leaves and grass: colour from the instance, darker inside and below, swaying. */
export function natureMaterial(name: string, height: number, time: { value: number }, rock: RockLook, sway: boolean, simple = false): THREE.Material {
  const mask = /^(Leaves_|Leaves$|Grass|Flowers)/.test(name), tree = /^Leaves_|^Grass/.test(name), stone = /Rocks/.test(name);
  // `simple`: a cheaper light model for weak devices
  const m = new (simple ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial)({ map: textures.get(name) ?? null, ...(simple ? {} : { roughness: stone ? 0.95 : 1, metalness: 0 }), ...(mask ? { side: THREE.DoubleSide, ...(name === 'Grass' ? {} : { alphaTest: 0.4 }) } : {}) });
  if (!stone) m.transparent = true; // drawn after the solid things, so a figure shows through the crown above it
  // APEX 3.8 – leaves are drawn once, not twice (back and front apart), and one program serves plants of every height
  if (mask) m.forceSinglePass = true; const uHigh = { value: height };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time; sh.uniforms.uHigh = uHigh;
    if (!stone) {
      // see-through in front of figures: worked out per corner, not per pixel (cheap); really transparent since 3.7
      sh.uniforms.uWatch = watched.points; sh.uniforms.uWatchN = watched.count;
      sh.vertexShader = `uniform vec3 uWatch[${WATCH}];\nuniform int uWatchN;\nvarying float vHide;\n${sh.vertexShader}`.replace('#include <project_vertex>', `#include <project_vertex>
        #ifdef USE_INSTANCING
          vec3 leafW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vec3 leafW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif
        vHide = 0.0;
        for (int i = 0; i < ${WATCH}; i++) {
          if (i >= uWatchN) break;
          vec3 way = uWatch[i] - cameraPosition; float len = length(way); way /= len;
          vec3 rel = leafW - cameraPosition; float along = dot(rel, way);
          if (along < len - 0.6) vHide = max(vHide, 1.0 - smoothstep(1.0, 1.9, length(rel - way * along)));
        }`);
      sh.fragmentShader = `varying float vHide;\n${sh.fragmentShader}`.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n          gl_FragColor.a = 1.0 - vHide * 0.86;');
    }
    if (mask) {
      sh.vertexShader = `uniform float uTime, uHigh;\nvarying float vUp;\n${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        vUp = clamp(position.y / uHigh, 0.0, 1.0);
        ${sway ? `#ifdef USE_INSTANCING
          vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float gust = sin(uTime * 1.3 + root.x * 0.35 + root.z * 0.28) * 0.6 + sin(uTime * 2.9 + root.x * 1.3 + position.y) * 0.25;
          transformed.x += gust * vUp * vUp * uHigh * 0.022;
          transformed.z += gust * vUp * vUp * uHigh * 0.014;
          transformed += normal * sin(uTime * 3.1 + position.x * 2.1 + position.z * 1.7) * uHigh * 0.0022;
        #endif` : ''}`);
      sh.fragmentShader = `varying float vUp;\n${sh.fragmentShader}`
        // both sides of a leaf are lit like the crown they belong to
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= ${tree ? 'mix(vec3(0.50, 0.56, 0.62), vec3(1.22, 1.16, 0.96), smoothstep(0.0, 1.0, vUp))' : 'mix(vec3(0.75), vec3(1.1), vUp)'};`)
        // light shining through
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.10;');
    } else if (name === 'Bark_NormalTree' || name === 'Bark_Pine') {
      // the kit's bark is very red; ours is weathered
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nfloat wood = dot(diffuseColor.rgb, vec3(0.4, 0.4, 0.2));\ndiffuseColor.rgb = mix(vec3(wood) * vec3(1.12, 0.98, 0.80), diffuseColor.rgb, 0.45);');
    } else if (stone && rock !== 'moss') {
      const c = rock === 'sand' ? 'vec3(1.75, 1.35, 0.85)' : rock === 'snow' ? 'vec3(1.35, 1.45, 1.6)' : 'vec3(1.05, 1.02, 0.98)';
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\nfloat grey = dot(diffuseColor.rgb, vec3(0.35, 0.5, 0.15));\ndiffuseColor.rgb = pow(vec3(grey), vec3(0.85)) * ${c};`);
    }
  };
  m.customProgramCacheKey = () => `nature:${stone ? `stone:${rock}` : mask ? (tree ? 'tree' : 'leaf') : /^Bark_(NormalTree|Pine)$/.test(name) ? 'bark' : 'plain'}:${sway}:${simple}`;
  return m;
}

/** Collects plants and turns them into instanced meshes. */
/** APEX 4.8 – leaves as they are in an old wood: darker and a little less sweet, the greens more than the blossoms. */
const HSL = { h: 0, s: 0, l: 0 };
const weathered = (c: THREE.Color): THREE.Color => { c.getHSL(HSL); const green = HSL.h > 0.14 && HSL.h < 0.45; return c.setHSL(green ? HSL.h + 0.014 : HSL.h, HSL.s * (green ? 0.86 : 0.9), Math.max(HSL.l * (green ? 0.8 : 0.92), Math.min(HSL.l, 0.15))); };
export class Planter {
  private list = new Map<string, Array<{ m: THREE.Matrix4; c: THREE.Color; leaf: THREE.Color }>>();
  private static q = new THREE.Quaternion(); private static up = new THREE.Vector3(0, 1, 0);
  /** `leaf`: colour of leaves (trees, bushes, grass); `tint` multiplies wood, stone and flowers. */
  add(name: string, x: number, y: number, z: number, turn: number, size: number, leaf: THREE.Color, tint = 1, squash = 1) {
    if (!models.has(name)) return;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Planter.q.setFromAxisAngle(Planter.up, turn).clone(), new THREE.Vector3(size, size * squash, size));
    const l = this.list.get(name); const it = { m, c: new THREE.Color(tint, tint, tint), leaf: weathered(leaf.clone()) };
    if (l) l.push(it); else this.list.set(name, [it]);
  }
  get size() { return [...this.list.values()].reduce((n, l) => n + l.length, 0); }
  /** `leaves`: share of the leaf cards drawn (quality). */
  build(o: { time: { value: number }; rock: RockLook; leaves: number; sway: boolean; shadow: boolean; simple?: boolean; own: <M extends THREE.Material>(m: M) => M }): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = [], mats = new Map<string, THREE.Material>();
    for (const [name, items] of this.list) {
      const model = models.get(name)!, small = model.height * items[0].m.getMaxScaleOnAxis() < 0.5;
      for (const p of model.parts) {
        const key = `${p.mat}|${p.leafy ? model.height.toFixed(1) : ''}`;
        let mat = mats.get(key); if (!mat) { const raw = natureMaterial(p.mat, model.height, o.time, o.rock, o.sway && p.leafy, o.simple); raw.userData.snowy = !/Grass|Flower/i.test(p.mat); mat = o.own(raw); mats.set(key, mat); }
        const geo = p.geo.clone(); // the attributes are shared on the graphics card only per geometry; cheap for these sizes
        if (p.leafy && o.leaves < 1 && p.count > 900) geo.setDrawRange(0, Math.floor((p.count * o.leaves) / 6) * 6);
        const mesh = new THREE.InstancedMesh(geo, mat, items.length);
        const coloured = /^Leaves_|^Grass/.test(p.mat);
        items.forEach((it, i) => { mesh.setMatrixAt(i, it.m); mesh.setColorAt(i, coloured ? it.leaf : it.c); });
        mesh.castShadow = o.shadow && !small; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.userData.nature = name;
        out.push(mesh);
      }
    }
    return out;
  }
}
