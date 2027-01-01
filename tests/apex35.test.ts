/** APEX 3.5 – growing maps, faces of cliffs, salvage, milder armour, item pictures, new lands. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { extendMap, ringsOut } from '../src/campaign/extend';
import { PRESETS, TILESETS, decodeTiles, encodeTiles, generateBattleScene, heightLookup, hexAt, hexCentre, hexSceneMap, passable, setHeights, validHexData } from '../src/campaign/hexScene';
import { LAYOUTS35 } from '../src/campaign/layouts35';
import { TILES35 } from '../src/campaign/tiles35';
import { emptyMap, parseMap } from '../src/campaign/maps';
import { bulge, buildCliffs, CLIFF, cliffStyle } from '../src/components/map/cliffs3d';
import { frameInner } from '../src/components/map/frame3d';
import { itemArt } from '../src/components/items/itemArt';
import { createDemoState } from '../src/data/demo';
import { executeCommand, type Command } from '../src/game/commands';
import { ORIGIN, distance, hexKey, hexesInRange, parseKey } from '../src/game/hex';
import { BASE_ITEMS, baseItem } from '../src/game/items/bases';
import { combinePieces, pieceDefence, PIECE_SLOTS } from '../src/game/items/armour';
import type { GameState, Item } from '../src/game/types';
import { shiftScene } from '../src/server/sceneExtend';

const board = (r: number, id: (q: number, r: number) => string) => hexSceneMap(emptyMap('battle'), encodeTiles(r, 'battle', (h) => id(h.q, h.r) as never));

describe('a map that grows', () => {
  const m = { ...board(6, (q) => (q === 0 ? 'dirt' : 'grass')) }, g = extendMap({ ...m, hex: setHeights(m.hex!, [hexKey({ q: 3, r: 0 })], () => 2) }, 5, 7)!;
  it('keeps every old hex, its height and what stands on it', () => {
    expect(g.map.hex!.radius).toBe(11); expect(validHexData(g.map.hex)).toBe(true); expect(parseMap(g.map)).toBeTruthy();
    const was = decodeTiles(m.hex!), now = decodeTiles(g.map.hex!); for (const [k, t] of was) expect(now.get(k)!.id).toBe(t.id);
    expect(heightLookup(g.map)('3,0')).toBe(2);
    const p = hexCentre(m, { q: 2, r: -1 }); expect(hexAt(g.map, { x: p.x + g.dx, y: p.y + g.dy })).toEqual({ q: 2, r: -1 });
  });
  it('goes on in the style of the edge: the road runs on, meadow stays meadow', () => {
    const now = decodeTiles(g.map.hex!), out = hexesInRange(ORIGIN, 11).filter((h) => distance(h, ORIGIN) > 6); expect(out.every((h) => ['grass', 'dirt'].includes(now.get(hexKey(h))!.id))).toBe(true);
    for (const ring of [7, 9, 11]) expect(out.filter((h) => distance(h, ORIGIN) === ring && now.get(hexKey(h))!.id === 'dirt').length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(extendMap(m, 5, 7))).toBe(JSON.stringify(extendMap(m, 5, 7)));
  });
  it('works for every layout, up to the largest map', () => { for (const p of PRESETS.battle) { const d = hexSceneMap(emptyMap('battle'), generateBattleScene(p.id, 8, 3)), e = extendMap(d, 5, 3)!; expect(validHexData(e.map.hex), p.id).toBe(true); } expect(extendMap(board(40, () => 'grass'), 5, 1)).toBeNull(); });
  it('knows what is off the map, and moves everything of this scene only', () => {
    expect(ringsOut(m, hexCentre(m, { q: 0, r: 6 }))).toBe(0); expect(ringsOut(m, hexCentre(m, { q: 0, r: 9 }))).toBe(3);
    const s = { sceneEnemies: { a: [{ id: 'e', x: 10, y: 20 }], b: [{ id: 'f', x: 1, y: 1 }] }, sceneUndo: { a: [1] } } as unknown as GameState, n = shiftScene(s, 'a', 5, 7);
    expect(n.sceneEnemies!.a[0]).toMatchObject({ x: 15, y: 27 }); expect(n.sceneEnemies!.b[0]).toMatchObject({ x: 1, y: 1 }); expect(n.sceneUndo!.a).toBeUndefined(); expect(s.sceneEnemies!.a[0].x).toBe(10);
  });
});

describe('cliffs and frame', () => {
  const T = new Map(TILESETS.battle.map((t) => [t.id, t]));
  it('the face follows what lies around', () => {
    const all = (id: string) => () => T.get(id as never); expect(cliffStyle('0,0', all('snow'), 'plains', 2)).toBe('ice'); expect(cliffStyle('0,0', all('stone'), 'plains', 2)).toBe('rock'); expect(cliffStyle('0,0', all('wood'), 'town', 2)).toBe('masonry');
    expect(cliffStyle('0,0', all('grass'), 'plains', 1.5)).toBe('earth'); expect(cliffStyle('0,0', all('grass'), 'plains', 4)).toBe('rock'); expect(cliffStyle('0,0', all('redsand'), 'redrock', 2)).toBe('red');
  });
  it('has structure, stays near its plane, and neighbours meet', () => {
    const f = (x0: number, x1: number) => ({ a: { x: x0, z: 0 }, b: { x: x1, z: 0 }, aTop: 3, bTop: 3, aLow: 0, bLow: 0, style: 'rock' as const, cap: new THREE.Color('#5a7a3a'), soft: true, na: { x: 0, z: -1 }, nb: { x: 0, z: -1 } });
    const g = buildCliffs([f(0, 1), f(1, 2)], true); expect([...g.keys()].sort()).toEqual(['rock', 'turf']); const p = g.get('rock')!.attributes.position; let depth = 0; for (let i = 0; i < p.count; i++) { expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true); depth = Math.max(depth, Math.abs(p.getZ(i))); }
    expect(depth).toBeGreaterThan(0.08); expect(depth).toBeLessThan(0.9); expect(bulge(CLIFF.rock, 1, 1, 0)).toBe(bulge(CLIFF.rock, 1, 1, 0));
  });
  it('the frame lies outside every hex', () => { for (const r of [4, 9, 40]) expect(frameInner(r)).toBeGreaterThanOrEqual(1.5 * r + 1); });
});

describe('lands, armour, salvage, pictures', () => {
  it('twelve new lands: valid, varied, with room to stand; every new tile is used or paintable', () => {
    expect(new Set(TILESETS.battle.map((t) => t.code)).size).toBe(TILESETS.battle.length); expect(TILES35.length).toBe(30);
    for (const l of LAYOUTS35) for (const seed of [1, 42]) { const d = generateBattleScene(l.id, 10, seed), m = hexSceneMap(emptyMap('battle'), d), ids = new Set([...decodeTiles(d).values()].map((t) => t.id)); expect(validHexData(d), l.id).toBe(true); expect(ids.size, l.id).toBeGreaterThan(3); expect([...decodeTiles(d).keys()].filter((k) => passable(m, parseKey(k))).length, l.id).toBeGreaterThan(40); }
  });
  it('a full set gives 16 · 17 · 18 as armour and 15 · 16 · 18 as evasion; shoulders (3.8) are one point on top', () => {
    const ac = (type: 'heavy' | 'light', drop: number, dex: number, shoulders = false) => combinePieces((shoulders ? PIECE_SLOTS : PIECE_SLOTS.filter((x) => x !== 'shoulders')).map((slot) => ({ slot, defence: pieceDefence(slot, type, drop) })), dex).ac;
    expect([1, 8, 16].map((d) => ac('heavy', d, 0))).toEqual([16, 17, 18]); expect([1, 8, 16].map((d) => ac('heavy', d, 0, true))).toEqual([17, 18, 19]); expect([[1, 3], [8, 4], [16, 5]].map(([d, x]) => ac('light', d, x))).toEqual([15, 16, 18]);
  });
  it('salvage: one, all of a rarity (worn, locked and unidentified stay), uniques only when confirmed', () => {
    const s = createDemoState({ radius: 6, seed: 3 }), P = { role: 'player' as const, tokenId: 'sinna' }, t = s.tokens.sinna, thing = (id: string, x: Partial<Item>): Item => ({ id, name: id, kind: 'misc', description: '', quantity: 1, rev: 0, baseId: 'srd-dagger', equip: baseItem('srd-dagger')!.equip, ...x });
    t.inventory = [thing('a', { rarity: 'magic' }), thing('b', { rarity: 'magic' }), thing('w', { rarity: 'magic' }), thing('l', { rarity: 'magic', locked: true }), thing('h', { rarity: 'magic', identified: false }), thing('u', { rarity: 'unique', uniqueId: 'windforce' })]; t.equipment = { slots: { main1: 'w' }, activeSet: 1, resting: false, restingKeep: [] }; t.currency = {};
    const go = (c: Command, st = s) => executeCommand(st, P, c), all = go({ type: 'itemSalvageAll', tokenId: 'sinna', rarity: 'magic' }); expect(all.ok).toBe(true); expect(all.state.tokens.sinna.inventory.map((i) => i.id)).toEqual(['w', 'l', 'h', 'u']); expect(all.state.tokens.sinna.currency!.fragment).toBe(4);
    expect(go({ type: 'itemSalvageAll', tokenId: 'sinna', rarity: 'rare' }).ok).toBe(false); expect(go({ type: 'itemSalvage', tokenId: 'sinna', itemId: 'u', rev: 0 }).ok).toBe(false); expect(go({ type: 'itemSalvage', tokenId: 'sinna', itemId: 'u', rev: 0, confirm: true }).state.tokens.sinna.currency!.fragment).toBe(25);
  });
  it('every base item has its own picture, without broken numbers and without any text of the item', () => {
    const seen = new Map<string, string>(); for (const b of BASE_ITEMS.filter((x) => x.category !== 'currency' && !/^(food|bedding)$/.test(x.subtype) /* rendered only, tests/pictures48 */)) { const a = itemArt({ baseId: b.id, name: '<script>x</script>', kind: 'misc', equip: b.equip }, 'i'); expect(a.svg, b.id).not.toMatch(/NaN|undefined|script/); expect(seen.get(a.svg), `${b.id} = ${seen.get(a.svg)}`).toBeUndefined(); seen.set(a.svg, b.id); }
  });
});
