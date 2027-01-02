/** APEX 2.11 – the Obelisk: tiers, proposals, records, the wipe, and a whole trial through the API. */
import { beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_BESTIARY } from '../src/game/bestiary';
import { rate } from '../src/game/encounters';
import { enemiesOf } from '../src/game/sceneCombat';
import { emptySheet } from '../src/game/sheet';
import { createDemoState } from '../src/data/demo';
import {
  afterClear, dangerFor, emptyRecord, fightOutcome, obeliskProposal, OBELISK_MAX, tierLevel, tierPlan, afterDeath, climbOf, keysFound, rankTime, recordOf, climbSteps,
  type ObeliskState,
} from '../src/game/obelisk';
import { QUEST_BASE } from '../src/game/items/lootDraft';
import type { Item } from '../src/game/types';
import { handleApi, resetSchemaCache } from '../src/server/api';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

const item = (id: string, extra: Partial<Item> = {}): Item => ({ id, name: id, kind: 'misc', description: '', quantity: 1, rev: 0, ...extra });

describe('APEX 2.11 – Obelisk tiers', () => {
  it('tier 1 is level 1, tier 150 is level 25; the fights grow with the tier', () => {
    expect(tierLevel(1)).toBe(1);
    expect(tierLevel(OBELISK_MAX)).toBe(25);
    expect(tierLevel(999)).toBe(25);
    const budget = (t: number) => { const p = tierPlan(t); return rate([], p.partySize, p.partyLevel) && p; };
    expect(budget(150)).toMatchObject({ partyLevel: 20, difficulty: 'deadly' });
    expect(tierPlan(150).partySize).toBeCloseTo(2);
    expect(tierPlan(8).loot).toBe('elite');
    expect(tierPlan(7).loot).toBe('standard');
  });
  it('a proposal fits the tier – a level-1 hero never meets an ogre, tier 150 is a war band of giants', () => {
    for (const t of [1, 2, 3, 6, 12, 25, 50, 80, 110, 150]) for (const seed of [1, 77, 4242]) {
      const p = obeliskProposal(t, 1, seed, BUILTIN_BESTIARY);
      expect(p.plan.entries.length, `${t}/${seed}`).toBeGreaterThan(0);
      // never far over the budget (one cheapest creature may be needed at tier 1)
      expect(p.plan.rating.adjusted, `${t}/${seed}`).toBeLessThanOrEqual(Math.max(40, p.budget * 1.2));
    }
    const low = obeliskProposal(1, 1, 9, BUILTIN_BESTIARY);
    expect(low.plan.entries.every((e) => !/ogre|giant|dragon/i.test(e.templateId))).toBe(true);
    expect(obeliskProposal(150, 1, 9, BUILTIN_BESTIARY).plan.rating.adjusted).toBeGreaterThan(15000);
    // no farm animals at the Obelisk
    for (let seed = 0; seed < 40; seed++) for (const e of obeliskProposal(1 + (seed % 4), 1, seed, BUILTIN_BESTIARY).plan.entries) expect(e.templateId).not.toMatch(/^(sheep|cow|raven|goat|deer)$/);
  });
  it('a clear opens the next tier (up to 150)', () => {
    expect(afterClear(emptyRecord(), 1)).toMatchObject({ unlocked: 2, best: 1, clears: 1 });
    expect(afterClear({ ...emptyRecord(), slain: [4, 8], unlocked: 9, best: 8 }, 3)).toMatchObject({ unlocked: 9, best: 8 });
    expect(afterClear({ ...emptyRecord(), slain: [], unlocked: 150 }, 149).unlocked).toBe(150);
  });
  it('the danger shown depends on the character level, not a printed level', () => {
    expect(dangerFor(1, 5)).toBe('trivial');
    expect(dangerFor(30, 5)).toBe('challenging');
    expect(dangerFor(150, 20)).toBe('deadly');
  });
  it('victory when no foe fights any more, defeat when every hero is down', () => {
    expect(fightOutcome({ foes: [{ hp: 0, defeated: true }, { hp: 5, morale: { surrendered: true } }], heroes: [{ current: 3 }] })).toBe('victory');
    expect(fightOutcome({ foes: [{ hp: 5 }], heroes: [{ current: 0 }] })).toBe('defeat');
    expect(fightOutcome({ foes: [{ hp: 5 }], heroes: [{ current: 0, wildShape: true }] })).toBeNull();
    expect(fightOutcome({ foes: [{ hp: 5 }, { hp: 0, defeated: true }], heroes: [{ current: 7 }] })).toBeNull();
    expect(fightOutcome({ foes: [{ hp: 5, side: 'ally' }], heroes: [{ current: 7 }] })).toBeNull();
  });
  it('1 2 3 4 BOSS 5 6 7 8 BOSS: every fourth tier shuts a gate, its guardian opens a safe point', () => {
    let r = climbOf(emptyRecord());
    for (const t of [1, 2, 3]) { r = afterClear(r, t); expect(r.unlocked).toBe(t + 1); expect(r.gate).toBeUndefined(); }
    r = afterClear(r, 4); expect(r).toMatchObject({ unlocked: 4, gate: 4, floor: 1 });
    expect(keysFound(r, 0.99, false)).toBe(1); expect(keysFound({ ...r, keystones: 1 }, 0.99, false)).toBe(0); expect(keysFound({ ...r, keystones: 1 }, 0.1, false)).toBe(1);
    expect(afterDeath(r)).toMatchObject({ unlocked: 1, floor: 1, deaths: 1 }); expect(afterDeath(r).gate).toBeUndefined();
    r = afterClear(r, 4, true); expect(r).toMatchObject({ unlocked: 5, floor: 5, bosses: 1 }); expect(r.gate).toBeUndefined();
    r = afterClear(afterClear(r, 5), 6); expect(r.unlocked).toBe(7); expect(afterDeath(r)).toMatchObject({ unlocked: 5, best: 6 });
    // clearing tier 4 again does not shut an open gate
    expect(afterClear(r, 4).gate).toBeUndefined();
    // APEX 4.0 – a high tier is no slain guardian: whoever skipped them owes them, one after the other, without the tiers between
    let old = climbOf({ ...emptyRecord(), best: 12, unlocked: 10, floor: 9, bosses: 2 }); expect(old).toMatchObject({ floor: 1, unlocked: 4, gate: 4, bosses: 0 });
    old = afterClear(old, 4, true); expect(old).toMatchObject({ floor: 5, unlocked: 8, gate: 8 }); expect(afterDeath(old)).toMatchObject({ floor: 5, unlocked: 8, gate: 8 });
    old = afterClear(afterClear(old, 8, true), 12, true); expect(old).toMatchObject({ floor: 13, unlocked: 13, bosses: 3 }); expect(old.gate).toBeUndefined();
    expect(climbOf({ ...emptyRecord(), best: 9, unlocked: 11 }, [4, 8])).toMatchObject({ floor: 9, unlocked: 11 });
    const steps = climbSteps({ ...emptyRecord(), best: 5, unlocked: 6, slain: [4] }); expect(steps.map((x) => `${x.boss ? 'B' : ''}${x.tier}${x.done ? '✓' : ''}`)).toEqual(['1✓', '2✓', '3✓', '4✓', 'B4✓', '5✓', '6']);
    // a guest far above the own climb opens nothing
    expect(afterClear({ ...emptyRecord(), slain: [] }, 7)).toMatchObject({ unlocked: 1, best: 0, clears: 1 });
  });
  it('the leaderboard keeps the best time of everybody and names the place', () => {
    const ob = { records: {} } as unknown as ObeliskState, e = (tokenId: string, ms: number) => ({ tokenId, name: tokenId, tier: 3, ms, at: '' });
    expect(rankTime(ob, e('a', 9000))).toEqual({ place: 1, of: 1, best: true }); expect(rankTime(ob, e('b', 5000))).toEqual({ place: 1, of: 2, best: true });
    expect(rankTime(ob, e('a', 12000))).toEqual({ place: 2, of: 2, best: false }); expect(ob.board!.map((x) => x.ms)).toEqual([5000, 9000]);
  });
});

