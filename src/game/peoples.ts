/** APEX 4.4 – the choices a people brings when a hero is made: skills, spells of the blood, the variant human, the custom lineage, the dragon. */
import type { CharacterSheet } from './sheet.js';
import { innateKey } from './featList.js';
import { peopleLine, totalLevel } from './traits.js';

export const HUMAN_VARIANT = 'variant', LINEAGE = 'custom-lineage';
/** Skills a people is born with, or may choose from. */
export function peopleSkills(race: string | null, subrace: string | null): { fixed: string[]; choose: number; from: string[] | null } {
  const r = race ?? '', none = { fixed: [] as string[], choose: 0, from: null as string[] | null };
  if (r === 'elf') return subrace === 'pallid-elf' ? { ...none, fixed: [] } : { ...none, fixed: ['Perception'] }; if (r === 'half-orc') return { ...none, fixed: ['Intimidation'] }; if (r === 'half-elf') return { ...none, choose: 2 };
  if (r === 'human' && subrace === HUMAN_VARIANT) return { ...none, choose: 1 }; if (r === 'tabaxi') return { ...none, fixed: ['Perception', 'Stealth'] }; if (r === 'bugbear') return { ...none, fixed: ['Stealth'] }; if (r === 'goliath') return { ...none, fixed: ['Athletics'] };
  if (r === 'kenku') return { ...none, choose: 2, from: ['Acrobatics', 'Deception', 'Stealth', 'Sleight of Hand'] }; if (r === 'orc') return { ...none, choose: 2, from: ['Animal Handling', 'Insight', 'Intimidation', 'Medicine', 'Nature', 'Perception', 'Survival'] };
  if (r === 'lizardfolk') return { ...none, choose: 2, from: ['Animal Handling', 'Nature', 'Perception', 'Stealth', 'Survival'] }; return none;
}
/** How many ability points are free, and how many may go to one score. */
export function freePoints(race: string | null, subrace: string | null, choose = 0): { n: number; max: number; own: boolean } {
  if (race === 'human' && subrace === HUMAN_VARIANT) return { n: 2, max: 1, own: false }; if (race === LINEAGE) return { n: 2, max: 2, own: false }; return race ? { n: choose, max: 1, own: true } : { n: 3, max: 2, own: false };
}
export const wantsFeat = (race: string | null, subrace: string | null) => race === LINEAGE || (race === 'human' && subrace === HUMAN_VARIANT);
/** Spells of the blood: from which level of the character on, by the names of the library. */
const BLOOD: Array<[RegExp, Array<[number, string]>, string, ('int' | 'wis' | 'cha')?, boolean?]> = [
  [/tiefling/, [[1, 'Thaumaturgy'], [3, 'Hellish Rebuke'], [5, 'Darkness']], 'Infernal Legacy'], [/drow|dark elf/, [[1, 'Dancing Lights'], [3, 'Faerie Fire'], [5, 'Darkness']], 'Drow Magic'], [/forest gnome/, [[1, 'Minor Illusion']], 'Natural Illusionist', 'int'],
  [/aasimar/, [[1, 'Light']], 'Light Bearer'], [/firbolg/, [[1, 'Detect Magic'], [1, 'Disguise Self']], 'Firbolg Magic', 'wis', true], [/triton/, [[1, 'Fog Cloud'], [3, 'Gust of Wind'], [5, 'Wall of Water']], 'Control Air and Water'], [/yuan-?ti/, [[1, 'Poison Spray'], [3, 'Suggestion']], 'Innate Spellcasting'],
  [/pallid/, [[1, 'Light'], [3, 'Sleep'], [5, 'Invisibility']], 'Blessing of the Moon Weaver', 'wis'], [/lotusden/, [[1, 'Druidcraft'], [3, 'Entangle'], [5, 'Spike Growth']], 'Child of the Wood', 'wis'],
];
/** What the blood gives at this level and is not on the sheet yet. */
export function bornSpells(sheet: CharacterSheet): { names: string[]; source: string; ability: 'int' | 'wis' | 'cha'; short: boolean } | null {
  const line = peopleLine(sheet), b = BLOOD.find(([re]) => re.test(line)); if (!b) return null; const level = totalLevel(sheet), short = !!b[4];
  const names = b[1].filter(([l, n]) => l <= level && !(sheet.spells.some((x) => x.name.toLowerCase() === n.toLowerCase()) && (sheet.spells.find((x) => x.name.toLowerCase() === n.toLowerCase())!.level === 0 || sheet.resources.some((r) => r.name === innateKey(n, short))))).map(([, n]) => n);
  return names.length ? { names, source: b[2], ability: b[3] ?? 'cha', short } : null;
}
