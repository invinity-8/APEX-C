/** APEX 3.2 – wood with a grain, rough stone and woven cloth for the props (small painted textures, shared). */
import * as THREE from 'three';

const texs = new Map<string, THREE.Texture>();
function tex(kind: 'wood' | 'stone' | 'cloth'): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const hit = texs.get(kind); if (hit) return hit;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); if (!g) return null;
  let s = kind.length * 53 + 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.fillStyle = kind === 'wood' ? '#e6e2da' : '#e4e2de'; g.fillRect(0, 0, 128, 128);
  if (kind === 'wood') {
    for (let i = 0; i < 70; i++) { const y = rnd() * 128, v = rnd() > 0.4 ? '70,45,25' : '255,245,225'; g.strokeStyle = `rgba(${v},${0.1 + rnd() * 0.22})`; g.lineWidth = 0.6 + rnd() * 1.8; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(40, y + (rnd() - 0.5) * 7, 90, y + (rnd() - 0.5) * 7, 128, y + (rnd() - 0.5) * 3); g.stroke(); }
    for (let i = 0; i < 3; i++) { const x = rnd() * 128, y = rnd() * 128; for (let r = 7; r > 1; r -= 1.6) { g.strokeStyle = 'rgba(70,42,20,.28)'; g.beginPath(); g.ellipse(x, y, r * 1.6, r * 0.7, 0, 0, 7); g.stroke(); } }
    g.fillStyle = 'rgba(40,25,12,.35)'; g.fillRect(0, 0, 128, 2); g.fillRect(0, 126, 128, 2); g.fillRect(0, 0, 1.5, 128); g.fillRect(126.5, 0, 1.5, 128);
  } else if (kind === 'stone') {
    for (let i = 0; i < 60; i++) { const x = rnd() * 128, y = rnd() * 128, r = 4 + rnd() * 16, gr = g.createRadialGradient(x, y, 0, x, y, r), v = rnd() > 0.5 ? '255,252,244' : '80,74,64'; gr.addColorStop(0, `rgba(${v},${0.1 + rnd() * 0.14})`); gr.addColorStop(1, `rgba(${v},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    for (let i = 0; i < 260; i++) { g.fillStyle = rnd() > 0.5 ? 'rgba(255,252,246,.35)' : 'rgba(60,54,46,.22)'; g.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 2, 1 + rnd()); }
    for (let i = 0; i < 4; i++) { let x = rnd() * 128, y = rnd() * 128; g.strokeStyle = 'rgba(50,44,36,.35)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (rnd() - 0.5) * 26; y += (rnd() - 0.3) * 18; g.lineTo(x, y); } g.stroke(); }
  } else for (let i = 0; i < 128; i += 3) { g.fillStyle = `rgba(90,70,50,${0.05 + rnd() * 0.08})`; g.fillRect(i, 0, 1.4, 128); g.fillStyle = `rgba(255,250,240,${0.05 + rnd() * 0.1})`; g.fillRect(0, i, 128, 1.4); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; texs.set(kind, t); return t;
}
const plain = new Map<string, THREE.MeshStandardMaterial>();
/** A plain shared material. */
export function std(color: THREE.ColorRepresentation, o: Partial<THREE.MeshStandardMaterialParameters> = {}) { const k = `${new THREE.Color(color).getHexString()}:${JSON.stringify(o)}`; let m = plain.get(k); if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o }); plain.set(k, m); } return m; }
/** Hewn stone in courses (shared by all walls): the texture repeats every 2 units along and 1.7 units up. */
let masonryMat: THREE.MeshStandardMaterial | null = null;
export function masonry(): THREE.MeshStandardMaterial {
  if (masonryMat) return masonryMat;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#7d7364'; g.fillRect(0, 0, 256, 256);
  let s = 23;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let row = 0; row < 6; row++) {
    const y = Math.round((row * 256) / 6), h = Math.round(((row + 1) * 256) / 6) - y - 3;
    let x = row % 2 ? -22 : 0;
    while (x < 256) {
      const w = Math.min(34 + rnd() * 34, 256 + (row % 2 ? 22 : 0) - x), v = 158 + rnd() * 40, warm = rnd() * 10;
      for (const ox of [0, 256, -256]) { g.fillStyle = `rgb(${v + warm},${v},${v - 12 - warm})`; g.beginPath(); g.roundRect(x + ox, y, Math.max(4, w - 3), h, 5); g.fill(); g.fillStyle = 'rgba(255,250,235,.16)'; g.fillRect(x + ox + 3, y + 2, Math.max(1, w - 9), 3); }
      x += w;
    }
  }
  for (let i = 0; i < 500; i++) { g.fillStyle = rnd() > 0.5 ? 'rgba(60,52,42,.10)' : 'rgba(255,250,240,.10)'; g.fillRect(rnd() * 256, rnd() * 256, 2 + rnd() * 3, 1 + rnd() * 2); }
  const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return (masonryMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
}
const mats = new Map<string, THREE.MeshStandardMaterial>();
const make = (kind: 'wood' | 'stone' | 'cloth', c: string, o: THREE.MeshStandardMaterialParameters = {}) => { const k = kind + c; let m = mats.get(k); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, map: tex(kind), roughness: 0.95, ...o }); mats.set(k, m); } return m; };
export const woodMat = (c: string) => make('wood', c);
export const stoneMat = (c: string) => make('stone', c, { flatShading: true });
export const clothMat = (c: string) => make('cloth', c, { side: THREE.DoubleSide, roughness: 1 });
/** Is this one of the kit's woods or stones? The older props get the painted surface through their colour. */
export function kitMat(hex: string): THREE.MeshStandardMaterial | null {
  const c = new THREE.Color(hex), h = { h: 0, s: 0, l: 0 }; c.getHSL(h);
  if (h.h > 0.045 && h.h < 0.105 && h.s > 0.25 && h.s < 0.62 && h.l > 0.08 && h.l < 0.5) return woodMat(hex);
  if (h.s < 0.14 && h.l > 0.12 && h.l < 0.6) return stoneMat(hex);
  return null;
}
