/**
 * APEX 3.8 – enemies with a class: casting, the reactions Shield and Counterspell (both ways) and the features of their
 * class. Dice, saves and damage run through the same code as everybody else's (sceneTurns.ts).
 */
import type { GameState } from '../game/types.js';
import type { AuthUser, Repo } from './repo.js';
import { parseMap, type SceneMap } from '../campaign/maps.js';
import { enemiesOf, logCombat, parseDamage, updateEnemy, type SceneEnemy } from '../game/sceneCombat.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { addEffect, attackMods, concentrationOf, conditionEffect, endConcentration, incapacitated, reveal, startConcentration, type SceneEffect } from '../game/combatEffects.js';
import { addOffers, budgetOf, npcActor, ordinal, pcActor, reactionUsed, reactionsOf, spellSlots, spend, spendSlot, useEconomy, type Figure, type ReactionOffer } from '../game/sceneActions.js';
import { offerFor } from '../game/reactionPrefs.js';
import { npcSpell, spellDice, type NpcSpell } from '../game/npcSpells.js';
import type { NpcTalent } from '../game/npcClasses.js';
import { elementOf, fxIds, pushFx, wrapCast } from '../game/sceneFx.js';
import { hexAt, hexCentre } from '../campaign/hexScene.js';
import { sceneContext } from './sceneRuntime.js';
import { hexKeyAt, sheetOf } from './sceneLocal.js';
import { actorOf, areaOn, battleFigures, concentrationCheck, coverFor, damagePc, feetBetween, groundFt, healPc, inReach, mutate, passable, pointOn, positionOf, resolveArea, rollAgainst, rollSave, sideOf, type Scene, type Side } from './sceneTurns.js';
import type { SceneResult } from './scenes.js';

type Ctx = Parameters<typeof damagePc>[2];
const fail = (status: number, error: string): SceneResult => ({ status, body: { error } });
const die = (n: number) => (crypto.getRandomValues(new Uint32Array(1))[0] % Math.max(1, n)) + 1;
const roll = (d: { count: number; sides: number; mod: number }) => Array.from({ length: d.count }, () => die(d.sides)).reduce((a, b) => a + b, 0) + d.mod;
const fid = () => `fx-${crypto.randomUUID().slice(0, 8)}`;
const sideFor = (f: Figure): Side => (f.kind === 'pc' ? { kind: 'pc', tokenId: f.id } : { kind: 'npc', id: f.id });

/** Slots of a level that are left. */
export const slotsLeft = (e: Pick<SceneEnemy, 'talent' | 'spent'>, level: number) => Math.max(0, (e.talent?.slots[level - 1] ?? 0) - (e.spent?.[`slot${level}`] ?? 0));
/** The cheapest slot that carries a spell (0: a cantrip, null: none left). */
export const slotFor = (e: Pick<SceneEnemy, 'talent' | 'spent'>, s: NpcSpell): number | null => { if (!s.level) return 0; for (let l = s.level; l <= 9; l++) if (slotsLeft(e, l)) return l; return null; };
export const spendOn = (st: GameState, sceneId: string, id: string, key: string, n = 1) => { const e = enemiesOf(st, sceneId).find((x) => x.id === id); if (e) e.spent = { ...(e.spent ?? {}), [key]: (e.spent?.[key] ?? 0) + n }; };
/** Knows the spell, has a slot and its reaction. */
const canReact = (state: GameState, sceneId: string, e: SceneEnemy, id: string) => { const s = npcSpell(id)!; return !e.defeated && !!e.talent?.spells.includes(id) && slotFor(e, s) !== null && !reactionUsed(activeEncounter(state, sceneId), npcActor(e.id)) && !incapacitated(state, sceneId, npcActor(e.id)); };
export const npcShield = (state: GameState, sceneId: string, e: SceneEnemy) => canReact(state, sceneId, e, 'shield');
export const useReaction = (st: GameState, sceneId: string, id: string) => { const e = st.sceneEncounters?.[sceneId]; if (e?.status === 'active') useEconomy(e, npcActor(id), 'reaction', { gm: true }); };
export const shieldEffect = (actor: string, name: string): SceneEffect => ({ id: `fx-shield-${crypto.randomUUID().slice(0, 6)}`, name: 'Shield', key: 'shield', mods: { ac: 5 }, untilStartOf: actor, source: { actor, name, spell: 'Shield' } });

