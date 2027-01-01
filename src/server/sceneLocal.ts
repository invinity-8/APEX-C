/**
 * Scene-local view and movement rules (server only). Shared by the player snapshot, the GM focus and
 * scene movement so that what a player sees and what the server accepts always agree.
 */
import { gearSheet, powersOf } from '../game/gearSheet.js';
import { itemRulesOf } from '../game/items/rules.js';
import { npcPassivePerception } from '../game/perception.js';
import { shownLook } from '../game/gearLook.js';
import { sheetSenses } from '../game/senses.js';
import { effectiveClock } from '../game/worldTime.js';
import type { FigureLook, FigureSex } from '../game/figure.js';
import { hexAt, hexCentre, spawnSlots, tileSetOf } from '../campaign/hexScene.js';
import { CARRIED_LIGHT_FT, enemiesOf, enemyCarriesLight, npcReach, torchesOf } from '../game/sceneCombat.js';
import { fogString, maskTerrain, sceneVision, type CarriedLight, type Viewer } from '../campaign/hexVision.js';
import type { SceneMap } from '../campaign/maps.js';
import {hexKey, type HexKey, ORIGIN, hexesInRange} from '../game/hex.js';
import { characterPace } from '../game/items/pace.js';
import { emptySheet, type CharacterSheet } from '../game/sheet.js';
import { readSheet } from '../game/ownNumbers.js';
import { budgetOf, pcActor } from '../game/sceneActions.js';
import { statBlock } from '../game/bestiary.js';
import { findBeast } from '../game/beastCatalog.js';
import { effectiveSpeed, effectsOf, speedZero, type EffectMods } from '../game/combatEffects.js';
import { STOREY_FT, cutAt, floorKey, floorUnder, heightsOfHouses, storeyAt, storeysOf } from '../campaign/storeys.js';
import { altitudeOf, pcSpeeds } from '../game/altitude.js';
import { activeEncounter, clockOf, epochAllowance, movementEpoch, type MovementMode } from '../game/sceneTurns.js';
import type { GameState, SceneClockState } from '../game/types.js';
import type { LocalMotionSnapshot, MotionSnapshot } from './sceneMotion.js';

export interface SceneViewContext {
  state: GameState | null;
  loadSheet: (tokenId: string) => Promise<CharacterSheet | null>;
  /** Player characters on a scene with positions (stored, else their arrival slot). */
  pcs?: (sceneId: string, map: SceneMap) => Promise<PcPosition[]>;
}
export interface PcPosition { tokenId: string; userId: string; x: number; y: number; stored: boolean }

/** A figure a viewer may see on the map: another character or an enemy. */
export type FigureBuild = 'humanoid' | 'beast' | 'flyer' | 'undead' | 'spider';
/** Body shape of a creature for its 3D miniature (from the stat block type). */
export const buildOf = (type: string, flyFt?: number): FigureBuild => /undead/i.test(type) ? 'undead' : flyFt ? 'flyer' : /spider|insect|vermin/i.test(type) ? 'spider' : /beast|monstrosity/i.test(type) ? 'beast' : 'humanoid';
export interface SceneFigure { /** APEX 3.7 – the floor it stands on (0 = ground, absent) */ floor?: number; id: string; kind: 'pc' | 'enemy'; elite?: boolean; /** Conditions and buffs (name, key). */ effects?: Array<{ id: string; name: string; key: string; mods?: EffectMods; /** Hidden: the Stealth total. */ value?: number }>; /** APEX 2.4 – enemies: passive Perception and darkvision (sneak warnings). */ perception?: number; darkvisionFt?: number; concentration?: string; /** APEX 1.9: altitude above the ground (feet). */ alt?: number; /** APEX 2.0: size and body shape for the 3D miniature. */ size?: string; build?: FigureBuild; /** APEX 2.1: a chosen low-poly look, else the creature kind the automatic look is picked from. */ look?: FigureLook; breed?: string; creature?: { kind: string; tint?: string; variant?: 'male' | 'female' | 'young' }; /** APEX 2.8 – men, women or mixed (the creature's own choice first, then the stat block's). */ sex?: FigureSex; /** APEX 2.9 – morale others can see (fleeing, surrendered); the GM also sees the shaken. */ morale?: 'shaken' | 'broken' | 'surrendered'; /** APEX 2.9 – seed of its own look (coat, markings, face). */ seed?: string; /** NPCs: 'ally' fights with the party. */ side?: 'enemy' | 'ally'; reachFt?: number; tokenId?: string; name: string; /** APEX 3.7 – what it looks like, in words. */ looks?: string; color: string; icon?: string; x: number; y: number; condition: 'healthy' | 'bloodied' | 'down'; hp?: number; maxHp?: number; tempHp?: number; ac?: number; torch?: boolean }

