/**
 * APEX 2.11 – weapons, shields and things held in the off hand, for the "Rome meets magic" figures: gladius, spatha,
 * pugio, hasta, scutum and parma next to axes, maces, staves with crystals, wands, bows, lanterns and holy symbols.
 * Weapons are modelled along +y with the grip at the origin; `grip` slides them in the hand, `tilt` angles them
 * forward. Off-hand things sit in front of the left hand.
 */
import * as THREE from 'three';
import type { FigureLook } from '../../game/figure';
import { blob, claw, horn, part, skin, tube, type V3 } from './kit3d';

export interface GearMats { /** APEX 3.9 – which make of its kind (0–5) and how splendid */ cut?: number; fine?: number; metal: THREE.Material; metalD: THREE.Material; leather: THREE.Material; leatherD: THREE.Material; prim: THREE.Material; sec: THREE.Material; gold: THREE.Material; wood: THREE.Material; glow: THREE.Material; flame: THREE.Material; bone: THREE.Material; dark: THREE.Material }

/** A flat blade along +y from `y0`, `len` long, `w` wide; `leaf` swells it in the middle (gladius, pugio, spear). */
function blade(o: THREE.Object3D, m: GearMats, y0: number, len: number, w: number, leaf = 0, curve = 0): void {
  const pts: V3[] = [0, 0.33, 0.66, 1].map((t) => [Math.sin(t * Math.PI * 0.5) * curve * len, y0 + t * len, 0]);
  tube(o, pts, (t) => [w * (1 + leaf * Math.sin(Math.PI * Math.min(1, t * 1.25)) - 0.15 * t) * (t > 0.85 ? (1 - t) / 0.15 * 0.95 + 0.05 : 1), 0.009], m.metal, { sides: 8, steps: 18 });
  // the fuller: a darker groove down the middle
  tube(o, [[pts[0][0], y0 + len * 0.05, 0.007], [pts[2][0], y0 + len * 0.7, 0.007]], () => [w * 0.18, 0.002], m.metalD, { sides: 6, steps: 6 });
}
function grip(o: THREE.Object3D, m: GearMats, len = 0.13, r = 0.018): void {
  tube(o, [[0, -len / 2, 0], [0, len / 2, 0]], (t) => r * (1 + 0.15 * Math.sin(t * Math.PI * 6)), m.leatherD, { sides: 8, steps: 12 });
}
function haft(o: THREE.Object3D, m: GearMats, len: number, r = 0.022, from = -0.12): void {
  tube(o, [[0, from, 0], [0.005, from + len * 0.5, 0], [0, from + len, 0]], () => r, m.wood, { sides: 8, steps: 10 });
}

