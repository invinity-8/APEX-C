/**
 * APEX 2.5 – smooth hex terrain for the 3D map (inspired by hex strategy games): instead of flat-topped columns
 * with 90° steps, the ground is one continuous surface. Every hex keeps its own height at its centre (figures and
 * props stand there), but its corners take the average height of the walkable neighbours sharing them, so slopes
 * flow from hex to hex. Where neighbours are not connected – cliffs (more than one 5-ft level), walls, the map's
 * outer edge – the surface breaks and a rock wall drops to the lower side. Meadows get a gentle wave.
 *
 * Purely visual: the rules keep using each hex's height (see hexScene.ts stepCost / heightLookup).
 */
import * as THREE from 'three';
import { parseKey, type HexKey } from '../../game/hex';
import { HEX_SIZE, center } from './geometry';
import { buildCliffs, type CliffStyle, type Face } from './cliffs3d';

export interface TerrainCell {
  /** World y of the hex's surface at its centre. */
  top: number;
  /** Surface family (texture / material group). */
  family: string;
  color: THREE.Color;
  /** Not blended with any neighbour (walls, pits): straight sides all round. */
  apart?: boolean;
  /** Gentle waves on the surface (meadows, earth). */
  wavy?: boolean;
  /** APEX 3.2 – kind of ground: borders between kinds run smoothly instead of along the hexes ('path', 'water', 'green' …). */
  kind?: string;
  /** APEX 3.2 – living ground creeps over the edge of a lower rank (grass over a path). 0 = never. */
  rank?: number;
  /** APEX 3.5 – what the drops at this hex are made of (cliffs3d.ts), and whether its turf hangs over the rim. */
  cliff?: CliffStyle;
  turf?: boolean;
  /** APEX 3.6 – open air: what stands next to it is an island hanging in the sky. */
  air?: boolean;
}

const cornerOffset = (i: number) => { const a = (Math.PI / 180) * (60 * i - 30); return { x: Math.cos(a), z: Math.sin(a) }; };
const worldOf = (k: HexKey) => { const c = center(parseKey(k)); return { x: c.x / HEX_SIZE, z: c.y / HEX_SIZE }; };
/** A border along hexes zigzags; pulling every corner a quarter towards the odd one out makes it run straight. */
const PULL = 0.25;
const wobble = (x: number, z: number) => Math.sin(x * 2.3 + z * 1.1) * 0.5 + Math.sin(x * 0.9 - z * 2.7 + 2) * 0.5;
const posKey = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;

export interface Terrain {
  /** Surface meshes per family, plus `walls`. */
  meshes: Map<string, THREE.Mesh>;
  /** APEX 3.2 – where the corners of a hex really are (borders are smoothed), with the heights there. */
  corners: (k: HexKey) => Array<{ x: number; z: number; y: number }>;
  /** World y of the surface at a point inside hex `k` (dx, dz relative to its centre). */
  surfaceY: (k: HexKey, dx: number, dz: number) => number;
}

/**
 * Builds the surfaces. `connectStep`: the largest height difference (world units) still blended (one level).
 * `materials(family)` gives the material per family; `cliffMaterial(part)` the cliff faces and their turf.
 */