/** Arrival slots for characters without a stored position (no two on the same hex). */
export function withArrivalSlots(map: SceneMap, spawn: { x: number; y: number } | null, rows: Array<{ tokenId: string; userId: string; stored?: { x: number; y: number } }>, blocked: Array<{ x: number; y: number }>): PcPosition[] {
  const taken = new Set([...rows.filter((r) => r.stored).map((r) => hexKeyAt(map, r.stored!)), ...blocked.map((b) => hexKeyAt(map, b))]);
  const free = spawn && map.hex ? spawnSlots(map, spawn).map((h) => hexCentre(map, h)).filter((p) => !taken.has(hexKeyAt(map, p))) : [];
  return [...rows].sort((a, b) => a.tokenId.localeCompare(b.tokenId)).map((r) => {
    if (r.stored) return { tokenId: r.tokenId, userId: r.userId, ...r.stored, stored: true };
    const slot = free.shift() ?? spawn ?? { x: 0, y: 0 };
    return { tokenId: r.tokenId, userId: r.userId, x: slot.x, y: slot.y, stored: false };
  });
}

/**
 * `notice`: who looks (side and best passive Perception). Hidden creatures of the OTHER side stay invisible unless
 * that passive Perception reaches their Stealth total. Without `notice` (GM full view) everything is shown.
 */
export function figuresFor(state: GameState, sceneId: string, map: SceneMap, pcs: PcPosition[], exclude: string[], visible: Set<HexKey> | null, gm: boolean, notice?: { side: 'party' | 'enemy'; passive: number }, /** APEX 3.7 – the floor the viewer looks at */ view = 0): SceneFigure[] {
  const torches = new Set(torchesOf(state, sceneId));
  const condition = (hp: number, max: number): SceneFigure['condition'] => (hp <= 0 ? 'down' : hp * 2 <= max ? 'bloodied' : 'healthy');
  const noticed = (actor: string, side: 'party' | 'enemy') => {
    if (!notice || notice.side === side) return true;
    const h = (state.sceneEffects?.[sceneId]?.[actor] ?? []).find((e) => e.key === 'hidden');
    return !h || notice.passive >= (h.value ?? 0);
  };
  // APEX 3.7 – floors: seen under the key of the floor it stands on, its altitude told from the floor the viewer sees
  const floors = storeysOf(map), floorOf = (p: { x: number; y: number }, actor: string) => (floors ? storeyAt(map, hexKeyAt(map, p), altitudeOf(state, sceneId, actor)) : 0);
  const seen = (p: { x: number; y: number }, actor: string) => !visible || visible.has(floorKey(hexKeyAt(map, p), floorOf(p, actor)));
  const fx = (actor: string, p: { x: number; y: number }) => {
    const list = (state.sceneEffects?.[sceneId]?.[actor] ?? []).map((e) => ({ id: e.id, name: e.name, key: e.key, mods: e.mods, ...(e.key === 'hidden' && typeof e.value === 'number' ? { value: e.value } : {}) }));
    const c = state.sceneConcentration?.[sceneId]?.[actor];
    const raw = altitudeOf(state, sceneId, actor), floor = floorOf(p, actor), alt = raw - (floors ? Math.min(floor, floorUnder(map, hexKeyAt(map, p), view)) * STOREY_FT : 0);
    return { ...(floor ? { floor } : {}), ...(list.length ? { effects: list } : {}), ...(c ? { concentration: c.spell } : {}), ...(alt ? { alt } : {}) };
  };
  const out: SceneFigure[] = [];
  for (const p of pcs) {
    const t = state.tokens[p.tokenId];
    if (!t || exclude.includes(p.tokenId) || !seen(p, `pc-${p.tokenId}`) || !noticed(`pc-${p.tokenId}`, 'party')) continue;
    // APEX 2.12 – the character's public 3D look travels with the figure (other players' clients do not hold its token)
    const look = shownLook(t);
    out.push({ id: `pc-${p.tokenId}`, kind: 'pc', tokenId: p.tokenId, name: t.name, color: t.color, x: p.x, y: p.y, condition: 'healthy', torch: torches.has(p.tokenId), ...(look ? { look } : {}), ...fx(`pc-${p.tokenId}`, p) });
  }
  for (const e of enemiesOf(state, sceneId)) {
    if (e.escaped || !seen(e, `npc-${e.id}`) || !noticed(`npc-${e.id}`, e.side === 'ally' ? 'party' : 'enemy')) continue;
    const block = statBlock(state, e.templateId);
    out.push({ ...fx(`npc-${e.id}`, e), id: e.id, kind: 'enemy', side: e.side ?? 'enemy', ...(e.looks ? { looks: e.looks } : {}), ...(e.elite ? { elite: true } : {}), ...(block ? { size: block.size, build: buildOf(`${block.type} ${block.name}`, e.flyFt), ...(e.look ?? block.look ? { look: e.look ?? block.look } : { breed: `${block.name} ${block.type}`.slice(0, 60), ...(block.creature ? { creature: block.creature } : {}) }) } : {}), ...((e.sex ?? block?.sex) ? { sex: e.sex ?? block?.sex } : {}), ...(e.seed ? { seed: e.seed } : {}), ...(e.morale?.surrendered ? { morale: 'surrendered' as const } : e.morale?.broken ? { morale: 'broken' as const } : gm && (e.morale?.fatigue ?? 0) > 0 ? { morale: 'shaken' as const } : {}), reachFt: npcReach(e), ...(enemyCarriesLight(e, block?.type) ? { torch: true } : {}), perception: npcPassivePerception(state, e), ...((e.darkvisionFt ?? block?.darkvisionFt) ? { darkvisionFt: e.darkvisionFt ?? block?.darkvisionFt } : {}), name: e.name, color: e.color, icon: e.icon, x: e.x, y: e.y, condition: condition(e.hp, e.maxHp), ...(gm ? { hp: e.hp, maxHp: e.maxHp, ac: e.ac, ...(e.tempHp ? { tempHp: e.tempHp } : {}) } : {}) });
  }
  return out;
}

