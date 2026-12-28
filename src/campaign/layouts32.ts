/**
 * APEX 3.2 – 18 more battle maps. Each is a few words of description turned into rules: roads bend, houses stand along
 * them, water cuts through and gets its bridge, and what lies around fits the place. Same seed → same map.
 */
import { sized } from './climbing.js';
import { ORIGIN, distance, hexKey, hexesInRange, neighbors, type Axial, type HexKey } from '../game/hex.js';
import type { HexSceneData, TileId } from './hexScene.js';

export const LAYOUTS32 = [
  { id: 'brookcottage', label: 'Rural · Cottage by the brook (idyll)' }, { id: 'windmillhill', label: 'Rural · Windmill hill' }, { id: 'vineyard', label: 'Rural · Vineyard on terraces' }, { id: 'fishingvillage', label: 'Rural · Fishing village on stilts' },
  { id: 'armycamp', label: 'Site · Army camp with palisade' }, { id: 'siege', label: 'Site · Siege before the city wall' }, { id: 'fairyglade', label: 'Site · Fairy glade with an ancient tree' }, { id: 'ruinedabbey', label: 'Site · Overgrown abbey' }, { id: 'oasismarket', label: 'Site · Oasis with a caravan market' }, { id: 'dragonhoard', label: 'Site · Dragon’s hoard' }, { id: 'swampwitch', label: 'Site · Witch’s hut in the bog' }, { id: 'execution', label: 'City · Square with gallows and pillory' },
  { id: 'throneroom', label: 'Interior · Throne room' }, { id: 'library', label: 'Interior · Library and study' }, { id: 'wizardtower', label: 'Interior · Wizard’s laboratory' }, { id: 'sewers', label: 'Interior · Sewers with a cult' }, { id: 'prison', label: 'Interior · Dungeon prison' }, { id: 'minetunnels', label: 'Interior · Mine with rails' },
] as const;
export type Layout32 = (typeof LAYOUTS32)[number]['id'];