/** Counterspell: a slot of the spell's level breaks it, a lower one needs a check (10 + level). */
export function counterCheck(slot: number, level: number, mod: number): { ok: boolean; text: string } { if (slot >= level) return { ok: true, text: '' }; const d = die(20); return { ok: d + mod >= 10 + level, text: ` (check d20 ${d} + ${mod} = ${d + mod} vs DC ${10 + level})` }; }
/** An enemy caster that breaks a character's spell: only for spells worth it, never for cantrips. */
export function enemyCounter(ctx: Ctx, map: SceneMap, figures: Figure[], caster: Figure, level: number, controls: (e: SceneEnemy) => boolean): { e: SceneEnemy; slot: number; ok: boolean; text: string } | null {
  if (level < 1) return null; const state = ctx.state!, sceneId = ctx.sceneId!;
  for (const e of enemiesOf(state, sceneId)) {
    if ((e.side === 'ally') === (caster.side === 'party') || !controls(e) || !canReact(state, sceneId, e, 'counterspell')) continue;
    const f = figures.find((x) => x.kind === 'npc' && x.id === e.id); if (!f || !inReach(map, f, caster, 60).ok) continue;
    // a first-level spell is not worth its last great slot
    const great = e.talent!.slots.reduce((n, _, i) => n + (i >= 2 ? slotsLeft(e, i + 1) : 0), 0); if (level === 1 && great < 2) continue;
    let slot = slotFor(e, npcSpell('counterspell')!)!; for (let l = level; l <= 9; l++) if (l >= 3 && slotsLeft(e, l)) { slot = l; break; }
    return { e, slot, ...counterCheck(slot, level, e.talent!.castMod) };
  }
  return null;
}

export interface PendingCast { id: string; npcId: string; input: Record<string, unknown>; spell: string; level: number; slot: number; turnSerial: number }
/** Characters who could break this spell and want to be asked. */
async function counterers(ctx: Ctx, map: SceneMap, figures: Figure[], caster: Figure): Promise<Figure[]> {
  const out: Figure[] = [], state = ctx.state!, enc = activeEncounter(state, ctx.sceneId!); if (!enc) return out;
  for (const f of figures) {
    if (f.kind !== 'pc' || f.down || f.side === caster.side || reactionUsed(enc, pcActor(f.id)) || incapacitated(state, ctx.sceneId!, pcActor(f.id)) || !inReach(map, f, caster, 60).ok) continue;
    const sheet = await sheetOf(ctx, f.id), n = spellSlots(sheet).filter((s) => s.level >= 3).reduce((a, s) => a + s.current, 0);
    if (n > 0 && !sheet.wildShape && sheet.spells.some((s) => s.prepared && /^counterspell$/i.test(s.name.trim())) && offerFor(state.tokens[f.id]?.reactionPrefs, 'counter', n) !== 'skip') out.push(f);
  }
  return out;
}

