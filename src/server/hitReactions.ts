/**
 * APEX 4.5 – reactions to a roll: a hit on a character waits until everybody who could change it has answered (Shield
 * and Uncanny Dodge of the one who is hit, Silvery Barbs of anybody within 60 ft of the attacker); a save an enemy
 * made against a spell stands, unless Silvery Barbs makes it roll again. What a player wants to be asked for is in
 * their reaction settings (reactionPrefs.ts).
 */
import { parseMap } from '../campaign/maps.js';
import { addEffect, endConcentration, incapacitated, type SceneEffect } from '../game/combatEffects.js';
import { pushFx, type SceneFx } from '../game/sceneFx.js';
import { offerFor } from '../game/reactionPrefs.js';
import { addOffers, npcActor, ordinal, pcActor, reactionUsed, reactionsOf, spellSlots, spendSlot, useEconomy, type PendingHit, type PendingSave, type ReactionOffer } from '../game/sceneActions.js';
import { powersOf } from '../game/gearSheet.js';
import { enemiesOf, logCombat, updateEnemy } from '../game/sceneCombat.js';
import type { CharacterSheet } from '../game/sheet.js';
import type { GameState } from '../game/types.js';
import { activeEncounter } from '../game/sceneTurns.js';
import type { AuthUser, Repo } from './repo.js';
import { sheetOf } from './sceneLocal.js';
import type { SceneResult } from './scenes.js';
import { battleFigures, concentrationCheck, damagePc, die, inReach, mutate, retortOf, type Ctx, type Scene } from './sceneTurns.js';

