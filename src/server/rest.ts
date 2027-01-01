/**
 * APEX 3.9 – resting together: anybody opens a vote, everybody says yes (2 of 4 …), the GM grants the effect. The GM can
 * also grant a rest without a vote, and give single hit points and spell slots back.
 */
import type { GameState, Token } from '../game/types.js';
import type { AuthUser, Repo } from './repo.js';
import type { SceneResult } from './scenes.js';
import { hitDice, longRest, REST_LABEL, shortRest, type RestKind, type RestState } from '../game/rest.js';
import { spellSlotLevels } from '../game/resources.js';
import { applyHealing } from '../game/abilities.js';
import { addOrbs } from '../game/items/orbs.js';
import { hpBonusOf, powersOf } from '../game/gearSheet.js';
import { itemRulesOf } from '../game/items/rules.js';
import { parseStoredSheet } from './sceneLocal.js';
import { settleFallen, wakeAll } from './dying.js';
import { endInitiative } from '../game/sceneTurns.js';
import { update } from './obelisk.js';
import { SLEEP_ACTIONS, restingPlace, sleepRequest } from './sleep.js';
import { beddingOf, chooseKit, mealOf, restWords, sumRest, type RestBonus } from '../game/restKit.js';
import { infuse, infusedBy, infusion, infusionProblem, infusionsAt, unfuse } from '../game/infusions.js';
import { classLevel } from '../game/abilities.js';
import { createItem } from '../game/items/instance.js';
import { baseItem } from '../game/items/bases.js';
import { addToInventory } from '../game/items/loot.js';

const err = (status: number, error: string): SceneResult => ({ status, body: { error } });
const done = (message: string): SceneResult => ({ status: 200, body: { ok: true, message } });
const die = (n: number) => (crypto.getRandomValues(new Uint32Array(1))[0] % n) + 1;
/** Lies a hero somewhere? Dead counts more than dying. */
export const fallenOf = (s: Pick<GameState, 'sceneDying'>, id: string): 'dead' | 'dying' | null => { const l = Object.values(s.sceneDying ?? {}).flatMap((x) => (x[id] ? [x[id]] : [])); return l.some((x) => x.dead) ? 'dead' : l.length ? 'dying' : null; };
export const restOf = (s: Pick<GameState, 'rest'>): RestState => s.rest ?? {};

/**
 * APEX 4.8 – a night takes bedding and a meal. Checks what somebody wants to use and notes it until the morning. Whoever has
 * never had either gets a plain bedroll and a few rations once. Returns what is missing, or null. Mutates the state.
 */
export function packKit(s: GameState, own: (id: string) => Token | undefined, id: string, want: { bed?: unknown; food?: unknown } | undefined): string | null {
  const t = own(id); if (!t) return 'Character not found.'; let kit = chooseKit(t, want);
  if ('missing' in kit && !t.travelPack) { t.travelPack = true; const all = [...t.inventory, ...(t.stash ?? [])]; for (const [base, n, has] of [['srd-bedroll', 1, all.some((i) => beddingOf(i))], ['srd-rations-1-day', 3, all.some((i) => mealOf(i))]] as const) if (!has) addToInventory(t, createItem(baseItem(base)!, { id: `pack-${base.slice(4, 8)}-${id}`.slice(0, 60), rarity: 'normal', itemLevel: 1, rng: () => 0, quantity: n })); kit = chooseKit(t, want); }
  if ('missing' in kit) return `A long rest takes ${kit.missing}. Merchants sell both, the rune table makes rations out of herbs.`;
  s.rest = { ...restOf(s), kits: { ...(restOf(s).kits ?? {}), [id]: { bed: kit.bed.id, food: kit.food.id } } }; return null;
}
/** What the noted things bring (null: nothing noted – the GM simply lets them rest). */
export function kitBonus(s: GameState, id: string): (RestBonus & { bed: string; food: string }) | null {
  const k = restOf(s).kits?.[id], t = s.tokens[id]; if (!k || !t) return null; const all = [...t.inventory, ...(t.stash ?? [])], bed = all.find((i) => i.id === k.bed), food = all.find((i) => i.id === k.food && i.quantity > 0); if (!bed || !food) return null;
  return { ...sumRest(beddingOf(bed), mealOf(food)), bed: bed.name, food: food.name };
}

