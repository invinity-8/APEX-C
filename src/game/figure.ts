/**
 * APEX 2.1 – low-poly figure kit (data only; the 3D builder lives in components/map/lowpoly.ts).
 *
 * A figure is assembled from parts – body, head, face, hair, beard, headwear, torso, legs, boots, cloak, weapons,
 * extras – and a handful of colours. Players build their own hero; the GM uses the same kit for NPCs. Purely
 * cosmetic: never read by any rule.
 *
 * Humanoid enemies without a chosen look get one automatically: a preset picked from their name or type (bandit,
 * cultist, guard, orc …) with seeded variation per figure, so a gang of five bandits shows five different faces.
 */

import { ANCESTRIES } from './traits.js';

export const FIGURE_PARTS = {
  body: ['human', 'dwarf', 'elf', 'halfling', 'gnome', 'orc', 'goblin', 'tiefling', 'dragonborn', 'lizardfolk', 'skeleton', 'zombie', 'ogre'],
  sex: ['male', 'female'],
  build: ['average', 'slender', 'muscular', 'heavy', 'slim', 'stocky', 'broad'],
  head: ['round', 'square', 'oval', 'long', 'wide', 'pointed'],
  eyes: ['dots', 'wide', 'narrow', 'angry', 'sleepy', 'happy', 'glowing', 'patch', 'scarred', 'closed', 'hollow', 'almond', 'round', 'catlike', 'hooded', 'bright', 'deepset', 'upturned', 'downturned'],
  brows: ['none', 'thin', 'thick', 'angry', 'worried', 'bushy', 'arched', 'raised', 'unibrow', 'split', 'straight', 'rounded', 'sharp'],
  mouth: ['none', 'smile', 'flat', 'frown', 'open', 'grin', 'tusks', 'fangs', 'smirk', 'pout', 'lips', 'teeth', 'snarl', 'stern', 'laugh', 'full', 'thin', 'crooked'],
  nose: ['button', 'pointy', 'broad', 'hooked', 'none', 'small', 'snub', 'long', 'crooked', 'aquiline', 'roman', 'upturned', 'bulbous', 'flat'],
  ears: ['normal', 'pointed', 'long', 'big', 'none'],
  hair: ['none', 'buzz', 'short', 'messy', 'spiky', 'mohawk', 'bob', 'long', 'ponytail', 'bun', 'topknot', 'braids', 'curly', 'wild', 'sidecut', 'pigtails', 'slicked', 'undercut', 'afro', 'dreads', 'mullet', 'shaggy', 'flowing', 'tonsure', 'braid', 'crest', 'pageboy', 'swept', 'wavy', 'pixie', 'sidepart', 'cornrows', 'highpony', 'spacebuns', 'halfup', 'mane'],
  beard: ['none', 'stubble', 'moustache', 'handlebar', 'goatee', 'chin', 'full', 'long', 'forked', 'braided', 'mutton'],
  hat: ['none', 'hood', 'cowl', 'wizard', 'cap', 'bandana', 'headband', 'helmet', 'greathelm', 'horned', 'crown', 'circlet', 'tricorn', 'feathercap', 'strawhat', 'turban', 'skullcap', 'antlers', 'mask', 'bascinet', 'winged', 'kabuto', 'skullhelm', 'plaguemask'],
  horns: ['none', 'small', 'curled', 'ram', 'long'],
  torso: ['tunic', 'shirt', 'vest', 'robe', 'cultrobe', 'leather', 'studded', 'chain', 'scale', 'plate', 'rags', 'apron', 'coat', 'dress', 'furs', 'bare'],
  shoulders: ['none', 'pads', 'spiked', 'fur', 'plate'],
  belt: ['none', 'belt', 'sash', 'pouches', 'rope'],
  legs: ['trousers', 'shorts', 'skirt', 'robe', 'greaves', 'kilt', 'rags'],
  boots: ['boots', 'tall', 'sandals', 'bare', 'armored', 'wraps'],
  cloak: ['none', 'short', 'long', 'tattered', 'fur', 'cape', 'mantle'],
  back: ['none', 'backpack', 'quiver', 'bedroll', 'banner', 'scabbard', 'wings', 'batwings', 'fairywings', 'dragonwings', 'rucksack', 'framepack', 'satchel', 'spellpack', 'basket', 'furpack', 'tinkerpack', 'barrel', 'chestpack', 'spears', 'shieldback', 'crossedblades'],
  main: ['none', 'sword', 'longsword', 'greatsword', 'axe', 'greataxe', 'mace', 'hammer', 'warhammer', 'spear', 'halberd', 'dagger', 'scimitar', 'club', 'staff', 'quarterstaff', 'wand', 'bow', 'crossbow', 'torch', 'pick', 'scythe', 'flail', 'trident', 'lute', 'sickle', 'whip', 'rapier', 'katana', 'glaive', 'morningstar', 'maul', 'javelin', 'orb', 'book', 'holy'],
  off: ['none', 'trident', 'roundshield', 'kiteshield', 'towershield', 'buckler', 'dagger', 'book', 'lantern', 'orb', 'torch', 'holy', 'potion', 'handaxe', 'skull', 'wand', 'sword', 'scimitar', 'mace', 'hammer', 'club', 'sickle'],
  mount: ['none', 'horse', 'warhorse', 'pony', 'camel', 'wardog', 'lizard', 'pegasus', 'unicorn', 'nightmare', 'griffon', 'hippogriff', 'roc', 'wyvern', 'drake'],
  extra: ['none', 'necklace', 'scarf', 'amulet', 'earring', 'monocle', 'pipe', 'warpaint', 'tattoos', 'scar', 'freckles', 'blush'],
  /** APEX 2.4 – face sculpt and make-up (on top of eyes, brows, nose, mouth). */
  face: ['plain', 'cheekbones', 'strongjaw', 'softjaw', 'dimples', 'wrinkles', 'eyeliner', 'lipstick', 'nosering', 'beautymark', 'facetattoo', 'cheekscar', 'gaunt', 'chubby', 'heroic', 'delicate', 'round', 'weathered', 'stubbled', 'freckled', 'scowl'],
} as const;

export type FigurePartKey = keyof typeof FIGURE_PARTS;
type PartValue<K extends FigurePartKey> = (typeof FIGURE_PARTS)[K][number];

export const FIGURE_COLOURS = ['skin', 'hairColor', 'primary', 'secondary', 'leather', 'metal', 'eyeColor'] as const;
export type FigureColourKey = (typeof FIGURE_COLOURS)[number];

/** APEX 2.12 – fine proportions on top of the build, each −1 … +1 (0 = the build as it is). */
export const SHAPE_KEYS = ['height', 'legs', 'shoulders', 'head', 'mass'] as const;
export type ShapeKey = (typeof SHAPE_KEYS)[number];
export type FigureShape = Partial<Record<ShapeKey, number>>;
export const SHAPE_LABELS: Record<ShapeKey, string> = { height: 'Height', legs: 'Leg length', shoulders: 'Shoulders', head: 'Head size', mass: 'Bulk' };

export type FigureLook = { [K in FigurePartKey]: PartValue<K> } & { [K in FigureColourKey]: string } & { tail?: boolean; shape?: FigureShape; /** APEX 3.8 – what the worn items look like (gearLook only) */ outfit?: import('./outfit.js').Outfit; /** APEX 3.3 – which face (1–120): the fine differences between two people. */ faceNo?: number; /** APEX 3.3 – an animal's head on the shoulders (werewolves, gnolls …). */ beast?: BeastHead };
export const BEAST_HEADS = ['wolf', 'hyena', 'rat', 'boar', 'tiger', 'bear', 'bull', 'goat', 'lizard', 'stag'] as const;
export type BeastHead = (typeof BEAST_HEADS)[number];
export const FACES = 120;
/** The face of a figure: the chosen one, else one that follows from its colours and head. */
export const faceOf = (l: FigureLook) => l.faceNo ?? (hashText(`${l.skin}${l.hairColor}${l.eyeColor}${l.body}${l.sex}${l.head}`) % 60) + 1;

