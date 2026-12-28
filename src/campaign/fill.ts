/**
 * APEX 3.3 – “fill this area with …”: furnishes any group of hexes by theme. Shelves and hearths go to the walls, tables
 * and altars into the room, rugs under them; doors stay free and no place gets cut off. The same rules furnish the
 * houses of the structure library (structures.ts). Pure and deterministic (seed).
 */
import { hexKey, neighbors, parseKey, distance, type HexKey } from '../game/hex.js';
import { decodeTiles, paintHexes, tileDef, type HexSceneData, type TileId } from './hexScene.js';
import { INDOOR } from './rooms.js';
import { isWallish } from './smartTiles.js';

export interface FillTheme {
  id: string; label: string; icon: string; family: 'Home' | 'Tavern & town' | 'Trade & craft' | 'Faith & magic' | 'Dungeon' | 'War & wild';
  /** Floor laid first (only where “lay the floor” is on). */ floor?: TileId;
  /** Always there, against the wall / in the room; then more of the pool until it looks lived in. */
  wall: TileId[]; walls: TileId[]; mid: TileId[]; mids: TileId[]; loose?: TileId[];
  rug?: TileId; /** Rows of seats that look at the altar. */ rows?: TileId;
  /** Enemy group (game/groups.ts) that belongs here. */ group?: string;
  outdoor?: boolean; /** share of the wall places and of the floor that get something */ full?: [number, number];
}
const t = (id: string, icon: string, label: string, family: FillTheme['family'], o: Omit<FillTheme, 'id' | 'icon' | 'label' | 'family'>): FillTheme => ({ id, icon, label, family, ...o });
export const FILL_THEMES: FillTheme[] = [
  t('witch', '🧹', 'Witch’s hut', 'Faith & magic', { floor: 'darkwood', wall: ['witchshelf', 'herbs', 'brooms', 'cot', 'hearth'], walls: ['witchshelf', 'herbs', 'potionshelf', 'kitchenshelf', 'trunks'], mid: ['cauldron', 'crystalball'], mids: ['alchemy', 'bookpile', 'smalltable'], loose: ['floorcandles', 'skullpile', 'mushrooms'], rug: 'roundrug', group: 'g-witch' }),
  t('wizard', '🔮', 'Wizard’s study', 'Faith & magic', { floor: 'parquet', wall: ['bookshelf', 'bookshelf', 'scrollrack', 'alchemy', 'magicmirror'], walls: ['bookshelf', 'potionshelf', 'scrollrack', 'desk', 'globe'], mid: ['orrery', 'lectern', 'telescope'], mids: ['bookpile', 'globe', 'candelabra', 'vat'], loose: ['bookpile', 'floorcandles'], rug: 'rug', group: 'g-mage' }),
  t('library', '📚', 'Library', 'Faith & magic', { floor: 'parquet', wall: ['bookshelf', 'bookshelf', 'bookshelf', 'bookshelf', 'readingnook'], walls: ['bookshelf', 'bookshelf', 'scrollrack', 'lowshelf', 'paintings'], mid: ['desk', 'globe'], mids: ['lowshelf', 'readingnook', 'smalltable', 'lectern', 'candelabra'], loose: ['bookpile'], rug: 'rug', full: [0.85, 0.2] }),
  t('ritual', '⛧', 'Cult ritual', 'Faith & magic', { floor: 'stone', wall: ['holybanner', 'walltorch', 'walltorch', 'holybanner'], walls: ['holybanner', 'walltorch', 'remains', 'skullpile'], mid: ['bloodaltar', 'circle', 'brazier', 'brazier'], mids: ['ritual', 'candelabra', 'brazier'], loose: ['floorcandles', 'bones', 'ritual'], group: 'g-cult-ritual' }),
  t('chapel', '⛪', 'Chapel', 'Faith & magic', { floor: 'marble', wall: ['altar', 'prayercandles', 'saint', 'holybanner', 'font'], walls: ['holybanner', 'saint', 'prayercandles', 'candelabra'], mid: ['candelabra', 'candelabra'], mids: [], rows: 'pew', full: [0.45, 0], group: 'g-temple' }),
  t('cathedral', '✝', 'Large church', 'Faith & magic', { floor: 'checkered', wall: ['altar', 'pulpit', 'organ', 'font', 'reliquary', 'saint', 'saint', 'prayercandles'], walls: ['holybanner', 'saint', 'prayercandles', 'candelabra', 'holybanner'], mid: ['candelabra', 'candelabra', 'tomb'], mids: [], rows: 'pew', full: [0.45, 0], group: 'g-temple' }),
  t('living', '🛋', 'Living room', 'Home', { floor: 'wood', wall: ['hearth', 'armchair', 'sideboard'], walls: ['bookshelf', 'clock', 'paintings', 'houseplant', 'lowshelf', 'readingnook', 'drapes'], mid: ['roundtable'], mids: ['rocker', 'smalltable', 'spinningwheel'], loose: ['chairs'], rug: 'wovenrug', group: 'g-villagers' }),
  t('hall', '🍽', 'Dining hall', 'Home', { floor: 'parquet', wall: ['hearth', 'sideboard', 'holybanner'], walls: ['paintings', 'holybanner', 'sideboard', 'candelabra', 'drapes', 'winerack'], mid: ['feasttable', 'feasttable', 'feasttable'], mids: ['candelabra', 'diningtable'], rug: 'rug' }),
  t('bedroom', '🛏', 'Bedroom', 'Home', { floor: 'wood', wall: ['doublebed', 'nightstand', 'wardrobe', 'dresser'], walls: ['trunks', 'standmirror', 'paintings', 'houseplant', 'drapes', 'chest'], mid: [], mids: ['chairs', 'armchair'], rug: 'wovenrug' }),
  t('noble', '👑', 'Noble bedchamber', 'Home', { floor: 'parquet', wall: ['noblebed', 'nightstand', 'wardrobe', 'standmirror', 'dresser', 'hearth'], walls: ['drapes', 'paintings', 'clock', 'vase', 'desk', 'armchair'], mid: ['bath'], mids: ['harp', 'smalltable', 'sofa'], rug: 'rug' }),
  t('dorm', '🛌', 'Sleeping quarters', 'Home', { floor: 'wood', wall: ['bunkbed', 'bunkbed', 'trunks', 'cot'], walls: ['bunkbed', 'cot', 'trunks', 'chest', 'cot'], mid: ['stools'], mids: ['smalltable'], loose: ['chairs'], full: [0.9, 0.12] }),
  t('kitchen', '🍲', 'Kitchen', 'Home', { floor: 'terracotta', wall: ['stove', 'worktop', 'kitchenshelf', 'pantry', 'washtub'], walls: ['kitchenshelf', 'worktop', 'herbs', 'barrels', 'flour', 'bottleshelf'], mid: ['preptable'], mids: ['meatrack', 'cheesetable', 'pantry'], loose: ['flour'], group: 'g-villagers' }),
  t('tavern', '🍺', 'Tavern', 'Tavern & town', { floor: 'wood', wall: ['bottleshelf', 'bigkeg', 'hearth', 'winerack'], walls: ['barrels', 'barrelstack', 'paintings', 'bottleshelf', 'lowshelf'], mid: ['counter', 'counter', 'stools', 'taverntable', 'taverntable'], mids: ['stools', 'taverntable', 'roundtable', 'stools'], loose: ['chairs', 'brokentable'], full: [0.55, 0.36], group: 'g-tavern' }),
  t('market', '🧺', 'Market', 'Tavern & town', { floor: 'cobbles', outdoor: true, wall: ['stall', 'fruitstall', 'bakerstall', 'clothstall'], walls: ['stall', 'fruitstall', 'clothstall', 'merchantcart', 'crates', 'barrels'], mid: ['fountain'], mids: ['stall', 'handcart', 'bench', 'noticeboard'], loose: ['supplies'], full: [0.5, 0.16], group: 'g-villagers' }),
  t('garden', '🌷', 'Garden', 'Tavern & town', { floor: 'grass', outdoor: true, wall: ['hedge', 'hedge', 'flowers'], walls: ['hedge', 'flowers', 'berrybush', 'orchard'], mid: ['fountain', 'bench', 'bench'], mids: ['flowers', 'planter', 'sundial', 'statue', 'flowers'], loose: ['flowers'], full: [0.7, 0.3] }),
  t('shop', '💰', 'General store', 'Trade & craft', { floor: 'wood', wall: ['shopcounter', 'kitchenshelf', 'clothbolts', 'goods', 'potionshelf'], walls: ['goods', 'kitchenshelf', 'weaponcrates', 'crates', 'barrels', 'lowshelf'], mid: ['gemdisplay'], mids: ['supplies', 'crates', 'pantry'], loose: ['supplies'], group: 'g-merchant' }),
  t('smithy', '⚒', 'Smithy', 'Trade & craft', { floor: 'stone', wall: ['forge', 'toolwall', 'weaponrack', 'workbench', 'armorstand'], walls: ['ingots', 'swordwall', 'weaponrack', 'barrels', 'toolwall'], mid: ['anvil', 'grindstone'], mids: ['ingots', 'washtub', 'weaponcrates'], loose: ['oreheap'], group: 'g-smith' }),
  t('carpenter', '🪚', 'Carpenter’s workshop', 'Trade & craft', { floor: 'wood', wall: ['workbench', 'toolwall', 'lumber'], walls: ['lumber', 'workbench', 'crates', 'woodpile'], mid: ['lumber', 'workbench'], mids: ['chairs', 'crates', 'lumber'] }),
  t('weaver', '🧵', 'Tailor and weaver', 'Trade & craft', { floor: 'wood', wall: ['clothbolts', 'loom', 'standmirror'], walls: ['clothbolts', 'lowshelf', 'trunks', 'drapes'], mid: ['spinningwheel', 'shopcounter'], mids: ['loom', 'spinningwheel', 'smalltable'], rug: 'wovenrug' }),
  t('alchemist', '⚗', 'Alchemist', 'Trade & craft', { floor: 'stone', wall: ['alchemy', 'potionshelf', 'potionshelf', 'witchshelf'], walls: ['potionshelf', 'alchemy', 'scrollrack', 'herbs', 'desk'], mid: ['vat', 'cauldron'], mids: ['alchemy', 'crates', 'bookpile'] }),
  t('bakery', '🥖', 'Bakery', 'Trade & craft', { floor: 'terracotta', wall: ['oven', 'flour', 'shopcounter', 'kitchenshelf'], walls: ['flour', 'worktop', 'kitchenshelf', 'barrels'], mid: ['preptable', 'cheesetable'], mids: ['flour', 'pantry'], loose: ['flour'] }),
  t('storage', '📦', 'Storeroom', 'Trade & craft', { floor: 'stone', wall: ['cratestack', 'barrelstack', 'goods'], walls: ['cratestack', 'barrelstack', 'crates', 'barrels', 'goods', 'supplies'], mid: ['crates'], mids: ['crates', 'barrels', 'supplies', 'weaponcrates'], full: [0.85, 0.35], group: 'g-rats' }),
  t('winecellar', '🍷', 'Wine cellar', 'Trade & craft', { floor: 'brickfloor', wall: ['winerack', 'winerack', 'bigkeg'], walls: ['winerack', 'bigkeg', 'barrelstack', 'walltorch'], mid: ['smalltable'], mids: ['barrels', 'crates'], full: [0.9, 0.15], group: 'g-rats' }),
  t('crypt', '⚰', 'Crypt', 'Dungeon', { floor: 'stone', wall: ['tomb', 'urns', 'walltorch', 'sarcophagus'], walls: ['urns', 'remains', 'sarcophagus', 'walltorch', 'skullpile', 'coffin'], mid: ['sarcophagus', 'sarcophagus'], mids: ['coffin', 'tomb', 'brazier', 'pillar'], loose: ['bones', 'web'], group: 'g-restless-dead' }),
  t('prison', '⛓', 'Prison', 'Dungeon', { floor: 'stone', wall: ['manacles', 'cage', 'remains', 'walltorch'], walls: ['manacles', 'cot', 'cage', 'remains', 'walltorch'], mid: ['cage'], mids: ['cage', 'stools', 'barrels'], loose: ['bones', 'strawfloor'], group: 'g-thugs' }),
  t('torture', '🔥', 'Torture chamber', 'Dungeon', { floor: 'stone', wall: ['ironmaiden', 'manacles', 'toolwall', 'manacles', 'walltorch'], walls: ['manacles', 'remains', 'walltorch', 'toolwall'], mid: ['rack', 'brazier', 'cage'], mids: ['cage', 'smalltable'], loose: ['bones', 'chains'], group: 'g-cult-cell' }),
  t('treasury', '💎', 'Treasury', 'Dungeon', { floor: 'marble', wall: ['treasurechest', 'armorstand', 'chest', 'swordwall'], walls: ['chest', 'treasurechest', 'vase', 'armorstand', 'goods'], mid: ['treasure', 'gemheap', 'pedestal'], mids: ['treasure', 'gemdisplay', 'pedestal', 'chest', 'mimic'], loose: ['gemheap'], group: 'g-guardians' }),
  t('armory', '🛡', 'Armoury', 'Dungeon', { floor: 'stone', wall: ['weaponrack', 'weaponrack', 'armorstand', 'swordwall'], walls: ['weaponrack', 'armorstand', 'swordwall', 'weaponcrates', 'ammo'], mid: ['dummy'], mids: ['weaponcrates', 'ammo', 'grindstone', 'dummy'], group: 'g-guards' }),
  t('throne', '🏰', 'Throne room', 'Dungeon', { floor: 'marble', wall: ['throne', 'holybanner', 'holybanner', 'armorstand', 'armorstand'], walls: ['holybanner', 'armorstand', 'walltorch', 'vase', 'saint'], mid: [], mids: ['pillar', 'brazier', 'pillar', 'candelabra'], rug: 'carpet', full: [0.6, 0.14], group: 'g-guards' }),
  t('spiders', '🕷', 'Spider lair', 'Dungeon', { wall: ['cocoons', 'web', 'cocoons'], walls: ['web', 'cocoons', 'remains', 'bones'], mid: ['eggs', 'web'], mids: ['web', 'cocoons', 'eggs', 'web'], loose: ['web', 'bones'], full: [0.7, 0.4], group: 'g-spider-nest' }),
  t('den', '🐉', 'Monster’s den', 'Dungeon', { wall: ['bones', 'skullpile', 'remains'], walls: ['bones', 'rubble', 'remains', 'stalagmite'], mid: ['nest', 'treasure', 'bones'], mids: ['bones', 'eggs', 'rubble', 'skullpile'], loose: ['bones', 'rubble'], full: [0.4, 0.22], group: 'g-wild-beasts' }),
  t('mine', '⛏', 'Mine', 'Dungeon', { floor: 'cavefloor', wall: ['goldvein', 'minetools', 'oreheap'], walls: ['goldvein', 'minetools', 'walltorch', 'crates', 'oreheap'], mid: ['minecart', 'scaffold'], mids: ['oreheap', 'minetools', 'rubble', 'scaffold'], loose: ['oreheap', 'rubble'], group: 'g-goblin-raid' }),
  t('barracks', '⚔', 'Barracks', 'War & wild', { floor: 'stone', wall: ['bunkbed', 'bunkbed', 'weaponrack', 'armorstand', 'trunks'], walls: ['bunkbed', 'trunks', 'weaponrack', 'swordwall', 'cot'], mid: ['taverntable'], mids: ['dummy', 'stools', 'weaponcrates'], full: [0.85, 0.16], group: 'g-guards' }),
  t('warcamp', '⛺', 'Army camp', 'War & wild', { outdoor: true, wall: ['tent', 'tent', 'pavilion', 'weaponrack'], walls: ['tent', 'supplies', 'stakes', 'banner', 'weaponrack'], mid: ['campfire', 'wartable', 'campseats'], mids: ['campseats', 'wardrums', 'ammo', 'supplies', 'archerytarget'], loose: ['bedroll'], full: [0.55, 0.2], group: 'g-orc-warband' }),
  t('bandits', '🗡', 'Bandit camp', 'War & wild', { outdoor: true, wall: ['tent', 'bedroll', 'crates', 'tent'], walls: ['tent', 'crates', 'barrels', 'bedroll', 'supplies', 'stakes'], mid: ['campfire', 'campseats', 'campseats'], mids: ['campseats', 'chest', 'weaponpile', 'cookpot'], loose: ['bedroll'], full: [0.5, 0.2], group: 'g-bandit-gang' }),
  t('stable', '🐴', 'Stable', 'War & wild', { floor: 'strawfloor', wall: ['trough', 'haybales', 'hitchingpost'], walls: ['haybales', 'trough', 'hitchingpost', 'toolwall', 'supplies'], mid: ['haybales'], mids: ['wheelbarrow', 'hitchingpost', 'haybales'], loose: ['wheelbarrow'], full: [0.6, 0.15] }),
  t('farmyard', '🌾', 'Farmyard', 'War & wild', { outdoor: true, floor: 'dirt', wall: ['haystack', 'coop', 'woodpile', 'trough'], walls: ['haybales', 'cart', 'fence', 'veggies', 'beehives', 'pumpkins'], mid: ['well'], mids: ['wheelbarrow', 'scarecrow', 'haybales', 'dirt', 'cart'], loose: ['pumpkins'], full: [0.5, 0.14], group: 'g-villagers' }),
  t('graveyard', '🪦', 'Graveyard', 'War & wild', { outdoor: true, floor: 'grass', wall: ['deadtree', 'stonewall', 'saint'], walls: ['gravestone', 'deadtree', 'bush', 'gravestone'], mid: ['tomb', 'gravestone', 'gravestone', 'gravestone'], mids: ['gravestone', 'gravestone', 'gravestone', 'statue', 'coffin'], loose: ['flowers', 'fernery'], full: [0.5, 0.42], group: 'g-restless-dead' }),
];
export const fillTheme = (id: string) => FILL_THEMES.find((x) => x.id === id);