describe('APEX 2.11 – a trial through the API', () => {
  const cid = 'campaign-obelisk';
  let repo: MemoryRepo;
  let cookies: Record<string, string>;
  const request = async (profile: string, op: string, body?: unknown, query: Record<string, string> = {}) =>
    handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.21', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[profile] } }, repo);
  const user = (key: string) => repo.profileList.find((p) => p.key === key)!;
  const st = () => repo.states.get(cid)!.state;
  const ob = (who: string, body: Record<string, unknown>) => request(who, 'obelisk', body);
  let hero: string;
  const sheetHp = async () => ((await repo.loadSheet(cid, hero))!.data as { hitPoints: { current: number; max: number } }).hitPoints;
  const begin = async () => { await ob('hannah', { action: 'ready' }); for (const r of Object.values(st().obelisk!.runs!)) r.goAt = 0; await ob('hannah', { action: 'tick' }); };
  const setHp = async (current: number) => { const row = (await repo.loadSheet(cid, hero))!; await repo.saveSheet(cid, hero, { ...(row.data as object), hitPoints: { ...(row.data as { hitPoints: object }).hitPoints, current } }, row.version, 'test'); };

  beforeEach(async () => {
    resetSchemaCache(); repo = new MemoryRepo(); cookies = {};
    repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid);
    repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 });
    for (const key of ['gm', 'hannah']) {
      await activate(repo, cid, key, `${key}-test-password`);
      cookies[key] = (await request(key, 'login', { profile: key, password: `${key}-test-password` })).cookies![0].split(';')[0];
    }
    hero = user('hannah').tokenIds[0];
    await repo.saveSheet(cid, hero, { ...emptySheet(), details: [{ id: 'l', label: 'Level', value: '3' }], hitPoints: { current: 17, max: 30, temp: 2 }, resources: [{ id: 'r', name: 'Spell Slots (1st)', current: 0, max: 3 }] }, 0, 'test');
    const t = st().tokens[hero];
    t.inventory = [item('ob-sword'), item('ob-letter', { baseId: QUEST_BASE, quest: {} })];
    // APEX 2.12 – the Obelisk opens during downtime; these tests keep it open at all times
    expect((await ob('hannah', { action: 'start', tokenId: hero, tier: 1 })).status).toBe(409);
    expect((await ob('gm', { action: 'anytime', on: true })).status).toBe(200);
  });

  it('4.10: hit points and slots go in and come out as they are, whichever way one leaves, and a rest at home counts', async () => {
    const full = async (current: number, slots: number) => { const row = (await repo.loadSheet(cid, hero))!, d = row.data as { hitPoints: object; resources: object[] }; await repo.saveSheet(cid, hero, { ...d, hitPoints: { ...d.hitPoints, current }, resources: d.resources.map((r) => ({ ...r, current: slots })) }, row.version, 'test'); }, slots = async () => ((await repo.loadSheet(cid, hero))!.data as { resources: Array<{ current: number }> }).resources[0].current;
    await full(17, 2); expect((await ob('hannah', { action: 'start', tokenId: hero, tier: 1 })).status).toBe(200); await begin(); expect(await sheetHp()).toMatchObject({ current: 17 });
    // hurt and two slots gone; called back from outside: it does not undo what happened
    await full(9, 0); expect((await ob('gm', { action: 'end', userId: user('hannah').userId })).status).toBe(200); expect(await sheetHp()).toMatchObject({ current: 9 }); expect(await slots()).toBe(0);
    // rested at home, in again: as rested
    await full(30, 3); expect((await ob('hannah', { action: 'start', tokenId: hero, tier: 1 })).status).toBe(200); await begin(); expect(await sheetHp()).toMatchObject({ current: 30 }); expect(await slots()).toBe(3);
    // hurt, moved home by other means, rested there – only now the trial notices that nobody is in it any more
    await full(4, 1); const a = (await repo.sceneRuntime.assignment(cid, user('hannah').userId))!; await repo.sceneRuntime.transition(user('gm') as never, null, [{ userId: a.user_id, revision: a.revision }], crypto.randomUUID()); await full(28, 3);
    await ob('hannah', { action: 'tick' }); expect(await sheetHp()).toMatchObject({ current: 28 }); expect(await slots()).toBe(3);
  });
  it('enter tier 1, fall without losing anything, read the recap, win, open tier 2', async () => {
    // only tier 1 is open
    expect((await ob('hannah', { action: 'start', tokenId: hero, tier: 2 })).status).toBe(403);
    const status0 = (await request('hannah', 'obelisk')).body as { characters: Array<{ tokenId: string; level: number; record: { unlocked: number } }> };
    expect(status0.characters).toEqual([expect.objectContaining({ tokenId: hero, level: 3, record: expect.objectContaining({ unlocked: 1 }) })]);
    const before = (await repo.sceneRuntime.assignment(cid, user('hannah').userId))?.scene_id ?? null;
    const started = await ob('hannah', { action: 'start', tokenId: hero, tier: 1 });
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const run = (started.body as { run: { sceneId: string } }).run;
    // APEX 4.0 – “Are you ready?”, the count, then everybody sneaks in: nobody has initiative before somebody notices or strikes
    expect((started.body as { run: { phase: string } }).run.phase).toBe('ready'); await begin(); expect(st().obelisk!.runs![user('hannah').userId].phase).toBeUndefined();
    expect(st().sceneEffects?.[run.sceneId]?.[`pc-${hero}`]?.some((e) => e.key === 'hidden') || !!st().sceneEncounters?.[run.sceneId]).toBe(true);
    if (!st().sceneEncounters?.[run.sceneId]) await request('gm', 'scene-turn', { sceneId: run.sceneId, action: 'startInitiative' });
    // a real scene: the player is there, enemies stand, initiative runs, the AI is on
    expect((await repo.sceneRuntime.assignment(cid, user('hannah').userId))?.scene_id).toBe(run.sceneId);
    expect(enemiesOf(st(), run.sceneId).length).toBeGreaterThan(0);
    expect(st().sceneEncounters?.[run.sceneId]?.status).toBe('active');
    expect(st().sceneAi?.[run.sceneId]?.on).toBe(true);
    // the Obelisk's creatures know no fear: a lone foe does not break and run
    expect(enemiesOf(st(), run.sceneId).length > 1 || enemiesOf(st(), run.sceneId).every((e) => e.fearless)).toBe(true);
    expect(fightOutcome({ foes: [{ hp: 5, morale: { broken: true } }], heroes: [{ current: 9 }] })).toBeNull(); // who runs is in the fight until it has escaped
    // APEX 4.8 – one enters as one is: nothing heals by walking in
    expect(await sheetHp()).toMatchObject({ current: 17, max: 30 });
    // a second trial cannot start; the player's state does not carry the GM's Obelisk records
    expect((await ob('hannah', { action: 'start', tokenId: hero, tier: 1 })).status).toBe(409);
    expect(JSON.stringify((await request('hannah', 'state')).body)).not.toContain('"obelisk"');
    // everybody rolled initiative – the hero and the enemies
    const enc = st().sceneEncounters![run.sceneId];
    expect(enc.participants.some((p) => p.id === `pc-${hero}`)).toBe(true);
    expect(enc.participants.some((p) => p.id.startsWith('npc-'))).toBe(true);
    // on an enemy's turn a beat lets the AI act (the player's client calls it, the server steers the enemy)
    enc.turnIndex = enc.participants.findIndex((p) => p.id.startsWith('npc-')); enc.turnSerial = (enc.turnSerial ?? 0) + 1;
    const beat = await ob('hannah', { action: 'tick' });
    expect(beat.status).toBe(200);
    expect((beat.body as { ai: { idle: boolean } }).ai.idle).toBe(false);
    expect(JSON.stringify(beat.body)).not.toContain('morale'); // the hidden morale rolls stay with the GM
    // the hero falls
    await setHp(0);
    const fell = await ob('hannah', { action: 'tick' });
    expect(fell.body).toMatchObject({ outcome: 'defeat', floor: 1, recap: { sources: expect.any(Array) } });
    expect(st().tokens[hero].inventory.map((i) => i.id)).toEqual(['ob-sword', 'ob-letter']);
    // carried out with half of the hit points, slots as they were; back where they were, the scene is archived and forgotten
    expect(await sheetHp()).toMatchObject({ current: 1, max: 30 });
    expect(((await repo.loadSheet(cid, hero))!.data as { resources: Array<{ current: number }> }).resources[0].current).toBe(0);
    expect((await repo.sceneRuntime.assignment(cid, user('hannah').userId))?.scene_id ?? null).toBe(before);
    expect(before).not.toBe(run.sceneId);
    expect((await repo.sceneCatalog.get(cid, run.sceneId))?.archived).toBe(true);
    expect(st().sceneEnemies?.[run.sceneId]).toBeUndefined();
    expect(st().obelisk!.alerts?.[0]).toMatchObject({ tokenId: hero, tier: 1 }); // the GM is told
    expect(st().tokens[hero].chronicle?.some((f) => f.kind === 'trial' && f.how === 'defeat')).toBe(true);
    // the second try: every foe falls → victory, loot, tier 2 opens, the level stays
    const again = await ob('hannah', { action: 'start', tokenId: hero, tier: 1 });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    await begin(); const s2 = (again.body as { run: { sceneId: string } }).run.sceneId;
    for (const e of enemiesOf(st(), s2)) { e.hp = 0; e.defeated = true; }
    const won = await ob('hannah', { action: 'tick' });
    expect(won.body).toMatchObject({ outcome: 'victory', tier: 1, place: 1, of: 1, best: true, items: expect.any(Array) });
    expect(st().tokens[hero].inventory.some((i) => i.source?.label === 'Obelisk tier 1') || ((won.body as { loot?: string[] }).loot ?? []).length > 0).toBe(true);
    const status1 = (await request('hannah', 'obelisk')).body as { characters: Array<{ level: number; record: { unlocked: number; best: number; deaths: number; last?: { outcome: string }; losses?: unknown } }>; run: unknown };
    // the foes are beaten: one may stay as long as one likes, and leave from anywhere
    expect(status1.run).toMatchObject({ won: true }); expect((await ob('hannah', { action: 'withdraw' })).body).toMatchObject({ left: true, run: null }); expect(((await request('hannah', 'obelisk')).body as { run: unknown }).run).toBeNull(); expect((await repo.sceneCatalog.get(cid, s2))?.archived).toBe(true); expect(await sheetHp()).toMatchObject({ current: 1 });
    expect(status1.characters[0]).toMatchObject({ level: 3, record: { unlocked: 2, best: 1, deaths: 1, last: { outcome: 'victory' } } });
    expect(status1.characters[0].record.losses).toBeUndefined(); // the GM's restore list stays with the GM
  });

  it('keystones: the GM hands them out and decides whether a trial costs one; withdrawing needs strength', async () => {
    expect((await ob('hannah', { action: 'required', on: true })).status).toBe(400);
    expect((await ob('gm', { action: 'required', on: true })).status).toBe(200);
    expect((await ob('hannah', { action: 'start', tokenId: hero, tier: 1 })).status).toBe(409);
    expect((await ob('gm', { action: 'keystones', tokenId: hero, delta: 2 })).status).toBe(200);
    expect((await ob('hannah', { action: 'start', tokenId: hero, tier: 1 })).status).toBe(200);
    expect(st().obelisk!.records[hero].keystones).toBe(1);
    // the way out is the extraction obelisk, nothing else
    const run = st().obelisk!.runs![user('hannah').userId]; expect(run.extract).toBeTruthy();
    expect((await ob('hannah', { action: 'withdraw' })).status).toBe(409);
    // no healing by hand inside
    await setHp(10); const row = (await repo.loadSheet(cid, hero))!;
    expect((await request('hannah', 'sheet', { tokenId: hero, action: 'heal', amount: 1, expectedVersion: row.version })).status).not.toBe(200);
    const key = `${cid}:${run.sceneId}:${hero}`; repo.sceneTokenRows.set(key, { ...repo.sceneTokenRows.get(key)!, ...run.extract });
    const left = await ob('hannah', { action: 'withdraw' });
    expect(left.body).toMatchObject({ outcome: 'withdrawn' });
    expect(st().tokens[hero].inventory.length).toBe(2);
    expect(st().obelisk!.records[hero].unlocked).toBe(1);
    // the GM can open tiers by hand
    expect((await ob('gm', { action: 'unlock', tokenId: hero, unlocked: 40 })).status).toBe(200);
    expect(st().obelisk!.records[hero].unlocked).toBe(40);
    expect(recordOf(st(), hero).floor).toBe(37);
  });
});

