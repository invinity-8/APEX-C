/** APEX 3.6 – biomes and situations, tiers, orbs, worn gear of enemies, item pictures. */
import { itemArt } from '../src/components/items/itemArt';
import { describe, expect, it } from 'vitest';
import { BIOMES, biomeOfMap, rebiome, roleOf } from '../src/campaign/biomes';
import { SITUATIONS, buildSituation } from '../src/campaign/situations';
import { PRESETS, TILESETS, decodeTiles, generateBattleScene, heightLookup, hexSceneMap, passable, tileDef, validHexData } from '../src/campaign/hexScene';
import { emptyMap, parseMap } from '../src/campaign/maps';
import { structure } from '../src/campaign/structures';
import { BUILTIN_GROUPS } from '../src/game/groups';
import { hexKey, hexesInRange, ORIGIN } from '../src/game/hex';
import { SMALL, TALL, spriteOf } from '../src/components/items/itemSprites';
import { createDemoState } from '../src/data/demo';
import { bestiary } from '../src/game/bestiary';
const BESTIARY = bestiary({});
import { executeCommand, type Command } from '../src/game/commands';
import { powersOf } from '../src/game/gearSheet';
import { BASE_ITEMS, baseItem } from '../src/game/items/bases';
import { CURRENCY_IDS } from '../src/game/items/currency';
import { carriesGear, dressEnemy, gearClass, gearPower, rollEnemyGear, shareSpoils } from '../src/game/items/enemyGear';
import { addMods, seededRng } from '../src/game/items/generate';
import { MODIFIERS, POWER_CAPS, modifier, rollInfo } from '../src/game/items/modifiers';
import { addOrbs, applyOrb, haveOrbs, orbProblem, spendOrbs, storeOrbs } from '../src/game/items/orbs';
import { UNIQUES } from '../src/game/items/uniques';
import { addEnemy, enemiesOf } from '../src/game/sceneCombat';
import type { GameState, Item } from '../src/game/types';

const map = (d: ReturnType<typeof generateBattleScene>) => hexSceneMap(emptyMap('battle'), d);
describe('biomes × situations', () => {
  it('every land names tiles that exist, and its ground can be walked on', () => {
    for (const b of BIOMES) for (const [role, l] of Object.entries(b.tiles)) for (const t of l) { expect(tileDef('battle', t), `${b.id} ${role} ${t}`).toBeTruthy(); if (role === 'ground' || role === 'path' || role === 'patch') expect(tileDef('battle', t)!.cost, `${b.id} ${t}`).not.toBeNull(); }
    expect(new Set(TILESETS.battle.map((t) => t.code)).size).toBe(TILESETS.battle.length);
  });
  it.each(BIOMES.map((b) => [b.id, b] as const))('every situation can be built in %s: valid, room to arrive, foes on firm ground', (_id, b) => {
    for (const s of SITUATIONS) { expect(BUILTIN_GROUPS.some((g) => g.id === s.group), `${s.id} ${s.group}`).toBe(true);
      const p = buildSituation(s.id, b.id, 10, 5)!, m = map(p.hex), n = `${s.id}@${b.id}`; expect(validHexData(p.hex), n).toBe(true); expect(p.foes.length, n).toBeGreaterThan(0);
      for (const h of [p.start, ...p.foes]) expect(passable(m, h), `${n} ${hexKey(h)}`).toBe(true); expect(hexesInRange(ORIGIN, 10).filter((h) => passable(m, h)).length, n).toBeGreaterThan(70);
    }
  });
  it('is the same for the same seed', () => {
    expect(buildSituation('magetower', 'hell', 9, 3)).toEqual(buildSituation('magetower', 'hell', 9, 3)); expect(structure('wizardtower')).toBeTruthy();
  });
  it('a map moves to another land: what was built stays, sky lifts it up and firm ground brings it down again', () => {
    for (const id of ['streets', 'forest', 'watchtower', 'graveyard']) { const d = generateBattleScene(id as never, 9, 4), was = decodeTiles(d); for (const b of BIOMES) { const n = rebiome(d, b.id, 4), now = decodeTiles(n); expect(validHexData(n), b.id).toBe(true); for (const [k, t] of was) if (!roleOf(t.id)) expect(now.get(k)!.id, `${id} ${b.id} ${k}`).toBe(t.id); } }
    const d = generateBattleScene('forest', 9, 4), sky = rebiome(d, 'air', 4), tiles = decodeTiles(sky), up = heightLookup({ hex: sky }); expect([...tiles.values()].filter((t) => t.id === 'sky').length).toBeGreaterThan(20);
    for (const [k, t] of tiles) expect(up(k) > 3, `${k} ${t.id}`).toBe(t.id !== 'sky'); const back = rebiome(sky, 'meadow', 4); expect(Math.min(...[...decodeTiles(back).keys()].map(heightLookup({ hex: back })))).toBe(0); expect([...decodeTiles(back).values()].some((t) => t.id === 'sky')).toBe(false);
    expect(biomeOfMap(rebiome(d, 'hell', 1))).toBe('hell'); expect(biomeOfMap(rebiome(d, 'snow', 1))).toBe('snow');
  });
  it('works on every layout there is; the land of a map is stored and checked', () => { for (const p of PRESETS.battle) expect(validHexData(rebiome(generateBattleScene(p.id, 7, 2), 'fey', 2)), p.id).toBe(true); const m = { ...map(generateBattleScene('forest', 5, 1)), land: 'hell' as const }; expect(parseMap(m)?.land).toBe('hell'); expect(parseMap({ ...m, land: 'nowhere' })).toBeNull(); });
});

