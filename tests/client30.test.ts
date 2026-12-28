import { describe, expect, it } from 'vitest';
import { remember } from '../src/state/lastSeen';
import { attackIcon, combatStatus } from '../src/components/combatStatus';
import { linksOf, smartPaint, smartTile } from '../src/campaign/smartTiles';
import { decodeTiles, encodeTiles, heightLookup, hexCentre, setHeights } from '../src/campaign/hexScene';
import { ORIGIN, hexKey, hexesInRange } from '../src/game/hex';
import { pcInteraction, type PcInteractionInput } from '../src/components/pcInteraction';
import type { SceneSnapshot } from '../src/server/sceneRuntime';

const hex = encodeTiles(4, 'battle', () => 'grass');
const map = { width: 1200, height: 1200, hex, unitsPerCell: 5, unit: 'feet', nodes: [] } as never;
const at = (q: number, r: number) => hexCentre(map, { q, r });
const n = hexesInRange(ORIGIN, 4).length;
const snap = (over: Record<string, unknown>) => ({ kind: 'scene', assignmentRevision: 1, scene: { id: 's1', category: 'battle', map }, fog: 'v'.repeat(n), figures: [], ...over }) as unknown as SceneSnapshot;
const orc = { kind: 'enemy', id: 'orc', name: 'Orc', color: '#333', side: 'hostile', condition: 'healthy', ...at(2, 0) };

describe('last seen figures', () => {
  const alive = new Set(['npc-orc']);
  it('keeps a creature that vanished at its last known place, for three rounds', () => {
    const a = remember(null, snap({ figures: [orc] }), 'f', 1, alive);
    expect(a.ghosts).toEqual([]);
    const b = remember(a.memory, snap({}), 'f', 2, alive);
    expect(b.ghosts.map((g) => [g.figure.id, g.figure.x, g.round])).toEqual([['orc', at(2, 0).x, 1]]);
    expect(remember(b.memory, snap({}), 'f', 5, alive).ghosts).toEqual([]);
  });
  it('forgets the dead, those who left the fight, and other scenes', () => {
    const a = remember(null, snap({ figures: [orc] }), 'f', 1, alive).memory;
    expect(remember(a, snap({}), 'f', 1, new Set()).ghosts).toEqual([]);
    expect(remember(a, snap({ scene: { id: 's2', category: 'battle', map } }), 'f', 1, alive).ghosts).toEqual([]);
    const down = remember(a, snap({ figures: [{ ...orc, condition: 'down' }] }), 'f', 1, alive).memory;
    expect(remember(down, snap({}), 'f', 1, alive).ghosts).toEqual([]);
  });
  it('outside a fight an empty, visible place clears the memory', () => {
    const a = remember(null, snap({ figures: [orc] }), null, 0, null).memory;
    expect(remember(a, snap({}), null, 0, null).ghosts).toEqual([]);
    expect(remember(a, snap({ fog: 'e'.repeat(n) }), null, 0, null).ghosts).toHaveLength(1);
  });
});

