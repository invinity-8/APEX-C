/** APEX 4.2 – plays every power of game/subclassPowers.ts by one set of rules: pay, aim, save or attack, harm, heal, protect, mark, call, spread. */
import type { AuthUser, Repo } from './repo.js';
import { parseMap } from '../campaign/maps.js';
import { hexAt, passable } from '../campaign/hexScene.js';
import type { SceneResult } from './scenes.js';
import { actorOf, areaOn, battleFigures, concentrationCheck, controls, damagePc, feetBetween, healPc, inReach, mutate, nameOf, playerInScene, pointOn, positionOf, rollAgainst, rollSave, sideOf, type Scene, type Side } from './sceneTurns.js';
import { sceneContext } from './sceneRuntime.js';
import { hexKeyAt, sheetOf } from './sceneLocal.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { addEffect, attackMods, conditionEffect, effectsOf, endConcentration, incapacitated, removeEffect, type SceneEffect } from '../game/combatEffects.js';
import { budgetOf, isActiveActor, spend, useEconomy, type Figure } from '../game/sceneActions.js';
import { enemiesOf, grantEnemyTempHp, setCarriedLight, logCombat, parseDamage, updateEnemy } from '../game/sceneCombat.js';
import { statBlock } from '../game/bestiary.js';
import { elementOf, fxIds, pushFx, wrapCast, type SceneFx } from '../game/sceneFx.js';
import { num, powersFor, txt } from '../game/subclassPowers.js';
import { spendUse } from '../game/classFeatures.js';
import { setTempHp } from '../game/abilities.js';
import type { GameState } from '../game/types.js';
import { callUp, drag } from './spellHelp.js';

const die = (n: number) => 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % Math.max(1, n)), fid = () => `fx-${crypto.randomUUID().slice(0, 8)}`;
const roll = (d: string): number => { const x = parseDamage(d); return x ? Math.max(0, Array.from({ length: x.count }, () => die(x.sides)).reduce((a, b) => a + b, 0) + x.mod) : Number(d) || 0; };
const no = (status: number, error: string): SceneResult => ({ status, body: { error } }) as SceneResult;

