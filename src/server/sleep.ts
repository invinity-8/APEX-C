/** APEX 4.6 – sleeping in the hideout: lying down, getting up, the night that passes when everybody sleeps, and its long rest. */
import { kitBonus, packKit } from './rest.js';
import type { GameState } from '../game/types.js';
import { parseKey, distance, hexKey, type HexKey } from '../game/hex.js';
import { decodeTiles, hexAt } from '../campaign/hexScene.js';
import { parseMap, type SceneMap } from '../campaign/maps.js';
import { downtimeOf } from '../game/downtime.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { isSeat, SLEEP_MS, agreed, bedFor, calm, dawnAfter, eveningAfter, passTime, spotOf, wishOf, type SleepState, type SleepWish } from '../game/sleep.js';
import { nowMinute } from '../game/worldTime.js';
import { placePc } from './sceneMotion.js';
import { sceneContext } from './sceneRuntime.js';
import { update } from './obelisk.js';
import type { AuthUser, Repo } from './repo.js';
import type { SceneResult } from './scenes.js';

const err = (status: number, error: string): SceneResult => ({ status, body: { error } });
const done = (message: string): SceneResult => ({ status: 200, body: { ok: true, message } });
const ONLINE_MS = 90_000;
export const sleepOf = (s: Pick<GameState, 'sleep'>): SleepState => s.sleep ?? { beds: {} };
/** A map to rest on: the camp, a hideout of somebody, the group hideout. */
export function restingPlace(s: GameState, sceneId: string | null | undefined): boolean { const d = downtimeOf(s); return !!sceneId && (sceneId === d.campSceneId || sceneId === d.group?.sceneId || Object.values(d.hideouts).some((h) => h.sceneId === sceneId)); }
type Grant = (ids: string[]) => Promise<unknown>;

/** The heroes that have to agree: one for every player who is online (the one that lies already, else the first of the profile). */
async function needed(repo: Repo, cid: string, s: GameState, self?: AuthUser): Promise<Array<{ id: string; name: string }>> {
  const [profiles, seen] = await Promise.all([repo.profiles(cid), repo.sessionPresence(cid)]), away = new Set(Object.values(s.obelisk?.runs ?? {}).flatMap((r) => r.tokenIds)), beds = sleepOf(s).beds;
  return profiles.filter((p) => p.role === 'player' && p.active && (p.userId === self?.id || (!!seen[p.key]?.lastSeenAt && Date.now() - Date.parse(seen[p.key].lastSeenAt!) < ONLINE_MS))).flatMap((p) => {
    const mine = p.tokenIds.filter((id) => s.tokens[id]?.kind === 'player' && !away.has(id)), id = mine.find((x) => beds[x]) ?? mine[0]; return id ? [{ id, name: s.tokens[id].name }] : [];
  });
}
const put = (s: GameState, change: (x: SleepState) => SleepState | undefined) => { const next = change({ ...sleepOf(s), beds: { ...sleepOf(s).beds } }); if (next && (Object.keys(next.beds).length || next.night)) s.sleep = next; else delete s.sleep; };
/** All who count lie: the time flies. Whoever wants to sleep while others are up sleeps alone. Mutates the state. */
function settle(s: GameState, need: Array<{ id: string; name: string }>, now = Date.now()): string | null {
  const x = sleepOf(s); if (x.night) return null; if (s.sleep) s.sleep = { ...s.sleep, need };
  const kind = agreed(x, need.map((n) => n.id));
  if (kind) {
    const until = (kind === 'morning' ? dawnAfter : eveningAfter)(nowMinute(s.worldTime ?? { minute: 20 * 60 }, now)); s.worldTime = passTime(s.worldTime, until, now);
    s.sleep = { beds: Object.fromEntries(Object.entries(x.beds).map(([id, { nap: _n, ...b }]) => [id, b])), need, night: { since: now, who: Object.keys(x.beds), until, kind } };
    return kind === 'morning' ? 'You sleep. In a moment it is morning, and you are rested.' : 'You wait. In a moment it is evening.';
  }
  let alone = false; const beds = Object.fromEntries(Object.entries(x.beds).map(([id, b]) => { if (wishOf(b) !== 'morning' || b.nap || b.out) return [id, b]; alone = true; return [id, { ...b, nap: now + Math.round(SLEEP_MS * (1 - (kitBonus(s, id)?.fast ?? 0) / 100)) }]; }));
  if (!alone) return null; s.sleep = { ...x, beds, need }; return 'You sleep while the others are up. In a moment you are rested.';
}

