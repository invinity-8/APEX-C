/** APEX 4.6: who waits in the Obelisk – people with names, a crowd, measured to the heroes who go in. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_BESTIARY } from '../src/game/bestiary';
import { rollEnemyGear } from '../src/game/items/enemyGear';
import { classedId, withClass } from '../src/game/npcClasses';
import { statBlock } from '../src/game/bestiary';
import { muster, plainHero, pressure, wantedPressure, type HeroRead } from '../src/game/muster';
const strong = (L: number): HeroRead => { const p = plainHero(L); return { ...p, ac: p.ac + 5, hp: Math.round(p.hp * 1.6), hit: p.hit + 3, dpr: Math.round(p.dpr * 1.7) }; }, SEEDS = [1, 7, 77, 4242, 99991, 123456];
describe('the muster', () => {
  it('the same seed is the same fight; from level 3 on a crowd with people of rank, bigger land', () => {
    expect(muster(30, [strong(6)], 7, BUILTIN_BESTIARY)).toEqual(muster(30, [strong(6)], 7, BUILTIN_BESTIARY));
    const roles = new Set<string>(); for (const s of SEEDS) for (const t of [20, 30, 45, 80]) { const m = muster(t, [strong(6)], s, BUILTIN_BESTIARY); expect(m.entries.length, `T${t} ${s}`).toBeGreaterThanOrEqual(4); expect(m.entries.length).toBeLessThanOrEqual(18); expect(m.radius).toBeGreaterThanOrEqual(22); const named = m.entries.filter((e) => e.as); expect(named.length).toBeGreaterThan(0); expect(new Set(named.map((e) => e.as!.name)).size).toBe(named.length); for (const e of named) { roles.add(e.as!.role); expect(!!e.hide).toBe(e.as!.role === 'sniper'); expect(classedId(e.templateId)).toBeTruthy(); } }
    for (const r of ['paladin', 'sniper', 'druid', 'champion']) expect([...roles]).toContain(r);
  });
  it('better heroes meet more; friends bring more foes; the first tiers stay small', () => {
    const hp = (t: number, h: HeroRead[]) => SEEDS.reduce((n, s) => n + muster(t, h, s, BUILTIN_BESTIARY).entries.reduce((x, e) => x + statBlock({ enemyLibrary: [] }, e.templateId)!.hp, 0), 0);
    expect(hp(30, [strong(6)])).toBeGreaterThan(hp(30, [plainHero(6)]) * 1.2); expect(hp(30, [strong(6), strong(6), strong(6)])).toBeGreaterThan(hp(30, [strong(6)]) * 1.8);
    for (const s of SEEDS) { const m = muster(1, [plainHero(1)], s, BUILTIN_BESTIARY); expect(m.entries.length).toBeGreaterThanOrEqual(1); expect(m.entries.length).toBeLessThanOrEqual(5); for (const e of m.entries) expect(statBlock({ enemyLibrary: [] }, e.templateId)!.hp).toBeLessThan(30); }
    // good armour is answered, ordinary armour is not
    expect(muster(30, [strong(6)], 7, BUILTIN_BESTIARY).edge.named).toBeGreaterThan(0); expect(muster(30, [plainHero(6)], 7, BUILTIN_BESTIARY).edge.named).toBe(0);
  });
  it('the measure: close to what the tier wants, harder within a level, more foes cost more', () => {
    expect(wantedPressure(26, 5)).toBeLessThan(wantedPressure(30, 5)); let sum = 0; for (const s of SEEDS) sum += muster(30, [strong(6)], s, BUILTIN_BESTIARY).pressure / wantedPressure(30, 6); expect(sum / SEEDS.length).toBeGreaterThan(0.75); expect(sum / SEEDS.length).toBeLessThan(1.35);
    const orc = statBlock({ enemyLibrary: [] }, 'orc')!; expect(pressure([orc, orc, orc], [plainHero(5)])).toBeGreaterThan(pressure([orc, orc], [plainHero(5)]));
  });
  it('people of rank wear a weapon and good things', () => {
    const b = withClass(statBlock({ enemyLibrary: [] }, 'hobgoblin')!, 'paladin', 5); for (const s of SEEDS) { const g = rollEnemyGear(b, 'x', s, 1, 1, true); expect(g.length).toBeGreaterThanOrEqual(3); expect(g.some((x) => x.item.equip?.kind === 'weapon')).toBe(true); expect(g.filter((x) => x.item.rarity !== 'normal').length).toBeGreaterThanOrEqual(2); }
  });
});
