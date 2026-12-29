/** APEX 3.3 – over obstacles, up trees and walls: Athletics, risk of falling. */
import { describe, expect, it } from 'vitest';
import { chanceOf, checkText, climbDc, climbFt, modeFor, riskOf, sized, vaultable, wayText } from '../src/campaign/climbing';
import { TILESETS, encodeTiles, hexCentre, hexMovementCost, hexSceneMap, pathChecks } from '../src/campaign/hexScene';
import { emptyMap } from '../src/campaign/maps';
import { planAltitude, rollPathChecks } from '../src/server/sceneTurns';
import { battleSetup, fighter, STEP } from './battleSetup';
import { hexKey } from '../src/game/hex';

const field = (tiles: Record<string, string>) => hexSceneMap(emptyMap('battle'), encodeTiles(8, 'battle', (h) => tiles[hexKey(h)] ?? 'grass'));
const at = (m: ReturnType<typeof field>, q: number, r = 0) => hexCentre(m, { q, r });
const row = (id: string, q: number) => Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`${q},${i - 8}`, id]));

describe('over low obstacles', () => {
  const m = field(row('barrels', 2));
  it('a way over the barrels takes a check; round them if that is shorter; never two in a row, never stay on them', () => {
    const r = hexMovementCost(m, at(m, 0), at(m, 4), { athletics: true }); expect(r.ok).toBe(true); if (!r.ok) return;
    const c = pathChecks(m, r.path, { q: 0, r: 0 }, { athletics: true }); expect(c).toEqual([{ at: 1, kind: 'vault', dc: 10, ft: 5, tile: 'barrels', label: 'Barrels' }]);
    expect(r.cost).toBe(30); expect(hexMovementCost(m, at(m, 0), at(m, 4)).ok).toBe(false); // without Athletics (the AI): no way
    const one = field({ '2,0': 'barrels' }), round = hexMovementCost(one, at(one, 0), at(one, 4), { athletics: true }); expect(round.ok && pathChecks(one, round.path, { q: 0, r: 0 }, { athletics: true })).toEqual([]);
    const two = field({ ...row('barrels', 2), ...row('barrels', 3) }); expect(hexMovementCost(two, at(two, 0), at(two, 5), { athletics: true }).ok).toBe(false);
    expect(hexMovementCost(m, at(m, 0), at(m, 2), { athletics: true }).ok).toBe(false);
  });
  it('walls, fires and pits are no obstacles to vault', () => {
    for (const id of ['wall', 'campfire', 'portcullis', 'lava', 'pit', 'statue', 'cottage']) expect(vaultable(TILESETS.battle.find((t) => t.id === id)), id).toBe(false);
    for (const id of ['boulder', 'crates', 'fence', 'counter', 'window']) expect(vaultable(TILESETS.battle.find((t) => t.id === id)), id).toBe(true);
  });
});

