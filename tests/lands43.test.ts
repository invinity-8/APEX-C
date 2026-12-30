import { describe, expect, it } from 'vitest';
import { BIOMES } from '../src/campaign/biomes';
import { TILESETS, decodeTiles } from '../src/campaign/hexScene';
import { SITUATIONS, buildSituation } from '../src/campaign/situations';
import { TILES43 } from '../src/campaign/tiles43';
import { RECIPES43 } from '../src/components/map/props43';
import { distance, hexKey, neighbors, ORIGIN, parseKey } from '../src/game/hex';

const known = new Map(TILESETS.battle.map((t) => [t.id, t]));
const NEW = ['wokengate', 'hallofnames', 'forbiddenbook', 'beaconhill', 'tuskcamp', 'wreck', 'smallfolk', 'stormthewall', 'titanhead', 'firefalls'];

describe('APEX 4.3 – lands, landmarks and scenarios', () => {
  it('every landmark has a model, every land uses known tiles only', () => {
    for (const t of TILES43) expect(RECIPES43[t[0]], t[0]).toBeTypeOf('function');
    for (const b of BIOMES) for (const l of Object.values(b.tiles)) for (const t of l) expect(known.has(t), `${b.id}: ${t}`).toBe(true);
  });
  it('the party can walk to the others in every new scenario, on small and large maps', () => {
    const bad: string[] = [];
    for (const id of NEW) {
      expect(SITUATIONS.some((s) => s.id === id), id).toBe(true);
      for (const biome of ['meadow', 'mistfen', 'bonewaste']) for (const r of [11, 16, 22]) for (const seed of [1, 7, 23]) {
        const plan = buildSituation(id, biome, r, seed)!, tiles = decodeTiles(plan.hex), open = (k: string) => { const t = tiles.get(k); return !!t && t.cost !== null; };
        expect(distance(plan.start, ORIGIN)).toBeLessThanOrEqual(r);
        const seen = new Set([hexKey(plan.start)]), q = [...seen]; while (q.length) for (const n of neighbors(parseKey(q.pop()!)).map(hexKey)) if (!seen.has(n) && open(n)) { seen.add(n); q.push(n); }
        for (const f of plan.foes) if (!seen.has(hexKey(f)) && !neighbors(f).some((n) => seen.has(hexKey(n)))) bad.push(`${id} ${biome} r${r} s${seed} foe ${hexKey(f)}`);
        if (!plan.foes.length) bad.push(`${id} without anybody`);
      }
    }
    expect(bad).toEqual([]);
  });
});
