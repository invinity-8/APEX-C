/**
 * APEX 3.7 – the app reckons, the sheet only informs. An imported or hand-written sheet brings scores, level and
 * proficiencies; every number that follows from them (modifiers, proficiency bonus, saves, skills, initiative, passive
 * Perception, spell attack and save DC) is worked out here, for display and dice alike. Worn equipment comes on top in
 * gearSheet.ts / equipment.ts. What a sheet says about armour, load or attacks per turn is not kept at all.
 * An entry marked `fixed` (pinned by hand in Edit) wins over the calculation.
 */
import { sheetLevel } from './progression.js';
import { parseSheet, type CharacterSheet, type SheetEntry, type SheetParse, type SheetSkill } from './sheet.js';

export type AbilityId = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export const ABILITY_LABEL: Record<AbilityId, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
export const ABILITY_IDS = Object.keys(ABILITY_LABEL) as AbilityId[];
export const SKILLS: Record<string, AbilityId> = { Acrobatics: 'dex', 'Animal Handling': 'wis', Arcana: 'int', Athletics: 'str', Deception: 'cha', History: 'int', Insight: 'wis', Intimidation: 'cha', Investigation: 'int', Medicine: 'wis', Nature: 'int', Perception: 'wis', Performance: 'cha', Persuasion: 'cha', Religion: 'int', 'Sleight of Hand': 'dex', Stealth: 'dex', Survival: 'wis' };
/** Saving throws a class is proficient in (used when the sheet names none). */
export const CLASS_SAVES: Record<string, [AbilityId, AbilityId]> = { artificer: ['con', 'int'], barbarian: ['str', 'con'], bard: ['dex', 'cha'], cleric: ['wis', 'cha'], druid: ['int', 'wis'], fighter: ['str', 'con'], monk: ['str', 'dex'], paladin: ['wis', 'cha'], ranger: ['str', 'dex'], rogue: ['dex', 'int'], sorcerer: ['con', 'cha'], warlock: ['wis', 'cha'], wizard: ['int', 'wis'] };
export const CLASS_CASTING: Record<string, AbilityId> = { artificer: 'int', bard: 'cha', cleric: 'wis', druid: 'wis', paladin: 'cha', ranger: 'wis', sorcerer: 'cha', warlock: 'cha', wizard: 'int' };
export const CLASS_IDS = Object.keys(CLASS_SAVES);

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
export const modOf = (score: number) => Math.floor((score - 10) / 2);
export const proficiencyOf = (level: number) => 2 + Math.floor((Math.max(1, Math.min(20, level)) - 1) / 4);
const abilityOf = (name: string): AbilityId | undefined => ABILITY_IDS.find((a) => name.trim().toLowerCase().startsWith(a));
const scoreOf = (v: string) => { const n = Number(/\d{1,2}/.exec(v)?.[0]); return Number.isFinite(n) && n > 0 ? n : null; };
/** Class names on the sheet, in the order they are written (“Level 1 Changeling Rogue” → rogue). */
export function classesOf(sheet: Pick<CharacterSheet, 'details'>): string[] {
  const t = sheet.details.filter((d) => /class/i.test(d.label)).map((d) => d.value.toLowerCase()).join(' ');
  return CLASS_IDS.filter((c) => new RegExp(`\\b${c}\\b`).test(t)).sort((a, b) => t.indexOf(a) - t.indexOf(b));
}
/** Lines of an import that say what the app works out itself. */
const NOT_OURS = /^(armou?r class\b.*|armou?r worn|shield|weight carried|carrying capacity|actions per turn)$/i;

