import { powersOf } from '../game/gearSheet.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { burnMeanwhile } from './sceneThings.js';
import { parseMap, regionMilesPerHour, type MapNode } from '../campaign/maps.js';
import { afterMove, tense } from './alertness.js';
import { movementCost, snappedPoint } from '../campaign/sceneMovement.js';
import type { AuthUser, Repo } from './repo.js';
import { noticeGoodies } from './goodies.js';
import { carriedLights, clockFor, hexKeyAt, movementFor, sceneSpeed, sheetOf, gearOf, visionFor } from './sceneLocal.js';
import { enemiesOf, logCombat } from '../game/sceneCombat.js';
import { pcAthletics } from '../game/perception.js';
import { sceneContext } from './sceneRuntime.js';
import { fallDamage, hazardHarm, pausedMoveOf, planAltitude, planInterruption, pauseText, registerInterruption, rollPathChecks, floorMove, type FloorMove } from './sceneTurns.js';
import { STOREY_FT, cutAt, floorUnder } from '../campaign/storeys.js';
import { HAZARD, heightLookup, hexAt, hexMovementCost, walkWay, pathChecks, pathDrops } from '../campaign/hexScene.js';
import { hexKey, parseKey, type HexKey } from '../game/hex.js';
import { jumpPlan } from '../campaign/jumping.js';
import { findBeast } from '../game/beastCatalog.js';
import { effectsOf } from '../game/combatEffects.js';
import { altitudeOf, flightCost, pcSpeeds, setAltitude } from '../game/altitude.js';
import type { SceneResult } from './scenes.js';
export interface SceneTokenPosition { tokenId: string; x: number; y: number; version: number; tacticalSpent: number; regionSpent: number }
export interface MotionSnapshot { tokens: SceneTokenPosition[]; round: number; hour: number; known: MapNode[]; budgets: Record<string, { tacticalSpent: number; regionSpent: number }> }
/** Scene-local motion (schema 7): budget per scene and epoch (turn / free / day), explored hexes. */
export interface LedgerPosition { tokenId: string; x: number; y: number; version: number; epoch: string | null; spent: number }
export interface LocalMotionSnapshot { tokens: LedgerPosition[]; known: MapNode[]; seen: string[] }
export interface SceneMotion {
  snapshot(campaignId: string, sceneId: string, userId: string, tokenIds: string[]): Promise<MotionSnapshot>;
  /** `placesOnly`: only the figures are asked for, not what this user has seen (then the answer may leave that out). */
  localSnapshot(campaignId: string, sceneId: string, userId: string, tokenIds: string[], placesOnly?: boolean): Promise<LocalMotionSnapshot>;
  /** Merge hexes into a player's remembered view of a scene (no movement). */
  rememberVision(campaignId: string, sceneId: string, userId: string, seen: string[]): Promise<void>;
  localWrite(user: AuthUser, input: Record<string, unknown>, cost: number, allowance: number, epoch: string, discovered: MapNode[], seen: string[]): Promise<{ ok: boolean; error?: string }>;
  write(user: AuthUser, input: Record<string, unknown>, cost: number, discovered: MapNode[]): Promise<{ ok: boolean; error?: string }>;
  advance(user: AuthUser, interval: 'round' | 'hour', expected: number, requestId: string): Promise<{ ok: boolean; error?: string }>;
}
export async function motionRequest(user: AuthUser, method: string, body: unknown, repo: Repo, query: Record<string, string | undefined> = {}): Promise<SceneResult> {
  if (!repo.sceneMotion || !repo.sceneRuntime) return { status: 503, body: { error: 'Scene movement unavailable.' } };
  if (method === 'GET') {
    if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM can inspect scene token placement.' } };
    if (!query.sceneId || !/^[0-9a-f-]{36}$/i.test(query.sceneId) || !query.tokenId || query.tokenId.length > 64) return { status: 400, body: { error: 'Invalid scene or token.' } };
    const s = await repo.sceneRuntime.scene(user.campaignId, query.sceneId);
    const stored = await repo.loadState(user.campaignId);
    if (!s || !stored?.state.tokens[query.tokenId]) return { status: 404, body: { error: 'Scene or token unavailable.' } };
    return { status: 200, body: await repo.sceneMotion.snapshot(user.campaignId, s.id, user.id, [query.tokenId]) };
  }
  if (method !== 'POST') return { status: 405, body: { error: 'Method not allowed.' } };
  const v = body as Record<string, unknown> | null;
  const uuid = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x);
  if (!v || !uuid(v.requestId)) return { status: 400, body: { error: 'Invalid movement request.' } };
  if (v.action === 'advance') {
    if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM can advance the movement interval.' } };
    if (!['round', 'hour'].includes(v.interval as string) || !Number.isSafeInteger(v.expected) || (v.expected as number) < 0) return { status: 400, body: { error: 'Invalid interval.' } };
    const result = await repo.sceneMotion.advance(user, v.interval as 'round' | 'hour', v.expected as number, v.requestId);
    return { status: result.ok ? 200 : 409, body: result };
  }
  if (!['move', 'place'].includes(v.action as string) || !uuid(v.sceneId) || typeof v.tokenId !== 'string' || v.tokenId.length > 64 || typeof v.x !== 'number' || typeof v.y !== 'number' || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isSafeInteger(v.sceneRevision) || !Number.isSafeInteger(v.assignmentRevision) || !Number.isSafeInteger(v.tokenVersion) || (v.tokenVersion as number) < 0 || !Number.isSafeInteger(v.epoch) || (v.epoch as number) < 0) return { status: 400, body: { error: 'Invalid movement coordinates or revision.' } };
  return performMove(user, repo, v as MoveInput, []);
}

