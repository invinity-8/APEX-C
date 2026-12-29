/**
 * APEX 3.8 – levels are the GM's gift: a hero rises only as far as the GM allows (“Manage party level”), and only a granted
 * respec makes a hero anew. Everybody sees who may rise: a golden arrow over the figure, until it is done.
 */
import type { GameState } from '../game/types.js';
import type { AuthUser, Repo } from './repo.js';
import type { CharacterSheet } from '../game/sheet.js';
import { parseStoredSheet } from './sceneLocal.js';
import { sheetLevel } from '../game/progression.js';
import { pushFx } from '../game/sceneFx.js';
import { update } from './obelisk.js';
import type { SceneResult } from './scenes.js';

export interface PartyLevels { level: number; /** token → the level it may rise to */ allowed?: Record<string, number>; /** token → what its player asked for */ asks?: Record<string, { kind: 'level' | 'respec'; note?: string; at: number }>; /** token → may be made anew, back up to this level */ respec?: Record<string, number>; /** the last time somebody was allowed to rise */ cheer?: { at: number; tokens: string[]; level: number } }
const err = (status: number, error: string): SceneResult => ({ status, body: { error } });
const drop = <T,>(r: Record<string, T> | undefined, id: string) => { const { [id]: _gone, ...rest } = r ?? {}; void _gone; return rest; };
export const partyOf = (s: Pick<GameState, 'party'>): PartyLevels => s.party ?? { level: 0 };
export const levelOf = async (repo: Repo, cid: string, id: string) => sheetLevel(parseStoredSheet((await repo.loadSheet(cid, id))?.data));

/** May a player store this sheet? Text: why not. The GM may always. */
export function levelGate(state: Pick<GameState, 'party'>, tokenId: string, before: CharacterSheet | null, after: CharacterSheet): string | null {
  const from = before ? sheetLevel(before) : null, to = sheetLevel(after); if (from === null || to === null || from === to) return null;
  const p = partyOf(state), respec = p.respec?.[tokenId];
  if (respec !== undefined) return to <= Math.max(respec, p.allowed?.[tokenId] ?? 0) ? null : `Up to level ${respec} – that is where you were.`;
  if (to < from) return 'A level is for good. Ask your GM for a respec if you want to build your hero anew.';
  return to <= (p.allowed?.[tokenId] ?? from) ? null : 'Your GM decides when you rise. Ask for the level-up on your character page.';
}
/** The sheet is stored: a reached level is no longer promised, a hero made anew climbs back up. */
export async function levelReached(user: AuthUser, repo: Repo, tokenId: string, to: number | null) {
  const s = (await repo.loadState(user.campaignId))?.state, p = s && partyOf(s); if (!p || to === null || (p.allowed?.[tokenId] === undefined && p.respec?.[tokenId] === undefined)) return;
  await update(repo, user.campaignId, user.id, (st) => { const q = partyOf(st), goal = q.respec?.[tokenId]; let allowed = q.allowed ?? {}; if (goal !== undefined && goal > to) allowed = { ...allowed, [tokenId]: Math.max(goal, allowed[tokenId] ?? 0) }; if ((allowed[tokenId] ?? 0) <= to) allowed = drop(allowed, tokenId); st.party = { ...q, allowed, respec: goal !== undefined ? drop(q.respec, tokenId) : q.respec }; });
}

