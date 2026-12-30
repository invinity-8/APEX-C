/**
 * APEX 4.3 – the Hall of Heroes: a half round of niches under a dark vault. In each stands somebody who fell, made of grey smoke. One is
 * only an eye here: the view stands in the middle and turns from niche to niche.
 */
import * as THREE from 'three';
import type { FigureLook } from '../../game/figure';
import { buildLowPoly } from './lowpoly';
import type { Mover } from './figureRig';
import { stoneMat, std } from './propMats';

export interface HallGuest { id: string; name: string; line: string; look: FigureLook }
const hash = (i: number) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

/** Turns the materials of a figure into smoke: no colour, light along the edges, thinning out towards the feet. */
function ghost(root: THREE.Object3D, time: { value: number }) {
  const made = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = m.receiveShadow = false; m.renderOrder = 3; const turn = (x: THREE.Material) => {
      let g = made.get(x); if (g) return g; g = x.clone(); const before = x.onBeforeCompile; g.transparent = true; g.depthWrite = true; g.side = THREE.FrontSide; (g as THREE.MeshStandardMaterial).emissive?.set?.(0x000000);
      g.onBeforeCompile = (s, r) => { before?.call(g!, s, r); s.uniforms.uT = time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGhost;').replace('#include <project_vertex>', '#include <project_vertex>\nvGhost = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vGhost; uniform float uT; float gh(vec3 p){ return fract(sin(dot(p, vec3(17.1, 113.7, 71.3))) * 43758.5453); } float gn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(gh(i), gh(i + vec3(1,0,0)), f.x), mix(gh(i + vec3(0,1,0)), gh(i + vec3(1,1,0)), f.x), f.y), mix(mix(gh(i + vec3(0,0,1)), gh(i + vec3(1,0,1)), f.x), mix(gh(i + vec3(0,1,1)), gh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
          .replace('#include <dithering_fragment>', `#include <dithering_fragment>
float lum = dot(gl_FragColor.rgb, vec3(.35, .5, .15)); vec3 cd = cross(dFdx(vGhost), dFdy(vGhost)); float ed = 1. - abs(dot(normalize(cd), normalize(cameraPosition - vGhost))); ed = pow(clamp(ed, 0., 1.), 2.2);
float sm = gn(vGhost * vec3(5., 3.4, 5.) + vec3(0., -uT * .5, 0.)) * .6 + gn(vGhost * 11. + vec3(uT * .3, -uT * .9, 0.)) * .4; float low = smoothstep(.55, 1.9, vGhost.y);
gl_FragColor = vec4(mix(vec3(.13, .15, .19), vec3(.82, .88, .96), pow(clamp(lum * 1.5, 0., 1.), .75)) + ed * vec3(.35, .42, .5), clamp((.3 + .55 * low + ed * .4) * mix(.35 + sm, 1., low * .75), 0., .96));`); };
      g.customProgramCacheKey = () => `ghost-${x.customProgramCacheKey?.() ?? ''}-${x.type}`; made.set(x, g); return g;
    }; m.material = Array.isArray(m.material) ? m.material.map(turn) : turn(m.material);
  });
}
let soft: THREE.Texture | null = null;
function puff() { if (soft) return soft; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!; for (let i = 0; i < 34; i++) { const a = hash(i) * 6.28, q = hash(i + 50) * 34, r = 12 + hash(i + 90) * 22, x = 64 + Math.cos(a) * q, y = 64 + Math.sin(a) * q, o = g.createRadialGradient(x, y, 0, x, y, r); o.addColorStop(0, 'rgba(255,255,255,.12)'); o.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = o; g.fillRect(0, 0, 128, 128); } soft = new THREE.CanvasTexture(c); return soft; }
function plate(name: string, line: string) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 150; const g = c.getContext('2d')!; const bg = g.createLinearGradient(0, 0, 0, 150); bg.addColorStop(0, '#3a3e46'); bg.addColorStop(1, '#1d2026'); g.fillStyle = bg; g.fillRect(0, 0, 512, 150); g.strokeStyle = '#8c94a3'; g.lineWidth = 5; g.strokeRect(9, 9, 494, 132); g.textAlign = 'center'; g.fillStyle = '#e8edf5'; let s = 54; do { g.font = `700 ${s}px Cinzel, Georgia, serif`; s -= 3; } while (g.measureText(name).width > 440 && s > 20); g.fillText(name, 256, 78); g.fillStyle = '#a9b1bf'; g.font = '24px Georgia, serif'; g.fillText(line.length > 38 ? `${line.slice(0, 37)}…` : line, 256, 118);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.44), new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, metalness: 0.25 }));
}
/** An arched niche between two half columns; its open side looks along +z. */
function niche(i: number, mats: Record<'wall' | 'trim' | 'dark', THREE.Material>, W: number) {
  const g = new THREE.Group(), H = 5.4, open = 1.02, top = 2.75, add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
  const s = new THREE.Shape(); s.moveTo(-W / 2, 0); s.lineTo(W / 2, 0); s.lineTo(W / 2, H); s.lineTo(-W / 2, H); s.closePath(); const h = new THREE.Path(); h.moveTo(-open, 0); h.lineTo(-open, top); h.absarc(0, top, open, Math.PI, 0, true); h.lineTo(open, 0); h.closePath(); s.holes.push(h);
  const front = new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 22 }); add(front, mats.wall, 0, 0, -0.5);
  add(new THREE.CylinderGeometry(open, open, top, 26, 1, true, Math.PI / 2, Math.PI), mats.dark, 0, top / 2, -0.5); add(new THREE.SphereGeometry(open, 26, 12, Math.PI, Math.PI, 0, Math.PI / 2), mats.dark, 0, top, -0.5); (mats.dark as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  for (let k = 0; k < 11; k++) { const a = Math.PI * (k + 0.5) / 11, o = add(new THREE.BoxGeometry(0.3, k === 5 ? 0.62 : 0.42, 0.2), k % 2 ? mats.trim : mats.wall, Math.cos(a) * (open + 0.22), top + Math.sin(a) * (open + (k === 5 ? 0.3 : 0.22)), 0.06); o.rotation.z = a - Math.PI / 2; }
  for (const side of [-1, 1]) { const x = side * (W / 2); add(new THREE.CylinderGeometry(0.24, 0.29, 4.1, 18), mats.trim, x, 2.45, 0.12); add(new THREE.CylinderGeometry(0.4, 0.44, 0.34, 18), mats.wall, x, 0.2, 0.12); add(new THREE.BoxGeometry(0.72, 0.26, 0.72), mats.wall, x, 4.62, 0.12); add(new THREE.CylinderGeometry(0.42, 0.27, 0.3, 18), mats.trim, x, 4.36, 0.12); }
  add(new THREE.BoxGeometry(W + 0.1, 0.36, 0.86), mats.trim, 0, H - 0.32, 0.05); add(new THREE.BoxGeometry(W + 0.1, 0.16, 1.02), mats.wall, 0, H - 0.06, 0.05);
  add(new THREE.CylinderGeometry(0.72, 0.82, 0.3, 28), mats.trim, 0, 0.15, -0.35); add(new THREE.CylinderGeometry(0.62, 0.66, 0.24, 28), mats.wall, 0, 0.42, -0.35); void i; return g;
}

