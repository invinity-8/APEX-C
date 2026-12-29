/**
 * Scene vision (server-side; players only receive what they see or have seen).
 *
 * Region maps (3 mi per hex) follow the Arena: by day 2 hexes (+1 on hills, +2 on a mountain),
 * at night 1 hex; mountains block the view behind them.
 *
 * Battle maps (5 ft per hex) follow line of sight: walls and tree trunks block sight, so a character
 * cannot see around a corner. Lighting per scene:
 *   bright – up to 120 ft;   dim – up to 60 ft;
 *   dark   – only darkvision (from the character sheet, e.g. "Darkvision 60 ft"), the adjacent hexes,
 *            and hexes lit by light markers (torches, braziers …) that the character can see.
 * Light itself is blocked by walls.
 */
import { ORIGIN, distance, hexKey, hexesInRange, parseKey, type Axial, type HexKey } from '../game/hex.js';
import { decodeTiles, heightLookup, hexAt, hexLine, tileLookup, tileSetOf } from './hexScene.js';
import type { SceneMap } from './maps.js';
import { STOREY_FT, STOREY_LEVELS, cutAt, floorKey, floorUnder, stairsBetween, storeyAt, storeysOf } from './storeys.js';
import { FOG_SIGHT_FT } from '../game/worldTime.js';

export type Lighting = 'bright' | 'dim' | 'dark';
/** Scene-local time and light – independent of the Arena's day/night. */
export interface SceneClock {
  day: number;
  phase: 'day' | 'night';
  lighting: Lighting;
  version: number;
  /** APEX 2.5 – fog limits sight to 30 ft (blindsight still works). */
  weather?: string;
  /** APEX 2.6 – rain / fog / snow on top of the sky. */
  weatherFx?: readonly string[];
}
export const defaultSceneClock = (): SceneClock => ({ day: 1, phase: 'day', lighting: 'bright', version: 0 });

export const BRIGHT_SIGHT_FT = 120;
export const DIM_SIGHT_FT = 60;
export const DEFAULT_LIGHT_FT = 30;
/** APEX 2.4 – how high (in 5-ft levels) trees and walls block sight for someone looking from the air. */
export const OBSTACLE_LEVELS = 3;

export interface Viewer {
  at: { x: number; y: number };
  /** Darkvision range in feet (0 = none). */
  darkvisionFt: number;
  /** APEX 2.4 – flying altitude in feet: sees over trees and walls, and farther in bright and dim light. */
  altFt?: number;
  /** APEX 2.5 – blindsight / tremorsense / truesight range in feet: perceives without any light. */
  blindFt?: number;
}

type Blocks = (k: HexKey) => boolean;