describe('tiers', () => {
  it('better tiers need a higher item level, are rarer and never overlap backwards; T1 is the best', () => {
    for (const d of MODIFIERS) for (let i = 1; i < d.tiers.length; i++) { const a = d.tiers[i - 1], b = d.tiers[i]; expect(b.ilvl, d.id).toBeGreaterThan(a.ilvl); expect(b.weight, d.id).toBeLessThan(a.weight); expect(b.max, d.id).toBeGreaterThan(a.max); }
    const hp = modifier('max-hp')!; expect(rollInfo(hp, { tier: 6, value: 17 })).toMatchObject({ rank: 1, min: 15, max: 18 }); expect(rollInfo(hp, { tier: 1, value: 2 })).toMatchObject({ rank: 6 }); expect(rollInfo(hp, { tier: 2, value: 12 }).rank).toBe(2); // an old item: placed by its value
  });
  it('every effect a fight applies stays under its cap, and a weapon’s own counts only for that weapon', () => {
    const it2 = (id: string, baseId: string, modId: string, value: number): Item => ({ id, name: id, kind: 'misc', description: '', quantity: 1, baseId, equip: baseItem(baseId)!.equip, rarity: 'rare', mods: [{ modId, tier: 1, value }] });
    const t = { inventory: [it2('a', 'apex-silver-ring', 'regrowth', 2), it2('b', 'apex-iron-band', 'regrowth', 2), it2('w', 'srd-longsword', 'leech', 2), it2('x', 'apex-bone-charm', 'mending', 5)], equipment: { slots: { ring1: 'a', ring2: 'b', main1: 'w', amulet: 'x' }, activeSet: 1 as const, resting: false, restingKeep: [] } };
    expect(powersOf(t)).toMatchObject({ regenLow: POWER_CAPS.regenLow, healPlus: 5 }); expect(powersOf(t).lifeOnHit).toBeUndefined(); expect(powersOf(t, 'w').lifeOnHit).toBe(2);
  });
});