describe('APEX 2.11 – sculpted heads', () => {
  it('one smooth head mesh with a face: brow, sockets, nose and chin stand out where they should', async () => {
    const { faceAt, headGeometry } = await import('../src/components/map/head3d');
    const f = { w: 0.8, h: 1, d: 0.95, jaw: 0.78, brow: 0.055, cheek: 0.03, nose: 0.16, noseW: 1, noseLen: 1, hook: 0, crook: 0, lips: 0.018, chin: 0.05, gaunt: 0, chubby: 0 };
    const len = (x: number, y: number) => { const z = Math.sqrt(1 - x * x - y * y); return faceAt(f, x, y, z).length(); };
    expect(len(0, -0.24)).toBeGreaterThan(len(0.2, -0.24)); // the nose tip stands out
    expect(len(0.31, 0.035)).toBeLessThan(len(0.31, 0.2)); // the eye sits in a socket under the brow
    const back = faceAt(f, 0, 0, -1).length(), front = faceAt(f, 0, 0, 1).length();
    expect(front).toBeGreaterThan(back * 0.9);
    const g = headGeometry(f, 0.1);
    expect(g.attributes.normal).toBeTruthy();
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new (await import('three')).Vector3());
    expect(size.y).toBeGreaterThan(size.x * 1.1); // taller than wide – no ball heads
  });
});
