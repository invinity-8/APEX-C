/**
 * APEX 3.7 – making a character and taking a level with the rules library (pure). Nothing is applied by itself: a plan
 * says what a level brings, the player picks, and `takeLevel` returns the new sheet. Numbers that follow from scores
 * and level are worked out in ownNumbers.ts and are never written here.
 */
import { SKILLS, classesOf, modOf, ownNumbers, type AbilityId, ABILITY_IDS, ABILITY_LABEL } from './ownNumbers.js';
import { sheetLevel } from './progression.js';
import { emptySheet, newEntryId, type CharacterSheet, type SheetAbility, type SheetResource } from './sheet.js';
import { subclassOf, toSheetSpell, type ClassBook, type CustomRule, type RuleClass, type RuleFeature, type RulesCore, type RuleSpellFull, type RuleSubclass, seeBook, SOURCE_BOOK } from './rules5e.js';

export const PREPARES = new Set(['cleric', 'druid', 'paladin', 'wizard', 'artificer']);
export interface LevelPlan {
  cls: RuleClass; from: number; to: number; die: number; /** average hit points with Constitution */ average: number; con: number;
  subclass: RuleSubclass | null; /** a subclass has to be chosen now */ choose: RuleSubclass[];
  features: RuleFeature[]; /** “Fighting Style: choose one” */ options: Array<{ of: RuleFeature; from: RuleFeature[] }>; improvement: boolean;
  slots: number[]; cantrips: number; spells: number; /** prepares from the whole list instead of learning */ prepares: boolean; maxSpell: number;
  resources: Array<{ name: string; max: number }>;
}
const PLACEHOLDER = /\bfeature$|improvement/i;
const scoreOf = (s: CharacterSheet, a: AbilityId) => Number(/\d+/.exec(s.attributes.find((x) => x.name.trim().toLowerCase().startsWith(a))?.value ?? '')?.[0]) || 10;
const ownFeature = (c: CustomRule): RuleFeature => ({ slug: `own:${c.id}`, name: c.name, level: c.level, description: [seeBook(c.data), c.data.dice && `Dice: ${c.data.dice}`, c.data.action && `Action: ${c.data.action}`, c.data.range && `Range: ${c.data.range}`, c.data.uses && `Uses: ${c.data.uses}`].filter(Boolean).join('\n'), subclassSlug: c.subclassSlug, parent: null, own: true });
/** All subclasses to choose from: SRD, the index of later books, the group's own. */
export const subclassesFor = (core: RulesCore, cls: string): RuleSubclass[] => [...core.subclasses.filter((s) => s.classSlug === cls), ...core.own.filter((c) => c.kind === 'subclass' && c.classSlug === cls).map((c): RuleSubclass => ({ slug: `own:${c.id}`, classSlug: cls, name: c.name, source: 'Own', description: seeBook(c.data), featureLevels: c.data.levels, own: true }))];
/** What a character has by its class up to a level: SRD features, own entries, and a line for book features without a note. */
export function featuresUpTo(core: RulesCore, book: ClassBook, sub: RuleSubclass | null, level: number, only = false): RuleFeature[] {
  const fits = (l: number) => (only ? l === level : l <= level);
  const own = core.own.filter((c) => c.kind === 'feature' && c.classSlug === book.slug && (!c.subclassSlug || c.subclassSlug === sub?.slug) && fits(c.level)).map(ownFeature);
  const missing = sub && sub.source !== 'SRD' ? (sub.featureLevels ?? []).filter((l) => fits(l) && !own.some((o) => o.subclassSlug === sub.slug && o.level === l)).map((l): RuleFeature => ({ slug: `book:${sub.slug}:${l}`, name: `${sub.name} (level ${l})`, level: l, description: `See book${SOURCE_BOOK[sub.source] ? `: ${SOURCE_BOOK[sub.source]}` : ''}`, subclassSlug: sub.slug, parent: null })) : [];
  return [...book.features.filter((f) => fits(f.level) && !f.parent && !PLACEHOLDER.test(f.name) && (!f.subclassSlug || f.subclassSlug === sub?.slug)), ...own, ...missing].sort((a, b) => a.level - b.level);
}
const resourcesAt = (cls: string, l: ClassBook['levels'][number] | undefined): LevelPlan['resources'] => {
  const x = (k: string) => Number(l?.specific[k]) || 0, out: LevelPlan['resources'] = [];
  if (cls === 'barbarian') out.push({ name: 'Rage', max: Math.min(99, x('rage_count')) }); if (cls === 'monk' && x('ki_points')) out.push({ name: 'Ki Points', max: x('ki_points') });
  if (cls === 'sorcerer' && x('sorcery_points')) out.push({ name: 'Sorcery Points', max: x('sorcery_points') }); if (cls === 'cleric' && x('channel_divinity_charges')) out.push({ name: 'Channel Divinity', max: x('channel_divinity_charges') });
  if (cls === 'paladin' && l) out.push({ name: 'Lay on Hands', max: l.level * 5 }); if (cls === 'druid' && l && l.level >= 2) out.push({ name: 'Wild Shape', max: 2 });
  return out.filter((r) => r.max > 0);
};

