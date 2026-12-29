/**
 * APEX 3.6 – the map answers: what can be done with a thing on a battle map (pure rules, no dice, no server).
 *  - look: everything that is not plain ground can be searched; mostly you learn something, now and then you find something;
 *  - open, light, put out, topple, fell, smash, open and bar doors, close shutters, drink, play …;
 *  - fire: spreads round by round to what burns, dies down and leaves char;
 *  - blasts: a fireball sets wood alight, thunder and force break it. Stone takes more.
 */
import { hexKey, neighbors, parseKey, type HexKey } from './hex.js';

export type Deed = 'look' | 'open' | 'light' | 'douse' | 'topple' | 'fell' | 'smash' | 'openDoor' | 'closeDoor' | 'barDoor' | 'shut' | 'unshut' | 'clear' | 'drink' | 'play' | 'pray';
export const DEEDS: Deed[] = ['look', 'open', 'light', 'douse', 'topple', 'fell', 'smash', 'openDoor', 'closeDoor', 'barDoor', 'shut', 'unshut', 'clear', 'drink', 'play', 'pray'];
export interface DeedInfo { deed: Deed; icon: string; label: string; /** check: ability and DC (none = just works) */ check?: { skill: 'athletics' | 'investigation' | 'strength' | 'performance' | 'dexterity'; dc: number }; /** a free object interaction instead of an action */ free?: boolean }

const set = (s: string) => new Set(s.split(' '));
/** What a thing is made of: hit points for blasts, how well it burns, what is left of it. */
const WOOD = set('crates barrels table bed bookshelf chest counter stall cart woodpile haystack trough scarecrow dummy totem tent signpost desk wardrobe winerack fence palisade door timberwall logwall window doubledoor curtainway roundtable diningtable feasttable smalltable taverntable brokentable sideboard dresser nightstand doublebed noblebed bunkbed cot chairs armchair sofa rocker stools shelf lowshelf bookpile trunks loom spinningwheel tanningrack lumber goods cratestack barrelstack supplies workbench shopcounter clothbolts gemdisplay pew pulpit lectern coffin wheelbarrow hitchingpost coop doghouse beehives haybales laundry fencegate boat merchantcart coveredwagon handcart fruitstall clothstall bakerstall tavernsign noticeboard bench catapult ballista ram archerytarget stocks gallows wartable campseats pavilion yurt watchpost scaffold bigkeg preptable worktop kitchenshelf pantry meatrack cheesetable flour fishbarrels witchshelf potionshelf scrollrack drapes foldscreen harp organ readingnook houseplant minebeam skymast wreckage doorshut dooropen shutters splinters clock paintings weaponcrates weaponrack armorstand swordwall toolwall wardrums cottage barn windmill timberhouse shop hellbanner banner holybanner livingarch bedroll');
const DRY = set('haystack haybales web wheat clothbolts tent laundry curtainway strawfloor nest cocoons drapes bookshelf bookpile scrollrack coveredwagon flour');
const GREEN = set('tree pine birch oldtree deadtree orchard palm youngtree youngpine giantoak giantpine jungletree burnttree gnarltree moontree bush berrybush hedge undergrowth tallgrass log stump bamboo giantshroom hedgearch vines reeds fernery kelp');
const TREES = set('tree pine birch oldtree deadtree orchard palm giantoak giantpine jungletree burnttree gnarltree moontree giantshroom');
const FLOORS = set('wood darkwood parquet strawfloor furrug roundrug wovenrug rug carpet boardwalk pier bridge');
const TALL = set('statue pillar totem lamppost bookshelf wardrobe banner holybanner hellbanner lionstatue saint weeper stonelantern cratestack barrelstack weaponrack armorstand scarecrow sundial obelisk candelabra clock standmirror magicmirror telescope signpost skymast windbells runemonolith watchpost clothstall');
const STONE = set('statue pillar lionstatue saint weeper stonelantern sundial obelisk runemonolith wall citywall crackedwall stonewall fountain well altar tomb sarcophagus gravestone shrine runestone hearth oven boulder brokenpillar font pedestal giantface goldarch');
const BOX = set('chest treasurechest crates barrels trunks wardrobe dresser sideboard cratestack barrelstack supplies weaponcrates goods sarcophagus coffin urns nightstand reliquary pantry coveredwagon merchantcart cart minecart');
const DOORS = set('door doubledoor irondoor celldoor gate fencegate');
const PLAIN = /^(grass|dirt|stone|wood|cobbles|sand|mud|snow|ice|ash|basalt|redsand|salt|marble|carpet|cavefloor|darkwood|parquet|checkered|mosaic|terracotta|brickfloor|strawfloor|gravelpath|hellground|hellslab|magmarock|brasstile|cloud|sky|seafloor|duskstone|shadesoil|dreamgrass|sunmarble|mossground|mycelium|crystalfloor|rakedsand|shallow|deep|swampwater|lava|styx|pit|bridge|pier|boardwalk|stairs|cavewall|undergrowth|tallgrass|charred|grate|canalwater|rug|roundrug|wovenrug|furrug|fire)$/;

