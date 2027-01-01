/** APEX 3.8 / 4.8 – the group hideout: one plan for every land, portals with names, shaping it together, sending things. */
import { placePc } from '../src/server/sceneMotion';
import { renewOldGroup } from '../src/server/downtime';
import { beforeEach, describe, expect, it } from 'vitest';
import { CLASS_THINGS, gateOf, withHomeGate } from '../src/campaign/homeStyle';
import { faunaOf } from '../src/game/fauna';
import { ARRIVE, ENTRANCE, FIXED, GATE, RUNES, GRAVE_SPOTS, HOME_LANDS, MARKET, PORTALS, VARIANTS, mergeHome, newGroupHome, newHome, portalHex, portalStep, stamp } from '../src/campaign/groupHome';
import { decodeTiles, hexAt, hexCentre, hexMovementCost, paintHexes, setHeights, tileDef } from '../src/campaign/hexScene';
import { parseMap } from '../src/campaign/maps';
import { ORIGIN, distance, hexKey, hexesInRange, parseKey } from '../src/game/hex';
import { createDemoState } from '../src/data/demo';
import { handleApi, resetSchemaCache } from '../src/server/api';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

describe('the place', () => {
  it('in every land and variant: the same plan, everything reachable, nothing in the way', () => {
    for (const b of HOME_LANDS) for (const v of VARIANTS) {
      const m = newGroupHome(b.id, 11, v.id, ['Hannah', 'Jean']), t = decodeTiles(m.hex!), what = `${b.id} ${v.id}`; expect(parseMap(m), what).toBeTruthy();
      expect(t.get(hexKey(ORIGIN))!.id, what).toBe('obelisk'); expect([...t.values()].filter((x) => x.id === GATE), what).toHaveLength(2); expect([...t.values()].filter((x) => x.id === 'chest').length, what).toBe(2);
      for (const h of [...MARKET, ...GRAVE_SPOTS, ENTRANCE, portalStep(0), portalStep(1), portalStep(PORTALS - 1)]) expect(hexMovementCost(m, hexCentre(m, ARRIVE), hexCentre(m, h)).ok, `${what} ${hexKey(h)}`).toBe(true);
      const home = newHome(b.id, v.id, 5), h = decodeTiles(home.hex!); expect(parseMap(home), what).toBeTruthy(); expect(h.get(hexKey(ORIGIN))!.cost, what).not.toBeNull(); expect([...h.values()].filter((x) => x.cost !== null).length / h.size, what).toBeGreaterThan(0.45);
    }
    const all = [ORIGIN, ...MARKET, ...Array.from({ length: PORTALS }, (_, i) => portalHex(i))]; for (const a of all) for (const b of all) if (a !== b) expect(distance(a, b), `${hexKey(a)} ${hexKey(b)}`).toBeGreaterThanOrEqual(2);
    for (const c of Object.values(CLASS_THINGS)) { for (const id of c.things) expect(tileDef('battle', id), id).toBeTruthy(); for (const a of c.animals ?? []) expect(faunaOf(a.species), a.species).toBeTruthy(); }
  });
  it('a name stands above every portal; what everybody needs comes back when it is painted over', () => {
    const m = newGroupHome('forest', 3, 'grove', ['Hannah']); expect(m.nodes.find((n) => n.id === 'portal-0')).toMatchObject({ label: 'Hannah' }); expect(stamp(m, ['Hannah'])).toBe(m);
    const two = stamp(m, ['Hannah', 'Jean']); expect(two.nodes.filter((n) => n.id.startsWith('portal-')).map((n) => n.label)).toEqual(['Hannah', 'Jean']);
    const wrecked = { ...two, hex: paintHexes(two.hex!, [...FIXED], 'grass') }, t = decodeTiles(stamp(wrecked, ['Hannah', 'Jean']).hex!); expect(t.get(hexKey(ORIGIN))!.id).toBe('obelisk'); expect(t.get(hexKey(portalHex(1)))!.id).toBe(GATE);
    const home = withHomeGate(newHome('meadow', 'open', 4)); expect(gateOf(home)).toBeTruthy(); expect(home.nodes.find((n) => n.id === 'portal-group')!.label).toBe('Group hideout'); expect(withHomeGate(home)).toBe(home);
  });
  it('two people shape it at once; the fixed places stay', () => {
    const base = newGroupHome('meadow', 5), paint = (m: typeof base, h: { q: number; r: number }, id: string) => ({ ...m, hex: paintHexes(m.hex!, [hexKey(h)], id) }), mid = { q: 5, r: 0 }, mid2 = { q: -5, r: 0 };
    expect(FIXED.has(hexKey(mid)) || FIXED.has(hexKey(mid2))).toBe(false);
    const a = mergeHome(base, base, paint(paint(base, mid, 'fountain'), ORIGIN, 'tent'), FIXED)!; expect(a).toMatchObject({ changed: 1, refused: 1 });
    const b = mergeHome(a.map, base, paint(base, mid2, 'statue'), FIXED)!, t = decodeTiles(b.map.hex!); expect(t.get(hexKey(mid))!.id).toBe('fountain'); expect(t.get(hexKey(mid2))!.id).toBe('statue'); expect(t.get(hexKey(ORIGIN))!.id).toBe('obelisk');
  });
});
describe('on the server', () => {
  const cid = '38380002-0000-4000-8000-000000000001'; let repo: MemoryRepo, cookies: Record<string, string>; const keys = ['gm', 'hannah', 'jean'];
  const request = (who: string, op: string, body?: unknown, query: Record<string, string> = {}) => handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.31', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[who] } }, repo);
  beforeEach(async () => { resetSchemaCache(); repo = new MemoryRepo(); cookies = {}; repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid); repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 }); for (const k of keys) { await activate(repo, cid, k, `${k}-test-password`); cookies[k] = (await request(k, 'login', { profile: k, password: `${k}-test-password` })).cookies![0].split(';')[0]; } });
  type Status = { group: { open: boolean; here: boolean; member: boolean; members: Array<{ name: string; there: boolean }>; guestOf?: string; map?: unknown; biome?: string; back?: boolean }; friends: Array<{ tokenId: string; name: string }> };
  const st = () => repo.states.get(cid)!.state, down = async (who: string, body?: unknown) => { const r = await request(who, 'downtime', body); return { status: r.status, body: r.body as Status & { message?: string; error?: string } }; };
  const user = (k: string) => repo.profileList.find((p) => p.key === k)!, home = (k: string) => st().downtime!.hideouts[user(k).userId].sceneId, mapOf = async (id: string) => parseMap((await repo.sceneCatalog!.get(cid, id))!.published_metadata)!;
  const scene = async (k: string) => (await repo.sceneRuntime!.assignments(cid)).find((a) => a.user_id === user(k).userId)!.scene_id!;
  const stands = async (k: string) => { const id = await scene(k), t = (await repo.sceneMotion!.localSnapshot(cid, id, user(k).userId, user(k).tokenIds)).tokens[0]; return hexAt(await mapOf(id), t); };
  it('first a portal opens at home, then one walks through: out in front of the own one; shaping it, and home again', async () => {
    expect((await down('hannah', { action: 'openPortal' })).status).toBe(409); expect((await down('gm', { action: 'start', mode: 'home' })).status).toBe(200); expect((await down('hannah')).body.group).toMatchObject({ open: true, here: false, member: false });
    const at = await scene('hannah'), open = await down('hannah', { action: 'openPortal' }); expect(open.status, JSON.stringify(open.body)).toBe(200); expect(await scene('hannah')).toBe(at); expect(gateOf(await mapOf(home('hannah')))).toBeTruthy(); expect((await down('hannah')).body.group).toMatchObject({ member: true, here: false });
    for (const k of ['hannah', 'jean']) { const r = await down(k, { action: 'joinGroup' }); expect(r.status, JSON.stringify(r.body)).toBe(200); }
    expect(await stands('hannah')).toEqual(portalStep(0)); expect(await stands('jean')).toEqual(portalStep(1));
    const map = parseMap((await down('hannah')).body.group.map)!, next = { ...map, hex: paintHexes(paintHexes(map.hex!, ['5,0'], 'fountain'), ['0,0'], 'throne') }, saved = await down('hannah', { action: 'saveGroup', base: map, map: next }); expect(saved.status, JSON.stringify(saved.body)).toBe(200); expect(saved.body.message).toMatch(/stay where they are/);
    const now = decodeTiles(parseMap((await down('jean')).body.group.map)!.hex!); expect(now.get('5,0')!.id).toBe('fountain'); expect(now.get('0,0')!.id).toBe('obelisk');
    expect((await down('hannah', { action: 'goHome' })).status).toBe(200); expect(distance(await stands('hannah'), gateOf(await mapOf(home('hannah')))!)).toBe(1);
    expect((await down('jean', { action: 'leaveGroup' })).status).toBe(200); expect((await down('jean')).body.group).toMatchObject({ member: false, here: false }); expect(gateOf(await mapOf(home('jean')))).toBeNull(); expect((await mapOf(st().downtime!.group!.sceneId)).nodes.filter((n) => n.id.startsWith('portal-'))).toHaveLength(1);
    expect((await down('gm', { action: 'end' })).status).toBe(200); expect((await down('hannah')).body.group.open).toBe(false); expect(st().downtime!.group!.members).toEqual([user('hannah').userId]);
  });
  it('the portals: one’s own leads home, at a friend’s one knocks and is let in; back again', async () => {
    await down('gm', { action: 'start', mode: 'home' }); for (const k of ['hannah', 'jean']) await down(k, { action: 'joinGroup' });
    expect((await down('hannah', { action: 'gate', portal: 5 })).status).toBe(404); expect((await down('hannah', { action: 'gate', portal: 1 })).body.message).toMatch(/knock at Aster’s portal/); expect((await down('hannah', { action: 'gate', portal: 1 })).body.message).toMatch(/not answered/);
    const call = ((await down('jean')).body as unknown as { knocks: Array<{ id: string; name: string }> }).knocks; expect(call).toEqual([{ id: expect.any(String), name: 'Sinna' }]); expect((await down('hannah', { action: 'answer', id: call[0].id, ok: true })).status).toBe(404);
    const yes = await down('jean', { action: 'answer', id: call[0].id, ok: true }); expect(yes.status, JSON.stringify(yes.body)).toBe(200); expect(await scene('hannah')).toBe(home('jean')); expect(distance(await stands('hannah'), gateOf(await mapOf(home('jean')))!)).toBe(1); expect((await down('hannah')).body.group).toMatchObject({ open: true, here: false, guestOf: 'Aster' });
    await down('hannah', { action: 'joinGroup' }); expect((await down('hannah', { action: 'gate', portal: 0 })).status).toBe(200); expect(await scene('hannah')).toBe(home('hannah'));
    await down('hannah', { action: 'joinGroup' }); await down('hannah', { action: 'gate', portal: 1 }); const again = ((await down('jean')).body as unknown as { knocks: Array<{ id: string }> }).knocks[0]; expect((await down('jean', { action: 'answer', id: again.id, ok: false })).body.message).toMatch(/stays outside/);
  });
  it('APEX 4.9: heroes, not players, stand on the portals – also after another hero is played; the land under what is fixed may rise; a rune table at home and here', async () => {
    await down('gm', { action: 'start', mode: 'home' }); await down('hannah', { action: 'openPortal' }); await down('hannah', { action: 'joinGroup' }); const id = st().downtime!.group!.sceneId, hero = user('hannah').tokenIds[0], name = async () => (await mapOf(id)).nodes.find((n) => n.id === 'portal-0')!.label;
    expect(await name()).toBe(st().tokens[hero].name); st().tokens[hero].name = 'Ragnar'; await down('hannah'); expect(await name()).toBe('Ragnar'); await renewOldGroup(repo, cid); expect((await repo.sceneCatalog!.get(cid, home('hannah')))!.name).toBe('Hideout · Ragnar');
    for (const s of [id, home('hannah')]) expect([...decodeTiles((await mapOf(s)).hex!).values()].some((t) => t.id === RUNES)).toBe(true);
    const base = await mapOf(id), all = hexesInRange(ORIGIN, base.hex!.radius).map(hexKey), m = mergeHome(base, base, { ...base, hex: setHeights(base.hex!, all, () => 2) }, FIXED)!; expect(m.refused).toBe(0); expect(new Set(m.map.hex!.heights)).toEqual(new Set(['2'])); expect(decodeTiles(m.map.hex!)).toEqual(decodeTiles(base.hex!));
  });
  it('APEX 4.9: one sits down on a bench beside one and sits until one walks away; what a companion wears can be looked at', async () => {
    await down('gm', { action: 'start', mode: 'home' }); await down('hannah', { action: 'joinGroup' }); const id = st().downtime!.group!.sceneId, hero = user('hannah').tokenIds[0], map = await mapOf(id), bench = [...decodeTiles(map.hex!)].find(([, t]) => t.id === 'bench')![0], at = hexesInRange(parseKey(bench), 1).find((h) => decodeTiles(map.hex!).get(hexKey(h))?.id === 'cobbles')!;
    const gm = { id: user('gm').userId, campaignId: cid, role: 'gm', profileKey: 'gm', displayName: 'GM', tokenIds: [] } as never; expect((await request('hannah', 'rest', { action: 'sit', tokenId: hero, hex: bench })).status).toBe(409);
    await placePc(gm, repo, id, hero, hexCentre(map, at)); const r = await request('hannah', 'rest', { action: 'sit', tokenId: hero, hex: bench }); expect(r.status, JSON.stringify(r.body)).toBe(200); const seen = async () => ((await request('hannah', 'state')).body as { scene: { seated?: string[] } }).scene.seated; expect(await seen()).toEqual([hero]); expect(hexKey(await stands('hannah'))).toBe(bench);
    await placePc(gm, repo, id, hero, hexCentre(map, at)); expect(await seen()).toBeUndefined();
    st().tokens[hero].inventory = [{ id: 'w', name: 'Axe', kind: 'weapon', quantity: 1 }, { id: 'p', name: 'Secret letter', kind: 'misc', quantity: 1 }] as never; st().tokens[hero].equipment = { slots: { main1: 'w' }, activeSet: 1, resting: false, restingKeep: [] }; const look = (await request('jean', 'heroes', { action: 'inspect', tokenId: hero })).body as { hero: { inventory: Array<{ name: string }> } }; expect(look.hero.inventory.map((i) => i.name)).toEqual(['Axe']);
  });
  it('another land with one click, by the members too (only lands for hideouts); back once; one with plots is laid out anew by itself', async () => {
    await down('gm', { action: 'start', mode: 'home' }); for (const k of ['hannah', 'jean']) await down(k, { action: 'joinGroup' });
    const g = () => st().downtime!.group!, terrain = async () => JSON.stringify((await mapOf(g().sceneId)).hex!.terrain), first = await terrain(), members = [...g().members], id = g().sceneId;
    expect((await down('hannah', { action: 'groupLand', biome: 'hell' })).status).toBe(400); expect((await down('gm', { action: 'groupLand', biome: 'nowhere' })).status).toBe(400); expect((await down('hannah', { action: 'groupLand', biome: 'swamp', variant: 'boss' })).status).toBe(400);
    const r = await down('hannah', { action: 'groupLand', biome: 'swamp', variant: 'water' }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(g()).toMatchObject({ sceneId: id, biome: 'swamp', variant: 'water', members, last: { biome: 'meadow' } }); expect(await terrain()).not.toBe(first); expect((await repo.sceneCatalog!.get(cid, g().last!.sceneId))!.archived).toBe(true);
    expect((await down('jean', { action: 'groupBack' })).status).toBe(200); expect(await terrain()).toBe(first); expect(g().biome).toBe('meadow'); expect((await down('gm', { action: 'groupLand', biome: 'hell' })).status).toBe(200); await down('gm', { action: 'groupBack' });
    // from before 4.8: whoever looks first renews it, once; the chest of a fallen hero keeps a place
    const { members: _m, ...old } = g(); void _m; repo.states.get(cid)!.state.heroes = { graves: [{ id: 'fallen', name: 'Old Tom', hex: '-9,2', items: [], currency: { gold: 3 } }] } as never;
    repo.states.get(cid)!.state.downtime = { ...st().downtime!, group: { ...old, plots: [members[0], null, members[1], null, null, null], v: 45, last: undefined } as never }; await Promise.all([down('hannah'), down('jean')]); const renewed = await terrain(); expect(g()).toMatchObject({ v: 48, members }); expect((g() as unknown as { plots?: unknown }).plots).toBeUndefined();
    const kept = [...(repo as unknown as { scenes: Map<string, { name: string; archived: boolean }> }).scenes?.values?.() ?? []]; if (kept.length) expect(kept.filter((x) => x.name === 'Group hideout – before 4.8')).toMatchObject([{ archived: true }]);
    const t = decodeTiles((await mapOf(id)).hex!), hex = st().heroes!.graves![0].hex!; expect(hex).toBe(hexKey(GRAVE_SPOTS[0])); expect(t.get(hex as never)!.id).toBe('chest'); await down('hannah'); expect(await terrain()).toBe(renewed);
  });
  it('an item goes from pack to pack – not somebody else’s, not a bound one', async () => {
    const h = repo.profileList.find((p) => p.key === 'hannah')!.tokenIds[0], to = (await down('hannah')).body.friends[0].tokenId; st().tokens[h].inventory = [{ id: 'a1', name: 'Rope', quantity: 3 } as never, { id: 'b1', name: 'Ring', quantity: 1, bound: true } as never];
    const had = st().tokens[to].inventory.length, r = await down('hannah', { action: 'sendItem', tokenId: h, itemId: 'a1', to, quantity: 2 }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(st().tokens[h].inventory.find((i) => i.id === 'a1')!.quantity).toBe(1); expect(st().tokens[to].inventory.length).toBe(had + 1);
    expect((await down('hannah', { action: 'sendItem', tokenId: h, itemId: 'b1', to })).status).toBe(409); expect((await down('hannah', { action: 'sendItem', tokenId: to, itemId: 'x', to: h })).status).toBe(403);
  });
});
