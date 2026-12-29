import { describe, expect, it } from 'vitest';
import { createDemoState } from '../src/data/demo';
import { executeCommand } from '../src/game/commands';
import { CURRENCY_IDS } from '../src/game/items/currency';
import { stripLegacy } from '../src/game/migrate';
import type { GameState } from '../src/game/types';

const P = { role: 'player' as const, tokenId: 'sinna' };
const transmute = (s: GameState, rev = s.tokens.sinna.currencyRev ?? 0) => executeCommand(s, P, { type: 'transmuteFragments', tokenId: 'sinna', sets: 1, currencyRev: rev, seed: 9 });
function fresh() {
  const s = createDemoState({ radius: 6, seed: 3 });
  s.tokens.sinna.currency = { fragment: 40 };
  s.tokens.sinna.currencyRev = 0;
  return s;
}

describe('APEX 3.4 – no Cube any more: every currency works for everybody', () => {
  it('transmutation needs only fragments', () => { expect(transmute(fresh()).ok).toBe(true); expect(CURRENCY_IDS).toEqual(['gold', 'seal', 'orb', 'augment', 'ascend', 'fragment', 'upheaval', 'perfection', 'tempering', 'cleansing', 'scrap', 'resin', 'herb', 'ember']); });
  it('old saves lose the cube and its levels; its fragments become Arcane Fragments', () => {
    const s = fresh(), t = s.tokens.sinna as unknown as Record<string, unknown> & { inventory: unknown[]; currency: Record<string, number> };
    Object.assign(t, { cubeAccess: true, cubeProgression: { level: 3 } }); t.currency = { fragment: 5, cubeFragment: 4 }; t.inventory.push({ id: 'cube', name: 'Cube', kind: 'misc', description: '', quantity: 1, baseId: 'apex-imperial-transmutation-cube' });
    expect(stripLegacy(s)).toBe(true); expect(t.currency).toEqual({ fragment: 9 }); expect('cubeProgression' in t).toBe(false); expect(s.tokens.sinna.inventory.some((i) => i.id === 'cube')).toBe(false); expect(stripLegacy(s)).toBe(false);
  });
});
