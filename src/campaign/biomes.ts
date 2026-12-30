/**
 * APEX 3.6 – every map can stand in every land. A land says which tile plays which part (ground, path, tree, bush, rock,
 * water …); `rebiome` swaps the natural tiles of a map for those of another land and leaves everything built alone.
 * Same map, same land, same seed → same result.
 */
import { ORIGIN, hexKey, hexesInRange, neighbors, parseKey, type Axial, type HexKey } from '../game/hex.js';
import { MAX_LEVEL, decodeTiles, encodeTiles, heightLookup, setHeights, type HexSceneData, type TileId } from './hexScene.js';

import type { ScenePalette } from './palette.js';
export type Role = 'ground' | 'patch' | 'path' | 'tree' | 'bush' | 'plant' | 'rock' | 'loose' | 'water' | 'shallow' | 'danger' | 'wonder';
/** What the 3D view puts round the map (environment3d.ts). */
export const LANDS = ['plains', 'forest', 'swamp', 'desert', 'snow', 'cave', 'town', 'coast', 'highland', 'volcanic', 'redrock', 'jungle', 'fungal', 'hell', 'sky', 'sea', 'ember', 'underdark', 'shadow', 'fey', 'heaven', 'clockwork'] as const;
export type Land = (typeof LANDS)[number];
export const validLand = (v: unknown): v is Land => LANDS.includes(v as Land);
export interface BiomeDef { id: string; label: string; icon: string; family: 'World' | 'Below' | 'Planes'; land: Land; /** 0–1: how much stands about */ wood: number; tiles: Record<Role, TileId[]>; /** colours for the button */ look: [string, string]; /** APEX 3.7 – the light this land lies in: a colour scheme that comes with it */ palette?: ScenePalette }

