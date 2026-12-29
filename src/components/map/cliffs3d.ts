/**
 * APEX 3.5 – cliffs with a face. Where two hexes differ by more than a step, the drop is no longer a flat plate: it is
 * broken into ledges and joints that run on around corners, takes its material from what lies around it (rock, earth
 * with roots, sandstone, ice, masonry, timber), carries the turf of the upper hex over its rim and drops stones at its
 * foot. Purely visual.
 */
import * as THREE from 'three';
import type { HexKey } from '../../game/hex';
import { neighbors, parseKey, hexKey } from '../../game/hex';
import type { TileDef } from '../../campaign/hexScene';
import type { Biome } from './environment3d';

export type CliffStyle = 'rock' | 'earth' | 'sand' | 'ice' | 'masonry' | 'timber' | 'cave' | 'basalt' | 'red' | 'hell' | 'dusk' | 'brass';
export const CLIFF_STYLES: CliffStyle[] = ['rock', 'earth', 'sand', 'ice', 'masonry', 'timber', 'cave', 'basalt', 'red', 'hell', 'dusk', 'brass'];

const VOTES: Array<[RegExp, CliffStyle, number]> = [
  [/^hell|^styx|soulcage|ironspire/, 'hell', 2.4], [/^dusk|webspire|crystalfloor|shadesoil/, 'dusk', 2.4], [/brass|greatgear|piston/, 'brass', 2.2], [/^sunmarble/, 'masonry', 2], [/^cloud$|^sky$/, 'rock', 0.4], [/^magmarock/, 'basalt', 2.4], [/^seafloor|reefrock/, 'rock', 2],
  [/lava|obsidian|ash|basalt|volcan|ember/, 'basalt', 2.5],
  [/redsand|hoodoo|rockarch/, 'red', 2.4],
  [/snow|ice|frost|glacier/, 'ice', 2], [/sand|dune|desert|cactus|salt|mesa/, 'sand', 2],
  [/cave|stalag|fungi|mushroom|crystal|mine|rail/, 'cave', 1.8],
  [/pier|boardwalk|plank|dock|jetty|deck/, 'timber', 2],
  [/^wall|stonewall|castle|tower|battlement|flag|cobble|marble|carpet|mosaic|temple|floor|stairs|street|altar|column|statue|sarcoph|tomb|brick/, 'masonry', 1.6],
  [/rock|boulder|gravel|scree|cliff|crag|stone|rubble|summit/, 'rock', 1.6],
  [/dirt|mud|field|farm|garden|grass|flower|bush|tree|pine|birch|hedge|undergrowth|swamp|reed|path|jungle|fern/, 'earth', 1],
];
const vote = (id: string): [CliffStyle, number] | null => { for (const [re, s, w] of VOTES) if (re.test(id)) return [s, w]; return null; };
const LAND: Record<Biome, CliffStyle> = { plains: 'earth', forest: 'earth', swamp: 'earth', desert: 'sand', snow: 'ice', cave: 'cave', town: 'masonry', coast: 'rock', highland: 'rock', volcanic: 'basalt', redrock: 'red', jungle: 'rock', fungal: 'cave', hell: 'hell', sky: 'rock', sea: 'rock', ember: 'basalt', underdark: 'dusk', shadow: 'dusk', fey: 'earth', heaven: 'rock', clockwork: 'brass' };

/** What a drop at hex `k` is made of: the hex itself counts most, then its neighbours, then the land. High drops in green country show the rock under the soil. */
export function cliffStyle(k: HexKey, look: (k: HexKey) => TileDef | undefined, biome: Biome, levels: number): CliffStyle {
  const score = new Map<CliffStyle, number>([[LAND[biome], 1.2]]), add = (id: string | undefined, f: number) => { const v = id ? vote(id) : null; if (v) score.set(v[0], (score.get(v[0]) ?? 0) + v[1] * f); };
  add(look(k)?.id, 2.5);
  for (const n of neighbors(parseKey(k))) add(look(hexKey(n))?.id, 0.6);
  const best = [...score].sort((a, b) => b[1] - a[1])[0][0];
  return best === 'earth' && levels >= 3 ? 'rock' : best;
}

