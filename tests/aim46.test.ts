/** APEX 4.6: a shot without a line of sight is refused before it is sent, by the server's own rule; hits and misses sound different. */
import { expect, it } from 'vitest';
import { cuesOf } from '../src/audio/sound';
import { aimProblem } from '../src/campaign/aim';
import { encodeTiles, hexCentre, hexSceneMap } from '../src/campaign/hexScene';
import { emptyMap } from '../src/campaign/maps';
it('near and seen is fine; behind a wall or too far is told', () => {
  const map = hexSceneMap(emptyMap('battle'), encodeTiles(8, 'battle', (h) => (h.q === 3 ? 'wall' : 'grass'))), at = (q: number, r: number) => hexCentre(map, { q, r });
  const orc = (q: number, r: number) => [{ id: 'orc', kind: 'enemy' as const, name: 'Orc', ...at(q, r) }], ask = (q: number, r: number, ft: number) => aimProblem(map, at(0, 0), [{ kind: 'npc', id: 'orc' }], orc(q, r), 'elwin', 'Fire Bolt', ft);
  expect(ask(2, 0, 120)).toBeNull(); expect(ask(6, -3, 120)).toMatch(/No line of sight/); expect(ask(-6, 0, 20)).toMatch(/30 ft away/); expect(ask(6, -3, 5)).toBeNull();
});
it('every way to fight sounds different when it lands and when it does not', () => {
  for (const f of [{ element: 'physical', label: 'Longsword' }, { element: 'physical', label: 'Maul' }, { element: 'physical', label: 'Shortbow', ranged: true }, { element: 'physical', label: 'Bite' }, { element: 'fire', label: 'Fire Bolt', ranged: true }, { element: 'physical', label: 'Odd thing' }]) {
    const hit = cuesOf({ ...f, kind: 'hit' }).map((x) => x.s), miss = cuesOf({ ...f, kind: 'miss' }).map((x) => x.s), save = cuesOf({ ...f, kind: 'resist' }).map((x) => x.s), crit = cuesOf({ ...f, kind: 'crit' }).map((x) => x.s);
    expect(hit).not.toEqual(miss); expect(save).toEqual(['ward']); expect(crit).toEqual([...hit, 'crit']); expect(miss.some((s) => ['whiff', 'parry', 'whizz', 'snap', 'fizzle'].includes(s))).toBe(true); expect(miss).not.toContain('thud');
  }
});
