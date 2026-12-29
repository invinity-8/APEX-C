/**
 * APEX 3.0 – writes down what a scene action changes, so that it can be taken back. It sits below the request cache and
 * compares what was loaded with what is saved; the record travels inside the save that happens anyway (no extra round
 * trip, except when a sheet is saved after the last state write).
 */
import type { AuthUser, Repo, StoredState } from './repo.js';
import type { GameState } from '../game/types.js';
import { diff, keepRecord, stateOps, undoRecords, type UndoOp, type UndoRecord } from '../game/undo.js';
import { parseStoredSheet } from './sceneLocal.js';

/** Actions worth taking back. Time, light, initiative and settings have their own switches. */
const RECORDED = new Set(['endTurn', 'thing', 'attack', 'shove', 'strike', 'standard', 'cast', 'reaction', 'feature', 'hide', 'ready', 'release', 'condition', 'pickup', 'dropItem', 'giveItem', 'enemyMove', 'enemyAdd', 'enemyRemove', 'enemyHp', 'enemyAttack', 'npcArea', 'npcRally', 'npcBuff', 'aiStep']);

export interface UndoRecorder { repo: Repo; start(user: AuthUser, body: Record<string, unknown>): void; finish(repo: Repo): Promise<void> }

export function withUndoRecorder(target: Repo): UndoRecorder {
  let job: { user: AuthUser; sceneId: string; id: string; at: number; label: string } | null = null;
  let named = false;
  let base: GameState | null = null;
  let ops: UndoOp[] = [];
  const before = new Map<string, unknown>();
  const sheets = new Map<string, UndoOp[]>();
  let unsaved = false;
  const record = (): UndoRecord => ({ id: job!.id, by: job!.user.id, label: job!.label, at: job!.at, ops, ...(sheets.size ? { sheets: [...sheets].map(([tokenId, o]) => ({ tokenId, ops: o })) } : {}) });

  const repo = new Proxy(target, {
    get(t, prop, receiver) {
      const v = Reflect.get(t, prop, receiver) as unknown;
      if (typeof v !== 'function') return v;
      const fn = v.bind(t) as (...a: unknown[]) => Promise<unknown>;
      if (prop === 'loadState') return async (cid: string) => { const s = (await fn(cid)) as StoredState | null; if (job) base = s?.state ?? null; return s; };
      if (prop === 'loadSheet') return async (cid: string, tokenId: string) => { const s = (await fn(cid, tokenId)) as { data: unknown } | null; if (!before.has(tokenId)) before.set(tokenId, s?.data); return s; };
      if (prop === 'saveState')
        return async (cid: string, state: GameState, ...rest: unknown[]) => {
          if (!job || !base) return fn(cid, state, ...rest);
          const { sceneId } = job, was = state.sceneUndo, prev = ops;
          // the first new line names the action itself; later ones are its consequences ("The Spear lies …")
          const old = new Set((base.sceneCombatLog?.[sceneId] ?? []).map((l) => l.id)), text = state.sceneCombatLog?.[sceneId]?.find((l) => !old.has(l.id));
          if (text && !named) { job.label = text.text.slice(0, 140); named = true; }
          ops = [...ops, ...stateOps(base, state)];
          if (ops.length || sheets.size) keepRecord(state, sceneId, record());
          const version = (await fn(cid, state, ...rest)) as number | null;
          if (version === null) { ops = prev; state.sceneUndo = was; } // somebody wrote first: the retry loads again
          else { base = structuredClone(state); unsaved = false; }
          return version;
        };
      if (prop === 'saveSheet')
        return async (cid: string, tokenId: string, data: unknown, ...rest: unknown[]) => {
          const version = (await fn(cid, tokenId, data, ...rest)) as number | null;
          if (job && version !== null) {
            const o = diff(parseStoredSheet(before.get(tokenId)), parseStoredSheet(data));
            if (o.length) sheets.set(tokenId, o); else sheets.delete(tokenId);
            unsaved = true;
          }
          return version;
        };
      return fn;
    },
  }) as Repo;

  return {
    repo,
    start(user, body) {
      if (typeof body.sceneId !== 'string' || typeof body.action !== 'string' || !RECORDED.has(body.action)) return;
      named = false;
      job = { user, sceneId: body.sceneId, id: `u-${crypto.randomUUID().slice(0, 12)}`, at: Date.now(), label: String(body.action) };
    },
    async finish(cachedRepo) {
      if (!job || !unsaved || !sheets.size) { job = null; return; }
      const { user, sceneId } = job, done = record();
      job = null;
      for (let i = 0; i < 4; i++) {
        const s = await cachedRepo.loadState(user.campaignId);
        if (!s) return;
        keepRecord(s.state, sceneId, { ...done, ...(undoRecords(s.state, sceneId).find((r) => r.id === done.id)?.asked ? { asked: true } : {}) });
        if ((await cachedRepo.saveState(user.campaignId, s.state, s.version, user.id)) !== null) return;
      }
    },
  };
}
