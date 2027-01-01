/** APEX 4.1 – old items, ammunition, quick interactions, the rune table, artifacts, newer modifiers, hideouts, the board. */
import { describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../src/data/demo';
import { upgradeItems } from '../src/game/items/upgrade';
import { COMBINATIONS, MATERIALS, RECIPES, RUNE_IDS, bookOf, costOf, craft, levelOf, recipeOf, runeKey, tryRunes } from '../src/game/items/crafting';
import { ARTIFACTS, droppableArtifacts } from '../src/game/items/artifacts';
import { BASE_ITEMS, baseItem } from '../src/game/items/bases';
import { uniqueItem } from '../src/game/items/loot';
import { haveOrbs } from '../src/game/items/orbs';
import { canMerge } from '../src/game/inventory';
import { artifactsWorn, deriveStats, equipItem } from '../src/game/equipment';
import { castsOf, luckChance, powersOf, slungLevel, resisted, withItemSpells } from '../src/game/gearSheet';
import { MODIFIERS, eligibleMods } from '../src/game/items/modifiers';
import { eliteTierOk } from './helpers41';
import { executeCommand } from '../src/game/commands';
import { effectiveOrbs, orbChoices } from '../src/game/resources';
import { shownLook } from '../src/game/gearLook';
import { DEFAULT_LOOK } from '../src/game/figure';
import { decodeTiles as tilesOf } from '../src/campaign/hexScene';
import { hexKey as keyOf, neighbors as around } from '../src/game/hex';
import { traderSpots } from '../src/campaign/trader';
import { MARKET, newGroupHome } from '../src/campaign/groupHome';
import { ranking } from '../src/components/Obelisk';
import { stancesOf } from '../src/components/FightBar';
import { slimSkinned } from '../src/components/map/slim3d';
import { budgetOf } from '../src/game/sceneActions';
import { battleSetup } from './battleSetup';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import type { Item, Token } from '../src/game/types';

const item = (id: string, baseId: string, x: Partial<Item> = {}): Item => { const b = baseItem(baseId)!; return { id, name: b.name, baseId, kind: 'misc', description: b.description ?? '', quantity: 1, rev: 0, ...(b.equip ? { equip: structuredClone(b.equip) } : {}), ...x }; };
const wonder = (id: string, art: string): Item => uniqueItem(id, `art-${art}`, 1)!;
const hero = (inventory: Item[], slots: Record<string, string> = {}): Token => ({ ...structuredClone(createDemoState({ radius: 6, seed: 3 }).tokens.sinna), inventory, currency: {}, equipment: { slots, activeSet: 1, resting: false, restingKeep: [] } });
const sheet = (x: Partial<CharacterSheet> = {}): CharacterSheet => ({ ...emptySheet(), details: [{ id: 'c', label: 'Class & level', value: 'Fighter 5' }], attributes: [{ id: 's', name: 'Strength', value: '12', modifier: '+1' }, { id: 'd', name: 'Dexterity', value: '16', modifier: '+3' }], combat: [{ id: 'p', label: 'Proficiency bonus', value: '+3' }], hitPoints: { current: 30, max: 30, temp: 0 }, ...x }) as CharacterSheet;

describe('old things become real ones', () => {
  it('same id, same slot, real properties; stories stay; it happens once', () => {
    const s = createDemoState({ radius: 6, seed: 3 }), t = s.tokens.sinna, old = (id: string, name: string, x: Partial<Item> = {}): Item => ({ id, name, kind: 'misc', description: 'old words', quantity: 1, ...x });
    t.inventory = [old('d1', 'Dagger'), old('d2', 'Dagger'), old('hp', 'Healing Potion', { quantity: 2, description: '2d4+2 HP.' }), old('hp2', 'Potion of Healing', { baseId: 'srd-potion-of-healing', kind: 'consumable' }), old('sl', 'Studded Leather'), old('z', 'Potion of Healing', { quantity: 0 }), old('st', 'hübscher Stein'), item('lb', 'srd-longbow')]; t.equipment = { slots: { main1: 'd1', off1: 'd2' }, activeSet: 1, resting: false, restingKeep: [] }; delete s.itemsRev;
    upgradeItems(s); const by = (id: string) => t.inventory.find((i) => i.id === id);
    expect(by('d1')).toMatchObject({ baseId: 'srd-dagger', kind: 'weapon' }); expect(by('d1')!.equip!.properties).toContain('light'); expect(t.equipment.slots).toMatchObject({ main1: 'd1', off1: 'd2' }); expect(by('hp')).toMatchObject({ name: 'Potion of Healing', quantity: 2, baseId: 'srd-potion-of-healing' }); expect(by('sl')!.baseId).toBe('srd-studded-leather-armor'); expect(by('z')).toBeUndefined(); expect(by('st')).toEqual(old('st', 'hübscher Stein'));
    expect(t.inventory.find((i) => i.baseId === 'srd-arrow')!.quantity).toBe(20); expect(s.itemsReport!.sinna.join()).toContain('Healing Potion → Potion of Healing'); const once = JSON.stringify(s); upgradeItems(s); expect(JSON.stringify(s)).toBe(once);
    // tidy up puts the potions on one pile
    expect(canMerge(by('hp')!, by('hp2')!)).toBe(true); const r = executeCommand(s, { role: 'player', tokenId: 'sinna' }, { type: 'invTidy', tokenId: 'sinna' }); expect(r.ok).toBe(true); expect(r.state.tokens.sinna.inventory.filter((i) => i.baseId === 'srd-potion-of-healing').map((i) => i.quantity)).toEqual([3]); expect(r.state.tokens.sinna.inventory.filter((i) => i.baseId === 'srd-dagger')).toHaveLength(2);
  });
});

describe('the rune table', () => {
  it('every recipe is unique, can be made, and no Orb of Ascension is among them', () => {
    expect(new Set(RECIPES.map((r) => runeKey(r.runes))).size).toBe(RECIPES.length); expect(RUNE_IDS).toHaveLength(8); const all = new Set<string>(); for (const a of RUNE_IDS) for (const b of RUNE_IDS) for (const c of RUNE_IDS) all.add(runeKey([a, b, c])); expect(all.size).toBe(COMBINATIONS);
    for (const r of RECIPES) { expect(r.makes.orb || baseItem(r.makes.base), r.id).toBeTruthy(); expect(r.makes.orb, r.id).not.toBe('ascend'); expect(Object.keys(r.cost).every((m) => (MATERIALS as string[]).includes(m))).toBe(true); } expect(new Set(RECIPES.flatMap((r) => r.makes.orb ?? []))).toEqual(new Set(['seal', 'orb', 'cleansing', 'upheaval', 'augment', 'perfection', 'tempering']));
  });
  it('a try costs a fragment, duds are remembered, the order does not matter, making it often makes it cheaper', () => {
    const t = hero([]); t.currency = { fragment: 200, scrap: 200, resin: 200 }; expect(tryRunes(t, ['ash', 'ash', 'ash'])).toMatchObject({ ok: true, found: null }); expect(haveOrbs(t, 'fragment')).toBe(199); expect(tryRunes(t, ['ash', 'ash', 'ash'])).toMatchObject({ ok: false, error: 'You already know that this is empty.' }); expect(haveOrbs(t, 'fragment')).toBe(199);
    expect(craft(t, 'arrow', 1, 'k')).toMatchObject({ ok: false }); expect(tryRunes(t, ['thorn', 'iron', 'root'])).toMatchObject({ ok: true, found: { id: 'arrow' } }); expect(recipeOf(['root', 'thorn', 'iron'])!.id).toBe('arrow');
    expect(craft(t, 'arrow', 10, 'k').ok).toBe(true); expect(craft(t, 'arrow', 20, 'k2').ok).toBe(true); expect(t.inventory.map((i) => [i.baseId, i.quantity])).toEqual([['srd-arrow', 300]]); expect(levelOf(bookOf(t).known.arrow)).toBe(3); const tempering = RECIPES.find((r) => r.id === 'tempering')!; expect(costOf(tempering, 100).fragment).toBe(48); expect(costOf(tempering, 0).fragment).toBe(80);
    t.currency = {}; expect(craft(t, 'arrow', 1, 'k3')).toMatchObject({ ok: false }); expect(tryRunes(t, ['ash', 'frost', 'veil'])).toMatchObject({ ok: false });
  });
});

describe('artifacts', () => {
  it('real bases, three at a time – a magic weapon counts, too', () => {
    expect(new Set(ARTIFACTS.map((a) => a.id)).size).toBe(ARTIFACTS.length); for (const a of ARTIFACTS) { expect(baseItem(a.baseId), a.id).toBeTruthy(); expect(a.lines!.length, a.id).toBeGreaterThan(0); } expect(droppableArtifacts(3).every((a) => a.artifact === 'uncommon')).toBe(true);
    const t = hero([wonder('a', 'boots-of-elvenkind'), wonder('b', 'cloak-of-protection'), wonder('c', 'flame-tongue'), wonder('d', 'amulet-of-health')]); expect(equipItem(t, 'a', 'art1')).toBeNull(); expect(equipItem(t, 'b', 'art2')).toBeNull(); expect(equipItem(t, 'c', 'main1')).toBeNull(); expect(artifactsWorn(t)).toHaveLength(3); expect(equipItem(t, 'd', 'art3')).toBe('artifactFull'); expect(equipItem(t, 'd', 'art2')).toBeNull(); expect(equipItem(t, 'a', 'boots')).toBe('wrongSlot');
  });
  it('they do what they say', () => {
    const t = hero([wonder('g', 'gauntlets-of-ogre-power'), wonder('p', 'ring-of-protection'), wonder('s', 'slippers-of-spider-climbing')], { art1: 'g', art2: 'p', art3: 's' }), d = deriveStats(sheet(), t); expect(d.abilityScores.str!.value).toBe(19); expect(d.bonuses.ac.value).toBe(1); expect(d.bonuses.saves.wis!.value).toBe(1); expect(powersOf(t).climb).toBe(1);
    const f = hero([wonder('b', 'frost-brand'), wonder('n', 'necklace-of-fireballs')], { main1: 'b', art1: 'n' }); expect(resisted(sheet(), f, 20, 'fire')).toBe(10); expect(powersOf(f, 'b').hitDice).toEqual([{ dice: '1d6', label: 'cold' }]); expect(powersOf(f, 'x').hitDice).toBeUndefined(); expect(castsOf(f)).toMatchObject([{ left: 2, max: 2 }]); expect(withItemSpells(sheet(), f).spells.at(-1)).toMatchObject({ id: 'item-n', name: 'Fireball', prepared: true });
  });
});

describe('newer modifiers', () => {
  const mod = (id: string, modId: string, value: number, slotBase = 'apex-silver-ring') => item(id, slotBase, { rarity: 'magic', mods: [{ modId, tier: 1, value }] });
  it('endurance softens plain blows only, points are a growing chance, climbing comes from boots', () => {
    const t = hero([mod('a', 'enduring', 40, 'apex-leather-belt'), mod('b', 'lucid', 70), mod('c', 'lucid', 60), mod('d', 'spider', 1, 'apex-soft-boots')], { belt: 'a', ring1: 'b', ring2: 'c', boots: 'd' }); expect(resisted(sheet(), t, 20, 'slashing')).toBe(16); expect(resisted(sheet(), t, 20, 'fire')).toBe(20); expect(powersOf(t).mana).toBe(130); expect([0, 5, 50, 100, 180].map(luckChance)).toEqual([0, 2, 20, 40, 60]); expect([10, 60, 130].map(slungLevel)).toEqual([1, 2, 3]); expect(powersOf(t).climb).toBe(1);
  });
  it('resistances are no longer most of what is found', () => {
    for (const b of BASE_ITEMS.filter((x) => x.modTags.length && !x.modTags.includes('weapon'))) { const w = eligibleMods(b.modTags, 10).flatMap(({ def, tiers }) => tiers.map((t) => ({ r: def.effect.type === 'resistance', w: t.weight }))), all = w.reduce((n, x) => n + x.w, 0); expect(w.filter((x) => x.r).reduce((n, x) => n + x.w, 0) / all, b.id).toBeLessThan(0.62); }
    expect(MODIFIERS.filter((m) => !m.flavor).every((m) => m.tiers.every((t) => eliteTierOk(t.ilvl)))).toBe(true);
  });
});

describe('in the fight', () => {
  const setup = async (id: string, inv: Item[], slots: Record<string, string>) => { const b = await battleSetup(`c4100000-0000-4000-8000-0000000000${id}`); await b.saveSheet(sheet()); const me = await b.place(), dir = me.x > (await b.view()).scene!.map.width / 2 ? 1 : -1, t = b.st().tokens[b.hero]; t.inventory = inv; t.equipment = { slots, activeSet: 1, resting: false, restingKeep: [] }; b.st().itemsRev = 1; await b.turn({ action: 'enemyAdd', templateId: 'goblin', x: me.x - dir * 50 * Math.sqrt(3) / 1, y: me.y }, 'gm'); const gob = b.st().sceneEnemies![b.scene.id][0]; Object.assign(gob, { hp: 500, maxHp: 500, ac: 1 }); b.heroTurn(); const budget = () => budgetOf(b.st().sceneEncounters![b.scene.id], `pc-${b.hero}`); return { ...b, gob, budget, at: me }; };
  it('a potion is a bonus action; two quick interactions a turn; weapon sets cost one', async () => {
    const b = await setup('01', [item('p', 'srd-potion-of-healing', { quantity: 3 }), item('d', 'srd-dagger'), item('lb', 'srd-longbow'), item('ar', 'srd-arrow', { quantity: 5 })], { main1: 'd', main2: 'lb' }); await b.saveSheet(sheet({ hitPoints: { current: 5, max: 30, temp: 0 } }));
    const r = await b.turn({ action: 'useItem', tokenId: b.hero, itemId: 'p' }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(b.budget()).toMatchObject({ bonus: true }); expect(b.budget().action).toBeFalsy();
    const swap = (set: 1 | 2) => b.request('hannah', 'command', { command: { type: 'setWeaponSet', tokenId: b.hero, set }, requestId: crypto.randomUUID() }); expect((await swap(2)).status).toBe(200); expect((await swap(1)).status).toBe(200); expect(JSON.stringify((await swap(2)).body)).toContain('Both quick interactions');
  });
  it('lying down: getting up is always there, crawling costs double', async () => {
    const b = await setup('02', [], {}); await b.turn({ action: 'condition', target: { kind: 'pc', tokenId: b.hero }, condition: 'prone', add: true }, 'gm'); b.heroTurn(); const me = await b.place(), dir = me.x > (await b.view()).scene!.map.width / 2 ? 1 : -1, step = Math.hypot(b.gob.x - me.x, b.gob.y - me.y); void step; const before = (await b.view()).movement!.spent; const m = await b.move(me.x + dir * 50 * Math.sqrt(3) * 0, me.y + 75 * (me.y > (await b.view()).scene!.map.height / 2 ? -1 : 1)); expect(m.status, JSON.stringify(m.body)).toBe(200); const spent = (await b.view()).movement!.spent - before; expect(spent % 10).toBe(0); expect(spent).toBeGreaterThanOrEqual(10);
    expect((await b.turn({ action: 'condition', target: { kind: 'pc', tokenId: b.hero }, condition: 'prone', add: false })).status).toBe(200); expect((await b.view()).self![b.hero].effects.some((e) => e.key === 'prone')).toBe(false);
  });
  it('a ping reaches everybody and costs nothing', async () => {
    const b = await setup('03', [], {}); expect((await b.turn({ action: 'ping', hex: '1,0' })).status).toBe(200); expect((await b.view()).fx!.at(-1)).toMatchObject({ kind: 'ping', label: b.st().tokens[b.hero].name }); expect((await b.turn({ action: 'ping', hex: '999,0' })).status).toBe(400); expect(b.budget().action).toBeFalsy();
  });
  it('the necklace throws a fireball without a slot and is empty after two', async () => {
    const b = await setup('04', [wonder('n', 'necklace-of-fireballs')], { art1: 'n' }); await b.saveSheet(sheet({ hitPoints: { current: 900, max: 900, temp: 0 } })); const point = { x: b.gob.x, y: b.gob.y }; for (const n of [1, 2]) { const r = await b.turn({ action: 'cast', tokenId: b.hero, spellId: 'item-n', slotLevel: 3, itemId: 'n', point, targets: [] }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(b.st().tokens[b.hero].inventory[0].used).toBe(n); b.heroTurn(); }
    expect(JSON.stringify((await b.turn({ action: 'cast', tokenId: b.hero, spellId: 'item-n', slotLevel: 3, itemId: 'n', point, targets: [] })).body)).toContain('no charge left'); expect(b.st().sceneEnemies![b.scene.id][0].hp).toBeLessThan(500);
  });
  it('Attack Speed: the luck of the turn is rolled once; with it one more attack, without it none', async () => {
    const fast = (id: string, v: number) => item(id, 'apex-silver-ring', { rarity: 'rare', mods: [{ modId: 'swift', tier: 4, value: v }] }), b = await setup('05', [item('d', 'srd-dagger'), fast('r1', 60), fast('r2', 60)], { main1: 'd', ring1: 'r1', ring2: 'r2' }); const me = await b.place(); Object.assign(b.gob, { x: me.x, y: me.y }); const view = await b.view(); void view;
    const near = b.st().sceneEnemies![b.scene.id][0]; const { hexAt, hexCentre } = await import('../src/campaign/hexScene'); const map = (await b.view()).scene!.map, h = hexAt(map, me), c = hexCentre(map, { q: h.q === 0 && h.r === 0 ? 1 : h.q + (h.q > 0 ? -1 : 1), r: h.r }); Object.assign(near, { x: c.x, y: c.y });
    const blow = () => b.turn({ action: 'strike', attacker: { kind: 'pc', tokenId: b.hero }, target: { kind: 'npc', id: near.id }, attackIndex: 0 }), roll = (n: number) => { const g = crypto.getRandomValues.bind(crypto); return vi.spyOn(crypto, 'getRandomValues').mockImplementation((x) => { if (x instanceof Uint32Array && x.length === 1) { x[0] = n; return x; } return g(x as never); }); };
    near.hp = near.maxHp = 400; const lucky = roll(1); const r = await blow(); lucky.mockRestore(); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(b.budget()).toMatchObject({ luck: true, quick: true });
    expect((await blow()).status).toBe(200); expect(b.budget()).toMatchObject({ luck: true, quick: false }); expect((await blow()).status).not.toBe(200);
  });
});

describe('small things', () => {
  it('the second orb never shows attunement; the hands show what is in them', () => {
    const s = sheet({ resources: [{ id: 'a', name: 'Attuned magic items', current: 3, max: 3 }, { id: 'b', name: 'Second Wind', current: 1, max: 1 }] as never }); expect(effectiveOrbs(s).primary).toEqual({ type: 'resource', resourceId: 'b' }); expect(orbChoices(s).map((x) => x.label)).toEqual(['Second Wind']); expect(effectiveOrbs({ ...s, orbs: { primary: { type: 'resource', resourceId: 'a' }, secondary: null } }).primary).toBeNull();
    const t = { ...hero([item('a', 'srd-dagger'), item('b', 'srd-dagger')], { main1: 'a', off1: 'b' }), figure: { ...DEFAULT_LOOK, main: 'none' as const, off: 'lantern' as const }, figureGear: false }; expect(shownLook(t)).toMatchObject({ main: 'dagger', off: 'dagger' });
  });
  it('stances: what is in the hands, the off hand by itself, never the other set', () => {
    const a = (id: string, name: string, range = '5 ft', x = {}) => ({ id, name, bonus: '+5', damage: '1d4', range, notes: '', ...x }); expect(stancesOf([a('eq-main1', 'Dagger (equipped)'), a('eq-off1', 'Dagger (equipped)'), a('s1', 'Old Sword'), a('eq-main2-other', 'Longbow (set II)', '150/600 ft'), a('eq-main1-throw', 'Dagger (throw)', '20/60 ft', { thrown: true }), a('eq-off1-throw', 'Dagger (throw)', '20/60 ft', { thrown: true })]).map((x) => [x.index, x.kind])).toEqual([[0, 'melee'], [4, 'throw']]);
  });
  it('the board: highest tier, then time; solo and duo apart', () => {
    const e = (tokenId: string, tier: number, ms: number, x = {}) => ({ tokenId, name: tokenId, tier, ms, at: '', ...x }); const b = [e('a', 3, 90), e('a', 3, 70), e('b', 4, 500), e('c', 3, 60), e('d', 4, 900, { boss: true }), e('a+b', 6, 100, { party: 2 as const })]; expect(ranking(b, false).map((x) => [x.tokenId, x.ms])).toEqual([['d', 900], ['b', 500], ['c', 60], ['a', 70]]); expect(ranking(b, true).map((x) => x.tokenId)).toEqual(['a+b']);
  });
  it('guests find room on common ground in the group hideout', () => {
    expect(traderSpots(4)).toEqual(MARKET); const t = tilesOf(newGroupHome('meadow', 7).hex!); expect(MARKET.every((h) => around(h).every((x) => (t.get(keyOf(x))?.cost ?? 9) <= 2))).toBe(true);
  });
  it('a slimmed body is the same body', () => {
    const pos = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], nor = pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), uv = Array(12).fill(0.5), j = Array(24).fill(0).map((_, i) => i % 4), w = Array(6).fill([0.5, 0.3, 0.2, 0]).flat(), g = slimSkinned(pos, nor, uv, j, w); expect(g.attributes.position.count).toBe(4); expect(g.index!.count).toBe(6); const P = g.attributes.position, back = Array.from(g.index!.array).flatMap((i) => [P.getX(i), P.getY(i), P.getZ(i)]); expect(back).toEqual(pos); const W = g.attributes.skinWeight.array as Uint8Array; for (let i = 0; i < 4; i++) expect(W[i * 4] + W[i * 4 + 1] + W[i * 4 + 2] + W[i * 4 + 3]).toBe(255);
  });
});
