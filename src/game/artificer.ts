/** APEX 4.4 – the artificer as numbers (Tasha's Cauldron): hit die, saves, spell table, feature names. The texts come from the group's own books. */
import type { ClassBook, RuleClass, RuleFeature } from './rules5e.js';

export const ARTIFICER: RuleClass = { slug: 'artificer', name: 'Artificer', hitDie: 8, spellAbility: 'int', saves: ['con', 'int'], proficiencies: ['Light Armor', 'Medium Armor', 'Shields', 'Simple Weapons', 'Thieves’ Tools', 'Tinker’s Tools', 'one kind of artisan’s tools'], skills: { choose: 2, from: ['Arcana', 'History', 'Investigation', 'Medicine', 'Nature', 'Perception', 'Sleight of Hand'] }, subclassAt: 3 };
const HALF = [[2], [2], [3], [3], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2], [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2]];
const NAMES: Array<[number, string]> = [[1, 'Magical Tinkering'], [1, 'Spellcasting'], [2, 'Infuse Item'], [3, 'The Right Tool for the Job'], [6, 'Tool Expertise'], [7, 'Flash of Genius'], [10, 'Magic Item Adept'], [11, 'Spell-Storing Item'], [14, 'Magic Item Savant'], [18, 'Magic Item Master'], [20, 'Soul of Artifice']];
const slug = (n: string) => `artificer-${n.toLowerCase().replace(/[^a-z]+/g, '-')}`;
/** The class table; `texts`: the features of the group's own book, which take the place of the bare names. */
export function artificerBook(texts: RuleFeature[]): ClassBook {
  const main = NAMES.map(([level, name]): RuleFeature => texts.find((f) => !f.subclassSlug && !f.parent && f.name.toLowerCase().replace(/[^a-z]+/g, '') === name.toLowerCase().replace(/[^a-z]+/g, '')) ?? { slug: slug(name), name, level, description: 'See book: Tasha’s Cauldron of Everything', subclassSlug: null, parent: null });
  return {
    slug: 'artificer', subclassLevels: {},
    levels: HALF.map((slots, i) => ({ level: i + 1, pb: 2 + Math.floor(i / 4), cantrips: i + 1 >= 14 ? 4 : i + 1 >= 10 ? 3 : 2, known: null, slots: Array.from({ length: 9 }, (_, k) => slots[k] ?? 0), specific: { infusions_known: i + 1 >= 2 ? 4 + 2 * [6, 10, 14, 18].filter((l) => i + 1 >= l).length : 0, infused_items: i + 1 >= 2 ? 2 + [6, 10, 14, 18].filter((l) => i + 1 >= l).length : 0 } })),
    features: [...main, ...[4, 8, 12, 16, 19].map((level): RuleFeature => ({ slug: `artificer-asi-${level}`, name: 'Ability Score Improvement', level, description: '', subclassSlug: null, parent: null })), ...texts.filter((f) => f.subclassSlug || f.parent)].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)),
  };
}