/** Colour palettes offered in the editor (any #rrggbb is valid). */
export const SKIN_TONES = ['#f6d7b8', '#eebf94', '#d9a06e', '#b97b4c', '#8d5a36', '#5e3b23', '#3e2716', '#9fb37a', '#6f8f4e', '#4f6b3a', '#b9585a', '#8e3b44', '#7d8fa3', '#c9c1b0', '#a0b8a8', '#d8c48a'];
export const HAIR_COLOURS = ['#1d1612', '#3b2516', '#6b4224', '#9a6a35', '#c79a55', '#e8cf8f', '#f2ecdc', '#8a8a8a', '#a33a22', '#d4602b', '#5a2a6e', '#2d4f8f', '#2f6b3a', '#c0c0c0', '#7a1f1f'];
export const CLOTH_COLOURS = ['#7a1f1f', '#b3261e', '#d4602b', '#d8b25a', '#e8d4a6', '#5c7a2a', '#2f6b3a', '#1f5a5a', '#2d4f8f', '#1f2f5a', '#5a2a6e', '#8e3b8e', '#3a2a1a', '#6b4a2b', '#8a8a8a', '#2a2a2a', '#f2ecdc', '#141210'];
export const METAL_COLOURS = ['#c8ccd2', '#9aa0a8', '#6b6f75', '#d8b25a', '#b87333', '#3a3d42', '#e8e8f0'];
export const EYE_COLOURS = ['#141210', '#3b5a8f', '#2f6b3a', '#6b4224', '#d8b25a', '#b3261e', '#7fd6ff', '#c97fff'];

export const DEFAULT_LOOK: FigureLook = {
  body: 'human', sex: 'male', build: 'average', head: 'round', eyes: 'dots', brows: 'thin', mouth: 'smile', nose: 'button', ears: 'normal',
  hair: 'short', beard: 'none', hat: 'none', horns: 'none', torso: 'tunic', shoulders: 'none', belt: 'belt', legs: 'trousers', boots: 'boots',
  cloak: 'none', back: 'none', main: 'sword', off: 'none', mount: 'none', extra: 'none', face: 'plain',
  skin: '#eebf94', hairColor: '#6b4224', primary: '#2d4f8f', secondary: '#e8d4a6', leather: '#6b4a2b', metal: '#c8ccd2', eyeColor: '#141210',
};

/** APEX 3.8 – what belongs to a person's clothes; armour, helmets and weapons come from the equipment alone. */
export const HARD_HATS: readonly string[] = ['helmet', 'greathelm', 'horned', 'bascinet', 'winged', 'kabuto', 'skullhelm'];
export const CIVIL_PARTS: Partial<Record<keyof typeof FIGURE_PARTS, readonly string[]>> = {
  hat: FIGURE_PARTS.hat.filter((x) => !HARD_HATS.includes(x)), torso: ['tunic', 'shirt', 'vest', 'robe', 'cultrobe', 'coat', 'dress', 'rags', 'apron', 'bare'],
  legs: FIGURE_PARTS.legs.filter((x) => x !== 'greaves'), boots: FIGURE_PARTS.boots.filter((x) => x !== 'armored'), back: FIGURE_PARTS.back.filter((x) => x !== 'quiver' && x !== 'scabbard'), shoulders: ['none'],
};
/** The same person without armour. */
export function civil(look: FigureLook): FigureLook {
  const off = (k: 'hat' | 'torso' | 'legs' | 'boots', plain: string) => (CIVIL_PARTS[k]!.includes(look[k]) ? look[k] : plain);
  return { ...look, hat: off('hat', 'none'), torso: off('torso', 'tunic'), legs: off('legs', 'trousers'), boots: off('boots', 'boots'), shoulders: 'none' } as FigureLook;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Validates a look from the client: every part from the catalogue, every colour #rrggbb. Unknown keys are dropped. */
export function parseLook(v: unknown): FigureLook | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(FIGURE_PARTS) as FigurePartKey[]) {
    const val = o[k] ?? DEFAULT_LOOK[k];
    if (!(FIGURE_PARTS[k] as readonly string[]).includes(val as string)) return null;
    out[k] = val;
  }
  for (const k of FIGURE_COLOURS) {
    const val = o[k] ?? DEFAULT_LOOK[k];
    if (typeof val !== 'string' || !HEX.test(val)) return null;
    out[k] = val.toLowerCase();
  }
  if (o.tail !== undefined) { if (typeof o.tail !== 'boolean') return null; if (o.tail) out.tail = true; }
  if (o.shape !== undefined) {
    if (!o.shape || typeof o.shape !== 'object' || Array.isArray(o.shape)) return null;
    const sh: FigureShape = {};
    for (const [k, val] of Object.entries(o.shape as Record<string, unknown>)) {
      if (!(SHAPE_KEYS as readonly string[]).includes(k) || typeof val !== 'number' || !Number.isFinite(val) || Math.abs(val) > 1) return null;
      const r = Math.round(val * 10) / 10;
      if (r) sh[k as ShapeKey] = r;
    }
    if (Object.keys(sh).length) out.shape = sh;
  }
  if (o.faceNo !== undefined) { if (!Number.isInteger(o.faceNo) || (o.faceNo as number) < 1 || (o.faceNo as number) > FACES) return null; out.faceNo = o.faceNo; }
  if (o.beast !== undefined) { if (!(BEAST_HEADS as readonly unknown[]).includes(o.beast)) return null; out.beast = o.beast; }
  return out as FigureLook;
}

export interface FigurePreset { id: string; label: string; group: 'hero' | 'npc' | 'monster'; look: Partial<FigureLook>; /** Parts the variation may swap (per figure). */ vary?: Partial<{ [K in FigurePartKey]: ReadonlyArray<PartValue<K>> }>; colours?: Partial<Record<FigureColourKey, readonly string[]>>; match?: RegExp;
  /** APEX 2.8 – touches for the other version of the preset (the woman of a male preset and vice versa). */ female?: Partial<FigureLook>; male?: Partial<FigureLook> }

const humanVary = { hair: ['short', 'messy', 'buzz', 'long', 'ponytail', 'bun', 'curly', 'none', 'sidecut', 'braids', 'slicked', 'undercut', 'shaggy', 'mullet', 'swept', 'braid', 'dreads', 'afro', 'wavy', 'pixie', 'sidepart', 'halfup', 'highpony', 'cornrows'], beard: ['none', 'none', 'stubble', 'moustache', 'goatee', 'full', 'chin'], eyes: ['dots', 'narrow', 'angry', 'wide', 'scarred', 'almond', 'round', 'hooded', 'bright'], brows: ['thin', 'thick', 'angry', 'bushy', 'arched', 'raised'], head: ['round', 'square', 'oval', 'long'], nose: ['button', 'pointy', 'broad', 'hooked', 'small', 'snub', 'aquiline', 'crooked'], mouth: ['smile', 'flat', 'smirk', 'lips', 'frown'], face: ['plain', 'plain', 'cheekbones', 'strongjaw', 'softjaw', 'dimples', 'beautymark', 'wrinkles'] } as const;
const anyHuman = { skin: SKIN_TONES.slice(0, 7), hairColor: HAIR_COLOURS.slice(0, 9) };

