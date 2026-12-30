/** APEX 3.0 – a scene action needs few database round trips and answers with the new view of the campaign. */
import { beforeEach, describe, expect, it } from 'vitest';
import { enemiesOf } from '../src/game/sceneCombat';
import { withRequestCache } from '../src/server/requestCache';
import type { SceneSnapshot } from '../src/server/sceneRuntime';
import type { GmPayload, PlayerPayload } from '../src/server/protocol';
import { battleSetup, fighter, measuredRepo, STEP, type Battle } from './battleSetup';

let b: Battle;
beforeEach(async () => { b = await battleSetup('campaign-s30'); await b.saveSheet(fighter()); });
const plain = (v: unknown) => { const p = JSON.parse(JSON.stringify(v)); if (p.view) delete p.view.serverTime; delete p.base; /* APEX 4.6 – the name of this answer, a new one every time */ return p; };

describe('one answer per action', () => {
  it('a player strike answers with the new view and few round trips', async () => {
    const me = await b.place();
    expect((await b.turn({ action: 'enemyAdd', templateId: 'goblin', x: me.x + STEP, y: me.y }, 'gm')).status).toBe(200);
    const foe = enemiesOf(b.st(), b.scene.id)[0];
    Object.assign(foe, { hp: 99, maxHp: 99 });
    b.heroTurn();
    const m = measuredRepo(b.repo, 10);
    const r = await b.request('hannah', 'scene-turn', { sceneId: b.scene.id, action: 'strike', attacker: { kind: 'pc', tokenId: b.hero }, target: { kind: 'npc', id: foe.id }, attackIndex: 0, follow: { as: b.hero } }, {}, m.repo);
    const calls = m.stats.calls;
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const p = (r.body as { payload: PlayerPayload }).payload;
    expect(p.role).toBe('player');
    expect(p.version).toBe(b.repo.states.get(b.cid)!.version);
    expect(p.scene?.figures?.some((f) => f.id === foe.id)).toBe(true);
    // exactly what a separate request would have answered – no GM data
    expect(plain(p)).toEqual(plain((await b.request('hannah', 'state', undefined, { as: b.hero })).body));
    expect('state' in p).toBe(false);
    // before APEX 3.0: 11 calls one after the other, then a second request for the view
    expect(calls).toBeLessThanOrEqual(10);
    expect(m.stats.names.filter((n) => n === 'loadState')).toHaveLength(1);
  });

  it('a move answers with the new position; without "follow" nothing extra is sent', async () => {
    const t = await b.place();
    const r = await b.move(t.x + STEP, t.y, { follow: { as: b.hero } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((r.body as { payload: PlayerPayload }).payload.scene!.motion!.tokens.find((x) => x.tokenId === b.hero)!.x).toBeCloseTo(t.x + STEP, 0);
    const back = await b.move(t.x, t.y);
    expect(back.status).toBe(200);
    expect(back.body).not.toHaveProperty('payload');
  });

  it('the GM gets state and focused scene; a player never gets a GM focus', async () => {
    const me = await b.place();
    const r = await b.turn({ action: 'enemyAdd', templateId: 'goblin', x: me.x + 2 * STEP, y: me.y, follow: { focus: b.scene.id, view: 'all' } }, 'gm');
    const body = r.body as { payload: GmPayload; focus: SceneSnapshot };
    expect(body.payload.state!.sceneEnemies![b.scene.id]).toHaveLength(1);
    expect(body.focus.figures!.some((f) => f.kind === 'enemy')).toBe(true);
    const p = await b.turn({ action: 'torch', tokenId: b.hero, on: true, follow: { focus: b.scene.id, view: 'all' } });
    expect(p.status).toBe(200);
    expect(p.body).not.toHaveProperty('focus');
  });
});

describe('request cache', () => {
  it('hands out copies, reads once, and forgets after a lost race', async () => {
    const { repo: c } = withRequestCache(b.repo);
    const a = (await c.loadState(b.cid))!;
    a.state.day = 999;
    b.repo.calls = 0;
    const s = (await c.loadState(b.cid))!;
    expect(b.repo.calls).toBe(0);
    expect(s.state.day).not.toBe(999);
    const v = await c.saveState(b.cid, { ...s.state, day: 7 }, s.version, 'x');
    expect(await c.loadState(b.cid)).toMatchObject({ version: v, state: { day: 7 } });
    await b.repo.saveState(b.cid, { ...s.state, day: 8 }, v!);
    expect(await c.saveState(b.cid, s.state, v!, 'x')).toBeNull();
    expect((await c.loadState(b.cid))!.state.day).toBe(8);
  });
});