/** An enemy casts a spell of its class (the AI's step or the GM's click). */
export async function npcCast(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>, asked = false): Promise<SceneResult> {
  if (user.role !== 'gm') return fail(403, 'Only the GM casts for enemies.');
  const map = parseMap(scene.published_metadata), ctx: Ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id }, state = ctx.state, sceneId = scene.id;
  if (!map?.hex || !state) return fail(400, 'Spells are cast on battle maps.');
  const npc = enemiesOf(state, sceneId).find((e) => e.id === v.id && !e.defeated), t = npc?.talent, spell = typeof v.spell === 'string' ? npcSpell(v.spell) : undefined;
  if (!npc || !t || !spell || !t.spells.includes(spell.id) || spell.kind === 'counter' || spell.kind === 'shield') return fail(404, 'It does not know this spell.');
  const actor = npcActor(npc.id), slot = Number.isSafeInteger(v.slot) && (v.slot as number) >= spell.level && (spell.level === 0 || slotsLeft(npc, v.slot as number)) ? (v.slot as number) : slotFor(npc, spell);
  if (slot === null) return fail(409, `${npc.name} has no slot left for ${spell.name}.`);
  if (incapacitated(state, sceneId, actor)) return fail(409, `${npc.name} is incapacitated.`);
  const enc = activeEncounter(state, sceneId), serial = enc?.turnSerial ?? 0;
  // a spell with the bonus action leaves only cantrips for the action – and the other way round
  if (enc && spell.level && npc.spent?.castSerial === serial + 1) return fail(409, 'Only one spell with a slot per turn when the bonus action casts, too.');
  const pre = useEconomy(activeEncounter(structuredClone(state), sceneId), actor, spell.cost === 'bonus' ? 'bonus' : 'action', { gm: true }); if (pre) return fail(409, pre);
  const figures = await battleFigures(ctx, sceneId, map), me = positionOf(figures, { kind: 'npc', id: npc.id }); if (!me) return fail(404, 'The caster is not on the map.');
  const targets: Side[] = []; for (const x of Array.isArray(v.targets) ? v.targets.slice(0, 12) : []) { const s = sideOf(x); if (!s) return fail(400, 'Invalid target.'); targets.push(s); }
  const range = Math.max(5, spell.rangeFt), spots = targets.map((x) => positionOf(figures, x));
  for (const f of spots) { if (!f || f.down) return fail(404, 'Target not on the map.'); if (f !== me) { const r = inReach(map, me, f, range); if (!r.ok) return fail(422, `${f.name} is out of range or out of sight (${spell.name}: ${range} ft).`); } }
  const p = v.point as { x?: unknown; y?: unknown } | undefined, point = p && typeof p.x === 'number' && typeof p.y === 'number' ? pointOn(map, me, { x: p.x, y: p.y }, 0) : null;
  if ((spell.kind === 'area' || spell.kind === 'step') && !point) return fail(422, `Choose where to aim ${spell.name}.`);
  if (point && !spell.fromSelf && feetBetween(map)(me, point) > spell.rangeFt) return fail(422, `That point is out of range (${spell.name}: ${spell.rangeFt} ft).`);
  if (spell.kind === 'step' && (!passable(map, hexAt(map, point!)) || figures.some((f) => !f.down && hexKeyAt(map, f) === hexKeyAt(map, point!)))) return fail(422, 'There is no room to appear there.');
  if (['bolt', 'missiles', 'curse'].includes(spell.kind) && !targets.length) return fail(422, `Choose a target for ${spell.name}.`);
  const head = `${npc.name} casts ${spell.name}${slot ? ` (${ordinal(slot)}-level slot)` : ' (cantrip)'}`, element = elementOf(`${spell.type ?? ''} ${spell.name}`, true);

  // ---- a character may break it: everybody waits for the answer
  const breakers = spell.level && !asked ? await counterers(ctx, map, figures, me) : [];
  if (breakers.length) {
    const id = `cast-${crypto.randomUUID().slice(0, 8)}`;
    return mutate(user, repo, (s) => {
      const st = structuredClone(s);
      st.scenePendingCasts = { ...(st.scenePendingCasts ?? {}), [sceneId]: [...(st.scenePendingCasts?.[sceneId] ?? []).filter((c) => c.turnSerial === serial), { id, npcId: npc.id, input: { ...v, slot }, spell: spell.name, level: slot, slot, turnSerial: serial }] };
      addOffers(st, sceneId, breakers.map((f): ReactionOffer => ({ id: `ro-${crypto.randomUUID().slice(0, 8)}`, kind: 'counter', what: `${spell.name}${slot ? ` (level ${slot})` : ''}`, hitId: id, reactor: { kind: 'pc', id: f.id, name: f.name }, target: { kind: 'npc', id: npc.id, name: npc.name }, turnSerial: serial, at: new Date().toISOString(), from: { x: me.x, y: me.y } })));
      pushFx(st, sceneId, [{ kind: 'act', from: actor, to: actor, label: `✨ ${spell.name} …`, element }]);
      const text = `${npc.name} begins to cast ${spell.name} – it can still be countered.`; logCombat(st, sceneId, text); return { ok: true, state: st, message: text };
    });
  }

  const { damage, shots } = spellDice(spell, slot, t.level, t.castMod), dice = damage ? parseDamage(damage) : null, lines: string[] = [`${head}${spell.conc ? ' – concentration' : ''}.`], steps: Array<(st: GameState) => GameState> = [];
  const source = { actor, name: npc.name, spell: spell.name, ...(spell.conc ? { concentration: true } : {}) };
  const mark = (who: Side): SceneEffect | null => (spell.condition ? { ...conditionEffect(spell.condition, source, fid), name: `${spell.condition[0].toUpperCase()}${spell.condition.slice(1)} (${spell.name})` } : spell.effect ? { id: fid(), name: spell.effect.name, key: spell.effect.key, mods: { ...spell.effect.mods }, source, ...(spell.effect.until ? { untilStartOf: spell.effect.key === 'mocked' ? actorOf(who) : actor } : {}), ...(spell.conc || spell.effect.until ? {} : { turns: 10 }) } : null);
  const put = (who: Side, good: boolean) => { const fx = mark(who); if (fx) steps.push((st) => { addEffect(st, sceneId, actorOf(who), fx); pushFx(st, sceneId, [{ kind: good ? 'buff' : 'debuff', from: actor, to: actorOf(who), label: fx.name, element: good ? 'radiant' : element, ranged: true }]); return st; }); };
  const hurt = async (who: Side, n: number) => {
    if (n <= 0) return ' no damage';
    const hp = who.kind === 'pc' ? await damagePc(user, repo, ctx, who.tokenId, n, { type: spell.type }) : '', c = await concentrationCheck(ctx, actorOf(who), n);
    steps.push((st0) => { let st = st0; if (who.kind === 'npc') { const u = updateEnemy(st, sceneId, who.id, { hpDelta: -n }); if (u.ok) st = u.state; } pushFx(st, sceneId, [{ kind: 'hit', from: actor, to: actorOf(who), amount: n, label: spell.name, element, ranged: true }]); if (c?.broken) endConcentration(st, sceneId, actorOf(who)); return st; });
    return ` ${n} ${spell.type ?? ''} damage${hp}${c?.text ?? ''}`;
  };
  switch (spell.kind) {
    case 'bolt': for (let i = 0; i < shots; i++) {
      const who = targets[i % targets.length], f = positionOf(figures, who)!, near = figures.some((x) => !x.down && x.side !== me.side && feetBetween(map)(x, me) <= 5), close = spell.rangeFt <= 5;
      const mods = attackMods(state, sceneId, { attacker: actor, target: actorOf(who), melee: close, distanceFt: feetBetween(map)(me, f), hostileAdjacent: near && !close });
      const r = await rollAgainst(user, repo, { ...ctx, state: (await repo.loadState(user.campaignId))?.state ?? state }, npc.name, { name: shots > 1 ? `${spell.name} ${i + 1}` : spell.name, bonus: t.toHit, damage: dice!, reachFt: 5, kind: 'spell', damageType: spell.type }, who, '', { mode: mods.mode, reasons: mods.reasons, toHitDice: mods.toHitDice, autoCrit: mods.autoCrit, attacker: { kind: 'npc', id: npc.id }, quiet: true, cover: coverFor(map, figures, me, f) });
      if (typeof r === 'string') return fail(404, r);
      lines.push(r.text); steps.push((st) => r.apply(st)); if (r.hit) put(who, false);
    } break;
    case 'missiles': { const sum = new Map<string, { who: Side; n: number }>(); for (let i = 0; i < shots; i++) { const who = targets[i % targets.length], k = actorOf(who); sum.set(k, { who, n: (sum.get(k)?.n ?? 0) + roll(dice!) }); } for (const x of sum.values()) lines.push(`${positionOf(figures, x.who)!.name}: struck without fail,${await hurt(x.who, x.n)}.`); break; }
    case 'curse': { const total = dice ? roll(dice) : 0; for (const who of targets.slice(0, spell.targets ?? 1)) { const r = await rollSave(ctx, who, spell.save!), ok = r.total >= t.dc, n = ok ? (spell.none ? 0 : Math.floor(total / 2)) : total; lines.push(`${positionOf(figures, who)!.name}: ${r.text} vs DC ${t.dc} → ${ok ? 'resists' : spell.condition ?? (spell.effect ? spell.effect.name : 'fails')}${dice ? `,${await hurt(who, n)}` : ''}.`); if (!ok) put(who, false); else if (!n) steps.push((st) => { pushFx(st, sceneId, [{ kind: 'resist', from: actor, to: actorOf(who), label: spell.name, element, ranged: true }]); return st; }); } break; }
    case 'area': {
      const origin = { x: me.x, y: me.y, z: me.z ?? groundFt(map)(me) }, area = { shape: spell.shape!, sizeFt: spell.sizeFt!, ...(spell.fromSelf && spell.shape === 'sphere' ? { fromSelf: true } : {}) };
      if (dice) { const r = await resolveArea(user, repo, ctx, map, origin, point!, { name: spell.name, area: area as never, save: spell.save!, dc: t.dc, damage, damageType: spell.type ?? '', source: npc.name, ...(spell.condition ? { condition: spell.condition } : {}), sourceActor: actor, spare: spell.id === 'spirit-guardians' ? me.side : undefined, self: npc.id }); lines.push(...r.lines.slice(1)); steps.push((st) => r.apply(st, true)); }
      else { const zone = areaOn(map, origin, point!, area as never); for (const f of figures.filter((x) => !x.down && x !== me && zone.has(x))) { const who = sideFor(f), r = await rollSave(ctx, who, spell.save!), ok = r.total >= t.dc; lines.push(`${f.name}: ${r.text} vs DC ${t.dc} → ${ok ? 'resists' : spell.condition ?? spell.effect?.name ?? 'fails'}.`); if (!ok) put(who, false); } steps.push((st) => { pushFx(st, sceneId, [{ kind: 'area', from: actor, point: { x: point!.x, y: point!.y }, hexes: [...zone.keys], sizeFt: spell.sizeFt, label: spell.name, element, ranged: true }]); return st; }); }
      break;
    }
    case 'heal': for (const who of (targets.length ? targets : [{ kind: 'npc' as const, id: npc.id }]).slice(0, spell.targets ?? 1)) { const n = Math.max(1, roll(dice!)), f = positionOf(figures, who)!, hp = who.kind === 'pc' ? await healPc(user, repo, ctx, who.tokenId, n) : ''; lines.push(`${f.name} regains ${n} hit points${hp}.`); steps.push((st0) => { let st = st0; if (who.kind === 'npc') { const u = updateEnemy(st, sceneId, who.id, { hpDelta: n }); if (u.ok) st = u.state; } pushFx(st, sceneId, [{ kind: 'heal', from: actor, to: actorOf(who), amount: n, label: spell.name, element: 'heal', ranged: true }]); return st; }); } break;
    case 'buff': { const on = (targets.length ? targets : [{ kind: 'npc' as const, id: npc.id }]).slice(0, spell.targets ?? 1); lines.push(`On ${on.map((x) => positionOf(figures, x)?.name).join(', ')}.`); for (const who of on) put(who, !spell.effect?.mods?.markDamage); break; }
    case 'step': { const c = hexCentre(map, hexAt(map, point!)); lines.push(`${npc.name} vanishes and appears ${feetBetween(map)(me, point!)} ft away.`); steps.push((st0) => { const u = updateEnemy(st0, sceneId, npc.id, c), st = u.ok ? u.state : st0; pushFx(st, sceneId, [{ kind: 'buff', from: actor, to: actor, label: spell.name, element: 'force' }]); return st; }); break; }
  }
  return mutate(user, repo, (s) => {
    let st = structuredClone(s); const e = st.sceneEncounters?.[sceneId], err = useEconomy(e?.status === 'active' ? e : null, actor, spell.cost === 'bonus' ? 'bonus' : 'action', { gm: true }); if (err) return { ok: false, error: err };
    if (slot) spendOn(st, sceneId, npc.id, `slot${slot}`);
    const me2 = enemiesOf(st, sceneId).find((x) => x.id === npc.id); if (me2 && spell.level && enc) me2.spent = { ...(me2.spent ?? {}), castSerial: serial + 1 };
    if (spell.conc) { const old = startConcentration(st, sceneId, actor, spell.name); if (old) lines.push(`(${old} ends.)`); }
    if (reveal(st, sceneId, actor)) lines.push(`${npc.name} is no longer hidden.`);
    // what everybody sees first: who casts what
    const fxBefore = fxIds(st, sceneId);
    for (const f of steps) st = f(st);
    wrapCast(st, sceneId, fxBefore, { from: actor, spell: { name: spell.name, level: slot, cls: t.cls, targets: spell.kind === 'missiles' || spell.kind === 'bolt' ? Array.from({ length: shots }, (_, i) => actorOf(targets[i % targets.length])) : targets.map(actorOf), ...(spell.shape ? { shape: spell.shape } : {}), ...(spell.kind === 'step' ? { leap: { x: me.x, y: me.y } } : {}) }, element, ...(point ? { point: { x: point.x, y: point.y } } : {}), ...(spell.sizeFt ? { sizeFt: spell.sizeFt } : {}) });
    const enc2 = st.sceneEncounters?.[sceneId]; if (enc2?.status === 'active') { spend(enc2, actor, { last: 'spell' }); enc2.version++; }
    const text = lines.join(' '); logCombat(st, sceneId, text); return { ok: true, state: st, message: text };
  });
}