export const FIGURE_PRESETS: FigurePreset[] = [
  // heroes (starting points for players)
  { id: 'fighter', label: 'Fighter', group: 'hero', female: { hair: 'braid', build: 'muscular' }, look: { torso: 'chain', shoulders: 'pads', main: 'longsword', off: 'kiteshield', legs: 'greaves', boots: 'armored', primary: '#2d4f8f', secondary: '#d8b25a', beard: 'stubble' } },
  { id: 'barbarian', label: 'Barbarian', group: 'hero', female: { hair: 'wild', build: 'muscular' }, look: { build: 'broad', torso: 'furs', shoulders: 'fur', hair: 'wild', beard: 'braided', main: 'greataxe', legs: 'kilt', boots: 'wraps', extra: 'warpaint', primary: '#6b4a2b', secondary: '#7a1f1f', cloak: 'fur' } },
  { id: 'wizard', label: 'Wizard', group: 'hero', female: { hair: 'flowing', build: 'slender' }, look: { torso: 'robe', legs: 'robe', hat: 'wizard', beard: 'long', main: 'staff', off: 'book', primary: '#2d4f8f', secondary: '#d8b25a', hairColor: '#f2ecdc', build: 'slim', belt: 'sash' } },
  { id: 'sorcerer', label: 'Sorcerer', group: 'hero', female: { hair: 'wavy' }, look: { torso: 'coat', hair: 'spiky', main: 'wand', off: 'orb', primary: '#5a2a6e', secondary: '#d8b25a', eyes: 'glowing', eyeColor: '#c97fff', cloak: 'mantle' } },
  { id: 'warlock', label: 'Warlock', group: 'hero', female: { hair: 'long', hairColor: '#1d1612', face: 'lipstick' }, look: { body: 'tiefling', horns: 'curled', tail: true, skin: '#b9585a', torso: 'coat', main: 'wand', off: 'skull', primary: '#141210', secondary: '#7a1f1f', cloak: 'long', eyes: 'glowing', eyeColor: '#d8b25a' } },
  { id: 'rogue', label: 'Rogue', group: 'hero', look: { torso: 'leather', hat: 'hood', cloak: 'short', main: 'dagger', off: 'dagger', primary: '#2a2a2a', secondary: '#5c7a2a', belt: 'pouches', build: 'slim', extra: 'scarf' } },
  { id: 'ranger', label: 'Ranger', group: 'hero', female: { build: 'slender' }, look: { body: 'elf', ears: 'pointed', torso: 'leather', cloak: 'long', hat: 'hood', main: 'bow', back: 'quiver', primary: '#2f6b3a', secondary: '#6b4a2b', hair: 'long', hairColor: '#e8cf8f' } },
  { id: 'cleric', label: 'Cleric', group: 'hero', female: { hair: 'bun' }, look: { torso: 'scale', main: 'mace', off: 'holy', primary: '#f2ecdc', secondary: '#d8b25a', extra: 'amulet', hair: 'short', beard: 'full' } },
  { id: 'paladin', label: 'Paladin', group: 'hero', female: { hair: 'braid', build: 'muscular' }, look: { torso: 'plate', shoulders: 'plate', legs: 'greaves', boots: 'armored', hat: 'helmet', main: 'longsword', off: 'towershield', cloak: 'cape', primary: '#f2ecdc', secondary: '#d8b25a', metal: '#e8e8f0' } },
  { id: 'druid', label: 'Druid', group: 'hero', female: { hair: 'braids' }, look: { torso: 'robe', legs: 'robe', hat: 'antlers', main: 'staff', off: 'none', primary: '#5c7a2a', secondary: '#6b4a2b', hair: 'braids', extra: 'necklace', boots: 'wraps', cloak: 'tattered' } },
  { id: 'bard', label: 'Bard', group: 'hero', look: { body: 'halfling', torso: 'vest', hat: 'feathercap', main: 'lute', off: 'none', primary: '#b3261e', secondary: '#d8b25a', hair: 'curly', extra: 'blush', cloak: 'cape' } },
  { id: 'monk', label: 'Monk', group: 'hero', female: { hair: 'topknot', build: 'slender' }, look: { torso: 'robe', legs: 'trousers', boots: 'sandals', hair: 'none', belt: 'sash', main: 'staff', primary: '#d4602b', secondary: '#d8b25a', extra: 'none' } },
  { id: 'dwarf-hero', label: 'Dwarf warrior', group: 'hero', female: { hair: 'braids', build: 'stocky' }, look: { body: 'dwarf', build: 'stocky', beard: 'braided', hat: 'horned', torso: 'chain', main: 'warhammer', off: 'roundshield', primary: '#7a1f1f', hairColor: '#a33a22' } },
  { id: 'gnome-tinker', label: 'Gnome tinker', group: 'hero', female: { hair: 'pigtails' }, look: { body: 'gnome', ears: 'big', hair: 'wild', hairColor: '#d4602b', torso: 'apron', main: 'hammer', off: 'lantern', extra: 'monocle', back: 'backpack', primary: '#6b4a2b', secondary: '#1f5a5a' } },
  { id: 'dragonborn-hero', label: 'Dragonborn knight', group: 'hero', female: { build: 'muscular', hair: 'none' }, look: { body: 'dragonborn', skin: '#b9585a', tail: true, torso: 'scale', main: 'greatsword', shoulders: 'spiked', primary: '#1f2f5a', secondary: '#d8b25a', hair: 'none', horns: 'long' } },
  // APEX 2.3 – heroines
  { id: 'shieldmaiden', label: 'Shieldmaiden', group: 'hero', male: { beard: 'braided', build: 'broad' }, look: { sex: 'female', build: 'muscular', torso: 'scale', shoulders: 'fur', hair: 'braids', hairColor: '#e8cf8f', main: 'axe', off: 'roundshield', primary: '#2d4f8f', secondary: '#d8b25a', cloak: 'fur', extra: 'warpaint' } },
  { id: 'sorceress', label: 'Sorceress', group: 'hero', male: { torso: 'coat', legs: 'trousers', hair: 'long', beard: 'goatee' }, look: { sex: 'female', build: 'slender', torso: 'dress', legs: 'robe', hair: 'flowing', hairColor: '#7a1f1f', main: 'wand', off: 'orb', primary: '#5a2a6e', secondary: '#d8b25a', eyes: 'glowing', eyeColor: '#c97fff', extra: 'amulet', hat: 'circlet' } },
  { id: 'huntress', label: 'Huntress', group: 'hero', look: { sex: 'female', build: 'slender', body: 'elf', ears: 'pointed', torso: 'leather', hair: 'ponytail', hairColor: '#3b2516', main: 'bow', back: 'quiver', cloak: 'short', primary: '#2f6b3a', secondary: '#6b4a2b', boots: 'tall' } },
  { id: 'priestess', label: 'Priestess', group: 'hero', male: { hair: 'short', beard: 'full' }, look: { sex: 'female', build: 'average', torso: 'robe', legs: 'robe', hair: 'bun', hairColor: '#e8cf8f', main: 'mace', off: 'holy', primary: '#f2ecdc', secondary: '#d8b25a', extra: 'amulet', hat: 'circlet' } },
  { id: 'valkyrie', label: 'Valkyrie', group: 'hero', look: { sex: 'female', build: 'muscular', torso: 'plate', shoulders: 'plate', legs: 'greaves', boots: 'armored', hat: 'helmet', hair: 'braid', hairColor: '#e8cf8f', main: 'spear', off: 'kiteshield', back: 'wings', primary: '#f2ecdc', secondary: '#d8b25a' } },
  { id: 'witch', label: 'Witch', group: 'hero', male: { beard: 'long', hairColor: '#8a8a8a' }, look: { sex: 'female', build: 'heavy', torso: 'robe', legs: 'robe', hat: 'wizard', hair: 'long', hairColor: '#1d1612', main: 'staff', off: 'potion', primary: '#141210', secondary: '#5c7a2a', nose: 'hooked', extra: 'necklace' } },
  { id: 'rogue-f', label: 'Rogue (woman)', group: 'hero', look: { sex: 'female', build: 'slender', torso: 'leather', hat: 'hood', hair: 'bob', hairColor: '#1d1612', main: 'dagger', off: 'dagger', cloak: 'short', primary: '#2a2a2a', secondary: '#7a1f1f', belt: 'pouches', extra: 'scarf' } },
  { id: 'druidess', label: 'Druidess', group: 'hero', male: { torso: 'robe', beard: 'full' }, look: { sex: 'female', build: 'average', body: 'halfling', torso: 'dress', legs: 'robe', hair: 'curly', hairColor: '#d4602b', hat: 'antlers', main: 'staff', primary: '#5c7a2a', secondary: '#e8d4a6', extra: 'freckles', cloak: 'tattered' } },
  { id: 'brawler-f', label: 'Monk (woman)', group: 'hero', look: { sex: 'female', build: 'muscular', torso: 'vest', legs: 'trousers', boots: 'wraps', hair: 'topknot', hairColor: '#1d1612', belt: 'sash', main: 'none', primary: '#d4602b', secondary: '#d8b25a', skin: '#8d5a36' } },
  { id: 'paladin-f', label: 'Paladin (woman)', group: 'hero', look: { sex: 'female', build: 'heavy', torso: 'plate', shoulders: 'plate', legs: 'greaves', boots: 'armored', hair: 'swept', hairColor: '#6b4224', main: 'warhammer', off: 'towershield', cloak: 'cape', primary: '#7a1f1f', secondary: '#d8b25a' } },
  // NPCs (humanoid enemies and townsfolk) – `match` maps an enemy's name/type to its preset
  { id: 'bandit', label: 'Bandit', group: 'npc', match: /bandit|brigand|outlaw|highway/i, look: { torso: 'leather', hat: 'bandana', main: 'scimitar', off: 'none', primary: '#6b4a2b', secondary: '#7a1f1f', belt: 'pouches', extra: 'scar', mouth: 'grin' }, vary: { ...humanVary, hat: ['bandana', 'hood', 'none', 'cap', 'mask'], main: ['scimitar', 'dagger', 'club', 'axe', 'sword', 'crossbow'], off: ['none', 'trident', 'none', 'dagger', 'buckler'], torso: ['leather', 'vest', 'rags', 'studded'], cloak: ['none', 'tattered', 'short'] }, colours: { ...anyHuman, primary: ['#6b4a2b', '#3a2a1a', '#5c7a2a', '#2a2a2a', '#8a8a8a'], secondary: ['#7a1f1f', '#d4602b', '#1f5a5a', '#e8d4a6'] } },
  { id: 'bandit-captain', label: 'Bandit captain', group: 'npc', female: { hair: 'long', hairColor: '#3b2516' }, match: /captain|chief|boss/i, look: { torso: 'studded', hat: 'tricorn', main: 'scimitar', off: 'dagger', cloak: 'long', primary: '#3a2a1a', secondary: '#b3261e', beard: 'handlebar', extra: 'earring', belt: 'sash', shoulders: 'pads' } },
  { id: 'thug', label: 'Thug', group: 'npc', match: /thug|bruiser|enforcer/i, look: { build: 'broad', torso: 'vest', hair: 'buzz', main: 'club', off: 'none', primary: '#3a2a1a', secondary: '#8a8a8a', extra: 'tattoos', brows: 'angry', mouth: 'frown' }, vary: { ...humanVary, main: ['club', 'mace', 'flail', 'hammer'], hair: ['buzz', 'none', 'mohawk', 'short'] }, colours: anyHuman },
  { id: 'cultist', label: 'Cultist', group: 'npc', match: /cult|acolyte|zealot/i, look: { torso: 'cultrobe', legs: 'robe', hat: 'cowl', main: 'sickle', off: 'none', primary: '#5a1515', secondary: '#141210', extra: 'amulet', eyes: 'hollow', mouth: 'flat' }, vary: { main: ['sickle', 'dagger', 'dagger', 'scythe', 'staff'], off: ['none', 'trident', 'none', 'skull', 'book'], eyes: ['hollow', 'narrow', 'glowing', 'angry'] }, colours: { ...anyHuman, primary: ['#5a1515', '#3a0d0d', '#141210', '#2b1b3a'] } },
  { id: 'cult-fanatic', label: 'Cult fanatic', group: 'npc', female: { hair: 'long', hairColor: '#1d1612' }, match: /fanatic|priest of|high priest/i, look: { torso: 'cultrobe', legs: 'robe', hat: 'horned', main: 'staff', off: 'skull', primary: '#141210', secondary: '#7a1f1f', eyes: 'glowing', eyeColor: '#b3261e', cloak: 'long', extra: 'warpaint' } },
  { id: 'guard', label: 'Guard', group: 'npc', match: /guard|watch|soldier|militia|sentry/i, look: { torso: 'chain', hat: 'helmet', main: 'spear', off: 'roundshield', primary: '#1f2f5a', secondary: '#d8b25a', legs: 'trousers', boots: 'tall', shoulders: 'pads' }, vary: { ...humanVary, main: ['spear', 'spear', 'halberd', 'sword'], beard: ['none', 'moustache', 'stubble', 'full'] }, colours: anyHuman },
  { id: 'knight', label: 'Knight', group: 'npc', female: { hair: 'braid', build: 'muscular' }, match: /knight|veteran|champion/i, look: { torso: 'plate', shoulders: 'plate', legs: 'greaves', boots: 'armored', hat: 'greathelm', main: 'longsword', off: 'kiteshield', cloak: 'cape', primary: '#7a1f1f', secondary: '#d8b25a' } },
  { id: 'archer', label: 'Archer', group: 'npc', match: /archer|scout|hunter|sharpshoot/i, look: { torso: 'leather', hat: 'hood', main: 'bow', back: 'quiver', cloak: 'short', primary: '#2f6b3a', secondary: '#6b4a2b' }, vary: { ...humanVary, hat: ['hood', 'none', 'feathercap', 'cap'], main: ['bow', 'bow', 'crossbow'] }, colours: anyHuman },
  { id: 'mage', label: 'Mage', group: 'npc', female: { hair: 'flowing', hairColor: '#c0c0c0' }, match: /mage|wizard|sorcer|warlock|apprentice|necromancer/i, look: { torso: 'robe', legs: 'robe', hat: 'wizard', main: 'staff', off: 'orb', primary: '#1f2f5a', secondary: '#c0c0c0', beard: 'long', eyes: 'glowing', eyeColor: '#7fd6ff' } },
  { id: 'priest', label: 'Priest', group: 'npc', female: { hair: 'bun', hat: 'circlet' }, match: /priest|cleric|monk|abbot/i, look: { torso: 'robe', legs: 'robe', hair: 'none', main: 'mace', off: 'holy', primary: '#f2ecdc', secondary: '#d8b25a', extra: 'amulet' } },
  { id: 'pirate', label: 'Pirate', group: 'npc', match: /pirate|sailor|corsair|buccaneer/i, look: { torso: 'shirt', hat: 'tricorn', main: 'scimitar', off: 'none', eyes: 'patch', beard: 'full', primary: '#f2ecdc', secondary: '#b3261e', belt: 'sash', boots: 'tall', extra: 'earring' }, vary: { ...humanVary, hat: ['tricorn', 'bandana', 'headband'], eyes: ['patch', 'dots', 'narrow', 'scarred'] }, colours: anyHuman },
  { id: 'villager', label: 'Villager', group: 'npc', match: /villager|commoner|peasant|farmer|townsfolk/i, look: { torso: 'shirt', hat: 'strawhat', main: 'pick', off: 'none', primary: '#e8d4a6', secondary: '#6b4a2b', belt: 'rope', legs: 'trousers' }, vary: { ...humanVary, hat: ['strawhat', 'none', 'cap', 'none'], main: ['pick', 'none', 'sickle', 'club', 'torch'], torso: ['shirt', 'apron', 'tunic', 'dress'] }, colours: { ...anyHuman, primary: ['#e8d4a6', '#6b4a2b', '#5c7a2a', '#8a8a8a', '#d4602b'] } },
  { id: 'merchant', label: 'Merchant', group: 'npc', female: { hair: 'bun', extra: 'earring' }, match: /merchant|trader|shopkeep/i, look: { build: 'heavy', torso: 'coat', hat: 'turban', main: 'none', off: 'potion', primary: '#5a2a6e', secondary: '#d8b25a', beard: 'goatee', extra: 'necklace', belt: 'pouches' } },
  { id: 'noble', label: 'Noble', group: 'npc', female: { hair: 'halfup', torso: 'dress', legs: 'skirt', extra: 'necklace', face: 'beautymark' }, match: /noble|lord|lady|duke|baron/i, look: { torso: 'coat', hat: 'circlet', main: 'sword', off: 'none', cloak: 'mantle', primary: '#7a1f1f', secondary: '#d8b25a', extra: 'monocle', beard: 'moustache' } },
  { id: 'smith', label: 'Blacksmith', group: 'npc', female: { hair: 'ponytail', build: 'muscular' }, match: /smith|forge/i, look: { build: 'broad', torso: 'apron', main: 'hammer', off: 'none', primary: '#3a2a1a', secondary: '#6b4a2b', hair: 'buzz', beard: 'full', shoulders: 'none' } },
  // monsters (humanoid ones the kit can show)
  // APEX 3.3 – half beast: the head of an animal, fur, torn clothes
  // APEX 3.5 – more people and monsters
  { id: 'swordmaster', label: 'Eastern swordmaster', group: 'npc', look: { torso: 'scale', shoulders: 'plate', legs: 'skirt', main: 'longsword', hat: 'kabuto', hair: 'long', hairColor: '#1d1612', primary: '#7a1f1f', secondary: '#141210', metal: '#3a3d42', cloak: 'none', skin: '#eebf94' } },
  { id: 'nomad', label: 'Desert nomad', group: 'npc', look: { torso: 'robe', legs: 'robe', hat: 'turban', main: 'scimitar', off: 'buckler', primary: '#e8d4a6', secondary: '#2d4f8f', skin: '#8d5a36', extra: 'scarf', cloak: 'mantle', boots: 'wraps' } },
  { id: 'gladiator', label: 'Gladiator', group: 'npc', match: /gladiator/i, female: { hair: 'braid' }, look: { build: 'muscular', torso: 'bare', shoulders: 'plate', legs: 'kilt', hat: 'greathelm', main: 'trident', off: 'roundshield', primary: '#7a1f1f', metal: '#b87333', skin: '#b97b4c', boots: 'wraps' } },
  { id: 'plaguedoctor', label: 'Plague doctor', group: 'npc', look: { torso: 'coat', legs: 'robe', hat: 'plaguemask', main: 'staff', off: 'potion', primary: '#141210', secondary: '#3a2a1a', cloak: 'long', hair: 'none', extra: 'none' } },
  { id: 'gravekeeper', label: 'Gravekeeper', group: 'npc', look: { torso: 'coat', hat: 'cap', main: 'pick', off: 'lantern', beard: 'full', hairColor: '#8a8a8a', primary: '#3a3d42', secondary: '#3a2a1a', build: 'heavy', cloak: 'tattered' } },
  { id: 'innkeeper', label: 'Innkeeper', group: 'npc', female: { hair: 'bun', torso: 'dress' }, look: { torso: 'apron', build: 'heavy', main: 'none', off: 'potion', beard: 'full', hairColor: '#6b4224', primary: '#e8d4a6', secondary: '#7a1f1f' } },
  { id: 'northerner', label: 'Northern raider', group: 'npc', female: { hair: 'braids', beard: 'none' }, look: { build: 'broad', torso: 'chain', shoulders: 'fur', cloak: 'fur', hat: 'horned', main: 'axe', off: 'roundshield', beard: 'braided', hairColor: '#d4602b', primary: '#2d4f8f', secondary: '#6b4a2b', legs: 'trousers', extra: 'scar' } },
  { id: 'junglehunter', label: 'Jungle hunter', group: 'npc', look: { torso: 'bare', legs: 'kilt', boots: 'bare', main: 'spear', back: 'quiver', extra: 'warpaint', skin: '#8d5a36', hair: 'braids', hairColor: '#1d1612', primary: '#5c7a2a', secondary: '#d8b25a', shoulders: 'fur' } },
  // APEX 3.6
  { id: 'crusader', label: 'Knight of the order', group: 'npc', look: { torso: 'plate', shoulders: 'plate', legs: 'greaves', boots: 'armored', hat: 'greathelm', main: 'longsword', off: 'kiteshield', cloak: 'cape', primary: '#f2ecdc', secondary: '#b3261e', metal: '#c8ccd2' } },
  { id: 'houndknight', label: 'Hound knight', group: 'npc', look: { torso: 'plate', shoulders: 'plate', legs: 'greaves', boots: 'armored', hat: 'bascinet', main: 'halberd', off: 'none', primary: '#2d4f8f', secondary: '#d8b25a', metal: '#9aa0a8' } },
  { id: 'windrider', label: 'Rider of the winds', group: 'npc', look: { torso: 'leather', shoulders: 'fur', hat: 'winged', main: 'spear', off: 'roundshield', cloak: 'long', primary: '#5a86b8', secondary: '#f2ecdc', metal: '#e8e8f0', hair: 'long', hairColor: '#e8cf8f' } },
  { id: 'desertprince', label: 'Desert prince', group: 'npc', look: { torso: 'coat', hat: 'turban', main: 'scimitar', off: 'none', beard: 'goatee', cloak: 'cape', primary: '#5a2a6e', secondary: '#d8b25a', skin: '#8d5a36', extra: 'earring' } },
  { id: 'boneshaman', label: 'Bone shaman', group: 'monster', look: { body: 'orc', torso: 'furs', legs: 'kilt', hat: 'skullhelm', main: 'staff', off: 'skull', boots: 'bare', skin: '#6f8f4e', primary: '#6b4a2b', secondary: '#7a1f1f', extra: 'warpaint', cloak: 'fur', eyes: 'glowing', eyeColor: '#7fd6ff' } },
  { id: 'hellguard', label: 'Guard of hell', group: 'monster', match: /hell ?guard|höllenwache/i, look: { body: 'tiefling', build: 'broad', skin: '#8e3b44', horns: 'ram', tail: true, torso: 'plate', shoulders: 'spiked', legs: 'greaves', boots: 'armored', main: 'halberd', cloak: 'tattered', metal: '#3a3d42', primary: '#141210', secondary: '#b3261e', eyes: 'glowing', eyeColor: '#d8b25a' } },
  { id: 'seapriest', label: 'Priest of the deep', group: 'monster', look: { body: 'lizardfolk', skin: '#a0b8a8', torso: 'robe', legs: 'robe', main: 'trident', off: 'orb', primary: '#1f5a5a', secondary: '#d8b25a', extra: 'amulet', cloak: 'mantle', hat: 'circlet', eyes: 'glowing', eyeColor: '#7fd6ff' } },
  { id: 'feyknight', label: 'Fey knight', group: 'monster', look: { body: 'elf', ears: 'pointed', torso: 'scale', shoulders: 'pads', hat: 'antlers', main: 'longsword', off: 'buckler', cloak: 'long', primary: '#2f6b3a', secondary: '#c97fff', metal: '#d8b25a', hair: 'long', hairColor: '#f2ecdc', skin: '#c9c1b0' } },
  { id: 'clocksmith', label: 'Clocksmith', group: 'npc', look: { body: 'gnome', torso: 'apron', main: 'hammer', off: 'lantern', extra: 'monocle', beard: 'full', hairColor: '#c0c0c0', primary: '#b87333', secondary: '#3a2a1a', belt: 'pouches', hat: 'cap' } },
  { id: 'necromancer', label: 'Necromancer', group: 'monster', match: /necromancer|lich\b/i, look: { torso: 'cultrobe', legs: 'robe', hat: 'cowl', main: 'scythe', off: 'skull', primary: '#141210', secondary: '#5a2a6e', skin: '#c9c1b0', eyes: 'glowing', eyeColor: '#7fd6ff', cloak: 'tattered', build: 'slender', hair: 'none' } },
  { id: 'vampire', label: 'Vampire', group: 'monster', match: /vampire|vampir|strigoi/i, female: { torso: 'dress', hair: 'long' }, look: { torso: 'coat', cloak: 'long', main: 'none', primary: '#141210', secondary: '#7a1f1f', skin: '#c9c1b0', hair: 'long', hairColor: '#1d1612', eyes: 'glowing', eyeColor: '#b3261e', mouth: 'fangs', build: 'slender' } },
  { id: 'drow', label: 'Dark elf', group: 'monster', match: /\bdrow\b|dark elf|dunkelelf/i, look: { body: 'elf', ears: 'pointed', torso: 'studded', cloak: 'short', main: 'scimitar', off: 'dagger', skin: '#4a4456', hair: 'long', hairColor: '#f2ecdc', primary: '#2a2a2a', secondary: '#5a2a6e', eyes: 'glowing', eyeColor: '#c97fff' }, vary: { main: ['scimitar', 'crossbow', 'dagger'] } },
  { id: 'graydwarf', label: 'Grey dwarf', group: 'monster', match: /duergar|grey dwarf|gray dwarf/i, look: { body: 'dwarf', torso: 'plate', shoulders: 'spiked', main: 'warhammer', off: 'towershield', beard: 'long', hairColor: '#8a8a8a', skin: '#7d8fa3', primary: '#3a2a1a', secondary: '#7a1f1f', metal: '#3a3d42', eyes: 'angry' }, vary: { main: ['warhammer', 'pick', 'axe'] } },
  { id: 'boneknight', label: 'Bone knight', group: 'monster', match: /death knight|bone knight|wight\b|skeleton knight|todesritter/i, look: { body: 'skeleton', torso: 'plate', shoulders: 'spiked', hat: 'skullhelm', main: 'greatsword', cloak: 'tattered', metal: '#3a3d42', primary: '#141210', secondary: '#7a1f1f', skin: '#d8d0b8', eyes: 'glowing', eyeColor: '#7fd6ff', hair: 'none', build: 'broad' } },
  { id: 'warchief', label: 'Orc warchief', group: 'monster', match: /orc (war|chief|captain)|orog/i, look: { body: 'orc', build: 'broad', skin: '#4f6b3a', torso: 'plate', shoulders: 'spiked', hat: 'horned', main: 'greataxe', cloak: 'fur', mouth: 'tusks', hair: 'none', primary: '#7a1f1f', secondary: '#141210', extra: 'warpaint', ears: 'pointed', eyes: 'angry', metal: '#6b6f75' } },
  { id: 'werewolf', label: 'Werewolf', group: 'monster', match: /werewol|werwolf|lycanthrop/i, look: { build: 'muscular', beast: 'wolf', skin: '#5d5247', torso: 'bare', legs: 'rags', boots: 'bare', main: 'none', hair: 'none', primary: '#4a3a2a' }, colours: { skin: ['#5d5247', '#3a3430', '#7a6a55', '#8a8478'] } },
  { id: 'wererat', label: 'Wererat', group: 'monster', match: /wererat|werratte/i, look: { build: 'slim', beast: 'rat', skin: '#5b5049', torso: 'rags', legs: 'rags', boots: 'bare', main: 'dagger', hair: 'none', primary: '#4a4038' } },
  { id: 'wereboar', label: 'Wereboar', group: 'monster', match: /wereboar|wereber|wereeber/i, look: { build: 'broad', beast: 'boar', skin: '#4b392c', torso: 'furs', legs: 'rags', boots: 'bare', main: 'club', hair: 'none', primary: '#5a4a3a' } },
  { id: 'weretiger', label: 'Weretiger', group: 'monster', match: /weretiger|wertiger|tabaxi/i, look: { build: 'muscular', beast: 'tiger', skin: '#c9762c', torso: 'bare', legs: 'rags', boots: 'bare', main: 'none', hair: 'none', primary: '#5a3a2a' } },
  { id: 'werebear', label: 'Werebear', group: 'monster', match: /werebear|werbär/i, look: { build: 'broad', beast: 'bear', skin: '#5c3d26', torso: 'furs', legs: 'rags', boots: 'bare', main: 'greataxe', hair: 'none', primary: '#5a4a3a' } },
  { id: 'gnoll', label: 'Gnoll', group: 'monster', match: /gnoll/i, look: { build: 'slim', beast: 'hyena', skin: '#a88f64', torso: 'leather', shoulders: 'fur', legs: 'rags', boots: 'bare', main: 'spear', hair: 'none', primary: '#6a4a2a' }, vary: { main: ['spear', 'bow', 'axe'] } },
  { id: 'orc', label: 'Orc warrior', group: 'monster', match: /orc/i, look: { body: 'orc', build: 'broad', skin: '#6f8f4e', torso: 'furs', shoulders: 'spiked', main: 'greataxe', off: 'none', mouth: 'tusks', hair: 'mohawk', hairColor: '#1d1612', primary: '#3a2a1a', secondary: '#7a1f1f', extra: 'warpaint', ears: 'pointed', eyes: 'angry' }, vary: { main: ['greataxe', 'axe', 'spear', 'club', 'warhammer'], off: ['none', 'trident', 'roundshield', 'none'], hair: ['mohawk', 'topknot', 'none', 'wild'], torso: ['furs', 'leather', 'bare', 'studded'] }, colours: { skin: ['#6f8f4e', '#4f6b3a', '#7d8f6a', '#5a7a4a', '#8a9a6a'] } },
  { id: 'goblin', label: 'Goblin', group: 'monster', match: /goblin|kobold|hobgoblin/i, look: { body: 'goblin', skin: '#9fb37a', ears: 'big', torso: 'rags', legs: 'shorts', boots: 'bare', main: 'scimitar', off: 'buckler', mouth: 'fangs', hair: 'none', primary: '#6b4a2b', secondary: '#5c7a2a', eyes: 'wide', eyeColor: '#d8b25a' }, vary: { main: ['scimitar', 'dagger', 'spear', 'bow', 'club'], off: ['buckler', 'none', 'none', 'torch'], hat: ['none', 'skullcap', 'helmet', 'none'] }, colours: { skin: ['#9fb37a', '#6f8f4e', '#a0b8a8', '#b9a06a'] } },
  { id: 'skeleton', label: 'Skeleton', group: 'monster', female: { hair: 'long', hairColor: '#8a8a8a' }, match: /skeleton/i, look: { body: 'skeleton', skin: '#e8e2cc', torso: 'bare', legs: 'rags', boots: 'bare', hair: 'none', main: 'sword', off: 'roundshield', eyes: 'glowing', eyeColor: '#7fd6ff', mouth: 'fangs', nose: 'none', ears: 'none', brows: 'none' }, vary: { main: ['sword', 'spear', 'axe', 'bow', 'mace'], off: ['roundshield', 'none', 'buckler'], hat: ['none', 'helmet', 'none'] } },
  { id: 'zombie', label: 'Zombie', group: 'monster', female: { hair: 'long', torso: 'dress', legs: 'skirt' }, match: /zombie|ghoul|ghast|wight/i, look: { body: 'zombie', skin: '#a0b8a8', torso: 'rags', legs: 'rags', boots: 'bare', hair: 'messy', main: 'none', off: 'none', eyes: 'hollow', mouth: 'open', primary: '#5a5a4a', secondary: '#3a2a1a', extra: 'scar' }, vary: { hair: ['messy', 'none', 'long', 'wild'], torso: ['rags', 'shirt', 'tunic'] } },
  { id: 'ogre', label: 'Ogre', group: 'monster', female: { hair: 'wild', hairColor: '#3b2516' }, match: /ogre|troll|giant/i, look: { body: 'ogre', build: 'heavy', skin: '#b9a06a', torso: 'furs', legs: 'kilt', boots: 'bare', main: 'club', off: 'none', mouth: 'tusks', hair: 'none', eyes: 'narrow' } },
  { id: 'lizardfolk', label: 'Lizardfolk', group: 'monster', female: { extra: 'amulet', hair: 'none' }, match: /lizard|troglodyte|yuan/i, look: { body: 'lizardfolk', skin: '#4f6b3a', tail: true, torso: 'bare', main: 'trident', off: 'roundshield', hair: 'none', ears: 'none', primary: '#6b4a2b', extra: 'necklace' } },
];

