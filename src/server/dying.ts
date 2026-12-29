/** APEX 3.8 – heroes at 0 hit points on a battle map, and the GM's quiet mercy (game/dying.ts has the rules). */
import { afterHurt, afterRoll, freshDying, type Dying } from '../game/dying.js';
import type { GameState } from '../game/types.js';
import type { AuthUser, Repo } from './repo.js';
import { parseMap } from '../campaign/maps.js';
import { addEffect, conditionEffect, effectsOf, endConcentration, removeEffect } from '../game/combatEffects.js';
import { activeEncounter, dropReadied } from '../game/sceneTurns.js';
import { pcActor, useEconomy, activeActors } from '../game/sceneActions.js';
import { logCombat } from '../game/sceneCombat.js';
import { pushFx } from '../game/sceneFx.js';
import { applyHealing } from '../game/abilities.js';
import { sceneContext } from './sceneRuntime.js';
import { sheetOf } from './sceneLocal.js';
import { battleFigures, feetBetween, mutate, positionOf, type Scene } from './sceneTurns.js';
import type { SceneResult } from './scenes.js';
import { partyOf } from '../game/obelisk.js';

type Ctx = { state: GameState | null; sceneId?: string } & Awaited<ReturnType<typeof sceneContext>>;
const fail = (status: number, error: string): SceneResult => ({ status, body: { error } });
const d20 = () => (crypto.getRandomValues(new Uint32Array(1))[0] % 20) + 1;
export const dyingOf = (s: Pick<GameState, 'sceneDying'>, sceneId: string, tokenId: string): Dying | undefined => s.sceneDying?.[sceneId]?.[tokenId];
const put = (s: GameState, sceneId: string, tokenId: string, x: Dying | null) => { const all = { ...(s.sceneDying?.[sceneId] ?? {}) }; if (x) all[tokenId] = x; else delete all[tokenId]; s.sceneDying = { ...(s.sceneDying ?? {}), [sceneId]: all }; };
const inTrial = (s: GameState, sceneId: string) => Object.values(s.obelisk?.runs ?? {}).some((r) => r.sceneId === sceneId);
/** Alone in a trial 0 hit points end it; in company friends can still help (APEX 4.0). */
const isPlayers = (s: GameState, sceneId: string) => !Object.values(s.obelisk?.runs ?? {}).some((r) => r.sceneId === sceneId && partyOf(r).length < 2);

/** The hero wakes up (or was never down): everything about dying goes. */
export function wake(s: GameState, sceneId: string, tokenId: string): boolean {
  const had = !!dyingOf(s, sceneId, tokenId); if (!had) return false; put(s, sceneId, tokenId, null);
  for (const e of effectsOf(s, sceneId, pcActor(tokenId)).filter((x) => x.key === 'unconscious' && x.name.startsWith('Down'))) removeEffect(s, sceneId, pcActor(tokenId), e.id);
  return true;
}
/** Out of every scene's list of the fallen (raised by the GM, or back home). */
export function wakeAll(s: GameState, tokenId: string): boolean { let any = false; for (const id of Object.keys(s.sceneDying ?? {})) any = wake(s, id, tokenId) || any; return any; }
/** A hero falls, or is struck while down. Mutates the state. */
export function fell(s: GameState, sceneId: string, tokenId: string, o: { over: number; max: number; by?: string }) {
  if (!isPlayers(s, sceneId)) return;
  const name = s.tokens[tokenId]?.name ?? 'A hero', actor = pcActor(tokenId), kill = o.over >= o.max;
  put(s, sceneId, tokenId, kill ? { ...freshDying(o.by), fail: 3, dead: true, last: { d: 0, at: Date.now(), kind: 'hurt', text: 'The blow was more than a body can bear.' } } : freshDying(o.by));
  addEffect(s, sceneId, actor, { ...conditionEffect('unconscious', undefined, () => `fx-down-${crypto.randomUUID().slice(0, 6)}`), name: 'Down (unconscious)' });
  endConcentration(s, sceneId, actor); dropReadied(s, sceneId, actor);
  pushFx(s, sceneId, [{ kind: 'act', from: actor, to: actor, label: kill ? '☠ is slain' : '💔 falls!', element: 'necrotic' }]);
  logCombat(s, sceneId, kill ? `☠ ${name} is slain – the blow was more than a body can bear.` : `💔 ${name} falls and is dying: a death save on every turn, until somebody helps.`);
}
export function struckDown(s: GameState, sceneId: string, tokenId: string, damage: number, max: number, crit = false): string {
  const x = dyingOf(s, sceneId, tokenId); if (!x || x.dead) return ''; const n = afterHurt(x, damage, max, Date.now(), crit), name = s.tokens[tokenId]?.name ?? 'The hero'; put(s, sceneId, tokenId, n);
  const t = n.dead ? `☠ ${name} is dead.` : `${name} is struck while down: ${n.fail} of 3 failures.`; pushFx(s, sceneId, [{ kind: 'act', from: pcActor(tokenId), to: pcActor(tokenId), label: n.dead ? '☠ dies' : `Death save failed ${n.fail}/3`, element: 'necrotic' }]); logCombat(s, sceneId, t); return ` ${t}`;
}

