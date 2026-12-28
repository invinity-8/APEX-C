/** APEX 3.3 – before the fight: attention, noises, tempers, a fight that starts by itself. */
import { describe, expect, it } from 'vitest';
import { LIMIT, attention, hears, nearness, nextLevel, rimOf, temperOf } from '../src/game/alertness';
import { defaultProfile } from '../src/game/enemyAi';
import { creaturePersonality } from '../src/game/morale';
import { BUILTIN_BESTIARY } from '../src/game/bestiary';
import { encodeTiles, hexCentre, hexSceneMap } from '../src/campaign/hexScene';
import { emptyMap } from '../src/campaign/maps';
import { distance, hexKey, hexesInRange, ORIGIN } from '../src/game/hex';
import { STEP, battleSetup, fighter } from './battleSetup';
import type { SceneSnapshot } from '../src/server/sceneRuntime';

const wallAt = 3;
const map = (walled = false) => hexSceneMap(emptyMap('battle'), encodeTiles(24, 'battle', (h) => (walled && h.q === wallAt ? 'wall' : 'grass')));
const ear = { at: ORIGIN, passive: 13 };
const at = (q: number) => [{ q, r: 0 }];

describe('attention', () => {
  it('open and in sight: full attention near by, half of it further off, walls hide', () => {
    expect(attention(map(), 'bright', ear, { path: at(8) })).toEqual({ gain: 100, kind: 'seen' });
    expect(attention(map(), 'bright', ear, { path: at(20) })).toEqual({ gain: 50, kind: 'seen' });
    expect(attention(map(true), 'bright', ear, { path: at(20) }).gain).toBe(0);
    expect(attention(map(true), 'bright', ear, { path: at(-20) }).kind).toBe('seen');
    const behind = attention(map(true), 'bright', ear, { path: at(4) }); // 20 ft behind a wall counts like 40 ft
    expect(behind).toEqual({ gain: 0, kind: null });
    expect(attention(map(true), 'bright', { ...ear, passive: 15 }, { path: at(4) })).toEqual({ gain: 20, kind: 'heard' });
  });
  it('in the dark only darkvision sees – or a torch gives the party away', () => {
    expect(attention(map(), 'dark', ear, { path: at(12) }).kind).not.toBe('seen');
    expect(attention(map(), 'dark', { ...ear, darkvisionFt: 60 }, { path: at(12) }).kind).toBe('seen');
    expect(attention(map(), 'dark', ear, { path: at(12), lit: true }).kind).toBe('seen');
  });
  it('sneaking: the Stealth total decides about being seen, the quiet check about noise – easier with distance', () => {
    expect(attention(map(), 'bright', ear, { path: at(6), sneak: { total: 12, check: 20 } })).toEqual({ gain: 100, kind: 'seen' });
    expect(attention(map(), 'bright', ear, { path: at(6), sneak: { total: 18, check: 15 } }).gain).toBe(0);
    const near = attention(map(), 'bright', ear, { path: at(2), sneak: { total: 18, check: 5 } }), far = attention(map(), 'bright', ear, { path: at(12), sneak: { total: 18, check: 5 } });
    expect(near.kind).toBe('heard'); expect(near.gain).toBeGreaterThan(far.gain); expect(near.gain).toBeLessThan(LIMIT.aggressive);
  });
  it('attention grows with every noise and fades without', () => {
    expect(nextLevel(30, 40)).toBe(70); expect(nextLevel(90, 40)).toBe(100); expect(nextLevel(30, 0)).toBeLessThan(30); expect(nextLevel(3, 0)).toBe(0);
  });
  it('tempers from the stat blocks', () => {
    const t = (id: string) => { const b = BUILTIN_BESTIARY.find((x) => x.id === id)!; return temperOf(creaturePersonality(b, { name: b.name }), defaultProfile(b), b.type); };
    expect(t('commoner')).toBe('peaceful'); expect(t('deer')).toBe('shy'); expect(t('zombie')).toBe('aggressive'); expect(t('wolf')).toBe('aggressive'); expect(t('guard')).toBe('watchful'); expect(t('goblin')).toBe('cunning');
    expect(temperOf(creaturePersonality(BUILTIN_BESTIARY[0], { name: 'x' }), { tactic: 'pack', mood: 'aggressive' }, 'beast', 'peaceful')).toBe('peaceful');
  });
});