export const burns = (id: string) => WOOD.has(id) || GREEN.has(id) || DRY.has(id);
/** Chance per round that fire next to it takes hold. */
export const catches = (id: string) => (DRY.has(id) ? 0.6 : FLOORS.has(id) ? 0.12 : WOOD.has(id) ? 0.3 : id === 'tallgrass' || id === 'undergrowth' ? 0.3 : GREEN.has(id) ? 0.18 : 0);
export const burnRounds = (id: string) => (DRY.has(id) || FLOORS.has(id) || id === 'tallgrass' ? 2 : TREES.has(id) ? 5 : 4);
/** What the fire leaves. */
export const afterFire = (id: string) => (TREES.has(id) ? 'burnttree' : /wall|window|door|shutter/.test(id) ? 'splinters' : 'charred');
/** Hit points of a thing against blasts (null: nothing to break). */
export const toughness = (id: string): number | null => (DRY.has(id) ? 6 : /window|stainedglass|standmirror|magicmirror|crystalball/.test(id) ? 8 : id === 'citywall' || id === 'obelisk' ? 60 : id === 'crackedwall' ? 15 : /^(wall|goldarch)$/.test(id) ? 42 : STONE.has(id) ? 28 : /timberwall|logwall|palisade/.test(id) ? 20 : TREES.has(id) ? 26 : WOOD.has(id) ? 12 : GREEN.has(id) ? 10 : null);
export const wreckOf = (id: string) => (TREES.has(id) ? 'log' : /^(wall|crackedwall|citywall|stonewall)$/.test(id) ? 'ruinwall' : id === 'pillar' ? 'brokenpillar' : STONE.has(id) ? 'rubble' : GREEN.has(id) ? 'charred' : 'splinters');

export function deedsFor(id: string, o: { searched?: boolean; was?: string } = {}): DeedInfo[] {
  const out: DeedInfo[] = [], add = (deed: Deed, icon: string, label: string, check?: DeedInfo['check'], free?: boolean) => out.push({ deed, icon, label, ...(check ? { check } : {}), ...(free ? { free } : {}) });
  if (id === 'fire') { add('douse', '💧', 'Put the fire out', { skill: 'dexterity', dc: 10 }); return out; }
  if (DOORS.has(id)) { add('openDoor', '🚪', 'Open it wide', undefined, true); if (id !== 'fencegate') add('barDoor', '🔒', 'Shut and bar it'); add('smash', '💥', 'Break it down', { skill: 'strength', dc: id === 'irondoor' || id === 'celldoor' || id === 'gate' ? 22 : 15 }); }
  if (id === 'dooropen') { add('closeDoor', '🚪', 'Close it', undefined, true); add('barDoor', '🔒', 'Shut and bar it'); }
  if (id === 'doorshut') { add('closeDoor', '🔓', 'Lift the bar'); add('smash', '💥', 'Break it down', { skill: 'strength', dc: 17 }); }
  if (id === 'window') { add('shut', '🪟', 'Close the shutters', undefined, true); add('smash', '💥', 'Smash the window', { skill: 'strength', dc: 8 }); } if (id === 'shutters') { add('unshut', '🪟', 'Open the shutters', undefined, true); add('smash', '💥', 'Break the shutters', { skill: 'strength', dc: 12 }); }
  if (/^(chest|treasurechest|trunks|sarcophagus|coffin|mimic)$/.test(id)) add('open', '🧰', id === 'sarcophagus' || id === 'coffin' ? 'Push the lid aside' : 'Open it', id === 'sarcophagus' ? { skill: 'athletics', dc: 12 } : undefined);
  if (id === 'web' || id === 'cocoons') add('clear', '🗡', 'Cut it away');
  if (TREES.has(id)) add('fell', '🪓', 'Fell it', { skill: 'athletics', dc: id.startsWith('giant') || id === 'jungletree' ? 18 : 14 });
  if (TALL.has(id)) add('topple', '🫸', 'Topple it', { skill: 'athletics', dc: STONE.has(id) ? 16 : 12 });
  if (toughness(id) !== null && !TREES.has(id) && !DOORS.has(id) && !/^(window|shutters|doorshut|dooropen|splinters|cottage|barn|windmill|timberhouse|shop|bush|berrybush|log|stump|hedge|reeds|fernery|kelp|vines|undergrowth|tallgrass|bamboo|citywall|obelisk)$/.test(id)) add('smash', '💥', 'Smash it', { skill: 'strength', dc: /^(wall|timberwall|logwall)$/.test(id) ? (id === 'wall' ? 26 : 20) : STONE.has(id) ? 20 : 13 });
  if (burns(id) && id !== 'splinters' && !/^(cottage|barn|windmill|timberhouse|shop)$/.test(id)) add('light', '🔥', 'Set it on fire');
  if (/^(well|fountain|waterpump|font|trough|hotspring)$/.test(id)) add('drink', '🥤', 'Drink from it');
  if (/^(harp|organ|wardrums|churchbell|windbells|belltower)$/.test(id)) add('play', '🎵', /bell/.test(id) ? 'Ring it' : 'Play it', { skill: 'performance', dc: 12 });
  if (/^(altar|shrine|saint|statue|holybanner|weeper|lightpillar)$/.test(id)) add('pray', '🙏', 'Say a prayer');
  if (!PLAIN.test(id) && !DOORS.has(id) && !/wall$|window|doorshut|dooropen|shutters|splinters|rubble/.test(id) && !o.searched) add('look', '🔎', BOX.has(id) && !/^(chest|treasurechest|trunks|sarcophagus|coffin)$/.test(id) ? 'Search it' : 'Take a closer look', { skill: 'investigation', dc: 12 });
  return out;
}
/** Is there more to do here than to walk on? (then a right-click asks first) */
export const worthAsking = (id: string) => DOORS.has(id) || /^(fire|web|cocoons|dooropen|bones|remains|skullpile|treasure|gemheap|weaponpile)$/.test(id);
/** Where something may be hidden: the chance of a find, and how good it is (0 = trinket, 1 = purse, 2 = treasure). */
export function hides(id: string): { chance: number; worth: 0 | 1 | 2 } {
  if (/^(treasurechest|treasure|gemheap|reliquary)$/.test(id)) return { chance: 0.9, worth: 2 }; if (/^(chest|trunks|sarcophagus|coffin)$/.test(id)) return { chance: 0.6, worth: 1 };
  if (BOX.has(id)) return { chance: 0.16, worth: 0 }; if (/^(bones|remains|skullpile|boneheap|weaponpile|desk|bookshelf|alchemy|cauldron|altar|shrine|throne|wardrobe|bed|noblebed|doublebed|dragonskull|wreckage|warmachine|pearlclam|giantshell)$/.test(id)) return { chance: 0.13, worth: 0 };
  return { chance: 0.04, worth: 0 };
}

