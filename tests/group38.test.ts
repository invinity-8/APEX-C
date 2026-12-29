/** APEX 3.8 – the group hideout: plots, growth, shaping it together, and sending things to each other. */
import { beforeEach, describe, expect, it } from 'vitest';
import { mergeHome, moveIn, newGroupHome, plotCentre, plotOf, PLOTS, radiusFor } from '../src/campaign/groupHome';
import { decodeTiles, hexAt, paintHexes, passable } from '../src/campaign/hexScene';
import { parseMap } from '../src/campaign/maps';
import { hexKey } from '../src/game/hex';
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
  it('an item goes from pack to pack – not somebody else’s, not a bound one', async () => {
    const h = repo.profileList.find((p) => p.key === 'hannah')!.tokenIds[0], to = (await down('hannah')).body.friends[0].tokenId; st().tokens[h].inventory = [{ id: 'a1', name: 'Rope', quantity: 3 } as never, { id: 'b1', name: 'Ring', quantity: 1, bound: true } as never];
    const had = st().tokens[to].inventory.length, r = await down('hannah', { action: 'sendItem', tokenId: h, itemId: 'a1', to, quantity: 2 }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(st().tokens[h].inventory.find((i) => i.id === 'a1')!.quantity).toBe(1); expect(st().tokens[to].inventory.length).toBe(had + 1);
    expect((await down('hannah', { action: 'sendItem', tokenId: h, itemId: 'b1', to })).status).toBe(409); expect((await down('hannah', { action: 'sendItem', tokenId: to, itemId: 'x', to: h })).status).toBe(403);
  });
});
