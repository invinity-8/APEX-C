/** APEX 3.4 – defences from every piece, feats, uniques, spells that do what they say, potions, jumps, guardians, journal. */
import { beforeEach, describe, expect, it } from 'vitest';
import { type SceneMap } from '../src/campaign/maps';
import { createDemoState } from '../src/data/demo';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import { handleApi, resetSchemaCache } from '../src/server/api';
import type { SceneDefinition } from '../src/server/scenes';
import type { PlayerPayload, SheetPayload } from '../src/server/protocol';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

const spell = (name: string, level = 0) => ({ id: name.toLowerCase().replace(/ /g, '-'), name, level, prepared: true, source: '', notes: '', school: '', castingTime: '', range: '', components: '', duration: '', description: '', concentration: false, ritual: false });
const wizard = (): CharacterSheet => ({
  ...emptySheet(), details: [{ id: 'c', label: 'Race, class & level', value: 'Wizard 5' }],
  attributes: [{ id: 'i', name: 'Intelligence', value: '18', modifier: '+4' }, { id: 'd', name: 'Dexterity', value: '14', modifier: '+2' }, { id: 's', name: 'Strength', value: '15', modifier: '+2' }],
  combat: [{ id: 'p', label: 'Proficiency bonus', value: '+3' }, { id: 's', label: 'Speed (walking)', value: '30ft.' }], hitPoints: { current: 20, max: 40, temp: 0 },
  spellcasting: [{ id: 'a', label: 'Spell attack bonus', value: '+7' }, { id: 'd', label: 'Spell save DC', value: '30', fixed: true }],
  resources: [{ id: 'r1', name: 'Spell slots (level 1)', current: 4, max: 4 }, { id: 'r2', name: 'Spell slots (level 2)', current: 3, max: 3 }],
  spells: [spell('Mind Sliver'), spell('Misty Step', 2)],
});


import { deedsFor, burnStep, blast, burns, toughness, wreckOf, afterFire, whatYouSee } from '../src/game/things';
import { TILESETS, tileDef, decodeTiles, paintHexes, hexAt } from '../src/campaign/hexScene';
import { parseMap } from '../src/campaign/maps';
import { hexKey, parseKey, neighbors } from '../src/game/hex';

describe('things on the map: rules', () => {
  it('whatever a deed leaves behind exists as a tile, for every tile there is', () => {
    for (const t of TILESETS.battle) { for (const id of [wreckOf(t.id), afterFire(t.id)]) expect(tileDef('battle', id), `${t.id} → ${id}`).toBeTruthy(); for (const d of deedsFor(t.id)) expect(d.label.length).toBeGreaterThan(3); expect(whatYouSee(t.id, 0.5)).toBeTruthy(); if (toughness(t.id) !== null) expect(toughness(t.id)!).toBeGreaterThan(0); }
    expect(deedsFor('grass')).toEqual([]); expect(deedsFor('tree').map((d) => d.deed)).toEqual(expect.arrayContaining(['fell', 'light', 'look'])); expect(deedsFor('doorshut').map((d) => d.deed)).not.toContain('openDoor'); expect(burns('statue')).toBe(false);
  });
  it('fire spreads to what burns, never to stone, and goes out', () => {
    let tiles = new Map([['0,0', { id: 'fire' }], ['1,0', { id: 'haystack' }], ['0,1', { id: 'wall' }], ['2,0', { id: 'tree' }]]), burning: Record<string, number> = { '0,0': 2 }; const was: Record<string, string> = { '0,0': 'crates' };
    for (let i = 0; i < 12; i++) { const s = burnStep(tiles, burning, was, () => 0); for (const [k, id] of s.change) { was[k] ??= tiles.get(k)!.id; tiles = new Map(tiles).set(k, { id }); } burning = s.burning; }
    expect(burning).toEqual({}); expect([...tiles].map(([k, t]) => `${k}:${t.id}`).sort()).toEqual(['0,0:charred', '0,1:wall', '1,0:charred', '2,0:burnttree']);
  });
  it('a fireball burns wood and spares stone; thunder breaks', () => {
    const tiles = new Map([['0,0', { id: 'crates' }], ['1,0', { id: 'wall' }], ['2,0', { id: 'timberwall' }]]), keys = [...tiles.keys()];
    expect(Object.fromEntries(blast(tiles, keys, 28, 'fire', () => 0.1).change)).toEqual({ '0,0': 'splinters', '2,0': 'splinters' }); expect(Object.fromEntries(blast(tiles, keys, 28, 'fire', () => 0.5).change)).toEqual({ '0,0': 'fire', '2,0': 'fire' });
    expect(blast(tiles, keys, 60, 'thunder', () => 0).change.get('1,0')).toBe('ruinwall'); expect(blast(tiles, keys, 60, 'psychic', () => 0).change.size).toBe(0);
  });
});

