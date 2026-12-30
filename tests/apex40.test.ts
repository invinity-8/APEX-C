/** APEX 4.0 – together into the Obelisk, safe hideouts, the GM's last word on rests, gear that comes back, throwing weapons. */
import { beforeEach, describe, expect, it } from 'vitest';
import { decodeTiles } from '../src/campaign/hexScene';
import { createDemoState } from '../src/data/demo';
import { npcAttacks, enemiesOf } from '../src/game/sceneCombat';
import { combatAttacks } from '../src/game/effectiveStats';
import { tradeGood } from '../src/game/items/merchant';
import { createItem, describeMods } from '../src/game/items/instance';
import { baseByName } from '../src/game/items/bases';
import { handleApi, resetSchemaCache } from '../src/server/api';
import { withChest } from '../src/server/downtime';
import type { PlayerPayload } from '../src/server/protocol';
import type { SceneMap } from '../src/campaign/maps';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';
import { battleSetup, fighter, STEP } from './battleSetup';

const plain = (name: string, id = name) => createItem(baseByName(name)!, { id, rarity: 'normal', itemLevel: 1, rng: () => 0.5 });

describe('together', () => {
  const cid = '40400001-0000-4000-8000-000000000001'; let repo: MemoryRepo, cookies: Record<string, string>;
  const request = async (who: string, op: string, body?: unknown, query: Record<string, string> = {}) => handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.40', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[who] } }, repo);
  const user = (key: string) => repo.profileList.find((p) => p.key === key)!, st = () => repo.states.get(cid)!.state, ob = (who: string, body: Record<string, unknown>) => request(who, 'obelisk', body), dt = (who: string, body: Record<string, unknown>) => request(who, 'downtime', body);
  const others = () => repo.profileList.filter((p) => p.role === 'player').map((p) => p.key); let a: string, b: string, A: string, B: string;
  const hp = async (id: string) => ((await repo.loadSheet(cid, id))!.data as { hitPoints: { current: number } }).hitPoints.current;
  beforeEach(async () => {
    resetSchemaCache(); repo = new MemoryRepo(); cookies = {}; repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid); repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 });
    [a, b] = others(); for (const key of ['gm', a, b]) { await activate(repo, cid, key, `${key}-test-password`); cookies[key] = (await request(key, 'login', { profile: key, password: `${key}-test-password` })).cookies![0].split(';')[0]; }
    A = user(a).tokenIds[0]; B = user(b).tokenIds[0]; for (const id of [A, B]) await repo.saveSheet(cid, id, { ...fighter(), hitPoints: { current: 20, max: 40, temp: 0 } }, 0, 'test');
    expect((await dt('gm', { action: 'start', mode: 'home' })).status).toBe(200);
  });
  it('a hideout has a chest; whoever comes home dead lives again; nobody is hurt and nothing is found there', async () => {
    const own = st().downtime!.hideouts[user(a).userId].sceneId, map = (await repo.sceneCatalog.get(cid, own))!.published_metadata as unknown as SceneMap; expect([...decodeTiles(map.hex!).values()].some((t) => t.id === 'chest')).toBe(true); expect(withChest(map)).toBe(map);
    const row = (await repo.loadSheet(cid, A))!; await repo.saveSheet(cid, A, { ...(row.data as object), hitPoints: { current: 0, max: 40, temp: 0 } }, row.version, 't'); st().sceneDying = { [own]: { [A]: { ok: 0, fail: 3, dead: true } } };
    expect((await dt(a, { action: 'joinGroup' })).status).toBe(200); expect(await hp(A)).toBe(20); expect(st().sceneDying?.[own]?.[A]).toBeUndefined();
    const { fallDamage } = await import('../src/server/sceneTurns'), gm = { ...user('gm'), id: user('gm').userId, role: 'gm' } as never; expect(await fallDamage({ ...(gm as object), campaignId: cid } as never, repo, own, { kind: 'pc', tokenId: A }, 40, 'jumps')).toBe(''); expect(await hp(A)).toBe(20);
  });
  it('the leader invites, the friend agrees, both are asked, both win – each by the own climb', async () => {
    expect((await ob(a, { action: 'invite', tokenId: A, tier: 1, userIds: [user(b).userId] })).status).toBe(409); // not at the group's Obelisk
    for (const w of [a, b]) expect((await dt(w, { action: 'joinGroup' })).status).toBe(200);
    const s = (await request(a, 'obelisk')).body as { together: boolean; friends: Array<{ userId: string }> }; expect(s.together).toBe(true); expect(s.friends.map((f) => f.userId)).toEqual([user(b).userId]);
    expect((await ob(a, { action: 'invite', tokenId: A, tier: 1, userIds: [user(b).userId] })).status).toBe(200); expect((await ob(a, { action: 'start', tokenId: A, tier: 1, party: true })).status).toBe(409);
    expect(((await request(b, 'state')).body as PlayerPayload).view!.trial!.invites).toHaveLength(1); expect((await ob(b, { action: 'answer', from: user(a).userId, yes: true })).status).toBe(200);
    st().tokens[A].inventory = [plain('Spear', 'sp')]; st().tokens[A].equipment = { slots: { main1: 'sp' }, activeSet: 1, resting: false, restingKeep: [] };
    const go = await ob(a, { action: 'start', tokenId: A, tier: 1, party: true }); expect(go.status, JSON.stringify(go.body)).toBe(200); const scene = (go.body as { run: { sceneId: string } }).run.sceneId, run = () => Object.values(st().obelisk!.runs!)[0];
    expect((await repo.sceneRuntime.assignment(cid, user(b).userId))!.scene_id).toBe(scene); await ob(a, { action: 'ready' }); expect(run().phase).toBe('ready'); await ob(b, { action: 'ready' }); expect(run().phase).toBe('count'); run().goAt = 0; await ob(b, { action: 'tick' }); expect(run().phase).toBeUndefined();
    // the spear is thrown and comes back; the potion that was drunk does not (APEX 4.4)
    const { throwItem } = await import('../src/game/groundItems'); throwItem(st(), scene, A, 'sp', { x: 0, y: 0 }, () => 'g1', false); run().used = { [A]: [plain('Potion of Healing', 'po')] }; expect(st().tokens[A].inventory).toHaveLength(0);
    for (const e of enemiesOf(st(), scene)) { e.hp = 0; e.defeated = true; }
    const won = await ob(b, { action: 'tick' }); expect(won.body).toMatchObject({ outcome: 'victory', won: true }); expect((await ob(a, { action: 'tick' })).body).toMatchObject({ won: true }); for (const id of [A, B]) expect(st().obelisk!.records[id]).toMatchObject({ unlocked: 2, best: 1, clears: 1 });
    // one leaves, the other stays a while
    await ob(b, { action: 'withdraw' }); expect(run().tokenIds).toEqual([A]); expect((await repo.sceneRuntime.assignment(cid, user(b).userId))!.scene_id).toBe(st().downtime!.group!.sceneId);
    await ob(a, { action: 'withdraw' }); expect(st().obelisk!.runs).toEqual({}); expect(st().tokens[A].equipment!.slots.main1).toBe('sp'); expect(st().tokens[A].inventory.some((i) => i.name === 'Potion of Healing')).toBe(false); expect(await hp(A)).toBe(20);
  });
  it('the GM grants a rest whatever initiative is open, and raises the dead from anywhere', async () => {
    const fake = { id: 'x', status: 'active', round: 1, turnIndex: 0, turnSerial: 1, version: 1, participants: [{ id: `pc-${A}`, tokenId: A, name: 'A', initiative: 1, bonus: 0, visible: true }] } as never; st().sceneEncounters = { 'gone-scene': fake };
    expect((await request(a, 'rest', { action: 'vote', kind: 'short', tokenId: A })).status).toBe(200); // an old fight elsewhere does not count
    st().sceneEncounters = { ...st().sceneEncounters, [st().downtime!.hideouts[user(a).userId].sceneId]: structuredClone(fake) }; const g = await request('gm', 'rest', { action: 'grant', kind: 'long' }); expect(g.status, JSON.stringify(g.body)).toBe(200); expect(await hp(A)).toBe(40); expect(Object.values(st().sceneEncounters!).every((e) => e.status !== 'active')).toBe(true);
    st().sceneDying = { some: { [A]: { ok: 0, fail: 3, dead: true } } }; const row = (await repo.loadSheet(cid, A))!; await repo.saveSheet(cid, A, { ...(row.data as object), hitPoints: { current: 0, max: 40, temp: 0 } }, row.version, 't');
    expect(((await request('gm', 'rest')).body as { heroes: Array<{ tokenId: string; fallen?: string }> }).heroes.find((h) => h.tokenId === A)!.fallen).toBe('dead'); expect((await request(a, 'rest', { action: 'raise', tokenId: A })).status).toBe(403); expect((await request('gm', 'rest', { action: 'raise', tokenId: A })).status).toBe(200); expect(await hp(A)).toBe(1); expect(st().sceneDying!.some[A]).toBeUndefined();
  });
});

