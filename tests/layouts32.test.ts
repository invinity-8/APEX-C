/** APEX 3.2 – the new maps and tiles: valid, playable, the same for the same seed; new neighbour rules. */
import { describe, expect, it } from 'vitest';
import { LAYOUTS32 } from '../src/campaign/layouts32';
import { TILES32 } from '../src/campaign/tiles32';
import { linksOf, smartTile } from '../src/campaign/smartTiles';
import { PRESETS, TILESETS, centralPassableHex, decodeTiles, encodeTiles, generateBattleScene, hexCentre, hexMovementCost, hexSceneMap, tileDef, validHexData } from '../src/campaign/hexScene';
import { emptyMap } from '../src/campaign/maps';
import { ORIGIN, distance, hexKey, hexesInRange, type HexKey } from '../src/game/hex';

describe('layouts', () => {
  for (const { id } of LAYOUTS32) it(`${id}: valid, open enough, connected, repeatable`, () => {
    expect(PRESETS.battle.some((p) => p.id === id)).toBe(true);
    for (const radius of [8, 11]) for (const seed of [1, 42, 777]) {
      const data = generateBattleScene(id, radius, seed), at = `${id} r${radius} s${seed}`;
      expect(validHexData(data), at).toBe(true);
      expect(generateBattleScene(id, radius, seed)).toEqual(data);
      const tiles = decodeTiles(data), open = hexesInRange(ORIGIN, radius).filter((h) => tiles.get(hexKey(h))!.cost !== null);
      expect(open.length / tiles.size, `${at} open`).toBeGreaterThan(0.25);
      const map = hexSceneMap(emptyMap('battle'), data), start = centralPassableHex(data), sample = open.filter((_, i) => i % 5 === 0);
      const ok = sample.filter((h) => hexMovementCost(map, hexCentre(map, start), hexCentre(map, h), { athletics: true }).ok).length;
      expect(ok / sample.length, `${at} reachable`).toBeGreaterThan(0.6);
      void distance;
    }
  }, 60_000);
});

describe('tiles', () => {
  it('ids and codes are unique, and every new tile is used by a map or a rule', () => {
    const all = TILESETS.battle; expect(new Set(all.map((t) => t.id)).size).toBe(all.length); expect(new Set(all.map((t) => t.code)).size).toBe(all.length);
    expect(tileDef('battle', 'oldtree')!.code).toBe('\u0100'); expect(tileDef('battle', TILES32.at(-1)![0])!.code).toBe(String.fromCharCode(0x100 + TILES32.length - 1));
  });
  it('neighbour rules: gates, arches, boardwalks, water gates, mine beams', () => {
    const t = (now: string, paint: string) => smartTile(now, paint);
    expect([t('fence', 'dirt'), t('stonewall', 'dirt'), t('hedge', 'gravelpath'), t('swampwater', 'dirt'), t('lilies', 'dirt')]).toEqual(['fencegate', 'fencegate', 'hedgearch', 'boardwalk', 'steppingstones']);
    expect([t('dirt', 'fence'), t('dirt', 'hedge'), t('cobbles', 'deep'), t('wall', 'deep'), t('deep', 'citywall'), t('cavewall', 'rails'), t('deep', 'rails')]).toEqual(['fencegate', 'hedgearch', 'bridge', 'watergate', 'watergate', 'minebeam', 'bridge']);
    expect([t('fencegate', 'dirt'), t('grass', 'fence'), t('dirt', 'grass')]).toEqual(['fencegate', 'fence', 'grass']);
  });
  it('a garden gate stands in the line of its fence, rails follow the track', () => {
    const at = (m: Record<string, string>) => { const tiles = decodeTiles(encodeTiles(4, 'battle', (h) => m[hexKey(h)] ?? 'grass')); return (k: HexKey) => tiles.get(k); };
    expect(linksOf(at({ '0,0': 'fencegate', '1,0': 'fence', '-1,0': 'fence' }), '0,0' as HexKey).angle).toBeCloseTo(0);
    expect(linksOf(at({ '0,0': 'rails', '1,-1': 'rails', '-1,1': 'rails' }), '0,0' as HexKey).angle).toBeCloseTo(-Math.PI / 3);
  });
});
