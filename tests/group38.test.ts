/** APEX 3.8 – the group hideout: plots, growth, shaping it together, and sending things to each other. */
import { beforeEach, describe, expect, it } from 'vitest';
import { CLASS_THINGS, ROAD_GATE, gateOn, roadOf } from '../src/campaign/homeStyle';
import { faunaOf } from '../src/game/fauna';
import { BIOMES } from '../src/campaign/biomes';
import { mergeHome, moveIn, moveOut, regrow, newGroupHome, plotCentre, plotOf, PLOTS, radiusFor } from '../src/campaign/groupHome';
import { decodeTiles, hexAt, hexCentre, hexMovementCost, newHexScene, paintHexes, passable, tileDef } from '../src/campaign/hexScene';
import { emptyMap, parseMap } from '../src/campaign/maps';
import { hexKey, hexesInRange } from '../src/game/hex';
import { createDemoState } from '../src/data/demo';
import { handleApi, resetSchemaCache } from '../src/server/api';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

describe('the place', () => {
  it('six plots that do not touch, a green with the Obelisk, growing with its people', () => {
    let m = newGroupHome('meadow', 5); expect(parseMap(m)).toBeTruthy(); const t = decodeTiles(m.hex!); expect([...t.values()].filter((x) => x.id === 'obelisk')).toHaveLength(1); expect(passable(m, hexAt(m, m.nodes[0]))).toBe(true);
    const seen = new Map<string, number>(); for (const k of t.keys()) { const [q, r] = k.split(',').map(Number), p = plotOf({ q, r }); if (p !== null) seen.set(k, p); } expect(new Set(seen.values()).size).toBe(PLOTS);
    for (let i = 0; i < PLOTS; i++) { const spawn = m.nodes[0], at = hexAt(m, spawn); m = moveIn(m, i, null, i + 1); expect(m.hex!.radius).toBe(radiusFor(i + 1)); expect(hexAt(m, m.nodes[0])).toEqual(at); expect(passable(m, plotCentre(i))).toBe(true); } expect(parseMap(m)).toBeTruthy(); expect(m.hex!.radius).toBeGreaterThan(14);
  });
  it('APEX 4.4 – a road in, the owner’s land as the border, a gate and the things of the class; what is built stays', () => {
    const cave = newHexScene(emptyMap('battle'), 'winter', 8, 3, 'battle'), base = newGroupHome('meadow', 5), road = (m: typeof base) => { const t = decodeTiles(m.hex!); return roadOf(m.hex!.radius).filter((h) => t.get(hexKey(h))!.id === 'cobbles').length; };
    expect(road(base)).toBeGreaterThan(9); expect(hexAt(base, base.nodes[0])).toEqual(ROAD_GATE); expect(plotOf(ROAD_GATE)).toBeNull(); expect(hexMovementCost(base, hexCentre(base, ROAD_GATE), hexCentre(base, { q: 0, r: 1 })).ok).toBe(true);
    const built = { ...base, hex: paintHexes(base.hex!, [hexKey({ q: plotCentre(2).q - 1, r: plotCentre(2).r })], 'forge') }, m = moveIn(built, 2, cave, 1, { cls: 'druid', preset: 'winter' }), t = decodeTiles(m.hex!), near = (n: number) => hexesInRange(plotCentre(2), n).map((h) => t.get(hexKey(h))?.id ?? '');
    expect(near(4).filter((x) => x === 'fence').length).toBeLessThan(3); expect(near(4)).toEqual(expect.arrayContaining(['snow', 'oldgate', 'runestone'])); expect(m.nodes.some((n) => n.kind === 'fauna' && n.id.startsWith('plot2-'))).toBe(true); expect(parseMap(m)).toBeTruthy(); expect(gateOn(m, 2)).toBeTruthy();
    // the way in stays open for everybody
    for (let i = 0; i < PLOTS; i++) expect(hexMovementCost(m, hexCentre(m, { q: 0, r: 1 }), hexCentre(m, { q: plotCentre(i).q + 0, r: plotCentre(i).r })).ok || t.get(hexKey(plotCentre(i)))!.cost === null, `plot ${i}`).toBe(true);
    // APEX 4.5 – in any land: a valid map, people on their plots, the way open, the class things there
    for (const b of BIOMES) {
      const now = regrow(b.id, 11, [{ home: cave, cls: 'fighter' }, null, null, { home: null, cls: 'druid' }, null, null]), n = decodeTiles(now.hex!); expect(parseMap(now), b.id).toBeTruthy();
      expect(gateOn(now, 0), b.id).toBeTruthy(); expect(gateOn(now, 1), b.id).toBeNull(); expect(n.get(hexKey({ q: 1, r: 1 }))!.cost, b.id).not.toBeNull();
      expect(hexMovementCost(now, hexCentre(now, ROAD_GATE), hexCentre(now, { q: 0, r: 1 })).ok, b.id).toBe(true);
      expect([...n.values()].filter((x) => x.cost !== null).length / n.size, b.id).toBeGreaterThan(0.55);
    }
    expect(moveOut(m, 2).nodes.some((x) => x.kind === 'fauna')).toBe(false); expect(gateOn(moveOut(m, 2), 2)).toBeNull(); for (const c of Object.values(CLASS_THINGS)) for (const id of c.things) expect(tileDef('battle', id), id).toBeTruthy(); for (const c of Object.values(CLASS_THINGS)) for (const a of c.animals ?? []) expect(faunaOf(a.species), a.species).toBeTruthy();
  });
  it('two people shape it at once; nobody touches the other’s plot', () => {
    const base = newGroupHome('meadow', 5), paint = (m: typeof base, h: { q: number; r: number }, id: string) => ({ ...m, hex: paintHexes(m.hex!, [hexKey(h)], id) }), mid = { q: 4, r: 1 }, mid2 = { q: -4, r: 0 };
    const a = mergeHome(base, base, paint(paint(base, mid, 'fountain'), plotCentre(1), 'tent'), 0, new Set([0, 1]))!; expect(a).toMatchObject({ changed: 1, refused: 1 });
    const b = mergeHome(a.map, base, paint(paint(base, mid2, 'statue'), plotCentre(1), 'bed'), 1, new Set([0, 1]))!, t = decodeTiles(b.map.hex!); expect(t.get(hexKey(mid))!.id).toBe('fountain'); expect(t.get(hexKey(mid2))!.id).toBe('statue'); expect(t.get(hexKey(plotCentre(1)))!.id).toBe('bed');
  });
});
describe('on the server', () => {
  const cid = '38380002-0000-4000-8000-000000000001'; let repo: MemoryRepo, cookies: Record<string, string>; const keys = ['gm', 'hannah', 'jean'];
  const request = (who: string, op: string, body?: unknown, query: Record<string, string> = {}) => handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.31', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[who] } }, repo);
  beforeEach(async () => { resetSchemaCache(); repo = new MemoryRepo(); cookies = {}; repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid); repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 }); for (const k of keys) { await activate(repo, cid, k, `${k}-test-password`); cookies[k] = (await request(k, 'login', { profile: k, password: `${k}-test-password` })).cookies![0].split(';')[0]; } });
  type Status = { group: { open: boolean; here: boolean; plot: number | null; plots: Array<{ name: string } | null>; map?: unknown }; friends: Array<{ tokenId: string; name: string }> };
  const st = () => repo.states.get(cid)!.state, down = async (who: string, body?: unknown) => { const r = await request(who, 'downtime', body); return { status: r.status, body: r.body as Status & { message?: string; error?: string } }; };
  it('home first, then together: each on an own plot, shaping it, and home again', async () => {
    expect((await down('hannah', { action: 'joinGroup' })).status).toBe(409); expect((await down('gm', { action: 'start', mode: 'home' })).status).toBe(200); expect((await down('hannah')).body.group).toMatchObject({ open: true, here: false, plot: null });
    for (const k of ['hannah', 'jean']) { const r = await down(k, { action: 'joinGroup' }); expect(r.status, JSON.stringify(r.body)).toBe(200); }
    const h = (await down('hannah')).body.group, j = (await down('jean')).body.group; expect(h).toMatchObject({ here: true, plot: 0 }); expect(j).toMatchObject({ here: true, plot: 1 }); expect(h.plots.filter(Boolean)).toHaveLength(2);
    const map = parseMap(h.map)!, c = plotCentre(1), next = { ...map, hex: paintHexes(paintHexes(map.hex!, [hexKey({ q: 0, r: 2 })], 'fountain'), [hexKey(c)], 'throne') }, saved = await down('hannah', { action: 'saveGroup', base: map, map: next }); expect(saved.status, JSON.stringify(saved.body)).toBe(200); expect(saved.body.message).toMatch(/1 hex on other people/);
    const now = decodeTiles(parseMap((await down('jean')).body.group.map)!.hex!); expect(now.get('0,2')!.id).toBe('fountain'); expect(now.get(hexKey(c))!.id).not.toBe('throne');
    expect((await down('hannah', { action: 'goHome' })).status).toBe(200); expect((await down('hannah')).body.group).toMatchObject({ here: false, plot: 0 }); expect((await down('jean', { action: 'leaveGroup' })).status).toBe(200); expect((await down('jean')).body.group.plot).toBeNull();
    expect((await down('gm', { action: 'end' })).status).toBe(200); expect((await down('hannah')).body.group.open).toBe(false); expect(st().downtime!.group!.plots[0]).toBeTruthy();
  });
  it('APEX 4.4 – the gates: one’s own leads home, at a friend’s one knocks and is let in; back again', async () => {
    await down('gm', { action: 'start', mode: 'home' }); for (const k of ['hannah', 'jean']) await down(k, { action: 'joinGroup' }); const scene = async (k: string) => (await repo.sceneRuntime!.assignments(cid)).find((a) => a.user_id === repo.profileList.find((p) => p.key === k)!.userId)!.scene_id, home = (k: string) => st().downtime!.hideouts[repo.profileList.find((p) => p.key === k)!.userId].sceneId;
    expect(st().downtime!.group!.v).toBe(45); expect((await down('hannah', { action: 'gate', plot: 5 })).status).toBe(404); expect((await down('hannah', { action: 'gate', plot: 1 })).body.message).toMatch(/knock at Jean/); expect((await down('hannah', { action: 'gate', plot: 1 })).body.message).toMatch(/not answered/);
    const call = ((await down('jean')).body as unknown as { knocks: Array<{ id: string; name: string }> }).knocks; expect(call).toEqual([{ id: expect.any(String), name: 'Hannah' }]); expect((await down('hannah', { action: 'answer', id: call[0].id, ok: true })).status).toBe(404);
    const yes = await down('jean', { action: 'answer', id: call[0].id, ok: true }); expect(yes.status, JSON.stringify(yes.body)).toBe(200); expect(await scene('hannah')).toBe(home('jean')); const v = (await down('hannah')).body; expect(v.group).toMatchObject({ open: true, here: false, guestOf: 'Jean' }); expect(st().downtime!.knocks).toEqual([]);
    expect((await down('hannah', { action: 'goHome' })).status).toBe(200); expect(await scene('hannah')).toBe(home('hannah')); await down('hannah', { action: 'joinGroup' }); expect((await down('hannah', { action: 'gate', plot: 0 })).status).toBe(200); expect(await scene('hannah')).toBe(home('hannah'));
    const own = decodeTiles(parseMap((await repo.sceneCatalog!.get(cid, home('hannah')))!.published_metadata)!.hex!); expect([...own.values()].some((t) => t.id === 'oldgate')).toBe(true);
    await down('hannah', { action: 'joinGroup' }); await down('hannah', { action: 'gate', plot: 1 }); const again = ((await down('jean')).body as unknown as { knocks: Array<{ id: string }> }).knocks[0]; expect((await down('jean', { action: 'answer', id: again.id, ok: false })).body.message).toMatch(/stays outside/); expect(await scene('hannah')).toBe(st().downtime!.group!.sceneId);
  });
  it('APEX 4.5 – another land with one click: plots stay, back once; an older one is set up anew by itself', async () => {
    await down('gm', { action: 'start', mode: 'home' }); for (const k of ['hannah', 'jean']) await down(k, { action: 'joinGroup' });
    const g = () => st().downtime!.group!, map = async (id = g().sceneId) => parseMap((await repo.sceneCatalog!.get(cid, id))!.published_metadata)!, first = JSON.stringify((await map()).hex!.terrain), plots = [...g().plots], id = g().sceneId;
    expect((await down('hannah', { action: 'groupLand', biome: 'swamp' })).status).not.toBe(200); expect((await down('gm', { action: 'groupLand', biome: 'nowhere' })).status).toBe(400);
    const r = await down('gm', { action: 'groupLand', biome: 'swamp' }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(g()).toMatchObject({ sceneId: id, biome: 'swamp', plots, last: { biome: 'meadow' } }); expect(JSON.stringify((await map()).hex!.terrain)).not.toBe(first);
    expect((await repo.sceneCatalog!.get(cid, g().last!.sceneId))!.archived).toBe(true); expect((await down('hannah')).body.group).toMatchObject({ here: true, plot: 0 });
    expect((await down('gm', { action: 'groupBack' })).status).toBe(200); expect(JSON.stringify((await map()).hex!.terrain)).toBe(first); expect(g().biome).toBe('meadow');
    // from before 4.5: whoever looks first renews it, once
    repo.states.get(cid)!.state.downtime = { ...st().downtime!, group: { ...g(), v: 44, last: undefined } }; await Promise.all([down('hannah'), down('jean')]); const renewed = JSON.stringify((await map()).hex!.terrain); expect(renewed).not.toBe(first); expect(g()).toMatchObject({ v: 45, plots }); expect(JSON.stringify((await map(g().last!.sceneId)).hex!.terrain)).toBe(first);
    await down('hannah'); expect(JSON.stringify((await map()).hex!.terrain)).toBe(renewed);
  });
  it('an item goes from pack to pack – not somebody else’s, not a bound one', async () => {
    const h = repo.profileList.find((p) => p.key === 'hannah')!.tokenIds[0], to = (await down('hannah')).body.friends[0].tokenId; st().tokens[h].inventory = [{ id: 'a1', name: 'Rope', quantity: 3 } as never, { id: 'b1', name: 'Ring', quantity: 1, bound: true } as never];
    const had = st().tokens[to].inventory.length, r = await down('hannah', { action: 'sendItem', tokenId: h, itemId: 'a1', to, quantity: 2 }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(st().tokens[h].inventory.find((i) => i.id === 'a1')!.quantity).toBe(1); expect(st().tokens[to].inventory.length).toBe(had + 1);
    expect((await down('hannah', { action: 'sendItem', tokenId: h, itemId: 'b1', to })).status).toBe(409); expect((await down('hannah', { action: 'sendItem', tokenId: to, itemId: 'x', to: h })).status).toBe(403);
  });
});
