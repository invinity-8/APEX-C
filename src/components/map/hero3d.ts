/**
 * APEX 2.11 – heroic figures for "Rome meets magic": adult proportions (the head about a seventh of the body),
 * sculpted serious faces, and gear that reads Roman – tunica with pteruges, lorica segmentata (plate), hamata (chain)
 * and squamata (scale), the galea with cheek guards and a crest, the Corinthian helm, scutum, gladius, a general's
 * cloak with a fibula – next to robes, hoods and glowing staves for the casters. Built from the kit (kit3d.ts) with
 * procedural materials (surface3d.ts). Every option of the FigureLook still works, saved figures stay valid.
 *
 * Facing +z, standing on y = 0; a medium human is ≈ 2 units tall. Meshes are merged per material at the end; the
 * head is its own pivot (idle look-at).
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { faceOf, type FigureLook } from '../../game/figure';
import { lipsOf, mouthParts } from './mouth3d';
import { buildBeard, buildHair, type HeadShape } from './hair3d';
import type { OutfitPart } from '../../game/outfit';
import { faceAt, headGeometry, onFace, type FaceShape } from './head3d';
import { mergeByMaterial } from './merge3d';
import { buildCreature, wing } from './creatures3d';
import { sizeScale } from './sizes';
import { blob, claw, ear, hand, horn, limb, mixHex, part, profile2, skin, tail, tone, tube, type V3 } from './kit3d';
import { backModel } from './back3d';
import { offModel, weaponModel, type GearMats } from './gear3d';
import type { Surface } from './surface3d';

export interface LowPolyFigure { group: THREE.Group; height: number; /** flapping wings of a winged mount */ wings?: THREE.Object3D[]; /** the head pivot (turns towards what the figure looks at) */ head?: THREE.Object3D }

/** Ancestry: overall scale, head size, width, leg length, limb thickness, a snout, a stoop. */
interface Anc { s: number; head: number; w: number; leg: number; limb: number; snout?: boolean; bone?: boolean; hunch?: number }
const ANC: Record<FigureLook['body'], Anc> = {
  human: { s: 1, head: 1, w: 1, leg: 1, limb: 1 },
  dwarf: { s: 0.72, head: 1.3, w: 1.32, leg: 0.8, limb: 1.3 },
  elf: { s: 1.04, head: 0.95, w: 0.88, leg: 1.07, limb: 0.85 },
  halfling: { s: 0.58, head: 1.4, w: 1.0, leg: 0.92, limb: 1.0 },
  gnome: { s: 0.52, head: 1.5, w: 0.95, leg: 0.88, limb: 0.95 },
  orc: { s: 1.08, head: 1.04, w: 1.26, leg: 0.98, limb: 1.35, hunch: 0.12 },
  goblin: { s: 0.6, head: 1.55, w: 0.85, leg: 0.88, limb: 0.82, hunch: 0.25 },
  tiefling: { s: 1, head: 1, w: 0.98, leg: 1.02, limb: 0.95 },
  dragonborn: { s: 1.1, head: 1.05, w: 1.25, leg: 1, limb: 1.25, snout: true },
  lizardfolk: { s: 1.02, head: 1, w: 1.05, leg: 1, limb: 1.05, snout: true },
  skeleton: { s: 1, head: 1, w: 0.86, leg: 1, limb: 0.42, bone: true },
  zombie: { s: 0.98, head: 1, w: 1, leg: 0.98, limb: 0.95, hunch: 0.3 },
  ogre: { s: 1.22, head: 0.95, w: 1.6, leg: 0.88, limb: 1.75, hunch: 0.2 },
};
const BUILD: Record<FigureLook['build'], { w: number; arm: number; belly: number; leg: number; delt?: boolean }> = {
  average: { w: 1, arm: 1, belly: 0, leg: 1 }, slender: { w: 0.88, arm: 0.88, belly: 0, leg: 1.03 }, muscular: { w: 1.12, arm: 1.35, belly: 0, leg: 1, delt: true },
  heavy: { w: 1.2, arm: 1.2, belly: 0.06, leg: 0.97 }, slim: { w: 0.88, arm: 0.9, belly: 0, leg: 1.03 }, stocky: { w: 1.12, arm: 1.15, belly: 0.03, leg: 0.92 }, broad: { w: 1.2, arm: 1.22, belly: 0, leg: 1, delt: true },
};
/** The ancestry's own scale (a halfling is smaller than a human); stat-block sizes replace it for enemies. */
export const ancestryScale = (look: FigureLook) => (ANC[look.body] ?? ANC.human).s;

/** Cloth and leather colours a shade quieter: the setting is earnest, not candy. */
const quiet = (hex: string, k = 0.14) => mixHex(tone(hex, 0.9), '#6a6258', k);

/**
 * A draped garment around the body axis: rings from `y0` (top) to `y1` (bottom) with elliptical radii from r0 to r1,
 * folds that deepen towards the hem; `gap` leaves the front open (coats), `arc` < 2π drapes only the back (cloaks).
 */
function drape(g: THREE.Object3D, y0: number, y1: number, r0: [number, number], r1: [number, number], m: THREE.Material, o: { folds?: number; depth?: number; gap?: number; arc?: number; centre?: number; z?: number; flare?: number; hem?: number } = {}): void {
  const rings = 12, seg = 40, arc = o.arc ?? Math.PI * 2, gap = o.gap ?? 0;
  const pos: number[] = [], idx: number[] = [], uv: number[] = [];
  const centre = o.centre ?? Math.PI; // a partial arc hangs at the back (cloaks) unless centred in front (aprons)
  for (let i = 0; i <= rings; i++) {
    const v = i / rings, ease = v * v * (3 - 2 * v);
    const y = y0 + (y1 - y0) * v;
    const rx = r0[0] + (r1[0] - r0[0]) * (o.flare !== undefined ? Math.pow(v, o.flare) : ease), rz = r0[1] + (r1[1] - r0[1]) * (o.flare !== undefined ? Math.pow(v, o.flare) : ease);
    for (let j = 0; j <= seg; j++) {
      const u = j / seg;
      const a = arc < Math.PI * 2 ? centre + (u - 0.5) * arc : gap + u * (Math.PI * 2 - gap * 2);
      const fold = 1 + (o.depth ?? 0.06) * v * Math.sin(a * (o.folds ?? 9) + v * 1.7) + (o.hem ?? 0) * (i === rings ? Math.sin(a * 23) * 0.5 : 0);
      pos.push(Math.sin(a) * rx * fold, y, Math.cos(a) * rz * fold + (o.z ?? 0));
      uv.push(u, v);
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  part(g, geo, m);
}
/** A band around the body (armour lame, belt): a short open cone, `w` tall, elliptical. */
function band(g: THREE.Object3D, y: number, rTop: [number, number], rBot: [number, number], w: number, m: THREE.Material, z = 0): void {
  const geo = new THREE.CylinderGeometry(1, rBot[0] / rTop[0], w, 36, 1, true);
  geo.scale(rTop[0], 1, rTop[1]);
  part(g, geo, m, [0, y, z]);
  // a rolled edge top and bottom
  part(g, new THREE.TorusGeometry(1, 0.012 / rTop[0], 5, 36), m, [0, y + w / 2, z], [Math.PI / 2, 0, 0], [rTop[0], rTop[1], 1]);
}

/**
 * APEX 2.13 – a shell that follows the head (helmet bowls, caps): the part of the skull where `covers` holds, pushed out
 * by `puff`. Plain half-spheres sat on the narrow sculpted heads like pots.
 */
function headShell(surf: ((x: number, y: number, z: number) => THREE.Vector3) | null, hr: number, puff: number, covers: (d: THREE.Vector3) => boolean): THREE.BufferGeometry {
  const src = new THREE.SphereGeometry(1, 40, 26).toNonIndexed();
  const pos = src.attributes.position, v = new THREE.Vector3(), c = new THREE.Vector3(), out: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, i + k));
    if (!covers(c.divideScalar(3).normalize())) continue;
    for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, i + k).normalize(); const q = surf ? surf(v.x, v.y, v.z) : v.clone().multiply(new THREE.Vector3(0.9, 1, 0.95)); out.push(q.x * hr * puff, q.y * hr * puff, q.z * hr * puff); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  const m = mergeVertices(g, 1e-5);
  m.computeVertexNormals();
  return m;
}

/** APEX 2.11 – a hood that frames the face: a cloth shell with an oval opening (forehead to chin), not an open wedge. */
function hoodGeometry(R: number): THREE.BufferGeometry {
  const src = new THREE.SphereGeometry(1, 44, 28, 0, Math.PI * 2, 0, Math.PI * 0.72).toNonIndexed();
  const pos = src.attributes.position, v = new THREE.Vector3(), c = new THREE.Vector3();
  const open = (p: THREE.Vector3) => p.z > 0.2 && p.y < 0.42 - 0.55 * p.x * p.x && Math.abs(p.x) < 0.66;
  const out: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, i + k));
    if (open(c.divideScalar(3).normalize())) continue;
    for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, i + k); out.push(v.x * R, v.y * R, v.z * R); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  const m = mergeVertices(g, 1e-5);
  m.computeVertexNormals();
  return m;
}

/** APEX 3.2 – what the moving figure (rigHero.ts) takes from here: head, things in the hands, materials and proportions. */
/** APEX 3.3 – what makes a face this person's: values from −1 to 1 (bags 0 … 1), drawn from a number. */
export interface Genes { wide: number; tall: number; jaw: number; brow: number; cheek: number; nose: number; noseW: number; noseLen: number; hook: number; crook: number; lips: number; chin: number; full: number; eyeSet: number; eyeUp: number; eyeSize: number; eyeTilt: number; eyeOpen: number; bags: number; browUp: number; browT: number; browArch: number; mouth: number; smile: number; ear: number; iris: string; /** APEX 4.3 – 0 … 1 */ age: number; rosy: number; freckles: number; stubble: number; cleft: number; tint: number }
export function genes(seed: number): Genes {
  let x = ((Math.abs(Math.floor(seed)) + 1) * 2654435761) >>> 0; const u = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }, v = () => Math.max(-1.6, Math.min(1.6, (u() + u() - 1) * 2)); u();
  return { wide: v(), tall: v(), jaw: v(), brow: v(), cheek: v(), nose: v(), noseW: v(), noseLen: v(), hook: v(), crook: v(), lips: v(), chin: v(), full: v(), eyeSet: v(), eyeUp: v(), eyeSize: v(), eyeTilt: v(), eyeOpen: v(), bags: u(), browUp: v(), browT: v(), browArch: v(), mouth: v(), smile: v(), ear: v(), iris: ['#5a3a22', '#6b4a2a', '#3f6a8a', '#4f7a4a', '#7a6a3a', '#3a2a1c', '#6a7a82', '#80602a'][Math.floor(u() * 8)], age: u(), rosy: u(), freckles: u(), stubble: u(), cleft: u(), tint: u() };
}
/** How an eye sits and opens. */
function eyeOf(kind: FigureLook['eyes'], G: Genes, fem: boolean): { size: number; open: number; tilt: number; lid: number } {
  const o = { size: 1 + G.eyeSize * 0.14 + (fem ? 0.1 : 0), open: 0.66 + G.eyeOpen * 0.12 + (fem ? 0.06 : 0), tilt: G.eyeTilt * 0.13 + (fem ? 0.05 : 0), lid: 0.5 + G.brow * 0.4 };
  if (kind === 'angry') { o.open *= 0.8; o.tilt += 0.2; } else if (kind === 'narrow') o.open *= 0.62; else if (kind === 'wide') { o.open *= 1.28; o.size *= 1.06; o.lid = 0.1; } else if (kind === 'sleepy') { o.open *= 0.5; o.lid = 1; o.tilt -= 0.08; } else if (kind === 'closed') o.open = 0;
  else if (kind === 'almond' || kind === 'upturned') { o.tilt += 0.15; o.open *= 0.92; } else if (kind === 'downturned') o.tilt -= 0.17; else if (kind === 'round') { o.open *= 1.18; o.size *= 1.04; } else if (kind === 'hooded' || kind === 'deepset') { o.lid = 0.95; o.open *= 0.86; } else if (kind === 'catlike') { o.tilt += 0.24; o.size *= 1.1; } else if (kind === 'happy') { o.open *= 0.72; o.tilt += 0.04; } else if (kind === 'bright') { o.size *= 1.14; o.open *= 1.1; }
  return o;
}
/**
 * APEX 3.8 – an ear one can see: the shell with its rolled rim, the hollow, the small bump before the ear canal and a lobe. `r` is
 * half its height, `out` how far its back edge stands off the head.
 */
