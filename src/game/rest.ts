/**
 * APEX 3.9 – short and long rests (SRD 5.1), pure rules.
 * Short rest: spend Hit Dice (die + Constitution each), what returns on a short rest is full again.
 * Long rest: all hit points, all slots and uses, half of the Hit Dice (at least one).
 */
import { pcAbilityMod } from './perception.js';
import { classLevel } from './abilities.js';
import { characterLevel } from './sceneActions.js';
import { SLOT_RE, spellSlotLevels } from './resources.js';
import type { CharacterSheet } from './sheet.js';

export type RestKind = 'short' | 'long';
export const REST_LABEL: Record<RestKind, string> = { short: 'Short Rest', long: 'Long Rest' };
/** The vote of the party. `need`: the heroes that count, `votes`: hero → Hit Dice to spend (null = as many as it takes). */
export interface RestVote { kind: RestKind; at: number; by: string; need: string[]; names?: Record<string, string>; votes: Record<string, number | null> }
export interface RestDone { at: number; kind: RestKind; lines: Record<string, string> }
export interface RestState { vote?: RestVote; done?: RestDone; /** Hit Dice spent since the last long rest */ spent?: Record<string, number>; /** APEX 4.8 – what each hero lies on and eats tonight (item ids) */ kits?: Record<string, { bed: string; food: string }> }

const DIE: Array<[RegExp, number]> = [[/barbarian/i, 12], [/fighter|paladin|ranger/i, 10], [/sorcerer|wizard/i, 6]];
export function hitDice(sheet: CharacterSheet, spent = 0): { die: number; total: number; left: number } {
  const own = sheet.combat.find((c) => /^hit dice/i.test(c.label) && /d\d+/i.test(c.value)), cls = sheet.details.map((d) => d.value).join(' ');
  const die = Number(/d(\d+)/i.exec(own?.value ?? '')?.[1]) || DIE.find(([re]) => re.test(cls))?.[1] || 8, total = Math.max(1, characterLevel(sheet));
  return { die, total, left: Math.max(0, total - spent) };
}
const conMod = (sheet: CharacterSheet) => pcAbilityMod(sheet, /^con/i);

const SHORT = /second wind|action surge|channel divinity|wild shape|\bki\b|focus points?|superiority|pact|arcane recovery|\(short rest\)|\/ ?short rest/i;
const COINS = /gold|silver|copper|electrum|platinum|\bgp\b|\bsp\b|coins?|ammunition|arrows?|bolts?|rations?/i;
/** Spell slots that return on a short rest: a warlock's, as long as no other class brings slots. */
const pactOnly = (s: CharacterSheet) => !!classLevel(s, 'warlock') && !['bard', 'cleric', 'druid', 'sorcerer', 'wizard', 'paladin', 'ranger', 'artificer'].some((c) => classLevel(s, c));

export function shortRest(sheet: CharacterSheet, spent: number, want: number | null, roll: (die: number) => number, extraMax = 0, /** Periapt of Wound Closure */ twice = 1): { sheet: CharacterSheet; spent: number; text: string } {
  const next = structuredClone(sheet); delete next.beastHp; const hd = hitDice(sheet, spent), con = conMod(sheet), back: string[] = []; let used = 0, healed = 0;
  if (next.hitPoints) {
    const max = next.hitPoints.max + extraMax, average = (hd.die + 1) / 2 + con, limit = want === null ? hd.left : Math.min(hd.left, Math.max(0, want));
    // left to itself a hero does not waste a die on a scratch
    while (used < limit && next.hitPoints.current < max && (want !== null || max - next.hitPoints.current >= Math.max(1, average * 0.6))) { const n = Math.min(max - Math.max(0, next.hitPoints.current), Math.max(0, roll(hd.die) + con) * twice); next.hitPoints.current = Math.max(0, next.hitPoints.current) + n; healed += n; used++; }
  }
  const bard = (classLevel(sheet, 'bard') ?? 0) >= 5, pact = pactOnly(sheet);
  for (const r of next.resources) if (r.max !== null && r.current < r.max && (SLOT_RE.test(r.name.trim()) ? pact : SHORT.test(r.name) || (bard && /bardic inspiration/i.test(r.name)))) { r.current = r.max; back.push(SLOT_RE.test(r.name.trim()) ? 'pact slots' : r.name); }
  const text = [used ? `${used} Hit ${used === 1 ? 'Die' : 'Dice'}: +${healed} HP` : next.hitPoints && next.hitPoints.current >= next.hitPoints.max ? 'unhurt' : 'no Hit Dice spent', ...[...new Set(back)].map((x) => `${x} back`)].join(' · ');
  return { sheet: next, spent: spent + used, text };
}

export function longRest(sheet: CharacterSheet, spent: number, extraMax = 0): { sheet: CharacterSheet; spent: number; text: string } {
  const next = structuredClone(sheet), healed = next.hitPoints ? Math.max(0, next.hitPoints.max + extraMax - next.hitPoints.current) : 0, total = hitDice(sheet).total, dice = Math.min(spent, Math.max(1, Math.floor(total / 2)));
  delete next.beastHp;
  next.spellEffects = next.spellEffects.filter((e) => e.kind !== 'mageArmor'); // APEX 4.5 – Mage Armor lasts until here
  if (next.hitPoints) next.hitPoints = { ...next.hitPoints, current: next.hitPoints.max + extraMax, temp: 0 };
  let refilled = 0; for (const r of next.resources) if (r.max !== null && !COINS.test(r.name) && r.current !== r.max && (r.current < r.max || SLOT_RE.test(r.name.trim()))) { r.current = r.max; refilled++; }
  return { sheet: next, spent: spent - dice, text: [healed ? `+${healed} HP` : 'unhurt', refilled ? 'slots and uses full' : '', dice ? `${dice} Hit ${dice === 1 ? 'Die' : 'Dice'} back` : ''].filter(Boolean).join(' · ') };
}

/** A player may not heal or refill a hero by hand: what may not rise is set back to what was stored. Growing with a level is fine. */
export function keepSpent(before: CharacterSheet, after: CharacterSheet): CharacterSheet {
  const next = structuredClone(after);
  if (before.hitPoints && next.hitPoints) next.hitPoints.current = Math.min(next.hitPoints.current, Math.max(before.hitPoints.current, before.hitPoints.current + (next.hitPoints.max - before.hitPoints.max)));
  const old = new Map(spellSlotLevels(before).map((x) => [x.level, x.resource]));
  for (const { level, resource } of spellSlotLevels(next)) { const was = old.get(level); if (was) resource.current = Math.min(resource.current, Math.max(was.current, was.current + ((resource.max ?? 0) - (was.max ?? 0)))); }
  return next;
}