/** Carried lights of the characters on the scene. */
/** Carried lights on the scene: characters' torches and (APEX 2.6) NPCs carrying a light. */
export const carriedLights = (state: GameState, sceneId: string, pcs: PcPosition[]) => { const on = new Set(torchesOf(state, sceneId)); return [...pcs.filter((p) => on.has(p.tokenId)).map((p) => ({ x: p.x, y: p.y, ft: CARRIED_LIGHT_FT })), ...enemiesOf(state, sceneId).filter((e) => enemyCarriesLight(e, statBlock(state, e.templateId)?.type)).map((e) => ({ x: e.x, y: e.y, ft: CARRIED_LIGHT_FT }))]; };

export interface ViewerMovement {
  tokenId: string;
  mode: MovementMode;
  epoch: string;
  canMove: boolean;
  reason?: string;
  /** Allowed this turn/day in feet (battle) or miles (region); unlimited outside initiative. */
  allowance: number;
  spent: number;
  unit: 'feet' | 'miles';
  dashed?: boolean;
  /** APEX 1.9 – flying / climbing speed (ft), current altitude, and the allowance while flying. */
  fly?: number;
  climb?: number;
  alt?: number;
  flyAllowance?: number;
}

export const sheetOf = async (ctx: SceneViewContext, tokenId: string) => (await ctx.loadSheet(tokenId)) ?? emptySheet();
/** APEX 3.4 – the sheet with everything the worn gear adds (for rolling, never for saving). */
export const gearOf = async (ctx: SceneViewContext, tokenId: string) => gearSheet(await sheetOf(ctx, tokenId), ctx.state?.tokens[tokenId], ctx.state ? itemRulesOf(ctx.state) : undefined);

/** Darkvision from the character sheet ("Vision / senses": "Darkvision 60 ft."). */
export function sheetDarkvision(sheet: CharacterSheet): number {
  return sheetSenses(sheet).darkvisionFt;
}

/** Character speed for scene movement: sheet and worn items only – the Arena's sneaking and MP do not apply. */
export function sceneSpeed(state: GameState, tokenId: string, sheet: CharacterSheet): { speedFt: number } {
  const token = state.tokens[tokenId];
  if (!token) return { speedFt: 0 };
  const load = characterPace(state, token, sheet);
  // Wild Shape: the beast's walking speed (equipment merged into the form)
  const beast = sheet.wildShape ? findBeast(state.customBeasts, sheet.wildShape.formId) : undefined;
  if (beast) return { speedFt: beast.speed.walk };
  return { speedFt: load.speedFt };
}