export interface HallView { look(index: number): void; at(): number; resize(): void; dispose(): void; pick(x: number, y: number): number | null; nudge(dx: number): void }
export function openHall(canvas: HTMLCanvasElement, guests: HallGuest[], start: number, onAt: (i: number) => void): HallView {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene(), NIGHT = 0x0a0c11; scene.background = new THREE.Color(NIGHT); scene.fog = new THREE.Fog(NIGHT, 9, 30); const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 80), W = 3.1, n = Math.max(9, guests.length + (guests.length % 2 ? 0 : 1)), step = Math.min(0.3, 2.9 / n), R = W / 2 / Math.tan(step / 2) , time = { value: 0 }, first = Math.floor((n - guests.length) / 2);
  const wall = stoneMat('#5d626c'), trim = stoneMat('#7b818c'), dark = stoneMat('#31353d'), mats = { wall, trim, dark }, angle = (i: number) => (i - (n - 1) / 2) * step, movers: Mover[] = [], shafts: THREE.Mesh[] = [], picks: THREE.Object3D[] = [];
  scene.add(new THREE.HemisphereLight(0xb8c8e6, 0x14161c, 0.75)); const moon = new THREE.DirectionalLight(0xdfe9ff, 1.5); moon.position.set(2, 9, 6); scene.add(moon); const near = new THREE.PointLight(0xe4eeff, 26, 7.5, 1.7); scene.add(near);
  const shaftMat = new THREE.MeshBasicMaterial({ color: 0xaec6ea, transparent: true, opacity: 0.075, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  for (let i = 0; i < n; i++) {
    const a = angle(i), g = niche(i, mats, W); g.position.set(Math.sin(a) * R, 0, -Math.cos(a) * R); g.rotation.y = -a; scene.add(g); const who = guests[i - first]; if (!who) continue;
    const fig = buildLowPoly(who.look, i), holder = new THREE.Group(); ghost(fig.group, time); holder.add(fig.group); holder.position.set(0, 0.54, -0.35); holder.scale.setScalar(1.12); g.add(holder); const mover = (fig as { mover?: Mover }).mover; if (mover) movers.push(mover);
    const p = plate(who.name, who.line); p.position.set(0, 0.3, 0.42); p.rotation.x = -0.12; g.add(p); const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 1.0, 3.5, 26, 1, true), shaftMat); shaft.position.set(0, 2.15, -0.35); g.add(shaft); shafts.push(shaft);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 4, 1.4), new THREE.MeshBasicMaterial({ visible: false })); hit.position.set(0, 2, -0.2); hit.userData.at = i - first; g.add(hit); picks.push(hit);
    for (let k = 0; k < 7; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff(), color: 0xc4d0e2, transparent: true, opacity: 0, depthWrite: false })); s.userData = { k, a: hash(i * 9 + k) }; holder.add(s); s.renderOrder = 4; }
  }
  // the floor: rings of stone, a pale inlay, steps down to a cold fire
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 1.5, 90), std('#22252c', { roughness: 0.32, metalness: 0.25 })); floor.rotation.x = -Math.PI / 2; scene.add(floor); for (let r = 2; r < R; r += 2.1) { const o = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.07, 96), std('#8d96a6', { roughness: 0.4, metalness: 0.5 })); o.rotation.x = -Math.PI / 2; o.position.y = 0.006; scene.add(o); }
  for (let i = 0; i < 36; i++) { const o = new THREE.Mesh(new THREE.PlaneGeometry(0.035, R - 2), std('#49505c', { roughness: 0.6 })); o.rotation.x = -Math.PI / 2; const h = new THREE.Group(); h.rotation.y = (i / 36) * Math.PI * 2; o.position.set(0, 0.005, -(R + 2) / 2); h.add(o); scene.add(h); }
  const vault = new THREE.Mesh(new THREE.SphereGeometry(R + 0.6, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), std('#171a20', { roughness: 1, side: THREE.BackSide })); vault.scale.y = 0.62; vault.position.y = 5.3; scene.add(vault); const back = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.55, R + 0.55, 5.6, 64, 1, true), std('#1b1e25', { roughness: 1, side: THREE.BackSide })); back.position.y = 2.8; scene.add(back);
  const mist = Array.from({ length: 26 }, (_, i) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff(), color: 0x93a2ba, transparent: true, opacity: 0.16, depthWrite: false })); const a = angle(0) + hash(i) * (n * step), r = R * (0.35 + hash(i + 40) * 0.6); s.position.set(Math.sin(a) * r, 0.25 + hash(i + 70) * 0.5, -Math.cos(a) * r); s.scale.setScalar(2.6 + hash(i + 20) * 3); scene.add(s); return s; });
  const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 900 }, (_, i) => (i % 3 === 1 ? hash(i) * 5 : (hash(i) - 0.5) * 2 * R)), 3)), new THREE.PointsMaterial({ color: 0xc9d6ea, size: 0.022, transparent: true, opacity: 0.5, depthWrite: false })); scene.add(dust);
  let want = Math.max(0, Math.min(guests.length - 1, start)), pos = want - 2.4, told = -1, raf = 0, last = performance.now(), sway = 0;
  const resize = () => { const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1; renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }; resize();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame); if (document.hidden) return; const dt = Math.min(0.06, (now - last) / 1000); last = now; time.value += dt; pos += (want - pos) * Math.min(1, dt * 2.6); sway += (0 - sway) * Math.min(1, dt * 3);
    const a = angle(first + pos) + sway, back1 = camera.aspect < 1 ? 7.4 : 5.3, r = Math.max(0.5, R - back1), side = camera.aspect > 1.25 ? 0.16 * Math.min(1, back1 / R + 0.4) : 0; camera.position.set(Math.sin(a) * r, 1.95 + Math.sin(time.value * 0.5) * 0.03, -Math.cos(a) * r); const b = a + side * 0.55; camera.lookAt(Math.sin(b) * R, 1.72, -Math.cos(b) * R); near.position.set(Math.sin(a) * (R - 1.9), 3.1, -Math.cos(a) * (R - 1.9));
    for (const m of movers) m.update(dt * 0.45); shaftMat.opacity = 0.07 + Math.sin(time.value * 0.8) * 0.014; dust.rotation.y = time.value * 0.004; mist.forEach((s, i) => { s.position.y = 0.3 + Math.sin(time.value * 0.23 + i) * 0.16; (s.material as THREE.SpriteMaterial).rotation = time.value * 0.03 * (i % 2 ? 1 : -1); });
    scene.traverse((o) => { if (!(o as THREE.Sprite).isSprite || o.userData.k === undefined) return; const u = o.userData as { k: number; a: number }, t = (time.value * 0.13 + u.k / 7 + u.a) % 1, w = u.a * 6.28 + t * 2.4; o.position.set(Math.cos(w) * (0.34 + t * 0.2), 0.05 + t * 2.1, Math.sin(w) * 0.3); o.scale.setScalar(0.5 + t * 0.95); ((o as THREE.Sprite).material as THREE.SpriteMaterial).opacity = Math.sin(t * Math.PI) * 0.34; });
    const i = Math.round(pos); if (i !== told && i >= 0) { told = i; onAt(i); } renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame); const ray = new THREE.Raycaster();
  return { look: (i) => { want = Math.max(0, Math.min(guests.length - 1, i)); }, at: () => want, resize, nudge: (dx) => { sway = Math.max(-0.5, Math.min(0.5, sway + dx)); }, pick: (x, y) => { ray.setFromCamera(new THREE.Vector2(x, y), camera); return (ray.intersectObjects(picks)[0]?.object.userData.at as number | undefined) ?? null; }, dispose: () => { cancelAnimationFrame(raf); scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) m.geometry.dispose(); }); renderer.dispose(); } };
}