/** What the next level of this sheet brings (null: no class known here, or level 20). */
export function planLevel(core: RulesCore, book: ClassBook, sheet: CharacterSheet, to = (sheetLevel(sheet) ?? 0) + 1): LevelPlan | null {
  const cls = core.classes.find((c) => c.slug === classesOf(sheet)[0]); if (!cls || cls.slug !== book.slug || to < 1 || to > 20) return null;
  const now = book.levels.find((l) => l.level === to), was = book.levels.find((l) => l.level === to - 1); if (!now) return null;
  const subs = subclassesFor(core, cls.slug), sub = subclassOf(sheet, subs) ?? null, first = to === 1;
  const slots = now.slots.length ? now.slots : [], maxSpell = slots.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0), groups = new Map<string, RuleFeature[]>();
  for (const f of book.features) if (f.parent && f.level === to && (!f.subclassSlug || f.subclassSlug === sub?.slug)) groups.set(f.parent, [...(groups.get(f.parent) ?? []), f]);
  const con = modOf(scoreOf(sheet, 'con')) + (/hill dwarf/i.test(sheet.details.map((d) => d.value).join(' ')) ? 1 : 0) + (sheet.abilities.some((a) => /^tough$/i.test(a.name)) ? 2 : 0);
  return {
    cls, from: to - 1, to, die: cls.hitDie, con, average: Math.max(1, (first ? cls.hitDie : Math.floor(cls.hitDie / 2) + 1) + con), subclass: sub, choose: !sub && to >= cls.subclassAt ? subs : [],
    features: featuresUpTo(core, book, sub, to, true), options: [...groups].map(([p, from]) => ({ of: book.features.find((f) => f.slug === p) ?? { ...from[0], name: 'Choose one', slug: p }, from })).filter((g) => g.from.length > 1),
    improvement: book.features.some((f) => f.level === to && /ability score improvement/i.test(f.name)), slots,
    cantrips: Math.max(0, (now.cantrips ?? 0) - (was?.cantrips ?? 0)), spells: cls.slug === 'wizard' ? (first ? 6 : 2) : Math.max(0, (now.known ?? 0) - (was?.known ?? 0)), prepares: PREPARES.has(cls.slug) && maxSpell > 0, maxSpell, resources: resourcesAt(cls.slug, now),
  };
}
/** The features a chosen subclass adds on this very level. */
export const subclassFeatures = (core: RulesCore, book: ClassBook, sub: RuleSubclass, level: number) => featuresUpTo(core, book, sub, level, true).filter((f) => f.subclassSlug === sub.slug);