describe('up a tree', () => {
  const m = field({ '3,0': 'tree', '0,3': 'wall' });
  it('the aim height leads up to the top at most; every foot costs one more; the risk is said before', () => {
    const w = modeFor({ athletics: true }, '3,0', 'tree', 15); expect(w).toEqual({ mode: { athletics: true, into: '3,0', rise: 15 }, extraFt: 30 });
    expect(modeFor({ athletics: true }, '3,0', 'tree', 90).mode.rise).toBe(climbFt('tree')); expect(modeFor({ athletics: true }, '2,0', 'grass', 15).mode.into).toBeUndefined();
    const r = hexMovementCost(m, at(m, 0), at(m, 3), w.mode); expect(r.ok && r.cost).toBe(15); if (!r.ok) return;
    const [c] = pathChecks(m, r.path, { q: 0, r: 0 }, w.mode) as Exclude<ReturnType<typeof pathChecks>, string>;
    expect(c).toMatchObject({ at: 2, kind: 'climb', dc: 10, ft: 15, tile: 'tree' }); expect(riskOf(c)).toBe('1d6'); expect(riskOf({ ...c, ft: 20 })).toBe('2d6'); expect(riskOf({ ...c, ft: 5 })).toBeNull();
    expect(checkText(c, 5)).toBe('climb 15 ft: Athletics DC 10 (80 %) – risk 1d6 damage when falling'); expect(chanceOf(10, 20)).toBe(100); expect(climbDc('wall')).toBe(15);
    expect(wayText([], [20])).toContain('2d6 falling damage');
  });
  it('the server plans the same: feet, climbing down, nothing to climb on grass', () => {
    const speeds = { fly: 0, climb: 0 };
    expect(planAltitude(m, at(m, 0), at(m, 3), 0, 15, speeds)).toMatchObject({ to: 15, verticalFt: 30, mode: { into: '3,0', rise: 15 } });
    expect(planAltitude(m, at(m, 0), at(m, 3), 0, 15, { fly: 0, climb: 30 })).toMatchObject({ to: 15, verticalFt: 15 });
    expect(planAltitude(m, at(m, 3), at(m, 1), 15, undefined, speeds)).toMatchObject({ from: 15, to: 0, verticalFt: 30 });
    expect(typeof planAltitude(m, at(m, 0), at(m, 1), 0, 15, speeds)).toBe('string');
    expect(planAltitude(m, at(m, 0), at(m, 1), 0, 15, { fly: 60, climb: 0 })).toMatchObject({ to: 15, mode: { fly: true } });
  });
  it('a clear miss slips and falls, a near one only stays down', () => {
    const c = [{ at: 2, kind: 'climb' as const, dc: 10, ft: 20 }];
    expect(rollPathChecks(c, -100, 'Ayla')).toMatchObject({ stop: 2, slip: 20 }); expect(rollPathChecks(c, 100, 'Ayla')).toMatchObject({ stop: null });
    expect(rollPathChecks([{ at: 1, kind: 'vault', dc: 10, ft: 5, label: 'Fence' }], -100, 'Ayla')).toMatchObject({ stop: 1 });
  });
  it('young trees and giants', () => { expect(sized('tree', 0.05)).toBe('youngtree'); expect(sized('pine', 0.99)).toBe('giantpine'); expect(sized('tree', 0.5)).toBe('tree'); expect(sized('bush', 0.99)).toBe('bush'); });
});

describe('API', () => {
  it('a strong character climbs a tree, sits in it, and comes down again; a clumsy one falls', async () => {
    const b = await battleSetup('c0000000-0000-4000-8000-000000000341', (m) => m);
    await b.turn({ action: 'endInitiative' }, 'gm');
    const me = await b.place(), map = (await b.view()).scene!.map, dir = me.x > map.width / 2 ? -1 : 1;
    // plant a tree two hexes away in the published map
    const row0 = (b.repo as unknown as { sceneRows: Array<{ id: string; published_metadata: { hex: { terrain: string; radius: number } } }> }).sceneRows.find((r) => r.id === b.scene.id)!;
    const { paintHexes, hexAt } = await import('../src/campaign/hexScene'); const goal = { x: me.x + dir * 2 * STEP, y: me.y };
    row0.published_metadata.hex = paintHexes(row0.published_metadata.hex as never, [hexKey(hexAt(map as never, goal))], 'tree') as never;
    await b.saveSheet({ ...fighter(), skills: [{ id: 'a', name: 'Athletics', value: '+60', fixed: true }] } as never);
    expect((await b.move(goal.x, goal.y)).status).toBe(422);
    const up = await b.move(goal.x, goal.y, { alt: 40 }); expect(up.status, JSON.stringify(up.body)).toBe(200); expect(JSON.stringify(up.body)).toContain('climbs 20 ft');
    expect(b.st().sceneAltitude?.[b.scene.id]?.[`pc-${b.hero}`]?.ft).toBe(20);
    const down = await b.move(me.x, me.y); expect(down.status, JSON.stringify(down.body)).toBe(200); expect(b.st().sceneAltitude?.[b.scene.id]?.[`pc-${b.hero}`]).toBeUndefined();
    await b.saveSheet({ ...fighter(), skills: [{ id: 'a', name: 'Athletics', value: '-60', fixed: true }] } as never);
    const slip = await b.move(goal.x, goal.y, { alt: 20 }); expect(slip.status).toBe(200); expect(JSON.stringify(slip.body)).toMatch(/slips and falls.*falls 20 ft/);
    expect(b.st().sceneAltitude?.[b.scene.id]?.[`pc-${b.hero}`]).toBeUndefined(); expect(hexKey(hexAt(map as never, await b.place()))).not.toBe(hexKey(hexAt(map as never, goal)));
  });
});