export function weaponModel(id: FigureLook['main'], m: GearMats): { obj: THREE.Group; grip: number; tilt: number } | null {
  const o = new THREE.Group();
  const sword = (len: number, w: number, leaf: number, guard: number, pommel = 0.03) => {
    const cut = m.cut ?? 0, fine = m.fine ?? 0, gm = fine ? m.gold : m.metalD;
    grip(o, m); blade(o, m, 0.09, len, w, leaf);
    // APEX 4.1 – six guards and pommels: straight, drooping, swept up, a disc, rings at the sides, wings
    if (cut === 3) part(o, new THREE.CylinderGeometry(guard * 0.95, guard * 0.95, 0.016, 20), gm, [0, 0.078, 0]);
    else tube(o, cut === 1 ? [[-guard * 1.15, 0.045, 0], [-guard * 0.5, 0.078, 0], [0, 0.082, 0], [guard * 0.5, 0.078, 0], [guard * 1.15, 0.045, 0]] : cut === 2 ? [[-guard * 1.2, 0.125, 0], [-guard * 0.6, 0.08, 0], [0, 0.074, 0], [guard * 0.6, 0.08, 0], [guard * 1.2, 0.125, 0]] : [[-guard * (cut === 5 ? 1.35 : 1), 0.075, 0], [0, 0.08, 0], [guard * (cut === 5 ? 1.35 : 1), 0.075, 0]], (t) => [0.016 + Math.abs(t - 0.5) * (cut === 5 ? 0.02 : 0.006), 0.024], gm, { sides: 8, steps: 14 });
    if (cut === 4) for (const s of [-1, 1]) part(o, new THREE.TorusGeometry(0.02, 0.006, 6, 14), gm, [0, 0.082, s * 0.026], [0.3 * s, 0, 0]);
    if (cut === 5) for (const s of [-1, 1]) claw(o, [s * guard * 1.3, 0.075, 0], [s, 0.9, 0], 0.05, 0.012, gm, 0.4);
    if (cut === 1) part(o, new THREE.CylinderGeometry(pommel, pommel, pommel * 0.7, 18), m.gold, [0, -0.09, 0], [Math.PI / 2, 0, 0]); else if (cut === 2) part(o, new THREE.OctahedronGeometry(pommel * 1.1, 0), m.gold, [0, -0.09, 0]); else if (cut === 4) part(o, new THREE.TorusGeometry(pommel * 0.8, pommel * 0.3, 7, 16), m.gold, [0, -0.095, 0]); else blob(o, [pommel, pommel * 0.8, pommel], m.gold, [0, -0.085, 0]);
    if (fine) blob(o, [0.012, 0.014, 0.034], m.glow, [0, 0.08, 0]); if (fine === 2) for (let i = 0; i < 3; i++) part(o, new THREE.OctahedronGeometry(w * 0.32, 0), m.glow, [0, 0.16 + i * len * 0.16, 0], [0, 0, 0], [0.6, 1.5, 0.75]);
  };
  switch (id) {
    case 'none': return null;
    case 'orb': case 'book': case 'holy': return { obj: offModel(id, m)! as THREE.Group, grip: 0, tilt: 0 };
    case 'sword': sword(0.5, 0.032, 0.18, 0.05, 0.034); return { obj: o, grip: 0, tilt: 0.95 }; // gladius
    case 'longsword': sword(0.72, 0.028, 0.05, 0.07); return { obj: o, grip: 0, tilt: 0.9 }; // spatha
    case 'greatsword': grip(o, m, 0.26); blade(o, m, 0.16, 0.98, 0.04, 0.05); tube(o, [[-0.15, 0.14, 0], [0, 0.15, 0], [0.15, 0.14, 0]], () => [0.018, 0.022], m.metalD, { sides: 8 }); blob(o, [0.04, 0.035, 0.04], m.metalD, [0, -0.15, 0]); return { obj: o, grip: 0, tilt: 0.65 };
    case 'dagger': grip(o, m, 0.1, 0.016); blade(o, m, 0.06, 0.22, 0.026, 0.35); tube(o, [[-0.04, 0.055, 0], [0.04, 0.055, 0]], () => 0.012, m.gold, { sides: 6 }); return { obj: o, grip: 0, tilt: 1.2 };
    case 'scimitar': grip(o, m); blade(o, m, 0.09, 0.6, 0.032, 0.25, 0.12); tube(o, [[-0.05, 0.08, 0], [0.05, 0.08, 0]], () => 0.013, m.gold, { sides: 6 }); return { obj: o, grip: 0, tilt: 0.95 };
    // ---- APEX 4.1
    case 'rapier': grip(o, m, 0.12, 0.013); tube(o, [[0, 0.09, 0], [0, 0.98, 0]], (t) => [0.0135 * (1 - t * 0.75), 0.008 * (1 - t * 0.6)], m.metal, { sides: 6, steps: 8 }); tube(o, [[-0.1, 0.085, 0], [0.1, 0.085, 0]], () => 0.007, m.metalD, { sides: 6 }); for (const s of [-1, 1]) { tube(o, [[0, -0.07, 0.01], [s * 0.035, -0.03, 0.055], [s * 0.05, 0.04, 0.05], [s * 0.03, 0.1, 0.0]], () => 0.006, m.fine ? m.gold : m.metal, { sides: 5, steps: 14 }); tube(o, [[s * 0.05, 0.05, 0.03], [0, 0.03, 0.065], [-s * 0.03, 0.07, 0.03]], () => 0.005, m.metalD, { sides: 5 }); } part(o, new THREE.SphereGeometry(0.05, 16, 6, 0, 6.2832, 0, 1.2), m.metal, [0, 0.055, 0]); blob(o, [0.018, 0.024, 0.018], m.gold, [0, -0.085, 0]); return { obj: o, grip: 0, tilt: 1.0 };
    case 'katana': grip(o, m, 0.22, 0.016); blade(o, m, 0.13, 0.72, 0.024, 0.02, 0.09); part(o, new THREE.CylinderGeometry(0.043, 0.043, 0.01, m.cut === 1 ? 6 : 20), m.gold, [0, 0.12, 0]); for (let i = 0; i < 6; i++) part(o, new THREE.OctahedronGeometry(0.0085, 0), m.sec, [0, -0.09 + i * 0.035, 0.016]); blob(o, [0.018, 0.014, 0.018], m.gold, [0, -0.115, 0]); return { obj: o, grip: 0, tilt: 0.85 };
    case 'glaive': haft(o, m, 1.75, 0.021, -0.6); blade(o, m, 1.15, 0.46, 0.048, 0.35, 0.16); tube(o, [[0, 1.06, 0], [0, 1.18, 0]], () => 0.028, m.metalD, { sides: 8 }); claw(o, [0, 1.12, 0], [-1, 0.3, 0], 0.09, 0.016, m.metalD, 0.7); for (let i = 0; i < 5; i++) tube(o, [[0, 1.06, 0], [Math.cos(i * 1.26) * 0.035, 0.99, Math.sin(i * 1.26) * 0.035], [Math.cos(i * 1.26) * 0.03, 0.9, Math.sin(i * 1.26) * 0.03]], (t) => 0.011 * (1 - t * 0.7), m.sec, { sides: 5 }); return { obj: o, grip: 0, tilt: 0.55 };
    case 'morningstar': haft(o, m, 0.62, 0.02); part(o, new THREE.IcosahedronGeometry(0.066, 1), m.metalD, [0, 0.55, 0]); for (let i = 0; i < 14; i++) { const y = 1 - (i / 13) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996; claw(o, [Math.cos(a) * r * 0.055, 0.55 + y * 0.055, Math.sin(a) * r * 0.055], [Math.cos(a) * r, y, Math.sin(a) * r], 0.055, 0.013, m.metal, 0); } tube(o, [[0, 0.44, 0], [0, 0.49, 0]], () => 0.027, m.gold, { sides: 8 }); return { obj: o, grip: 0, tilt: 0.85 };
    case 'maul': haft(o, m, 1.1, 0.028); part(o, new THREE.BoxGeometry(0.32, 0.17, 0.17), m.metalD, [0, 0.92, 0]); for (const x of [-0.165, 0.165]) part(o, new THREE.BoxGeometry(0.035, 0.2, 0.2), m.metal, [x, 0.92, 0]); for (const x of [-0.06, 0.06]) part(o, new THREE.BoxGeometry(0.02, 0.178, 0.178), m.gold, [x, 0.92, 0]); if (m.fine) part(o, new THREE.OctahedronGeometry(0.035, 0), m.glow, [0, 0.92, 0.095]); blob(o, [0.032, 0.03, 0.032], m.metalD, [0, 1.03, 0]); return { obj: o, grip: 0, tilt: 0.6 };
    case 'javelin': haft(o, m, 1.25, 0.013, -0.45); tube(o, [[0, 0.78, 0], [0, 0.84, 0], [0, 1.02, 0]], (t) => [0.021 * (1 - t) + 0.002, 0.009], m.metal, { sides: 6 }); for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.2832; part(o, new THREE.BoxGeometry(0.03, 0.12, 0.003), m.sec, [Math.cos(a) * 0.018, -0.39, Math.sin(a) * 0.018], [0, -a, 0]); } tube(o, [[0, -0.06, 0], [0, 0.08, 0]], () => 0.017, m.leather, { sides: 7 }); return { obj: o, grip: 0, tilt: 0.7 };
    case 'axe': haft(o, m, 0.8); tube(o, [[0, 0.5, 0], [0.12, 0.47, 0], [0.18, 0.4, 0], [0.19, 0.6, 0]], (t) => [0.03 + t * 0.06, 0.012 - t * 0.008], m.metal, { sides: 6, steps: 12 }); return { obj: o, grip: 0, tilt: 0.85 };
    case 'greataxe': haft(o, m, 1.2, 0.026); for (const sx of [-1, 1]) tube(o, [[0, 0.9, 0], [sx * 0.16, 0.86, 0], [sx * 0.24, 0.72, 0], [sx * 0.25, 1.08, 0]], (t) => [0.04 + t * 0.09, 0.014 - t * 0.009], m.metal, { sides: 6, steps: 12 }); return { obj: o, grip: 0.1, tilt: 0.55 };
    case 'mace': haft(o, m, 0.6, 0.02); blob(o, [0.05, 0.07, 0.05], m.metalD, [0, 0.45, 0]); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; tube(o, [[0, 0.38, 0], [Math.cos(a) * 0.075, 0.43, Math.sin(a) * 0.075], [0, 0.52, 0]], () => [0.01, 0.03], m.metal, { sides: 5, steps: 6, up: [Math.cos(a), 0, Math.sin(a)] }); } return { obj: o, grip: 0, tilt: 0.85 };
    case 'hammer': haft(o, m, 0.6, 0.02); tube(o, [[-0.09, 0.47, 0], [0.09, 0.47, 0]], () => [0.045, 0.045], m.metal, { sides: 8 }); return { obj: o, grip: 0, tilt: 0.85 };
    case 'warhammer': haft(o, m, 1.0, 0.026); tube(o, [[-0.05, 0.82, 0], [0.13, 0.82, 0]], () => [0.06, 0.06], m.metal, { sides: 8 }); claw(o, [-0.05, 0.82, 0], [-1, 0.1, 0], 0.2, 0.035, m.metalD, 0.4); return { obj: o, grip: 0, tilt: 0.6 };
    case 'club': tube(o, [[0, -0.1, 0], [0.01, 0.25, 0], [0, 0.55, 0]], (t) => 0.022 + t * t * 0.05, m.wood, { sides: 9 }); for (let i = 0; i < 5; i++) blob(o, [0.018, 0.018, 0.018], m.wood, [Math.cos(i * 2.4) * 0.055, 0.38 + i * 0.03, Math.sin(i * 2.4) * 0.055]); return { obj: o, grip: 0, tilt: 0.85 };
    case 'spear': haft(o, m, 1.75, 0.02, -0.6); blade(o, m, 1.12, 0.26, 0.03, 0.5); tube(o, [[0, 1.08, 0], [0, 1.16, 0]], () => 0.026, m.metalD, { sides: 8 }); claw(o, [0, -0.6, 0], [0, -1, 0], 0.08, 0.02, m.metalD, 0); return { obj: o, grip: 0.0, tilt: 0.6 }; // hasta
    case 'halberd': haft(o, m, 1.85, 0.022, -0.6); blade(o, m, 1.2, 0.2, 0.025, 0.2); tube(o, [[0, 1.0, 0], [0.12, 1.03, 0], [0.2, 0.95, 0], [0.2, 1.14, 0]], (t) => [0.03 + t * 0.06, 0.01], m.metal, { sides: 6, steps: 10 }); claw(o, [0, 1.05, 0], [-1, 0.2, 0], 0.15, 0.025, m.metalD, 0.6); return { obj: o, grip: 0, tilt: 0.55 };
    case 'trident': haft(o, m, 1.65, 0.02, -0.5); tube(o, [[-0.09, 1.12, 0], [0, 1.08, 0], [0.09, 1.12, 0]], () => 0.015, m.metal, { sides: 6 }); for (const x of [-0.09, 0, 0.09]) claw(o, [x, 1.11, 0], [x * 0.5, 1, 0], 0.22, 0.016, m.metal, 0); return { obj: o, grip: 0, tilt: 0.6 };
    // APEX 3.9 – a plain fighting staff: held in the middle with both hands (polePose.ts), shod with iron, wrapped where it is held
    case 'quarterstaff': {
      tube(o, Array.from({ length: 9 }, (_, i) => [Math.sin(i * 1.9) * 0.006, -0.68 + i * 0.2225, Math.cos(i * 2.6) * 0.005] as V3), (t) => 0.0215 - Math.abs(t - 0.5) * 0.006, m.wood, { sides: 9, steps: 28 });
      for (const y of [-0.68, 1.1]) { tube(o, [[0, y - 0.005, 0], [0, y + (y < 0 ? 0.11 : -0.11), 0]], () => 0.025, m.metalD, { sides: 10 }); blob(o, [0.026, 0.02, 0.026], m.metal, [0, y, 0]); }
      for (const y of [0, 0.44]) tube(o, [[0, y - 0.09, 0], [0, y + 0.09, 0]], (t) => 0.0245 + Math.sin(t * 40) * 0.0015, m.leather, { sides: 9, steps: 14 });
      return { obj: o, grip: 0, tilt: 0.9 };
    }
    case 'staff': {
      // gnarled wood ending in claws that hold a glowing crystal
      const pts: V3[] = Array.from({ length: 7 }, (_, i) => [Math.sin(i * 1.7) * 0.012, -0.55 + i * 0.32, Math.cos(i * 2.3) * 0.01]);
      tube(o, pts, (t) => 0.024 - t * 0.006 + 0.004 * Math.sin(t * 30), m.wood, { sides: 8, steps: 30 });
      const top: V3 = [0, 1.42, 0];
      part(o, new THREE.OctahedronGeometry(0.06, 0), m.glow, top, [0, 0.4, 0], [0.8, 1.3, 0.8]);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; horn(o, [Math.cos(a) * 0.02, 1.33, Math.sin(a) * 0.02], [Math.cos(a), 1.1, Math.sin(a)], 0.14, 0.012, m.wood, { curl: -1.2, axis: [Math.sin(a), 0, -Math.cos(a)] }); }
      return { obj: o, grip: 0, tilt: 0.55 };
    }
    case 'wand': tube(o, [[0, -0.08, 0], [0, 0.26, 0]], (t) => 0.014 - t * 0.007, m.wood, { sides: 7 }); blob(o, [0.018, 0.018, 0.018], m.gold, [0, -0.08, 0]); blob(o, [0.022, 0.03, 0.022], m.glow, [0, 0.28, 0]); return { obj: o, grip: 0, tilt: 1.2 };
    case 'bow': {
      const limbPts: V3[] = [[0.02, -0.62, -0.06], [-0.06, -0.35, 0], [-0.07, 0, 0.02], [-0.06, 0.35, 0], [0.02, 0.62, -0.06]];
      tube(o, limbPts, (t) => 0.02 - Math.abs(t - 0.5) * 0.022, m.wood, { sides: 7, steps: 24 });
      tube(o, [[0.02, -0.61, -0.06], [0.12, 0, -0.06], [0.02, 0.61, -0.06]], () => 0.003, m.sec, { sides: 4, steps: 4, linear: true });
      grip(o, m, 0.12, 0.024);
      return { obj: o, grip: 0, tilt: 0.25 };
    }
    case 'crossbow': tube(o, [[0, -0.2, 0], [0, 0.45, 0]], () => [0.03, 0.035], m.wood, { sides: 8 }); tube(o, [[-0.3, 0.38, -0.02], [0, 0.44, 0.02], [0.3, 0.38, -0.02]], () => [0.02, 0.012], m.wood, { sides: 6 }); tube(o, [[-0.29, 0.38, -0.02], [0, 0.3, 0], [0.29, 0.38, -0.02]], () => 0.003, m.sec, { sides: 4, steps: 4, linear: true }); return { obj: o, grip: 0, tilt: 1.45 };
    case 'torch': tube(o, [[0, -0.12, 0], [0, 0.34, 0]], (t) => 0.02 + t * 0.012, m.wood, { sides: 7 }); tube(o, [[0, 0.3, 0], [0, 0.36, 0]], () => 0.036, m.leatherD, { sides: 8 }); for (let i = 0; i < 4; i++) claw(o, [Math.cos(i * 1.6) * 0.015, 0.36, Math.sin(i * 1.6) * 0.015], [Math.cos(i * 1.6) * 0.2, 1, Math.sin(i * 1.6) * 0.2], 0.14 + (i % 2) * 0.05, 0.03, m.flame, -0.2); return { obj: o, grip: 0, tilt: 0.5 };
    case 'pick': haft(o, m, 0.75); tube(o, [[-0.2, 0.52, 0], [0, 0.58, 0], [0.2, 0.52, 0]], (t) => 0.024 * (1 - Math.abs(t - 0.5) * 1.6), m.metal, { sides: 6 }); return { obj: o, grip: 0, tilt: 0.75 };
    case 'scythe': haft(o, m, 1.65, 0.02, -0.5); tube(o, [[0, 1.12, 0], [-0.2, 1.16, 0], [-0.45, 1.05, 0], [-0.6, 0.88, 0]], (t) => [0.05 * (1 - t) + 0.004, 0.008], m.metal, { sides: 6, steps: 16 }); return { obj: o, grip: 0.5, tilt: 0.55 };
    case 'flail': grip(o, m, 0.3); for (let i = 0; i < 4; i++) part(o, new THREE.TorusGeometry(0.018, 0.005, 5, 8), m.metalD, [0.02 * i, 0.18 + i * 0.04, 0], [0, i * 1.57, 0]); blob(o, [0.06, 0.06, 0.06], m.metal, [0.1, 0.38, 0]); for (let i = 0; i < 7; i++) { const a = i * 2.39996, d: V3 = [Math.cos(a) * 0.7, Math.sin(a * 1.3) * 0.7, Math.sin(a) * 0.7]; claw(o, [0.1 + d[0] * 0.055, 0.38 + d[1] * 0.055, d[2] * 0.055], d, 0.04, 0.012, m.metalD, 0); } return { obj: o, grip: 0, tilt: 0.95 };
    case 'lute': blob(o, [0.16, 0.2, 0.07], m.wood, [0, 0, 0]); tube(o, [[0, 0.15, 0.02], [0, 0.58, 0.02]], () => [0.025, 0.012], m.leatherD, { sides: 6 }); blob(o, [0.035, 0.03, 0.02], m.dark, [0, 0.02, 0.06]); return { obj: o, grip: 0, tilt: 1.2 };
    case 'sickle': grip(o, m, 0.14); tube(o, [[0, 0.07, 0], [0.12, 0.17, 0], [0.13, 0.33, 0], [0.02, 0.4, 0]], (t) => [0.03 * (1 - t) + 0.004, 0.006], m.metal, { sides: 6, steps: 14 }); return { obj: o, grip: 0, tilt: 1.0 };
    case 'whip': grip(o, m, 0.2, 0.016); tube(o, [[0, 0.1, 0], [0.1, 0.22, 0.02], [0.2, 0.15, 0.05], [0.18, 0.02, 0.1], [0.08, 0.0, 0.14]], (t) => 0.012 * (1 - t * 0.7), m.leather, { sides: 5, steps: 24 }); return { obj: o, grip: 0, tilt: 1.3 };
  }
  return null;
}