/** The heroes whose players are part of the campaign; whoever is inside the Obelisk rests there. */
async function restingHeroes(state: GameState, repo: Repo, cid: string): Promise<string[]> {
  const away = new Set(Object.values(state.obelisk?.runs ?? {}).flatMap((r) => r.tokenIds));
  const owned = new Set((await repo.profiles(cid)).filter((p) => p.role !== 'gm').flatMap((p) => p.tokenIds));
  const list = Object.values(state.tokens).filter((t) => t.kind === 'player' && owned.has(t.id) && !away.has(t.id)).map((t) => t.id);
  // a hero without a sheet has nothing to recover and does not hold up the vote
  const sheets = await Promise.all(list.map((id) => repo.loadSheet(cid, id).catch(() => null))); return list.filter((_, i) => !!parseStoredSheet(sheets[i]?.data).hitPoints);
}
/** Fights that heroes are really in: on the map where they stand now (an initiative left behind elsewhere does not count). */
async function fightsOf(s: GameState, repo: Repo, cid: string, ids: string[]): Promise<{ on: string[]; stale: string[] }> {
  const at = new Map((await repo.sceneRuntime?.assignments(cid) ?? []).map((a) => [a.user_id, a.scene_id])), who = (await repo.profiles(cid)).filter((p) => p.role !== 'gm'), on: string[] = [], stale: string[] = [];
  for (const [id, e] of Object.entries(s.sceneEncounters ?? {})) { if (e.status !== 'active') continue; const here = who.filter((p) => at.get(p.userId) === id); if (!here.length) stale.push(id); else if (e.participants.some((p) => p.tokenId && ids.includes(p.tokenId) && here.some((x) => x.tokenIds.includes(p.tokenId!)))) on.push(id); }
  return { on, stale };
}
/** Closes initiatives. Mutates the state. */
const closeFights = (s: GameState, ids: string[]) => { for (const id of ids) { const r = endInitiative(s, id); if (r.ok) Object.assign(s, r.state); } };