describe('weapons', () => {
  it('a thrown spear is gone: its line on the sheet rests until one is back', () => {
    const sheet = { ...fighter(), attacks: [{ id: 's', name: 'Spear', bonus: '+5', damage: '1d6+3 piercing', range: '5 ft', notes: '' }] }, bare = { inventory: [], equipment: undefined };
    expect(combatAttacks(sheet, bare).map((x) => x.name)).toEqual(['Spear']); expect(combatAttacks(sheet, { ...bare, weaponsAway: ['spear'] }).map((x) => x.name)).toEqual(['Unarmed strike']);
  });
  it('an enemy that threw its spear has fists; the spear can be picked up', async () => {
    const foe = { attack: { name: 'Spear', bonus: 4, damage: '1d6+2', reachFt: 5 }, attacks: [{ name: 'Spear', kind: 'melee' as const, bonus: 4, damage: '1d6+2', damageType: 'piercing', reachFt: 5 }] }; expect(npcAttacks({ ...foe, thrown: { Spear: 1 } })[0]).toMatchObject({ name: 'Fists', damage: '1d4+2' });
    const b = await battleSetup('40400002-0000-4000-8000-000000000001'); await b.saveSheet(fighter()); const p = await b.place(); await b.turn({ action: 'enemyAdd', templateId: 'goblin', x: p.x + 3 * STEP, y: p.y }, 'gm'); const e = b.st().sceneEnemies![b.scene.id][0];
    e.attacks = [{ name: 'Spear (thrown)', kind: 'ranged', bonus: 4, damage: '1d6+2', damageType: 'piercing', reachFt: 5, rangeFt: 20 }]; { const c = b.st().sceneEncounters![b.scene.id]; c.turnIndex = c.participants.findIndex((x) => x.id === `npc-${e.id}`); c.turnSerial = (c.turnSerial ?? 0) + 1; c.blockDone = []; } const r = await b.turn({ action: 'strike', attacker: { kind: 'npc', id: e.id }, target: { kind: 'pc', tokenId: b.hero }, attackIndex: 0 }, 'gm'); expect(r.status, JSON.stringify(r.body)).toBe(200);
    const lies = (await b.view()).items![0]; expect(lies.name).toBe('Spear'); b.heroTurn(); expect((await b.turn({ action: 'pickup', tokenId: b.hero, itemId: lies.id })).status).toBe(200); expect(b.st().tokens[b.hero].inventory.some((i) => i.name === 'Spear')).toBe(true); expect(npcAttacks(b.st().sceneEnemies![b.scene.id][0])[0].name).toBe('Fists');
  });
  it('a creature on the ground gets up with its bonus action, the AI by itself', async () => {
    const b = await battleSetup('40400003-0000-4000-8000-000000000001'); await b.saveSheet(fighter()); const p = await b.place(); await b.turn({ action: 'enemyAdd', templateId: 'ogre', x: p.x + STEP, y: p.y }, 'gm'); const e = b.st().sceneEnemies![b.scene.id][0], enc = b.st().sceneEncounters![b.scene.id];
    await b.turn({ action: 'condition', target: { kind: 'npc', id: e.id }, condition: 'prone', add: true }, 'gm'); enc.turnIndex = 0; const cur = b.st().sceneEncounters![b.scene.id]; cur.turnIndex = cur.participants.findIndex((x) => x.id === `npc-${e.id}`); cur.turnSerial = (cur.turnSerial ?? 0) + 1; cur.blockDone = [];
    await b.turn({ action: 'ai', on: true }, 'gm'); const s = await b.turn({ action: 'aiStep' }, 'gm'); expect((s.body as { ai: { step: string } }).ai.step).toBe('standUp'); expect(b.st().sceneEffects![b.scene.id][`npc-${e.id}`] ?? []).toEqual([]); expect(b.st().sceneEncounters![b.scene.id].economy![`npc-${e.id}`]).toMatchObject({ bonus: true });
  });
});
describe('things for sale', () => {
  it('what does nothing is a trade good with a price; the engraving is silent', () => {
    expect(tradeGood(plain('Arcane Dust'))).toBe(5); expect(tradeGood(plain('Iron Ingot'))).toBe(1); expect(tradeGood(plain('Potion of Healing'))).toBeNull(); expect(tradeGood(plain('Spear'))).toBeNull();
    expect(describeMods({ mods: [{ modId: 'engraved', tier: 1, value: 2 }] })).toEqual([]);
  });
});
