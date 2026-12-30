/** APEX 4.3 – a second class: what it asks for, whose level rises, shared slots, and a line the rest of the app can read. */
import { beforeAll, describe, expect, it } from 'vitest';
import { levelsOf, mayAdd, newHero, planLevel, severalLine, sharedSlots, takeLevel } from '../src/game/characterBuild';
import { classLevel } from '../src/game/abilities';
import { sheetLevel } from '../src/game/progression';
import type { ClassBook, RulesCore } from '../src/game/rules5e';
import type { CharacterSheet } from '../src/game/sheet';
import { forgetRules, rulesRequest } from '../src/server/rules';
import type { AuthUser } from '../src/server/repo';
import { MemoryRepo } from './memoryRepo';
let core: RulesCore, books: Record<string, ClassBook>; beforeAll(async () => { forgetRules(); const repo = new MemoryRepo(), u = { id: 'x', campaignId: 'c1', role: 'player', displayName: 'x', tokenIds: [] } as unknown as AuthUser, get = async (q: Record<string, string>) => (await rulesRequest(u, 'GET', q, null, repo)).body; core = (await get({ part: 'core' })) as RulesCore; books = {}; for (const s of ['wizard', 'fighter', 'cleric']) books[s] = (await get({ part: 'class', slug: s })) as ClassBook; });
const up = (s: CharacterSheet, cls: string) => { const p = planLevel(core, books[cls], s)!; return { p, s: takeLevel(s, p, { hp: p.average, features: p.features, options: [], spells: [] }) }; };
describe('several classes', () => {
  it('an elf wizard learns to fight and later to pray', () => {
    const base = newHero(core, { name: 'E', race: 'elf', subrace: null, speed: 30, cls: 'wizard', scores: { str: 13, dex: 14, con: 12, int: 16, wis: 13, cha: 8 }, extra: {}, background: '', skills: [] }); let s = takeLevel(base, planLevel(core, books.wizard, base, 1)!, { hp: 7, features: [], options: [], spells: [] }); s = up(s, 'wizard').s; s = up(s, 'wizard').s; expect(sheetLevel(s)).toBe(3);
    expect(mayAdd(s, 'fighter')).toBeNull(); expect(mayAdd(s, 'paladin')).toMatch(/Charisma 13/); const f = up(s, 'fighter'); expect(f.p).toMatchObject({ to: 1, total: 4, die: 10, average: 7 }); expect(f.p.improvement).toBe(false); s = f.s;
    expect(s.details.find((d) => /race, class/i.test(d.label))!.value).toBe('Elf Wizard 3 / Fighter 1'); expect(sheetLevel(s)).toBe(4); expect([classLevel(s, 'wizard'), classLevel(s, 'fighter')]).toEqual([3, 1]); expect(levelsOf(s)).toEqual([{ cls: 'wizard', level: 3 }, { cls: 'fighter', level: 1 }]);
    const c = up(s, 'cleric'); expect(c.p.slots.slice(0, 3)).toEqual([4, 3]); expect(c.p.maxSpell).toBe(1); s = c.s; expect(sheetLevel(s)).toBe(5); const w = up(s, 'wizard'); expect(w.p).toMatchObject({ to: 4, total: 6, improvement: true }); expect(w.s.details.find((d) => /race, class/i.test(d.label))!.value).toBe('Elf Wizard 4 / Fighter 1 / Cleric 1'); expect(mayAdd(w.s, 'rogue')).toMatch(/Three classes/);
  });
  it('a raised Constitution counts for every level, and a score that was never on the sheet is not lost', () => {
    const base = newHero(core, { name: 'E', race: 'elf', subrace: null, speed: 30, cls: 'wizard', scores: { str: 8, dex: 14, con: 12, int: 16, wis: 13, cha: 10 }, extra: {}, background: '', skills: [] }); let s = takeLevel(base, planLevel(core, books.wizard, base, 1)!, { hp: 7, features: [], options: [], spells: [] }); s = up(s, 'wizard').s; s = up(s, 'wizard').s;
    const p = planLevel(core, books.wizard, s)!, pick = { hp: 5, features: [], options: [], spells: [], raise: { con: 2 } }, r = takeLevel(s, p, pick); expect(r.hitPoints!.max).toBe(s.hitPoints!.max + 5 + 4); expect(takeLevel(s, p, { ...pick, raise: { int: 2 } }).hitPoints!.max).toBe(s.hitPoints!.max + 5);
    const bare = { ...s, attributes: s.attributes.filter((x) => !/^con/i.test(x.name)) }; expect(takeLevel(bare, p, pick).attributes.find((x) => x.name === 'Constitution')?.value).toBe('12');
  });
  it('tables', () => { expect(sharedSlots([{ cls: 'wizard', level: 3 }, { cls: 'paladin', level: 4 }])).toEqual([4, 3, 2]); expect(sharedSlots([{ cls: 'fighter', level: 9 }])).toEqual([]); expect(severalLine('Level 5 Half-Elf Bard', [{ cls: 'bard', level: 5 }, { cls: 'rogue', level: 1 }])).toBe('Half-Elf Bard 5 / Rogue 1'); });
});
