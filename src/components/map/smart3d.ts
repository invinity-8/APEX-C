/**
 * APEX 3.0 – 3D props that follow their neighbours (campaign/smartTiles.ts): fences, hedges, wooden and low walls run on
 * into the next hex, a door is an archway in the wall it stands in, bridges lie along the way; ivy climbs walls beside
 * grass and stones and flowers line the paths. Merged with the other props, so it adds triangles but no draw calls.
 */
import * as THREE from 'three';
import { hexKey, neighbors, parseKey, type HexKey } from '../../game/hex';
import { deckOf, deckPlanks, isRail, isWay, wayOf, wayPoints, type Deck, type Way } from '../../campaign/ways';
import { prop32 } from './props32';
import { beside, dirAngle, isGreen, isPath, isWall, linksOf, type Look } from '../../campaign/smartTiles';
import { masonry } from './propMats';
import { propsReady } from './kitProps';
import { barsRun, cellDoor, opening, railingRun, wallKind, woodRun } from './walls33';
import { OPENINGS } from '../../campaign/tiles33';
import { LEVEL, std } from './world3d';

const APOTHEM = Math.sqrt(3) / 2;
const WALL_H = LEVEL * 2;
type Rnd = (i: number) => number;
const put = (g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; g.add(o); return o; };

/** A stone block whose courses keep their size and run on from `u0` along the wall. */
function stoneBlock(len: number, h: number, depth: number, u0 = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(len, h, depth), pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const side = Math.abs(nor.getX(i)) > 0.5, flat = Math.abs(nor.getY(i)) > 0.5;
    uv.setXY(i, (side ? pos.getZ(i) : pos.getX(i) + len / 2 + u0) / 2, flat ? pos.getZ(i) / 1.7 : (pos.getY(i) + h / 2) / 1.7);
  }
  return g;
}
/** Where three walls stand in a triangle, one of their three connections is left out: the least straight one. */
export function lean(look: Look, k: HexKey): number[] {
  const at = (h: HexKey) => linksOf(look, h).links, mine = at(k), ns = neighbors(parseKey(k)).map(hexKey);
  const score = (a: HexKey, d: number, b: HexKey) => (at(a).includes((d + 3) % 6) ? 1 : 0) + (at(b).includes(d) ? 1 : 0), name = (a: HexKey, b: HexKey) => (a < b ? a + b : b + a);
  return mine.filter((d) => [1, 5].every((o) => { const e = (d + o) % 6; if (!mine.includes(e)) return true; const A = ns[d], B = ns[e], third = o === 1 ? (d + 2) % 6 : (d + 4) % 6; if (!at(A).includes(third)) return true; const s = score(k, d, A), l: Array<[number, string]> = [[score(k, e, B), name(k, B)], [score(A, third, B), name(A, B)]]; return !(l.every(([x, n]) => s < x || (s === x && name(k, A) < n))); }));
}
const WALL_T = 0.78;
/**
 * APEX 3.1 – a stone wall that runs straight from hex to hex instead of filling the whole hex like a block. Only where
 * the wall is one hex thick; solid masses (three walls that touch each other) stay blocks. null = draw the block.
 */
