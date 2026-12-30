/** APEX 3.4 – defences from every piece, feats, uniques, spells that do what they say, potions, jumps, guardians, journal. */
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyMap, type SceneMap } from '../src/campaign/maps';
import { encodeTiles, hexCentre, hexSceneMap } from '../src/campaign/hexScene';
import { jumpPlan } from '../src/campaign/jumping';
import { createDemoState } from '../src/data/demo';
import { bestSlot, heightOf, packBag } from '../src/game/bag';
import { crowd, remember, sentence, tellStory, witness, type Fact } from '../src/game/chronicle';
import { effectsOf } from '../src/game/combatEffects';
import { recapOf } from '../src/game/deathRecap';
import { featsOf, trainedWeapon } from '../src/game/feats';
import { hurtShield, shieldOf } from '../src/game/gearSheet';
import { UNIQUES, UNIQUE_CHANCE } from '../src/game/items/uniques';
import { GUARDIANS, dueTricks, guardianNumbers, guardianOf } from '../src/game/obeliskBosses';
import { statBlock } from '../src/game/bestiary';
import { damageRange, useOf } from '../src/game/potions';
import { enemiesOf } from '../src/game/sceneCombat';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import type { GameState, Item, Token } from '../src/game/types';
import { handleApi, resetSchemaCache } from '../src/server/api';
import type { SceneDefinition } from '../src/server/scenes';
import type { PlayerPayload, SheetPayload } from '../src/server/protocol';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

const thing = (id: string, extra: Partial<Item> = {}): Item => ({ id, name: id, kind: 'misc', description: '', quantity: 1, rev: 0, ...extra });
const spell = (name: string, level = 0) => ({ id: name.toLowerCase().replace(/ /g, '-'), name, level, prepared: true, source: '', notes: '', school: '', castingTime: '', range: '', components: '', duration: '', description: '', concentration: false, ritual: false });
const wizard = (): CharacterSheet => ({
  ...emptySheet(), details: [{ id: 'c', label: 'Race, class & level', value: 'Wizard 5' }],
  attributes: [{ id: 'i', name: 'Intelligence', value: '18', modifier: '+4' }, { id: 'd', name: 'Dexterity', value: '14', modifier: '+2' }, { id: 's', name: 'Strength', value: '15', modifier: '+2' }],
  combat: [{ id: 'p', label: 'Proficiency bonus', value: '+3' }, { id: 's', label: 'Speed (walking)', value: '30ft.' }], hitPoints: { current: 20, max: 40, temp: 0 },
  spellcasting: [{ id: 'a', label: 'Spell attack bonus', value: '+7' }, { id: 'd', label: 'Spell save DC', value: '30', fixed: true }],
  resources: [{ id: 'r1', name: 'Spell slots (level 1)', current: 4, max: 4 }, { id: 'r2', name: 'Spell slots (level 2)', current: 3, max: 3 }],
  spells: [spell('Mind Sliver'), spell('Misty Step', 2)],
});

/** APEX 4.0 – “I am ready”, the count of three, in. */
const begin = async (ob: (b: Record<string, unknown>) => Promise<unknown>, st: () => import('../src/game/types').GameState) => { await ob({ action: 'ready' }); for (const r of Object.values(st().obelisk!.runs!)) r.goAt = 0; await ob({ action: 'tick' }); };

