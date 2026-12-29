/** APEX 3.8 – enemies with a class: numbers, groups, spells, reactions, and an AI that knows when to wait. */
import { beforeEach, describe, expect, it } from 'vitest';
import { bestiary, BUILTIN_BESTIARY, statBlock } from '../src/game/bestiary';
import { classedId, concreteId, estimateCr, rankLevel } from '../src/game/npcClasses';
import { NPC_SPELLS } from '../src/game/npcSpells';
import { BUILTIN_GROUPS, groupSize, parseGroup } from '../src/game/groups';
import { planEncounter } from '../src/game/encounters';
import { planAiStep, type AiFigure, type AiSelf, type AiSpell } from '../src/game/enemyAi';
import { enemiesOf } from '../src/game/sceneCombat';
import { encodeTiles, hexCentre, hexSceneMap } from '../src/campaign/hexScene';
import { emptyMap, type SceneMap } from '../src/campaign/maps';
import { emptySheet } from '../src/game/sheet';
import { battleSetup, fighter, STEP, type Battle } from './battleSetup';

const map: SceneMap = hexSceneMap(emptyMap('battle'), encodeTiles(12, 'battle', () => 'grass'));
const at = (q: number, r: number) => hexCentre(map, { q, r });
const foe = (id: string, q: number, r: number, o: Partial<AiFigure> = {}): AiFigure => ({ id, name: id, side: 'party', ...at(q, r), alt: 0, hp: 1, ...o });
const ball: AiSpell = { id: 'fireball', name: 'Fireball', level: 3, slot: 3, kind: 'area', cost: 'action', rangeFt: 150, dmg: 28, shots: 1, shape: 'sphere', sizeFt: 20 };
const bolt: AiSpell = { id: 'fire-bolt', name: 'Fire Bolt', level: 0, slot: 0, kind: 'bolt', cost: 'action', rangeFt: 120, dmg: 11, shots: 1 };
const mage = (o: Partial<AiSelf> = {}): AiSelf => ({ ...foe('npc-m', 0, 0), side: 'enemy', profile: { tactic: 'caster', mood: 'cautious' }, attacks: [{ name: 'Staff', kind: 'melee', bonus: 2, damage: '1d6', damageType: 'bludgeoning', reachFt: 5 }], attacksLeft: 1, actionFree: true, bonusFree: true, dashed: false, moveLeft: 30, areas: [], buffs: [], spells: [ball, bolt], dc: 15, toHit: 7, round: 1, can: {}, ...o });

describe('classes and levels', () => {
  it('a class adds to the creature, its id says everything, bosses are a little above the party', () => {
    const g = statBlock({}, 'goblin--ranger-5')!, plain = statBlock({}, 'goblin')!;
    expect(g.name).toBe('Goblin ranger'); expect(g.hp).toBeGreaterThan(plain.hp * 3); expect(g.multiattack).toBe(2); expect(g.attacks[0].name).toBe('Longbow'); expect(g.talent!.nimble).toBe(true); expect(plain.talent).toBeUndefined();
    expect(statBlock({}, 'orc--wizard-9')!.talent!.spells).toEqual(expect.arrayContaining(['fireball', 'counterspell', 'shield']));
    expect(rankLevel('p', 8)).toBeLessThan(rankLevel('l', 8)); expect(rankLevel('b', 8)).toBeGreaterThan(8);
    expect(classedId(concreteId('goblin--druid-b', 5))).toMatchObject({ base: 'goblin', cls: 'druid', level: 7, boss: true });
    expect(statBlock({ party: { level: 9 } }, 'goblin--fighter-l')!.talent!.level).toBe(9);
    expect(Number(estimateCr(100, 15, 45, 7))).toBeGreaterThan(Number(estimateCr(40, 14, 14, 5)));
    expect(BUILTIN_BESTIARY.find((b) => b.id === 'mage')!.talent!.level).toBe(9);
    expect(new Set(NPC_SPELLS.map((s) => s.id)).size).toBe(NPC_SPELLS.length);
  });
  it('groups: every member exists, few have a class, the rest are foot soldiers; own groups may name a level', () => {
    const all = bestiary({ party: { level: 5 } });
    for (const g of BUILTIN_GROUPS) { for (const m of g.members) expect(all.some((b) => b.id === m.templateId), `${g.id}: ${m.templateId}`).toBe(true); const n = g.members.filter((m) => m.templateId.includes('--')).reduce((x, m) => x + m.count, 0); expect(n, g.id).toBeLessThanOrEqual(Math.max(1, groupSize(g) / 2)); expect(groupSize(g)).toBeLessThanOrEqual(12); }
    expect(parseGroup({ id: 'own-x', name: 'X', members: [{ templateId: 'goblin--rogue-6', count: 2 }] }, all)).toBeTruthy();
    for (let seed = 1; seed < 9; seed++) { const p = planEncounter({ theme: 'goblins', situation: 'camp', difficulty: 'hard', partySize: 4, partyLevel: 5, seed, blocks: all }), c = p.entries.filter((e) => e.templateId.includes('--')).length; expect(p.rating.adjusted).toBeLessThanOrEqual(p.budget * 1.1); expect(c).toBeLessThanOrEqual(2 + Math.ceil(p.entries.length / 3)); }
  });
});

