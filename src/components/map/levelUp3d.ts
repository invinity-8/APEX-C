/** APEX 3.8 – rising: the golden burst when the GM grants a level, and the arrow that stays until the level is taken. */
import * as THREE from 'three';

const gold = (opacity: number) => new THREE.MeshBasicMaterial({ color: 0xffcf5a, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
/** Bright at the foot, gone at the top. */
let fade: THREE.CanvasTexture | null = null;
const fadeMap = () => { if (fade) return fade; const c = document.createElement('canvas'); c.width = 4; c.height = 128; const g = c.getContext('2d')!, l = g.createLinearGradient(0, 128, 0, 0); l.addColorStop(0, '#fff'); l.addColorStop(0.35, '#999'); l.addColorStop(1, '#000'); g.fillStyle = l; g.fillRect(0, 0, 4, 128); return (fade = new THREE.CanvasTexture(c)); };

/** The arrow over a hero who may rise, with a quiet ring of light at the feet. `height`: of the figure. */
export function riseMark(height: number): { mark: THREE.Group; ring: THREE.Group } {
  const mark = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0xffd25e, emissive: 0xc88a18, emissiveIntensity: 0.9, metalness: 0.5, roughness: 0.3 });
  const s = new THREE.Shape(); for (const [i, [x, y]] of ([[0, 0.62], [0.42, 0.12], [0.17, 0.12], [0.17, -0.4], [-0.17, -0.4], [-0.17, 0.12], [-0.42, 0.12]] as const).entries()) if (i) s.lineTo(x, y); else s.moveTo(x, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 }); g.translate(0, 0, -0.06); mark.add(new THREE.Mesh(g, m));
  mark.position.y = height + 1.15; mark.userData.baseY = height + 1.15;
  const ring = new THREE.Group(), a = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 40), gold(0.55)); a.rotation.x = -Math.PI / 2; a.position.y = 0.05; const glow = gold(0.3); glow.alphaMap = fadeMap(); const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.62, 2.1, 28, 1, true), glow); beam.position.y = 1.05; ring.add(a, beam); return { mark, ring };
}

/** Rays, a column of light, sparks and a ring that runs outwards – over `k` from 0 to 1. */
export function levelUpBurst(at: THREE.Vector3, add: (o: THREE.Object3D) => THREE.Object3D): (k: number) => void {
  const foot = at.clone(); foot.y -= 1.15; const parts: Array<(k: number) => void> = [], ease = (k: number) => 1 - (1 - k) ** 3, life = (k: number) => (k < 0.12 ? k / 0.12 : Math.max(0, 1 - (k - 0.55) / 0.45));
  const mat = gold(0); mat.alphaMap = fadeMap(); const column = add(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.75, 7, 36, 1, true), mat)) as THREE.Mesh; column.position.copy(foot).add(new THREE.Vector3(0, 3.5, 0)); parts.push((k) => { mat.opacity = 0.75 * Math.min(1, life(k)); column.scale.set(0.5 + ease(Math.min(1, k * 3)) * 0.6, 1, 0.5 + ease(Math.min(1, k * 3)) * 0.6); });
  for (let i = 0; i < 9; i++) { const g = gold(0); g.alphaMap = fadeMap(); const ray = add(new THREE.Mesh(new THREE.PlaneGeometry(0.16 + (i % 3) * 0.09, 5.5 + (i % 4)), g)) as THREE.Mesh, a = (i / 9) * Math.PI * 2; parts.push((k) => { const r = 0.45 + k * 0.9, turn = a + k * 1.1; ray.position.set(foot.x + Math.cos(turn) * r, foot.y + 2.8, foot.z + Math.sin(turn) * r); ray.rotation.set(0, -turn + Math.PI / 2, 0); ray.rotateX(0.16 + k * 0.1); g.opacity = 0.85 * Math.min(1, life(k)) * (0.6 + 0.4 * Math.sin(k * 22 + i)); }); }
  const wave = gold(0), ring = add(new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 56), wave)) as THREE.Mesh; ring.rotation.x = -Math.PI / 2; ring.position.copy(foot).add(new THREE.Vector3(0, 0.08, 0)); parts.push((k) => { const q = Math.min(1, k * 1.9); ring.scale.setScalar(0.4 + ease(q) * 4.4); wave.opacity = 0.9 * (1 - q); });
  const n = 46, pos = new Float32Array(n * 3), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const pm = new THREE.PointsMaterial({ color: 0xffe39a, size: 0.13, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }), pts = add(new THREE.Points(geo, pm)); pts.frustumCulled = false;
  parts.push((k) => { for (let i = 0; i < n; i++) { const p = (k * 1.5 + ((i * 37) % 46) / 46) % 1, a = i * 2.4 + k * 3, r = 0.35 + ((i * 13) % 10) / 14; pos.set([foot.x + Math.cos(a) * r, foot.y + p * 4.6, foot.z + Math.sin(a) * r], i * 3); } geo.attributes.position.needsUpdate = true; pm.opacity = Math.min(1, life(k)); });
  return (k) => parts.forEach((f) => f(k));
}
