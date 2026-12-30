/** APEX 4.5: trading between heroes, resting heroes in the GM's hands, hands that hold what is in them. */
import { describe, expect, it } from 'vitest';
import { createDemoState } from '../src/data/demo';
import { executeCommand, type Command } from '../src/game/commands';
import { gearLook } from '../src/game/gearLook';
import { toBench } from '../src/game/heroes';
import { sideKey, tradeView } from '../src/game/trade';
import type { GameState } from '../src/game/types';
import { buildGmView, buildPlayerView } from '../src/game/visibility';
import { parseCommand } from '../src/server/validate';

const A = { role: 'player' as const, tokenId: 'sinna' }, B = { role: 'player' as const, tokenId: 'aster' };
const start = (): GameState => { const s = createDemoState({ radius: 8, seed: 1 }); s.tokens.sinna.inventory = [{ id: 'rope', name: 'Rope', quantity: 3 } as never, { id: 'ring', name: 'Ring', quantity: 1, bound: true } as never]; s.tokens.aster.inventory = [{ id: 'gem', name: 'Gem', quantity: 1 } as never]; s.tokens.sinna.currency = { gold: 10 }; s.tokens.aster.currency = { gold: 50 }; return s; };
const run = (s: GameState, who: typeof A, c: Command) => { const r = executeCommand(s, who, c); if (!r.ok) throw new Error(r.error); return r.state; };

describe('a trade', () => {
  it('both lay things down, both agree, everything changes hands at once', () => {
    let s = run(start(), A, { type: 'tradeOpen', tokenId: 'sinna', to: 'aster', tradeId: 't1' });
    expect(buildPlayerView(s, 'aster').trade).toMatchObject({ asked: true, with: { id: 'sinna' } });
    s = run(s, A, { type: 'tradeSet', tokenId: 'sinna', tradeId: 't1', items: [{ id: 'rope', n: 2 }], gold: 4 });
    s = run(s, B, { type: 'tradeSet', tokenId: 'aster', tradeId: 't1', items: [{ id: 'gem', n: 1 }], gold: 0 });
    const seen = sideKey(tradeView(s, 'aster')!.theirs); s = run(s, B, { type: 'tradeOk', tokenId: 'aster', tradeId: 't1', ok: true, seen });
    // a change takes both agreements back, and agreeing to what is gone does not count
    s = run(s, A, { type: 'tradeSet', tokenId: 'sinna', tradeId: 't1', items: [{ id: 'rope', n: 1 }], gold: 4 }); expect(tradeView(s, 'aster')!.mine.ok).toBe(false);
    expect(executeCommand(s, B, { type: 'tradeOk', tokenId: 'aster', tradeId: 't1', ok: true, seen }).ok).toBe(false);
    s = run(s, B, { type: 'tradeOk', tokenId: 'aster', tradeId: 't1', ok: true }); s = run(s, A, { type: 'tradeOk', tokenId: 'sinna', tradeId: 't1', ok: true });
    expect(s.trades).toEqual([]); expect(s.tokens.sinna.currency!.gold).toBe(6); expect(s.tokens.aster.currency!.gold).toBe(54);
    expect(s.tokens.sinna.inventory.map((i) => i.name).sort()).toEqual(['Gem', 'Ring', 'Rope']); expect(s.tokens.sinna.inventory.find((i) => i.id === 'rope')!.quantity).toBe(2); expect(s.tokens.aster.inventory.map((i) => i.name)).toEqual(['Rope']);
  });
  it('nothing bound, not more than there is, not in a fight, not for others', () => {
    const s = run(start(), A, { type: 'tradeOpen', tokenId: 'sinna', to: 'aster', tradeId: 't1' }), set = (items: Array<{ id: string; n: number }>, gold = 0) => executeCommand(s, A, { type: 'tradeSet', tokenId: 'sinna', tradeId: 't1', items, gold }).ok;
    expect(set([{ id: 'ring', n: 1 }])).toBe(false); expect(set([{ id: 'rope', n: 4 }])).toBe(false); expect(set([], 11)).toBe(false); expect(set([{ id: 'gem', n: 1 }])).toBe(false); expect(set([{ id: 'rope', n: 3 }], 10)).toBe(true);
    expect(executeCommand(s, B, { type: 'tradeSet', tokenId: 'sinna', tradeId: 't1', items: [], gold: 0 }).ok).toBe(false);
    const f = start(); f.sceneEncounters = { x: { id: 'e', status: 'active', participants: [{ id: 'pc-aster', tokenId: 'aster' }], turnIndex: 0 } } as never; expect(executeCommand(f, A, { type: 'tradeOpen', tokenId: 'sinna', to: 'aster', tradeId: 't2' }).ok).toBe(false);
    expect(parseCommand({ type: 'tradeSet', tokenId: 'sinna', tradeId: 't1', items: [{ id: 'rope', n: 0 }], gold: 0 }).ok).toBe(false); expect(parseCommand({ type: 'tradeSet', tokenId: 'sinna', tradeId: 't1', items: [{ id: 'rope', n: 1 }], gold: 0 }).ok).toBe(true);
    expect(run(s, B, { type: 'tradeEnd', tokenId: 'aster', tradeId: 't1' }).trades).toEqual([]);
  });
});
it('the GM sees and equips heroes that rest; players do not see them', () => {
  const s = start(); toBench(s, 'aster', 'jean'); expect(s.tokens.aster).toBeUndefined();
  expect(buildGmView(s).resting).toMatchObject([{ id: 'aster', owner: 'jean', details: { inventory: [{ id: 'gem' }] } }]); expect(buildPlayerView(s, 'sinna').resting).toBeUndefined();
  const n = run(s, { role: 'gm' } as never, { type: 'invAddItem', tokenId: 'aster', itemId: 'map', name: 'Map' } as Command); expect(n.tokens.aster).toBeUndefined(); expect(n.heroes!.bench!.aster.token.inventory.map((i) => i.name)).toEqual(['Gem', 'Map']);
  expect(executeCommand(s, A, { type: 'invMoveItem', tokenId: 'aster', itemId: 'gem', rev: 0, container: 'backpack' } as Command).ok).toBe(false);
});
it('a wand is a wand in either hand, an orb is no sword', () => {
  const w = (slot: 'main1' | 'off1', baseId: string) => gearLook(undefined, [{ slot, active: true, item: { name: 'x', baseId, equip: { kind: 'focus' } } }] as never);
  expect(w('off1', 'apex-wand').off).toBe('wand'); expect(w('main1', 'apex-wand').main).toBe('wand'); expect(w('main1', 'apex-crystal-orb').main).toBe('orb'); expect(w('off1', 'apex-crystal-orb').off).toBe('orb');
});
