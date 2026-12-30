/**
 * APEX 3.7 – the rules library (D&D 5e, SRD 5.1) as the app sees it: small typed records without the raw JSON. The
 * tables dnd_* are read on the server only (server/rules.ts); this file is shared and pure.
 */
import { spellDamage } from './sceneActions.js';
import type { CharacterSheet, SheetSpell } from './sheet.js';
import { spellEffectOf, spellHealing } from './spellEffects.js';
import { withSrdMechanics } from './srdSpellMechanics.js';
import { MORE_MECHANICS, spellKey } from './spellBook.js';
import { BOOK_MECHANICS } from './bookEffects.js';

/** Works by itself on the map · marks who it is on · the GM tells what happens. */
export type SpellPlay = 'full' | 'mark' | 'story';
export interface RuleSpell { slug: string; name: string; level: number; school: string; castingTime: string; range: string; duration: string; components: string[]; ritual: boolean; concentration: boolean; classes: string[]; subclasses: string[]; play: SpellPlay; own?: boolean; /** APEX 4.2 – the book, if not the SRD */ source?: string }
export interface RuleSpellFull extends RuleSpell { material: string | null; description: string; higher: string | null; /** what it does on the map, in our numbers (when the book's text is not here) */ map?: string }
export interface RuleClass { slug: string; name: string; hitDie: number; spellAbility: string | null; saves: string[]; proficiencies: string[]; skills: { choose: number; from: string[] } | null; /** level at which the subclass is chosen */ subclassAt: number }
export interface RuleSubclass { slug: string; classSlug: string; name: string; source: 'SRD' | 'XGtE' | 'TCoE' | 'EGtW' | 'PHB' | 'Own'; flavor?: string; description?: string; featureLevels?: number[]; own?: boolean }
export interface RuleBonus { ability: string; bonus: number }
export interface RuleRace { slug: string; name: string; speed: number; size: string; bonuses: RuleBonus[]; choose?: number; languages: string[]; about: string; source?: string }
export interface RuleSubrace { slug: string; raceSlug: string; name: string; description: string; bonuses: RuleBonus[]; source?: string }
export interface RuleTrait { slug: string; name: string; races: string[]; subraces: string[]; description: string }
export interface RuleFeature { slug: string; name: string; level: number; description: string; subclassSlug: string | null; parent: string | null; own?: boolean; /** APEX 4.4 – an optional class feature (Tasha): the table decides, nobody gets it by itself */ optional?: boolean }
export interface RuleLevel { level: number; pb: number; cantrips: number | null; known: number | null; slots: number[]; specific: Record<string, unknown> }
export interface RuleMonster { slug: string; name: string; size: string; type: string; cr: number; xp: number | null; hp: number; alignment: string | null }
export interface RuleThing { slug: string; name: string; category: string; /** rarity of magic items, price of gear */ note?: string; source?: string }
export interface RuleRef { category: string; slug: string; name: string }
export type CustomKind = 'subclass' | 'spell' | 'feature';
export interface CustomData { note?: string; dice?: string; action?: string; range?: string; uses?: string; book?: string; page?: string; school?: string; /** a subclass: its feature levels */ levels?: number[] }
export interface CustomRule { id: string; kind: CustomKind; name: string; classSlug: string | null; subclassSlug: string | null; level: number; data: CustomData; author: string; mine: boolean; updatedAt: string }
export interface RulesCore { attribution: string; ruleset: string; classes: RuleClass[]; subclasses: RuleSubclass[]; races: RuleRace[]; subraces: RuleSubrace[]; traits: RuleTrait[]; backgrounds: Array<{ slug: string; name: string; description: string }>; feats: Array<{ slug: string; name: string; description: string; /** APEX 4.4 */ source?: string; needs?: string }>; own: CustomRule[]; /** false: the table for own entries does not exist yet */ ownReady: boolean }
export interface ClassBook { slug: string; levels: RuleLevel[]; subclassLevels: Record<string, number[]>; features: RuleFeature[] }

/** SRD names without the wizards they were named after → the names our spell tables know. */
const SRD_ALIAS: Record<string, string> = { 'Hideous Laughter': 'Tasha’s Hideous Laughter', 'Acid Arrow': 'Melf’s Acid Arrow', 'Irresistible Dance': 'Otto’s Irresistible Dance', 'Black Tentacles': 'Evard’s Black Tentacles', 'Freezing Sphere': 'Otiluke’s Freezing Sphere', 'Resilient Sphere': 'Otiluke’s Resilient Sphere', 'Arcane Hand': 'Bigby’s Hand', 'Arcane Sword': 'Mordenkainen’s Sword', 'Tiny Hut': 'Leomund’s Tiny Hut', 'Floating Disk': 'Tenser’s Floating Disk', 'Faithful Hound': 'Mordenkainen’s Faithful Hound', 'Telepathic Bond': 'Rary’s Telepathic Bond' };
const numbersOf = (name: string) => MORE_MECHANICS[spellKey(name)] ?? BOOK_MECHANICS[spellKey(name)];
/** “Dexterity save · 5d10 force · 20-ft sphere · drawn in 20 ft …”: what the app does with a spell, in its own words. */
export function onTheMap(s: SheetSpell): string {
  const x = withSrdMechanics(s), d = spellEffectOf(x), text = x.description.replace(/^\[APEX: SRD 5\.1 mechanics\]\s*/, ''), bits = [text];
  if (d?.effect) bits.push(`${d.targeting === 'ally' ? 'On the target' : d.targeting === 'self' ? 'On you' : d.save ? 'On a failed save' : 'On a hit'}: ${d.effect.name}.`); if (d?.pull) bits.push(d.pull > 0 ? `Whoever fails is drawn ${d.pull} ft to the middle.` : `Whoever fails is thrown back ${-d.pull} ft.`); if (d?.summon) bits.push(`${d.summon.count && d.summon.count > 1 ? `${d.summon.count} × ` : ''}${d.summon.name} fights along${d.summon.hp ? ` (${d.summon.hp} HP, more with a higher slot)` : ''}.`); if (d?.teleport) bits.push(`You appear up to ${d.teleport} ft away.`); if (d?.repeat) bits.push('While it runs, using it again costs no slot.'); if (d?.transfer) bits.push(`You lose ${d.transfer.dice} hit points, a friend regains twice as many.`); if (d?.tempHp) bits.push(`${d.tempHp.amount} temporary hit points.`);
  return bits.filter(Boolean).join(' ');
}
/** The name under which the app plays a spell. */
export function playedName(name: string): string { const a = SRD_ALIAS[name]; return a && spellEffectOf({ name: a }) ? a : name; }

