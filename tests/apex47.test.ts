import { describe, expect, it } from 'vitest';
import { hexesInRange, hexKey, ORIGIN } from '../src/game/hex';
import { decodeTiles, newHexScene, passable, hexAt, hexReach } from '../src/campaign/hexScene';
import { emptyMap } from '../src/campaign/maps';
import { guardianLair } from '../src/server/obelisk';
import { GUARDIANS } from '../src/game/obeliskBosses';
import { gearLook } from '../src/game/gearLook';
import { itemValue } from '../src/game/items/merchant';
import { uniqueItem } from '../src/game/items/loot';
import { bonusPool, raceBonuses } from '../src/game/characterBuild';
import type { RulesCore } from '../src/game/rules5e';

describe('Personal heroes and trials', () => {
  it('uses the entire ancestry budget without stacking on fixed bonuses', () => {
    const core = { races: [{ slug: 'dwarf', bonuses: [{ ability: 'con', bonus: 2 }] },
      { slug: 'human', bonuses: ['str','dex','con','int','wis','cha'].map(ability => ({ ability, bonus: 1 })) }],
      subraces: [{ slug: 'hill', raceSlug: 'dwarf', bonuses: [{ ability: 'wis', bonus: 1 }] }] } as unknown as RulesCore;
    expect(bonusPool(core, 'dwarf','hill')).toBe(3);
    expect(raceBonuses(core, { race: 'dwarf', subrace: 'hill', extra: { int: 2, cha: 1 } })).toMatchObject({ int: 2, cha: 1, con: 0, wis: 0 });
    expect(bonusPool(core, 'human', null)).toBe(6);
    expect(bonusPool(core, 'human', 'variant')).toBe(2);
    const assigned = raceBonuses(core, { race: 'human', subrace: null, extra: { str: 3, con: 2, dex: 2, cha: 2 } });
    expect(assigned.str).toBe(2);
    expect(Object.values(assigned).reduce((a,b) => a+b,0)).toBe(6);
  });
  it('recognises both trident hands and values the gauntlets', () => {
    const item = { name: 'Trident', baseId: 'srd-trident' };
    expect(gearLook(undefined, [{ slot: 'off1', item }]).off).toBe('trident');
    expect(gearLook(undefined, [{ slot: 'main1', item }]).main).toBe('trident');
    expect(itemValue(uniqueItem('test', 'art-gauntlets-of-ogre-power', 1)!)).toBe(375);
  });
  for (const g of GUARDIANS) it(`keeps ${g.name} reachable and tile probes equivalent`, () => {
    const map = newHexScene(emptyMap('battle'), g.land, 16, 12345, 'battle');
    const tiles = decodeTiles(map.hex!);
    for (const h of hexesInRange(ORIGIN, 17)) {
      const t = tiles.get(hexKey(h));
      expect(passable(map, h)).toBe(!!t && t.cost !== null);
    }
    const den = guardianLair(map, g.id)!;
    expect(den).toBeTruthy();
    expect(hexReach(den.map, map.nodes.find(n => n.kind === 'spawn')!, 5000).has(hexKey(hexAt(den.map, den.at)))).toBe(true);
  });
});