/** After anything that may have healed (or felled) somebody: hit points decide. */
export async function settleFallen(user: AuthUser, repo: Repo, only?: string): Promise<void> {
  const stored = await repo.loadState(user.campaignId); if (!stored) return; const wakes: Array<[string, string]> = [], falls: Array<[string, string, number]> = [], ctx = { ...(await sceneContext(repo, user.campaignId, stored.state)) } as Ctx;
  for (const [sceneId, list] of Object.entries(stored.state.sceneDying ?? {})) for (const [id, x] of Object.entries(list)) { if (x.dead || (only && only !== id)) continue; const hp = (await sheetOf(ctx, id).catch(() => null))?.hitPoints; if (hp && hp.current > 0) wakes.push([sceneId, id]); }
  if (only) for (const [sceneId, e] of Object.entries(stored.state.sceneEncounters ?? {})) if (e.status === 'active' && e.participants.some((p) => p.tokenId === only) && !dyingOf(stored.state, sceneId, only) && isPlayers(stored.state, sceneId)) { const sh = await sheetOf(ctx, only).catch(() => null); if (sh?.hitPoints && sh.hitPoints.current <= 0 && sh.hitPoints.max > 0 && !sh.wildShape) falls.push([sceneId, only, sh.hitPoints.max]); }
  if (!wakes.length && !falls.length) return;
  await mutate(user, repo, (s) => { const st = structuredClone(s); for (const [a, b] of wakes) if (wake(st, a, b)) { logCombat(st, a, `✨ ${st.tokens[b]?.name ?? 'A hero'} is back on their feet.`); pushFx(st, a, [{ kind: 'buff', to: pcActor(b), label: 'Awake again', element: 'heal' }]); } for (const [a, b, max] of falls) if (!dyingOf(st, a, b)) fell(st, a, b, { over: 0, max }); return { ok: true, state: st }; });
}