export function isThinWall(id: string, look: Look, k: HexKey): boolean {
  if (id === 'timberwall' || id === 'logwall' || OPENINGS.includes(id)) return true;
  if (id !== 'wall') return false;
  // a mass of wall (three neighbours in a row) stays a block; crossings and corners are walls that meet
  const { links } = linksOf(look, k);
  return !links.some((d) => links.includes((d + 1) % 6) && links.includes((d + 2) % 6));
}
function wallRun(look: Look, k: HexKey, rnd: Rnd): THREE.Object3D {
  const links = lean(look, k);
  const g = new THREE.Group(), rock = masonry(), cope = std(0xb3a993, { roughness: 1 }), dark = std(0x8d8372, { roughness: 1 });
  for (const d of links) {
    const arm = new THREE.Group(); arm.rotation.y = -dirAngle(d); g.add(arm);
    // the two halves of a run meet at the hex border: the courses go on across it
    put(arm, stoneBlock(APOTHEM + 0.01, WALL_H, WALL_T, d < 3 ? 0 : 2 - APOTHEM), rock, APOTHEM / 2, WALL_H / 2, 0);
    put(arm, new THREE.BoxGeometry(APOTHEM + 0.01, 0.26, WALL_T + 0.14), dark, APOTHEM / 2, 0.13, 0);
    for (let i = 0; i < 2; i++) put(arm, new THREE.BoxGeometry(APOTHEM / 2 - 0.02, 0.15, WALL_T + 0.16), cope, APOTHEM * (0.25 + i * 0.5), WALL_H + 0.07 + rnd(d * 7 + i) * 0.03, 0, 0, 0, (rnd(d * 9 + i) - 0.5) * 0.025);
  }
  // corners, ends and crossings: a pier; a straight run needs none
  if (!(links.length === 2 && (links[0] + 3) % 6 === links[1] % 6)) {
    const wide = links.length === 0 ? 1.5 : 1.02, turn = links.length ? -dirAngle(links[0]) : 0, up = 0.22;
    put(g, stoneBlock(wide, WALL_H, wide), rock, 0, WALL_H / 2, 0, turn);
    put(g, new THREE.BoxGeometry(wide + 0.14, 0.26, wide + 0.14), dark, 0, 0.13, 0, turn);
    // what rises above the wall; under a roof HexScene3D takes it away, or it would come through the tiles
    const crown = new THREE.Group(); crown.name = 'crown'; g.add(crown);
    put(crown, stoneBlock(wide, up, wide), rock, 0, WALL_H + up / 2, 0, turn);
    put(crown, new THREE.BoxGeometry(wide + 0.18, 0.16, wide + 0.18), cope, 0, WALL_H + up + 0.08, 0, turn);
    put(crown, new THREE.ConeGeometry(wide * 0.66, 0.3, 4), cope, 0, WALL_H + up + 0.3, 0, turn + Math.PI / 4);
  }
  // ivy climbs the face that looks at something green
  for (const d of beside(look, k, isGreen)) {
    if (rnd(d + 50) < 0.45) continue;
    const near = links.find((l) => (l + 1) % 6 === d || (l + 5) % 6 === d);
    if (near === undefined) continue;
    const arm = new THREE.Group(); arm.rotation.y = -dirAngle(near); g.add(arm);
    const z = ((d - near + 6) % 6 === 1 ? -1 : 1) * (WALL_T / 2 + 0.03), tall = 1.2 + rnd(d + 60) * 1.8;
    for (let i = 0; i < 9; i++) put(arm, new THREE.IcosahedronGeometry(0.11 + rnd(i + d * 7) * 0.1, 0), std(i % 2 ? 0x4c7434 : 0x5f8a40, { flatShading: true }), 0.45 + (rnd(i + d * 9 + 30) - 0.5) * 0.8 * (1 - i / 14), (i / 8) * tall + 0.1, z);
  }
  return g;
}

let archGeo: THREE.BufferGeometry | null = null;
/** A piece of wall with a round-arched opening (local x = along the wall). */
function arch(): THREE.BufferGeometry {
  if (archGeo) return archGeo;
  const s = new THREE.Shape();
  s.moveTo(-1.02, 0); s.lineTo(-1.02, WALL_H); s.lineTo(1.02, WALL_H); s.lineTo(1.02, 0); s.lineTo(0.56, 0); s.lineTo(0.56, 1.75);
  s.absarc(0, 1.75, 0.56, 0, Math.PI, false); s.lineTo(-0.56, 0); s.closePath();
  archGeo = new THREE.ExtrudeGeometry(s, { depth: 0.8, bevelEnabled: false, curveSegments: 8 });
  archGeo.translate(0, 0, -0.4);
  const uv = archGeo.attributes.uv; // the courses of the wall beside it run on
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2, uv.getY(i) / 1.7);
  return archGeo;
}

