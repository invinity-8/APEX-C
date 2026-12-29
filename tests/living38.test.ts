/** APEX 3.8 – random encounters and the Obelisk use the lands, “What happens” and enemy groups of the editor. */
import { describe, expect, it } from 'vitest';
import { bestiary, findBlock } from '../src/game/bestiary';
import { livingMap, proposeLiving } from '../src/game/living';
import { crXp } from '../src/game/encounters';
import { obeliskLiving } from '../src/game/obelisk';
import { SITUATIONS } from '../src/campaign/situations';
import { emptyMap } from '../src/campaign/maps';
import { hexAt, passable } from '../src/campaign/hexScene';
const blocks = bestiary({}), base = { biome: 'any', sit: 'any', group: 'any', difficulty: 'hard' as const, partySize: 4, partyLevel: 5, blocks };
describe('living encounters', () => {
  it('fit the budget at every level, use many lands and bands, few of them with a class', () => {
    const lands = new Set<string>(), sits = new Set<string>(), bands = new Set<string>(), off: string[] = [];
    for (let seed = 1; seed <= 60; seed++) for (const partyLevel of [1, 3, 5, 9, 14]) {
      const p = proposeLiving({ ...base, seed, partyLevel }); expect(p.entries.length).toBeGreaterThan(0); expect(p.entries.length).toBeLessThanOrEqual(14); lands.add(p.biome); sits.add(p.sit); p.groups.forEach((g) => bands.add(g));
      const k = p.rating.adjusted / p.budget; if (k > 1.12 || k < 0.45) off.push(`${p.name} L${partyLevel}: ${k.toFixed(2)} ${p.entries.map((e) => e.name)}`);
      for (const e of p.entries) expect(findBlock(blocks, e.templateId), e.templateId).toBeTruthy();
    }
    expect(off.length, off.slice(0, 12).join('\n')).toBeLessThan(30); expect(lands.size).toBeGreaterThan(20); expect(sits.size).toBeGreaterThan(22); expect(bands.size).toBeGreaterThan(18); expect(proposeLiving({ ...base, seed: 7 })).toEqual(proposeLiving({ ...base, seed: 7 }));
  });
  it('what the GM chose stays: land, happening, band', () => {
    const p = proposeLiving({ ...base, biome: 'snow', sit: 'magetower', group: 'g-hobgoblins', seed: 3 }); expect(p).toMatchObject({ biome: 'snow', sit: 'magetower', groups: ['g-hobgoblins'] }); expect(p.entries.every((e) => /hobgoblin/.test(e.templateId))).toBe(true);
    expect(SITUATIONS.find((s) => s.id === proposeLiving({ ...base, group: 'g-dragon-lair', seed: 5 }).sit)!.group).toBe('g-dragon-lair');
  });
  it('the map has its arrival, places for the enemies and the colours of the land', () => {
    for (const [sit, biome] of [['magetower', 'fire'], ['brokenfort', 'air'], ['harbour', 'coast']]) { const m = livingMap(emptyMap('battle'), { sit, biome, radius: 14 }, 5)!; expect(m.spots.length).toBeGreaterThan(0); expect(m.map.craft).toBeTruthy(); expect(passable(m.map, hexAt(m.map, m.map.nodes[0]))).toBe(true); }
  });
  it('every creature of the library is worth something: a lich is no trifle', () => { for (const b of blocks) if (b.cr !== '0') expect(crXp(b.cr), `${b.id} CR ${b.cr}`).toBeGreaterThan(0); });
  it('the Obelisk grows with its tiers and never far over the budget', () => {
    for (const t of [1, 2, 4, 9, 20, 45, 80, 150]) for (const seed of [1, 77, 4242]) { const p = obeliskLiving(t, 1, seed, blocks); expect(p.entries.length).toBeGreaterThan(0); expect(p.rating.adjusted, `${t}/${seed} ${p.entries.map((e) => e.name)}`).toBeLessThanOrEqual(Math.max(50, p.budget * 1.2)); }
    expect(obeliskLiving(150, 1, 9, blocks).rating.adjusted).toBeGreaterThan(12000);
  });
});