/**
 * Moves (or places) a character. Battle maps in initiative: the move follows the cheapest path and stops where it
 * leaves a hostile's reach until the opportunity attack is decided (it continues afterwards, see sceneTurns.ts).
 */
type MoveInput = Record<string, unknown> & { action: string; sceneId: string; tokenId: string; x: number; y: number; requestId: string };
async function performMove(user: AuthUser, repo: Repo, v: MoveInput, declined: string[], internal = false): Promise<SceneResult> {
  if (!repo.sceneMotion || !repo.sceneRuntime) return { status: 503, body: { error: 'Scene movement unavailable.' } };
  if (v.action === 'place' && user.role !== 'gm') return { status: 403, body: { error: 'Only the GM can place tokens.' } };
  if (user.role !== 'gm' && !user.tokenIds.includes(v.tokenId)) return { status: 403, body: { error: 'This is not your character.' } };
  const [scene, state] = await Promise.all([repo.sceneRuntime.scene(user.campaignId, v.sceneId), repo.loadState(user.campaignId)]);
  const token = state?.state.tokens[v.tokenId];
  if (!token || !scene || scene.is_legacy_arena || scene.archived || scene.is_draft) return { status: 404, body: { error: 'Token or scene unavailable.' } };
  if (!internal && !v.caughtUp && v.action === 'move' && Object.keys(state!.state.sceneThings?.[scene.id]?.fire ?? {}).length && Date.now() - state!.state.sceneThings![scene.id].at >= 6000 && !activeEncounter(state!.state, scene.id)) { await burnMeanwhile(user, repo, scene, state!.state); return performMove(user, repo, { ...v, caughtUp: true }, declined, internal); }
  const full = parseMap(scene.published_metadata); let map = full;
  if (!full || !map || !['battle', 'region'].includes(scene.category)) return { status: 400, body: { error: 'This scene uses GM navigation or route travel.' } };
  const assignment = await repo.sceneRuntime.assignment(user.campaignId, user.id);
  if (!internal && user.role !== 'gm' && (!assignment || assignment.scene_id !== scene.id || assignment.revision !== v.assignmentRevision)) return { status: 409, body: { error: 'Scene assignment changed.' } };
  // Scene-local budgets (schema 7): per scene and per turn / free / day – nothing is shared with the Arena.
  const ctx = await sceneContext(repo, user.campaignId, state!.state);
  const local = await repo.sceneMotion.localSnapshot(user.campaignId, scene.id, user.id, [token.id]);
  const old = local.tokens.find(p => p.tokenId === token.id);
  const ownerAssignment = user.role === 'gm' ? await ownerAssignmentOf(repo, user.campaignId, token.id) : assignment;
  const pcs = ctx.pcs ? await ctx.pcs(scene.id, map) : [];
  const start = old ?? pcs.find(p => p.tokenId === token.id) ?? { x: ownerAssignment?.spawn_x ?? 0, y: ownerAssignment?.spawn_y ?? 0 };
  const to = snappedPoint(map, { x: v.x, y: v.y });
  // APEX 1.9: flying (altitude above the destination's ground) and climbing on battle maps
  const actor = `pc-${token.id}`;
  const sheet = await sheetOf(ctx, token.id);
  const battleHex = scene.category === 'battle' && !!map.hex;
  const beast = sheet.wildShape ? findBeast(state!.state.customBeasts, sheet.wildShape.formId) : undefined;
  const speeds = battleHex ? pcSpeeds(sheet, beast ?? null, effectsOf(state!.state, scene.id, actor), { ...powersOf(token), walk: sceneSpeed(state!.state, token.id, sheet).speedFt }) : { fly: 0, climb: 0 };
  // APEX 3.7 – the move happens on the floor the character stands on (or takes the stairs)
  const was = altitudeOf(state!.state, scene.id, actor), floor = battleHex ? v.action === 'place' && Number.isInteger(v.storey) ? placedOn(full, to, v.storey as number) : floorMove(full, start, to, was, typeof v.alt === 'number' ? v.alt : undefined, v.storey, speeds.fly > 0) : null;
  if (typeof floor === 'string') return { status: 422, body: { error: `${token.name} ${floor}` } };
  if (floor) map = floor.map;
  const air = floor ? planAltitude(map, start, to, floor.alt, floor.asked, speeds) : null;
  if (floor?.stairs && air && typeof air !== 'string') air.verticalFt = STOREY_FT;
  // APEX 3.4 – a jump is a straight line over whatever lies between
  const leap = v.jump === true && battleHex && air && typeof air !== 'string' ? jumpPlan(map, start, to, await gearOf(ctx, token.id), effectsOf(state!.state, scene.id, actor).some((e) => e.key === 'jump')) : null;
  if (typeof leap === 'string') return { status: 422, body: { error: `${token.name} ${leap}` } };
  if (leap && air && typeof air !== 'string') { air.mode = { fly: true }; air.verticalFt = 0; air.to = 0; }
  if (typeof air === 'string') return { status: 422, body: { error: `${token.name} ${air}` } };
  // APEX 4.1 – whoever lies on the ground crawls: twice the way
  if (air && typeof air !== 'string' && v.action === 'move' && !leap && effectsOf(state!.state, scene.id, actor).some((e) => e.key === 'prone')) air.mode = { ...air.mode, fly: undefined, crawl: true };
  if (air && typeof air !== 'string' && powersOf(token).surefoot) air.mode = { ...air.mode, sure: true };
  const endAltWanted = air?.to ?? 0, absAlt = (p: { x: number; y: number }, a: number) => floor ? floor.abs(p, a) : a;
  // Two figures never share a spot (battle and region hex maps) – flyers may be above or below another creature.
  if (map.hex) {
    const target = hexKeyAt(map, to);
    const altOf = (a: string) => altitudeOf(state!.state, scene.id, a);
    const occupied = pcs.some(p => p.tokenId !== token.id && hexKeyAt(map, p) === target && altOf(`pc-${p.tokenId}`) === absAlt(to, endAltWanted)) || enemiesOf(state!.state, scene.id).some(e => !e.defeated && hexKeyAt(map, e) === target && altOf(`npc-${e.id}`) === absAlt(to, endAltWanted));
    if (occupied) return { status: 409, body: { error: 'Another figure is at that spot.' } };
  }
  // APEX 4.7 – the figure takes the way its player has seen, as long as the ground really allows it; else the cheapest one
  const mode = air?.mode, seenWay = v.action === 'move' && battleHex && !leap && !floor?.stairs && Array.isArray(v.way) && v.way.length > 0 && v.way.length <= 400 && v.way.every((k) => typeof k === 'string' && /^-?\d{1,3},-?\d{1,3}$/.test(k)) ? (v.way as string[]).map((k) => parseKey(k as HexKey)) : null;
  const planned = seenWay && hexKey(seenWay.at(-1)!) === hexKeyAt(map, to) ? walkWay(map, start, seenWay, mode) : null;
  const route = () => planned ?? hexMovementCost(map!, start, to, mode);
  const checked = battleHex && air
    ? (() => { const r = v.action === 'place' ? hexMovementCost(map, to, to, air.mode) : route(); return r.ok ? { ok: true as const, cost: v.action === 'place' ? r.cost : air.mode.fly ? flightCost(r.cost, air.verticalFt) : r.cost + air.verticalFt } : r; })()
    : movementCost(map, v.action === 'place' ? to : start, to);
  if (!checked.ok) return { status: 422, body: { error: checked.error } };
  if (v.action === 'move' && !internal && pausedMoveOf(state!.state, scene.id, { kind: 'pc', tokenId: token.id })) return { status: 409, body: { error: 'Movement is paused for a reaction – wait for the decision.' } };
  const category = scene.category as 'battle' | 'region';
  const mv0 = movementFor(state!.state, scene.id, category, token.id, user.role === 'gm', sheet, local);
  // in the air the flying speed is the budget (feet already spent count against it)
  const mv = air?.mode.fly && mv0.flyAllowance !== undefined ? { ...mv0, allowance: mv0.flyAllowance } : mv0;
  if (v.action === 'move') {
    if (!mv.canMove) return { status: 409, body: { error: mv.reason ?? 'You cannot move right now.' } };
    if (mv.spent + checked.cost > mv.allowance + 1e-9) {
      const left = Math.max(0, mv.allowance - mv.spent);
      return { status: 422, body: { error: `Only ${Math.round(left * 100) / 100} ${mv.unit} of movement left ${mv.mode === 'turn' ? 'this turn' : 'today'}.` } };
    }
  }
  // Opportunity attacks: stop on the last hex inside a hostile's reach until the reaction is decided.
  let dest = to;
  let cost = v.action === 'place' ? 0 : checked.cost;
  let stop: Awaited<ReturnType<typeof planInterruption>> = null;
  // APEX 2.6 – Athletics on the way: climbing a cliff without a climbing speed, jumping over lava / a pit / deep water
  let athletics: ReturnType<typeof rollPathChecks> = { stop: null, lines: [] };
  if (v.action === 'move' && category === 'battle' && map.hex) {
    const path = route();
    if (path.ok) {
      const g = heightLookup(map);
      const z = (p: { x: number; y: number }, alt: number) => g(hexKeyAt(map, p)) * 5 + alt;
      const points = [{ x: start.x, y: start.y, z: z(start, air?.from ?? 0) }, ...path.steps.map((p, i) => ({ ...p, z: z(p, air?.mode.fly || i === path.steps.length - 1 ? endAltWanted : 0) }))];
      stop = floor?.stairs ? null : await planInterruption(repo, user.campaignId, scene.id, full, { kind: 'pc', tokenId: token.id }, points, declined);
      // not the way that was agreed to: in a fight nobody walks another one, and nobody strikes at somebody who meant to go round
      if (!internal && seenWay && !planned && activeEncounter(state!.state, scene.id)) return { status: 409, body: { error: 'The way you chose is no longer open. Look again.' } };
      if (!internal && stop?.kind === 'opportunity' && seenWay && v.careful === true && !stop.reactors.every((r) => r.kind === 'npc' && effectsOf(state!.state, scene.id, `npc-${r.id}`).some((e) => e.key === 'hidden'))) return { status: 409, body: { error: 'The way you chose is no longer open, and any other one leaves an enemy’s reach. Look again.' } };
      if (stop) { dest = points[stop.stop]; cost = stop.last ? checked.cost : stop.stop === 0 ? 0 : path.steps[stop.stop - 1].cost; }
      if (leap?.dc) {
        athletics = rollPathChecks([{ at: leap.edge, kind: 'jump', dc: leap.dc, ft: leap.ft, ...(leap.tile ? { tile: leap.tile } : {}) }], pcAthletics(await gearOf(ctx, token.id)), token.name, stop ? stop.stop : Infinity);
        if (athletics.stop !== null) { stop = null; const n = path.steps.length, k = leap.tile ? (HAZARD.test(leap.tile) ? Math.min(n, leap.edge + 1) : leap.edge) : Math.max(0, n - 1); if (!leap.tile || !HAZARD.test(leap.tile)) delete athletics.fell; athletics.stop = k; dest = points[k]; cost = k === 0 ? 0 : path.steps[k - 1].cost; }
      }
      if (air && !air.mode.fly) {
        const checks = pathChecks(map, path.path, hexAt(map, start), air.mode);
        if (typeof checks === 'string') return { status: 422, body: { error: checks } };
        athletics = rollPathChecks(checks, pcAthletics(await gearOf(ctx, token.id)), token.name, stop ? stop.stop : Infinity);
        if (athletics.stop !== null) { stop = null; dest = points[athletics.stop]; cost = athletics.stop === 0 ? 0 : path.steps[athletics.stop - 1].cost; }
      }
    }
  }
  // Exploration: hexes the character sees from start and destination are remembered for its player.
  const clock = clockFor(state!.state, scene.id);
  const seen = map.hex ? [...await visionFor(ctx, full, clock, [{ tokenId: token.id, ...start, altFt: was }, { tokenId: token.id, ...dest, altFt: absAlt(dest, stop || athletics.stop !== null ? 0 : endAltWanted) }], carriedLights(state!.state, scene.id, pcs.map(p => (p.tokenId === token.id ? { ...p, ...to } : p))), scene.id)] : [];
  const seenSet = new Set(seen), above = seen.filter((k) => k.includes('^'));
  const observed = map.nodes.filter(n => n.kind !== 'spawn' && (n.visible || (n.discoverable && (map.hex ? seenSet.has(hexKeyAt(map, n)) : Math.hypot(n.x - to.x, n.y - to.y) <= (token.visionRadius + token.visionBonus) * map.cell)))).map(n => ({ ...n, targetScene: null, discoverable: false }));
  const input = { action: v.action, sceneId: scene.id, /* APEX 3.6: a door that was opened or a tree that burns changes the map under the player – the way was checked on the new one */ sceneRevision: v.action === 'move' && state!.state.sceneThings?.[scene.id] ? scene.revision : v.sceneRevision, tokenId: token.id, tokenVersion: v.tokenVersion, assignmentRevision: v.assignmentRevision, epoch: v.epoch, x: dest.x, y: dest.y, requestId: v.requestId };
  const result = stop && cost === 0 ? { ok: true } : await repo.sceneMotion.localWrite(user, input, cost, mv.allowance, mv.epoch, observed, seen.filter((k) => !k.includes('^')));
  // the new altitude (taking off, climbing, landing) – a stop for an opportunity attack keeps the old one at the start
  const endAlt = stop && cost === 0 ? air?.from ?? 0 : (stop && !stop.last && !air?.mode.fly) || athletics.stop !== null ? 0 : endAltWanted;
  const landed = absAlt(stop && cost === 0 ? start : dest, endAlt), old2 = state!.state.sceneUpper?.[scene.id] ?? [], fresh = above.filter((k) => !old2.includes(k));
  if (result.ok && fresh.length) await mutateState(user, repo, (s) => ({ ...s, sceneUpper: { ...s.sceneUpper, [scene.id]: [...new Set([...(s.sceneUpper?.[scene.id] ?? []), ...fresh])].slice(-3000) } }));
  if (result.ok && battleHex && landed !== was) await mutateState(user, repo, (s) => { const st = structuredClone(s); setAltitude(st, scene.id, actor, landed, speeds.fly && endAlt ? (speeds as { flySource?: 'speed' | 'spell' }).flySource : undefined, floor ? floor.abs(stop && cost === 0 ? start : dest, 0) : 0); return st; });
  if (result.ok && stop) {
    const pause = stop;
    await mutateState(user, repo, (s) => registerInterruption(s, scene.id, { kind: 'pc', tokenId: token.id }, token.name, dest, to, pause, declined, planned?.path.slice(pause.stop).map(hexKey)));
  }
  // APEX 2.0: jumping down cliffs on the walked part of the path (falling damage from 10 ft, prone)
  let jumped = '';
  if (result.ok && battleHex && v.action === 'move' && air && !air.mode.fly && !air.mode.climb) {
    const walked = route();
    if (walked.ok) for (const ft of pathDrops(map, athletics.stop !== null ? walked.path.slice(0, athletics.stop) : stop ? walked.path.slice(0, stop.stop) : walked.path, hexAt(map, start))) jumped += ' ' + await fallDamage(user, repo, scene.id, { kind: 'pc', tokenId: token.id }, ft, 'jumps down a cliff');
  }
  if (result.ok && athletics.lines.length) await mutateState(user, repo, (s) => { const st = structuredClone(s); for (const l of athletics.lines) logCombat(st, scene.id, l); return st; });
  const fell = result.ok && athletics.fell ? ' ' + await hazardHarm(user, repo, scene.id, { kind: 'pc', tokenId: token.id }, athletics.fell) : '';
  // APEX 3.3 – outside initiative the enemies look and listen (and the character hears them)
  let alarm = '';
  if (result.ok && category === 'battle' && map.hex && (v.action === 'move' || v.action === 'place') && !stop && tense(state!.state, scene.id)) {
    const walked = v.action === 'move' ? route() : null;
    alarm = await afterMove(user, repo, scene, full, { kind: 'pc', id: token.id }, walked?.ok ? (athletics.stop !== null ? walked.path.slice(0, Math.max(1, athletics.stop)) : walked.path) : [hexAt(map, dest)]);
  }
  // APEX 3.9 – whoever walks past a secret may notice it
  let noticed = '';
  if (result.ok && category === 'battle' && full.hex && (v.action === 'move' || v.action === 'place') && full.nodes.some((n) => n.kind === 'goodie')) { const way = v.action === 'move' ? (planned && dest === to ? planned : hexMovementCost(map, start, dest, air?.mode)) : null; noticed = await noticeGoodies(user, repo, scene, full, state!.state, token.id, way?.ok ? way.path : [hexAt(map, dest)]).catch(() => ''); }
  const slipped = result.ok && athletics.slip ? ' ' + await fallDamage(user, repo, scene.id, { kind: 'pc', tokenId: token.id }, athletics.slip, 'slips while climbing') : '';
  const checksText = athletics.lines.length ? ` ${athletics.lines.join(' ')}${fell}${slipped}` : '';
  const message = stop ? `${pauseText(token.name, stop)}${stop.last ? '' : ' The move continues after the decision.'}${checksText}` : jumped || checksText || alarm || noticed ? `Movement saved.${checksText}${jumped}${noticed ? ` ${noticed}` : ''}${alarm ? ` ${alarm}` : ''}` : undefined;
  return { status: result.ok ? 200 : 409, body: { ...result, ...(message ? { message, ...(stop ? { paused: true } : {}) } : {}), ...(result.ok ? { position: dest, spent: mv.spent + cost, allowance: mv.allowance, hourlyMilesAtBaseSpeed: scene.category === 'region' ? regionMilesPerHour(token.speedFt ?? 30) : undefined } : {}) } };
}