/** Flying and climbing of a character on a scene (speeds, altitude, the allowance while flying). */
export function flightOf(state: GameState, sceneId: string, tokenId: string, sheet: CharacterSheet, mode: MovementMode): Pick<ViewerMovement, 'fly' | 'climb' | 'alt' | 'flyAllowance'> {
  const beast = sheet.wildShape ? findBeast(state.customBeasts, sheet.wildShape.formId) : undefined;
  const sp = pcSpeeds(sheet, beast ?? null, effectsOf(state, sceneId, pcActor(tokenId)), { ...powersOf(state.tokens[tokenId]), walk: sceneSpeed(state, tokenId, sheet).speedFt });
  const alt = altitudeOf(state, sceneId, pcActor(tokenId));
  if (!sp.fly && !sp.climb && !alt) return {};
  const dash = mode === 'turn' && budgetOf(activeEncounter(state, sceneId), pcActor(tokenId)).dash ? 2 : 1;
  return { ...(sp.fly ? { fly: sp.fly, flyAllowance: speedZero(state, sceneId, pcActor(tokenId)) ? 0 : epochAllowance(mode, effectiveSpeed(state, sceneId, pcActor(tokenId), sp.fly)) * dash } : {}), ...(sp.climb ? { climb: sp.climb } : {}), ...(alt ? { alt } : {}) };
}

export function movementFor(state: GameState, sceneId: string, category: 'battle' | 'region', tokenId: string, gm: boolean, sheet: CharacterSheet, local: LocalMotionSnapshot): ViewerMovement {
  const e = movementEpoch(state, sceneId, category, tokenId, gm);
  const { speedFt } = sceneSpeed(state, tokenId, sheet);
  const row = local.tokens.find((t) => t.tokenId === tokenId);
  return {
    tokenId,
    mode: e.mode,
    epoch: e.epoch,
    canMove: e.canMove,
    reason: e.reason,
    // Dash: extra movement equal to the speed for this turn
    // grappled / restrained / paralyzed …: speed 0
    allowance: speedZero(state, sceneId, pcActor(tokenId)) ? 0 : (e.mode === 'turn' && budgetOf(activeEncounter(state, sceneId), pcActor(tokenId)).stood ? -Math.floor(effectiveSpeed(state, sceneId, pcActor(tokenId), speedFt) / 10) * 5 : 0) + epochAllowance(e.mode, e.mode === 'turn' ? effectiveSpeed(state, sceneId, pcActor(tokenId), speedFt) : speedFt) * (e.mode === 'turn' && budgetOf(activeEncounter(state, sceneId), pcActor(tokenId)).dash ? 2 : 1) + (e.mode === 'turn' ? budgetOf(activeEncounter(state, sceneId), pcActor(tokenId)).refund ?? 0 : 0),
    dashed: e.mode === 'turn' && !!budgetOf(activeEncounter(state, sceneId), pcActor(tokenId)).dash,
    ...flightOf(state, sceneId, tokenId, sheet, e.mode),
    spent: row && row.epoch === e.epoch ? row.spent : 0,
    unit: category === 'battle' ? 'feet' : 'miles',
  };
}

/** Old (campaign-wide) motion shape kept for the UI: positions and known markers. */
export function motionShape(local: LocalMotionSnapshot, state: GameState | null, sceneId: string): MotionSnapshot {
  return {
    tokens: local.tokens.map((t) => ({ tokenId: t.tokenId, x: t.x, y: t.y, version: t.version, tacticalSpent: 0, regionSpent: 0 })),
    round: state ? (activeEncounter(state, sceneId)?.round ?? 0) : 0,
    hour: 0,
    known: local.known,
    budgets: {},
  };
}