const fail = (status: number, error: string): SceneResult => ({ status, body: { error } });
const uid = (p: string) => `${p}-${crypto.randomUUID().slice(0, 8)}`;
const SHIELD = /^shield(?:\s*\(|$)/i, BARBS = /^silvery barbs/i;
const knows = (s: CharacterSheet, re: RegExp) => !s.wildShape && s.spells.some((x) => x.prepared && re.test(x.name.trim()));
const slotsLeft = (s: CharacterSheet) => spellSlots(s).reduce((n, x) => n + Math.max(0, x.current), 0);
const free = (state: GameState, sceneId: string, tokenId: string) => !reactionUsed(activeEncounter(state, sceneId), pcActor(tokenId)) && !incapacitated(state, sceneId, pcActor(tokenId));

/** Characters who could cast Silvery Barbs on this creature now: known, a slot, the reaction, within 60 ft and in sight. */
async function barbers(repo: Repo, user: AuthUser, ctx: Ctx, foeId: string): Promise<Array<{ id: string; name: string; slots: number }>> {
  const state = ctx.state!, sceneId = ctx.sceneId!, able: Array<{ id: string; name: string; slots: number }> = [];
  for (const t of Object.values(state.tokens)) {
    if (t.kind !== 'player' || !free(state, sceneId, t.id)) continue;
    const s = await sheetOf(ctx, t.id), slots = slotsLeft(s);
    if (slots > 0 && knows(s, BARBS)) able.push({ id: t.id, name: t.name, slots });
  }
  if (!able.length) return [];
  const map = parseMap((await repo.sceneRuntime!.scene(user.campaignId, sceneId))?.published_metadata); if (!map?.hex) return [];
  const figures = await battleFigures(ctx, sceneId, map), foe = figures.find((f) => f.kind === 'npc' && f.id === foeId); if (!foe) return [];
  return able.filter((a) => { const f = figures.find((x) => x.kind === 'pc' && x.id === a.id); return !!f && !f.down && inReach(map, f, foe, 60).ok; });
}
/** The chance in percent that a new d20 (the lower one counts) stays below what is needed. */
const chanceBelow = (need: number) => Math.max(5, Math.min(95, (need - 1) * 5));

/** Everybody who may answer this hit; empty: the damage falls at once. */
export async function hitOffers(user: AuthUser, repo: Repo, ctx: Ctx, hit: PendingHit): Promise<ReactionOffer[]> {
  const state = ctx.state!, sceneId = ctx.sceneId!, out: ReactionOffer[] = [], token = state.tokens[hit.target.id];
  const base = (kind: ReactionOffer['kind'], id: string, name: string, more: Partial<ReactionOffer>): ReactionOffer => ({ id: uid('ro'), kind, hitId: hit.id, reactor: { kind: 'pc', id, name }, target: hit.attacker, turnSerial: hit.turnSerial, at: new Date().toISOString(), from: { x: 0, y: 0 }, roll: { total: hit.total, against: hit.ac }, victim: hit.target.name, ...more });
  if (token && free(state, sceneId, hit.target.id)) {
    const s = await sheetOf(ctx, hit.target.id), slots = slotsLeft(s), turns = hit.total < hit.ac + 5;
    if (!hit.natural20 && slots > 0 && knows(s, SHIELD) && offerFor(token.reactionPrefs, 'shield', slots, turns) !== 'skip') out.push(base('shield', token.id, token.name, { worth: turns }));
    if (hit.damage > 1 && !s.wildShape && s.abilities.some((a) => /^uncanny dodge/i.test(a.name.trim())) && offerFor(token.reactionPrefs, 'uncanny') !== 'skip') out.push(base('uncanny', token.id, token.name, { worth: true }));
  }
  if (hit.attacker.kind === 'npc' && hit.attacker.id && hit.d20 !== undefined) {
    const chance = chanceBelow(hit.ac - (hit.total - hit.d20)), worth = chance >= 50 || hit.crit;
    for (const b of await barbers(repo, user, ctx, hit.attacker.id)) if (offerFor(state.tokens[b.id]?.reactionPrefs, 'barbs', b.slots, worth) !== 'skip') out.push(base('barbs', b.id, b.name, { worth, chance }));
  }
  return out;
}
export function waitFor(st: GameState, sceneId: string, hit: PendingHit, offers: ReactionOffer[]) {
  st.scenePendingHits = { ...(st.scenePendingHits ?? {}), [sceneId]: [...(st.scenePendingHits?.[sceneId] ?? []).filter((h) => h.turnSerial === hit.turnSerial), hit] };
  addOffers(st, sceneId, offers);
}
export const mayDo = (offers: ReactionOffer[]) => offers.map((o) => `${o.reactor.name} may ${o.kind === 'shield' ? 'cast Shield' : o.kind === 'barbs' ? 'cast Silvery Barbs' : 'use Uncanny Dodge'}`).join(', ');

/** Spends the smallest slot; an error text when the sheet changed meanwhile. */
async function paySlot(user: AuthUser, repo: Repo, ctx: Ctx, tokenId: string): Promise<{ level: number } | string> {
  const sheet = await sheetOf(ctx, tokenId), slot = spellSlots(sheet).find((x) => x.current > 0); if (!slot) return 'No spell slot is left.';
  const row = await repo.loadSheet(user.campaignId, tokenId);
  return (await repo.saveSheet(user.campaignId, tokenId, spendSlot(sheet, slot.level), row?.version ?? 0, user.id)) === null ? 'The character sheet changed meanwhile – try again.' : { level: slot.level };
}
const hitOf = (s: GameState, sceneId: string, id?: string) => (s.scenePendingHits?.[sceneId] ?? []).find((h) => h.id === id);
const without = (st: GameState, sceneId: string, drop: (o: ReactionOffer) => boolean) => { if (st.sceneReactions?.[sceneId]) st.sceneReactions = { ...st.sceneReactions, [sceneId]: st.sceneReactions[sceneId].filter((o) => !drop(o)) }; };
const lands = (h: PendingHit) => h.natural20 || h.total >= h.ac;
const goodRoll = (name: string, by: string): SceneEffect => ({ id: uid('fx-barbs'), name: 'Advantage (Silvery Barbs)', key: 'silvery-barbs', mods: { attack: 'adv', once: true }, turns: 10, source: { actor: by, name, spell: 'Silvery Barbs' } });

/** Yes or no to Shield, Uncanny Dodge or Silvery Barbs against a hit; the last answer settles it. */
export async function hitDecision(user: AuthUser, repo: Repo, ctx: Ctx, scene: Scene, offer: ReactionOffer, accept: boolean): Promise<SceneResult> {
  const state = ctx.state!, sceneId = scene.id, was = hitOf(state, sceneId, offer.hitId);
  if (!was) return fail(409, 'This attack was already resolved.');
  const hit: PendingHit = { ...was }, me = offer.reactor.id, actor = pcActor(me), foe = `${hit.attacker.kind}-${hit.attacker.id}`, fx: SceneFx[] = [];
  let text = '';
  if (accept) {
    if (!free(state, sceneId, me)) return fail(409, 'The reaction is not free any more.');
    const sheet = await sheetOf(ctx, me);
    if (offer.kind !== 'uncanny') {
      if (!knows(sheet, offer.kind === 'shield' ? SHIELD : BARBS)) return fail(409, `${offer.kind === 'shield' ? 'Shield' : 'Silvery Barbs'} is not prepared.`);
      const paid = await paySlot(user, repo, ctx, me); if (typeof paid === 'string') return fail(409, paid);
      const slot = `${ordinal(paid.level)}-level slot`;
      if (offer.kind === 'shield') {
        hit.ac += 5; text = `${offer.reactor.name} casts Shield (${slot}): AC ${was.ac} → ${hit.ac}. ${hit.attacker.name}'s ${hit.total} ${lands(hit) ? 'still hits' : 'misses'}.`;
        fx.push({ kind: 'buff', to: actor, label: 'Shield', element: 'force' } as SceneFx);
      } else {
        const again = die(20), low = Math.min(again, was.d20 ?? again); hit.total += low - (was.d20 ?? low); hit.d20 = low; hit.natural20 = low === 20;
        if (hit.crit && low !== 20 && !hit.always) { hit.crit = false; hit.damage = hit.plain ?? hit.damage; }
        if (low === 1) hit.total = -99;
        text = `${offer.reactor.name} casts Silvery Barbs (${slot}): ${hit.attacker.name} rolls again, ${again}${again > low ? ` (${low} counts)` : ''} – ${low === 1 ? 'a 1' : hit.total} vs AC ${hit.ac} ${lands(hit) ? `still hits${was.crit && !hit.crit ? ', but not critically' : ''}` : 'misses'}. ${hit.target.name} has advantage on the next attack.`;
        fx.push({ kind: 'debuff', from: actor, to: foe, label: 'Silvery Barbs', element: 'psychic', ranged: true } as SceneFx);
      }
    } else { hit.damage = Math.floor(hit.damage / 2); text = `${offer.reactor.name} rolls with the blow (Uncanny Dodge): ${hit.damage} instead of ${was.damage}.`; fx.push({ kind: 'buff', to: actor, label: 'Uncanny Dodge', element: 'physical' } as SceneFx); }
  }
  let over = false;
  const done = await mutate(user, repo, (s) => {
    const st = structuredClone(s); if (!hitOf(st, sceneId, hit.id)) return { ok: false, error: 'This attack was already resolved.' };
    without(st, sceneId, (o) => o.id === offer.id || (accept && o.reactor.id === me && o.reactor.kind === 'pc'));
    if (accept) {
      const e = activeEncounter(st, sceneId); if (e) useEconomy(st.sceneEncounters![sceneId], actor, 'reaction', { gm: true });
      if (offer.kind === 'shield') addEffect(st, sceneId, actor, { id: uid('fx-shield'), name: 'Shield', key: 'shield', mods: { ac: 5 }, untilStartOf: actor, source: { actor, name: offer.reactor.name, spell: 'Shield' } });
      if (offer.kind === 'barbs') addEffect(st, sceneId, pcActor(hit.target.id), goodRoll(offer.reactor.name, actor));
      pushFx(st, sceneId, fx); logCombat(st, sceneId, text);
    }
    if (!lands(hit)) without(st, sceneId, (o) => o.hitId === hit.id);
    over = !reactionsOf(st, sceneId).some((o) => o.hitId === hit.id);
    st.scenePendingHits = { ...st.scenePendingHits, [sceneId]: st.scenePendingHits![sceneId].flatMap((h) => (h.id !== hit.id ? [h] : over ? [] : [hit])) };
    return { ok: true, state: st, message: text || 'You let it happen.' };
  });
  if (done.status !== 200 || !over) return done;
  return settle(user, repo, ctx, sceneId, hit, text);
}

/** Everybody has answered: the hit lands or misses. */
async function settle(user: AuthUser, repo: Repo, ctx: Ctx, sceneId: string, hit: PendingHit, said = ''): Promise<SceneResult> {
  const actor = pcActor(hit.target.id), by = `${hit.attacker.kind}-${hit.attacker.id}`, landed = lands(hit); let text = '', broken = false;
  if (landed) {
    const guard = hit.crit ? Math.min(Math.max(0, hit.damage - 1), powersOf(ctx.state!.tokens[hit.target.id]).critGuard ?? 0) : 0, n = hit.damage - guard;
    const hp = await damagePc(user, repo, ctx, hit.target.id, n, { type: hit.damageType, blow: true, crit: hit.crit, by: hit.attacker.name }), conc = await concentrationCheck(ctx, actor, n); broken = !!conc?.broken;
    text = `${hit.target.name} takes the hit: ${n} damage${hp}${conc?.text ?? ''}`;
  }
  return mutate(user, repo, (s) => {
    const st = structuredClone(s); if (broken) endConcentration(st, sceneId, actor);
    pushFx(st, sceneId, [{ kind: landed ? (hit.crit ? 'crit' : 'hit') : 'miss', from: by, to: actor, ...(landed ? { amount: hit.damage } : {}), element: 'physical' } as SceneFx]);
    const back = !landed && hit.melee && hit.attacker.kind === 'npc' ? retortOf(ctx, { kind: 'pc', tokenId: hit.target.id }) : 0;
    if (back) { const w = updateEnemy(st, sceneId, hit.attacker.id, { hpDelta: -back }); if (w.ok) { Object.assign(st, w.state); text = `${hit.attacker.name} takes ${back} damage from ${hit.target.name}’s retort.`; } }
    if (text) logCombat(st, sceneId, text);
    return { ok: true, state: st, message: [said, text].filter(Boolean).join(' ') || 'Missed.' };
  });
}

/** The turn ends while somebody still thinks: what is open lands as it was rolled. */
export async function settleOpen(user: AuthUser, repo: Repo, ctx: Ctx, sceneId: string): Promise<void> {
  const serial = activeEncounter(ctx.state!, sceneId)?.turnSerial ?? 0;
  for (const hit of (ctx.state!.scenePendingHits?.[sceneId] ?? []).filter((h) => h.turnSerial === serial)) {
    let mine = false;
    await mutate(user, repo, (s) => { const st = structuredClone(s); mine = !!hitOf(st, sceneId, hit.id); without(st, sceneId, (o) => o.hitId === hit.id); if (mine) st.scenePendingHits![sceneId] = st.scenePendingHits![sceneId].filter((h) => h.id !== hit.id); return { ok: true, state: st }; });
    if (mine) await settle(user, repo, ctx, sceneId, hit);
  }
}

// ---------------------------------------------------------------- a save the enemy made

export type MadeSave = Omit<PendingSave, 'id' | 'turnSerial' | 'caster' | 'spell'>;
/** Who may make these enemies roll their save again (only in a fight: outside nobody is hurried). */
export async function saveOffers(user: AuthUser, repo: Repo, ctx: Ctx, caster: string, spell: string, made: MadeSave[]): Promise<{ saves: PendingSave[]; offers: ReactionOffer[] }> {
  const state = ctx.state!, sceneId = ctx.sceneId!, enc = activeEncounter(state, sceneId), saves: PendingSave[] = [], offers: ReactionOffer[] = [], serial = enc?.turnSerial ?? 0;
  if (!enc) return { saves, offers };
  for (const m of made.filter((x) => x.extra > 0 || x.effects.length).slice(0, 8)) {
    const foe = enemiesOf(state, sceneId).find((e) => e.id === m.npcId && !e.defeated && e.side !== 'ally'); if (!foe) continue;
    const chance = chanceBelow(m.dc - (m.total - m.d20)), worth = chance >= 50, save: PendingSave = { ...m, id: uid('save'), caster, spell, turnSerial: serial };
    const who = (await barbers(repo, user, ctx, foe.id)).filter((b) => offerFor(state.tokens[b.id]?.reactionPrefs, 'barbsSave', b.slots, worth) !== 'skip'); if (!who.length) continue;
    saves.push(save);
    for (const b of who) offers.push({ id: uid('ro'), kind: 'barbsSave', hitId: save.id, what: spell, reactor: { kind: 'pc', id: b.id, name: b.name }, target: { kind: 'npc', id: foe.id, name: foe.name }, turnSerial: serial, at: new Date().toISOString(), from: { x: 0, y: 0 }, roll: { total: m.total, against: m.dc }, worth, chance });
  }
  return { saves, offers };
}
export function waitSaves(st: GameState, sceneId: string, w: { saves: PendingSave[]; offers: ReactionOffer[] }) {
  if (!w.saves.length) return;
  st.scenePendingSaves = { ...(st.scenePendingSaves ?? {}), [sceneId]: [...(st.scenePendingSaves?.[sceneId] ?? []).filter((x) => x.turnSerial === w.saves[0].turnSerial), ...w.saves] };
  addOffers(st, sceneId, w.offers);
}
/** Silvery Barbs on a save: the creature rolls again and keeps the lower one. “No” lets every save of this spell stand. */
export async function saveDecision(user: AuthUser, repo: Repo, ctx: Ctx, scene: Scene, offer: ReactionOffer, accept: boolean): Promise<SceneResult> {
  const state = ctx.state!, sceneId = scene.id, me = offer.reactor.id, actor = pcActor(me), save = (state.scenePendingSaves?.[sceneId] ?? []).find((x) => x.id === offer.hitId), foe = save && enemiesOf(state, sceneId).find((e) => e.id === save.npcId && !e.defeated);
  if (!accept || !save || !foe) return mutate(user, repo, (s) => { const st = structuredClone(s); without(st, sceneId, (o) => o.kind === 'barbsSave' && o.reactor.id === me); return { ok: true, state: st, message: accept ? 'It is too late for that.' : 'The saves stand.' }; });
  if (!free(state, sceneId, me)) return fail(409, 'The reaction is not free any more.');
  if (!knows(await sheetOf(ctx, me), BARBS)) return fail(409, 'Silvery Barbs is not prepared.');
  const paid = await paySlot(user, repo, ctx, me); if (typeof paid === 'string') return fail(409, paid);
  const again = die(20), low = Math.min(again, save.d20), total = save.total - save.d20 + low, fails = total < save.dc, conc = fails && save.extra ? await concentrationCheck(ctx, npcActor(foe.id), save.extra) : null;
  const ally = pcActor(save.caster), who = state.tokens[save.caster]?.name ?? offer.reactor.name;
  return mutate(user, repo, (s) => {
    let st = structuredClone(s); if (!(st.scenePendingSaves?.[sceneId] ?? []).some((x) => x.id === save.id)) return { ok: false, error: 'It is too late for that.' };
    const e = activeEncounter(st, sceneId); if (e) useEconomy(st.sceneEncounters![sceneId], actor, 'reaction', { gm: true });
    without(st, sceneId, (o) => o.hitId === save.id || (o.reactor.kind === 'pc' && o.reactor.id === me));
    st.scenePendingSaves![sceneId] = st.scenePendingSaves![sceneId].filter((x) => x.id !== save.id);
    addEffect(st, sceneId, ally, goodRoll(offer.reactor.name, actor));
    pushFx(st, sceneId, [{ kind: 'debuff', from: actor, to: npcActor(foe.id), label: 'Silvery Barbs', element: 'psychic', ranged: true } as SceneFx]);
    let text = `${offer.reactor.name} casts Silvery Barbs (${ordinal(paid.level)}-level slot): ${foe.name} rolls the save against ${save.spell} again, ${again}${again > low ? ` (${low} counts)` : ''} – ${total} vs DC ${save.dc}, ${fails ? 'and fails' : 'and still saves'}.`;
    if (fails) {
      if (save.extra) { const u = updateEnemy(st, sceneId, foe.id, { hpDelta: -save.extra }); if (u.ok) st = u.state; pushFx(st, sceneId, [{ kind: 'hit', to: npcActor(foe.id), amount: save.extra, element: 'arcane' } as SceneFx]); text += ` ${save.extra} more damage${conc?.text ?? ''}.`; if (conc?.broken) endConcentration(st, sceneId, npcActor(foe.id)); }
      for (const f of save.effects) { addEffect(st, sceneId, npcActor(foe.id), { ...f, id: uid('fx') }); text += ` ${f.name}.`; }
      if (enemiesOf(st, sceneId).find((x) => x.id === foe.id)?.defeated) text += ` ${foe.name} is defeated.`;
    }
    text += ` ${who} has advantage on the next attack.`; logCombat(st, sceneId, text);
    return { ok: true, state: st, message: text };
  });
}
