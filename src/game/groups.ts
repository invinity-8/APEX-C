/**
 * APEX 2.1 – enemy groups and spawn points.
 *
 * A group is a named set of creatures from the enemy library (cultist cell, bandit gang, orc war band …). In the
 * scene editor the GM drags groups onto the battle map: each becomes a hidden spawn marker (a map node of kind
 * 'enemies'). During the game the GM spawns a marker's group with one click – the creatures stand on the free
 * hexes nearest to the marker, and each gets its own look (figure variation) and initiative.
 *
 * Layout × colour scheme / mood × groups: the composer in the editor places matching groups for a layout, so a
 * market square + golden hour + cultist cell is a ready scenario in three clicks.
 */
import type { SceneMap } from '../campaign/maps.js';
import { decodeTiles, hexAt, hexCentre } from '../campaign/hexScene.js';
import { ORIGIN, distance, hexKey, hexesInRange, neighbors, parseKey, type Axial, type HexKey } from './hex.js';
import { crXp } from './encounters.js';
import { findBlock, type StatBlock } from './bestiary.js';

export interface EnemyGroup {
  id: string;
  name: string;
  icon: string;
  color: string;
  /** Up to 12 creatures in total. */
  members: Array<{ templateId: string; count: number }>;
  /** Short note for the GM (tactics, loot …). */
  note?: string;
  source?: 'APEX' | 'custom';
}

