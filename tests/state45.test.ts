/** APEX 4.5 – the state travels in parts: only what changed is sent, both ways, and a lost race is noticed. */
import { beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { changes, forgetStates, join, known, saved, type PartsReply } from '../src/server/stateCache';
import type { GameState } from '../src/game/types';

const md5 = (v: unknown) => createHash('md5').update(JSON.stringify(v)).digest('hex');
/** What the two functions of the migration do, in small. */
class Db { version = 1; state: Record<string, unknown> = { tokens: { a: 1 }, hexes: 'x'.repeat(5000), log: [] }; sent = 0;
  load(v: number | null, h: Record<string, string>): PartsReply { const r: PartsReply = v === this.version ? { version: v } : { version: this.version, keys: Object.keys(this.state), parts: Object.fromEntries(Object.entries(this.state).filter(([k, x]) => md5(x) !== h[k]).map(([k, x]) => [k, { h: md5(x), v: x }])) }; this.sent = JSON.stringify(r).length; return structuredClone(r); }
  save(exp: number, set: Record<string, unknown>, unset: string[]) { if (exp !== this.version) return null; for (const k of unset) delete this.state[k]; Object.assign(this.state, structuredClone(set)); this.version++; return { version: this.version, hashes: Object.fromEntries(Object.entries(set).map(([k, v]) => [k, md5(v)])) }; } }
describe('the state in parts', () => {
  let db: Db; const get = () => { const k = known('c'); return join('c', db.load(k.version, k.hashes))!; }, raw = (s: GameState) => s as unknown as Record<string, unknown>;
  beforeEach(() => { forgetStates(); db = new Db(); });
  it('the second look costs a few bytes; a private copy every time', () => { const a = get(); expect(db.sent).toBeGreaterThan(5000); raw(a.state).log = ['mine']; const b = get(); expect(db.sent).toBeLessThan(30); expect(raw(b.state)).toEqual(db.state); });
  it('somebody else wrote: only that part comes; a new version without a change brings nothing', () => { get(); db.save(1, { tokens: { a: 2 } }, []); expect(raw(get().state).tokens).toEqual({ a: 2 }); expect(db.sent).toBeLessThan(200); db.version++; expect(get().version).toBe(3); expect(db.sent).toBeLessThan(120); });
  it('saves what differs, drops what is gone, and knows the result', () => {
    const a = get(), s = raw(a.state); s.tokens = { a: 5 }; delete s.log; s.day = 2; const c = changes('c', a.state, a.version)!; expect(Object.keys(c.set).sort()).toEqual(['day', 'tokens']); expect(c.unset).toEqual(['log']);
    saved('c', a.version, db.save(a.version, c.set, c.unset)!, c); expect(db.state).toEqual({ tokens: { a: 5 }, hexes: 'x'.repeat(5000), day: 2 }); expect(raw(get().state)).toEqual(db.state); expect(db.sent).toBeLessThan(30);
  });
  it('a lost race: nothing is taken over; an older base writes the whole state', () => { const a = get(); db.save(1, { log: [1] }, []); raw(a.state).tokens = {}; const c = changes('c', a.state, 1)!; expect(db.save(1, c.set, c.unset)).toBeNull(); expect(raw(get().state)).toEqual(db.state); expect(changes('c', a.state, 1)).toBeNull(); });
});