/**
 * APEX 3.9 – shields: four shapes and six faces each. The face has its own relief – planks and iron bands, a painted field, a
 * raised beast or sun – so that a militia board, a knight's shield and a relic do not look alike.
 */
type Outline = Array<[number, number]>;
const ring2 = (n: number, r: (a: number) => number): Outline => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.sin(a) * r(a), Math.cos(a) * r(a)]; });
const SHAPES: Record<'towershield' | 'roundshield' | 'kiteshield' | 'buckler', { cuts: Outline[]; bow: number }> = {
  roundshield: { bow: 0.5, cuts: [ring2(40, () => 0.32), ring2(40, () => 0.3), ring2(8, () => 0.33), ring2(40, () => 0.33), ring2(12, () => 0.32), ring2(48, (a) => 0.3 + Math.abs(Math.cos(a * 4)) * 0.025)] },
  kiteshield: { bow: 0.7, cuts: [
    [[-0.26, 0.3], [-0.13, 0.335], [0, 0.345], [0.13, 0.335], [0.26, 0.3], [0.255, 0.1], [0.2, -0.13], [0.11, -0.34], [0, -0.5], [-0.11, -0.34], [-0.2, -0.13], [-0.255, 0.1]],
    [[-0.25, 0.34], [-0.12, 0.3], [0, 0.36], [0.12, 0.3], [0.25, 0.34], [0.27, 0.12], [0.24, -0.1], [0.14, -0.3], [0, -0.42], [-0.14, -0.3], [-0.24, -0.1], [-0.27, 0.12]],
    [[-0.2, 0.36], [0, 0.42], [0.2, 0.36], [0.25, 0.2], [0.2, -0.1], [0.1, -0.4], [0, -0.58], [-0.1, -0.4], [-0.2, -0.1], [-0.25, 0.2]]] },
  towershield: { bow: 1.1, cuts: [[[-0.25, 0.49], [0.25, 0.49], [0.25, -0.49], [-0.25, -0.49]], [[-0.24, 0.46], [-0.12, 0.52], [0, 0.54], [0.12, 0.52], [0.24, 0.46], [0.24, -0.46], [0.12, -0.52], [0, -0.54], [-0.12, -0.52], [-0.24, -0.46]], [[-0.25, 0.42], [-0.16, 0.52], [0.16, 0.52], [0.25, 0.42], [0.25, -0.42], [0.16, -0.52], [-0.16, -0.52], [-0.25, -0.42]]] },
  buckler: { bow: 0.6, cuts: [ring2(28, () => 0.17), ring2(6, () => 0.19), ring2(40, (a) => 0.16 + Math.max(0, Math.cos(a * 4)) * 0.035)] },
};
function shieldModel(id: keyof typeof SHAPES, m: GearMats): THREE.Group {
  const s = new THREE.Group(), cut = m.cut ?? 0, fine = m.fine ?? 0, shape = SHAPES[id], line = shape.cuts[cut % shape.cuts.length], small = id === 'buckler', w = Math.max(...line.map(([x]) => x)), h = Math.max(...line.map(([, y]) => y));
  // every point of the face lies on the same bow; `lift` raises relief above it
  const z = (x: number, y: number) => (id === 'roundshield' || small ? -(x * x + y * y) : -(x * x) * 1.3 - y * y * 0.12) * shape.bow, on = (x: number, y: number, lift = 0): V3 => [x, y, z(x, y) + lift];
  const field = (pts: Outline, mat: THREE.Material, lift: number, k = 1) => { const n = 9, pos: number[] = [], cx = 0, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; for (let r = 0; r < n; r++) { const f = (p: [number, number], t: number) => on(cx + (p[0] - cx) * t * k, cy + (p[1] - cy) * t * k, lift), t0 = r / n, t1 = (r + 1) / n; pos.push(...f(a, t0), ...f(b, t1), ...f(a, t1), ...f(a, t0), ...f(b, t0), ...f(b, t1)); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); const uv: number[] = []; for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] * 2, pos[i + 1] * 2); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); const f = part(s, g, mat); (mat as THREE.Material).side = THREE.DoubleSide; return f; };
  const wAt = (y: number) => line.reduce((best, a, i) => { const b = line[(i + 1) % line.length]; if ((a[1] - y) * (b[1] - y) > 0 || a[1] === b[1]) return best; return Math.max(best, a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])); }, 0) * 0.96;
  const bar = (pts: Outline, mat: THREE.Material, r: number | [number, number], lift = 0.012) => tube(s, pts.map(([x, y]) => on(x, y, lift)), () => r as never, mat, { sides: 6, steps: Math.max(8, pts.length * 4), up: [0, 0, 1] });
  const metal = small || (cut === 3 && id !== 'towershield'), base = metal ? m.metal : cut === 4 ? m.wood : m.prim; field(line, m.leatherD, -0.022); field(line, base, 0);
  // the rim
  tube(s, [...line, line[0], line[1]].map(([x, y]) => on(x, y, -0.008)), () => (small ? 0.011 : 0.015), fine === 2 ? m.gold : m.metalD, { sides: 7, steps: line.length * 3, linear: line.length < 13 && id !== 'kiteshield' });
  const studs = (n: number, k: number, r: number, mat: THREE.Material) => { for (let i = 0; i < n; i++) { const f = (i / n) * line.length, a = line[Math.floor(f)], b = line[(Math.floor(f) + 1) % line.length], t = f % 1; blob(s, [r, r, r * 0.8], mat, on((a[0] + (b[0] - a[0]) * t) * k, (a[1] + (b[1] - a[1]) * t) * k, 0.004)); } };
  const boss = (r: number, mat: THREE.Material) => { part(s, new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat, on(0, 0, -0.004), [Math.PI / 2, 0, 0], [1, 0.8, 1]); part(s, new THREE.TorusGeometry(r * 1.06, r * 0.13, 6, 22), m.metalD, on(0, 0, 0.004)); };
  if (small) { boss(0.05, m.gold); if (cut % 3 === 1) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; bar([[Math.sin(a) * 0.06, Math.cos(a) * 0.06], [Math.sin(a) * 0.16, Math.cos(a) * 0.16]], m.metalD, 0.008, 0.004); } else studs(8, 0.8, 0.012, m.gold); if (fine) claw(s, [0, 0, 0.03], [0, 0, 1], 0.09, 0.018, m.metal, 0); return s; }
  switch (cut) {
    case 0: // quartered, with a boss
      for (const [a, b] of [[1, 1], [-1, -1]]) { const q: Outline = [[0, 0], [a * wAt(0) * 0.96, 0], [a * wAt(b * h * 0.62) * 0.96, b * h * 0.62], [0, b * h * 0.9]]; field(q, m.sec, 0.007); }
      bar([[0, h * 0.95], [0, 0], [0, id === 'kiteshield' ? -h * 1.2 : -h * 0.95]], m.metalD, [0.016, 0.006], 0.006); bar([[-wAt(0), 0], [0, 0], [wAt(0), 0]], m.metalD, [0.016, 0.006], 0.006); boss(0.065, m.gold); studs(12, 0.92, 0.011, m.gold); break;
    case 1: // a sun
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, l = i % 2 ? 0.17 : 0.24; bar([[Math.sin(a) * 0.08, Math.cos(a) * 0.08], [Math.sin(a) * l * Math.min(1, w / 0.26), Math.cos(a) * l]], i % 2 ? m.sec : m.gold, [0.015, 0.005], 0.006); } boss(0.075, m.gold); break;
    case 2: // chevrons
      for (const y of [0.16, 0.02, -0.12]) bar([[-wAt(y - 0.08), y - 0.08], [0, y + 0.06], [wAt(y - 0.08), y - 0.08]], y > 0.1 ? m.gold : m.sec, [0.024, 0.006], 0.006); boss(0.05, m.metal); studs(16, 0.92, 0.01, m.metalD); break;
    case 3: // hammered metal with a beast's head
      bar([[-wAt(h * 0.55) * 0.9, h * 0.55], [0, h * 0.68], [wAt(h * 0.55) * 0.9, h * 0.55]], m.gold, 0.01, 0.006); blob(s, [0.07, 0.085, 0.06], m.gold, on(0, 0.02, 0.02)); blob(s, [0.04, 0.035, 0.05], m.gold, on(0, -0.025, 0.06)); for (const x of [-1, 1]) { blob(s, [0.012, 0.01, 0.01], m.glow, on(x * 0.028, 0.04, 0.068)); horn(s, on(x * 0.04, 0.085, 0.02), [x, 0.9, 0.25], 0.13, 0.02, m.gold, { curl: x * -0.9, axis: [0, 0, 1] }); } for (let i = 0; i < 9; i++) { const a = -2.2 + i * 0.55; bar([[Math.sin(a) * 0.075, Math.cos(a) * 0.085], [Math.sin(a) * 0.14, Math.cos(a) * 0.15]], m.metalD, 0.014, 0.004); } break;
    case 4: // planks and iron bands
      for (let i = -3; i <= 3; i++) { const x = i * w * 0.27, ys = Array.from({ length: 41 }, (_, n) => -h * 1.7 + n * h * 0.085).filter((y) => wAt(y) > Math.abs(x)); if (ys.length) bar([[x, ys[0]], [x, 0], [x, ys[ys.length - 1]]], m.leatherD, 0.004, 0.002); } for (const y of [0.17, -0.17]) { bar([[-wAt(y), y], [0, y], [wAt(y), y]], m.metalD, [0.022, 0.005], 0.006); for (const x of [-0.7, -0.25, 0.25, 0.7]) blob(s, [0.011, 0.011, 0.01], m.metal, on(x * wAt(y), y, 0.012)); } boss(0.07, m.metal); break;
    default: { // a cross with a jewel
      bar([[0, h * 0.92], [0, 0], [0, id === 'kiteshield' ? -h * 1.15 : -h * 0.92]], m.sec, [0.05, 0.007], 0.005); bar([[-wAt(0.07), 0.07], [0, 0.07], [wAt(0.07), 0.07]], m.sec, [0.05, 0.007], 0.005); part(s, new THREE.OctahedronGeometry(0.045, 0), fine ? m.glow : m.gold, on(0, 0.07, 0.02), [0, 0, 0], [1, 1.2, 0.6]); part(s, new THREE.TorusGeometry(0.058, 0.009, 6, 22), m.gold, on(0, 0.07, 0.012)); studs(12, 0.92, 0.011, m.gold); }
  }
  if (fine === 2) for (const a of [0.6, 2.54, -0.6, -2.54]) blob(s, [0.018, 0.018, 0.014], m.glow, on(Math.sin(a) * w * 0.7, Math.cos(a) * h * 0.6, 0.008));
  return s;
}
export function offModel(id: FigureLook['off'], m: GearMats): THREE.Object3D | null {
  const o = new THREE.Group();
  switch (id) {
    case 'none': return null;
    case 'towershield': case 'roundshield': case 'kiteshield': case 'buckler': { const s = shieldModel(id, m); s.position.set(id === 'buckler' ? -0.03 : -0.05, 0.04, id === 'towershield' ? 0.16 : 0.14); s.rotation.set(0.12, 0.17, 0); o.add(s); return o; }
    case 'wand': case 'sword': case 'scimitar': case 'mace': case 'hammer': case 'club': case 'sickle': { const w = weaponModel(id, m)!; w.obj.rotation.x = w.tilt; o.add(w.obj); return o; }
    case 'trident': { const w = weaponModel('trident', m)!; w.obj.rotation.x = 0.6; o.add(w.obj); return o; }
    case 'dagger': { const w = weaponModel('dagger', m)!; w.obj.rotation.x = 1.2; o.add(w.obj); return o; }
    case 'handaxe': { const w = weaponModel('axe', m)!; w.obj.scale.setScalar(0.65); w.obj.rotation.x = 0.9; o.add(w.obj); return o; }
    case 'book': { const b = new THREE.Group(); part(b, new THREE.BoxGeometry(0.2, 0.26, 0.06), m.leather); part(b, new THREE.BoxGeometry(0.185, 0.245, 0.062), skin('#e8dcc0', { surface: 'cloth' }), [0.01, 0, 0]); blob(b, [0.03, 0.03, 0.012], m.gold, [0, 0, 0.034]); b.rotation.set(0.35, 0.3, 0); b.position.set(0, 0.0, 0.09); o.add(b); return o; }
    case 'lantern': { part(o, new THREE.TorusGeometry(0.035, 0.006, 5, 10, Math.PI), m.metalD, [0, -0.04, 0]); part(o, new THREE.CylinderGeometry(0.05, 0.06, 0.13, 6), m.metalD, [0, -0.15, 0]); blob(o, [0.04, 0.05, 0.04], m.flame, [0, -0.15, 0]); part(o, new THREE.ConeGeometry(0.07, 0.06, 6), m.metalD, [0, -0.06, 0]); return o; }
    case 'orb': { blob(o, [0.085, 0.085, 0.085], m.glow, [0, 0.1, 0.06], undefined, 1.4); for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; horn(o, [Math.cos(a) * 0.03, 0.0, 0.06 + Math.sin(a) * 0.03], [Math.cos(a), 1.2, Math.sin(a)], 0.12, 0.008, m.gold, { curl: -1.4, axis: [Math.sin(a), 0, -Math.cos(a)] }); } return o; }
    case 'torch': { const w = weaponModel('torch', m)!; w.obj.rotation.x = 0.4; o.add(w.obj); return o; }
    case 'holy': { const d = new THREE.Group(); part(d, new THREE.CylinderGeometry(0.09, 0.09, 0.02, 24), m.gold, [0, 0, 0], [Math.PI / 2, 0, 0]); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; claw(d, [Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0], [Math.cos(a), Math.sin(a), 0], 0.07 + (i % 2) * 0.04, 0.014, m.gold, 0); } d.rotation.set(0.3, 0, 0); d.position.set(0, 0.12, 0.08); o.add(d); return o; }
    case 'potion': { blob(o, [0.065, 0.07, 0.065], skin('#c97fff', { glow: 0.9, opacity: 0.85 }), [0, 0.07, 0.04]); tube(o, [[0, 0.12, 0.04], [0, 0.2, 0.04]], () => 0.02, skin('#d8e0e8', { opacity: 0.7 }), { sides: 8 }); blob(o, [0.022, 0.02, 0.022], m.wood, [0, 0.21, 0.04]); return o; }
    case 'skull': {
      // APEX 2.11 – a real skull: cranium, cheekbones and upper jaw, deep sockets, the nasal hollow, a row of teeth
      blob(o, [0.066, 0.07, 0.08], m.bone, [0, 0.125, 0.02]);
      blob(o, [0.052, 0.034, 0.05], m.bone, [0, 0.082, 0.048]);
      for (const sx of [-1, 1]) blob(o, [0.018, 0.012, 0.03], m.bone, [sx * 0.045, 0.088, 0.05]);
      blob(o, [0.036, 0.02, 0.04], m.bone, [0, 0.05, 0.05]);
      for (const sx of [-1, 1]) blob(o, [0.018, 0.016, 0.012], m.dark, [sx * 0.023, 0.108, 0.092]);
      blob(o, [0.008, 0.012, 0.008], m.dark, [0, 0.086, 0.1]);
      for (let i = 0; i < 6; i++) part(o, new THREE.BoxGeometry(0.0065, 0.011, 0.006), m.bone, [(i - 2.5) * 0.0085, 0.066, 0.094]);
      return o;
    }
  }
  return null;
}