/** A character answers to an enemy's spell. */
export async function counterDecision(user: AuthUser, repo: Repo, ctx: Ctx, scene: Scene, offer: ReactionOffer, accept: boolean): Promise<SceneResult> {
  const state = ctx.state!, sceneId = scene.id, cast = (state.scenePendingCasts?.[sceneId] ?? []).find((c) => c.id === offer.hitId), npc = cast && enemiesOf(state, sceneId).find((e) => e.id === cast.npcId);
  if (!cast || !npc) return fail(409, 'This spell is already cast.');
  const drop = (st: GameState, all: boolean) => { if (st.sceneReactions?.[sceneId]) st.sceneReactions = { ...st.sceneReactions, [sceneId]: st.sceneReactions[sceneId].filter((o) => (all ? o.hitId !== cast.id : o.id !== offer.id)) }; if (all) st.scenePendingCasts = { ...(st.scenePendingCasts ?? {}), [sceneId]: (st.scenePendingCasts?.[sceneId] ?? []).filter((c) => c.id !== cast.id) }; };
  const go = (): Promise<SceneResult> => npcCast({ ...user, role: 'gm' }, repo, scene, cast.input, true);
  if (accept) {
    const id = offer.reactor.id, sheet = await sheetOf(ctx, id), have = spellSlots(sheet).filter((s) => s.level >= 3 && s.current > 0), slot = have.find((s) => s.level >= cast.level) ?? have[0];
    if (!slot || reactionUsed(activeEncounter(state, sceneId), pcActor(id))) return fail(409, 'Counterspell cannot be cast now (a slot of level 3 and the reaction are needed).');
    const row = await repo.loadSheet(user.campaignId, id); if ((await repo.saveSheet(user.campaignId, id, spendSlot(sheet, slot.level), row?.version ?? 0, user.id)) === null) return fail(409, 'The character sheet changed meanwhile – try again.');
    const best = Math.max(0, ...sheet.attributes.filter((a) => /^(int|wis|cha)/i.test(a.name)).map((a) => Math.floor((Number(a.value) - 10) / 2) || 0)), c = counterCheck(slot.level, cast.level, best);
    const r = await mutate(user, repo, (s) => {
      const st = structuredClone(s); if (!(st.scenePendingCasts?.[sceneId] ?? []).some((x) => x.id === cast.id)) return { ok: false, error: 'This spell is already cast.' };
      const e = st.sceneEncounters?.[sceneId]; if (e?.status === 'active') useEconomy(e, pcActor(id), 'reaction', { gm: true });
      drop(st, c.ok);
      if (c.ok) { const sp = npcSpell(String(cast.input.spell)); if (e?.status === 'active') { useEconomy(e, npcActor(npc.id), sp?.cost === 'bonus' ? 'bonus' : 'action', { gm: true }); e.version++; } if (cast.slot) spendOn(st, sceneId, npc.id, `slot${cast.slot}`); }
      const text = `${offer.reactor.name} casts Counterspell${c.text}: ${npc.name}’s ${cast.spell} ${c.ok ? 'fizzles out' : 'holds'}.`;
      pushFx(st, sceneId, [{ kind: c.ok ? 'debuff' : 'resist', from: pcActor(id), to: npcActor(npc.id), label: c.ok ? 'Countered!' : 'Counterspell fails', element: 'force', ranged: true }]); logCombat(st, sceneId, text); return { ok: true, state: st, message: text };
    });
    if (r.status !== 200 || c.ok) return r;
  } else { const r = await mutate(user, repo, (s) => { const st = structuredClone(s); drop(st, false); return { ok: true, state: st, message: 'You let it happen.' }; }); if (r.status !== 200) return r; }
  const now = (await repo.loadState(user.campaignId))?.state; if (!now || reactionsOf(now, sceneId).some((o) => o.hitId === cast.id)) return { status: 200, body: { ok: true, message: 'Waiting for the others.' } };
  await mutate(user, repo, (s) => { const st = structuredClone(s); drop(st, true); return { ok: true, state: st }; });
  return go();
}