export function ownNumbers(sheet: CharacterSheet): CharacterSheet {
  const score: Partial<Record<AbilityId, number>> = {};
  for (const a of sheet.attributes) { const id = abilityOf(a.name), n = scoreOf(a.value); if (id && n !== null) score[id] = n; }
  const combat0 = sheet.combat.filter((c) => c.fixed || !NOT_OURS.test(c.label.trim()));
  if (!Object.keys(score).length) return combat0.length === sheet.combat.length ? sheet : { ...sheet, combat: combat0 };
  const mod = (a: AbilityId) => modOf(score[a] ?? 10), has = (re: RegExp) => sheet.abilities.some((x) => re.test(x.name)), classes = classesOf(sheet);
  const level = sheetLevel(sheet), written = combat0.find((c) => /^proficiency bonus$/i.test(c.label.trim()));
  const pb = written?.fixed || level === null ? Number(/\d+/.exec(written?.value ?? '')?.[0]) || proficiencyOf(level ?? 1) : proficiencyOf(level);
  const jack = has(/jack of all trades/i) ? Math.floor(pb / 2) : 0;
  // saves: six of them, always
  const named = sheet.saves.some((s) => s.proficient), byClass: AbilityId[] = classes[0] ? CLASS_SAVES[classes[0]] : [];
  const saves: SheetSkill[] = ABILITY_IDS.map((a) => {
    const row = sheet.saves.find((s) => abilityOf(s.name) === a), prof = row?.proficient || (!named && byClass.includes(a));
    if (row?.fixed) return row;
    return { id: row?.id ?? `own-save-${a}`, name: row?.name ?? `${ABILITY_LABEL[a]} save`, value: signed(mod(a) + (prof ? pb : 0)), proficient: !!prof };
  });
  const skills: SheetSkill[] = Object.entries(SKILLS).map(([name, a]) => {
    const row = sheet.skills.find((s) => s.name.trim().toLowerCase() === name.toLowerCase());
    if (row?.fixed) return row;
    const bonus = row?.expertise ? pb * 2 : row?.proficient ? pb : jack;
    return { id: row?.id ?? `own-skill-${name.toLowerCase().replace(/ /g, '-')}`, name: row?.name ?? name, value: signed(mod(a) + bonus), proficient: !!row?.proficient || !!row?.expertise, ...(row?.expertise ? { expertise: true } : {}) };
  });
  const known = new Set(Object.keys(SKILLS).map((s) => s.toLowerCase()));
  skills.push(...sheet.skills.filter((s) => !known.has(s.name.trim().toLowerCase()))); // tools and house skills stay
  const perception = Number(skills.find((s) => /^perception$/i.test(s.name.trim()))!.value);
  const put = (rows: SheetEntry[], re: RegExp, label: string, value: string): SheetEntry[] => {
    const at = rows.findIndex((r) => re.test(r.label.trim()));
    if (at < 0) return [...rows, { id: `own-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`, label, value }];
    return rows[at].fixed || rows[at].value === value ? rows : rows.map((r, i) => (i === at ? { ...r, value } : r));
  };
  let combat = put(combat0, /^proficiency bonus$/i, 'Proficiency bonus', signed(pb));
  combat = put(combat, /^initiative$/i, 'Initiative', signed(mod('dex') + jack + (has(/^alert\b/i) ? 5 : 0)));
  combat = put(combat, /^passive (wisdom \()?perception/i, 'Passive Perception', String(10 + (Number.isFinite(perception) ? perception : mod('wis')) + (has(/^observant\b/i) ? 5 : 0)));
  // spellcasting: the ability of the class (or the one that is written down)
  const line = sheet.spellcasting.find((x) => /spellcasting ability/i.test(x.label)), casterClass = classes.find((c) => CLASS_CASTING[c]);
  const ability = (line && abilityOf(line.value)) ?? (casterClass && CLASS_CASTING[casterClass]);
  let spellcasting = sheet.spellcasting;
  if (ability && (casterClass || sheet.spellcasting.length)) {
    if (!line) spellcasting = [{ id: 'own-cast-ability', label: 'Spellcasting ability', value: ABILITY_LABEL[ability] }, ...spellcasting];
    spellcasting = put(spellcasting, /spell attack/i, 'Spell attack bonus', signed(mod(ability) + pb));
    spellcasting = put(spellcasting, /save dc/i, 'Spell save DC', String(8 + mod(ability) + pb));
    // who prepares: level + ability modifier (Paladin and Artificer half of the level); several classes keep their own lines
    if (classes.length === 1 && level !== null && /^(cleric|druid|wizard|paladin|artificer)$/.test(classes[0])) spellcasting = put(spellcasting, /^spells to prepare/i, 'Spells to prepare', String(Math.max(1, (/paladin|artificer/.test(classes[0]) ? Math.floor(level / 2) : level) + mod(ability))));
  }
  return { ...sheet, attributes: sheet.attributes.map((a) => { const id = abilityOf(a.name); return id && score[id] !== undefined ? { ...a, modifier: signed(mod(id)) } : a; }), combat, saves, skills, spellcasting };
}

/** Reads a stored or sent sheet: checked, and with the app's own numbers. */
export function readSheet(raw: unknown): SheetParse { const p = parseSheet(raw); return p.ok ? { ok: true, sheet: ownNumbers(p.sheet) } : p; }