/** The rest takes effect on these heroes (granted by the GM, or after a night everybody slept through). */
export async function grantRest(user: AuthUser, repo: Repo, kind: RestKind, ids: string[]): Promise<SceneResult> {
  const cid = user.campaignId, state = (await repo.loadState(cid))?.state; if (!state) return err(409, 'Not possible right now.'); const rest = restOf(state);
  const load = async (id: string) => { const row = await repo.loadSheet(cid, id); return { version: row?.version ?? 0, sheet: parseStoredSheet(row?.data), has: !!row }; };
  const raiseAll = (id: string) => update(repo, cid, user.id, (s) => { for (const k of ['sceneDying', 'sceneEffects'] as const) if (s[k]) (s as unknown as Record<string, unknown>)[k] = structuredClone(s[k]); wakeAll(s, id); });
  // APEX 4.0 – the GM's word always counts, whatever initiative is still open somewhere
  const fights = await fightsOf(state, repo, cid, ids);
  const spent: Record<string, number> = {}, lines: Record<string, string> = {}, votes = rest.vote?.kind === kind ? rest.vote.votes : {};
  for (const id of ids) for (let i = 0; i < 5; i++) {
    const { sheet, version, has } = await load(id); if (!has) break; const extra = hpBonusOf(sheet, state.tokens[id], itemRulesOf(state)), was = rest.spent?.[id] ?? 0;
    const r = kind === 'short' ? shortRest(sheet, was, votes[id] ?? null, die, extra, powersOf(state.tokens[id]).closure ? 2 : 1) : longRest(sheet, was, extra);
    const kit = kind === 'long' ? kitBonus(state, id) : null; if (kit) { if (kit.temp && r.sheet.hitPoints) r.sheet.hitPoints = { ...r.sheet.hitPoints, temp: kit.temp }; r.spent = Math.max(0, r.spent - kit.dice); r.text += ` · ${kit.food}, ${kit.bed}: ${restWords(kit)}`; }
    if ((await repo.saveSheet(cid, id, r.sheet, version, user.id)) === null) continue; spent[id] = r.spent; lines[id] = r.text; if (kind === 'long' && fallenOf(state, id)) await raiseAll(id); else await settleFallen(user, repo, id).catch(() => undefined); break;
  }
  const r = await update(repo, cid, user.id, (s, _ob, own) => {
    closeFights(s, [...fights.on, ...fights.stale]);
    const q = restOf(s);
    // the meal is eaten
    if (kind === 'long') for (const id of Object.keys(lines)) { const k = q.kits?.[id]; if (!k) continue; const t = own(id); for (const list of [t.inventory, t.stash ?? []]) { const i = list.find((x) => x.id === k.food); if (!i) continue; if (i.quantity > 1) { i.quantity--; i.rev = (i.rev ?? 0) + 1; } else list.splice(list.indexOf(i), 1); break; } }
    const kits = Object.fromEntries(Object.entries(q.kits ?? {}).filter(([id]) => !(id in lines))); s.rest = { ...(Object.keys(kits).length && kind === 'short' ? { kits: q.kits } : Object.keys(kits).length ? { kits } : {}), spent: { ...(q.spent ?? {}), ...spent }, done: { at: Date.now(), kind, lines } };
    if (kind === 'long') for (const id of Object.keys(lines)) addOrbs(own(id), 'herb', 2, `herb-${id}`.slice(0, 60)); // around every camp something grows
    if (kind === 'long') for (const id of Object.keys(lines)) if (s.tokens[id].inventory.some((i) => i.used)) { const t = own(id); for (const i of t.inventory) delete i.used; }
    if (kind === 'long') for (const id of Object.keys(lines)) if (s.tokens[id].inventory.some((i) => i.charge?.spent)) for (const i of own(id).inventory) if (i.charge?.spent) i.charge = { ...i.charge, spent: false };
  });
  return r.ok ? done(`${REST_LABEL[kind]} for ${Object.keys(lines).map((id) => state.tokens[id].name).join(', ') || 'nobody – no sheets yet'}.`) : err(409, r.error);
}