describe('rules of 3.4', () => {
  it('Spear Mastery: +1 to hit and d8, in two hands d10', () => {
    const f = featsOf({ abilities: [{ id: 'a', name: 'Spear Mastery', description: '' }], details: [] } as never), e = { kind: 'weapon' as const, damage: '1d6', damageType: 'piercing', properties: ['versatile' as const], versatileDamage: '1d8' };
    expect(f.spear).toBe(true); const t = trainedWeapon(e, 'Spear', 'srd-spear', f); expect(t.toHit).toBe(1); expect(t.equip.damage).toBe('1d8'); expect(t.equip.versatileDamage).toBe('1d10');
    expect(trainedWeapon(e, 'Longsword', 'srd-longsword', f).equip.damage).toBe('1d6');
  });
  it('Energy Shield: takes the blow, is full again in the next fight', () => {
    const s = { sceneEncounters: { a: { id: 'f1', status: 'active' } } } as unknown as GameState;
    expect(shieldOf(s, 'a', 't', 12)).toEqual({ value: 12, max: 12 }); hurtShield(s, 'a', 't', 9, 12); expect(shieldOf(s, 'a', 't', 12).value).toBe(3);
    s.sceneEncounters!.a!.id = 'f2'; expect(shieldOf(s, 'a', 't', 12).value).toBe(12);
  });
  it('uniques: at least 24, each with an effect, and truly rare', () => {
    expect(UNIQUES.length).toBeGreaterThanOrEqual(24); expect(new Set(UNIQUES.map((u) => u.id)).size).toBe(UNIQUES.length);
    for (const u of UNIQUES) { expect(!!(u.lines?.length || u.ability), u.id).toBe(true); if (!u.ability) expect(u.price?.length, `${u.id} has a price`).toBeGreaterThan(0); }
    expect(UNIQUE_CHANCE.standard).toBeLessThan(0.002); expect(UNIQUE_CHANCE.boss).toBeLessThanOrEqual(0.02);
  });
  it('the bag: armour takes two fields, a ring one; nothing overlaps and nothing gets lost', () => {
    const items = [...Array.from({ length: 40 }, (_, i) => thing(`a${i}`, { equip: { kind: 'armor' } })), ...Array.from({ length: 9 }, (_, i) => thing(`r${i}`, { equip: { kind: 'ring' } }))];
    expect(heightOf(items[0])).toBe(2); expect(heightOf(items.at(-1)!)).toBe(1);
    const b = packBag(items, { r3: { x: 9, y: 5 }, a2: { x: 0, y: 0 } }); expect(b.placed).toHaveLength(49); expect(b.rows).toBeGreaterThan(6);
    const cells = b.placed.flatMap((p) => Array.from({ length: p.h }, (_, i) => `${p.x},${p.y + i}`)); expect(new Set(cells).size).toBe(cells.length); expect(b.placed.find((p) => p.item.id === 'r3')).toMatchObject({ x: 9, y: 5 });
    const eq = { slots: { ring1: 'r0' }, activeSet: 2 as const, resting: false, restingKeep: [] }; expect(bestSlot({ equipment: eq }, items[41])).toBe('ring2'); expect(bestSlot({ equipment: eq }, thing('w', { equip: { kind: 'weapon' } }))).toBe('main2'); expect(bestSlot({}, thing('rock'))).toBeNull();
  });
  it('potions and damage ranges', () => {
    expect(useOf(thing('p', { name: 'Potion of Healing' }))).toMatchObject({ kind: 'heal', dice: '2d4+2' }); expect(useOf(thing('p', { name: 'Potion of Superior Healing' }))!.dice).toBe('8d4+8'); expect(useOf(thing('rope', { name: 'Rope' }))).toBeNull();
    expect(damageRange('1d8+3 slashing')).toBe('4–11 damage (avg 7.5)');
  });
  it('jumping: Strength feet, a wall stops it, water needs a check', () => {
    const map = (id: (q: number) => string) => hexSceneMap(emptyMap('battle'), encodeTiles(5, 'battle', (h) => id(h.q) as never)), at = (m: SceneMap, q: number) => hexCentre(m, { q, r: 0 }), open = map(() => 'grass');
    expect(jumpPlan(open, at(open, 0), at(open, 1), wizard(), false)).toMatchObject({ ft: 5, dc: 0 }); expect(jumpPlan(open, at(open, 0), at(open, 4), wizard(), false)).toMatch(/can jump 15 ft/); expect(jumpPlan(open, at(open, 0), at(open, 4), wizard(), true)).toMatchObject({ ft: 20 });
  });
  it('guardians: bodies from the bestiary, tricks in order, harder every gate', () => {
    for (const g of GUARDIANS) { expect(statBlock({} as GameState, g.template), g.template).toBeTruthy(); for (const t of g.tricks) if ('templates' in t) for (const id of t.templates) expect(statBlock({} as GameState, id), id).toBeTruthy(); expect(g.tricks.map((t) => t.at)).toEqual([...g.tricks.map((t) => t.at)].sort((a, b) => b - a)); }
    expect(guardianOf(4)).toBe(GUARDIANS[0]); expect(guardianOf(8)).toBe(GUARDIANS[1]); expect(guardianOf(36)).toBe(GUARDIANS[0]);
    expect(dueTricks(GUARDIANS[0], 0.5, []).map((t) => t.id)).toEqual(['pack']); expect(dueTricks(GUARDIANS[0], 0.1, ['pack']).map((t) => t.id)).toEqual(['rage']);
    expect(guardianNumbers(10).hp).toBeGreaterThan(guardianNumbers(3).hp);
  });
  it('death recap: the last blow and where the damage came from', () => {
    const s = { tokens: { t: { name: 'Sinna' } }, sceneCombatLog: { a: ['Orc attacks Sinna with Greataxe: d20 15 + 5 = 20 vs AC 14 – hit! 9 slashing damage (9).', 'Sinna attacks Orc with Staff: d20 3 – miss.', 'Goblin attacks Sinna with Scimitar: d20 18 + 4 = 22 – hit! 5 slashing damage.'].map((text, i) => ({ id: `${i}`, at: '', text })) } } as unknown as GameState;
    expect(recapOf(s, 'a', 't')).toMatchObject({ killer: 'Goblin', blow: 'Scimitar', amount: 5, taken: 14, sources: [{ name: 'Orc', total: 9 }, { name: 'Goblin', total: 5 }] });
  });
  it('the journal notes finds, tells them the same way every time and weaves in own words', () => {
    const a = createDemoState({ radius: 6, seed: 3 }), b = structuredClone(a); b.tokens.sinna.inventory.push(thing('soj', { name: 'Stone of Jordan', rarity: 'unique' }), thing('junk', { rarity: 'normal' }));
    witness(a, b); const facts = b.tokens.sinna.chronicle!; expect(facts).toHaveLength(1); expect(sentence(facts[0], 'wry')).toContain('Stone of Jordan'); expect(sentence(facts[0], 'wry')).toBe(sentence(facts[0], 'wry')); expect(a.tokens.sinna.chronicle).toBeUndefined();
    const t = b.tokens.sinna as Token; remember(t, { id: 'n', day: 1, kind: 'note', text: 'Bram owes me a drink.' }); const [ch] = tellStory(t.chronicle!, 'heroic'); expect(ch.paragraphs.at(-1)).toMatchObject({ text: 'Bram owes me a drink.', own: true });
    expect(crowd(['Goblin 1', 'Goblin 2', 'Wolf'])).toBe('2 × Goblin and Wolf');
    for (const voice of ['heroic', 'wry', 'grim'] as const) for (const kind of ['fight', 'trial', 'find', 'camp', 'home', 'leave', 'place'] as const) for (const how of ['won', 'victory', 'defeat', 'withdrawn', 'final']) expect(sentence({ id: 'x', day: 1, kind, what: ['Orc'], with: ['Bram'], n: 7, how } as Fact, voice)).not.toMatch(/undefined|\{|\}/);
    for (let i = 0; i < 200; i++) remember(t, { id: `f${i}`, day: 1, kind: 'camp' }); expect(t.chronicle!.length).toBe(120); expect(t.chronicle!.some((f) => f.id === 'n')).toBe(true);
  });
});

