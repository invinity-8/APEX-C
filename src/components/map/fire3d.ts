/**
 * APEX 4.2 – fire that burns. Every flame is one card that turns to the camera; what is on it is painted by the graphics card for every
 * moment anew: tongues that climb, tear off and vanish, a white-hot heart, a red rim, sparks that fly up. All flames share one material
 * per colour, so a hall full of candles costs hardly more than one.
 */
import * as THREE from 'three';

/** Seconds; the map's loop moves it on. */
export const fireTime = { value: 0 };
export type FireKind = 'fire' | 'cold' | 'green' | 'violet' | 'gold' | 'dark' | 'blue';
const TONES: Record<FireKind, [string, string, string, string]> = {
  fire: ['#fff6cf', '#ffc23a', '#ff6a1a', '#b81f08'], cold: ['#ffffff', '#c9f2ff', '#5fc0ff', '#1c5fc0'], green: ['#f6ffd8', '#c6f55a', '#4fbf3a', '#14612c'],
  violet: ['#fdeaff', '#e0a0ff', '#9a4bf0', '#3a1590'], gold: ['#ffffff', '#fff0b0', '#ffcf4a', '#c07a14'], dark: ['#cdb6ff', '#7d5fc0', '#3a2370', '#0e0620'], blue: ['#ffffff', '#bfe0ff', '#4a8dff', '#1b36a8'],
};
const NOISE = `
  float h21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { return vn(p) * 0.55 + vn(p * 2.03 + 7.1) * 0.29 + vn(p * 4.1 + 3.7) * 0.16; }`;
