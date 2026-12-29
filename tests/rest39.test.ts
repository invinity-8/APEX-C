/** APEX 3.9 – rests by vote, and who may give hit points and slots back. */
import { beforeEach, describe, expect, it } from 'vitest';
import { hitDice, keepSpent, longRest, shortRest } from '../src/game/rest';
import type { CharacterSheet } from '../src/game/sheet';
import type { PlayerPayload } from '../src/server/protocol';
import { battleSetup, fighter, type Battle } from './battleSetup';

const tired = (): CharacterSheet => ({ ...fighter(), attributes: [...fighter().attributes, { id: 'k', name: 'Constitution', value: '14', modifier: '+2' }], hitPoints: { current: 10, max: 40, temp: 0 },
  resources: [{ id: 'r1', name: 'Spell slots (level 1)', current: 1, max: 4 }, { id: 'r2', name: 'Second Wind', current: 0, max: 1 }, { id: 'r3', name: 'Rage', current: 0, max: 3 }, { id: 'g', name: 'Gold', current: 3, max: 100 }] });
describe('the rules', () => {
  it('short: Hit Dice with Constitution, only what a short rest brings; long: everything but the purse', () => {
    expect(hitDice(tired())).toEqual({ die: 10, total: 5, left: 5 });
    const s = shortRest(tired(), 0, 2, () => 6); expect(s.sheet.hitPoints!.current).toBe(26); expect(s.spent).toBe(2);
    expect(s.sheet.resources.map((r) => r.current)).toEqual([1, 1, 0, 3]);
    expect(shortRest(tired(), 5, null, () => 6).sheet.hitPoints!.current).toBe(10); // no dice left
    const l = longRest(tired(), 4); expect(l.sheet.hitPoints!.current).toBe(40); expect(l.spent).toBe(2); expect(l.sheet.resources.map((r) => r.current)).toEqual([4, 1, 3, 3]);
  });
  it('a warlock gets the slots back on a short rest', () => { const w = { ...tired(), details: [{ id: 'c', label: 'Race, class & level', value: 'Warlock 3' }] }; expect(shortRest(w, 0, 0, () => 1).sheet.resources[0].current).toBe(4); });
  it('editing the sheet by hand heals nobody; a new level may', () => {
    const b = tired(), full = { ...b, hitPoints: { current: 40, max: 40, temp: 0 }, resources: b.resources.map((r) => ({ ...r, current: r.max! })) };
    expect(keepSpent(b, full).hitPoints!.current).toBe(10); expect(keepSpent(b, full).resources[0].current).toBe(1); expect(keepSpent(b, { ...full, hitPoints: { current: 50, max: 48, temp: 0 } }).hitPoints!.current).toBe(18);
  });
});
describe('the vote', () => {
  let b: Battle, n = 0; beforeEach(async () => { b = await battleSetup(`39390001-0000-4000-8000-${String(++n).padStart(12, '0')}`); await b.saveSheet(tired()); await b.turn({ action: 'endInitiative' }, 'gm'); });
  const post = (who: string, body: Record<string, unknown>) => b.request(who, 'rest', body), hp = async () => ((await b.repo.loadSheet(b.cid, b.hero))!.data as CharacterSheet).hitPoints!.current;
  it('one after the other says yes, everybody sees the count, the GM grants', async () => {
    const r = await post('hannah', { action: 'vote', kind: 'short', tokenId: b.hero, dice: 1 }); expect(r.status, JSON.stringify(r.body)).toBe(200); const v = b.st().rest!.vote!; expect(v.need).toContain(b.hero); expect(Object.keys(v.votes)).toEqual([b.hero]);
    expect(((await b.request('hannah', 'state')).body as PlayerPayload).view!.rest!.vote!.need.length).toBe(v.need.length);
    expect((await post('hannah', { action: 'grant', kind: 'short' })).status).toBe(403); expect((await post('gm', { action: 'grant', kind: 'short' })).status).toBe(200);
    expect(await hp()).toBeGreaterThan(12); expect(b.st().rest!.vote).toBeUndefined(); expect(b.st().rest!.spent![b.hero]).toBe(1); expect(b.st().rest!.done!.lines[b.hero]).toMatch(/1 Hit Die/);
    await post('gm', { action: 'grant', kind: 'long' }); expect(await hp()).toBe(40); expect(b.st().rest!.spent![b.hero]).toBe(0);
  });
  it('only the GM gives points and slots back by hand', async () => {
    const cur = async () => (await b.repo.loadSheet(b.cid, b.hero))!.version;
    expect((await b.request('hannah', 'sheet', { action: 'heal', tokenId: b.hero, amount: 5, expectedVersion: await cur() })).status).toBe(403);
    expect((await b.request('hannah', 'sheet', { action: 'adjust', tokenId: b.hero, target: 'resource', resourceId: 'r1', delta: 1 })).status).toBe(403); expect((await b.request('hannah', 'sheet', { action: 'adjust', tokenId: b.hero, target: 'resource', resourceId: 'r1', delta: -1 })).status).toBe(200);
    expect((await post('hannah', { action: 'slot', tokenId: b.hero, level: 1, amount: 1 })).status).toBe(403); expect((await post('gm', { action: 'slot', tokenId: b.hero, level: 1, amount: 1 })).status).toBe(200); expect((await post('gm', { action: 'heal', tokenId: b.hero, amount: 5 })).status).toBe(200); expect(await hp()).toBe(15);
  });
});
