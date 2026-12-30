/** APEX 4.7: two actions with Action Surge, a smite after the hit, Sentinel, the way one sees is the way one walks, wounded beasts, new mods, goodbye to heroes. */
import { beforeEach, describe, expect, it } from 'vitest';
import { carefulWay, encodeTiles, hexAt, hexCentre, hexSceneMap, walkWay } from '../src/campaign/hexScene';
import { emptyMap } from '../src/campaign/maps';
import { applyDamage, revert, transform } from '../src/game/abilities';
import { findBeast } from '../src/game/beastCatalog';
import { equipItem } from '../src/game/equipment';
import { combatAttacks } from '../src/game/effectiveStats';
import { powersOf } from '../src/game/gearSheet';
import { distance, hexKey } from '../src/game/hex';
import { baseByName } from '../src/game/items/bases';
import { createItem } from '../src/game/items/instance';
import { longRest } from '../src/game/rest';
import { actionsLeft, budgetOf, reactionsOf, surge, useEconomy } from '../src/game/sceneActions';
import { enemiesOf } from '../src/game/sceneCombat';
import type { CharacterSheet } from '../src/game/sheet';
import type { SceneEncounter, Token } from '../src/game/types';
import { battleSetup, fighter, STEP, type Battle } from './battleSetup';

describe('Action Surge', () => {
  const enc = () => ({ id: 'e', status: 'active', round: 1, turnIndex: 0, turnSerial: 3, version: 1, participants: [{ id: 'pc-a', name: 'A', initiative: 9, tokenId: 'a' }], economy: {} }) as unknown as SceneEncounter, use = (e: SceneEncounter, k: 'action' | 'attack', n = 2) => useEconomy(e, 'pc-a', k, { gm: false, attacksAllowed: n });
  it('before the first action: two actions, both of use, whatever they are', () => {
    const e = enc(); expect(actionsLeft(budgetOf(e, 'pc-a'))).toBe(1); surge(e, 'pc-a'); expect(actionsLeft(budgetOf(e, 'pc-a'))).toBe(2);
    expect([use(e, 'attack'), use(e, 'attack')]).toEqual([null, null]); expect(actionsLeft(budgetOf(e, 'pc-a'))).toBe(1); expect([use(e, 'attack'), use(e, 'attack')]).toEqual([null, null]); expect(use(e, 'attack')).toBeTruthy(); expect(use(e, 'action')).toBeTruthy();
    const d = enc(); surge(d, 'pc-a'); expect(use(d, 'action')).toBeNull(); expect(use(d, 'attack')).toBeNull(); expect(use(d, 'attack')).toBeNull(); expect(use(d, 'attack')).toBeTruthy();
    const m = enc(); surge(m, 'pc-a'); expect([use(m, 'attack'), use(m, 'attack'), use(m, 'action')]).toEqual([null, null, null]); expect(use(m, 'action')).toBeTruthy();
  });
  it('after the first action: one more', () => { const e = enc(); use(e, 'attack', 1); expect(use(e, 'attack', 1)).toBeTruthy(); surge(e, 'pc-a'); expect(actionsLeft(budgetOf(e, 'pc-a'))).toBe(1); expect(use(e, 'attack', 1)).toBeNull(); expect(use(e, 'attack', 1)).toBeTruthy(); expect(budgetOf(e, 'pc-a').struck).toBe(true); });
});

describe('the way', () => {
  const map = hexSceneMap(emptyMap('battle'), encodeTiles(9, 'battle', () => 'grass')), at = (q: number, r: number) => hexCentre(map, { q, r });
  it('goes round an enemy when the movement allows it, says so when it cannot, and is walked as it is drawn', () => {
    const foe = { ...at(0, 0), reachFt: 5 }, a = at(-1, 0), b = at(4, 0);
    const far = carefulWay(map, a, at(-1, 1), {}, [foe], 30); expect(far.ok && !far.risky).toBe(true); // stays inside the reach
    const past = carefulWay(map, at(-3, 0), b, {}, [foe], 60); if (!past.ok) throw new Error(); expect(past.risky).toBeFalsy(); expect(past.path.every((h) => distance(h, { q: 0, r: 0 }) > 1)).toBe(true);
    const out = carefulWay(map, a, b, {}, [foe], 60); expect(out.ok && out.risky).toBe(true);
    const w = walkWay(map, at(-3, 0), past.path)!; expect(w.cost).toBe(past.cost); expect(walkWay(map, at(-3, 0), [{ q: 2, r: 0 }])).toBeNull();
  });
});