const SAY: Array<[RegExp, string[]]> = [
  [/chest|trunk/, ['Empty, but the bottom sounds hollow. It is only a mouse hole.', 'Moth-eaten cloth and a dried flower between two letters.', 'Someone was here first: fresh scratches round the lock.', 'A child’s wooden horse, wrapped with great care.']],
  [/crate|barrel|supplies|goods|pantry|flour|keg/, ['Salted fish. Very much salted fish.', 'Nails, sorted by size by somebody with too much time.', 'Turnips. One of them looks like the mayor.', 'The seal is from a merchant house that burned down years ago.', 'Straw, and under it more straw.']],
  [/book|scroll|desk|lectern|reading|library/, ['A treatise on the proper folding of tent canvas, volume three.', 'Somebody has written “do not trust the cook” in the margin.', 'A letter, half finished: “If you read this, I was right about the well.”', 'The dust shows where one book is missing.', 'A family tree with one name carefully cut out.']],
  [/bone|remains|skull|coffin|sarcophag|grave|tomb|rib/, ['The bones are older than the walls.', 'A clean cut. Whoever did this knew their trade.', 'The left hand still holds a broken string of prayer beads.', 'Tooth marks. Not from an animal you know.', 'The name on it has been scratched out.']],
  [/statue|pillar|totem|obelisk|rune|monolith|saint|weeper|face/, ['The eyes follow you – no, it was only the light.', 'At its foot: worn letters, “… and they paid”.', 'One finger points at a place that is now under the ground.', 'Fresh wax. Someone still comes here.', 'The stone is warm, though nothing here is.']],
  [/tree|bush|log|stump|mushroom|shroom|flower|bamboo|hedge|fern/, ['Claw marks, higher than a man can reach.', 'A bird’s nest with one blue egg.', 'Two initials in a heart; one was carved much later.', 'Ants, in a very straight line, going somewhere important.', 'Someone has cut a notch here for every day. There are forty-one.']],
  [/altar|shrine|font|ritual|circle|blood/, ['The stains go deeper than they should.', 'An offering: three coins of three different kings.', 'The air tastes of iron here.', 'The candles have not burned down for a long time – and they are still warm.']],
  [/table|counter|chair|stool|bench|sofa/, ['Under the table top: a knife, rusted into the wood.', 'Somebody has carved the rules of a game nobody knows.', 'Crumbs. Whoever ate here left in a hurry.', 'The third leg is newer than the others.']],
  [/bed|cot|wardrobe|dresser|nightstand/, ['Under the pillow: a milk tooth and a coin that is not worth taking.', 'It smells of lavender and of something burnt.', 'The sheets are still warm.', 'A dress of a fashion older than your grandmother.']],
  [/cage|gallows|stocks|rack|iron|chain|manacle/, ['Scratches on the inside. Many.', 'The lock was opened from within.', 'Someone oiled this not long ago.']],
  [/anvil|forge|tool|weapon|armor|workbench|catapult|ballista|machine/, ['Good work, dwarven perhaps. The maker’s mark has been filed off.', 'The last thing made here was a key.', 'One bolt is missing. Somebody knew which one.']],
  [/coral|shell|kelp|anemone|reef|clam|wreck/, ['A ring grows in the middle of it. It cannot be taken without breaking everything.', 'The figurehead’s smile has not suffered under water.', 'It closes a little when you hum.']],
];
const ELSE = ['Nothing but dust and an old story.', 'It is exactly what it looks like. That is almost suspicious.', 'Someone was here before you. A long time before you.', 'You learn that spiders like this place.', 'It has seen better days. Haven’t we all.'];
export const whatYouSee = (id: string, roll: number) => { const l = SAY.find(([re]) => re.test(id))?.[1] ?? ELSE; return l[Math.floor(roll * l.length) % l.length]; };