const g = (id: string, name: string, icon: string, color: string, members: Array<[string, number]>, note: string): EnemyGroup => ({ id, name, icon, color, members: members.map(([templateId, count]) => ({ templateId, count })), note, source: 'APEX' });
export const BUILTIN_GROUPS: EnemyGroup[] = [
  g('g-cult-cell', 'Cultist cell', '🕯', '#5a1515', [['cultist--cleric-p', 1], ['thug', 1], ['cultist', 3]], 'A cult priest mends and curses behind a thug and three cultists.'),
  g('g-cult-ritual', 'Cult ritual', '⛧', '#3a0d0d', [['cultist--warlock-l', 1], ['cultist', 5], ['giant-bat', 2]], 'A warlock leads the chant; break the concentration and the circle falls apart.'),
  g('g-bandit-gang', 'Bandit gang', '🗡', '#6b4a2b', [['bandit--rogue-l', 1], ['bandit', 3], ['archer', 1]], 'The boss strikes from hiding; the archer keeps her distance.'),
  g('g-bandit-ambush', 'Bandit ambush', '🏹', '#5c7a2a', [['bandit--ranger-p', 1], ['archer', 1], ['bandit', 2]], 'Archers in cover, two blades to hold the road.'),
  g('g-highwaymen', 'Highwaymen', '💰', '#8a6a3a', [['bandit', 3]], 'Three robbers who would rather take the purse than fight.'),
  g('g-thugs', 'Enforcers', '👊', '#3a2a1a', [['thug', 3]], 'Hired muscle from the city.'),
  g('g-orc-warband', 'Orc war band', '🪓', '#4f6b3a', [['orc-bloodcaller', 1], ['orc--barbarian-p', 1], ['orc', 3]], 'The Bloodcaller drives them on; the berserker rages in front.'),
  g('g-orc-scouts', 'Orc scouts', '🐺', '#6f8f4e', [['orc--ranger-p', 1], ['orc', 1], ['wolf', 2]], 'Fast raiders with their wolves.'),
  g('g-goblin-raid', 'Goblin raiders', '👺', '#9fb37a', [['goblin--ranger-p', 1], ['goblin', 4], ['wolf', 1]], 'A ranger marks the prey, the others hit, hide and run.'),
  g('g-goblin-boss', 'Goblins and their ogre', '👹', '#b9a06a', [['ogre', 1], ['goblin--druid-p', 1], ['goblin', 3]], 'The shaman keeps the ogre on its feet; the goblins hide behind it.'),
  g('g-restless-dead', 'Restless dead', '💀', '#c9c1b0', [['zombie', 2], ['skeleton', 3]], 'Slow, relentless, never afraid.'),
  g('g-skeleton-guard', 'Skeleton guard', '⚔', '#6a6458', [['skeleton', 4]], 'Crypt guardians in formation.'),
  g('g-wolf-pack', 'Wolf pack', '🐺', '#7d8fa3', [['wolf', 4]], 'Pack tactics: they surround one target.'),
  g('g-spider-nest', 'Spider nest', '🕷', '#2a2a2a', [['spider', 2], ['giant-bat', 2]], 'Webs and bats in the dark.'),
  g('g-wild-beasts', 'Bear and hawks', '🐻', '#6b4224', [['bear', 1], ['blood-hawk', 2]], 'A furious bear with hawks overhead.'),
  // APEX 3.3 – who belongs into a room (campaign/fill.ts) or a building (structures.ts)
  g('g-witch', 'Witch and familiar', '🧙', '#4a5a2a', [['witch', 1], ['cat', 1], ['raven', 1]], 'She talks first – and lies. The cat watches the door.'),
  g('g-hag', 'Hag coven', '🧹', '#3a4a2a', [['green-hag', 1], ['night-hag', 1], ['sea-hag', 1]], 'Three sisters who bargain with everything but the truth.'),
  g('g-mage', 'Mage and guardian', '🔮', '#3a3a7a', [['mage', 1], ['animated-armor', 2]], 'The armour moves when the mage snaps a finger.'),
  g('g-necromancer', 'Necromancer', '☠', '#3a2a4a', [['necromancer', 1], ['skeleton', 3], ['zombie', 2]], 'Keeps the dead between himself and the living.'),
  g('g-temple', 'Priest and acolytes', '✝', '#b8a060', [['priest', 1], ['acolyte', 2]], 'Peaceful until the altar is touched.'),
  g('g-villagers', 'Villagers', '👨‍🌾', '#7a6a4a', [['commoner', 2], ['farmer', 1], ['beggar', 1]], 'Ordinary people; most of them run.'),
  g('g-tavern', 'Tavern guests', '🍺', '#8a5a2a', [['innkeeper', 1], ['commoner', 3], ['bard-npc', 1], ['thug', 1]], 'One of them is looking for trouble.'),
  g('g-merchant', 'Merchant with guards', '💰', '#8a6a2a', [['merchant', 1], ['guard', 2]], 'Pays well, talks more.'),
  g('g-smith', 'Smith and helper', '⚒', '#5a4a3a', [['blacksmith', 1], ['commoner', 1]], 'Strong arms, short temper.'),
  g('g-rats', 'Rats in the cellar', '🐀', '#5a5048', [['giant-rat', 4], ['swarm-rats', 1]], 'It is always rats.'),
  g('g-guards', 'Watch patrol', '🛡', '#4a5a7a', [['watch-captain', 1], ['guard--cleric-p', 1], ['guard', 3], ['crossbowman', 1]], 'They ask questions first and call for more second.'),
  g('g-guardians', 'Treasure guardians', '🗿', '#6a6a72', [['animated-armor', 2], ['flying-sword', 2], ['mimic', 1]], 'Nothing in this room is what it looks like.'),
  g('g-goblin-camp', 'Goblin camp', '👺', '#7f9a5a', [['goblin-boss', 1], ['goblin--druid-p', 1], ['goblin--rogue-p', 1], ['goblin', 4]], 'The boss hides behind the others, the rogue behind you.'),
  g('g-orc-horde', 'Orc war chief', '🪓', '#4a5a2a', [['orc-chief', 1], ['orc--cleric-p', 1], ['orc', 4], ['worg', 1]], 'They came to conquer, not to steal.'),
  g('g-hobgoblins', 'Hobgoblin squad', '⚔', '#8a4a2a', [['hobgoblin-captain', 1], ['hobgoblin--wizard-p', 1], ['hobgoblin', 4]], 'Shields in front, a war mage behind: it waits until you stand together.'),
  g('g-gnolls', 'Gnoll pack', '🐾', '#a08a4a', [['gnoll-packlord', 1], ['gnoll--ranger-p', 1], ['gnoll', 2], ['hyena', 2]], 'Hungry and in no mood to talk.'),
  g('g-drow', 'Drow patrol', '🕸', '#3a2a5a', [['drow--wizard-l', 1], ['drow--rogue-p', 1], ['drow', 3], ['spider', 1]], 'Silent steps, poisoned bolts – and a mage who counters yours.'),
  g('g-werewolves', 'Werewolves', '🌕', '#5a4a4a', [['werewolf', 2], ['wolf', 3]], 'Silver would help.'),
  g('g-vampire', 'Vampire’s court', '🩸', '#5a1a2a', [['vampire', 1], ['vampire-spawn', 2], ['swarm-bats', 2]], 'Polite until midnight.'),
  g('g-devils', 'Devils', '🔱', '#8a2a1a', [['bearded-devil', 2], ['barbed-devil', 1], ['imp', 2]], 'They would rather sign a contract.'),
  g('g-demons', 'Demon rift', '👿', '#6a1a3a', [['vrock', 1], ['dretch', 4], ['quasit', 1]], 'Pure hunger from below.'),
  g('g-elementals', 'Elementals unleashed', '🔥', '#c8702a', [['fire-elemental', 1], ['magmin', 3]], 'Everything here burns, them included.'),
  // APEX 3.6 – for the situations and for other planes
  g('g-dragon-lair', 'Dragon and its servants', '🐉', '#8a2a1a', [['young-red-dragon', 1], ['kobold', 4]], 'The kobolds die first; the dragon is only woken by gold that moves.'),
  g('g-gladiators', 'Champions of the pit', '🏟', '#8a6a3a', [['gladiator', 1], ['berserker', 1], ['thug', 1]], 'They fight for the crowd – and stop when it is bored.'),
  g('g-lithoids', 'Lithoid circle', '🪨', '#7d7a76', [['amethyst-lithoid', 1], ['lithoid', 2], ['shardling', 3]], 'They ask three questions before they strike.'),
  g('g-lithoid-hunt', 'Obsidian hunt', '🌋', '#37333f', [['obsidian-lithoid', 2], ['stone-hound', 3]], 'The hounds drive, the blades wait.'),
  g('g-hell-legion', 'Legion of hell', '😈', '#7a1f1c', [['chain-devil', 1], ['bearded-devil', 3], ['lemure', 4]], 'The lemures go first. They always do.'),
  g('g-soul-hunt', 'Hunt for souls', '👻', '#5a1f1a', [['soul-eater', 1], ['hell-hound', 2]], 'It wants the one with the strongest will.'),
  g('g-sky', 'Riders of the high winds', '🌬', '#5a86b8', [['air-elemental', 1], ['sky-ray', 3]], 'They throw people off islands.'),
  g('g-deep', 'Out of the deep', '🐟', '#1f5a78', [['deep-angler', 1], ['sahuagin', 3], ['coral-guard', 1]], 'Whoever follows the light is eaten.'),
  g('g-ember', 'Court of flames', '🔥', '#c8501c', [['salamander', 1], ['azer', 3], ['magmin', 3]], 'Smiths, guards and what falls off their anvils.'),
  g('g-underdark', 'Things under the earth', '🕳', '#3a2f5a', [['drider', 1], ['grick', 2], ['darkmantle', 3]], 'Look up first.'),
  g('g-shadows', 'Shadows that hunger', '🌑', '#2a2a34', [['shadow-stalker', 1], ['shadow', 4]], 'They put the lights out one by one.'),
  g('g-fey', 'Fey court at play', '🦋', '#8a5ab0', [['satyr', 2], ['sprite', 3], ['lantern-moth', 2], ['dryad', 1]], 'A game. The rules are explained afterwards.'),
  g('g-clockwork', 'Clockwork patrol', '⚙', '#a8823f', [['clockwork-knight', 2], ['clockwork-spider', 4]], 'They arrest whoever makes a noise at the wrong time.'),
  g('g-heavenly', 'Guardians of the light', '😇', '#d8b860', [['deva', 1], ['pegasus', 2]], 'They test before they strike.'),
  g('g-dinosaurs', 'Raptor pack', '🦖', '#6a7a3a', [['velociraptor', 5]], 'Clever, quick and never alone.'),
  // APEX 3.8 – bands led by somebody with a class; the rank and file have none
  g('g-goblin-warren', 'Goblin warren', '👺', '#6f8a4a', [['goblin--warlock-b', 1], ['goblin--druid-p', 1], ['goblin--ranger-p', 2], ['goblin', 6]], 'The hexer made a bargain. The goblins do not know what it cost.'),
  g('g-kobold-den', 'Kobold trappers', '🦎', '#a8582a', [['kobold--sorcerer-l', 1], ['kobold--rogue-p', 1], ['kobold', 6]], 'The little sorcerer claims dragon blood – and has the fire to prove it.'),
  g('g-lizard-tribe', 'Lizardfolk hunters', '🐊', '#4a7a5a', [['lizardfolk--druid-l', 1], ['lizardfolk--ranger-p', 1], ['lizardfolk', 3]], 'The shaman’s roots hold what the spears then find.'),
  g('g-bugbears', 'Bugbear bullies', '🐻', '#7a5a3a', [['bugbear--barbarian-l', 1], ['bugbear--rogue-p', 1], ['goblin', 4]], 'The goblins go first, because they have to.'),
  g('g-hob-legion', 'Hobgoblin legion', '⚔', '#7a3a2a', [['hobgoblin--fighter-b', 1], ['hobgoblin--wizard-l', 1], ['hobgoblin--cleric-p', 1], ['hobgoblin', 6]], 'A warlord with a staff: fire from behind, shields in front, healing in between.'),
  g('g-company', 'Mercenary company', '🛡', '#5a5a6a', [['guard--fighter-l', 1], ['guard--cleric-p', 1], ['guard--wizard-p', 1], ['guard', 4], ['crossbowman', 1]], 'They fight like an adventuring party – because they were one.'),
  g('g-thieves', 'Thieves’ guild', '🗝', '#3a3a4a', [['bandit--rogue-b', 1], ['bandit--bard-p', 1], ['thug--monk-p', 1], ['bandit', 4]], 'The master talks. The others are already behind you.'),
  g('g-fire-cult', 'Cult of the flame', '🔥', '#a83a1a', [['cultist--sorcerer-b', 1], ['cultist--cleric-p', 1], ['cultist', 6]], 'The leader waits for everybody to stand together. Do not.'),
  g('g-dead-captain', 'The captain’s last watch', '💀', '#6a6a72', [['skeleton--fighter-b', 1], ['skeleton--wizard-p', 1], ['skeleton--ranger-p', 1], ['skeleton', 5]], 'Dead for a century, still in formation.'),
  g('g-farm', 'Farm animals', '🐄', '#8a7a5a', [['cow', 2], ['sheep', 3], ['pig', 2], ['goat', 1]], 'Harmless – unless someone opens the gate.'),
  g('g-lions', 'Pride of lions', '🦁', '#b08a4a', [['lion', 1], ['lioness', 3], ['lion-cub', 2]], 'The lionesses hunt, the lion guards.'),
  g('g-swamp', 'Swamp ambush', '🐊', '#4a5a3a', [['crocodile', 2], ['giant-frog', 2], ['lizardfolk', 2]], 'They wait under water.'),
];