const OPEN = /^(door|doubledoor|irondoor|archway|curtainway|gate|celldoor|fencegate|hedgearch|stairs|ladder)$/;
export interface FillOptions { floor?: boolean; seed?: number; /** 0.5 sparse … 1.5 crowded */ density?: number }
/** What the hexes of an area become. Walls, doors and anything outside stay as they are. */
export function fillArea(tiles: ReadonlyMap<HexKey, { id: string }>, area: Iterable<HexKey>, theme: FillTheme, o: FillOptions = {}): Map<HexKey, TileId> {
  const cells = [...area].filter((k) => { const x = tiles.get(k); return !!x && !isWallish(x.id) && !OPEN.test(x.id); }), set = new Set(cells), out = new Map<HexKey, TileId>(); if (!cells.length) return out;
  let s = ((o.seed ?? 1) * 2654435761) >>> 0 || 1; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }, pick = <T>(l: T[]) => l[Math.floor(rnd() * l.length)], mixed = <T>(l: T[]) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const near = new Map(cells.map((k) => [k, neighbors(parseKey(k)).map(hexKey)])), idAt = (k: HexKey) => tiles.get(k)?.id ?? '';
  const walled = cells.some((k) => near.get(k)!.some((n) => isWallish(idAt(n)) && !OPEN.test(idAt(n))));
  const floors = new Map<string, number>(); for (const k of cells) { const id = idAt(k); if (tileDef('battle', id)?.cost === 1) floors.set(id, (floors.get(id) ?? 0) + 1); }
  const plain = [...floors].filter(([id]) => INDOOR.has(id) || /grass|dirt|cobbles|cavefloor|sand|snow/.test(id)).sort((a, b) => b[1] - a[1])[0]?.[0];
  const floor = (o.floor !== false ? theme.floor : undefined) ?? plain ?? (theme.outdoor ? 'grass' : 'stone'); for (const k of cells) out.set(k, floor);
  const side = (k: HexKey) => near.get(k)!.filter((n) => (walled ? isWallish(idAt(n)) && !OPEN.test(idAt(n)) : !set.has(n))).length;
  const way = new Set(cells.filter((k) => near.get(k)!.some((n) => OPEN.test(idAt(n))))); // in front of a door
  // how deep a hex lies in the room
  const deep = new Map<HexKey, number>(); let ring = cells.filter((k) => near.get(k)!.some((n) => !set.has(n))); ring.forEach((k) => deep.set(k, 0)); for (let d = 1; ring.length; d++) { const next: HexKey[] = []; for (const k of ring) for (const n of near.get(k)!) if (set.has(n) && !deep.has(n)) { deep.set(n, d); next.push(n); } ring = next; }
  const taken = new Set<HexKey>(), blocks = (id: string) => tileDef('battle', id)?.cost === null, solid = new Set<HexKey>();
  /** Would the room fall apart if this place were blocked? */
  const cuts = (k: HexKey) => { const free = cells.filter((x) => x !== k && !solid.has(x)); if (free.length < 2) return free.length === 0; const seen = new Set([free[0]]), q = [free[0]]; for (let i = 0; i < q.length; i++) for (const n of near.get(q[i])!) if (set.has(n) && n !== k && !solid.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } return seen.size < free.length; };
  const put = (k: HexKey, id: TileId) => { if (taken.has(k) || (blocks(id) && (way.has(k) || cuts(k)))) return false; out.set(k, id); taken.add(k); if (blocks(id)) solid.add(k); return true; };
  const d = o.density ?? 1, [fw, fm] = theme.full ?? [0.62, 0.24];
  // a rug (or a carpet from the door to the throne) under the middle
  const middle = [...cells].sort((a, b) => deep.get(b)! - deep.get(a)! || distance(parseKey(a), parseKey(cells[0])) - distance(parseKey(b), parseKey(cells[0])))[0];
  // 1. what must stand at the wall; the first piece faces the door
  const edge = mixed(cells.filter((k) => side(k) > 0 && !way.has(k))), doors = [...way];
  const far = (k: HexKey) => (doors.length ? Math.min(...doors.map((x) => distance(parseKey(k), parseKey(x)))) : 0);
  const walls = theme.wall.slice(); if (/^(altar|throne)$/.test(walls[0] ?? '')) { const first = walls.shift()!; const xy = (k: HexKey) => { const h = parseKey(k); return { x: h.q + h.r / 2, y: h.r * 0.866 }; }, c = cells.map(xy).reduce((m, p) => ({ x: m.x + p.x / cells.length, y: m.y + p.y / cells.length }), { x: 0, y: 0 }), f = xy(doors[0] ?? [...cells].sort((x, y) => far(x) - far(y))[0]), l = Math.hypot(c.x - f.x, c.y - f.y) || 1, u = { x: (c.x - f.x) / l, y: (c.y - f.y) / l }; const score = (k: HexKey) => { const p = xy(k), dx = p.x - f.x, dy = p.y - f.y; return dx * u.x + dy * u.y - 0.9 * Math.abs(dx * u.y - dy * u.x); }; const at = [...edge].sort((a, b) => score(b) - score(a))[0]; if (at) put(at, first); }
  for (const id of walls) for (const k of edge) if (put(k, id)) break;
  const anchor = cells.find((k) => /^(altar|throne)$/.test(out.get(k)!));
  if (theme.rows) { // rows of seats across the way from the door to the altar, an aisle in the middle
    const a = parseKey(anchor ?? middle), from = parseKey(doors[0] ?? [...cells].sort((x, y) => distance(parseKey(y), a) - distance(parseKey(x), a))[0]);
    // seats run along the hex direction that lies most across that way
    const xy = (h: { q: number; r: number }) => ({ x: h.q + h.r / 2, y: h.r * 0.866 }), A = xy(a), F = xy(from), v = { x: F.x - A.x, y: F.y - A.y }, len = Math.hypot(v.x, v.y) || 1, dirs = [{ x: 1, y: 0 }, { x: 0.5, y: -0.866 }, { x: -0.5, y: -0.866 }], u = dirs.reduce((b, x) => (Math.abs(x.x * v.x + x.y * v.y) < Math.abs(b.x * v.x + b.y * v.y) ? x : b));
    const n = { x: -u.y, y: u.x }, sign = Math.sign(n.x * v.x + n.y * v.y) || 1;
    for (const k of cells) { if (taken.has(k) || way.has(k)) continue; const p = xy(parseKey(k)), rel = { x: p.x - A.x, y: p.y - A.y }, row = Math.round((rel.x * n.x + rel.y * n.y) * sign / 0.866), across = Math.abs(rel.x * u.x + rel.y * u.y); if (row >= 3 && row % 2 === 1 && across > 0.6 && row * 0.866 < len - 0.6) put(k, theme.rows); }
  }
  if (theme.rug === 'carpet' && anchor) { let k: HexKey | undefined = doors[0] ?? middle; for (let i = 0; k && i < 30 && k !== anchor; i++) { if (!taken.has(k)) { out.set(k, 'carpet'); taken.add(k); } const from2: HexKey = k; k = near.get(from2)!.filter((n) => set.has(n)).sort((x, y) => distance(parseKey(x), parseKey(anchor)) - distance(parseKey(y), parseKey(anchor)))[0]; } }
  else if (theme.rug && cells.length >= 7) { const on = [middle, ...near.get(middle)!.filter((n) => set.has(n) && !taken.has(n))]; const line = theme.rug === 'roundrug' || cells.length < 14 ? on.slice(0, theme.rug === 'roundrug' ? 7 : 3) : on; for (const k of line) out.set(k, theme.rug); }
  // the same thing again and again only where it makes sense (tables, graves, webs), one or two of the rest
  const many = /table|stools|counter|gravestone|web|pew|crates|barrels|supplies|bones|haybales|stall|flowers|campseats|oreheap|rubble|eggs|cocoons|pillar|bookpile|hedge|bookshelf|bunkbed|cot|winerack|cratestack|goods|tent|holybanner|paintings/, count = (id: string) => [...taken].filter((k) => out.get(k) === id).length;
  const pickNew = (l: TileId[]) => { for (let i = 0; i < 6; i++) { const id = pick(l); if (many.test(id) || count(id) < 2) return id; } return l.find((id) => many.test(id)) ?? out.get(cells[0])!; };
  // 2. the middle
  const inner = mixed(cells.filter((k) => !way.has(k))).sort((a, b) => deep.get(b)! - deep.get(a)!), mids: HexKey[] = [];
  const row = /^(counter|feasttable)$/;
  for (const id of theme.mid) {
    const last = mids[mids.length - 1], joined = row.test(id) && last && out.get(last) === id ? near.get(last)!.filter((n) => set.has(n)) : null;
    const l = joined ?? inner.filter((k) => mids.every((m) => distance(parseKey(m), parseKey(k)) >= 2)); const at = [...l, ...inner].find((k) => put(k, id)); if (at) mids.push(at);
  }
  // 3. more of everything until it looks lived in
  let nw = Math.round(edge.length * fw * d) - edge.filter((k) => taken.has(k)).length; for (const k of edge) if (nw > 0 && !taken.has(k) && put(k, pickNew(theme.walls))) nw--;
  const rest = mixed(cells.filter((k) => !taken.has(k) && !way.has(k) && side(k) === 0)); let nm = Math.round(cells.length * fm * d) - mids.length;
  for (const k of rest) if (nm > 0 && theme.mids.length && near.get(k)!.filter((n) => solid.has(n)).length <= (d > 1.2 ? 3 : 1) && put(k, pickNew(theme.mids))) nm--;
  if (theme.loose) for (const k of rest) if (!taken.has(k) && rnd() < 0.05 * d && !RUGGED.test(out.get(k)!)) put(k, pick(theme.loose));
  return out;
}
const RUGGED = /rug$|carpet/;
/** Fills an area of a map; returns the new terrain. */
export function fillMap(data: HexSceneData, area: HexKey[], theme: FillTheme, o: FillOptions = {}): HexSceneData {
  const plan = fillArea(decodeTiles(data), area, theme, o), by = new Map<TileId, HexKey[]>(); for (const [k, id] of plan) by.set(id, [...(by.get(id) ?? []), k]);
  let out = data; for (const [id, keys] of by) out = paintHexes(out, keys, id); return out;
}
/** The closed room (or open patch) a hex lies in – for filling with one click. */
export function roomAt(tiles: ReadonlyMap<HexKey, { id: string }>, k: HexKey, limit = 91): HexKey[] {
  const stop = (id: string) => isWallish(id) || OPEN.test(id); if (!tiles.has(k) || stop(tiles.get(k)!.id)) return [];
  const g = [k], seen = new Set(g); for (let i = 0; i < g.length && g.length < limit; i++) for (const n of neighbors(parseKey(g[i])).map(hexKey)) { const x = tiles.get(n); if (!x || seen.has(n) || stop(x.id)) continue; seen.add(n); g.push(n); }
  return g.length >= limit ? [k, ...neighbors(parseKey(k)).map(hexKey), ...neighbors(parseKey(k)).flatMap((n) => neighbors(n).map(hexKey))].filter((x, i, l) => l.indexOf(x) === i && tiles.has(x) && !stop(tiles.get(x)!.id)) : g;
}