/** The GM (or a push) puts somebody straight onto a floor. */
function placedOn(full: import('../campaign/maps.js').SceneMap, to: { x: number; y: number }, storey: number): FloorMove { const s = floorUnder(full, hexKeyAt(full, to), storey); return { map: cutAt(full, s), floor: s, alt: 0, asked: 0, abs: (p, a) => floorUnder(full, hexKeyAt(full, p), s) * STOREY_FT + a }; }
async function ownerAssignmentOf(repo: Repo, campaignId: string, tokenId: string) {
  const owner = (await repo.profiles(campaignId)).find(p => p.active && p.role === 'player' && p.tokenIds.includes(tokenId));
  return owner ? repo.sceneRuntime!.assignment(campaignId, owner.userId) : null;
}

/** Continues a character's paused move after its opportunity attacks were decided (server-initiated). */
export async function continuePcMove(user: AuthUser, repo: Repo, sceneId: string, tokenId: string, to: { x: number; y: number }, declined: string[], way?: string[]): Promise<SceneResult> {
  if (!repo.sceneMotion || !repo.sceneRuntime) return { status: 503, body: { error: 'Scene movement unavailable.' } };
  const scene = await repo.sceneRuntime.scene(user.campaignId, sceneId);
  const owner = await ownerAssignmentOf(repo, user.campaignId, tokenId);
  const local = await repo.sceneMotion.localSnapshot(user.campaignId, sceneId, user.id, [tokenId]);
  const row = local.tokens.find((t) => t.tokenId === tokenId);
  if (!scene) return { status: 404, body: { error: 'Scene unavailable.' } };
  // the GM's authority writes the continuation (the original request was checked when the move started)
  const gm: AuthUser = { ...user, role: 'gm' };
  return performMove(gm, repo, { action: 'move', requestId: crypto.randomUUID(), sceneId, tokenId, x: to.x, y: to.y, ...(way?.length ? { way } : {}), sceneRevision: scene.revision, assignmentRevision: owner?.revision ?? 0, tokenVersion: row?.version ?? 0, epoch: 0 }, declined, true);
}

