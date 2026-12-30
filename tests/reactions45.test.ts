/** APEX 4.5: a hit waits for Shield, Silvery Barbs and Uncanny Dodge; saves can be rolled again; rules with check marks. */
import { describe, expect, it } from 'vitest';
import type { SceneMap } from '../src/campaign/maps';
import { offerFor, parseReactionPref, ruleOf } from '../src/game/reactionPrefs';
import { effectsOf } from '../src/game/combatEffects';
import { enemiesOf } from '../src/game/sceneCombat';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import { createDemoState } from '../src/data/demo';
import { handleApi, resetSchemaCache } from '../src/server/api';
import type { SceneDefinition } from '../src/server/scenes';
import type { PlayerPayload } from '../src/server/protocol';
import type { SceneSnapshot } from '../src/server/sceneRuntime';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

const spell = (id: string, name: string, more: Record<string, unknown> = {}) => ({ id, name, level: 1, prepared: true, ritual: false, concentration: false, castingTime: '1 reaction', range: '60 feet', components: '', duration: 'Instantaneous', school: '', description: '', ...more }) as unknown as CharacterSheet['spells'][number];

async function fight(more: Partial<CharacterSheet>) {
  const cid = 'campaign-react45';
  resetSchemaCache(); const repo = new MemoryRepo(); const cookies: Record<string, string> = {};
  const request = async (profile: string, op: string, body?: unknown, query: Record<string, string> = {}) =>
    handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.25', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[profile] } }, repo);
  repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' }); seedProfiles(repo, cid);
  repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 });
  for (const key of ['gm', 'hannah']) { await activate(repo, cid, key, `${key}-test-password`); cookies[key] = (await request(key, 'login', { profile: key, password: `${key}-test-password` })).cookies![0].split(';')[0]; }
  const created = (await request('gm', 'scenes', { name: 'Fight', category: 'battle', template: 'hex-battle' })).body as { scene: SceneDefinition };
  const meta = created.scene.metadata as unknown as SceneMap;
  const m: SceneMap = { ...meta, hex: { ...meta.hex!, terrain: 'S'.repeat(meta.hex!.terrain.length) } };
  const scene = ((await request('gm', 'scenes', { action: 'publish', id: created.scene.id, revision: created.scene.revision, map: m })).body as { scene: SceneDefinition }).scene;
  const user = repo.profileList.find((p) => p.key === 'hannah')!;
  const ps = ((await request('gm', 'scene-runtime')).body as { players: Array<{ userId: string; revision: number }> }).players;
  await request('gm', 'scene-runtime', { sceneId: scene.id, targets: [ps.find((p) => p.userId === user.userId)!], requestId: crypto.randomUUID() });
  const sinna = user.tokenIds[0];
  const me = ((await request('hannah', 'state')).body as PlayerPayload).scene!.motion!.tokens.find((t) => t.tokenId === sinna)!;
  const step = Math.sqrt(3) * 30;
  const turn = (body: Record<string, unknown>, who = 'gm') => request(who, 'scene-turn', { sceneId: scene.id, ...body });
  expect((await turn({ action: 'enemyAdd', templateId: 'goblin', x: me.x + step, y: me.y })).status).toBe(200);
  expect((await turn({ action: 'startInitiative' })).status).toBe(200);
  const st = () => repo.states.get(cid)!.state;
  const goblin = enemiesOf(st(), scene.id)[0];
  const goblinsTurn = () => { const e = st().sceneEncounters![scene.id]; e.turnIndex = e.participants.findIndex((p) => p.id === `npc-${goblin.id}`); e.turnSerial = (e.turnSerial ?? 0) + 1; e.economy = {}; e.reactions = {}; };
  const offers = async () => ((await request('gm', 'scene-runtime', undefined, { focus: scene.id })).body as SceneSnapshot).reactions ?? [];

  const sheet = async () => (await repo.loadSheet(cid, sinna))!.data as CharacterSheet;
  await repo.saveSheet(cid, sinna, { ...emptySheet, hitPoints: { current: 400, max: 400, temp: 0 }, resources: [{ id: 'r1', name: 'Spell slots (level 1)', current: 4, max: 4 }], ...more } as CharacterSheet, (await repo.loadSheet(cid, sinna))?.version ?? 0, user.userId);
  // strikes until something waits for an answer
  const untilAsked = async () => { for (let i = 0; i < 80; i++) { goblinsTurn(); const r = await turn({ action: 'strike', attacker: { kind: 'npc', id: goblin.id }, target: { kind: 'pc', tokenId: sinna }, attackIndex: 0 }); expect(r.status, JSON.stringify(r.body)).toBe(200); const o = await offers(); if (o.length) return o; } throw new Error('never asked'); };
  return { st, scene, sinna, goblin, goblinsTurn, turn, request, cid, offers, untilAsked, sheet, me, step };
}

