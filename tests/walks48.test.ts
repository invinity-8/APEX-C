/** APEX 4.8 – the figure walks the way that was shown: no walls, no leaps, no running back and forth; and the way that draws an attack says so. */
import { describe, expect, it } from 'vitest';
import { pace, partOf, planWalk } from '../src/components/map/walks';
import { carefulWay, hexCentre, newHexScene, paintHexes } from '../src/campaign/hexScene';
import { emptyMap } from '../src/campaign/maps';
import { hexKey, hexesInRange, ORIGIN, type HexKey } from '../src/game/hex';

const keys = (...l: string[]) => l as HexKey[], none = () => { throw new Error('should not look for another way'); };
describe('one walk after the other', () => {
  it('takes exactly the noted way, and stops on it where the server stopped', () => {
    const way = { keys: keys('1,0', '1,1', '1,2', '2,2'), exact: true };
    expect(partOf(way, '0,0', '2,2')).toEqual(way.keys); expect(partOf(way, '1,1', '2,2')).toEqual(keys('1,2', '2,2')); expect(partOf(way, '0,0', '1,1')).toEqual(keys('1,0', '1,1')); expect(partOf(way, '0,0', '9,9')).toBeNull();
    expect(planWalk({ running: null, from: '0,0', to: '2,2', way, cheapest: none })).toEqual(way.keys);
    // on the way already: it only ends earlier, never runs on and back
    expect(planWalk({ running: { keys: keys('0,0', ...way.keys), next: 2 }, from: '2,2', to: '1,2', way, cheapest: none })).toEqual(keys('1,1', '1,2'));
  });
  it('a second way follows the first, in a fight and outside (4.11)', () => {
    const run = { keys: keys('0,0', '1,0', '2,0', '3,0'), next: 2 }, back = (a: HexKey, b: HexKey) => keys(`${a}>`, b);
    expect(planWalk({ running: run, from: '3,0', to: '4,0', way: { keys: keys('4,0'), exact: true }, cheapest: none })).toEqual(keys('2,0', '3,0', '4,0'));
    expect(planWalk({ running: run, from: '3,0', to: '2,-3', way: { keys: keys('9,9'), exact: false }, cheapest: back })).toEqual(keys('2,0', '3,0', '3,0>', '2,-3'));
    expect(planWalk({ running: run, from: '3,0', to: '2,0', cheapest: none })).toEqual(keys('2,0'));
  });
  it('a long walk is a little quicker, never a leap', () => { expect(pace(3)).toBe(260); expect(pace(12)).toBeLessThan(260); expect(pace(200)).toBe(135); });
});
describe('the way that draws an attack', () => {
  it('goes round where it can, and names who may strike where it cannot', () => {
    const plain = newHexScene(emptyMap('battle'), 'forest', 6, 3, 'battle'), map = { ...plain, hex: paintHexes(plain.hex!, hexesInRange(ORIGIN, 6).map(hexKey), 'grass') }, at = (q: number, r: number) => hexCentre(map, { q, r });
    const round = carefulWay(map, at(-3, 0), at(3, 0), {}, [{ ...at(0, 0), reachFt: 5, name: 'Orc' }], 60); expect(round.ok && !('risky' in round && round.risky)).toBe(true);
    const away = carefulWay(map, at(1, 0), at(4, 0), {}, [{ ...at(0, 0), reachFt: 5, name: 'Orc' }], 30); expect(away).toMatchObject({ ok: true, risky: true, strikes: [{ at: 0, names: ['Orc'] }] });
  });
});