/** The death saving throw: the player's own click; ending the turn without it rolls it, too. */
export async function deathSave(user: AuthUser, repo: Repo, scene: Scene, tokenId: string): Promise<SceneResult> {
  if (user.role !== 'gm' && !user.tokenIds.includes(tokenId)) return fail(403, 'This is not your character.');
  const sceneId = scene.id, ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId } as Ctx, state = ctx.state, x = state && dyingOf(state, sceneId, tokenId); if (!state || !x) return fail(409, 'Not dying.');
  if (x.dead) return fail(409, 'The hero is dead.'); if (x.stable) return fail(409, 'Stable – no more death saves.');
  const enc = activeEncounter(state, sceneId), serial = enc?.turnSerial ?? 0;
  if (enc && !activeActors(enc).includes(pcActor(tokenId))) return fail(409, 'The death save comes on your turn.'); if (enc && x.rolled === serial) return fail(409, 'Already rolled this turn.');
  // the GM's mercy bends the die, unseen
  const mercy = !!state.sceneMercy?.[sceneId]?.heroes?.[tokenId]; let n = afterRoll(x, d20(), Date.now(), enc ? serial : undefined); for (let i = 0; mercy && n.dead && i < 200; i++) n = afterRoll(x, d20(), Date.now(), enc ? serial : undefined);
  if (mercy && n.dead) n = afterRoll(x, 10, Date.now(), enc ? serial : undefined);
  if (n.last!.kind === 'twenty') {
    const row = await repo.loadSheet(user.campaignId, tokenId), sheet = await sheetOf(ctx, tokenId), h = sheet.hitPoints ? applyHealing(sheet, 1) : null; if (h?.ok) await repo.saveSheet(user.campaignId, tokenId, h.sheet, row?.version ?? 0, user.id);
  }
  const r = await mutate(user, repo, (s) => {
    const st = structuredClone(s), now = dyingOf(st, sceneId, tokenId), name = st.tokens[tokenId]?.name ?? 'The hero'; if (!now || (enc && now.rolled === serial)) return { ok: false, error: 'Already rolled.' };
    const up = n.last!.kind === 'twenty'; if (up) wake(st, sceneId, tokenId); else put(st, sceneId, tokenId, n);
    if (mercy && st.sceneMercy?.[sceneId]?.heroes) delete st.sceneMercy[sceneId].heroes![tokenId];
    pushFx(st, sceneId, [{ kind: up ? 'heal' : 'act', from: pcActor(tokenId), to: pcActor(tokenId), ...(up ? { amount: 1 } : {}), label: up ? 'Natural 20 – awake!' : n.dead ? '☠ dies' : n.stable ? 'is stable' : `Death save ${n.last!.d} – ${n.last!.d >= 10 ? 'success' : 'failure'} (${n.ok} ✓ ${n.fail} ✗)`, element: up || n.last!.d >= 10 ? 'radiant' : 'necrotic' }]);
    logCombat(st, sceneId, `${n.dead ? '☠ ' : ''}${name}: death save ${n.last!.d}. ${up ? 'Awake again with 1 hit point!' : n.dead ? `${name} is dead.` : n.stable ? 'Stable.' : `${n.ok} successes, ${n.fail} failures.`}`);
    return { ok: true, state: st, message: n.last!.text };
  });
  return r.status === 200 ? { ...r, body: { ...(r.body as object), save: n } } : r;
}

/** Stabilise somebody next to you: Medicine DC 10 with the action. The GM may bring a dead hero back. */
export async function helpFallen(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const sceneId = scene.id, target = String(v.target ?? ''), ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId } as Ctx, state = ctx.state, x = state && dyingOf(state, sceneId, target); if (!state || !x) return fail(409, 'Nobody is dying there.'); const name = state.tokens[target]?.name ?? 'The hero';
  if (v.action === 'raise') {
    if (user.role !== 'gm') return fail(403, 'Only the GM decides that.');
    const row = await repo.loadSheet(user.campaignId, target), sheet = await sheetOf(ctx, target), h = sheet.hitPoints ? applyHealing(sheet, 1) : null; if (h?.ok) await repo.saveSheet(user.campaignId, target, h.sheet, row?.version ?? 0, user.id);
    return mutate(user, repo, (s) => { const st = structuredClone(s); wake(st, sceneId, target); pushFx(st, sceneId, [{ kind: 'heal', to: pcActor(target), amount: 1, label: 'Returns to life', element: 'heal' }]); logCombat(st, sceneId, `✨ ${name} returns to life.`); return { ok: true, state: st, message: `${name} returns to life with 1 hit point.` }; });
  }
  const by = String(v.tokenId ?? ''), map = parseMap(scene.published_metadata); if (user.role !== 'gm' && !user.tokenIds.includes(by)) return fail(403, 'This is not your character.'); if (x.dead) return fail(409, `${name} is dead.`); if (x.stable) return fail(409, `${name} is stable already.`); if (!map?.hex) return fail(400, 'Needs a battle map.');
  const figures = await battleFigures(ctx, sceneId, map), a = positionOf(figures, { kind: 'pc', tokenId: by }), b = positionOf(figures, { kind: 'pc', tokenId: target }); if (!a || !b || feetBetween(map)(a, b) > 5) return fail(422, `Stand next to ${name} (5 ft).`);
  const sheet = await sheetOf(ctx, by), med = sheet.skills.find((k) => /medicine/i.test(k.name)), wis = sheet.attributes.find((k) => /^wis/i.test(k.name)), bonus = Number(/[+-]?\d+/.exec(med?.value || wis?.modifier || '')?.[0] ?? 0), d = d20(), ok = d + bonus >= 10;
  return mutate(user, repo, (s) => {
    const st = structuredClone(s), now = dyingOf(st, sceneId, target); if (!now || now.stable || now.dead) return { ok: false, error: 'Too late.' };
    const e = st.sceneEncounters?.[sceneId], err = useEconomy(e?.status === 'active' ? e : null, pcActor(by), 'action', { gm: user.role === 'gm' }); if (err) return { ok: false, error: err }; if (e) e.version++;
    if (ok) put(st, sceneId, target, { ...now, stable: true }); const text = `${st.tokens[by]?.name ?? 'A friend'} tends to ${name}: Medicine d20 ${d} ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)} = ${d + bonus} vs DC 10 → ${ok ? `${name} is stable` : 'the bleeding does not stop'}.`;
    pushFx(st, sceneId, [{ kind: ok ? 'heal' : 'act', from: pcActor(by), to: pcActor(target), label: ok ? 'Stable' : 'Medicine fails', element: 'heal' }]); logCombat(st, sceneId, text); return { ok: true, state: st, message: text };
  });
}