/** Lays heroes of this player down where they stand. `out`: the player signs out (nothing happens away from home). */
export async function layDown(user: AuthUser, repo: Repo, opts: { tokenId?: string; hex?: HexKey; out?: boolean; yes?: SleepWish }): Promise<SceneResult> {
  const cid = user.campaignId, state = (await repo.loadState(cid))?.state; if (!state || !repo.sceneRuntime) return err(409, 'Not possible right now.');
  const a = (await repo.sceneRuntime.assignments(cid)).find((x) => x.user_id === user.id); if (!restingPlace(state, a?.scene_id)) return err(409, 'You can lie down in a camp or in a hideout.');
  const sceneId = a!.scene_id!, map = parseMap((await repo.sceneRuntime.scene(cid, sceneId))?.published_metadata), ids = (opts.tokenId ? [opts.tokenId] : user.tokenIds).filter((id) => user.tokenIds.includes(id) && state.tokens[id]?.kind === 'player');
  if (!map?.hex || !ids.length) return err(409, 'There is no place to sleep here.'); if (activeEncounter(state, sceneId)) return err(409, 'Nobody sleeps in the middle of a fight.');
  const pcs = await (await sceneContext(repo, cid)).pcs!(sceneId, map), beds = sleepOf(state).beds;
  const taken = new Set<string>([...Object.entries(beds).filter(([id, b]) => b.scene === sceneId && !ids.includes(id)).map(([, b]) => b.hex), ...pcs.filter((p) => !ids.includes(p.tokenId)).map((p) => hexKey(hexAt(map, p)))]), at: Record<string, HexKey> = {};
  for (const id of ids) {
    const p = pcs.find((x) => x.tokenId === id); if (!p) continue; const from = hexAt(map, p), k = bedFor(map, from, taken, opts.hex); taken.add(k); at[id] = k;
    if (distance(from, hexAt(map, spotOf(map, k))) > 0) { const r = await placePc(user, repo, sceneId, id, spotOf(map, k)); if (r.status !== 200) at[id] = hexKey(from); }
  }
  if (!Object.keys(at).length) return err(409, 'Your character is not on this map.');
  const need = await needed(repo, cid, state, opts.out ? undefined : user); let text = opts.out ? 'Sleep well.' : 'You lie down.';
  const r = await update(repo, cid, user.id, (s) => {
    const now = Date.now(); put(s, (x) => ({ ...x, beds: { ...x.beds, ...Object.fromEntries(Object.entries(at).map(([id, hex]) => [id, { scene: sceneId, hex, at: now, ...(opts.out ? { out: true } : {}), ...(opts.yes ?? x.beds[id]?.yes ? { yes: opts.yes ?? x.beds[id]!.yes } : {}) }])) } }));
    if (!s.worldTime) { const h = new Date(now); s.worldTime = { minute: h.getUTCHours() * 60 + h.getUTCMinutes(), season: 'summer', snow: 0, runningSince: now, rate: 1 }; }
    text = settle(s, opts.out ? need.filter((n) => !user.tokenIds.includes(n.id)) : need, now) ?? text;
  });
  return r.ok ? done(text) : err(409, r.error);
}

/** The time has flown: whoever slept gets the long rest (once), and the clock is the real one again. */
async function dawn(user: AuthUser, repo: Repo, grant: Grant): Promise<SceneResult> {
  let who: string[] = [], rested = true;
  const r = await update(repo, user.campaignId, user.id, (s) => {
    const n = sleepOf(s).night, now = Date.now(); if (!n || !s.worldTime) return 'Nobody sleeps right now.'; if (nowMinute(s.worldTime, now) < n.until - 0.01) return 'Not yet.';
    rested = n.kind !== 'evening'; who = rested ? n.who.filter((id) => s.tokens[id]) : []; s.worldTime = calm(s.worldTime, now); put(s, (x) => ({ beds: Object.fromEntries(Object.entries(x.beds).filter(([, b]) => b.out)) }));
  });
  if (!r.ok) return err(409, r.error); if (who.length) await grant(who); return done(rested ? 'Good morning. The long rest has done its work.' : 'It is evening.');
}
/** Whoever slept alone wakes: the rest is theirs, the clock of the world has not moved. */
async function wakeRested(user: AuthUser, repo: Repo, grant: Grant): Promise<SceneResult> {
  let who: string[] = [];
  const r = await update(repo, user.campaignId, user.id, (s) => { const now = Date.now(); who = Object.entries(sleepOf(s).beds).filter(([id, b]) => b.nap && b.nap <= now && s.tokens[id]).map(([id]) => id); if (!who.length) return 'Not yet.'; put(s, (x) => { for (const id of who) delete x.beds[id]; return x; }); });
  if (!r.ok) return err(409, r.error); await grant(who); return done('You wake up rested.');
}

