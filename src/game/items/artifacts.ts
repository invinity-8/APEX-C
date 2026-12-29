/**
 * APEX 4.1 – artifacts: the magic items of the SRD 5.1. They are not legends (uniques.ts) and never roll modifiers: each does
 * exactly what its lines say. Three may be used at a time: wondrous things lie in one of the three artifact slots, a magic
 * weapon (or suit of mail) stays where weapons and armour belong and takes up one of the three all the same.
 *
 * Only what APEX applies by itself is written in `lines` – nothing is promised that the fight does not do.
 */
import type { UniqueDef, UniquePowers } from './uniques.js';
import type { ItemEquip } from '../equipment.js';

export const ARTIFACT_SLOTS = 3;
export type ArtifactRarity = 'uncommon' | 'rare' | 'very rare' | 'legendary';
/** A spell that lies in the thing: cast without a slot, for a charge. */
export interface ArtifactCast { spell: string; level: number; charges: number; dc?: number; attack?: number }
export interface ArtifactDef extends UniqueDef { artifact: ArtifactRarity; casts?: ArtifactCast; /** gives back one spent spell slot of up to this level, once per long rest */ slotBack?: number }

const REST = 'Charges return with a long rest.';
type Row = [id: string, name: string, baseId: string, rarity: ArtifactRarity, itemLevel: number, flavor: string, lines: string[], powers: UniquePowers, more?: Partial<ArtifactDef>];
const LEVEL: Record<ArtifactRarity, number> = { uncommon: 1, rare: 5, 'very rare': 11, legendary: 17 };
const wondrous: Partial<ItemEquip> = { kind: 'artifact' };
const W = (id: string, name: string, baseId: string, rarity: ArtifactRarity, flavor: string, lines: string[], powers: UniquePowers, more: Partial<ArtifactDef> = {}): Row => [id, name, baseId, rarity, LEVEL[rarity], flavor, lines, powers, { equip: wondrous, ...more }];
const M = (id: string, name: string, baseId: string, rarity: ArtifactRarity, plus: number, flavor: string, lines: string[], powers: UniquePowers = {}, more: Partial<ArtifactDef> = {}): Row => [id, name, baseId, rarity, LEVEL[rarity], flavor, [...(plus ? [`+${plus} to attack and damage rolls with this weapon`] : []), ...lines], { ...powers }, { ...more, equip: { ...(plus ? { attackBonus: plus } : {}), ...(more.equip ?? {}) } }];

