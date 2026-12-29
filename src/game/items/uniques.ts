/**
 * Unique items (APEX 0.7; APEX 3.4: legends). The GM makes them in the Arsenal, and since 3.4 they drop – very, very
 * rarely (see UNIQUE_CHANCE). They are brown, cannot be rerolled, augmented or salvaged, and each bends a rule in its own way:
 * `powers` are applied by the server in every fight. Old names of the action RPG classics meet D&D here.
 * Each has a fixed base, fixed modifiers and (optionally) an activatable ability whose state lives on the item
 * (`charge`) and – while it is waiting to be resolved – on the CHARACTER (`token.timeTwist`), so moving or selling
 * the item can never duplicate or carry the effect.
 */
import type { RolledMod } from '../types.js';
import type { ItemEquip } from '../equipment.js';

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
  // APEX 3.6 – from rolled modifiers (items/modifiers.ts, ModPower)
  /** Hit points at the start of every own turn, only up to half. */
  regenLow?: number;
  shieldRegen?: number;
  critGuard?: number;
  healPlus?: number;
  firstStrike?: number;
  executioner?: number;
  startTemp?: number;
  focus?: number;
}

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
  { id: 'stone-of-jordan', name: 'Stone of Jordan', baseId: 'apex-silver-ring', itemLevel: 20, flavor: 'Worn thin by a thousand trades. Nobody remembers who Jordan was.', mods: [{ modId: 'spell-attack', tier: 1, value: 1 }, { modId: 'spell-dc', tier: 1, value: 1 }, { modId: 'energy-shield', tier: 1, value: 6 }], powers: { freeSpell: true }, lines: ['The first spell of every fight costs no spell slot'] },
  { id: 'tyraels-might', name: 'Tyrael’s Might', baseId: 'apex-archmage-vestments', itemLevel: 24, flavor: 'It was never forged. It was sworn.', mods: [{ modId: 'res-fire', tier: 1, value: 20 }, { modId: 'res-cold', tier: 1, value: 20 }, { modId: 'res-lightning', tier: 1, value: 20 }, { modId: 'attr-str', tier: 1, value: 2 }], powers: { ward: 3, cheatDeath: true }, lines: ['Every blow you take is 3 weaker', 'Once per fight a deadly blow leaves you 1 hit point'] },
  { id: 'windforce', name: 'Windforce', baseId: 'srd-longbow', itemLevel: 24, flavor: 'The string sings before the arrow does.', mods: [{ modId: 'to-hit', tier: 1, value: 1 }, { modId: 'initiative', tier: 1, value: 2 }], powers: { hitDice: [{ dice: '1d8', label: 'Windforce (thunder)' }], critFrom: 19 }, lines: ['+1d8 thunder damage', 'Critical hits on 19–20'] },
  { id: 'grandfather', name: 'The Grandfather', baseId: 'srd-greatsword', itemLevel: 26, flavor: 'Older than the war it won.', mods: [{ modId: 'to-hit', tier: 1, value: 1 }, { modId: 'max-hp', tier: 1, value: 10 }], powers: { critFrom: 18 }, lines: ['3d6 damage', 'Critical hits on 18–20'], equip: { damage: '3d6' } },
  { id: 'harlequin-crest', name: 'Harlequin Crest', baseId: 'apex-silk-circlet', itemLevel: 22, flavor: 'A fool’s cap. The fool outlived everyone.', mods: [{ modId: 'max-hp', tier: 1, value: 10 }, { modId: 'attr-con', tier: 1, value: 2 }, { modId: 'skill-perception', tier: 1, value: 2 }], powers: { ward: 2 }, lines: ['Every blow you take is 2 weaker'] },
  { id: 'bul-kathos-band', name: 'Bul-Kathos’ Wedding Band', baseId: 'apex-bronze-signet', itemLevel: 22, flavor: 'She said yes. The mountain agreed.', mods: [{ modId: 'max-hp', tier: 1, value: 12 }], powers: { lifeOnHit: 2 }, lines: ['Regain 2 hit points with every weapon hit'] },
  { id: 'ravenfrost', name: 'Raven Frost', baseId: 'apex-iron-band', itemLevel: 18, flavor: 'Cold as the eye that watches the gallows.', mods: [{ modId: 'res-cold', tier: 1, value: 34 }, { modId: 'attr-dex', tier: 1, value: 2 }], powers: { hitDice: [{ dice: '1d4', label: 'Raven Frost (cold)' }] }, lines: ['+1d4 cold damage on weapon hits'] },
  { id: 'maras-kaleidoscope', name: 'Mara’s Kaleidoscope', baseId: 'apex-imperial-medallion', itemLevel: 22, flavor: 'Turn it, and another world looks back.', mods: [{ modId: 'res-fire', tier: 1, value: 15 }, { modId: 'res-cold', tier: 1, value: 15 }, { modId: 'res-lightning', tier: 1, value: 15 }, { modId: 'res-poison', tier: 1, value: 15 }, { modId: 'spell-attack', tier: 1, value: 1 }], powers: { spellDamage: 3 }, lines: ['Your damaging spells deal 3 more damage'] },
  { id: 'mooncleaver', name: 'Moonshadow Cleaver', baseId: 'srd-greataxe', itemLevel: 20, flavor: 'Elven smiths made it. An orc finished it.', mods: [{ modId: 'dmg-cold', tier: 1, value: 2 }], powers: { hitDice: [{ dice: '1d8', label: 'Moonshadow (radiant)' }], lifeOnKill: 8 }, lines: ['+1d8 radiant damage', 'Regain 8 hit points when you slay an enemy'] },
  { id: 'butchers-pupil', name: 'The Butcher’s Pupil', baseId: 'srd-battleaxe', itemLevel: 18, flavor: 'Fresh meat, it whispers.', mods: [{ modId: 'crit-damage', tier: 1, value: 8 }], powers: { critFrom: 19, lifeOnKill: 6 }, lines: ['Critical hits on 19–20', 'Regain 6 hit points when you slay an enemy'] },
  { id: 'sunblade-dawn', name: 'Dawnbringer', baseId: 'srd-longsword', itemLevel: 20, flavor: 'It lights up when it hears a lie about the sun.', mods: [{ modId: 'bane-undead', tier: 1, value: 4 }, { modId: 'to-hit', tier: 1, value: 1 }], powers: { hitDice: [{ dice: '1d6', label: 'Dawnbringer (radiant)' }] }, lines: ['+1d6 radiant damage'] },
  { id: 'blackrazor', name: 'Whisperrazor', baseId: 'srd-greatsword', itemLevel: 24, flavor: 'It is hungry. It is polite about it.', mods: [{ modId: 'to-hit', tier: 1, value: 1 }], powers: { lifeOnHit: 3, fury: true }, lines: ['Regain 3 hit points with every hit', 'Advantage on attacks below half of your hit points'] },
  { id: 'flametongue-ember', name: 'Ember of the Flametongue', baseId: 'srd-longsword', itemLevel: 16, flavor: 'Say its name and mind your sleeve.', mods: [{ modId: 'res-fire', tier: 1, value: 20 }], powers: { hitDice: [{ dice: '2d6', label: 'Flametongue (fire)' }] }, lines: ['+2d6 fire damage'] },
  { id: 'frostreaver', name: 'Reaver of the Last Winter', baseId: 'srd-glaive', itemLevel: 22, flavor: 'Spring is a rumour.', mods: [{ modId: 'res-cold', tier: 1, value: 30 }], powers: { hitDice: [{ dice: '1d10', label: 'Last Winter (cold)' }] }, lines: ['+1d10 cold damage'] },
  { id: 'gungnir', name: 'Oathspear', baseId: 'srd-spear', itemLevel: 20, flavor: 'It has never been asked to miss.', mods: [{ modId: 'to-hit', tier: 1, value: 2 }], powers: { critFrom: 19 }, lines: ['1d10 damage, in one hand or two', 'Critical hits on 19–20'], equip: { damage: '1d10', versatileDamage: '1d12' } },
  { id: 'wizardspike', name: 'Wizardspike', baseId: 'srd-dagger', itemLevel: 20, flavor: 'A nail from the coffin of a very careful mage.', mods: [{ modId: 'spell-attack', tier: 1, value: 1 }, { modId: 'res-fire', tier: 1, value: 12 }, { modId: 'res-cold', tier: 1, value: 12 }, { modId: 'res-lightning', tier: 1, value: 12 }], powers: { spellDamage: 4 }, lines: ['Your damaging spells deal 4 more damage'] },
  { id: 'oculus', name: 'The Oculus', baseId: 'apex-buckler', itemLevel: 22, flavor: 'It blinked first.', mods: [{ modId: 'res-lightning', tier: 1, value: 20 }, { modId: 'energy-shield', tier: 1, value: 8 }], powers: { spellDamage: 2, ward: 1 }, lines: ['Your damaging spells deal 2 more damage', 'Every blow you take is 1 weaker'] },
  { id: 'herald', name: 'Herald of the Lion', baseId: 'srd-shield', itemLevel: 22, flavor: 'The lion on it has been seen to yawn.', mods: [{ modId: 'ac', tier: 1, value: 1 }, { modId: 'res-radiant', tier: 1, value: 25 }, { modId: 'save-con', tier: 1, value: 2 }], powers: { regen: 2 }, lines: ['Regain 2 hit points at the start of your turns in a fight'] },
  { id: 'thornmail', name: 'Briar King’s Hauberk', baseId: 'apex-lamellar-cuirass', itemLevel: 18, flavor: 'He ruled a hedge. Nobody took it.', mods: [{ modId: 'max-hp', tier: 1, value: 8 }], powers: { thorns: 6 }, lines: ['Whoever hits you in melee takes 6 damage'] },
  { id: 'war-traveler', name: 'War Traveler', baseId: 'apex-legion-greaves', itemLevel: 18, flavor: 'It has walked home from every defeat.', mods: [{ modId: 'speed', tier: 1, value: 10 }, { modId: 'attr-str', tier: 1, value: 1 }], powers: { lifeOnKill: 5 }, lines: ['Regain 5 hit points when you slay an enemy'] },
  { id: 'boots-of-elvenstep', name: 'Elvenstep', baseId: 'apex-shadowstep-boots', itemLevel: 18, flavor: 'The snow did not notice.', mods: [{ modId: 'speed', tier: 1, value: 10 }, { modId: 'skill-stealth', tier: 1, value: 2 }, { modId: 'initiative', tier: 1, value: 2 }], powers: { ward: 1 }, lines: ['Every blow you take is 1 weaker'] },
  { id: 'gaze-of-the-vampire', name: 'Vampire Gaze', baseId: 'apex-visored-galea', itemLevel: 20, flavor: 'Behind the visor it is always night.', mods: [{ modId: 'res-necrotic', tier: 1, value: 30 }], powers: { lifeOnHit: 2, ward: 1 }, lines: ['Regain 2 hit points with every weapon hit', 'Every blow you take is 1 weaker'] },
  { id: 'titans-grip', name: 'Gauntlets of the Hill King', baseId: 'apex-praetorian-gauntlets', itemLevel: 22, flavor: 'One size crushes all.', mods: [{ modId: 'attr-str', tier: 1, value: 2 }, { modId: 'skill-athletics', tier: 1, value: 2 }], powers: { hitDice: [{ dice: '1d4', label: 'Hill King (force)' }] }, lines: ['+1d4 force damage on weapon hits'] },
  { id: 'string-of-ears', name: 'String of Ears', baseId: 'apex-leather-belt', itemLevel: 18, flavor: 'Do not ask. Do not count.', mods: [{ modId: 'max-hp', tier: 1, value: 12 }, { modId: 'carry', tier: 1, value: 20 }], powers: { ward: 2 }, lines: ['Every blow you take is 2 weaker'] },
  { id: 'phoenix-mantle', name: 'Mantle of the Phoenix', baseId: 'apex-travelling-cloak', itemLevel: 24, flavor: 'The burn marks move.', mods: [{ modId: 'res-fire', tier: 1, value: 34 }, { modId: 'save-dex', tier: 1, value: 1 }], powers: { cheatDeath: true }, lines: ['Once per fight a deadly blow leaves you 1 hit point'] },
  { id: 'mooring-of-the-lich', name: 'Phylactery of the Kind Lich', baseId: 'apex-bone-charm', itemLevel: 22, flavor: 'He only wanted to finish reading.', mods: [{ modId: 'attr-int', tier: 1, value: 2 }, { modId: 'res-necrotic', tier: 1, value: 20 }], powers: { freeSpell: true, regen: 1 }, lines: ['The first spell of every fight costs no spell slot', 'Regain 1 hit point at the start of your turns in a fight'] },
];

const BY_ID = new Map(UNIQUES.map((u) => [u.id, u]));
export const uniqueDef = (id: string | undefined) => (id ? BY_ID.get(id) : undefined);

/** Chance that a drop holds a unique at all, by the class of the fight. */
export const UNIQUE_CHANCE = { minion: 0.0005, standard: 0.0015, elite: 0.005, boss: 0.02 } as const;
/** Uniques that may drop at an item level (they never drop far above their own). */
export const droppableUniques = (itemLevel: number) => UNIQUES.filter((u) => !u.gmOnly && u.itemLevel <= itemLevel + 6);
