/**
 * Map interaction for a character on a battle map (APEX 1.4) – shared by the player's own view and the GM acting
 * for a character: path preview, line of sight / range, area preview, and the right-click rules:
 *  - right-click an empty hex: move there (or cast the readied area spell there);
 *  - right-click a creature with a readied multi-target / buff / healing spell: choose it as a target;
 *  - right-click an enemy with a readied ATTACK (the default attack): attack at once when in reach/range, otherwise
 *    walk the cheapest path to a free hex in reach (if the movement left allows it) and attack;
 *  - right-click an enemy without a readied attack: open the target menu (all attacks and spells).
 */
import type { SceneSnapshot } from '../server/sceneRuntime';
import type { MapIntent, MapMenuItem, SceneInteraction } from './SceneSurface';
import type { CharacterSheet, SheetAttack } from '../game/sheet';
import type { ReadyAction } from './PlayerCombat';
import { areaHexes, parseArea } from '../campaign/hexArea';
import { hexAt, hexCentre, hexMovementCost, carefulWay, type Threat, pathChecks, pathDrops, tileLookup, type MoveMode } from '../campaign/hexScene';
import { CHECK_ICON, climbFt, modeFor, wayText } from '../campaign/climbing';
import { pcAthletics, pcStealth } from '../game/perception';
import { stealthOf } from '../game/stealth';
import { hideSpot, watchersOf } from '../game/watchField';
import { jumpPlan } from '../campaign/jumping';
import { damageRange } from '../game/potions';
import { attackChoices, edgeText, previewEdge, sameStandard, sneakView, type AttackChoice, type Standard } from './attackChoice';
import type { Item, SceneEncounter } from '../game/types';
import { aimProblem } from '../campaign/aim';
import { coverBetween } from '../campaign/cover';
import { distance, hexKey, hexesInRange, parseKey } from '../game/hex';
import { parseRangeFt } from '../game/sceneCombat';
import { reactionUsed, actionSpent, budgetOf, characterLevel, planSpell, spellRangeFt, attacksPerAction } from '../game/sceneActions';
import { blink } from '../state/blink';
import { helpOptions } from './helpFallen';
import { noteWay } from './map/walks';
import { spellCount, spellEffectOf, spellHealing, supportive } from '../game/spellEffects';

/** Attack roll, saving throw or damage: a spell for enemies, not friends (unless the table says otherwise). */
export const harmful = (spell: { name: string; description: string; level: number }) => !supportive(spell) && /spell attack|saving throw|\bdamage\b/i.test(spell.description);

export type SpellTarget = { kind: 'pc'; tokenId: string; name: string } | { kind: 'npc'; id: string; name: string };

/** APEX 3.1 – Two-Weapon Fighting: after the Attack action the weapon in the off hand strikes as the bonus action. */
export const offHandNow = (attack: { id: string } | undefined, b: { attackAction?: boolean; struck?: boolean; bonus?: boolean }) => !!attack && /^eq-off\d$/.test(attack.id) && (!!b.attackAction || !!b.struck) && !b.bonus;

/** Names of the enemies in view that would see somebody hiding at `me` (the server checks the rest, e.g. light). */
export function canHideFrom(snap: SceneSnapshot, me: { x: number; y: number } | null, figures: NonNullable<SceneSnapshot['figures']>): string[] {
  const map = snap.scene?.map;
  if (!map?.hex || !me) return [];
  return hideSpot(map, watchersOf(map, figures, snap.clock?.lighting ?? 'bright', !!snap.torch), hexAt(map, me), 0).seenBy;
}

/** Free hex in reach of `target` with the cheapest path from `from` within `budget` feet (null: none). */
export function approachHex(map: NonNullable<SceneSnapshot['scene']>['map'], from: { x: number; y: number }, target: { x: number; y: number }, reachFt: number, occupied: Set<string>, budget: number | null): { x: number; y: number; cost: number } | null {
  if (!map.hex) return null;
  const look = tileLookup(map);
  const t = hexAt(map, target);
  let best: { x: number; y: number; cost: number } | null = null;
  for (const h of hexesInRange(t, Math.max(1, Math.round(reachFt / 5)))) {
    const k = hexKey(h);
    if ((h.q === t.q && h.r === t.r) || occupied.has(k) || look(k)?.cost == null) continue;
    const p = hexCentre(map, h);
    const r = hexMovementCost(map, from, p);
    if (!r.ok || (budget !== null && r.cost > budget + 1e-9)) continue;
    if (!best || r.cost < best.cost) best = { x: p.x, y: p.y, cost: r.cost };
  }
  return best;
}

export interface PcInteractionInput {
  snapshot: SceneSnapshot;
  tokenId: string;
  name: string;
  sheet: CharacterSheet | null;
  attacks: SheetAttack[];
  acting: boolean;
  /** APEX 3.2 – the attack a right-click uses when nothing is in hand, and how to choose it. */
  standard?: Standard | null;
  /** APEX 3.9 – the player keeps the Sneak Attack for a later attack. */
  sneakHeld?: boolean;
  setStandard?: (s: Standard | null) => void;
  token?: { inventory: Item[] } | null;
  /** The running initiative (APEX 3.1: the off-hand weapon strikes as the bonus action). */
  encounter?: Parameters<typeof budgetOf>[0];
  canMove: boolean;
  /** Feet left this turn (null = free movement). */
  remaining: number | null;
  ready: ReadyAction;
  setReady: (r: ReadyAction) => void;
  setSpellTargets: (f: (list: SpellTarget[]) => SpellTarget[]) => void;
  /** POST scene-turn (scene id added by the caller). */
  act: (input: Record<string, unknown>) => Promise<boolean> | void;
  /** Move the character; resolves to true when it arrived (not paused by an opportunity attack). */
  /** `alt`: altitude in feet above the destination's ground (flying, APEX 1.9). */
  move: (x: number, y: number, alt?: number, /** APEX 4.7 – the way that was shown (hex keys), and whether it goes round everybody */ way?: { keys: string[]; careful: boolean }) => Promise<boolean>;
  openTargetMenu: (enemyId: string) => void;
  notify: (text: string) => void;
  focusKey?: string | null;
  /** APEX 4.1 – the stance alone decides what a right-click does: no menu, but a word why it does not work */
  fixed?: boolean;
  /** APEX 2.5 – a Dash still possible this turn: as the action and/or as a bonus action (Cunning Action), and the speed it adds. */
  dash?: { action: boolean; bonus: boolean; speedFt: number } | null;
}

