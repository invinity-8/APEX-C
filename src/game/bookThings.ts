/**
 * APEX 4.2 – peoples, subclasses and magic items of the later books by name, with the bare facts (abilities, size, speed, languages,
 * rarity). No rules text: “See book” stands there until the group's own database or an own entry has a note.
 */
import type { RuleRace, RuleSubclass, RuleSubrace, RuleThing } from './rules5e.js';
import { slugOf, type Book } from './bookSpells.js';

const AB: Record<string, string> = { S: 'str', D: 'dex', C: 'con', I: 'int', W: 'wis', H: 'cha' };
const bonus = (t: string) => (t.match(/[SDCIWH][+-]\d/g) ?? []).map((x) => ({ ability: AB[x[0]], bonus: Number(x.slice(1)) }));
const race = (source: Book, name: string, ab: string, size: string, speed: number, languages: string, about: string, choose?: number): RuleRace => ({ slug: slugOf(name), name, speed, size, bonuses: bonus(ab), ...(choose ? { choose } : {}), languages: languages.split(', '), about, source });
export const BOOK_RACES: RuleRace[] = [
  race('VGtM', 'Aasimar', 'H+2', 'Medium', 30, 'Common, Celestial', 'Darkvision, resistance to necrotic and radiant damage, a healing touch and the light cantrip.'),
  race('VGtM', 'Bugbear', 'S+2 D+1', 'Medium', 30, 'Common, Goblin', 'Darkvision, long arms (5 ft more reach on your turn), strong for its size, quiet, hits hard from surprise.'),
  race('VGtM', 'Firbolg', 'W+2 S+1', 'Medium', 30, 'Common, Elvish, Giant', 'Forest folk with a little magic: detect magic, disguise self, a moment of invisibility; beasts and plants understand them.'),
  race('VGtM', 'Goblin', 'D+2 C+1', 'Small', 30, 'Common, Goblin', 'Darkvision, a fury against the bigger ones, and a nimble escape: Disengage or Hide as a bonus action.'),
  race('VGtM', 'Goliath', 'S+2 C+1', 'Medium', 30, 'Common, Giant', 'Mountain born, trained in Athletics, strong for its size, shrugs off part of a blow once per rest.'),
  race('VGtM', 'Hobgoblin', 'C+2 I+1', 'Medium', 30, 'Common, Goblin', 'Darkvision, trained with two martial weapons and light armour, saves face when a roll fails.'),
  race('VGtM', 'Kenku', 'D+2 W+1', 'Medium', 30, 'Common, Auran', 'Copies writing and craft perfectly, speaks only in sounds it has heard.'),
  race('VGtM', 'Kobold', 'D+2', 'Small', 30, 'Common, Draconic', 'Darkvision, fights best next to friends, suffers in sunlight.'),
  race('VGtM', 'Lizardfolk', 'C+2 W+1', 'Medium', 30, 'Common, Draconic', 'Bite, natural armour (13 + Dexterity), swims 30 ft, holds its breath, makes tools from what it kills.'),
  race('VGtM', 'Orc', 'S+2 C+1', 'Medium', 30, 'Common, Orc', 'Darkvision, runs at its foe as a bonus action, strong for its size.'),
  race('VGtM', 'Tabaxi', 'D+2 H+1', 'Medium', 30, 'Common, one of your choice', 'Darkvision, a burst of speed, claws, climbs 20 ft, trained in Perception and Stealth.'),
  race('VGtM', 'Triton', 'S+1 C+1 H+1', 'Medium', 30, 'Common, Primordial', 'Breathes water, swims 30 ft, resistance to cold, a little magic of fog, wind and water.'),
  race('VGtM', 'Yuan-ti Pureblood', 'H+2 I+1', 'Medium', 30, 'Common, Abyssal, Draconic', 'Darkvision, resists magic, immune to poison, a little serpent magic.'),
  // these two replace the abilities of other dragonborn, so they stand on their own
  race('EGtW', 'Draconblood Dragonborn', 'I+2 H+1', 'Medium', 30, 'Common, Draconic', 'Breath weapon, darkvision and a commanding presence once per rest.'),
  race('EGtW', 'Ravenite Dragonborn', 'S+2 C+1', 'Medium', 30, 'Common, Draconic', 'Breath weapon, darkvision and a strike back at whoever hits you.'),
  race('TCoE', 'Custom Lineage', '', 'Small or Medium', 30, 'Common, one of your choice', '+2 to one ability of your choice, one feat, and darkvision or a skill.'),
];
const sub = (source: Book, raceSlug: string, name: string, ab: string, description: string): RuleSubrace => ({ slug: slugOf(name), raceSlug, name, description, bonuses: bonus(ab), source });
export const BOOK_SUBRACES: RuleSubrace[] = [
  sub('PHB', 'dwarf', 'Mountain Dwarf', 'S+2', 'Strong and tall for a dwarf; trained with light and medium armour.'), sub('PHB', 'elf', 'Wood Elf', 'W+1', 'Fleet of foot (35 ft); hides behind leaves, rain and snow.'), sub('PHB', 'elf', 'Drow', 'H+1', 'Sees 120 ft in the dark, suffers in sunlight; dancing lights, faerie fire (level 3) and darkness (level 5).'),
  sub('PHB', 'halfling', 'Stout Halfling', 'C+1', 'Hardy: advantage on saves against poison, resistant to it.'), sub('PHB', 'gnome', 'Forest Gnome', 'D+1', 'The minor illusion cantrip; small beasts understand you.'),
  sub('PHB', 'human', 'Variant', '', '+1 to two scores of your choice, one skill and one feat – instead of +1 to everything.'),
  sub('VGtM', 'aasimar', 'Protector Aasimar', 'W+1', 'From level 3: wings of light for a minute, extra radiant damage.'), sub('VGtM', 'aasimar', 'Scourge Aasimar', 'C+1', 'From level 3: a consuming light that burns everybody near – you too.'), sub('VGtM', 'aasimar', 'Fallen Aasimar', 'S+1', 'From level 3: a frightening shroud, extra necrotic damage.'),
  sub('EGtW', 'elf', 'Pallid Elf', 'W+1', 'Keen in Insight and Investigation; light, sleep and invisibility of the moon.'), sub('EGtW', 'halfling', 'Lotusden Halfling', 'W+1', 'Druidcraft, entangle and spike growth; hard to track in the woods.'),
];
const subs = (source: Book, list: string): RuleSubclass[] => list.trim().split('\n').flatMap((l) => { const [cls, levels, names] = l.trim().split(';'); return names.split(',').map((n) => ({ slug: `${cls}-${slugOf(n)}`, classSlug: cls, name: n.trim(), source: source as RuleSubclass['source'], featureLevels: levels.split(' ').map(Number) })); });
export const BOOK_SUBCLASSES: RuleSubclass[] = [
  ...subs('EGtW', `fighter;3 7 10 15 18;Echo Knight
wizard;2 6 10 14;Chronurgy Magic,Graviturgy Magic`),
  ...subs('PHB', `barbarian;3 6 10 14;Totem Warrior
bard;3 6 14;Valor
cleric;1 2 6 8 17;Knowledge,Light,Nature,Tempest,Trickery,War
druid;2 6 10 14;Moon
fighter;3 7 10 15 18;Battle Master,Eldritch Knight
monk;3 6 11 17;Shadow,Four Elements
paladin;3 7 15 20;Ancients,Vengeance
ranger;3 7 11 15;Beast Master
rogue;3 9 13 17;Arcane Trickster,Assassin
sorcerer;1 6 14 18;Wild Magic
warlock;1 6 10 14;Archfey,Great Old One
wizard;2 6 10 14;Abjuration,Conjuration,Divination,Enchantment,Illusion,Necromancy,Transmutation`),
];
const items = (source: Book, rarity: string, category: string, names: string): RuleThing[] => names.split(';').map((n) => ({ slug: slugOf(n), name: n.trim(), category, note: rarity, source }));
export const BOOK_ITEMS: RuleThing[] = [
  ...items('XGtE', 'Common', 'Wondrous Items', 'Bead of Nourishment;Bead of Refreshment;Boots of False Tracks;Candle of the Deep;Charlatan’s Die;Cloak of Billowing;Cloak of Many Fashions;Clockwork Amulet;Clothes of Mending;Dark Shard Amulet;Dread Helm;Ear Horn of Hearing;Enduring Spellbook;Ersatz Eye;Hat of Vermin;Hat of Wizardry;Heward’s Handy Spice Pouch;Horn of Silent Alarm;Instrument of Illusions;Instrument of Scribing;Lock of Trickery;Mystery Key;Orb of Direction;Orb of Time;Perfume of Bewitching;Pipe of Smoke Monsters;Pole of Angling;Pole of Collapsing;Pot of Awakening;Rope of Mending;Ruby of the War Mage;Talking Doll;Tankard of Sobriety;Veteran’s Cane'),
  ...items('XGtE', 'Common', 'Armor', 'Armor of Gleaming;Cast-Off Armor;Shield of Expression;Smoldering Armor'), ...items('XGtE', 'Common', 'Weapon', 'Moon-Touched Sword;Unbreakable Arrow;Walloping Ammunition'), ...items('XGtE', 'Common', 'Staff', 'Staff of Adornment;Staff of Birdcalls;Staff of Flowers'), ...items('XGtE', 'Common', 'Wand', 'Wand of Conducting;Wand of Pyrotechnics;Wand of Scowls;Wand of Smiles'),
  ...items('TCoE', 'Varies', 'Wondrous Items', 'Absorbing Tattoo;Barrier Tattoo;Spellwrought Tattoo;Eldritch Claw Tattoo;Illuminator’s Tattoo;Masquerade Tattoo;Coiling Grasp Tattoo;Blood Fury Tattoo;Ghost Step Tattoo;Lifewell Tattoo;Shadowfell Brand Tattoo;All-Purpose Tool;Amulet of the Devout;Arcane Grimoire;Bell Branch;Bloodwell Vial;Moon Sickle;Nature’s Mantle;Reveler’s Concertina;Rhythm-Maker’s Drum;Astral Shard;Elemental Essence Shard;Far Realm Shard;Feywild Shard;Outer Essence Shard;Shadowfell Shard;Astromancy Archive;Atlas of Endless Horizons;Crystalline Chronicle;Devotee’s Censer;Duplicitous Manuscript;Fulminating Treatise;Guardian Emblem;Heart Weaver’s Primer;Libram of Souls and Flesh;Lyre of Building;Planecaller’s Codex;Prosthetic Limb;Protective Verses;Alchemical Compendium;Cauldron of Rebirth'),
  ...items('TCoE', 'Artifact', 'Wondrous Items', 'Baba Yaga’s Mortar and Pestle;Crook of Rao;Demonomicon of Iggwilv;Luba’s Tarokka of Souls;Mighty Servant of Leuk-o;Teeth of Dahlver-Nar'),
  ...items('EGtW', 'Legendary', 'Vestiges of Divergence', 'Danoth’s Visor;Grimoire Infinitus;Hide of the Feral Guardian;Infiltrator’s Key;Stormgirdle;Verminshroud;Wreath of the Prism'), ...items('EGtW', 'Artifact', 'Arms of the Betrayers', 'Blade of Broken Mirrors;Grovelthrash;Lash of Shadows;Mace of the Black Crown;Ruin’s Wake;Silken Spite;The Bloody End;Will of the Talon'),
];