export function buildTerrain(cells: Map<HexKey, TerrainCell>, connectStep: number, materials: (family: string) => THREE.Material, cliffMaterial: (part: string) => THREE.Material, floorY = 0, fine = true): Terrain {
  // which hexes share each corner position
  const share = new Map<string, HexKey[]>();
  const cornerKeys = new Map<HexKey, string[]>();
  for (const [k] of cells) {
    const w = worldOf(k);
    const keys: string[] = [];
    for (let i = 0; i < 6; i++) { const o = cornerOffset(i); const pk = posKey(w.x + o.x, w.z + o.z); keys.push(pk); const l = share.get(pk); if (l) l.push(k); else share.set(pk, [k]); }
    cornerKeys.set(k, keys);
  }
  // APEX 3.2 – smooth borders between kinds of ground
  const moved = new Map<string, { x: number; z: number }>();
  for (const [pk, list] of share) {
    if (list.length !== 3) continue;
    const kinds = list.map((k) => cells.get(k)!.kind ?? '');
    const odd = kinds[0] === kinds[1] ? 2 : kinds[0] === kinds[2] ? 1 : kinds[1] === kinds[2] ? 0 : -1;
    if (odd < 0 || (kinds[0] === kinds[1] && kinds[1] === kinds[2])) continue;
    const hex = worldOf(list[odd]), other = worldOf(list[(odd + 1) % 3]), third = worldOf(list[(odd + 2) % 3]);
    const cx = (hex.x + other.x + third.x) / 3, cz = (hex.z + other.z + third.z) / 3;
    const natural = kinds.every((x) => x === 'green' || x === 'path' || x === 'water' || x === 'sand');
    const k = PULL + (natural ? wobble(cx, cz) * 0.09 : 0);
    moved.set(pk, { x: (hex.x - cx) * k, z: (hex.z - cz) * k });
  }
  const at = (k: HexKey, i: number) => { const w = worldOf(k), o = cornerOffset(i), m = moved.get(cornerKeys.get(k)![i]); return { x: w.x + o.x + (m?.x ?? 0), z: w.z + o.z + (m?.z ?? 0) }; };
  const connected = (a: TerrainCell, b: TerrainCell) => !a.apart && !b.apart && Math.abs(a.top - b.top) <= connectStep + 1e-6;
  /** Height of hex k's corner i: the mean of k and the connected hexes sharing that corner. */
  const cornerH = new Map<HexKey, number[]>();
  const cornerCol = new Map<HexKey, THREE.Color[]>();
  // the hexes at a corner fall into groups of (transitively) connected hexes; each group shares one height, so
  // connected neighbours always meet without a crack
  const groupOf = new Map<string, Map<HexKey, HexKey[]>>();
  for (const [pk, list] of share) {
    const parent = new Map(list.map((x) => [x, x]));
    const find = (x: HexKey): HexKey => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; return r; };
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (connected(cells.get(list[i])!, cells.get(list[j])!)) parent.set(find(list[i]), find(list[j]));
    const groups = new Map<HexKey, HexKey[]>();
    for (const x of list) { const r = find(x); groups.set(r, [...(groups.get(r) ?? []), x]); }
    const byHex = new Map<HexKey, HexKey[]>();
    for (const g of groups.values()) for (const x of g) byHex.set(x, g);
    groupOf.set(pk, byHex);
  }
  for (const [k, c] of cells) {
    const hs: number[] = [], cs: THREE.Color[] = [];
    for (const pk of cornerKeys.get(k)!) {
      const g = groupOf.get(pk)!.get(k)!;
      let sum = 0;
      const col = new THREE.Color(0, 0, 0); let cn = 0;
      for (const o of g) { const oc = cells.get(o)!; sum += oc.top; if (oc.family === c.family) { col.add(oc.color); cn++; } }
      hs.push(sum / g.length); cs.push(col.multiplyScalar(1 / Math.max(1, cn)));
    }
    cornerH.set(k, hs); cornerCol.set(k, cs);
  }
  const wave = (x: number, z: number) => Math.sin(x * 1.7 + z * 0.6) * 0.045 + Math.sin(x * 0.55 - z * 1.9 + 1.3) * 0.04 + Math.sin((x + z) * 3.1) * 0.015;

  // ---- surfaces per family: centre, an inner ring and the 6 shared corners (smooth normals across hexes)
  type Buf = { pos: number[]; col: number[]; idx: number[]; shared: Map<string, number> };
  const bufs = new Map<string, Buf>();
  const buf = (f: string) => { let b = bufs.get(f); if (!b) { b = { pos: [], col: [], idx: [], shared: new Map() }; bufs.set(f, b); } return b; };
  const vert = (b: Buf, x: number, y: number, z: number, c: THREE.Color, key?: string) => {
    if (key) { const hit = b.shared.get(key); if (hit !== undefined) return hit; }
    const i = b.pos.length / 3;
    b.pos.push(x, y, z); b.col.push(c.r, c.g, c.b);
    if (key) b.shared.set(key, i);
    return i;
  };
  for (const [k, c] of cells) {
    const b = buf(c.family);
    const w = worldOf(k);
    const hs = cornerH.get(k)!, cs = cornerCol.get(k)!;
    const wv = c.wavy ? wave : () => 0;
    const ci = vert(b, w.x, c.top + wv(w.x, w.z) * 0.6, w.z, c.color);
    const inner: number[] = [], outer: number[] = [];
    for (let i = 0; i < 6; i++) {
      const o = at(k, i);
      // corners are shared within a family only when their heights agree (cliffs keep separate vertices)
      const ck = `${cornerKeys.get(k)![i]}@${hs[i].toFixed(3)}`;
      outer.push(vert(b, o.x, hs[i], o.z, cs[i], ck));
      const ix = w.x + (o.x - w.x) * 0.55, iz = w.z + (o.z - w.z) * 0.55;
      inner.push(vert(b, ix, c.top + (hs[i] - c.top) * 0.42 + wv(ix, iz), iz, c.color.clone().lerp(cs[i], 0.35)));
    }
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      b.idx.push(ci, inner[j], inner[i]);
      b.idx.push(inner[i], inner[j], outer[i]);
      b.idx.push(inner[j], outer[j], outer[i]);
    }
  }
  const meshes = new Map<string, THREE.Mesh>();
  for (const [f, b] of bufs) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.setIndex(b.idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, materials(f));
    m.receiveShadow = true;
    meshes.set(f, m);
  }

  // ---- walls: where a hex is not connected to the lower neighbour across an edge (or the edge of the land)
  const faces: Face[] = [], turnAt = new Map<string, { x: number; z: number }>();
  const edgeOwner = new Map<string, HexKey[]>();
  for (const [k] of cells) { const ck = cornerKeys.get(k)!; for (let i = 0; i < 6; i++) { const e = [ck[i], ck[(i + 1) % 6]].sort().join('|'); const l = edgeOwner.get(e); if (l) l.push(k); else edgeOwner.set(e, [k]); } }
  const quad = (c: TerrainCell, ca: string, cb: string, ax: number, az: number, ay1: number, ay0: number, bx: number, bz: number, by1: number, by0: number, low?: TerrainCell) => {
    if (ay1 - ay0 < 0.01 && by1 - by0 < 0.01) return;
    // outward: to the right of a → b
    const len = Math.hypot(bx - ax, bz - az) || 1, n = { x: (bz - az) / len, z: -(bx - ax) / len };
    for (const e of [ca, cb]) { const t = turnAt.get(e) ?? { x: 0, z: 0 }; t.x += n.x; t.z += n.z; turnAt.set(e, t); }
    faces.push({ a: { x: ax, z: az }, b: { x: bx, z: bz }, aTop: ay1, bTop: by1, aLow: ay0, bLow: by0, style: c.cliff ?? 'rock', cap: c.color, soft: !!c.turf, na: { x: n.x, z: n.z }, nb: { x: n.x, z: n.z }, ...(low?.air ? { hang: true } : {}) });
    ends.push([ca, cb]);
  };
  const ends: Array<[string, string]> = [];
  for (const [k, c] of cells) {
    const ck = cornerKeys.get(k)!, hs = cornerH.get(k)!;
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      const e = [ck[i], ck[j]].sort().join('|');
      const other = edgeOwner.get(e)!.find((o) => o !== k);
      const oa = at(k, i), ob = at(k, j), ax = oa.x, az = oa.z, bx = ob.x, bz = ob.z;
      if (!other) { quad(c, ck[i], ck[j], ax, az, hs[i], floorY, bx, bz, hs[j], floorY); continue; }
      const oc = cells.get(other)!;
      if (connected(c, oc)) continue;
      // only the higher side builds the wall, down to the lower side's corners at the same places
      if (oc.top > c.top) continue;
      const ohs = cornerH.get(other)!, ock = cornerKeys.get(other)!;
      const lo = (pk: string) => ohs[ock.indexOf(pk)];
      quad(c, ck[i], ck[j], ax, az, hs[i], Math.min(hs[i], lo(ck[i])), bx, bz, hs[j], Math.min(hs[j], lo(ck[j])), oc);
    }
  }
  // around a corner the faces share one direction, so they meet without a gap
  faces.forEach((f, i) => { const turn = (key: string, own: { x: number; z: number }) => { const t = turnAt.get(key)!, l = Math.hypot(t.x, t.z); return l > 0.3 ? { x: t.x / l, z: t.z / l } : own; }; f.na = turn(ends[i][0], f.na); f.nb = turn(ends[i][1], f.nb); });
  const starts = new Map<string, { x: number; z: number }>(), stops = new Map<string, { x: number; z: number }>();
  faces.forEach((f, i) => { const len = Math.hypot(f.b.x - f.a.x, f.b.z - f.a.z) || 1, n = { x: (f.b.z - f.a.z) / len, z: -(f.b.x - f.a.x) / len }; starts.set(ends[i][0], n); stops.set(ends[i][1], n); });
  const push = (key: string) => { const n1 = stops.get(key), n2 = starts.get(key); if (!n1 || !n2) return 0; const turn = n1.x * n2.z - n1.z * n2.x; return turn > 0.2 ? -0.17 : turn < -0.2 ? 0.3 : 0; };
  faces.forEach((f, i) => { if (f.hang) return; f.pa = push(ends[i][0]); f.pb = push(ends[i][1]); });
  for (const [part, g] of buildCliffs(faces, fine)) { const m = new THREE.Mesh(g, cliffMaterial(part)); m.castShadow = true; m.receiveShadow = true; meshes.set(`cliff:${part}`, m); }

  // ---- APEX 3.2: fringes – grass creeps over the edge of a path, earth over flagstones: a strip that fades out
  const fr = new Map<string, { pos: number[]; col: number[]; idx: number[] }>();
  for (const [k, c] of cells) for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6, ck = cornerKeys.get(k)!, e = [ck[i], ck[j]].sort().join('|'), other = edgeOwner.get(e)?.find((o) => o !== k);
    const oc = other ? cells.get(other)! : null;
    if (!oc || !(oc.rank ?? 0) || (oc.rank ?? 0) <= (c.rank ?? 0) || !(c.rank ?? 0) || oc.family === c.family || !connected(c, oc)) continue;
    // on hex k (lower rank), along its edge with the living ground: full at the edge, gone further in
    const f = fr.get(oc.family) ?? { pos: [], col: [], idx: [] }; fr.set(oc.family, f);
    const hs = cornerH.get(k)!, w = worldOf(k), a = at(k, i), b = at(k, j), deep = 0.42, lift = 0.012, n = f.pos.length / 3;
    const inner = (p: { x: number; z: number }, h: number) => { const x = p.x + (w.x - p.x) * deep, z = p.z + (w.z - p.z) * deep; const wv = c.wavy ? wave(x, z) * 0.7 : 0; f.pos.push(x, h + (c.top - h) * deep + wv + lift * 2, z); };
    f.pos.push(a.x, hs[i] + lift, a.z, b.x, hs[j] + lift, b.z); inner(b, hs[j]); inner(a, hs[i]);
    // where the border turns away from this hex the strip narrows to a point
    const full = (corner: number) => { const others = share.get(ck[corner])!.filter((x) => x !== k); return others.every((x) => (cells.get(x)!.rank ?? 0) > (c.rank ?? 0)) ? 1 : 0.62; };
    for (const al of [full(i), full(j), 0, 0]) f.col.push(oc.color.r, oc.color.g, oc.color.b, al);
    f.idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
  }
  for (const [fam, f] of fr) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(f.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(f.col, 4)); g.setIndex(f.idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, materials(`${fam}:fringe`)); m.receiveShadow = true; m.renderOrder = 1; meshes.set(`${fam}:fringe`, m);
  }
  const corners = (k: HexKey) => Array.from({ length: 6 }, (_, i) => ({ ...at(k, i), y: cornerH.get(k)![i] }));

  const surfaceY = (k: HexKey, dx: number, dz: number) => {
    const c = cells.get(k);
    if (!c) return 0;
    const hs = cornerH.get(k)!;
    const r = Math.min(1, Math.hypot(dx, dz) / 0.866);
    let a = (Math.atan2(dz, dx) * 180) / Math.PI + 30; a = ((a % 360) + 360) % 360;
    const i = Math.floor(a / 60) % 6, t = (a - i * 60) / 60;
    const edge = hs[i] + (hs[(i + 1) % 6] - hs[i]) * t;
    return c.top + (edge - c.top) * r;
  };
  return { meshes, surfaceY, corners };
}
