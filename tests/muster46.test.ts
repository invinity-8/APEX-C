/** APEX 4.6: who waits in the Obelisk – people with names, a crowd, measured to the heroes who go in. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_BESTIARY } from '../src/game/bestiary';
import { rollEnemyGear } from '../src/game/items/enemyGear';
import { classedId, withClass } from '../src/game/npcClasses';
import { statBlock } from '../src/game/bestiary';
import { answered, muster, plainHero, pressure, wantedPressure, yardstick, type HeroRead } from '../src/game/muster';
import { tierLevel } from '../src/game/obelisk';
const strong = (L: number): HeroRead => { const p = plainHero(L); return { ...p, ac: p.ac + 5, hp: Math.round(p.hp * 1.6), hit: p.hit + 3, dpr: Math.round(p.dpr * 1.7) }; }, SEEDS = [1, 7, 77, 4242, 99991, 123456];
describe('the muster', () => {
  const hpOf = (id: string) => statBlock({ enemyLibrary: [] }, id)!.hp;
  it('the same seed is the same fight; higher up a crowd with people of rank, archers only from tier 12 on', () => {
    expect(muster(30, [strong(6)], 7, BUILTIN_BESTIARY)).toEqual(muster(30, [strong(6)], 7, BUILTIN_BESTIARY));
    const roles = new Set<string>(); for (const s of SEEDS) for (const t of [20, 30, 45, 80]) { const m = muster(t, [strong(6)], s, BUILTIN_BESTIARY); expect(m.entries.length, `T${t} ${s}`).toBeGreaterThanOrEqual(3); expect(m.entries.length).toBeLessThanOrEqual(18); const named = m.entries.filter((e) => e.as); expect(named.length).toBeGreaterThan(0); expect(new Set(named.map((e) => e.as!.name)).size).toBe(named.length); for (const e of named) { roles.add(e.as!.role); expect(!!e.hide).toBe(e.as!.role === 'sniper'); expect(classedId(e.templateId)).toBeTruthy(); } }
    for (const r of ['paladin', 'sniper', 'druid', 'champion']) expect([...roles]).toContain(r);
    for (const s of SEEDS) for (const t of [1, 4, 8, 11]) { const m = muster(t, [strong(3), strong(3)], s, BUILTIN_BESTIARY); expect(m.entries.some((e) => e.hide)).toBe(false); if (t < 5) expect(m.entries.some((e) => e.as)).toBe(false); }
  });
  it('APEX 4.7 – tier 1 can be done by the weakest hero, and it grows from there without teeth', () => {
    const weak: HeroRead = { level: 1, ac: 14, hp: 10, hit: 5, dpr: 7, attacks: 1 };
    for (const s of SEEDS) { const m = muster(1, [weak], s, BUILTIN_BESTIARY); expect(m.entries).toHaveLength(1); expect(hpOf(m.entries[0].templateId)).toBeLessThan(14); expect(m.pressure).toBeLessThan(0.45); }
    let was = 0; for (let t = 1; t <= 150; t++) { expect(wantedPressure(t)).toBeGreaterThanOrEqual(was); was = wantedPressure(t); } expect(wantedPressure(1)).toBeLessThan(0.25); expect(wantedPressure(150)).toBeLessThan(0.7); expect(wantedPressure(3)).toBeCloseTo(0.1 + 0.48 * (3 / 150) ** 0.22); expect(wantedPressure(13)).toBeGreaterThan(0.1 + 0.48 * (13 / 150) ** 0.22 + 0.08);
    const mass = (t: number) => SEEDS.reduce((n, s) => n + muster(t, [plainHero(tierLevel(t))], s, BUILTIN_BESTIARY).entries.reduce((x, e) => x + hpOf(e.templateId), 0), 0); expect(mass(1)).toBeLessThan(mass(8)); expect(mass(8)).toBeLessThan(mass(30)); expect(mass(30)).toBeLessThan(mass(80));
    // good gear is enjoyed at the bottom and answered further up
    for (const s of SEEDS) expect(muster(3, [strong(2)], s, BUILTIN_BESTIARY).entries.length).toBeLessThanOrEqual(3); expect(answered(3)).toBe(0); expect(answered(30)).toBeGreaterThan(0.4); expect(yardstick(strong(6), 1)).toEqual(plainHero(tierLevel(1)));
  });
  it('better heroes meet more higher up; friends bring more foes', () => {
    const hp = (t: number, h: HeroRead[]) => SEEDS.reduce((n, s) => n + muster(t, h, s, BUILTIN_BESTIARY).entries.reduce((x, e) => x + hpOf(e.templateId), 0), 0);
    expect(hp(40, [strong(7)])).toBeGreaterThan(hp(40, [plainHero(7)]) * 1.1); expect(hp(30, [strong(6), strong(6), strong(6)])).toBeGreaterThan(hp(30, [strong(6)]) * 1.6);
    const orc = statBlock({ enemyLibrary: [] }, 'orc')!; expect(pressure([orc, orc, orc], [plainHero(5)])).toBeGreaterThan(pressure([orc, orc], [plainHero(5)]));
  });
  it('people of rank wear a weapon and good things', () => {
    const b = withClass(statBlock({ enemyLibrary: [] }, 'hobgoblin')!, 'paladin', 5); for (const s of SEEDS) { const g = rollEnemyGear(b, 'x', s, 1, 1, true); expect(g.length).toBeGreaterThanOrEqual(3); expect(g.some((x) => x.item.equip?.kind === 'weapon')).toBe(true); expect(g.filter((x) => x.item.rarity !== 'normal').length).toBeGreaterThanOrEqual(2); }
  });
  it('APEX 4.8 – from tier 9 on somebody casts in nearly every fight, before that now and then, out of every school; the first three tiers stay plain', () => {
    const casts = (id: string) => { const t = statBlock({ enemyLibrary: [] }, id)!.talent; return !!t?.slots.length && !['paladin', 'ranger'].includes(t.cls); }, seen = new Set<string>(); let fights = 0, magic = 0, early = 0, all = 0, sum = 0;
    for (let i = 0; i < 24; i++) for (const t of [4, 6, 9, 14, 22, 30]) { const m = muster(t, [strong(2)], i * 977 + 5, BUILTIN_BESTIARY), l = m.entries.filter((e) => casts(e.templateId)); if (t >= 9) { fights++; if (l.length) magic++; } else if (l.length) early++; all++; l.forEach((e) => seen.add(statBlock({ enemyLibrary: [] }, e.templateId)!.talent!.cls)); sum += m.pressure / wantedPressure(t); expect(m.pressure, `T${t}`).toBeLessThan(wantedPressure(t) * 1.7); }
    expect(sum / all).toBeLessThan(1.15); expect(sum / all).toBeGreaterThan(0.8);
    expect(magic / fights).toBeGreaterThan(0.75); expect(early).toBeGreaterThan(5); expect(seen.size).toBeGreaterThanOrEqual(6);
    for (const id of ['night-hag', 'lich', 'archmage']) { const b = BUILTIN_BESTIARY.find((x) => x.id === id)!; expect(b.talent!.spells.length, id).toBeGreaterThan(5); expect(b.attacks.some((a) => /missile/i.test(a.name)), id).toBe(false); }
  });
});
