/**
 * APEX 3.4 armour: every worn piece (body, head, shoulders, hands, feet) carries exactly ONE defence –
 *  - ARMOUR (heavy and medium pieces): high numbers, no Dexterity;
 *  - EVASION (light pieces): low numbers, your Dexterity modifier counts in full;
 *  - ENERGY SHIELD (arcane cloth): no Armor Class, but a buffer of extra hit points that is lost first and comes back
 *    after every fight.
 * Armour and evasion compete: Armor Class is the HIGHER of
 *      10 + Σ armour      and      10 + Dexterity + Σ evasion (rounded down)
 * so a mixed outfit wastes pieces and a consistent one pays off. Shields, rings and other bonuses come on top of
 * either. APEX 3.7: a light body piece counts in full (leather +1, studded +2 – the SRD numbers), hood, gloves and boots
 * +½ each, rounded down together: what a tooltip says is what counts. A full set lands on 16 · 17 · 18 for armour, on 15 · 16 · 18 for evasion with Dexterity +3 · +4 · +5.
 * APEX 3.8: shoulders are a piece of their own (armour +1, evasion +½). Body armour no longer brings them along, nobody loses a
 * point without them, and they only drop from item level 4 on – a complete outfit is one point better than before.
 *
 * Older items keep working: their defence follows from the base item, else from the SRD armour class.
 */
import type { ArmorType } from '../equipment.js';

export type PieceSlot = 'body' | 'head' | 'shoulders' | 'hands' | 'feet';
export const PIECE_SLOTS: PieceSlot[] = ['body', 'head', 'shoulders', 'hands', 'feet'];
export type DefenceKind = 'armour' | 'evasion' | 'es';
export const DEFENCE_LABEL: Record<DefenceKind, string> = { armour: 'Armour', evasion: 'Evasion', es: 'Energy Shield' };
export interface Defence { kind: DefenceKind; value: number }

/** Value of a piece per tier (drops from item level 1 · 8 · 16). */
export const PIECE_VALUES: Record<DefenceKind, Record<PieceSlot, [number, number, number]>> = {
  armour: { body: [3, 4, 5], head: [1, 1, 1], shoulders: [1, 1, 1], hands: [1, 1, 1], feet: [1, 1, 1] },
  evasion: { body: [1, 1, 2], head: [1, 1, 1], shoulders: [1, 1, 1], hands: [1, 1, 1], feet: [1, 1, 1] },
  es: { body: [4, 9, 16], head: [2, 4, 7], shoulders: [2, 4, 6], hands: [1, 3, 5], feet: [1, 3, 5] },
};
export const tierOfDrop = (dropLevel = 1): 0 | 1 | 2 => (dropLevel >= 16 ? 2 : dropLevel >= 8 ? 1 : 0);
export const kindOfType = (t: ArmorType | undefined): DefenceKind => (t === 'heavy' || t === 'medium' ? 'armour' : 'evasion');
/** Medium pieces are a little weaker than heavy ones on the body, but need no Strength. */
export function pieceDefence(slot: PieceSlot, type: ArmorType | 'arcane', dropLevel: number): Defence {
  const kind: DefenceKind = type === 'arcane' ? 'es' : kindOfType(type), v = PIECE_VALUES[kind][slot][tierOfDrop(dropLevel)];
  return { kind, value: type === 'medium' && slot === 'body' ? v - 1 : kind === 'evasion' && slot !== 'body' ? v / 2 : v };
}
/** A complete SRD suit as a body piece: helmet, gloves and boots add their part now. */
export const suitDefence = (type: ArmorType | undefined, armorBase: number): Defence => (type === 'heavy'
  ? { kind: 'armour', value: Math.max(2, armorBase - 13) } : type === 'medium' ? { kind: 'armour', value: Math.max(1, armorBase - 11) } : { kind: 'evasion', value: Math.max(1, armorBase - 10) });

type EquipLike = { armorType?: ArmorType; armorBase?: number; armour?: number; evasion?: number; es?: number };
/** The defence of a worn piece; `base` = the equipment of its base item (older copies follow it). */
export function defenceOf(slot: PieceSlot, own: EquipLike | undefined, base?: EquipLike): Defence | null {
  for (const e of [base, own]) {
    if (!e) continue;
    const set = (['armour', 'evasion', 'es'] as const).filter((k) => e[k] !== undefined);
    if (set.length === 1) return { kind: set[0], value: set[0] === 'evasion' && slot !== 'body' ? 0.5 : e[set[0]]! };
  }
  if (!own) return null;
  if (own.armorBase) return suitDefence(own.armorType, own.armorBase);
  return own.armour !== undefined || own.evasion !== undefined ? pieceDefence(slot, own.armorType ?? 'light', 1) : null;
}

/** “2”, “½”, “1½”. */
export const halves = (n: number) => { const w = Math.floor(n), h = n - w >= 0.5; return `${w || !h ? w : ''}${h ? '½' : ''}`; };

export interface PieceInput { slot: PieceSlot; name?: string; defence: Defence | null }
export interface PieceResult { armour: number; evasion: number; es: number; /** Armor Class of each way */ byArmour: number; byEvasion: number; kind: 'armour' | 'evasion'; ac: number }
export function combinePieces(pieces: PieceInput[], dex: number): PieceResult {
  const sum = (k: DefenceKind) => pieces.reduce((n, p) => n + (p.defence?.kind === k ? p.defence.value : 0), 0);
  const armour = sum('armour'), evasion = sum('evasion'), es = sum('es');
  const byArmour = armour ? 10 + armour : 0, byEvasion = 10 + dex + Math.floor(evasion), kind = byArmour > byEvasion ? 'armour' : 'evasion';
  return { armour, evasion, es, byArmour, byEvasion, kind, ac: Math.max(byArmour, byEvasion) };
}
