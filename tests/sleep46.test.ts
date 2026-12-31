/** APEX 4.6 – sleeping: a bed for everybody, signing out to bed, the night all agree to, its long rest, and getting up. */
import { beforeEach, describe, expect, it } from 'vitest';
import { decodeTiles, hexAt } from '../src/campaign/hexScene';
import type { SceneMap } from '../src/campaign/maps';
import { createDemoState } from '../src/data/demo';
import { hexKey } from '../src/game/hex';
import { SLEEP_MS, dawnAfter, eveningAfter, isBed, passTime } from '../src/game/sleep';
import { nowMinute } from '../src/game/worldTime';
import { handleApi, resetSchemaCache } from '../src/server/api';
import type { PlayerPayload } from '../src/server/protocol';
import { fighter } from './battleSetup';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

it('whatever the hour, the time flies in twenty seconds and is real again afterwards', () => {
  const t0 = 1_000_000_000_000; expect(dawnAfter(22 * 60)).toBe(30 * 60); expect(dawnAfter(3 * 60)).toBe(6 * 60); expect(eveningAfter(9 * 60)).toBe(18 * 60); expect(eveningAfter(19 * 60)).toBe(42 * 60); expect(SLEEP_MS).toBeLessThanOrEqual(20_000);
  for (const h of [3, 9, 14, 22]) { const until = dawnAfter(h * 60), w = passTime({ minute: h * 60 }, until, t0); expect(nowMinute(w, t0 + SLEEP_MS)).toBeCloseTo(until, 3); expect(nowMinute(w, t0 + SLEEP_MS / 2)).toBeCloseTo((h * 60 + until) / 2, 3); expect(nowMinute(w, t0 + SLEEP_MS + 60 * 60_000)).toBeCloseTo(until + 60, 3); }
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
  const later = (ms: number) => { const s = st(); if (s.worldTime?.runningSince) s.worldTime = { ...s.worldTime, runningSince: s.worldTime.runningSince - ms }; if (s.sleep) s.sleep = { ...s.sleep, beds: Object.fromEntries(Object.entries(s.sleep.beds).map(([k, x]) => [k, x.nap ? { ...x, nap: x.nap - ms } : x])) }; };
  it('all lie down, one says “until morning”, at noon: twenty seconds later everybody is rested', async () => {
    at(12); const own = st().downtime!.hideouts[user(a).userId].sceneId, map = (await repo.sceneCatalog.get(cid, own))!.published_metadata as unknown as SceneMap, tiles = decodeTiles(map.hex!); expect([...tiles.values()].some((t) => isBed(t.id))).toBe(true);
    const r = await rest(a, { action: 'sleep', tokenId: A }); expect(r.status, text(r)).toBe(200); const bed = st().sleep!.beds[A]; expect(bed.scene).toBe(own); expect(st().sleep!.night).toBeUndefined();
    const v = (await request(a, 'state')).body as PlayerPayload & { scene: { asleep?: string[]; motion?: { tokens: Array<{ tokenId: string; x: number; y: number }> } } }; expect(v.scene.asleep).toEqual([A]); expect(hexKey(hexAt(map, v.scene.motion!.tokens.find((t) => t.tokenId === A)!))).toBe(bed.hex);
    expect((await rest(b, { action: 'sleep', tokenId: B })).status).toBe(200); expect(st().sleep!.night).toBeUndefined(); expect((await rest(a, { action: 'agree', yes: 'morning' })).status).toBe(200); expect(st().sleep!.night!.who.sort()).toEqual([A, B].sort());
    await rest(a, { action: 'nightCheck' }); expect(await hp(A)).toBe(20); later(21_000); await rest(b, { action: 'nightCheck' }); await rest(a, { action: 'nightCheck' }); expect(await hp(A)).toBe(40); expect(await hp(B)).toBe(40); expect(st().sleep).toBeUndefined(); expect(st().worldTime).toMatchObject({ rate: 1 }); expect(nowMinute(st().worldTime!) / 60 % 24).toBeCloseTo(6, 1);
  });
  it('alone while a friend is up: rested in twenty seconds, too, and the clock of the world stays', async () => {
    at(14); await rest(a, { action: 'sleep', tokenId: A }); await rest(a, { action: 'agree', yes: 'morning' }); expect(st().sleep!.night).toBeUndefined(); expect(st().sleep!.beds[A].nap).toBeGreaterThan(Date.now()); await rest(a, { action: 'nightCheck' }); expect(await hp(A)).toBe(20);
    later(21_000); await rest(a, { action: 'nightCheck' }); expect(await hp(A)).toBe(40); expect(await hp(B)).toBe(20); expect(st().sleep).toBeUndefined(); expect(nowMinute(st().worldTime!) / 60 % 24).toBeCloseTo(14, 0);
  });
  it('waiting for the evening brings no rest and needs everybody', async () => {
    at(10); await rest(a, { action: 'sleep', tokenId: A }); await rest(a, { action: 'agree', yes: 'evening' }); expect(st().sleep!.night).toBeUndefined(); expect(st().sleep!.beds[A].nap).toBeUndefined(); await rest(b, { action: 'sleep', tokenId: B }); expect(st().sleep!.night).toMatchObject({ kind: 'evening' });
    later(21_000); await rest(a, { action: 'nightCheck' }); expect(await hp(A)).toBe(20); expect(nowMinute(st().worldTime!) / 60 % 24).toBeCloseTo(18, 1); expect(st().sleep).toBeUndefined();
  });
  it('signing out at home puts one to bed; who is gone holds nobody up; getting up stops it; the GM brings the morning at once', async () => {
    at(22); await request(b, 'logout', {}); expect(st().sleep!.beds[B]).toMatchObject({ out: true });
    const r = await rest(a, { action: 'sleep', tokenId: A, yes: 'morning' }); expect(r.status, text(r)).toBe(200); expect(st().sleep!.night!.who.sort()).toEqual([A, B].sort());
    await rest(a, { action: 'wake' }); expect(st().sleep!.night).toBeUndefined(); expect(st().worldTime!.rate).toBe(1); expect(await hp(A)).toBe(20); expect(st().sleep!.beds[B]).toBeTruthy();
    await rest(a, { action: 'sleep', tokenId: A, yes: 'morning' }); expect((await rest(a, { action: 'nightRate', rate: 'dawn' })).status).toBe(403); expect((await rest('gm', { action: 'nightRate', rate: 'dawn' })).status).toBe(200); expect(await hp(B)).toBe(40); expect(st().sleep!.beds[A]).toBeUndefined(); expect(st().sleep!.beds[B]).toMatchObject({ out: true });
  });
  it('nobody sleeps on the road, and signing out there changes nothing', async () => {
    await dt('gm', { action: 'end' }); expect((await rest(a, { action: 'sleep', tokenId: A })).status).toBe(409); expect((await request(a, 'logout', {})).status).toBe(200); expect(st().sleep).toBeUndefined();
  });
});