describe('API: spells, potions, shoves, jumps, guardians', () => {
  const cid = 'campaign-apex34';
  let repo: MemoryRepo;
  let cookies: Record<string, string>;
  const request = async (profile: string, op: string, body?: unknown, query: Record<string, string> = {}) =>
    handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.34', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[profile] } }, repo);
  const user = (key: string) => repo.profileList.find((p) => p.key === key)!;
  const turn = (sceneId: string, body: Record<string, unknown>, who = 'gm') => request(who, 'scene-turn', { sceneId, ...body });
  const st = () => repo.states.get(cid)!.state;
  let scene: SceneDefinition;
  let sinna: string;
  let me: { x: number; y: number };
  const step = Math.sqrt(3) * 30;
  const sheetOf = async () => ((await request('hannah', 'sheet', undefined, { token: sinna })).body as SheetPayload);
  const saveSheet = async (sheet: CharacterSheet) => {
    const cur = await sheetOf();
    expect((await request('hannah', 'sheet', { action: 'save', tokenId: sinna, sheet, expectedVersion: cur.version ?? 0 })).status).toBe(200);
  };
  /** A fresh turn for Sinna (the encounter economy forgets what she used). */
  const fresh = () => { const enc = st().sceneEncounters?.[scene.id]; if (enc?.economy) delete enc.economy[`pc-${sinna}`]; };
  const cast = (spellId: string, slotLevel: number, targets?: unknown[]) => (fresh(), turn(scene.id, { action: 'cast', tokenId: sinna, spellId, slotLevel, ...(targets ? { targets } : {}) }, 'hannah'));
  const self = { kind: 'pc', tokenId: '' };
  beforeEach(async () => {
    resetSchemaCache(); repo = new MemoryRepo(); cookies = {};
    repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid);
    repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 });
    for (const key of ['gm', 'hannah']) {
      await activate(repo, cid, key, `${key}-test-password`);
      cookies[key] = (await request(key, 'login', { profile: key, password: `${key}-test-password` })).cookies![0].split(';')[0];
    }
    const created = (await request('gm', 'scenes', { name: 'Fight', category: 'battle', template: 'hex-battle' })).body as { scene: SceneDefinition };
    const meta = created.scene.metadata as unknown as SceneMap;
    const m: SceneMap = { ...meta, hex: { ...meta.hex!, terrain: 'S'.repeat(meta.hex!.terrain.length) } };
    scene = ((await request('gm', 'scenes', { action: 'publish', id: created.scene.id, revision: created.scene.revision, map: m })).body as { scene: SceneDefinition }).scene;
    const ps = ((await request('gm', 'scene-runtime')).body as { players: Array<{ userId: string; revision: number }> }).players;
    await request('gm', 'scene-runtime', { sceneId: scene.id, targets: [ps.find((p) => p.userId === user('hannah').userId)!], requestId: crypto.randomUUID() });
    sinna = user('hannah').tokenIds[0];
    self.tokenId = sinna;
    me = ((await request('hannah', 'state')).body as PlayerPayload).scene!.motion!.tokens.find((t) => t.tokenId === sinna)!;
  });


  it('Mind Sliver: damage on a failed save and −1d4 on the next saving throw', async () => {
    await saveSheet(wizard()); await turn(scene.id, { action: 'enemyAdd', templateId: 'orc', x: me.x + 2 * step, y: me.y });
    const orc = enemiesOf(st(), scene.id)[0]; Object.assign(orc, { hp: 100, maxHp: 100 });
    const r = await cast('mind-sliver', 0, [{ kind: 'npc', id: orc.id }]); expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(enemiesOf(st(), scene.id)[0].hp).toBeLessThan(100); expect(effectsOf(st(), scene.id, `npc-${orc.id}`).some((e) => /4/.test(String(e.mods.saveDie ?? '')))).toBe(true);
  });
  it('Misty Step teleports to the chosen spot, not beyond 30 ft', async () => {
    await saveSheet(wizard()); fresh();
    expect((await turn(scene.id, { action: 'cast', tokenId: sinna, spellId: 'misty-step', slotLevel: 2, point: { x: me.x + 9 * step, y: me.y } }, 'hannah')).status).toBe(422);
    const r = await turn(scene.id, { action: 'cast', tokenId: sinna, spellId: 'misty-step', slotLevel: 2, point: { x: me.x + 3 * step, y: me.y } }, 'hannah'); expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(repo.sceneTokenRows.get(`${cid}:${scene.id}:${sinna}`)!.x).toBeCloseTo(me.x + 3 * step, 0);
  });
  it('a healing potion heals and is gone; a jump moves; the last enemy down ends initiative and is remembered', async () => {
    await saveSheet(wizard()); st().tokens[sinna].inventory = [thing('pot', { name: 'Potion of Healing', kind: 'consumable' })];
    const r = await turn(scene.id, { action: 'useItem', tokenId: sinna, itemId: 'pot' }, 'hannah'); expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await sheetOf()).sheet.hitPoints!.current).toBeGreaterThan(20); expect(st().tokens[sinna].inventory).toHaveLength(0);
    const j = await turn(scene.id, { action: 'jump', tokenId: sinna, point: { x: me.x + step, y: me.y } }, 'hannah'); expect(j.status, JSON.stringify(j.body)).toBe(200);
    await turn(scene.id, { action: 'enemyAdd', templateId: 'goblin', x: me.x + 4 * step, y: me.y }); await turn(scene.id, { action: 'startInitiative' });
    const g = enemiesOf(st(), scene.id)[0]; expect(st().sceneEncounters![scene.id]!.status).toBe('active');
    const hit = await turn(scene.id, { action: 'enemyHp', id: g.id, delta: -99 }); expect(hit.status, JSON.stringify(hit.body)).toBe(200);
    expect(st().sceneEncounters![scene.id]?.status ?? 'ended').not.toBe('active'); expect(st().tokens[sinna].chronicle?.some((f) => f.kind === 'fight')).toBe(true);
  });
  it('a guardian: needs a key, plays his trick, falls – and the safe point holds', async () => {
    await saveSheet(wizard()); const ob = (body: Record<string, unknown>, who = 'hannah') => request(who, 'obelisk', body);
    await ob({ action: 'anytime', on: true }, 'gm'); st().obelisk!.records[sinna] = { unlocked: 4, best: 4, keystones: 0, clears: 4, deaths: 0, floor: 1, gate: 4 } as never;
    expect((await ob({ action: 'start', tokenId: sinna, tier: 4, boss: true })).status).toBe(409); st().obelisk!.records[sinna].keystones = 1;
    const go = await ob({ action: 'start', tokenId: sinna, tier: 4, boss: true }); expect(go.status, JSON.stringify(go.body)).toBe(200);
    await begin(ob, st); const id = (go.body as { run: { sceneId: string } }).run.sceneId, boss = () => enemiesOf(st(), id).find((e) => e.name === 'Skarn')!; expect(boss()).toMatchObject({ elite: true }); expect(st().obelisk!.records[sinna].keystones).toBe(0);
    boss().hp = Math.floor(boss().maxHp * 0.5); await ob({ action: 'tick' }); expect(enemiesOf(st(), id).length).toBe(2); await ob({ action: 'tick' }); expect(enemiesOf(st(), id).length).toBe(2); // APEX 4.7: one helper per hero at the first two guardians
    for (const e of enemiesOf(st(), id)) { e.hp = 0; e.defeated = true; }
    expect((await ob({ action: 'tick' })).body).toMatchObject({ outcome: 'victory', boss: 'Skarn', floor: 5, unlocked: 5 });
  });
  it('alone in the Obelisk an action is taken back at once, without a GM', async () => {
    await saveSheet(wizard()); const ob = (body: Record<string, unknown>, who = 'hannah') => request(who, 'obelisk', body);
    await ob({ action: 'anytime', on: true }, 'gm'); const go = await ob({ action: 'start', tokenId: sinna, tier: 1 }), id = (go.body as { run: { sceneId: string } }).run.sceneId;
    await begin(ob, st); if (!st().sceneEncounters?.[id]) await turn(id, { action: 'startInitiative' }); const e = st().sceneEncounters![id]!; e.turnIndex = e.participants.findIndex((p) => p.id === `pc-${sinna}`); e.turnSerial = (e.turnSerial ?? 0) + 1; e.blockDone = [];
    const d = await turn(id, { action: 'standard', actor: { kind: 'pc', tokenId: sinna }, act: 'dodge' }, 'hannah'); expect(d.status, JSON.stringify(d.body)).toBe(200);
    const undo = ((await request('hannah', 'state')).body as PlayerPayload).scene!.undo![0]; expect(undo).toBeTruthy();
    const back = await turn(id, { action: 'undo', id: undo.id }, 'hannah'); expect(back.status, JSON.stringify(back.body)).toBe(200); expect((back.body as { message: string }).message).toMatch(/Taken back/);
  });
});