describe('an AI that thinks', () => {
  it('keeps the Fireball for a crowd: a lone hero gets a Fire Bolt, a huddle gets the ball', () => {
    const lone = planAiStep(map, mage(), [foe('pc-a', 8, 0), foe('pc-b', -8, 0)]); expect(lone).toMatchObject({ kind: 'cast', spell: 'fire-bolt' });
    const crowd = planAiStep(map, mage(), [foe('pc-a', 8, 0), foe('pc-b', 8, 1), foe('pc-c', 7, 1)]); expect(crowd).toMatchObject({ kind: 'cast', spell: 'fireball' });
  });
  it('does not burn its friends: the ball lands beside them or not at all', () => {
    const s = planAiStep(map, mage(), [foe('pc-a', 8, 0), foe('npc-1', 8, 1, { side: 'enemy' }), foe('npc-2', 7, 0, { side: 'enemy' }), foe('npc-3', 9, 0, { side: 'enemy' })]);
    if (s.kind === 'cast' && s.spell === 'fireball') { const h = { x: s.x!, y: s.y! }; expect(Math.hypot(h.x - at(8, 1).x, h.y - at(8, 1).y)).toBeGreaterThan(STEP * 4); } else expect(s).toMatchObject({ spell: 'fire-bolt' });
  });
  it('heals who is badly hurt, steps out of a melee, readies when nobody is in reach', () => {
    const word: AiSpell = { id: 'healing-word', name: 'Healing Word', level: 1, slot: 1, kind: 'heal', cost: 'bonus', rangeFt: 60, dmg: 6, shots: 1 }, mist: AiSpell = { id: 'misty-step', name: 'Misty Step', level: 2, slot: 2, kind: 'step', cost: 'bonus', rangeFt: 30, dmg: 0, shots: 1 };
    expect(planAiStep(map, mage({ spells: [word, bolt] }), [foe('pc-a', 8, 0), foe('npc-1', 2, 0, { side: 'enemy', hp: 0.2 })])).toMatchObject({ kind: 'cast', spell: 'healing-word', targets: ['npc-1'] });
    expect(planAiStep(map, mage({ spells: [mist, bolt] }), [foe('pc-a', 1, 0)])).toMatchObject({ kind: 'cast', spell: 'misty-step' });
    expect(planAiStep(map, mage({ spells: [], moveLeft: 0, profile: { tactic: 'soldier', mood: 'aggressive' } }), [foe('pc-a', 6, 0)])).toMatchObject({ kind: 'ready' });
    expect(planAiStep(map, mage({ spells: [], can: { rage: true }, profile: { tactic: 'brute', mood: 'aggressive' } }), [foe('pc-a', 1, 0)])).toMatchObject({ kind: 'feature', feature: 'rage' });
  });
});