/** True if nothing between a and b blocks sight (two slightly offset lines: grazing a corner is allowed). */
export function lineOfSight(a: Axial, b: Axial, blocks: Blocks, height?: (k: HexKey) => number, eye = { a: 0, b: 0 }, /** APEX 3.7 – what hides behind an edge, where that differs from the height one stands at (floors of houses) */ edge = height): boolean {
  // APEX 1.8 – heights: eyes one level (5 ft) above the ground (+ flying altitude); ground higher than the line between
  // them blocks (a step of one level doesn't, a cliff or a hill top does)
  const ha = (height ? height(hexKey(a)) : 0) + 1 + eye.a, hb = (height ? height(hexKey(b)) : 0) + 1 + eye.b;
  // APEX 2.4 – from the air (an eye above the ground) a blocking tile (tree, wall) only blocks up to OBSTACLE_LEVELS
  // above its ground: a high flyer looks over the forest and walls down onto what lies behind
  const aloft = eye.a > 0 || eye.b > 0;
  const clear = (nudge: number) => {
    const line = hexLine(a, b, nudge);
    const n = line.length - 1;
    return line.slice(1, -1).every((h, i) => {
      const k = hexKey(h), g = height ? height(k) : 0, at = ha + ((hb - ha) * (i + 1)) / n;
      if (blocks(k) && (!aloft || at <= g + OBSTACLE_LEVELS)) return false;
      return !height || (edge ? edge(k) : g) <= at;
    });
  };
  return clear(1e-6) || clear(-1e-6);
}
/** The floor one stands on does not hide the street below: over a parapet or through a window one looks down. */
const overFloors = (map: Pick<SceneMap, 'hex'>, s: number, height?: (k: HexKey) => number) => height && ((k: HexKey) => height(k) - (s ? floorUnder(map, k, s) * STOREY_LEVELS : 0));
/** Sight rules of a map: blocking tiles and (when the map has them) ground heights. */
export function sightRules(map: Pick<SceneMap, 'hex'>): SightRules {
  const tiles = tileLookup(map), plain: Omit<SightRules, 'line'> = { blocks: (k) => !!tiles(k)?.blocksSight, ...(map.hex?.heights ? { height: heightLookup(map) } : {}) };
  const line: SightRules['line'] = (a, b, eye = { a: 0, b: 0 }) => {
    if (storeysOf(map)) {
      const ka = hexKey(a), kb = hexKey(b), sa = storeyAt(map, ka, eye.a * 5), sb = storeyAt(map, kb, eye.b * 5), s = Math.max(sa, sb);
      if (s) {
        // looked at from the higher floor: a ceiling hides what is below it, except up and down the stairs
        const la = floorUnder(map, ka, s), lb = floorUnder(map, kb, s); if (la !== sa || lb !== sb) return distance(a, b) <= 1 && [ka, kb].some((k) => stairsBetween(map, k, sa, sb));
        const r = sightRules(cutAt(map, s)); return lineOfSight(a, b, r.blocks, r.height, { a: Math.max(0, eye.a - la * STOREY_LEVELS), b: Math.max(0, eye.b - lb * STOREY_LEVELS) }, overFloors(map, s, r.height));
      }
    }
    return lineOfSight(a, b, plain.blocks, plain.height, eye);
  };
  return { ...plain, line };
}
export interface SightRules { blocks: Blocks; height?: (k: HexKey) => number; /** APEX 3.7 – whether two see each other, floors included; `eye` in 5-ft levels above the ground of the hex */ line: (a: Axial, b: Axial, eye?: { a: number; b: number }) => boolean }

/** Darkvision in feet from a sheet text such as "Darkvision 60 ft." (0 if absent). */
export function darkvisionFeet(text: string | undefined): number {
  const m = /darkvision\s*(\d{1,3})/i.exec(text ?? '');
  return m ? Math.min(300, Number(m[1])) : 0;
}

/** A light somewhere on the map (carried torch); light markers and glowing tiles are read from the map. */
export interface CarriedLight { x: number; y: number; ft: number }

