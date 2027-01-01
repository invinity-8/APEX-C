/**
 * APEX 4.8 – the artificer's infusions, tied to the item system: magic put into PLAIN gear. Only a common piece without
 * modifiers takes it, so an infusion never comes on top of what rares and uniques already do; it gives a use to good white
 * bases instead. Few at a time, a short list that grows with the level, and the magic leaves when the next one is made.
 */
import { uniqueDef } from './items/uniques.js';
import type { Item, Token } from './types.js';

export type InfusionId = 'weapon' | 'repeating' | 'defense' | 'focus' | 'mind' | 'repulsion' | 'goggles' | 'cloak-elven' | 'boots-elven' | 'spider' | 'eagle' | 'winterlands' | 'protection' | 'archery';
export interface Infusion { id: InfusionId; name: string; icon: string; level: number; text: string; fits: (i: Item) => boolean; /** modifiers it lends */ mods?: (lvl: number) => Array<{ modId: string; tier: number; value: number }>; /** an artifact it copies */ copies?: string }
const kind = (re: RegExp) => (i: Item) => !!i.equip && re.test(i.equip.kind), ranged = (i: Item) => i.equip?.kind === 'weapon' && !!i.equip.properties?.includes('ammunition' as never);
const up = (lvl: number) => (lvl >= 10 ? 2 : 1);
const copy = (id: InfusionId, name: string, icon: string, level: number, copies: string, re: RegExp, text: string): Infusion => ({ id, name, icon, level, text, fits: kind(re), copies });
export const INFUSIONS: Infusion[] = [
  { id: 'weapon', name: 'Enhanced Weapon', icon: '⚔', level: 2, text: '+1 to attack rolls with this weapon, +2 from level 10.', fits: kind(/^weapon$/), mods: (l) => [{ modId: 'to-hit', tier: 1, value: up(l) }] },
  { id: 'repeating', name: 'Repeating Shot', icon: '🏹', level: 2, text: 'A bow or crossbow makes its own ammunition and never has to be loaded; +1 to attack rolls.', fits: ranged, mods: () => [{ modId: 'to-hit', tier: 1, value: 1 }] },
  { id: 'defense', name: 'Enhanced Defense', icon: '🛡', level: 2, text: '+1 Armour Class from armour or a shield, +2 from level 10.', fits: kind(/^(armor|shield)$/), mods: (l) => [{ modId: 'ac', tier: 1, value: up(l) }] },
  { id: 'focus', name: 'Enhanced Arcane Focus', icon: '🔮', level: 2, text: '+1 to spell attack rolls while you hold this focus.', fits: kind(/^focus$/), mods: () => [{ modId: 'spell-attack', tier: 1, value: 1 }] },
  { id: 'mind', name: 'Mind Sharpener', icon: '🧠', level: 2, text: '+3 to saves that keep your concentration, from armour or a robe.', fits: kind(/^armor$/), mods: () => [{ modId: 'clear-thought', tier: 3, value: 3 }] },
  copy('goggles', 'Replicate: Goggles of Night', '🥽', 2, 'art-goggles-of-night', /^head$/, 'Any plain headgear shows you the dark for 60 ft.'),
  { id: 'repulsion', name: 'Repulsion Shield', icon: '🔰', level: 6, text: '+1 Armour Class, and a melee attack that misses you costs the attacker 4 damage.', fits: kind(/^shield$/), mods: () => [{ modId: 'ac', tier: 1, value: 1 }, { modId: 'retort', tier: 2, value: 4 }] },
  copy('cloak-elven', 'Replicate: Cloak of Elvenkind', '🧥', 6, 'art-cloak-of-elvenkind', /^cloak$/, 'A plain cloak that is hard to see.'), copy('boots-elven', 'Replicate: Boots of Elvenkind', '🥾', 6, 'art-boots-of-elvenkind', /^boots$/, 'Plain boots that make no sound.'), copy('spider', 'Replicate: Slippers of Spider Climbing', '🕷', 6, 'art-slippers-of-spider-climbing', /^boots$/, 'Plain boots that hold on to walls.'), copy('eagle', 'Replicate: Eyes of the Eagle', '🦅', 6, 'art-eyes-of-the-eagle', /^head$/, 'Plain headgear that sees far.'),
  copy('winterlands', 'Replicate: Boots of the Winterlands', '❄', 10, 'art-boots-of-the-winterlands', /^boots$/, 'Plain boots against cold and bad ground.'), copy('archery', 'Replicate: Bracers of Archery', '🎯', 10, 'art-bracers-of-archery', /^gloves$/, 'Plain gloves for bows.'), copy('protection', 'Replicate: Cloak of Protection', '✨', 10, 'art-cloak-of-protection', /^cloak$/, '+1 Armour Class and saving throws from a plain cloak.'),
];
export const infusion = (id: unknown) => INFUSIONS.find((x) => x.id === id);
/** How many things may be infused at once. */
export const infusionsAt = (lvl: number) => (lvl < 2 ? 0 : 2 + [6, 10, 14, 18].filter((l) => lvl >= l).length);
/** Why this thing does not take this infusion; null when it does. */
export function infusionProblem(x: Infusion, i: Item, lvl: number): string | null {
  if (lvl < x.level) return `${x.name} comes at artificer level ${x.level}.`;
  if (i.infusion) return `${i.name} is already infused.`;
  if (!i.equip || !x.fits(i)) return `${x.name} does not fit ${i.name}.`;
  if (i.uniqueId || i.identified === false || (i.rarity && i.rarity !== 'normal') || i.mods?.length) return 'Only plain, non-magical things take an infusion.';
  return null;
}
export function infuse(i: Item, x: Infusion, by: string, lvl: number): void {
  i.infusion = { id: x.id, by, ...(x.copies ? { was: { name: i.name, ...(i.rarity ? { rarity: i.rarity } : {}), description: i.description } } : {}) }; i.rev = (i.rev ?? 0) + 1;
  if (x.copies) { const d = uniqueDef(x.copies)!; i.uniqueId = d.id; i.name = `${d.name} (infused)`; i.rarity = 'artifact'; } else i.mods = x.mods!(lvl);
}
export function unfuse(i: Item): void {
  const f = i.infusion; if (!f) return; delete i.infusion; delete i.mods; i.rev = (i.rev ?? 0) + 1;
  if (f.was) { delete i.uniqueId; delete i.used; i.name = f.was.name; i.description = f.was.description; if (f.was.rarity) i.rarity = f.was.rarity; else delete i.rarity; }
}
/** Everything somebody has infused, whoever carries it. */
export const infusedBy = (tokens: Record<string, Token>, by: string): Item[] => Object.values(tokens).flatMap((t) => [...t.inventory, ...(t.stash ?? [])].filter((i) => i.infusion?.by === by));