// ---------------------------------------------------------------- fire and blasts
export type Burning = Record<HexKey, number>;
export const MAX_FIRES = 36;
type Tiles = ReadonlyMap<HexKey, { id: string }>;
/** One round of fire. `was`: what stood there before it burned. Returns the new fires and all tiles that change. */
export function burnStep(tiles: Tiles, burning: Burning, was: Record<HexKey, string>, rnd: () => number): { burning: Burning; change: Map<HexKey, string>; caught: HexKey[]; out: HexKey[] } {
  const next: Burning = {}, change = new Map<HexKey, string>(), caught: HexKey[] = [], out: HexKey[] = [], live = Object.keys(burning).filter((k) => tiles.get(k)?.id === 'fire');
  for (const k of live) { if (burning[k] <= 1) { out.push(k); change.set(k, afterFire(was[k] ?? 'grass')); } else next[k] = burning[k] - 1; }
  for (const k of live) for (const n of neighbors(parseKey(k)).map(hexKey)) { const id = tiles.get(n)?.id; if (!id || id === 'fire' || change.has(n) || Object.keys(next).length >= MAX_FIRES) continue; if (rnd() < catches(id)) { next[n] = burnRounds(id); change.set(n, 'fire'); caught.push(n); } }
  return { burning: next, change, caught, out };
}
const HOT = /fire/i, BREAKS = /thunder|force|bludgeon|lightning|acid/i, COLD = /cold/i;
/** What a blast of `damage` of a type does to the things in its area. */
export function blast(tiles: Tiles, area: Iterable<HexKey>, damage: number, type: string, rnd: () => number): { change: Map<HexKey, string>; lit: HexKey[]; broken: HexKey[]; quenched: HexKey[] } {
  const change = new Map<HexKey, string>(), lit: HexKey[] = [], broken: HexKey[] = [], quenched: HexKey[] = [];
  for (const k of area) {
    const id = tiles.get(k)?.id; if (!id) continue;
    if (id === 'fire') { if (COLD.test(type)) { change.set(k, 'charred'); quenched.push(k); } continue; }
    const hp = toughness(id), web = id === 'web' || id === 'cocoons';
    if (HOT.test(type)) { if (web || (hp !== null && burns(id) && damage >= hp && rnd() < 0.35)) { change.set(k, web ? 'charred' : wreckOf(id)); broken.push(k); } else if (lit.length < 16 && (burns(id) || FLOORS.has(id)) && rnd() < (FLOORS.has(id) ? 0.2 : Math.min(0.85, 0.25 + damage / 50))) { change.set(k, 'fire'); lit.push(k); } continue; }
    if (BREAKS.test(type) && hp !== null && damage >= hp * (0.8 + rnd() * 0.4)) { change.set(k, wreckOf(id)); broken.push(k); }
  }
  return { change, lit, broken, quenched };
}
/** The hex a toppled thing or a felled tree falls onto: straight away from whoever pushed. */
export const fallsOn = (from: { q: number; r: number }, at: { q: number; r: number }): HexKey => { const d = { q: at.q - from.q, r: at.r - from.r }, l = Math.max(1, Math.abs(d.q), Math.abs(d.r), Math.abs(d.q + d.r)); return hexKey({ q: at.q + Math.round(d.q / l), r: at.r + Math.round(d.r / l) }); };