const B = (id: string, label: string, icon: string, family: BiomeDef['family'], land: Land, wood: number, look: [string, string], t: string, palette?: ScenePalette): BiomeDef => {
  const [ground, patch, path, tree, bush, plant, rock, loose, water, shallow, danger, wonder] = t.split('/').map((x) => x.trim().split(' '));
  return { id, label, icon, family, land, wood, look, ...(palette ? { palette } : {}), tiles: { ground, patch, path, tree, bush, plant, rock, loose, water, shallow, danger, wonder } };
};
//                                                              ground / patch / path / tree / bush / plant / rock / loose / water / shallow / danger / wonder
export const BIOMES: BiomeDef[] = [
  B('meadow', 'Meadow', '🌼', 'World', 'plains', 0.35, ['#8ab04a', '#5f8a38'], 'grass / tallgrass / dirt / tree orchard birch / bush berrybush / flowers tallgrass / boulder / rocks stump / deep / shallow / anthill / fairyring'),
  B('forest', 'Forest', '🌲', 'World', 'forest', 1, ['#4f7a34', '#2f4f24'], 'grass / undergrowth / dirt / tree pine birch oldtree / bush undergrowth / fernery mushrooms tallgrass / boulder mossrock / log stump / deep / shallow / spikes / fairyring'),
  B('swamp', 'Swamp', '🐸', 'World', 'swamp', 0.7, ['#5a6238', '#3a4a30'], 'mud / grass / boardwalk / deadtree tree / bush / reeds tallgrass mushrooms / mossrock / log / swampwater / swampwater / web / glowcaps'),
  B('jungle', 'Jungle', '🌴', 'World', 'jungle', 1.1, ['#4f8a3a', '#2a5f28'], 'mossground / undergrowth / dirt / jungletree palm / fernery bamboo / bigflower fernery / mossrock / log / deep / shallow / spikes / giantface'),
  B('coast', 'Coast', '🏖', 'World', 'coast', 0.35, ['#dcc78e', '#5a9ab8'], 'sand / grass / gravelpath / palm / bush / tallgrass coral / boulder / driftwood rocks / deep / tidepool / tidepool / giantshell'),
  B('desert', 'Desert', '🏜', 'World', 'desert', 0.25, ['#e0c080', '#b8864a'], 'sand / dirt / gravelpath / cactus palm / cactus / tallgrass bones / boulder / rocks / deep / shallow / pit / ribcage'),
  B('redrock', 'Red canyon', '🧱', 'World', 'redrock', 0.35, ['#c9774a', '#8f4a2c'], 'redsand / sand / dirt / hoodoo cactus / tallgrass / tallgrass bones / hoodoo boulder / rocks / deep / shallow / pit / rockarch'),
  B('highland', 'Highland', '⛰', 'World', 'highland', 0.4, ['#8a8f68', '#5a6048'], 'grass / rocks / gravelpath / pine / bush / tallgrass / boulder mossrock / rubble rocks / deep / shallow / pit / runestone'),
  B('snow', 'Snow', '❄', 'World', 'snow', 0.6, ['#eef4f8', '#9cc0d8'], 'snow / ice / gravelpath / pine / bush / stump / boulder icespire / log / ice / ice / pit / icespire'),
  B('ash', 'Burnt land', '🔥', 'World', 'volcanic', 0.6, ['#6a625e', '#2c2826'], 'ash / charred / dirt / burnttree / stump / log / boulder / rocks / lava / ash / ventrock / obsidianspire'),
  B('salt', 'Salt flats', '🧂', 'World', 'desert', 0.15, ['#efe9dc', '#c4bdae'], 'salt / sand / gravelpath / hoodoo / bones / bones / boulder / rocks / shallow / shallow / pit / dragonskull'),
  // APEX 3.7
  B('autumn', 'Autumn wood', '🍂', 'World', 'forest', 0.9, ['#d08a30', '#7a4418'], 'grass / undergrowth / dirt / birch oldtree tree / bush berrybush / mushrooms tallgrass / boulder mossrock / log stump / deep / shallow / spikes / runestone', { colors: ['#24160c', '#6a3a14', '#b0641e', '#d8a040', '#f0dca0'], strength: 0.55 }),
  B('blossom', 'Blossom valley', '🌸', 'World', 'plains', 0.55, ['#f0b8cc', '#7fa86a'], 'grass / flowers / gravelpath / moontree birch / bush / flowers bigflower / boulder mossrock / rocks / deep / shallow lilies / fairyring / stonelantern', { colors: ['#2a2030', '#5a7a4c', '#9cb86a', '#f0b6cc', '#fff4f2'], strength: 0.4 }),
  B('farmland', 'Farmland', '🌾', 'World', 'plains', 0.25, ['#e0c050', '#7f9a3c'], 'grass / wheat / dirt / orchard tree / berrybush hedge / wheat veggies flowers / boulder / haystack stump / deep / shallow / anthill / windmill'),
  B('savanna', 'Savanna', '🦁', 'World', 'desert', 0.3, ['#d8b058', '#a06a30'], 'tallgrass / dirt / dirt / tree palm / bush / tallgrass bones / boulder hoodoo / rocks / shallow / shallow / anthill / giantoak', { colors: ['#2c1a0c', '#7a5220', '#c09038', '#e6c870', '#fbeec0'], strength: 0.5 }),
  B('oasis', 'Oasis', '🌴', 'World', 'desert', 0.7, ['#58b8a8', '#e0c080'], 'sand / grass / gravelpath / palm / bush bamboo / bigflower tallgrass / boulder / rocks / deep / shallow lilies / tidepool / hotspring'),
  B('glacier', 'Glacier', '🧊', 'World', 'snow', 0.45, ['#bfe6f6', '#5a9ac0'], 'ice / snow / snow / icespire / icespire / icespire / frozenfall icespire / rocks / deep / ice / pit / frozenfall'),
  B('graveland', 'Barrow land', '⚰', 'World', 'highland', 0.5, ['#7a7a6a', '#33342e'], 'grass / dirt / gravelpath / deadtree gnarltree / bush / gravestone tallgrass / mossrock / bones rubble / swampwater / swampwater / pit / runemonolith', { colors: ['#0e1010', '#2e3430', '#5a6458', '#949a8a', '#d6d8cc'], strength: 0.5 }),
  B('bloodmoor', 'Blood moor', '🩸', 'World', 'swamp', 0.6, ['#7a2626', '#2a1414'], 'mud / undergrowth / boardwalk / deadtree gnarltree / bush / reeds bones / mossrock / log skullpile / swampwater / swampwater / web / redgate', { colors: ['#100809', '#3a1618', '#6e2624', '#a85a48', '#e0b8a0'], strength: 0.6 }),
  B('fungal', 'Mushroom wood', '🍄', 'Below', 'fungal', 1, ['#8a6fa0', '#4a3f58'], 'mycelium / mossground / dirt / giantshroom / glowcaps / mushrooms glowcaps / mossrock / log / swampwater / swampwater / sporepod / fairyring'),
  B('cave', 'Cave', '🦇', 'Below', 'cave', 0.5, ['#6a5f52', '#2f2a26'], 'cavefloor / rubble / dirt / stalagmite / mushrooms / glowcaps mushrooms / stalagmite boulder / rocks / deep / shallow / pit / crystals'),
  B('crystal', 'Crystal cave', '💎', 'Below', 'underdark', 0.5, ['#7ac0e8', '#54708f'], 'crystalfloor / cavefloor / cavefloor / crystalcluster / crystals / glowcaps / stalagmite / rubble / deep / shallow / pit / geode'),
  B('underdark', 'Underdark', '🕷', 'Below', 'underdark', 0.6, ['#6a5f88', '#2a2638'], 'duskstone / cavefloor / cavefloor / webspire giantshroom stalagmite / sporepod / glowcaps mushrooms / stalagmite / web rubble / deep / shallow / pit / duskcrystal'),
  B('hell', 'Hell (Avernus)', '😈', 'Planes', 'hell', 0.45, ['#a34a34', '#3a1f1c'], 'hellground / hellslab / hellslab / ironspire burnttree / boneheap / bones / obsidianspire / rubble / styx / hellslab / firegeyser / warmachine'),
  B('fire', 'Plane of Fire', '🌋', 'Planes', 'ember', 0.4, ['#ff8a2a', '#4d2f28'], 'magmarock / basalt / brasstile / obsidianspire / ventrock / ventrock / obsidianspire / rocks / lava / magmarock / firegeyser / firebowl'),
  B('air', 'Plane of Air (sky islands)', '☁', 'Planes', 'sky', 0.45, ['#cfe6f6', '#8fb84a'], 'grass / cloud / stone / tree floatrock / bush / flowers tallgrass / floatrock boulder / rocks / sky / cloud / whirlwind / stormcrystal'),
  B('sea', 'Plane of Water (sea floor)', '🐚', 'Planes', 'sea', 0.8, ['#4fa8c0', '#1f5a78'], 'seafloor / sand / seafloor / kelp reefrock / anemone coral / anemone / reefrock / coral rocks / pit / seafloor / bubblevent / pearlclam'),
  B('shadow', 'Shadow realm', '🌑', 'Planes', 'shadow', 0.7, ['#74767c', '#1f1c22'], 'shadesoil / charred / dirt / gnarltree deadtree / stump / gravestone / boulder / log rubble / swampwater / swampwater / web / ghostlantern'),
  B('fey', 'Fey wood', '🦋', 'Planes', 'fey', 0.95, ['#c89ae0', '#5f9a70'], 'dreamgrass / mossground / mossground / moontree / dewbloom / dewbloom flowers mushrooms / mossrock / fairyring / lilies / lilies / glowcaps / livingarch'),
  B('heaven', 'Heavenly heights', '😇', 'Planes', 'heaven', 0.3, ['#fff2cc', '#c8d8f0'], 'cloud / sunmarble / sunmarble / moontree / planter / flowers / pillar / brokenpillar / sky / cloud / whirlwind / lightpillar'),
  B('astral', 'Astral sea', '🌌', 'Planes', 'sky', 0.35, ['#8a78e0', '#141030'], 'crystalfloor / duskstone / stone / floatrock crystalcluster / crystals / duskcrystal glowcaps / floatrock / rubble / sky / cloud / whirlwind / stormcrystal', { colors: ['#0a0818', '#2a2050', '#5a4aa0', '#a088e0', '#f0e8ff'], strength: 0.6 }),
  B('frozenhell', 'Frozen hell (Stygia)', '🥶', 'Planes', 'hell', 0.4, ['#8ab8d8', '#1c2434'], 'ice / hellslab / hellslab / icespire ironspire / boneheap / bones / obsidianspire icespire / rubble / styx / ice / pit / soulcage', { colors: ['#0a0e18', '#24344c', '#4e7496', '#9cc4dc', '#f0faff'], strength: 0.6 }),
  // APEX 4.3
  B('mistfen', 'Mist fen', '🌫', 'World', 'swamp', 0.65, ['#9fb0a8', '#4a5a56'], 'mossground / mud / boardwalk / deadtree gnarltree birch / bush / reeds mushrooms / mossrock / log / swampwater / shallow / pit / stonehead', { colors: ['#151c1c', '#3c4c4a', '#6f8580', '#a9bab2', '#e8efe8'], strength: 0.55 }),
  B('lavender', 'Lavender hills', '💜', 'World', 'plains', 0.4, ['#a890d8', '#7f9a5a'], 'grass / flowers / gravelpath / orchard birch tree / bush hedge / flowers bigflower / boulder / rocks beehives / deep / shallow / anthill / golddial', { colors: ['#241c34', '#5a4a80', '#8f7ab8', '#b8c07a', '#f8f0ff'], strength: 0.45 }),
  B('ironwood', 'Ironwood', '🪵', 'World', 'forest', 1, ['#3a4448', '#1c2628'], 'undergrowth / mossground / dirt / giantpine pine deadtree / undergrowth bush / fernery / boulder mossrock / log stump / deep / shallow / spikes / runemonolith', { colors: ['#0c1214', '#26363a', '#48605e', '#7f9890', '#d2dcd4'], strength: 0.5 }),
  B('sunkencity', 'Drowned city', '🏺', 'World', 'coast', 0.45, ['#7fb8b0', '#4a6a72'], 'stone / mossground / cobbles / palm deadtree / bush / reeds tallgrass / brokenpillar boulder / rubble / deep / shallow tidepool / tidepool / stonehead', { colors: ['#10201f', '#2c5452', '#5a8f86', '#b0c8a8', '#f2f0d8'], strength: 0.45 }),
  B('stormcoast', 'Storm coast', '⛈', 'World', 'coast', 0.35, ['#6a7f8a', '#2a3640'], 'gravelpath / rocks / sand / deadtree pine / bush / tallgrass / boulder mossrock / driftwood rocks / deep / tidepool / tidepool / shipbow', { colors: ['#0e1418', '#2c3c46', '#566c78', '#93a6ac', '#e2e8e6'], strength: 0.5 }),
  B('embergrove', 'Ember grove', '🍁', 'World', 'forest', 0.8, ['#e0602a', '#4a1e18'], 'grass / undergrowth / dirt / oldtree birch burnttree / bush berrybush / mushrooms tallgrass / mossrock obsidianspire / log stump / deep / shallow / ventrock / firebowl', { colors: ['#1c0c0a', '#5c1e14', '#b0401c', '#e8903a', '#ffe8b8'], strength: 0.6 }),
  B('bonewaste', 'Bone waste', '☠', 'World', 'desert', 0.3, ['#d8cdb4', '#8a7c62'], 'sand / dirt / gravelpath / deadtree / stump / bones tallgrass / boulder hoodoo / bones skullpile / shallow / shallow / pit / ribcage', { colors: ['#1a1610', '#5a5040', '#9a8c6e', '#d0c4a2', '#f6f0dc'], strength: 0.45 }),
  B('mirrorlake', 'Frozen mirror', '🪞', 'World', 'snow', 0.4, ['#dff2ff', '#6fa8d0'], 'ice / snow / snow / birch pine / bush / stump / icespire / rocks / deep / ice / pit / golddial', { colors: ['#0c1a2c', '#3a628c', '#7fb0d6', '#cfe8f8', '#ffffff'], strength: 0.4 }),
  B('dream', 'Dreamscape', '💭', 'Planes', 'fey', 0.75, ['#f0a8d8', '#6a8ae0'], 'cloud dreamgrass / dreamgrass flowers / sunmarble / moontree giantshroom / dewbloom / dewbloom bigflower / floatrock / fairyring / lilies / lilies / whirlwind / oldgate', { colors: ['#1c1438', '#5a4a9a', '#b07ac8', '#f0b8d8', '#fff6ff'], strength: 0.6 }),
  B('void', 'The torn edge', '🕳', 'Planes', 'sky', 0.3, ['#3a3448', '#0a0810'], 'duskstone / shadesoil / duskstone / floatrock gnarltree / duskcrystal / bones / floatrock runemonolith / rubble / sky / duskstone / whirlwind / oldgate', { colors: ['#050408', '#1a1626', '#3a3350', '#7a6a9c', '#d8cff0'], strength: 0.7 }),
  B('clockwork', 'Clockwork plane', '⚙', 'Planes', 'clockwork', 0.45, ['#e0b85a', '#6a5a3a'], 'brasstile / stone / grate / steampiston / greatgear / greatgear / steampiston / greatgear / pit / grate / trap / orrery'),
];
export const biomeDef = (id: string | undefined) => BIOMES.find((b) => b.id === id);