describe('orbs are things', () => {
  const state = () => { const s = createDemoState({ radius: 6, seed: 3 }), t = s.tokens.sinna; t.inventory = [{ id: 'r', name: 'R', kind: 'misc', description: '', quantity: 1, rev: 0, baseId: 'apex-silver-ring', equip: baseItem('apex-silver-ring')!.equip, rarity: 'rare', itemLevel: 30, mods: addMods(baseItem('apex-silver-ring')!, 'rare', 30, [], 4, seededRng(5)) }]; t.currency = {}; return s; };
  const go = (s: GameState, c: Command) => executeCommand(s, { role: 'player', tokenId: 'sinna' }, c);
  it('stack in the backpack, are used up from there first, and go into the case and back', () => {
    const t = state().tokens.sinna; addOrbs(t, 'orb', 3, 'o1'); addOrbs(t, 'orb', 2, 'o2'); expect(t.inventory.filter((i) => i.baseId === 'orb-orb')).toMatchObject([{ quantity: 5 }]); expect(haveOrbs(t, 'orb')).toBe(5); expect(spendOrbs(t, 'orb', 6)).toBe(false);
    t.currency = { orb: 4 }; expect(spendOrbs(t, 'orb', 6)).toBe(true); expect([haveOrbs(t, 'orb'), t.currency.orb, t.inventory.length]).toEqual([3, 3, 1]); addOrbs(t, 'seal', 2, 'o3'); expect(storeOrbs(t)).toBe(2); expect(t.currency.seal).toBe(2);
    addOrbs(t, 'gold', 7, 'g'); expect(t.currency.gold).toBe(7); expect(t.inventory.some((i) => i.baseId === 'orb-gold')).toBe(false);
  });
  it('perfection stays inside the tiers, tempering raises one tier, upheaval swaps one, cleansing takes all', () => {
    const ring = state().tokens.sinna.inventory[0], n = ring.mods!.length;
    for (let k = 1; k < 30; k++) { const a = structuredClone(ring); applyOrb('perfection', a, seededRng(k)); a.mods!.forEach((m, i) => { const d = modifier(m.modId)!; expect(rollInfo(d, m).rank).toBe(rollInfo(d, ring.mods![i]).rank); }); const u = structuredClone(ring); applyOrb('upheaval', u, seededRng(k)); expect(u.mods).toHaveLength(n); expect(u.mods!.filter((m) => ring.mods!.some((x) => x.modId === m.modId)).length).toBeGreaterThanOrEqual(n - 1); }
    const low = { ...structuredClone(ring), mods: [{ modId: 'max-hp', tier: 1, value: 2 }] }; applyOrb('tempering', low, seededRng(1)); expect(rollInfo(modifier('max-hp')!, low.mods[0]).rank).toBe(5); expect(orbProblem('tempering', { ...low, itemLevel: 1, mods: [{ modId: 'max-hp', tier: 1, value: 2 }] })).toMatch(/best tier/);
    applyOrb('cleansing', low, seededRng(1)); expect(low).toMatchObject({ rarity: 'normal', mods: [] }); expect(orbProblem('perfection', low)).toBeTruthy();
  });
  it('the commands check everything: no orb, no change; one orb, one change', () => {
    let s = state(); const c = { type: 'itemOrb', tokenId: 'sinna', itemId: 'r', rev: 0, orb: 'perfection', seed: 3 } as Command; expect(go(s, c).ok).toBe(false); addOrbs(s.tokens.sinna, 'perfection', 1, 'p'); const r = go(s, c); expect(r.ok).toBe(true); s = r.state; expect(haveOrbs(s.tokens.sinna, 'perfection')).toBe(0); expect(go(s, { ...c, rev: 1 } as Command).ok).toBe(false);
    addOrbs(s.tokens.sinna, 'augment', 5, 'q'); s = go(s, { type: 'orbsStore', tokenId: 'sinna' }).state; expect(s.tokens.sinna.currency!.augment).toBe(5); s = go(s, { type: 'orbsTake', tokenId: 'sinna', orb: 'augment', amount: 2, key: 'k' }).state; expect(s.tokens.sinna.inventory.find((i) => i.id === 'k')).toMatchObject({ quantity: 2, baseId: 'orb-augment' }); expect(go(s, { type: 'orbsTake', tokenId: 'sinna', orb: 'augment', amount: 9, key: 'k2' }).ok).toBe(false);
  });
  it('every item, orb and unique has a picture of its own', () => { /* 4.8: nothing is drawn flat any more; after a new item both sheets are rendered again (dev/items.cjs) */ expect(new Set([...TALL, ...SMALL]).size).toBe(571); for (const b of BASE_ITEMS) expect(spriteOf({ baseId: b.id, rarity: 'rare' }) ?? itemArt({ baseId: b.id, name: b.name, kind: 'misc', equip: b.equip }, 'i').svg, b.id).toBeTruthy(); for (const u of UNIQUES) expect(spriteOf({ baseId: u.baseId, uniqueId: u.id }), u.id).toBeTruthy(); for (const c of CURRENCY_IDS) if (c !== 'gold') expect(baseItem(`orb-${c}`), c).toBeTruthy(); });
});

