/**
 * APEX 4.10 – what lies on the ground and hangs in the air: mist that follows the land, footprints in snow, sand and mud, dust
 * and splashes under the feet, and what drifts through the air of a land (pollen, fireflies, embers, blown sand, spores).
 * Everything moves on the graphics card; the page only writes down where a foot came down.
 */
import * as THREE from 'three';
import type { Ground } from '../../audio/score';
import type { Land } from '../../campaign/biomes';

const NOISE = `float h21(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
  float fbm(vec2 p){ return vn(p) * 0.55 + vn(p * 2.03 + 7.1) * 0.28 + vn(p * 4.1 + 3.7) * 0.17; }`;

export interface Layer { group: THREE.Object3D; step: (sec: number, centre: THREE.Vector3) => void; dispose: () => void }
/** Mist on the ground. `ground`: height of the land (also outside the map); `amount` 0–1. */
export function buildGroundMist(amount: number, color: number, radius: number, ground: (x: number, z: number) => number, layers = 2): Layer {
  const group = new THREE.Group(), time = { value: 0 }, mats: THREE.ShaderMaterial[] = [], geos: THREE.BufferGeometry[] = [], size = radius * 2.3, n = 84, w = n + 1; group.name = 'mist';
  const plane = new THREE.PlaneGeometry(size, size, n, n); plane.rotateX(-Math.PI / 2); const at = plane.attributes.position, land = new Float32Array(w * w); for (let i = 0; i < at.count; i++) land[i] = ground(at.getX(i), at.getZ(i));
  // mist does not climb over every stone: it lies like water that is not quite still, deep in the hollows and thin on the rises
  let calm = Float32Array.from(land); for (let k = 0; k < 14; k++) { const next = new Float32Array(calm.length); for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { let sum = 0, c = 0; for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) { const a = x + dx, b = y + dy; if (a < 0 || b < 0 || a >= w || b >= w) continue; sum += calm[b * w + a]; c++; } next[y * w + x] = sum / c; } calm = next; }
  for (let l = 0; l < layers; l++) {
    const g = l ? plane.clone() : plane, pos = g.attributes.position, over = new Float32Array(pos.count); for (let i = 0; i < pos.count; i++) { const y = calm[i] + 0.3 + l * 0.38; pos.setY(i, y); over[i] = y - land[i]; } g.setAttribute('aOver', new THREE.BufferAttribute(over, 1)); geos.push(g);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: time, uColor: { value: new THREE.Color(color) }, uAmount: { value: amount * (l ? 0.42 : 0.62) }, uR: { value: size / 2 }, uSeed: { value: l * 17.3 } },
      vertexShader: 'attribute float aOver; varying float vO; varying vec2 vP; varying float vD; void main(){ vO = aOver; vP = position.xz; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform float uTime, uAmount, uR, uSeed; uniform vec3 uColor; varying float vO; varying vec2 vP; varying float vD; ${NOISE}
        void main(){ vec2 p = vP * 0.2 + uSeed + vec2(uTime * 0.035, uTime * 0.014); float f = fbm(p + fbm(p * 1.7 - uTime * 0.02) * 0.9); float a = smoothstep(0.36, 0.74, f) * uAmount * smoothstep(0.0, 0.42, vO) * (1.0 - smoothstep(uR * 0.55, uR, length(vP))) * smoothstep(1.5, 7.0, vD); if (a < 0.004) discard; gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
        }` }); mats.push(m);
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 4 + l; group.add(mesh);
  }
  return { group, step: (sec) => { time.value = sec; }, dispose: () => { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); } };
}

interface Air { n: number; /** world units a second */ v: [number, number, number]; wobble: number; size: number; a: string; b: string; /** shines by itself */ glow?: boolean; /** goes on and off */ blink?: boolean; alpha: number; /** how high it hangs */ h?: number; streak?: boolean }
const AIR = (land: Land, night: boolean, inside: boolean): Air[] => {
  if (inside) return [{ n: 120, v: [0.05, -0.04, 0.03], wobble: 0.5, size: 2.2, a: '#e8d8b8', b: '#b8a888', alpha: 0.35 }];
  const pollen: Air = { n: 110, v: [0.22, 0.03, 0.1], wobble: 0.7, size: 2.4, a: '#fff6d0', b: '#f0e0a0', alpha: 0.5 }, flies: Air = { n: 70, v: [0.06, 0.02, 0.05], wobble: 1.6, size: 5, a: '#d8ff6a', b: '#ffe070', glow: true, blink: true, alpha: 0.95, h: 3 };
  switch (land) {
    case 'forest': case 'plains': case 'jungle': return night ? [flies] : [pollen, ...(land === 'forest' ? [{ n: 16, v: [0.35, -0.55, 0.2], wobble: 1.4, size: 6, a: '#8aa03a', b: '#c0902e', alpha: 0.85 } as Air] : [])];
    case 'swamp': return [{ ...flies, n: night ? 80 : 26, a: '#9aff8a', b: '#6affc0' }, { n: 90, v: [0.08, 0.02, 0.05], wobble: 1, size: 2, a: '#3a3a28', b: '#585838', alpha: 0.6, h: 3 }];
    case 'desert': case 'redrock': return [{ n: 420, v: [5.2, 0.05, 1.6], wobble: 0.5, size: 2.4, a: land === 'desert' ? '#ecd49a' : '#d89060', b: land === 'desert' ? '#d8b878' : '#b86a42', alpha: 0.5, h: 2.6 }];
    case 'hell': case 'ember': case 'volcanic': return [{ n: 170, v: [0.3, 1.25, 0.15], wobble: 0.9, size: 3.4, a: '#ff7a1a', b: '#ffc24a', glow: true, alpha: 0.95, h: 9 }, { n: 200, v: [0.25, -0.35, 0.1], wobble: 0.8, size: 3, a: '#6a625c', b: '#3a3430', alpha: 0.6, h: 11 }];
    case 'fey': return [{ ...flies, n: 120, a: '#ffb0f0', b: '#a0e8ff', h: 5 }]; case 'heaven': return [{ n: 130, v: [0.05, 0.16, 0.04], wobble: 0.6, size: 3.2, a: '#ffe9a0', b: '#ffffff', glow: true, blink: true, alpha: 0.7, h: 8 }];
    case 'underdark': case 'fungal': return [{ n: 150, v: [0.04, 0.12, 0.03], wobble: 0.8, size: 3.6, a: land === 'fungal' ? '#7affc8' : '#9a8aff', b: '#6ac8ff', glow: true, blink: true, alpha: 0.75, h: 6 }]; case 'cave': return [{ n: 110, v: [0.05, -0.05, 0.03], wobble: 0.5, size: 2.2, a: '#c8b898', b: '#8a8070', alpha: 0.4 }];
    case 'shadow': return [{ n: 120, v: [0.15, 0.25, 0.1], wobble: 1.3, size: 5, a: '#2a2438', b: '#4a4060', alpha: 0.5, h: 5 }]; case 'sea': return [{ n: 120, v: [0.02, 0.9, 0.02], wobble: 0.4, size: 4, a: '#bff0ff', b: '#e8ffff', alpha: 0.55, h: 10 }, { n: 120, v: [0.1, 0.02, 0.05], wobble: 0.6, size: 2, a: '#d8f0e0', b: '#a8d8c8', alpha: 0.5 }];
    case 'snow': return [{ n: 130, v: [1.5, -0.1, 0.5], wobble: 0.8, size: 2.2, a: '#ffffff', b: '#dceaff', glow: true, blink: true, alpha: 0.6, h: 3 }]; case 'sky': return [{ n: 60, v: [1.4, 0.05, 0.4], wobble: 0.6, size: 4, a: '#ffffff', b: '#e8f2ff', alpha: 0.45 }];
    case 'clockwork': return [{ n: 60, v: [0.1, 0.7, 0.05], wobble: 0.3, size: 3, a: '#ffb050', b: '#ffe0a0', glow: true, alpha: 0.7 }]; case 'town': return night ? [] : [{ ...pollen, n: 50 }]; default: return night ? [] : [{ ...pollen, n: 60 }];
  }
};
/** What drifts through the air of this land. */
export function buildAir(land: Land, night: boolean, inside: boolean, quality = 1): Layer {
  const group = new THREE.Group(), time = { value: 0 }, centre = { value: new THREE.Vector3() }, trash: Array<{ dispose: () => void }> = [], BOX = 34; group.name = 'air'; let s = 17; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (const k of AIR(land, night, inside)) {
    const n = Math.round(k.n * quality), H = k.h ?? 6, pos = new Float32Array(n * 3), seed = new Float32Array(n); for (let i = 0; i < n; i++) { pos.set([(rnd() - 0.5) * BOX, rnd() * H, (rnd() - 0.5) * BOX], i * 3); seed[i] = rnd(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, ...(k.glow ? { blending: THREE.AdditiveBlending } : {}), uniforms: { uTime: time, uC: centre, uV: { value: new THREE.Vector3(...k.v) }, uA: { value: new THREE.Color(k.a) }, uB: { value: new THREE.Color(k.b) }, uAlpha: { value: k.alpha } },
      vertexShader: `uniform float uTime; uniform vec3 uC, uV, uA, uB; attribute float aSeed; varying float vA; varying vec3 vC;
        void main(){ vec3 p = position + uV * uTime * (0.6 + aSeed * 0.8); float w = aSeed * 62.8; p += vec3(sin(uTime * 0.7 + w), sin(uTime * 0.9 + w * 1.7) * 0.5, cos(uTime * 0.6 + w * 1.3)) * ${k.wobble.toFixed(2)};
          p.y = mod(p.y, ${H.toFixed(1)}); p.xz = mod(p.xz - uC.xz + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + uC.xz; float y = p.y / ${H.toFixed(1)}; p.y += uC.y + 0.1;
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(${(k.size * 16).toFixed(1)} * (0.6 + aSeed * 0.8) / -mv.z, 1.0, ${(k.size * 3).toFixed(1)});
          vA = smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.75, 1.0, y)) * (1.0 - smoothstep(12.0, 17.0, length(p.xz - uC.xz))) ${k.blink ? '* pow(0.5 + 0.5 * sin(uTime * (0.8 + aSeed * 1.6) + w), 3.0)' : ''}; vC = mix(uA, uB, fract(aSeed * 7.3)); }`,
      fragmentShader: `uniform float uAlpha; varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; gl_FragColor = vec4(vC, uAlpha * vA * (1.0 - d * d));
