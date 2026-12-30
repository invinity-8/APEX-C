/** APEX 4.6 – sleeping: a bed for everybody, signing out to bed, the night all agree to, its long rest, and getting up. */
import { beforeEach, describe, expect, it } from 'vitest';
import { decodeTiles, hexAt } from '../src/campaign/hexScene';
import type { SceneMap } from '../src/campaign/maps';
import { createDemoState } from '../src/data/demo';
import { hexKey } from '../src/game/hex';
import { dawnAfter, isBed, passNight } from '../src/game/sleep';
import { nowMinute } from '../src/game/worldTime';
import { handleApi, resetSchemaCache } from '../src/server/api';
import type { PlayerPayload } from '../src/server/protocol';
import { fighter } from './battleSetup';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

it('the night runs fast until dawn and in real time afterwards, however late somebody looks', () => {
  const t0 = 1_000_000_000_000, w = passNight({ minute: 22 * 60 }, 12, undefined, t0), min = 60_000; expect(dawnAfter(22 * 60)).toBe(30 * 60); expect(dawnAfter(3 * 60)).toBe(6 * 60);
  expect(nowMinute(w, t0 + 10 * min)).toBe(24 * 60); expect(nowMinute(w, t0 + 40 * min)).toBe(30 * 60); expect(nowMinute(w, t0 + 100 * min)).toBe(31 * 60);
});
describe('in the hideout', () => {
  const cid = '46460001-0000-4000-8000-000000000001'; let repo: MemoryRepo, cookies: Record<string, string>;
  const request = async (who: string, op: string, body?: unknown, query: Record<string, string> = {}) => handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.40', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[who] } }, repo);
  const user = (key: string) => repo.profileList.find((p) => p.key === key)!, st = () => repo.states.get(cid)!.state, dt = (who: string, body: Record<string, unknown>) => request(who, 'downtime', body);
  const others = () => repo.profileList.filter((p) => p.role === 'player').map((p) => p.key); let a: string, b: string, A: string, B: string;
  const hp = async (id: string) => ((await repo.loadSheet(cid, id))!.data as { hitPoints: { current: number } }).hitPoints.current;
  beforeEach(async () => {
    resetSchemaCache(); repo = new MemoryRepo(); cookies = {}; repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid); repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 });
    [a, b] = others(); for (const key of ['gm', a, b]) { await activate(repo, cid, key, `${key}-test-password`); cookies[key] = (await request(key, 'login', { profile: key, password: `${key}-test-password` })).cookies![0].split(';')[0]; }
    A = user(a).tokenIds[0]; B = user(b).tokenIds[0]; for (const id of [A, B]) await repo.saveSheet(cid, id, { ...fighter(), hitPoints: { current: 20, max: 40, temp: 0 } }, 0, 'test');
    expect((await dt('gm', { action: 'start', mode: 'home' })).status).toBe(200);
  });

  const rest = (who: string, x: Record<string, unknown>) => request(who, 'rest', x), at = (hour: number) => { const s = st(); s.worldTime = { minute: hour * 60, runningSince: Date.now(), rate: 1 }; };
  const text = (r: { body: unknown }) => JSON.stringify(r.body);
  it('all lie down and agree in the evening: the night passes, then everybody is rested', async () => {
    at(12); const own = st().downtime!.hideouts[user(a).userId].sceneId, map = (await repo.sceneCatalog.get(cid, own))!.published_metadata as unknown as SceneMap, tiles = decodeTiles(map.hex!); expect([...tiles.values()].some((t) => isBed(t.id))).toBe(true);
    const r = await rest(a, { action: 'sleep', tokenId: A }); expect(r.status, text(r)).toBe(200); const bed = st().sleep!.beds[A]; expect(bed.scene).toBe(own);
    const v = (await request(a, 'state')).body as PlayerPayload & { scene: { asleep?: string[]; motion?: { tokens: Array<{ tokenId: string; x: number; y: number }> } } }; expect(v.scene.asleep).toEqual([A]); expect(hexKey(hexAt(map, v.scene.motion!.tokens.find((t) => t.tokenId === A)!))).toBe(bed.hex);
    expect((await rest(a, { action: 'agree' })).status).toBe(409); at(21); expect((await rest(a, { action: 'agree' })).status).toBe(200); expect(st().sleep!.night).toBeUndefined(); expect(st().sleep!.need!.map((n) => n.id).sort()).toEqual([A, B].sort());
    expect((await rest(b, { action: 'sleep', tokenId: B, yes: true })).status).toBe(200); expect(st().sleep!.night!.who.sort()).toEqual([A, B].sort()); expect(st().worldTime!.rate).toBe(12); expect(await hp(A)).toBe(20);
    await rest(a, { action: 'nightCheck' }); expect(await hp(A)).toBe(20); expect((await rest(a, { action: 'nightRate', rate: 'dawn' })).status).toBe(403);
    const m = await rest('gm', { action: 'nightRate', rate: 'dawn' }); expect(m.status, text(m)).toBe(200); expect(await hp(A)).toBe(40); expect(await hp(B)).toBe(40); expect(st().sleep).toBeUndefined(); expect(st().worldTime).toMatchObject({ rate: 1 }); expect(nowMinute(st().worldTime!) / 60 % 24).toBeCloseTo(6, 1);
  });
  it('signing out at home puts one to bed; who is gone holds nobody up; getting up ends the night without a rest', async () => {
    at(22); await request(b, 'logout', {}); expect(st().sleep!.beds[B]).toMatchObject({ out: true }); expect(st().sleep!.night).toBeUndefined();
    const r = await rest(a, { action: 'sleep', tokenId: A, yes: true }); expect(r.status, text(r)).toBe(200); expect(st().sleep!.night!.who.sort()).toEqual([A, B].sort());
    await rest(a, { action: 'wake' }); expect(st().sleep!.night).toBeUndefined(); expect(st().worldTime!.rate).toBe(1); expect(await hp(A)).toBe(20); expect(st().sleep!.beds[B]).toBeTruthy();
    // a night that has run out by itself: the first one to look brings the morning, once
    await rest(a, { action: 'sleep', tokenId: A, yes: true }); const s = st(); s.worldTime = { ...s.worldTime!, runningSince: Date.now() - 60 * 60_000 }; await rest(a, { action: 'nightCheck' }); expect(await hp(B)).toBe(40); expect(st().sleep!.beds[A]).toBeUndefined(); expect(st().sleep!.beds[B]).toMatchObject({ out: true });
  });
  it('nobody sleeps on the road, and signing out there changes nothing', async () => {
    await dt('gm', { action: 'end' }); expect((await rest(a, { action: 'sleep', tokenId: A })).status).toBe(409); expect((await request(a, 'logout', {})).status).toBe(200); expect(st().sleep).toBeUndefined();
  });
});
