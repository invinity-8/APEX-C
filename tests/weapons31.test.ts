/** APEX 3.1 – cover, Loading, Two-Weapon Fighting, Heavy, reach and ammunition. */
import { describe, expect, it, vi } from 'vitest';
import { coverBetween } from '../src/campaign/cover';
import { encodeTiles, hexCentre, type TileId } from '../src/campaign/hexScene';
import type { SceneMap } from '../src/campaign/maps';
import { canHideFrom, offHandNow } from '../src/components/pcInteraction';
import { ammoLeft, ammoOf, recoverAmmo, shoot } from '../src/game/ammunition';
import { dropItem, giveItem } from '../src/game/groundItems';
import { heavyForSmall, reachOf, weaponProblem } from '../src/game/weaponRules';
import type { GameState, Item, Token } from '../src/game/types';
import { battleSetup, fighter, STEP } from './battleSetup';

/** Open grass with single other tiles. */
function strip(extra: Record<string, TileId> = {}) {
  return { width: 2000, height: 2000, nodes: [], hex: encodeTiles(14, 'battle', (h) => extra[`${h.q},${h.r}`] ?? 'grass') } as unknown as Pick<SceneMap, 'hex' | 'width' | 'height'>;
}
const at = (map: ReturnType<typeof strip>, q: number, r: number) => hexCentre(map, { q, r });
const item = (id: string, name: string, properties: string[], extra: object = {}) => ({ id, name, kind: 'misc', description: '', quantity: 1, container: 'backpack', equip: { kind: 'weapon', damage: '1d6', damageType: 'piercing', properties }, ...extra }) as unknown as Item;
const arrows = (quantity: number) => ({ id: 'ar', name: 'Arrows', kind: 'misc', description: '', quantity, container: 'backpack' }) as unknown as Item;
const wear = (slots: Record<string, string>) => ({ slots, activeSet: 1 as const, resting: false, restingKeep: [] }) as never;

describe('cover', () => {
  it('comes from things and creatures between the two, near the target', () => {
    const open = strip();
    expect(coverBetween(open, at(open, 1, 2), at(open, 7, 2)).ac).toBe(0);
    expect(coverBetween(open, at(open, 1, 2), at(open, 7, 2), [{ ...at(open, 5, 2), name: 'Ogre' }])).toEqual({ ac: 2, why: 'half cover: Ogre in the way' });
    expect(coverBetween(open, at(open, 1, 2), at(open, 7, 2), [{ ...at(open, 5, 4), name: 'Ogre' }]).ac).toBe(0);
    const crates = strip({ '6,2': 'crates' });
    expect(coverBetween(crates, at(crates, 1, 2), at(crates, 7, 2)).ac).toBe(2);
    // the attacker leans over the crates right in front of it
    expect(coverBetween(crates, at(crates, 5, 2), at(crates, 9, 2)).ac).toBe(0);
    // water is no cover, and nobody next to each other has any
    const water = strip({ '6,2': 'deep' });
    expect(coverBetween(water, at(water, 1, 2), at(water, 7, 2)).ac).toBe(0);
    expect(coverBetween(crates, at(crates, 6, 1), at(crates, 7, 1)).ac).toBe(0);
  });
  it('a wall that hides most of the target gives more', () => {
    const wall = strip({ '6,2': 'wall', '6,3': 'wall' });
    expect(coverBetween(wall, at(wall, 1, 2), at(wall, 7, 2)).ac).toBe(5);
    const far = strip({ '6,3': 'wall' });
    expect(coverBetween(far, at(far, 1, 2), at(far, 7, 2)).ac).toBeLessThan(5);
  });
  it('a flyer high above has no cover from bystanders', () => {
    const m = strip();
    expect(coverBetween(m, { ...at(m, 1, 2), z: 60 }, at(m, 7, 2), [{ ...at(m, 5, 2) }]).ac).toBe(0);
  });
});

