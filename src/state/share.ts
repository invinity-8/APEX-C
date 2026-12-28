/**
 * APEX 3.0 – structural sharing. Every answer of the server is a brand-new object tree, even where nothing changed, and
 * everything that compares by identity (memos, effects, above all the 3D terrain) used to be rebuilt after every action.
 * `share(prev, next)` returns `next`, but re-uses every branch of `prev` that is equal in content.
 */
export function share<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object') return next;
  const arr = Array.isArray(next);
  if (arr !== Array.isArray(prev)) return next;
  if (arr) {
    const a = prev as unknown[], b = next as unknown[];
    let same = a.length === b.length;
    const out = b.map((v, i) => { const s = share(a[i], v); if (!Object.is(s, a[i])) same = false; return s; });
    return (same ? prev : out) as T;
  }
  const proto = Object.getPrototypeOf(next) as unknown;
  if ((proto !== Object.prototype && proto !== null) || Object.getPrototypeOf(prev) !== proto) return next; // Maps, Dates …
  const a = prev as Record<string, unknown>, b = next as Record<string, unknown>;
  const keys = Object.keys(b);
  let same = keys.length === Object.keys(a).length;
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    out[k] = share(a[k], b[k]);
    if (same && (!(k in a) || !Object.is(out[k], a[k]))) same = false;
  }
  return (same ? prev : out) as T;
}
