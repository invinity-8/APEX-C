/** APEX 4.6: only differences travel, one database answer serves a whole request, and a slow question is asked twice. */
import { beforeEach, describe, expect, it } from 'vitest';
import { applyPatch, diffOf } from '../src/state/delta';
import { forgetHeld, holds, twice, unpack } from '../src/online/api';
import { forgetViews, packView } from '../src/server/viewDelta';
import { withRequestCache } from '../src/server/requestCache';
import type { Repo, WarmBundle } from '../src/server/repo';

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const way = (a: unknown, b: unknown) => { const p = json(diffOf(json(a), json(b))); expect(applyPatch(json(a), p)).toEqual(json(b)); return JSON.stringify(p).length; };
describe('differences', () => {
  it('objects, lists, logs that move on, gone and new things', () => {
    way({ a: 1, b: { c: [1, 2], d: 'x' } }, { a: 1, b: { c: [1, 3], e: null } }); way([], [{ id: 1 }]); way([{ id: 1 }], []); way(null, { a: 1 }); way({ a: [1] }, { a: {} }); way({ a: { b: 1 } }, { a: null });
    const log = Array.from({ length: 40 }, (_, i) => ({ id: `l${i}`, text: `line ${i}`.repeat(4) })); expect(way({ log, t: 1 }, { log: [...log.slice(2), { id: 'n', text: 'new' }], t: 1 })).toBeLessThan(90);
    expect(way(log, log.map((l, i) => (i === 7 ? { ...l, text: 'other' } : l)))).toBeLessThan(60); expect(diffOf({ a: undefined, b: 1 }, { b: 1 })).toBeNull();
    // chance: many random trees
    let seed = 7; const r = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n, tree = (d: number): unknown => (d === 0 || r(4) === 0 ? [1, 'a', null, true, 2.5][r(5)] : r(2) ? Array.from({ length: r(5) }, () => tree(d - 1)) : Object.fromEntries(Array.from({ length: r(5) }, (_, i) => [`k${r(6)}${i % 2}`, tree(d - 1)])));
    for (let i = 0; i < 400; i++) way(tree(4), tree(4));
  });
  beforeEach(() => { forgetViews(); forgetHeld(); });
  it('server and device: whole at first, then small; a stranger or a lost base gets the whole view', () => {
    const big = { list: Array.from({ length: 80 }, (_, i) => ({ id: i, name: `thing ${i}` })), hp: 10 }, a = json(packView('u1', big, holds('view'))); expect(unpack('view', a)).toEqual(big);
    const b = json(packView('u1', { ...big, hp: 9 }, holds('view'))); expect(JSON.stringify(b).length).toBeLessThan(120); expect(unpack('view', b)).toEqual({ ...big, hp: 9 });
    expect('delta' in packView('u2', big, holds('view'))).toBe(false); const c = json(packView('u1', big, holds('view'))); forgetHeld(); expect(unpack('view', c)).toBeNull(); expect(holds('view')).toBe('new');
  });
});
it('one answer for all reads; what a write may have changed is read again', async () => {
  const asked: string[] = [], base: WarmBundle = { userId: 'u', assignments: [{ user_id: 'u', scene_id: 's', revision: 1, spawn_x: null, spawn_y: null }], profiles: [{ userId: 'u', tokenIds: ['a'] }] as never, scene: { id: 's' } as never, sheets: { a: { data: 1, version: 3 } as never }, tokens: ['a', 'b'], motion: { tokens: [{ tokenId: 'a', x: 1, y: 2, version: 1, epoch: null, spent: 0 }], known: [{ id: 'k' }] as never, seen: ['0,0'] }, here: ['a'] };
  const log = (n: string, v: unknown) => async () => { asked.push(n); return v; };
  const c = withRequestCache({ warm: log('warm', base), loadState: log('state', { state: {}, version: 1 }), profiles: log('profiles', []), loadSheet: log('sheet', null), saveSheet: log('save', 4), sceneRuntime: { assignments: log('assignments', []), assignment: log('assignment', null), scene: log('scene', null) }, sceneMotion: { localSnapshot: log('motion', {}), localWrite: log('move', {}) } } as unknown as Repo);
  c.warmScene('c', 'u'); const r = c.repo; await Promise.all([r.loadState('c'), r.profiles('c'), r.loadSheet('c', 'a'), r.sceneRuntime!.scene('c', 's')]);
  expect((await r.loadSheet('c', 'a'))!.version).toBe(3); expect(await r.loadSheet('c', 'b')).toBeNull(); expect((await r.sceneMotion!.localSnapshot('c', 's', 'u', ['a'])).seen).toEqual(['0,0']); expect((await r.sceneMotion!.localSnapshot('c', 's', 'x', ['a'], true)).tokens).toHaveLength(1); expect(asked.sort()).toEqual(['state', 'warm']);
  await r.loadSheet('c', 'zz'); await r.sceneRuntime!.scene('c', 'other'); await r.sceneMotion!.localSnapshot('c', 's', 'x', ['a']); expect(asked.splice(0)).toEqual(['state', 'warm', 'sheet', 'scene', 'motion']);
  await r.saveSheet('c', 'a', {}, 3, 'u'); await r.loadSheet('c', 'a'); await r.sceneMotion!.localWrite({} as never, {}, 0, 0, '', [], []); await r.sceneMotion!.localSnapshot('c', 's', 'u', ['a']); await r.profiles('c'); expect(asked).toEqual(['save', 'sheet', 'move', 'motion']);
});
it('a slow question is asked a second time; the first answer counts, an error is no reason to wait', async () => {
  let n = 0; const slowThenFast = () => { const mine = ++n; return new Promise<number>((ok) => setTimeout(() => ok(mine), mine === 1 ? 400 : 10)); };
  expect(await twice(slowThenFast, undefined, 30)).toBe(2); n = 0; await expect(twice(async () => { n++; throw new Error('no'); }, undefined, 30)).rejects.toThrow('no'); expect(n).toBe(1);
});
