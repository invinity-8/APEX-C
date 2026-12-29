import { beforeEach, describe, expect, it } from 'vitest';
import { ORIGIN, hexKey, neighbors, parseKey } from '../src/game/hex';
import { decodeTiles, encodeTiles, hexCentre, hexMovementCost, resizeHexScene, turnThing, turnsOf, validHexData } from '../src/campaign/hexScene';
import { BIOMES, rebiome } from '../src/campaign/biomes';
import { CRAFTS, craftOf, rollColours } from '../src/campaign/crafts';
import { validPalette } from '../src/campaign/palette';
import { SITUATIONS, buildSituation, recommendedGroups } from '../src/campaign/situations';
import { STRUCTURES, placeStructure, planUpper, refloor, structure, withFloors } from '../src/campaign/structures';
import { ceilingOver, cutAt, floorTile, floorUnder, heightsOfHouses, stairsAt, storeyAt, storeysOf } from '../src/campaign/storeys';
import { sceneVision, sightRules, defaultSceneClock } from '../src/campaign/hexVision';
import { parseMap, type SceneMap } from '../src/campaign/maps';
import { sceneTemplate } from '../src/campaign/templates';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';
import { handleApi, resetSchemaCache } from '../src/server/api';
import { createDemoState } from '../src/data/demo';
import { enemiesOf } from '../src/game/sceneCombat';
import { altitudeOf } from '../src/game/altitude';
import { facing } from '../src/campaign/smartTiles';
import { creatureFor } from '../src/game/creatureKinds';
import { autoLook } from '../src/game/figure';
import type { SceneDefinition } from '../src/server/scenes';
import type { SceneSnapshot } from '../src/server/sceneRuntime';

const blank = (r = 10) => { const m = sceneTemplate('hex-battle', 'battle', 1)!; return resizeHexScene({ ...m, hex: encodeTiles(m.hex!.radius, 'battle', () => 'grass') }, r); };
const withTower = (id = 'watchtower') => { const m = blank(), s = structure(id)!, /* an open platform on top is still possible, although the library builds roofs since 3.8 */ p = placeStructure(m.hex!, id === 'watchtower' ? { ...s, upper: [...s.upper!, { open: true, floor: 'stone', things: ['brazier', 'ammo'] }] } : s, '0,0', 0, 3); return { ...m, hex: p.hex } as SceneMap; };