#include <colorspace_fragment>
}` });
    const o = new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = 6; group.add(o); trash.push(g, m);
  }
  return { group, step: (sec, c) => { time.value = sec % 3600; centre.value.copy(c); }, dispose: () => trash.forEach((x) => x.dispose()) };
}

// ---------------------------------------------------------------- feet
/** How a footprint looks on this ground: colour, how deep, how long it stays (s). */
const PRINT: Partial<Record<Ground, [string, number, number]>> = { snow: ['#5f7c98', 0.55, 70], sand: ['#7d5f36', 0.42, 45], mud: ['#1c150d', 0.5, 50], ash: ['#14100e', 0.45, 45], dirt: ['#2a1d10', 0.22, 25], ice: ['#8fb0c8', 0.18, 12] };
/** What flies up: colours, how much, whether it falls back quickly. */
const PUFF: Partial<Record<Ground, [string, string, number, number]>> = { snow: ['#ffffff', '#dfeaf6', 7, 0.9], sand: ['#e0c48a', '#c8a468', 8, 0.5], dirt: ['#a08662', '#8a7050', 4, 0.45], ash: ['#6a625c', '#3a3430', 7, 0.5], gravel: ['#b0a898', '#8a8278', 4, 0.6], water: ['#dff4ff', '#a8d8f0', 11, 1.7], mud: ['#3a2c1c', '#57432b', 5, 1.5], leaves: ['#8a7a3a', '#5f7a34', 4, 0.8], grass: ['#8ab04a', '#6a8a3a', 2, 0.9], crystal: ['#c8e0ff', '#ffffff', 3, 0.6] };
export class Feet {
  readonly group = new THREE.Group(); private prints: THREE.InstancedMesh; private born: THREE.InstancedBufferAttribute; private look: THREE.InstancedBufferAttribute; private tint: THREE.InstancedBufferAttribute; private dots: THREE.Points; private at = 0; private dot = 0; private time = { value: 0 }; private until = 0; private longest = 0;
  constructor(private max = 360, private specks = 520) {
    this.group.name = 'feet';
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); this.born = new THREE.InstancedBufferAttribute(new Float32Array(max).fill(-1e4), 1); this.look = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); this.tint = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); g.setAttribute('aBorn', this.born); g.setAttribute('aLook', this.look); g.setAttribute('aTint', this.tint);
    // aLook: 0 = a print, 1 = a ring on the water · how strong · how long it stays
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: { uTime: this.time }, vertexShader: 'attribute float aBorn; attribute vec3 aLook, aTint; uniform float uTime; varying vec2 vU; varying vec3 vC; varying float vK, vA, vAge; void main(){ float age = (uTime - aBorn) / max(0.01, aLook.z); vAge = age; vU = uv * 2.0 - 1.0; vC = aTint; vK = aLook.x; vA = aLook.y * (age < 0.0 || age > 1.0 ? 0.0 : 1.0 - age * age); vec3 p = position * (aLook.x > 0.5 ? 0.35 + age * 2.6 : 1.0); gl_Position = vA <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0); }',
      fragmentShader: 'varying vec2 vU; varying vec3 vC; varying float vK, vA, vAge; void main(){ float a; if (vK > 0.5) { float d = length(vU); a = smoothstep(0.62, 0.86, d) * (1.0 - smoothstep(0.86, 1.0, d)); } else { vec2 s = vU - vec2(0.0, 0.32), h = vU + vec2(0.0, 0.58); float sole = 1.0 - smoothstep(0.7, 1.0, length(s / vec2(0.78, 0.6))), heel = 1.0 - smoothstep(0.7, 1.0, length(h / vec2(0.6, 0.36))); a = max(sole, heel); } a *= vA; if (a < 0.01) discard; gl_FragColor = vec4(vC, a); }' });
    this.prints = new THREE.InstancedMesh(g, m, max); this.prints.frustumCulled = false; this.prints.renderOrder = 2; this.group.add(this.prints);
    const d = new THREE.BufferGeometry(); for (const [name, size] of [['position', 3], ['aVel', 3], ['aCol', 3], ['aBorn', 1], ['aLife', 1]] as const) d.setAttribute(name, new THREE.BufferAttribute(new Float32Array(specks * size).fill(name === 'aBorn' ? -1e4 : 0), size));
    const dm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: this.time }, vertexShader: 'attribute vec3 aVel, aCol; attribute float aBorn, aLife; uniform float uTime; varying vec3 vC; varying float vA; void main(){ float s = uTime - aBorn, k = s / max(0.01, aLife); vec3 p = position + aVel * s; p.y = max(position.y - 0.02, p.y - s * s * 2.6 * length(aVel.xz)); vC = aCol; vA = k < 0.0 || k > 1.0 ? 0.0 : (1.0 - k) * 0.8; vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = vA <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv; gl_PointSize = clamp((34.0 + k * 50.0) / -mv.z, 1.0, 9.0); }',
      fragmentShader: 'varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; gl_FragColor = vec4(vC, vA * (1.0 - d)); }' });
    this.dots = new THREE.Points(d, dm); this.dots.frustumCulled = false; this.dots.renderOrder = 5; this.group.add(this.dots);
  }
  /** A foot comes down. `side`: −1 left, 1 right. */
  put(at: THREE.Vector3, yaw: number, side: number, ground: Ground, size: number, sec: number) {
    const x = at.x + Math.cos(yaw) * 0.11 * side * size, z = at.z - Math.sin(yaw) * 0.11 * side * size, p = PRINT[ground], water = ground === 'water';
    if (p || water) {
      const i = this.at++ % this.max, c = new THREE.Color(p?.[0] ?? '#e8f8ff'), life = p?.[2] ?? 1.5, o = new THREE.Object3D(); o.position.set(x, at.y + 0.035, z); o.rotation.y = yaw + Math.PI; o.scale.set((water ? 0.8 : 0.16) * size, 1, (water ? 0.8 : 0.34) * size); o.updateMatrix(); this.prints.setMatrixAt(i, o.matrix); this.prints.instanceMatrix.needsUpdate = true;
      this.born.setX(i, sec); this.look.setXYZ(i, water ? 1 : 0, p?.[1] ?? 0.55, life); this.tint.setXYZ(i, c.r, c.g, c.b); this.born.needsUpdate = this.look.needsUpdate = this.tint.needsUpdate = true; if (!water) this.longest = Math.max(this.longest, sec + life);
    }
    const f = PUFF[ground]; if (f) {
      const g = this.dots.geometry, pos = g.attributes.position, vel = g.attributes.aVel, col = g.attributes.aCol, born = g.attributes.aBorn, life = g.attributes.aLife, a = new THREE.Color(f[0]), b = new THREE.Color(f[1]), n = Math.round(f[2] * Math.min(2.4, size));
      for (let j = 0; j < n; j++) { const i = this.dot++ % this.specks, w = Math.random() * 6.283, v = (0.2 + Math.random() * 0.5) * (ground === 'water' ? 1.5 : 1), c = a.clone().lerp(b, Math.random()); pos.setXYZ(i, x, at.y + 0.05, z); vel.setXYZ(i, Math.cos(w) * v, f[3] * (0.5 + Math.random() * 0.8), Math.sin(w) * v); col.setXYZ(i, c.r, c.g, c.b); born.setX(i, sec); life.setX(i, 0.45 + Math.random() * 0.5); }
      for (const x2 of [pos, vel, col, born, life]) x2.needsUpdate = true; this.until = sec + 1.6;
    } else if (water) this.until = sec + 1.6;
  }
  /** True while something still moves. */
  step(sec: number): boolean { this.time.value = sec; return sec < this.until; }
  /** Another map: nobody has walked here. */
  clear() { for (let i = 0; i < this.max; i++) this.born.setX(i, -1e4); this.born.needsUpdate = true; }
  dispose() { this.prints.geometry.dispose(); (this.prints.material as THREE.Material).dispose(); this.dots.geometry.dispose(); (this.dots.material as THREE.Material).dispose(); }
}

/** A guardian stands on a burning sign: rings and runes turn round his feet, sparks rise. `heat` 0–1: the nearer his end, the wilder. */
export class Sign {
  readonly group = new THREE.Group(); private mat: THREE.ShaderMaterial; private dots: THREE.ShaderMaterial; private geos: THREE.BufferGeometry[] = []; private light: THREE.Color;
  constructor(colour: string, size: number) {
    this.light = new THREE.Color(colour); this.group.name = 'sign'; const g = new THREE.PlaneGeometry(size * 2, size * 2); g.rotateX(-Math.PI / 2);
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { uTime: { value: 0 }, uC: { value: this.light }, uHeat: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime, uHeat; uniform vec3 uC; varying vec2 vU; ${NOISE} float ring(float d, float r, float w){ return smoothstep(w, 0.0, abs(d - r)); }
        void main(){ float d = length(vU), a = atan(vU.y, vU.x); float t = uTime * (0.25 + uHeat * 0.5); float s = ring(d, 0.93, 0.02) + ring(d, 0.72, 0.014) + ring(d, 0.4, 0.012); float cell = (a + t) * 12.0 / 6.28318; vec2 q = vec2(fract(cell) - 0.5, (d - 0.825) * 9.0); float id = floor(mod(cell, 12.0)); float rune = step(0.45, h21(floor(q * vec2(5.0, 3.0) + 9.0) + id * 3.1)) * step(abs(q.x), 0.3) * step(abs(q.y), 0.62); float star = smoothstep(0.03, 0.0, abs(d * cos(mod(a - t * 0.7, 2.0944) - 1.0472) - 0.36)) * step(d, 0.72); float glow = (1.0 - smoothstep(0.0, 1.0, d)) * (0.22 + uHeat * 0.3) * (0.7 + 0.5 * fbm(vU * 3.0 + uTime * 0.4)); float al = (s * 0.85 + rune * 0.7 + star * 0.7) * (0.55 + 0.25 * sin(uTime * (1.5 + uHeat * 4.0))) + glow; gl_FragColor = vec4(uC * (1.0 + uHeat * 0.6), al * (1.0 - smoothstep(0.95, 1.0, d))); }` });
    const disc = new THREE.Mesh(g, this.mat); disc.renderOrder = 3; disc.position.y = 0.05; this.group.add(disc); this.geos.push(g);
    const n = 70, p = new Float32Array(n * 3), seed = new Float32Array(n); for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * size * 0.95; p.set([Math.cos(a) * r, 0, Math.sin(a) * r], i * 3); seed[i] = Math.random(); } const d = new THREE.BufferGeometry(); d.setAttribute('position', new THREE.BufferAttribute(p, 3)); d.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1)); this.geos.push(d);
    this.dots = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.mat.uniforms, vertexShader: 'attribute float aSeed; uniform float uTime, uHeat; varying float vA; void main(){ float k = fract(uTime * (0.22 + uHeat * 0.3) * (0.6 + aSeed) + aSeed * 7.0); vec3 p = position; p.y = k * (2.2 + uHeat * 1.6); p.x += sin(uTime + aSeed * 40.0) * 0.18 * k; vA = (1.0 - k) * smoothstep(0.0, 0.1, k) * (0.5 + uHeat * 0.5); vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(52.0 * (0.5 + aSeed) / -mv.z, 1.0, 9.0); }', fragmentShader: 'uniform vec3 uC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; gl_FragColor = vec4(uC, vA * (1.0 - d)); }' });
    const o = new THREE.Points(d, this.dots); o.frustumCulled = false; this.group.add(o);
  }
  step(sec: number, heat: number) { this.mat.uniforms.uTime.value = sec; this.mat.uniforms.uHeat.value += (heat - this.mat.uniforms.uHeat.value) * 0.03; }
  dispose() { this.geos.forEach((g) => g.dispose()); this.mat.dispose(); this.dots.dispose(); }
}