export interface LevelPicks { hp: number; subclass?: RuleSubclass | null; features: RuleFeature[]; options: RuleFeature[]; /** +2 or +1 / +1 */ raise?: Partial<Record<AbilityId, number>>; feat?: { name: string; text: string }; spells: RuleSpellFull[] }
const asAbility = (f: Pick<RuleFeature, 'name' | 'description' | 'level'>, cls: string): SheetAbility => ({ id: newEntryId('f'), name: f.name.slice(0, 160), text: `${cls} ${f.level}\n${f.description}`.slice(0, 5900) });
/** The class line with a new level: “Level 3 Elf Wizard”, “Wizard 3” … */
export function lineAt(line: string, cls: string, level: number): string {
  if (/level\s*\d+/i.test(line)) return line.replace(/level\s*\d+/i, `Level ${level}`);
  const re = new RegExp(`(\\b${cls}\\b\\s*)\\d+`, 'i'); if (re.test(line)) return line.replace(re, `$1${level}`);
  return `Level ${level} ${line}`.trim();
}
/** Slots as resources: a new maximum fills up by what it grew; levels without slots disappear (Warlock). */
export function withSlots(resources: SheetResource[], slots: number[], drop = false): SheetResource[] {
  let out = [...resources];
  slots.forEach((max, i) => {
    const re = new RegExp(`^spell slots? \\(level ${i + 1}\\)$`, 'i'), at = out.findIndex((r) => re.test(r.name.trim()));
    if (at < 0) { if (max > 0) out.push({ id: newEntryId('r'), name: `Spell slots (level ${i + 1})`, current: max, max }); return; }
    if (!max && drop) { out = out.filter((_, k) => k !== at); return; }
    if (max > 0) out[at] = { ...out[at], max, current: Math.min(max, out[at].current + Math.max(0, max - (out[at].max ?? max))) };
  });
  return out;
}
export function takeLevel(sheet: CharacterSheet, plan: LevelPlan, p: LevelPicks): CharacterSheet {
  const s = structuredClone(sheet), name = plan.cls.name, has = new Set(s.abilities.map((a) => a.name.toLowerCase()));
  const at = s.details.findIndex((d) => /race, class|class & level|class and level/i.test(d.label)), li = at >= 0 ? at : s.details.findIndex((d) => /^class$/i.test(d.label.trim()));
  if (li >= 0) s.details[li] = { ...s.details[li], value: lineAt(s.details[li].value, plan.cls.slug, plan.to) }; else s.details.push({ id: newEntryId('d'), label: 'Race, class & level', value: `Level ${plan.to} ${name}` });
  const own = s.details.find((d) => /^level$/i.test(d.label.trim())); if (own) own.value = String(plan.to);
  if (p.subclass) { const row = s.details.find((d) => /^subclass$/i.test(d.label.trim())); if (row) row.value = p.subclass.name; else s.details.push({ id: newEntryId('d'), label: 'Subclass', value: p.subclass.name }); }
  const hp = Math.max(1, Math.round(p.hp)); s.hitPoints = s.hitPoints && plan.to > 1 ? { ...s.hitPoints, max: s.hitPoints.max + hp, current: s.hitPoints.current + hp } : { current: hp, max: hp, temp: 0 };
  for (const [a, n] of Object.entries(p.raise ?? {}) as Array<[AbilityId, number]>) { const row = s.attributes.find((x) => x.name.trim().toLowerCase().startsWith(a)); if (row && n) row.value = String(Math.min(20, (Number(/\d+/.exec(row.value)?.[0]) || 10) + n)); }
  for (const f of [...p.features, ...p.options]) if (!has.has(f.name.toLowerCase())) { has.add(f.name.toLowerCase()); s.abilities.push(asAbility(f, name)); }
  if (p.feat?.name.trim()) s.abilities.push({ id: newEntryId('f'), name: p.feat.name.trim().slice(0, 160), text: p.feat.text.slice(0, 5900) });
  s.resources = withSlots(s.resources, plan.slots, plan.cls.slug === 'warlock');
  for (const r of plan.resources) { const row = s.resources.find((x) => x.name.trim().toLowerCase() === r.name.toLowerCase()); if (row) { row.current = Math.min(r.max, row.current + Math.max(0, r.max - (row.max ?? r.max))); row.max = r.max; } else s.resources.push({ id: newEntryId('r'), name: r.name, current: r.max, max: r.max }); }
  s.spells = addSpells(s, p.spells, name);
  return ownNumbers(s);
}
/** Learned spells: known casters have them ready at once, preparing ones choose on the Spells page. */
export function addSpells(sheet: Pick<CharacterSheet, 'spells'>, spells: RuleSpellFull[], source: string): CharacterSheet['spells'] {
  const have = new Set(sheet.spells.map((x) => x.name.toLowerCase().replace(/[’']/g, ''))), ids = new Set(sheet.spells.map((x) => x.id)), out = [...sheet.spells];
  for (const r of spells) { const x = toSheetSpell(r, source, !PREPARES.has(source.toLowerCase())); if (have.has(x.name.toLowerCase().replace(/[’']/g, ''))) continue; if (ids.has(x.id)) x.id = newEntryId('sp'); have.add(x.name.toLowerCase().replace(/[’']/g, '')); ids.add(x.id); out.push(x); }
  return out;
}

// ---------------------------------------------------------------- a new character
export interface NewHero { name: string; race: string | null; subrace: string | null; /** a people that is not in the library */ otherRace?: string; speed: number; cls: string; scores: Record<AbilityId, number>; /** bonuses to choose (half-elves, other peoples) */ extra: Partial<Record<AbilityId, number>>; background: string; skills: string[] }
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
export const POINTS = 27;
export const costOf = (n: number) => (n <= 13 ? n - 8 : n === 14 ? 7 : 9);
export const raceBonuses = (core: RulesCore, h: Pick<NewHero, 'race' | 'subrace' | 'extra'>): Record<AbilityId, number> => { const out = Object.fromEntries(ABILITY_IDS.map((a) => [a, h.extra[a] ?? 0])) as Record<AbilityId, number>; for (const b of [...(core.races.find((r) => r.slug === h.race)?.bonuses ?? []), ...(core.subraces.find((r) => r.slug === h.subrace)?.bonuses ?? [])]) if (b.ability in out) out[b.ability as AbilityId] += b.bonus; return out; };
export function newHero(core: RulesCore, h: NewHero, keep: CharacterSheet = emptySheet()): CharacterSheet {
  const cls = core.classes.find((c) => c.slug === h.cls)!, race = core.races.find((r) => r.slug === h.race), sub = core.subraces.find((r) => r.slug === h.subrace), plus = raceBonuses(core, h), people = sub?.name ?? race?.name ?? (h.otherRace?.trim() || 'Custom Lineage');
  const e = (label: string, value: string) => ({ id: newEntryId('d'), label, value });
  const traits = core.traits.filter((t) => (race && t.races.includes(race.slug)) || (sub && t.subraces.includes(sub.slug)));
  const skilled = new Set(h.skills.map((x) => x.toLowerCase())); for (const t of traits) { const m = /^Skill Versatility|Keen Senses|Menacing/i.exec(t.name)?.[0]; if (m === 'Keen Senses') skilled.add('perception'); if (m === 'Menacing') skilled.add('intimidation'); }
  return ownNumbers({
    ...emptySheet(), notes: keep.notes, appearance: keep.appearance, orbs: keep.orbs,
    details: [e('Character name', h.name), e('Race, class & level', `Level 1 ${people} ${cls.name}`), e('Background', h.background || 'Custom Background')],
    attributes: ABILITY_IDS.map((a) => ({ id: newEntryId('a'), name: ABILITY_LABEL[a], value: String(Math.min(20, h.scores[a] + plus[a])), modifier: '' })),
    combat: [e('Hit dice', `1d${cls.hitDie}`), e('Speed (walking)', `${race?.speed ?? h.speed}ft.`), ...(traits.some((t) => /darkvision/i.test(t.name)) ? [e('Vision / senses', 'Darkvision')] : [])],
    saves: cls.saves.map((a) => ({ id: newEntryId('s'), name: `${ABILITY_LABEL[a as AbilityId]} save`, value: '', proficient: true })),
    skills: Object.keys(SKILLS).filter((k) => skilled.has(k.toLowerCase())).map((k) => ({ id: newEntryId('k'), name: k, value: '', proficient: true })),
    abilities: [{ id: newEntryId('f'), name: 'Proficiencies & languages', text: [cls.proficiencies.join(', '), race?.languages.length ? `Languages: ${race.languages.join(', ')}` : ''].filter(Boolean).join('\n') }, ...traits.map((t) => ({ id: newEntryId('f'), name: t.name, text: `${people}\n${t.description}`.slice(0, 5900) }))],
  });
}
