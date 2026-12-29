/**
 * APEX 3.3 – the structure library: whole furnished buildings to put on a map. Every building is a shape whose walls run
 * along the hex directions (so they are straight), cut into rooms, with doors and windows; its rooms are furnished by
 * the themes of fill.ts. Turns in steps of 60°.
 */
import { hexKey, neighbors, parseKey, type Axial, type HexKey } from '../game/hex.js';
import { decodeTiles, heightLookup, paintHexes, setHeights, type HexSceneData, type TileId } from './hexScene.js';
import { fillArea, fillTheme } from './fill.js';
import { MAX_STOREYS, cutAt, floorTile, floorUnder, paintFloor } from './storeys.js';
import { INDOOR, findBuildings } from './rooms.js';

type Range = [number, number];
interface Shell { q: Range; r: Range; s: Range }
interface Cut { axis: 'q' | 'r' | 's'; at: number; door?: number; kind?: TileId; opening?: TileId; /** only where the other axis lies in this range */ from?: Range }
/** An upper floor: rooms of its own inside the same walls; `open` = a platform behind a parapet, under the sky. */
export interface Upper { rooms?: string[]; cuts?: Cut[]; floor?: TileId; open?: boolean; /** things standing on a platform */ things?: TileId[] }
export interface Structure { /** APEX 3.7 – floors above the ground */ upper?: Upper[]; /** who lurks on the top floor */ above?: string; id: string; label: string; icon: string; family: 'Village' | 'Town' | 'Faith & lore' | 'Fortified' | 'Camps & ruins'; note: string; walls: TileId; floor: TileId; shell: Shell; cuts?: Cut[]; /** theme per room, biggest room first */ rooms: string[]; door?: { side: 'q0' | 'q1' | 'r0' | 'r1' | 's0' | 's1'; kind?: TileId }; back?: { side: 'q0' | 'q1' | 'r0' | 'r1' | 's0' | 's1'; kind?: TileId }; windows?: TileId; /** share of the wall places */ light?: number; path?: TileId; ruin?: number; /** no walls: a place, not a building */ open?: boolean; group?: string }
const hexa = (a: number, b = a, c = a): Shell => ({ q: [-a, a], r: [-b, b], s: [-c, c] });
export const STRUCTURES: Structure[] = [
  { id: 'cottage', label: 'Small cottage', icon: '🏠', family: 'Village', note: 'One room with hearth, bed and table.', walls: 'timberwall', floor: 'wood', shell: hexa(3, 2, 3), rooms: ['living'], door: { side: 'r1' }, windows: 'window', light: 0.35 },
  { id: 'farmhouse', label: 'Farmhouse', icon: '🏡', family: 'Village', note: 'Living kitchen and a bedroom.', walls: 'timberwall', floor: 'wood', shell: hexa(5, 3, 5), cuts: [{ axis: 'q', at: 1, door: 0 }], rooms: ['living', 'bedroom'], door: { side: 'r1' }, windows: 'window', light: 0.35 },
  { id: 'cabin', label: 'Hunter’s log cabin', icon: '🪵', family: 'Village', note: 'Logs, hearth, furs.', walls: 'logwall', floor: 'wood', shell: hexa(3, 3, 3), rooms: ['living'], door: { side: 'r1' }, windows: 'window', light: 0.25 },
  { id: 'witchhut', label: 'Witch’s hut', icon: '🧙', family: 'Village', note: 'Cauldron, jars and a crystal ball – with its owner.', walls: 'logwall', floor: 'darkwood', shell: hexa(3, 3, 3), rooms: ['witch'], door: { side: 'r1', kind: 'curtainway' }, windows: 'window', light: 0.2, group: 'g-witch' },
  { id: 'stable', label: 'Stable', icon: '🐴', family: 'Village', note: 'Straw, troughs and hitching posts.', walls: 'logwall', floor: 'strawfloor', shell: hexa(4, 2, 4), rooms: ['stable'], door: { side: 'r1', kind: 'doubledoor' }, back: { side: 'r0', kind: 'doubledoor' } },
  { id: 'tavern', upper: [{ rooms: ['dorm', 'bedroom', 'bedroom'], cuts: [{ axis: 'q', at: -2, door: 0 }, { axis: 'q', at: 3, door: 0 }] }], label: 'Tavern', icon: '🍺', family: 'Town', note: 'Taproom, kitchen and two guest rooms.', walls: 'timberwall', floor: 'wood', shell: hexa(8, 5, 8), cuts: [{ axis: 'r', at: -1, door: -2 }, { axis: 'q', at: 0, from: [-4, -2] }, { axis: 'q', at: 4, door: -3, from: [-4, -2] }], rooms: ['tavern', 'kitchen', 'dorm', 'bedroom'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'window', light: 0.4, group: 'g-tavern' },
  { id: 'inn', upper: [{ rooms: ['bedroom', 'dorm'], cuts: [{ axis: 'q', at: 0, door: 1 }] }], label: 'Small inn', icon: '🛎', family: 'Town', note: 'Taproom and one sleeping room.', walls: 'timberwall', floor: 'wood', shell: hexa(6, 4, 6), cuts: [{ axis: 'q', at: 2, door: 0 }], rooms: ['tavern', 'dorm'], door: { side: 'r1' }, windows: 'window', light: 0.4 },
  { id: 'smithy', label: 'Smithy', icon: '⚒', family: 'Town', note: 'Forge, anvil and a bedroom behind.', walls: 'wall', floor: 'stone', shell: hexa(5, 3, 5), cuts: [{ axis: 'q', at: 2, door: 0 }], rooms: ['smithy', 'bedroom'], door: { side: 'r1', kind: 'archway' }, windows: 'window', light: 0.25, group: 'g-smith' },
  { id: 'store', label: 'General store', icon: '💰', family: 'Town', note: 'Sales room and storeroom.', walls: 'timberwall', floor: 'wood', shell: hexa(5, 3, 5), cuts: [{ axis: 'q', at: 1, door: 0 }], rooms: ['shop', 'storage'], door: { side: 'r1' }, windows: 'window', light: 0.45, group: 'g-merchant' },
  { id: 'bakery', label: 'Bakery', icon: '🥖', family: 'Town', note: 'Oven, flour and fresh bread.', walls: 'timberwall', floor: 'terracotta', shell: hexa(4, 3, 4), rooms: ['bakery'], door: { side: 'r1' }, windows: 'window', light: 0.4 },
  { id: 'warehouse', upper: [{ rooms: ['storage'], floor: 'wood' }], above: 'g-thugs', label: 'Warehouse', icon: '📦', family: 'Town', note: 'Crates to the ceiling.', walls: 'logwall', floor: 'stone', shell: hexa(6, 4, 6), rooms: ['storage'], door: { side: 'r1', kind: 'doubledoor' }, back: { side: 'q1' }, light: 0.1, windows: 'window' },
  { id: 'manor', upper: [{ rooms: ['bedroom', 'library', 'noble'], floor: 'parquet', cuts: [{ axis: 'q', at: -3, door: 0 }, { axis: 'q', at: 4, door: 0 }] }], label: 'Manor house', icon: '🏛', family: 'Town', note: 'Hall, study, kitchen and a noble bedchamber.', walls: 'wall', floor: 'parquet', shell: hexa(9, 6, 9), cuts: [{ axis: 'r', at: -1, door: 0 }, { axis: 'q', at: 1, door: -3, from: [-5, -2] }, { axis: 'q', at: -4, door: 2, from: [0, 5] }], rooms: ['hall', 'noble', 'library', 'kitchen'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'window', light: 0.45 },
  { id: 'chapel', label: 'Chapel', icon: '⛪', family: 'Faith & lore', note: 'Altar, pews and coloured windows.', walls: 'wall', floor: 'marble', shell: { q: [-4, 4], r: [-6, 6], s: [-6, 6] }, rooms: ['chapel'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'stainedglass', light: 0.35, group: 'g-temple' },
  { id: 'church', label: 'Church', icon: '✝', family: 'Faith & lore', note: 'Nave with organ and pulpit, sacristy beside it.', walls: 'wall', floor: 'checkered', shell: { q: [-6, 6], r: [-8, 8], s: [-8, 8] }, rooms: ['cathedral'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'stainedglass', light: 0.4, group: 'g-temple' },
  { id: 'wizardtower', upper: [{ rooms: ['library'] }, { rooms: ['wizard'] }], above: 'g-mage', label: 'Wizard’s tower', icon: '🔮', family: 'Faith & lore', note: 'Round tower room full of books and instruments.', walls: 'wall', floor: 'parquet', shell: hexa(4), rooms: ['wizard'], door: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.3, group: 'g-mage' },
  { id: 'library', upper: [{ rooms: ['library'] }], label: 'Library', icon: '📚', family: 'Faith & lore', note: 'Shelf after shelf and quiet corners.', walls: 'wall', floor: 'parquet', shell: hexa(6, 4, 6), rooms: ['library'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'window', light: 0.35 },
  { id: 'mausoleum', label: 'Mausoleum', icon: '⚰', family: 'Faith & lore', note: 'Tombs behind an iron door.', walls: 'wall', floor: 'stone', shell: hexa(3), rooms: ['crypt'], door: { side: 'r1', kind: 'irondoor' }, group: 'g-restless-dead' },
  { id: 'barracks', upper: [{ rooms: ['barracks'], floor: 'wood' }], label: 'Barracks', icon: '⚔', family: 'Fortified', note: 'Bunks and an armoury.', walls: 'wall', floor: 'stone', shell: hexa(6, 4, 6), cuts: [{ axis: 'q', at: 2, door: 0, opening: 'irondoor' }], rooms: ['barracks', 'armory'], door: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.2, group: 'g-guards' },
  { id: 'jail', label: 'Jail', icon: '⛓', family: 'Fortified', note: 'Guardroom and barred cells.', walls: 'wall', floor: 'stone', shell: hexa(6, 4, 6), cuts: [{ axis: 'r', at: -1, kind: 'bars', door: -1, opening: 'celldoor' }, { axis: 'q', at: 2, kind: 'bars', from: [-3, -2] }], rooms: ['barracks', 'prison', 'prison'], door: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.12, group: 'g-guards' },
  { id: 'keep', upper: [{ rooms: ['noble', 'armory'], floor: 'wood', cuts: [{ axis: 'q', at: 3, door: 0 }] }], above: 'g-guards', label: 'Small keep', icon: '🏰', family: 'Fortified', note: 'Throne room, armoury and treasury.', walls: 'wall', floor: 'marble', shell: hexa(8, 6, 8), cuts: [{ axis: 'q', at: 4, door: -2, opening: 'irondoor' }, { axis: 'q', at: -4, door: 2, opening: 'irondoor' }], rooms: ['throne', 'treasury', 'armory'], door: { side: 'r1', kind: 'portcullis' }, back: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.15, group: 'g-guards' },
  { id: 'banditcamp', label: 'Bandit camp', icon: '🏕', family: 'Camps & ruins', note: 'Tents round a fire, loot in the middle.', walls: 'palisade', floor: 'dirt', shell: hexa(4), rooms: ['bandits'], open: true, group: 'g-bandit-gang' },
  { id: 'warcamp', label: 'Palisade camp', icon: '⛺', family: 'Camps & ruins', note: 'A stockade with tents and a war table.', walls: 'palisade', floor: 'dirt', shell: hexa(6), rooms: ['warcamp'], door: { side: 'r1', kind: 'archway' }, group: 'g-orc-warband' },
  { id: 'ruin', label: 'Ruined house', icon: '🏚', family: 'Camps & ruins', note: 'Broken walls, spiders have moved in.', walls: 'wall', floor: 'stone', shell: hexa(5, 3, 5), cuts: [{ axis: 'q', at: 1, door: 0 }], rooms: ['spiders', 'storage'], door: { side: 'r1' }, ruin: 0.4, group: 'g-spider-nest' },
  { id: 'marketplace', label: 'Market place', icon: '🧺', family: 'Town', note: 'Stalls round a fountain.', walls: 'fence', floor: 'cobbles', shell: hexa(5), rooms: ['market'], open: true, group: 'g-villagers' },
  { id: 'cemetery', label: 'Graveyard', icon: '🪦', family: 'Faith & lore', note: 'Rows of graves behind a low wall.', walls: 'stonewall', floor: 'grass', shell: hexa(5, 4, 5), rooms: ['graveyard'], door: { side: 'r1', kind: 'fencegate' }, group: 'g-restless-dead' },
  // APEX 3.7 – made to be climbed
  { id: 'watchtower', upper: [{ rooms: ['armory'], floor: 'wood' }, { rooms: ['barracks'], floor: 'wood' }], above: 'g-bandit-ambush', label: 'Watchtower', icon: '🗼', family: 'Fortified', note: 'Three floors; whoever holds the top sees everything.', walls: 'wall', floor: 'stone', shell: hexa(3), rooms: ['barracks'], door: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.2, group: 'g-guards' },
  { id: 'tallhouse', upper: [{ rooms: ['bedroom', 'living'], cuts: [{ axis: 'q', at: 1, door: 0 }] }, { rooms: ['storage'] }], above: 'g-thugs', label: 'Tall town house', icon: '🏘', family: 'Town', note: 'Shop below, home above, and a loft nobody has looked into for years.', walls: 'timberwall', floor: 'wood', shell: hexa(4, 3, 4), rooms: ['shop'], door: { side: 'r1' }, windows: 'window', light: 0.45, group: 'g-merchant' },
  { id: 'gatehouse', upper: [{ rooms: ['armory'], floor: 'stone' }], above: 'g-guards', label: 'Gatehouse', icon: '⛩', family: 'Fortified', note: 'A road through it, a guardroom over it.', walls: 'wall', floor: 'stone', shell: hexa(5, 3, 5), rooms: [], door: { side: 'r1', kind: 'portcullis' }, back: { side: 'r0', kind: 'doubledoor' }, windows: 'window', light: 0.15 },
  // APEX 3.8
  { id: 'townhall', upper: [{ rooms: ['library', 'bedroom'], floor: 'parquet', cuts: [{ axis: 'q', at: 1, door: 0 }] }], label: 'Town hall', icon: '🏫', family: 'Town', note: 'A hall for the council and an archive above.', walls: 'wall', floor: 'checkered', shell: hexa(7, 5, 7), cuts: [{ axis: 'q', at: 4, door: 0 }], rooms: ['hall', 'library'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'window', light: 0.45, group: 'g-guards' },
  { id: 'longhouse', label: 'Longhouse', icon: '🛖', family: 'Village', note: 'One long hall for a whole clan.', walls: 'logwall', floor: 'wood', shell: hexa(9, 3, 9), rooms: ['tavern'], door: { side: 'r1', kind: 'doubledoor' }, back: { side: 'r0' }, windows: 'window', light: 0.2, group: 'g-orc-warband' },
  { id: 'mill', upper: [{ rooms: ['storage'] }, { rooms: ['storage'] }], label: 'Mill', icon: '🌾', family: 'Village', note: 'Flour dust, sacks and a creaking loft.', walls: 'wall', floor: 'wood', shell: hexa(3), rooms: ['bakery'], door: { side: 'r1' }, windows: 'window', light: 0.25 },
  { id: 'apothecary', upper: [{ rooms: ['bedroom'] }], label: 'Apothecary', icon: '⚗', family: 'Town', note: 'Jars to the ceiling; not all of them hold herbs.', walls: 'timberwall', floor: 'terracotta', shell: hexa(4, 3, 4), rooms: ['witch'], door: { side: 'r1' }, windows: 'window', light: 0.45, group: 'g-merchant' },
  { id: 'monastery', upper: [{ rooms: ['dorm', 'library'], cuts: [{ axis: 'q', at: 0, door: 1 }] }], label: 'Monastery', icon: '🕯', family: 'Faith & lore', note: 'Chapel, refectory and cells for the brothers and sisters.', walls: 'wall', floor: 'stone', shell: hexa(8, 5, 8), cuts: [{ axis: 'q', at: 2, door: 1 }, { axis: 'q', at: -4, door: 1 }], rooms: ['chapel', 'kitchen', 'library'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'stainedglass', light: 0.3, group: 'g-temple' },
  { id: 'prisontower', upper: [{ rooms: ['prison'], floor: 'stone' }, { rooms: ['prison'], floor: 'stone' }, { rooms: ['treasury'], floor: 'stone' }], above: 'g-mage', label: 'Prison tower', icon: '🗝', family: 'Fortified', note: 'The higher the cell, the more important the guest.', walls: 'wall', floor: 'stone', shell: hexa(3), rooms: ['barracks'], door: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.12, group: 'g-guards' },
  { id: 'haunted', upper: [{ rooms: ['bedroom', 'library'], cuts: [{ axis: 'q', at: 1, door: 0 }] }, { rooms: ['spiders'] }], above: 'g-restless-dead', label: 'Haunted house', icon: '👻', family: 'Camps & ruins', note: 'Nobody has lived here for years. Something has.', walls: 'timberwall', floor: 'darkwood', shell: hexa(6, 4, 6), cuts: [{ axis: 'q', at: 2, door: 0 }], rooms: ['living', 'kitchen'], door: { side: 'r1' }, windows: 'window', light: 0.3, group: 'g-restless-dead' },
];
export const structure = (id: string) => STRUCTURES.find((x) => x.id === id);
const spin = (h: Axial, n: number): Axial => { let { q, r } = h; for (let i = 0; i < ((n % 6) + 6) % 6; i++) [q, r] = [-r, q + r]; return { q, r }; };

/** The tiles of a building around (0,0). */
export function planStructure(s: Structure, turn = 0, seed = 1): Map<HexKey, TileId> {
  const inside = (q: number, r: number) => q >= s.shell.q[0] && q <= s.shell.q[1] && r >= s.shell.r[0] && r <= s.shell.r[1] && q + r >= s.shell.s[0] && q + r <= s.shell.s[1];
  const all: Axial[] = []; for (let q = s.shell.q[0]; q <= s.shell.q[1]; q++) for (let r = s.shell.r[0]; r <= s.shell.r[1]; r++) if (inside(q, r)) all.push({ q, r });
  let x = (seed * 48271 + 11) % 2147483647; const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
  const rim = (h: Axial) => neighbors(h).filter((n) => !inside(n.q, n.r)).length, tiles = new Map<HexKey, { id: TileId }>(), corner = new Set<HexKey>();
  for (const h of all) { const n = rim(h); tiles.set(hexKey(h), { id: n && !s.open ? s.walls : s.floor }); if (n >= 3) corner.add(hexKey(h)); }
  const val = (h: Axial, a: 'q' | 'r' | 's') => (a === 's' ? h.q + h.r : h[a]);
  for (const c of s.cuts ?? []) {
    const other = (h: Axial) => (c.axis === 'r' ? h.q : h.r), line = all.filter((h) => val(h, c.axis) === c.at && !rim(h) && (!c.from || (other(h) >= c.from[0] && other(h) <= c.from[1]))); if (!line.length) continue;
    line.forEach((h) => tiles.set(hexKey(h), { id: c.kind ?? s.walls }));
    if (c.door !== undefined) { const at = line.reduce((b, h) => (Math.abs(other(h) - c.door!) < Math.abs(other(b) - c.door!) ? h : b)); tiles.set(hexKey(at), { id: c.opening ?? 'door' }); }
    // every room must be reachable: a cut without a door of its own gets one if it closes a room
  }
  const gates = (d: Structure['door']) => { if (!d || s.open) return; const a = d.side[0] as 'q' | 'r' | 's', v = s.shell[a][Number(d.side[1])]; const line = all.filter((h) => val(h, a) === v && rim(h) === 2).sort((p, q) => (a === 'r' ? p.q - q.q : p.r - q.r)); const free = line.filter((h) => neighbors(h).some((n) => tiles.get(hexKey(n))?.id === s.floor)); const l = free.length ? free : line; const used = l.filter((h) => tiles.get(hexKey(h))!.id === s.walls); const at = used[Math.floor(used.length / 2)]; if (at) tiles.set(hexKey(at), { id: d.kind ?? 'door' }); };
  gates(s.door); gates(s.back);
  // rooms, biggest first; a room without any door gets one towards its neighbour
  const isFloor = (k: HexKey) => tiles.get(k)?.id === s.floor, seen = new Set<HexKey>(), rooms: HexKey[][] = [];
  for (const h of all) { const k = hexKey(h); if (seen.has(k) || !isFloor(k)) continue; const g = [k]; seen.add(k); for (let i = 0; i < g.length; i++) for (const n of neighbors(parseKey(g[i])).map(hexKey)) if (isFloor(n) && !seen.has(n)) { seen.add(n); g.push(n); } rooms.push(g); }
  rooms.sort((a, b) => b.length - a.length);
  const ways = /door|archway|curtain|gate|portcullis/;
  for (const g of rooms) if (!s.open && !g.some((k) => neighbors(parseKey(k)).some((n) => ways.test(tiles.get(hexKey(n))?.id ?? '')))) { const at = g.flatMap((k) => neighbors(parseKey(k)).map(hexKey)).find((n) => { const h = parseKey(n); return inside(h.q, h.r) && !rim(h) && tiles.get(n)!.id !== s.floor && neighbors(h).filter((m) => isFloor(hexKey(m)) && !g.includes(hexKey(m))).length > 0; }); if (at) tiles.set(at, { id: 'door' }); }
  // … and every room hangs together with the biggest one (two bedrooms with a door only to each other are a trap)
  for (let n = 0; !s.open && rooms.length && n < rooms.length; n++) {
    const ok = new Set(rooms[0]); for (const k of ok) for (const x of neighbors(parseKey(k)).map(hexKey)) { const h = parseKey(x); if (tiles.has(x) && !rim(h) && (isFloor(x) || ways.test(tiles.get(x)!.id))) ok.add(x); }
    const cut = rooms.find((g) => !g.some((k) => ok.has(k))); if (!cut) break;
    const wall = cut.flatMap((k) => neighbors(parseKey(k)).map(hexKey)).filter((x) => tiles.has(x) && !rim(parseKey(x)) && !isFloor(x) && neighbors(parseKey(x)).some((y) => ok.has(hexKey(y)) && isFloor(hexKey(y))));
    if (!wall.length) break;
    tiles.set(wall[Math.floor(wall.length / 2)], { id: 'door' });
  }
  if (s.windows) for (const h of all) { const k = hexKey(h); if (tiles.get(k)!.id === s.walls && rim(h) === 2 && !corner.has(k) && neighbors(h).some((n) => isFloor(hexKey(n))) && !neighbors(h).some((n) => /door|window|stained|arch/.test(tiles.get(hexKey(n))?.id ?? '')) && rnd() < (s.light ?? 0.3) * 1.5) tiles.set(k, { id: s.windows }); }
  rooms.forEach((g, i) => { const th = fillTheme(s.rooms[Math.min(i, s.rooms.length - 1)]); if (th) for (const [k, id] of fillArea(tiles, g, th, { seed: seed * 7 + i, floor: i > 0 || !th.floor ? th.floor !== undefined && !th.outdoor : !th.outdoor })) tiles.set(k, { id }); });
  if (s.ruin) for (const h of all) { const k = hexKey(h), id = tiles.get(k)!.id; if (id === s.walls && rnd() < s.ruin) tiles.set(k, { id: rnd() > 0.45 ? 'ruinwall' : 'rubble' }); }
  return new Map([...tiles].map(([k, v]) => [hexKey(spin(parseKey(k), turn)), v.id]));
}
/** APEX 3.7 – the floors above the ground of a building, first floor first, and the hex the stairs take on every floor. */
export function planUpper(s: Structure, turn = 0, seed = 1): { floors: Array<Map<HexKey, TileId>>; stairs: HexKey | null } {
  if (!s.upper?.length) return { floors: [], stairs: null };
  const base = planStructure(s, 0, seed), floors = s.upper.map((u, i) => {
    const plan = planStructure({ ...s, upper: undefined, door: undefined, back: undefined, ruin: undefined, floor: u.floor ?? s.floor, cuts: u.cuts, rooms: u.rooms ?? [], open: undefined, ...(u.open ? { walls: 'stonewall', windows: undefined, rooms: [] } : {}) }, 0, seed + 31 * (i + 1));
    if (u.open) { const inner = [...plan].filter(([, t]) => t !== 'stonewall').map(([k]) => k); (u.things ?? []).forEach((t, j) => { const k = inner[(j * 7 + seed * 3 + 2) % inner.length]; if (k !== '0,0') plan.set(k, t); }); }
    return plan;
  });
  // one shaft for all floors: against a wall, away from doors, where the least has to give way
  const rim = (p: Map<HexKey, TileId>, k: HexKey) => /wall|window|door|gate|arch|port|stained|bars|curtain/.test(p.get(k) ?? 'wall'), all = [base, ...floors], open = [...base.keys()].filter((k) => all.every((p) => p.has(k) && !rim(p, k)));
  const near = (p: Map<HexKey, TileId>, k: HexKey, re: RegExp) => neighbors(parseKey(k)).filter((n) => re.test(p.get(hexKey(n)) ?? '')).length, free = (t: TileId | undefined) => t && /^(wood|stone|marble|parquet|darkwood|checkered|terracotta|brickfloor|rug|roundrug|furrug|wovenrug|carpet)$/.test(t);
  const cost = (k: HexKey) => all.reduce((n, p) => n + (free(p.get(k)) ? 0 : 3) + near(p, k, /door|gate|arch|port|curtain/) * 4 - Math.min(2, near(p, k, /wall|window/)) + (neighbors(parseKey(k)).some((n) => free(p.get(hexKey(n)))) ? 0 : 6), 0), at = open.sort((a, b) => cost(a) - cost(b))[0]; if (!at) return { floors: [], stairs: null };
  for (const p of floors) p.set(at, 'stairs');
  // the way to the stairs must not be furnished shut
  for (const p of floors) if (!neighbors(parseKey(at)).some((n) => free(p.get(hexKey(n))))) { const n = neighbors(parseKey(at)).map(hexKey).find((x) => !rim(p, x)); if (n) p.set(n, 'wood'); }
  const turned = (k: HexKey) => hexKey(spin(parseKey(k), turn));
  return { floors: floors.map((p) => new Map([...p].map(([k, t]) => [turned(k), t]))), stairs: turned(at) };
}
/** APEX 3.8 – how many floors a building has as designed, and the same building with as many as one likes (1–5). */
export const floorsOf = (s: Structure) => 1 + (s.upper?.length ?? 0);
const MORE: Record<Structure['family'], string[]> = { Village: ['bedroom', 'storage'], Town: ['bedroom', 'dorm', 'storage'], 'Faith & lore': ['library', 'bedroom'], Fortified: ['barracks', 'armory', 'storage'], 'Camps & ruins': ['storage'] };
export function withFloors(s: Structure, n: number): Structure {
  const want = Math.max(1, Math.min(MAX_STOREYS + 1, Math.round(n))); if (s.open || want === floorsOf(s)) return s;
  const more = MORE[s.family], upper = Array.from({ length: want - 1 }, (_, i): Upper => s.upper?.[i] ?? { rooms: [more[i % more.length], more[(i + 1) % more.length]], ...(s.upper?.at(-1)?.cuts ? { cuts: s.upper.at(-1)!.cuts } : {}), floor: s.walls === 'wall' && s.family === 'Fortified' ? 'stone' : 'wood' });
  return { ...s, upper: upper.length ? upper : undefined };
}
/** Changes how many floors a house has that already stands on the map – any house, also one painted by hand. */
export function refloor(data: HexSceneData, at: HexKey, n: number, seed = 1): { hex: HexSceneData; floors: number } | null {
  const ground = decodeTiles(cutAt({ hex: data }, 0).hex!), house = findBuildings(ground).find((b) => b.rooms.some((r) => r.includes(at)) || b.walls.includes(at)); if (!house) return null;
  const foot = [...new Set([...house.rooms.flat(), ...house.walls])], own = new Set(foot), want = Math.max(1, Math.min(MAX_STOREYS + 1, Math.round(n))) - 1; let hex = data;
  for (let f = hex.upper?.length ?? 0; f > want; f--) hex = paintFloor(hex, f, new Map(foot.map((k) => [k, null])));
  if (!want) return { hex, floors: 1 };
  const rim = new Set(foot.filter((k) => neighbors(parseKey(k)).some((x) => !own.has(hexKey(x))))), stone = foot.filter((k) => ground.get(k)!.id === 'wall').length > house.walls.length / 3, wall = stone ? 'wall' : foot.some((k) => ground.get(k)!.id === 'logwall') ? 'logwall' : 'timberwall', inner = foot.filter((k) => !rim.has(k)); if (inner.length < 4) return null;
  const free = (k: HexKey) => INDOOR.has(ground.get(k)!.id), near = (k: HexKey) => neighbors(parseKey(k)).map(hexKey), shaft = inner.find((k) => ground.get(k)!.id === 'stairs' && floorTile({ hex: data }, k, 1)) ?? [...inner].filter((k) => !near(k).some((x) => /door|gate|arch/.test(ground.get(x)?.id ?? ''))).sort((a, b) => Number(free(b)) - Number(free(a)) || near(b).filter((x) => rim.has(x)).length - near(a).filter((x) => rim.has(x)).length)[0] ?? inner[0];
  let x = (seed * 48271 + 7) % 2147483647; const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; }, themes = stone ? ['barracks', 'library', 'bedroom', 'storage'] : ['bedroom', 'dorm', 'living', 'storage'];
  hex = paintHexes(hex, [shaft], 'stairs');
  for (let f = hex.upper && inner.some((k) => floorTile({ hex }, k, 1)) ? floorUnder({ hex }, inner[0], MAX_STOREYS) + 1 : 1; f <= want; f++) {
    const tiles = new Map<HexKey, { id: TileId }>(); for (const k of foot) tiles.set(k, { id: rim.has(k) ? (rnd() < 0.24 && near(k).filter((y) => own.has(y) && !rim.has(y)).length ? 'window' : wall) : stone ? 'stone' : 'wood' });
    const area = inner.filter((k) => k !== shaft && !near(k).includes(shaft)), th = fillTheme(themes[(f + seed) % themes.length]); if (th && area.length > 3) for (const [k, id] of fillArea(tiles, area, th, { seed: seed * 11 + f, density: 0.9 })) tiles.set(k, { id });
    tiles.set(shaft, { id: 'stairs' }); hex = paintFloor(hex, f, new Map([...tiles].map(([k, v]) => [k, v.id])));
  }
  return { hex, floors: want + 1 };
}
/** Puts a building on a map with its middle on `at`; ground under it is levelled, hexes beyond the edge are left out. */
export function placeStructure(data: HexSceneData, s: Structure, at: HexKey, turn = 0, seed = 1): { hex: HexSceneData; keys: HexKey[]; middle: HexKey } {
  const o = parseKey(at), have = decodeTiles(data), by = new Map<TileId, HexKey[]>(), keys: HexKey[] = [];
  for (const [k, id] of planStructure(s, turn, seed)) { const h = parseKey(k), n = hexKey({ q: h.q + o.q, r: h.r + o.r }); if (!have.has(n)) continue; keys.push(n); by.set(id, [...(by.get(id) ?? []), n]); }
  let hex = data; for (const [id, l] of by) hex = paintHexes(hex, l, id);
  // the floors above; what stood higher there before is gone
  for (let f = hex.upper?.length ?? 0; f > 0; f--) hex = paintFloor(hex, f, new Map(keys.map((k) => [k, null])));
  const above = planUpper(s, turn, seed), move = (k: HexKey) => { const h = parseKey(k); return hexKey({ q: h.q + o.q, r: h.r + o.r }); };
  if (above.stairs && have.has(move(above.stairs))) { hex = paintHexes(hex, [move(above.stairs)], 'stairs'); above.floors.forEach((p, i) => { hex = paintFloor(hex, i + 1, new Map([...p].map(([k, t]) => [move(k), t] as const).filter(([k]) => have.has(k)))); }); }
  if (data.heights && keys.length) { const level = Math.round(heightLookup({ hex: data })(at)); hex = setHeights(hex, keys, () => level); }
  return { hex, keys, middle: at };
}
/** Turns the rim of an area into a wall with one door – at a path if there is one, else on the side of the map's middle. */
export function encloseArea(data: HexSceneData, area: HexKey[], wall: TileId, door: TileId = 'door'): HexSceneData {
  const tiles = decodeTiles(data), set = new Set(area.filter((k) => tiles.has(k))), rim = [...set].filter((k) => neighbors(parseKey(k)).some((n) => !set.has(hexKey(n)))); if (rim.length < 6 || rim.length === set.size) return data;
  const wallSet = new Set(rim), out = paintHexes(data, rim, wall);
  const good = rim.filter((k) => { const ns = neighbors(parseKey(k)).map(hexKey); return ns.some((n) => set.has(n) && !wallSet.has(n)) && ns.some((n) => !set.has(n) && tiles.has(n) && tiles.get(n)!.cost !== null) && ns.filter((n) => wallSet.has(n)).length === 2; });
  const way = (k: HexKey) => neighbors(parseKey(k)).filter((n) => /dirt|cobbles|gravel/.test(tiles.get(hexKey(n))?.id ?? '') && !set.has(hexKey(n))).length, mid = (k: HexKey) => { const h = parseKey(k); return Math.abs(h.q) + Math.abs(h.r) + Math.abs(h.q + h.r); };
  const at = [...good].sort((a, b) => way(b) - way(a) || mid(a) - mid(b))[0]; return at ? paintHexes(out, [at], door) : out;
}
/** Radius a building needs. */
export const structureReach = (s: Structure) => Math.max(...[...planShell(s)].map((h) => (Math.abs(h.q) + Math.abs(h.r) + Math.abs(h.q + h.r)) / 2));
function* planShell(s: Structure): Generator<Axial> { for (let q = s.shell.q[0]; q <= s.shell.q[1]; q++) for (let r = s.shell.r[0]; r <= s.shell.r[1]; r++) if (q + r >= s.shell.s[0] && q + r <= s.shell.s[1]) yield { q, r }; }