describe('things on the map: played', () => {
  const cid = 'campaign-apex34';
  let repo: MemoryRepo;
  let cookies: Record<string, string>;
  const request = async (profile: string, op: string, body?: unknown, query: Record<string, string> = {}) =>
    handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.34', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[profile] } }, repo);
  const user = (key: string) => repo.profileList.find((p) => p.key === key)!;
  const turn = (sceneId: string, body: Record<string, unknown>, who = 'gm') => request(who, 'scene-turn', { sceneId, ...body });
  const st = () => repo.states.get(cid)!.state;
  let scene: SceneDefinition;
  let sinna: string;
  let me: { x: number; y: number };
  const sheetOf = async () => ((await request('hannah', 'sheet', undefined, { token: sinna })).body as SheetPayload);
  const saveSheet = async (sheet: CharacterSheet) => {
    const cur = await sheetOf();
    expect((await request('hannah', 'sheet', { action: 'save', tokenId: sinna, sheet, expectedVersion: cur.version ?? 0 })).status).toBe(200);
  };
  /** A fresh turn for Sinna (the encounter economy forgets what she used). */
  const self = { kind: 'pc', tokenId: '' };
  beforeEach(async () => {
    resetSchemaCache(); repo = new MemoryRepo(); cookies = {};
    repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid);
    repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 });
    for (const key of ['gm', 'hannah']) {
      await activate(repo, cid, key, `${key}-test-password`);
      cookies[key] = (await request(key, 'login', { profile: key, password: `${key}-test-password` })).cookies![0].split(';')[0];
    }
    const created = (await request('gm', 'scenes', { name: 'Fight', category: 'battle', template: 'hex-battle' })).body as { scene: SceneDefinition };
    const meta = created.scene.metadata as unknown as SceneMap;
    const m: SceneMap = { ...meta, hex: { ...meta.hex!, terrain: 'S'.repeat(meta.hex!.terrain.length) } };
    scene = ((await request('gm', 'scenes', { action: 'publish', id: created.scene.id, revision: created.scene.revision, map: m })).body as { scene: SceneDefinition }).scene;
    const ps = ((await request('gm', 'scene-runtime')).body as { players: Array<{ userId: string; revision: number }> }).players;
    await request('gm', 'scene-runtime', { sceneId: scene.id, targets: [ps.find((p) => p.userId === user('hannah').userId)!], requestId: crypto.randomUUID() });
    sinna = user('hannah').tokenIds[0];
    self.tokenId = sinna;
    me = ((await request('hannah', 'state')).body as PlayerPayload).scene!.motion!.tokens.find((t) => t.tokenId === sinna)!;
  });



  const tileNow = async (k: string) => decodeTiles(parseMap((await repo.sceneRuntime!.scene(cid, scene.id))!.published_metadata)!.hex!).get(k)!.id;
  /** Puts a thing next to Sinna. */
  const place = async (id: string, dir = 0) => { const row = (await repo.sceneCatalog!.get(cid, scene.id))!, map = parseMap(row.published_metadata)!, k = hexKey(neighbors(hexAt(map, me))[dir]); await repo.sceneCatalog!.update(cid, scene.id, row.revision, { published_metadata: { ...map, hex: paintHexes(map.hex!, [k], id) } }); return k; };
  const deed = (d: string, hex: string, by = 'hannah') => turn(scene.id, { action: 'thing', deed: d, hex, ...(by === 'gm' ? {} : { tokenId: sinna }) }, by);

  it('doors open, close and get barred; the GM can put everything back', async () => {
    const k = await place('door'); expect((await deed('openDoor', k)).status).toBe(200); expect(await tileNow(k)).toBe('dooropen');
    expect((await deed('barDoor', k)).status).toBe(200); expect(await tileNow(k)).toBe('doorshut'); expect((await deed('openDoor', k)).status).toBe(422);
    expect((await turn(scene.id, { action: 'thingsReset' }, 'hannah')).status).toBe(403); expect((await turn(scene.id, { action: 'thingsReset' })).status).toBe(200); expect(await tileNow(k)).toBe('door');
  });
  it('a thing is searched once; far away or for someone else it is refused', async () => {
    const k = await place('crates'); const r = await deed('look', k); expect(r.status, JSON.stringify(r.body)).toBe(200); expect((await deed('look', k)).status).toBe(422);
    const p = parseKey(k); expect((await deed('look', hexKey({ q: p.q + 4, r: p.r }))).status).toBe(422); expect((await turn(scene.id, { action: 'thing', deed: 'look', hex: k, tokenId: 'somebody' }, 'hannah')).status).toBe(403);
    expect((await deed('eat', k)).status).toBe(400); expect((await deed('look', '99999,1')).status).toBe(400);
  });
  it('fire: lit, burns down round by round, can be taken back with undo', async () => {
    const k = await place('crates'); expect((await deed('light', k)).status).toBe(200); expect(await tileNow(k)).toBe('fire'); expect(st().sceneThings![scene.id].fire[k]).toBeGreaterThan(0);
    const rec = st().sceneUndo![scene.id].at(-1)!, back = await turn(scene.id, { action: 'undo', id: rec.id }); expect(back.status, JSON.stringify(back.body)).toBe(200); expect(await tileNow(k)).toBe('crates'); expect(st().sceneThings?.[scene.id]?.fire ?? {}).toEqual({});
  });
  it('a fireball leaves its mark on wooden things', async () => {
    const w = wizard(); await saveSheet({ ...w, hitPoints: { current: 90, max: 90, temp: 0 }, resources: [...w.resources, { id: 'r3', name: 'Spell slots (level 3)', current: 2, max: 2 }], spells: [{ id: 'fireball', name: 'Fireball', level: 3, prepared: true, source: '', notes: '', school: '', castingTime: '1 action', range: '150 feet', components: '', duration: '', concentration: false, ritual: false, description: 'Each creature in a 20-foot-radius sphere centered on that point must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one.' }] }); const ks = [await place('crates', 0), await place('haystack', 1), await place('crates', 2), await place('haystack', 3)];
    const r = await turn(scene.id, { action: 'cast', tokenId: sinna, spellId: 'fireball', slotLevel: 3, point: { x: me.x, y: me.y } }, 'hannah'); expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await Promise.all(ks.map(tileNow))).some((t) => /fire|charred|splinters/.test(t))).toBe(true);
  });
  it('a map that is published anew starts afresh', async () => {
    const k = await place('door'); await deed('openDoor', k); const row = (await repo.sceneCatalog!.get(cid, scene.id))!; const p = await request('gm', 'scenes', { action: 'publish', id: scene.id, revision: row.revision, map: row.metadata }); expect(p.status, JSON.stringify(p.body)).toBe(200);
    const k2 = await place('window'); expect((await deed('shut', k2)).status).toBe(200); expect(Object.keys(st().sceneThings![scene.id].was)).toEqual([k2]);
  });
});