const VERT = `
  varying vec2 vUv; varying float vSeed; varying float vTall;
  #include <fog_pars_vertex>
  void main() {
    mat4 M = modelMatrix;
    #ifdef USE_INSTANCING
      M = modelMatrix * instanceMatrix;
    #endif
    vUv = uv; vec4 at = M * vec4(0.0, 0.0, 0.0, 1.0); vSeed = fract(sin(dot(at.xz, vec2(12.9898, 78.233))) * 43758.5453) * 37.0;
    vec2 size = vec2(length(M[0].xyz), length(M[1].xyz)); vTall = size.y;
    // turned to the camera around the upright axis, a little also when seen from above
    vec3 to = cameraPosition - at.xyz; vec2 flat2 = normalize(to.xz + vec2(1e-5)); vec3 side = vec3(flat2.y, 0.0, -flat2.x), up = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(cross(normalize(to), side)), 0.35));
    vec3 world = at.xyz + side * position.x * size.x + up * position.y * size.y + normalize(to) * 0.04 * size.x;
    vec4 mvPosition = viewMatrix * vec4(world, 1.0); gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const FRAG = `
  uniform float uTime, uOpacity; uniform vec3 c0, c1, c2, c3; varying vec2 vUv; varying float vSeed; varying float vTall;
  #include <fog_pars_fragment>
  ${NOISE}
  void main() {
    float t = uTime * (1.15 + 0.25 / max(0.35, vTall)) + vSeed; vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
    // the whole flame leans in the wind, the more the higher
    p.x += (vn(vec2(t * 0.9, vSeed)) - 0.5) * 0.75 * p.y * p.y + sin(t * 3.1 + p.y * 5.0) * 0.05 * p.y;
    float n = fbm(vec2(p.x * 1.9 + vSeed, p.y * 1.7 - t * 1.75)), fine = fbm(vec2(p.x * 4.2 - vSeed, p.y * 3.4 - t * 2.9));
    // a drop: round below, drawn out above, eaten away by the noise
    float wide = mix(0.74, 0.1, pow(clamp(p.y, 0.0, 1.0), 0.85)) * smoothstep(-0.03, 0.2, p.y);
    float body = 1.0 - abs(p.x) / max(0.001, wide * (0.72 + n * 0.75));
    float heat = body * 0.86 + (n - 0.5) * (1.0 + p.y * 1.5) + (fine - 0.5) * (0.45 + p.y * 0.9) - p.y * 0.86 + 0.18;
    heat *= smoothstep(0.0, 0.07, p.y);
    float a = smoothstep(0.06, 0.2, heat);
    vec3 c = mix(c3, c2, smoothstep(0.08, 0.3, heat)); c = mix(c, c1, smoothstep(0.36, 0.66, heat)); c = mix(c, c0, smoothstep(0.8, 1.12, heat));
    // sparks
    vec2 g = vec2(vUv.x * 7.0, vUv.y * 5.0 - t * 1.1); g.x += sin(vUv.y * 9.0 + t) * 0.35; vec2 id = floor(g), f = fract(g) - 0.5; float r = h21(id + floor(vSeed)); float s = step(0.86, r) * smoothstep(0.13, 0.0, length(f - vec2((r - 0.93) * 4.0, (fract(r * 91.0) - 0.5) * 0.5))) * smoothstep(0.95, 0.5, vUv.y) * smoothstep(0.18, 0.4, vUv.y) * smoothstep(1.0, 0.35, abs(p.x) * 1.5);
    c = mix(c, mix(c1, c0, 0.4), s * (1.0 - a)); a = max(a, s) * uOpacity; if (a < 0.02) discard;
    gl_FragColor = vec4(c * (1.0 + 0.35 * smoothstep(0.5, 1.0, heat)), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;
const mats = new Map<string, THREE.ShaderMaterial>();
const col = (c: string) => new THREE.Color(c);
export function fireMaterial(kind: FireKind = 'fire', own = false): THREE.ShaderMaterial {
  const hit = mats.get(kind); if (hit && !own) return hit; const [a, b, c, d] = TONES[kind];
  const m = new THREE.ShaderMaterial({ uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: fireTime, uOpacity: { value: 1 }, c0: { value: col(a) }, c1: { value: col(b) }, c2: { value: col(c) }, c3: { value: col(d) } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true });
  m.uniforms.uTime = fireTime; m.userData.shared = !own; if (!own) mats.set(kind, m); return m;
}
let card: THREE.BufferGeometry | null = null;
const cardGeo = () => { if (!card) { card = new THREE.PlaneGeometry(1, 1); card.translate(0, 0.5, 0); card.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1.2); } return card; };
/** A flame `w` wide and `h` high, standing on its foot. */
export function flameCard(w: number, h: number, kind: FireKind = 'fire', own = false): THREE.Mesh { const m = new THREE.Mesh(cardGeo(), fireMaterial(kind, own)); m.scale.set(w, h, w); m.renderOrder = 3; m.castShadow = false; m.receiveShadow = false; m.userData.fire = true; return m; }
let glowTex: THREE.Texture | null = null;
/** A round soft light spot (additive), for the ground and for halos. */
export function glowTexture(): THREE.Texture { if (glowTex) return glowTex; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64); for (const [o, a] of [[0, 1], [0.18, 0.72], [0.42, 0.3], [0.7, 0.08], [1, 0]]) r.addColorStop(o, `rgba(255,255,255,${a})`); g.fillStyle = r; g.fillRect(0, 0, 128, 128); glowTex = new THREE.CanvasTexture(c); return glowTex; }
const glowMats = new Map<string, THREE.MeshBasicMaterial>(); let flat: THREE.BufferGeometry | null = null;
/** The warm light a fire throws on the ground around it. */
export function groundGlow(r: number, colour = '#ff8a2a', opacity = 0.34): THREE.Mesh { const k = `${colour}${opacity}`; let m = glowMats.get(k); if (!m) { m = new THREE.MeshBasicMaterial({ map: glowTexture(), color: colour, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); glowMats.set(k, m); } if (!flat) { flat = new THREE.PlaneGeometry(2, 2); flat.rotateX(-Math.PI / 2); } const o = new THREE.Mesh(flat, m); o.scale.setScalar(r); o.position.y = 0.03; o.renderOrder = 2; return o; }
/** A whole fire: a few tongues of different height around the middle and the light below. `s` 1 = a camp fire. */
const SMOKE = `
  uniform float uTime, uOpacity; varying vec2 vUv; varying float vSeed; varying float vTall;
  #include <fog_pars_fragment>
  ${NOISE}
  void main() { float t = uTime * 0.32 + vSeed; vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y); p.x += (vn(vec2(p.y * 1.6 - t * 1.6, vSeed)) - 0.5) * 1.1 * p.y; float n = fbm(vec2(p.x * 1.7 + vSeed, p.y * 2.3 - t * 2.2)); float w = 0.2 + p.y * 0.62, a = smoothstep(1.0, 0.1, abs(p.x) / w + (0.5 - n) * 1.5) * smoothstep(0.0, 0.22, p.y) * smoothstep(1.0, 0.45, p.y) * 0.42 * uOpacity; if (a < 0.01) discard; gl_FragColor = vec4(mix(vec3(0.16, 0.15, 0.15), vec3(0.55, 0.53, 0.51), n), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;
let smokeMat: THREE.ShaderMaterial | null = null;
/** Smoke that drifts up and thins out. */
export function smokeCard(w: number, h: number): THREE.Mesh { if (!smokeMat) { smokeMat = new THREE.ShaderMaterial({ uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: fireTime, uOpacity: { value: 1 } }, vertexShader: VERT, fragmentShader: SMOKE, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true }); smokeMat.uniforms.uTime = fireTime; } const m = new THREE.Mesh(cardGeo(), smokeMat); m.scale.set(w, h, w); m.renderOrder = 4; m.userData.fire = true; return m; }
export function campFire(s = 1, kind: FireKind = 'fire', glow = true): THREE.Group { const g = new THREE.Group(); g.add(flameCard(1.15 * s, 1.45 * s, kind)); if (s > 0.55) for (const [x, z, k] of [[-0.17, 0.1, 0.62], [0.18, 0.06, 0.7], [0.02, -0.16, 0.8]]) { const f = flameCard(0.95 * s * k, 1.25 * s * k, kind); f.position.set(x * s, 0, z * s); g.add(f); } if (glow) g.add(groundGlow(1.5 * s, TONES[kind][2])); g.userData.fire = true; return g; }
/** All flames of a map in a few instanced meshes (one per colour): takes the cards out of `from`. */
export function batchFire(from: THREE.Object3D[]): THREE.InstancedMesh[] {
  const by = new Map<THREE.Material, THREE.Mesh[]>(); for (const o of from) { o.updateMatrixWorld(true); o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && m.userData.fire && (m.material as THREE.ShaderMaterial).isShaderMaterial) by.set(m.material as THREE.Material, [...(by.get(m.material as THREE.Material) ?? []), m]); }); }
  return [...by].map(([mat, list]) => { const all = new THREE.InstancedMesh(cardGeo().clone(), mat, list.length); list.forEach((m, i) => { all.setMatrixAt(i, m.matrixWorld); m.removeFromParent(); }); all.instanceMatrix.needsUpdate = true; all.renderOrder = 3; all.frustumCulled = false; all.castShadow = all.receiveShadow = false; all.userData.fire = true; return all; });
}
