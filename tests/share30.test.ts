import { describe, expect, it } from 'vitest';
import { share } from '../src/state/share';
import { actionNotes, beginAction, dismissAction, endAction, sceneActionLabel } from '../src/state/actionFeed';

describe('structural sharing', () => {
  it('keeps unchanged branches, replaces changed ones', () => {
    const a = { map: { hex: { terrain: 'GGG', cells: [1, 2] } }, tokens: [{ id: 'a', x: 1 }, { id: 'b', x: 2 }] };
    const b = JSON.parse(JSON.stringify(a)) as typeof a;
    expect(share(a, b)).toBe(a);
    b.tokens[1].x = 3;
    const c = share(a, b);
    expect(c).toEqual(b);
    expect(c.map).toBe(a.map);
    expect(c.tokens[0]).toBe(a.tokens[0]);
    expect(c.tokens).not.toBe(a.tokens);
  });
  it('notices removed and added keys and items, null and arrays', () => {
    expect(share({ a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 });
    expect(share({ a: 1 }, { a: 1, b: undefined })).toEqual({ a: 1, b: undefined });
    expect(share([1, 2], [1])).toEqual([1]);
    expect(share([1], { 0: 1 })).toEqual({ 0: 1 });
    expect(share({ a: {} }, { a: null })).toEqual({ a: null });
  });
});

describe('action feed', () => {
  it('shows an action at once and then its outcome', () => {
    const id = beginAction('Attack');
    expect(actionNotes().at(-1)).toMatchObject({ label: 'Attack', state: 'sending' });
    endAction(id, false, 'Out of reach.');
    expect(actionNotes().at(-1)).toMatchObject({ id, state: 'failed', text: 'Out of reach.' });
    dismissAction(id);
    expect(actionNotes().some((n) => n.id === id)).toBe(false);
  });
  it('automatic steps stay quiet', () => { expect(sceneActionLabel({ action: 'aiStep' })).toBeNull(); expect(sceneActionLabel({ action: 'standard', act: 'dash' })).toBe('Dash'); });
});