/** Hexes the viewers can see right now. */
export function sceneVision(map: Pick<SceneMap, 'width' | 'height' | 'hex' | 'nodes'>, clock: SceneClock, viewers: Viewer[], carried: CarriedLight[] = []): Set<string> {
  const top = storeysOf(map); if (!top) return visionOn(map, clock, viewers, carried);
  // APEX 3.7 – everybody sees the world cut open at their own floor, and from outside into the floors above
  const seen = new Set<string>();
  for (const v of viewers) {
    const at = hexKey(hexAt(map, v.at)), own = storeyAt(map, at, v.altFt ?? 0);
    for (let s = own; s <= top; s++) {
      if (floorUnder(map, at, s) !== own) break; // under a ceiling
      const alt = (v.altFt ?? 0) - own * STOREY_FT; for (const k of visionOn(cutAt(map, s), clock, [{ ...v, altFt: alt > 0 ? alt : undefined }], carried, (h) => overFloors(map, s, h))) { const f = floorUnder(map, k, s); if (s === own || f === s) seen.add(floorKey(k, f)); }
    }
  }
  return seen;
}
function visionOn(map: Pick<SceneMap, 'width' | 'height' | 'hex' | 'nodes'>, clock: SceneClock, viewers: Viewer[], carried: CarriedLight[], floors: (h?: (k: HexKey) => number) => ((k: HexKey) => number) | undefined = (h) => h): Set<HexKey> {
  const seen = new Set<HexKey>();
  if (!map.hex) return seen;
  const tiles = tileLookup(map);
  const battle = tileSetOf(map.hex) === 'battle';
  const inMap = (k: HexKey) => !!tiles(k);
  const blocks: Blocks = (k) => !!tiles(k)?.blocksSight;
  const heights = map.hex.heights ? heightLookup(map) : undefined, edge = floors(heights);

  // Battle: hexes lit by light markers (each light is blocked by walls, too).
  const lit = new Set<HexKey>();
  if (battle && clock.lighting !== 'bright') {
    const sources: Array<{ at: ReturnType<typeof hexAt>; ft: number }> = [
      ...map.nodes.filter((n) => n.kind === 'light').map((n) => ({ at: hexAt(map, n), ft: n.lightFt ?? DEFAULT_LIGHT_FT })),
      ...carried.map((c) => ({ at: hexAt(map, c), ft: c.ft })),
      ...[...decodeTiles(map.hex)].filter(([, t]) => t.light).map(([k, t]) => ({ at: parseKey(k), ft: t.light! })),
    ];
    for (const { at, ft } of sources) {
      const r = Math.round(ft / 5);
      for (const h of hexesInRange(at, r)) if (inMap(hexKey(h)) && lineOfSight(at, h, blocks, heights, undefined, edge)) lit.add(hexKey(h));
    }
  }

  for (const v of viewers) {
    const at = hexAt(map, v.at);
    const own = tiles(hexKey(at));
    if (!own) continue;
    let radius: number;
    let viewBlocks = blocks;
    if (battle) {
      // darkvision: darkness like dim light, dim light like bright light (within its range); blindsight needs no light
      const sense = Math.max(v.darkvisionFt, v.blindFt ?? 0);
      radius = clock.lighting === 'bright' ? BRIGHT_SIGHT_FT / 5 : clock.lighting === 'dim' ? Math.max(DIM_SIGHT_FT, sense) / 5 : Math.max(1, Math.round(sense / 5));
      if (clock.lighting !== 'dark' && v.altFt) radius += Math.round(v.altFt / 5); // the view widens with height
      if (clock.weather === 'fog' || clock.weatherFx?.includes('fog')) radius = Math.min(radius, Math.max(FOG_SIGHT_FT, v.blindFt ?? 0) / 5);
    } else {
      const day = clock.phase === 'day';
      radius = day ? 2 + (own.id === 'hills' ? 1 : own.id === 'mountain' ? 2 : 0) : 1;
      if (own.id === 'mountain') viewBlocks = () => false; // a mountain top overlooks the ranges around it
    }
    const maxLit = battle && clock.lighting !== 'bright' ? BRIGHT_SIGHT_FT / 5 : radius;
    for (const h of hexesInRange(at, Math.max(radius, maxLit))) {
      const k = hexKey(h);
      if (!inMap(k) || seen.has(k)) continue;
      const d = distance(at, h);
      if (d > radius && !lit.has(k)) continue;
      const eye = battle && v.altFt ? { a: v.altFt / 5, b: 0 } : undefined;
      if (d <= 1 || lineOfSight(at, h, viewBlocks, battle ? heights : undefined, eye, battle ? edge : undefined)) seen.add(k);
    }
  }
  return seen;
}

/** Fog string for the player map: per hex 'v' visible, 'e' explored (remembered), '.' unknown. */
export function fogString(radius: number, visible: Set<HexKey>, explored: Set<HexKey>): string {
  return hexesInRange(ORIGIN, radius).map((h) => { const k = hexKey(h); return visible.has(k) ? 'v' : explored.has(k) ? 'e' : '.'; }).join('');
}
/** Masks the terrain string to what the player knows. */
export function maskTerrain(terrain: string, fog: string): string {
  let out = '';
  for (let i = 0; i < terrain.length; i++) out += fog[i] === '.' ? '.' : terrain[i];
  return out;
}
export const fogKeys = (radius: number, fog: string, mark: 'v' | 'e') => hexesInRange(ORIGIN, radius).filter((_, i) => fog[i] === mark).map(hexKey);
export { parseKey };
