import { describe, expect, it } from 'vitest';
import { share } from '../src/state/share';
import { missing } from '../src/state/blink';
import { actionNotes, actionsRunning, beginAction, dismissAction, endAction, sceneActionLabel } from '../src/state/actionFeed';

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
  it('says nothing when it worked, and only what has to be read when it did not', () => {
    endAction(beginAction('Move'), true, 'Moved 30 ft.'); endAction(beginAction('Equip item'), true); expect(actionNotes()).toEqual([]); expect(actionsRunning()).toBe(0);
    endAction(beginAction('Attack'), false, 'The action is already used.'); expect(actionNotes()).toEqual([]);
    expect(missing('It is not your turn.')).toBe('turn'); expect(missing('40 ft – only 10 ft of movement left')).toBe('move'); expect(missing('Out of reach.')).toBeNull();
    endAction(beginAction('Take a closer look'), true, 'Fresh tracks.'); expect(actionNotes().at(-1)).toMatchObject({ state: 'info', text: 'Fresh tracks.' }); dismissAction(actionNotes().at(-1)!.id);
    const id = beginAction('Attack');
    endAction(id, false, 'Out of reach.');
    expect(actionNotes().at(-1)).toMatchObject({ label: 'Attack', state: 'failed', text: 'Out of reach.' });
    dismissAction(actionNotes().at(-1)!.id);
    expect(actionNotes().some((n) => n.id === id)).toBe(false);
  });
  it('automatic steps stay quiet', () => { expect(sceneActionLabel({ action: 'aiStep' })).toBeNull(); expect(sceneActionLabel({ action: 'standard', act: 'dash' })).toBe('Dash'); });
});