describe('weapon properties', () => {
  const cross = { name: 'Light Crossbow', properties: ['ranged', 'loading'] as never, slot: 'main1' };
  const sword = (slot: string, light = true) => ({ name: 'Shortsword', properties: (light ? ['light', 'finesse'] : []) as never, slot });
  it('Loading: one shot per action, except for Crossbow Experts', () => {
    expect(weaponProblem(cross, 'attack', { serial: 1 }, null, null)).toBeNull();
    expect(weaponProblem(cross, 'attack', { serial: 1, attackAction: true, loaded: true }, { abilities: [] }, null)).toContain('Loading');
    expect(weaponProblem(cross, 'attack', { serial: 1, attackAction: true, loaded: true }, { abilities: [{ name: 'Crossbow Expert', text: '' }] as never }, null)).toBeNull();
    // Action Surge starts a new Attack action
    expect(weaponProblem(cross, 'attack', { serial: 1, attackAction: false, loaded: true }, null, null)).toBeNull();
  });
  it('Two-Weapon Fighting: light weapons, after the Attack action, with the other hand', () => {
    const did = { serial: 1, action: true, attackAction: true };
    expect(weaponProblem(sword('off1'), 'bonus', did, null, sword('main1'))).toBeNull();
    expect(weaponProblem(sword('off1'), 'bonus', { serial: 1 }, null, sword('main1'))).toContain('follows the Attack action');
    expect(weaponProblem(sword('main1'), 'bonus', did, null, sword('main1'))).toContain('other hand');
    expect(weaponProblem(sword('off1'), 'bonus', did, null, sword('main1', false))).toContain('light');
    expect(weaponProblem(sword('main1'), 'bonus', did, { abilities: [{ name: 'Martial Arts', text: '' }] as never }, sword('main1'))).toBeNull();
    expect(offHandNow({ id: 'eq-off1' }, did)).toBe(true);
    expect(offHandNow({ id: 'eq-off1' }, { ...did, bonus: true })).toBe(false);
    expect(offHandNow({ id: 'eq-main1' }, did)).toBe(false);
  });
  it('Heavy and Reach', () => {
    const heavy = { name: 'Greataxe', properties: ['heavy'] as never };
    const who = (value: string) => ({ details: [{ id: 'r', label: 'Species', value }] }) as never;
    expect([heavyForSmall(heavy, who('Lightfoot Halfling')), heavyForSmall(heavy, who('Half-Orc')), heavyForSmall(sword('main1'), who('Gnome'))]).toEqual([true, false, false]);
    expect(reachOf({ inventory: [item('g', 'Glaive', ['reach', 'heavy'])], equipment: wear({ main1: 'g' }) })).toBe(10);
    expect(reachOf({ inventory: [item('g', 'Glaive', ['reach'])], equipment: wear({}) })).toBe(5);
  });
});

