/** APEX 3.7 – the rules library: reading, searching, own entries, making a character, taking levels. */
import { beforeEach, describe, expect, it } from 'vitest';
import { newHero, planLevel, takeLevel, subclassesFor, featuresUpTo, lineAt, withSlots, addSpells, type NewHero } from '../src/game/characterBuild';
import { classesOf } from '../src/game/ownNumbers';
import { parseCustom, seeBook, type ClassBook, type RulesCore, type RuleSpell, type RuleSpellFull } from '../src/game/rules5e';
import { preparationStatus } from '../src/game/spellPreparation';
import { spellNumbers } from '../src/game/sceneActions';
import { forgetRules, rulesRequest } from '../src/server/rules';
import type { AuthUser } from '../src/server/repo';
import { MemoryRepo } from './memoryRepo';

const user = (role: 'gm' | 'player', id: string, campaignId = 'c1') => ({ id, campaignId, role, displayName: id, tokenIds: [] }) as unknown as AuthUser;
let repo: MemoryRepo; const get = async (q: Record<string, string>, u = user(/^(monsters|things|search|detail)$/.test(q.part ?? '') ? 'gm' : 'player', 'hannah')) => (await rulesRequest(u, 'GET', q, null, repo)) as { status: number; body: never };
const post = (b: unknown, u = user('player', 'hannah')) => rulesRequest(u, 'POST', {}, b, repo) as Promise<{ status: number; body: { entry?: { id: string; mine: boolean }; error?: string } }>;
const core = async () => (await get({ part: 'core' })).body as RulesCore, book = async (slug: string) => (await get({ part: 'class', slug })).body as ClassBook;
beforeEach(() => { repo = new MemoryRepo(); forgetRules(); });

describe('reading the library', () => {
  it('319 spells, 106 of them for druids; lists carry no texts, details do', async () => {
    const { spells } = (await get({ part: 'spells' })).body as { spells: RuleSpell[] }; const srd = spells.filter((s) => !s.source); expect(srd).toHaveLength(319); expect(srd.filter((s) => s.classes.includes('druid'))).toHaveLength(106); expect('description' in spells[0]).toBe(false);
    expect(spells.find((s) => s.slug === 'fireball')!.play).toBe('full'); expect(spells.find((s) => s.slug === 'hideous-laughter')!.play).toBe('full'); expect(spells.find((s) => s.slug === 'scrying')!.play).toBe('story');
    const one = (await get({ part: 'spell', slugs: 'fireball,wish' })).body as { spells: RuleSpellFull[] }; expect(one.spells.map((s) => s.slug)).toEqual(['fireball', 'wish']); expect(one.spells[0].description).toContain('8d6 fire');
  });
  it('a level 20 druid has the slots of the book; the core names every class, people and later subclass', async () => {
    expect((await book('druid')).levels.at(-1)!.slots).toEqual([4, 3, 3, 3, 3, 2, 2, 1, 1]);
    const c = await core(); expect(c.classes).toHaveLength(13); expect(c.attribution).toContain('SRD 5.1'); expect(c.classes.find((x) => x.slug === 'rogue')!.skills).toMatchObject({ choose: 4 }); expect(c.classes.find((x) => x.slug === 'cleric')!.subclassAt).toBe(1);
    expect(c.subclasses.find((s) => s.name === 'Clockwork Soul')).toMatchObject({ source: 'TCoE', classSlug: 'sorcerer', featureLevels: [1, 6, 14, 18] });
    expect(c.subclasses.some((s) => s.classSlug === 'artificer')).toBe(true); expect(subclassesFor(c, 'artificer')).toHaveLength(4); expect((await book('artificer')).levels).toHaveLength(20);
  });
  it('searches, shows one entry with its data, refuses nonsense', async () => {
    // APEX 4.8 – monsters, magic things and the search are the GM's book
    for (const part of ['monsters', 'things', 'search', 'detail']) expect((await get({ part, q: 'dragon' }, user('player', 'hannah'))).status, part).toBe(403);
    const r = (await get({ part: 'search', q: 'wild shape' })).body as { results: Array<{ kind: string; slug: string }> }; expect(r.results.length).toBeGreaterThan(2); expect(r.results[0].kind).toBe('feature');
    const d = (await get({ part: 'detail', kind: 'monster', slug: 'aboleth' })).body as { entry: { data: { actions: unknown[] } } }; expect(d.entry.data.actions.length).toBeGreaterThan(2);
    expect((await get({ part: 'detail', kind: 'conditions', slug: 'prone' })).status).toBe(200); expect((await get({ part: 'detail', kind: 'monster', slug: 'nobody' })).status).toBe(404); expect((await get({ part: 'detail', kind: 'x;drop', slug: 'a' })).status).toBe(400); expect((await get({ part: 'nothing' })).status).toBe(400);
  });
});