export async function powerRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  if (typeof v.tokenId !== 'string' || typeof v.feature !== 'string') return no(400, 'Invalid feature.');
  const tokenId = v.tokenId, me: Side = { kind: 'pc', tokenId }, actor = actorOf(me), id = v.feature.replace(/^power:/, '');
  if (!controls(user, me)) return no(403, 'This is not your character.');
  if (!(await playerInScene(user, repo, scene.id))) return no(409, 'You are not in this scene.');
  const map = parseMap(scene.published_metadata), ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id }, state = ctx.state; if (!state?.tokens[tokenId] || !map?.hex) return no(404, 'Character unavailable.');
  if (incapacitated(state, scene.id, actor)) return no(409, 'Incapacitated.');
  const row = await repo.loadSheet(user.campaignId, tokenId), sheet = await sheetOf(ctx, tokenId), mine = powersFor(sheet).find((x) => x.power.id === id); if (!mine) return no(422, 'This feature is not on the character sheet.');
  const { power: p, ctx: c } = mine, name = state.tokens[tokenId].name, figures = await battleFigures(ctx, scene.id, map), hero = positionOf(figures, me); if (!hero) return no(409, 'You are not on the map.');
  // APEX 4.8 – an eldritch cannon shoots from where it stands
  const own = (n: string) => enemiesOf(state, scene.id).find((e) => !e.defeated && e.side === 'ally' && e.summon?.actor === actor && e.name === n), helper = p.from ? own(p.from) : undefined, at = helper ? figures.find((f) => f.kind === 'npc' && f.id === helper.id)! : hero;
  if (p.from && !helper) return no(422, `Set up your ${p.from.toLowerCase()} first (an action).`);
  if (p.needs && !effectsOf(state, scene.id, actor).some((e) => e.key === p.needs)) return no(422, p.needs === 'rage' ? `${p.name} needs your rage.` : `${p.name} needs ${p.needs.replace(/-/g, ' ')} first.`);
  const enc = activeEncounter(state, scene.id), turnKey = `${enc?.id ?? 'free'}:${enc?.turnSerial ?? 0}`; if (p.perTurn && enc && state.sceneUsed?.[scene.id]?.[`${tokenId}:${id}`] === turnKey) return no(409, `${p.name} works once per turn.`);
  if (p.cost === 'free') { if (enc && !isActiveActor(enc, actor)) return no(409, 'Only on your turn.'); } else { const pre = useEconomy(activeEncounter(structuredClone(state), scene.id), actor, p.cost, { gm: user.role === 'gm' }); if (pre) return no(409, pre); }
  // ---- whom it means
  c.friends = figures.filter((f) => f !== at && !f.down && f.side === at.side && feetBetween(map)(at, f) <= 30).length;
  const party = at.side, ft = feetBetween(map), side = (f: Figure): Side => (f.kind === 'pc' ? { kind: 'pc', tokenId: f.id } : { kind: 'npc', id: f.id }), typeOf = (f: Figure) => (f.kind === 'npc' ? statBlock(state, enemiesOf(state, scene.id).find((e) => e.id === f.id)?.templateId ?? '')?.type ?? '' : 'humanoid');
  let on: Figure[] = [], point: { x: number; y: number; z?: number } | null = null, hexes: Set<string> | undefined; const aim = v.point as { x?: unknown; y?: unknown } | undefined;
  if (p.aim === 'self') on = [at];
  else if (p.aim === 'ally' || p.aim === 'enemy') {
    const t = sideOf(v.target) ?? (p.aim === 'ally' ? me : null); if (!t) return no(422, `Choose a target for ${p.name}.`); const f = positionOf(figures, t); if (!f || (f.down && !p.heal)) return no(404, 'Target not on the map.');
    if (p.aim === 'enemy' && f.side === party) return no(422, `${p.name} is meant for an enemy.`); if (p.aim === 'ally' && f.side !== party) return no(422, `${p.name} is meant for a friend.`);
    if (f !== at) { const r = inReach(map, at, f, Math.max(5, p.range ?? 5)); if (!r.ok) return no(422, `${f.name} is out of range or not in line of sight (${r.distanceFt} ft, ${p.name}: ${p.range ?? 5} ft).`); } on = [f];
  } else if (p.aim === 'around') { on = figures.filter((f) => !f.down && ft(at, f) <= (p.area ?? 30) && (p.who === 'allies' ? f.side === party : p.who === 'enemies' ? f.side !== party : f !== at) && (!p.only || p.only.test(typeOf(f)))); if (p.pool && p.heal) { const hurt: Figure[] = []; for (const f of on) if (f.kind === 'pc') { const h = (await sheetOf(ctx, f.id)).hitPoints; if (h && h.current < Math.floor(h.max / 2)) hurt.push(f); } on = hurt; if (!on.length) return no(422, 'Nobody near you is below half of their hit points.'); } const most = num(p.most, c); if (most) on = on.sort((a, b) => ft(at, a) - ft(at, b)).slice(0, most); }
  else {
    if (!aim || typeof aim.x !== 'number' || typeof aim.y !== 'number') return no(422, `Choose where to use ${p.name}.`); point = pointOn(map, at, { x: aim.x, y: aim.y }, 0); if (!point || (!p.shape && ft(at, point) > (p.range ?? 30))) return no(422, `That point is out of range (${p.name}: ${p.range ?? 30} ft).`);
    if (p.summon && (!passable(map, hexAt(map, point)) || figures.some((f) => !f.down && hexKeyAt(map, f) === hexKeyAt(map, point!)))) return no(422, 'There is no room for it here.');
    if (p.area) { const z = areaOn(map, at, point, { shape: p.shape ?? 'sphere', sizeFt: p.area }); hexes = z.keys; on = figures.filter((f) => !f.down && f !== at && z.has(f) && (p.shape || f.side !== party)); }
  }
  // ---- paid first
  const max = num(p.uses?.max, c) ?? null, paid = p.uses ? spendUse(sheet, { id: p.id as never, name: p.name, cost: 'free', resource: p.uses.resource, max, current: null, text: '' }, p.uses.cost ?? 1) : sheet; if (typeof paid === 'string') return no(422, paid.replace(/No .*? use left/, `No ${p.uses!.resource.replace(/ \(short rest\)/, '')} left`));
  if (paid !== sheet && (await repo.saveSheet(user.campaignId, tokenId, paid, row?.version ?? 0, user.id)) === null) return no(409, 'The character sheet changed meanwhile – try again.');
  const dc = 8 + c.pb + c.mod(p.ability), source = { actor, name, spell: p.name }, lines = [`${p.icon} ${name} uses ${p.name}.`], steps: Array<(s: GameState) => GameState> = [], failed: Side[] = [], el = elementOf(`${p.type ?? ''} ${p.name}`, true) === 'arcane' ? p.element : elementOf(`${p.type ?? ''} ${p.name}`, true);
  const fx = (f: Omit<SceneFx, 'id' | 'at'>) => steps.push((s) => { pushFx(s, scene.id, [f]); return s; });
  const mark = (who: Side) => { const e = p.effect; if (!e) return; const eff: SceneEffect = { ...(e.condition ? conditionEffect(e.condition, source, fid) : { id: fid(), key: e.key, mods: {}, source, name: e.name }), name: e.name, mods: { ...(e.condition ? conditionEffect(e.condition).mods : {}), ...(typeof e.mods === 'function' ? e.mods(c) : e.mods ?? {}) }, ...(e.turns ? { turns: e.turns } : {}), ...(e.until ? { untilStartOf: actor } : {}), ...(p.aura ? { aura: { ft: p.aura.ft, temp: txt(p.aura.temp, c)!, ...(p.aura.clears ? { clears: p.aura.clears } : {}) } } : {}) }; steps.push((s) => { addEffect(s, scene.id, actorOf(who), eff); return s; }); fx({ kind: p.aim === 'enemy' || p.who === 'enemies' || p.save ? 'debuff' : 'buff', from: actor, to: actorOf(who), label: e.name, element: el, ranged: true }); };
  const hurt = async (who: Side, n: number): Promise<string> => { if (n <= 0) return ' no damage'; const hp = who.kind === 'pc' ? await damagePc(user, repo, ctx, who.tokenId, n, { type: p.type, by: name }) : '', con = await concentrationCheck(ctx, actorOf(who), n); steps.push((s) => { let st = s; if (who.kind === 'npc') { const r = updateEnemy(st, scene.id, who.id, { hpDelta: -n }); if (r.ok) st = r.state; } pushFx(st, scene.id, [{ kind: 'hit', from: actor, to: actorOf(who), amount: n, label: p.name, element: el, ranged: true }]); if (con?.broken) endConcentration(st, scene.id, actorOf(who)); return st; }); return ` ${n} ${p.type ?? ''} damage${hp}${con?.text ?? ''}`; };
  const protect = async (who: Side, n: number) => { if (who.kind === 'pc') { const r0 = await repo.loadSheet(user.campaignId, who.tokenId), t = setTempHp(await sheetOf(ctx, who.tokenId), 'grant', n); if (t.ok) await repo.saveSheet(user.campaignId, who.tokenId, t.sheet, r0?.version ?? 0, user.id); } else steps.push((s) => { grantEnemyTempHp(s, scene.id, who.id, n); return s; }); lines.push(`${nameOf(state, scene.id, who)}: ${n} temporary hit points.`); fx({ kind: 'buff', from: actor, to: actorOf(who), amount: n, label: 'temp HP', element: 'force', ranged: true }); };
  const mend = async (who: Side, n: number) => { const hp = who.kind === 'pc' ? await healPc(user, repo, ctx, who.tokenId, n, true) : ''; if (who.kind === 'npc') steps.push((s) => { const r = updateEnemy(s, scene.id, who.id, { hpDelta: n }); return r.ok ? r.state : s; }); lines.push(`${nameOf(state, scene.id, who)} regains ${n} hit points${hp}.`); fx({ kind: 'heal', from: actor, to: actorOf(who), amount: n, label: p.name, element: 'heal', ranged: true }); };
  // ---- what it does
  if (p.summon && p.alone) { const old = own(p.summon.name); if (old) steps.push((s) => { s.sceneEnemies = { ...s.sceneEnemies, [scene.id]: enemiesOf(s, scene.id).filter((e) => e.id !== old.id) }; const e = s.sceneEncounters?.[scene.id]; if (e) { const i = e.participants.findIndex((x) => x.id === `npc-${old.id}`); if (i >= 0 && i !== e.turnIndex) { e.participants = e.participants.filter((_, n) => n !== i); if (i < e.turnIndex) e.turnIndex--; } } return s; }); }
  if (p.light) steps.push((s) => { const r = setCarriedLight(s, scene.id, tokenId, true); return r.ok ? structuredClone(r.state) : s; });
  if (p.summon) { const said = callUp(state, scene.id, map, figures, point!, { template: p.summon.template, name: p.summon.name, ...(num(p.summon.hp, c) ? { hp: num(p.summon.hp, c) } : {}), ...(num(p.summon.ac, c) ? { ac: num(p.summon.ac, c) } : {}) }, { actor, spell: p.name, conc: false }, 1, c.pb + c.mod(p.ability)); if (typeof said === 'string') return no(422, said); lines.push(said.text); steps.push(said.apply); }
  const damage = txt(p.damage, c), whole = damage ? roll(damage) : 0;
  if (p.attack && damage) {
    const f = on[0], who = side(f), mods = attackMods(state, scene.id, { attacker: actor, target: actorOf(who), melee: false, distanceFt: ft(at, f), hostileAdjacent: figures.some((x) => !x.down && x.side !== party && ft(x, at) <= 5) });
    const r = await rollAgainst(user, repo, ctx, name, { name: p.name, bonus: c.pb + c.mod(p.ability), damage: parseDamage(damage)!, reachFt: 5, kind: 'spell', damageType: p.type }, who, '', { mode: mods.mode, reasons: mods.reasons, toHitDice: mods.toHitDice, toHitFlat: mods.toHit, attacker: me, quiet: true }); if (typeof r === 'string') return no(404, r); lines.push(r.text); steps.push((s) => { const st = r.apply(s); for (const x of mods.onceUsed) removeEffect(st, scene.id, actor, x); return st; }); if (r.hit) { failed.push(who); mark(who); }
  } else if (p.save) for (const f of on) {
    const who = side(f), r = await rollSave(ctx, who, p.save, 0, { magic: p.cost !== 'free' && p.ability !== 'str', poison: p.type === 'poison', condition: p.effect?.condition }), ok = r.total >= dc; if (!ok) failed.push(who); const n = !damage ? 0 : ok ? (p.half ? Math.floor(whole / 2) : p.id === 'trip-attack' || p.id === 'menacing-attack' ? whole : 0) : whole;
    lines.push(`${f.name}: ${r.text} vs DC ${dc} → ${ok ? 'resists' : p.effect?.name ?? 'fails'}${damage ? `,${await hurt(who, n)}` : ''}.`); if (!ok) mark(who); else if (!n) fx({ kind: 'resist', from: actor, to: actorOf(who), label: p.name, element: el, ranged: true });
  } else for (const f of on) { const who = side(f); if (damage) { lines.push(`${f.name}:${await hurt(who, whole)}.`); failed.push(who); } mark(who); }
  if (p.burnsSelf && whole) lines.push(`${name}:${await hurt(me, whole)}.`);
  if (p.also) { const a = p.also; steps.push((s) => { addEffect(s, scene.id, actor, { id: fid(), key: a.key, name: a.name, source, mods: typeof a.mods === 'function' ? a.mods(c) : a.mods ?? {}, ...(a.turns ? { turns: a.turns } : {}) } as SceneEffect); return s; }); }
  const heal = txt(p.heal, c), temp = txt(p.temp, c);
  if (heal) { if (p.pool) { let left = roll(heal); for (const f of on) { const h = (await sheetOf(ctx, f.id)).hitPoints!, n = Math.min(left, Math.floor(h.max / 2) - h.current); if (n > 0) { left -= n; await mend(side(f), n); } } } else for (const f of on) await mend(side(f), Math.max(1, roll(heal))); }
  if (temp) { const to = p.save || p.aim === 'enemy' ? [at] : on, n = Math.max(1, roll(temp)); for (const f of to) await protect(side(f), p.pool ? Math.max(1, Math.floor(n / to.length)) : n); }
  if (p.pull) { const how = drag(map, figures, failed.length ? failed : on.map(side), point ?? at, p.pull); if (how) { lines.push(how.text); steps.push((s) => how.apply(s, scene.id)); } }
  if (p.effect && p.aim === 'self' && p.effect.name !== p.name) lines.push(`${p.effect.name}.`);
  if (!on.length && !p.summon) lines.push('Nobody it could reach is near.');
  const text = lines.join(' ');
  return mutate(user, repo, (s) => {
    let st = structuredClone(s); const e = st.sceneEncounters?.[scene.id], live = e?.status === 'active' ? e : null; if (p.cost !== 'free') { const err = useEconomy(live, actor, p.cost, { gm: user.role === 'gm' }); if (err) return { ok: false, error: err }; }
    if (live && p.extraAttack) { const b = budgetOf(live, actor); spend(live, actor, { attacks: (b.attacks ?? 0) - 1 }); } if (live && p.dash) spend(live, actor, { dash: true });
    if (p.perTurn && live) st.sceneUsed = { ...(st.sceneUsed ?? {}), [scene.id]: { ...(st.sceneUsed?.[scene.id] ?? {}), [`${tokenId}:${id}`]: turnKey } };
    const before = fxIds(st, scene.id); for (const f of steps) st = f(st);
    wrapCast(st, scene.id, before, { from: actor, spell: { name: p.like ?? p.name, level: Math.min(5, 1 + Math.floor(c.lvl / 4)), cls: p.cls, targets: p.aim === 'around' && p.who === 'enemies' ? on.map((f) => actorOf(side(f))) : p.aim === 'self' || p.aim === 'around' ? (p.aim === 'self' ? [actor] : on.map((f) => actorOf(side(f)))) : on.map((f) => actorOf(side(f))), ...(p.area ? { shape: p.shape ?? 'sphere' } : {}) }, element: el, ...(point ? { point: { x: point.x, y: point.y } } : {}), ...(p.area ? { sizeFt: p.area } : {}) });
    const show = st.sceneFx![scene.id].find((f) => f.kind === 'spell' && !before.has(f.id)); if (show) { show.label = p.name; if (hexes) show.hexes = [...hexes]; }
    if (st.sceneEncounters?.[scene.id]) st.sceneEncounters[scene.id].version++; logCombat(st, scene.id, text); return { ok: true, state: st, message: text };
  });
}

