/**
 * APEX 4.4 – every feat of the Player's Handbook, Xanathar and Tasha as something one can take: what has to be chosen, what changes
 * on the sheet, and how much of it the app plays by itself (`plays`). The words here are our own; the text of the book comes from the
 * group's database. What works in a fight stands in traits.ts (always on) and racePowers.ts (a button).
 */
import { ABILITY_IDS, ABILITY_LABEL, SKILLS, modOf, ownNumbers, type AbilityId } from './ownNumbers.js';
import { newEntryId, type CharacterSheet } from './sheet.js';
import { toSheetSpell, type RuleSpellFull } from './rules5e.js';
import { slugOf, type Book } from './bookSpells.js';
import { peopleLine, totalLevel, traitNames } from './traits.js';

export interface FeatDef {
  slug: string; name: string; book: Book; /** who may take it, in words, and as a check of the sheet */ needs?: string; may?: (s: CharacterSheet) => boolean;
  /** +1 to one of these */ raise?: AbilityId[]; /** skills to choose, of these (all) */ skills?: number; of?: string[]; expertise?: number; /** proficiency in the saving throw of the raised score */ save?: boolean;
  /** spells it brings by name, and one to choose: levels and schools or classes */ spells?: string[]; learn?: Array<{ n: number; level: number; schools?: string[]; classes?: string[] }>; speed?: number; /** hit points per level */ hp?: number; prof?: string;
  /** a word to choose (an element, a tool) */ word?: { label: string; from: string[] }; plays: 'app' | 'part' | 'table'; about: string;
}
const F = (book: Book, name: string, plays: FeatDef['plays'], about: string, more: Partial<FeatDef> = {}): FeatDef => ({ slug: slugOf(name), name, book, plays, about, ...more });
const score = (s: CharacterSheet, a: AbilityId) => Number(/\d+/.exec(s.attributes.find((x) => x.name.trim().toLowerCase().startsWith(a))?.value ?? '')?.[0]) || 10;
const needs = (a: AbilityId, n = 13) => ({ needs: `${ABILITY_LABEL[a]} ${n}`, may: (s: CharacterSheet) => score(s, a) >= n }), folk = (words: string, re: RegExp) => ({ needs: words, may: (s: CharacterSheet) => re.test(peopleLine(s)) });
const caster = { needs: 'the ability to cast a spell', may: (s: CharacterSheet) => s.spells.length > 0 || /artificer|bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard/i.test(peopleLine(s)) };
const MIND: AbilityId[] = ['int', 'wis', 'cha'], ELEMENTS = ['Acid', 'Cold', 'Fire', 'Lightning', 'Thunder'], CASTERS = ['bard', 'cleric', 'druid', 'sorcerer', 'warlock', 'wizard'];
export const FEATS: FeatDef[] = [
  F('PHB', 'Alert', 'app', '+5 initiative; nobody surprises you while you are awake.'),
  F('PHB', 'Athlete', 'table', 'Standing up costs 5 ft, climbing costs nothing extra, jumps need a shorter run.', { raise: ['str', 'dex'] }),
  F('PHB', 'Actor', 'table', 'Advantage on Deception and Performance when you play somebody else.', { raise: ['cha'] }),
  F('PHB', 'Charger', 'app', 'After a dash your next melee hit deals +5 (a button on the bar).'),
  F('PHB', 'Crossbow Expert', 'app', 'No loading; no disadvantage next to an enemy; a second shot as a bonus action.'),
  F('PHB', 'Defensive Duelist', 'table', 'With a finesse weapon: your proficiency bonus to AC against one blow, as a reaction.', needs('dex')),
  F('PHB', 'Dual Wielder', 'app', '+1 AC with a weapon in each hand; they need not be light.'),
  F('PHB', 'Dungeon Delver', 'table', 'Advantage on finding secret doors and on saves against traps.'),
  F('PHB', 'Durable', 'part', 'Hit dice never give less than twice your Constitution.', { raise: ['con'] }),
  F('PHB', 'Elemental Adept', 'part', 'Your spells of one element ignore resistance.', { ...caster, word: { label: 'Element', from: ELEMENTS } }),
  F('PHB', 'Grappler', 'table', 'Advantage on attacks against whoever you hold.', needs('str')),
  F('PHB', 'Great Weapon Master', 'app', 'All-out blow: −5 to hit, +10 damage (a button); a second blow as a bonus action after a critical hit or a kill.'),
  F('PHB', 'Healer', 'app', 'With a healer’s kit: 1d6 + 4 + level hit points once per rest and creature (a button).'),
  F('PHB', 'Heavily Armored', 'part', 'Trained with heavy armour.', { raise: ['str'], prof: 'Heavy Armor' }),
  F('PHB', 'Heavy Armor Master', 'app', 'In heavy armour every ordinary blow does 3 less damage.', { raise: ['str'] }),
  F('PHB', 'Inspiring Leader', 'app', 'A speech: temporary hit points for six friends (a button).', needs('cha')),
  F('PHB', 'Keen Mind', 'table', 'You always know north, the hour, and what you saw last month.', { raise: ['int'] }),
  F('PHB', 'Lightly Armored', 'part', 'Trained with light armour.', { raise: ['str', 'dex'], prof: 'Light Armor' }),
  F('PHB', 'Linguist', 'table', 'Three languages, and ciphers of your own.', { raise: ['int'] }),
  F('PHB', 'Lucky', 'app', 'Three luck points per long rest: advantage for you or disadvantage for an attacker (buttons).'),
  F('PHB', 'Mage Slayer', 'table', 'A reaction blow against whoever casts next to you; they concentrate badly.'),
  F('PHB', 'Magic Initiate', 'app', 'Two cantrips and a spell of level 1 from one class; the spell once per long rest without a slot.', { word: { label: 'Class', from: CASTERS.map((c) => c[0].toUpperCase() + c.slice(1)) }, learn: [{ n: 2, level: 0, classes: ['$word'] }, { n: 1, level: 1, classes: ['$word'] }] }),
  F('PHB', 'Martial Adept', 'table', 'Two manoeuvres and one superiority die.'),
  F('PHB', 'Medium Armor Master', 'table', 'Quiet in medium armour.'),
  F('PHB', 'Mobile', 'app', '+10 ft speed.', { speed: 10 }),
  F('PHB', 'Moderately Armored', 'part', 'Trained with medium armour and shields.', { raise: ['str', 'dex'], prof: 'Medium Armor, Shields' }),
  F('PHB', 'Mounted Combatant', 'table', 'In the saddle: advantage against smaller foes on foot.'),
  F('PHB', 'Observant', 'app', '+5 passive Perception; you read lips.', { raise: ['int', 'wis'] }),
  F('PHB', 'Polearm Master', 'app', 'The butt of the polearm as a bonus attack.'),
  F('PHB', 'Resilient', 'app', 'Proficient in the saving throws of the raised score.', { raise: ABILITY_IDS, save: true }),
  F('PHB', 'Ritual Caster', 'part', 'Two rituals of level 1.', { needs: 'Intelligence or Wisdom 13', may: (s) => score(s, 'int') >= 13 || score(s, 'wis') >= 13, word: { label: 'Class', from: CASTERS.map((c) => c[0].toUpperCase() + c.slice(1)) }, learn: [{ n: 2, level: 1, classes: ['$word', 'ritual'] }] }),
  F('PHB', 'Savage Attacker', 'app', 'Once per turn the damage dice of a melee hit are rolled twice; the better counts.'),
  F('PHB', 'Sentinel', 'app', 'Whoever your reaction hits stops where it stands. Disengage does not help against you, and you may answer an enemy next to you that strikes at somebody else.'),
  F('PHB', 'Sharpshooter', 'app', 'No disadvantage at long range, cover does not help; called shot −5/+10 (a button).'),
  F('PHB', 'Shield Master', 'part', 'A push with the shield as a bonus action after an attack.'),
  F('PHB', 'Skilled', 'app', 'Three more skills.', { skills: 3 }),
  F('PHB', 'Skulker', 'table', 'You hide in thin shadow; a missed shot does not give you away.', needs('dex')),
  F('PHB', 'Spell Sniper', 'app', 'Cover does not help against your spell attacks; one attack cantrip more.', { ...caster, learn: [{ n: 1, level: 0, classes: CASTERS }] }),
  F('PHB', 'Tavern Brawler', 'table', 'Fists 1d4; whatever is at hand is a weapon.', { raise: ['str', 'con'] }),
  F('PHB', 'Tough', 'app', 'Two hit points more for every level.', { hp: 2 }),
  F('PHB', 'War Caster', 'app', 'Advantage on concentration; spells with full hands.', caster),
  F('PHB', 'Weapon Master', 'table', 'Trained with four more weapons.', { raise: ['str', 'dex'] }),
  // ---------------------------------------------------------------- Tasha
  F('TCoE', 'Artificer Initiate', 'app', 'A cantrip and a spell of level 1 of the artificer; the spell once per long rest without a slot.', { learn: [{ n: 1, level: 0, classes: ['artificer'] }, { n: 1, level: 1, classes: ['artificer'] }], prof: 'one kind of artisan’s tools' }),
  F('TCoE', 'Chef', 'table', 'Meals that heal at a short rest, treats that strengthen.', { raise: ['con', 'wis'], prof: 'Cook’s utensils' }),
  F('TCoE', 'Crusher', 'app', 'Bludgeoning hits push 5 ft; a critical one lays the target open.', { raise: ['str', 'con'] }),
  F('TCoE', 'Eldritch Adept', 'table', 'One eldritch invocation.', caster),
  F('TCoE', 'Fey Touched', 'app', 'Misty Step and a spell of level 1 (divination or enchantment), each once per long rest without a slot.', { raise: MIND, spells: ['Misty Step'], learn: [{ n: 1, level: 1, schools: ['Divination', 'Enchantment'] }] }),
  F('TCoE', 'Fighting Initiate', 'app', 'One fighting style.', { word: { label: 'Fighting Style', from: ['Archery', 'Defense', 'Dueling', 'Two-Weapon Fighting'] } }),
  F('TCoE', 'Gunner', 'app', 'Firearms without loading, and no disadvantage next to an enemy.', { raise: ['dex'], prof: 'Firearms' }),
  F('TCoE', 'Metamagic Adept', 'table', 'Two metamagic options and two sorcery points.', caster),
  F('TCoE', 'Piercer', 'app', 'A critical piercing hit rolls one more weapon die.', { raise: ['str', 'dex'] }),
  F('TCoE', 'Poisoner', 'part', 'Your poison ignores resistance; you brew it yourself.', { prof: 'Poisoner’s kit' }),
  F('TCoE', 'Shadow Touched', 'app', 'Invisibility and a spell of level 1 (illusion or necromancy), each once per long rest without a slot.', { raise: MIND, spells: ['Invisibility'], learn: [{ n: 1, level: 1, schools: ['Illusion', 'Necromancy'] }] }),
  F('TCoE', 'Skill Expert', 'app', 'One more skill, and twice your proficiency in one.', { raise: ABILITY_IDS, skills: 1, expertise: 1 }),
  F('TCoE', 'Slasher', 'app', 'Slashing hits slow by 10 ft; a critical one gives disadvantage on attacks.', { raise: ['str', 'dex'] }),
  F('TCoE', 'Telekinetic', 'app', 'Mage Hand, and a shove with the mind as a bonus action (a button).', { raise: MIND, spells: ['Mage Hand'] }),
  F('TCoE', 'Telepathic', 'app', 'You speak in minds; Detect Thoughts once per long rest without a slot.', { raise: MIND, spells: ['Detect Thoughts'] }),
  // ---------------------------------------------------------------- Xanathar: feats of the peoples
  F('XGtE', 'Bountiful Luck', 'table', 'A friend within 30 ft may roll a 1 again (your reaction).', folk('Halfling', /halfling/)),
  F('XGtE', 'Dragon Fear', 'app', 'A roar instead of the breath: enemies within 30 ft are frightened (a button).', { raise: ['str', 'con', 'cha'], ...folk('Dragonborn', /dragonborn|draconblood|ravenite/) }),
  F('XGtE', 'Dragon Hide', 'app', 'Scales: AC 13 + Dexterity without armour; claws for 1d4.', { raise: ['str', 'con', 'cha'], ...folk('Dragonborn', /dragonborn|draconblood|ravenite/) }),
  F('XGtE', 'Drow High Magic', 'app', 'Detect Magic at will; Levitate and Dispel Magic once per long rest each.', { spells: ['Detect Magic', 'Levitate', 'Dispel Magic'], ...folk('Drow', /drow|dark elf/) }),
  F('XGtE', 'Dwarven Fortitude', 'app', 'When you Dodge you may spend a hit die to heal (a button).', { raise: ['con'], ...folk('Dwarf', /dwarf/) }),
  F('XGtE', 'Elven Accuracy', 'app', 'With advantage you roll a third die (not for Strength).', { raise: ['dex', 'int', 'wis', 'cha'], ...folk('Elf or half-elf', /\belf|half-?\s?elf|drow/) }),
  F('XGtE', 'Fade Away', 'app', 'After you are hurt: invisible for a moment (a button).', { raise: ['dex', 'int'], ...folk('Gnome', /gnome/) }),
  F('XGtE', 'Fey Teleportation', 'app', 'Misty Step once per rest; you speak Sylvan.', { raise: ['int', 'cha'], spells: ['Misty Step'], ...folk('High elf', /high elf/) }),
  F('XGtE', 'Flames of Phlegethos', 'app', 'Fire wreathes you after a fire spell: 1d4 to whoever strikes you (a button).', { raise: ['int', 'cha'], ...folk('Tiefling', /tiefling/) }),
  F('XGtE', 'Infernal Constitution', 'app', 'Resistant to cold and poison; advantage against being poisoned.', { raise: ['con'], ...folk('Tiefling', /tiefling/) }),
  F('XGtE', 'Orcish Fury', 'app', 'One more weapon die on a hit, once per rest (a button).', { raise: ['str', 'con'], ...folk('Half-orc', /half-?\s?orc/) }),
  F('XGtE', 'Prodigy', 'app', 'A skill, a tool, a language, and twice your proficiency in one skill.', { skills: 1, expertise: 1, ...folk('Half-elf, half-orc or human', /half-?\s?elf|half-?\s?orc|human/) }),
  F('XGtE', 'Second Chance', 'app', 'An attacker has to roll worse, once per rest (a button).', { raise: ['dex', 'con', 'cha'], ...folk('Halfling', /halfling/) }),
  F('XGtE', 'Squat Nimbleness', 'app', '+5 ft speed and Acrobatics or Athletics.', { raise: ['str', 'dex'], speed: 5, skills: 1, of: ['Acrobatics', 'Athletics'], ...folk('Dwarf or a Small people', /dwarf|gnome|halfling|goblin|kobold/) }),
  F('XGtE', 'Wood Elf Magic', 'app', 'A druid cantrip; Longstrider and Pass without Trace once per long rest each.', { spells: ['Longstrider', 'Pass without Trace'], learn: [{ n: 1, level: 0, classes: ['druid'] }], ...folk('Wood elf', /wood elf/) }),
];
export const featOf = (name: string | undefined) => { const s = slugOf((name ?? '').replace(/\s*\((feat|[A-Z][a-z]+)\)$/, '')); return FEATS.find((f) => f.slug === s); };
export const PLAYS = { app: { icon: '⚔', text: 'The app plays it.' }, part: { icon: '◈', text: 'The app plays part of it.' }, table: { icon: '📖', text: 'The table plays it.' } } as const;

