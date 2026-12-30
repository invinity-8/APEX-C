/**
 * APEX 3.0 – one request reads every database row at most once.
 *
 * A single strike used to load the campaign state, the scene, the assignments, the profiles and every sheet again and
 * again (each one a round trip Vercel → Supabase). This wrapper remembers what a request already read:
 *  - reads hand out private copies, so rule code may keep mutating what it loaded;
 *  - a successful save replaces the remembered state, a refused save (somebody else wrote first) forgets it, so the
 *    optimistic-locking retry loops keep working exactly as before;
 *  - every write that is not known to be harmless forgets everything.
 * The wrapper lives for ONE request – nothing is shared between requests or users.
 */
import type { Repo, StoredState, WarmBundle } from './repo.js';

const READS = new Set(['profiles', 'loadSheet', 'loadSheetVitals', 'loadSheetDetails', 'members', 'campaignsById']);
/** Writes that touch nothing the cache remembers. */
const NEUTRAL = new Set(['logCommand', 'reserveRequest', 'finishRequest', 'requestStatus', 'touchMember', 'touchSession', 'createSnapshot', 'listSnapshots', 'pruneSnapshots', 'backupSheet', 'stateVersion', 'authBundle', 'session', 'deployStatus', 'syncTopic', 'portraitUrl']);
const RUNTIME_READS = new Set(['assignments', 'assignment', 'scene']);
const MOTION_READS = new Set(['snapshot', 'localSnapshot']);

const BUNDLED = /^(sceneRuntime\.(assignments|assignment|scene)|profiles|loadSheet|sceneMotion\.localSnapshot):/;

const copy = <T>(v: T): T => (v && typeof v === 'object' ? structuredClone(v) : v);

export interface CachedRepo { repo: Repo; /** Starts the reads every scene action needs, at the same time. */ warmScene(campaignId: string, userId: string, sceneId?: string): void }

