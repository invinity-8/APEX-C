/** APEX 4.8 – bedding, meals and the quick slots. */
import { beforeEach, describe, expect, it } from 'vitest';
import { baseItem } from '../src/game/items/bases';
import { createItem } from '../src/game/items/instance';
import { seededRng } from '../src/game/items/generate';
import { BEDDING, MEALS, beddingOf, chooseKit, mealOf, potionKinds, setQuick, sumRest } from '../src/game/restKit';
import { useOf } from '../src/game/potions';
import type { Item, Token } from '../src/game/types';
import { createDemoState } from '../src/data/demo';
import { handleApi, resetSchemaCache } from '../src/server/api';
import { emptySheet } from '../src/game/sheet';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

const make = (base: string, id = base, n = 1, rarity: 'normal' | 'magic' | 'rare' = 'normal', level = 1) => createItem(baseItem(base)!, { id, rarity, itemLevel: level, rng: seededRng(7), quantity: n });
const heals = (i: Item) => useOf(i)?.kind === 'heal';
describe('what the night takes', () => {
  it('every bedding and meal is a real thing; better ones do a little more, modifiers on bedding count', () => {
    for (const id of [...Object.keys(BEDDING), ...Object.keys(MEALS)]) expect(baseItem(id), id).toBeTruthy();
    const plain = beddingOf(make('srd-bedroll'))!; expect(plain).toEqual({ fast: 0, temp: 0, dice: 0 }); const rare = make('apex-silken-camp-bed', 'x', 1, 'rare', 20); expect(rare.mods!.length).toBeGreaterThanOrEqual(1); expect(rare.rarity).toBe('rare');
    const b = beddingOf(rare)!; expect(b.fast + b.temp + b.dice).toBeGreaterThan(42); expect(sumRest(b, mealOf(make('apex-banquet-of-heroes')), { fast: 99, temp: 99, dice: 9 })).toEqual({ fast: 60, temp: 20, dice: 4 }); expect(mealOf(make('srd-torch'))).toBeNull();
  });
  it('the best bedding and the plainest meal lie ready; something missing is named', () => {
    const t = { inventory: [make('srd-bedroll'), make('apex-down-sleeping-bag'), make('apex-hearty-stew'), make('srd-rations-1-day')] } as Token, k = chooseKit(t); expect(k).toMatchObject({ bed: { name: 'Down Sleeping Bag' }, food: { name: 'Rations (1 day)' } });
    expect(chooseKit(t, { food: 'apex-hearty-stew' })).toMatchObject({ food: { name: 'Hearty Stew' } }); expect(chooseKit({ inventory: [make('srd-bedroll')] })).toEqual({ missing: 'something to eat' });
  });
  it('every healing potion in the pack, each kind once, the weakest first; one is the chosen one', () => {
    const t = { inventory: [make('srd-potion-of-greater-healing'), make('srd-potion-of-healing', 'h', 3), make('srd-potion-of-healing', 'h2', 2), make('srd-torch')] } as Token; expect(potionKinds(t.inventory, heals).map((x) => [x.item.name, x.count])).toEqual([['Potion of Healing', 5], ['Potion of Greater Healing', 1]]);
    expect(setQuick(t, 'potion', t.inventory[3], heals)).toMatch(/healing/); expect(setQuick(t, 'potion', t.inventory[0], heals)).toBeNull(); expect(t.quick).toEqual({ potion: 'Potion of Greater Healing' }); setQuick(t, 'potion', null, heals); expect(t.quick).toEqual({});
  });
});
describe('on the server', () => {
  const cid = '48480001-0000-4000-8000-000000000001'; let repo: MemoryRepo, cookies: Record<string, string>; const keys = ['gm', 'hannah', 'jean'];
  const request = (who: string, op: string, body: unknown) => handleApi({ method: 'POST', op, body, query: {}, ip: '203.0.113.48', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[who] } }, repo);
  beforeEach(async () => { resetSchemaCache(); repo = new MemoryRepo(); cookies = {}; repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid); repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 }); for (const k of keys) { await activate(repo, cid, k, `${k}-test-password`); cookies[k] = (await request(k, 'login', { profile: k, password: `${k}-test-password` })).cookies![0].split(';')[0]; } });
  it('the first pack is found; the meal is eaten, the morning brings what both promise; without a meal no rest', async () => {
    const hero = repo.profileList.find((p) => p.key === 'hannah')!.tokenIds[0], st = () => repo.states.get(cid)!.state, t = () => st().tokens[hero], sheet = async () => (await repo.loadSheet(cid, hero))!.data as ReturnType<typeof emptySheet>;
    const row = await repo.loadSheet(cid, hero); await repo.saveSheet(cid, hero, { ...emptySheet(), hitPoints: { current: 5, max: 20, temp: 0 } }, row?.version ?? 0, 'test'); t().inventory = [make('apex-banquet-of-heroes', 'feast', 2)];
    const ask = await request('hannah', 'rest', { action: 'vote', kind: 'long', tokenId: hero, kit: { food: 'feast' } }); expect(ask.status, JSON.stringify(ask.body)).toBe(200); expect(t().inventory.some((i) => i.name === 'Bedroll')).toBe(true); expect(t().travelPack).toBe(true);
    expect((await request('gm', 'rest', { action: 'grant', kind: 'long', tokenIds: [hero] })).status).toBe(200); expect((await sheet()).hitPoints).toMatchObject({ current: 20, temp: 8 }); expect(t().inventory.find((i) => i.id === 'feast')!.quantity).toBe(1); expect(t().inventory.some((i) => i.name === 'Bedroll')).toBe(true); expect(st().rest!.kits).toBeUndefined();
    t().inventory = t().inventory.filter((i) => i.name === 'Bedroll'); const no = await request('hannah', 'rest', { action: 'vote', kind: 'long', tokenId: hero }); expect(no.status).toBe(409); expect((no.body as { error: string }).error).toMatch(/something to eat/);
    expect((await request('hannah', 'rest', { action: 'vote', kind: 'short', tokenId: hero })).status).toBe(200);
  });
});