export const groupSize = (gr: EnemyGroup) => gr.members.reduce((n, m) => n + m.count, 0);
export const groupTemplates = (gr: EnemyGroup) => gr.members.flatMap((m) => Array.from({ length: m.count }, () => m.templateId));
export const groupXp = (gr: EnemyGroup, blocks: StatBlock[]) => groupTemplates(gr).reduce((n, id) => n + crXp(findBlock(blocks, id)?.cr ?? '0'), 0);
/** APEX 3.3 – one kind of creature as a “group” of its own: marker groups named one-<stat block>, count in the marker. */
export const singleGroup = (id: string, blocks: ReadonlyArray<Pick<StatBlock, 'id' | 'name' | 'color'>>, count = 1): EnemyGroup | null => { const b = id.startsWith('one-') ? blocks.find((x) => x.id === id.slice(4)) : undefined; return b ? { id, name: count > 1 ? `${count} × ${b.name}` : b.name, icon: '•', color: b.color, members: [{ templateId: b.id, count: Math.max(1, Math.min(12, count)) }], source: 'APEX' } : null; };
export const allGroups = (custom: EnemyGroup[] | undefined) => [...BUILTIN_GROUPS.filter((b) => !(custom ?? []).some((c) => c.id === b.id)), ...(custom ?? [])];