/** The joined version of a tile's prop, already turned the right way; null = the tile stands alone (use the plain prop). */
/** Rails on sleepers, or planks on beams, along the curve of a way. */
function wayPiece(id: string, w: Way, rnd: Rnd): THREE.Group {
  const g = new THREE.Group(), rail = isRail(id), dark = std(0x5a3d22), wood = std(0x96693c), pale = std(0x8a5f36), iron = std(0x6a6866, { metalness: 0.65, roughness: 0.45 }), high = id === 'boardwalk' ? 0.09 : 0;
  const side = (p: { x: number; y: number; a: number }, z: number) => ({ x: p.x - Math.sin(p.a) * z, y: p.y + Math.cos(p.a) * z });
  const run = (pts: ReturnType<typeof wayPoints>, z: number, y: number, h: number, d: number, m: THREE.Material) => { for (let i = 0; i + 1 < pts.length; i++) { const a = side(pts[i], z), b = side(pts[i + 1], z), l = Math.hypot(b.x - a.x, b.y - a.y); put(g, new THREE.BoxGeometry(l + 0.03, h, d), m, (a.x + b.x) / 2, y, (a.y + b.y) / 2, -Math.atan2(b.y - a.y, b.x - a.x)); } };
  for (let br = 0; br < w.ends.length - 1; br++) {
    const pts = wayPoints(w, br, 8), long = pts.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0), count = Math.max(2, Math.round(long / (rail ? 0.36 : 0.217)));
    for (let i = 0; i < count; i++) { const f = ((i + 0.5) / count) * 8, a = pts[Math.floor(f)], b = pts[Math.min(8, Math.floor(f) + 1)], t = f % 1, p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: a.a + Math.atan2(Math.sin(b.a - a.a), Math.cos(b.a - a.a)) * t }; if (rail) put(g, new THREE.BoxGeometry(0.18, 0.07, 1.1), dark, p.x, 0.04, p.y, -p.a + (rnd(i + br * 9) - 0.5) * 0.08); else put(g, new THREE.BoxGeometry(0.2, 0.09, 1.45), i % 2 ? wood : pale, p.x, 0.05 + high + rnd(i) * 0.015, p.y, -p.a); }
    if (rail) for (const z of [-0.34, 0.34]) run(pts, z, 0.12, 0.08, 0.06, iron);
    else if (id === 'boardwalk') for (const z of [-0.5, 0.5]) run(pts, z, 0.05, 0.1, 0.1, dark);
    else if (!br) for (const z of [-0.72, 0.72]) { run(pts, z, 0.85, 0.09, 0.09, dark); for (const i of [1, 7]) { const p = side(pts[i], z); put(g, new THREE.CylinderGeometry(0.06, 0.07, 1.5, 6), dark, p.x, 0.2, p.y); } }
  }
  return g;
}
/** APEX 4.10 – one hex of a broad deck: planks across the crossing, a rail where it goes down. */
function deckPiece(id: string, k: HexKey, deck: Deck, rnd: Rnd): THREE.Group {
  const g = new THREE.Group(), dark = std(0x5a3d22), wood = std(0x96693c), pale = std(0x8a5f36), high = id === 'boardwalk' ? 0.09 : 0, u = { x: Math.cos(deck.angle), y: Math.sin(deck.angle) }, v = { x: -u.y, y: u.x };
  for (const p of deckPlanks(k, deck.angle)) { const m = (p.from + p.to) / 2; put(g, new THREE.BoxGeometry(0.2, 0.09, p.to - p.from + 0.02), p.n % 2 ? wood : pale, u.x * p.s + v.x * m, 0.05 + high + rnd(p.n & 31) * 0.012, u.y * p.s + v.y * m, -deck.angle); }
  // the beams it rests on, one grid for the whole deck
  for (const z of [-0.5, 0.5]) put(g, new THREE.BoxGeometry(1.5, 0.12, 0.12), dark, v.x * z, -0.04 + high, v.y * z, -deck.angle);
  for (let d = 0; d < 6; d++) {
    if (deck.on.includes(d) || deck.bank.includes(d)) continue; const a = dirAngle(d), n = { x: Math.cos(a), y: Math.sin(a) }, e = { x: -n.y, y: n.x }, r = APOTHEM - 0.07;
    put(g, new THREE.BoxGeometry(1.06, 0.14, 0.1), dark, n.x * r, 0.02 + high, n.y * r, -(a + Math.PI / 2));
    if (id === 'boardwalk') continue;
    put(g, new THREE.BoxGeometry(1.04, 0.09, 0.09), dark, n.x * r, 0.85, n.y * r, -(a + Math.PI / 2)); put(g, new THREE.BoxGeometry(1, 0.05, 0.05), dark, n.x * r, 0.5, n.y * r, -(a + Math.PI / 2));
    for (const x of [-0.5, 0.5]) put(g, new THREE.CylinderGeometry(0.06, 0.07, 1.5, 6), dark, n.x * r + e.x * x, 0.2, n.y * r + e.y * x);
  }
  return g;
}
export function joinedProp(id: string, look: Look, k: HexKey, rnd: Rnd): THREE.Object3D | null {
  if (id === 'timberwall' || id === 'logwall') return woodRun(id, lean(look, k), rnd);
  if (id === 'bars') return barsRun(look, k);
  if (id === 'railing') return railingRun(look, k);
  if (id === 'celldoor') { const g = cellDoor(); g.rotation.y = -(linksOf(look, k).angle ?? 0); return g; }
  if (OPENINGS.includes(id) && propsReady()) { const g = opening(id, wallKind(look, k), rnd); g.rotation.y = -(linksOf(look, k).angle ?? 0); return g; }
  if (isThinWall(id, look, k)) return wallRun(look, k, rnd);
  // APEX 3.9 – rails, bridges and boardwalks lie on the line of the way, not on the zigzag of the hexes
  if (isWay(id) && id !== 'steppingstones') {
    const deck = deckOf(look, k); if (deck) return deckPiece(id, k, deck, rnd);
    const w = wayOf(look, k); if (!w) return id === 'bridge' || id === 'pier' ? wayPiece(id, { mid: { x: 0, y: 0 }, ends: [{ x: -APOTHEM, y: 0 }, { x: APOTHEM, y: 0 }], angle: 0 }, rnd) : null;
    const g = wayPiece(id, w, rnd), extra = id === 'minecart' ? 'minecartonly' : id === 'minebeam' ? 'minebeam' : null;
    if (extra) { const p = prop32(extra, rnd, { crowns: [], flames: [] }); if (p) { const at = wayPoints(w)[4]; p.position.set(at.x, 0, at.y); p.rotation.y = -at.a; g.add(p); } }
    return g;
  }
  // a canal has one kerb along its banks, not one round every hex
  if (id === 'canalwater') {
    const g = new THREE.Group(), m = std(0xa39a8a, { roughness: 1 });
    neighbors(parseKey(k)).forEach((n, d) => { const t = look(hexKey(n)); if (!t || /canalwater|bridge|deep|shallow|watergate/.test(t.id)) return; const a = dirAngle(d); put(g, new THREE.BoxGeometry(1.06, 0.26, 0.2), m, Math.cos(a) * 0.84, 0.06, Math.sin(a) * 0.84, -a + Math.PI / 2); });
    return g.children.length ? g : Object.assign(g, { userData: { empty: true } });
  }
  // passages and ways turned the right way; the model itself comes from the tile library
  if (['fencegate', 'hedgearch', 'watergate', 'steppingstones'].includes(id)) { const { angle: a } = linksOf(look, k); return a === null ? null : Object.assign(new THREE.Group(), { userData: { turn: -a } }); }
  if (!['fence', 'palisade', 'hedge', 'stonewall', 'door', 'gate'].includes(id)) return null;
  const { links, angle } = linksOf(look, k);
  const g = new THREE.Group();
  const dark = std(0x5a3d22), wood = std(0x96693c), stone = std(0xa89f90, { roughness: 1, flatShading: true });
  if (id === 'gate') { if (angle === null) return null; return Object.assign(g, { userData: { turn: -angle } }); }
  if (id === 'door') {
    const turn = new THREE.Group(); turn.rotation.y = -(angle ?? 0); g.add(turn);
    put(turn, arch(), masonry(), 0, 0, 0);
    for (let i = 0; i < 4; i++) put(turn, new THREE.BoxGeometry(0.5, 0.15, 0.96), std(0xb3a993, { roughness: 1 }), -0.78 + i * 0.52, WALL_H + 0.07, 0);
    // the leaf stands ajar: a door you can walk through
    const leaf = new THREE.Group(); leaf.position.set(-0.54, 0, 0); leaf.rotation.y = 0.55; turn.add(leaf);
    put(leaf, new THREE.BoxGeometry(1.0, 2.1, 0.1), wood, 0.5, 1.05, 0);
    for (const y of [0.45, 1.6]) put(leaf, new THREE.BoxGeometry(1.0, 0.12, 0.14), dark, 0.5, y, 0);
    put(leaf, new THREE.SphereGeometry(0.06, 6, 5), std(0xd8b25a, { metalness: 0.8 }), 0.86, 1.05, 0.1);
    put(turn, new THREE.BoxGeometry(1.1, 0.08, 1.3), std(0x9a9184, { roughness: 1 }), 0, 0.04, 0);
    return g;
  }
  const arms = links.length ? links.map(dirAngle) : [0, Math.PI];
  for (const [n, a] of arms.entries()) {
    const arm = new THREE.Group(); arm.rotation.y = -a; g.add(arm);
    const len = APOTHEM + 0.01, r = (i: number) => rnd(n * 13 + i);
    if (id === 'fence') { for (const y of [0.45, 0.9]) put(arm, new THREE.BoxGeometry(len, 0.09, 0.06), wood, len / 2, y + (r(y * 9) - 0.5) * 0.05, 0); put(arm, new THREE.BoxGeometry(0.12, 1.2, 0.12), dark, len * 0.55, 0.6, 0, r(1) * 0.3); }
    else if (id === 'palisade') for (let i = 0; i < 3; i++) { const x = 0.17 + i * 0.3, h = 2.9 + r(i) * 0.35; put(arm, new THREE.CylinderGeometry(0.155, 0.17, h, 7), i % 2 ? dark : std(0x6d4a2a), x, h / 2, 0); put(arm, new THREE.ConeGeometry(0.155, 0.34, 7), std(0xa87d4e), x, h + 0.17, 0); }
    else if (id === 'hedge') for (let i = 0; i < 3; i++) put(arm, new THREE.IcosahedronGeometry(0.5 + r(i) * 0.1, 1), std(i % 2 ? 0x3f6a30 : 0x4a7838, { flatShading: true }), 0.08 + i * 0.32, 0.55 + r(i + 4) * 0.35, (r(i + 8) - 0.5) * 0.16);
    else for (let i = 0; i < 6; i++) put(arm, new THREE.DodecahedronGeometry(0.2 + r(i) * 0.07, 0), i % 3 ? stone : std(0x8b8274, { roughness: 1, flatShading: true }), 0.1 + (i % 3) * 0.3, i >= 3 ? 0.5 : 0.18, (r(i + 9) - 0.5) * 0.14, r(i + 3) * 3, r(i + 5));
  }
  if (id === 'fence') put(g, new THREE.BoxGeometry(0.13, 1.25, 0.13), dark, 0, 0.62, 0);
  return g;
}