const EAR_RIM: Array<[number, number]> = [[0.12, -0.62], [0.36, -0.36], [0.52, 0.05], [0.56, 0.5], [0.38, 0.88], [0.02, 1], [-0.3, 0.82], [-0.4, 0.5], [-0.34, 0.24]];
function humanEar(head: THREE.Object3D, at: V3, side: number, r: number, out: number, skinM: THREE.Material, shade: THREE.Material) {
  // drawn in the plane (back, up); its front edge lies on the head
  const e = new THREE.Group(); e.position.set(at[0], at[1] + r * 0.1, at[2] + r * 0.15); e.rotation.y = side > 0 ? Math.PI / 2 - out : -Math.PI / 2 + out; head.add(e);
  const f = side > 0 ? 1 : -1, p = (x: number, y: number, z = 0): V3 => [x * r * f, y * r, z * r];
  const s = new THREE.Shape(); s.moveTo(-0.38 * r * f, -0.55 * r); s.bezierCurveTo(-0.1 * r * f, -1.12 * r, 0.3 * r * f, -0.98 * r, 0.32 * r * f, -0.52 * r); s.bezierCurveTo(0.62 * r * f, -0.1 * r, 0.76 * r * f, 0.86 * r, 0.02 * r * f, 1.02 * r); s.bezierCurveTo(-0.5 * r * f, 1.0 * r, -0.44 * r * f, 0.3 * r, -0.38 * r * f, -0.55 * r);
  part(e, new THREE.ExtrudeGeometry(s, { depth: r * 0.1, bevelEnabled: true, bevelSize: r * 0.05, bevelThickness: r * 0.07, bevelSegments: 3, curveSegments: 14 }), skinM, [0, 0, -r * 0.06]);
  tube(e, EAR_RIM.map(([x, y]) => p(x, y, 0.13)), (t) => r * (0.085 + Math.sin(t * 3.14) * 0.045), skinM, { sides: 8 });
  tube(e, ([[0.18, -0.3], [0.26, 0.1], [0.12, 0.46], [-0.06, 0.62]] as Array<[number, number]>).map(([x, y]) => p(x, y, 0.1)), (t) => r * (0.05 + Math.sin(t * 3.14) * 0.035), skinM, { sides: 6 });
  blob(e, [r * 0.19, r * 0.3, r * 0.05], shade, p(-0.04, 0.02, 0.1)); blob(e, [r * 0.1, r * 0.14, r * 0.1], skinM, p(-0.27, -0.06, 0.1)); blob(e, [r * 0.24, r * 0.26, r * 0.12], skinM, p(-0.03, -0.6, 0.03));
}