export function withRequestCache(target: Repo): CachedRepo {
  const memo = new Map<string, Promise<unknown>>();
  // APEX 4.6 – one answer of the database for everything a view needs; a write drops what it may have changed
  let bundle: Promise<WarmBundle | null> | null = null, sheetsOld = false, motionOld = false;
  const forget = (prefix?: string) => { if (!prefix) bundle = null; else if (prefix.startsWith('loadSheet')) sheetsOld = true; else if (prefix.startsWith('sceneMotion')) motionOld = true; if (!prefix) memo.clear(); else for (const k of [...memo.keys()]) if (k.startsWith(prefix)) memo.delete(k); };
  const remember = async (key: string, load: () => Promise<unknown>): Promise<unknown> => {
    let p = memo.get(key);
    if (!p) {
      const now = BUNDLED.test(key) ? bundle : null;
      p = now ? now.catch(() => null).then((b) => { const hit = b && now === bundle ? fromBundle(b, key) : undefined; return hit === undefined ? load() : hit; }) : load();
      memo.set(key, p);
      p.catch(() => { if (memo.get(key) === p) memo.delete(key); });
    }
    return copy(await p);
  };

  /** The part of the bundle this read asks for; undefined: it is not in there. */
  const fromBundle = (b: WarmBundle, key: string): unknown => {
    const cut = key.indexOf(':'), name = key.slice(0, cut); const a = JSON.parse(key.slice(cut + 1)) as unknown[];
    if (name === 'sceneRuntime.assignments') return b.assignments;
    if (name === 'sceneRuntime.assignment') return b.assignments.find((x) => x.user_id === a[1]) ?? null;
    if (name === 'profiles') return a[0] ? b.profiles : undefined;
    if (name === 'sceneRuntime.scene') return b.scene?.id === a[1] ? b.scene : undefined;
    if (name === 'loadSheet') return !sheetsOld && b.tokens.includes(a[1] as string) ? b.sheets[a[1] as string] ?? null : undefined;
    if (name === 'sceneMotion.localSnapshot') { const ids = a[3] as string[], mine = a[2] === b.userId, placesOnly = a[4] === true; return !motionOld && (mine || placesOnly) && b.motion && b.scene?.id === a[1] && ids.every((id) => b.here.includes(id)) ? { ...(mine ? b.motion : { known: [], seen: [] }), tokens: b.motion.tokens.filter((t) => ids.includes(t.tokenId)) } : undefined; }
    return undefined;
  };

  const sub = (name: 'sceneRuntime' | 'sceneMotion', reads: Set<string>, onWrite: () => void) => {
    const inner = target[name] as object | undefined;
    if (!inner) return undefined;
    return new Proxy(inner, {
      get(t, prop, receiver) {
        const v = Reflect.get(t, prop, receiver) as unknown;
        if (typeof v !== 'function') return v;
        const fn = v.bind(t) as (...a: unknown[]) => Promise<unknown>;
        if (reads.has(String(prop))) return (...a: unknown[]) => remember(`${name}.${String(prop)}:${JSON.stringify(a)}`, () => fn(...a));
        return async (...a: unknown[]) => { try { return await fn(...a); } finally { onWrite(); } };
      },
    });
  };
  const runtime = sub('sceneRuntime', RUNTIME_READS, () => forget());
  // a movement write raises the state version and changes positions, exploration and budgets – nothing else
  const motion = sub('sceneMotion', MOTION_READS, () => { forget('sceneMotion.'); forget('loadState:'); });

  const repo = new Proxy(target, {
    get(t, prop, receiver) {
      if (prop === 'sceneRuntime') return runtime;
      if (prop === 'sceneMotion') return motion;
      const v = Reflect.get(t, prop, receiver) as unknown;
      if (typeof v !== 'function') return v;
      const name = String(prop);
      const fn = v.bind(t) as (...a: unknown[]) => Promise<unknown>;
      if (name === 'loadState') return (cid: string) => remember(`loadState:${cid}`, () => fn(cid));
      if (name === 'saveState')
        return async (cid: string, state: StoredState['state'], expected: number, userId: string) => {
          const key = `loadState:${cid}`;
          let version: number | null = null;
          try { version = (await fn(cid, state, expected, userId)) as number | null; } finally { memo.delete(key); }
          // somebody else wrote first: nothing read before may be trusted for the retry
          if (version === null) forget();
          else memo.set(key, Promise.resolve({ state: copy(state), version }));
          return version;
        };
      if (name === 'saveSheet')
        return async (cid: string, tokenId: string, ...rest: unknown[]) => {
          try { return await fn(cid, tokenId, ...rest); } finally { forget('loadSheet'); }
        };
      if (READS.has(name)) return (...a: unknown[]) => remember(`${name}:${JSON.stringify(a)}`, () => fn(...a));
      if (NEUTRAL.has(name)) return fn;
      // synchronous helpers (clocks, settings) pass through untouched
      return (...a: unknown[]) => { const r = fn(...a) as unknown; return r instanceof Promise ? r.finally(() => forget()) : r; };
    },
  }) as Repo;

  return {
    repo,
    warmScene(campaignId, userId, sceneId) {
      const quiet = (p: Promise<unknown> | undefined) => void p?.catch(() => undefined);
      quiet(repo.loadState(campaignId));
      if (target.warm && !bundle && !memo.has(`profiles:${JSON.stringify([campaignId])}`)) { bundle = target.warm(campaignId, userId, sceneId); sheetsOld = motionOld = false; quiet(bundle); void bundle.then((b) => { if (!b) bundle = null; }, () => { bundle = null; }); return; }
      quiet(repo.sceneRuntime?.assignments(campaignId));
      quiet(repo.sceneRuntime?.assignment(campaignId, userId));
      if (sceneId) quiet(repo.sceneRuntime?.scene(campaignId, sceneId));
      quiet(repo.profiles(campaignId).then((list) => { for (const id of new Set(list.filter((p) => p.active && p.role === 'player').flatMap((p) => p.tokenIds))) quiet(repo.loadSheet(campaignId, id)); }));
    },
  };
}