describe('own entries', () => {
  const entry = { kind: 'feature', name: 'Restore Balance', classSlug: 'sorcerer', subclassSlug: 'sorcerer-clockwork-soul', level: 1, data: { book: 'TCoE', page: '68', uses: 'PB / long rest', evil: 'x' } };
  it('belong to the campaign; only the author and the GM change them', async () => {
    const made = await post({ action: 'save', entry }); expect(made.status).toBe(200); const id = made.body.entry!.id;
    expect(((await get({ part: 'own' }, user('player', 'jean'))).body as RulesCore).own).toMatchObject([{ name: 'Restore Balance', mine: false, author: 'hannah', data: { book: 'TCoE', page: '68', uses: 'PB / long rest' } }]);
    expect(((await get({ part: 'own' }, user('player', 'x', 'other'))).body as RulesCore).own).toEqual([]);
    expect((await post({ action: 'save', id, entry: { ...entry, name: 'Mine now' } }, user('player', 'jean'))).status).toBe(403); expect((await post({ action: 'delete', id }, user('player', 'x', 'other'))).status).toBe(404);
    expect((await post({ action: 'save', id, entry: { ...entry, name: 'Balance' } }, user('gm', 'gm'))).status).toBe(200); expect((await post({ action: 'delete', id })).status).toBe(200);
  });
  it('are checked, never invent a text, and wait politely for their table', async () => {
    expect(typeof parseCustom({ kind: 'feature', name: 'x' })).toBe('string'); expect(typeof parseCustom({ kind: 'spell', name: 'x', level: 12 })).toBe('string'); expect(seeBook({}, 'Tasha’s Cauldron of Everything')).toBe('See book: Tasha’s Cauldron of Everything'); expect(seeBook({ note: 'Reroll' })).toBe('Reroll');
    repo.customRules = null; expect(((await get({ part: 'core' })).body as RulesCore).ownReady).toBe(false); expect((await post({ action: 'save', entry })).status).toBe(503);
  });
});