export interface HeroParts { head: THREE.Group; hr: number; main: THREE.Object3D | null; off: THREE.Object3D | null; anc: Anc; build: (typeof BUILD)[FigureLook['build']]; fem: boolean; W: number; mats: Record<'skin' | 'prim' | 'primD' | 'sec' | 'leather' | 'leatherD' | 'metal' | 'metalD' | 'chain' | 'scale' | 'gold' | 'fur' | 'torso' | 'sleeve' | 'fore' | 'leg' | 'boot' | 'hood', THREE.Material>; gear: GearMats; hatH: number }
export function buildHero(look: FigureLook, opts: { mountScale?: number } = {}): LowPolyFigure { return hero(look, opts) as LowPolyFigure; }
export function heroParts(look: FigureLook): HeroParts { return hero(look, { parts: true }) as HeroParts; }
function hero(look: FigureLook, opts: { mountScale?: number; parts?: boolean } = {}): LowPolyFigure | HeroParts {
  const root = new THREE.Group();
  const g = new THREE.Group(); root.add(g);
  const a = ANC[look.body] ?? ANC.human;
  const b = BUILD[look.build] ?? BUILD.average;
  const fem = look.sex === 'female' && !a.bone;
  const bone = !!a.bone, zombie = look.body === 'zombie';
  // APEX 2.12 – the player's fine proportions (−1 … +1 each)
  const shp = look.shape ?? {};
  const W = a.w * b.w * (1 + (shp.mass ?? 0) * 0.22), hunch = a.hunch ?? 0;
  // ---- materials
  const S = (c: string, surface: Surface, o: { rough?: number; metal?: number; glow?: number; side?: boolean; paint?: boolean } = {}) => skin(c, { surface, ...(o.paint ? { paint: true } : {}), rough: o.rough ?? 0.8, ...(o.metal ? { metal: o.metal } : {}), ...(o.glow ? { glow: o.glow } : {}), ...(o.side ? { side: true } : {}) });
  const skinC = zombie ? mixHex(look.skin, '#7a8a6a', 0.5) : look.skin;
  const skinM = bone ? S('#d8d0b8', 'bone', { rough: 0.7 }) : S(skinC, look.beast && look.beast !== 'lizard' ? 'fur' : a.snout || look.beast ? 'scales' : 'skin', { rough: a.snout ? 0.75 : 0.62 });
  const skinD = S(tone(skinC, 0.72), 'skin', { rough: 0.7 });
  const prim = S(quiet(look.primary), 'cloth', { rough: 0.92 }), primD = S(tone(quiet(look.primary), 0.66), 'cloth', { rough: 0.92 });
  const sec = S(quiet(look.secondary), 'cloth', { rough: 0.9 });
  const leather = S(quiet(look.leather, 0.08), 'leather', { rough: 0.72 }), leatherD = S(tone(quiet(look.leather, 0.08), 0.62), 'leather', { rough: 0.75 });
  const metal = S(look.metal, 'metal', { metal: 0.7, rough: 0.5 }), metalD = S(tone(look.metal, 0.62), 'metal', { metal: 0.65, rough: 0.58 });
  const chain = S(tone(look.metal, 0.7), 'chain', { metal: 0.55, rough: 0.6 });
  const scaleM = S(tone(look.metal, 0.85), 'scales', { metal: 0.6, rough: 0.5 });
  const gold = S('#c9a24a', 'metal', { metal: 0.9, rough: 0.3 });
  const hairM = S(look.hairColor, 'hair', { rough: 0.7 });
  const fur = S(mixHex(look.hairColor, '#cdbb98', 0.65), 'fur', { rough: 0.95 });
  const dark = skin('#0c0a09', { rough: 0.6 });
  const boneM = S('#d8d0b8', 'bone', { rough: 0.7 });
  const glowC = look.eyeColor === '#141210' ? '#7fd6ff' : look.eyeColor;
  const gear: GearMats = { metal, metalD, leather, leatherD, prim: S(look.primary, 'leather', { rough: 0.7 }), sec: S(look.secondary, 'cloth'), gold, wood: S('#5a3e26', 'wood', { rough: 0.8 }), glow: skin(glowC, { glow: 1.6 }), flame: skin('#ffb347', { glow: 1.8 }), bone: boneM, dark };
  const armed = (o: OutfitPart | undefined): GearMats => (o ? { ...gear, metal: S(o.metal, 'metal', { metal: 0.75, rough: 0.5 - o.fine * 0.13 }), metalD: S(tone(o.metal, 0.6), 'metal', { metal: 0.65, rough: 0.55 }), gold: S(o.fine ? o.trim : tone(o.trim, 0.75), 'metal', { metal: 0.85, rough: 0.35 }), prim: S(o.cloth, 'leather', { rough: 0.7 }), sec: S(o.trim, 'cloth'), cut: o.cut, fine: o.fine, ...(o.fine === 2 ? { glow: skin(o.trim, { glow: 1.6 }) } : {}) } : { ...gear, cut: (look.primary.charCodeAt(2) + look.secondary.charCodeAt(4) * 3 + look.main.length) % 6 });
  // ---- skeleton of the figure (canonical human, scaled by the ancestry at the end)
  const L = a.leg * b.leg * (fem ? 0.97 : 1) * (1 + (shp.legs ?? 0) * 0.2);
  // APEX 2.12 – measured against real proportions (height H ≈ 1.9): hip joint ≈ 0.49 H, knee ≈ 0.27 H, shoulders
  // ≈ 0.82 H, the head ≈ 1/8 H – the earlier legs were too long and the heads too small ("Slenderman")
  const ankleY = 0.08, kneeY = 0.075 + 0.43 * L, hipY = 0.08 + 0.85 * L;
  const T = 0.7 * (fem ? 0.96 : 1);
  const waistY = hipY + T * 0.3, chestY = hipY + T * 0.66, shY = hipY + T * 0.93, neckY = hipY + T;
  const lean = (y: number) => Math.max(0, (y - hipY) / T) ** 1.5 * hunch * 0.35; // forward stoop
  const hr = 0.116 * a.head * (a.snout ? 1.05 : 1) * (1 + (shp.head ?? 0) * 0.18);
  const headY = neckY + 0.045 + hr * 1.02;
  const shX = 0.2 * W * (fem ? 0.86 : 1) * (b.delt ? 1.05 : 1) * (1 + (shp.shoulders ?? 0) * 0.2);
  const armR = 0.048 * a.limb * b.arm * (fem ? 0.85 : 1) * (1 + (shp.mass ?? 0) * 0.14), legR = 0.08 * Math.sqrt(W) * a.limb ** 0.5 * (fem ? 0.95 : 1) * (1 + (shp.mass ?? 0) * 0.08);
  // torso section [half width, half depth] along the spine: hips → waist → chest → shoulders
  const tp = fem
    ? profile2([[0.158 * W, 0.112 * W], [0.118 * W, 0.092 * W], [0.15 * W, 0.11 * W], [0.15 * W, 0.095 * W]])
    : profile2([[0.142 * W, 0.105 * W], [0.13 * W + b.belly, 0.1 * W + b.belly], [0.172 * W * (b.delt ? 1.06 : 1), 0.118 * W], [0.17 * W * (b.delt ? 1.08 : 1), 0.1 * W]]);
  const torsoAt = (y: number) => tp(Math.max(0, Math.min(1, (y - hipY) / T)));
  const armoured = ['chain', 'scale', 'plate'].includes(look.torso);
  const robeLike = ['robe', 'cultrobe', 'dress'].includes(look.torso) || look.legs === 'robe';

  // ---------------------------------------------------------------- legs and feet
  const riding = look.mount !== 'none' && !!look.mount;
  const legM = bone ? boneM : look.legs === 'greaves' ? leatherD : look.legs === 'trousers' ? S(quiet(tone(look.leather, 0.85), 0.1), 'cloth') : look.legs === 'rags' ? S(tone(quiet(look.primary), 0.5), 'cloth') : look.legs === 'shorts' || look.legs === 'kilt' || look.legs === 'skirt' ? skinM : primD;
  const bootM = look.boots === 'armored' ? metal : look.boots === 'bare' ? skinM : look.boots === 'sandals' ? skinM : look.boots === 'wraps' ? S(mixHex(look.secondary, '#cdbf9f', 0.6), 'cloth') : leatherD;
  const footAt = (sx: number): V3 => riding ? [sx * (0.11 * W + 0.26), hipY - L * 0.85, 0.24] : [sx * 0.13 * W, 0, sx > 0 ? -0.05 : 0.06];
  for (const sx of [-1, 1]) {
    const hipP: V3 = [sx * 0.092 * W, hipY, 0];
    const f = footAt(sx);
    const knee: V3 = riding ? [sx * (0.11 * W + 0.2), hipY - 0.06, 0.32] : [sx * 0.105 * W, kneeY, (f[2] + 0.03) * 0.8 + 0.02];
    const ankle: V3 = riding ? [f[0], f[1] + 0.06, f[2]] : [f[0], ankleY, f[2] - 0.01];
    if (bone) limb(g, [hipP, knee, ankle], [legR * 1.15, legR * 0.7, legR * 0.46], legM, 0.05, 12);
    else {
      // APEX 2.12 – the leg's contour: a full thigh tapering to the knee, the calf swelling just below it, a slim
      // ankle; slightly wider than deep at the thigh, deeper than wide at the calf
      const leg = (t: number): [number, number] => {
        if (t < 0.5) { const u = t / 0.5; const r = legR * (1.12 - 0.4 * u ** 1.1); return [r * (1.06 - u * 0.08), r * (0.98 + u * 0.02)]; }
        const u = (t - 0.5) / 0.5; const calf = Math.exp(-(((u - 0.3) / 0.24) ** 2)) * 0.12;
        const r = legR * (0.7 - 0.3 * u ** 1.2 + calf); return [r * 0.95, r * (1 + calf * 0.6)];
      };
      tube(g, [hipP, [(hipP[0] + knee[0]) / 2, (hipP[1] + knee[1]) / 2, (hipP[2] + knee[2]) / 2 + 0.012], knee, [(knee[0] + ankle[0]) / 2, (knee[1] + ankle[1]) / 2, (knee[2] + ankle[2]) / 2 - 0.012], ankle], leg, legM, { sides: 14, steps: 28 });
      if (legM === skinM) blob(g, [legR * 0.36, legR * 0.34, legR * 0.2], legM, [knee[0], knee[1] + 0.008, knee[2] + legR * 0.5]); // kneecap (bare legs)
    }
    // feet: boots, caligae (sandals with straps), wraps, greaves
    const toe: V3 = [ankle[0] * 1.02, 0.03 + (riding ? f[1] : 0), ankle[2] + 0.16];
    tube(g, [[ankle[0], ankle[1] - 0.02, ankle[2] - 0.05], [ankle[0], (ankle[1] + toe[1]) / 2, ankle[2] + 0.06], toe], (t) => [0.052 - t * 0.012, 0.045 - t * 0.022], bootM, { sides: 12 });
    if (look.boots === 'sandals') { for (let i = 0; i < 4; i++) part(g, new THREE.TorusGeometry(legR * 0.52, 0.007, 4, 14), leatherD, [ankle[0], ankle[1] + 0.02 + i * 0.04, ankle[2]], [Math.PI / 2, 0, 0]); tube(g, [[ankle[0], 0.012 + (riding ? f[1] : 0), ankle[2] - 0.06], [toe[0], 0.012 + (riding ? f[1] : 0), toe[2] + 0.02]], () => [0.055, 0.01], leatherD, { sides: 8 }); }
    // APEX 2.12 – the boot shaft hugs the calf and ends below the knee (no ball at the knee)
    if (look.boots === 'tall' || look.boots === 'armored' || look.boots === 'boots') tube(g, [[ankle[0], ankle[1] - 0.03, ankle[2]], [knee[0] * 0.99, (ankle[1] + knee[1]) / 2, (ankle[2] + knee[2]) / 2 - 0.01], [knee[0], knee[1] - (look.boots === 'boots' ? L * 0.26 : 0.07), knee[2] - 0.005]], (t) => { const calf = Math.exp(-(((t - 0.62) / 0.3) ** 2)) * 0.16; return legR * (0.5 + t * 0.12 + calf) + (look.boots === 'armored' ? 0.008 : 0.005); }, bootM, { sides: 14, capEnd: false });
    if (look.boots === 'wraps') for (let i = 0; i < 5; i++) part(g, new THREE.TorusGeometry(legR * 0.55, 0.012, 4, 14), bootM, [ankle[0], ankle[1] + 0.03 + i * 0.05, ankle[2] + i * 0.005], [Math.PI / 2 + 0.15, 0, 0]);
    if (look.legs === 'greaves' || look.boots === 'armored') { tube(g, [[ankle[0], ankle[1] + 0.06, ankle[2] + 0.025], [knee[0], knee[1] - 0.02, knee[2] + 0.035]], (t) => [legR * 0.6, legR * (0.5 + t * 0.15)], metal, { sides: 10 }); blob(g, [legR * 0.62, legR * 0.6, legR * 0.45], metalD, [knee[0], knee[1], knee[2] + legR * 0.4]); }
  }
  // the pelvis and what is worn over the hips
  blob(g, [torsoAt(hipY)[0] * 0.98, 0.1, torsoAt(hipY)[1] * 0.98], robeLike ? prim : legM === skinM ? primD : legM, [0, hipY + 0.02, 0]);
  const hipR = torsoAt(hipY);
  if (!riding) {
    if (look.legs === 'kilt' || look.legs === 'skirt' || look.torso === 'tunic' || look.torso === 'shirt') drape(g, hipY + 0.06, hipY - (look.legs === 'skirt' ? L * 0.55 : L * 0.32), [hipR[0] * 1.06, hipR[1] * 1.08], [hipR[0] * 1.32, hipR[1] * 1.35], look.legs === 'kilt' ? sec : prim, { folds: 11, depth: 0.05 });
    if (robeLike) drape(g, waistY, 0.04, [torsoAt(waistY)[0] * 1.05, torsoAt(waistY)[1] * 1.06], [hipR[0] * 1.75, hipR[1] * 1.6], prim, { folds: 9, depth: 0.08, flare: 1.4 });
    if (look.torso === 'coat') drape(g, waistY, kneeY - 0.05, [torsoAt(waistY)[0] * 1.08, torsoAt(waistY)[1] * 1.1], [hipR[0] * 1.5, hipR[1] * 1.45], prim, { folds: 7, depth: 0.05, gap: 0.35 });
    if (look.legs === 'rags' || look.torso === 'rags') drape(g, hipY + 0.04, hipY - L * 0.4, [hipR[0] * 1.06, hipR[1] * 1.08], [hipR[0] * 1.3, hipR[1] * 1.3], S(tone(quiet(look.primary), 0.5), 'cloth'), { folds: 7, depth: 0.1, hem: 0.18 });
  } else if (robeLike || look.legs === 'kilt' || look.torso === 'tunic') drape(g, hipY + 0.06, hipY - 0.25, [hipR[0] * 1.1, hipR[1] * 1.1], [hipR[0] * 1.7, hipR[1] * 1.55], prim, { folds: 9, depth: 0.06 });
  // pteruges: leather strips over the hips of soldiers
  if (armoured || look.torso === 'leather' || look.torso === 'studded') for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2; if (Math.abs(Math.sin(ang)) > 0.97) continue;
    const r = torsoAt(hipY), x = Math.sin(ang) * r[0] * 1.12, z = Math.cos(ang) * r[1] * 1.14;
    const strip = part(g, new THREE.BoxGeometry(0.045, 0.2, 0.012), leatherD, [x, hipY - 0.06, z]);
    strip.rotation.set(Math.cos(ang) * 0.12, ang, -Math.sin(ang) * 0.12);
    blob(g, [0.008, 0.008, 0.006], gold, [x * 1.02, hipY - 0.15, z * 1.02]);
  }

  // ---------------------------------------------------------------- torso
  const torsoM = bone ? boneM : look.torso === 'vest' ? sec : look.torso === 'bare' ? skinM : look.torso === 'leather' || look.torso === 'studded' ? leather : look.torso === 'furs' ? leather : look.torso === 'shirt' || look.torso === 'apron' ? sec : armoured ? prim : prim;
  const spine: V3[] = [[0, hipY - 0.02, 0], [0, waistY, lean(waistY)], [0, chestY, lean(chestY) + 0.01], [0, neckY + 0.01, lean(neckY)]];
  if (bone) {
    tube(g, spine, () => 0.022, boneM, { sides: 8 });
    for (let i = 0; i < 6; i++) { const y = chestY + 0.1 - i * 0.055, r = torsoAt(y); tube(g, [[-r[0] * 0.9, y - 0.03, -0.02], [-r[0], y, r[1] * 0.4], [0, y + 0.02, r[1] * 0.95], [r[0], y, r[1] * 0.4], [r[0] * 0.9, y - 0.03, -0.02]], () => 0.011, boneM, { sides: 6 }); }
    blob(g, [hipR[0] * 0.9, 0.07, hipR[1] * 0.8], boneM, [0, hipY + 0.02, 0]);
  } else {
    tube(g, spine, (t) => { const y = hipY + t * T; return torsoAt(y); }, torsoM, { sides: 20, steps: 28 });
    if (fem && look.torso === 'bare') drape(g, chestY + 0.07, chestY - 0.08, [torsoAt(chestY)[0] * 1.04, torsoAt(chestY)[1] * 1.12], [torsoAt(chestY)[0] * 1.03, torsoAt(chestY)[1] * 1.1], sec, { folds: 3, depth: 0.01 });
    if (fem) blob(g, [0.118 * W, 0.058, 0.04], torsoM === skinM ? sec : torsoM, [0, chestY - 0.02, torsoAt(chestY)[1] * 0.74 + lean(chestY)], [0, -0.25, 1]);
    // pectorals / the back of the shoulders
    if (!fem && (look.torso === 'bare' || look.torso === 'vest' || b.delt)) for (const sx of [-1, 1]) blob(g, [0.075 * W, 0.05, 0.035], torsoM, [sx * 0.07 * W, chestY + 0.02, torsoAt(chestY)[1] * 0.85 + lean(chestY)]);
  }
  const front = (y: number) => torsoAt(y)[1] + lean(y) + 0.008;
  // armour and garments on the torso
  switch (look.torso) {
    case 'plate': {
      // lorica segmentata: overlapping bands round the body, shoulder lames, brass fittings
      for (let i = 0; i < 6; i++) { const y = waistY - 0.02 + i * ((chestY + 0.05 - waistY) / 5); const r = torsoAt(y); band(g, y, [r[0] * 1.08, r[1] * 1.12], [r[0] * 1.1, r[1] * 1.15], 0.055, metal, lean(y)); }
      for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) { const ang = 0.25 + k * 0.32; tube(g, [[sx * 0.04, shY + 0.04 - k * 0.012, -torsoAt(shY)[1] * 0.9], [sx * (shX * 0.8 + Math.sin(ang) * 0.05), shY + 0.06 - k * 0.02, 0], [sx * 0.05, shY + 0.03 - k * 0.012, torsoAt(shY)[1] * 0.95]], () => [0.03, 0.008], metal, { sides: 6, steps: 10 }); }
      for (let i = 0; i < 3; i++) blob(g, [0.012, 0.012, 0.006], gold, [0.03, chestY - 0.02 - i * 0.07, front(chestY) + 0.01]);
      tube(g, [[-0.07, neckY - 0.01, torsoAt(neckY)[1] * 0.8], [0, neckY - 0.03, torsoAt(neckY)[1] * 1.05], [0.07, neckY - 0.01, torsoAt(neckY)[1] * 0.8]], () => [0.012, 0.03], metalD, { sides: 6 });
      break;
    }
    case 'chain': { // lorica hamata with a doubled shoulder cape
      const r0 = torsoAt(chestY);
      drape(g, neckY - 0.01, hipY - 0.12, [r0[0] * 1.02, r0[1] * 1.08], [hipR[0] * 1.15, hipR[1] * 1.2], chain, { folds: 6, depth: 0.03 });
      drape(g, neckY + 0.01, chestY - 0.03, [torsoAt(neckY)[0] * 1.05, torsoAt(neckY)[1] * 1.15], [shX * 1.15, r0[1] * 1.25], chain, { folds: 5, depth: 0.02 });
      break;
    }
    case 'scale': { // lorica squamata
      const r0 = torsoAt(chestY);
      drape(g, neckY - 0.01, hipY - 0.1, [r0[0] * 1.03, r0[1] * 1.08], [hipR[0] * 1.14, hipR[1] * 1.18], scaleM, { folds: 4, depth: 0.02 });
      break;
    }
    case 'leather': case 'studded': {
      // a moulded cuirass: a breast plate and a back plate
      // APEX 2.12 – a fitted cuirass following the body (no longer two half-balls that read as a belly)
      drape(g, chestY + 0.09, waistY - 0.03, [torsoAt(chestY + 0.09)[0] * 1.05, torsoAt(chestY + 0.09)[1] * 1.1], [torsoAt(waistY)[0] * 1.06, torsoAt(waistY)[1] * 1.1], leather, { folds: 2, depth: 0.006 });
      for (let i = 0; i < 2; i++) { const y = waistY + 0.02 + i * 0.05; const r = torsoAt(y); band(g, y, [r[0] * 1.08, r[1] * 1.12], [r[0] * 1.08, r[1] * 1.12], 0.012, leatherD, lean(y)); }
      if (look.torso === 'studded') for (let i = 0; i < 12; i++) blob(g, [0.01, 0.01, 0.006], metal, [((i % 4) - 1.5) * 0.06, chestY + 0.06 - Math.floor(i / 4) * 0.07, front(chestY) + 0.012]);
      break;
    }
    case 'robe': case 'cultrobe': {
      const r0 = torsoAt(chestY);
      drape(g, neckY, waistY, [torsoAt(neckY)[0] * 1.08, torsoAt(neckY)[1] * 1.12], [r0[0] * 1.08, r0[1] * 1.15], prim, { folds: 7, depth: 0.04 });
      tube(g, [[0, neckY, front(neckY) + 0.01], [0, waistY - 0.02, front(waistY) + 0.012]], () => [0.035, 0.006], sec, { sides: 6 });
      if (look.torso === 'cultrobe') { blob(g, [0.035, 0.035, 0.01], skin(glowC, { glow: 1.2 }), [0, chestY, front(chestY) + 0.02]); drape(g, neckY + 0.03, chestY + 0.02, [torsoAt(neckY)[0] * 1.15, torsoAt(neckY)[1] * 1.3], [shX * 1.2, r0[1] * 1.35], primD, { folds: 6, depth: 0.05 }); }
      break;
    }
    case 'coat': drape(g, neckY, waistY, [torsoAt(neckY)[0] * 1.08, torsoAt(neckY)[1] * 1.12], [torsoAt(waistY)[0] * 1.1, torsoAt(waistY)[1] * 1.15], prim, { folds: 5, depth: 0.03, gap: 0.28 }); for (let i = 0; i < 4; i++) blob(g, [0.01, 0.01, 0.006], gold, [0.04, chestY + 0.06 - i * 0.07, front(chestY) + 0.01]); break;
    case 'vest': drape(g, neckY - 0.02, hipY + 0.02, [torsoAt(chestY)[0] * 1.05, torsoAt(chestY)[1] * 1.08], [hipR[0] * 1.06, hipR[1] * 1.08], prim, { gap: 0.45, folds: 3, depth: 0.02 }); break;
    case 'dress': drape(g, neckY - 0.02, waistY, [torsoAt(neckY)[0] * 1.04, torsoAt(neckY)[1] * 1.08], [torsoAt(waistY)[0] * 1.04, torsoAt(waistY)[1] * 1.06], prim, { folds: 4, depth: 0.02 }); break;
    case 'furs': drape(g, neckY + 0.02, chestY - 0.02, [torsoAt(neckY)[0] * 1.15, torsoAt(neckY)[1] * 1.3], [shX * 1.18, torsoAt(chestY)[1] * 1.3], fur, { folds: 13, depth: 0.06, hem: 0.16 }); break;
    case 'apron': drape(g, chestY + 0.05, kneeY, [torsoAt(chestY)[0] * 1.03, torsoAt(chestY)[1] * 1.08], [hipR[0] * 1.15, hipR[1] * 1.25], leather, { arc: 1.9, centre: 0, folds: 3, depth: 0.02 }); break;
    default: break;
  }
  // belts: cingulum, sash, pouches, rope
  const beltY = waistY - 0.035, br = torsoAt(beltY);
  if (look.belt !== 'none' || armoured) {
    const bm = look.belt === 'sash' ? sec : look.belt === 'rope' ? S('#b8a37a', 'cloth') : leatherD;
    band(g, beltY, [br[0] * (armoured ? 1.16 : 1.06), br[1] * (armoured ? 1.2 : 1.08)], [br[0] * (armoured ? 1.16 : 1.06), br[1] * (armoured ? 1.2 : 1.08)], look.belt === 'rope' ? 0.025 : 0.045, bm, lean(beltY));
    if (look.belt === 'belt' || armoured) { blob(g, [0.028, 0.022, 0.01], gold, [0, beltY, br[1] * (armoured ? 1.2 : 1.08) + lean(beltY) + 0.005]); if (armoured) for (let i = 0; i < 5; i++) part(g, new THREE.BoxGeometry(0.022, 0.18, 0.008), leatherD, [(i - 2) * 0.03, beltY - 0.11, br[1] * 1.22 + lean(beltY)]); }
    if (look.belt === 'pouches') for (const sx of [-1, 1]) blob(g, [0.045, 0.05, 0.03], leather, [sx * br[0] * 0.8, beltY - 0.04, br[1] * 0.75]);
    if (look.belt === 'sash') tube(g, [[br[0] * 0.5, beltY, br[1]], [br[0] * 0.6, beltY - 0.15, br[1] * 1.1], [br[0] * 0.55, beltY - 0.3, br[1] * 1.05]], () => [0.035, 0.006], sec, { sides: 6 });
  }

  // ---------------------------------------------------------------- shoulders and arms
  for (const sx of [-1, 1]) {
    const p: V3 = [sx * (shX + 0.01), shY + 0.02, lean(shY)];
    if (look.shoulders === 'plate' || look.shoulders === 'spiked') for (let k = 0; k < 3; k++) blob(g, [0.09 - k * 0.006, 0.05, 0.085 - k * 0.006], k ? metalD : metal, [p[0] + sx * k * 0.012, p[1] - k * 0.03, p[2]], [sx * 0.6, 1, 0]);
    if (look.shoulders === 'spiked') claw(g, [p[0] + sx * 0.03, p[1] + 0.04, p[2]], [sx * 0.6, 1, 0], 0.12, 0.022, metalD, 0);
    if (look.shoulders === 'pads') blob(g, [0.08, 0.04, 0.075], leather, p, [sx * 0.5, 1, 0]);
    if (look.shoulders === 'fur') blob(g, [0.1, 0.065, 0.1], fur, p);
  }
  const sleeve = bone ? boneM : ['bare', 'vest'].includes(look.torso) ? skinM : look.torso === 'plate' ? prim : look.torso === 'chain' ? chain : look.torso === 'scale' ? scaleM : torsoM === skinM ? skinM : torsoM;
  const foreM = ['robe', 'cultrobe', 'coat', 'dress'].includes(look.torso) ? sleeve : bone ? boneM : look.torso === 'plate' || look.torso === 'leather' || look.torso === 'studded' || look.torso === 'chain' ? skinM : sleeve;
  const hands: THREE.Group[] = [];
  const holds = (sx: number) => (sx > 0 ? look.main !== 'none' : look.off !== 'none');
  const shieldOff = ['towershield', 'roundshield', 'kiteshield', 'buckler'].includes(look.off);
  const twoHanded = ['greatsword', 'greataxe', 'warhammer', 'maul', 'halberd', 'glaive', 'katana', 'staff', 'quarterstaff', 'spear', 'bow', 'crossbow', 'scythe', 'trident'].includes(look.main);
  for (const sx of [1, -1]) {
    const sh: V3 = [sx * shX, shY - 0.02, lean(shY)];
    let elbow: V3, wrist: V3;
    if (zombie) { elbow = [sx * (shX - 0.01), shY - 0.08, 0.24]; wrist = [sx * (shX - 0.03), shY - 0.12, 0.48]; }
    else if (sx > 0 && holds(1)) { elbow = [sx * (shX + 0.07), shY - 0.27, -0.03 + lean(shY)]; wrist = [sx * (shX + 0.05), shY - 0.45, 0.16 + lean(shY)]; }
    else if (sx < 0 && shieldOff) { elbow = [sx * (shX + 0.06), shY - 0.25, 0.05 + lean(shY)]; wrist = [sx * (shX - 0.01), shY - 0.36, 0.22 + lean(shY)]; }
    else if (sx < 0 && twoHanded) { elbow = [sx * (shX + 0.03), shY - 0.26, 0.08 + lean(shY)]; wrist = [sx * (shX - 0.08), shY - 0.42, 0.24 + lean(shY)]; }
    else if (sx < 0 && holds(-1)) { elbow = [sx * (shX + 0.06), shY - 0.27, 0.0 + lean(shY)]; wrist = [sx * (shX + 0.03), shY - 0.44, 0.18 + lean(shY)]; }
    else { elbow = [sx * (shX + 0.05), shY - 0.28, -0.04 + lean(shY)]; wrist = [sx * (shX + 0.06), shY - 0.53, 0.03 + lean(shY)]; }
    if (look.body === 'goblin' || look.body === 'ogre') { wrist = [wrist[0], wrist[1] - 0.06, wrist[2]]; }
    // upper arm in the sleeve, forearm bare (soldiers) or sleeved (robes)
    if (bone) { limb(g, [sh, elbow], [armR * 1.2, armR * 0.86], sleeve, 0.03, 12); limb(g, [elbow, wrist], [armR * 0.88, armR * 0.62], foreM, 0.03, 12); }
    else {
      // APEX 2.12 – the arm's contour: the upper arm full below the shoulder (biceps) and narrowing to the elbow, the
      // forearm full just below the elbow and flat at the wrist; the deltoid caps the shoulder instead of a ball
      const mid = (a2: V3, b2: V3, k: number): V3 => [a2[0] + (b2[0] - a2[0]) * k, a2[1] + (b2[1] - a2[1]) * k, a2[2] + (b2[2] - a2[2]) * k];
      const bulk = b.arm > 1.15 ? 1.12 : 1;
      tube(g, [sh, mid(sh, elbow, 0.5), elbow], (t) => { const bi = Math.exp(-(((t - 0.42) / 0.25) ** 2)) * 0.16 * bulk; const r = armR * (1.12 - 0.3 * t + bi); return [r, r * (1 + bi * 0.5)]; }, sleeve, { sides: 12, steps: 14 });
      tube(g, [elbow, mid(elbow, wrist, 0.5), wrist], (t) => { const fl = Math.exp(-(((t - 0.2) / 0.22) ** 2)) * 0.14 * bulk; const r = armR * (0.86 - 0.26 * t + fl); return [r * (1 + t * 0.1), r * (1 - t * 0.22)]; }, foreM, { sides: 12, steps: 14 });
      blob(g, [armR * 1.25, armR * 1.05, armR * 1.2], sleeve, mid(sh, elbow, 0.08), [sx * 0.25, 1, 0]);
    }
    if (['plate', 'leather', 'studded'].includes(look.torso) && !bone) tube(g, [[wrist[0], wrist[1] + 0.02, wrist[2] - 0.01], [(wrist[0] + elbow[0]) / 2, (wrist[1] + elbow[1]) / 2, (wrist[2] + elbow[2]) / 2]], () => armR * 0.82, leatherD, { sides: 10 }); // bracers
    if (look.extra === 'tattoos' && foreM === skinM) part(g, new THREE.TorusGeometry(armR * 0.9, 0.006, 4, 12), S(tone(look.skin, 0.45), 'skin'), [(sh[0] + elbow[0]) / 2, (sh[1] + elbow[1]) / 2, (sh[2] + elbow[2]) / 2], [Math.PI / 2, 0, 0]);
    // the hand: a group at the fist, so gear held there keeps its old frame
    const hg = new THREE.Group(); hg.position.set(wrist[0], wrist[1] - 0.055, wrist[2] + 0.02); g.add(hg);
    const handM = look.torso === 'plate' && look.boots === 'armored' ? metal : bone ? boneM : skinM;
    hand(hg, [0, 0.055, -0.02], [0, -0.85, 0.5], [-sx, 0, 0.1], 0.16 * Math.sqrt(a.limb), handM, { curl: holds(sx) || (sx < 0 && twoHanded) ? 0.92 : zombie ? 0.2 : 0.45, thick: bone ? 0.45 : look.body === 'ogre' || look.body === 'orc' ? 1.3 : 1 });
    hands.push(hg);
  }

  // ---------------------------------------------------------------- neck and head
  if (!bone) tube(g, [[0, neckY - 0.05, lean(neckY) - 0.01], [0, neckY + 0.06, lean(neckY) + 0.012]], (t) => [0.052 * W ** 0.5 * (b.delt ? 1.2 : 1) * (fem ? 0.85 : 1) - t * 0.006, 0.05 * (fem ? 0.85 : 1)], skinM, { sides: 12 });
  else tube(g, [[0, neckY - 0.04, lean(neckY)], [0, neckY + 0.06, lean(neckY)]], () => 0.018, boneM, { sides: 6 });
  const head = new THREE.Group(); head.position.set(0, headY, lean(neckY) * 1.3 + hunch * 0.06); g.add(head);
  const shape = (bone ? 'round' : look.head) as HeadShape;
  const hs: V3 = shape === 'square' ? [1.06, 1, 1.02] : shape === 'oval' ? [0.92, 1.08, 0.98] : shape === 'long' ? [0.88, 1.12, 0.96] : shape === 'wide' ? [1.12, 0.94, 1] : shape === 'pointed' ? [0.94, 1.04, 1] : [1, 1, 1];
  const jawW = look.face === 'strongjaw' ? 0.82 : look.face === 'softjaw' || fem ? 0.66 : look.face === 'gaunt' ? 0.6 : 0.72;
  const fz = hr * 0.9 * hs[2];
  // APEX 3.3 – everybody has a face of their own: small differences in every measure, always the same for one person
  const G = genes(faceOf(look) * 7919);
  // APEX 2.11 – a sculpted head (head3d.ts) for every face; skulls and snouts keep their own build
  const kind = look.body, brute = kind === 'orc' || kind === 'ogre';
  const NOSE = ({ roman: { hook: 0.045, out: 1.15 }, upturned: { up: 1, out: 0.85 }, bulbous: { bulb: 1, wide: 1.2 }, flat: { out: 0.55, wide: 1.4 } } as Record<string, { hook?: number; out?: number; up?: number; bulb?: number; wide?: number }>)[look.nose] ?? {};
  const F: FaceShape | null = a.snout || bone ? null : {
    w: 0.712 * (1 + G.wide * 0.075) * hs[0] * (brute ? 1.08 : kind === 'dwarf' ? 1.05 : 1), h: 1.035 * hs[1] * (brute ? 0.9 : 1) * (1 + G.tall * 0.07), d: 0.97 * hs[2],
    jaw: (look.face === 'strongjaw' || look.face === 'heroic' ? 0.88 : look.face === 'delicate' ? 0.6 : look.face === 'softjaw' ? 0.7 : look.face === 'gaunt' ? 0.66 : fem ? 0.68 : 0.78) * (brute ? 1.3 : kind === 'elf' ? 0.92 : kind === 'dwarf' ? 1.06 : 1) * (1 + G.jaw * 0.14),
    brow: G.brow * 0.018 + (fem ? 0.025 : 0.055) + (brute ? 0.06 : kind === 'dwarf' || kind === 'goblin' ? 0.03 : 0) + (look.brows === 'bushy' ? 0.01 : 0),
    cheek: (kind === 'elf' || look.face === 'gaunt' ? 0.05 : 0.03) + G.cheek * 0.03,
    nose: look.nose === 'none' ? 0.02 : (fem ? 0.12 : 0.16) * (look.nose === 'broad' ? 1.1 : look.nose === 'long' ? 1.3 : ['small', 'button', 'snub'].includes(look.nose) ? 0.7 : 1) * (kind === 'goblin' ? 1.6 : kind === 'dwarf' ? 1.25 : brute ? 0.7 : 1) * (1 + G.nose * 0.38) * (NOSE.out ?? 1),
    noseW: (1 + G.noseW * 0.34) * (NOSE.wide ?? 1) * (look.nose === 'broad' ? 1.45 : 1) * (brute ? 1.6 : kind === 'dwarf' ? 1.25 : kind === 'elf' ? 0.85 : 1) * (fem ? 0.88 : 1),
    noseLen: (1 + G.noseLen * 0.28) * (look.nose === 'long' ? 1.2 : 1) * (kind === 'goblin' ? 1.3 : 1),
    hook: look.nose === 'hooked' || look.nose === 'aquiline' ? 0.06 : Math.max(-0.02, G.hook * 0.045) + (NOSE.hook ?? 0),
    crook: look.nose === 'crooked' ? 0.05 : G.crook > 0.75 ? 0.025 : 0,
    lips: fem || look.mouth === 'lips' || look.mouth === 'pout' ? 0.035 + G.lips * 0.012 : 0.018 + G.lips * 0.012,
    chin: (look.face === 'strongjaw' ? 0.075 : fem ? 0.03 : 0.05) + G.chin * 0.034, cleft: look.face === 'heroic' ? 1 : G.cleft > 0.78 && !fem ? 1 : 0, deep: (look.eyes === 'deepset' ? 1 : 0) + Math.max(-0.5, G.brow * 0.5), upturn: NOSE.up ?? 0, bulb: NOSE.bulb ?? 0,
    gaunt: look.face === 'gaunt' || zombie ? 0.06 : look.face === 'weathered' ? 0.035 : Math.max(0, -G.full) * 0.04,
    chubby: look.face === 'chubby' || look.face === 'round' ? 0.06 : Math.max(0, G.full) * 0.045,
  };
  const old = look.face === 'weathered' || look.face === 'wrinkles' ? 1 : G.age > 0.62 ? (G.age - 0.62) * 2 : 0, shaven = !fem && !['elf', 'goblin', 'halfling'].includes(kind) && !zombie && (look.beard === 'none' || look.beard === 'stubble');
  const paintM = S(skinC, look.beast && look.beast !== 'lizard' ? 'fur' : look.beast ? 'scales' : 'skin', { rough: 0.62, paint: true });
  if (F) part(head, headGeometry(F, hr, { rosy: look.extra === 'blush' ? 1.5 : zombie ? 0 : G.rosy, shade: zombie ? 1.6 : 0.4 + G.bags * 0.6 + old * 0.4, stubble: look.beard === 'stubble' || look.face === 'stubbled' ? 1.7 : shaven ? 0.35 + G.stubble * 0.75 : 0, hair: new THREE.Color(look.hairColor), skin: new THREE.Color(skinC), nose: zombie ? 0 : G.rosy, age: old }), paintM);
  else {
    blob(head, [hr * 0.9 * hs[0], hr * 1.02 * hs[1], hr * 1.0 * hs[2]], skinM, [0, hr * 0.06, -hr * 0.04], undefined, 1.4);
    if (!a.snout) {
      blob(head, [hr * jawW * hs[0], hr * 0.52, hr * 0.7], skinM, [0, -hr * 0.5, hr * 0.12]);
      blob(head, [hr * 0.78 * hs[0], hr * 0.16, hr * 0.3], boneM, [0, hr * 0.2, fz - hr * 0.2]);
    } else {
      // dragonborn and lizardfolk: a long snout, a jaw and brow plates
      tube(head, [[0, -hr * 0.1, hr * 0.3], [0, -hr * 0.22, hr * 1.0], [0, -hr * 0.3, hr * 1.5]], (t) => [hr * 0.55 * (1 - t * 0.35), hr * 0.42 * (1 - t * 0.3)], skinM, { sides: 14 });
      tube(head, [[0, -hr * 0.55, hr * 0.35], [0, -hr * 0.6, hr * 1.35]], (t) => [hr * 0.45 * (1 - t * 0.35), hr * 0.13], skinD, { sides: 12 });
      blob(head, [hr * 0.75, hr * 0.18, hr * 0.5], skinM, [0, hr * 0.3, hr * 0.35]);
      for (const sx of [-1, 1]) blob(head, [hr * 0.05, hr * 0.04, hr * 0.04], dark, [sx * hr * 0.14, -hr * 0.22, hr * 1.55]);
      if (look.body === 'lizardfolk') for (let i = 0; i < 4; i++) claw(head, [0, hr * (0.9 - i * 0.05), -hr * i * 0.35], [0, 1, -0.6], hr * (0.5 - i * 0.06), hr * 0.12, sec, -0.3);
      for (const sx of [-1, 1]) horn(head, [sx * hr * 0.5, hr * 0.55, -hr * 0.3], [sx * 0.3, 0.4, -1], hr * 1.3, hr * 0.14, S('#d8ccb0', 'bone'), { curl: 0.5, axis: [sx, 0, 0] });
    }
  }
  const on = (x: number, y: number, out = 0): V3 => { const p = F ? onFace(F, hr, x, y, out) : new THREE.Vector3(x * hr * 0.9, y * hr, fz + out * hr); return [p.x, p.y, p.z]; };
  // APEX 3.3 – eyes drawn like a sculptor would: an almond of white with a large iris, a heavy lid with a lash line
  // above and a soft rim below. Set, size, tilt and opening come from the look and from this person's own face.
  const ey = hr * 0.06, ex = hr * 0.33, ez = fz - hr * 0.06;
  const E = eyeOf(look.eyes, G, fem), re = hr * 0.098 * E.size * (kind === 'goblin' ? 1.35 : kind === 'gnome' || kind === 'halfling' ? 1.12 : brute ? 0.88 : 1), setX = 0.31 + G.eyeSet * 0.035;
  const lash = skin(mixHex('#1a100c', look.hairColor, 0.15), { rough: 0.8 }), lidM = S(tone(skinC, 0.9), 'skin'), whiteM = skin(zombie ? '#c9c79a' : '#e9e1d4', { rough: 0.3 });
  for (const sx of [-1, 1]) {
    const surf = F ? onFace(F, hr, sx * setX, 0.035 + G.eyeUp * 0.02) : null, p: V3 = a.snout ? [sx * hr * 0.46, hr * 0.12, hr * 0.62] : surf ? [surf.x, surf.y, surf.z] : [sx * ex, ey, ez];
    if (bone || look.eyes === 'hollow') {
      blob(head, [hr * 0.13, hr * 0.1, hr * 0.06], dark, [p[0], p[1] + hr * 0.01, p[2] - hr * 0.02]);
      if (look.eyes === 'glowing' || bone) blob(head, [hr * 0.05, hr * 0.05, hr * 0.03], skin(glowC, { glow: 2.2 }), [p[0], p[1], p[2] + (F ? re * 0.3 : 0)]);
      continue;
    }
    if (look.eyes === 'patch' && sx < 0) { blob(head, [hr * 0.17, hr * 0.15, hr * 0.05], leatherD, [p[0], p[1], p[2] + re * 0.2]); tube(head, [[-hr * 0.95, hr * 0.25, 0], [0, hr * 0.34, hr * 0.98], [hr * 0.95, hr * 0.25, 0]], () => hr * 0.025, leatherD, { sides: 5 }); continue; }
    // the eye lies on the curve of the face: a small frame turned outwards with it
    const eye = new THREE.Group(); eye.position.set(p[0], p[1], p[2]); eye.rotation.set(0, sx * (a.snout ? 0.95 : 0.42), sx * E.tilt); head.add(eye);
    const W0 = re * 1.42, H0 = re * E.open, zAt = (x: number) => re * (0.3 - 0.42 * (x / W0) ** 2), up = (x: number) => H0 * (1 - (Math.abs(x + sx * W0 * 0.12) / W0) ** 2.1) ;
    if (look.eyes === 'glowing') { blob(eye, [W0 * 0.95, Math.max(H0, re * 0.5), re * 0.35], skin(glowC, { glow: 2.4 }), [0, 0, re * 0.05]); }
    else if (E.open > 0.12) {
      blob(eye, [W0, H0 * 1.02, re * 0.42], whiteM, [0, 0, -re * 0.08]);
      const ir = re * 0.66, look3 = sx * -re * 0.08; blob(eye, [ir, Math.min(ir, H0 * 1.05), re * 0.2], skin(look.eyeColor === '#141210' ? G.iris : look.eyeColor, { rough: 0.22 }), [look3, H0 * 0.04, re * 0.24]);
      blob(eye, [ir * 0.5, Math.min(ir * 0.52, H0 * 0.7), re * 0.12], skin('#0c0908', { rough: 0.1 }), [look3, H0 * 0.04, re * 0.36]); blob(eye, [ir * 0.17, ir * 0.17, re * 0.05], skin('#ffffff', { glow: 0.5 }), [look3 + ir * 0.26, H0 * 0.04 + ir * 0.28, re * 0.45]);
    }
    const xs = [-1.08, -0.66, -0.15, 0.4, 0.8, 1.08].map((x) => x * W0 * sx);
    if (E.open > 0.12) {
      tube(eye, xs.map((x) => [x, Math.max(-re * 0.02, up(x)) + re * 0.05, zAt(x) + re * 0.02] as V3), (t) => re * (fem ? 0.15 : 0.095) * (0.55 + Math.sin(t * 3.14) * 0.6), lash, { sides: 6 });
      tube(eye, xs.map((x) => [x * 1.04, Math.max(0, up(x)) + re * (0.34 + E.lid * 0.2), zAt(x) - re * 0.1] as V3), (t) => [re * (0.26 + E.lid * 0.14) * (0.6 + Math.sin(t * 3.14) * 0.55), re * 0.24], lidM, { sides: 8 });
      tube(eye, xs.map((x) => [x, -Math.max(0, up(x)) * 0.98 - re * 0.05, zAt(x) - re * 0.05] as V3), (t) => re * 0.1 * (0.5 + Math.sin(t * 3.14) * 0.7), lidM, { sides: 6 });
      if (G.bags > 0.6 || zombie) tube(eye, xs.slice(1, 5).map((x) => [x, -Math.max(0, up(x)) - re * 0.42, zAt(x) - re * 0.16] as V3), () => re * 0.09, S(tone(skinC, 0.72), 'skin'), { sides: 5 });
    } else { blob(eye, [W0 * 1.02, re * 0.72, re * 0.34], lidM, [0, re * 0.1, -re * 0.1]); tube(eye, xs.map((x) => [x, -re * 0.12 - up(x) * 0 - re * 0.28 * (1 - (x / W0) ** 2), zAt(x) + re * 0.06] as V3), () => re * 0.09, lash, { sides: 5 }); }
    if (look.eyes === 'scarred' && sx > 0) tube(head, [[p[0] + hr * 0.05, p[1] + hr * 0.25, p[2] + re * 0.4], [p[0] - hr * 0.05, p[1] - hr * 0.25, p[2] + re * 0.45]], () => hr * 0.02, skin('#8e4a52'), { sides: 5 });
  }
  // brows: hair on the brow ridge
  if (!bone && !a.snout && look.brows !== 'none') for (const sx of [-1, 1]) {
    const tilt = look.brows === 'angry' || look.brows === 'sharp' || look.face === 'scowl' ? -0.06 : look.brows === 'straight' ? 0.005 : look.brows === 'worried' ? 0.06 : look.brows === 'raised' || look.brows === 'arched' ? 0.03 : look.eyes === 'angry' || look.eyes === 'narrow' ? -0.035 : -0.01;
    const lift = (look.brows === 'raised' ? 0.04 : 0) + G.browUp * 0.025;
    const thick = (look.brows === 'bushy' ? 0.03 : look.brows === 'thick' || look.brows === 'unibrow' ? 0.024 : 0.017) * (1 + G.browT * 0.35);
    tube(head, [on(sx * (0.14 + G.eyeSet * 0.02), 0.19 + lift + tilt * 0.6, 0.006), on(sx * 0.3, 0.215 + lift + G.browArch * 0.02 + (look.brows === 'rounded' ? 0.035 : look.brows === 'straight' ? -0.02 : 0), 0.009), on(sx * 0.46, 0.18 + lift - tilt * 0.4, 0.004)], (t) => [hr * thick * 1.25 * (1 - Math.abs(t - 0.35) * 0.35), hr * thick * 0.42], hairM, { sides: 8 });
    if (look.brows === 'unibrow' && sx > 0) tube(head, [on(-0.15, 0.19, 0.012), on(0, 0.18, 0.015), on(0.15, 0.19, 0.012)], () => hr * thick * 0.8, hairM, { sides: 6 });
  }
  // nose (only the old build needs a separate one)
  if (!F && !bone && !a.snout && look.nose !== 'none') tube(head, [[0, ey + hr * 0.02, fz - hr * 0.08], [0, -hr * 0.12, fz + hr * 0.1], [0, -hr * 0.27, fz + hr * 0.14]], (t) => [hr * (0.06 + t * 0.07), hr * (0.07 + t * 0.03)], skinM, { sides: 8 });
  // APEX 4.3 – the mouth: real lips on the curve of the face (mouth3d.ts), teeth behind them; fangs and tusks
  if (!bone && !a.snout) {
    const L = lipsOf(look, G, fem, brute), M = mouthParts(L, on), stick = ['#7a1a2a', '#a3283a', '#5a1a3a', '#b04a3a'][Math.floor(G.tint * 4)], warm = ['orc', 'goblin', 'ogre'].includes(kind) || zombie ? '#4a2a2a' : '#9c3a38';
    const lipM = look.face === 'lipstick' ? skin(stick, { rough: 0.35 }) : S(tone(mixHex(skinC, warm, (fem ? 0.5 : 0.36) + G.tint * 0.14), fem ? 0.98 : 0.9), 'skin', { rough: 0.5 }), lineM = skin(tone(mixHex(skinC, '#2a0f0c', 0.72), 0.8), { rough: 0.7 });
    part(head, M.lips, lipM); if (M.dark) part(head, M.dark, skin('#2a0c0c', { rough: 0.9 })); else tube(head, M.line, (t) => hr * 0.0115 * (0.45 + Math.sin(t * 3.14) * 0.75), lineM, { sides: 5 });
    if (M.tongue) part(head, M.tongue, skin('#a8484a', { rough: 0.5 })); if (M.teeth) part(head, M.teeth, skin(brute || zombie ? '#cdbf94' : '#efe8d8', { rough: 0.35 }));
    // the corners of the mouth: a small shade each, so that it reads from afar
    for (const sx of [-1, 1]) blob(head, [hr * 0.016, hr * 0.014, hr * 0.012], lineM, on(sx * L.w * 1.03, -0.44 + L.curve * 0.68 + (L.lean ? L.lean * 0.04 * sx : 0), 0.004));
    if (look.mouth === 'tusks' || brute) for (const sx of [-1, 1]) claw(head, on(sx * 0.17, -0.5, -0.005), [sx * 0.15, 1, 0.3], hr * 0.2, hr * 0.045, boneM, -0.15);
    if (look.mouth === 'fangs' || look.mouth === 'snarl') for (const sx of [-1, 1]) claw(head, on(sx * 0.13, -0.435, 0.03), [0, -1, 0.3], hr * 0.075, hr * 0.018, boneM, 0);
    // what a life leaves behind: folds beside the nose, lines at the eyes and on the brow
    if (old > 0.15 && F) { const fold = S(tone(skinC, 0.72), 'skin'), k = Math.min(1, old); for (const sx of [-1, 1]) { tube(head, [on(sx * 0.14, -0.25, 0.002), on(sx * 0.215, -0.34, 0.004), on(sx * 0.245, -0.45, 0)], (t) => hr * 0.012 * k * Math.sin(0.3 + t * 2.5), fold, { sides: 5 }); for (const d of [-0.035, 0.03]) tube(head, [on(sx * 0.5, 0.035 + d * 0.5, 0.001), on(sx * 0.57, 0.03 + d * 1.6, 0)], () => hr * 0.007 * k, fold, { sides: 4 }); } for (const y of look.face === 'weathered' || k > 0.6 ? [0.42, 0.52] : [0.46]) tube(head, [-0.26, -0.1, 0.1, 0.26].map((x) => on(x, y + (Math.abs(x) > 0.2 ? -0.012 : 0.006), 0.001)), (t) => hr * 0.008 * k * Math.sin(0.2 + t * 2.7), fold, { sides: 4 }); }
    if (F && (look.extra === 'freckles' || look.face === 'freckled' || (G.freckles > 0.86 && !brute))) { const spot = S(mixHex(skinC, '#7a3a1c', 0.5), 'skin'); for (let i = 0; i < 26; i++) { const q = Math.sin(i * 91.3 + G.freckles * 40) * 4375.5, w = q - Math.floor(q), e = Math.sin(i * 47.7) * 917.3, v = e - Math.floor(e), x = (w - 0.5) * 1.05; blob(head, [hr * (0.009 + v * 0.007), hr * 0.009, hr * 0.004], spot, on(x, -0.06 - v * 0.24 - Math.abs(x) * 0.1, 0.001), undefined, 0.4); } }
  }
  if (bone) { blob(head, [hr * 0.62, hr * 0.3, hr * 0.6], boneM, [0, -hr * 0.62, hr * 0.15]); for (let i = 0; i < 6; i++) part(head, new THREE.BoxGeometry(hr * 0.07, hr * 0.1, hr * 0.05), boneM, [(i - 2.5) * hr * 0.09, -hr * 0.5, hr * 0.68]); blob(head, [hr * 0.06, hr * 0.08, hr * 0.04], dark, [0, -hr * 0.22, fz]); }
  // ears
  const ears = look.ears === 'normal' && ['elf', 'tiefling'].includes(look.body) ? 'pointed' : look.ears === 'normal' && (look.body === 'goblin' || look.body === 'orc') ? 'big' : look.ears;
  if (!a.snout && !bone && ears !== 'none') for (const sx of [-1, 1]) {
    const ep: V3 = F ? (() => { const q = faceAt(F, sx * 0.99, -0.05, -0.12).multiplyScalar(hr * 0.97); return [q.x, q.y, q.z] as V3; })() : [sx * hr * 0.86 * hs[0], -hr * 0.05, -hr * 0.05];
    if (ears === 'normal') humanEar(head, ep, sx, hr * (0.33 + G.ear * 0.045), 0.5 + G.ear * 0.14, skinM, skinD);
    else ear(head, ep, [sx * 0.9, ears === 'big' ? 0.2 : 0.55, -0.35], hr * (ears === 'long' ? 0.42 : ears === 'big' ? 0.55 : 0.3), skinM, ears === 'long' ? 'long' : 'pointed', skinD);
  }
  // face marks
  const mark = (pts: V3[], c: string, r = 0.02) => tube(head, pts, () => hr * r, skin(c, { rough: 0.7 }), { sides: 5 });
  if (look.extra === 'warpaint') for (const sx of [-1, 1]) mark([[sx * hr * 0.25, hr * 0.12, fz - hr * 0.05], [sx * hr * 0.5, -hr * 0.3, fz - hr * 0.2]], '#7a1a14', 0.035);
  if (look.extra === 'scar' || look.face === 'cheekscar') mark([[-hr * 0.55, hr * 0.15, fz - hr * 0.2], [-hr * 0.35, -hr * 0.35, fz - hr * 0.1]], '#8e4a52');
  if (look.extra === 'tattoos' || look.face === 'facetattoo') for (let i = 0; i < 3; i++) mark([[hr * (0.3 + i * 0.08), hr * 0.1, fz - hr * (0.12 + i * 0.05)], [hr * (0.35 + i * 0.08), -hr * 0.35, fz - hr * (0.18 + i * 0.05)]], '#23304a', 0.015);
  if (look.face === 'wrinkles') for (let i = 0; i < 2; i++) mark([[-hr * 0.3, hr * (0.4 + i * 0.1), fz - hr * 0.16], [hr * 0.3, hr * (0.4 + i * 0.1), fz - hr * 0.16]], tone(skinC, 0.7), 0.012);
  if (look.face === 'eyeliner') for (const sx of [-1, 1]) mark([[sx * (ex + hr * 0.06), ey - hr * 0.01, ez], [sx * (ex + hr * 0.16), ey + hr * 0.03, ez - hr * 0.04]], '#141010', 0.014);
  if (look.face === 'nosering') part(head, new THREE.TorusGeometry(hr * 0.05, hr * 0.008, 4, 10), gold, [hr * 0.08, -hr * 0.3, fz + hr * 0.08], [0, Math.PI / 2, 0]);
  if (look.extra === 'earring') part(head, new THREE.TorusGeometry(hr * 0.06, hr * 0.01, 4, 10), gold, [hr * 0.88, -hr * 0.28, 0], [0, Math.PI / 2, 0]);
  if (look.extra === 'monocle') part(head, new THREE.TorusGeometry(hr * 0.12, hr * 0.012, 4, 14), gold, [ex, ey, ez + hr * 0.05]);
  if (look.extra === 'pipe') tube(head, [[hr * 0.1, -hr * 0.5, fz], [hr * 0.25, -hr * 0.62, fz + hr * 0.35], [hr * 0.32, -hr * 0.5, fz + hr * 0.55]], () => hr * 0.03, leatherD, { sides: 6 });
  // beard, hair, horns
  const hatCover = ['hood', 'cowl', 'greathelm', 'turban', 'bascinet'].includes(look.hat) ? 'full' : ['helmet', 'horned', 'cap', 'tricorn', 'feathercap', 'strawhat', 'wizard', 'skullcap', 'bandana', 'winged', 'kabuto', 'skullhelm', 'plaguemask'].includes(look.hat) ? 'brim' : 'none';
  const surf = F ? (x: number, y: number, z: number) => faceAt(F, x, y, z) : undefined;
  if (!bone && !a.snout && !(F && look.beard === 'stubble')) buildBeard(head, look.beard, hr * (F ? 1.005 : 0.96), shape, fz * 0.98, { hair: hairM, skinMix: S(mixHex(skinC, look.hairColor, F ? 0.28 : 0.45), 'skin'), gold }, surf);
  if (!bone && !a.snout) buildHair(head, look.hair, hr * (F ? 0.985 : 0.97), shape, { hair: hairM, dark: S(tone(look.hairColor, 0.7), 'hair'), shaved: S(mixHex(skinC, look.hairColor, 0.5), 'skin'), tie: sec }, hatCover, surf);
  const hornM = S('#2e2420', 'bone', { rough: 0.55 }), ivory = S('#d8ccb0', 'bone');
  const horns = look.horns === 'none' && look.body === 'tiefling' ? 'curled' : look.horns;
  for (const sx of [-1, 1]) {
    if (horns === 'small') horn(head, [sx * hr * 0.35, hr * 0.8, hr * 0.15], [sx * 0.3, 1, -0.3], hr * 0.5, hr * 0.1, hornM, { curl: 0.4, axis: [sx, 0, 0] });
    if (horns === 'curled') horn(head, [sx * hr * 0.42, hr * 0.72, hr * 0.1], [sx * 0.4, 1, -0.4], hr * 1.3, hr * 0.13, hornM, { curl: 2.6, axis: [sx, 0, 0], ridges: true });
    if (horns === 'ram') horn(head, [sx * hr * 0.6, hr * 0.55, -hr * 0.1], [sx, 0.6, -0.4], hr * 1.7, hr * 0.17, ivory, { curl: 4, axis: [sx, 0, 0], spiral: sx * 0.6, ridges: true });
    if (horns === 'long') horn(head, [sx * hr * 0.35, hr * 0.8, -hr * 0.2], [sx * 0.25, 0.7, -1], hr * 1.8, hr * 0.13, hornM, { curl: 0.6, axis: [sx, 0, 0], ridges: true });
  }
  // ---------------------------------------------------------------- headwear
  // APEX 3.8 – a helmet of its own metal
  const cap = look.outfit?.head, hatMetal = cap ? S(cap.metal, 'metal', { metal: 0.72, rough: 0.55 - cap.fine * 0.12 }) : metal, hatMetalD = cap ? S(tone(cap.metal, 0.62), 'metal', { metal: 0.65, rough: 0.58 }) : metalD, hatGold = cap ? S(cap.trim, 'metal', { metal: 0.85, rough: 0.35 }) : gold;
  const hatM = look.hat === 'hood' || look.hat === 'cowl' ? S(tone(quiet(look.primary), 0.7), 'cloth', { side: true }) : prim;
  const R = hr * 1.12;
  switch (look.hat) {
    case 'helmet': {
      // galea: a bowl, a brow ridge, a flared neck guard, cheek guards and a crest of horsehair
      part(head, headShell(surf ?? null, hr, 1.12, (d) => d.y > (d.z > 0.5 ? 0.24 : -0.08)), hatMetal);
      tube(head, [[-R * 0.95, hr * 0.12, 0], [0, hr * 0.3, R * 1.05], [R * 0.95, hr * 0.12, 0]], () => [hr * 0.06, hr * 0.03], hatMetalD, { sides: 8 });
      tube(head, [[-R * 0.9, hr * 0.05, -hr * 0.3], [0, -hr * 0.08, -R * 1.25], [R * 0.9, hr * 0.05, -hr * 0.3]], () => [hr * 0.03, hr * 0.2], hatMetal, { sides: 8 });
      for (const sx of [-1, 1]) tube(head, [[sx * R * 0.9, hr * 0.1, hr * 0.15], [sx * R * 0.92, -hr * 0.35, hr * 0.35], [sx * R * 0.75, -hr * 0.72, hr * 0.45]], (t) => [hr * 0.04, hr * (0.22 - t * 0.06)], hatMetal, { sides: 8 });
      const crest = S(look.secondary === '#d8b25a' ? '#8a1a14' : look.secondary, 'fur', { rough: 1 });
      tube(head, [[0, R * 1.0 + hr * 0.1, R * 0.7], [0, R * 1.35 + hr * 0.1, 0], [0, R * 1.05 + hr * 0.1, -R * 0.9]], (t) => [hr * 0.1, hr * (0.28 - Math.abs(t - 0.45) * 0.2)], crest, { sides: 10, steps: 18 });
      break;
    }
    case 'greathelm': {
      // APEX 3.6 – a real great helm: walls of plate that taper to a flat crown, a reinforcing cross, eye slits, breaths
      const wall = new THREE.LatheGeometry([[0.9, -1.12], [1.0, -0.95], [1.06, -0.1], [1.05, 0.32], [0.88, 0.86], [0.55, 1.08], [0, 1.12]].map(([x, y]) => new THREE.Vector2(x * R, y * R)), 14); wall.scale(1, 1, 1.12); part(head, wall, hatMetal, [0, hr * 0.02, hr * 0.02]);
      part(head, new THREE.TorusGeometry(R * 1.055, hr * 0.045, 6, 28), hatMetalD, [0, hr * 0.3, hr * 0.02], [Math.PI / 2, 0, 0], [1, 1.12, 1]); part(head, new THREE.BoxGeometry(hr * 0.15, R * 1.75, hr * 0.06), hatGold, [0, -hr * 0.12, R * 1.2]);
      for (const sx of [-1, 1]) { part(head, new THREE.BoxGeometry(hr * 0.62, hr * 0.15, hr * 0.06), hatGold, [sx * hr * 0.42, hr * 0.1, R * 1.1], [0, sx * 0.42, 0]); part(head, new THREE.BoxGeometry(hr * 0.5, hr * 0.065, hr * 0.08), dark, [sx * hr * 0.4, hr * 0.1, R * 1.13], [0, sx * 0.42, 0]); for (let k = 0; k < 6; k++) blob(head, [hr * 0.03, hr * 0.03, hr * 0.02], dark, [sx * hr * (0.26 + (k % 3) * 0.16), -hr * (0.35 + Math.floor(k / 3) * 0.2), R * (1.14 - (k % 3) * 0.075)]); }
      break;
    }
    case 'bascinet': {
      // a pointed bowl and a visor drawn out like a hound's muzzle
      part(head, headShell(surf ?? null, hr, 1.12, (d) => d.y > -0.35 && !(d.z > 0.35 && d.y < 0.3)), hatMetal); horn(head, [0, R * 0.85, -hr * 0.2], [0, 1, -0.35], hr * 0.62, hr * 0.42, hatMetal, { curl: 0.2, axis: [1, 0, 0] });
      const v = new THREE.ConeGeometry(R * 0.86, R * 1.5, 14, 1, true); part(head, v, hatMetal, [0, -hr * 0.16, R * 0.92], [Math.PI / 2 + 0.12, 0, 0], [1, 1, 0.92]); part(head, new THREE.TorusGeometry(R * 1.02, hr * 0.05, 6, 28), hatGold, [0, hr * 0.42, 0], [Math.PI / 2, 0, 0], [0.86, 0.98, 1]);
      for (const sx of [-1, 1]) { part(head, new THREE.BoxGeometry(hr * 0.42, hr * 0.07, hr * 0.1), dark, [sx * hr * 0.36, hr * 0.2, R * 1.06], [0.4, sx * 0.55, 0]); blob(head, [hr * 0.12, hr * 0.12, hr * 0.06], hatMetalD, [sx * R * 1.04, hr * 0.05, hr * 0.1], [sx, 0, 0]); for (let k = 0; k < 5; k++) blob(head, [hr * 0.028, hr * 0.028, hr * 0.028], dark, [sx * hr * 0.2, -hr * 0.26 + (k % 2) * hr * 0.14, R * (1.12 + k * 0.1)]); }
      drape(head, -hr * 0.5, -hr * 1.05, [R * 0.92, R * 0.95], [R * 1.4, R * 1.35], S('#8a8d92', 'metal', { side: true }), { folds: 6, depth: 0.02 }); break;
    }
    case 'winged': {
      part(head, headShell(surf ?? null, hr, 1.12, (d) => d.y > (d.z > 0.5 ? 0.26 : -0.05)), hatMetal); part(head, new THREE.TorusGeometry(R * 1.0, hr * 0.06, 6, 28), hatGold, [0, hr * 0.3, hr * 0.02], [Math.PI / 2 + 0.08, 0, 0], [0.9, 1.0, 1]); tube(head, [[0, hr * 0.35, R * 1.04], [0, -hr * 0.18, R * 1.12]], () => [hr * 0.06, hr * 0.03], hatGold, { sides: 6 }); const feather = S('#f0ead8', 'fur', { rough: 1 });
      for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) tube(head, [[sx * R * 0.98, hr * 0.38, hr * 0.1 - k * hr * 0.05], [sx * R * (1.12 + k * 0.05), hr * (0.85 + (4 - k) * 0.12), -hr * (0.2 + k * 0.14)], [sx * R * (1.05 + k * 0.08), hr * (1.35 + (4 - k) * 0.2), -hr * (0.45 + k * 0.2)]], (t) => [hr * 0.025, hr * 0.13 * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.15))], feather, { sides: 6 }); break;
    }
    case 'kabuto': {
      // bowl with ribs, a neck guard of lames, a crest like a crescent moon, a war mask below
      part(head, headShell(surf ?? null, hr, 1.13, (d) => d.y > (d.z > 0.4 ? 0.3 : 0.02)), hatMetal); for (let k = 0; k < 7; k++) { const a = -1.5 + k * 0.5; tube(head, [[Math.sin(a) * R * 1.02, hr * 0.3, Math.cos(a) * R * 1.02], [Math.sin(a) * R * 0.62, hr * 1.0, Math.cos(a) * R * 0.62], [0, R * 1.14, 0]], () => hr * 0.03, hatMetalD, { sides: 5 }); }
      for (let k = 0; k < 3; k++) { const c = new THREE.CylinderGeometry(R * (1.04 + k * 0.17), R * (1.2 + k * 0.17), hr * 0.26, 26, 1, true, Math.PI * 0.32, Math.PI * 1.36); part(head, c, k % 2 ? sec : prim, [0, hr * (0.12 - k * 0.24), -hr * 0.04]); } part(head, new THREE.CylinderGeometry(R * 1.05, R * 1.35, hr * 0.12, 26, 1, true, -0.9, 1.8), hatMetalD, [0, hr * 0.42, 0]);
      part(head, new THREE.TorusGeometry(hr * 0.75, hr * 0.06, 6, 26, 3.5), hatGold, [0, hr * 1.28, R * 0.82], [-0.12, 0, Math.PI - 0.18], [1, 1, 0.5]); part(head, headShell(surf ?? null, hr, 1.07, (d) => d.z > 0.15 && d.y < -0.3), S('#5a1712', 'metal')); break;
    }
    case 'skullhelm': {
      const bn = S('#d8ceb2', 'bone', { rough: 0.7 }); part(head, headShell(surf ?? null, hr, 1.13, (d) => d.y > (d.z > 0.4 ? 0.16 : -0.2)), bn); for (const sx of [-1, 1]) { blob(head, [hr * 0.2, hr * 0.17, hr * 0.08], dark, [sx * hr * 0.36, hr * 0.42, R * 0.93]); horn(head, [sx * R * 0.75, hr * 0.7, -hr * 0.1], [sx, 0.7, -0.2], hr * 1.3, hr * 0.16, S('#3a322a', 'bone'), { curl: -1.2, axis: [0, 0, sx], ridges: true }); tube(head, [[sx * hr * 0.55, hr * 0.2, R * 0.85], [sx * hr * 0.75, -hr * 0.3, R * 0.62], [sx * hr * 0.55, -hr * 0.78, R * 0.6]], () => [hr * 0.05, hr * 0.12], bn, { sides: 7 }); } for (let k = 0; k < 6; k++) blob(head, [hr * 0.05, hr * 0.1, hr * 0.04], bn, [hr * (-0.35 + k * 0.14), hr * 0.12, R * (1.0 - Math.abs(k - 2.5) * 0.03)]); break;
    }
    case 'plaguemask': {
      // leather over the face, round glasses, the long beak full of herbs, a flat hat
      const lm = S('#3b2f26', 'leather'); part(head, headShell(surf ?? null, hr, 1.07, (d) => d.z > -0.05 && d.y < 0.55), lm); tube(head, [[0, -hr * 0.12, fz], [0, -hr * 0.22, fz + hr * 0.75], [0, -hr * 0.62, fz + hr * 1.55]], (t) => hr * (0.36 * (1 - t * 0.88)), lm, { sides: 12 });
      for (const sx of [-1, 1]) { part(head, new THREE.TorusGeometry(hr * 0.2, hr * 0.045, 6, 20), hatGold, [sx * hr * 0.4, hr * 0.12, fz + hr * 0.02], [0, sx * 0.4, 0]); blob(head, [hr * 0.17, hr * 0.17, hr * 0.05], skin('#8fb0a8', { glow: 0.35, rough: 0.1 }), [sx * hr * 0.4, hr * 0.12, fz + hr * 0.02], [sx * 0.4, 0, 1]); }
      drape(head, hr * 0.72, hr * 0.62, [R * 0.95, R * 0.95], [R * 1.85, R * 1.85], S('#1b1816', 'leather'), { folds: 1, depth: 0 }); part(head, new THREE.CylinderGeometry(R * 0.86, R * 0.98, hr * 0.62, 22), S('#1b1816', 'leather'), [0, hr * 1.02, 0]); part(head, new THREE.CylinderGeometry(R * 1.0, R * 1.0, hr * 0.13, 22), sec, [0, hr * 0.8, 0]); break;
    }
    case 'horned': part(head, new THREE.SphereGeometry(R, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), hatMetal, [0, hr * 0.12, -hr * 0.04]); tube(head, [[0, R, R * 0.4], [0, hr * -0.1, R * 1.05]], () => [hr * 0.05, hr * 0.03], hatMetalD, { sides: 6 }); for (const sx of [-1, 1]) horn(head, [sx * R * 0.85, hr * 0.45, 0], [sx, 0.5, 0], hr * 1.5, hr * 0.15, ivory, { curl: -1.4, axis: [0, 0, sx] }); break;
    case 'hood': case 'cowl': {
      part(head, hoodGeometry(R * 1.12), hatM, [0, hr * 0.05, -hr * 0.08]);
      if (look.hat === 'cowl') horn(head, [0, R * 0.9, -R * 0.6], [0, 0.4, -1], hr * 1.4, hr * 0.4, hatM, { curl: 1, axis: [1, 0, 0] });
      drape(g, neckY + 0.05, chestY + 0.04, [torsoAt(neckY)[0] * 0.95, torsoAt(neckY)[1] * 1.15], [shX * 1.08, torsoAt(chestY)[1] * 1.25], hatM, { folds: 7, depth: 0.04 });
      break;
    }
    case 'wizard': drape(head, hr * 0.66, hr * 0.5, [R * 0.85, R * 0.85], [R * 1.95, R * 1.95], prim, { folds: 5, depth: 0.03 }); horn(head, [0, hr * 0.55, -hr * 0.05], [0, 1, -0.15], hr * 2.6, R * 0.98, prim, { curl: -0.7, axis: [1, 0, 0] }); part(head, new THREE.TorusGeometry(R * 1.0, hr * 0.05, 5, 24), sec, [0, hr * 0.7, -hr * 0.05], [Math.PI / 2, 0, 0]); break;
    case 'crown': for (let i = 0; i < 16; i++) { const ang = (i / 16) * Math.PI * 2; if (Math.abs(Math.sin(ang)) < 0.12 && Math.cos(ang) > 0) continue; blob(head, [hr * 0.12, hr * 0.05, hr * 0.03], gold, [Math.sin(ang) * R * 0.98, hr * 0.52 + Math.cos(ang * 2) * hr * 0.03, Math.cos(ang) * R * 0.98], [Math.cos(ang), 0.6, -Math.sin(ang)]); } break; // laurel wreath
    case 'circlet': part(head, new THREE.TorusGeometry(R * 0.98, hr * 0.03, 5, 28), gold, [0, hr * 0.38, 0], [Math.PI / 2 - 0.1, 0, 0]); blob(head, [hr * 0.06, hr * 0.06, hr * 0.03], skin(glowC, { glow: 1.6 }), [0, hr * 0.35, R * 1.0]); break;
    case 'cap': part(head, headShell(surf ?? null, hr, 1.07, (d) => d.y > (d.z > 0.4 ? 0.36 : 0.12)), prim); break; // pileus: a soft cap that fits
    case 'bandana': part(head, headShell(surf ?? null, hr, 1.06, (d) => d.y > (d.z > 0.2 ? 0.34 : 0.08)), sec); part(head, new THREE.TorusGeometry(R * 0.93, hr * 0.045, 5, 28), S(tone(look.secondary, 0.75), 'cloth'), [0, hr * 0.36, -hr * 0.02], [Math.PI / 2 + 0.12, 0, 0], [0.9, 1, 1]); blob(head, [hr * 0.12, hr * 0.1, hr * 0.08], sec, [0, hr * 0.12, -R * 1.0]); for (const sx of [-1, 1]) tube(head, [[0, hr * 0.1, -R * 1.02], [sx * hr * 0.2, -hr * 0.2, -R * 1.2], [sx * hr * 0.26, -hr * 0.65, -R * 1.12]], (t) => [hr * (0.04 + t * 0.1), hr * 0.02], sec, { sides: 6 }); break;
    case 'headband': part(head, new THREE.TorusGeometry(R * 0.95, hr * 0.06, 5, 28), sec, [0, hr * 0.4, 0], [Math.PI / 2, 0, 0]); break;
    case 'tricorn': drape(head, hr * 0.5, hr * 0.78, [R * 0.85, R * 0.85], [R * 1.5, R * 1.5], S('#1d1612', 'leather'), { folds: 3, depth: 0.2 }); part(head, new THREE.SphereGeometry(R * 0.95, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), S('#1d1612', 'leather'), [0, hr * 0.62, 0]); break;
    case 'feathercap': part(head, new THREE.SphereGeometry(R * 1.02, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), prim, [0, hr * 0.15, 0], [0, 0, -0.15]); tube(head, [[hr * 0.5, hr * 0.9, -hr * 0.3], [hr * 0.8, hr * 1.5, -hr * 0.9], [hr * 0.6, hr * 1.9, -hr * 1.6]], (t) => [hr * 0.12 * Math.sin(Math.PI * Math.min(1, t + 0.1)), hr * 0.02], sec, { sides: 6 }); break;
    case 'strawhat': drape(head, hr * 0.7, hr * 0.5, [R * 1.0, R * 1.0], [R * 2.1, R * 2.1], S('#bfa56a', 'wood'), { folds: 1, depth: 0 }); part(head, new THREE.CylinderGeometry(R * 0.85, R * 0.95, hr * 0.5, 20), S('#bfa56a', 'wood'), [0, hr * 0.9, 0]); break;
    case 'turban': part(head, headShell(surf ?? null, hr, 1.1, (d) => d.y > (d.z > 0.3 ? 0.3 : -0.05)), prim); for (let i = 0; i < 6; i++) { const a = i * 0.52; tube(head, [[Math.cos(a) * R * 1.05, hr * (0.36 + (i % 2) * 0.1), Math.sin(a) * R * 1.05], [Math.cos(a + 1.57) * R * 1.08, hr * (0.72 + (i % 3) * 0.12), Math.sin(a + 1.57) * R * 1.08], [Math.cos(a + 3.14) * R * 1.05, hr * (0.42 + (i % 2) * 0.12), Math.sin(a + 3.14) * R * 1.05]], () => [hr * 0.11, hr * 0.17], i % 3 === 2 ? sec : prim, { sides: 8, steps: 18 }); } blob(head, [hr * 0.36, hr * 0.2, hr * 0.36], prim, [0, hr * 1.12, 0]); blob(head, [hr * 0.09, hr * 0.12, hr * 0.05], skin(glowC, { glow: 1.2 }), [0, hr * 0.62, R * 1.22]); part(head, new THREE.TorusGeometry(hr * 0.1, hr * 0.025, 5, 16), gold, [0, hr * 0.62, R * 1.22]); break;
    case 'skullcap': part(head, headShell(surf ?? null, hr, 1.045, (d) => d.y > 0.38), leather); break;
    case 'antlers': for (const sx of [-1, 1]) { horn(head, [sx * hr * 0.5, hr * 0.8, 0], [sx * 0.6, 1, -0.1], hr * 2.2, hr * 0.06, S('#6b4a2b', 'wood'), { curl: 0.3, axis: [0, 0, 1] }); for (let k = 1; k <= 2; k++) horn(head, [sx * hr * (0.5 + k * 0.35), hr * (0.8 + k * 0.6), 0], [sx * 0.2, 1, 0.4], hr * 0.7, hr * 0.04, S('#6b4a2b', 'wood'), { curl: 0.3, axis: [1, 0, 0] }); } break;
    case 'mask': { // a cloth tied over nose and mouth: it follows the face, falls to a point and is knotted behind
      const cl = S(tone(look.secondary, 0.62), 'cloth', { side: true }); part(head, headShell(surf ?? null, hr, 1.05, (d) => d.y < (d.z > 0.2 ? 0.04 : -0.02) && d.y > -0.86 && d.z > -0.15), cl);
      tube(head, [[-R * 0.94, -hr * 0.12, hr * 0.1], [0, -hr * 0.05, -R * 1.08], [R * 0.94, -hr * 0.12, hr * 0.1]], () => [hr * 0.03, hr * 0.12], cl, { sides: 6 }); blob(head, [hr * 0.13, hr * 0.11, hr * 0.09], cl, [0, -hr * 0.07, -R * 1.12]); for (const sx of [-1, 1]) tube(head, [[0, -hr * 0.08, -R * 1.12], [sx * hr * 0.16, -hr * 0.4, -R * 1.25], [sx * hr * 0.22, -hr * 0.85, -R * 1.16]], (t) => [hr * (0.05 + t * 0.09), hr * 0.02], cl, { sides: 6 });
      drape(head, -hr * 0.55, -hr * 1.12, [hr * 0.62, fz * 0.86], [hr * 0.3, fz * 0.9], cl, { folds: 4, depth: 0.05 }); break; }
    default: break;
  }
  // neck jewellery and scarf
  if (look.extra === 'necklace' || look.extra === 'amulet') { part(g, new THREE.TorusGeometry(0.075, 0.006, 4, 20), gold, [0, neckY - 0.03, 0.03 + lean(neckY)], [Math.PI / 2 - 0.5, 0, 0]); if (look.extra === 'amulet') blob(g, [0.025, 0.03, 0.012], skin(glowC, { glow: 1.6 }), [0, chestY + 0.04, front(chestY) + 0.01]); }
  if (look.extra === 'scarf') { part(g, new THREE.TorusGeometry(0.085, 0.03, 8, 20), sec, [0, neckY, lean(neckY)], [Math.PI / 2, 0, 0]); tube(g, [[0.04, neckY - 0.02, front(neckY)], [0.07, chestY, front(chestY) + 0.03], [0.06, waistY, front(waistY) + 0.02]], () => [0.035, 0.008], sec, { sides: 6 }); }

  // ---------------------------------------------------------------- cloak and back
  if (look.cloak !== 'none') {
    const cm = look.cloak === 'cape' ? S(quiet(look.secondary), 'cloth', { side: true }) : look.cloak === 'fur' ? S(quiet(look.leather), 'fur', { side: true }) : S(tone(quiet(look.primary), 0.62), 'cloth', { side: true });
    const len = look.cloak === 'short' || look.cloak === 'mantle' ? T * 0.75 : shY - 0.12;
    drape(g, shY + 0.03, shY + 0.03 - len, [shX * 1.05, torsoAt(shY)[1] * 1.45], [shX * 1.55, torsoAt(shY)[1] * 2.6], cm, { arc: Math.PI * (look.cloak === 'mantle' ? 1.7 : 1.15), folds: 11, depth: 0.09, z: -0.02 + lean(shY), hem: look.cloak === 'tattered' ? 0.25 : 0 });
    // APEX 2.12 – a rolled collar lying on the shoulders (not a doughnut round the neck)
    if (look.cloak === 'fur' || look.cloak === 'mantle') part(g, new THREE.TorusGeometry(torsoAt(shY)[0] * 1.05, look.cloak === 'fur' ? 0.034 : 0.022, 8, 26), look.cloak === 'fur' ? fur : cm, [0, shY + 0.035, lean(shY)], [Math.PI / 2, 0, 0], [1, torsoAt(shY)[1] / torsoAt(shY)[0] * 1.3, 0.55]);
    // the fibula on the right shoulder
    part(g, new THREE.CylinderGeometry(0.03, 0.03, 0.012, 16), gold, [shX * 0.7, shY + 0.02, torsoAt(shY)[1] * 0.9 + lean(shY)], [Math.PI / 2, 0, 0]);
  }
  const backZ = -torsoAt(chestY)[1] - 0.04;
  switch (look.back) {
    case 'wings': case 'batwings': case 'fairywings': case 'dragonwings': {
      const kind = look.back === 'wings' ? 'feather' : look.back === 'fairywings' ? 'insect' : 'membrane';
      const c1 = look.back === 'wings' ? '#e8e2d4' : look.back === 'dragonwings' ? look.primary : tone(look.primary, 0.5);
      const c2 = look.back === 'wings' ? '#d8ccb4' : look.back === 'fairywings' ? '#c8e8ff' : look.back === 'dragonwings' ? look.secondary : tone(look.primary, 0.7);
      for (const sx of [-1, 1]) { const w = wing([sx * 0.08, shY - 0.04, backZ], sx, look.back === 'fairywings' ? 0.8 : 1.15, kind, c1, c2); w.rotation.y = sx * 0.55; w.rotation.z = sx * 0.35; g.add(w); }
      break;
    }
    default: { const pack = backModel(look.back, { prim, sec, leather, leatherD, metal, metalD, gold, fur }, torsoAt(chestY)[1] * 1.7, Math.min(1.3, W)); if (pack) { pack.position.set(0, chestY + 0.04, backZ + 0.02); g.add(pack); } }
  }
  if (look.tail || look.body === 'tiefling' || look.body === 'dragonborn' || look.body === 'lizardfolk') {
    const thick = look.body !== 'tiefling';
    if (thick) tail(g, [[0, hipY - 0.02, -hipR[1] * 0.7], [0, hipY - 0.25, -hipR[1] - 0.25], [0.05, 0.1, -hipR[1] - 0.6], [-0.04, 0.04, -hipR[1] - 0.95]], 0.1, skinM);
    else tail(g, [[0, hipY - 0.02, -hipR[1] * 0.8], [0, hipY - 0.3, -hipR[1] - 0.2], [0.06, hipY - 0.5, -hipR[1] - 0.45], [0, hipY - 0.38, -hipR[1] - 0.72]], 0.025, skinM, { end: 'spade' });
  }

  // ---------------------------------------------------------------- gear in the hands
  const [mainHand, offHand] = hands;
  const weapon = weaponModel(look.main, armed(look.outfit?.main));
  if (weapon) { weapon.obj.rotation.x = weapon.tilt; weapon.obj.position.y = -weapon.grip * Math.cos(weapon.tilt); weapon.obj.position.z = -weapon.grip * Math.sin(weapon.tilt); mainHand.add(weapon.obj); }
  const offItem = offModel(look.off, armed(look.outfit?.off));
  if (offItem) offHand.add(offItem);

  if (opts.parts) {
    head.parent?.remove(head); head.position.set(0, 0, 0);
    weapon?.obj.parent?.remove(weapon.obj); offItem?.parent?.remove(offItem);
    if (weapon) { weapon.obj.position.set(0, -weapon.grip, 0); weapon.obj.rotation.set(0, 0, 0); }
    root.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); });
    return { head, hr, main: weapon?.obj ?? null, off: offItem ?? null, anc: a, build: b, fem, W, gear, hatH: ({ wizard: hr * 3.0, helmet: hr * 1.8, greathelm: hr * 1.5, winged: hr * 2.4, kabuto: hr * 2.3, bascinet: hr * 1.7, skullhelm: hr * 1.9, plaguemask: hr * 1.6, antlers: hr * 2.6, horned: hr * 1.6, feathercap: hr * 2.0 } as Record<string, number>)[look.hat] ?? hr * 1.15,
      mats: { skin: skinM, prim, primD, sec, leather, leatherD, metal, metalD, chain, scale: scaleM, gold, fur, torso: torsoM, sleeve, fore: foreM, leg: legM, boot: bootM, hood: hatM } };
  }
  // the whole figure on the ancestry's scale, merged for speed
  const S0 = a.s * (1 + (shp.height ?? 0) * 0.16);
  g.scale.setScalar(S0);
  const hatH = ({ wizard: hr * 3.0, helmet: hr * 1.8, greathelm: hr * 1.5, winged: hr * 2.4, kabuto: hr * 2.3, bascinet: hr * 1.7, skullhelm: hr * 1.9, plaguemask: hr * 1.6, crown: hr * 1.2, antlers: hr * 2.6, horned: hr * 1.6, cowl: hr * 1.6, strawhat: hr * 1.3, feathercap: hr * 2.0, turban: hr * 1.4 } as Record<string, number>)[look.hat] ?? hr * 1.15;
  let height = (headY + hatH) * S0;
  root.updateMatrixWorld(true);
  const headMatrix = head.matrixWorld.clone();
  head.parent?.remove(head);
  head.position.set(0, 0, 0); head.updateMatrixWorld(true);
  const headMerged = mergeByMaterial(head);
  const merged = mergeByMaterial(root);
  const headPivot = new THREE.Group(); headPivot.applyMatrix4(headMatrix); headPivot.add(headMerged); headPivot.userData.head = true;
  merged.add(headPivot);
  if (!riding) return { group: merged, height, head: headPivot };
  const mount = buildCreature(look.mount, undefined, false);
  if (!mount) return { group: merged, height, head: headPivot };
  const ms = (mount.ride ?? sizeScale(mount.size)) * (opts.mountScale ?? 1);
  mount.group.scale.setScalar(ms);
  const seat = mount.seat ?? [0, mount.height * 0.6, 0];
  merged.position.set(seat[0] * ms, seat[1] * ms - hipY * S0 + 0.04, seat[2] * ms);
  const out = new THREE.Group(); out.add(mount.group, merged);
  height = merged.position.y + height;
  return { group: out, height, wings: mount.wings, head: headPivot };
}