/** Small things that make edges look grown instead of cut: ivy, flowers, stones (medium quality and up). */
export function edgeDetails(id: string, look: Look, k: HexKey, rnd: Rnd): THREE.Object3D | null {
  if (isThinWall(id, look, k) && id !== 'door') return null; // drawn with the wall itself
  if (id === 'wall') {
    const g = new THREE.Group();
    // a low coping towards open ground, ivy where it stands in the green
    for (const d of beside(look, k, (n) => !isWall(n) && n !== 'door' && n !== 'gate')) {
      const side = new THREE.Group(); side.rotation.y = -dirAngle(d); g.add(side);
      put(side, new THREE.BoxGeometry(0.16, 0.16, 1.0), std(0x9a9082, { roughness: 1 }), APOTHEM - 0.03, WALL_H + 0.06, 0);
    }
    for (const d of beside(look, k, isGreen)) {
      if (rnd(d + 50) < 0.4) continue;
      const side = new THREE.Group(); side.rotation.y = -dirAngle(d); g.add(side);
      const tall = 1.2 + rnd(d + 60) * 1.9;
      for (let i = 0; i < 7; i++) put(side, new THREE.IcosahedronGeometry(0.12 + rnd(i + d * 7) * 0.1, 0), std(i % 2 ? 0x4c7434 : 0x5f8a40, { flatShading: true }), APOTHEM + 0.03, (i / 6) * tall + 0.1, (rnd(i + d * 9 + 30) - 0.5) * 0.7 * (1.2 - i / 8));
    }
    return g.children.length ? g : null;
  }
  if (!isPath(id)) return null;
  const g = new THREE.Group();
  for (const d of beside(look, k, isGreen)) {
    const side = new THREE.Group(); side.rotation.y = -dirAngle(d); g.add(side);
    const x = APOTHEM - 0.06;
    for (let i = 0; i < 2; i++) if (rnd(d * 5 + i) > 0.35) put(side, new THREE.DodecahedronGeometry(0.07 + rnd(i + d) * 0.07, 0), std(0xb3a994, { roughness: 1, flatShading: true }), x + (rnd(i + d * 3) - 0.5) * 0.16, 0.04, (rnd(i + d * 4 + 9) - 0.5) * 0.9, rnd(i) * 3);
    if (rnd(d + 90) > 0.55) { const tint = [0xf4e6a0, 0xe9a7bb, 0xf6f1e6][Math.floor(rnd(d + 91) * 3)]; for (let i = 0; i < 3; i++) { const z = (rnd(d + i + 95) - 0.5) * 0.7; put(side, new THREE.CylinderGeometry(0.012, 0.012, 0.22, 3), std(0x5c7d38), x + 0.05, 0.11, z); put(side, new THREE.IcosahedronGeometry(0.05, 0), std(tint), x + 0.05, 0.25, z); } }
  }
  return g.children.length ? g : null;
}
