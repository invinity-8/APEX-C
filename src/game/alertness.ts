/**
 * APEX 3.3 – before the fight: who hears whom, and when it comes to blows (pure rules, dice passed in).
 *
 * While no initiative runs, every enemy carries an ATTENTION from 0 to 100, separate from what anybody sees:
 *  - a character that walks openly into its sight has its full attention at once; further off it gets half of it;
 *  - what it does not see it may hear (3 ft per point of passive Perception, walls swallow half of it);
 *  - a sneaking character is noticed at once only where its Stealth total does not beat the passive Perception. In
 *    addition its quiet steps are checked in the background: d20 + Stealth against the passive Perception, easier
 *    with distance and walls – a miss raises the attention, more the clearer it is;
 *  - what makes no noise is slowly forgotten.
 * What an enemy does with it is its TEMPER: aggressive ones attack early, cunning ones hide and wait first, watchful
 * ones need to be sure, shy ones run, peaceful ones never start a fight. At its limit initiative starts by itself.
 *
 * The other way round characters hear enemies they do not see (passive Perception with every step, a rolled one with
 * Search). They only learn the direction – a red glow where their sight ends –, how near it is and what it sounds like.
 */
import type { SceneMap } from '../campaign/maps.js';
import { hexLine } from '../campaign/hexScene.js';
import { BRIGHT_SIGHT_FT, sightRules, type Lighting } from '../campaign/hexVision.js';
import type { AiProfile } from './enemyAi.js';
import { distance, hexKey, hexesInRange, neighbors, parseKey, type Axial, type HexKey } from './hex.js';
import type { Personality } from './morale.js';
import { awarenessFt } from './stealth.js';

export const TEMPERS = ['peaceful', 'shy', 'watchful', 'cunning', 'aggressive'] as const;
export type Temper = (typeof TEMPERS)[number];
export const TEMPER_LABEL: Record<Temper, string> = {
  peaceful: '🕊 Peaceful – never starts a fight', shy: '🦌 Shy – runs away', watchful: '👁 Watchful – attacks when it is sure',
  cunning: '🥷 Cunning – hides first, then strikes', aggressive: '⚔ Aggressive – attacks early',
};
/** Attention at which a temper acts (attack or, for the shy, run). */
export const LIMIT: Record<Temper, number> = { peaceful: Infinity, shy: 50, watchful: 100, cunning: 80, aggressive: 60 };
/** Attention from which a creature is on its guard (it looks up, cunning ones hide). */
export const WARY = 35;
const FADE = 8;

export interface Heard {
  /** The character that hears it. */ by: string;
  /** The enemy it comes from (never sent to players). */ from: string;
  at: HexKey; ft: number; sound: string; /** found by an active Search */ search?: boolean; t: number;
}
export interface SceneAlert { off?: boolean; level?: Record<string, number>; heard?: Heard[] }

export function temperOf(p: Personality, ai: AiProfile, type: string, own?: Temper): Temper {
  if (own) return own;
  if (p.style === 'horde') return 'aggressive';
  const humanoid = /humanoid/i.test(type), gentle = p.traits.savagery <= 2;
  if (humanoid && gentle && p.traits.mercy >= 6 && ai.tactic !== 'guardian') return 'peaceful';
  if (ai.mood === 'cowardly') return humanoid && ai.tactic !== 'brute' ? 'cunning' : humanoid ? 'peaceful' : 'shy';
  if (ai.tactic === 'ambusher') return 'cunning';
  if (ai.mood === 'curious') return 'watchful';
  return ai.mood === 'aggressive' ? 'aggressive' : 'watchful';
}

export interface Listener { at: Axial; altFt?: number; passive: number; darkvisionFt?: number }
export interface Steps {
  /** The hexes of the way, the end included. */ path: Axial[]; altFt?: number;
  /** Sneaking: the Stealth total and this move's quiet check (d20 + Stealth). */ sneak?: { total: number; check: number } | null;
  /** Carries a light: seen from afar in the dark. */ lit?: boolean;
}
type MapLike = Pick<SceneMap, 'hex' | 'width' | 'height' | 'unitsPerCell'>;

/** How much attention a move draws from one listener. */
export function attention(map: MapLike, lighting: Lighting, w: Listener, m: Steps): { gain: number; kind: 'seen' | 'heard' | null } {
  const unit = map.unitsPerCell || 5, rules = sightRules(map), eye = { a: (w.altFt ?? 0) / 5, b: (m.altFt ?? 0) / 5 };
  const light: Lighting = m.lit ? 'bright' : lighting, care = awarenessFt(w.passive, light, w.darkvisionFt), sight = light === 'bright' ? BRIGHT_SIGHT_FT : care, ears = w.passive * 3;
  let gain = 0, kind: 'seen' | 'heard' | null = null;
  const take = (g: number, k: 'seen' | 'heard') => { if (g > gain) { gain = g; kind = k; } };
  for (const h of m.path) {
    const ft = Math.max(distance(w.at, h) * unit, Math.abs((m.altFt ?? 0) - (w.altFt ?? 0)));
    if (ft > Math.max(sight, ears, care)) continue;
    const sees = ft <= unit || rules.line(w.at, h, eye);
    if (!m.sneak) {
      if (sees && ft <= care) take(100, 'seen');
      else if (sees && ft <= sight) take(50, 'seen');
      else { const near = sees ? ft : ft * 2; if (near <= ears / 2) take(40, 'heard'); else if (near <= ears) take(20, 'heard'); }
      continue;
    }
    if (sees && ft <= care && m.sneak.total <= w.passive) { take(100, 'seen'); continue; }
    if (ft > care) continue;
    const miss = w.passive - Math.floor(ft / 20) - (sees ? 0 : 3) - m.sneak.check;
    if (miss > 0) take(Math.min(45, 15 + miss * 4), 'heard');
  }
  return { gain, kind };
}
/** The new attention after a move: raised, or fading when nothing was noticed. */
export const nextLevel = (level: number, gain: number) => (gain ? Math.min(100, Math.max(level + gain, gain)) : Math.max(0, level - FADE));