/** Which part a tile plays in nature; undefined = built or special, stays as it is. */
const ROLE = new Map<TileId, Role>();
for (const role of ['ground', 'patch', 'path', 'tree', 'bush', 'plant', 'rock', 'loose', 'danger'] as Role[]) for (const b of BIOMES) for (const t of b.tiles[role]) if (!ROLE.has(t)) ROLE.set(t, role);
// what a town also uses, or what plays several parts
for (const t of ['stone', 'sunmarble', 'brasstile', 'grate', 'cobbles', 'pillar', 'brokenpillar', 'planter', 'trap', 'spikes', 'web', 'gravestone', 'bones', 'boardwalk', 'orrery', 'rubble', 'greatgear', 'steampiston']) ROLE.delete(t);
for (const [r, l] of [['ground', 'dirt0 cavefloor hellground cloud'], ['path', 'dirt gravelpath'], ['patch', 'mud ice undergrowth hellslab magmarock basalt charred'], ['water', 'deep styx lava swampwater'], ['shallow', 'shallow tidepool'], ['tree', 'youngtree youngpine giantoak giantpine deadtree driftwood0'], ['danger', 'pit firegeyser ventrock whirlwind bubblevent'], ['wonder', 'crystals stormcrystal lightpillar geode duskcrystal pearlclam'], ['ground', 'grass sand snow ash redsand salt mossground mycelium crystalfloor duskstone seafloor shadesoil dreamgrass'], ['plant', 'mushrooms flowers0 tallgrass reeds'], ['loose', 'rocks log stump']] as Array<[Role, string]>) for (const t of l.split(' ')) ROLE.set(t, r);
ROLE.set('sky', 'water');
export const roleOf = (t: TileId): Role | undefined => ROLE.get(t);