describe('ammunition', () => {
  it('knows what a weapon shoots', () => {
    expect([ammoOf('Longbow (equipped)')?.id, ammoOf('Light Crossbow')?.id, ammoOf('Sling')?.id, ammoOf('Spear (throw)'), ammoOf('Elbow'), ammoOf('Rainbow staff')]).toEqual(['arrow', 'bolt', 'bullet', null, null, null]);
  });
  it('counts only for characters that carry it; every piece has its own luck', () => {
    const t = { id: 'a', inventory: [item('b', 'Longbow', ['ranged'])] } as unknown as Token;
    const kind = ammoOf('Longbow')!;
    expect(ammoLeft(t, kind)).toBeNull();
    expect(ammoLeft({ inventory: [{ ...arrows(1), name: 'Scroll of Fire Bolt' }] }, ammoOf('Light Crossbow')!)).toBeNull();
    t.inventory.push(arrows(3));
    const st = { tokens: { a: t } } as unknown as GameState;
    for (const left of [2, 1, 0]) expect(shoot(st, 's', 'a', kind)?.left).toBe(left);
    expect(ammoLeft(t, kind)).toBe(0);
    expect(shoot(st, 's', 'a', kind)).toBeNull();
    expect(recoverAmmo(st, 's', 'a', () => 'new', false, (() => { const luck = [0.9, 0.2, 0.8]; return () => luck.pop()!; })())).toEqual(['1 of 3 Arrows']);
    expect(ammoLeft(t, kind)).toBe(1);
    expect(recoverAmmo(st, 's', 'a', () => 'new')).toEqual([]);
    expect(ammoLeft({ inventory: t.inventory.filter((i) => i.id !== 'new') }, kind)).toBeNull();
  });
  it('in a fight: every shot takes an arrow, the last one is said, none left = no shot; gathering afterwards', async () => {
    const b = await battleSetup('c0000000-0000-4000-8000-000000000131');
    await b.saveSheet({ ...fighter(), attacks: [{ id: 'b', name: 'Longbow', bonus: '+20', damage: '1d8+2 piercing', range: '150/600 ft', notes: '' }] } as never);
    const me = await b.place();
    const dir = me.x > (await b.view()).scene!.map.width / 2 ? 1 : -1;
    b.st().tokens[b.hero].inventory = [arrows(2)];
    await b.turn({ action: 'enemyAdd', templateId: 'goblin', x: me.x - dir * 4 * STEP, y: me.y }, 'gm');
    const gob = b.st().sceneEnemies![b.scene.id][0];
    Object.assign(gob, { hp: 500, maxHp: 500, ac: 5 });
    const shot = () => b.turn({ action: 'strike', attacker: { kind: 'pc', tokenId: b.hero }, target: { kind: 'npc', id: gob.id }, attackIndex: 0 });
    expect(((await shot()).body as { message: string }).message).toContain('1 arrows left');
    b.heroTurn();
    const last = await shot();
    expect(JSON.stringify(last.body)).toContain('last of the arrows');
    b.heroTurn();
    const none = await shot();
    expect(none.status).toBe(422);
    expect((none.body as { error: string }).error).toContain('No arrows left');
    b.st().sceneEncounters![b.scene.id].status = 'ended' as never;
    expect((await b.view()).self![b.hero].ammoBack).toBe(2);
    // APEX 4.1 – every piece has its own luck
    const luck = vi.spyOn(Math, 'random').mockReturnValueOnce(0.1).mockReturnValueOnce(0.9);
    const got = await b.turn({ action: 'pickup', tokenId: b.hero, all: true }); luck.mockRestore();
    expect((got.body as { message: string }).message).toContain('1 of 2 Arrows');
    expect(b.st().tokens[b.hero].inventory.map((i) => [i.name, i.quantity])).toEqual([['Arrows', 1]]);
  });
  it('the off-hand attack is refused before the Attack action and allowed after it', async () => {
    const b = await battleSetup('c0000000-0000-4000-8000-000000000132');
    await b.saveSheet({ ...fighter(), attacks: [] } as never);
    const me = await b.place();
    const dir = me.x > (await b.view()).scene!.map.width / 2 ? 1 : -1;
    Object.assign(b.st().tokens[b.hero], { inventory: [item('s1', 'Shortsword', ['light', 'finesse']), item('s2', 'Dagger', ['light', 'finesse'])], equipment: wear({ main1: 's1', off1: 's2' }) });
    await b.turn({ action: 'enemyAdd', templateId: 'goblin', x: me.x - dir * STEP, y: me.y }, 'gm');
    const gob = b.st().sceneEnemies![b.scene.id][0];
    Object.assign(gob, { hp: 500, maxHp: 500, ac: 5 });
    await b.turn({ action: 'startInitiative' }, 'gm');
    b.heroTurn();
    const hit = (attackIndex: number, bonus: boolean) => b.turn({ action: 'strike', attacker: { kind: 'pc', tokenId: b.hero }, target: { kind: 'npc', id: gob.id }, attackIndex, bonus });
    expect((await hit(1, true)).status).toBe(422);
    const first = await hit(0, false);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect((await hit(0, true)).status).toBe(422);
    const second = await hit(1, true);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
  });
});