const rng = (seed: number) => { let s = (seed >>> 0) || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
export const hashText = (t: string) => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** APEX 2.8 – which version of a figure: a man, a woman, or either (decided per figure by its seed). */
export const FIGURE_SEXES = ['male', 'female', 'mixed'] as const;
export type FigureSex = (typeof FIGURE_SEXES)[number];
export const SEX_LABEL: Record<FigureSex, string> = { male: '♂ Male', female: '♀ Female', mixed: '⚥ Mixed' };
export const parseSex = (v: unknown): FigureSex | null => ((FIGURE_SEXES as readonly unknown[]).includes(v) ? (v as FigureSex) : null);

/**
 * Preset + seeded variation: a different face, hair and gear per figure, same every time for the same seed.
 * `sex` (APEX 2.8) asks for the man or the woman of the preset – every preset has both – or either at random.
 * Without it the preset decides as before (variable humanoid presets are women about half the time).
 */
export function lookFromPreset(preset: FigurePreset, seed: number, sex?: FigureSex): FigureLook {
  const r = rng(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];
  const look: FigureLook = { ...DEFAULT_LOOK, ...preset.look };
  for (const [k, list] of Object.entries(preset.vary ?? {})) if (list?.length) (look as Record<string, unknown>)[k] = pick(list as readonly string[]);
  for (const [k, list] of Object.entries(preset.colours ?? {})) if (list?.length) (look as Record<string, unknown>)[k] = pick(list);
  if (sex) {
    const want = sex === 'mixed' ? (r() < 0.5 ? 'female' : 'male') : sex;
    if (want === look.sex) return look;
    return want === 'female' ? { ...(preset.vary ? feminine(look, r) : femaleLook(look)), ...preset.female } : { ...maleLook(look), ...preset.male };
  }
  // APEX 2.3: variations of humanoid presets are women about half the time (with fitting hair, no beard)
  if (preset.vary && !preset.look.sex && !['skeleton', 'zombie', 'ogre'].includes(look.body) && r() < (preset.group === 'monster' ? 0.35 : 0.5)) return feminine(look, r);
  return look;
}
const TO_FEMALE_HAIR: Partial<Record<FigureLook['hair'], FigureLook['hair']>> = { none: 'long', buzz: 'pixie', short: 'bob', messy: 'shaggy', spiky: 'pixie', slicked: 'swept', tonsure: 'bun', sidepart: 'wavy', mullet: 'shaggy' };
const TO_MALE_HAIR: Partial<Record<FigureLook['hair'], FigureLook['hair']>> = { pigtails: 'braids', spacebuns: 'topknot', bob: 'pageboy', pixie: 'short', highpony: 'ponytail', halfup: 'long', flowing: 'long', bun: 'topknot' };
/** The woman of a look, without chance: no beard, a longer cut of the same hair, softer brows and jaw. */
export function femaleLook(look: FigureLook): FigureLook {
  if (look.sex === 'female') return look;
  return {
    ...look, sex: 'female', beard: 'none', hair: TO_FEMALE_HAIR[look.hair] ?? look.hair,
    build: look.build === 'broad' ? 'muscular' : look.build === 'slim' ? 'slender' : look.build,
    brows: look.brows === 'bushy' || look.brows === 'unibrow' ? 'arched' : look.brows,
    face: look.face === 'strongjaw' ? 'cheekbones' : look.face,
  };
}
/** The man of a look: shorter cuts of the same hair, no make-up; the preset's touches add a beard where it fits. */
export function maleLook(look: FigureLook): FigureLook {
  if (look.sex === 'male') return look;
  return {
    ...look, sex: 'male', hair: TO_MALE_HAIR[look.hair] ?? look.hair,
    face: look.face === 'lipstick' || look.face === 'eyeliner' ? 'plain' : look.face,
  };
}
/** A look as the asked version (a chosen figure keeps everything but what makes it a man or a woman). */
export function lookAsSex(look: FigureLook, sex: FigureSex | undefined, seed: string): FigureLook {
  if (!sex) return look;
  const want = sex === 'mixed' ? (hashText(`${seed}:sex`) % 2 ? 'female' : 'male') : sex;
  return want === 'female' ? femaleLook(look) : maleLook(look);
}
const FEMALE_HAIR = ['long', 'ponytail', 'bun', 'braids', 'braid', 'bob', 'flowing', 'pigtails', 'pageboy', 'curly', 'afro', 'shaggy', 'swept', 'undercut', 'dreads', 'topknot'] as const;
/** The same look as a woman: no beard, mostly longer hair, a slender build unless the preset is heavy or muscular. */
export function feminine(look: FigureLook, r: () => number = Math.random): FigureLook {
  const build = look.build === 'heavy' || look.build === 'stocky' ? (r() < 0.6 ? 'heavy' : 'muscular') : look.build === 'broad' ? 'muscular' : r() < 0.6 ? 'slender' : r() < 0.5 ? 'average' : 'muscular';
  return { ...look, sex: 'female', build, beard: 'none', hair: look.hair === 'none' || look.hair === 'buzz' || look.hair === 'tonsure' || r() < 0.7 ? FEMALE_HAIR[Math.floor(r() * FEMALE_HAIR.length)] : look.hair, brows: look.brows === 'bushy' ? 'thin' : look.brows, mouth: look.mouth === 'tusks' || look.mouth === 'fangs' ? look.mouth : r() < 0.5 ? 'smile' : look.mouth };
}
/** The six body types of the editor: woman / man × slender / muscular / heavy. */
export const BODY_TYPES_3D: Array<{ id: string; label: string; sex: FigureLook['sex']; build: FigureLook['build'] }> = [
  { id: 'f-slender', label: 'Woman · slender', sex: 'female', build: 'slender' }, { id: 'f-muscular', label: 'Woman · muscular', sex: 'female', build: 'muscular' }, { id: 'f-heavy', label: 'Woman · heavy', sex: 'female', build: 'heavy' },
  { id: 'm-slender', label: 'Man · slender', sex: 'male', build: 'slender' }, { id: 'm-muscular', label: 'Man · muscular', sex: 'male', build: 'muscular' }, { id: 'm-heavy', label: 'Man · heavy', sex: 'male', build: 'heavy' },
];

/**
 * APEX 3.7 – figures for everything that had none: a preset to start from and what makes it this creature. The last
 * lines catch whole kinds, so no enemy – also a home-made one – stands on the map as a cardboard disc.
 */
const ALSO: Array<[RegExp, string | string[], Partial<FigureLook>?]> = [
  [/\bmummy\b|mumie/i, 'zombie', { skin: '#c9bfa2', torso: 'rags', legs: 'rags', boots: 'wraps', hair: 'none', hat: 'none', cloak: 'tattered', primary: '#c8b98e', secondary: '#a89468', eyes: 'glowing', eyeColor: '#d8b25a', main: 'none' }],
  [/berserker/i, 'barbarian'], [/assassin|meuchel/i, 'rogue', { hat: 'mask', primary: '#2a2a2a', cloak: 'short' }], [/\bspy\b|spion/i, 'rogue', { hat: 'none', torso: 'coat', cloak: 'none', primary: '#3a2a1a' }],
  [/medusa/i, 'sorceress', { skin: '#8fae7a', hair: 'dreads', hairColor: '#4f6b3a', eyes: 'glowing', eyeColor: '#d8b25a', torso: 'dress', primary: '#1f5a5a', main: 'bow', mouth: 'fangs' }],
  [/harpy|harpyie/i, 'witch', { skin: '#c9a88a', hair: 'wild', hat: 'none', torso: 'rags', legs: 'rags', boots: 'bare', back: 'wings', main: 'club', off: 'none', mouth: 'snarl', nose: 'hooked', cloak: 'none' }],
  [/centaur|zentaur/i, 'northerner', { mount: 'horse', torso: 'bare', main: 'spear', off: 'none', hair: 'mane', hat: 'none', cloak: 'none' }], [/doppelganger|doppelgänger|changeling/i, 'villager', { skin: '#a9a7a4', hair: 'none', beard: 'none', brows: 'none', mouth: 'none', nose: 'none', eyes: 'hollow', hat: 'none', main: 'dagger', primary: '#6a6a6a' }],
  [/green hag|grüne vettel/i, 'witch', { skin: '#6f8f4e', hair: 'wild', hairColor: '#2f3a22', nose: 'hooked', mouth: 'teeth' }], [/sea hag|seevettel/i, 'witch', { skin: '#7d9a94', hair: 'long', hairColor: '#2f4a3a', torso: 'rags', hat: 'none', main: 'none' }], [/night hag|nachtvettel/i, 'witch', { skin: '#5a4a78', hairColor: '#1d1612', horns: 'small', eyes: 'glowing', eyeColor: '#b3261e' }], [/\bhag\b|vettel|witch|hexe/i, 'witch'],
  [/dryad|dryade|nymph/i, 'druidess', { skin: '#9fb37a', hair: 'flowing', hairColor: '#2f6b3a', hat: 'antlers', torso: 'dress', primary: '#5c7a2a', boots: 'bare', main: 'none', off: 'none' }], [/satyr|faun/i, 'bard', { horns: 'ram', torso: 'bare', legs: 'rags', boots: 'bare', hat: 'none', beard: 'goatee', ears: 'pointed', primary: '#6b4a2b' }],
  [/sprite|pixie|fairy|\bfee\b/i, 'huntress', { back: 'fairywings', build: 'slim', hair: 'pixie', hairColor: '#e8cf8f', torso: 'dress', primary: '#8e3b8e', cloak: 'none', hat: 'none', main: 'bow', ears: 'long' }],
  [/tempter|succub|incub|cambion/i, 'warlock', { body: 'tiefling', back: 'batwings', horns: 'curled', torso: 'leather', hat: 'none', cloak: 'none', main: 'whip', off: 'none', skin: '#b9585a' }], [/erinyes/i, 'valkyrie', { body: 'tiefling', back: 'batwings', horns: 'long', skin: '#b9585a', hat: 'none', primary: '#7a1f1f' }], [/rakshasa/i, 'weretiger', { torso: 'robe', cloak: 'cape', main: 'none', primary: '#5a2a6e', secondary: '#d8b25a' }],
  [/solar/i, 'paladin', { back: 'wings', skin: '#d8c48a', hair: 'long', hairColor: '#f2ecdc', hat: 'circlet', eyes: 'glowing', eyeColor: '#d8b25a', metal: '#d8b25a', main: 'greatsword', off: 'none', primary: '#f2ecdc', cloak: 'none' }], [/planetar/i, 'paladin', { back: 'wings', skin: '#8fb0a0', hair: 'none', hat: 'none', eyes: 'glowing', metal: '#e8e8f0', main: 'greatsword', off: 'none', cloak: 'none' }], [/\bdeva\b|angel|engel|celestial \(/i, 'priestess', { back: 'wings', skin: '#d9a06e', torso: 'robe', primary: '#f2ecdc', secondary: '#d8b25a', hat: 'circlet', main: 'mace', off: 'none' }],
  [/\bazer\b/i, 'dwarf-hero', { skin: '#b87333', hairColor: '#d4602b', eyes: 'glowing', eyeColor: '#d8b25a', torso: 'bare', main: 'warhammer', metal: '#b87333', hat: 'none' }], [/djinni|dschinn|genie|marid/i, 'nomad', { skin: '#7d9ac0', torso: 'vest', build: 'muscular', hat: 'turban', main: 'scimitar', beard: 'goatee', primary: '#2d4f8f' }], [/efreeti/i, 'nomad', { skin: '#8e3b2a', horns: 'long', torso: 'bare', build: 'broad', hat: 'none', main: 'scimitar', beard: 'forked', hairColor: '#1d1612', primary: '#d4602b', eyes: 'glowing', eyeColor: '#d8b25a' }],
  [/sahuagin|kuo.?toa|merrow/i, 'lizardfolk', { skin: '#4f7a72', main: 'trident', primary: '#1f5a5a' }], [/merfolk|meervolk|triton/i, 'seapriest', { main: 'trident', skin: '#a0b8a8', hair: 'flowing', hairColor: '#1f5a5a' }], [/bugbear|grottenschrat/i, 'orc', { skin: '#8d5a36', hair: 'mane', hairColor: '#6b4224', ears: 'big', main: 'flail', torso: 'furs' }],
  [/innkeeper|wirt/i, 'innkeeper'], [/\bdruid/i, 'druid'], [/tribal|stammes/i, 'junglehunter'], [/crossbow|armbrust/i, 'archer', { main: 'crossbow' }], [/beggar|bettler/i, 'villager', { torso: 'rags', legs: 'rags', boots: 'bare', cloak: 'tattered', hair: 'messy', beard: 'full', main: 'none', primary: '#6b4a2b' }], [/\bbard|minstrel|barde/i, 'bard'],
  [/deep gnome|svirfneblin|tiefengnom/i, 'gnome-tinker', { skin: '#7f7a74', hair: 'none', main: 'pick', primary: '#4a4a4a' }], [/grimlock/i, 'orc', { skin: '#8f8c84', eyes: 'closed', hair: 'none', torso: 'rags', main: 'club' }], [/drider/i, 'drow'], [/lamia/i, 'desertprince'],
  // whole kinds
  [/undead|untot/i, 'zombie'], [/fiend|teufel|unhold/i, 'hellguard'], [/celestial|himmlisch/i, 'priestess', { back: 'wings', primary: '#f2ecdc' }], [/\bfey\b|feen/i, 'feyknight'], [/\bgiant\b|riese/i, 'ogre'], [/elemental/i, 'windrider'],
  [/humanoid|people|mensch/i, ['villager', 'guard', 'bandit', 'archer', 'northerner', 'nomad', 'merchant']],
];

/** Auto look for a humanoid enemy without a chosen one (null: no preset fits – the old miniature is used). */
export function autoLook(nameAndType: string, seed: string, colour?: string, sex?: FigureSex): FigureLook | null {
  const preset = FIGURE_PRESETS.find((p) => p.match?.test(nameAndType));
  if (!preset) {
    const a = ALSO.find(([re]) => re.test(nameAndType)); if (!a) return null;
    const id = typeof a[1] === 'string' ? a[1] : a[1][hashText(`${seed}:kind`) % a[1].length], p = FIGURE_PRESETS.find((x) => x.id === id)!;
    return { ...lookFromPreset({ ...p, vary: Object.fromEntries(Object.entries(p.vary ?? {}).filter(([k]) => !a[2] || !(k in a[2]))) }, hashText(seed), sex), faceNo: (hashText(`${seed}|face`) % FACES) + 1, ...a[2] };
  }
  const look: FigureLook = { ...lookFromPreset(preset, hashText(seed), sex), faceNo: (hashText(`${seed}|face`) % FACES) + 1 };
  return colour && HEX.test(colour) && preset.group === 'npc' && !preset.colours?.primary ? { ...look, secondary: colour.toLowerCase() } : look;
}

/** A completely random look (the editor's dice button). */
export function randomLook(seed: number, heroOnly = true): FigureLook {
  const r = rng(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];
  const base = pick(FIGURE_PRESETS.filter((p) => !heroOnly || p.group !== 'monster'));
  const look = base.group === 'monster' ? lookFromPreset(base, seed) : lookFromPreset({ ...base, vary: { ...humanVary, ...base.vary }, colours: { ...anyHuman, ...base.colours } }, seed);
  look.primary = pick(CLOTH_COLOURS); look.secondary = pick(CLOTH_COLOURS);
  if (r() < 0.25) look.cloak = pick(FIGURE_PARTS.cloak);
  if (r() < 0.3) look.hat = pick(FIGURE_PARTS.hat);
  return look;
}

/** Labels for the editor. */
export const PART_LABELS: Record<FigurePartKey, string> = {
  body: 'Ancestry', sex: 'Body', build: 'Build', head: 'Head shape', eyes: 'Eyes', brows: 'Brows', mouth: 'Mouth', nose: 'Nose', ears: 'Ears', hair: 'Hair', beard: 'Beard', hat: 'Headwear', horns: 'Horns',
  torso: 'Torso', shoulders: 'Shoulders', belt: 'Belt', legs: 'Legs', boots: 'Feet', cloak: 'Cloak', back: 'On the back', main: 'Main hand', off: 'Off hand', mount: 'Mount', extra: 'Detail', face: 'Face sculpt',
};
export const COLOUR_LABELS: Record<FigureColourKey, string> = { skin: 'Skin', hairColor: 'Hair', primary: 'Main colour', secondary: 'Trim', leather: 'Leather', metal: 'Metal', eyeColor: 'Eyes' };
const NAMES: Record<string, string> = { backpack: 'Traveller’s pack', framepack: 'Explorer’s frame', spellpack: 'Books and scrolls', basket: 'Herb basket', furpack: 'Northern pack', tinkerpack: 'Tinker’s chest', barrel: 'Small barrel', chestpack: 'Treasure chest', shieldback: 'Shield on the back', crossedblades: 'Crossed blades', batwings: 'Bat wings', fairywings: 'Fairy wings', dragonwings: 'Dragon wings' };
export const partLabel = (v: string) => NAMES[v] ?? v.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

/** APEX 4.3 – what a people looks like, over any class (skins and hair to draw from). */
const FOLK: Array<[RegExp, Partial<FigureLook>, (readonly string[])?, (readonly string[])?]> = [
  [/half-elf/i, { body: 'human', ears: 'pointed' }], [/elf/i, { body: 'elf', ears: 'long', build: 'slender', eyes: 'almond', beard: 'none' }, ['#f6d7b8', '#eebf94', '#d9a06e', '#b97b4c', '#8d5a36']], [/dwarf/i, { body: 'dwarf', build: 'stocky', nose: 'broad' }], [/halfling/i, { body: 'halfling', hair: 'curly', boots: 'bare' }], [/gnome/i, { body: 'gnome', ears: 'big', hair: 'wild' }, undefined, ['#f2ecdc', '#d4602b', '#c79a55']],
  [/half-orc/i, { body: 'orc', mouth: 'tusks', ears: 'pointed' }, ['#9fb37a', '#8f9b78', '#a8a07e']], [/hobgoblin/i, { body: 'orc', build: 'muscular', ears: 'pointed', mouth: 'fangs', nose: 'snub' }, ['#b5653f', '#a84f34']], [/bugbear/i, { body: 'orc', build: 'heavy', ears: 'big', mouth: 'fangs', hair: 'wild' }, ['#8d5a36', '#7a4a2a'], ['#6b4224', '#3b2516']], [/goblin/i, { body: 'goblin', ears: 'long', nose: 'pointy', build: 'slim' }, ['#8fae5a', '#7d9a4e', '#b0a052']], [/\borc\b/i, { body: 'orc', build: 'broad', mouth: 'tusks', ears: 'pointed' }, ['#6f8f4e', '#7d8f63', '#5f7f5a']],
  [/tiefling/i, { body: 'tiefling', horns: 'curled', tail: true, ears: 'pointed', eyes: 'almond', eyeColor: '#f2b23a' }, ['#b5473c', '#97323a', '#7e3a4e', '#c4694c', '#5a4a80', '#4d5a84']], [/dragonborn/i, { body: 'dragonborn', hair: 'none', beard: 'none', ears: 'none', tail: true, eyeColor: '#141210' }, ANCESTRIES.map((a) => a.look[0])], [/lizardfolk/i, { body: 'lizardfolk', hair: 'none', beard: 'none', tail: true, boots: 'bare' }, ['#6f8f4e', '#4f7a5a']], [/kobold/i, { body: 'goblin', beast: 'lizard', build: 'slim', hair: 'none', beard: 'none', tail: true } as Partial<FigureLook>, ['#a4553a', '#8a6a45']],
  [/tabaxi/i, { body: 'human', beast: 'tiger', build: 'slender', hair: 'none', beard: 'none', tail: true } as Partial<FigureLook>, ['#c98a4a', '#8a8a8a', '#3a3230']], [/kenku/i, { body: 'human', hat: 'plaguemask', build: 'slim', skin: '#2a2a2a', primary: '#1f2028' }], [/goliath/i, { body: 'human', build: 'broad', hair: 'none', extra: 'tattoos' }, ['#a9adb3', '#949aa3']], [/firbolg/i, { body: 'human', build: 'heavy', ears: 'long', nose: 'broad' }, ['#a8b3bd', '#c9b8a8'], ['#a33a22', '#d4602b']], [/triton/i, { body: 'elf', ears: 'long' }, ['#6f9fc0', '#5a8a9a', '#7ab0a8'], ['#2d4f8f', '#2f6b3a', '#5a2a6e']], [/aasimar/i, { body: 'human', eyes: 'glowing', eyeColor: '#7fd6ff' }, undefined, ['#f2ecdc', '#e8cf8f', '#c0c0c0']], [/yuan-ti/i, { body: 'human', eyes: 'catlike', hair: 'none' }, ['#9fb37a', '#b9a878']],
];
/** The first look of a new hero: the clothes of the class, the body of the people. */
export function lookFor(people: string, cls: string, seed: number): FigureLook {
  const kin = /dragonborn/i.test(people) ? ANCESTRIES.find((a) => new RegExp(`\\b${a.id}\\b`, 'i').test(people)) : undefined, p = FIGURE_PRESETS.find((x) => x.id === cls) ?? FIGURE_PRESETS[0], f = FOLK.find(([re]) => re.test(people)), r = rng(seed + 11), pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length)], { body: _b, ears: _e, horns: _h, tail: _t, ...own } = p.look; void _b; void _e; void _h; void _t;
  const l = lookFromPreset({ ...p, look: own }, seed, r() < 0.5 ? 'female' : 'male'), o: FigureLook = { ...l, ...(f?.[1] ?? {}), skin: kin?.look[0] ?? f?.[1].skin ?? pick(f?.[2] ?? SKIN_TONES.slice(0, 7)), hairColor: pick(f?.[3] ?? HAIR_COLOURS.slice(0, 9)), faceNo: 1 + Math.floor(r() * FACES) }; return o.sex === 'female' ? { ...o, beard: 'none' } : o;
}