export async function partyLevelRequest(user: AuthUser, method: string, body: unknown, repo: Repo): Promise<SceneResult> {
  const cid = user.campaignId, stored = await repo.loadState(cid); if (!stored) return err(409, 'The campaign has not been initialised yet.');
  const p = partyOf(stored.state), heroes = Object.values(stored.state.tokens).filter((t) => t.kind === 'player');
  if (method === 'GET') {
    if (user.role !== 'gm') return err(403, 'Only the GM manages levels.');
    const list = await Promise.all(heroes.slice(0, 40).map(async (t) => ({ tokenId: t.id, name: t.name, level: await levelOf(repo, cid, t.id).catch(() => null), allowed: p.allowed?.[t.id] ?? null, ask: p.asks?.[t.id] ?? null, respec: p.respec?.[t.id] ?? null })));
    const now = p.level || Math.max(1, ...list.map((x) => x.level ?? 1)); if (!p.level && list.some((x) => x.level)) await update(repo, cid, user.id, (s) => { s.party = { ...partyOf(s), level: now }; });
    return { status: 200, body: { level: now || Math.max(1, ...list.map((x) => x.level ?? 1)), heroes: list } };
  }
  const v = body as { action?: unknown; tokenId?: unknown; tokenIds?: unknown; level?: unknown; kind?: unknown; note?: unknown; yes?: unknown } | null; if (method !== 'POST' || !v) return err(405, 'Method not allowed.');
  if (v.action === 'ask') {
    const id = String(v.tokenId); if (!user.tokenIds.includes(id)) return err(403, 'This is not your character.'); const kind = v.kind === 'respec' ? 'respec' as const : 'level' as const;
    const r = await update(repo, cid, user.id, (s) => { const q = partyOf(s); s.party = { ...q, asks: { ...(q.asks ?? {}), [id]: { kind, at: Date.now(), ...(typeof v.note === 'string' && v.note.trim() ? { note: v.note.trim().slice(0, 300) } : {}) } } }; });
    return r.ok ? { status: 200, body: { ok: true, message: kind === 'respec' ? 'Your GM sees that you want to build your hero anew.' : 'Your GM sees that you feel ready to rise.' } } : err(409, r.error);
  }
  if (v.action === 'unask') { const id = String(v.tokenId); if (user.role !== 'gm' && !user.tokenIds.includes(id)) return err(403, 'This is not your character.'); const r = await update(repo, cid, user.id, (s) => { const q = partyOf(s); s.party = { ...q, asks: drop(q.asks, id) }; }); return r.ok ? { status: 200, body: { ok: true, message: 'Request taken back.' } } : err(409, r.error); }
  if (user.role !== 'gm') return err(403, 'Only the GM manages levels.');
  if (v.action === 'setLevel') { if (!Number.isInteger(v.level) || (v.level as number) < 1 || (v.level as number) > 20) return err(400, 'A level from 1 to 20.'); const r = await update(repo, cid, user.id, (s) => { s.party = { ...partyOf(s), level: v.level as number }; }); return r.ok ? { status: 200, body: { ok: true, message: `Party level ${v.level}: enemies with a class are measured by it.` } } : err(409, r.error); }
  if (v.action === 'grant') {
    const ids = (Array.isArray(v.tokenIds) ? v.tokenIds : heroes.map((t) => t.id)).filter((x): x is string => typeof x === 'string' && heroes.some((t) => t.id === x)), up: Array<[string, number]> = [];
    for (const id of ids) { const l = await levelOf(repo, cid, id).catch(() => null); if (l !== null && l < 20) up.push([id, Math.min(20, Number.isInteger(v.level) ? Math.max(l + 1, v.level as number) : Math.max(l, p.allowed?.[id] ?? 0) + 1)]); }
    if (!up.length) return err(409, 'Nobody here has a character with a level below 20.');
    const scenes = repo.sceneRuntime ? await Promise.all([repo.profiles(cid), repo.sceneRuntime.assignments(cid)]).then(([ps, as]) => as.flatMap((a) => (a.scene_id ? [{ sceneId: a.scene_id, tokenIds: ps.find((x) => x.userId === a.user_id)?.tokenIds ?? [] }] : []))) : [];
    const top = Math.max(...up.map(([, l]) => l)), r = await update(repo, cid, user.id, (s) => {
      const q = partyOf(s); let asks = q.asks; for (const [id] of up) if (asks?.[id]?.kind === 'level') asks = drop(asks, id);
      s.party = { ...q, level: Math.max(q.level, top), allowed: { ...(q.allowed ?? {}), ...Object.fromEntries(up) }, asks, cheer: { at: Date.now(), tokens: up.map(([id]) => id), level: top } };
      // where they stand now, everybody sees it
      s.sceneFx = structuredClone(s.sceneFx ?? {}); for (const a of scenes) for (const [id] of up) if (a.tokenIds.includes(id)) pushFx(s, a.sceneId, [{ kind: 'buff', to: `pc-${id}`, label: 'Level Up!', element: 'radiant' }]);
    }); return r.ok ? { status: 200, body: { ok: true, message: `Level up for ${up.map(([id, l]) => `${stored.state.tokens[id].name} (${l})`).join(', ')}.` } } : err(409, r.error);
  }
  if (v.action === 'revoke' || v.action === 'respec') {
    const id = String(v.tokenId); if (!heroes.some((t) => t.id === id)) return err(404, 'Character not found.'); const l = await levelOf(repo, cid, id).catch(() => null);
    if (v.action === 'respec' && v.yes !== false && l === null) return err(409, 'There is no level on this sheet yet.');
    const r = await update(repo, cid, user.id, (s) => { const q = partyOf(s); s.party = v.action === 'revoke' ? { ...q, allowed: drop(q.allowed, id), respec: drop(q.respec, id) } : { ...q, asks: drop(q.asks, id), ...(v.yes !== false ? { respec: { ...(q.respec ?? {}), [id]: Math.max(l!, q.allowed?.[id] ?? 0) } } : {}) }; });
    return r.ok ? { status: 200, body: { ok: true, message: v.action === 'revoke' ? 'Taken back.' : v.yes !== false ? `${stored.state.tokens[id].name} may be made anew, up to level ${l}.` : 'Refused.' } } : err(409, r.error);
  }
  return err(400, 'Unknown action.');
}