/** Whoever ended the turn inside a friend's aura gains by it (Twilight Sanctuary, Unicorn Totem). */
export async function auraTicks(user: AuthUser, repo: Repo, scene: Scene, ended: string[]): Promise<void> {
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id }, state = ctx.state, all = state?.sceneEffects?.[scene.id] as Record<string, SceneEffect[]> | undefined; if (!state || !all || !Object.values(all).some((l) => l.some((e) => e.aura))) return;
  const map = parseMap(scene.published_metadata); if (!map?.hex) return; const figures = await battleFigures(ctx, scene.id, map), ft = feetBetween(map), of = (a: string) => figures.find((f) => `${f.kind}-${f.id}` === a);
  for (const [holder, list] of Object.entries(all)) for (const e of list) { const h = e.aura ? of(holder) : undefined; if (!e.aura || !h || h.down) continue; for (const a of ended) {
    const f = of(a); if (!f || f.down || f.side !== h.side || ft(h, f) > e.aura.ft) continue; const bad = effectsOf(state, scene.id, a).find((x) => e.aura!.clears?.includes(x.key));
    if (bad) { await mutate(user, repo, (s) => { const st = structuredClone(s); removeEffect(st, scene.id, a, bad.id); pushFx(st, scene.id, [{ kind: 'buff', to: a, label: `no longer ${bad.key}`, element: 'radiant' }]); logCombat(st, scene.id, `${e.name}: ${f.name} is no longer ${bad.key}.`); return { ok: true, state: st }; }); continue; }
    const n = Math.max(1, roll(e.aura.temp)); if (f.kind === 'pc') { const row = await repo.loadSheet(user.campaignId, f.id), sh = await sheetOf(ctx, f.id); if ((sh.hitPoints?.temp ?? 0) >= n) continue; const r = setTempHp(sh, 'grant', n); if (r.ok) await repo.saveSheet(user.campaignId, f.id, r.sheet, row?.version ?? 0, user.id); }
    await mutate(user, repo, (s) => { const st = structuredClone(s); if (f.kind === 'npc') grantEnemyTempHp(st, scene.id, f.id, n); pushFx(st, scene.id, [{ kind: 'buff', to: a, amount: n, label: 'temp HP', element: 'radiant' }]); logCombat(st, scene.id, `${e.name}: ${f.name} gains ${n} temporary hit points.`); return { ok: true, state: st }; });
  } }
}