/** What was chosen for a feat. */
export interface FeatPick { slug: string; raise?: AbilityId; skills?: string[]; expert?: string[]; word?: string; learned?: string[] }
/** What is still missing, in words; null = complete. */
export function featProblem(p: FeatPick | null | undefined, sheet?: CharacterSheet): string | null {
  const f = p && FEATS.find((x) => x.slug === p.slug); if (!p || !f) return 'Choose a feat.'; if (sheet && f.may && !f.may(sheet)) return `${f.name} needs: ${f.needs}.`;
  if (f.raise && (!p.raise || !f.raise.includes(p.raise))) return f.raise.length === 1 ? null : 'Choose which score grows.'; if (f.word && !p.word) return `Choose: ${f.word.label}.`; if ((p.skills?.length ?? 0) < (f.skills ?? 0)) return `Choose ${f.skills} skill${f.skills === 1 ? '' : 's'}.`; if ((p.expert?.length ?? 0) < (f.expertise ?? 0)) return 'Choose the skill you master.';
  const n = (f.learn ?? []).reduce((a, l) => a + l.n, 0); if ((p.learned?.length ?? 0) < n) return `Choose ${n} spell${n === 1 ? '' : 's'}.`; return null;
}
/** Which spells may be chosen for one of its places. */
export const mayLearn = (l: NonNullable<FeatDef['learn']>[number], word: string | undefined, s: { level: number; school: string; classes: string[]; ritual: boolean }) => s.level === l.level && (!l.schools || l.schools.includes(s.school)) && (!l.classes || (!l.classes.includes('ritual') || s.ritual) && l.classes.filter((c) => c !== 'ritual').some((c) => s.classes.includes(c === '$word' ? (word ?? '').toLowerCase() : c)));
/** The mark of a spell that can be cast once per rest without a slot. */
export const INNATE = 'Innate';
export const innateKey = (name: string, short = false) => `Innate: ${name}${short ? ' (short rest)' : ''}`;

