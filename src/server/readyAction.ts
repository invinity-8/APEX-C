/**
 * APEX 3.1 – Ready on the server: preparing (action), watching the triggers and doing it (reaction). The rules live in
 * `game/ready.ts`; attacks, spells and moves run through the same code as on a normal turn (sceneTurns.ts).
 */
import type { GameState } from '../game/types.js';
import type { AuthUser, Repo } from './repo.js';
import type { SceneMap } from '../campaign/maps.js';
import { parseMap } from '../campaign/maps.js';
import { hexKeyAt, sheetOf } from './sceneLocal.js';
import { hexMovementCost } from '../campaign/hexScene.js';
import { addOffers, characterLevel, firstOpportunity, npcActor, pcActor, planSpell, reactionUsed, reactionsOf, spend, spendSlot, takeStandardAction, useEconomy, type Figure } from '../game/sceneActions.js';
import { concentrationOf, effectiveSpeed, hiddenOf, speedZero, startConcentration } from '../game/combatEffects.js';
import { activeEncounter, dropReadied } from '../game/sceneTurns.js';
import { heldSpell, readyStop, triggerText, READY_DO, READY_WHEN, type ReadiedAction, type ReadyDo, type ReadyWhen, type Watcher } from '../game/ready.js';
import { enemiesOf, logCombat, updateEnemy } from '../game/sceneCombat.js';
import { spellEffectOf, spellHealing } from '../game/spellEffects.js';
import { parseArea } from '../campaign/hexArea.js';
import { sceneSpeed } from './sceneLocal.js';
import { sceneContext } from './sceneRuntime.js';
import { placePc } from './sceneMotion.js';
import { pushFx } from '../game/sceneFx.js';
import { actorOf, battleFigures, castRequest, controls, feetBetween, inReach, incapacitated, mutate, nameOf, playerInScene, positionOf, sideOf, strikeOf, strikeRequest, type Scene, type Side } from './sceneTurns.js';
import type { SceneResult } from './scenes.js';

const figureActor = (f: Figure) => (f.kind === 'pc' ? pcActor(f.id) : npcActor(f.id));
const sideFrom = (actor: string): Side => (actor.startsWith('pc-') ? { kind: 'pc', tokenId: actor.slice(3) } : { kind: 'npc', id: actor.slice(4) });
const fail = (status: number, error: string): SceneResult => ({ status, body: { error } });

/** The readied action is used up or lost: gone together with its open questions. */
export function consumeReady(state: GameState, sceneId: string, actor: string) {
  dropReadied(state, sceneId, actor);
  if (state.sceneReactions?.[sceneId]) state.sceneReactions = { ...state.sceneReactions, [sceneId]: reactionsOf(state, sceneId).filter((r) => !(r.kind === 'ready' && `${r.reactor.kind}-${r.reactor.id}` === actor)) };
}

/** Who has something readied and could still react. */
function watching(state: GameState, sceneId: string, figures: Figure[]): Array<{ f: Figure; actor: string; ready: ReadiedAction }> {
  const e = activeEncounter(state, sceneId);
  if (!e) return [];
  return Object.entries(state.sceneReadied?.[sceneId] ?? {}).flatMap(([actor, ready]) => {
    const f = figures.find((x) => figureActor(x) === actor);
    const asked = reactionsOf(state, sceneId).some((r) => r.kind === 'ready' && `${r.reactor.kind}-${r.reactor.id}` === actor);
    return f && !f.down && !asked && !reactionUsed(e, actor) && !incapacitated(state, sceneId, actor) ? [{ f, actor, ready }] : [];
  });
}

/** The first point of a move that sets off readied actions. A sneaking creature nobody has noticed sets off nothing. */
export function readyOnMove(state: GameState, sceneId: string, map: SceneMap, mover: Figure, points: Array<{ x: number; y: number; z?: number }>, figures: Figure[], declined: string[]): { stop: number; reactors: Figure[] } | null {
  const me = figureActor(mover);
  if (hiddenOf(state, sceneId, me)) return null;
  const all = watching(state, sceneId, figures).filter((w) => w.f.side !== mover.side && !declined.includes(`ready:${w.actor}`));
  const watchers: Watcher[] = all.map((w) => ({ actor: w.actor, when: w.ready.when ?? 'custom', only: w.ready.only, covers: (i) => inReach(map, w.f, points[i], w.ready.withinFt ?? 5).ok }));
  const hit = readyStop(me, points.length, watchers);
  if (!hit) return null;
  // never stop on top of somebody the mover only passes
  const taken = new Set(figures.filter((f) => f !== mover && !f.down).map((f) => hexKeyAt(map, f)));
  let stop = hit.stop;
  while (stop < points.length - 1 && taken.has(hexKeyAt(map, points[stop]))) stop++;
  return { stop, reactors: all.filter((w) => hit.actors.includes(w.actor)).map((w) => w.f) };
}