describe('noises for the characters', () => {
  it('distance and walls swallow them', () => {
    expect(hears(13, 11, 30, true)).toBe(true); expect(hears(13, 11, 90, true)).toBe(false); expect(hears(13, 11, 40, false)).toBe(false); expect(hears(22, 11, 90, false)).toBe(true); expect(hears(40, 5, 200, true)).toBe(false);
    expect([nearness(20), nearness(60), nearness(120)]).toEqual([3, 2, 1]);
  });
  it('only the rim of the sight in its direction shows – never the hex itself', () => {
    const seen = new Set(hexesInRange(ORIGIN, 6).map(hexKey)), rim = rimOf(ORIGIN, { q: 14, r: 0 }, (k) => seen.has(k));
    expect(rim.length).toBeGreaterThan(2);
    for (const k of rim) { const [q, r] = k.split(',').map(Number); expect(distance(ORIGIN, { q, r })).toBe(6); expect(q).toBeGreaterThan(2); }
    expect(rimOf(ORIGIN, { q: 25, r: 0 }, (k) => seen.has(k))).toEqual(rim); // the distance does not show
    const vague = rimOf(ORIGIN, { q: 3, r: 0 }, (k) => seen.has(k), 12345);
    expect(vague.length).toBeGreaterThan(6);
  });
});

