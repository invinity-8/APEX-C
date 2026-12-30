/** APEX 4.3 – quills, choosing and writing heroes, the way to the Hall of Heroes, the chest that stays, and the rare finds. */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoState } from '../src/data/demo';
import { handleApi, resetSchemaCache } from '../src/server/api';
import { parseMap } from '../src/campaign/maps';
import { decodeTiles } from '../src/campaign/hexScene';
import { deedsOf, MAX_HEROES, QUILL_CHANCE, rollStats, sameScores, statOf, type HeroesState } from '../src/game/heroes';
import { forgetRules, rulesRequest } from '../src/server/rules';
import type { ClassBook, RulesCore } from '../src/game/rules5e';
import { newHero, planLevel, takeLevel, type NewHero } from '../src/game/characterBuild';
import { ABILITY_IDS, type AbilityId } from '../src/game/ownNumbers';
import { emptySheet } from '../src/game/sheet';
import type { AuthUser } from '../src/server/repo';
import { enemiesOf } from '../src/game/sceneCombat';
import { setQuillDice } from '../src/server/sceneTurns';
import { battleSetup, fighter, STEP } from './battleSetup';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

describe('the dice', () => {
  it('four dice, the lowest does not count, six times', () => { const r = rollStats(() => 4); expect(r).toHaveLength(6); expect(statOf([1, 5, 6, 3])).toBe(14); expect(statOf([6, 6, 6, 6])).toBe(18); expect(sameScores([[1, 5, 6, 3], [2, 2, 2, 2]], [6, 14])).toBe(true); expect(sameScores([[1, 5, 6, 3], [2, 2, 2, 2]], [15, 6])).toBe(false); });
  it('the journal becomes deeds; quills are rarer than anything', () => {
    const d = deedsOf([{ id: 'a', day: 1, kind: 'fight', what: ['Goblin 1', 'Goblin 2', 'Wolf'], with: ['Aster'], how: 'final' }, { id: 'b', day: 1, kind: 'fight', what: ['Ogre'], how: 'fled' }, { id: 'c', day: 2, kind: 'find', what: ['Sun Blade'] }], 4); expect(d.record).toEqual({ fights: 1, foes: 3, finds: 1, tier: 4 }); expect(d.deeds.join(' ')).toMatch(/Won 1 fight, most of them against Goblin, Wolf.*tier 4.*Sun Blade.*Aster/s);
    // about seventy won fights up to level 10: one black quill at the most, as a rule
    expect(1 - (1 - QUILL_CHANCE.black) ** 70).toBeGreaterThan(0.4); expect(1 - (1 - QUILL_CHANCE.black) ** 70).toBeLessThan(0.65); expect(QUILL_CHANCE.white).toBeLessThan(QUILL_CHANCE.black / 3);
  });
});
describe('on the server', () => {
  const cid = '43430002-0000-4000-8000-000000000001'; let repo: MemoryRepo, cookies: Record<string, string>;
  const request = (who: string, op: string, body?: unknown, query: Record<string, string> = {}) => handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.43', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[who] } }, repo);
  type View = { heroes: Array<{ tokenId: string; active: boolean; name: string; level: number | null }>; quills: { black: number; white: number; spent: number }; draft: { rolls: number[][] } | null; hall: Array<{ id: string; mine: boolean; epitaph: string; deeds: string[] }>; graves: NonNullable<HeroesState['graves']>; found: Array<{ id: string }>; rolls?: number[][]; error?: string; message?: string; tokenId?: string; roll?: number };
  const st = () => repo.states.get(cid)!.state, h = async (who: string, body?: unknown) => { const r = await request(who, 'heroes', body); return { status: r.status, body: r.body as View }; }, ok = async (who: string, body: unknown) => { const r = await h(who, body); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
  const six = async (who: string) => {
    const start = (await ok(who, { action: 'begin' })).rolls!;
    expect(start).toEqual([[], [], [], [], [], []]);
    expect((await h(who, { action: 'rollStat', index: 6 })).status).toBe(400);
    let dice = start;
    for (const index of [4, 1, 0, 3, 5, 2]) {
      dice = (await ok(who, { action: 'rollStat', index })).rolls!;
      expect(dice[index]).toHaveLength(4);
      expect((await ok(who, { action: 'rollStat', index })).rolls).toEqual(dice);
    }
    return dice;
  };
  const mine = (k: string) => repo.profileList.find((p) => p.key === k)!.tokenIds;
  beforeEach(async () => { resetSchemaCache(); forgetRules(); repo = new MemoryRepo(); cookies = {}; repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid); repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 }); for (const k of ['gm', 'hannah', 'jean']) { await activate(repo, cid, k, `${k}-test-password`); cookies[k] = (await request(k, 'login', { username: k, password: `${k}-test-password` })).cookies![0].split(';')[0]; } });
  const write = async (rolls: number[][], cls = 'fighter') => {
    const u = { id: 'x', campaignId: cid, role: 'player', displayName: 'x', tokenIds: [] } as unknown as AuthUser, get = async (q: Record<string, string>) => (await rulesRequest(u, 'GET', q, null, repo)).body, core = (await get({ part: 'core' })) as RulesCore, book = (await get({ part: 'class', slug: cls })) as ClassBook, s = rolls.map(statOf), scores = Object.fromEntries(ABILITY_IDS.map((a, i) => [a, s[i]])) as Record<AbilityId, number>;
    const hero: NewHero = { name: 'Brakka', race: 'dwarf', subrace: 'hill-dwarf', speed: 25, cls, scores, extra: {}, background: 'Soldier', skills: ['Athletics', 'Perception', 'Survival', 'Intimidation'] }, base = newHero(core, hero, emptySheet()), plan = planLevel(core, book, base, 1)!; return { ancestryPoints: { race: hero.race, subrace: hero.subrace, extra: { con: 2, wis: 1 } }, scores, cls, name: 'Brakka', sheet: takeLevel(base, plan, { hp: plan.average, features: plan.features, options: [], spells: [] }) };
  };

  it('a quill is spent once, the dice stay, nothing else than them is accepted, and the new hero starts at level 1 with a kit', async () => {
    const before = (await h('hannah')).body; expect(before.quills).toEqual({ black: 1, white: 0, spent: 1 }); expect(before.heroes).toHaveLength(1); expect((await h('hannah', { action: 'finish', name: 'X', sheet: emptySheet(), scores: {} })).status).toBe(409);
    const a = await six('hannah'), b = (await ok('hannah', { action: 'begin' })).rolls!; expect(b).toEqual(a); expect(a.flat().every((d) => d >= 1 && d <= 6)).toBe(true); expect((await h('hannah')).body.quills).toEqual({ black: 0, white: 0, spent: 2 });
    const w = await write(a); expect((await h('hannah', { action: 'finish', ...w, scores: { ...w.scores, str: 18, dex: 18 } })).status).toBe(422);
    const lie = structuredClone(w.sheet); lie.attributes.find((x) => /charisma/i.test(x.name))!.value = '25'; expect((await h('hannah', { action: 'finish', ...w, sheet: lie })).status).toBe(422); const high = structuredClone(w.sheet); high.details.find((d) => /class/i.test(d.label))!.value = 'Level 5 Dwarf Fighter'; expect((await h('hannah', { action: 'finish', ...w, sheet: high })).status).toBe(422);
    const id = (await ok('hannah', { action: 'finish', ...w })).tokenId!; expect((await h('hannah', { action: 'finish', ...w })).status).toBe(409); expect((await h('hannah', { action: 'begin' })).status).toBe(409);
    const v = (await h('hannah')).body; expect(v.heroes.map((x) => [x.name, x.active, x.level])).toEqual([['Sinna', true, null], ['Brakka', false, 1]]); expect(st().tokens[id]).toBeUndefined();
    expect((await h('jean', { action: 'choose', tokenId: id })).status).toBe(403); await ok('hannah', { action: 'choose', tokenId: id }); expect(mine('hannah')).toEqual([id]); expect(st().tokens.sinna).toBeUndefined(); const t = st().tokens[id]; expect(t.equipment!.slots.main1).toBeTruthy(); expect(t.equipment!.slots.chest).toBeTruthy(); expect(t.currency!.gold).toBe(15);
    expect((await request('hannah', 'state', undefined, { campaign: cid })).body).toMatchObject({ activeCharacter: id }); expect((await request('hannah', 'sheet', undefined, { token: id })).status).toBe(200); expect((await request('hannah', 'sheet', undefined, { token: 'sinna' })).status).toBe(404);
    await ok('hannah', { action: 'choose', tokenId: 'sinna' }); expect(st().tokens.sinna.name).toBe('Sinna'); expect(st().tokens[id]).toBeUndefined(); expect(MAX_HEROES).toBe(3);
  });
  it('APEX 4.4 – somebody new: an account, a first hero, into the archive and back', async () => {
    const admin = (who: string, body: Record<string, unknown>) => request(who, 'admin', { campaignId: cid, ...body }), names = async () => ((await admin('gm', { action: 'overview' })).body as { profiles: Array<{ key: string; active: boolean; displayName: string }> }).profiles;
    expect((await admin('hannah', { action: 'createProfile', name: 'Zoé B', password: 'long-enough-1' })).status).toBe(403); expect((await admin('gm', { action: 'createProfile', name: 'hannah', password: 'long-enough-1' })).status).toBe(409); expect((await admin('gm', { action: 'createProfile', name: 'Zoé', password: 'short' })).status).toBe(400); expect((await admin('gm', { action: 'createProfile', name: '<b>', password: 'long-enough-1' })).status).toBe(400);
    const c = await admin('gm', { action: 'createProfile', name: ' Zoé ', password: 'long-enough-1' }); expect(c.status, JSON.stringify(c.body)).toBe(200); expect((await names()).find((p) => p.key === 'zoe')).toMatchObject({ displayName: 'Zoé', active: true });
    const login = () => handleApi({ method: 'POST', op: 'login', body: { username: 'zoé', password: 'long-enough-1' }, query: {}, ip: '203.0.113.44', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1' } }, repo), enter = async () => { const r = await login(); expect(r.status, JSON.stringify(r.body)).toBe(200); cookies.zoe = r.cookies![0].split(';')[0]; }; await enter();
    expect((await h('zoe')).body).toMatchObject({ heroes: [], quills: { black: 2, white: 0, spent: 0 } }); const id = (await ok('zoe', { action: 'finish', ...(await write(await six('zoe'))) })).tokenId!; await ok('zoe', { action: 'choose', tokenId: id }); expect((await request('zoe', 'state', undefined, { campaign: cid })).body).toMatchObject({ activeCharacter: id });
    expect((await admin('gm', { action: 'archiveProfile', profile: 'gm' })).status).toBe(400); expect((await admin('gm', { action: 'archiveProfile', profile: 'zoe' })).status).toBe(200); expect(st().tokens[id]).toBeUndefined(); expect(st().heroes!.bench![id].owner).toBe('zoe'); expect((await login()).status).toBe(401); expect((await request('zoe', 'state', undefined, { campaign: cid })).status).toBe(401); expect((await h('gm')).body).not.toMatchObject({ party: expect.arrayContaining([expect.objectContaining({ key: 'zoe' })]) });
    expect((await admin('gm', { action: 'setActive', profile: 'zoe', active: true })).status).toBe(200); await enter(); await ok('zoe', { action: 'choose', tokenId: id }); expect(st().tokens[id].name).toBe('Brakka');
  });
  it('nobody changes heroes in a fight or on the ground', async () => {
    const r = await six('hannah'), id = (await ok('hannah', { action: 'finish', ...(await write(r)) })).tokenId!; st().sceneDying = { s1: { sinna: { ok: 0, fail: 1 } } }; expect((await h('hannah', { action: 'choose', tokenId: id })).body.error).toMatch(/ground/); st().sceneDying = {};
    st().sceneEncounters = { s1: { id: 'e', sceneId: 's1', status: 'active', round: 1, turnIndex: 0, version: 1, participants: [{ id: 'pc-sinna', name: 'Sinna', tokenId: 'sinna', initiative: 10 }] } as never }; expect((await h('hannah', { action: 'choose', tokenId: id })).body.error).toMatch(/fight/);
  });
  it('dead for good: the GM confirms, the hall keeps the hero, the chest the gear, and everybody may look', async () => {
    const t = st().tokens.sinna; t.inventory = [{ id: 'r1', name: 'Horn', kind: 'tool', description: '', quantity: 1 }]; t.stash = [{ id: 'r2', name: 'Lamp', kind: 'tool', description: '', quantity: 1 }]; t.currency = { gold: 40 }; t.chronicle = [{ id: 'a', day: 1, kind: 'fight', what: ['Ogre'], how: 'won' }];
    expect((await h('gm', { action: 'toHall', tokenId: 'sinna' })).status).toBe(409); st().sceneDying = { s1: { sinna: { ok: 0, fail: 3, dead: true, by: 'Ogre' } } }; expect((await h('hannah', { action: 'toHall', tokenId: 'sinna' })).status).toBe(403);
    expect((await ok('gm', { action: 'toHall', tokenId: 'sinna' })).message).toMatch(/chest in the group hideout/); expect(st().tokens.sinna).toBeUndefined(); expect(st().sceneDying!.s1.sinna).toBeUndefined(); expect(mine('hannah')).toEqual([]); const j = (await h('jean')).body; expect(j.hall[0]).toMatchObject({ id: 'sinna', by: 'Ogre', mine: false, player: 'Hannah' }); expect(JSON.stringify(j.hall)).not.toContain('"token"');
    const g = st().heroes!.graves![0], sc = await repo.sceneCatalog!.get(cid, st().downtime!.group!.sceneId); expect(g.items.map((i) => i.name)).toEqual(['Horn', 'Lamp']); expect(decodeTiles(parseMap(sc!.published_metadata)!.hex!).get(g.hex as never)!.id).toBe('chest');
    expect((await h('jean', { action: 'inscribe', id: 'sinna', epitaph: 'x', deeds: [] })).status).toBe(409); await ok('hannah', { action: 'inscribe', id: 'sinna', epitaph: 'She sang.', deeds: ['Held the bridge.', ' '] }); expect((await h('jean')).body.hall[0]).toMatchObject({ epitaph: 'She sang.', deeds: ['Held the bridge.'] });
    expect((await h('jean', { action: 'takeGrave', id: 'sinna', tokenId: 'aster', itemId: 'r1' })).status).toBe(409); expect((await request('gm', 'downtime', { action: 'start', mode: 'home' })).status).toBe(200); for (const itemId of ['r1', 'r2', 'purse']) await ok('jean', { action: 'takeGrave', id: 'sinna', tokenId: 'aster', itemId });
    expect(st().tokens.aster.inventory.some((i) => i.name === 'Lamp')).toBe(true); expect(st().tokens.aster.currency!.gold).toBe(40); expect(st().heroes!.graves).toEqual([]); expect(decodeTiles(parseMap((await repo.sceneCatalog!.get(cid, st().downtime!.group!.sceneId))!.published_metadata)!.hex!).get(g.hex as never)!.id).not.toBe('chest');
    await ok('gm', { action: 'fromHall', id: 'sinna' }); await ok('hannah', { action: 'choose', tokenId: 'sinna' }); expect(st().tokens.sinna.name).toBe('Sinna'); expect((await h('hannah')).body.hall).toEqual([]);
  });
  it('white quills strike out a death; only finders can claim their quills', async () => {
    expect((await h('hannah', { action: 'grant', to: 'jean', kind: 'white' })).status).toBe(403); await ok('gm', { action: 'grant', to: 'jean', kind: 'white' }); await repo.saveSheet(cid, 'sinna', { ...emptySheet(), hitPoints: { current: 0, max: 21, temp: 0 } }, 0, 'x'); st().sceneDying = { s1: { sinna: { ok: 0, fail: 3, dead: true } } }; expect((await h('hannah', { action: 'unwrite', tokenId: 'sinna' })).status).toBe(409); await ok('jean', { action: 'unwrite', tokenId: 'sinna' });
    expect(st().sceneDying!.s1.sinna).toBeUndefined(); expect(((await repo.loadSheet(cid, 'sinna'))!.data as { hitPoints: { current: number } }).hitPoints.current).toBe(11); expect((await h('jean', { action: 'unwrite', tokenId: 'sinna' })).status).toBe(409); expect((await h('jean')).body.quills.white).toBe(0);
    st().heroes = { ...st().heroes, found: [{ id: 'q1', kind: 'black', by: mine('jean')[0] }] }; expect((await request('hannah', 'state', undefined, { campaign: cid })).body).toMatchObject({ view: { found: [{ id: 'q1' }] } }); expect((await h('hannah', { action: 'claim', id: 'q1' })).status).toBe(409);
    await ok('jean', { action: 'claim', id: 'q1' });
    expect((await h('jean', { action: 'claim', id: 'q1' })).status).toBe(409);
    expect((await h('jean', { action: 'give', to: 'hannah', kind: 'black' })).status).toBeGreaterThanOrEqual(400);
    await ok('gm', { action: 'grant', to: 'jean', kind: 'black', n: 3 });
    expect((await h('jean')).body.quills.black).toBe(3);
    expect((await h('hannah')).body.quills.black).toBe(1);
    const a = (await ok('hannah', { action: 'rollHp', tokenId: 'sinna', die: 8 })).roll, b = (await ok('hannah', { action: 'rollHp', tokenId: 'sinna', die: 8 })).roll; expect(b).toBe(a);
  });
});
describe('on the map', () => {
  it('after a won fight a quill can lie where the last one fell; whoever takes it decides nothing alone', async () => {
    const back = setQuillDice(() => [0, 1]); try {
      const b = await battleSetup('43430003-0000-4000-8000-000000000001'); await b.saveSheet(fighter()); const p = await b.place(); await b.turn({ action: 'enemyAdd', templateId: 'goblin', x: p.x + STEP, y: p.y }, 'gm'); const e = enemiesOf(b.st(), b.scene.id)[0]; await b.turn({ action: 'startInitiative' }, 'gm'); await b.turn({ action: 'enemyHp', enemyId: e.id, id: e.id, delta: -99 }, 'gm');
      const lies = b.st().sceneItems?.[b.scene.id]?.find((i) => i.item.baseId === 'quill-black'); expect(lies, JSON.stringify(b.st().sceneCombatLog?.[b.scene.id]?.map((l) => l.text))).toBeTruthy(); const n = b.st().tokens[b.hero].inventory.length, r = await b.turn({ action: 'pickup', tokenId: b.hero, itemId: lies!.id }); expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(b.st().heroes!.found).toMatchObject([{ kind: 'black', by: b.hero }]); expect(b.st().tokens[b.hero].inventory).toHaveLength(n); expect(b.st().sceneItems![b.scene.id].some((i) => i.item.baseId === 'quill-black')).toBe(false);
      const undo = () => b.st().sceneUndo?.[b.scene.id]?.at(-1), on = () => b.st().sceneItems![b.scene.id].filter((i) => i.item.baseId === 'quill-black').length; expect(undo()).toBeTruthy();
      // taken back before anybody has it: it lies there again, and in no hand
      expect((await b.turn({ action: 'undo', id: undo()!.id }, 'gm')).status).toBe(200); expect(on()).toBe(1); expect(b.st().heroes!.found).toEqual([]);
      // taken back after it was given away: it does not come back a second time
      await b.turn({ action: 'pickup', tokenId: b.hero, itemId: lies!.id }); b.st().heroes = { ...b.st().heroes, found: [] }; expect((await b.turn({ action: 'undo', id: undo()!.id }, 'gm')).status).toBe(200); expect(on()).toBe(0);
    } finally { back(); }
  });
});
