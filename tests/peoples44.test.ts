/** APEX 4.4 – peoples, feats and the group's own books: what stands on the sheet works at the table. */
import { beforeAll, describe, expect, it } from 'vitest';
import { newHero, planLevel, takeLevel, type NewHero } from '../src/game/characterBuild';
import { FEATS, addInnate, applyFeat, featProblem, innateLeft } from '../src/game/featList';
import { bornSpells } from '../src/game/peoples';
import { BOOK_SPELLS } from '../src/game/bookSpells';
import { powersFor } from '../src/game/subclassPowers';
import type { ClassBook, RuleSpellFull, RulesCore } from '../src/game/rules5e';
import { resolveAttack } from '../src/game/sceneCombat';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import { ANCESTRIES, ancestryOf, traitsOf } from '../src/game/traits';
import { deriveStats } from '../src/game/equipment';
import { readOwned, type OwnedElement } from '../src/server/ownedBooks';
import { forgetRules, rulesRequest } from '../src/server/rules';
import type { AuthUser } from '../src/server/repo';
import { MemoryRepo } from './memoryRepo';
import { battleSetup, fighter, STEP } from './battleSetup';
import { enemiesOf } from '../src/game/sceneCombat';

const who = (line: string, abilities: string[] = [], attrs: Record<string, number> = {}): CharacterSheet => ({ ...emptySheet(), details: [{ id: 'd', label: 'Race, class & level', value: line }], abilities: abilities.map((name, i) => ({ id: `a${i}`, name, text: '' })), attributes: Object.entries({ Strength: 16, Dexterity: 14, Constitution: 14, Intelligence: 10, Wisdom: 12, Charisma: 13, ...attrs }).map(([name, v]) => ({ id: name, name, value: String(v), modifier: '' })), hitPoints: { current: 20, max: 20, temp: 0 } });
/** Invented elements in the shape of the group's own books. */
const OWNED: OwnedElement[] = [
  { source: 'XGtE', id: 'ID_X_ARCH_STORM', type: 'Archetype', name: 'Path of the Storm Herald', links: ['barbarian-storm-herald'], text: 'Weather in the blood.', rel: [{ tag: 'grant', id: 'ID_X_AURA', type: 'Archetype Feature', level: '3' }, { tag: 'grant', id: 'ID_X_SOUL', type: 'Archetype Feature', level: '6' }] },
  { source: 'XGtE', id: 'ID_X_AURA', type: 'Archetype Feature', name: 'Storm Aura', text: 'An aura.', rel: [{ tag: 'select', name: 'Storm Aura', type: 'Archetype Feature', level: '3', supports: 'Aura Kind' }] },
  { source: 'XGtE', id: 'ID_X_AURA_SEA', type: 'Archetype Feature', name: 'Sea', supports: 'Aura Kind', text: 'Waves.' }, { source: 'XGtE', id: 'ID_X_AURA_DESERT', type: 'Archetype Feature', name: 'Desert', supports: 'Aura Kind', text: 'Heat.' },
  { source: 'XGtE', id: 'ID_X_SOUL', type: 'Archetype Feature', name: 'Storm Soul', text: 'The storm guards you.', rel: [{ tag: 'grant', id: 'ID_X_SOUL_SEA', type: 'Archetype Feature', requirements: 'ID_ARCHETYPE_FEATURE_STORM_AURA_SEA' }] }, { source: 'XGtE', id: 'ID_X_SOUL_SEA', type: 'Archetype Feature', name: 'Storm Soul (Sea)', text: 'You breathe water.' },
  { source: 'XGtE', id: 'ID_X_CATAPULT', type: 'Spell', name: 'Catapult', text: 'Something flies.\nAt Higher Levels. More of it.', set: { materialComponent: 'a pebble' } },
  { source: 'TCoE', id: 'ID_T_CLASS_ROGUE_AIM', type: 'Class Feature', name: 'Steady Aim', text: 'You hold still.' }, { source: 'TCoE', id: 'ID_T_ITEM', type: 'Item', name: 'Rogue, LV03: Steady Aim' },
  { source: 'XGtE', id: 'ID_X_FEAT', type: 'Feat', name: 'Orcish Fury', text: 'Raise Strength by l, to a maximum of 20.', needs: 'Half-orc' }, { source: 'VGtM', id: 'ID_V_RACE', type: 'Race', name: 'Goliath', text: 'Tall.', rel: [{ tag: 'grant', id: 'ID_V_TRAIT', type: 'Racial Trait' }] }, { source: 'VGtM', id: 'ID_V_TRAIT', type: 'Racial Trait', name: "Stone's Endurance", text: 'You shrug it off.' },
  { source: 'TCoE', id: 'ID_T_MAGIC', type: 'Magic Item', name: 'Eldritch Claw Tattoo', text: 'Ink.', set: { rarity: 'Uncommon', attunement: 'true', type: 'Tattoo' } },
];
let core: RulesCore, book: (s: string) => Promise<ClassBook>, spell: (...n: string[]) => Promise<RuleSpellFull[]>, get: (q: Record<string, string>) => Promise<{ status: number; body: unknown }>;
beforeAll(async () => { forgetRules(); const repo = new MemoryRepo(), u = { id: 'x', campaignId: 'c1', role: 'player', displayName: 'x', tokenIds: [] } as unknown as AuthUser; (repo.rules as { owned?: () => Promise<OwnedElement[]> }).owned = async () => OWNED; get = (q) => rulesRequest(/^(monsters|things|search|detail)$/.test(q.part ?? '') ? { ...u, role: 'gm' } as AuthUser : u, 'GET', q, null, repo) as never; core = (await get({ part: 'core' })).body as RulesCore; book = async (s) => (await get({ part: 'class', slug: s })).body as ClassBook; spell = async (...n) => ((await get({ part: 'spell', slugs: n.join() })).body as { spells: RuleSpellFull[] }).spells; });