/** Validates a group from the client (ids against the given stat blocks). */
export function parseGroup(v: unknown, blocks: StatBlock[]): EnemyGroup | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(o.id)) return null;
  if (typeof o.name !== 'string' || !o.name.trim() || o.name.length > 40) return null;
  if (!Array.isArray(o.members) || !o.members.length || o.members.length > 8) return null;
  const members: EnemyGroup['members'] = [];
  for (const m of o.members as Array<Record<string, unknown>>) {
    if (!m || typeof m.templateId !== 'string' || !findBlock(blocks, m.templateId) || !Number.isSafeInteger(m.count) || (m.count as number) < 1 || (m.count as number) > 12) return null;
    members.push({ templateId: m.templateId, count: m.count as number });
  }
  if (members.reduce((n, m) => n + m.count, 0) > 12) return null;
  const icon = typeof o.icon === 'string' && o.icon.length <= 4 && o.icon.trim() ? o.icon : '⚔';
  const color = typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color.toLowerCase() : '#7a3a3a';
  const note = typeof o.note === 'string' ? o.note.slice(0, 300) : undefined;
  return { id: o.id, name: o.name.trim(), icon, color, members, ...(note ? { note } : {}), source: 'custom' };
}

/**
 * Free passable hexes nearest to a spawn marker for `count` creatures (ring by ring, the marker's hex first).
 * Returns hex centres in scene pixels.
 */
