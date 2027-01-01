/**
 * Unique items (APEX 0.7; APEX 3.4: legends). The GM makes them in the Arsenal, and since 3.4 they drop – very, very
 * rarely (see UNIQUE_CHANCE). They are brown, cannot be rerolled, augmented or salvaged, and each bends a rule in its own way:
 * `powers` are applied by the server in every fight. APEX 3.7: every legend is stronger than before and has a price that
 * belongs to its story (`curse`, the drawbacks among the powers, `price` in words). Old names of the action RPG classics meet D&D here.
 * Each has a fixed base, fixed modifiers and (optionally) an activatable ability whose state lives on the item
 * (`charge`) and – while it is waiting to be resolved – on the CHARACTER (`token.timeTwist`), so moving or selling
 * the item can never duplicate or carry the effect.
 */
import { artifactDef } from './artifacts.js';
import type { RolledMod } from '../types.js';
import type { ItemEquip } from '../equipment.js';
import type { Element } from './modifiers.js';

/** Powers of worn uniques, read by the fight on the server (gearSheet.ts → powersOf). */
export interface UniquePowers {
  /** Extra dice on weapon hits (a weapon: only its own blows). */
  hitDice?: Array<{ dice: string; label: string }>;
  /** Critical hits from this number on the d20. */
  critFrom?: number;
  /** Hit points back per weapon hit / per slain enemy. */
  lifeOnHit?: number;
  lifeOnKill?: number;
  /** Hit points at the start of every own turn in a fight. */
  regen?: number;
  /** Every blow taken is this much weaker. */
  ward?: number;
  /** Extra damage of every damaging spell. */
  spellDamage?: number;
  /** Once per fight a deadly blow leaves 1 hit point. */
  cheatDeath?: boolean;
  /** The first spell with a slot in every fight costs none. */
  freeSpell?: boolean;
  /** Advantage on own attacks below half of the hit points. */
  fury?: boolean;
  /** Who hits the wearer in melee takes this damage. */
  thorns?: number;
  // APEX 3.7 – the price: a legend is strong and wants something for it
  /** Every blow taken is this much stronger. */
  frail?: number;
  /** Share of all healing received that is lost (0.5 = half). Its own life leech and regeneration are not touched. */
  healCut?: number;
  /** Own hit points per weapon hit / per spell cast with a slot. */
  toll?: number;
  spellToll?: number;
  /** Hit points lost at the start of every own turn in a fight (never the last one). */
  drain?: number;
  /** More damage of these kinds (pct 50 = half as much again). */
  weak?: Array<{ element: Element; pct: number }>;
  // APEX 3.6 – from rolled modifiers (items/modifiers.ts, ModPower)
  /** Hit points at the start of every own turn, only up to half. */
  regenLow?: number;
  /** APEX 4.7 */
  hitMelee?: number; hitRanged?: number; retort?: number;
  shieldRegen?: number;
  critGuard?: number;
  healPlus?: number;
  firstStrike?: number;
  executioner?: number;
  startTemp?: number;
  // APEX 4.1 – artifacts (items/artifacts.ts) and the newer modifiers
  /** An ability score that is at least this high. */
  setAbility?: Partial<Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>>;
  /** Advantage on Stealth; whoever searches has a hard time (−5). */
  quiet?: boolean;
  blend?: boolean;
  /** Climbing / flying as fast as walking. */
  climb?: number;
  fly?: boolean;
  /** Half damage of these kinds. */
  half?: Element[];
  surefoot?: boolean;
  noFall?: boolean;
  /** Armor Class without body armour and shield. */
  bareAc?: number;
  bowDamage?: number;
  /** Attacks have disadvantage until the wearer is hurt (back in the next round). */
  displaced?: boolean;
  darkvision?: number;
  /** Hit Dice give twice as much. */
  closure?: boolean;
  /** More rows in the backpack. */
  roomy?: number;
  spellHit?: number;
  /** Extra dice of a critical hit / of a throw with this weapon; it comes back to the hand. */
  critDice?: string;
  thrownDice?: string;
  returns?: boolean;
  /** Points: physical damage reduction, Attack Speed and Spellslinging (`swift`, `mana`: a chance at the start of the turn, see luckChance). */
  endurance?: number;
  swift?: number;
  mana?: number;
  focus?: number;
}

