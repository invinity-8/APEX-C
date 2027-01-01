/** APEX 4.2 – Xanathar, Tasha, Volo and Wildemount in the library: names, numbers and what the app plays; never a made-up text. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { RulesCore, RuleSpell, RuleSpellFull, RuleThing } from '../src/game/rules5e';
import { addSpells, raceBonuses, subclassesFor } from '../src/game/characterBuild';
import { forgetRules, rulesRequest } from '../src/server/rules';
import type { AuthUser } from '../src/server/repo';
import { MemoryRepo } from './memoryRepo';
const u = { id: 'h', campaignId: 'c1', role: 'player', displayName: 'h', tokenIds: [] } as unknown as AuthUser; let repo: MemoryRepo; const get = async (q: Record<string, string>) => (await rulesRequest(/^(monsters|things|search|detail)$/.test(q.part ?? '') ? { ...u, role: 'gm' } as AuthUser : u, 'GET', q, null, repo)) as { status: number; body: never };
beforeEach(() => { repo = new MemoryRepo(); forgetRules(); });
describe('the later books', () => {
  it('spells: in the lists of their classes, with their book and what they do on the map', async () => {
    const { spells } = (await get({ part: 'spells' })).body as { spells: RuleSpell[] }; const of = (b: string) => spells.filter((s) => s.source === b).length; expect(of('XGtE')).toBeGreaterThan(80); expect(of('TCoE')).toBeGreaterThan(15); expect(of('EGtW')).toBeGreaterThan(10); expect(new Set(spells.map((s) => s.slug)).size).toBe(spells.length); expect('map' in spells.at(-1)!).toBe(false);
    const full = ((await get({ part: 'spell', slugs: 'mind-sliver,toll-the-dead,gravity-sinkhole' })).body as { spells: RuleSpellFull[] }).spells; expect(full).toHaveLength(3); for (const s of full) { expect(s.description).toBe(''); expect(s.map!.length).toBeGreaterThan(10); expect(s.play).toBe('full'); }
    const sheet = addSpells({ spells: [] }, full, 'Wizard'); expect(sheet).toHaveLength(3); expect(addSpells({ spells: sheet }, full, 'Wizard')).toHaveLength(3);
  });
  it('subclasses, peoples and things stand there once, with “See book”', async () => {
    const c = (await get({ part: 'core' })).body as RulesCore; expect(subclassesFor(c, 'wizard').map((s) => s.name)).toEqual(expect.arrayContaining(['Chronurgy Magic', 'Graviturgy Magic'])); expect(subclassesFor(c, 'fighter').some((s) => s.name === 'Echo Knight')).toBe(true);
    for (const cls of c.classes) { const n = subclassesFor(c, cls.slug).map((s) => s.name.toLowerCase()); expect(new Set(n).size, cls.slug).toBe(n.length); }
    expect(new Set(c.races.map((r) => r.slug)).size).toBe(c.races.length); expect(raceBonuses(c, { race: 'goblin', subrace: null, extra: {} })).toMatchObject({ dex: 2, con: 1 }); expect(raceBonuses(c, { race: 'aasimar', subrace: 'scourge-aasimar', extra: {} })).toMatchObject({ cha: 2, con: 1 });
    const { magic } = (await get({ part: 'things' })).body as { magic: RuleThing[] }; expect(new Set(magic.map((m) => m.slug)).size).toBe(magic.length); expect(magic.find((m) => m.name === 'Rope of Mending')).toMatchObject({ source: 'XGtE', note: 'Common' });
    expect(((await get({ part: 'detail', kind: 'magic_item', slug: 'dread-helm' })).body as { entry: { description: string } }).entry.description).toBe('See book: Xanathar’s Guide to Everything'); expect((await get({ part: 'detail', kind: 'race', slug: 'tabaxi' })).status).toBe(200);
    const r = (await get({ part: 'search', q: "synaptic" })).body as { results: Array<{ kind: string; slug: string }> }; expect(r.results).toContainEqual(expect.objectContaining({ kind: 'spell', slug: 'synaptic-static' }));
  });
});