describe('API: from the first noise to initiative', () => {
  const start = async (cid: string, wall = true) => {
    const b = await battleSetup(cid);
    await b.saveSheet({ ...fighter(), skills: [{ id: 's', name: 'Stealth', value: '+30' }, { id: 'p', name: 'Perception', value: '+6' }] } as never);
    await b.turn({ action: 'endInitiative' }, 'gm');
    void wall;
    const me = await b.place(), dir = me.x > (await b.view()).scene!.map.width / 2 ? -1 : 1;
    const add = async (templateId: string, hexes: number) => { const r = await b.turn({ action: 'enemyAdd', templateId, x: me.x + dir * hexes * STEP, y: me.y }, 'gm'); expect(r.status, JSON.stringify(r.body)).toBe(200); return b.st().sceneEnemies![b.scene.id].at(-1)!; };
    const enc = () => b.st().sceneEncounters?.[b.scene.id];
    return { b, me, dir, add, enc };
  };
  it('walking openly into the sight of an aggressive creature starts the fight; the highest roll begins', async () => {
    const { b, me, dir, add, enc } = await start('c0000000-0000-4000-8000-000000000331');
    await add('wolf', 7);
    expect(enc()!.status).toBe('ended');
    const r = await b.move(me.x + dir * STEP, me.y);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(JSON.stringify(r.body)).toContain('noticed the party');
    const e = enc()!; expect(e.status).toBe('active'); expect(e.participants).toHaveLength(2); expect(e.turnIndex).toBe(0);
    expect(e.participants[0].initiative).toBeGreaterThanOrEqual(e.participants[1].initiative);
  });
  it('the GM can switch it off; peaceful people never start a fight; a deer runs', async () => {
    const { b, me, dir, add, enc } = await start('c0000000-0000-4000-8000-000000000332');
    await add('commoner', 6); const deer = await add('deer', 5), x0 = deer.x;
    expect((await b.move(me.x + dir * STEP, me.y)).status).toBe(200);
    expect(enc()!.status).toBe('ended');
    const ran = b.st().sceneEnemies![b.scene.id].find((e) => e.id === deer.id)!; expect(Math.abs(ran.x - me.x)).toBeGreaterThan(Math.abs(x0 - me.x));
    const wolf = await add('wolf', 8);
    expect((await b.turn({ action: 'alert', on: false })).status).toBe(403);
    expect((await b.turn({ action: 'alert', on: false }, 'gm')).status).toBe(200);
    expect((await b.move(me.x, me.y)).status).toBe(200); expect(enc()!.status).toBe('ended');
    await b.turn({ action: 'alert', on: true }, 'gm'); await b.turn({ action: 'alert', id: wolf.id, temper: 'peaceful' }, 'gm');
    expect((await b.move(me.x + dir * STEP, me.y)).status).toBe(200); expect(enc()!.status).toBe('ended');
    await b.turn({ action: 'alert', id: wolf.id, temper: null }, 'gm');
    expect((await b.move(me.x, me.y)).status).toBe(200); expect(enc()!.status).toBe('active');
    // the GM ends the fight: whoever lives keeps the peace until somebody strikes
    await b.turn({ action: 'endInitiative' }, 'gm');
    expect((await b.move(me.x + dir * STEP, me.y)).status).toBe(200); expect(enc()!.status).toBe('ended');
  });
  it('a strike out of hiding: initiative, the unaware are surprised and lose one turn, the strike was the action', async () => {
    const { b, me, add, enc } = await start('c0000000-0000-4000-8000-000000000333');
    const wolf = await add('wolf', 1); Object.assign(wolf, { hp: 90, maxHp: 90 });
    expect((await b.turn({ action: 'hide', actor: { kind: 'pc', tokenId: b.hero } })).status).toBe(200);
    const r = await b.turn({ action: 'strike', attacker: { kind: 'pc', tokenId: b.hero }, target: { kind: 'npc', id: wolf.id }, attackIndex: 0 });
    expect(r.status, JSON.stringify(r.body)).toBe(200); expect(JSON.stringify(r.body)).toContain('initiative');
    const e = enc()!, fx = () => (b.st().sceneEffects?.[b.scene.id]?.[`npc-${wolf.id}`] ?? []).some((x) => x.key === 'surprised');
    expect(e.status).toBe('active'); expect(e.opened).toBe(`pc-${b.hero}`); expect(fx()).toBe(true);
    b.heroTurn();
    expect((await b.turn({ action: 'strike', attacker: { kind: 'pc', tokenId: b.hero }, target: { kind: 'npc', id: wolf.id }, attackIndex: 0 })).status).toBe(409);
    enc()!.turnIndex = enc()!.participants.findIndex((p) => p.id === `npc-${wolf.id}`);
    expect((await b.turn({ action: 'npcMove', id: wolf.id, x: me.x, y: me.y }, 'gm')).status).not.toBe(200);
    expect((await b.turn({ action: 'next' }, 'gm')).status === 200 || (await b.turn({ action: 'endTurn', encounterId: e.id, turnSerial: enc()!.turnSerial, force: true }, 'gm')).status === 200).toBe(true);
    expect(fx()).toBe(false);
  });
  it('what characters hear shows only as a rim: no id, no name, no place; Search finds more', async () => {
    const { b, me, dir, add } = await start('c0000000-0000-4000-8000-000000000334');
    const st = b.st(); st.sceneClocks = { ...(st.sceneClocks ?? {}), [b.scene.id]: { day: 1, phase: 'night', lighting: 'dark', version: 1 } };
    const ogre = await add('ogre', 6); await b.turn({ action: 'alert', id: ogre.id, temper: 'peaceful' }, 'gm');
    expect((await b.move(me.x + dir * STEP, me.y)).status).toBe(200);
    const view = await b.view();
    expect(view.figures ?? []).toHaveLength(0);
    expect(view.heard?.length, JSON.stringify(b.st().sceneAlert)).toBe(1);
    const text = JSON.stringify(view.heard);
    expect(text).not.toContain(ogre.id); expect(text.toLowerCase()).not.toContain('ogre'); expect(view.heard![0].sound).toBe('heavy footsteps');
    const map = view.scene!.map; const spot = hexesInRange(ORIGIN, map.hex!.radius).find((h) => { const c = hexCentre(map as never, h); return Math.hypot(c.x - ogre.x, c.y - ogre.y) < 5; })!;
    expect(view.heard![0].rim).not.toContain(hexKey(spot));
    expect(JSON.stringify(view)).not.toContain('sceneAlert'); expect(view.alert).toBeUndefined();
    const found = await b.turn({ action: 'standard', act: 'search', actor: { kind: 'pc', tokenId: b.hero } });
    expect((found.body as { message: string }).message).toMatch(/searches: Perception/);
    const gm = (await b.request('gm', 'scene-runtime', undefined, { focus: b.scene.id })).body as SceneSnapshot;
    expect(gm.alert?.temper[ogre.id]).toBe('peaceful'); expect(gm.alert?.off).toBe(false);
  });
});
