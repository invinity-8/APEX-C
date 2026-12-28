/** APEX 3.0 – spear (one hand, two hands, thrown, picked up again), taking an action back with the GM's approval. */
import { describe, expect, it } from 'vitest';
import { combatAttacks } from '../src/game/effectiveStats';
import { parseRangeFt } from '../src/game/sceneCombat';
import { diff, revertOps } from '../src/game/undo';
import { parseStoredSheet } from '../src/server/sceneLocal';
import { battleSetup, fighter, STEP } from './battleSetup';

const spear = (id = 'spear') => ({ id, name: 'Spear', kind: 'misc' as const, description: '', quantity: 1, container: 'backpack', equip: { kind: 'weapon' as const, damage: '1d6', versatileDamage: '1d8', damageType: 'piercing', properties: ['thrown' as const, 'versatile' as const] } });
const equipment = (slots: Record<string, string>) => ({ slots, activeSet: 1 as const, resting: false, restingKeep: [] });

async function duel(cid: string) {
  const b = await battleSetup(cid);
  await b.saveSheet({ ...fighter(), attacks: [] });
  Object.assign(b.st().tokens[b.hero], { inventory: [spear()], equipment: equipment({ main1: 'spear' }) });
  const me = await b.place();
  expect((await b.turn({ action: 'enemyAdd', templateId: 'goblin', x: me.x + 3 * STEP, y: me.y }, 'gm')).status).toBe(200);
  const goblin = b.st().sceneEnemies![b.scene.id][0];
  Object.assign(goblin, { hp: 200, maxHp: 200, ac: 5 });
  expect((await b.turn({ action: 'startInitiative' }, 'gm')).status).toBe(200);
  b.heroTurn();
  const list = () => combatAttacks(fighter(), b.st().tokens[b.hero]).map((a) => a.name);
  const strike = (attackIndex: number) => b.turn({ action: 'strike', attacker: { kind: 'pc', tokenId: b.hero }, target: { kind: 'npc', id: goblin.id }, attackIndex });
  return { ...b, me, goblin, list, strike };
}

describe('spear', () => {
  it('offers one hand, two hands (free off hand only) and a throw – with the right dice, range and symbol', () => {
    const list = combatAttacks({ ...fighter(), attacks: [] }, { inventory: [spear()], equipment: equipment({ main1: 'spear' }) });
    expect(list.map((a) => [a.name, a.damage, parseRangeFt(a.range).rangeFt ?? null])).toEqual([
      ['Spear (equipped)', '1d6+3 piercing', null], ['Spear (two-handed)', '1d8+3 piercing', null], ['Spear (throw)', '1d6+3 piercing', 20]]);
    const shield = { id: 'sh', name: 'Shield', kind: 'misc' as const, description: '', quantity: 1, container: 'backpack', equip: { kind: 'shield' as const, acBonus: 2 } };
    const withShield = combatAttacks({ ...fighter(), attacks: [] }, { inventory: [spear(), shield], equipment: equipment({ main1: 'spear', off1: 'sh' }) });
    expect(withShield.map((a) => a.name)).toEqual(['Spear (equipped)', 'Spear (throw)']);
  });

  it('thrown it leaves the hand, lies at the target and is picked up from next to it', async () => {
    const b = await duel('c0000000-0000-4000-8000-0000000000d1');
    const r = await b.strike(2 + 0);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((r.body as { message: string }).message).toContain('The Spear lies next to');
    expect(b.st().tokens[b.hero].inventory).toHaveLength(0);
    expect(b.st().tokens[b.hero].equipment!.slots.main1).toBeUndefined();
    const item = (await b.view()).items![0];
    expect(item).toMatchObject({ name: 'Spear', x: b.goblin.x, mine: true });
    expect((await b.turn({ action: 'pickup', tokenId: b.hero, itemId: item.id })).status).toBe(409); // 15 ft away
    expect((await b.move(b.me.x + 2 * STEP, b.me.y)).status).toBe(200);
    const got = await b.turn({ action: 'pickup', tokenId: b.hero, itemId: item.id });
    expect(got.status, JSON.stringify(got.body)).toBe(200);
    expect(b.st().tokens[b.hero].equipment!.slots.main1).toBe('spear');
    expect((await b.view()).items).toBeUndefined();
  });

  it('a second spear from the pack is drawn at once', async () => {
    const b = await duel('c0000000-0000-4000-8000-0000000000d2');
    b.st().tokens[b.hero].inventory.push(spear('spear-2'));
    expect(((await b.strike(2)).body as { message: string }).message).toContain('draws another one');
    expect(b.st().tokens[b.hero].equipment!.slots.main1).toBe('spear-2');
  });
});

