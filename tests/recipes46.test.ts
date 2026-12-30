/** APEX 4.6: found recipes are shown to friends; the seal is cheaper at the rune table than straight from fragments. */
import { expect, it } from 'vitest';
import { createDemoState } from '../src/data/demo';
import { executeCommand, type Command } from '../src/game/commands';
import { bookOf, costOf, recipeById } from '../src/game/items/crafting';
import { DEFAULT_ITEM_RULES } from '../src/game/items/rules';
import { buildPlayerView } from '../src/game/visibility';
it('one recipe to one friend, the whole book to the party, nothing one does not know', () => {
  const s = createDemoState({ radius: 6, seed: 1 }); s.tokens.sinna.craft = { known: { seal: 12, torch: 3 }, empty: ['x'] }; s.tokens.elwin.craft = { known: { torch: 7 }, empty: [] };
  const go = (c: Record<string, unknown>, st = s, who = 'sinna') => executeCommand(st, { role: 'player', tokenId: who }, { type: 'craftShare', tokenId: 'sinna', ...c } as unknown as Command);
  const a = go({ recipe: 'seal', to: 'elwin' }); if (!a.ok) throw new Error(a.error); expect(bookOf(a.state.tokens.elwin).known).toEqual({ torch: 7, seal: 0 }); expect(bookOf(a.state.tokens.aster).known).toEqual({});
  const b = go({ recipe: 'all', to: 'party' }); if (!b.ok) throw new Error(b.error); expect(bookOf(b.state.tokens.elwin).known).toEqual({ torch: 7, seal: 0 }); expect(bookOf(b.state.tokens.aster).known).toEqual({ torch: 0, seal: 0 }); expect(bookOf(b.state.tokens.sinna).known.seal).toBe(12);
  expect(go({ recipe: 'arrow', to: 'party' }).ok).toBe(false); expect(go({ recipe: 'seal', to: 'elwin' }, s, 'elwin').ok).toBe(false); expect(go({ recipe: 'seal', to: 'nobody' }).ok).toBe(false);
});
it('the seal costs less at the table; a thrown hit die is in the view of its owner only', () => {
  expect(costOf(recipeById('seal')!, 0).fragment!).toBeLessThan(DEFAULT_ITEM_RULES.fragmentsPerSeal);
  const s = createDemoState({ radius: 6, seed: 1 }); s.heroes = { hp: { sinna: { level: 2, roll: 1 }, elwin: { level: 2, roll: 5 } } }; expect(buildPlayerView(s, 'sinna').hpRolls).toEqual({ sinna: { level: 2, roll: 1 } }); expect(buildPlayerView(s, 'aster').hpRolls).toBeUndefined();
});
