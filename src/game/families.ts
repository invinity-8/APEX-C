/** APEX 3.3 – the drawers of the Enemy Library: every creature belongs to exactly one family, by its type and name. */
import { creatureFor } from './creatureKinds.js';
import type { StatBlock } from './bestiary.js';
import { crXp } from './encounters.js';
import type { EnemyGroup } from './groups.js';

export interface Family { id: string; label: string; icon: string; realm: 'People' | 'Animals' | 'Monsters' | 'Beyond' }
export const FAMILIES: Family[] = [
  { id: 'folk', label: 'Townsfolk', icon: '🧑‍🌾', realm: 'People' }, { id: 'fighters', label: 'Soldiers & bandits', icon: '🗡', realm: 'People' }, { id: 'casters', label: 'Mages, priests & cults', icon: '🔮', realm: 'People' },
  { id: 'greenskins', label: 'Goblins, orcs & kin', icon: '👺', realm: 'People' }, { id: 'peoples', label: 'Other peoples', icon: '🧝', realm: 'People' }, { id: 'lycans', label: 'Shapechangers', icon: '🌕', realm: 'People' },
  { id: 'canines', label: 'Dogs, wolves & foxes', icon: '🐺', realm: 'Animals' }, { id: 'cats', label: 'Cats', icon: '🐅', realm: 'Animals' }, { id: 'bears', label: 'Bears & badgers', icon: '🐻', realm: 'Animals' }, { id: 'hoofed', label: 'Hoofed animals', icon: '🦌', realm: 'Animals' }, { id: 'mounts', label: 'Horses & mounts', icon: '🐎', realm: 'Animals' },
  { id: 'giants-animal', label: 'Elephants, apes & other giants', icon: '🐘', realm: 'Animals' }, { id: 'birds', label: 'Birds & bats', icon: '🦅', realm: 'Animals' }, { id: 'reptiles', label: 'Snakes, lizards & frogs', icon: '🐍', realm: 'Animals' }, { id: 'dinosaurs', label: 'Dinosaurs', icon: '🦖', realm: 'Animals' }, { id: 'water', label: 'Water creatures', icon: '🦈', realm: 'Animals' }, { id: 'vermin', label: 'Spiders, rats & insects', icon: '🕷', realm: 'Animals' },
  { id: 'monstrosities', label: 'Monstrosities', icon: '🦁', realm: 'Monsters' }, { id: 'dragons', label: 'Dragons', icon: '🐉', realm: 'Monsters' }, { id: 'giants', label: 'Giants, ogres & trolls', icon: '👹', realm: 'Monsters' }, { id: 'constructs', label: 'Constructs', icon: '🗿', realm: 'Monsters' }, { id: 'plants', label: 'Plants & fungi', icon: '🌿', realm: 'Monsters' }, { id: 'oozes', label: 'Oozes', icon: '🟢', realm: 'Monsters' }, { id: 'aberrations', label: 'Aberrations', icon: '👁', realm: 'Monsters' },
  { id: 'undead', label: 'Undead', icon: '💀', realm: 'Beyond' }, { id: 'fiends', label: 'Demons & devils', icon: '😈', realm: 'Beyond' }, { id: 'fey', label: 'Fey & hags', icon: '🧚', realm: 'Beyond' }, { id: 'celestials', label: 'Celestials', icon: '👼', realm: 'Beyond' }, { id: 'elementals', label: 'Elementals & genies', icon: '🔥', realm: 'Beyond' },
];
const KIND: Record<string, string> = Object.fromEntries(Object.entries({
  canines: 'wolf winterwolf ghostwolf worg dog wardog mastiff husky pug hyena jackal hellhound blinkdog cerberus guarddog3 fox firefox kitsune', cats: 'housecat lynx cat lioness tiger leopard snowleopard cheetah panther sabertooth', bears: 'bear blackbear polarbear badger weasel',
  hoofed: 'deer doe elk moose spectralstag goat billygoat ram sheep cow ox bull bison pig boar giraffe zebra llama alpaca', mounts: 'horse wildhorse warhorse pony donkey mule camel unicorn pegasus skelhorse', 'giants-animal': 'elephant mammoth rhino hippo ape',
  birds: 'eagle owl raven vulture roc bat chicken duck swan', reptiles: 'snake cobra lizard crocodile frog turtle', dinosaurs: 'raptor trex triceratops', water: 'shark fish octopus crab seaserpent jellyfish kraken boat', vermin: 'spider scorpion beetle centipede rat rabbit squirrel hedgehog snail butterfly',
}).flatMap(([f, l]) => l.split(' ').map((k) => [k, f])));
export function familyOf(b: Pick<StatBlock, 'name' | 'type' | 'creature'>): string {
  const t = b.type.toLowerCase(), n = b.name.toLowerCase();
  if (/shapechanger/.test(t) && !/undead/.test(t)) return 'lycans';
  if (/dinosaur/.test(t)) return 'dinosaurs';
  if (/^beast/.test(t)) return KIND[b.creature?.kind ?? creatureFor(`${b.name} ${b.type}`)?.kind ?? ''] ?? 'giants-animal';
  const direct: Array<[RegExp, string]> = [[/^dragon/, 'dragons'], [/^giant/, 'giants'], [/^construct/, 'constructs'], [/^plant/, 'plants'], [/^ooze/, 'oozes'], [/^aberration/, 'aberrations'], [/^undead/, 'undead'], [/^fiend/, 'fiends'], [/^fey/, 'fey'], [/^celestial/, 'celestials'], [/^elemental/, 'elementals'], [/^monstrosity/, 'monstrosities']];
  for (const [re, f] of direct) if (re.test(t)) return f;
  if (/goblin|orc|gnoll|kobold|bugbear/.test(`${t} ${n}`)) return 'greenskins';
  if (/\((elf|dwarf|sahuagin|merfolk|lizardfolk|gnome|halfling|dragonborn|tiefling)/.test(t)) return 'peoples';
  if (/mage|wizard|priest|acolyte|cult|druid|necromancer|witch|sorcer|warlock|cleric|shaman/.test(n)) return 'casters';
  if (/commoner|noble|innkeeper|merchant|smith|farmer|beggar|bard|villager|peasant|child|servant|sailor/.test(n)) return 'folk';
  return /humanoid/.test(t) ? 'fighters' : 'monstrosities';
}
/** A suggestion for a group around one creature: a leader if there is one, and as many of its own as make a fair fight. */
export function suggestGroup(b: StatBlock, all: StatBlock[], seed = 0): EnemyGroup {
  const fam = familyOf(b), kin = all.filter((x) => x.id !== b.id && !x.elite && familyOf(x) === fam && crXp(x.cr) > 0), xp = crXp(b.cr) || 10, pick = <T>(l: T[]) => l[Math.abs(seed * 7 + l.length) % l.length];
  const chief = kin.filter((x) => crXp(x.cr) > xp * 1.4 && crXp(x.cr) < xp * 9), minor = kin.filter((x) => crXp(x.cr) < xp * 0.7 && crXp(x.cr) >= xp * 0.08);
  const big = xp >= 1800, own = big ? 1 : xp >= 450 ? 2 : xp >= 100 ? 3 : 4, members = [{ templateId: b.id, count: own }];
  if (chief.length && !big) members.unshift({ templateId: pick(chief).id, count: 1 }); if (minor.length) members.push({ templateId: pick(minor).id, count: big ? 4 : 2 });
  const f = FAMILIES.find((x) => x.id === fam);
  return { id: `grp-${b.id}-${(Math.abs(seed * 7919 + 13) % 46656).toString(36)}`.slice(0, 40), name: `${b.name}${own > 1 ? ' pack' : ' and followers'}`.slice(0, 40), icon: f?.icon ?? '⚔', color: b.color, members, note: '', source: 'custom' };
}