describe('taking an action back', () => {
  it('diffs are small, revert exactly, and leave newer changes alone', () => {
    const a = { list: [{ id: 'x', hp: 10, name: 'A' }, { id: 'y', hp: 4 }], n: 1, gone: true } as Record<string, unknown>;
    const b = { list: [{ id: 'x', hp: 3, name: 'A' }], n: 2, fresh: 'z' } as Record<string, unknown>;
    const ops = diff(a, b);
    const now = structuredClone(b);
    expect(revertOps(now, ops)).toBe(0);
    expect(now).toEqual(a);
    const later = structuredClone(b) as { list: Array<{ hp: number }>; n: number };
    later.list[0].hp = 1; later.n = 5;
    expect(revertOps(later, ops)).toBe(1);
    expect(later.list[0].hp).toBe(8);
    expect(later.n).toBe(5);
  });

  it('the player asks, only the GM decides; hit points, action and spear come back', async () => {
    const b = await duel('c0000000-0000-4000-8000-0000000000d3');
    await b.strike(2);
    const undo = (await b.view()).undo![0];
    expect(undo.label).toContain('attacks'); // the action, not its consequence
    expect(undo.label).toContain('Spear');
    expect((await b.turn({ action: 'undoDecide', id: undo.id, accept: true })).status).toBe(403);
    expect((await b.turn({ action: 'undo', id: undo.id })).status).toBe(200);
    expect(b.st().tokens[b.hero].inventory).toHaveLength(0); // nothing happens before the GM answers
    const gm = (await b.request('gm', 'scene-runtime', undefined, { focus: b.scene.id })).body as { undo: Array<{ id: string; asked?: boolean }> };
    expect(gm.undo.find((x) => x.id === undo.id)).toMatchObject({ asked: true });
    const ok = await b.turn({ action: 'undoDecide', id: undo.id, accept: true }, 'gm');
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(b.st().sceneEnemies![b.scene.id][0].hp).toBe(200);
    expect(b.st().tokens[b.hero].equipment!.slots.main1).toBe('spear');
    expect(b.st().sceneItems?.[b.scene.id] ?? []).toHaveLength(0);
    expect(b.st().sceneEncounters![b.scene.id].economy?.[`pc-${b.hero}`]?.action).toBeFalsy();
  });

  it('a spent class feature comes back on the sheet; a declined request changes nothing', async () => {
    const b = await duel('c0000000-0000-4000-8000-0000000000d4');
    const hurt = { ...fighter(), hitPoints: { current: 10, max: 40, temp: 0 }, abilities: [{ id: 'sw', name: 'Second Wind', text: 'Regain 1d10 + level hit points. 1 use.' }] } as never;
    await b.saveSheet(hurt);
    const hp = async () => parseStoredSheet((await b.repo.loadSheet(b.cid, b.hero))!.data).hitPoints!.current;
    const r = await b.turn({ action: 'feature', tokenId: b.hero, feature: 'secondWind' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await hp()).toBeGreaterThan(10);
    const undo = (await b.view()).undo![0];
    await b.turn({ action: 'undo', id: undo.id });
    await b.turn({ action: 'undoDecide', id: undo.id, accept: false }, 'gm');
    expect(await hp()).toBeGreaterThan(10);
    await b.turn({ action: 'undoDecide', id: undo.id, accept: true }, 'gm');
    expect(await hp()).toBe(10);
  });

  it('a walk is taken back with its feet', async () => {
    const b = await duel('c0000000-0000-4000-8000-0000000000d5');
    await b.move(b.me.x, b.me.y); // (stays)
    expect((await b.move(b.me.x + STEP, b.me.y)).status).toBe(200);
    expect((await b.turn({ action: 'undoMove', tokenId: b.hero, x: b.me.x, y: b.me.y, ft: 5 })).status).toBe(200);
    const undo = (await b.view()).undo![0];
    expect((await b.turn({ action: 'undoDecide', id: undo.id, accept: true }, 'gm')).status).toBe(200);
    const v = await b.view();
    expect((await b.place()).x).toBeCloseTo(b.me.x, 0);
    expect(v.movement!.allowance - v.movement!.spent).toBe(30);
  });
});