/** The unspent use of an innate spell (null: none on the sheet, or used up). */
export const innateLeft = (sheet: Pick<CharacterSheet, 'resources'>, name: string) => sheet.resources.find((r) => r.current > 0 && r.name.toLowerCase().replace(/ \(short rest\)$/, '') === innateKey(name).toLowerCase()) ?? null;

/** Writes a feat on the sheet: name, scores, skills, saves, speed, hit points, spells. `text`: the book's own words; `spells`: the full records of what is learned. */
export function applyFeat(sheet: CharacterSheet, p: FeatPick, text: string, spells: RuleSpellFull[] = []): CharacterSheet {
  const f = FEATS.find((x) => x.slug === p.slug); if (!f) return sheet; const s = structuredClone(sheet), halfling = /halfling/.test(peopleLine(s));
  const word = p.word ? ` (${p.word})` : '', name = f.slug === 'fighting-initiate' && p.word ? `Fighting Style: ${p.word}` : f.slug === 'lucky' && halfling ? 'Lucky (feat)' : `${f.name}${word}`;
  if (!traitNames(s).has(name.toLowerCase()) || f.slug === 'elemental-adept') s.abilities.push({ id: newEntryId('f'), name, text: `Feat${f.slug === 'fighting-initiate' ? ' – Fighting Initiate' : ''}\n${text || `${f.about}\nSee book: ${f.book === 'PHB' ? 'Player’s Handbook' : f.book === 'TCoE' ? 'Tasha’s Cauldron of Everything' : 'Xanathar’s Guide to Everything'}`}`.slice(0, 5900) });
  const a = f.raise ? p.raise ?? f.raise[0] : undefined, level = totalLevel(s), tough = modOf(score(s, 'con'));
  if (a) { const row = s.attributes.find((x) => x.name.trim().toLowerCase().startsWith(a)), v = String(Math.min(20, score(s, a) + 1)); if (row) row.value = v; else s.attributes.push({ id: newEntryId('a'), name: ABILITY_LABEL[a], value: v, modifier: '' }); if (f.save) { const r = s.saves.find((x) => x.name.trim().toLowerCase().startsWith(a)); if (r) r.proficient = true; else s.saves.push({ id: newEntryId('s'), name: `${ABILITY_LABEL[a]} save`, value: '', proficient: true }); } }
  const more = ((f.hp ?? 0) + Math.max(0, modOf(score(s, 'con')) - tough)) * level; if (more && s.hitPoints) s.hitPoints = { ...s.hitPoints, max: s.hitPoints.max + more, current: s.hitPoints.current + more };
  for (const [list, expert] of [[p.skills, false], [p.expert, true]] as const) for (const k of list ?? []) if (k in SKILLS) { const row = s.skills.find((x) => x.name.trim().toLowerCase() === k.toLowerCase()); if (row) { row.proficient = true; if (expert) row.expertise = true; } else s.skills.push({ id: newEntryId('k'), name: k, value: '', proficient: true, ...(expert ? { expertise: true } : {}) }); }
  if (f.speed) { const row = s.combat.find((c) => /^speed/i.test(c.label)), n = Number(/\d+/.exec(row?.value ?? '')?.[0]) || 30; if (row) row.value = `${n + f.speed}ft.`; else s.combat.push({ id: newEntryId('c'), label: 'Speed (walking)', value: `${n + f.speed}ft.` }); }
  if (f.prof) { const row = s.abilities.find((x) => /^proficiencies/i.test(x.name)); if (row) row.text = `${row.text}\n${f.name}: ${f.prof}`.slice(0, 5900); }
  return ownNumbers(addInnate(s, spells, f.name, f.slug === 'fey-teleportation' ? 'short' : 'long', f.slug === 'drow-high-magic' ? ['Detect Magic'] : [], a));
}
/** Spells of a people or a feat: cantrips as they are, the others once per rest without a slot (a resource with the name of the spell). */
export function addInnate(sheet: CharacterSheet, spells: RuleSpellFull[], source: string, rest: 'short' | 'long' = 'long', atWill: string[] = [], ability: AbilityId = 'cha'): CharacterSheet {
  const s = structuredClone(sheet);
  // somebody without a casting class needs an ability for them
  if (spells.length && !s.spellcasting.length && !/artificer|bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard/i.test(peopleLine(s))) s.spellcasting.push({ id: newEntryId('c'), label: 'Spellcasting ability', value: ABILITY_LABEL[ability] });
  for (const r of spells) {
    const x = toSheetSpell(r, `${INNATE}: ${source}`, true), key = x.name.toLowerCase(), have = s.spells.find((y) => y.name.toLowerCase() === key); if (!have) s.spells.push(s.spells.some((y) => y.id === x.id) ? { ...x, id: newEntryId('sp') } : x);
    if (x.level > 0) { const n = innateKey(x.name, rest === 'short'), max = atWill.includes(r.name) ? 99 : 1; if (!s.resources.some((q) => q.name === n)) s.resources.push({ id: newEntryId('r'), name: n, current: max, max }); }
  }
  return s;
}