describe('the own books', () => {
  it('texts find their place: spells, paths with choices, feats, peoples, things', async () => {
    const [c] = await spell('catapult'); expect(c).toMatchObject({ description: 'Something flies.', higher: 'More of it.', material: 'a pebble' });
    const b = await book('barbarian'), storm = b.features.filter((f) => f.subclassSlug === 'barbarian-storm-herald'); expect(storm.map((f) => f.name)).toEqual(expect.arrayContaining(['Storm Aura', 'Sea', 'Desert', 'Storm Soul'])); expect(storm.find((f) => f.name === 'Storm Soul')!.description).toContain('You breathe water.');
    expect(core.feats.find((f) => f.slug === 'orcish-fury')!.description).toContain('by 1, to a maximum'); expect(core.traits.find((t) => t.name === 'Stone’s Endurance')!.races).toEqual(['goliath']); expect((await book('rogue')).features.find((f) => f.name === 'Steady Aim')).toMatchObject({ optional: true, level: 3 });
    expect((await get({ part: 'detail', kind: 'magic_item', slug: 'eldritch-claw-tattoo' })).body).toMatchObject({ entry: { description: 'Ink.', rarity: 'Uncommon (requires attunement)' } }); expect(readOwned([]).feats).toEqual([]);
  });
  it('a sheet with the text of a later book still rolls the right dice', async () => { const { toSheetSpell } = await import('../src/game/rules5e'), { planSpell } = await import('../src/game/sceneActions'); const s = toSheetSpell({ ...(await spell('catapult'))[0], description: 'Choose one object of 1 to 5 pounds. 9d9 is not it.' }, 'Wizard', true), sheet = { ...emptySheet(), spells: [s], resources: [{ id: 'r', name: 'Spell slots (level 1)', current: 1, max: 1 }] }; expect((planSpell(sheet, s.id, 1, 1) as { damage: string }).damage).toBe('3d8 bludgeoning'); });
  it('the artificer is a class with a table and paths', async () => { expect(core.classes.map((c) => c.slug)).toContain('artificer'); const b = await book('artificer'); expect(b.levels[4]).toMatchObject({ slots: [4, 2, 0, 0, 0, 0, 0, 0, 0], cantrips: 2 }); const s = newHero(core, { ...hero, cls: 'artificer', skills: ['Arcana', 'History'] }), p = planLevel(core, b, s, 1)!; expect(p).toMatchObject({ die: 8, cantrips: 2, prepares: true }); expect(takeLevel(s, p, { hp: p.average, features: p.features, options: [], spells: [] }).abilities.map((a) => a.name)).toContain('Magical Tinkering'); });
});
const hero: NewHero = { name: 'B', race: 'human', subrace: null, speed: 30, cls: 'fighter', scores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, extra: {}, background: 'Smith', skills: ['Athletics', 'Survival'] };
const num = (s: CharacterSheet, a: string) => Number(s.attributes.find((x) => x.name === a)!.value);
describe('making a hero', () => {
  it('variant human: two points, a skill, a feat – instead of +1 to everything', () => {
    const s = newHero(core, { ...hero, subrace: 'variant', extra: { str: 1, con: 1 }, bornSkills: ['Stealth'] }); expect([num(s, 'Strength'), num(s, 'Dexterity'), num(s, 'Constitution')]).toEqual([16, 14, 14]); expect(s.details.find((d) => /race/i.test(d.label))!.value).toBe('Level 1 Variant Human Fighter'); expect(s.skills.find((k) => k.name === 'Stealth')!.proficient).toBe(true);
    expect(num(newHero(core, hero), 'Dexterity')).toBe(15);
  });
  it('custom lineage: +2, a gift; an own background with tools and a feature', () => { const s = newHero(core, { ...hero, race: 'custom-lineage', extra: { cha: 2 }, gift: 'darkvision', small: true, background: 'Lamplighter', tools: 'Tinker’s tools', feature: 'Every night watch knows you.' }); expect(num(s, 'Charisma')).toBe(10); expect(s.combat.some((c) => /Darkvision/.test(c.value))).toBe(true); expect(s.abilities.find((a) => a.name === 'Background: Lamplighter')!.text).toContain('night watch'); expect(s.abilities[0].text).toContain('Tinker’s tools'); });
  it('ten dragons: the colour decides breath, save and resistance', () => { for (const a of ANCESTRIES) { const s = newHero(core, { ...hero, race: 'dragonborn', ancestry: a.id }); expect(ancestryOf(s)?.id).toBe(a.id); expect(traitsOf(s).resist).toEqual([a.type]); const p = powersFor(s).filter((x) => x.power.trait === 'Breath Weapon'); expect(p.map((x) => x.power.id)).toEqual([`breath-${a.id}`]); expect(p[0].power).toMatchObject({ shape: a.shape, save: a.save, type: a.type }); } });
  it('spells of the blood come with the level and need no slot', async () => { let s = newHero(core, { ...hero, race: 'tiefling' }); expect(bornSpells(s)!.names).toEqual(['Thaumaturgy']); s = addInnate(s, await spell('thaumaturgy'), 'Infernal Legacy'); s.details[1].value = 'Level 3 Tiefling Fighter'; expect(bornSpells(s)!.names).toEqual(['Hellish Rebuke']); s = addInnate(s, await spell('hellish-rebuke'), 'Infernal Legacy'); expect(bornSpells(s)).toBeNull(); expect(innateLeft(s, 'Hellish Rebuke')?.current).toBe(1); expect(s.spellcasting.length).toBeGreaterThan(0); });
});
describe('feats', () => {
  it('72 of them, each complete in itself; feats of a people only for that people', () => { expect(FEATS).toHaveLength(72); expect(new Set(FEATS.map((f) => f.slug)).size).toBe(72); expect(featProblem({ slug: 'orcish-fury', raise: 'str' }, who('Level 4 Elf Fighter'))).toMatch(/Half-orc/); expect(featProblem({ slug: 'orcish-fury', raise: 'str' }, who('Level 4 Half-Orc Fighter'))).toBeNull(); expect(featProblem({ slug: 'skill-expert', raise: 'dex' })).toMatch(/skill/); const names = new Set([...BOOK_SPELLS.map((s) => s.name)]); void names; });
  it('Tough, Resilient, Mobile, Skill Expert and Fey Touched change the sheet', async () => {
    const s = who('Level 4 Human Fighter'); expect(applyFeat(s, { slug: 'tough' }, '').hitPoints!.max).toBe(28); const r = applyFeat({ ...s, attributes: s.attributes.map((a) => (a.name === 'Constitution' ? { ...a, value: '15' } : a)) }, { slug: 'resilient', raise: 'con' }, ''); expect(num(r, 'Constitution')).toBe(16); expect(r.hitPoints!.max).toBe(24); expect(r.saves.find((x) => /^con/i.test(x.name))!.proficient).toBe(true);
    expect(applyFeat({ ...s, combat: [{ id: 'c', label: 'Speed (walking)', value: '30ft.' }] }, { slug: 'mobile' }, '').combat.find((c) => /speed/i.test(c.label))!.value).toBe('40ft.'); expect(applyFeat(s, { slug: 'skill-expert', raise: 'dex', skills: ['Stealth'], expert: ['Stealth'] }, '').skills.find((k) => k.name === 'Stealth')).toMatchObject({ expertise: true });
    const f = applyFeat(s, { slug: 'fey-touched', raise: 'wis', learned: ['charm-person'] }, '', await spell('misty-step', 'charm-person')); expect(f.spells.map((x) => x.name).sort()).toEqual(['Charm Person', 'Misty Step']); expect(innateLeft(f, 'Misty Step')).toBeTruthy(); expect(f.spellcasting.some((c) => /Wisdom/.test(c.value))).toBe(true);
  });
  it('Dragon Hide and bare skin make armour of their own', () => { const t = { inventory: [], equipment: undefined } as never; expect(deriveStats(who('Level 1 Red Dragonborn Fighter', ['Dragon Hide']), t).ac.value).toBe(15); expect(deriveStats(who('Level 1 Human Barbarian'), t).ac.value).toBe(14); expect(deriveStats(who('Level 1 Human Fighter'), t).ac.value).toBe(12); });
});
describe('in a fight', () => {
  it('Brutal Critical and Savage Attacks: more weapon dice, only on a critical melee hit', () => {
    expect(traitsOf(who('Level 9 Half-Orc Barbarian 9')).crit).toEqual([{ n: 1, label: 'Brutal Critical' }, { n: 1, label: 'Savage Attacks' }]); expect(traitsOf(who('Level 17 Human Barbarian 17')).crit[0].n).toBe(3); expect(traitsOf(who('Level 8 Human Barbarian 8')).crit).toEqual([]);
    const d = [20, 7, 7, 7, 7], die = () => d.shift() ?? 7, r = resolveAttack('A', 'B', 'Greataxe', 5, { count: 1, sides: 12, mod: 3 }, 10, die, { critDice: [{ n: 1, label: 'Brutal Critical' }, { n: 1, label: 'Savage Attacks' }] }); expect(r).toMatchObject({ crit: true, damage: 7 * 4 + 3 }); expect(r.text).toContain('Brutal Critical'); expect(resolveAttack('A', 'B', 'Axe', 5, { count: 1, sides: 12, mod: 3 }, 10, () => 12, { critDice: [{ n: 1, label: 'Brutal Critical' }] }).damage).toBe(15);
  });
  it('saves know friend and foe', () => { const t = (l: string) => traitsOf(who(l)); expect(t('Level 1 Dwarf Cleric').save('con', { poison: true })).toBe('Dwarven Resilience'); expect(t('Level 1 Gnome Wizard').save('wis', { magic: true })).toBe('Gnome Cunning'); expect(t('Level 1 Gnome Wizard').save('dex', { magic: true })).toBeNull(); expect(t('Level 1 Half-Elf Bard').save('wis', { condition: 'charmed' })).toBe('Fey Ancestry'); expect(t('Level 1 Human Bard').save('wis', { condition: 'charmed' })).toBeNull(); expect(t('Level 1 Halfling Rogue').lucky).toBe(true); expect(t('Level 1 Orc Fighter').relentless).toBe(false); });
  it('Relentless Endurance: the first deadly blow leaves one hit point, the second does not', async () => {
    const b = await battleSetup('44440001-0000-4000-8000-000000000001'), f = fighter(); await b.saveSheet({ ...f, details: [{ id: 'd', label: 'Race, class & level', value: 'Level 3 Half-Orc Fighter' }], hitPoints: { current: 5, max: 30, temp: 0 } }); const p = await b.place(); await b.turn({ action: 'enemyAdd', templateId: 'ogre', x: p.x + STEP, y: p.y }, 'gm'); await b.turn({ action: 'startInitiative' }, 'gm');
    const { damagePc } = await import('../src/server/sceneTurns'), gm = { id: 'gm-user', campaignId: b.cid, role: 'gm', displayName: 'GM', tokenIds: [] } as unknown as AuthUser, hit = async (n: number) => damagePc(gm, b.repo, { state: b.st(), sceneId: b.scene.id, catalog: null } as never, b.hero, n, { type: 'bludgeoning', blow: true });
    expect(await hit(12)).toContain('Relentless Endurance'); const sheet = async () => (await b.repo.loadSheet(b.cid, b.hero))!.data as CharacterSheet; expect((await sheet()).hitPoints!.current).toBe(1); expect((await sheet()).resources.find((r) => r.name === 'Relentless Endurance')).toMatchObject({ current: 0, max: 1 }); const again = await hit(12); expect((await sheet()).hitPoints!.current, again).toBe(0); expect(enemiesOf(b.st(), b.scene.id)).toHaveLength(1);
  });
  it('a dragonborn breathes: half on a save, once per rest', async () => {
    const b = await battleSetup('44440002-0000-4000-8000-000000000001'), f = fighter(); await b.saveSheet({ ...f, details: [{ id: 'd', label: 'Race, class & level', value: 'Level 1 Gold Dragonborn Fighter' }] }); const p = await b.place(); await b.turn({ action: 'enemyAdd', templateId: 'ogre', x: p.x + STEP, y: p.y }, 'gm'); const e = enemiesOf(b.st(), b.scene.id)[0];
    const r = await b.turn({ action: 'feature', tokenId: b.hero, feature: 'power:breath-gold', point: { x: e.x, y: e.y } }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(enemiesOf(b.st(), b.scene.id)[0].hp).toBeLessThan(e.hp); expect((await b.turn({ action: 'feature', tokenId: b.hero, feature: 'power:breath-gold', point: { x: e.x, y: e.y } })).status).not.toBe(200); expect(((await b.repo.loadSheet(b.cid, b.hero))!.data as CharacterSheet).resources.find((x) => x.name.startsWith('Breath Weapon'))!.current).toBe(0);
  });
});
