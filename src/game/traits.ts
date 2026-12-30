/**
 * APEX 4.4 – what blood, training and feats do by themselves: one reading of the sheet (its features, and its people in the class
 * line for sheets that were imported without them), used by every roll on the server. Active powers (breath, healing hands …) stand
 * with the subclass powers (racePowers.ts).
 */
import { classLevel } from './abilities.js';
import { sheetLevel } from './progression.js';
import type { CharacterSheet } from './sheet.js';

type Sheet = Pick<CharacterSheet, 'abilities' | 'details'>;
/** The traits of a people by name; a sheet that only names the people has them all the same. */
const PEOPLE: Array<[RegExp, string[]]> = [
  [/half-?\s?orc/, ['Relentless Endurance', 'Savage Attacks', 'Menacing']], [/dragonborn|draconblood|ravenite/, ['Draconic Ancestry', 'Breath Weapon', 'Damage Resistance']], [/draconblood/, ['Forceful Presence']], [/ravenite/, ['Vengeful Assault']],
  [/tiefling/, ['Hellish Resistance', 'Infernal Legacy']], [/dwarf/, ['Dwarven Resilience']], [/\belf\b|drow|half-?\s?elf/, ['Fey Ancestry']], [/halfling/, ['Lucky', 'Brave']], [/stout halfling/, ['Stout Resilience']], [/gnome/, ['Gnome Cunning']],
  [/aasimar/, ['Celestial Resistance', 'Healing Hands']], [/protector aasimar/, ['Radiant Soul']], [/scourge aasimar/, ['Radiant Consumption']], [/fallen aasimar/, ['Necrotic Shroud']], [/bugbear/, ['Long-Limbed', 'Surprise Attack']], [/firbolg/, ['Hidden Step']],
  [/\bgoblin\b/, ['Fury of the Small', 'Nimble Escape']], [/goliath/, ['Stone’s Endurance', 'Mountain Born']], [/hobgoblin/, ['Saving Face']], [/kobold/, ['Pack Tactics', 'Grovel, Cower, and Beg']], [/lizardfolk/, ['Bite', 'Natural Armor', 'Hungry Jaws']],
  [/(^|[^-])\borc\b/, ['Aggressive']], [/tabaxi/, ['Feline Agility', 'Cat’s Claws']], [/triton/, ['Guardians of the Depths']], [/yuan-?ti/, ['Magic Resistance', 'Poison Immunity']],
];
const plain = (t: string) => t.toLowerCase().replace(/['`´’]/g, '’').trim();
export const peopleLine = (s: Sheet) => s.details.filter((d) => /race|people|species|lineage/i.test(d.label)).map((d) => d.value).join(' | ').toLowerCase();
/** Every trait and feat name of a sheet, lower case. */
export function traitNames(sheet: Sheet): Set<string> {
  const own = new Set(sheet.abilities.map((a) => plain(a.name).replace(/^(feat|trait|racial trait)[:\s–-]+/, '').replace(/\s*\((feat|trait|racial)\)$/, ''))), line = peopleLine(sheet);
  for (const [re, names] of PEOPLE) if (re.test(line)) for (const n of names) own.add(plain(n)); return own;
}
export const hasTrait = (sheet: Sheet, name: string) => traitNames(sheet).has(plain(name));

// ---------------------------------------------------------------- dragons
export interface Ancestry { id: string; name: string; kin: 'chromatic' | 'metallic'; type: string; shape: 'cone' | 'line'; save: 'dex' | 'con'; /** scales, belly, horns, eyes */ look: [string, string, string, string] }
const A = (id: string, kin: Ancestry['kin'], type: string, line: boolean, save: 'dex' | 'con', look: Ancestry['look']): Ancestry => ({ id, name: id[0].toUpperCase() + id.slice(1), kin, type, shape: line ? 'line' : 'cone', save, look });
export const ANCESTRIES: Ancestry[] = [
  A('black', 'chromatic', 'acid', true, 'dex', ['#2b2e33', '#6f7a4e', '#c9c2a4', '#b7e04a']), A('blue', 'chromatic', 'lightning', true, 'dex', ['#2f5fa8', '#c7b58a', '#d8cda8', '#ffe27a']), A('green', 'chromatic', 'poison', false, 'con', ['#3f7a3a', '#b9b668', '#4a4a30', '#ffd24a']), A('red', 'chromatic', 'fire', false, 'dex', ['#a8261c', '#d8924a', '#2c201c', '#ffc23a']), A('white', 'chromatic', 'cold', false, 'con', ['#dfe7ea', '#b8c6cc', '#8fb0c4', '#8fe0ff']),
  A('brass', 'metallic', 'fire', true, 'dex', ['#b98a3a', '#e6cf94', '#7a5524', '#7fe0c0']), A('bronze', 'metallic', 'lightning', true, 'dex', ['#8a5a2c', '#cfa86a', '#3f4a3a', '#7ad0ff']), A('copper', 'metallic', 'acid', true, 'dex', ['#b5613a', '#e2a27a', '#4a6a5a', '#5fd8c0']), A('gold', 'metallic', 'fire', false, 'dex', ['#d8a52e', '#f4dc94', '#a87a24', '#fff0a0']), A('silver', 'metallic', 'cold', false, 'con', ['#b9c4cc', '#eef3f5', '#8a97a3', '#a8d8ff']),
];
/** Which dragon stands in the family tree: written in the line, in “Draconic Ancestry (Gold)” or in its text. */
export function ancestryOf(sheet: Sheet): Ancestry | null {
  if (!hasTrait(sheet, 'Breath Weapon') && !hasTrait(sheet, 'Draconic Ancestry')) return null;
  const t = [peopleLine(sheet), ...sheet.details.filter((d) => /ancestry|dragon/i.test(d.label)).map((d) => d.value), ...sheet.abilities.filter((a) => /draconic ancestry|breath weapon|damage resistance/i.test(a.name)).map((a) => `${a.name} ${a.text.split('\n').find((l) => /^ancestry/i.test(l)) ?? ''}`)].join(' | ').toLowerCase();
  return ANCESTRIES.find((a) => new RegExp(`\\b${a.id}\\b`).test(t)) ?? ANCESTRIES.find((a) => new RegExp(`\\b${a.type}\\b`).test(sheet.abilities.filter((x) => /^damage resistance$/i.test(x.name)).map((x) => x.text).join(' ').toLowerCase())) ?? ANCESTRIES[3];
}

// ---------------------------------------------------------------- the passive side
export interface Traits {
  /** More weapon dice on a critical melee hit, with their names (Brutal Critical, Savage Attacks). */
  crit: Array<{ n: number; label: string; any?: boolean; type?: string }>;
  resist: string[]; immune: string[]; relentless: boolean; lucky: boolean; pack: boolean; /** ends the reroll-of-ones on damage */ savage: boolean;
  /** −3 from blows in heavy armour */ heavyMaster: boolean; closeShot: boolean; farShot: boolean; /** ignores half and three-quarters cover */ noCover: boolean; reach: number; steady: boolean; pierce: string[];
  surprise: boolean; elvenAccuracy: boolean; crusher: boolean; slasher: boolean; piercer: boolean; sentinel: boolean; mobile: boolean; naturalArmor: number | null; dualWielder: boolean; mediumMaster: boolean;
  /** half the damage back? advantage on a save, and why */ save: (ability: string, about: { magic?: boolean; poison?: boolean; condition?: string }) => string | null;
}
const RAGE = (l: number) => (l >= 17 ? 3 : l >= 13 ? 2 : l >= 9 ? 1 : 0);
export function traitsOf(sheet: Sheet): Traits {
  const t = traitNames(sheet), has = (n: string) => t.has(plain(n)), barbarian = classLevel(sheet as CharacterSheet, 'barbarian') ?? 0, brutal = RAGE(barbarian) || Math.max(0, ...[...t].filter((x) => x.startsWith('brutal critical')).map((x) => Number(/\d/.exec(x)?.[0]) || 1)), a = ancestryOf(sheet);
  const resist = [...(a && !has('__none') ? [a.type] : []), ...(has('Hellish Resistance') ? ['fire'] : []), ...(has('Dwarven Resilience') || has('Stout Resilience') ? ['poison'] : []), ...(has('Celestial Resistance') ? ['necrotic', 'radiant'] : []), ...(has('Mountain Born') || has('Guardians of the Depths') ? ['cold'] : []), ...(has('Infernal Constitution') ? ['cold', 'poison'] : [])];
  const adept = sheet.abilities.filter((x) => /^elemental adept/i.test(x.name)).map((x) => /acid|cold|fire|lightning|thunder/i.exec(`${x.name} ${x.text.slice(0, 80)}`)?.[0].toLowerCase()).filter((x): x is string => !!x);
  return {
    crit: [...(brutal ? [{ n: brutal, label: 'Brutal Critical' }] : []), ...(has('Savage Attacks') ? [{ n: 1, label: 'Savage Attacks' }] : []), ...(has('Piercer') ? [{ n: 1, label: 'Piercer', any: true, type: 'piercing' }] : [])],
    resist: [...new Set(resist)], immune: has('Poison Immunity') ? ['poison'] : [], relentless: has('Relentless Endurance'), lucky: has('Lucky') && /halfling/.test(peopleLine(sheet)) || has('Halfling Luck'), pack: has('Pack Tactics'), savage: has('Savage Attacker'),
    heavyMaster: has('Heavy Armor Master'), closeShot: has('Crossbow Expert') || has('Gunner'), farShot: has('Sharpshooter'), noCover: has('Sharpshooter') || has('Spell Sniper'), reach: has('Long-Limbed') ? 5 : 0, steady: has('War Caster'), pierce: [...adept, ...(has('Poisoner') ? ['poison'] : [])],
    surprise: has('Surprise Attack'), elvenAccuracy: has('Elven Accuracy'), crusher: has('Crusher'), slasher: has('Slasher'), piercer: has('Piercer'), sentinel: has('Sentinel'), mobile: has('Mobile'), naturalArmor: has('Natural Armor') || has('Dragon Hide') ? 13 : null, dualWielder: has('Dual Wielder'), mediumMaster: has('Medium Armor Master'),
    save: (ability, x) => (x.magic && has('Magic Resistance') ? 'Magic Resistance' : x.magic && /^(int|wis|cha)/.test(ability) && has('Gnome Cunning') ? 'Gnome Cunning' : x.poison && (has('Dwarven Resilience') || has('Stout Resilience') || has('Infernal Constitution')) ? (has('Infernal Constitution') ? 'Infernal Constitution' : has('Stout Resilience') ? 'Stout Resilience' : 'Dwarven Resilience') : x.condition === 'charmed' && has('Fey Ancestry') ? 'Fey Ancestry' : x.condition === 'frightened' && has('Brave') ? 'Brave' : /^dex/.test(ability) && classIs(sheet, 'barbarian', 2) ? 'Danger Sense' : null),
  };
}
const classIs = (s: Sheet, c: string, l: number) => (classLevel(s as CharacterSheet, c) ?? 0) >= l;
export const totalLevel = (s: Sheet) => Math.max(1, sheetLevel(s as CharacterSheet) ?? 1);