/** Turns nobody can play (stable, dead) pass by themselves; a dying hero whose turn ends unrolled rolls now. */
export const mustRoll = (s: GameState, sceneId: string): string[] => { const e = activeEncounter(s, sceneId); return e ? activeActors(e).filter((a) => a.startsWith('pc-')).map((a) => a.slice(3)).filter((id) => { const x = dyingOf(s, sceneId, id); return !!x && !x.dead && !x.stable && x.rolled !== (e.turnSerial ?? 0); }) : []; };
export const idleTurn = (s: GameState, sceneId: string): boolean => { const e = activeEncounter(s, sceneId); if (!e) return false; const on = activeActors(e); return on.length > 0 && on.every((a) => { const x = a.startsWith('pc-') ? dyingOf(s, sceneId, a.slice(3)) : undefined; return !!x && (!!x.dead || !!x.stable); }) && e.participants.some((p) => !(p.tokenId && dyingOf(s, sceneId, p.tokenId))); };

// ---------------------------------------------------------------- the GM's warning and mercy (players never hear of it)
export interface Threat { id: string; kind: 'down' | 'death'; tokenId: string; name: string; by: string; what: string; until: number; decided?: boolean }
export interface Mercy { heroes?: Record<string, true>; threat?: Threat & { step: unknown; turn: string } }
/** GM: spare a hero, or let it happen. */
export function mercyRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> | SceneResult {
  if (user.role !== 'gm') return fail(403, 'Only the GM.'); const id = String(v.tokenId ?? '');
  return mutate(user, repo, (s) => {
    if (!s.tokens[id] || inTrial(s, scene.id)) return { ok: false, error: 'No mercy here.' }; const st = structuredClone(s), m: Mercy = { ...(st.sceneMercy?.[scene.id] ?? {}) }; m.heroes = { ...(m.heroes ?? {}) };
    if (v.on === true) m.heroes[id] = true; else delete m.heroes[id]; if (m.threat?.tokenId === id) m.threat = { ...m.threat, decided: true };
    st.sceneMercy = { ...(st.sceneMercy ?? {}), [scene.id]: m }; return { ok: true, state: st, message: v.on === true ? `Quiet mercy for ${s.tokens[id].name}: the next blow that would be the last one goes wrong.` : 'Fate takes its course.' };
  });
}
export const dropMercy = (s: GameState, sceneId: string, tokenId: string) => { const m = s.sceneMercy?.[sceneId]; if (m?.heroes) delete m.heroes[tokenId]; };
export const spared = (s: Pick<GameState, 'sceneMercy'> | null | undefined, sceneId: string | undefined, tokenId: string) => !!(s && sceneId && s.sceneMercy?.[sceneId]?.heroes?.[tokenId]);