/** APEX 4.9 – sits down on a bench or a chair beside one. Getting up is walking away. */
async function sitDown(user: AuthUser, repo: Repo, v: Record<string, unknown>): Promise<SceneResult> {
  const cid = user.campaignId, id = String(v.tokenId), hex = String(v.hex) as HexKey, state = (await repo.loadState(cid))?.state; if (!state || !repo.sceneRuntime) return err(409, 'Not possible right now.'); if (!user.tokenIds.includes(id) || !/^-?\d{1,3},-?\d{1,3}$/.test(hex)) return err(400, 'Choose a seat.');
  const sceneId = (await repo.sceneRuntime.assignments(cid)).find((x) => x.user_id === user.id)?.scene_id, map = sceneId ? parseMap((await repo.sceneRuntime.scene(cid, sceneId))?.published_metadata) : null; if (!sceneId || !map?.hex) return err(409, 'There is nothing to sit on here.');
  if (activeEncounter(state, sceneId)) return err(409, 'Nobody sits down in the middle of a fight.'); if (!isSeat(decodeTiles(map.hex).get(hex)?.id)) return err(409, 'That is nothing to sit on.');
  const pcs = await (await sceneContext(repo, cid)).pcs!(sceneId, map), me = pcs.find((p) => p.tokenId === id); if (!me) return err(409, 'Your character is not on this map.'); if (pcs.some((p) => p.tokenId !== id && hexKey(hexAt(map, p)) === hex)) return err(409, 'Somebody sits there already.');
  if (distance(hexAt(map, me), parseKey(hex)) > 1) return err(409, 'Too far away.'); if (hexKey(hexAt(map, me)) !== hex) { const r = await placePc(user, repo, sceneId, id, spotOf(map, hex)); if (r.status !== 200) return r; }
  const r = await update(repo, cid, user.id, (s) => { s.sitting = { ...(s.sitting ?? {}), [id]: { scene: sceneId, hex } }; }); return r.ok ? done('') : err(409, r.error);
}
export const SLEEP_ACTIONS = new Set(['sit', 'sleep', 'wake', 'agree', 'nightCheck', 'nightRate']);
export async function sleepRequest(user: AuthUser, repo: Repo, v: Record<string, unknown>, grant: Grant): Promise<SceneResult> {
  const cid = user.campaignId, gm = user.role === 'gm', wish = (x: unknown): SleepWish | undefined => (x === 'evening' ? 'evening' : x === 'morning' || x === true ? 'morning' : undefined);
  if (v.action === 'sit') return sitDown(user, repo, v);
  // lying down and agreeing at once
  if (v.action === 'sleep' && !gm && wish(v.yes) === 'morning') { const lie = await sleepRequest(user, repo, { ...v, yes: undefined }, grant); return lie.status === 200 ? sleepRequest(user, repo, { action: 'agree', yes: 'morning', kits: v.kits }, grant) : lie; }
  if (v.action === 'sleep') return gm ? err(403, 'The Game Master does not sleep.') : layDown(user, repo, { ...(typeof v.tokenId === 'string' ? { tokenId: v.tokenId } : {}), ...(typeof v.hex === 'string' && /^-?\d{1,3},-?\d{1,3}$/.test(v.hex) ? { hex: v.hex as HexKey } : {}), ...(wish(v.yes) === 'evening' ? { yes: 'evening' as const } : {}) });
  if (v.action === 'wake') { // up again; somebody who gets up while the time flies stops it
    const ids = gm && typeof v.tokenId === 'string' ? [v.tokenId] : user.tokenIds; let text = '';
    const r = await update(repo, cid, user.id, (s) => { const x = sleepOf(s), mine = ids.filter((id) => x.beds[id]); if (!mine.length) return; text = `${mine.map((id) => s.tokens[id]?.name ?? 'A hero').join(', ')} ${mine.length > 1 ? 'are' : 'is'} up.`; const broken = !!x.night && mine.some((id) => x.night!.who.includes(id)); if (broken && s.worldTime) s.worldTime = calm(s.worldTime); put(s, (y) => { for (const id of mine) delete y.beds[id]; if (broken) delete y.night; return y; }); });
    return r.ok ? done(text) : err(409, r.error);
  }
  if (v.action === 'nightRate') {
    if (!gm) return err(403, 'Only the GM does this.'); const rate = v.rate; if (rate !== 0 && rate !== 'dawn') return err(400, 'Unknown pace.');
    const r = await update(repo, cid, user.id, (s) => { const n = sleepOf(s).night; if (!n || !s.worldTime) return 'Nobody sleeps right now.'; if (rate === 0) { s.worldTime = calm(s.worldTime); put(s, ({ night: _n, ...x }) => ({ ...x, beds: Object.fromEntries(Object.entries(x.beds).map(([id, { yes: _y, ...b }]) => [id, b])) })); } else s.worldTime = { ...calm(s.worldTime), minute: n.until }; });
    return !r.ok ? err(409, r.error) : rate === 'dawn' ? dawn(user, repo, grant) : done('The time runs as usual again. Nobody has rested.');
  }
  if (v.action === 'agree' || v.action === 'nightCheck') {
    const s0 = (await repo.loadState(cid))?.state; if (!s0) return err(409, 'Not possible right now.'); const x0 = sleepOf(s0), now = Date.now();
    if (x0.night) return s0.worldTime && nowMinute(s0.worldTime) >= x0.night.until - 0.01 ? dawn(user, repo, grant) : done('');
    if (v.action === 'nightCheck' && Object.values(x0.beds).some((b) => b.nap && b.nap <= now)) return wakeRested(user, repo, grant);
    const need = await needed(repo, cid, s0, gm ? undefined : user), same = JSON.stringify(need) === JSON.stringify(x0.need ?? null);
    if (v.action === 'nightCheck' && same && !agreed(x0, need.map((n) => n.id))) return done('');
    let text = '';
    const r = await update(repo, cid, user.id, (s, _ob, own) => {
      const x = sleepOf(s), mine = user.tokenIds.filter((id) => x.beds[id]);
      if (v.action === 'agree') { if (!mine.length) return 'Lie down first.'; const w = v.yes === false ? undefined : wish(v.yes) ?? 'morning';
        // APEX 4.8 – a long rest takes bedding and a meal
        if (w === 'morning') for (const id of mine) { const no = packKit(s, own, id, (v.kits as Record<string, { bed?: unknown; food?: unknown }> | undefined)?.[id]); if (no) return no; } put(s, (y) => { for (const id of mine) { const { yes: _y, nap: _n, ...b } = y.beds[id]; y.beds[id] = { ...b, ...(w ? { yes: w } : {}) }; } return y; }); }
      if (!s.sleep) return; text = settle(s, need) ?? (v.action === 'agree' ? (v.yes === false ? 'Not yet.' : 'The evening comes as soon as everybody who is online lies down, too.') : '');
    });
    return r.ok ? done(text) : err(409, r.error);
  }
  return err(400, 'Unknown action.');
}
/** Whoever sleeps or sits on this map and is still where they lay or sat down. */
export const sleepersOn = (s: Pick<GameState, 'sleep' | 'sitting'>, sceneId: string, map: SceneMap, pcs: Array<{ tokenId: string; x: number; y: number }>): { asleep?: string[]; seated?: string[] } => {
  if (!map.hex || (!s.sleep && !s.sitting)) return {}; const there = (b: { scene: string; hex: string } | undefined, p: { x: number; y: number }) => b?.scene === sceneId && b.hex === hexKey(hexAt(map, p));
  const asleep = pcs.filter((p) => there(s.sleep?.beds[p.tokenId], p)).map((p) => p.tokenId), seated = pcs.filter((p) => !asleep.includes(p.tokenId) && there(s.sitting?.[p.tokenId], p)).map((p) => p.tokenId); return { ...(asleep.length ? { asleep } : {}), ...(seated.length ? { seated } : {}) };
};