export const toSheetSpell = (r: Pick<RuleSpellFull, 'slug' | 'name' | 'level' | 'school' | 'castingTime' | 'range' | 'duration' | 'components' | 'ritual' | 'concentration' | 'description' | 'higher' | 'material'>, source: string, prepared = false): SheetSpell => ({
  id: `srd-${r.slug}`.slice(0, 40), name: playedName(r.name), level: r.level, prepared: r.level === 0 || prepared, source, notes: '', school: r.school, castingTime: r.castingTime, range: (r as { source?: string }).source ? numbersOf(r.name)?.range ?? r.range : r.range,
  components: `${r.components.join(', ')}${r.material ? ` (${r.material})` : ''}`.slice(0, 160), duration: r.duration, concentration: r.concentration, ritual: r.ritual, description: `${r.description}${r.higher ? `\n\nAt Higher Levels. ${r.higher}` : ''}`,
});
/** How far the app plays a spell on the map by itself. */
export function spellPlay(s: SheetSpell): SpellPlay {
  const x = withSrdMechanics(s), d = spellEffectOf(x), m = d?.effect?.mods;
  if (/^(mage armor|shield|counterspell)$/i.test(s.name) || spellDamage(x, x.level) || spellHealing(x, x.level) || d?.effect?.condition || (m && Object.keys(m).length)) return 'full';
  if (d && Object.keys(d).some((k) => !['targeting', 'targets', 'perSlot', 'effect', 'save'].includes(k))) return 'full';
  return d ? 'mark' : 'story';
}
export const PLAY_LABEL: Record<SpellPlay, { icon: string; label: string; text: string }> = {
  full: { icon: '⚔', label: 'Played by the app', text: 'Targets, rolls, damage, healing and effects happen on the map by themselves.' },
  mark: { icon: '◈', label: 'Marked on the map', text: 'The app shows who the spell is on; the GM decides the rest.' },
  story: { icon: '📖', label: 'Told at the table', text: 'The slot is spent and everybody sees the spell; what happens is up to the GM.' },
};
/** What is behind an own entry without a note. */
export const seeBook = (d: CustomData, source?: string): string => { const b = d.book || source; return d.note?.trim() || (b ? `See book: ${b}${d.page ? `, p. ${d.page}` : ''}` : 'See book'); };
export const SOURCE_BOOK: Record<string, string> = { XGtE: 'Xanathar’s Guide to Everything', TCoE: 'Tasha’s Cauldron of Everything', SRD: 'SRD 5.1', EGtW: 'Explorer’s Guide to Wildemount', VGtM: 'Volo’s Guide to Monsters', PHB: 'Player’s Handbook' };
export const crLabel = (cr: number) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr));

/** Checks an own entry from the client: known fields, short texts. */
export function parseCustom(v: unknown): Omit<CustomRule, 'id' | 'author' | 'mine' | 'updatedAt'> | string {
  const o = v as Record<string, unknown> | null; if (!o || typeof o !== 'object') return 'Nothing to save.';
  const txt = (x: unknown, n: number) => (typeof x === 'string' ? x.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n) : '');
  const slug = (x: unknown) => (typeof x === 'string' && /^[a-z0-9][a-z0-9:-]{0,119}$/.test(x) ? x : null);
  if (o.kind !== 'subclass' && o.kind !== 'spell' && o.kind !== 'feature') return 'Choose what it is.';
  const name = txt(o.name, 120); if (!name) return 'Give it a name.';
  const level = o.level === undefined || o.level === null || o.level === '' ? 0 : Number(o.level); if (!Number.isInteger(level) || level < 0 || level > (o.kind === 'spell' ? 9 : 20)) return 'The level does not fit.';
  const classSlug = slug(o.classSlug); if (o.kind !== 'spell' && !classSlug) return 'Choose a class.';
  const d = (o.data && typeof o.data === 'object' ? o.data : {}) as Record<string, unknown>, data: CustomData = {};
  for (const [k, n] of [['note', 1500], ['dice', 40], ['action', 40], ['range', 60], ['uses', 60], ['book', 80], ['page', 12], ['school', 30]] as const) { const t = txt(d[k], n); if (t) data[k] = t; }
  if (Array.isArray(d.levels)) { const l = [...new Set(d.levels.map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= 20).sort((a, b) => a - b); if (l.length) data.levels = l; }
  return { kind: o.kind, name, classSlug, subclassSlug: slug(o.subclassSlug), level, data };
}

/** Which subclass a sheet names (its own line, else in the class line). */
export const subclassOf = (sheet: Pick<CharacterSheet, 'details'>, subs: RuleSubclass[]): RuleSubclass | undefined => {
  const t = sheet.details.filter((d) => /class|archetype|path|circle|domain|tradition/i.test(d.label)).map((d) => d.value.toLowerCase()).join(' | ');
  return subs.filter((s) => t.includes(s.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
};
