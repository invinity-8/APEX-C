/** APEX 3.3 – tiles, houses, area filling, families, groups and faces. */
import { TILES36 } from '../src/campaign/tiles36';
import { TILES43 } from '../src/campaign/tiles43';
import { describe, expect, it } from 'vitest';
import { TILESETS, encodeTiles, decodeTiles } from '../src/campaign/hexScene';
import { FILL_THEMES, fillArea } from '../src/campaign/fill';
import { STRUCTURES, placeStructure, structureReach } from '../src/campaign/structures';
import { findBuildings, roofsSeen } from '../src/campaign/rooms';
import { FAMILIES, familyOf, suggestGroup } from '../src/game/families';
import { BUILTIN_GROUPS, groupTemplates, singleGroup } from '../src/game/groups';
import { bestiary, BUILTIN_BESTIARY } from '../src/game/bestiary';
import { DEFAULT_LOOK, FACES, faceOf, parseLook } from '../src/game/figure';
import { ORIGIN, hexKey, hexesInRange, neighbors, parseKey } from '../src/game/hex';
import { battleSetup } from './battleSetup';

const ids = new Set(TILESETS.battle.map((t) => t.id)), cost = new Map(TILESETS.battle.map((t) => [t.id, t.cost]));
const reached = (keys: Set<string>, from: string, open: (k: string) => boolean) => { const seen = new Set([from]), q = [from]; while (q.length) for (const n of neighbors(parseKey(q.pop()!)).map(hexKey)) if (keys.has(n) && !seen.has(n) && open(n)) { seen.add(n); q.push(n); } return seen; };

describe('tiles', () => {
  it('ids and codes are unique; saved maps read the same (codes only ever grow at the end)', () => {
    expect(ids.size).toBe(TILESETS.battle.length); expect(new Set(TILESETS.battle.map((t) => t.code)).size).toBe(ids.size);
    const late = TILESETS.battle.filter((t) => t.code.charCodeAt(0) >= 0x100); expect(late.map((t) => t.code.charCodeAt(0))).toEqual(late.map((_, i) => 0x100 + i));
    expect(late.slice(-34 - TILES36.length - TILES43.length, -30 - TILES36.length - TILES43.length).map((t) => t.id)).toEqual(['youngtree', 'youngpine', 'giantoak', 'giantpine']); expect(late[72].id).toMatchInlineSnapshot(`"timberwall"`);
  });
});
describe('houses', () => {
  it('every structure uses known tiles, has a way in, and every room can be reached', () => {
    for (const s of STRUCTURES) for (const turn of [0, 1]) {
      const { keys, hex } = placeStructure(encodeTiles(Math.ceil(structureReach(s)) + 4, 'battle', () => 'grass'), s, hexKey(ORIGIN), turn, 3), map = decodeTiles(hex), all = new Set(map.keys());
      expect(keys.length, s.id).toBeGreaterThan(3); for (const k of keys) expect(ids.has(map.get(k)!.id), s.id).toBe(true);
      const edge = [...all].at(-1)!, got = reached(all, edge, (k) => cost.get(map.get(k)!.id) !== null);
      for (const b of findBuildings(map)) for (const r of b.rooms) expect(r.some((k) => got.has(k)), `${s.id} turn ${turn}: closed room`).toBe(true);
    }
  });
  it('a player who knows one wall gets the footprint of the roof, one who knows nothing gets nothing', () => {
    const { hex } = placeStructure(encodeTiles(12, 'battle', () => 'grass'), STRUCTURES.find((s) => s.id === 'tavern')!, hexKey(ORIGIN)), tiles = decodeTiles(hex), b = findBuildings(tiles)[0];
    expect(roofsSeen(tiles, () => false)).toEqual([]); expect(roofsSeen(tiles, () => true)).toEqual([]);
    const seen = roofsSeen(tiles, (k) => k === b.walls[0]); expect(seen).toHaveLength(1); expect(seen[0].every((x) => x.length === 3 && x.every((n) => typeof n === 'number'))).toBe(true);
  });
});
describe('filling an area', () => {
  it('every theme uses known tiles and creatures and leaves the room walkable', () => {
    const area = hexesInRange(ORIGIN, 4).map(hexKey), map = new Map(hexesInRange(ORIGIN, 5).map((h) => [hexKey(h), { id: area.includes(hexKey(h)) ? 'wood' : 'wall' }]));
    for (const t of FILL_THEMES) for (const seed of [1, 2]) {
      const out = fillArea(map, area, t, { seed, floor: true }), id = (k: string) => out.get(k) ?? map.get(k)!.id; for (const x of out.values()) expect(ids.has(x), `${t.id}: ${x}`).toBe(true);
      const open = area.filter((k) => cost.get(id(k)) !== null), got = reached(new Set(area), open[0], (k) => cost.get(id(k)) !== null); expect(got.size, t.id).toBe(open.length); expect(open.length, t.id).toBeGreaterThan(area.length * 0.3);
    }
  });
});
describe('enemy library', () => {
  it('every creature has a family; every group consists of known creatures; suggestions work', () => {
    const fam = new Set(FAMILIES.map((f) => f.id)), all = bestiary({}), known = new Set(all.map((b) => b.id)); expect(known.size).toBe(all.length);
    for (const b of BUILTIN_BESTIARY) { expect(fam.has(familyOf(b)), b.id).toBe(true); for (const id of groupTemplates(suggestGroup(b, BUILTIN_BESTIARY))) expect(known.has(id), id).toBe(true); }
    for (const g of BUILTIN_GROUPS) for (const id of groupTemplates(g)) expect(known.has(id), `${g.id}: ${id}`).toBe(true);
    expect(groupTemplates(singleGroup('one-wolf', BUILTIN_BESTIARY, 3)!)).toEqual(['wolf', 'wolf', 'wolf']); expect(singleGroup('one-nothing', BUILTIN_BESTIARY)).toBeNull();
  });
  it('the GM places a group on the live map, players may not', async () => {
    const b = await battleSetup('c0000000-0000-4000-8000-000000000351'), me = await b.place(), body = { action: 'encounter', op: 'placeGroup', groupId: 'one-wolf', count: 2, x: me.x, y: me.y };
    expect((await b.turn(body)).status).toBeGreaterThanOrEqual(400); expect(b.st().sceneEnemies?.[b.scene.id] ?? []).toHaveLength(0);
    const r = await b.turn(body, 'gm'); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(b.st().sceneEnemies?.[b.scene.id]?.every((e) => e.templateId === 'wolf')).toBe(true);
  });
});
describe('faces', () => {
  it('a chosen face stays, nonsense is dropped, everyone else gets a steady one', () => {
    expect(parseLook({ ...DEFAULT_LOOK, faceNo: 7 })?.faceNo).toBe(7); expect(parseLook({ ...DEFAULT_LOOK, faceNo: 999 })?.faceNo).not.toBe(999);
    const f = faceOf(DEFAULT_LOOK); expect(f).toBeGreaterThanOrEqual(1); expect(f).toBeLessThanOrEqual(FACES); expect(faceOf({ ...DEFAULT_LOOK })).toBe(f);
  });
});
