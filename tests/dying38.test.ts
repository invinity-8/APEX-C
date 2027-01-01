/** APEX 3.8 – death saves, stabilising, and the GM's mercy nobody hears of. */
import { beforeEach, describe, expect, it } from 'vitest';
import { afterHurt, afterRoll, freshDying } from '../src/game/dying';
import { enemiesOf } from '../src/game/sceneCombat';
import { battleSetup, fighter, STEP, type Battle } from './battleSetup';

describe('death saves by the book', () => {
  it('ten and more help, below hurts, 1 counts twice, 20 wakes, three end it', () => {
    let x = afterRoll(freshDying(), 12, 0); expect(x).toMatchObject({ ok: 1, fail: 0 }); x = afterRoll(x, 1, 0); expect(x).toMatchObject({ ok: 1, fail: 2 }); expect(afterRoll(x, 9, 0)).toMatchObject({ dead: true, fail: 3 });
    x = afterRoll(afterRoll(x, 10, 0), 19, 0); expect(x.stable).toBe(true); expect(afterRoll(freshDying(), 20, 0).last!.kind).toBe('twenty');
    expect(afterHurt(freshDying(), 5, 30, 0)).toMatchObject({ fail: 1 }); expect(afterHurt(freshDying(), 5, 30, 0, true)).toMatchObject({ fail: 2 }); expect(afterHurt(freshDying(), 30, 30, 0).dead).toBe(true); expect(afterHurt(x, 3, 30, 0).stable).toBeUndefined();
  });
});
describe('on the map', () => {
  let b: Battle; let n = 0; beforeEach(async () => { b = await battleSetup(`38380001-0000-4000-8000-${String(++n).padStart(12, '0')}`); });
  const dying = () => b.st().sceneDying?.[b.scene.id]?.[b.hero];
  const hp = async () => ((await b.repo.loadSheet(b.cid, b.hero))!.data as { hitPoints: { current: number } }).hitPoints.current;
  const foe = async (hpNow: number) => { await b.saveSheet({ ...fighter(), hitPoints: { current: hpNow, max: 40, temp: 0 } }); const p = await b.place(); await b.turn({ action: 'enemyAdd', templateId: 'ogre', x: p.x + STEP, y: p.y }, 'gm'); const e = enemiesOf(b.st(), b.scene.id)[0], enc = b.st().sceneEncounters![b.scene.id]; e.attacks![0].bonus = 20; enc.turnIndex = enc.participants.findIndex((x) => x.id === `npc-${e.id}`); enc.turnSerial = (enc.turnSerial ?? 0) + 1; return e; };
  const hit = (id: string) => b.turn({ action: 'strike', attacker: { kind: 'npc', id }, target: { kind: 'pc', tokenId: b.hero }, attackIndex: 0 }, 'gm');
  const down = async () => { const e = await foe(1); for (let i = 0; i < 6 && !dying(); i++) { b.st().sceneEncounters![b.scene.id].economy = {}; await hit(e.id); } expect(dying()).toMatchObject({ ok: 0, fail: 0 }); return e; };
  it('falls, sees it, rolls on its own turn only, wakes with any healing', async () => {
    await down(); expect(await hp()).toBe(0); const v = await b.view(); expect(v.dying![b.hero]).toMatchObject({ ok: 0, fail: 0 }); expect(v.self![b.hero].effects.some((e) => e.key === 'unconscious')).toBe(true);
    { const q = await b.turn({ action: 'deathSave', tokenId: b.hero }); expect(q.status, JSON.stringify(q.body)).toBe(409); }
    b.heroTurn(); const r = await b.turn({ action: 'deathSave', tokenId: b.hero }); expect(r.status, JSON.stringify(r.body)).toBe(200); const save = (r.body as { save: { last: { d: number } } }).save; expect(save.last.d).toBeGreaterThan(0);
    if (save.last.d !== 20) { expect((await b.turn({ action: 'deathSave', tokenId: b.hero })).status).toBe(409); expect(dying()!.ok + dying()!.fail).toBeGreaterThan(0); await b.request('hannah', 'sheet', { action: 'heal', tokenId: b.hero, amount: 5 }); if (await hp() === 0) { const cur = await b.repo.loadSheet(b.cid, b.hero); await b.request('gm', 'sheet', { action: 'save', tokenId: b.hero, sheet: { ...(cur!.data as object), hitPoints: { current: 5, max: 40, temp: 0 } }, expectedVersion: cur!.version }); } }
    expect(dying()).toBeUndefined(); expect((await b.view()).self![b.hero].effects.some((e) => e.key === 'unconscious')).toBe(false);
  });
  it('APEX 4.9: whoever lies there is not asked for an opportunity attack, the enemy walks away at once', async () => {
    const e = await down(), p = enemiesOf(b.st(), b.scene.id)[0], enc = b.st().sceneEncounters![b.scene.id]; enc.turnIndex = enc.participants.findIndex((x) => x.id === `npc-${e.id}`); enc.economy = {}; const r = await b.turn({ action: 'enemyMove', id: e.id, x: p.x + STEP * 3, y: p.y }, 'gm'); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(b.st().sceneReactions?.[b.scene.id] ?? []).toEqual([]); expect(enemiesOf(b.st(), b.scene.id)[0].x).toBeGreaterThan(p.x + STEP);
  });
  it('ending the turn rolls the save; a dead hero stays dead until the GM raises it', async () => {
    await down(); b.heroTurn(); const e = b.st().sceneEncounters![b.scene.id]; await b.turn({ action: 'endTurn', encounterId: e.id, turnSerial: e.turnSerial }); expect(!dying() || dying()!.last!.d > 0).toBe(true);
    b.st().sceneDying = { [b.scene.id]: { [b.hero]: { ok: 0, fail: 3, dead: true } } }; expect((await b.turn({ action: 'raise', target: b.hero })).status).toBe(403); expect((await b.turn({ action: 'raise', target: b.hero }, 'gm')).status).toBe(200); expect(await hp()).toBeGreaterThan(0); expect(dying()).toBeUndefined();
  });
  it('mercy: the blow that would fell goes wrong, the last death save holds – and no player ever hears of it', async () => {
    const e = await foe(1); expect((await b.turn({ action: 'mercy', tokenId: b.hero, on: true })).status).toBe(403); expect((await b.turn({ action: 'mercy', tokenId: b.hero, on: true }, 'gm')).status).toBe(200);
    const seen = JSON.stringify((await b.request('hannah', 'state')).body).toLowerCase(); expect(seen).not.toContain('mercy'); await hit(e.id); expect(await hp()).toBe(1); expect(JSON.stringify((await b.request('hannah', 'state')).body).toLowerCase()).not.toContain('mercy');
    for (let i = 0; i < 12; i++) { await b.saveSheet({ ...fighter(), hitPoints: { current: 0, max: 40, temp: 0 } }); b.st().sceneDying = { [b.scene.id]: { [b.hero]: { ok: 0, fail: 2 } } }; b.st().sceneMercy = { [b.scene.id]: { heroes: { [b.hero]: true } } }; b.heroTurn(); await b.turn({ action: 'deathSave', tokenId: b.hero }); expect(dying()?.dead).toBeFalsy(); }
  });
  it('the AI warns the GM and waits a moment before it fells somebody', async () => {
    const e = await foe(2); await b.turn({ action: 'ai', on: true }, 'gm'); const r = (await b.turn({ action: 'aiStep' }, 'gm')).body as { ai: { wait: boolean; danger?: { kind: string; name: string; by: string } } };
    expect(r.ai.danger).toMatchObject({ kind: 'down', by: e.name }); expect(await hp()).toBe(2); expect(((await b.turn({ action: 'aiStep' }, 'gm')).body as { ai: { wait: boolean } }).ai.wait).toBe(true);
    await b.turn({ action: 'mercy', tokenId: b.hero, on: true }, 'gm'); const go = (await b.turn({ action: 'aiStep' }, 'gm')).body as { ai: { step: string } }; expect(go.ai.step).toBe('attack'); expect(await hp()).toBeGreaterThan(0);
  });
});