/**
 * APEX 3.9 – where a creature is put: open ground that belongs to the walkable map. Not in a doorway, not in a niche with
 * walls on five sides, not in a hollow inside the rock that nobody can reach. `strict` false: anything passable (when the
 * map has nothing better).
 */
export function roomy(map: SceneMap): (k: HexKey) => boolean {
  if (!map.hex) return () => false; const tiles = decodeTiles(map.hex), open = (k: HexKey) => { const t = tiles.get(k); return !!t && (t.cost !== null || /door|gate/.test(t.id)); }, size = new Map<HexKey, number>();
  for (const k of tiles.keys()) { if (size.has(k) || !open(k)) continue; const part: HexKey[] = [k], seen = new Set([k]); for (let i = 0; i < part.length; i++) for (const n of neighbors(parseKey(part[i]))) { const x = hexKey(n); if (!seen.has(x) && open(x)) { seen.add(x); part.push(x); } } for (const x of part) size.set(x, part.length); }
  return (k) => { const t = tiles.get(k); return !!t && t.cost !== null && !/door|gate|archway|curtainway|window|stairs|ladder/.test(t.id) && (size.get(k) ?? 0) >= 10 && neighbors(parseKey(k)).filter((n) => { const x = tiles.get(hexKey(n)); return !x || x.cost === null; }).length <= 4; };
}
export function spotsAround(map: SceneMap, at: { x: number; y: number }, count: number, occupied: Set<HexKey>): Array<{ x: number; y: number }> {
  if (!map.hex) return [];
  const tiles = decodeTiles(map.hex);
  const c = hexAt(map, at);
  const out: Axial[] = [], good = roomy(map);
  for (const strict of [true, false]) for (let ring = 0; ring <= map.hex.radius * 2 && out.length < count; ring++) {
    for (const h of hexesInRange(c, ring)) {
      if (distance(h, c) !== ring || out.length >= count) continue;
      const k = hexKey(h), t = tiles.get(k);
      if (!t || t.cost === null || occupied.has(k) || (strict ? !good(k) : out.some((x) => hexKey(x) === k))) continue;
      out.push(h);
    }
  }
  return out.map((h) => hexCentre(map, h));
}