export const readyOffer = (state: GameState, sceneId: string, reactor: Figure, target: { kind: 'pc' | 'npc'; id: string; name: string }, from: { x: number; y: number }, moveId?: string) => {
  const ready = state.sceneReadied?.[sceneId]?.[figureActor(reactor)];
  return { id: `ro-${crypto.randomUUID().slice(0, 8)}`, kind: 'ready' as const, what: ready?.label ?? 'attack', trigger: ready?.trigger, reactor: { kind: reactor.kind, id: reactor.id, name: reactor.name }, target, turnSerial: activeEncounter(state, sceneId)?.turnSerial ?? 0, at: new Date().toISOString(), from: { x: from.x, y: from.y }, ...(moveId ? { moveId } : {}) };
};

/** An attack or spell is done: whoever waited for it is asked now (inside the state write). */
export function readyOnAttack(state: GameState, sceneId: string, map: SceneMap, figures: Figure[], attacker: string) {
  const a = figures.find((f) => figureActor(f) === attacker);
  if (!a || !state.sceneReadied?.[sceneId]) return;
  addOffers(state, sceneId, watching(state, sceneId, figures)
    .filter((w) => w.ready.when === 'attack' && w.f.side !== a.side && (!w.ready.only || w.ready.only === attacker) && inReach(map, w.f, a, w.ready.withinFt ?? 5).ok)
    .map((w) => readyOffer(state, sceneId, w.f, { kind: a.kind, id: a.id, name: a.name }, a)));
}

/** Ready: spends the action now; a spell also spends its slot and is held with concentration. */
export async function prepareReady(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const who = sideOf(v.actor), sceneId = scene.id;
  if (!who || !controls(user, who)) return fail(400, 'Invalid readied action.');
  if (!(await playerInScene(user, repo, sceneId))) return fail(409, 'You are not in this scene.');
  const kind: ReadyDo = READY_DO.find((k) => k === v.kind) ?? 'attack';
  const when: ReadyWhen = READY_WHEN.find((w) => w === v.when) ?? 'custom';
  const text = typeof v.trigger === 'string' ? v.trigger.trim() : '';
  if (when === 'custom' && !text) return fail(400, 'Say what you are waiting for.');
  const map = parseMap(scene.published_metadata);
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId };
  if (!map?.hex || !ctx.state) return fail(400, 'Actions are readied on battle maps.');
  const actor = actorOf(who), name = nameOf(ctx.state, sceneId, who);
  if (incapacitated(ctx.state, sceneId, actor)) return fail(409, `${name} is incapacitated.`);
  let label = 'an action', range = 60, max = 600;
  let spell: { id: string; slotLevel: number } | null = null;
  let forActor: string | undefined;
  const attackIndex = Number.isSafeInteger(v.attackIndex) ? (v.attackIndex as number) : 0;
  if (kind === 'attack') {
    const strike = await strikeOf(ctx, who, attackIndex);
    if (typeof strike === 'string') return fail(422, strike);
    label = strike.name.replace(' (equipped)', ''); range = strike.rangeFt ?? strike.reachFt; max = strike.longRangeFt ?? range;
  } else if (kind === 'spell') {
    if (who.kind !== 'pc' || typeof v.spellId !== 'string' || !Number.isSafeInteger(v.slotLevel)) return fail(400, 'Choose a spell to ready.');
    const sheet = await sheetOf(ctx, who.tokenId);
    if (sheet.wildShape) return fail(409, `No spellcasting in Wild Shape (${sheet.wildShape.formName}).`);
    const plan = planSpell(sheet, v.spellId, v.slotLevel as number, characterLevel(sheet));
    if ('error' in plan) return fail(422, plan.error);
    if (plan.bonusAction || plan.reaction || /minute|hour/i.test(plan.spell.castingTime)) return fail(422, `Only spells with a casting time of one action can be readied (${plan.spell.name}: ${plan.spell.castingTime}).`);
    label = plan.spell.name; spell = { id: v.spellId, slotLevel: plan.slotLevel };
    range = max = plan.rangeFt ?? parseArea(`${plan.spell.range} ${plan.spell.description}`)?.sizeFt ?? 60;
    const t = v.forTarget ? sideOf(v.forTarget) : null;
    if (t) forActor = actorOf(t);
  } else if (kind === 'move') label = 'a move';
  else label = (typeof v.what === 'string' ? v.what.trim().slice(0, 60) : '') || 'an action';
  const wanted = Number.isFinite(v.withinFt) ? Math.max(5, Math.min(600, Math.round(Number(v.withinFt) / 5) * 5)) : range;
  // a support spell does not have to reach the enemy that sets it off
  const withinFt = Math.max(5, kind === 'attack' || (kind === 'spell' && !forActor) ? Math.min(wanted, max) : wanted);
  const onlySide = v.only ? sideOf(v.only) : null;
  const trigger = triggerText(when, withinFt, onlySide ? nameOf(ctx.state, sceneId, onlySide) : undefined, text);
  const pre = useEconomy(activeEncounter(structuredClone(ctx.state), sceneId), actor, 'action', { gm: user.role === 'gm' });
  if (pre) return fail(409, pre);
  if (!activeEncounter(ctx.state, sceneId)) return fail(409, 'Actions are readied while initiative runs.');
  if (spell?.slotLevel && who.kind === 'pc') {
    const row = await repo.loadSheet(user.campaignId, who.tokenId);
    if ((await repo.saveSheet(user.campaignId, who.tokenId, spendSlot(await sheetOf(ctx, who.tokenId), spell.slotLevel), row?.version ?? 0, user.id)) === null) return fail(409, 'The character sheet changed meanwhile – try again.');
  }
  return mutate(user, repo, (s) => {
    const r = takeStandardAction(s, sceneId, actor, name, 'ready', false, user.role === 'gm');
    if (!r.ok) return r;
    const st = r.state;
    dropReadied(st, sceneId, actor);
    const ready: ReadiedAction = { kind, label, when, withinFt, trigger, readiedSerial: st.sceneEncounters?.[sceneId]?.turnSerial ?? 0, ...(kind === 'attack' ? { attackIndex } : {}), ...(spell ? { spellId: spell.id, slotLevel: spell.slotLevel } : {}), ...(forActor ? { forActor } : {}), ...(onlySide ? { only: actorOf(onlySide) } : {}) };
    st.sceneReadied = { ...(st.sceneReadied ?? {}), [sceneId]: { ...(st.sceneReadied?.[sceneId] ?? {}), [actor]: ready } };
    const old = spell ? startConcentration(st, sceneId, actor, heldSpell(label)) : null;
    const held = spell ? ` The spell is held with concentration${old ? ` (${old} ends)` : ''}.` : '';
    const full = `${name} readies ${label}: “${trigger}”.${held}`;
    // what an enemy waits for is the GM's business
    logCombat(st, sceneId, who.kind === 'npc' ? `${name} watches and waits (readied action).` : full);
    pushFx(st, sceneId, [{ kind: 'act', from: actor, to: actor, label: 'Ready', element: 'arcane' }]);
    return { ok: true, state: st, message: full };
  });
}