export interface LayoutTools {
  encode: (fn: (h: Axial) => TileId) => HexSceneData; levels: (d: HexSceneData, f: (h: Axial) => number) => HexSceneData;
  noise: (x: number, y: number, seed: number) => number; hash: (a: number, b: number, seed: number) => number; line: (a: Axial, b: Axial) => Axial[];
}
export function layout32(preset: string, r: number, seed: number, T: LayoutTools): HexSceneData | null {
  const tiles = new Map<HexKey, TileId>(), lv = new Map<HexKey, number>();
  const at = (i: number, salt = 0) => T.hash(i, salt + 500, seed), rnd = (h: Axial, salt: number) => T.hash(h.q * 131 + salt, h.r * 57 - salt * 3, seed), n = (h: Axial, s: number, o = 0) => T.noise(h.q / s + o, h.r / s - o, seed);
  const inside = (h: Axial) => distance(h, ORIGIN) <= r, get = (h: Axial) => tiles.get(hexKey(h)), free = (h: Axial) => inside(h) && !get(h);
  const set = (h: Axial, t: TileId, force = true) => { if (inside(h) && (force || !get(h))) tiles.set(hexKey(h), t); };
  const row = (h: Axial) => h.r + Math.round(h.q / 2), polar = (a: number, d: number): Axial => { const y = (Math.sin(a) * d) / 0.866, x = Math.cos(a) * d; return { q: Math.round(x - y / 2), r: Math.round(y) }; };
  const ring = (c: Axial, d: number) => hexesInRange(c, d).filter((h) => distance(h, c) === d), disc = (c: Axial, d: number, t: TileId, force = true) => { for (const h of hexesInRange(c, d)) set(h, t, force); };
  /** A way that bends a little between two points. */
  const way = (a: Axial, b: Axial, t: TileId, salt: number, bend = 2) => { const m = { q: Math.round((a.q + b.q) / 2 + (at(salt, 1) - 0.5) * 2 * bend), r: Math.round((a.r + b.r) / 2 + (at(salt, 2) - 0.5) * 2 * bend) }; const out = [...T.line(a, m), ...T.line(m, b)]; for (const h of out) { const now = get(h); set(h, now === 'deep' || now === 'shallow' ? 'bridge' : now === 'swampwater' ? 'boardwalk' : now === 'wall' || now === 'palisade' ? 'door' : now === 'citywall' ? 'gate' : now === 'fence' || now === 'stonewall' || now === 'vines' ? 'fencegate' : now === 'hedge' ? 'hedgearch' : now === 'bridge' || now === 'boardwalk' || now === 'door' || now === 'gate' ? now : t); } return out; };
  const house = (c: Axial, size: number, t: TileId, salt: number) => { const cells = [c]; for (let i = 0; cells.length < size && i < 60; i++) { const from = cells[Math.floor(at(i, salt) * cells.length)], x = neighbors(from)[Math.floor(at(i, salt + 40) * 6)]; if (inside(x) && !cells.some((y) => y.q === x.q && y.r === x.r) && !/bridge|deep|dirt|cobbles/.test(get(x) ?? '')) cells.push(x); } for (const h of cells) set(h, t); return cells; };
  const strew = (count: number, t: TileId, salt: number, ok: (h: Axial) => boolean = () => true) => { const all = hexesInRange(ORIGIN, r).filter((h) => free(h) && ok(h)); for (let i = 0; i < count && all.length; i++) { const j = Math.floor(at(i, salt) * all.length); set(all[j], t); all.splice(j, 1); } };
  /** Beside: the free neighbours of a set of hexes, in an order that depends on the seed. */
  const around = (cells: Axial[], salt: number) => { const seen = new Set<HexKey>(), out: Axial[] = []; for (const c of cells) for (const x of neighbors(c)) if (free(x) && !seen.has(hexKey(x))) { seen.add(hexKey(x)); out.push(x); } return out.sort((a, b) => rnd(a, salt) - rnd(b, salt)); };
  const put = (list: Axial[], things: TileId[]) => things.forEach((t, i) => { if (list[i]) set(list[i], t); });
  const done = (fn: (h: Axial) => TileId) => { const d = T.encode((h) => tiles.get(hexKey(h)) ?? fn(h)); return lv.size ? T.levels(d, (h) => lv.get(hexKey(h)) ?? 0) : d; };
  const lawn = (h: Axial): TileId => { const x = rnd(h, 41); return x > 0.95 ? 'flowers' : x > 0.89 ? 'tallgrass' : x > 0.87 ? 'berrybush' : 'grass'; };
  const wood = (h: Axial, dense: number, a: TileId = 'tree', b: TileId = 'pine'): TileId => { const x = rnd(h, 43); return x > 1 - dense ? sized(n(h, 4, 3) > 0.55 ? b : a, rnd(h, 114)) : x > 1 - dense * 1.35 ? 'bush' : x > 1 - dense * 1.8 ? 'fernery' : lawn(h); };
  const edge = (h: Axial) => distance(h, ORIGIN) >= r - 1;
  /** A room of a building: floor, walls round it, doors where `doors` says. */
  const hall = (ok: (h: Axial) => boolean, floor: (h: Axial) => TileId, wall: TileId, doors: Axial[]) => { for (const h of hexesInRange(ORIGIN, r)) { if (ok(h)) set(h, floor(h), false); else if (neighbors(h).some(ok)) set(h, wall, false); } for (const d of doors) set(d, 'door'); };
  const start = at(1, 1) * 6.28;
  switch (preset as Layout32) {
    case 'brookcottage': {
      const bend = 2 + at(2) * 2, brook = (h: Axial) => row(h) - Math.round(Math.sin(h.q / bend + start) * 1.7) - Math.round(r * 0.25);
      for (const h of hexesInRange(ORIGIN, r)) { const y = brook(h); if (y === 0 || y === 1) set(h, rnd(h, 2) > 0.84 ? 'lilies' : 'shallow'); }
      const home = { q: -Math.round(r * 0.25), r: -Math.round(r * 0.18) }, cells = house(home, 5, 'cottage', 10);
      const garden = ring(home, 3); for (const h of garden) if (free(h) && rnd(h, 5) > 0.15) set(h, 'fence');
      way({ q: home.q + 1, r: home.r + 1 }, { q: 1, r: r }, 'dirt', 3); way({ q: home.q + 2, r: home.r }, { q: r, r: -Math.round(r * 0.6) }, 'dirt', 4);
      put(around(cells, 6), ['well', 'flowers', 'woodpile', 'laundry', 'planter', 'coop', 'flowers']);
      for (const h of hexesInRange(home, 2)) if (free(h) && rnd(h, 7) > 0.55) set(h, rnd(h, 8) > 0.5 ? 'veggies' : 'flowers');
      strew(3, 'beehives', 9, (h) => distance(h, home) > 3 && brook(h) < 0); strew(4, 'orchard', 11, (h) => distance(h, home) > 3 && brook(h) < 0); strew(1, 'bench', 12, (h) => brook(h) === -1); strew(2, 'reeds', 13, (h) => Math.abs(brook(h)) <= 2);
      return done((h) => (edge(h) ? wood(h, 0.4, 'tree', 'birch') : lawn(h)));
    }
    case 'windmillhill': {
      for (const h of hexesInRange(ORIGIN, r)) lv.set(hexKey(h), Math.max(0, Math.round((r * 0.62 - distance(h, ORIGIN)) * 0.75)));
      set(ORIGIN, 'windmill'); way({ q: 0, r: 1 }, polar(start, r), 'dirt', 2, 3);
      put(around([ORIGIN], 3), ['supplies', 'cart', 'signpost']);
      for (let i = 0; i < 3; i++) { const c = polar(start + 1.7 + i * 1.5, r * 0.68); for (const h of hexesInRange(c, 2)) if (free(h)) set(h, distance(h, c) === 2 ? (rnd(h, 4) > 0.3 ? 'fence' : 'grass') : i === 1 ? 'pumpkins' : 'wheat'); set(c, i === 1 ? 'scarecrow' : 'wheat'); }
      house(polar(start + 0.5, r * 0.7), 3, 'cottage', 20); strew(4, 'haystack', 5, (h) => distance(h, ORIGIN) > r * 0.4); strew(Math.round(r * 0.7), 'tree', 6, edge);
      return done(lawn);
    }
    case 'vineyard': {
      for (const h of hexesInRange(ORIGIN, r)) lv.set(hexKey(h), Math.max(0, Math.floor((r - row(h)) / 4)));
      const villa = { q: Math.round(r * 0.2), r: -Math.round(r * 0.62) }, cells = house(villa, 6, 'townhouse', 10);
      way({ q: villa.q - 1, r: villa.r + 2 }, { q: -Math.round(r / 2), r: r }, 'gravelpath', 2, 2);
      for (const h of hexesInRange(ORIGIN, r - 1)) if (free(h) && row(h) > villa.r + 3 && ((row(h) % 4) + 4) % 4 < 2 && rnd(h, 3) > 0.08) set(h, 'vines');
      put(around(cells, 4), ['fountain', 'planter', 'bench', 'winerack', 'planter', 'sundial']); strew(3, 'handcart', 5); strew(3, 'barrels', 6); strew(5, 'orchard', 7, edge);
      return done((h) => (edge(h) && rnd(h, 8) > 0.6 ? 'stonewall' : lawn(h)));
    }
    case 'fishingvillage': {
      const shore = (h: Axial) => row(h) + Math.round(Math.sin(h.q / 3 + start) * 1.4);
      for (const h of hexesInRange(ORIGIN, r)) { const y = shore(h); if (y > 1) set(h, y > 4 ? 'deep' : 'shallow'); else if (y > -1) set(h, 'sand'); }
      for (let i = -1; i <= 1; i++) { const x = i * Math.round(r * 0.55); for (let k = 0; k < Math.round(r * 0.75); k++) set({ q: x, r: Math.round(-x / 2) + 1 + k }, 'pier'); const c = { q: x - 1, r: Math.round(-x / 2) - Math.round(r * 0.32) }; house(c, 3 + Math.floor(at(i + 5, 3) * 2), 'cottage', 12 + i); }
      way({ q: -r, r: Math.round(r * 0.35) }, { q: r, r: -Math.round(r * 0.65) }, 'dirt', 4, 1);
      strew(4, 'boat', 5, (h) => shore(h) > 1); strew(3, 'driftwood', 6, (h) => shore(h) === 0); strew(4, 'barrels', 7, (h) => shore(h) < 1); strew(2, 'laundry', 8, (h) => shore(h) < -1); strew(3, 'reeds', 9, (h) => shore(h) === 1); strew(2, 'supplies', 10, (h) => shore(h) < 0);
      for (const h of hexesInRange(ORIGIN, r)) if (shore(h) < 0) lv.set(hexKey(h), 1);
      return done((h) => (edge(h) ? wood(h, 0.35, 'tree', 'birch') : lawn(h)));
    }
    case 'armycamp': {
      const R = Math.max(4, r - 2), gate = polar(start, R); for (const h of ring(ORIGIN, R)) set(h, 'palisade'); way(ORIGIN, polar(start, r), 'dirt', 2, 1); set(gate, 'gate', false);
      set(ORIGIN, 'cookpot'); set(polar(start + 3.14, R * 0.55), 'pavilion'); put(around([polar(start + 3.14, R * 0.55)], 3), ['banner', 'wartable', 'banner']);
      for (let i = 0; i < 7; i++) { const c = polar(start + 0.55 + i * 0.83, R * 0.72); if (free(c)) set(c, i % 3 ? 'yurt' : 'tent'); }
      put(ring(ORIGIN, 2).filter(free).sort((a, b) => rnd(a, 4) - rnd(b, 4)), ['bench', 'log', 'supplies', 'weaponpile', 'log']);
      strew(2, 'archerytarget', 5, (h) => distance(h, ORIGIN) < R); strew(2, 'dummy', 6, (h) => distance(h, ORIGIN) < R); strew(2, 'weaponrack', 7, (h) => distance(h, ORIGIN) < R); strew(1, 'ballista', 8, (h) => distance(h, ORIGIN) < R); strew(2, 'watchpost', 9, (h) => distance(h, ORIGIN) === R - 1); strew(3, 'supplies', 11, (h) => distance(h, ORIGIN) < R);
      return done((h) => (distance(h, ORIGIN) > R ? (rnd(h, 12) > 0.62 ? 'stakes' : rnd(h, 13) > 0.7 ? 'stump' : 'grass') : rnd(h, 14) > 0.6 ? 'dirt' : 'grass'));
    }
    case 'siege': {
      const wall = -Math.round(r * 0.55);
      for (const h of hexesInRange(ORIGIN, r)) { const y = row(h); if (y === wall) set(h, h.q % 5 === 0 ? 'tower' : 'citywall'); else if (y < wall) { set(h, rnd(h, 2) > 0.5 ? 'cobbles' : (['timberhouse', 'cobbles', 'townhouse'] as const)[Math.floor(n(h, 2, 5) * 3)]); lv.set(hexKey(h), 0); } }
      const g = { q: 0, r: wall }; way({ q: 0, r: wall - 1 }, { q: -Math.round(r / 2), r: r }, 'dirt', 3, 2); set(g, 'gate');
      const field = (h: Axial) => row(h) > wall + 2;
      strew(2, 'catapult', 4, (h) => row(h) > r * 0.3); strew(2, 'ballista', 5, (h) => field(h)); strew(1, 'ram', 6, (h) => row(h) > wall + 1 && row(h) < wall + 5); strew(Math.round(r * 0.9), 'stakes', 7, field); strew(4, 'tent', 8, (h) => row(h) > r * 0.45); strew(5, 'rubble', 9, (h) => row(h) > wall && row(h) < wall + 4); strew(3, 'weaponpile', 10, field); strew(3, 'supplies', 11, (h) => row(h) > r * 0.4); strew(1, 'pavilion', 12, (h) => row(h) > r * 0.5);
      return done((h) => (rnd(h, 13) > 0.72 ? 'mud' : rnd(h, 14) > 0.93 ? 'stump' : rnd(h, 15) > 0.55 ? 'dirt' : 'grass'));
    }
    case 'fairyglade': {
      set(ORIGIN, 'oldtree'); const pond = polar(start, r * 0.45); disc(pond, 1, 'lilies'); for (const h of ring(pond, 2)) if (rnd(h, 2) > 0.5) set(h, 'reeds');
      set(polar(start + 2.2, r * 0.42), 'fairyring'); set(polar(start + 4.0, r * 0.5), 'fairyring'); set(polar(start + 3.1, r * 0.55), 'runestone'); set(polar(start + 1.3, r * 0.6), 'runestone');
      way(polar(start + 5.2, r), { q: 1, r: 0 }, 'gravelpath', 3, 3); strew(6, 'mushrooms', 4, (h) => distance(h, ORIGIN) < r - 2); strew(3, 'mossrock', 5, (h) => distance(h, ORIGIN) > r * 0.5); strew(Math.round(r * 1.2), 'flowers', 6, (h) => distance(h, ORIGIN) < r - 2); strew(3, 'crystals', 7, (h) => distance(h, ORIGIN) > r * 0.4); strew(2, 'log', 8);
      for (const h of hexesInRange(ORIGIN, r)) lv.set(hexKey(h), distance(h, ORIGIN) <= 1 ? 1 : distance(h, ORIGIN) > r - 3 ? Math.round(n(h, 3) * 2) : 0);
      return done((h) => (distance(h, ORIGIN) > r - 3 ? wood(h, 0.6, 'tree', 'orchard') : lawn(h)));
    }
    case 'ruinedabbey': {
      const L = Math.round(r * 0.75), W = Math.max(2, Math.round(r * 0.28)), nave = (h: Axial) => Math.abs(h.q) <= W && Math.abs(row(h)) <= L, rim = (h: Axial) => nave(h) && (Math.abs(h.q) === W || Math.abs(row(h)) === L);
      for (const h of hexesInRange(ORIGIN, r)) { if (rim(h)) set(h, rnd(h, 2) > 0.62 ? 'ruinwall' : rnd(h, 3) > 0.3 ? 'wall' : 'rubble'); else if (nave(h)) { const y = row(h); if (Math.abs(h.q) === W - 1 && y % 3 === 0) set(h, rnd(h, 4) > 0.5 ? 'pillar' : 'brokenpillar'); else set(h, rnd(h, 5) > 0.75 ? 'grass' : rnd(h, 6) > 0.92 ? 'fernery' : 'stone'); } }
      set({ q: 0, r: -L + 1 }, 'altar'); put(neighbors({ q: 0, r: -L + 1 }).filter((h) => nave(h) && !rim(h)), ['candelabra', 'candelabra']); way({ q: 0, r: L - 1 }, { q: -Math.round(r / 3), r: r }, 'gravelpath', 7, 1);
      strew(Math.round(r * 0.9), 'gravestone', 8, (h) => h.q > W + 1); strew(3, 'statue', 9, (h) => !nave(h)); strew(2, 'oldtree', 10, (h) => !nave(h) && distance(h, ORIGIN) < r - 1); strew(1, 'coffin', 11, (h) => h.q > W); strew(1, 'well', 12, (h) => h.q < -W - 1);
      return done((h) => wood(h, edge(h) ? 0.4 : 0.12, 'tree', 'deadtree'));
    }
    case 'oasismarket': {
      const pond = Math.max(1, Math.round(r * 0.22)); disc(ORIGIN, pond, 'shallow'); set(ORIGIN, 'deep');
      for (const h of ring(ORIGIN, pond + 1)) set(h, rnd(h, 2) > 0.62 ? 'palm' : rnd(h, 3) > 0.5 ? 'reeds' : 'grass'); for (const h of ring(ORIGIN, pond + 2)) if (rnd(h, 4) > 0.75) set(h, 'palm');
      for (let i = 0; i < 9; i++) { const h = polar(start + i * 0.7, pond + 3.4); if (free(h)) set(h, (['stall', 'yurt', 'coveredwagon', 'stall', 'pavilion', 'handcart', 'stall', 'rug', 'supplies'] as const)[i]); }
      strew(5, 'cactus', 5, (h) => distance(h, ORIGIN) > pond + 4); strew(4, 'boulder', 6, (h) => distance(h, ORIGIN) > r * 0.6); strew(2, 'bones', 7, edge); strew(3, 'urns', 8, (h) => distance(h, ORIGIN) < pond + 5); strew(1, 'cookpot', 9, (h) => distance(h, ORIGIN) < pond + 5);
      for (const h of hexesInRange(ORIGIN, r)) lv.set(hexKey(h), distance(h, ORIGIN) < pond + 5 ? (distance(h, ORIGIN) <= pond + 1 ? 0 : 1) : 1 + Math.round(n(h, 3, 4) * 2));
      return done((h) => (rnd(h, 10) > 0.96 ? 'rocks' : 'sand'));
    }
    case 'dragonhoard': {
      const cave = (h: Axial) => distance(h, ORIGIN) + (n(h, 2.2, 7) - 0.5) * 3.2 < r * 0.78; const c = polar(start, r * 0.25);
      for (const h of hexesInRange(ORIGIN, r)) if (!cave(h)) set(h, 'cavewall');
      way(ORIGIN, polar(start + 3.14, r), 'cavefloor', 2, 1); for (const h of T.line(ORIGIN, polar(start + 3.14, r))) { set(h, 'cavefloor'); for (const x of neighbors(h)) if (rnd(x, 3) > 0.5) set(x, 'cavefloor'); }
      disc(c, 1, 'treasure'); for (const h of ring(c, 2)) if (rnd(h, 4) > 0.45) set(h, 'treasure'); set(c, 'treasure');
      const inC = (h: Axial) => cave(h); strew(3, 'skullpile', 5, inC); strew(5, 'bones', 6, inC); strew(2, 'eggs', 7, (h) => distance(h, c) < 5 && inC(h)); strew(6, 'stalagmite', 8, inC); strew(3, 'lava', 9, (h) => inC(h) && distance(h, c) > 3); strew(3, 'crystals', 10, inC); strew(2, 'weaponpile', 11, inC); strew(3, 'chest', 12, (h) => distance(h, c) < 4 && inC(h)); strew(4, 'mossrock', 13, (h) => inC(h) && distance(h, ORIGIN) > r * 0.5);
      for (const h of hexesInRange(ORIGIN, r)) lv.set(hexKey(h), distance(h, c) <= 1 ? 2 : distance(h, c) === 2 ? 1 : 0);
      return done(() => 'cavefloor');
    }
    case 'swampwitch': {
      const hut = polar(start, r * 0.2), cells = house(hut, 3, 'cottage', 10); for (const h of hexesInRange(hut, 2)) if (free(h)) set(h, rnd(h, 2) > 0.4 ? 'mud' : 'grass');
      for (const h of hexesInRange(ORIGIN, r)) if (free(h) && n(h, 3, 9) > 0.45) set(h, 'swampwater'); way({ q: hut.q + 1, r: hut.r + 1 }, polar(start + 2.6, r), 'dirt', 3, 3); way({ q: hut.q - 1, r: hut.r }, polar(start + 5, r), 'dirt', 4, 2);
      put(hexesInRange(hut, 2).filter((h) => !/cottage|dirt/.test(get(h) ?? '')).sort((a, b) => rnd(a, 5) - rnd(b, 5)), ['cauldron', 'mushrooms', 'skullpile', 'pumpkins', 'totem', 'fairyring']); void cells;
      strew(Math.round(r * 1.1), 'deadtree', 6); strew(6, 'reeds', 7); strew(4, 'mushrooms', 8); strew(3, 'log', 9); strew(2, 'runestone', 11); strew(1, 'boat', 12);
      return done((h) => (rnd(h, 13) > 0.7 ? 'mud' : rnd(h, 14) > 0.8 ? 'fernery' : rnd(h, 15) > 0.85 ? 'tallgrass' : 'grass'));
    }
    case 'execution': {
      const sq = Math.max(3, Math.round(r * 0.5)); set(ORIGIN, 'gallows'); put(ring(ORIGIN, 1), ['cobbles', 'cobbles', 'stocks', 'cobbles', 'cobbles', 'cobbles']); for (let i = 0; i < 3; i++) way(polar(start + i * 2.09, 2), polar(start + i * 2.09, r), 'cobbles', 3 + i, 1);
      for (const h of hexesInRange(ORIGIN, r)) if (free(h) && distance(h, ORIGIN) > sq) { const x = n(h, 2.4, 6); set(h, x > 0.68 ? 'townhouse' : x > 0.42 ? 'timberhouse' : x > 0.32 ? 'shop' : 'cobbles'); }
      put(ring(ORIGIN, sq).filter((h) => get(h) !== 'cobbles').sort((a, b) => rnd(a, 6) - rnd(b, 6)), ['belltower', 'equestrian', 'noticeboard', 'stall', 'stall', 'lamppost', 'lamppost', 'lamppost', 'fountain']); strew(2, 'handcart', 7, (h) => distance(h, ORIGIN) < sq); strew(2, 'barrels', 8, (h) => distance(h, ORIGIN) < sq); strew(1, 'coveredwagon', 9, (h) => distance(h, ORIGIN) === sq - 1);
      return done(() => 'cobbles');
    }
    case 'throneroom': {
      const W = Math.max(3, Math.round(r * 0.45)), L = r - 2, ok = (h: Axial) => Math.abs(h.q) <= W && Math.abs(row(h)) <= L; hall(ok, (h) => (h.q === 0 ? 'carpet' : 'marble'), 'wall', [{ q: 0, r: L + 1 }, { q: W + 1, r: 3 - Math.round((W + 1) / 2) }, { q: -W - 1, r: 3 - Math.round((-W - 1) / 2) }]);
      const y = (q: number, k: number) => ({ q, r: k - Math.round(q / 2) }); set(y(0, -L + 1), 'throne'); set(y(-1, -L + 1), 'lionstatue'); set(y(1, -L + 1), 'lionstatue'); for (let k = -L + 4; k < L - 1; k += 3) for (const s of [-1, 1]) { set(y(s * (W - 1), k), 'pillar'); if (rnd(y(s, k), 2) > 0.5) set(y(s * (W - 2), k), 'candelabra'); }
      for (const s of [-1, 1]) { set(y(s * W, -L + 2), 'banner'); set(y(s * W, L - 1), 'statue'); set(y(s * W, 0), 'feasttable'); set(y(s * W, 1), 'feasttable'); } set(y(W, -L + 4), 'harp');
      for (const h of hexesInRange(ORIGIN, r)) lv.set(hexKey(h), ok(h) && row(h) <= -L + 2 ? 1 : 0);
      return done((h) => (rnd(h, 5) > 0.6 ? 'flowers' : 'grass'));
    }
    case 'library': {
      const R = r - 1, ok = (h: Axial) => distance(h, ORIGIN) < R; hall(ok, (h) => (distance(h, ORIGIN) <= 1 ? 'rug' : 'wood'), 'wall', [{ q: 0, r: R }, { q: -R, r: 0 }]);
      for (const h of hexesInRange(ORIGIN, R - 1)) { const d = distance(h, ORIGIN); if (d === R - 1 && h.q !== 0 && h.r !== 0 && rnd(h, 2) > 0.15) set(h, 'bookshelf'); else if (d > 2 && d < R - 1 && ((h.q % 3) + 3) % 3 === 0 && Math.abs(row(h)) > 1 && rnd(h, 3) > 0.3) set(h, 'bookshelf'); }
      set(ORIGIN, 'globe'); put(ring(ORIGIN, 2).filter((h) => get(h) === 'wood'), ['desk', 'candelabra', 'stools', 'wood', 'desk', 'candelabra', 'wood', 'desk', 'wood', 'candelabra']); const inR = hexesInRange(ORIGIN, R - 2).filter((h) => get(h) === 'wood').sort((a, b) => rnd(a, 5) - rnd(b, 5)); put(inR, ['pedestal', 'ladder', 'chest', 'statue', 'candelabra', 'stools']);
      return done((h) => (rnd(h, 6) > 0.6 ? 'hedge' : 'grass'));
    }
    case 'wizardtower': {
      const R = r - 1, ok = (h: Axial) => distance(h, ORIGIN) < R; hall(ok, (h) => (distance(h, ORIGIN) <= 2 ? 'stone' : 'wood'), 'wall', [{ q: 0, r: R }]); set(ORIGIN, 'circle'); const free2 = (d: number) => ring(ORIGIN, d).filter((h) => /stone|wood/.test(get(h) ?? '')).sort((a, b) => rnd(a, d + 2) - rnd(b, d + 2));
      set(polar(-1.57, R - 1), 'portal'); put(free2(2), ['pedestal', 'candelabra', 'stone', 'candelabra', 'stone', 'crystals']); put(free2(R - 1), ['alchemy', 'bookshelf', 'bookshelf', 'cauldron', 'wood', 'alchemy', 'bookshelf', 'desk', 'wardrobe', 'wood', 'bookshelf', 'globe', 'bed', 'wood', 'chest', 'cage']); put(free2(Math.max(3, R - 3)), ['wood', 'rug', 'wood', 'wood', 'urns']);
      return done((h) => (rnd(h, 6) > 0.7 ? 'crystals' : 'rocks'));
    }
    case 'sewers': {
      const canal = (h: Axial) => h.q === Math.round(Math.sin(h.r / 3 + start) * 0.6) || row(h) === Math.round(r * 0.3), walk = (h: Axial) => canal(h) || neighbors(h).some((x) => canal(x) || neighbors(x).some(canal)), room = polar(start, r * 0.55), ok = (h: Axial) => (walk(h) || distance(h, room) <= 2) && distance(h, ORIGIN) < r;
      for (const h of hexesInRange(ORIGIN, r)) if (canal(h) && distance(h, ORIGIN) < r) set(h, 'canalwater'); hall(ok, () => 'stone', 'wall', []);
      disc(room, 1, 'stone'); set(room, 'ritual'); put(ring(room, 1), ['stone', 'brazier', 'stone', 'altar', 'stone', 'cage']); for (const h of hexesInRange(ORIGIN, r - 1)) if (get(h) === 'canalwater' && ((h.r * 3 + h.q) % 5 + 5) % 5 === 0) set(h, 'bridge'); for (const h of hexesInRange(ORIGIN, r)) if (get(h) === 'stone' && distance(h, room) > 2) { const x = rnd(h, 4); if (x > 0.95) set(h, 'rubble'); else if (x > 0.92) set(h, 'bones'); else if (x > 0.9) set(h, 'grate'); else if (x > 0.88) set(h, 'web'); else if (x > 0.86) set(h, 'barrels'); }
      return done(() => 'wall');
    }
    case 'prison': {
      const L = r - 2, ok = (h: Axial) => Math.abs(row(h)) <= Math.max(3, Math.round(r * 0.45)) && Math.abs(h.q) <= L, W = Math.max(3, Math.round(r * 0.45)); hall(ok, () => 'stone', 'wall', [{ q: L + 1, r: -Math.round((L + 1) / 2) }]);
      for (const h of hexesInRange(ORIGIN, r)) { if (!ok(h)) continue; const y = row(h), cell = ((h.q % 3) + 3) % 3; if (Math.abs(y) === 2) set(h, cell === 1 ? 'door' : 'wall'); else if (Math.abs(y) > 2 && cell === 0) set(h, 'wall'); else if (Math.abs(y) === W && cell === 1) set(h, rnd(h, 2) > 0.6 ? 'bedroll' : rnd(h, 3) > 0.5 ? 'chains' : 'bones'); else if (Math.abs(y) > 2 && rnd(h, 4) > 0.86) set(h, rnd(h, 5) > 0.5 ? 'cage' : 'rubble'); else if (Math.abs(y) <= 1) { if (rnd(h, 6) > 0.93) set(h, 'brazier'); } }
      set({ q: 0, r: 0 }, 'stocks'); set({ q: -L + 1, r: Math.round((L - 1) / 2) }, 'table'); set({ q: -L + 2, r: Math.round((L - 2) / 2) - 1 }, 'weaponrack'); set({ q: 2, r: -1 }, 'lever');
      return done(() => 'cavewall');
    }
    case 'minetunnels': {
      const halls = [ORIGIN, polar(start, r * 0.62), polar(start + 2.2, r * 0.6), polar(start + 4.1, r * 0.62)], open = (h: Axial) => halls.some((c, i) => distance(h, c) + (n(h, 2, i) - 0.5) * 1.6 < (i ? 2.9 : 3.8)); for (const h of hexesInRange(ORIGIN, r)) set(h, open(h) ? 'cavefloor' : 'cavewall');
      halls.slice(1).forEach((c, i) => { for (const h of T.line(ORIGIN, c)) { for (const x of neighbors(h)) if (get(x) === 'cavewall' && rnd(x, 2) > 0.45) set(x, 'cavefloor'); set(h, 'rails'); } const l = T.line(ORIGIN, c); set(l[Math.floor(l.length / 2)], 'minebeam'); if (i < 2) set(l[l.length - 1], 'minecart'); }); for (const h of T.line(ORIGIN, polar(start + 5.3, r))) { set(h, 'rails'); for (const x of neighbors(h)) if (get(x) === 'cavewall' && rnd(x, 3) > 0.5) set(x, 'cavefloor'); }
      const fl = hexesInRange(ORIGIN, r).filter((h) => get(h) === 'cavefloor').sort((a, b) => rnd(a, 4) - rnd(b, 4)); put(fl, ['crates', 'barrels', 'crystals', 'rubble', 'supplies', 'stalagmite', 'brazier', 'crystals', 'table', 'rubble', 'mushrooms', 'brazier', 'pit', 'web', 'boulder', 'campfire']);
      return done(() => 'cavewall');
    }
    default: return null;
  }
}
