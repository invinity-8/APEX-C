/** APEX 4.2 – every power of the subclasses plays; Twilight Sanctuary spreads; the spells of the later books pull, call and give. */
import { beforeAll, describe, expect, it } from 'vitest';
import { battleSetup, type Battle } from './battleSetup';
import { POWERS, powersFor, withPowers } from '../src/game/subclassPowers';
import { battleFeatures } from '../src/game/classFeatures';
import { effectsOf, addEffect } from '../src/game/combatEffects';
import { statBlock } from '../src/game/bestiary';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import { parseStoredSheet } from '../src/server/sceneLocal';
import { hexAt, hexCentre } from '../src/campaign/hexScene';
import { fxFor } from '../src/game/sceneFx';
import type { SceneMap } from '../src/campaign/maps';

const sheet = (cls: string, x: Partial<CharacterSheet> = {}): CharacterSheet => ({ ...emptySheet(), details: [{ id: 'c', label: 'Class & level', value: cls }], attributes: [['Strength', 3], ['Dexterity', 3], ['Constitution', 2], ['Intelligence', 4], ['Wisdom', 4], ['Charisma', 4]].map(([n, m], i) => ({ id: `a${i}`, name: String(n), value: String(10 + Number(m) * 2), modifier: `+${m}` })), combat: [{ id: 'p', label: 'Proficiency bonus', value: '+6' }], hitPoints: { current: 40, max: 400, temp: 0 }, ...x }) as CharacterSheet;

describe('the table', () => {
  it('unique, on known creatures, from the class line alone', () => { expect(new Set(POWERS.map((p) => p.id)).size).toBe(POWERS.length); expect(POWERS.length).toBeGreaterThan(85); expect(powersFor(sheet('Level 1 Custom Lineage Sorcerer, Clockwork Soul')).map((x) => x.power.id)).toEqual(['restore-balance']); expect(powersFor(sheet('Level 1 Custom Lineage Fighter'))).toEqual([]); expect(powersFor(sheet('Cleric 2, Twilight Domain')).map((x) => x.power.id)).toEqual(['turn-undead', 'twilight-sanctuary', 'vigilant-blessing']); expect(powersFor(sheet('Wizard 2 (Chronurgy Magic)')).map((x) => x.power.id)).toEqual(['chronal-shift']);
    const f = battleFeatures(sheet('Cleric 6, Twilight Domain')).find((x) => x.id === 'power:twilight-sanctuary')!; expect(f).toMatchObject({ cost: 'action', max: 2, current: 2, resource: 'Channel Divinity' }); expect(f.text).toContain('See book: TCoE'); expect(withPowers(sheet('Cleric 2, Twilight Domain')).spells.map((s) => s.id)).toContain('power-twilight-sanctuary'); });
});