const mix = (a: number, b: number, s: number) => { let h = (a * 374761393 + b * 668265263 + s * 2147483647 + 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** A tile of the land for a part; `at` decides which of several. */
export function castTile(b: BiomeDef, role: Role, at: Axial, seed: number): TileId { const l = b.tiles[role]; return l[Math.floor(mix(at.q * 7 + role.length, at.r * 13, seed) * l.length) % l.length]; }
const ISLE_UP = 4;
const wave = (a: number, seed: number) => Math.sin(a * 3 + seed) * 0.09 + Math.sin(a * 5 + seed * 1.7) * 0.06 + Math.sin(a * 2 - seed * 0.6) * 0.05;

/** In the sky a map becomes an island: beyond its ragged rim there is nothing. Built hexes keep ground under them. */
export function skyRim(radius: number, seed: number): (h: Axial) => boolean { return (h) => { const x = h.q + h.r / 2, y = h.r * 0.866, d = Math.hypot(x, y); return d > radius * (0.74 + wave(Math.atan2(y, x), seed % 97)); }; }

/** The same place in another land. */
export function rebiome(data: HexSceneData, id: string, seed = 1): HexSceneData {
  const b = biomeDef(id); if (!b || data.set !== 'battle') return data;
  const tiles = decodeTiles(data), up = heightLookup({ hex: data }), floats = b.land === 'sky' || b.land === 'heaven';
  const wasSky = [...tiles.values()].filter((t) => t.id === 'sky').length > tiles.size * 0.08, land = [...tiles].filter(([, t]) => t.id !== 'sky').map(([k]) => up(k)), base = wasSky && land.length ? Math.floor(Math.min(...land)) : 0;
  const rim = skyRim(data.radius, seed), built = new Set([...tiles].filter(([, t]) => !roleOf(t.id)).map(([k]) => k));
  const keep = (k: HexKey) => built.has(k) || neighbors(parseKey(k)).some((n) => built.has(hexKey(n)));
  const out = encodeTiles(data.radius, 'battle', (h) => {
    const k = hexKey(h), t = tiles.get(k); if (!t) return null; const role = roleOf(t.id); if (!role) return t.id;
    // in the sky the rim falls away; water and pits there are open air
    if (floats && !keep(k) && rim(h)) return 'sky';
    if (wasSky && t.id === 'sky') return !floats && rim(h) ? castTile(b, mix(h.q, h.r, seed + 5) < 0.12 * b.wood ? 'tree' : 'ground', h, seed) : b.tiles.water[0];
    return castTile(b, role, h, seed);
  });
  const now = decodeTiles(out); const next: HexSceneData = { ...out, ...(data.heights ? { heights: data.heights, ...(data.fine ? { fine: data.fine } : {}) } : {}), ...(data.turns ? { turns: data.turns } : {}), ...(data.upper ? { upper: data.upper } : {}) };
  if (floats) return withHeights(next, (k) => (now.get(k)?.id === 'sky' ? 0 : Math.min(MAX_LEVEL, Math.floor(up(k)) - base + ISLE_UP)));
  if (wasSky) return withHeights(next, (k) => (tiles.get(k)?.id === 'sky' ? 0 : Math.max(0, Math.floor(up(k)) - base)));
  return next;
}
/** Sets every hex to its own level. */
export function withHeights(data: HexSceneData, level: (k: HexKey) => number): HexSceneData {
  const by = new Map<number, HexKey[]>(); for (const h of hexesInRange(ORIGIN, data.radius)) { const k = hexKey(h), l = level(k); by.set(l, [...(by.get(l) ?? []), k]); }
  let d = data; for (const [l, ks] of by) d = setHeights(d, ks, () => l); return d;
}
/** What fits the map best at the moment (for the picker): the land whose ground covers most of it. */
export function biomeOfMap(data: HexSceneData): string | null {
  if (data.set !== 'battle') return null; const count = new Map<string, number>(); for (const t of decodeTiles(data).values()) count.set(t.id, (count.get(t.id) ?? 0) + 1);
  let best: string | null = null, top = 0; for (const b of BIOMES) { const all = new Set([...b.tiles.ground, ...b.tiles.patch, ...b.tiles.tree, ...b.tiles.water]); const n = [...all].reduce((s, t) => s + (count.get(t) ?? 0), 0) + (count.get(b.tiles.ground[0]) ?? 0); if (n > top) { top = n; best = b.id; } } return best;
}