describe('floors above the ground', () => {
  it.each(STRUCTURES.filter((s) => s.upper).map((s) => s.id))('%s: every floor is reached by the stairs and stays valid', (id) => {
    for (const seed of [1, 2, 5]) {
      const s = structure(id)!, up = planUpper(s, 0, seed); expect(up.stairs, `${id} ${seed}`).toBeTruthy(); expect(up.floors).toHaveLength(s.upper!.length);
      const m = resizeHexScene(blank(), 14), map = { ...m, hex: placeStructure(m.hex!, s, '0,0', 0, seed).hex }; expect(validHexData(map.hex)).toBe(true); expect(parseMap(map)).toBeTruthy();
      for (let f = 0; f < s.upper!.length; f++) {
        const at = stairsAt(map, f); expect(at).toHaveLength(1);
        // from the stairs one gets into the house
        const cut = cutAt(map, f), from = hexCentre(cut, parseKey(at[0])), far = [...decodeTiles(cut.hex!)].filter(([k, t]) => t.cost !== null && floorUnder(map, k, f) === f && (f || Math.abs(parseKey(k).q) < 3)).map(([k]) => k);
        expect(far.some((k) => k !== at[0] && hexMovementCost(cut, from, hexCentre(cut, parseKey(k))).ok), `${id} floor ${f}`).toBe(true);
      }
    }
  });
  it('the cut map lifts the floor by ten feet and leaves the street where it is; sizes and biomes keep the floors', () => {
    const map = withTower(), n = storeysOf(map); expect(n).toBe(3); expect(cutAt(map, 0).hex!.terrain).toBe(map.hex!.terrain);
    const one = cutAt(map, 1).hex!, i = map.hex!.upper![0].split('').findIndex((c) => c !== '.'); expect(one.heights![i]).toBe('2'); expect(one.heights![0]).toBe('0');
    expect(storeysOf(resizeHexScene(map, 14))).toBe(3); expect(floorTile(resizeHexScene(map, 14), '0,0', 1)).toBe(floorTile(map, '0,0', 1)); expect(rebiome(map.hex!, 'hell', 2).upper).toEqual(map.hex!.upper);
    expect(heightsOfHouses(map.hex!)).toContain('c'); expect(storeyAt(map, '0,0', 25)).toBe(2); expect(storeyAt(map, '9,0', 25)).toBe(0); expect(ceilingOver(map, '0,0', 1)).toBe(true); expect(ceilingOver(map, '0,0', 3)).toBe(false);
  });
  it('a ceiling hides, a tower top sees far and is seen', () => {
    const map = withTower(), line = sightRules(map).line, top = 30 / 5;
    expect(line(ORIGIN, { q: 1, r: 0 }, { a: 2, b: 0 })).toBe(false); expect(line(ORIGIN, { q: 9, r: 0 }, { a: top, b: 0 })).toBe(true); expect(line({ q: 9, r: 0 }, ORIGIN, { a: 0, b: top })).toBe(true);
    const up = sceneVision(map, defaultSceneClock(), [{ at: hexCentre(map, ORIGIN), darkvisionFt: 0, altFt: 30 }]); expect(up.has('0,0^3')).toBe(true); expect(up.has('9,0')).toBe(true); expect(up.has('0,0')).toBe(false);
    const down = sceneVision(map, defaultSceneClock(), [{ at: hexCentre(map, { q: 9, r: 0 }), darkvisionFt: 0 }]); expect(down.has('0,0^3')).toBe(true); expect(down.has('0,0^1')).toBe(false); expect(down.has('0,0')).toBe(false);
  });
});
describe('lands, crafts, turned things', () => {
  it('every craft and every land is sound', () => { for (const c of CRAFTS) expect(validPalette(c.palette)).toBe(true); for (const b of BIOMES) { if (b.palette) expect(validPalette(b.palette)).toBe(true); const c = craftOf(b.id); if (c) expect(validPalette(c)).toBe(true); for (const s of SITUATIONS.slice(0, 2)) expect(validHexData(buildSituation(s.id, b.id, 9, 3)!.hex)).toBe(true); expect(recommendedGroups('crossroadsinn', b.id).length).toBeGreaterThan(0); } for (let i = 0; i < 40; i++) expect(validPalette(rollColours(i))).toBe(true); expect(rollColours(4)).toEqual(rollColours(4)); });
  it('things turn in steps of 30° and by themselves again; painting over forgets the turn', () => {
    const m = blank(), a = turnThing(m.hex!, '1,0', 1, 2); expect(turnsOf(a).get('1,0')).toBeCloseTo(Math.PI / 2); expect(validHexData(a)).toBe(true); expect(turnThing(a, '1,0', null).turns).toBeUndefined(); expect(turnsOf(resizeHexScene({ ...m, hex: a }, 12).hex).get('1,0')).toBeCloseTo(Math.PI / 2);
  });
  it('whoever sits looks at the table, the fire or the stage', () => {
    const at = (l: Record<string, string>) => (k: string) => ({ id: l[k] ?? 'wood' }) as never;
    expect(facing('stools', at({ '1,0': 'diningtable' }), '0,0', 0.3)).toBeCloseTo(Math.PI / 2); expect(facing('bench', at({ '3,0': 'campfire' }), '0,0', 0.3)).toBeCloseTo(Math.PI / 2); expect(facing('chairs', at({ '-4,0': 'altar' }), '0,0', 0.3)).toBeCloseTo(-Math.PI / 2);
  });
});
describe('API: up and down the stairs', () => {
  const cid = 'campaign-st37'; let repo: MemoryRepo, cookies: Record<string, string>, scene: SceneDefinition, stairs = '';
  const request = async (who: string, op: string, body?: unknown, query: Record<string, string> = {}) => handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.37', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[who] } }, repo);
  const st = () => repo.states.get(cid)!.state;
  beforeEach(async () => {
    resetSchemaCache(); repo = new MemoryRepo(); cookies = {}; repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid); repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 });
    for (const key of ['gm', 'hannah']) { await activate(repo, cid, key, `${key}-test-password`); cookies[key] = (await request(key, 'login', { profile: key, password: `${key}-test-password` })).cookies![0].split(';')[0]; }
    const created = (await request('gm', 'scenes', { name: 'Tower', category: 'battle', template: 'hex-battle' })).body as { scene: SceneDefinition }, map = withTower(); stairs = stairsAt(map, 0)[0];
    scene = ((await request('gm', 'scenes', { action: 'publish', id: created.scene.id, revision: created.scene.revision, map: { ...map, nodes: [{ id: 'arrival', x: map.width / 2, y: map.height / 2, label: 'Arrival', description: '', kind: 'spawn', visible: false, width: 50, height: 50, targetScene: null }] } })).body as { scene: SceneDefinition }).scene;
  });
  it('an enemy placed above lurks unseen, the character climbs up to it and sees it; the GM looks at any floor', async () => {
    const map = scene.published_metadata as unknown as SceneMap, c = hexCentre(map, parseKey(stairs)), near = neighbors(parseKey(stairs)).map(hexKey).find((k) => decodeTiles(cutAt(map, 1).hex!).get(k)?.cost === 1)!, foe = hexCentre(map, parseKey(near));
    const add = await request('gm', 'scene-turn', { sceneId: scene.id, action: 'enemyAdd', templateId: 'bandit', x: foe.x, y: foe.y, storey: 1 }); expect(add.status, JSON.stringify(add.body)).toBe(200); const e = enemiesOf(st(), scene.id)[0]; expect(altitudeOf(st(), scene.id, `npc-${e.id}`)).toBe(10);
    const players = (await request('gm', 'scene-runtime')).body as { players: Array<{ userId: string; tokenIds: string[]; revision: number; name: string }> }, me = players.players.find((p) => /hannah/i.test(p.name))!, token = me.tokenIds[0];
    expect((await request('gm', 'scene-runtime', { sceneId: scene.id, targets: [{ userId: me.userId, revision: me.revision }], requestId: crypto.randomUUID() })).status).toBe(200);
    if (st().sceneEncounters?.[scene.id]) await request('gm', 'scene-turn', { sceneId: scene.id, action: 'stop' });
    const view = async () => ((await request('hannah', 'scene-runtime')).body as SceneSnapshot), go = async (who: string, o: object) => { const v = await view(), t = v.motion!.tokens.find((x) => x.tokenId === token); return request(who, 'scene-motion', { action: 'move', requestId: crypto.randomUUID(), sceneId: scene.id, tokenId: token, tokenVersion: t?.version ?? 0, sceneRevision: v.scene!.revision, assignmentRevision: v.assignmentRevision, epoch: 0, ...o }); };
    const placed = await go('gm', { action: 'place', x: c.x, y: c.y }); expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    let v = await view(); expect(v.floor).toMatchObject({ now: 0, of: 3, up: true }); expect(v.scene!.map.hex!.upper).toBeUndefined(); expect(JSON.stringify(v)).not.toContain(e.id);
    expect((await go('hannah', { x: c.x, y: c.y, storey: 2 })).status).toBe(422);
    const enc = st().sceneEncounters?.[scene.id]; if (enc?.status === 'active') { enc.participants = enc.participants.filter((p) => p.tokenId === token); }
    const up = await go('gm', { action: 'move', x: c.x, y: c.y, storey: 1 }); expect(up.status, JSON.stringify(up.body)).toBe(200); expect(altitudeOf(st(), scene.id, `pc-${token}`)).toBe(10);
    v = await view(); expect(v.floor).toMatchObject({ now: 1, up: true, down: true }); expect(v.figures!.find((f) => f.id === e.id)).toMatchObject({ floor: 1 }); expect(v.figures!.find((f) => f.id === e.id)!.alt).toBeUndefined(); expect(st().sceneUpper![scene.id].length).toBeGreaterThan(5);
    const gm = (await request('gm', 'scene-runtime', undefined, { focus: scene.id, storey: '1' })).body as SceneSnapshot; expect(gm.floor!.now).toBe(1); expect(gm.scene!.map.hex!.heights).toBeTruthy(); expect(gm.floor!.stairs![`pc-${token}`]).toMatchObject({ now: 1, up: true });
  });
});
describe('half-human creatures', () => {
  it('get a figure of their own instead of the stand-in for beasts', () => { for (const n of ['Medusa', 'Harpy', 'Centaur', 'Lamia', 'Drider']) { expect(creatureFor(`${n} monstrosity`), n).toBeNull(); expect(autoLook(`${n} monstrosity`, 's1'), n).toBeTruthy(); } expect(creatureFor('Hydra monstrosity')).toBeTruthy(); });
});
describe('as many floors as one likes (APEX 3.8)', () => {
  it.each(['cottage', 'manor', 'wizardtower', 'longhouse'])('%s can be built with one to five floors and changed later', (id) => {
    for (const n of [1, 2, 5]) { const m = resizeHexScene(blank(), 14), hex = placeStructure(m.hex!, withFloors(structure(id)!, n), '0,0', 0, 2).hex; expect(storeysOf({ hex }), `${id} ${n}`).toBe(n - 1); expect(validHexData(hex)).toBe(true); for (let f = 0; f < n - 1; f++) expect(stairsAt({ hex }, f)).toHaveLength(1);
      const r = refloor(hex, '0,0', 3, 4)!; expect(r.floors).toBe(3); expect(storeysOf({ hex: r.hex })).toBe(2); expect(stairsAt({ hex: r.hex }, 0)).toHaveLength(1); expect(stairsAt({ hex: r.hex }, 1)).toHaveLength(1); expect(storeysOf({ hex: refloor(r.hex, '0,0', 1)!.hex })).toBe(0); }
  });
  it('every closed house has a roof and no open top', () => { for (const s of STRUCTURES) expect((s.upper ?? []).some((u) => u.open)).toBe(false); expect(refloor(blank().hex!, '0,0', 2)).toBeNull(); });
});