/** Numbers a worn legend takes away; they stand in the same sums as the bonuses (equipment.ts → itemBonuses). */
export interface UniqueCurse { ac?: number; speed?: number; initiative?: number; saves?: Partial<Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>>; skills?: Record<string, number> }

export interface UniqueDef {
  id: string;
  name: string;
  baseId: string;
  itemLevel: number;
  flavor: string;
  mods: RolledMod[];
  /** APEX 3.4 – what it does by itself in a fight, and the same in words. */
  powers?: UniquePowers;
  lines?: string[];
  /** APEX 3.7 – the drawback: what it takes, and the same in words. */
  curse?: UniqueCurse;
  price?: string[];
  /** Damage, properties … that differ from the base. */
  equip?: Partial<ItemEquip>;
  /** Made by the GM only, never found. */
  gmOnly?: boolean;
  ability?: { name: string; text: string; rules: string[]; recharge: string };
}

export const NIRIS_TIMETWISTER = 'niris-timetwister';

export const UNIQUES: UniqueDef[] = [
  {
    id: NIRIS_TIMETWISTER,
    name: 'Niri’s Timetwister',
    baseId: 'apex-imperial-medallion',
    itemLevel: 20,
    gmOnly: true,
    flavor: 'Two hands of tarnished gold turn against each other. Whoever wears it hears a second heartbeat – always half a breath late.',
    mods: [{ modId: 'initiative', tier: 2, value: 2 }],
    ability: {
      name: 'Twist of Time',
      text: 'Voluntarily skip your current turn. At your next turn you take two consecutive full turns instead of one.',
      rules: [
        'Only in a turn-based encounter (initiative). A day/night phase is not a turn.',
        'A full turn = movement, one action, one bonus action and your free object interaction; your reaction does not double.',
        'Activate it on your own turn instead of acting; the amulet must be worn (amulet slot, active) and charged.',
        'Only one postponed turn at a time. It belongs to you, not to the amulet – passing the amulet on does not pass the turn.',
        'If you are incapacitated at your next turn or the encounter ends first, the postponed turn is lost.',
        'Recharge: once per long rest (the GM recharges it).',
        'APEX has no turn tracker yet: activation is recorded and announced, the GM resolves the double turn at the table.',
      ],
      recharge: 'once per long rest',
    },
  },
  // ---------------------------------------------------------------- APEX 3.4 – the legends
  { id: 'stone-of-jordan', name: 'Stone of Jordan', baseId: 'apex-silver-ring', itemLevel: 20, flavor: 'Worn thin by a thousand trades. Nobody remembers who Jordan was.', mods: [{ modId: 'spell-attack', tier: 1, value: 1 }, { modId: 'spell-dc', tier: 1, value: 1 }, { modId: 'energy-shield', tier: 1, value: 6 }], powers: { freeSpell: true, spellDamage: 2, frail: 2 }, lines: ['The first spell of every fight costs no spell slot', 'Your damaging spells deal 2 more damage'], price: ['Worn thin: every blow you take is 2 stronger'] },
  { id: 'tyraels-might', name: 'Tyrael’s Might', baseId: 'apex-archmage-vestments', itemLevel: 24, flavor: 'It was never forged. It was sworn.', mods: [{ modId: 'res-fire', tier: 1, value: 20 }, { modId: 'res-cold', tier: 1, value: 20 }, { modId: 'res-lightning', tier: 1, value: 20 }, { modId: 'attr-str', tier: 1, value: 2 }], powers: { ward: 5, cheatDeath: true }, lines: ['Every blow you take is 5 weaker', 'Once per fight a deadly blow leaves you 1 hit point'], curse: { speed: -5, skills: { Stealth: -10 } }, price: ['It shines: −10 to Stealth', 'Heavy with oaths: −5 ft speed'] },
  { id: 'windforce', name: 'Windforce', baseId: 'srd-longbow', itemLevel: 24, flavor: 'The string sings before the arrow does.', mods: [{ modId: 'to-hit', tier: 1, value: 1 }, { modId: 'initiative', tier: 1, value: 2 }], powers: { hitDice: [{ dice: '2d6', label: 'Windforce (thunder)' }], critFrom: 19 }, lines: ['+2d6 thunder damage', 'Critical hits on 19–20'], curse: { ac: -1, skills: { Stealth: -5 } }, price: ['The string is heard for miles: −5 to Stealth', 'It wants both arms open: −1 Armour Class'] },
  { id: 'grandfather', name: 'The Grandfather', baseId: 'srd-greatsword', itemLevel: 26, flavor: 'Older than the war it won.', mods: [{ modId: 'to-hit', tier: 1, value: 1 }, { modId: 'max-hp', tier: 1, value: 10 }], powers: { critFrom: 18 }, lines: ['4d6 damage', 'Critical hits on 18–20'], curse: { initiative: -4, speed: -5 }, price: ['Old bones: −4 to initiative and −5 ft speed'], equip: { damage: '4d6' } },
  { id: 'harlequin-crest', name: 'Harlequin Crest', baseId: 'apex-silk-circlet', itemLevel: 22, flavor: 'A fool’s cap. The fool outlived everyone.', mods: [{ modId: 'max-hp', tier: 1, value: 10 }, { modId: 'attr-con', tier: 1, value: 2 }, { modId: 'skill-perception', tier: 1, value: 2 }], powers: { ward: 4 }, lines: ['Every blow you take is 4 weaker'], curse: { saves: { wis: -3 } }, price: ['A fool’s cap: −3 to Wisdom saving throws'] },
  { id: 'bul-kathos-band', name: 'Bul-Kathos’ Wedding Band', baseId: 'apex-bronze-signet', itemLevel: 22, flavor: 'She said yes. The mountain agreed.', mods: [{ modId: 'max-hp', tier: 1, value: 12 }], powers: { lifeOnHit: 4, healCut: 0.5 }, lines: ['Regain 4 hit points with every weapon hit'], price: ['Married to the mountain: all other healing is halved'] },
  { id: 'ravenfrost', name: 'Raven Frost', baseId: 'apex-iron-band', itemLevel: 18, flavor: 'Cold as the eye that watches the gallows.', mods: [{ modId: 'res-cold', tier: 1, value: 34 }, { modId: 'attr-dex', tier: 1, value: 2 }], powers: { hitDice: [{ dice: '1d8', label: 'Raven Frost (cold)' }], weak: [{ element: 'fire', pct: 50 }] }, lines: ['+1d8 cold damage on weapon hits'], price: ['Ice in the blood: half as much again from fire'] },
  { id: 'maras-kaleidoscope', name: 'Mara’s Kaleidoscope', baseId: 'apex-imperial-medallion', itemLevel: 22, flavor: 'Turn it, and another world looks back.', mods: [{ modId: 'res-fire', tier: 1, value: 15 }, { modId: 'res-cold', tier: 1, value: 15 }, { modId: 'res-lightning', tier: 1, value: 15 }, { modId: 'res-poison', tier: 1, value: 15 }, { modId: 'spell-attack', tier: 1, value: 1 }], powers: { spellDamage: 5 }, lines: ['Your damaging spells deal 5 more damage'], curse: { saves: { wis: -2 }, skills: { Perception: -5 } }, price: ['You see another world as well: −5 to Perception, −2 to Wisdom saving throws'] },
  { id: 'mooncleaver', name: 'Moonshadow Cleaver', baseId: 'srd-greataxe', itemLevel: 20, flavor: 'Elven smiths made it. An orc finished it.', mods: [{ modId: 'dmg-cold', tier: 1, value: 2 }], powers: { hitDice: [{ dice: '1d12', label: 'Moonshadow (radiant)' }], lifeOnKill: 12 }, lines: ['+1d12 radiant damage', 'Regain 12 hit points when you slay an enemy'], curse: { ac: -2 }, price: ['It wants to be swung wide: −2 Armour Class'] },
  { id: 'butchers-pupil', name: 'The Butcher’s Pupil', baseId: 'srd-battleaxe', itemLevel: 18, flavor: 'Fresh meat, it whispers.', mods: [{ modId: 'crit-damage', tier: 1, value: 8 }], powers: { critFrom: 18, lifeOnKill: 12, toll: 1 }, lines: ['Critical hits on 18–20', 'Regain 12 hit points when you slay an enemy'], price: ['It is not choosy: every hit costs you 1 hit point'] },
  { id: 'sunblade-dawn', name: 'Dawnbringer', baseId: 'srd-longsword', itemLevel: 20, flavor: 'It lights up when it hears a lie about the sun.', mods: [{ modId: 'bane-undead', tier: 1, value: 4 }, { modId: 'to-hit', tier: 1, value: 1 }], powers: { hitDice: [{ dice: '1d10', label: 'Dawnbringer (radiant)' }], weak: [{ element: 'necrotic', pct: 50 }] }, lines: ['+1d10 radiant damage'], curse: { skills: { Stealth: -5 } }, price: ['It glows: −5 to Stealth', 'The dark hates you back: half as much again from necrotic'] },
  { id: 'blackrazor', name: 'Whisperrazor', baseId: 'srd-greatsword', itemLevel: 24, flavor: 'It is hungry. It is polite about it.', mods: [{ modId: 'to-hit', tier: 1, value: 1 }], powers: { lifeOnHit: 6, fury: true, drain: 2 }, lines: ['Regain 6 hit points with every hit', 'Advantage on attacks below half of your hit points'], price: ['It is hungry: you lose 2 hit points at the start of your turns in a fight'] },
  { id: 'flametongue-ember', name: 'Ember of the Flametongue', baseId: 'srd-longsword', itemLevel: 16, flavor: 'Say its name and mind your sleeve.', mods: [{ modId: 'res-fire', tier: 1, value: 20 }], powers: { hitDice: [{ dice: '3d6', label: 'Flametongue (fire)' }], toll: 2 }, lines: ['+3d6 fire damage'], price: ['Mind your sleeve: every hit burns you for 2'] },
  { id: 'frostreaver', name: 'Reaver of the Last Winter', baseId: 'srd-glaive', itemLevel: 22, flavor: 'Spring is a rumour.', mods: [{ modId: 'res-cold', tier: 1, value: 30 }], powers: { hitDice: [{ dice: '2d8', label: 'Last Winter (cold)' }], weak: [{ element: 'fire', pct: 50 }] }, lines: ['+2d8 cold damage'], curse: { speed: -5 }, price: ['Winter in your bones: −5 ft speed, half as much again from fire'] },
  { id: 'gungnir', name: 'Oathspear', baseId: 'srd-spear', itemLevel: 20, flavor: 'It has never been asked to miss.', mods: [{ modId: 'to-hit', tier: 1, value: 2 }], powers: { critFrom: 18 }, lines: ['1d12 damage, in one hand or two', 'Critical hits on 18–20'], curse: { saves: { cha: -3 }, skills: { Deception: -5 } }, price: ['Bound by an oath: −3 to Charisma saving throws, −5 to Deception'], equip: { damage: '1d12', versatileDamage: '1d12' } },
  { id: 'wizardspike', name: 'Wizardspike', baseId: 'srd-dagger', itemLevel: 20, flavor: 'A nail from the coffin of a very careful mage.', mods: [{ modId: 'spell-attack', tier: 1, value: 1 }, { modId: 'res-fire', tier: 1, value: 12 }, { modId: 'res-cold', tier: 1, value: 12 }, { modId: 'res-lightning', tier: 1, value: 12 }], powers: { spellDamage: 6, spellToll: 2 }, lines: ['Your damaging spells deal 6 more damage'], price: ['A nail from a coffin: every spell from a slot costs you 2 hit points'] },
  { id: 'oculus', name: 'The Oculus', baseId: 'apex-buckler', itemLevel: 22, flavor: 'It blinked first.', mods: [{ modId: 'res-lightning', tier: 1, value: 20 }, { modId: 'energy-shield', tier: 1, value: 8 }], powers: { spellDamage: 4, ward: 2 }, lines: ['Your damaging spells deal 4 more damage', 'Every blow you take is 2 weaker'], curse: { saves: { dex: -3 } }, price: ['It stares, and so do you: −3 to Dexterity saving throws'] },
  { id: 'herald', name: 'Herald of the Lion', baseId: 'srd-shield', itemLevel: 22, flavor: 'The lion on it has been seen to yawn.', mods: [{ modId: 'ac', tier: 1, value: 1 }, { modId: 'res-radiant', tier: 1, value: 25 }, { modId: 'save-con', tier: 1, value: 2 }], powers: { regen: 4 }, lines: ['Regain 4 hit points at the start of your turns in a fight'], curse: { initiative: -2, speed: -10 }, price: ['A lion does not hurry: −10 ft speed, −2 to initiative'] },
  { id: 'thornmail', name: 'Briar King’s Hauberk', baseId: 'apex-lamellar-cuirass', itemLevel: 18, flavor: 'He ruled a hedge. Nobody took it.', mods: [{ modId: 'max-hp', tier: 1, value: 8 }], powers: { thorns: 14 }, lines: ['Whoever hits you in melee takes 14 damage'], curse: { saves: { dex: -2 }, skills: { Stealth: -5 } }, price: ['A hedge is not nimble: −2 to Dexterity saving throws, −5 to Stealth'] },
  { id: 'war-traveler', name: 'War Traveler', baseId: 'apex-legion-greaves', itemLevel: 18, flavor: 'It has walked home from every defeat.', mods: [{ modId: 'speed', tier: 1, value: 10 }, { modId: 'attr-str', tier: 1, value: 1 }], powers: { lifeOnKill: 10, firstStrike: 4 }, lines: ['Regain 10 hit points when you slay an enemy', '+4 damage in the first round of a fight'], curse: { ac: -1 }, price: ['It has only ever walked away: −1 Armour Class'] },
  { id: 'boots-of-elvenstep', name: 'Elvenstep', baseId: 'apex-shadowstep-boots', itemLevel: 18, flavor: 'The snow did not notice.', mods: [{ modId: 'speed', tier: 1, value: 10 }, { modId: 'skill-stealth', tier: 1, value: 2 }, { modId: 'initiative', tier: 1, value: 2 }], powers: { ward: 2 }, lines: ['Every blow you take is 2 weaker'], curse: { saves: { str: -3 }, skills: { Athletics: -3 } }, price: ['Light as snow: −3 to Strength saving throws and Athletics'] },
  { id: 'gaze-of-the-vampire', name: 'Vampire Gaze', baseId: 'apex-visored-galea', itemLevel: 20, flavor: 'Behind the visor it is always night.', mods: [{ modId: 'res-necrotic', tier: 1, value: 30 }], powers: { lifeOnHit: 4, ward: 2, weak: [{ element: 'radiant', pct: 50 }] }, lines: ['Regain 4 hit points with every weapon hit', 'Every blow you take is 2 weaker'], curse: { skills: { Perception: -3 } }, price: ['Always night: −3 to Perception, half as much again from radiant'] },
  { id: 'titans-grip', name: 'Gauntlets of the Hill King', baseId: 'apex-praetorian-gauntlets', itemLevel: 22, flavor: 'One size crushes all.', mods: [{ modId: 'attr-str', tier: 1, value: 2 }, { modId: 'skill-athletics', tier: 1, value: 2 }], powers: { hitDice: [{ dice: '1d8', label: 'Hill King (force)' }] }, lines: ['+1d8 force damage on weapon hits'], curse: { initiative: -2, skills: { 'Sleight of Hand': -5 } }, price: ['Too big for small things: −5 to Sleight of Hand, −2 to initiative'] },
  { id: 'string-of-ears', name: 'String of Ears', baseId: 'apex-leather-belt', itemLevel: 18, flavor: 'Do not ask. Do not count.', mods: [{ modId: 'max-hp', tier: 1, value: 12 }, { modId: 'thorns', tier: 1, value: 1 }], powers: { ward: 4 }, lines: ['Every blow you take is 4 weaker'], curse: { saves: { cha: -2 }, skills: { Persuasion: -5 } }, price: ['People notice: −5 to Persuasion, −2 to Charisma saving throws'] },
  { id: 'phoenix-mantle', name: 'Mantle of the Phoenix', baseId: 'apex-travelling-cloak', itemLevel: 24, flavor: 'The burn marks move.', mods: [{ modId: 'res-fire', tier: 1, value: 34 }, { modId: 'save-dex', tier: 1, value: 1 }], powers: { cheatDeath: true, regen: 2, weak: [{ element: 'cold', pct: 50 }] }, lines: ['Once per fight a deadly blow leaves you 1 hit point', 'Regain 2 hit points at the start of your turns in a fight'], price: ['Embers fear the frost: half as much again from cold'] },
  { id: 'mooring-of-the-lich', name: 'Phylactery of the Kind Lich', baseId: 'apex-bone-charm', itemLevel: 22, flavor: 'He only wanted to finish reading.', mods: [{ modId: 'attr-int', tier: 1, value: 2 }, { modId: 'res-necrotic', tier: 1, value: 20 }], powers: { freeSpell: true, regen: 3, healCut: 0.5, weak: [{ element: 'radiant', pct: 50 }] }, lines: ['The first spell of every fight costs no spell slot', 'Regain 3 hit points at the start of your turns in a fight'], price: ['Not quite alive: all other healing is halved, half as much again from radiant'] },
  // APEX 3.8 – shoulders
  { id: 'atlas-burden', name: 'The Burden of Atlas', baseId: 'apex-iron-pauldrons', itemLevel: 20, flavor: 'Somebody has to hold it up.', mods: [{ modId: 'max-hp', tier: 1, value: 10 }], powers: { ward: 3, cheatDeath: true }, lines: ['Every blow you take is 3 weaker', 'Once per fight a deadly blow leaves you 1 hit point'], curse: { speed: -10, initiative: -2 }, price: ['The sky is heavy: −10 ft speed and −2 to initiative'] },
  { id: 'winter-wolf-mantle', name: 'Mantle of the Winter Wolf', baseId: 'apex-bear-pelt-shoulders', itemLevel: 16, flavor: 'It still growls at campfires.', mods: [{ modId: 'res-cold', tier: 1, value: 25 }], powers: { hitDice: [{ dice: '1d6', label: 'Winter Wolf (cold)' }], fury: true, weak: [{ element: 'fire', pct: 50 }] }, lines: ['+1d6 cold damage on weapon hits', 'Advantage on attacks below half of your hit points'], price: ['It hates the fire: half as much again from fire'] },
  { id: 'starfall-epaulets', name: 'Starfall Epaulets', baseId: 'apex-archmage-mantle', itemLevel: 22, flavor: 'Two stars that have not hit the ground yet.', mods: [{ modId: 'spell-attack', tier: 1, value: 1 }, { modId: 'energy-shield', tier: 1, value: 6 }], powers: { spellDamage: 3, spellToll: 2 }, lines: ['Your damaging spells deal 3 more damage'], price: ['They burn: every spell cast with a slot costs you 2 hit points'] },
];

const BY_ID = new Map(UNIQUES.map((u) => [u.id, u]));
export const uniqueDef = (id: string | undefined) => (id ? BY_ID.get(id) ?? artifactDef(id) : undefined);

/** Chance that a drop holds a unique at all, by the class of the fight. */
export const UNIQUE_CHANCE = { minion: 0.0005, standard: 0.0015, elite: 0.005, boss: 0.02 } as const;
/** Uniques that may drop at an item level (they never drop far above their own). */
export const droppableUniques = (itemLevel: number) => UNIQUES.filter((u) => !u.gmOnly && u.itemLevel <= itemLevel + 6);
