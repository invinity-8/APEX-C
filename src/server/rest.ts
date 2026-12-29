/**
 * APEX 3.9 – resting together: anybody opens a vote, everybody says yes (2 of 4 …), the GM grants the effect. The GM can
 * also grant a rest without a vote, and give single hit points and spell slots back.
 */
import type { GameState } from '../game/types.js';
import type { AuthUser, Repo } from './repo.js';
import type { SceneResult } from './scenes.js';
import { hitDice, longRest, REST_LABEL, shortRest, type RestKind, type RestState } from '../game/rest.js';
import { spellSlotLevels } from '../game/resources.js';
import { applyHealing } from '../game/abilities.js';
import { hpBonusOf } from '../game/gearSheet.js';
import { itemRulesOf } from '../game/items/rules.js';
import { parseStoredSheet } from './sceneLocal.js';
import { settleFallen } from './dying.js';
import { update } from './obelisk.js';

const err = (status: number, error: string): SceneResult => ({ status, body: { error } });
const done = (message: string): SceneResult => ({ status: 200, body: { ok: true, message } });
const die = (n: number) => (crypto.getRandomValues(new Uint32Array(1))[0] % n) + 1;
export const restOf = (s: Pick<GameState, 'rest'>): RestState => s.rest ?? {};

/** The heroes whose players are part of the campaign; whoever is inside the Obelisk rests there. */
async function restingHeroes(state: GameState, repo: Repo, cid: string): Promise<string[]> {
  const away = new Set(Object.values(state.obelisk?.runs ?? {}).flatMap((r) => r.tokenIds));
  const owned = new Set((await repo.profiles(cid)).filter((p) => p.role !== 'gm').flatMap((p) => p.tokenIds));
  const list = Object.values(state.tokens).filter((t) => t.kind === 'player' && owned.has(t.id) && !away.has(t.id)).map((t) => t.id);
  // a hero without a sheet has nothing to recover and does not hold up the vote
  const sheets = await Promise.all(list.map((id) => repo.loadSheet(cid, id).catch(() => null))); return list.filter((_, i) => !!parseStoredSheet(sheets[i]?.data).hitPoints);
}
const fighting = (s: GameState, ids: string[]) => Object.values(s.sceneEncounters ?? {}).some((e) => e.status === 'active' && e.participants.some((p) => p.tokenId && ids.includes(p.tokenId)));