export async function restRequest(user: AuthUser, method: string, body: unknown, repo: Repo): Promise<SceneResult> {
  const ask = body as Record<string, unknown> | null; if (method === 'POST' && ask && SLEEP_ACTIONS.has(String(ask.action))) return sleepRequest(user, repo, ask, async (ids) => { const s = (await repo.loadState(user.campaignId))?.state; const list = s ? (await restingHeroes(s, repo, user.campaignId)).filter((id) => ids.includes(id)) : []; if (!list.length) return;
    // whoever has signed out in bed takes what is at hand; without bedding or a meal the night brings no rest
    const short = new Set<string>(); await update(repo, user.campaignId, user.id, (st, _ob, own) => { short.clear(); for (const id of list) if (!kitBonus(st, id) && packKit(st, own, id, undefined)) short.add(id); });
    const fed = list.filter((id) => !short.has(id)); if (fed.length) await grantRest(user, repo, 'long', fed); });
  const cid = user.campaignId, stored = await repo.loadState(cid); if (!stored) return err(409, 'The campaign has not been initialised yet.');
  const state = stored.state, heroes = await restingHeroes(state, repo, cid), rest = restOf(state), gm = user.role === 'gm';
  const raiseAll = (id: string) => update(repo, cid, user.id, (s) => { for (const k of ['sceneDying', 'sceneEffects'] as const) if (s[k]) (s as unknown as Record<string, unknown>)[k] = structuredClone(s[k]); wakeAll(s, id); });
  const load = async (id: string) => { const row = await repo.loadSheet(cid, id); return { version: row?.version ?? 0, sheet: parseStoredSheet(row?.data), has: !!row }; };
  if (method === 'GET') {
    const list = await Promise.all(heroes.filter((id) => gm || user.tokenIds.includes(id)).map(async (id) => {
      const { sheet, has } = await load(id), hd = hitDice(sheet, rest.spent?.[id] ?? 0), extra = hpBonusOf(sheet, state.tokens[id], itemRulesOf(state));
      return { tokenId: id, name: state.tokens[id].name, hp: has && sheet.hitPoints ? { current: sheet.hitPoints.current, max: sheet.hitPoints.max + extra } : null, slots: spellSlotLevels(sheet).map((x) => ({ level: x.level, current: x.resource.current, max: x.resource.max ?? x.resource.current })), hitDice: hd, ...(fallenOf(state, id) ? { fallen: fallenOf(state, id) } : {}) };
    }));
    return { status: 200, body: { heroes: list, ...(gm ? { fight: (await fightsOf(state, repo, cid, heroes)).on.length > 0 } : {}) } };
  }
  const v = body as { action?: unknown; kind?: unknown; tokenId?: unknown; tokenIds?: unknown; dice?: unknown; kit?: unknown; level?: unknown; amount?: unknown } | null; if (method !== 'POST' || !v) return err(405, 'Method not allowed.');
  const kind: RestKind | null = v.kind === 'short' || v.kind === 'long' ? v.kind : null;
  if (v.action === 'vote' || v.action === 'unvote') {
    const id = String(v.tokenId ?? ''); if (!user.tokenIds.includes(id) || !heroes.includes(id)) return err(403, 'This is not your character.');
    if (v.action === 'vote' && (await fightsOf(state, repo, cid, heroes)).on.length) return err(409, 'Nobody rests in the middle of a fight.');
    const dice = Number.isInteger(v.dice) && (v.dice as number) >= 0 && (v.dice as number) <= 20 ? (v.dice as number) : null; let text = '';
    const r = await update(repo, cid, user.id, (s, _ob, own) => {
      const open = restOf(s).vote;
      if (v.action === 'vote' && (kind ?? open?.kind) === 'long') { const no = packKit(s, own, id, v.kit as { bed?: unknown; food?: unknown } | undefined); if (no) return no; }
      const q = restOf(s);
      if (v.action === 'unvote') { if (!open) return; const votes = { ...open.votes }; delete votes[id]; s.rest = { ...q, vote: Object.keys(votes).length ? { ...open, votes } : undefined }; text = 'Not ready yet.'; return; }
      const k = kind ?? open?.kind; if (!k) return 'Short or long rest?';
      if (open && open.kind !== k && Object.keys(open.votes).some((x) => x !== id)) return `The party is voting on a ${REST_LABEL[open.kind]} right now.`;
      const votes = { ...(open?.kind === k ? open.votes : {}), [id]: dice }, need = heroes;
      s.rest = { ...q, vote: { kind: k, at: open?.kind === k ? open.at : Date.now(), by: open?.kind === k ? open.by : id, need, names: Object.fromEntries(need.map((x) => [x, state.tokens[x].name])), votes } }; const yes = need.filter((x) => x in votes).length; text = yes === need.length ? `Everybody is ready for a ${REST_LABEL[k]}.` : `${REST_LABEL[k]}: ${yes} of ${need.length} are ready.`;
    });
    return r.ok ? done(text) : err(409, r.error);
  }
  // ---- APEX 4.8: an artificer puts magic into plain things, or takes it back (game/infusions.ts)
  if (v.action === 'infuse' || v.action === 'unfuse') {
    const w = v as { tokenId?: unknown; itemId?: unknown; infusion?: unknown }, id = String(w.tokenId ?? ''), x = infusion(w.infusion); if (!gm && !user.tokenIds.includes(id)) return err(403, 'This is not your character.');
    const lvl = classLevel((await load(id)).sheet, 'artificer') ?? 0, most = infusionsAt(lvl); if (!most) return err(409, 'Infusions come at artificer level 2.'); if (v.action === 'infuse' && !x) return err(400, 'Which infusion?');
    if ((await fightsOf(state, repo, cid, [id])).on.length) return err(409, 'Not in the middle of a fight.');
    const here = (await repo.sceneRuntime?.assignments(cid))?.find((a) => a.user_id === user.id)?.scene_id; if (!gm && !restingPlace(state, here)) return err(409, 'Infusing takes the quiet of a camp or a hideout.'); let text = '';
    const r = await update(repo, cid, user.id, (s, _ob, own) => {
      const all = infusedBy(s.tokens, id);
      if (v.action === 'unfuse') { const at = Object.values(s.tokens).find((t) => [...t.inventory, ...(t.stash ?? [])].some((i) => i.id === w.itemId && i.infusion?.by === id)); if (!at) return 'There is no infusion of yours in it.'; const t = own(at.id), i = [...t.inventory, ...(t.stash ?? [])].find((y) => y.id === w.itemId && y.infusion?.by === id)!; unfuse(i); text = `The magic leaves ${i.name}.`; return; }
      if (all.length >= most) return `You keep ${most} infusions at a time. End one first.`; if (all.some((i) => i.infusion!.id === x!.id)) return `${x!.name} is already in something else.`;
      const i = own(id).inventory.find((y) => y.id === w.itemId); if (!i) return 'Item not found.'; const no = infusionProblem(x!, i, lvl); if (no) return no; const name = i.name; infuse(i, x!, id, lvl); text = `${x!.name} goes into ${name} (${all.length + 1} of ${most}).`;
    });
    return r.ok ? done(text) : err(409, r.error);
  }
  if (!gm) return err(403, 'Only the GM grants a rest.');
  if (v.action === 'cancel') { const r = await update(repo, cid, user.id, (s) => { s.rest = { ...restOf(s), vote: undefined }; }); return r.ok ? done('The vote is closed.') : err(409, r.error); }
  if (v.action === 'endFight') { const f = await fightsOf(state, repo, cid, heroes), r = await update(repo, cid, user.id, (s) => { closeFights(s, [...f.on, ...f.stale]); }); return r.ok ? done(f.on.length ? 'The fight is over – everybody moves freely.' : 'No fight was running any more.') : err(409, r.error); }
  if (v.action === 'raise') {
    const id = String(v.tokenId ?? ''); if (!state.tokens[id]) return err(404, 'Character not found.');
    for (let i = 0; i < 5; i++) { const { sheet, version, has } = await load(id); if (!has || !sheet.hitPoints || sheet.hitPoints.current > 0) break; const h = applyHealing(sheet, 1, hpBonusOf(sheet, state.tokens[id], itemRulesOf(state))); if (!h.ok) break; if ((await repo.saveSheet(cid, id, h.sheet, version, user.id)) !== null) break; }
    const r = await raiseAll(id); return r.ok ? done(`${state.tokens[id].name} returns to life.`) : err(409, r.error);
  }
  if (v.action === 'heal' || v.action === 'slot') {
    const id = String(v.tokenId ?? ''); if (!state.tokens[id]) return err(404, 'Character not found.'); const amount = Number.isInteger(v.amount) ? Math.max(-20, Math.min(1000, v.amount as number)) : 1;
    for (let i = 0; i < 5; i++) {
      const { sheet, version, has } = await load(id); if (!has) return err(409, 'There is no character sheet yet.'); let next = structuredClone(sheet), text = '';
      if (v.action === 'heal') { const h = applyHealing(sheet, Math.max(0, amount), hpBonusOf(sheet, state.tokens[id], itemRulesOf(state))); if (!h.ok) return err(409, h.error); next = h.sheet; text = `${state.tokens[id].name}: +${Math.max(0, amount)} HP.`; }
      else { const s = spellSlotLevels(next).find((x) => x.level === v.level)?.resource; if (!s) return err(404, 'No such spell slot.'); s.current = Math.max(0, Math.min(s.max ?? s.current + amount, s.current + amount)); text = `${state.tokens[id].name}: level ${v.level} slots ${s.current}/${s.max ?? s.current}.`; }
      if ((await repo.saveSheet(cid, id, next, version, user.id)) !== null) { if (v.action === 'heal' && amount > 0 && fallenOf(state, id)) await raiseAll(id); else await settleFallen(user, repo, id).catch(() => undefined); return done(text); }
    }
    return err(409, 'The sheet is being changed elsewhere. Please try again.');
  }
  if (v.action === 'grant' && kind) {
    const ids = Array.isArray(v.tokenIds) ? v.tokenIds.filter((x): x is string => typeof x === 'string' && heroes.includes(x)) : heroes; if (!ids.length) return err(409, 'Nobody is there to rest.');
    return grantRest(user, repo, kind, ids);
  }
  return err(400, 'Unknown action.');
}