describe('on the server', () => {
  let b: Battle; let n = 0;
  beforeEach(async () => { b = await battleSetup(`38380000-0000-4000-8000-${String(++n).padStart(12, '0')}`); await b.saveSheet({ ...fighter(), hitPoints: { current: 200, max: 200, temp: 0 } }); });
  const add = async (templateId: string, dx: number) => { const p = await b.place(); const r = await b.turn({ action: 'enemyAdd', templateId, x: p.x + dx * STEP, y: p.y }, 'gm'); expect(r.status, JSON.stringify(r.body)).toBe(200); return enemiesOf(b.st(), b.scene.id).at(-1)!; };
  const npcTurn = (id: string) => { const e = b.st().sceneEncounters![b.scene.id]; e.turnIndex = e.participants.findIndex((p) => p.id === `npc-${id}`); e.turnSerial = (e.turnSerial ?? 0) + 1; e.economy = {}; e.blockDone = []; };
  const run = async (max = 24) => { const kinds: string[] = [], e = () => b.st().sceneEncounters![b.scene.id], serial = e().turnSerial; for (let i = 0; i < max && e().turnSerial === serial; i++) { const r = await b.turn({ action: 'aiStep' }, 'gm'); expect(r.status, JSON.stringify(r.body)).toBe(200); const a = (r.body as { ai: { step?: string; wait?: boolean; why?: string }; message?: string }).ai; kinds.push(a.step ?? (a.wait ? 'wait' : 'idle')); if (a.wait || !a.step) break; } return kinds; };

  it('a wizard casts, spends its slots and shows what it does; players never see its book', async () => {
    const w = await add('hobgoblin--wizard-5', 5); expect(w.talent!.level).toBe(5); expect(w.templateId).toBe('hobgoblin--wizard-5');
    npcTurn(w.id); const hero = { kind: 'pc', tokenId: b.hero };
    const r = await b.turn({ action: 'npcCast', id: w.id, spell: 'magic-missile', targets: [hero] }, 'gm'); expect(r.status, JSON.stringify(r.body)).toBe(200);
    const now = enemiesOf(b.st(), b.scene.id).find((e) => e.id === w.id)!; expect(now.spent!.slot1).toBe(1);
    expect((await b.repo.loadSheet(b.cid, b.hero))!.data).toMatchObject({ hitPoints: { max: 200 } }); expect(JSON.stringify((await b.repo.loadSheet(b.cid, b.hero))!.data)).not.toContain('"current":200');
    expect(b.st().sceneFx![b.scene.id].some((f) => /Magic Missile/.test(f.label ?? ''))).toBe(true);
    expect((await b.turn({ action: 'npcCast', id: w.id, spell: 'fire-bolt', targets: [hero] }, 'gm')).status).toBe(409);
    expect((await b.turn({ action: 'npcCast', id: w.id, spell: 'fire-bolt', targets: [hero] })).status).toBe(403);
    const seen = JSON.stringify((await b.request('hannah', 'state')).body); expect(seen).not.toContain('counterspell'); expect(seen).not.toContain('"talent"');
  });
  it('every class plays whole turns by itself without a refused step', async () => {
    await b.turn({ action: 'ai', on: true }, 'gm');
    for (const [i, id] of ['goblin--rogue-5', 'orc--barbarian-5', 'orc--fighter-6', 'hobgoblin--wizard-7', 'orc--cleric-5', 'goblin--druid-5', 'thug--monk-5', 'guard--paladin-5', 'goblin--ranger-5', 'cultist--warlock-5', 'bandit--bard-5', 'kobold--sorcerer-6'].entries()) {
      const e = await add(id, i % 2 ? 2 : 4); if (!b.st().sceneEncounters?.[b.scene.id]?.participants.some((p) => p.id === `npc-${e.id}`)) await b.turn({ action: 'startInitiative' }, 'gm');
      for (let round = 0; round < 3; round++) { enemiesOf(b.st(), b.scene.id).find((x) => x.id === e.id)!.fearless = true; await b.saveSheet({ ...fighter(), hitPoints: { current: 200, max: 200, temp: 0 } }); npcTurn(e.id); const k = await run(); expect(k.length, `${id}: ${k}`).toBeGreaterThan(1); expect(k.at(-1), `${id}: ${k}`).toBe('end'); }
      const log = (b.st().sceneCombatLog?.[b.scene.id] ?? []).map((l) => l.text); expect(log.some((l) => l.startsWith(e.name)), id).toBe(true);
      await b.turn({ action: 'enemyRemove', id: e.id }, 'gm');
    }
  });
  it('Counterspell both ways', async () => {
    const spells = [{ id: 'cs', name: 'Counterspell', level: 3, prepared: true, source: 'Wizard', notes: '', school: '', castingTime: '1 reaction', range: '60 feet', components: '', duration: 'Instantaneous', concentration: false, ritual: false, description: '' }, { id: 'mm', name: 'Magic Missile', level: 1, prepared: true, source: 'Wizard', notes: '', school: '', castingTime: '1 action', range: '120 feet', components: '', duration: 'Instantaneous', concentration: false, ritual: false, description: 'three darts 1d4+1 force damage' }];
    await b.saveSheet({ ...emptySheet(), ...fighter(), details: [{ id: 'c', label: 'Race, class & level', value: 'Wizard 9' }], attributes: [{ id: 'i', name: 'Intelligence', value: '18', modifier: '+4' }], resources: [{ id: 'r1', name: 'Spell slots (level 1)', current: 4, max: 4 }, { id: 'r3', name: 'Spell slots (level 3)', current: 3, max: 3 }, { id: 'r5', name: 'Spell slots (level 5)', current: 1, max: 1 }] as never, spells: spells as never });
    const w = await add('hobgoblin--wizard-7', 5); npcTurn(w.id); const hero = { kind: 'pc', tokenId: b.hero };
    const r = await b.turn({ action: 'npcCast', id: w.id, spell: 'magic-missile', slot: 2, targets: [hero] }, 'gm'); expect((r.body as { message: string }).message).toMatch(/can still be countered/);
    const offer = (await b.view()).reactions!.find((o) => o.kind === 'counter')!; expect(offer.what).toMatch(/Magic Missile/);
    const c = await b.turn({ action: 'reaction', offerId: offer.id, accept: true }); expect((c.body as { message: string }).message).toMatch(/fizzles out/); expect(enemiesOf(b.st(), b.scene.id).find((e) => e.id === w.id)!.spent!.slot2).toBe(1);
    // refused: the spell goes on
    npcTurn(w.id); const e = b.st().sceneEncounters![b.scene.id]; e.reactions = {}; await b.turn({ action: 'npcCast', id: w.id, spell: 'magic-missile', targets: [hero] }, 'gm'); const o2 = (await b.view()).reactions!.find((o) => o.kind === 'counter')!; const d = await b.turn({ action: 'reaction', offerId: o2.id, accept: false }); expect((d.body as { message: string }).message).toMatch(/struck without fail/);
    // and the enemy's own: with the AI on it breaks a spell worth it
    await b.turn({ action: 'ai', on: true }, 'gm'); b.heroTurn(); b.st().sceneEncounters![b.scene.id].reactions = {};
    const mine = await b.turn({ action: 'cast', tokenId: b.hero, spellId: 'mm', slotLevel: 3, targets: [{ kind: 'npc', id: w.id }] }); expect(mine.status, JSON.stringify(mine.body)).toBe(200); expect((mine.body as { message: string }).message).toMatch(/Counterspell.*fizzles out/);
  });
});