/** Layout → fitting groups (used by the composer and as a default suggestion). */
export const LAYOUT_GROUPS: Record<string, string[]> = {
  farmstead: ['g-bandit-gang', 'g-goblin-raid', 'g-wolf-pack', 'g-highwaymen'],
  hamlet: ['g-bandit-gang', 'g-orc-scouts', 'g-cult-cell', 'g-goblin-raid'],
  orchard: ['g-goblin-raid', 'g-wild-beasts', 'g-bandit-ambush'],
  graveyard: ['g-restless-dead', 'g-skeleton-guard', 'g-cult-ritual'],
  manor: ['g-cult-cell', 'g-thugs', 'g-bandit-gang'],
  market: ['g-cult-cell', 'g-thugs', 'g-bandit-gang'],
  streets: ['g-thugs', 'g-cult-cell', 'g-bandit-ambush'],
  docks: ['g-thugs', 'g-bandit-gang', 'g-cult-cell'],
  citygate: ['g-orc-warband', 'g-goblin-boss', 'g-bandit-ambush'],
  tavern: ['g-thugs', 'g-bandit-gang', 'g-cult-cell'],
  crypt: ['g-restless-dead', 'g-skeleton-guard', 'g-cult-ritual', 'g-spider-nest'],
  camp: ['g-bandit-gang', 'g-orc-warband', 'g-cult-cell'],
  cave: ['g-spider-nest', 'g-goblin-boss', 'g-wolf-pack'],
  forest: ['g-wolf-pack', 'g-wild-beasts', 'g-bandit-ambush'],
  swamp: ['g-restless-dead', 'g-spider-nest', 'g-cult-ritual'],
  temple: ['g-cult-ritual', 'g-cult-cell', 'g-skeleton-guard'],
  dungeon: ['g-skeleton-guard', 'g-goblin-boss', 'g-spider-nest'],
};

/**
 * Spawn markers for `groups` on a map: spread over the far side from the party spawn, on passable hexes, at least
 * three hexes apart. Deterministic for a seed.
 */
export function composeSpawns(map: SceneMap, groups: EnemyGroup[], seed: number): Array<{ x: number; y: number; group: EnemyGroup }> {
  if (!map.hex) return [];
  const tiles = decodeTiles(map.hex);
  const spawn = map.nodes.find((n) => n.kind === 'spawn');
  const party = spawn ? hexAt(map, spawn) : ORIGIN;
  const open = hexesInRange(ORIGIN, map.hex.radius).filter((h) => { const t = tiles.get(hexKey(h)); return !!t && t.cost !== null; });
  const roomy = (h: Axial) => hexesInRange(h, 1).filter((n) => { const t = tiles.get(hexKey(n)); return !!t && t.cost !== null; }).length;
  const taken: Axial[] = [];
  let s = (seed >>> 0) || 1;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  return groups.map((group) => {
    const best = open
      .filter((h) => taken.every((t) => distance(t, h) >= 3))
      .map((h) => ({ h, score: Math.min(distance(h, party), map.hex!.radius + 2) * 1.5 + roomy(h) + rnd() * 2 }))
      .sort((a, b) => b.score - a.score)[0]?.h ?? ORIGIN;
    taken.push(best);
    return { ...hexCentre(map, best), group };
  });
}
