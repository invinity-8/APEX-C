/**
 * APEX 4.2 – the spells of three later books as a catalogue: name, level, school, classes, casting time, range, duration, components –
 * facts only, no rules text (“See book” stands where the text would be). What a spell does on the map is in spellBook.ts, as numbers.
 * When the group's own database holds a spell with its text, that entry wins (server/rules.ts).
 */
export type Book = 'XGtE' | 'TCoE' | 'EGtW' | 'VGtM' | 'PHB';
export interface BookSpell { slug: string; name: string; level: number; school: string; classes: string[]; time: string; range: string; duration: string; components: string[]; concentration: boolean; ritual: boolean; book: Book }
const SCHOOL: Record<string, string> = { ab: 'Abjuration', co: 'Conjuration', di: 'Divination', en: 'Enchantment', ev: 'Evocation', il: 'Illusion', ne: 'Necromancy', tr: 'Transmutation' };
const CLASS: Record<string, string> = { A: 'artificer', B: 'bard', C: 'cleric', D: 'druid', P: 'paladin', R: 'ranger', S: 'sorcerer', K: 'warlock', W: 'wizard' };
const TIME: Record<string, string> = { a: '1 action', b: '1 bonus action', r: '1 reaction' };
// name ; level ; school ; classes ; time ; range ; duration (“c ” = concentration, “i” = instantaneous) ; components
const LIST: Record<'XGtE' | 'TCoE' | 'EGtW', string> = {
  XGtE: `Control Flames;0;tr;DSW;a;60 feet;Instantaneous or 1 hour;S
Create Bonfire;0;co;ADSKW;a;60 feet;c 1 minute;V,S
Frostbite;0;ev;ADSKW;a;60 feet;i;V,S
Gust;0;tr;DSW;a;30 feet;i;V,S
Infestation;0;co;DSKW;a;30 feet;i;V,S,M
Magic Stone;0;tr;ADK;b;Touch;1 minute;V,S
Mold Earth;0;tr;DSW;a;30 feet;Instantaneous or 1 hour;S
Primal Savagery;0;tr;D;a;Self;i;S
Shape Water;0;tr;DSW;a;30 feet;Instantaneous or 1 hour;S
Thunderclap;0;ev;ABDSKW;a;5 feet;i;S
Toll the Dead;0;ne;CKW;a;60 feet;i;V,S
Word of Radiance;0;ev;C;a;5 feet;i;V,M
Absorb Elements;1;ab;ADRSW;r;Self;1 round;S
Beast Bond;1;di;DR;a;Touch;c 10 minutes;V,S,M
Catapult;1;tr;ASW;a;60 feet;i;S
Cause Fear;1;ne;KW;a;60 feet;c 1 minute;V
Ceremony;1;ab;CP;1 hour;Touch;i;V,S,M;r
Chaos Bolt;1;ev;S;a;120 feet;i;V,S
Earth Tremor;1;ev;BDSW;a;10 feet;i;V,S
Ice Knife;1;co;DSW;a;60 feet;i;S,M
Snare;1;ab;ADRW;1 minute;Touch;8 hours;S,M
Zephyr Strike;1;tr;R;b;Self;c 1 minute;V
Aganazzar's Scorcher;2;ev;SW;a;30 feet;i;V,S,M
Dragon's Breath;2;tr;SW;b;Touch;c 1 minute;V,S,M
Dust Devil;2;co;DSW;a;60 feet;c 1 minute;V,S,M
Earthbind;2;tr;DSKW;a;300 feet;c 1 minute;V
Healing Spirit;2;co;DR;b;60 feet;c 1 minute;V,S
Maximilian's Earthen Grasp;2;tr;SW;a;30 feet;c 1 minute;V,S,M
Mind Spike;2;di;SKW;a;60 feet;c 1 hour;S
Pyrotechnics;2;tr;ABSW;a;60 feet;i;V,S
Shadow Blade;2;il;SKW;b;Self;c 1 minute;V,S
Skywrite;2;tr;ABDW;a;Sight;c 1 hour;V,S;r
Snilloc's Snowball Swarm;2;ev;SW;a;90 feet;i;V,S,M
Warding Wind;2;ev;BDSW;a;Self;c 10 minutes;V
Catnap;3;en;ABSW;a;30 feet;10 minutes;S,M
Enemies Abound;3;en;BSKW;a;120 feet;c 1 minute;V,S
Erupting Earth;3;tr;DSW;a;120 feet;i;V,S,M
Flame Arrows;3;tr;ADRSW;a;Touch;c 1 hour;V,S
Life Transference;3;ne;CW;a;30 feet;i;V,S
Melf's Minute Meteors;3;ev;SW;a;Self;c 10 minutes;V,S,M
Summon Lesser Demons;3;co;KW;a;60 feet;c 1 hour;V,S,M
Thunder Step;3;co;SKW;a;90 feet;i;V
Tidal Wave;3;co;DSW;a;120 feet;i;V,S,M
Tiny Servant;3;tr;AW;1 minute;Touch;8 hours;V,S
Wall of Sand;3;ev;W;a;90 feet;c 10 minutes;V,S,M
Wall of Water;3;ev;DSW;a;60 feet;c 10 minutes;V,S,M
Charm Monster;4;en;BDSKW;a;30 feet;1 hour;V,S
Elemental Bane;4;tr;ADKW;a;90 feet;c 1 minute;V,S
Find Greater Steed;4;co;P;10 minutes;30 feet;i;V,S
Guardian of Nature;4;tr;DR;b;Self;c 1 minute;V
Shadow of Moil;4;ne;K;a;Self;c 1 minute;V,S,M
Sickening Radiance;4;ev;SKW;a;120 feet;c 10 minutes;V,S
Storm Sphere;4;ev;SW;a;150 feet;c 1 minute;V,S
Summon Greater Demon;4;co;KW;a;60 feet;c 1 hour;V,S,M
Vitriolic Sphere;4;ev;SW;a;150 feet;i;V,S,M
Watery Sphere;4;co;DSW;a;90 feet;c 1 minute;V,S,M
Control Winds;5;tr;DSW;a;300 feet;c 1 hour;V,S
Danse Macabre;5;ne;KW;a;60 feet;c 1 hour;V,S
Dawn;5;ev;CW;a;60 feet;c 1 minute;V,S,M
Enervation;5;ne;SKW;a;60 feet;c 1 minute;V,S
Far Step;5;co;SKW;b;Self;c 1 minute;V
Holy Weapon;5;ev;CP;b;Touch;c 1 hour;V,S
Immolation;5;ev;SW;a;90 feet;c 1 minute;V
Infernal Calling;5;co;KW;1 minute;90 feet;c 1 hour;V,S,M
Maelstrom;5;ev;D;a;120 feet;c 1 minute;V,S,M
Negative Energy Flood;5;ne;KW;a;60 feet;i;V,M
Skill Empowerment;5;tr;ABSW;a;Touch;c 1 hour;V,S
Steel Wind Strike;5;co;RW;a;30 feet;i;S,M
Synaptic Static;5;en;BSKW;a;120 feet;i;V,S
Transmute Rock;5;tr;ADW;a;120 feet;Until dispelled;V,S,M
Wall of Light;5;ev;SKW;a;120 feet;c 10 minutes;V,S,M
Wrath of Nature;5;ev;DR;a;120 feet;c 1 minute;V,S
Bones of the Earth;6;tr;D;a;120 feet;i;V,S
Create Homunculus;6;tr;W;1 hour;Touch;i;V,S,M
Druid Grove;6;ab;D;10 minutes;Touch;24 hours;V,S,M
Investiture of Flame;6;tr;DSKW;a;Self;c 10 minutes;V,S
Investiture of Ice;6;tr;DSKW;a;Self;c 10 minutes;V,S
Investiture of Stone;6;tr;DSKW;a;Self;c 10 minutes;V,S
Investiture of Wind;6;tr;DSKW;a;Self;c 10 minutes;V,S
Mental Prison;6;il;SKW;a;60 feet;c 1 minute;S
Primordial Ward;6;ab;D;a;Self;c 1 minute;V,S
Scatter;6;co;SKW;a;30 feet;i;V
Soul Cage;6;ne;KW;r;60 feet;8 hours;V,S,M
Tenser's Transformation;6;tr;W;a;Self;c 10 minutes;V,S,M
Crown of Stars;7;ev;SKW;a;Self;1 hour;V,S
Power Word Pain;7;en;SKW;a;60 feet;i;V
Temple of the Gods;7;co;C;1 hour;120 feet;24 hours;V,S,M
Whirlwind;7;ev;DSW;a;300 feet;c 1 minute;V,M
Abi-Dalzim's Horrid Wilting;8;ne;SW;a;150 feet;i;V,S,M
Illusory Dragon;8;il;W;a;120 feet;c 1 minute;S
Maddening Darkness;8;ev;KW;a;150 feet;c 10 minutes;V,M
Mighty Fortress;8;co;W;1 minute;1 mile;i;V,S,M
Invulnerability;9;ab;W;a;Self;c 10 minutes;V,S,M
Mass Polymorph;9;tr;BSW;a;120 feet;c 1 hour;V,S,M
Psychic Scream;9;en;BSKW;a;90 feet;i;S`,
  TCoE: `Booming Blade;0;ev;ASKW;a;Self (5-foot radius);1 round;S,M
Green-Flame Blade;0;ev;ASKW;a;Self (5-foot radius);i;S,M
Lightning Lure;0;ev;ASKW;a;Self (15-foot radius);i;V
Mind Sliver;0;en;SKW;a;60 feet;1 round;V
Sword Burst;0;co;ASKW;a;Self (5-foot radius);i;V
Tasha's Caustic Brew;1;ev;ASW;a;Self (30-foot line);c 1 minute;V,S,M
Summon Beast;2;co;DR;a;90 feet;c 1 hour;V,S,M
Tasha's Mind Whip;2;en;SW;a;90 feet;1 round;V
Intellect Fortress;3;ab;ABSKW;a;30 feet;c 1 hour;V
Spirit Shroud;3;ne;CPKW;b;Self;c 1 minute;V,S
Summon Fey;3;co;DRKW;a;90 feet;c 1 hour;V,S,M
Summon Shadowspawn;3;co;KW;a;90 feet;c 1 hour;V,S,M
Summon Undead;3;ne;KW;a;90 feet;c 1 hour;V,S,M
Summon Aberration;4;co;KW;a;90 feet;c 1 hour;V,S,M
Summon Construct;4;co;AW;a;90 feet;c 1 hour;V,S,M
Summon Elemental;4;co;DRW;a;90 feet;c 1 hour;V,S,M
Summon Celestial;5;co;CP;a;90 feet;c 1 hour;V,S,M
Summon Fiend;6;co;KW;a;90 feet;c 1 hour;V,S,M
Tasha's Otherworldly Guise;6;tr;SKW;b;Self;c 1 minute;V,S,M
Dream of the Blue Veil;7;co;BSKW;10 minutes;20 feet;6 hours;V,S,M
Blade of Disaster;9;co;SKW;b;60 feet;c 1 minute;V,S`,
  EGtW: `Sapping Sting;0;ne;W;a;30 feet;i;V,S
Gift of Alacrity;1;di;W;1 minute;Touch;8 hours;V,S
Magnify Gravity;1;tr;W;a;60 feet;1 round;V,S
Fortune's Favor;2;di;W;1 minute;60 feet;1 hour;V,S,M
Immovable Object;2;tr;W;a;Touch;1 hour;V,S,M
Wristpocket;2;co;W;a;Self;c 1 hour;S;r
Pulse Wave;3;ev;W;a;Self (30-foot cone);i;V,S
Gravity Sinkhole;4;ev;W;a;120 feet;i;V,S,M
Temporal Shunt;5;tr;W;r;120 feet;1 round;V,S
Gravity Fissure;6;ev;W;a;Self (100-foot line);i;V,S,M
Tether Essence;7;ne;W;a;60 feet;c 1 hour;V,S,M
Dark Star;8;ev;W;a;150 feet;c 1 minute;V,S,M
Reality Break;8;co;W;a;60 feet;c 1 minute;V,S,M
Ravenous Void;9;ev;W;a;1,000 feet;c 1 minute;V,S,M
Time Ravage;9;ne;W;a;90 feet;i;V,S,M`,
};
export const slugOf = (name: string) => name.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const BOOK_SPELLS: BookSpell[] = (Object.keys(LIST) as Array<keyof typeof LIST>).flatMap((book) => LIST[book].split('\n').map((l) => { const [name, level, school, classes, time, range, dur, comp, rit] = l.trim().split(';'), conc = dur.startsWith('c '); return { slug: slugOf(name), name, level: Number(level), school: SCHOOL[school], classes: [...classes].map((c) => CLASS[c]), time: TIME[time] ?? time, range, duration: dur === 'i' ? 'Instantaneous' : conc ? `Concentration, up to ${dur.slice(2)}` : dur, components: comp.split(','), concentration: conc, ritual: rit === 'r', book }; }));