/** Does the readied action with the reaction. `target`: whoever set it off (or the chosen creature). */
export async function releaseReady(user: AuthUser, repo: Repo, scene: Scene, who: Side, target: Side | null, v: Record<string, unknown>): Promise<SceneResult> {
  const sceneId = scene.id, actor = actorOf(who);
  if (!controls(user, who)) return fail(403, 'This is not your character.');
  if (!(await playerInScene(user, repo, sceneId))) return fail(409, 'You are not in this scene.');
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId };
  const state = ctx.state, ready = state?.sceneReadied?.[sceneId]?.[actor];
  if (!state || !ready) return fail(409, 'Nothing is readied.');
  const name = nameOf(state, sceneId, who);
  if (incapacitated(state, sceneId, actor)) return fail(409, `${name} is incapacitated.`);
  const enc = activeEncounter(state, sceneId);
  if (reactionUsed(enc, actor)) return fail(409, 'The reaction was already used this round.');
  const map = parseMap(scene.published_metadata);
  if (!map?.hex) return fail(400, 'Readied actions happen on battle maps.');
  const figures = await battleFigures(ctx, sceneId, map);

  if (ready.kind === 'attack') return target ? strikeRequest(user, repo, scene, who, target, ready.attackIndex, false, v.adv, undefined, true) : fail(400, 'Choose who the readied attack is for.');

  if (ready.kind === 'spell' && who.kind === 'pc') {
    if (concentrationOf(state, sceneId, actor)?.spell !== heldSpell(ready.label)) {
      await mutate(user, repo, (s) => { const st = structuredClone(s); consumeReady(st, sceneId, actor); return { ok: true, state: st }; });
      return fail(409, `Concentration was lost – the readied ${ready.label} is gone.`);
    }
    const sheet = await sheetOf(ctx, who.tokenId);
    const spell = sheet.spells.find((s) => s.id === ready.spellId);
    if (!spell) return fail(422, 'The readied spell is no longer on the sheet.');
    const def = spellEffectOf(spell);
    const helps = def?.targeting === 'ally' || !!spellHealing(spell, ready.slotLevel || spell.level);
    const on = def?.targeting === 'self' ? null : helps ? sideFrom(ready.forActor ?? actor) : target;
    if (!on && def?.targeting !== 'self') return fail(400, `Choose who ${spell.name} is for.`);
    const at = on ? positionOf(figures, on) : undefined;
    return castRequest(user, repo, scene, { tokenId: who.tokenId, spellId: spell.id, slotLevel: ready.slotLevel ?? 0, adv: v.adv, ...(on ? { targets: [on] } : {}), ...(at ? { point: { x: at.x, y: at.y } } : {}) }, ready);
  }

  let text = `${name} uses the reaction: ${ready.label}.`;
  let to: { x: number; y: number } | null = null;
  let provoked: Figure[] = [];
  const me = positionOf(figures, who);
  if (ready.kind === 'move') {
    const p = v.to as { x?: unknown; y?: unknown } | undefined;
    if (!me || !p || typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return fail(400, 'Choose where to go.');
    if (speedZero(state, sceneId, actor)) return fail(422, `${name} cannot move (speed 0).`);
    const path = hexMovementCost(map, me, { x: p.x, y: p.y });
    if (!path.ok) return fail(422, path.error);
    const base = who.kind === 'pc' ? sceneSpeed(state, who.tokenId, await sheetOf(ctx, who.tokenId)).speedFt : enemiesOf(state, sceneId).find((x) => x.id === who.id)!.speedFt;
    const speed = effectiveSpeed(state, sceneId, actor, base);
    if (path.cost > speed + 1e-9) return fail(422, `Too far: ${path.cost} ft, a readied move covers up to ${speed} ft.`);
    if (figures.some((f) => f !== me && !f.down && hexKeyAt(map, f) === hexKeyAt(map, path.to))) return fail(409, 'Another figure is at that spot.');
    to = path.to;
    provoked = firstOpportunity(me, [me, ...path.steps], figures.filter((f) => f !== me), feetBetween(map), enc)?.reactors ?? [];
    text = `${name} uses the reaction to move ${path.cost} ft.`;
    if (who.kind === 'pc' && user.role !== 'gm') {
      // the database lets only the GM move a figure out of its turn: the GM confirms with one click
      const dest = to;
      return mutate(user, repo, (s) => {
        const st = structuredClone(s);
        const list = reactionsOf(st, sceneId), open = list.find((o) => o.kind === 'ready' && `${o.reactor.kind}-${o.reactor.id}` === actor);
        if (open) st.sceneReactions = { ...st.sceneReactions, [sceneId]: list.map((o) => (o === open ? { ...o, to: dest } : o)) };
        else addOffers(st, sceneId, [{ ...readyOffer(st, sceneId, me, { kind: 'pc', id: me.id, name: me.name }, me), to: dest }]);
        return { ok: true, state: st, message: 'The GM confirms your readied move.' };
      });
    }
    if (who.kind === 'pc') { const r = await placePc(user, repo, sceneId, who.tokenId, to); if (r.status !== 200) return r; }
  }
  return mutate(user, repo, (s) => {
    let st = structuredClone(s);
    if (!st.sceneReadied?.[sceneId]?.[actor]) return { ok: false, error: 'Nothing is readied.' };
    const e = st.sceneEncounters?.[sceneId];
    const err = useEconomy(e?.status === 'active' ? e : null, actor, 'reaction', { gm: user.role === 'gm' });
    if (err) return { ok: false, error: err };
    if (e) { spend(e, actor, { last: 'ready' }); e.version++; }
    if (to && who.kind === 'npc') { const r = updateEnemy(st, sceneId, who.id, to); if (!r.ok) return r; st = r.state; }
    consumeReady(st, sceneId, actor);
    if (me && to) addOffers(st, sceneId, provoked.map((f) => ({ id: `ro-${crypto.randomUUID().slice(0, 8)}`, kind: 'opportunity' as const, reactor: { kind: f.kind, id: f.id, name: f.name }, target: { kind: me.kind, id: me.id, name: me.name }, turnSerial: e?.turnSerial ?? 0, at: new Date().toISOString(), from: { x: me.x, y: me.y } })));
    if (!to) pushFx(st, sceneId, [{ kind: 'act', from: actor, to: actor, label: ready.label ?? 'Readied action', element: 'arcane' }]);
    logCombat(st, sceneId, text);
    return { ok: true, state: st, message: text };
  });
}