describe('rules with check marks', () => {
  it('older words and new rules', () => {
    expect(ruleOf({ shield: 'askIf2Slots' }, 'shield')).toEqual({ mode: 'ask', keep: true });
    expect(offerFor({ shield: { mode: 'ask', turns: true } }, 'shield', 2, false)).toBe('skip');
    expect(offerFor({ shield: { mode: 'auto', turns: true } }, 'shield', 2, true)).toBe('auto');
    expect(offerFor({ barbs: { mode: 'ask', keep: true } }, 'barbs', 1)).toBe('skip');
    expect(parseReactionPref('barbs', { mode: 'auto', turns: true, keep: true, other: 1 })).toEqual({ kind: 'barbs', mode: { mode: 'auto', turns: true, keep: true } });
    expect(parseReactionPref('opportunity', { mode: 'ask', keep: true })).toEqual({ kind: 'opportunity', mode: { mode: 'ask' } });
    expect(parseReactionPref('ready', { mode: 'never' })).toBeNull();
  });
});

describe('a hit waits for the answers', () => {
  it('Shield and Silvery Barbs are offered; no to both: the damage falls once', async () => {
    const f = await fight({ spells: [spell('s', 'Shield'), spell('b', 'Silvery Barbs (Fey Touched)')] });
    let asked = await f.untilAsked();
    while (asked.length < 2) { for (const o of asked) await f.turn({ action: 'reaction', offerId: o.id, accept: false }, 'hannah'); asked = await f.untilAsked(); }
    expect(asked.map((o) => o.kind).sort()).toEqual(['barbs', 'shield']);
    expect(asked.find((o) => o.kind === 'barbs')!.chance).toBeGreaterThan(0);
    const before = (await f.sheet()).hitPoints!.current;
    await f.turn({ action: 'reaction', offerId: asked[0].id, accept: false }, 'hannah');
    expect((await f.sheet()).hitPoints!.current).toBe(before); // the other question is still open
    await f.turn({ action: 'reaction', offerId: asked[1].id, accept: false }, 'hannah');
    expect((await f.sheet()).hitPoints!.current).toBeLessThan(before);
    expect(f.st().scenePendingHits![f.scene.id]).toEqual([]);
  });
  it('Silvery Barbs: the lower roll counts, a slot and the reaction are gone, the hero has advantage', async () => {
    const f = await fight({ spells: [spell('b', 'Silvery Barbs')] }), [o] = await f.untilAsked();
    const before = (await f.sheet()).hitPoints!.current, r = await f.turn({ action: 'reaction', offerId: o.id, accept: true }, 'hannah'), text = (r.body as { message: string }).message;
    expect(r.status, text).toBe(200); expect(text).toMatch(/casts Silvery Barbs .*rolls again/);
    expect((await f.sheet()).resources[0].current).toBe(3);
    expect(effectsOf(f.st(), f.scene.id, `pc-${f.sinna}`).map((x) => x.key)).toContain('silvery-barbs');
    expect((await f.sheet()).hitPoints!.current < before).toBe(!/misses/.test(text));
    expect(await f.offers()).toEqual([]);
    // the reaction is used: the next hit asks nobody
    for (let i = 0; i < 12; i++) { const e = f.st().sceneEncounters![f.scene.id]; e.economy = {}; await f.turn({ action: 'strike', attacker: { kind: 'npc', id: f.goblin.id }, target: { kind: 'pc', tokenId: f.sinna }, attackIndex: 0 }); expect(await f.offers()).toEqual([]); }
  });
  it('unchecked: nobody asks; an open question at the end of the turn: the hit lands', async () => {
    const f = await fight({ spells: [spell('b', 'Silvery Barbs')] });
    await f.untilAsked(); const before = (await f.sheet()).hitPoints!.current, e = f.st().sceneEncounters![f.scene.id];
    expect((await f.turn({ action: 'endTurn', encounterId: e.id, turnSerial: e.turnSerial })).status).toBe(200);
    expect((await f.sheet()).hitPoints!.current).toBeLessThan(before);
    expect((await f.request('hannah', 'command', { campaignId: f.cid, requestId: crypto.randomUUID(), command: { type: 'setReactionPref', tokenId: f.sinna, kind: 'barbs', mode: { mode: 'never' } } })).status).toBe(200);
    for (let i = 0; i < 12; i++) { f.goblinsTurn(); await f.turn({ action: 'strike', attacker: { kind: 'npc', id: f.goblin.id }, target: { kind: 'pc', tokenId: f.sinna }, attackIndex: 0 }); expect(await f.offers()).toEqual([]); }
  });
  it('Uncanny Dodge halves; an enemy that made its save rolls again', async () => {
    const f = await fight({ abilities: [{ id: 'u', name: 'Uncanny Dodge', text: '' }] as unknown as CharacterSheet['abilities'], spellcasting: [{ id: 'd', label: 'Spell save DC', value: '14' }] as CharacterSheet['spellcasting'], spells: [spell('b', 'Silvery Barbs'), spell('h', 'Hold Person', { level: 1, castingTime: '1 action', concentration: true, duration: '1 minute' })], resources: [{ id: 'r1', name: 'Spell slots (level 1)', current: 60, max: 60 }] as CharacterSheet['resources'] });
    let o = (await f.untilAsked()).find((x) => x.kind === 'uncanny');
    while (!o) o = (await f.untilAsked()).find((x) => x.kind === 'uncanny');
    const r = await f.turn({ action: 'reaction', offerId: o.id, accept: true }, 'hannah');
    expect((r.body as { message: string }).message).toMatch(/Uncanny Dodge/);
    let save;
    for (let i = 0; i < 60 && !save; i++) {
      const e = f.st().sceneEncounters![f.scene.id]; e.turnIndex = e.participants.findIndex((p) => p.id === `pc-${f.sinna}`); e.turnSerial = (e.turnSerial ?? 0) + 1; e.economy = {}; e.reactions = {}; f.st().sceneEffects = {};
      const c = await f.turn({ action: 'cast', tokenId: f.sinna, spellId: 'h', slotLevel: 1, targets: [{ kind: 'npc', id: f.goblin.id }] }, 'hannah'); expect(c.status, JSON.stringify(c.body)).toBe(200);
      save = (await f.offers()).find((x) => x.kind === 'barbsSave');
    }
    expect(save).toBeTruthy();
    const done = await f.turn({ action: 'reaction', offerId: save!.id, accept: true }, 'hannah'), text = (done.body as { message: string }).message;
    expect(text).toMatch(/rolls the save against Hold Person again/);
    expect(effectsOf(f.st(), f.scene.id, `npc-${f.goblin.id}`).some((x) => x.key === 'paralyzed')).toBe(/and fails/.test(text));
  });
});