interface Look { /** ledges per world unit, how far they stand out, roughness */ step: number; out: number; rough: number; /** colours from the top down */ tones: [string, string, string]; /** cells of the face */ w: number; h: number; square?: boolean; column?: boolean }
export const CLIFF: Record<CliffStyle, Look> = {
  rock: { step: 1.5, out: 0.17, rough: 0.13, tones: ['#a39a8a', '#8b8478', '#6d675e'], w: 0.24, h: 0.24 },
  earth: { step: 1.1, out: 0.1, rough: 0.1, tones: ['#6b4e33', '#85643f', '#7a6a55'], w: 0.24, h: 0.22 },
  sand: { step: 2.6, out: 0.13, rough: 0.05, tones: ['#dbb27a', '#c48a55', '#b57a4a'], w: 0.26, h: 0.17 },
  red: { step: 2.4, out: 0.16, rough: 0.07, tones: ['#c9774a', '#a9532f', '#8c4327'], w: 0.26, h: 0.17 },
  ice: { step: 0.9, out: 0.14, rough: 0.15, tones: ['#eef6fb', '#b9d6e8', '#86b2cf'], w: 0.26, h: 0.34 },
  masonry: { step: 2.6, out: 0.035, rough: 0.012, tones: ['#a69d8e', '#978e80', '#7f786d'], w: 0.34, h: 0.19, square: true },
  timber: { step: 2.2, out: 0.05, rough: 0.012, tones: ['#8b6238', '#79542f', '#614326'], w: 0.5, h: 0.22, square: true },
  cave: { step: 1.2, out: 0.2, rough: 0.16, tones: ['#6b625a', '#574f48', '#413b36'], w: 0.24, h: 0.26 },
  hell: { step: 0.9, out: 0.18, rough: 0.16, tones: ['#8a4030', '#5f2a22', '#3a1a18'], w: 0.24, h: 0.28 },
  dusk: { step: 1.1, out: 0.18, rough: 0.15, tones: ['#6d6580', '#504a62', '#383346'], w: 0.24, h: 0.27 },
  brass: { step: 1.2, out: 0.05, rough: 0.012, tones: ['#b89048', '#8f6d34', '#6a5028'], w: 0.42, h: 0.42, square: true },
  basalt: { step: 0.5, out: 0.1, rough: 0.05, tones: ['#4d4a4c', '#3b393c', '#4a2a22'], w: 0.2, h: 0.5, column: true },
};

const hash = (x: number, y: number, z: number) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };
function noise(x: number, y: number, z: number): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (t: number) => t * t * (3 - 2 * t), u = f(x - X), v = f(y - Y), w = f(z - Z), l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(l(l(hash(X, Y, Z), hash(X + 1, Y, Z), u), l(hash(X, Y + 1, Z), hash(X + 1, Y + 1, Z), u), v), l(l(hash(X, Y, Z + 1), hash(X + 1, Y, Z + 1), u), l(hash(X, Y + 1, Z + 1), hash(X + 1, Y + 1, Z + 1), u), v), w);
}
/** How far the face stands out at a point of the world: depends only on the place, so neighbouring faces meet. */
export function bulge(l: Look, x: number, y: number, z: number): number {
  const wob = noise(x * 1.1, y * 0.6, z * 1.1), band = (y + wob * 0.35) * l.step, up = band - Math.floor(band);
  // a ledge: juts out below, recedes to the next one
  const ledge = l.column ? 0 : l.square ? (up < 0.12 ? -1 : 0) : (1 - up) * (0.4 + 0.6 * noise(Math.floor(band) * 7.3, x * 0.8, z * 0.8));
  const joint = l.square ? 0 : l.column ? Math.abs(Math.sin((x + z * 0.6) * 5.2)) : noise(x * 3.4, y * 1.7, z * 3.4) - 0.35;
  return ledge * l.out + joint * (l.column ? l.out : l.rough * 1.5);
}

export interface Face { a: P2; b: P2; aTop: number; bTop: number; aLow: number; bLow: number; style: CliffStyle; /** turf and its colour */ cap: THREE.Color; soft: boolean; /** outward direction at both ends (averaged around the corner) */ na: P2; nb: P2; /** the wall leaves the zigzag of the hexes: corners that stick out recede, niches fill up */ pa?: number; pb?: number; /** APEX 3.6 – hangs in the air: narrows downwards */ hang?: boolean }
type P2 = { x: number; z: number };
type Buf = { pos: number[]; col: number[] };

