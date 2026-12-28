/**
 * APEX 3.3 – the structure library: whole furnished buildings to put on a map. Every building is a shape whose walls run
 * along the hex directions (so they are straight), cut into rooms, with doors and windows; its rooms are furnished by
 * the themes of fill.ts. Turns in steps of 60°.
 */
import { hexKey, neighbors, parseKey, type Axial, type HexKey } from '../game/hex.js';
import { decodeTiles, heightLookup, paintHexes, setHeights, type HexSceneData, type TileId } from './hexScene.js';
import { fillArea, fillTheme } from './fill.js';

type Range = [number, number];
interface Shell { q: Range; r: Range; s: Range }
interface Cut { axis: 'q' | 'r' | 's'; at: number; door?: number; kind?: TileId; opening?: TileId; /** only where the other axis lies in this range */ from?: Range }
export interface Structure { id: string; label: string; icon: string; family: 'Village' | 'Town' | 'Faith & lore' | 'Fortified' | 'Camps & ruins'; note: string; walls: TileId; floor: TileId; shell: Shell; cuts?: Cut[]; /** theme per room, biggest room first */ rooms: string[]; door?: { side: 'q0' | 'q1' | 'r0' | 'r1' | 's0' | 's1'; kind?: TileId }; back?: { side: 'q0' | 'q1' | 'r0' | 'r1' | 's0' | 's1'; kind?: TileId }; windows?: TileId; /** share of the wall places */ light?: number; path?: TileId; ruin?: number; /** no walls: a place, not a building */ open?: boolean; group?: string }
const hexa = (a: number, b = a, c = a): Shell => ({ q: [-a, a], r: [-b, b], s: [-c, c] });
export const STRUCTURES: Structure[] = [
  { id: 'cottage', label: 'Small cottage', icon: '🏠', family: 'Village', note: 'One room with hearth, bed and table.', walls: 'timberwall', floor: 'wood', shell: hexa(3, 2, 3), rooms: ['living'], door: { side: 'r1' }, windows: 'window', light: 0.35 },
  { id: 'farmhouse', label: 'Farmhouse', icon: '🏡', family: 'Village', note: 'Living kitchen and a bedroom.', walls: 'timberwall', floor: 'wood', shell: hexa(5, 3, 5), cuts: [{ axis: 'q', at: 1, door: 0 }], rooms: ['living', 'bedroom'], door: { side: 'r1' }, windows: 'window', light: 0.35 },
  { id: 'cabin', label: 'Hunter’s log cabin', icon: '🪵', family: 'Village', note: 'Logs, hearth, furs.', walls: 'logwall', floor: 'wood', shell: hexa(3, 3, 3), rooms: ['living'], door: { side: 'r1' }, windows: 'window', light: 0.25 },
  { id: 'witchhut', label: 'Witch’s hut', icon: '🧙', family: 'Village', note: 'Cauldron, jars and a crystal ball – with its owner.', walls: 'logwall', floor: 'darkwood', shell: hexa(3, 3, 3), rooms: ['witch'], door: { side: 'r1', kind: 'curtainway' }, windows: 'window', light: 0.2, group: 'g-witch' },
  { id: 'stable', label: 'Stable', icon: '🐴', family: 'Village', note: 'Straw, troughs and hitching posts.', walls: 'logwall', floor: 'strawfloor', shell: hexa(4, 2, 4), rooms: ['stable'], door: { side: 'r1', kind: 'doubledoor' }, back: { side: 'r0', kind: 'doubledoor' } },
  { id: 'tavern', label: 'Tavern', icon: '🍺', family: 'Town', note: 'Taproom, kitchen and two guest rooms.', walls: 'timberwall', floor: 'wood', shell: hexa(8, 5, 8), cuts: [{ axis: 'r', at: -1, door: -2 }, { axis: 'q', at: 0, from: [-4, -2] }, { axis: 'q', at: 4, door: -3, from: [-4, -2] }], rooms: ['tavern', 'kitchen', 'dorm', 'bedroom'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'window', light: 0.4, group: 'g-tavern' },
  { id: 'inn', label: 'Small inn', icon: '🛎', family: 'Town', note: 'Taproom and one sleeping room.', walls: 'timberwall', floor: 'wood', shell: hexa(6, 4, 6), cuts: [{ axis: 'q', at: 2, door: 0 }], rooms: ['tavern', 'dorm'], door: { side: 'r1' }, windows: 'window', light: 0.4 },
  { id: 'smithy', label: 'Smithy', icon: '⚒', family: 'Town', note: 'Forge, anvil and a bedroom behind.', walls: 'wall', floor: 'stone', shell: hexa(5, 3, 5), cuts: [{ axis: 'q', at: 2, door: 0 }], rooms: ['smithy', 'bedroom'], door: { side: 'r1', kind: 'archway' }, windows: 'window', light: 0.25, group: 'g-smith' },
  { id: 'store', label: 'General store', icon: '💰', family: 'Town', note: 'Sales room and storeroom.', walls: 'timberwall', floor: 'wood', shell: hexa(5, 3, 5), cuts: [{ axis: 'q', at: 1, door: 0 }], rooms: ['shop', 'storage'], door: { side: 'r1' }, windows: 'window', light: 0.45, group: 'g-merchant' },
  { id: 'bakery', label: 'Bakery', icon: '🥖', family: 'Town', note: 'Oven, flour and fresh bread.', walls: 'timberwall', floor: 'terracotta', shell: hexa(4, 3, 4), rooms: ['bakery'], door: { side: 'r1' }, windows: 'window', light: 0.4 },
  { id: 'warehouse', label: 'Warehouse', icon: '📦', family: 'Town', note: 'Crates to the ceiling.', walls: 'logwall', floor: 'stone', shell: hexa(6, 4, 6), rooms: ['storage'], door: { side: 'r1', kind: 'doubledoor' }, back: { side: 'q1' }, light: 0.1, windows: 'window' },
  { id: 'manor', label: 'Manor house', icon: '🏛', family: 'Town', note: 'Hall, study, kitchen and a noble bedchamber.', walls: 'wall', floor: 'parquet', shell: hexa(9, 6, 9), cuts: [{ axis: 'r', at: -1, door: 0 }, { axis: 'q', at: 1, door: -3, from: [-5, -2] }, { axis: 'q', at: -4, door: 2, from: [0, 5] }], rooms: ['hall', 'noble', 'library', 'kitchen'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'window', light: 0.45 },
  { id: 'chapel', label: 'Chapel', icon: '⛪', family: 'Faith & lore', note: 'Altar, pews and coloured windows.', walls: 'wall', floor: 'marble', shell: { q: [-4, 4], r: [-6, 6], s: [-6, 6] }, rooms: ['chapel'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'stainedglass', light: 0.35, group: 'g-temple' },
  { id: 'church', label: 'Church', icon: '✝', family: 'Faith & lore', note: 'Nave with organ and pulpit, sacristy beside it.', walls: 'wall', floor: 'checkered', shell: { q: [-6, 6], r: [-8, 8], s: [-8, 8] }, rooms: ['cathedral'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'stainedglass', light: 0.4, group: 'g-temple' },
  { id: 'wizardtower', label: 'Wizard’s tower', icon: '🔮', family: 'Faith & lore', note: 'Round tower room full of books and instruments.', walls: 'wall', floor: 'parquet', shell: hexa(4), rooms: ['wizard'], door: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.3, group: 'g-mage' },
  { id: 'library', label: 'Library', icon: '📚', family: 'Faith & lore', note: 'Shelf after shelf and quiet corners.', walls: 'wall', floor: 'parquet', shell: hexa(6, 4, 6), rooms: ['library'], door: { side: 'r1', kind: 'doubledoor' }, windows: 'window', light: 0.35 },
  { id: 'mausoleum', label: 'Mausoleum', icon: '⚰', family: 'Faith & lore', note: 'Tombs behind an iron door.', walls: 'wall', floor: 'stone', shell: hexa(3), rooms: ['crypt'], door: { side: 'r1', kind: 'irondoor' }, group: 'g-restless-dead' },
  { id: 'barracks', label: 'Barracks', icon: '⚔', family: 'Fortified', note: 'Bunks and an armoury.', walls: 'wall', floor: 'stone', shell: hexa(6, 4, 6), cuts: [{ axis: 'q', at: 2, door: 0, opening: 'irondoor' }], rooms: ['barracks', 'armory'], door: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.2, group: 'g-guards' },
  { id: 'jail', label: 'Jail', icon: '⛓', family: 'Fortified', note: 'Guardroom and barred cells.', walls: 'wall', floor: 'stone', shell: hexa(6, 4, 6), cuts: [{ axis: 'r', at: -1, kind: 'bars', door: -1, opening: 'celldoor' }, { axis: 'q', at: 2, kind: 'bars', from: [-3, -2] }], rooms: ['barracks', 'prison', 'prison'], door: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.12, group: 'g-guards' },
  { id: 'keep', label: 'Small keep', icon: '🏰', family: 'Fortified', note: 'Throne room, armoury and treasury.', walls: 'wall', floor: 'marble', shell: hexa(8, 6, 8), cuts: [{ axis: 'q', at: 4, door: -2, opening: 'irondoor' }, { axis: 'q', at: -4, door: 2, opening: 'irondoor' }], rooms: ['throne', 'treasury', 'armory'], door: { side: 'r1', kind: 'portcullis' }, back: { side: 'r1', kind: 'irondoor' }, windows: 'window', light: 0.15, group: 'g-guards' },
  { id: 'banditcamp', label: 'Bandit camp', icon: '🏕', family: 'Camps & ruins', note: 'Tents round a fire, loot in the middle.', walls: 'palisade', floor: 'dirt', shell: hexa(4), rooms: ['bandits'], open: true, group: 'g-bandit-gang' },
  { id: 'warcamp', label: 'Palisade camp', icon: '⛺', family: 'Camps & ruins', note: 'A stockade with tents and a war table.', walls: 'palisade', floor: 'dirt', shell: hexa(6), rooms: ['warcamp'], door: { side: 'r1', kind: 'archway' }, group: 'g-orc-warband' },
  { id: 'ruin', label: 'Ruined house', icon: '🏚', family: 'Camps & ruins', note: 'Broken walls, spiders have moved in.', walls: 'wall', floor: 'stone', shell: hexa(5, 3, 5), cuts: [{ axis: 'q', at: 1, door: 0 }], rooms: ['spiders', 'storage'], door: { side: 'r1' }, ruin: 0.4, group: 'g-spider-nest' },
  { id: 'marketplace', label: 'Market place', icon: '🧺', family: 'Town', note: 'Stalls round a fountain.', walls: 'fence', floor: 'cobbles', shell: hexa(5), rooms: ['market'], open: true, group: 'g-villagers' },
  { id: 'cemetery', label: 'Graveyard', icon: '🪦', family: 'Faith & lore', note: 'Rows of graves behind a low wall.', walls: 'stonewall', floor: 'grass', shell: hexa(5, 4, 5), rooms: ['graveyard'], door: { side: 'r1', kind: 'fencegate' }, group: 'g-restless-dead' },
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
/** Puts a building on a map with its middle on `at`; ground under it is levelled, hexes beyond the edge are left out. */
export function placeStructure(data: HexSceneData, s: Structure, at: HexKey, turn = 0, seed = 1): { hex: HexSceneData; keys: HexKey[]; middle: HexKey } {
  const o = parseKey(at), have = decodeTiles(data), by = new Map<TileId, HexKey[]>(), keys: HexKey[] = [];
  for (const [k, id] of planStructure(s, turn, seed)) { const h = parseKey(k), n = hexKey({ q: h.q + o.q, r: h.r + o.r }); if (!have.has(n)) continue; keys.push(n); by.set(id, [...(by.get(id) ?? []), n]); }
  let hex = data; for (const [id, l] of by) hex = paintHexes(hex, l, id);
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