/** APEX 2.5 – which Dash is still possible this turn (initiative only): the action, a bonus action with Cunning Action. */
export function dashOptions(encounter: Parameters<typeof budgetOf>[0], actor: string, movement: { allowance: number; dashed?: boolean } | null | undefined, sheet: CharacterSheet | null, myTurn: boolean): PcInteractionInput['dash'] {
  if (!encounter || !myTurn || !movement || movement.dashed) return null;
  const b = budgetOf(encounter, actor);
  if (b.dash) return null;
  const cunning = !!sheet?.abilities.some((a) => /cunning action/i.test(a.name));
  return { action: !actionSpent(b), bonus: cunning && !b.bonus, speedFt: movement.allowance };
}

/** APEX 2.5 – the last step of a path that the movement left still pays for. */
export function farthestStep(steps: Array<{ x: number; y: number; cost: number }>, budget: number) {
  let best: { x: number; y: number; cost: number } | null = null;
  for (const s of steps) if (s.cost <= budget + 1e-9) best = s;
  return best;
}

/**
 * APEX 2.5 – right-click on a hex beyond the movement left: offer Dash (action / bonus action) when it gets there,
 * and “as far as possible”. The first item is what a second right-click does.
 */
export function moveMenu(steps: Array<{ x: number; y: number; cost: number }>, cost: number, remaining: number, dash: PcInteractionInput['dash'], go: (x: number, y: number) => void, dashThen: (viaBonus: boolean, x: number, y: number) => void, dest: { x: number; y: number }): MapMenuItem[] {
  const items: MapMenuItem[] = [];
  const far = farthestStep(steps, remaining);
  const reach = dash ? remaining + dash.speedFt : remaining;
  const farDash = farthestStep(steps, reach);
  if (dash?.bonus) items.push(cost <= reach ? { icon: '💨', label: `Dash as a bonus action and go there (${cost} ft)`, run: () => dashThen(true, dest.x, dest.y) } : farDash ? { icon: '💨', label: `Dash as a bonus action, as far as possible (${farDash.cost} ft)`, run: () => dashThen(true, farDash.x, farDash.y) } : null as never);
  if (dash?.action) items.push(cost <= reach ? { icon: '💨', label: `Dash (action) and go there (${cost} ft)`, run: () => dashThen(false, dest.x, dest.y) } : farDash ? { icon: '💨', label: `Dash (action), as far as possible (${farDash.cost} ft)`, run: () => dashThen(false, farDash.x, farDash.y) } : null as never);
  if (far && far.cost > 0) items.push({ icon: '👣', label: `Go as far as possible without Dash (${far.cost} ft)`, run: () => go(far.x, far.y) });
  return items.filter(Boolean);
}

/** APEX 4.6 – asked before anything is sent: a shot or a spell that cannot reach or see its target never starts. */
export function shotProblem(snap: SceneSnapshot, tokenId: string, attacks: SheetAttack[], sheet: CharacterSheet | null, input: Record<string, unknown>): string | null {
  const map = snap.scene?.map; if (!map?.hex || (input.action !== 'strike' && input.action !== 'cast')) return null;
  const me = snap.motion?.tokens.find((t) => t.tokenId === tokenId) ?? snap.figures?.find((f) => f.kind === 'pc' && f.tokenId === tokenId); if (!me) return null;
  const alt = (snap.movement?.tokenId === tokenId ? snap.movement : snap.pcMovement?.[tokenId])?.alt ?? 0, targets = ((input.targets as unknown[] | undefined) ?? (input.target ? [input.target] : [])) as Parameters<typeof aimProblem>[2];
  let what: string, range: number | null;
  if (input.action === 'strike') { const by = input.attacker as { tokenId?: string } | undefined, a = attacks[Number(input.attackIndex)]; if (!a || by?.tokenId !== tokenId) return null; const r = parseRangeFt(`${a.range} ${a.notes}`); what = a.name.replace(' (equipped)', ''); range = r.longRangeFt ?? r.rangeFt ?? null; }
  else { const s = sheet?.spells.find((x) => x.id === input.spellId); if (!s || input.tokenId !== tokenId) return null; what = s.name; range = spellRangeFt(s.range); if (sheet?.abilities.some((x) => /spell sniper|distant spell/i.test(x.name))) return null; }
  return range === null ? null : aimProblem(map, { x: me.x, y: me.y, alt }, targets, (snap.figures ?? []) as never, tokenId, what, range);
}