it('a beast form keeps its wounds until a rest; the druid’s own hit points never change by shifting', () => {
  const druid = { ...fighter(), details: [{ id: 'c', label: 'Class', value: 'Druid 2' }], hitPoints: { current: 7, max: 15, temp: 0 }, resources: [{ id: 'w', name: 'Wild Shape', current: 2, max: 2 }] } as CharacterSheet, wolf = findBeast(undefined, 'wolf')!;
  const go = (r: ReturnType<typeof revert>) => { if (!r.ok) throw new Error(r.error); return r.sheet; };
  let s = go(applyDamage(go(transform(druid, wolf)), 4)); expect(s.wildShape!.hp).toBe(wolf.hp - 4); s = go(revert(s)); expect(s.hitPoints!.current).toBe(7); s = go(transform(s, wolf)); expect(s.wildShape!.hp).toBe(wolf.hp - 4);
  expect(longRest(go(revert(s)), 0).sheet.beastHp).toBeUndefined(); const gone = go(applyDamage(s, 99)); expect(gone.beastHp?.wolf).toBeUndefined();
});

it('worn things steady the hand in melee or at range, not both; Retort is a power', () => {
  const ring = (id: string, modId: string, value: number) => ({ ...createItem(baseByName('Iron Band')!, { id, rarity: 'normal', itemLevel: 1, rng: () => 0.5 }), rarity: 'magic', identified: true, mods: [{ modId, tier: 1, value }] }), t = { id: 'x', name: 'X', kind: 'player', inventory: [createItem(baseByName('Longsword')!, { id: 'ls', rarity: 'normal', itemLevel: 1, rng: () => 0.5 }), createItem(baseByName('Longbow')!, { id: 'lb', rarity: 'normal', itemLevel: 1, rng: () => 0.5 }), ring('r1', 'duelling', 2), ring('r2', 'retort', 4)] } as unknown as Token;
  equipItem(t, 'ls', 'main1'); equipItem(t, 'lb', 'main2'); const hit = () => Object.fromEntries(combatAttacks(fighter(), t).filter((a) => a.itemId).map((a) => [a.itemId, Number(a.bonus)])); const was = hit(); equipItem(t, 'r1', 'ring1'); equipItem(t, 'r2', 'ring2'); const now = hit(); expect(now.ls).toBe(was.ls + 2); expect(now.lb).toBe(was.lb); expect(powersOf(t).retort).toBe(4);
});

