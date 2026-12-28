/**
 * APEX 3.3 – what nobody has seen yet: not a bare plate but slow mist over dim ground. Two sheets with drifting clouds,
 * thick where everything around is unknown, thinning out towards the ground the party knows.
 */
import * as THREE from 'three';
import { hexKey, neighbors, parseKey, type HexKey } from '../../game/hex';
import { HEX_SIZE, center } from './geometry';

const corner = (i: number) => { const a = (Math.PI / 180) * (60 * i - 30); return { x: Math.cos(a), z: Math.sin(a) }; };
export function buildMist(unknown: HexKey[], y: (k: HexKey) => number, time: { value: number }): { mesh: THREE.Group; colour: (dark: THREE.Color, light: THREE.Color) => void; dispose: () => void } {
  const set = new Set(unknown), dark = { value: new THREE.Color(0x20242c) }, light = { value: new THREE.Color(0x7a8088) }, group = new THREE.Group(), geos: THREE.BufferGeometry[] = [], mats: THREE.Material[] = [];
  // how deep a hex lies in the unknown: 0 at the rim
  const deep = new Map<HexKey, number>(); let ring = unknown.filter((k) => neighbors(parseKey(k)).some((n) => !set.has(hexKey(n)))); ring.forEach((k) => deep.set(k, 0));
  for (let d = 1; ring.length; d++) { const next: HexKey[] = []; for (const k of ring) for (const n of neighbors(parseKey(k)).map(hexKey)) if (set.has(n) && !deep.has(n)) { deep.set(n, d); next.push(n); } ring = next; }
  const at = (k: HexKey) => { const c = center(parseKey(k)); return { x: c.x / HEX_SIZE, z: c.y / HEX_SIZE }; };
  [[0.35, 0.95, 0.055], [1.25, 0.6, 0.085]].forEach(([up, strength, scale], layer) => {
    const pos: number[] = [], al: number[] = [];
    for (const k of unknown) {
      const w = at(k), ns = neighbors(parseKey(k)).map(hexKey), h = y(k) + up, own = Math.min(1, (deep.get(k) ?? 3) * 0.5 + 0.45);
      const c = Array.from({ length: 6 }, (_, i) => { const o = corner(i), pair = [ns[(6 - i) % 6], ns[(7 - i) % 6]], known = pair.filter((n) => !set.has(n)).length; const lie = pair.filter((n) => set.has(n)).map(y); return { x: w.x + o.x, z: w.z + o.z, y: (h + lie.reduce((s, v) => s + v + up, 0)) / (1 + lie.length), a: known ? 0 : own }; });
      for (let i = 0; i < 6; i++) { const a = c[i], b = c[(i + 1) % 6]; pos.push(w.x, h, w.z, b.x, b.y, b.z, a.x, a.y, a.z); al.push(own, b.a, a.a); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aA', new THREE.Float32BufferAttribute(al, 1)); geos.push(g);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uT: time, uDark: dark, uLight: light, uS: { value: scale }, uK: { value: strength }, uL: { value: layer * 7.3 } },
      vertexShader: 'attribute float aA; varying float vA; varying vec2 vP; void main(){ vA = aA; vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uT, uS, uK, uL; uniform vec3 uDark, uLight; varying float vA; varying vec2 vP;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1,0)), f.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), f.x), f.y); }
float fb(vec2 p){ return 0.5 * n2(p) + 0.27 * n2(p * 2.1 + 3.1) + 0.15 * n2(p * 4.3 + 7.7) + 0.08 * n2(p * 8.7); }
void main(){ vec2 p = vP * uS * 6.0 + uL; float c = fb(p + vec2(uT * 0.05, uT * 0.03) + fb(p * 0.7 - uT * 0.04) * 1.4); vec3 col = mix(uDark, uLight, smoothstep(0.28, 0.78, c)); float a = smoothstep(0.0, 0.75, vA) * uK * (0.55 + 0.45 * smoothstep(0.25, 0.65, c)); gl_FragColor = vec4(col, a); }` });
    mats.push(m); const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 5 + layer; group.add(mesh);
  });
  return { mesh: group, colour: (d, l) => { dark.value.copy(d); light.value.copy(l); }, dispose: () => { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); } };
}