describe('smart tiles', () => {
  it('a path through a wall is a door, over water a bridge – and the other way round', () => {
    expect([smartTile('wall', 'dirt'), smartTile('citywall', 'cobbles'), smartTile('deep', 'dirt'), smartTile('dirt', 'wall'), smartTile('grass', 'wall'), smartTile('door', 'dirt'), smartTile('fence', 'dirt')]).toEqual(['door', 'gate', 'bridge', 'door', 'wall', 'door', 'fencegate']);
  });
  it('the door knows the line of its wall, the bridge the way', () => {
    let d = hex;
    for (const r of [-2, -1, 0, 1, 2]) d = smartPaint(d, [hexKey({ q: 0, r })], 'wall');
    d = smartPaint(d, ['-1,0', '0,0', '1,0'], 'dirt');
    const tiles = decodeTiles(d);
    expect(tiles.get('0,0')!.id).toBe('door');
    const { links, angle } = linksOf((k) => tiles.get(k), '0,0');
    expect(links).toEqual([2, 5]);
    expect(Math.abs(Math.tan(angle!) - Math.tan(Math.PI / 3))).toBeLessThan(1e-6);
    let w = smartPaint(hex, ['0,0'], 'deep'); w = smartPaint(w, ['-1,0', '0,0', '1,0'], 'dirt');
    const t2 = decodeTiles(w);
    expect(t2.get('0,0')!.id).toBe('bridge');
    expect(linksOf((k) => t2.get(k), '0,0').angle).toBeCloseTo(0);
  });
  it('a path climbs a cliff step by step', () => {
    let d = setHeights(hex, ['1,0', '2,0', '3,0'], () => 3);
    for (const q of [-1, 0, 1, 2, 3]) d = smartPaint(d, [hexKey({ q, r: 0 })], 'dirt');
    const h = heightLookup({ hex: d });
    expect([0, 1, 2, 3].map((q) => h(hexKey({ q, r: 0 })))).toEqual([0, 1, 2, 3]);
  });
  it('unknown neighbours are never used (nothing hidden shows)', () => {
    expect(linksOf((k) => (k === '0,0' ? { id: 'door', cost: 1 } : undefined), '0,0')).toEqual({ links: [], angle: null });
  });
});

describe('combat status and symbols', () => {
  const enc = { id: 'e', status: 'active', round: 1, turnIndex: 0, turnSerial: 1, participants: [{ id: 'pc-a', tokenId: 'a', name: 'Aria', initiative: 12 }, { id: 'npc-o', name: 'Orc', initiative: 5 }] } as never;
  it('says whose turn it is and what is left', () => {
    expect(combatStatus({ encounter: enc, actor: 'pc-a', myTurn: true, free: false, pending: false, moveLeft: 25 }).text).toBe('Your turn – left: 25 ft, action, bonus action');
    expect(combatStatus({ encounter: enc, actor: 'npc-o', myTurn: false, free: false, pending: false, moveLeft: 0 }).text).toBe('Waiting for Aria');
    expect(combatStatus({ encounter: null, actor: 'pc-a', myTurn: false, free: true, pending: false, moveLeft: 0 }).tone).toBe('free');
  });
  it('tells one hand, two hands, throwing and shooting apart', () => {
    const kinds = [['Spear', '5 ft'], ['Spear (two-handed)', '5 ft'], ['Spear (throw)', '20/60 ft'], ['Longbow', '150/600 ft']].map(([name, range]) => attackIcon({ name, range, notes: '' }).icon);
    expect(new Set(kinds).size).toBe(4);
  });
});

describe('picking up from the map', () => {
  const setup = (over: Record<string, unknown> = {}) => {
    const log: unknown[] = [];
    const input = { snapshot: snap({ motion: { tokens: [{ tokenId: 'a', ...at(0, 0) }] }, items: [{ id: 'g1', name: 'Spear', ...at(2, 0), mine: true }], ...over }), tokenId: 'a', name: 'Aria', sheet: null, attacks: [], acting: true, canMove: true, remaining: 30, ready: null, setReady: () => {}, setSpellTargets: () => {}, act: async (x: unknown) => { log.push(x); return true; }, move: async (x: number) => { log.push(['move', Math.round(x)]); return true; }, openTargetMenu: () => log.push('menu'), notify: () => {} } as unknown as PcInteractionInput;
    return { log, it: pcInteraction(input) };
  };
  it('walks there and takes it', async () => {
    const { log, it: i } = setup();
    expect(i.intentAt!('2,0')).toMatchObject({ label: 'Walk 10 ft and pick up Spear' });
    i.onHexContext!('2,0', at(2, 0)); await new Promise((r) => setTimeout(r));
    expect(log).toEqual([['move', Math.round(at(2, 0).x)], { action: 'pickup', tokenId: 'a', itemId: 'g1' }]);
  });
  it('a fallen enemy on the spear does not block the click', async () => {
    const { log, it: i } = setup({ figures: [{ ...orc, condition: 'down' }] });
    i.onTokenContext!('orc'); await new Promise((r) => setTimeout(r));
    expect(log).toHaveLength(2);
  });
});