describe('hiding', () => {
  it('names the enemies in view that would see it', () => {
    const map = strip({ '6,2': 'wall', '6,1': 'wall', '6,3': 'wall', '5,3': 'wall', '7,1': 'wall' });
    const fig = (q: number, r: number, name: string) => ({ kind: 'enemy', id: name, name, side: 'enemy', ...at(map, q, r) }) as never;
    const snap = { scene: { map } } as never;
    expect(canHideFrom(snap, at(map, 8, 2), [fig(1, 2, 'Wolf')])).toEqual([]);
    expect(canHideFrom(snap, at(map, 3, 2), [fig(1, 2, 'Wolf')])).toEqual(['Wolf']);
  });
});

describe('laying down and handing over', () => {
  const gem = (over: object = {}) => ({ id: 'gem', name: 'Gems', kind: 'misc', description: '', quantity: 5, container: 'backpack', ...over }) as unknown as Item;
  it('drops part of a stack on the own hex; it is picked up again onto the stack', async () => {
    const b = await battleSetup('c0000000-0000-4000-8000-000000000141');
    await b.saveSheet(fighter());
    const me = await b.place();
    b.st().tokens[b.hero].inventory = [gem()];
    const r = await b.turn({ action: 'dropItem', tokenId: b.hero, itemId: 'gem', quantity: 2 });
    expect((r.body as { message: string }).message).toContain('lays 2 × Gems down');
    const lying = b.st().sceneItems![b.scene.id];
    expect(lying).toMatchObject([{ item: { name: 'Gems', quantity: 2 }, x: me.x, y: me.y }]);
    expect(lying[0].item.id).not.toBe('gem');
    expect(lying[0].owner).toBeUndefined();
    expect((await b.turn({ action: 'pickup', tokenId: b.hero, itemId: lying[0].id })).status).toBe(200);
    expect(b.st().tokens[b.hero].inventory.map((i) => i.quantity)).toEqual([5]);
    expect((await b.turn({ action: 'dropItem', tokenId: b.hero, itemId: 'gem', quantity: 6 })).status).toBe(409);
  });
  it('keeps bound and restricted things, empties the hand, and hands over whole items', () => {
    const t = (id: string, name: string, inventory: Item[], slots = {}) => ({ id, name, inventory, equipment: wear(slots) }) as unknown as Token;
    const st = { tokens: { a: t('a', 'Aster', [item('s', 'Shortsword', ['light']), gem({ id: 'b', bound: true }), gem({ id: 'l', locked: true }), gem()], { main1: 's' }), z: t('z', 'Zed', [gem({ quantity: 1 })]) } } as unknown as GameState;
    const id = () => 'n';
    expect(giveItem(st, 'a', 'z', 'b', 1, id)).toContain('bound');
    expect(dropItem(st, 's', 'a', 'l', 1, { x: 0, y: 0 }, id)).toContain('restricted');
    expect(giveItem(st, 'a', 'a', 'gem', 1, id)).toBe('Choose another character.');
    expect(giveItem(st, 'a', 'z', 's', 1, id)).toEqual({ name: 'Shortsword' });
    expect(st.tokens.a.equipment!.slots.main1).toBeUndefined();
    expect(giveItem(st, 'a', 'z', 'gem', 5, id)).toEqual({ name: '5 × Gems' });
    expect(st.tokens.z.inventory.map((i) => [i.name, i.quantity])).toEqual([['Gems', 6], ['Shortsword', 1]]);
    expect(st.tokens.a.inventory.map((i) => i.id)).toEqual(['b', 'l']);
  });
});