/** Vision of the given characters (positions from the ledger, else the assignment spawn). */
export async function visionFor(ctx: SceneViewContext, map: SceneMap, clock: SceneClockState, positions: Array<{ tokenId: string; x: number; y: number; altFt?: number }>, carried: CarriedLight[] = [], sceneId?: string): Promise<Set<HexKey>> {
  const viewers: Viewer[] = [];
  for (const p of positions) {
    const altFt = p.altFt !== undefined ? p.altFt : sceneId && ctx.state ? altitudeOf(ctx.state, sceneId, `pc-${p.tokenId}`) : 0;
    const sheet = await sheetOf(ctx, p.tokenId);
    const form = sheet.wildShape ? findBeast(ctx.state?.customBeasts, sheet.wildShape.formId)?.senses : undefined;
    const s = sheetSenses(sheet, form);
    viewers.push({ at: p, darkvisionFt: s.darkvisionFt + (powersOf(ctx.state?.tokens[p.tokenId]).darkvision ?? 0), ...(s.blindFt ? { blindFt: s.blindFt } : {}), ...(altFt ? { altFt } : {}) });
  }
  // everybody on a scene looks with the same eyes of the party: the same question is asked once per player and change
  const key = JSON.stringify([map.width, map.height, map.hex, map.nodes.filter((n) => n.kind === 'light'), clock, viewers.map((v) => JSON.stringify({ ...v, at: [v.at.x, v.at.y] })).sort(), carried]);
  let seen = SIGHT.get(key); if (seen) SIGHT.delete(key); else seen = sceneVision(map, clock, viewers, carried);
  SIGHT.set(key, seen); if (SIGHT.size > 32) SIGHT.delete(SIGHT.keys().next().value!);
  return new Set(seen);
}
/** The newest answers of visionFor, by everything they depend on. */
const SIGHT = new Map<string, Set<HexKey>>();

/** APEX 3.9 – whose eyes the party has: every character on the scene that is awake, plus the viewer's own. */
export function partyEyes<T extends { tokenId: string; x: number; y: number }>(state: GameState, sceneId: string, pcs: PcPosition[], own: T[]): Array<{ tokenId: string; x: number; y: number }> {
  const out = (id: string) => !!state.sceneDying?.[sceneId]?.[id] || (state.sceneEffects?.[sceneId]?.[`pc-${id}`] ?? []).some((e) => e.key === 'unconscious' || e.key === 'blinded');
  const awake = pcs.filter((p) => !out(p.tokenId)), all = [...own.filter((p) => !out(p.tokenId)), ...awake.filter((p) => !own.some((o) => o.tokenId === p.tokenId))];
  return all.length ? all : own;
}

/** Player map: terrain masked to visible + remembered hexes, and the fog string for the renderer. */
export function fogMap(source: SceneMap, visible: Set<HexKey>, seen: string[], view = 0): { hex: NonNullable<SceneMap['hex']>; fog: string } | null {
  const full = source, tall = storeysOf(full) ? heightsOfHouses(full.hex!) : undefined, floors = !!tall, map = floors ? cutAt(full, view) : full;
  if (!map.hex) return null;
  const explored = new Set<HexKey>([...seen, ...visible]);
  const own = (k: HexKey) => floorKey(k, floorUnder(full, k, view)), on = (l: Set<HexKey>) => (floors ? new Set(hexesInRange(ORIGIN, map.hex!.radius).map(hexKey).filter((k) => l.has(own(k)))) : l);
  const fog = fogString(map.hex!.radius, on(visible), on(explored));
  const heights = map.hex.heights ? map.hex.heights.split('').map((c, i) => (fog[i] === '.' ? '0' : c)).join('') : undefined; // unknown hexes reveal no relief
  const fine = map.hex.fine ? map.hex.fine.split('').map((c, i) => (fog[i] === '.' ? '0' : c)).join('') : undefined;
  const turns = map.hex.turns ? map.hex.turns.split('').map((c, i) => (fog[i] === '.' ? '.' : c)).join('') : undefined;
  return { hex: { ...map.hex, terrain: maskTerrain(map.hex.terrain, fog), ...(tall ? { tall: tall.split('').map((c, i) => (fog[i] === '.' ? '0' : c)).join('') } : {}), ...(turns ? { turns } : {}), ...(heights ? { heights } : {}), ...(fine ? { fine } : {}) }, fog };
}

/** APEX 2.5 – the scene clock as the rules see it now (lighting follows the world time unless set by hand). */
export const clockFor = (state: GameState | null, sceneId: string) => effectiveClock(state ?? {}, clockOf(state ?? {}, sceneId));
export const isHexBattle = (map: SceneMap) => tileSetOf(map.hex) === 'battle';
export const hexKeyAt = (map: SceneMap, p: { x: number; y: number }) => hexKey(hexAt(map, p));
export const parseStoredSheet = (data: unknown) => { const p = readSheet(data ?? emptySheet()); return p.ok ? p.sheet : emptySheet(); };
