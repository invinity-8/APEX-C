/** APEX 4.1 – light that tells something: the veil around whoever is on turn, and the flame of a spell held ready. */
import * as THREE from 'three';

let veil: THREE.Texture | null = null;
/** Bright at the feet, gone at the top (one small picture for all). */
export function veilTexture(): THREE.Texture {
  if (veil) return veil; const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.55, 'rgba(255,255,255,.22)'); g.addColorStop(1, 'rgba(255,255,255,.95)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.globalCompositeOperation = 'destination-in'; for (let i = 0; i < 1; i++) { x.fillStyle = '#fff'; x.fillRect(0, 0, 64, 64); }
  veil = new THREE.CanvasTexture(c); return veil;
}
const ball = (r: number, color: THREE.ColorRepresentation, opacity: number) => new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
/** A small burning ball with sparks around it. */
export function heldFlame(color: string): THREE.Group {
  const g = new THREE.Group(), c = new THREE.Color(color); g.add(ball(0.09, 0xffffff, 0.95), ball(0.16, c, 0.75), ball(0.26, c, 0.28));
  for (let i = 0; i < 5; i++) { const s = ball(0.035, c.clone().lerp(new THREE.Color('#fff'), 0.4), 0.9); s.userData.spark = i; g.add(s); } g.visible = false; return g;
}
const at = new THREE.Vector3();
/** Follows the right hand of its figure. */
export function holdStep(g: THREE.Group, tokens: THREE.Object3D, sec: number): void {
  const who = tokens.children.find((c) => c.userData.tokenId === g.userData.follow); if (!who) { g.visible = false; return; }
  let hand = g.userData.hand as THREE.Object3D | undefined; if (!hand || g.userData.of !== who) { hand = undefined; who.traverse((o) => { if (o.name === 'hand_r') hand = o; }); g.userData.hand = hand; g.userData.of = who; }
  if (hand) hand.getWorldPosition(at); else who.getWorldPosition(at).add(new THREE.Vector3(0.4, 1.1, 0.2)); g.position.copy(at).y += 0.2; g.visible = true;
  g.children.forEach((o, i) => { const s = o.userData.spark as number | undefined; if (s === undefined) o.scale.setScalar(1 + Math.sin(sec * (9 + i * 4)) * 0.16); else { const a = sec * 3.2 + (s * Math.PI * 2) / 5, up = (sec * 0.9 + s / 5) % 1; o.position.set(Math.cos(a) * 0.2, up * 0.55 - 0.08, Math.sin(a) * 0.2); o.scale.setScalar(1.1 - up); } });
}