const ROWS: Row[] = [
  // ---- worn wonders
  W('amulet-of-health', 'Amulet of Health', 'apex-imperial-medallion', 'rare', 'Warm to the touch, and it beats when you are tired.', ['Your Constitution is 19 (no effect if it is higher)'], { setAbility: { con: 19 } }),
  W('belt-of-hill-giant-strength', 'Belt of Hill Giant Strength', 'apex-legion-cingulum', 'rare', 'Two hands wide, and cut from something that was not a cow.', ['Your Strength is 21 (no effect if it is higher)'], { setAbility: { str: 21 } }),
  W('gauntlets-of-ogre-power', 'Gauntlets of Ogre Power', 'apex-iron-gauntlets', 'uncommon', 'They are too big until you make a fist.', ['Your Strength is 19 (no effect if it is higher)'], { setAbility: { str: 19 } }),
  W('headband-of-intellect', 'Headband of Intellect', 'apex-runewoven-circlet', 'uncommon', 'The answer comes before the question is finished.', ['Your Intelligence is 19 (no effect if it is higher)'], { setAbility: { int: 19 } }),
  W('boots-of-elvenkind', 'Boots of Elvenkind', 'apex-soft-boots', 'uncommon', 'Dry leaves do not notice you.', ['Advantage on Stealth: hiding and sneaking roll two d20'], { quiet: true }),
  W('cloak-of-elvenkind', 'Cloak of Elvenkind', 'apex-travelling-cloak', 'uncommon', 'It takes on the colour of what you hope not to be seen against.', ['Advantage on Stealth: hiding and sneaking roll two d20', 'Whoever looks for you does it with −5 (disadvantage)'], { quiet: true, blend: true }),
  W('slippers-of-spider-climbing', 'Slippers of Spider Climbing', 'apex-acolyte-slippers', 'uncommon', 'Light shoes that hold on to anything.', ['You climb as fast as you walk: walls, trees and cliffs need no check'], { climb: 1 }),
  W('winged-boots', 'Winged Boots', 'apex-runners-sandals', 'uncommon', 'Small wings at the heels, asleep until you jump.', ['You fly as fast as you walk'], { fly: true }),
  W('cloak-of-arachnida', 'Cloak of Arachnida', 'apex-legion-sagum', 'very rare', 'Black silk, interwoven with faint silver threads.', ['Half damage from poison', 'You climb as fast as you walk'], { climb: 1, half: ['poison'] }),
  W('boots-of-the-winterlands', 'Boots of the Winterlands', 'apex-marching-caligae', 'uncommon', 'Furred, snug, and always a little warm.', ['Half damage from cold', 'Difficult ground costs you no extra movement'], { half: ['cold'], surefoot: true }),
  W('ring-of-free-action', 'Ring of Free Action', 'apex-silver-ring', 'rare', 'No hand holds it for long – not even yours.', ['Difficult ground costs you no extra movement'], { surefoot: true }),
  W('ring-of-feather-falling', 'Ring of Feather Falling', 'apex-silver-ring', 'rare', 'It weighs less than nothing.', ['You take no damage from falling'], { noFall: true }),
  W('ring-of-protection', 'Ring of Protection', 'apex-iron-band', 'rare', 'It tightens a moment before something happens.', ['+1 Armor Class and saving throws'], {}, { curse: { ac: 1, saves: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 } } }),
  W('cloak-of-protection', 'Cloak of Protection', 'apex-travelling-cloak', 'uncommon', 'Blades find the cloth, seldom the wearer.', ['+1 Armor Class and saving throws'], {}, { curse: { ac: 1, saves: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 } } }),
  W('stone-of-good-luck', 'Stone of Good Luck', 'apex-bone-charm', 'uncommon', 'A polished agate that lands the right way up.', ['+1 to saving throws'], {}, { curse: { saves: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 } } }),
  W('ioun-stone-of-protection', 'Ioun Stone of Protection', 'apex-bone-charm', 'rare', 'A dusty rose prism that circles your head and steps in the way.', ['+1 Armor Class'], {}, { curse: { ac: 1 } }),
  W('bracers-of-defense', 'Bracers of Defense', 'apex-studded-gloves', 'rare', 'For those who trust their arms more than their armour.', ['+2 Armor Class while you wear no body armour and no shield'], { bareAc: 2 }),
  W('bracers-of-archery', 'Bracers of Archery', 'apex-archers-bracers', 'uncommon', 'The leather remembers every shot.', ['+2 damage with longbows and shortbows'], { bowDamage: 2 }),
  W('cloak-of-displacement', 'Cloak of Displacement', 'apex-legion-sagum', 'rare', 'You are standing a little to the left of yourself.', ['Attacks against you have disadvantage until you are hurt; it returns in the next round'], { displaced: true }),
  W('goggles-of-night', 'Goggles of Night', 'apex-silk-circlet', 'uncommon', 'Dark lenses, and through them the dark is grey.', ['Darkvision 60 ft (60 ft more if you already have it)'], { darkvision: 60 }),
  W('eyes-of-the-eagle', 'Eyes of the Eagle', 'apex-silk-circlet', 'uncommon', 'You count the feathers of a bird on the other hill.', ['Advantage on Perception by sight: +5 to Perception'], {}, { curse: { skills: { Perception: 5 } } }),
  W('periapt-of-wound-closure', 'Periapt of Wound Closure', 'apex-imperial-medallion', 'uncommon', 'Wounds close around it like water.', ['Hit Dice give back twice as much in a short rest'], { closure: true }),
  W('bag-of-holding', 'Bag of Holding', 'srd-bag-of-holding', 'uncommon', 'Larger within than without.', ['A pocket of its own for your things', 'In an artifact slot: 4 more rows in the backpack'], { roomy: 4 }),
  W('handy-haversack', 'Handy Haversack', 'srd-bag-of-holding', 'rare', 'What you look for always lies on top.', ['In an artifact slot: 6 more rows in the backpack'], { roomy: 6 }),
  W('pearl-of-power', 'Pearl of Power', 'apex-bone-charm', 'uncommon', 'It glows like a thought you almost had.', ['As an action: one spent spell slot of up to 3rd level returns. Once per long rest.'], {}, { slotBack: 3 }),
  // ---- a spell inside
  W('circlet-of-blasting', 'Circlet of Blasting', 'apex-runewoven-circlet', 'uncommon', 'It hums when you frown.', ['Cast Scorching Ray with it, +5 to hit', `1 charge. ${REST}`], {}, { casts: { spell: 'Scorching Ray', level: 2, charges: 1, attack: 5 } }),
  W('necklace-of-fireballs', 'Necklace of Fireballs', 'apex-bronze-torc', 'rare', 'Do not wear it near the hearth.', ['Throw a bead: Fireball, DC 15', `2 charges. ${REST}`], {}, { casts: { spell: 'Fireball', level: 3, charges: 2, dc: 15 } }),
  M('wand-of-magic-missiles', 'Wand of Magic Missiles', 'apex-wand', 'uncommon', 0, 'It pulls towards the target.', ['Cast Magic Missile with it', `4 charges. ${REST}`], {}, { casts: { spell: 'Magic Missile', level: 1, charges: 4 } }),
  M('wand-of-fireballs', 'Wand of Fireballs', 'apex-wand', 'rare', 0, 'The tip is always a little sooty.', ['Cast Fireball with it, DC 15', `3 charges. ${REST}`], {}, { casts: { spell: 'Fireball', level: 3, charges: 3, dc: 15 } }),
  M('wand-of-lightning-bolts', 'Wand of Lightning Bolts', 'apex-wand', 'rare', 0, 'Your hair stands on end when you hold it.', ['Cast Lightning Bolt with it, DC 15', `3 charges. ${REST}`], {}, { casts: { spell: 'Lightning Bolt', level: 3, charges: 3, dc: 15 } }),
  M('wand-of-web', 'Wand of Web', 'apex-wand', 'uncommon', 0, 'Sticky. It has always been sticky.', ['Cast Web with it, DC 15', `4 charges. ${REST}`], {}, { casts: { spell: 'Web', level: 2, charges: 4, dc: 15 } }),
  M('wand-of-the-war-mage', 'Wand of the War Mage', 'apex-wand', 'uncommon', 0, 'Issued to officers, seldom returned.', ['+1 to spell attack rolls'], { spellHit: 1 }),
  M('staff-of-healing', 'Staff of Healing', 'srd-quarterstaff', 'rare', 0, 'Green shoots grow where it has stood.', ['Cast Cure Wounds with it (2nd level)', `4 charges. ${REST}`], {}, { casts: { spell: 'Cure Wounds', level: 2, charges: 4 } }),
  // ---- weapons and mail
  M('weapon-plus-1-longsword', 'Longsword +1', 'srd-longsword', 'uncommon', 1, 'Plain, and sharper than it should be.', []),
  M('weapon-plus-1-dagger', 'Dagger +1', 'srd-dagger', 'uncommon', 1, 'Plain, and sharper than it should be.', []),
  M('weapon-plus-1-longbow', 'Longbow +1', 'srd-longbow', 'uncommon', 1, 'The wind makes room for its arrows.', []),
  M('weapon-plus-2-greataxe', 'Greataxe +2', 'srd-greataxe', 'rare', 2, 'It has forgotten how to be blunt.', []),
  M('staff-of-striking', 'Staff of Striking', 'srd-quarterstaff', 'very rare', 3, 'The iron at the end has never been dented.', []),
  M('flame-tongue', 'Flame Tongue', 'srd-longsword', 'rare', 0, 'It speaks one word, and the word is fire.', ['+2d6 fire damage on a hit'], { hitDice: [{ dice: '2d6', label: 'fire' }] }),
  M('frost-brand', 'Frost Brand', 'srd-greatsword', 'very rare', 0, 'Breath hangs in the air around it, even in summer.', ['+1d6 cold damage on a hit', 'Half damage from fire'], { hitDice: [{ dice: '1d6', label: 'cold' }], half: ['fire'] }),
  M('sun-blade', 'Sun Blade', 'srd-longsword', 'rare', 2, 'A hilt without a blade – until you want one.', ['Deals radiant damage and can be used with Dexterity'], {}, { equip: { damageType: 'radiant', properties: ['finesse', 'versatile'] } }),
  M('vicious-rapier', 'Vicious Rapier', 'srd-rapier', 'rare', 0, 'It waits for the one good opening.', ['A critical hit deals 2d6 more damage'], { critDice: '2d6' }),
  M('dagger-of-venom', 'Dagger of Venom', 'srd-dagger', 'rare', 1, 'The black film comes back overnight.', ['+1d4 poison damage on a hit'], { hitDice: [{ dice: '1d4', label: 'poison' }] }),
  M('javelin-of-lightning', 'Javelin of Lightning', 'srd-javelin', 'uncommon', 0, 'Thunder follows it, a little late.', ['+1d6 lightning damage on a hit'], { hitDice: [{ dice: '1d6', label: 'lightning' }] }),
  M('dwarven-thrower', 'Dwarven Thrower', 'srd-warhammer', 'very rare', 3, 'It knows the way back.', ['Can be thrown 20/60 ft and returns to your hand', '+1d8 damage when thrown'], { returns: true, thrownDice: '1d8' }, { equip: { properties: ['versatile', 'thrown'] } }),
  M('elven-chain', 'Elven Chain', 'srd-chain-shirt', 'rare', 0, 'You can wear it under a shirt. You can sleep in it, too.', ['+1 Armor Class', 'Counts as armour you are trained with'], {}, { equip: { acBonus: 1 } }),
];

export const ARTIFACTS: ArtifactDef[] = ROWS.map(([id, name, baseId, artifact, itemLevel, flavor, lines, powers, more]) => ({ id: `art-${id}`, name, baseId, itemLevel, artifact, flavor, mods: [], lines, powers, ...more }));
const BY_ID = new Map(ARTIFACTS.map((a) => [a.id, a]));
export const artifactDef = (id: string | undefined): ArtifactDef | undefined => (id ? BY_ID.get(id) : undefined);

/** Chance that a cleared fight gives an artifact, and which ones fit the character level (never above it). */
export const ARTIFACT_CHANCE = { minion: 0, standard: 0.01, elite: 0.04, boss: 0.14 } as const;
export const droppableArtifacts = (level: number): ArtifactDef[] => ARTIFACTS.filter((a) => a.itemLevel <= level);
/** Rarer artifacts are found more seldom. */
export const ARTIFACT_WEIGHT: Record<ArtifactRarity, number> = { uncommon: 60, rare: 28, 'very rare': 9, legendary: 3 };