describe('making a character and taking levels', () => {
  const hero = (x: Partial<NewHero> = {}): NewHero => ({ name: 'Mira', race: 'elf', subrace: 'high-elf', speed: 30, cls: 'wizard', scores: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 }, extra: {}, background: 'Sage', skills: ['Arcana', 'History'], ...x });
  it('a new wizard: bonuses of the people, proficiencies, then level 1 with hit points, slots and spells', async () => {
    const c = await core(), b = await book('wizard'), zero = newHero(c, hero()); expect(zero.attributes.find((a) => a.name === 'Intelligence')).toMatchObject({ value: '16', modifier: '+3' }); expect(zero.skills.find((s) => s.name === 'Perception')!.proficient).toBe(true); expect(classesOf(zero)).toEqual(['wizard']);
    const plan = planLevel(c, b, zero, 1)!; expect(plan).toMatchObject({ average: 7, cantrips: 3, spells: 6, maxSpell: 1, prepares: true, choose: [] });
    const { spells } = (await get({ part: 'spell', slugs: 'fire-bolt,magic-missile,shield' })).body as { spells: RuleSpellFull[] };
    const one = takeLevel(zero, plan, { hp: plan.average, features: plan.features, options: [], spells }); expect(one.hitPoints).toEqual({ current: 7, max: 7, temp: 0 }); expect(one.resources.find((r) => r.name === 'Spell slots (level 1)')).toMatchObject({ current: 2, max: 2 }); expect(one.spells.map((s) => [s.name, s.prepared])).toEqual([['Fire Bolt', true], ['Magic Missile', false], ['Shield', false]]);
    expect(spellNumbers(one)).toEqual({ attack: 5, dc: 13 }); expect(preparationStatus(one)[0].limit).toBe(4); expect(one.abilities.map((a) => a.name)).toContain('Arcane Recovery');
  });
  it('level 2 asks for the subclass, level 4 raises a score, a fighter picks a style, a warlock moves his slots', async () => {
    const c = await core(); let s = newHero(c, hero()); const b = await book('wizard'); for (const to of [1, 2]) { const p = planLevel(c, b, s, to)!; if (to === 2) expect(p.choose.map((x) => `${x.name} ${x.source}`)).toEqual(expect.arrayContaining(['Evocation SRD', 'War Magic XGtE', 'Bladesinging TCoE'])); s = takeLevel(s, p, { hp: p.average, subclass: to === 2 ? p.choose.find((x) => x.name === 'War Magic') : null, features: p.features, options: [], spells: [] }); }
    expect(s.details.find((d) => d.label === 'Subclass')!.value).toBe('War Magic'); expect(s.details.find((d) => /race, class/i.test(d.label))!.value).toBe('Level 2 High Elf Wizard'); expect(s.hitPoints!.max).toBe(7 + 5);
    const four = planLevel(c, b, s, 4)!; expect(four.improvement).toBe(true); expect(four.subclass!.name).toBe('War Magic'); expect(takeLevel(s, four, { hp: 5, features: [], options: [], raise: { int: 2 }, spells: [] }).attributes.find((a) => a.name === 'Intelligence')!.value).toBe('18');
    const six = featuresUpTo(c, b, four.subclass, 6, true); expect(six.some((f) => /War Magic \(level 6\)/.test(f.name) && /See book/.test(f.description))).toBe(true);
    const f = planLevel(c, await book('fighter'), newHero(c, hero({ cls: 'fighter' })), 1)!; expect(f.options[0].from.map((x) => x.name)).toContain('Fighting Style: Archery');
    expect(withSlots([{ id: 'a', name: 'Spell slots (level 1)', current: 2, max: 2 }], [0, 2, 0], true)).toMatchObject([{ name: 'Spell slots (level 2)', max: 2 }]);
  });
  it('old class lines keep their shape; spells never double; every class can climb to 20', async () => {
    expect(lineAt('Level 1 Kor Druid', 'druid', 2)).toBe('Level 2 Kor Druid'); expect(lineAt('Druid 3', 'druid', 4)).toBe('Druid 4');
    const { spells } = (await get({ part: 'spell', slugs: 'shield' })).body as { spells: RuleSpellFull[] }; const s = addSpells({ spells: [] }, spells, 'Sorcerer'); expect(addSpells({ spells: s }, spells, 'Sorcerer')).toHaveLength(1); expect(s[0].prepared).toBe(true);
    const c = await core(); for (const k of c.classes) { const b = await book(k.slug); let h = newHero(c, hero({ cls: k.slug })); for (let to = 1; to <= 20; to++) { const p = planLevel(c, b, h, to)!; expect(p, `${k.slug} ${to}`).toBeTruthy(); h = takeLevel(h, p, { hp: p.average, subclass: p.choose[0] ?? null, features: p.features, options: [], spells: [] }); } expect(h.hitPoints!.max, k.slug).toBeGreaterThan(80); expect(new Set(h.resources.map((r) => r.name)).size).toBe(h.resources.length); }
  });
});