describe('on the map', () => {
  let b: Battle, map: SceneMap, foe: { x: number; y: number }, me: { x: number; y: number };
  const fresh = async (cls: string, x: Partial<CharacterSheet> = {}) => { await b.saveSheet(sheet(cls, x)); const st = b.st(), id = b.scene.id; st.sceneEnemies![id] = st.sceneEnemies![id].filter((e) => !e.id.startsWith('sum-')); for (const e of st.sceneEnemies![id]) Object.assign(e, { hp: 500, maxHp: 500, ac: 5, defeated: false, x: foe.x, y: foe.y }); st.sceneEffects = { [id]: {} }; delete st.sceneUsed; st.sceneConcentration = {}; b.heroTurn(); delete st.sceneEncounters![id].reactions; };
  const stored = async () => parseStoredSheet((await b.repo.loadSheet(b.cid, b.hero))!.data)!;
  beforeAll(async () => { b = await battleSetup('c4200000-0000-4000-8000-000000000001'); map = (await b.view()).scene!.map as SceneMap; me = await b.place(); const h = hexAt(map, me), s = h.q > 0 ? -1 : 1; foe = hexCentre(map, { q: h.q + s, r: h.r }); expect((await b.turn({ action: 'enemyAdd', templateId: 'skeleton', x: foe.x, y: foe.y }, 'gm')).status).toBe(200); });
  it('every single one', async () => {
    const id = b.st().sceneEnemies![b.scene.id][0].id, h = hexAt(map, me), spot = hexCentre(map, { q: h.q, r: h.r + (h.r > 0 ? -2 : 2) });
    for (const p of POWERS) {
      if (p.summon) expect(statBlock(b.st(), p.summon.template), p.summon.template).toBeTruthy(); await fresh(p.trait ? 'Fighter 20' : `${p.cls} 20, ${p.sub || 'none'}`, p.trait ? { abilities: [{ id: 'born', name: p.trait, text: '' }, ...(p.ancestry ? [{ id: 'kin', name: 'Draconic Ancestry', text: `Ancestry: ${p.ancestry}` }] : [])] } as never : undefined); if (p.needs) addEffect(b.st(), b.scene.id, `pc-${b.hero}`, { id: 'n', name: p.needs, key: p.needs, mods: {} });
      if (p.from) { expect((await b.turn({ action: 'feature', tokenId: b.hero, feature: `power:${p.id}`, target: { kind: 'npc', id }, point: spot })).status, p.id).toBe(422); expect((await b.turn({ action: 'feature', tokenId: b.hero, feature: 'power:eldritch-cannon', point: spot })).status).toBe(200); b.heroTurn(); }
      const r = await b.turn({ action: 'feature', tokenId: b.hero, feature: `power:${p.id}`, ...(p.aim === 'enemy' ? { target: { kind: 'npc', id } } : p.aim === 'spot' ? { point: spot } : {}) }); expect(r.status, `${p.id}: ${JSON.stringify(r.body)}`).toBe(200); expect((r.body as { message: string }).message).toContain(p.name);
      if (p.uses) { const res = (await stored()).resources.find((x) => x.name === p.uses!.resource)!; expect(res, p.id).toBeTruthy(); expect(res.max! - res.current, p.id).toBe(p.uses.cost ?? 1); } const show = b.st().sceneFx![b.scene.id].filter((f) => f.kind === 'spell').at(-1)!; expect(show.label, p.id).toBe(p.name); expect(show.spell!.cls).toBe(p.cls);
    }
  }, 60_000);
  it('Twilight Sanctuary: whoever ends the turn inside is shielded or freed', async () => {
    await fresh('Cleric 5, Twilight Domain'); expect((await b.turn({ action: 'feature', tokenId: b.hero, feature: 'power:twilight-sanctuary' })).status).toBe(200); expect(effectsOf(b.st(), b.scene.id, `pc-${b.hero}`)[0]).toMatchObject({ key: 'twilight-sanctuary', aura: { ft: 30, temp: '1d6+5' } });
    const end = async () => { const e = b.st().sceneEncounters![b.scene.id]; return b.turn({ action: 'endTurn', encounterId: e.id, turnSerial: e.turnSerial ?? 0 }); }; expect((await end()).status).toBe(200); const t = (await stored()).hitPoints!.temp; expect(t).toBeGreaterThanOrEqual(6); expect(t).toBeLessThanOrEqual(11);
    b.heroTurn(); addEffect(b.st(), b.scene.id, `pc-${b.hero}`, { id: 'f', name: 'Frightened', key: 'frightened', mods: { attack: 'dis' } }); await end(); expect(effectsOf(b.st(), b.scene.id, `pc-${b.hero}`).some((e) => e.key === 'frightened')).toBe(false);
    // used up: one Channel Divinity on level 5
    b.heroTurn(); const again = await b.turn({ action: 'feature', tokenId: b.hero, feature: 'power:turn-undead' }); expect(again.status).toBe(422); expect(JSON.stringify(again.body)).toContain('No Channel Divinity left');
  });
  it('gravity draws in, a summoned beast fights along and goes with the concentration', async () => {
    const sp = (n: string, level: number) => ({ id: n.toLowerCase().replace(/ /g, '-'), name: n, level, prepared: true, source: '', notes: '', school: '', castingTime: '', range: '', components: '', duration: '', concentration: false, ritual: false, description: '' }), x = { spells: [sp('Gravity Sinkhole', 4), sp('Summon Beast', 2), sp('Magic Missile', 1), sp('Life Transference', 3)] as never, resources: [1, 2, 3, 4].map((n) => ({ id: `r${n}`, name: `Spell slots (level ${n})`, current: 3, max: 3 })), spellcasting: [{ id: 'd', label: 'Spell save DC', value: '40' }, { id: 'k', label: 'Spell attack', value: '+9' }] as never };
    await fresh('Wizard 9', x); const h = hexAt(map, me), s = h.q > 0 ? -1 : 1, far = hexCentre(map, { q: h.q + s * 5, r: h.r }), mid = hexCentre(map, { q: h.q + s * 7, r: h.r }), e = () => b.st().sceneEnemies![b.scene.id][0]; Object.assign(e(), { x: far.x, y: far.y });
    e().abilities!.con = 1; e().saves = {}; const r = await b.turn({ action: 'cast', tokenId: b.hero, spellId: 'gravity-sinkhole', slotLevel: 4, point: mid }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect((r.body as { message: string }).message, (r.body as { message: string }).message).toContain('is drawn in'); expect(hexAt(map, e())).toEqual(hexAt(map, mid)); expect(e().hp).toBeLessThan(500);
    b.heroTurn(); const c = await b.turn({ action: 'cast', tokenId: b.hero, spellId: 'summon-beast', slotLevel: 3, point: far }); expect(c.status, JSON.stringify(c.body)).toBe(200); const spirit = b.st().sceneEnemies![b.scene.id].find((x) => x.name === 'Bestial Spirit')!; expect(spirit).toMatchObject({ side: 'ally', hp: 35, ac: 14, summon: { conc: true } }); expect(b.st().sceneEncounters![b.scene.id].participants.some((q) => q.id === `npc-${spirit.id}`)).toBe(true);
    b.heroTurn(); const mm = await b.turn({ action: 'cast', tokenId: b.hero, spellId: 'magic-missile', slotLevel: 1, targets: [{ kind: 'npc', id: e().id }] }); expect(mm.status).toBe(200); const fx = b.st().sceneFx![b.scene.id], show = fx.filter((f) => f.kind === 'spell').at(-1)!; expect(show.spell).toMatchObject({ name: 'Magic Missile', cls: 'wizard' }); expect(fx.filter((f) => f.cast === show.cast && f.kind === 'hit')).toHaveLength(3);
    // who does not see the caster still sees the target struck, never the caster
    const view = fxFor([show], new Set([`npc-${e().id}`]), () => true, () => false); expect(view[0].from).toBeUndefined(); expect(fxFor([show], new Set(), () => false, () => false)).toEqual([]);
    expect((await b.turn({ action: 'hold', tokenId: b.hero, spellId: 'summon-beast' })).status).toBe(200); expect(b.st().sceneFx![b.scene.id].at(-1)).toMatchObject({ kind: 'hold', label: 'Summon Beast', spell: { cls: 'wizard' } }); expect((await b.turn({ action: 'hold', tokenId: b.hero, spellId: 'nope' })).status).toBe(404);
    const { endConcentration } = await import('../src/game/combatEffects'); endConcentration(b.st(), b.scene.id, `pc-${b.hero}`); expect(b.st().sceneEnemies![b.scene.id].some((q) => q.name === 'Bestial Spirit')).toBe(false);
  });
});
