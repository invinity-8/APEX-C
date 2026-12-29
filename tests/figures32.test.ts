/** APEX 3.2 – the moving figures: file, clean cuts, every look, movements; houses, smooth borders and plants. */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BONES, parseRig, rigData, setRigData } from '../src/components/map/figureRig';
import { buildLowPoly } from '../src/components/map/lowpoly';
import { FIGURE_PRESETS, lookFromPreset } from '../src/game/figure';
import { clusters, outline, toWall } from '../src/components/map/houses3d';
import { buildTerrain, type TerrainCell } from '../src/components/map/terrain3d';
import { hexKey, hexesInRange, type HexKey } from '../src/game/hex';

beforeAll(() => { const b = readFileSync('public/models/figures.bin'); setRigData(parseRig(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer)); });

describe('moving figures', () => {
  it('the file holds two bodies, 22 bones and every movement the map uses', () => {
    const r = rigData()!;
    expect(r.parents).toHaveLength(BONES.length);
    for (const b of [r.bodies.male, r.bodies.female]) { const n = b.position.length / 3; expect(b.weights.length).toBe(n * 4); expect(Math.max(...b.index)).toBeLessThan(n); }
    for (const c of ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sword_Idle', 'Sword_Regular_A', 'Bow_Shoot', 'Spell_Simple_Shoot', 'Hit_Chest', 'Death01', 'Death02', 'Crouch_Fwd_Loop', 'Zombie_Walk_Fwd_Loop', 'Idle_Shield_Loop']) expect(r.clips[c]?.frames, c).toBeGreaterThan(2);
  });
  // in slices: every preset is built, but no single test takes long
  it.each([0, 1, 2, 3, 4, 5, 6, 7])('every preset builds: skinned, finite, a sensible height, feet on the ground – and moves (%i/8)', (part) => {
    for (const p of FIGURE_PRESETS.filter((_, i) => i % 8 === part)) {
      const f = buildLowPoly(lookFromPreset(p, 3), 5);
      if (p.look.body === 'skeleton') { expect(f.mover).toBeUndefined(); continue; }
      expect(f.mover, p.id).toBeTruthy();
      expect(f.height, p.id).toBeGreaterThan(0.9); expect(f.height, p.id).toBeLessThan(3.6);
      let meshes = 0; const box = new THREE.Box3(), v = new THREE.Vector3();
      f.group.updateMatrixWorld(true);
      f.group.traverse((o) => { const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; meshes++; const w = m.geometry.getAttribute('skinWeight'); for (let i = 0; i < w.count; i += 97) { expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i), p.id).toBeCloseTo(1, 1); m.getVertexPosition(i, v); expect(Number.isFinite(v.x + v.y + v.z), p.id).toBe(true); box.expandByPoint(v.applyMatrix4(m.matrixWorld)); } });
      expect(meshes, p.id).toBeGreaterThan(2); expect(meshes, p.id).toBeLessThan(26);
      expect(box.min.y, p.id).toBeGreaterThan(-0.35);
    }
  });
  it('plays a strike once and returns to its loop; a fall stays down', () => {
    const f = buildLowPoly(lookFromPreset(FIGURE_PRESETS[0], 3)), m = f.mover!;
    m.play('Sword_Regular_A'); expect(m.playing).toBe(true);
    for (let i = 0; i < 80; i++) m.update(0.05);
    expect(m.playing).toBe(false);
    m.play('Death01', { hold: true }); for (let i = 0; i < 120; i++) m.update(0.05);
    expect(m.playing).toBe(true);
  });
});

describe('land and houses', () => {
  const row = (n: number): HexKey[] => Array.from({ length: n }, (_, q) => `${q},0` as HexKey);
  it('a row of hexes becomes a house with two long straight walls', () => {
    const [loop] = outline(row(4));
    const lens = loop.map((p, i) => { const q = loop[(i + 1) % loop.length]; return Math.hypot(q.x - p.x, q.z - p.z); });
    expect(lens.filter((l) => l > 4)).toHaveLength(2);
    // the ridge runs through the middle of every hex
    expect(toWall({ x: Math.sqrt(3), z: 0 }, [loop])).toBeCloseTo(0.75, 1);
  });
  it('keeps separate houses apart', () => { expect(clusters(['0,0', '1,0', '5,0'] as HexKey[], () => true).map((g) => g.length)).toEqual([2, 1]); });
  it('the border of a path is straight where the hexes are in a row', () => {
    const cells = new Map<HexKey, TerrainCell>();
    for (const h of hexesInRange({ q: 0, r: 0 }, 4)) cells.set(hexKey(h), { top: 1, family: h.r > 0 ? 'earth' : 'grass', color: new THREE.Color(1, 1, 1), kind: h.r > 0 ? 'a' : 'b', rank: h.r > 0 ? 2 : 3 });
    const t = buildTerrain(cells, 2, () => new THREE.MeshBasicMaterial(), () => new THREE.MeshBasicMaterial());
    const z = ['0,1', '1,1', '-1,1'].flatMap((k) => t.corners(k as HexKey)).filter((c) => c.z < 1).map((c) => c.z);
    expect(Math.max(...z) - Math.min(...z)).toBeLessThan(1e-6);
    expect([...t.meshes.keys()]).toContain('grass:fringe');
  });
});

it('an overloaded device is noticed, a pause is not', async () => {
  const { Overload } = await import('../src/components/map/HexScene3D');
  const a = new Overload(); let hit = 0; for (let i = 0; i < 40; i++) if (a.frame(16)) hit++; a.frame(4000); expect(hit).toBe(0);
  for (let i = 0; i < 30; i++) if (a.frame(120)) hit++; expect(hit).toBe(1);
});