describe('at the table', () => {
  let b: Battle, n = 0; const paladin = (): CharacterSheet => ({ ...fighter(), details: [{ id: 'c', label: 'Race, class & level', value: 'Level 2 Custom Lineage Paladin' }], abilities: [{ id: 'a', name: 'Divine Smite', text: '' }, { id: 'b', name: 'Sentinel', text: '' }] as never, resources: [{ id: 's', name: 'Spell slots (level 1)', current: 2, max: 2 }], attacks: [{ id: 'q', name: 'Longsword', bonus: '+30', damage: '1d8+3 slashing', range: '5 ft', notes: '' }] });
  beforeEach(async () => { b = await battleSetup(`47470002-0000-4000-8000-${String(++n).padStart(12, '0')}`); await b.saveSheet(paladin()); });
  const sheet = async () => (await b.repo.loadSheet(b.cid, b.hero))!.data as CharacterSheet;
  it('a paladin’s hit asks for a smite; the slot is spent, the damage falls; “keep it” costs nothing', async () => {
    const me = await b.place(); await b.turn({ action: 'enemyAdd', templateId: 'ogre', x: me.x + STEP, y: me.y }, 'gm'); const foe = enemiesOf(b.st(), b.scene.id)[0]; await b.heroTurn();
    let r = await b.turn({ action: 'strike', attacker: { kind: 'pc', tokenId: b.hero }, target: { kind: 'npc', id: foe.id }, attackIndex: 0 }); expect(r.status, JSON.stringify(r.body)).toBe(200);
    if (!/hit/i.test(JSON.stringify(r.body))) return; // a natural 1
    const offer = reactionsOf(b.st(), b.scene.id).find((o) => o.kind === 'smite')!; expect(offer.target.id).toBe(foe.id); const hp = enemiesOf(b.st(), b.scene.id)[0].hp;
    r = await b.turn({ action: 'reaction', offerId: offer.id, accept: true, slot: 1 }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(enemiesOf(b.st(), b.scene.id)[0].hp).toBeLessThanOrEqual(hp - 2); expect((await sheet()).resources[0].current).toBe(1); expect(reactionsOf(b.st(), b.scene.id)).toHaveLength(0);
    expect((await b.turn({ action: 'reaction', offerId: offer.id, accept: true, slot: 1 })).status).toBe(409);
  });
  it('an enemy that walks away is asked about; a Sentinel holds it where it stands, Disengage or not', async () => {
    const me = await b.place(); await b.turn({ action: 'enemyAdd', templateId: 'ogre', x: me.x + STEP, y: me.y }, 'gm'); const foe = enemiesOf(b.st(), b.scene.id)[0], e = b.st().sceneEncounters![b.scene.id];
    if (!e.participants.some((p) => p.id === `npc-${foe.id}`)) e.participants.push({ id: `npc-${foe.id}`, name: foe.name, initiative: 1 } as never); e.turnIndex = e.participants.findIndex((p) => p.id === `npc-${foe.id}`); e.turnSerial = (e.turnSerial ?? 0) + 1; e.blockDone = []; e.economy = { [`npc-${foe.id}`]: { serial: e.turnSerial, action: true, disengage: true } } as never;
    const r = await b.turn({ action: 'enemyMove', id: foe.id, x: me.x + STEP * 5, y: me.y }, 'gm'); expect(r.status, JSON.stringify(r.body)).toBe(200); const offer = reactionsOf(b.st(), b.scene.id).find((o) => o.kind === 'opportunity')!; expect(offer.reactor.id).toBe(b.hero);
    const a = await b.turn({ action: 'reaction', offerId: offer.id, accept: true, attackIndex: 0 }); expect(a.status, JSON.stringify(a.body)).toBe(200); if (!/→ (hit|CRIT)/i.test(JSON.stringify(a.body))) return;
    expect(b.st().sceneEffects![b.scene.id][`npc-${foe.id}`].some((x) => x.key === 'pinned')).toBe(true); const now = enemiesOf(b.st(), b.scene.id)[0]; expect(now.x).toBeCloseTo(foe.x, 0); expect(reactionsOf(b.st(), b.scene.id).some((o) => o.kind === 'smite')).toBe(true);
  });
  it('the figure walks the way that was shown, not another one of the same length', async () => {
    await b.turn({ action: 'endInitiative' }, 'gm'); const map = b.scene.published_metadata as never, me = await b.place(), h = hexAt(map, me), up = [{ q: h.q + 1, r: h.r - 1 }, { q: h.q + 2, r: h.r - 1 }, { q: h.q + 3, r: h.r - 1 }], to = hexCentre(map, up[2]);
    const r = await b.move(to.x, to.y, { way: up.map(hexKey), careful: true }); expect(r.status, JSON.stringify(r.body)).toBe(200); const at = await b.place(); expect(hexKey(hexAt(map, at))).toBe(hexKey(up[2]));
    // nonsense is not believed: the cheapest way is taken instead
    const back = await b.move(me.x, me.y, { way: [hexKey(h)] }); expect(back.status).toBe(200); expect(hexKey(hexAt(map, await b.place()))).toBe(hexKey(h));
  });
  it('goodbye: into the void and back with everything; to the hall alive; nobody else decides that', async () => {
    const h = async (who: string, x?: unknown) => b.request(who, 'heroes', x), view = async (who = 'hannah') => (await h(who)).body as { heroes: Array<{ tokenId: string }>; void: Array<{ id: string }>; hall: Array<{ id: string; retired?: boolean; mine: boolean }> };
    b.st().tokens[b.hero].inventory = [createItem(baseByName('Longsword')!, { id: 'ls', rarity: 'normal', itemLevel: 1, rng: () => 0.5 })]; expect((await h('hannah', { action: 'toVoid', tokenId: b.hero })).status).toBe(409); await b.turn({ action: 'endInitiative' }, 'gm'); expect((await h('hannah', { action: 'toVoid', tokenId: 'elwin' })).status).toBe(403);
    const r = await h('hannah', { action: 'toVoid', tokenId: b.hero }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(b.st().tokens[b.hero]).toBeUndefined(); expect(b.user('hannah').tokenIds).toEqual([]); expect(await view()).toMatchObject({ heroes: [], void: [{ id: b.hero }] });
    expect((await h('gm', { action: 'fromVoid', tokenId: b.hero })).status).toBe(200); expect((await view()).heroes.map((x) => x.tokenId)).toEqual([b.hero]); expect((await h('hannah', { action: 'choose', tokenId: b.hero })).status).toBe(200); expect(b.st().tokens[b.hero].inventory.map((i) => i.id)).toEqual(['ls']);
    const q = await h('hannah', { action: 'retire', tokenId: b.hero }); expect(q.status, JSON.stringify(q.body)).toBe(200); expect((await view()).hall).toEqual([expect.objectContaining({ id: b.hero, retired: true, mine: true })]); expect(b.st().heroes!.graves![0].items.map((i) => i.id)).toEqual(['ls']); expect((await h('hannah', { action: 'fromHall', id: b.hero })).status).toBe(200); expect((await view()).heroes).toHaveLength(1);
  });
});
