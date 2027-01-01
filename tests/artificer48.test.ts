/** APEX 4.8 – the artificer: infusions in plain things, the cannon that stands on the map; lances, darkvision and lights. */
import { beforeEach, describe, expect, it } from 'vitest';
import { baseItem, BASE_ITEMS } from '../src/game/items/bases';
import { createItem } from '../src/game/items/instance';
import { INFUSIONS, infuse, infusion, infusionProblem, infusionsAt, unfuse } from '../src/game/infusions';
import { uniqueDef } from '../src/game/items/uniques';
import { modifier } from '../src/game/items/modifiers';
import { sellOffer, DEFAULT_MERCHANT } from '../src/game/items/merchant';
import { canSalvage } from '../src/game/items/loot';
import { ancestryDarkvision, sheetSenses } from '../src/game/senses';
import { lanceTrouble } from '../src/game/weaponRules';
import { lightOf } from '../src/components/SceneSurface';
import { emptySheet } from '../src/game/sheet';
import { enemiesOf } from '../src/game/sceneCombat';
import { createDemoState } from '../src/data/demo';
import { handleApi, resetSchemaCache } from '../src/server/api';
import { battleSetup } from './battleSetup';
import { hexAt, hexCentre } from '../src/campaign/hexScene';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

const plain = (base: string, id = base) => createItem(baseItem(base)!, { id, rarity: 'normal', itemLevel: 1, rng: () => 0.3 });
const smith = (lvl: number, sub = '') => ({ ...emptySheet(), details: [{ id: 'c', label: 'Class & level', value: `Artificer ${lvl}${sub ? `, ${sub}` : ''}` }], attributes: [{ id: 'i', name: 'Intelligence', value: '18', modifier: '+4' }], hitPoints: { current: 20, max: 20, temp: 0 } });
describe('infusions', () => {
  it('every one fits something, lends what exists, and leaves the thing as it was', () => {
    expect([1, 2, 6, 10, 18].map(infusionsAt)).toEqual([0, 2, 3, 4, 6]);
    for (const x of INFUSIONS) { const b = BASE_ITEMS.find((y) => y.equip && !infusionProblem(x, plain(y.id), 20)); expect(b, x.id).toBeTruthy(); if (x.copies) expect(uniqueDef(x.copies), x.id).toBeTruthy(); for (const m of x.mods?.(20) ?? []) expect(modifier(m.modId), m.modId).toBeTruthy(); const i = plain(b!.id), was = structuredClone(i); infuse(i, x, 'hero', 20); expect(i.infusion!.id).toBe(x.id); expect(canSalvage({ equipment: undefined } as never, i, { role: 'player' } as never).ok).toBe(false); expect(sellOffer({ ...DEFAULT_MERCHANT, active: true }, { inventory: [i], equipment: undefined }, i)).toMatchObject({ refused: expect.any(String) }); unfuse(i); expect({ ...i, rev: 0 }).toEqual(was); }
  });
  it('never on top of other magic, never above the level', () => {
    const sword = plain('srd-longsword'), x = infusion('weapon')!; expect(infusionProblem(x, { ...sword, rarity: 'rare' }, 5)).toMatch(/plain/); expect(infusionProblem(x, { ...sword, rarity: 'unique', uniqueId: 'grandfather' }, 5)).toMatch(/plain/); expect(infusionProblem(infusion('cloak-elven')!, plain('apex-travelling-cloak'), 3)).toMatch(/level 6/); expect(infusionProblem(x, plain('srd-shield'), 5)).toMatch(/fit/);
  });
});
describe('on the server', () => {
  const cid = '48480002-0000-4000-8000-000000000001'; let repo: MemoryRepo, cookies: Record<string, string>; const keys = ['gm', 'hannah'];
  const request = (who: string, op: string, body: unknown) => handleApi({ method: 'POST', op, body, query: {}, ip: '203.0.113.49', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[who] } }, repo);
  beforeEach(async () => { resetSchemaCache(); repo = new MemoryRepo(); cookies = {}; repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid); repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 }); for (const k of keys) { await activate(repo, cid, k, `${k}-test-password`); cookies[k] = (await request(k, 'login', { profile: k, password: `${k}-test-password` })).cookies![0].split(';')[0]; } });
  it('at home, as many as the level allows; ending one makes room', async () => {
    const hero = repo.profileList.find((p) => p.key === 'hannah')!.tokenIds[0], t = () => repo.states.get(cid)!.state.tokens[hero], row = await repo.loadSheet(cid, hero); await repo.saveSheet(cid, hero, smith(3) as never, row?.version ?? 0, 'test'); t().inventory = [plain('srd-longsword', 'sword'), plain('srd-chain-shirt', 'shirt'), plain('srd-shield', 'shield')];
    const go = (infusionId: string, itemId: string) => request('hannah', 'rest', { action: 'infuse', tokenId: hero, infusion: infusionId, itemId }); expect((await go('weapon', 'sword')).status).toBe(409); await request('gm', 'downtime', { action: 'start', mode: 'home' });
    expect((await go('weapon', 'sword')).status).toBe(200); expect(t().inventory[0]).toMatchObject({ infusion: { id: 'weapon' }, mods: [{ modId: 'to-hit', value: 1 }] }); expect((await go('mind', 'shirt')).status).toBe(200); const third = await go('defense', 'shield'); expect(third.status).toBe(409); expect(JSON.stringify(third.body)).toMatch(/2 infusions/);
    expect((await request('hannah', 'rest', { action: 'unfuse', tokenId: hero, itemId: 'sword' })).status).toBe(200); expect(t().inventory[0].infusion).toBeUndefined(); expect(t().inventory[0].mods).toBeUndefined(); expect((await go('defense', 'shield')).status).toBe(200);
  });
  it('the cannon stands on the map, fires from there, and there is only one', async () => {
    const b = await battleSetup('48480003-0000-4000-8000-000000000001'), map = (await b.view()).scene!.map, me = await b.place(), h = hexAt(map, me), d = h.q > 0 ? -1 : 1; await b.saveSheet(smith(5, 'Artillerist') as never);
    const use = (feature: string, x: Record<string, unknown> = {}) => b.turn({ action: 'feature', tokenId: b.hero, feature: `power:${feature}`, ...x }), cannons = () => enemiesOf(b.st(), b.scene.id).filter((e) => e.name === 'Eldritch Cannon' && !e.defeated);
    expect((await use('cannon-protector')).status).toBe(422); const put = await use('eldritch-cannon', { point: hexCentre(map, { q: h.q + d, r: h.r }) }); expect(put.status, JSON.stringify(put.body)).toBe(200); expect(cannons()).toHaveLength(1); expect(cannons()[0]).toMatchObject({ hp: 25, ac: 18, side: 'ally' });
    const shield = await use('cannon-protector'); expect(shield.status, JSON.stringify(shield.body)).toBe(200); b.heroTurn(); expect((await use('eldritch-cannon', { point: hexCentre(map, { q: h.q + 2 * d, r: h.r }) })).status).toBe(200); expect(cannons()).toHaveLength(1);
  });
});
describe('small rules', () => {
  it('a lance belongs on a horse; who sees in the dark; who carries which light', () => {
    const lance = { name: 'Lance (equipped)', properties: ['reach' as const] }; expect(lanceTrouble(lance, false, 10)).toMatch(/foot/); expect(lanceTrouble(lance, true, 10)).toBeNull(); expect(lanceTrouble(lance, true, 5)).toMatch(/close/); expect(lanceTrouble({ ...lance, name: 'Spear' }, false, 5)).toBeNull();
    for (const x of ['Hill Dwarf', 'Wood Elf', 'Half-Elf', 'Tiefling', 'Half-Orc', 'Rock Gnome', 'Aasimar', 'Goblin']) expect(ancestryDarkvision(x), x).toBe(60); expect(ancestryDarkvision('Drow')).toBe(120); for (const x of ['Human', 'Halfling', 'Dragonborn', 'Minotaur', 'Satyr']) expect(ancestryDarkvision(x), x).toBe(0);
    expect(sheetSenses({ ...emptySheet(), abilities: [{ id: 'd', name: 'Darkvision', text: 'You see in the dark.' }] } as never).darkvisionFt).toBe(60);
    expect(lightOf({ kind: 'enemy', breed: 'Bandit' })).toEqual({}); expect(lightOf({ kind: 'enemy', breed: 'bandit wizard' }).light!.kind).toBe('spark'); expect(lightOf({ kind: 'enemy', breed: 'Magical sprite' }).light!.kind).toBe('body'); expect(lightOf({ kind: 'pc' }, [{ key: 'light', name: 'Dancing Lights' }]).light!.kind).toBe('spark'); expect(lightOf({ kind: 'pc' })).toEqual({});
  });
});