async function mutateState(user: AuthUser, repo: Repo, fn: (s: import('../game/types.js').GameState) => import('../game/types.js').GameState) {
  for (let i = 0; i < 5; i++) {
    const stored = await repo.loadState(user.campaignId);
    if (!stored) return;
    if ((await repo.saveState(user.campaignId, fn(stored.state), stored.version, user.id)) !== null) return;
  }
}

/** Places a character on a hex without spending movement (pushed by a shove – server-initiated, APEX 2.0). */
export async function placePc(user: AuthUser, repo: Repo, sceneId: string, tokenId: string, to: { x: number; y: number }): Promise<SceneResult> {
  if (!repo.sceneMotion || !repo.sceneRuntime) return { status: 503, body: { error: 'Scene movement unavailable.' } };
  const scene = await repo.sceneRuntime.scene(user.campaignId, sceneId);
  if (!scene) return { status: 404, body: { error: 'Scene unavailable.' } };
  const owner = await ownerAssignmentOf(repo, user.campaignId, tokenId);
  const local = await repo.sceneMotion.localSnapshot(user.campaignId, sceneId, user.id, [tokenId]);
  const row = local.tokens.find((t) => t.tokenId === tokenId);
  // the server decided this step (a shove, a teleport, a step taken back): written by the GM profile, as the database asks for
  const all = await repo.profiles(user.campaignId), master = all.some((p) => p.userId === user.id && p.role === 'gm') ? null : all.find((p) => p.role === 'gm' && p.active);
  const gm: AuthUser = master ? { ...user, id: master.userId, role: 'gm', profileKey: master.key, tokenIds: [] } : { ...user, role: 'gm' };
  return performMove(gm, repo, { action: 'place', requestId: crypto.randomUUID(), sceneId, tokenId, x: to.x, y: to.y, sceneRevision: scene.revision, assignmentRevision: owner?.revision ?? 0, tokenVersion: row?.version ?? 0, epoch: 0 }, [], true);
}

/** A jump of the player's own character (rules: jumpPlan). */
export async function jumpPc(user: AuthUser, repo: Repo, sceneId: string, tokenId: string, to: { x: number; y: number }): Promise<SceneResult> {
  if (!repo.sceneMotion || !repo.sceneRuntime) return { status: 503, body: { error: 'Scene movement unavailable.' } };
  const scene = await repo.sceneRuntime.scene(user.campaignId, sceneId);
  if (!scene) return { status: 404, body: { error: 'Scene unavailable.' } };
  const owner = await ownerAssignmentOf(repo, user.campaignId, tokenId);
  const local = await repo.sceneMotion.localSnapshot(user.campaignId, sceneId, user.id, [tokenId]);
  const row = local.tokens.find((t) => t.tokenId === tokenId);
  return performMove(user, repo, { action: 'move', jump: true, requestId: crypto.randomUUID(), sceneId, tokenId, x: to.x, y: to.y, sceneRevision: scene.revision, assignmentRevision: owner?.revision ?? 0, tokenVersion: row?.version ?? 0, epoch: row?.epoch ?? 0 }, [], true);
}
