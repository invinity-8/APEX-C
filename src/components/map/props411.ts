/** APEX 4.11 – pieces worked on in Blender (dev/build-relics.py): stone lion, dark altar and a weathered Obelisk. Front = +z. */
import * as THREE from 'three';
import type { Kit3 } from './props33';
import { STONY, pieceSize } from './kitProps';
import { std } from './propMats';

const STONE = '#8f8a80', PALE = '#b0a797';
/** An older props.bin does not know them: then the older model stays. */
const has = (id: string) => pieceSize(id)[0] !== 0.5 || pieceSize(id)[1] !== 0.5;
const plinth = (k: Kit3, w: number, d: number, h: number) => { k.b(STONE, w, h, d, 0, h / 2, 0, 0, 0, 0, STONY); k.b(PALE, w + 0.14, 0.1, d + 0.14, 0, h + 0.03, 0, 0, 0, 0, STONY); return h + 0.08; };
type Old = Record<string, (k: Kit3) => void>;
export const RECIPES411 = (old: Old): Old => {
  const or = (id: string, piece: string, make: (k: Kit3) => void): Old => ({ [id]: (k) => { if (has(piece) || !old[id]) make(k); else old[id](k); } });
  return {
    ...or('lionstatue', 'statuelion', (k) => { const y = plinth(k, 1.45, 0.85, 0.42); k.p('statuelion', 0, y, 0, 0, 0.92); }),
    ...or('bloodaltar', 'altarskulls', (k) => { k.p('altarskulls', 0, 0, 0, 0, 1.02); }),
    ...or('obelisk', 'obelisk', (k) => {
      k.p('obelisk', 0, 0, 0);
      // runes on all four sides, from bright at the foot to faint at the top, and the golden tip
      const rune = [[0, 0, 0.2, 0.035], [0, 0.09, 0.035, 0.16], [0.07, 0.13, 0.1, 0.03]], cold = std('#c9a6ff', { emissive: new THREE.Color('#b58cff'), emissiveIntensity: 1.5 });
      for (let side = 0; side < 4; side++) { const g = new THREE.Group(); g.rotation.y = (side * Math.PI) / 2; k.g.add(g); for (let i = 0; i < 7; i++) { const y = 1.15 + i * 0.42, z = 0.345 - (y - 0.74) * 0.0311, m = new THREE.Group(); m.position.set(0, y, z); m.rotation.z = ((i + side) % 4) * (Math.PI / 2); m.scale.setScalar(0.95 - i * 0.05); g.add(m); rune.forEach(([x, v, w, h], n) => { if ((i * 3 + side + n) % 5 === 0) return; const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), cold); o.position.set(x, v - 0.06, 0); m.add(o); }); } }
      k.k(new THREE.ConeGeometry(0.34, 0.55, 4), '#c9a04a', STONY, 0, 4.6, 0, Math.PI / 4);
    }),
  };
};
