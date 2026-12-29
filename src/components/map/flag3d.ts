/** APEX 3.8 – the war banner that marks where foes wait (GM only): a torn red cloth with a skull on a spear, stuck between stones. */
import * as THREE from 'three';
import { std, stoneMat, woodMat } from './propMats';

let tex: THREE.Texture | null = null;
function skull(): THREE.Texture {
  if (tex) return tex; const c = document.createElement('canvas'); c.width = 192; c.height = 288; const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 288); grd.addColorStop(0, '#b3261e'); grd.addColorStop(1, '#6d120e'); g.fillStyle = grd; g.fillRect(0, 0, 192, 288);
  for (let i = 0; i < 160; i++) { g.fillStyle = i % 2 ? 'rgba(255,190,150,.05)' : 'rgba(30,0,0,.09)'; g.fillRect((i * 37) % 192, (i * 91) % 288, 2, 18 + (i % 5) * 9); }
  g.strokeStyle = '#d9a648'; g.lineWidth = 7; g.strokeRect(9, 7, 174, 270); g.fillStyle = '#f1e4c8';
  g.beginPath(); g.ellipse(96, 112, 44, 46, 0, 0, 7); g.fill(); g.fillRect(74, 142, 44, 30); g.fillStyle = '#5b0f0c'; for (const x of [78, 114]) { g.beginPath(); g.ellipse(x, 114, 12, 14, 0, 0, 7); g.fill(); } g.beginPath(); g.moveTo(96, 126); g.lineTo(88, 142); g.lineTo(104, 142); g.fill(); for (const x of [84, 95, 106]) g.fillRect(x, 154, 3, 18);
  g.save(); g.translate(96, 204); g.fillStyle = '#f1e4c8'; for (const r of [0.55, -0.55]) { g.save(); g.rotate(r); g.fillRect(-52, -5, 104, 10); for (const x of [-52, 52]) for (const y of [-6, 6]) { g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); } g.restore(); } g.restore();
  // torn lower edge
  g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(0, 288); for (let i = 0; i <= 12; i++) g.lineTo(i * 16, 288 - (i % 2 ? 8 : 34 + ((i * 7) % 3) * 12)); g.lineTo(192, 288); g.fill();
  tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
}
export function foeFlag(): THREE.Group {
  const g = new THREE.Group(), add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; to.add(o); return o; }, wood = woodMat('#4f3522'), iron = std('#8d9096', { metalness: 0.6, roughness: 0.35 }), gold = std('#c99a3e', { metalness: 0.6, roughness: 0.35 });
  add(new THREE.CylinderGeometry(0.045, 0.06, 3.5, 8), wood, 0, 1.75, 0); add(new THREE.ConeGeometry(0.1, 0.42, 5), iron, 0, 3.7, 0); add(new THREE.TorusGeometry(0.07, 0.025, 6, 12), gold, 0, 3.46, 0).rotation.x = Math.PI / 2; add(new THREE.CylinderGeometry(0.028, 0.028, 1.28, 6), wood, 0, 3.2, 0.06).rotation.z = Math.PI / 2; for (const x of [-0.64, 0.64]) add(new THREE.SphereGeometry(0.055, 8, 6), gold, x, 3.2, 0.06);
  for (let i = 0; i < 6; i++) { const a = i * 1.05, s = 0.16 + ((i * 13) % 5) * 0.025; add(new THREE.DodecahedronGeometry(s, 0), stoneMat(i % 2 ? '#8b847a' : '#756e64'), Math.cos(a) * 0.24, s * 0.55, Math.sin(a) * 0.24).rotation.set(i, i * 2, 0); }
  const sway = new THREE.Group(); sway.position.set(0, 3.19, 0.08); sway.userData.phase = 1.3; g.add(sway); const cloth = new THREE.PlaneGeometry(1.14, 1.7, 14, 18), P = cloth.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i) - 0.85; P.setXYZ(i, x * (1 + y * 0.03), y, -y * 0.05 + Math.sin(x * 6 + y * 2.4) * 0.07 * -y); } cloth.computeVertexNormals();
  add(cloth, new THREE.MeshStandardMaterial({ map: skull(), side: THREE.DoubleSide, roughness: 0.95, alphaTest: 0.5 }), 0, 0, 0, sway); g.userData.cloth = sway;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 0.98, 32), new THREE.MeshBasicMaterial({ color: 0xc8362c, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; g.add(ring);
  return g;
}