/** Features of the class: rage, surge, second wind, laying on hands, reckless attacks. */
export async function npcFeature(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (user.role !== 'gm') return fail(403, 'Only the GM steers enemies.');
  const sceneId = scene.id, id = String(v.id), actor = npcActor(id);
  return mutate(user, repo, (s) => {
    let st = structuredClone(s); const npc = enemiesOf(st, sceneId).find((e) => e.id === id && !e.defeated), t = npc?.talent; if (!npc || !t) return { ok: false, error: 'It has no class.' };
    if (incapacitated(st, sceneId, actor)) return { ok: false, error: `${npc.name} is incapacitated.` };
    const e = st.sceneEncounters?.[sceneId], live = e?.status === 'active' ? e : null, left = (k: keyof NpcTalent, key: string) => Number(t[k] ?? 0) - (npc.spent?.[key] ?? 0), pay = (k: 'bonus' | 'action') => useEconomy(live, actor, k, { gm: true }); let text = '', err: string | null = null;
    if (v.feature === 'rage' && left('rage', 'rage') > 0) { err = pay('bonus'); addEffect(st, sceneId, actor, { id: fid(), name: 'Raging', key: 'rage', mods: { resistPhysical: true, meleeDamage: t.level >= 16 ? 4 : t.level >= 9 ? 3 : 2 }, turns: 10, source: { actor, name: npc.name } }); spendOn(st, sceneId, id, 'rage'); text = `${npc.name} flies into a rage: blows hurt it only half, and it hits harder.`; pushFx(st, sceneId, [{ kind: 'buff', to: actor, label: 'Rage!', element: 'fire' }]); }
    else if (v.feature === 'reckless' && t.reckless) { addEffect(st, sceneId, actor, { id: fid(), name: 'Reckless', key: 'reckless', mods: { attack: 'adv', attacked: 'adv' }, untilStartOf: actor, source: { actor, name: npc.name } }); text = `${npc.name} attacks recklessly: advantage for it – and against it.`; pushFx(st, sceneId, [{ kind: 'buff', to: actor, label: 'Reckless!', element: 'fire' }]); }
    else if (v.feature === 'surge' && left('surge', 'surge') > 0) { if (live && budgetOf(live, actor).surged) return { ok: false, error: 'Already surged this turn.' }; if (live) spend(live, actor, { action: false, attackAction: false, attacks: 0, surged: true }); spendOn(st, sceneId, id, 'surge'); text = `${npc.name} uses Action Surge – one more action.`; pushFx(st, sceneId, [{ kind: 'buff', to: actor, label: 'Action Surge', element: 'radiant' }]); }
    else if (v.feature === 'secondWind' && left('secondWind', 'secondWind') > 0) { err = pay('bonus'); const n = die(10) + t.level, u = updateEnemy(st, sceneId, id, { hpDelta: n }); if (u.ok) st = u.state; spendOn(st, sceneId, id, 'secondWind'); text = `${npc.name} catches a Second Wind: +${n} hit points.`; pushFx(st, sceneId, [{ kind: 'heal', to: actor, amount: n, label: 'Second Wind', element: 'heal' }]); }
    else if (v.feature === 'layOnHands' && left('layOnHands', 'layOnHands') > 0) { err = pay('action'); const to = enemiesOf(st, sceneId).find((x) => x.id === v.target && !x.defeated) ?? npc, n = Math.min(left('layOnHands', 'layOnHands'), to.maxHp - to.hp), u = updateEnemy(st, sceneId, to.id, { hpDelta: n }); if (u.ok) st = u.state; spendOn(st, sceneId, id, 'layOnHands', n); text = `${npc.name} lays hands on ${to === npc ? 'itself' : to.name}: +${n} hit points.`; pushFx(st, sceneId, [{ kind: 'heal', from: actor, to: npcActor(to.id), amount: n, label: 'Lay on Hands', element: 'heal' }]); }
    else return { ok: false, error: 'That is used up.' };
    if (err) return { ok: false, error: err };
    const e2 = st.sceneEncounters?.[sceneId]; if (e2) e2.version++; logCombat(st, sceneId, text); return { ok: true, state: st, message: text };
  });
}
export const concentrating = (state: GameState, sceneId: string, id: string) => !!concentrationOf(state, sceneId, id);