/** Meshes of all faces, one per style (flat shaded, coloured per corner), plus `turf` for the overhanging rims. */
export function buildCliffs(faces: Face[], fine: boolean): Map<string, THREE.BufferGeometry> {
  const out = new Map<string, Buf>(), buf = (n: string) => { let b = out.get(n); if (!b) out.set(n, b = { pos: [], col: [] }); return b; };
  const tri = (b: Buf, p: number[][], c: THREE.Color[]) => { for (let i = 0; i < 3; i++) { b.pos.push(p[i][0], p[i][1], p[i][2]); b.col.push(c[i].r, c[i].g, c[i].b); } };
  for (const f of faces) {
    const l = CLIFF[f.style], tones = l.tones.map((t) => new THREE.Color(t)), len = Math.hypot(f.b.x - f.a.x, f.b.z - f.a.z), tall = Math.max(f.aTop - f.aLow, f.bTop - f.bLow);
    if (tall < 0.02 || len < 0.01) continue;
    const k = fine ? 1 : 1.9, nx = Math.max(2, Math.min(8, Math.round(len / (l.w * k)))), ny = Math.max(1, Math.min(26, Math.round(tall / (l.h * k)))), b = buf(f.style);
    const at = (i: number, j: number): { p: number[]; c: THREE.Color; n: P2; y: number } => {
      const u = i / nx, v = j / ny, top = f.aTop + (f.bTop - f.aTop) * u, low = f.aLow + (f.bLow - f.aLow) * u - 0.05, y = top + (low - top) * v, x = f.a.x + (f.b.x - f.a.x) * u, z = f.a.z + (f.b.z - f.a.z) * u;
      let nX = f.na.x + (f.nb.x - f.na.x) * u, nZ = f.na.z + (f.nb.z - f.na.z) * u; const nl = Math.hypot(nX, nZ) || 1; nX /= nl; nZ /= nl;
      // nothing moves at the rim; the foot stands a little forward
      const d = f.hang ? (j === 0 ? 0 : bulge(l, x, y, z) * Math.min(1, (top - y) * 3) - Math.min(1.05, Math.max(0, top - y - 0.3) * (0.16 + noise(x * 0.9, 3, z * 0.9) * 0.14))) : j === 0 ? 0 : bulge(l, x, y, z) * Math.min(1, (top - y) * 3) + (l.square ? 0 : v * v * Math.min(0.16, tall * 0.05) + ((f.pa ?? 0) * (1 - u) ** 2 + (f.pb ?? 0) * u ** 2) * Math.min(1, (top - y) * 0.9));
      const depth = Math.min(1, (top - y) / 1.6), c = depth < 0.35 ? tones[0].clone().lerp(tones[1], depth / 0.35) : tones[1].clone().lerp(tones[2], (depth - 0.35) / 0.65);
      c.multiplyScalar(0.8 + noise(x * 2.1 + 5, y * 3.3, z * 2.1) * 0.42);
      if (f.soft && !l.square && noise(x * 1.7, y * 1.3 + 9, z * 1.7) > 0.62) c.lerp(f.cap, 0.45); // moss, snow, drifted sand
      return { p: [x + nX * d, y, z + nZ * d], c, n: { x: nX, z: nZ }, y };
    };
    if (l.square) {
      // courses of blocks or planks, each its own tone, joints set back
      const rowH = l.h, rows = Math.max(1, Math.round(tall / rowH)), m = { x: (f.na.x + f.nb.x) / 2, z: (f.na.z + f.nb.z) / 2 }, ml = Math.hypot(m.x, m.z) || 1; m.x /= ml; m.z /= ml;
      const point = (u: number, v: number, d: number) => { const top = f.aTop + (f.bTop - f.aTop) * u, low = f.aLow + (f.bLow - f.aLow) * u - 0.05; return [f.a.x + (f.b.x - f.a.x) * u + m.x * d, top + (low - top) * v, f.a.z + (f.b.z - f.a.z) * u + m.z * d]; };
      const back = tones[2].clone().multiplyScalar(0.45), q = (x: number[][], c: THREE.Color) => { tri(b, [x[0], x[1], x[2]], [c, c, c]); tri(b, [x[0], x[2], x[3]], [c, c, c]); };
      q([point(0, 0, 0), point(1, 0, 0), point(1, 1, 0), point(0, 1, 0)], back);
      for (let r = 0; r < rows; r++) {
        const cols = f.style === 'timber' ? 1 : Math.max(2, Math.round(len / l.w)), shift = r % 2 ? 0.5 : 0;
        for (let c0 = -1; c0 < cols; c0++) {
          const u0 = Math.max(0, (c0 + shift) / cols + 0.012), u1 = Math.min(1, (c0 + 1 + shift) / cols - 0.012), v0 = r / rows + 0.05 / rows, v1 = (r + 1) / rows - 0.06 / rows; if (u1 - u0 < 0.03) continue;
          const s = hash(r + f.a.x, c0, f.a.z), d = 0.03 + s * l.out, bev = Math.min(0.02, (u1 - u0) * 0.2), c = tones[0].clone().lerp(tones[2], Math.min(1, (r / Math.max(4, rows)) * 0.8)).multiplyScalar(0.82 + s * 0.34);
          if (f.soft && s > 0.8) c.lerp(f.cap, 0.3);
          const i4 = [point(u0 + bev, v0 + 0.08 / rows, d), point(u1 - bev, v0 + 0.08 / rows, d), point(u1 - bev, v1 - 0.08 / rows, d), point(u0 + bev, v1 - 0.08 / rows, d)], o4 = [point(u0, v0, 0.005), point(u1, v0, 0.005), point(u1, v1, 0.005), point(u0, v1, 0.005)];
          q(i4, c); const lite = c.clone().multiplyScalar(1.18), dark = c.clone().multiplyScalar(0.62); q([o4[0], o4[1], i4[1], i4[0]], lite); q([i4[3], i4[2], o4[2], o4[3]], dark); q([o4[0], i4[0], i4[3], o4[3]], c); q([i4[1], o4[1], o4[2], i4[2]], c);
        }
      }
    } else for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const p0 = at(i, j), p1 = at(i + 1, j), p2 = at(i + 1, j + 1), p3 = at(i, j + 1);
      if ((i + j) % 2) { tri(b, [p0.p, p1.p, p2.p], [p0.c, p1.c, p2.c]); tri(b, [p0.p, p2.p, p3.p], [p0.c, p2.c, p3.c]); } else { tri(b, [p0.p, p1.p, p3.p], [p0.c, p1.c, p3.c]); tri(b, [p1.p, p2.p, p3.p], [p1.c, p2.c, p3.c]); }
    }
    // the rim: turf (snow, sand) hangs over in tongues, a capstone lies on masonry
    if (f.soft && tall > 0.3) {
      const t = buf('turf'), n = fine ? 7 : 4, hang = Math.min(0.34, tall * 0.35);
      const lip = (u: number, down: number, d: number) => { const nX = f.na.x + (f.nb.x - f.na.x) * u, nZ = f.na.z + (f.nb.z - f.na.z) * u; return [f.a.x + (f.b.x - f.a.x) * u + nX * d, f.aTop + (f.bTop - f.aTop) * u + 0.012 - down, f.a.z + (f.b.z - f.a.z) * u + nZ * d]; };
      const tongue = (u: number) => { const x = f.a.x + (f.b.x - f.a.x) * u, z = f.a.z + (f.b.z - f.a.z) * u; return hang * (0.35 + 0.85 * noise(x * 4.3, 1, z * 4.3)); };
      const deep = f.cap.clone().multiplyScalar(0.72);
      for (let i = 0; i < n; i++) {
        const u0 = i / n, u1 = (i + 1) / n, um = (u0 + u1) / 2;
        const a = lip(u0, 0, -0.04), c = lip(u1, 0, -0.04), a1 = lip(u0, 0.05, 0.1), c1 = lip(u1, 0.05, 0.1), a2 = lip(u0, tongue(u0) * 0.6, 0.12), c2 = lip(u1, tongue(u1) * 0.6, 0.12), m = lip(um, tongue(um) + 0.05, 0.14);
        tri(t, [a, c, c1], [f.cap, f.cap, f.cap]); tri(t, [a, c1, a1], [f.cap, f.cap, f.cap]); tri(t, [a1, c1, c2], [f.cap, f.cap, deep]); tri(t, [a1, c2, a2], [f.cap, deep, deep]); tri(t, [a2, c2, m], [deep, deep, deep]);
      }
    }
    // stones that came down
    if (!l.square && !f.hang && tall > 1) for (let i = 0; i < (fine ? 3 : 1); i++) {
      const s = hash(f.a.x * 3 + i, i, f.a.z * 5), u = 0.15 + s * 0.7, r = 0.07 + hash(i, f.b.x, s) * 0.13, d = 0.24 + hash(s, i, 3) * 0.2, x = f.a.x + (f.b.x - f.a.x) * u + (f.na.x + f.nb.x) / 2 * d, z = f.a.z + (f.b.z - f.a.z) * u + (f.na.z + f.nb.z) / 2 * d, y = f.aLow + (f.bLow - f.aLow) * u + r * 0.35;
      const g = new THREE.IcosahedronGeometry(r, 0), q = g.attributes.position, c = tones[1].clone().multiplyScalar(0.85 + s * 0.3);
      for (let v = 0; v < q.count; v++) { const px = q.getX(v), py = q.getY(v), pz = q.getZ(v), w = 0.75 + hash(Math.round(px * 90), Math.round(py * 90), Math.round(pz * 90)) * 0.5; b.pos.push(x + px * w, y + py * w * 0.75, z + pz * w); b.col.push(c.r, c.g, c.b); }
    }
  }
  const geo = new Map<string, THREE.BufferGeometry>();
  for (const [n, b] of out) { if (!b.pos.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3)); g.computeVertexNormals(); geo.set(n, g); }
  return geo;
}