export async function restRequest(user: AuthUser, method: string, body: unknown, repo: Repo): Promise<SceneResult> {
  const cid = user.campaignId, stored = await repo.loadState(cid); if (!stored) return err(409, 'The campaign has not been initialised yet.');
  const state = stored.state, heroes = await restingHeroes(state, repo, cid), rest = restOf(state), gm = user.role === 'gm';
  const load = async (id: string) => { const row = await repo.loadSheet(cid, id); return { version: row?.version ?? 0, sheet: parseStoredSheet(row?.data), has: !!row }; };
  if (method === 'GET') {
    const list = await Promise.all(heroes.filter((id) => gm || user.tokenIds.includes(id)).map(async (id) => {
      const { sheet, has } = await load(id), hd = hitDice(sheet, rest.spent?.[id] ?? 0), extra = hpBonusOf(sheet, state.tokens[id], itemRulesOf(state));
      return { tokenId: id, name: state.tokens[id].name, hp: has && sheet.hitPoints ? { current: sheet.hitPoints.current, max: sheet.hitPoints.max + extra } : null, slots: spellSlotLevels(sheet).map((x) => ({ level: x.level, current: x.resource.current, max: x.resource.max ?? x.resource.current })), hitDice: hd };
    }));
    return { status: 200, body: { heroes: list } };
  }
  const v = body as { action?: unknown; kind?: unknown; tokenId?: unknown; tokenIds?: unknown; dice?: unknown; level?: unknown; amount?: unknown } | null; if (method !== 'POST' || !v) return err(405, 'Method not allowed.');
  const kind: RestKind | null = v.kind === 'short' || v.kind === 'long' ? v.kind : null;
  if (v.action === 'vote' || v.action === 'unvote') {
    const id = String(v.tokenId ?? ''); if (!user.tokenIds.includes(id) || !heroes.includes(id)) return err(403, 'This is not your character.');
    if (v.action === 'vote' && fighting(state, heroes)) return err(409, 'Nobody rests in the middle of a fight.');
    const dice = Number.isInteger(v.dice) && (v.dice as number) >= 0 && (v.dice as number) <= 20 ? (v.dice as number) : null; let text = '';
    const r = await update(repo, cid, user.id, (s) => {
      const q = restOf(s), open = q.vote;
      if (v.action === 'unvote') { if (!open) return; const votes = { ...open.votes }; delete votes[id]; s.rest = { ...q, vote: Object.keys(votes).length ? { ...open, votes } : undefined }; text = 'Not ready yet.'; return; }
      const k = kind ?? open?.kind; if (!k) return 'Short or long rest?';
      if (open && open.kind !== k && Object.keys(open.votes).some((x) => x !== id)) return `The party is voting on a ${REST_LABEL[open.kind]} right now.`;
      const votes = { ...(open?.kind === k ? open.votes : {}), [id]: dice }, need = heroes;
      s.rest = { ...q, vote: { kind: k, at: open?.kind === k ? open.at : Date.now(), by: open?.kind === k ? open.by : id, need, names: Object.fromEntries(need.map((x) => [x, state.tokens[x].name])), votes } }; const yes = need.filter((x) => x in votes).length; text = yes === need.length ? `Everybody is ready for a ${REST_LABEL[k]}.` : `${REST_LABEL[k]}: ${yes} of ${need.length} are ready.`;
    });
    return r.ok ? done(text) : err(409, r.error);
  }
  if (!gm) return err(403, 'Only the GM grants a rest.');
  if (v.action === 'cancel') { const r = await update(repo, cid, user.id, (s) => { s.rest = { ...restOf(s), vote: undefined }; }); return r.ok ? done('The vote is closed.') : err(409, r.error); }
  if (v.action === 'heal' || v.action === 'slot') {
    const id = String(v.tokenId ?? ''); if (!state.tokens[id]) return err(404, 'Character not found.'); const amount = Number.isInteger(v.amount) ? Math.max(-20, Math.min(1000, v.amount as number)) : 1;
    for (let i = 0; i < 5; i++) {
      const { sheet, version, has } = await load(id); if (!has) return err(409, 'There is no character sheet yet.'); let next = structuredClone(sheet), text = '';
      if (v.action === 'heal') { const h = applyHealing(sheet, Math.max(0, amount), hpBonusOf(sheet, state.tokens[id], itemRulesOf(state))); if (!h.ok) return err(409, h.error); next = h.sheet; text = `${state.tokens[id].name}: +${Math.max(0, amount)} HP.`; }
      else { const s = spellSlotLevels(next).find((x) => x.level === v.level)?.resource; if (!s) return err(404, 'No such spell slot.'); s.current = Math.max(0, Math.min(s.max ?? s.current + amount, s.current + amount)); text = `${state.tokens[id].name}: level ${v.level} slots ${s.current}/${s.max ?? s.current}.`; }
      if ((await repo.saveSheet(cid, id, next, version, user.id)) !== null) { await settleFallen(user, repo, id).catch(() => undefined); return done(text); }
    }
    return err(409, 'The sheet is being changed elsewhere. Please try again.');
  }
  if (v.action === 'grant' && kind) {
    const ids = Array.isArray(v.tokenIds) ? v.tokenIds.filter((x): x is string => typeof x === 'string' && heroes.includes(x)) : heroes; if (!ids.length) return err(409, 'Nobody is there to rest.');
    if (fighting(state, ids)) return err(409, 'End the fight first.');
    const spent: Record<string, number> = {}, lines: Record<string, string> = {}, votes = rest.vote?.kind === kind ? rest.vote.votes : {};
    for (const id of ids) for (let i = 0; i < 5; i++) {
      const { sheet, version, has } = await load(id); if (!has) break; const extra = hpBonusOf(sheet, state.tokens[id], itemRulesOf(state)), was = rest.spent?.[id] ?? 0;
      const r = kind === 'short' ? shortRest(sheet, was, votes[id] ?? null, die, extra) : longRest(sheet, was, extra);
      if ((await repo.saveSheet(cid, id, r.sheet, version, user.id)) === null) continue; spent[id] = r.spent; lines[id] = r.text; await settleFallen(user, repo, id).catch(() => undefined); break;
    }
    const r = await update(repo, cid, user.id, (s, _ob, own) => {
      const q = restOf(s); s.rest = { spent: { ...(q.spent ?? {}), ...spent }, done: { at: Date.now(), kind, lines } };
      if (kind === 'long') for (const id of Object.keys(lines)) if (s.tokens[id].inventory.some((i) => i.charge?.spent)) for (const i of own(id).inventory) if (i.charge?.spent) i.charge = { ...i.charge, spent: false };
    });
    return r.ok ? done(`${REST_LABEL[kind]} for ${Object.keys(lines).map((id) => state.tokens[id].name).join(', ') || 'nobody – no sheets yet'}.`) : err(409, r.error);
  }
  return err(400, 'Unknown action.');
}