export function pcInteraction(given: PcInteractionInput): SceneInteraction {
  const i: PcInteractionInput = { ...given, act: (input) => { const no = shotProblem(given.snapshot, given.tokenId, given.attacks, given.sheet, input); if (no) { given.notify(no); return Promise.resolve(false); } return given.act(input); } };
  const map = i.snapshot.scene?.map;
  const pos = i.snapshot.motion?.tokens.find((t) => t.tokenId === i.tokenId) ?? i.snapshot.figures?.find((f) => f.kind === 'pc' && f.tokenId === i.tokenId) ?? i.snapshot.spawn ?? null;
  if (!map?.hex || !pos) return {};
  const readySpell = i.ready?.kind === 'spell' && i.sheet ? i.sheet.spells.find((x) => x.id === (i.ready as { spellId: string }).spellId) : undefined;
  const readyArea = readySpell ? parseArea(`${readySpell.range} ${readySpell.description}`) : null;
  const readyAttack = i.ready?.kind === 'attack' ? i.attacks[i.ready.index] : undefined;
  const atkRange = readyAttack ? parseRangeFt(`${readyAttack.range} ${readyAttack.notes}`) : null;
  const readyRange = atkRange ? atkRange.rangeFt ?? atkRange.reachFt : readySpell ? spellRangeFt(readySpell.range) : null;
  const figures = i.snapshot.figures ?? [];
  const figOf = (id: string) => figures.find((x) => (x.kind === 'pc' ? x.tokenId === id : x.id === id));
  // APEX 1.9: flying while in the air, climbing with a climb speed (the player's own movement or the GM's view of it)
  const mv = i.snapshot.movement?.tokenId === i.tokenId ? i.snapshot.movement : i.snapshot.pcMovement?.[i.tokenId];
  const moveMode: MoveMode = { ...(mv?.fly && (mv.alt ?? 0) > 0 ? { fly: true } : { athletics: true }), ...(mv?.climb ? { climb: true } : {}) };
  const me = hexKey(hexAt(map, pos));
  const figAt = (k: string) => figures.find((x) => x.condition !== 'down' && hexKey(hexAt(map, x)) === k && !(x.kind === 'pc' && x.tokenId === i.tokenId));
  const remaining = i.remaining;
  const tileAt = tileLookup(map), here = { key: me, alt: mv?.alt ?? 0 };
  const wayTo = (p: { x: number; y: number }, aimFt = 0) => { const goal = hexKey(hexAt(map, p)); return modeFor(moveMode, goal, tileAt(goal)?.id, aimFt, here); };
  // APEX 4.7 – everybody who could strike when one leaves their reach: the way goes round them where it can
  const threats: Threat[] = !i.encounter || (i.encounter as SceneEncounter).status !== 'active' || budgetOf(i.encounter, `pc-${i.tokenId}`).disengage ? [] : figures.filter((x) => x.kind === 'enemy' && x.side !== 'ally' && x.condition !== 'down' && !(x.effects ?? []).some((e) => e.mods?.incapacitated) && !reactionUsed(i.encounter as SceneEncounter, `npc-${x.id}`)).map((x) => ({ x: x.x, y: x.y, reachFt: (x as { reachFt?: number }).reachFt ?? 5, name: x.name }));
  const wayOf = (p: { x: number; y: number }, mode: MoveMode) => carefulWay(map, pos, p, mode, threats, i.remaining);
  const pathTo = (p: { x: number; y: number; alt?: number }) => { const w = wayTo(p, p.alt ?? 0), r = wayOf(p, w.mode); return r.ok ? { ...r, cost: r.cost + w.extraFt } : r; };
  /** Goes exactly the way that is drawn on the map. */
  const walk = (x: number, y: number, alt?: number) => { const w = pathTo({ x, y, ...(alt !== undefined ? { alt } : {}) }); if (w.ok) noteWay(i.tokenId, { keys: w.path.map(hexKey), exact: !!i.encounter && (i.encounter as SceneEncounter).status === 'active' }); return i.move(x, y, alt, w.ok ? { keys: w.path.map(hexKey), careful: !('risky' in w && w.risky) } : undefined); };
  /** APEX 4.8 – who may strike on the way to this spot (null: nobody). */
  const struckOn = (p: { x: number; y: number; alt?: number }) => { const w = pathTo(p); return w.ok && 'risky' in w && w.risky ? [...new Set((w.strikes ?? []).flatMap((s) => s.names))].slice(0, 3).join(', ') || 'an enemy' : null; };
  /** Asked first: the way leaves somebody's reach. */
  const riskMenu = (who: string, label: string, run: () => void): MapMenuItem[] => { const b = budgetOf(i.encounter ?? null, `pc-${i.tokenId}`), cunning = !!i.sheet?.abilities.some((a) => /cunning action/i.test(a.name)), bonus = cunning && !b.bonus; return [
    { icon: '⚔️', label, note: `${who} may strike as you leave (opportunity attack)`, tone: 'danger' as const, run },
    ...(bonus || !actionSpent(b) ? [{ icon: '🛡', label: `Disengage first (${bonus ? 'bonus action' : 'action'})`, note: 'then nobody may strike – choose the way again', run: () => void i.act({ action: 'standard', actor: { kind: 'pc', tokenId: i.tokenId }, act: 'disengage', ...(bonus ? { viaBonus: true } : {}) }) }] : [])]; };
  const dashThen = (viaBonus: boolean, x: number, y: number) => { void Promise.resolve(i.act({ action: 'standard', actor: { kind: 'pc', tokenId: i.tokenId }, act: 'dash', ...(viaBonus ? { viaBonus: true } : {}) })).then((ok) => { if (ok !== false) void walk(x, y); }); };
  // APEX 3.0 – things on the ground: walk onto the hex (when needed) and pick up
  const itemAt = (k: string) => (i.snapshot.items ?? []).find((x) => hexKey(hexAt(map, x)) === k);
  const feet = (k: string) => distance(hexAt(map, pos), parseKey(k)) * 5;
  const pickUp = (itemId: string) => i.act({ action: 'pickup', tokenId: i.tokenId, itemId });
  /** “ (behind half cover: +2 AC)” – what stands between the character and its target (APEX 3.1). */
  const shelter = (f: { x: number; y: number; alt?: number }) => {
    const height = (p: { alt?: number }) => p.alt ?? 0;
    const c = coverBetween(map, { x: pos.x, y: pos.y, z: height(mv ?? {}) }, { x: f.x, y: f.y, z: height(f) }, figures.filter((o) => o !== f && o.condition !== 'down' && !(o.kind === 'pc' && o.tokenId === i.tokenId)).map((o) => ({ x: o.x, y: o.y, z: height(o), name: o.name })));
    return c.ac ? ` (${c.why}, +${c.ac} AC)` : '';
  };
  const occupied = () => new Set(figures.filter((x) => !(x.kind === 'pc' && x.tokenId === i.tokenId) && x.condition !== 'down').map((x) => hexKey(hexAt(map, x))));
  /** APEX 3.2 – every way to attack this creature now, best first (remembered while the pointer rests). */
  let choiceMemo: { f: unknown; list: AttackChoice[] } | null = null;
  const choicesFor = (f: (typeof figures)[number]) => {
    if (choiceMemo?.f !== f) choiceMemo = { f, list: attackChoices({ snapshot: i.snapshot, tokenId: i.tokenId, pos, attacks: i.attacks, sheet: i.sheet, token: (i.token ?? null) as never, approach: (reach) => (i.canMove ? approachHex(map, pos, f, reach, occupied(), i.remaining) : null) }, f) };
    return choiceMemo.list;
  };
  const doChoice = (c: AttackChoice, f: { id: string }) => {
    const go = () => (c.what.k === 'spell'
      ? i.act({ action: 'cast', tokenId: i.tokenId, spellId: c.what.id, slotLevel: 0, targets: [{ kind: 'npc', id: f.id }] })
      : i.act({ action: 'strike', attacker: { kind: 'pc', tokenId: i.tokenId }, target: { kind: 'npc', id: f.id }, attackIndex: handFor(c.what.i), ...(offHandNow(i.attacks[handFor(c.what.i)], budgetOf(i.encounter ?? null, `pc-${i.tokenId}`)) ? { bonus: true } : {}) }));
    if (c.walk) void walk(c.walk.x, c.walk.y).then((arrived) => { if (arrived) void go(); });
    else void go();
  };
  const spent = (f: { id: string }) => { void f; const b = budgetOf(i.encounter ?? null, `pc-${i.tokenId}`); return actionSpent(b) && !b.attackAction && !b.hasted && !b.quick; };
  /** The attack a right-click makes at once: the standard one while it reaches, or the only one there is. */
  const direct = (f: (typeof figures)[number]) => { const ok = choicesFor(f).filter((c) => c.ok); return ok.find((c) => sameStandard(c.what, i.standard)) ?? (ok.length === 1 && !i.fixed ? ok[0] : null); };
  /** APEX 4.1 – the main weapon has struck as often as it may: the next blow is the off hand's, with the bonus action. */
  const handFor = (index: number) => { const b = budgetOf(i.encounter ?? null, `pc-${i.tokenId}`), own = i.attacks[index]; if (!i.encounter || !b.attackAction || b.extra || b.quick || b.bonus || (b.attacks ?? 0) < attacksPerAction(i.sheet) || !/^eq-main/.test(own?.id ?? '')) return index; const off = i.attacks.findIndex((a) => /^eq-off\d$/.test(a.id)); return off < 0 ? index : off; };
  const whyNot = (f: (typeof figures)[number]) => { const c = choicesFor(f).find((x) => sameStandard(x.what, i.standard)); return c && !c.ok ? c.why ?? 'not possible from here' : ''; };
  // APEX 3.9 – what a Sneak Attack would do here, and whether the player lets it happen
  const sneakOf = (f: (typeof figures)[number], c: AttackChoice) => sneakView({ snapshot: i.snapshot, tokenId: i.tokenId, attacks: i.attacks, sheet: i.sheet, token: (i.token ?? null) as never, used: !!budgetOf(i.encounter ?? null, `pc-${i.tokenId}`).sneak }, f, c);
  const sneakText = (f: (typeof figures)[number], c: AttackChoice) => { const x = sneakOf(f, c); return !x ? '' : x.ok ? (i.sneakHeld ? `🗡 Sneak Attack held back (${x.dice})` : `🗡 +${x.dice} Sneak Attack (${x.why})`) : `no Sneak Attack: ${x.why}`; };
  const note = (c: AttackChoice, f?: (typeof figures)[number]) => [f ? sneakText(f, c) : '', c.hurt, c.walk ? `walk ${c.walk.cost} ft` : '', ...edgeText(c)].filter(Boolean).join(' · ');
  // APEX 3.9 – a friend on the ground: every way to help, walking up first where that is needed
  const fallen = (tokenId: string) => { const x = i.snapshot.dying?.[tokenId]; return x && !x.dead ? x : null; };
  const helpMenu = (f: (typeof figures)[number]) => {
    const ft = distance(hexAt(map, pos), hexAt(map, f)) * 5, list = helpOptions({ me: i.tokenId, target: f.tokenId!, name: f.name, feet: ft, items: i.token?.inventory ?? [], sheet: i.sheet, stable: fallen(f.tokenId!)?.stable });
    return list.flatMap((x) => {
      const spot = x.ok && ft > x.reachFt && i.canMove ? approachHex(map, pos, f, x.reachFt, occupied(), i.remaining) : null; if (!x.ok || (ft > x.reachFt && !spot)) return [];
      return [{ icon: `${spot ? '👣' : ''}${x.icon}`, label: x.label, note: `${spot ? `walk ${spot.cost} ft · ` : ''}${x.note}`, run: () => { if (spot) void walk(spot.x, spot.y).then((ok) => { if (ok) void i.act(x.input); }); else void i.act(x.input); } }];
    });
  };
  const jumping = i.ready?.kind === 'jump', shoving = i.ready?.kind === 'shove' ? i.ready.mode : null, flask = i.ready?.kind === 'item' ? i.ready : null;
  const leaping = readySpell ? (() => { const d = spellEffectOf(readySpell); return d?.teleport ?? (d?.targeting === 'point' && !readyArea ? Number(/\d[\d,]*/.exec(readySpell.range)?.[0].replace(',', '')) || 30 : undefined); })() : undefined;
  const leapTo = (k: string) => {
    if (figAt(k)) return `${figAt(k)!.name} stands there`;
    if (!i.sheet) return 'no sheet';
    const w = jumpPlan(map, pos, hexCentre(map, parseKey(k)), i.sheet, !!i.snapshot.self?.[i.tokenId]?.effects.some((e) => e.key === 'jump'));
    return typeof w !== 'string' && i.remaining !== null && w.ft > i.remaining ? `${w.ft} ft – only ${i.remaining} ft of movement left` : w;
  };
  /** Shove: walk up when needed. */
  const shoveNow = (f: (typeof figures)[number]) => {
    const push = () => void i.act({ action: 'shove', attacker: { kind: 'pc', tokenId: i.tokenId }, target: { kind: 'npc', id: f.id }, mode: shoving });
    i.setReady(null);
    if (distance(hexAt(map, pos), hexAt(map, f)) <= 1) { push(); return; }
    const spot = i.canMove ? approachHex(map, pos, f, 5, occupied(), i.remaining) : null;
    if (spot) void walk(spot.x, spot.y).then((arrived) => { if (arrived) push(); }); else i.notify(`${f.name} cannot be reached this turn.`);
  };
  const spellHurt = () => { const plan = readySpell && i.sheet && i.ready?.kind === 'spell' ? planSpell(i.sheet, readySpell.id, i.ready.slotLevel, characterLevel(i.sheet)) : null; return plan && !('error' in plan) && plan.damage ? damageRange(plan.damage) : ''; };
  /** What a right-click on this hex does now (shown at the pointer). */
  const intentAt = (k: string, aimFt = 0): MapIntent | null => {
    if (!i.acting) return null;
    const f = figAt(k);
    const lying = !readySpell && (!f || k === me) ? itemAt(k) : undefined;
    if (lying && feet(k) <= 5) return { icon: '✋', label: `Pick up ${lying.name}`, tone: 'move' };
    // APEX 3.4 – a jump, a shove or a flask in hand
    if (jumping) { const w = leapTo(k); return typeof w === 'string' ? { icon: '⛔', label: w, tone: 'bad' } : { icon: '🤸', label: `Jump ${w.ft} ft${w.dc ? ` – Athletics DC ${w.dc}` : ''}`, tone: 'move' }; }
    if (shoving || flask) {
      if (!f || (shoving && (f.kind === 'pc' || f.side === 'ally'))) return shoving ? null : { icon: '🧪', label: `Choose who ${flask!.name} is thrown at`, tone: 'menu' };
      if (flask) return feet(k) > 20 ? { icon: '⛔', label: `${f.name} is ${feet(k)} ft away (20 ft)`, tone: 'bad' } : { icon: '🧪', label: `${flask.name} → ${f.name}`, tone: 'attack' };
      return { icon: `${feet(k) > 5 ? '👣' : ''}${shoving === 'push' ? '🫸' : '🦵'}`, label: `${shoving === 'push' ? 'Shove' : 'Knock down'} ${f.name}`, tone: 'attack' };
    }
    if (leaping && readySpell) return { icon: feet(k) <= leaping ? '✨' : '⛔', label: feet(k) <= leaping ? `${readySpell.name}: ${feet(k)} ft to here` : `${readySpell.name} reaches ${leaping} ft`, tone: feet(k) <= leaping ? 'spell' : 'bad' };
    if (k === me) return readySpell && i.ready?.kind === 'spell' && !harmful(readySpell) ? { icon: '✨', label: `${readySpell.name} on yourself`, tone: 'spell' } : null;
    if (f) {
      if (readyArea && readySpell) return { icon: '✨', label: `${readySpell.name} here`, tone: 'spell', ...(spellHurt() ? { note: spellHurt() } : {}) };
      const friendly = f.kind === 'pc' || f.side === 'ally';
      if (readySpell) return friendly && harmful(readySpell) ? { icon: '⛔', label: `${readySpell.name} would harm ${f.name}`, tone: 'bad' } : !friendly || !harmful(readySpell) ? { icon: '✨', label: `${readySpell.name} → ${f.name}`, tone: 'spell', ...(spellHurt() ? { note: spellHurt() } : {}) } : null;
      if (friendly && f.tokenId && fallen(f.tokenId)) return { icon: '✚', label: `Help ${f.name} …`, tone: 'menu' };
      if (friendly) return null;
      if (readyAttack && atkRange) {
        const dist = distance(hexAt(map, pos), hexAt(map, f)) * 5;
        const ranged = !!atkRange.rangeFt;
        if (dist <= (atkRange.longRangeFt ?? atkRange.rangeFt ?? atkRange.reachFt)) return { icon: ranged ? '🏹' : '🗡️', label: `${readyAttack.name} → ${f.name}${atkRange.rangeFt && dist > atkRange.rangeFt ? ' (long range: disadvantage)' : ''}${shelter(f)}`, tone: 'attack', ...(() => { const e = previewEdge(i.snapshot, { actor: `pc-${i.tokenId}`, x: pos.x, y: pos.y, party: true }, f, { melee: !ranged, ...(atkRange.rangeFt ? { rangeFt: atkRange.rangeFt } : {}) }); return { ...(e.edge ? { edge: e.edge } : {}), note: [damageRange(readyAttack.damage), e.edge ? e.reasons.join(', ') : ''].filter(Boolean).join(' · ') }; })() };
        if (ranged) return { icon: '⛔', label: `${f.name} is out of range (${dist} ft)`, tone: 'bad' };
        return { icon: '👣🗡️', label: `Walk up and ${readyAttack.name} → ${f.name}`, tone: 'attack' };
      }
      if (spent(f) && i.fixed) return { icon: '⛔', label: 'No action left this turn', tone: 'bad' };
      if (spent(f)) return { icon: '☰', label: `Action used – options against ${f.name}`, tone: 'menu' };
      const one = direct(f), list = choicesFor(f), c = one ?? (i.fixed ? undefined : list.find((x) => x.ok));
      if (!c) return { icon: '⛔', label: `${f.name}: ${whyNot(f) || (list[0]?.why ?? 'nothing to attack with')}`, tone: 'bad' };
      return { icon: `${c.walk ? '👣' : ''}${c.icon}`, label: one ? `${c.name} → ${f.name}` : `Attack ${f.name} … (${c.name}?)`, tone: c.what.k === 'spell' ? 'spell' : 'attack', edge: c.edge, note: note(c, f) };
    }
    if (readyArea && readySpell) return { icon: '✨', label: `${readySpell.name} here`, tone: 'spell', ...(spellHurt() ? { note: spellHurt() } : {}) };
    if (!i.canMove) return null;
    const goal = { ...hexCentre(map, parseKey(k)), alt: aimFt }, r = pathTo(goal), top = climbFt(tileAt(k)?.id);
    if (!r.ok && top && !moveMode.fly && !aimFt) return { icon: '🧗', label: `${tileAt(k)!.label}: Shift + mouse wheel to climb it (up to ${top} ft)`, tone: 'menu' };
    if (!r.ok) return { icon: '⛔', label: r.error.includes('cannot be entered') ? r.error : 'No way there', tone: 'bad' };
    // APEX 2.6 – a climb or a jump on the way: say which Athletics check it takes
    const way = wayTo(goal, aimFt).mode, checks = pathChecks(map, r.path, hexAt(map, pos), way);
    if (typeof checks === 'string') return { icon: '⛔', label: checks, tone: 'bad' };
    const told = wayText(checks, moveMode.fly || moveMode.climb ? [] : pathDrops(map, r.path, hexAt(map, pos)), i.sheet ? pcAthletics(i.sheet) : undefined);
    const extra = `${'risky' in r && r.risky ? ` – ${[...new Set((r.strikes ?? []).flatMap((st) => st.names))].slice(0, 2).join(' and ') || 'an enemy'} may strike` : ''}${'rise' in way && way.rise && aimFt > top ? ` (up to ${top} ft)` : ''}${told ? ` – ${told}` : ''}`;
    const icon = checks.length ? CHECK_ICON[checks.at(-1)!.kind] : '👣';
    if (remaining === null || r.cost <= remaining + 1e-9) return { icon: lying ? '👣✋' : icon, label: lying ? `Walk ${r.cost} ft and pick up ${lying.name}${extra}` : `Move ${r.cost} ft${extra}`, tone: 'move', ...('risky' in r && r.risky ? { danger: true } : {}) };
    if (i.dash && (i.dash.action || i.dash.bonus) && r.cost <= remaining + i.dash.speedFt + 1e-9) return { icon: '💨', label: `${r.cost} ft – needs a Dash (right-click to choose)`, tone: 'dash' };
    return { icon: '👣', label: `${r.cost} ft – too far: as far as possible`, tone: 'bad' };
  };
  const onHex = (_k: string, p: { x: number; y: number }) => {
    if (!i.acting) return;
    if (jumping) { const w = leapTo(_k); if (typeof w === 'string') i.notify(`Cannot jump: ${w}`); else { void i.act({ action: 'jump', tokenId: i.tokenId, point: { x: p.x, y: p.y } }); i.setReady(null); } return; }
    if (shoving || flask) return;
    if (leaping && readySpell && i.ready?.kind === 'spell') { void i.act({ action: 'cast', tokenId: i.tokenId, spellId: readySpell.id, slotLevel: i.ready.slotLevel, point: { x: p.x, y: p.y } }); i.setReady(null); return; }
    if (readyArea && readySpell && i.ready?.kind === 'spell') { void i.act({ action: 'cast', tokenId: i.tokenId, spellId: readySpell.id, slotLevel: i.ready.slotLevel, point: p }); i.setReady(null); return; }
    const lying = !readySpell && !figAt(_k) ? itemAt(_k) : undefined;
    if (lying && feet(_k) <= 5) { void pickUp(lying.id); return; }
    if (lying && i.canMove) { void walk(p.x, p.y).then((arrived) => { if (arrived) void pickUp(lying.id); }); return; }
    // a spell in the hand and nobody there (or nobody one can see): the click was meant for a target, not for the feet
    if (readySpell) { i.notify(`Nobody you can see stands there. ${readySpell.name} stays ready – Esc puts it away.`); return; }
    // the aim height counts for flyers – and for walkers where there is something to climb (or to come down from)
    if (i.canMove) void walk(p.x, p.y, mv?.fly || climbFt(tileAt(_k)?.id) || here.alt ? (p as { alt?: number }).alt : undefined);
  };
  return {
    moveMode, wayOf, wayKey: `${i.remaining}|${threats.map((t) => `${Math.round(t.x)},${Math.round(t.y)},${t.reachFt}`).join(';')}`,
    walkTo: (x, y, alt) => { if (struckOn({ x, y, ...(alt !== undefined ? { alt } : {}) })) { i.notify('That way leaves an enemy’s reach. Right-click it again to decide.'); return Promise.resolve(false); } return walk(x, y, alt); },
    ...(i.sheet?.skills ? { stealth: { bonus: pcStealth(i.sheet), total: stealthOf({ effects: i.snapshot.self?.[i.tokenId]?.effects as never }) } } : {}),
    tokenMenu: (id) => {
      const f = figOf(id);
      if (i.acting && !i.ready && f?.kind === 'pc' && f.tokenId && f.tokenId !== i.tokenId && fallen(f.tokenId)) return helpMenu(f);
      // APEX 4.1 – something lies under the feet of the enemy: it can be taken from the hex beside it
      const under = i.acting && !i.ready && f && f.kind === 'enemy' ? itemAt(hexKey(hexAt(map, f))) : undefined;
      if (under && f) {
        const dist = distance(hexAt(map, pos), hexAt(map, f)) * 5, spot = dist > 5 && i.canMove ? approachHex(map, pos, f, 5, occupied(), i.remaining) : null, c = f.side !== 'ally' && f.condition !== 'down' && !spent(f) ? direct(f) : null;
        if (dist <= 5 || spot) return [...(c ? [{ icon: c.icon, label: c.name, edge: c.edge, note: note(c, f), run: () => doChoice(c, f) }] : []), { icon: '✋', label: `Pick up ${under.name}`, note: spot ? `walk ${spot.cost} ft` : `under ${f.name}`, run: () => { if (spot) void walk(spot.x, spot.y).then((ok) => { if (ok) void pickUp(under.id); }); else void pickUp(under.id); } }];
      }
      if (i.acting && !i.ready && f?.kind === 'enemy' && f.side !== 'ally' && f.condition !== 'down' && !spent(f)) { const c = direct(f), who = c?.walk ? struckOn(c.walk) : null; if (c && who) return riskMenu(who, `${c.name} → ${f.name}`, () => doChoice(c, f)); }
      if (!i.acting || i.ready || !f || f.kind !== 'enemy' || f.side === 'ally' || f.condition === 'down' || spent(f) || direct(f) || i.fixed) return null;
      const ok = choicesFor(f).filter((c) => c.ok);
      if (!ok.length) return null;
      return [...ok.slice(0, 6).map((c) => ({ icon: c.icon, label: c.name, edge: c.edge, note: note(c, f), run: () => doChoice(c, f), ...(i.setStandard ? { star: { on: sameStandard(c.what, i.standard), toggle: () => i.setStandard!(sameStandard(c.what, i.standard) ? null : c.what) } } : {}) })),
        { icon: '☰', label: 'All options …', run: () => i.openTargetMenu(f.id) }];
    },
    intentAt,
    pathDash: i.dash && (i.dash.action || i.dash.bonus) ? i.dash.speedFt : 0,
    menuAt: (k, p) => {
      if (!i.acting || !i.canMove || readyArea || jumping || leaping || remaining === null || figAt(k)) return null;
      const r = pathTo(p);
      if (!r.ok) return null; if (r.cost <= remaining + 1e-9) { const who = readySpell || i.ready || itemAt(k) && feet(k) <= 5 ? null : struckOn(p); return who ? riskMenu(who, `Go there anyway (${r.cost} ft)`, () => onHex(k, p)) : null; }
      const who = struckOn(p); return moveMenu(r.steps, r.cost, remaining, i.dash ?? null, (x, y) => void walk(x, y, p.alt), dashThen, p).map((m) => (who ? { ...m, tone: 'danger' as const, note: `⚔️ ${who} may strike as you leave` } : m));
    },
    reachFrom: pos,
    pathFrom: i.acting && i.canMove && !readyArea ? pos : null,
    pathBudget: i.remaining,
    lineFrom: i.acting && readyRange && readyRange > 10 && !readyArea ? pos : null,
    lineRangeFt: readyRange,
    sightFrom: i.acting && !readyArea ? pos : null,
    sightSide: 'hostile',
    areaAt: i.acting && readyArea ? (pt) => areaHexes(map, pos, pt, readyArea) : null,
    focus: i.focusKey ? { key: i.focusKey, x: pos.x, y: pos.y } : null,
    onTokenContext: (id) => {
      const f = figOf(id);
      const isMe = id === i.tokenId;
      if (!i.acting && i.ready) return;
      if (jumping) { i.notify('Choose a free hex to land on.'); return; }
      if (shoving) { if (f && f.kind === 'enemy' && f.side !== 'ally' && f.condition !== 'down') shoveNow(f); return; }
      if (flask) { if (f && !isMe) { void i.act({ action: 'useItem', tokenId: i.tokenId, itemId: flask.itemId, target: f.kind === 'pc' ? { kind: 'pc', tokenId: f.tokenId } : { kind: 'npc', id: f.id } }); i.setReady(null); } return; }
      // somebody lying on the ground is no target: the click means the hex (walk there, take the spear)
      if (!readySpell && f && (isMe ? !!itemAt(me) : f.condition === 'down')) { onHex(hexKey(hexAt(map, f)), hexCentre(map, hexAt(map, f))); return; }
      // an area spell in hand: right-clicking a creature aims the area at its hex (Fireball on the orc)
      if (readyArea && readySpell && i.ready?.kind === 'spell' && f && !isMe) {
        if (!i.acting) return;
        void i.act({ action: 'cast', tokenId: i.tokenId, spellId: readySpell.id, slotLevel: i.ready.slotLevel, point: { x: f.x, y: f.y } });
        i.setReady(null);
        return;
      }
      // a readied healing spell: the right-clicked creature is healed
      if (readySpell && i.ready?.kind === 'spell' && spellHealing(readySpell, i.ready.slotLevel || readySpell.level)) {
        const t = isMe ? { kind: 'pc', tokenId: i.tokenId } : f ? (f.kind === 'pc' ? { kind: 'pc', tokenId: f.tokenId } : { kind: 'npc', id: f.id }) : null;
        if (t) { void i.act({ action: 'cast', tokenId: i.tokenId, spellId: readySpell.id, slotLevel: i.ready.slotLevel, targets: [t] }); i.setReady(null); }
        return;
      }
      // a readied targeted spell (Bless, Scorching Ray …): collect targets
      const def = readySpell ? spellEffectOf(readySpell) : undefined;
      if (readySpell && def && !readyArea && (def.targeting === 'enemy' || def.targeting === 'ally') && i.sheet) {
        const max = spellCount(def, readySpell.level, i.ready?.kind === 'spell' ? i.ready.slotLevel || readySpell.level : readySpell.level, characterLevel(i.sheet));
        const t: SpellTarget | null = isMe ? { kind: 'pc', tokenId: i.tokenId, name: i.name } : f ? (f.kind === 'pc' ? { kind: 'pc', tokenId: f.tokenId!, name: f.name } : { kind: 'npc', id: f.id, name: f.name }) : null;
        if (!t) return;
        // a single target: cast at once (Mage Armor on an ally, Hold Person on an enemy)
        if (max === 1 && !def.projectiles && i.ready?.kind === 'spell') { void i.act({ action: 'cast', tokenId: i.tokenId, spellId: readySpell.id, slotLevel: i.ready.slotLevel, targets: [t.kind === 'pc' ? { kind: 'pc', tokenId: t.tokenId } : { kind: 'npc', id: t.id }] }); i.setReady(null); i.setSpellTargets(() => []); return; }
        i.setSpellTargets((list) => (list.length >= max ? list : [...list, t]));
        return;
      }
      // a spell on yourself (Shield, False Life, Divine Favor): right-click your own figure
      if (readySpell && i.ready?.kind === 'spell' && isMe && (def?.targeting === 'self' || /^self/i.test(readySpell.range.trim()))) { void i.act({ action: 'cast', tokenId: i.tokenId, spellId: readySpell.id, slotLevel: i.ready.slotLevel }); i.setReady(null); return; }
      // other spells on a friend (yourself, a character, an allied NPC): only when the spell isn't harmful
      const friendly = isMe || (f && (f.kind === 'pc' || f.side === 'ally'));
      if (readySpell && i.ready?.kind === 'spell' && !readyArea && friendly) {
        if (harmful(readySpell)) { i.notify(`${readySpell.name} harms its target – right-click an enemy.`); return; }
        const t = isMe ? { kind: 'pc', tokenId: i.tokenId } : f!.kind === 'pc' ? { kind: 'pc', tokenId: f!.tokenId } : { kind: 'npc', id: f!.id };
        void i.act({ action: 'cast', tokenId: i.tokenId, spellId: readySpell.id, slotLevel: i.ready.slotLevel, targets: [t] });
        i.setReady(null);
        return;
      }
      if (!f || f.kind !== 'enemy' || f.side === 'ally' || f.condition === 'down') return;
      // other readied spells (Fire Bolt, Ray of Frost …): cast at the enemy
      if (readySpell && i.ready?.kind === 'spell' && !readyArea) {
        void i.act({ action: 'cast', tokenId: i.tokenId, spellId: readySpell.id, slotLevel: i.ready.slotLevel, targets: [{ kind: 'npc', id: f.id }] });
        return;
      }
      // the default attack: attack, walking into reach first if needed
      if (readyAttack && i.ready?.kind === 'attack' && atkRange && i.acting) {
        const attackIndex = handFor(i.ready.index);
        const strike = () => i.act({ action: 'strike', attacker: { kind: 'pc', tokenId: i.tokenId }, target: { kind: 'npc', id: f.id }, attackIndex, ...(offHandNow(i.attacks[attackIndex], budgetOf(i.encounter ?? null, `pc-${i.tokenId}`)) ? { bonus: true } : {}) });
        const dist = distance(hexAt(map, pos), hexAt(map, f)) * 5;
        if (dist <= (atkRange.longRangeFt ?? atkRange.rangeFt ?? atkRange.reachFt)) { void strike(); return; }
        if (atkRange.rangeFt) { i.notify(`${f.name} is ${dist} ft away – beyond ${readyAttack.name}'s range.`); return; }
        const spot = i.canMove ? approachHex(map, pos, f, atkRange.reachFt, occupied(), i.remaining) : null;
        if (!spot) { i.notify(`${f.name} cannot be reached with the movement left this turn.`); return; }
        void walk(spot.x, spot.y).then((arrived) => { if (arrived) void strike(); });
        return;
      }
      const c = i.acting && !spent(f) ? direct(f) : null;
      if (c) { doChoice(c, f); return; }
      if (i.fixed && i.acting && spent(f)) { blink('action'); return; }
      if (i.fixed && i.acting) { i.notify(`${f.name}: ${whyNot(f) || 'choose how you want to fight'}.`); return; }
      i.openTargetMenu(f.id);
    },
    onHexContext: onHex,
  };
}

/** The altitude to send with a move: for flyers always, for walkers only where there is something to climb (0: down again). */
export function altFor(map: Parameters<typeof tileLookup>[0] & Parameters<typeof hexAt>[0], x: number, y: number, alt: number | undefined, flies: boolean): { alt?: number } {
  return typeof alt === 'number' && (flies || alt === 0 || climbFt(tileLookup(map)(hexKey(hexAt(map, { x, y })))?.id) > 0) ? { alt } : {};
}