describe('enemies wear things', () => {
  const by = (id: string) => BESTIARY.find((b) => b.id === id)!, bandit = by('bandit'), wolf = by('wolf');
  it('people do, beasts do not; stronger ones more and better; legends are very rare', () => {
    expect(carriesGear(bandit)).toBe(true); expect(rollEnemyGear(wolf, 'w', 1, 1)).toEqual([]); expect(rollEnemyGear(bandit, 'b', 1, 1, 0)).toEqual([]);
    const stats = (b: typeof bandit) => { let n = 0, good = 0, legend = 0; for (let s = 1; s <= 1500; s++) for (const g of rollEnemyGear(b, `e${s}`, s * 7919, 1)) { n++; if (g.item.rarity === 'magic' || g.item.rarity === 'rare') good++; if (g.item.uniqueId) { legend++; expect(g.breaks).toBeUndefined(); } } return { n, good, legend }; };
    const boss = BESTIARY.filter((b) => carriesGear(b) && gearClass(b) === 'boss')[0], a = stats(bandit), z = stats(boss); expect(z.n).toBeGreaterThan(a.n * 2); expect(z.good / z.n).toBeGreaterThan((a.good / a.n) * 2); expect(z.legend).toBeLessThan(40); expect(a.legend).toBeLessThan(6);
  });
  it('what they wear makes them a little stronger, never more than that', () => { for (let s = 1; s < 200; s++) for (const b of BESTIARY.filter(carriesGear)) { const p = gearPower(rollEnemyGear(b, 'x', s * 31, 1, 2)); expect(p.ac).toBeLessThanOrEqual(2); expect(p.toHit).toBeLessThanOrEqual(2); expect(p.damage).toBeLessThanOrEqual(5); } });
  it('after the fight: broken pieces are fragments for all, whole ones are rolled for; one hero alone takes them', () => {
    let s = createDemoState({ radius: 6, seed: 3 }); const heroes = Object.values(s.tokens).filter((t) => t.kind === 'player').slice(0, 2).map((t) => t.id); const r = addEnemy(s, 'sc', 'e1', 'bandit', { x: 1, y: 1 }, undefined, null); if (!r.ok) throw new Error(r.error); s = r.state;
    const e = enemiesOf(s, 'sc')[0], hp = e.maxHp, thing = (id: string, x: object = {}) => ({ item: { id, name: id, kind: 'misc' as const, description: '', quantity: 1, baseId: 'srd-dagger', equip: baseItem('srd-dagger')!.equip, rarity: 'rare' as const, itemLevel: 5, mods: [] }, ...x });
    dressEnemy(e, [thing('a', { breaks: true }), thing('b')]); expect(e.maxHp).toBe(hp); expect(e.attacks![0].damage).toMatch(/\+/); e.defeated = true; e.hp = 0;
    const two = structuredClone(s), text = shareSpoils(two, 'sc', heroes, 1000); expect(text).toMatch(/1 thing to roll for: b/); expect(two.lootRolls).toMatchObject([{ itemName: 'b', eligible: heroes, status: 'open' }]); expect(heroes.reduce((n, id) => n + haveOrbs(two.tokens[id], 'fragment') - haveOrbs(s.tokens[id], 'fragment'), 0)).toBe(4); expect(shareSpoils(two, 'sc', heroes, 2000)).toBe('');
    const alone = structuredClone(s); shareSpoils(alone, 'sc', [heroes[0]], 1000); expect(alone.tokens[heroes[0]].inventory.some((i) => i.id === 'b')).toBe(true); expect(alone.lootRolls ?? []).toHaveLength((s.lootRolls ?? []).length);
    const gaveUp = structuredClone(s); Object.assign(enemiesOf(gaveUp, 'sc')[0], { defeated: false, hp: 3, morale: { surrendered: true } }); expect(shareSpoils(gaveUp, 'sc', heroes, 1000)).toMatch(/2 things/);
  });
});