/** Whether a character hears a creature it does not see: its roll (or passive value) against distance, walls and quiet. */
export function hears(total: number, quiet: number, ft: number, open: boolean): boolean {
  return ft <= 150 && total - Math.max(0, Math.floor((ft - 20) / 10)) - (open ? 0 : 2) >= quiet;
}
/** APEX 3.9 – whoever goes about armed on a battle map is on guard: what is this near is felt, even without a good ear. */
export const SENSE_FT = 60;
/** Whether a creature nobody sees gives itself away by being near: always, unless it hides well (5 better than the passive Perception). */
export const sensed = (passive: number, hidden: number | null, ft: number): boolean => ft <= SENSE_FT && (hidden === null || passive + 5 >= hidden);
export const soundOf = (name: string, type: string): string => {
  const t = `${name} ${type}`.toLowerCase(), has = (re: RegExp) => re.test(t);
  if (has(/zombie|ghoul|ghast|mummy/)) return 'shuffling and a low moan';
  if (has(/skeleton/)) return 'the click of dry bones';
  if (has(/ghost|specter|wraith|shadow|banshee|will-o/)) return 'a cold whisper';
  if (has(/ooze|pudding|jelly|slime|cube/)) return 'something wet dragging itself along';
  if (has(/spider|insect|beetle|scorpion|centipede|\bants?\b|ankheg|swarm/)) return 'skittering of many legs';
  if (has(/snake|serpent|naga|yuan|lizard|crocodile/)) return 'hissing and scales over stone';
  if (has(/construct|golem|animated|gargoyle/)) return 'grinding of stone and metal';
  if (has(/wolf|dog|hound|hyena|jackal|worg|mastiff|fox/)) return 'growling and sniffing';
  if (has(/\bbats?\b|bird|raven|eagle|\bowls?\b|hawk|vulture|harpy|griffon|stirge/)) return 'the beat of wings';
  if (has(/dragon|drake|wyvern/)) return 'a deep, slow breath';
  if (has(/giant|ogre|troll|ettin|cyclops/)) return 'heavy footsteps';
  if (has(/horse|deer|elk|goat|cow|sheep|boar|pig/)) return 'hooves and snorting';
  if (has(/humanoid|goblin|\borc|kobold|bandit|cult/)) return 'hushed voices and footsteps';
  if (has(/plant|fungus|myconid|treant/)) return 'creaking and rustling leaves';
  if (has(/beast/)) return 'rustling and heavy breathing';
  return 'something moving';
};
export const nearness = (ft: number): 1 | 2 | 3 => (ft <= 30 ? 3 : ft <= 75 ? 2 : 1);
export const NEAR_LABEL = { 1: 'far off', 2: 'not far', 3: 'very close' } as const;

/**
 * Where a noise shows for somebody who does not see its source: the rim of what they see, in its direction. A creature
 * that hides in plain view gives a vague area instead – never its hex.
 */
export function rimOf(from: Axial, to: Axial, visible: (k: HexKey) => boolean, seed = 0): HexKey[] {
  const line = hexLine(from, to); let last = -1;
  for (let i = 0; i < line.length; i++) { if (!visible(hexKey(line[i]))) break; last = i; }
  if (last === line.length - 1) { const n = neighbors(to)[Math.abs(seed) % 6], c = neighbors(n)[Math.abs(seed >> 3) % 6]; return hexesInRange(c, 2).map(hexKey).filter(visible); }
  const base = line[Math.max(0, last)];
  return hexesInRange(base, 3).map(hexKey).filter((k) => visible(k) && neighbors(parseKey(k)).some((n) => !visible(hexKey(n))));
}
/** What a player's map shows of the noises: no names, no ids, no places – only the rim, how near, and the sound. */
export interface HeardView { rim: HexKey[]; near: 1 | 2 | 3; sound: string; search?: boolean }
/** The edges of the rim that face the dark, as pairs of hex corners (hex size 1, relative to the map's middle). */
export function rimEdges(rim: HexKey[], visible: (k: HexKey) => boolean): Array<{ k: HexKey; d: number }> {
  return rim.flatMap((k) => neighbors(parseKey(k)).flatMap((n, d) => (visible(hexKey(n)) ? [] : [{ k, d }])));
}
/** GM: the attention of one enemy on the map. */
export interface Wary { id: string; x: number; y: number; alt?: number; level: number; temper: Temper }
export const waryText = (w: Pick<Wary, 'level' | 'temper'>) => {
  const limit = LIMIT[w.temper], share = Number.isFinite(limit) ? w.level / limit : w.level / 100;
  return { text: `${share >= 1 ? '❗' : w.level >= WARY ? '❓' : '👂'} ${Math.round(Math.min(1, share) * 100)} %`, color: share >= 0.8 ? '#ff6a4a' : w.level >= WARY ? '#ffd36a' : '#d8e0e8' };
};
