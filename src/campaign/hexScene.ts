/**
 * Hex scenes: every battle and region map uses the Arena engine (axial hexes, chunked canvas painter,
 * path finding, wheel zoom) with scene-specific content and one of two tile sets:
 *  - region: the Arena terrain types at Arena scale – 3 miles per hex, 8 hexes per day at speed 30;
 *  - battle: 5-foot tiles (walls, trees, boulders, floors, water …) where line of sight matters.
 *
 * Storage (inside the scene's map JSON, no migration): `hex = { radius, terrain, set? }`, where
 * `terrain` has one character per hex in hexesInRange(ORIGIN, radius) order; '.' means "no hex".
 * Scene coordinates stay positive pixels: hex (0,0) sits at the map centre.
 *
 * Pure functions – shared by the editor, the renderers and the server movement/vision rules.
 */
import { carryFloors } from './storeys.js';
import { LAYOUTS32, layout32, type Layout32 } from './layouts32.js';
import { TILES32, code32 } from './tiles32.js';
import { TILES35 } from './tiles35.js';
import { TILES36 } from './tiles36.js';
import { TILES43 } from './tiles43.js';
import { LAYOUTS35, layout35, type Layout35 } from './layouts35.js';
import { REGROUP, TILES33 } from './tiles33.js';
import { climbDc, sized, vaultable, type PathCheck } from './climbing.js';
import { ORIGIN, distance, fromPixel, hexKey, hexesInRange, hexCount, neighbors, parseKey, toPixel, type Axial, type HexKey } from '../game/hex.js';
import { dijkstra, pathTo } from '../game/movement.js';
import { generateArena } from '../game/mapgen.js';
import { hash2, valueNoise } from '../game/rng.js';
import { TERRAIN, TERRAIN_ORDER, type TerrainType } from '../game/terrain.js';
import type { MapNode, SceneMap } from './maps.js';

/** Same hex size as the Arena renderer (src/components/map/geometry.ts). */
export const SCENE_HEX_SIZE = 30;
export const MIN_HEX_RADIUS = 2;
export const MAX_HEX_RADIUS = 40;
/** Fixed scales: a battle hex is 5 feet; a region hex is 3 miles (24 miles = 8 hexes per day at speed 30). */
export const BATTLE_FEET_PER_HEX = 5;
export const REGION_MILES_PER_HEX = 3;
export const REGION_HEXES_PER_DAY_AT_30FT = 8;
/** Region maps default to the Arena's size (radius 12 = 469 hexes). */
export const REGION_DEFAULT_RADIUS = 12;
const SQRT3 = Math.sqrt(3);

export type TileSet = 'region' | 'battle';
export type BattleTile = 'grass' | 'dirt' | 'stone' | 'wood' | 'undergrowth' | 'rubble' | 'shallow' | 'deep' | 'tree' | 'boulder' | 'wall';
/** Tile ids are open strings: Arena terrain types, the original battle tiles and the library below. */
export type TileId = string;

/** How the generic painter draws a tile (src/components/map/tilePainter.ts). */
export type TileStyle =
  | 'flat' | 'grass' | 'tallgrass' | 'dots' | 'dunes' | 'waves' | 'cracks' | 'layers' | 'fields' | 'heath' | 'snow' | 'ice' | 'lava' | 'mud'
  | 'trees' | 'conifers' | 'palms' | 'deadwood' | 'savanna' | 'reeds' | 'bush' | 'hedge' | 'stump' | 'mushrooms'
  | 'peaks' | 'cliffs' | 'volcano' | 'crystals' | 'blight' | 'oasis'
  | 'houses' | 'city' | 'castle' | 'tents' | 'tower' | 'cave' | 'shrine' | 'bridge'
  | 'cobbles' | 'marble' | 'carpet' | 'planks' | 'palisade' | 'fence' | 'door' | 'pillar' | 'stairs' | 'statue' | 'pit' | 'stalagmite' | 'rockwall'
  | 'table' | 'crates' | 'barrels' | 'bed' | 'altar' | 'fire' | 'brazier' | 'web' | 'trap' | 'circle' | 'pine';

export interface TileDef {
  id: TileId;
  code: string;
  label: string;
  /** Cost multiplier to enter (null = impassable). */
  cost: number | null;
  /** Blocks line of sight beyond this hex. */
  blocksSight: boolean;
  fill: string;
  description: string;
  /** Library group in the editor palette. */
  group: string;
  /** Generic painter style (absent: Arena painter or the original battle painter). */
  style?: TileStyle;
  /** Accent colour for details. */
  accent?: string;
  /** Emits light (feet) – campfires, braziers, lava, glowing fungi. */
  light?: number;
}

const REGION_CODES: Record<TerrainType, string> = { plains: 'p', road: 'd', forest: 'f', hills: 'h', mountain: 'm', river: 'r', water: 'w', ruins: 'u', magic: 'x' };
export const TERRAIN_CODE = REGION_CODES;
const ARENA_GROUP: Record<TerrainType, string> = { plains: 'Open land', road: 'Open land', forest: 'Forests', hills: 'Hills & mountains', mountain: 'Hills & mountains', river: 'Water & coast', water: 'Water & coast', ruins: 'Settlements', magic: 'Volcanic & arcane' };
type Def = [id: string, code: string, label: string, cost: number | null, sight: boolean, fill: string, group: string, style: TileStyle, accent?: string, light?: number, description?: string];
const make = (d: Def): TileDef => ({ id: d[0], code: d[1], label: d[2], cost: d[3], blocksSight: d[4], fill: d[5], group: d[6], style: d[7], accent: d[8], light: d[9], description: d[10] ?? '' });

/** Region scale (3 mi per hex): the Arena terrain plus a wider overview library. Costs are Arena MP. */
const REGION_TILES: TileDef[] = [
  ...TERRAIN_ORDER.map((t) => ({ id: t, code: REGION_CODES[t], label: TERRAIN[t].label, cost: TERRAIN[t].cost, blocksSight: t === 'mountain', fill: TERRAIN[t].fill, description: TERRAIN[t].description, group: ARENA_GROUP[t] })),
  ...([
    ['steppe', 'e', 'Steppe', 1, false, '#a9a560', 'Open land', 'grass', '#c9c47a'],
    ['farmland', 'a', 'Farmland', 1, false, '#b8a85a', 'Open land', 'fields', '#8c7a3a'],
    ['savanna', 'v', 'Savanna', 1, false, '#bfa962', 'Open land', 'savanna', '#6f7a3a'],
    ['moor', 'o', 'Moor', 2, false, '#6f6a4a', 'Open land', 'heath', '#8a5a7a'],
    ['taiga', 'T', 'Pine forest', 2, false, '#2c4f3a', 'Forests', 'conifers', '#1c3a28'],
    ['jungle', 'J', 'Jungle', 3, false, '#2a6b35', 'Forests', 'palms', '#1d4f26'],
    ['deadwood', 'D', 'Dead forest', 2, false, '#5b5446', 'Forests', 'deadwood', '#3a332a'],
    ['cliffs', 'C', 'Cliffs', null, true, '#7a6f63', 'Hills & mountains', 'cliffs', '#4a4038'],
    ['canyon', 'K', 'Canyon', 3, false, '#a85d3a', 'Hills & mountains', 'layers', '#6e3520'],
    ['sea', 'Z', 'Open sea', null, false, '#173a5c', 'Water & coast', 'waves', '#5a8ab0'],
    ['coast', 'B', 'Beach & coast', 1, false, '#d6c48f', 'Water & coast', 'dots', '#b09a60'],
    ['swamp', 'M', 'Swamp', 3, false, '#4d5a3a', 'Water & coast', 'reeds', '#3a5a5a'],
    ['desert', 'Y', 'Desert', 2, false, '#d8b878', 'Desert & badlands', 'dots', '#b8955a'],
    ['dunes', 'N', 'Dunes', 3, false, '#e0be7a', 'Desert & badlands', 'dunes', '#b8904e'],
    ['badlands', 'L', 'Badlands / mesa', 2, false, '#b4643c', 'Desert & badlands', 'layers', '#7a3a20'],
    ['saltflat', 'F', 'Salt flat', 1, false, '#e6e0d2', 'Desert & badlands', 'cracks', '#b8b0a0'],
    ['oasis', 'O', 'Oasis', 1, false, '#4f9a6a', 'Desert & badlands', 'oasis', '#2f6f8f'],
    ['tundra', 'U', 'Tundra', 2, false, '#9fa79a', 'Cold lands', 'heath', '#c8d0c8'],
    ['snowfield', 'W', 'Snowfield', 2, false, '#e6edf2', 'Cold lands', 'snow', '#b8c8d8'],
    ['glacier', 'G', 'Glacier', 3, false, '#bcd6e6', 'Cold lands', 'ice', '#8ab0c8'],
    ['volcano', 'V', 'Volcano', null, true, '#4a3a34', 'Volcanic & arcane', 'volcano', '#e0602a', 40],
    ['lavafield', 'X', 'Lava field', null, false, '#5a2a1a', 'Volcanic & arcane', 'lava', '#ff8a2a', 20],
    ['ashlands', 'A', 'Ashlands', 2, false, '#5e5a56', 'Volcanic & arcane', 'dots', '#3a3836'],
    ['crystals', 'Q', 'Crystal field', 2, false, '#7fb6c9', 'Volcanic & arcane', 'crystals', '#d0f0ff', 10],
    ['blight', 'H', 'Blighted land', 2, false, '#5a4a5e', 'Volcanic & arcane', 'blight', '#9a6aa8'],
    ['village', 'i', 'Village', 1, false, '#9a8a5a', 'Settlements', 'houses', '#a0402a'],
    ['town', 'c', 'Town / city', 1, false, '#8c7c66', 'Settlements', 'city', '#8a3a2a'],
    ['castle', 'k', 'Castle', 1, true, '#8a8580', 'Settlements', 'castle', '#5a5550'],
    ['bridge', 'b', 'Bridge', 0.5, false, '#2f6f8f', 'Settlements', 'bridge', '#9a7a4a'],
    ['camp', 'q', 'Camp', 1, false, '#8a9a55', 'Settlements', 'tents', '#c8b890'],
    ['tower', 't', 'Watchtower', 1, true, '#7b8a45', 'Settlements', 'tower', '#6a6058'],
    ['cave', 'n', 'Cave entrance', 2, false, '#77706a', 'Settlements', 'cave', '#1a1816'],
    ['shrine', 's', 'Shrine', 1, false, '#7b8a45', 'Settlements', 'shrine', '#e8d4a6'],
  ] as Def[]).map(make),
];

/** Battle scale (5 ft per hex). Cost ×2 = difficult terrain; null = blocks movement. */
const BATTLE_TILES: TileDef[] = [
  { id: 'grass', code: 'G', label: 'Grass', cost: 1, blocksSight: false, fill: '#6f8a45', description: 'Open ground.', group: 'Ground' },
  { id: 'dirt', code: 'D', label: 'Dirt path', cost: 1, blocksSight: false, fill: '#8a6f4a', description: 'Trodden earth.', group: 'Ground' },
  { id: 'stone', code: 'S', label: 'Stone floor', cost: 1, blocksSight: false, fill: '#8d8a83', description: 'Flagstones.', group: 'Floors' },
  { id: 'wood', code: 'W', label: 'Wooden floor', cost: 1, blocksSight: false, fill: '#8a5f36', description: 'Planks.', group: 'Floors' },
  { id: 'undergrowth', code: 'U', label: 'Undergrowth', cost: 2, blocksSight: false, fill: '#4f6e35', description: 'Difficult terrain.', group: 'Nature' },
  { id: 'rubble', code: 'R', label: 'Rubble', cost: 2, blocksSight: false, fill: '#7c7166', description: 'Difficult terrain.', group: 'Rock & cave' },
  { id: 'shallow', code: 'A', label: 'Shallow water', cost: 2, blocksSight: false, fill: '#4f8fae', description: 'Difficult terrain.', group: 'Water' },
  { id: 'deep', code: 'X', label: 'Deep water', cost: null, blocksSight: false, fill: '#24577a', description: 'Too deep to wade.', group: 'Water' },
  { id: 'tree', code: 'T', label: 'Tree', cost: null, blocksSight: true, fill: '#2d5a2e', description: 'A trunk: blocks movement and sight.', group: 'Nature' },
  { id: 'boulder', code: 'B', label: 'Boulder', cost: null, blocksSight: false, fill: '#77736c', description: 'Blocks movement; you can see past it.', group: 'Rock & cave' },
  { id: 'wall', code: 'H', label: 'Stone wall', cost: null, blocksSight: true, fill: '#8f8578', description: 'Blocks movement and sight.', group: 'Structures' },
  ...([
    ['sand', 'Y', 'Sand', 1, false, '#d6bd85', 'Ground', 'dots', '#b09a60'],
    ['mud', 'M', 'Mud', 2, false, '#5e4a33', 'Ground', 'mud', '#4a3a26'],
    ['snow', 'N', 'Deep snow', 2, false, '#e8eef2', 'Ground', 'snow', '#b8c8d8'],
    ['ice', 'I', 'Ice', 2, false, '#bcd6e6', 'Ground', 'ice', '#8ab0c8'],
    ['cavefloor', 'C', 'Cave floor', 1, false, '#5a544c', 'Rock & cave', 'dots', '#3a3630'],
    ['cobbles', 'K', 'Cobblestones', 1, false, '#8a8580', 'Floors', 'cobbles', '#5a5550'],
    ['marble', 'Q', 'Marble tiles', 1, false, '#d8d2c6', 'Floors', 'marble', '#a8a090'],
    ['carpet', 'P', 'Carpet', 1, false, '#7a2a2a', 'Floors', 'carpet', '#c8a050'],
    ['tallgrass', 'L', 'Tall grass', 1, false, '#8a9a4f', 'Nature', 'tallgrass', '#b0b860'],
    ['bush', 'J', 'Thick bush', 2, true, '#3f6a32', 'Nature', 'bush', '#2a4f22'],
    ['hedge', 'E', 'Hedge', null, true, '#355a2c', 'Nature', 'hedge', '#244020'],
    ['pine', 'F', 'Pine tree', null, true, '#2a4f38', 'Nature', 'pine', '#1a3a26'],
    ['stump', 'O', 'Tree stump', 2, false, '#6f8a45', 'Nature', 'stump', '#7a5a36'],
    ['mushrooms', 'Z', 'Glowing fungi', 1, false, '#4a4a5a', 'Nature', 'mushrooms', '#7ae0d0', 10],
    ['swampwater', 'V', 'Swamp water', 2, false, '#4a5a3a', 'Water', 'reeds', '#3a5a5a'],
    ['bridge', 'b', 'Wooden bridge', 1, false, '#24577a', 'Water', 'bridge', '#9a6a3c'],
    ['cavewall', 'c', 'Cave wall', null, true, '#3a3632', 'Rock & cave', 'rockwall', '#5a544c'],
    ['pit', 'p', 'Pit / chasm', null, false, '#141210', 'Rock & cave', 'pit', '#3a3430'],
    ['stalagmite', 'g', 'Stalagmite', null, false, '#5a544c', 'Rock & cave', 'stalagmite', '#8a8478'],
    ['palisade', 'w', 'Wooden wall', null, true, '#6a4a2a', 'Structures', 'palisade', '#4a321c'],
    ['fence', 'f', 'Fence', null, false, '#6f8a45', 'Structures', 'fence', '#7a5a36'],
    ['door', 'd', 'Door', 1, true, '#7a5230', 'Structures', 'door', '#3a2814', undefined, 'Closed door: you can pass, but not see through.'],
    ['pillar', 'i', 'Pillar', null, true, '#8d8a83', 'Structures', 'pillar', '#c8c2b6'],
    ['stairs', 's', 'Stairs', 2, false, '#8d8a83', 'Structures', 'stairs', '#5a5650'],
    ['statue', 't', 'Statue', null, false, '#8d8a83', 'Structures', 'statue', '#b8b2a6'],
    ['table', 'e', 'Table', 2, false, '#8a5f36', 'Furniture & props', 'table', '#6a4422'],
    ['crates', 'k', 'Crates', null, false, '#8a5f36', 'Furniture & props', 'crates', '#a87a46'],
    ['barrels', 'r', 'Barrels', null, false, '#8a5f36', 'Furniture & props', 'barrels', '#6a4a2a'],
    ['bed', 'a', 'Bed', 2, false, '#8a5f36', 'Furniture & props', 'bed', '#c8c0a8'],
    ['altar', 'l', 'Altar', null, false, '#8d8a83', 'Furniture & props', 'altar', '#e8d4a6'],
    ['campfire', 'h', 'Campfire', null, false, '#6f8a45', 'Furniture & props', 'fire', '#ff9a3a', 20],
    ['brazier', 'z', 'Brazier', null, false, '#8d8a83', 'Furniture & props', 'brazier', '#ff9a3a', 20],
    ['lava', 'v', 'Lava', null, false, '#5a2a1a', 'Hazards', 'lava', '#ff8a2a', 15],
    ['web', 'q', 'Spider web', 2, false, '#5a544c', 'Hazards', 'web', '#e8e8e8'],
    ['trap', 'x', 'Trap / spikes', 2, false, '#8d8a83', 'Hazards', 'trap', '#6a6660'],
    ['circle', 'm', 'Magic circle', 1, false, '#4a3a5e', 'Hazards', 'circle', '#c8a0ff', 10],
    // APEX 2.1 – asset library: farm & village, town & city, interiors and crypts (codes from Latin-1 letters)
    ['wheat', 'À', 'Wheat field', 2, false, '#b89a4a', 'Farm & village', 'fields', '#e0c060'],
    ['veggies', 'Á', 'Vegetable patch', 2, false, '#6a5236', 'Farm & village', 'fields', '#5c8a3a'],
    ['flowers', 'Â', 'Flower meadow', 1, false, '#6f8a45', 'Farm & village', 'heath', '#e070a0'],
    ['haystack', 'Ã', 'Haystack', null, true, '#8a6f4a', 'Farm & village', 'bush', '#e0c060'],
    ['well', 'Ä', 'Well', null, false, '#8a8580', 'Farm & village', 'pillar', '#5a5550'],
    ['cart', 'Å', 'Cart / wagon', null, false, '#8a6f4a', 'Farm & village', 'crates', '#7a5230'],
    ['woodpile', 'Æ', 'Woodpile', null, false, '#8a6f4a', 'Farm & village', 'crates', '#6a4422'],
    ['scarecrow', 'Ç', 'Scarecrow', null, false, '#b89a4a', 'Farm & village', 'statue', '#d8c48a'],
    ['trough', 'È', 'Water trough', null, false, '#8a6f4a', 'Farm & village', 'table', '#4f8fae'],
    ['beehives', 'É', 'Beehives', null, false, '#6f8a45', 'Farm & village', 'barrels', '#e0b040'],
    ['stonewall', 'Ê', 'Low stone wall', 2, false, '#6f8a45', 'Farm & village', 'fence', '#8a847a'],
    ['cottage', 'Ë', 'Cottage (thatch)', null, true, '#8a6f4a', 'Farm & village', 'houses', '#d8c48a'],
    ['barn', 'Ì', 'Barn', null, true, '#8a6f4a', 'Farm & village', 'houses', '#9a3a2a'],
    ['windmill', 'Í', 'Windmill', null, true, '#8a6f4a', 'Farm & village', 'tower', '#e8dcc0'],
    ['tent', 'Î', 'Tent', null, true, '#6f8a45', 'Farm & village', 'tents', '#c8b890'],
    ['signpost', 'Ï', 'Signpost', 1, false, '#8a6f4a', 'Farm & village', 'fence', '#7a5230'],
    ['orchard', 'Ð', 'Fruit tree', null, true, '#3a6a32', 'Nature', 'trees', '#c0392b'],
    ['birch', 'Ñ', 'Birch', null, true, '#5a7a3a', 'Nature', 'trees', '#e8e4d8'],
    ['deadtree', 'Ò', 'Dead tree', null, false, '#6a5a42', 'Nature', 'deadwood', '#4a3a2a'],
    ['log', 'Ó', 'Fallen log', 2, false, '#6f8a45', 'Nature', 'stump', '#6a4a2a'],
    ['rocks', 'Ô', 'Scattered stones', 1, false, '#7c7166', 'Rock & cave', 'dots', '#9a948a'],
    ['townhouse', 'Õ', 'Townhouse (stone)', null, true, '#8a8580', 'Town & city', 'city', '#9a3a2a'],
    ['timberhouse', 'Ö', 'Half-timbered house', null, true, '#8a8580', 'Town & city', 'houses', '#5a3a22'],
    ['shop', 'Ø', 'Shop front', null, true, '#8a8580', 'Town & city', 'houses', '#2d4f8f'],
    ['citywall', 'Ù', 'City wall', null, true, '#6a645c', 'Town & city', 'castle', '#8a847a'],
    ['tower', 'Ú', 'Round tower', null, true, '#6a645c', 'Town & city', 'tower', '#8a847a'],
    ['gate', 'Û', 'Gatehouse (open)', 1, false, '#8a8580', 'Town & city', 'door', '#6a645c'],
    ['stall', 'Ü', 'Market stall', null, false, '#8a8580', 'Town & city', 'tents', '#c0392b'],
    ['fountain', 'Ý', 'Fountain', null, false, '#8a8580', 'Town & city', 'shrine', '#6fb1e0'],
    ['lamppost', 'Þ', 'Street lamp', null, false, '#8a8580', 'Town & city', 'brazier', '#ffcf6b', 15],
    ['bench', 'ß', 'Bench', 2, false, '#8a8580', 'Town & city', 'table', '#7a5230'],
    ['planter', 'à', 'Flower planter', 2, false, '#8a8580', 'Town & city', 'bush', '#e070a0'],
    ['canalwater', 'á', 'Canal', null, false, '#2f5f7a', 'Town & city', 'waves', '#5a5550'],
    ['grate', 'â', 'Sewer grate', 1, false, '#6a645c', 'Town & city', 'cobbles', '#2a2622'],
    ['banner', 'ã', 'Banner pole', null, false, '#8a8580', 'Town & city', 'pillar', '#b3261e'],
    ['pier', 'ä', 'Pier', 1, false, '#7a5a3a', 'Water', 'bridge', '#24577a'],
    ['counter', 'å', 'Bar counter', null, false, '#8a5f36', 'Furniture & props', 'table', '#5a3a22'],
    ['bookshelf', 'æ', 'Bookshelf', null, true, '#8a5f36', 'Furniture & props', 'crates', '#7a2a2a'],
    ['chest', 'ç', 'Chest', null, false, '#8a5f36', 'Furniture & props', 'crates', '#d8b25a'],
    ['hearth', 'è', 'Fireplace', null, true, '#8d8a83', 'Furniture & props', 'fire', '#ff9a3a', 20],
    ['forge', 'é', 'Forge & anvil', null, false, '#5a544c', 'Furniture & props', 'brazier', '#ff9a3a', 10],
    ['weaponrack', 'ê', 'Weapon rack', null, false, '#8a5f36', 'Furniture & props', 'fence', '#c8ccd2'],
    ['throne', 'ë', 'Throne', null, false, '#7a2a2a', 'Furniture & props', 'statue', '#d8b25a'],
    ['sarcophagus', 'ì', 'Sarcophagus', null, false, '#5a544c', 'Furniture & props', 'altar', '#a8a090'],
    ['bones', 'í', 'Bones & skulls', 1, false, '#5a544c', 'Hazards', 'dots', '#e8dcc0'],
    ['cage', 'î', 'Cage', null, false, '#5a544c', 'Furniture & props', 'fence', '#3a3632'],
    ['gravestone', 'ï', 'Gravestones', 2, false, '#5f7a45', 'Farm & village', 'statue', '#9a948a'],
    ['urns', 'ð', 'Urns & pottery', null, false, '#8a8580', 'Furniture & props', 'barrels', '#b87333'],
    ['crystals', 'ñ', 'Crystal cluster', null, false, '#4a4a5a', 'Rock & cave', 'crystals', '#a0d8ff', 10],
    ['boat', 'ò', 'Rowing boat', 2, false, '#24577a', 'Water', 'bridge', '#7a5230'],
    ['ruinwall', 'ó', 'Broken wall', 2, false, '#7c7166', 'Structures', 'rockwall', '#8a847a'],
    ['bedroll', 'ô', 'Bedroll', 1, false, '#6f8a45', 'Farm & village', 'tents', '#5c7a2a'],
    ['lilies', 'õ', 'Lily pond', 2, false, '#4f8fae', 'Water', 'reeds', '#e070a0'],
    ['shrine', 'ö', 'Wayside shrine', null, false, '#6f8a45', 'Structures', 'shrine', '#d8b25a'],
    ['totem', 'ø', 'Tribal totem', null, false, '#8a6f4a', 'Structures', 'statue', '#b3261e'],
    ['dummy', 'ù', 'Training dummy', null, false, '#8a6f4a', 'Farm & village', 'statue', '#c8b890'],
    ['ladder', 'ú', 'Ladder', 1, false, '#8a8580', 'Structures', 'stairs', '#7a5230', undefined, 'Climb up or down one level at no extra cost.'],
  ] as Def[]).map(make),
  // APEX 3.2 – 72 more (tiles32.ts); APEX 3.3 – 130 more (tiles33.ts)
  ...[...TILES32, ...TILES33, ...TILES35, ...TILES36, ...TILES43].map((d, i) => make([d[0], code32(i), d[1], d[2], d[3], d[4], d[5], d[6] as TileStyle, d[7], d[8], d[9]])),
].map((t) => (REGROUP[t.id] ? { ...t, group: REGROUP[t.id] } : t));
export const TILESETS: Record<TileSet, TileDef[]> = { region: REGION_TILES, battle: BATTLE_TILES };
const BY_CODE: Record<TileSet, Map<string, TileDef>> = { region: new Map(REGION_TILES.map((t) => [t.code, t])), battle: new Map(BATTLE_TILES.map((t) => [t.code, t])) };
const BY_ID: Record<TileSet, Map<string, TileDef>> = { region: new Map(REGION_TILES.map((t) => [t.id, t])), battle: new Map(BATTLE_TILES.map((t) => [t.id, t])) };
export const tileDef = (set: TileSet, id: string): TileDef | undefined => BY_ID[set].get(id);

/** The parts of a scene map the hex rules need. */
export type HexMapLike = Pick<SceneMap, 'width' | 'height' | 'hex' | 'unitsPerCell'>;

export interface HexSceneData {
  radius: number;
  /** One code per hex (see TILESETS). '.' = no hex. */
  terrain: string;
  /** Tile set; absent = region (Arena terrain). */
  set?: 'battle';
  /**
   * APEX 1.8 – ground height per hex in 5-ft levels, one code per hex like `terrain` ('0'–'9', 'a'–'z' = 0–35).
   * Absent = flat (every older map). Steps of one level are stairs (climbing up costs extra), two or more are cliffs.
   */
  heights?: string;
  /**
   * APEX 2.5 – finer ground: 0–4 extra feet on top of the hex's level, one digit per hex ('0'–'4'). Absent = whole
   * levels only. Slopes of a few feet are walked freely, 3–5 ft up counts as climbing, more than 5 ft is a cliff.
   */
  fine?: string;
  /** APEX 3.7 – which way things look, one character per hex: '.' = by itself, else twelfths of a turn ('0'–'9', 'a', 'b'). */
  turns?: string;
  /** APEX 3.7 – upper floors, first floor first: like `terrain`, '.' = no floor there (storeys.ts). */
  upper?: string[];
  /** Only in what a player receives: how many upper floors stand on a hex, one digit each. */
  tall?: string;
}
export const MAX_LEVEL = 35;
const LEVEL_CODES = '0123456789abcdefghijklmnopqrstuvwxyz';
export const levelCode = (n: number) => LEVEL_CODES[Math.max(0, Math.min(MAX_LEVEL, Math.round(n)))];
export const levelOf = (c: string | undefined) => Math.max(0, LEVEL_CODES.indexOf(c ?? '0'));
/** Ground height (levels of 5 ft) per hex; 0 everywhere on flat maps. */
export function heightLookup(map: Pick<SceneMap, 'hex'>): (k: HexKey) => number {
  const data = map.hex;
  if (!data?.heights) return () => 0;
  const index = new Map(hexesInRange(ORIGIN, data.radius).map((h, i) => [hexKey(h), i]));
  const hs = data.heights, fine = data.fine;
  return (k) => { const i = index.get(k); return i === undefined ? 0 : levelOf(hs[i]) + (fine ? Number(fine[i] ?? 0) / 5 : 0); };
}
/**
 * APEX 2.5 – smooths a map's slopes with 1-ft steps: each hex leans towards the mean of its walkable neighbours (at
 * most ±2 ft from its level), so ramps replace 5-ft stairs. Cliffs stay cliffs, walkable steps stay walkable,
 * water and buildings stay level.
 */
export function smoothHeights(data: HexSceneData): HexSceneData {
  if (!data.heights) return data;
  const all = hexesInRange(ORIGIN, data.radius);
  const tiles = decodeTiles(data);
  const base = new Map(all.map((h, i) => [hexKey(h), levelOf(data.heights![i])]));
  const flat = (k: HexKey) => { const t = tiles.get(k); return !t || WATERY.test(t.id) || BUILDING.test(t.id) || t.id === 'wall' || t.id === 'cavewall' || t.id === 'pit'; };
  const t = new Map(base);
  const near = (h: Axial) => neighbors(h).map(hexKey).filter((n) => base.has(n) && Math.abs(base.get(n)! - base.get(hexKey(h))!) <= 1);
  for (let pass = 0; pass < 3; pass++) {
    const next = new Map(t);
    for (const h of all) {
      const k = hexKey(h);
      if (flat(k)) continue;
      const ns = near(h);
      if (!ns.length) continue;
      const mean = ns.reduce((s, n) => s + t.get(n)!, t.get(k)!) / (ns.length + 1);
      next.set(k, Math.max(base.get(k)! - 0.4, Math.min(base.get(k)! + 0.4, mean)));
    }
    for (const [k, v] of next) t.set(k, v);
  }
  // keep the classes: a walkable step must stay walkable (≤ 1 level), a cliff stays a cliff (> 1 level)
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (const h of all) {
      const k = hexKey(h);
      for (const n of neighbors(h).map(hexKey).filter((x) => base.has(x))) {
        const was = Math.abs(base.get(k)! - base.get(n)!), now = Math.abs(t.get(k)! - t.get(n)!);
        if ((was <= 1 && now > 1 + 1e-9) || (was > 1 && now <= 1 + 1e-9)) { t.set(k, base.get(k)!); t.set(n, base.get(n)!); changed = true; }
      }
    }
    if (!changed) break;
  }
  // encode: whole level + 0–4 ft (quantised to 1 ft)
  const heights: string[] = [], fine: string[] = [];
  for (const h of all) {
    const ft = Math.max(0, Math.round(t.get(hexKey(h))! * 5));
    heights.push(levelCode(Math.floor(ft / 5))); fine.push(String(ft % 5));
  }
  const f = fine.join('');
  return { ...data, heights: heights.join(''), ...(/^0+$/.test(f) ? {} : { fine: f }) };
}
/** Raises / lowers / sets the ground of single hexes (editor height brush). */
export function setHeights(data: HexSceneData, keys: HexKey[], level: (current: number) => number): HexSceneData {
  const n = data.terrain.length;
  const chars = (data.heights ?? '0'.repeat(n)).split('');
  const index = new Map(hexesInRange(ORIGIN, data.radius).map((h, i) => [hexKey(h), i]));
  const fine = data.fine ? data.fine.split('') : null;
  for (const k of keys) { const i = index.get(k); if (i !== undefined) { chars[i] = levelCode(level(levelOf(chars[i]))); if (fine) fine[i] = '0'; } }
  const heights = chars.join('');
  const { fine: _f, ...rest } = data; void _f;
  if (/^0+$/.test(heights)) { const { heights: _drop, ...flat } = rest; void _drop; return flat; }
  const f = fine?.join('');
  return { ...rest, heights, ...(f && !/^0+$/.test(f) ? { fine: f } : {}) };
}
export const tileSetOf = (data: Pick<HexSceneData, 'set'> | undefined): TileSet => (data?.set === 'battle' ? 'battle' : 'region');

export function validHexData(v: unknown): v is HexSceneData {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const h = v as HexSceneData;
  if (h.set !== undefined && h.set !== 'battle') return false;
  const codes = [...BY_CODE[tileSetOf(h)].keys()].map((c) => c.replace(/[\\\]^-]/g, '\\$&')).join('');
  if (h.heights !== undefined && (typeof h.heights !== 'string' || h.heights.length !== h.terrain.length || !/^[0-9a-z]+$/.test(h.heights))) return false;
  if (h.fine !== undefined && (typeof h.fine !== 'string' || !h.heights || h.fine.length !== h.terrain.length || !/^[0-4]+$/.test(h.fine))) return false;
  if (h.turns !== undefined && (typeof h.turns !== 'string' || h.turns.length !== h.terrain.length || !/^[0-9ab.]+$/.test(h.turns))) return false;
  if (h.upper !== undefined && (!Array.isArray(h.upper) || !h.upper.length || h.upper.length > 4 || h.upper.some((u) => typeof u !== 'string' || u.length !== h.terrain.length || !new RegExp(`^[${codes}.]+$`).test(u)))) return false;
  return Number.isInteger(h.radius) && h.radius >= MIN_HEX_RADIUS && h.radius <= MAX_HEX_RADIUS && typeof h.terrain === 'string' && h.terrain.length === hexCount(h.radius) && new RegExp(`^[${codes}.]+$`).test(h.terrain);
}

/** Pixel size of a hex scene: the whole hexagon plus a two-hex margin. */
export function hexSceneSize(radius: number): { width: number; height: number } {
  const s = SCENE_HEX_SIZE;
  return { width: Math.ceil(2 * (SQRT3 * s * (radius + 0.5) + 2 * s)), height: Math.ceil(2 * ((1.5 * radius + 1) * s + 2 * s)) };
}

const origin = (map: Pick<SceneMap, 'width' | 'height'>) => ({ x: map.width / 2, y: map.height / 2 });
/** Scene pixel → hex. */
export function hexAt(map: Pick<SceneMap, 'width' | 'height'>, p: { x: number; y: number }): Axial {
  const o = origin(map);
  return fromPixel(p.x - o.x, p.y - o.y, SCENE_HEX_SIZE);
}
/** Hex → scene pixel (hex centre). */
export function hexCentre(map: Pick<SceneMap, 'width' | 'height'>, h: Axial): { x: number; y: number } {
  const o = origin(map);
  const c = toPixel(h, SCENE_HEX_SIZE);
  return { x: Math.round((o.x + c.x) * 1000) / 1000, y: Math.round((o.y + c.y) * 1000) / 1000 };
}

/** Hex → tile definition. */
export function decodeTiles(data: HexSceneData): Map<HexKey, TileDef> {
  const set = BY_CODE[tileSetOf(data)];
  const out = new Map<HexKey, TileDef>();
  hexesInRange(ORIGIN, data.radius).forEach((h, i) => {
    const t = set.get(data.terrain[i]);
    if (t) out.set(hexKey(h), t);
  });
  return out;
}
/** The newest maps, decoded: the same ground is asked for many times per action. Only for reading – nobody gets hold of the map itself. */
const DECODED = new Map<string, Map<HexKey, TileDef>>();
function tilesToRead(data: HexSceneData): ReadonlyMap<HexKey, TileDef> {
  const key = `${tileSetOf(data)}:${data.radius}:${data.terrain}`; let t = DECODED.get(key);
  if (t) DECODED.delete(key); else t = decodeTiles(data);
  DECODED.set(key, t); if (DECODED.size > 48) DECODED.delete(DECODED.keys().next().value!); return t;
}
/** Region maps: hex → Arena terrain type. */
export function decodeTerrain(data: HexSceneData): Map<HexKey, TileId> {
  return new Map([...decodeTiles(data)].map(([k, t]) => [k, t.id]));
}
export function encodeTiles(radius: number, set: TileSet, tileOf: (h: Axial) => TileId | null): HexSceneData {
  const byId = BY_ID[set];
  const terrain = hexesInRange(ORIGIN, radius).map((h) => { const t = tileOf(h); return (t && byId.get(t)?.code) || '.'; }).join('');
  return set === 'battle' ? { radius, terrain, set: 'battle' } : { radius, terrain };
}
export function encodeTerrain(radius: number, terrainOf: (h: Axial) => TerrainType | null): HexSceneData {
  return encodeTiles(radius, 'region', terrainOf);
}
/** Sets the tile of single hexes (editor brush). Hexes outside the radius are ignored. */
export function paintHexes(data: HexSceneData, keys: HexKey[], tile: TileId | null): HexSceneData {
  const code = tile ? BY_ID[tileSetOf(data)].get(tile)?.code : '.';
  if (!code) return data;
  const index = new Map(hexesInRange(ORIGIN, data.radius).map((h, i) => [hexKey(h), i]));
  const chars = data.terrain.split('');
  for (const k of keys) { const i = index.get(k); if (i !== undefined) chars[i] = code; }
  // what was turned by hand is gone with the thing that stood there
  const turns = data.turns ? data.turns.split('') : null; if (turns) for (const k of keys) { const i = index.get(k); if (i !== undefined && chars[i] !== data.terrain[i]) turns[i] = '.'; }
  return withTurns({ ...data, terrain: chars.join('') }, turns);
}
function withTurns(data: HexSceneData, turns: string[] | null): HexSceneData { const { turns: _t, ...rest } = data; void _t; return turns && turns.some((c) => c !== '.') ? { ...rest, turns: turns.join('') } : rest; }
/** APEX 3.7 – turns the thing on a hex: `by` twelfths of a full turn further, null = let it look where it wants. */
export function turnThing(data: HexSceneData, k: HexKey, by: number | null, now = 0): HexSceneData {
  const i = hexesInRange(ORIGIN, data.radius).findIndex((h) => hexKey(h) === k); if (i < 0) return data;
  const turns = (data.turns ?? '.'.repeat(data.terrain.length)).split(''), cur = turns[i] === '.' ? Math.round(now) : parseInt(turns[i], 12);
  turns[i] = by === null ? '.' : ((((cur + by) % 12) + 12) % 12).toString(12); return withTurns(data, turns);
}
/** Turns set by hand: hex → angle about the vertical. */
export function turnsOf(data: HexSceneData | undefined): Map<HexKey, number> {
  const out = new Map<HexKey, number>(); if (data?.turns) hexesInRange(ORIGIN, data.radius).forEach((h, i) => { const c = data.turns![i]; if (c && c !== '.') out.set(hexKey(h), parseInt(c, 12) * Math.PI / 6); }); return out;
}
/** The turns of a map carried over to data of another size. */
export function carryTurns(from: HexSceneData, to: HexSceneData): HexSceneData {
  if (!from.turns) return to; const by = new Map(hexesInRange(ORIGIN, from.radius).map((h, i) => [hexKey(h), from.turns![i]])); return withTurns(to, hexesInRange(ORIGIN, to.radius).map((h) => by.get(hexKey(h)) ?? '.'));
}

/** Deterministic relief for the Arena painter (the Arena stores elevation; scenes derive it). */
export function sceneElevation(h: Axial, terrain: TerrainType): number {
  const base = { water: 0.08, river: 0.15, road: 0.3, plains: 0.32, ruins: 0.36, magic: 0.4, forest: 0.42, hills: 0.62, mountain: 0.85 }[terrain];
  return Math.max(0, Math.min(1, base + (hash2(h.q, h.r, 977) - 0.5) * 0.08));
}

// ---------------------------------------------------------------- creation

export type HexPreset = 'blank' | 'wilderness' | 'forest' | 'river' | 'ruins' | 'dungeon' | 'camp' | 'cave' | 'highlands' | 'village' | 'swamp' | 'temple' | 'chasm' | 'desert' | 'winter'
  | 'farmstead' | 'hamlet' | 'orchard' | 'graveyard' | 'manor' | 'market' | 'streets' | 'docks' | 'citygate' | 'tavern' | 'crypt'
  | 'bridge' | 'gorge' | 'tradingpost' | 'crossroads' | 'watchtower' | 'mine' | 'battlefield' | 'stonecircle' | 'shipwreck' | 'lavafield' | 'waterfall' | 'caravan' | 'lakeshore' | 'spiderlair' | Layout32 | Layout35;
export const PRESETS: Record<TileSet, Array<{ id: HexPreset; label: string }>> = {
  region: [
    { id: 'wilderness', label: 'Wilderness (Arena generator)' },
    { id: 'forest', label: 'Forested region' },
    { id: 'river', label: 'River valley with ford' },
    { id: 'ruins', label: 'Ruined district' },
    { id: 'blank', label: 'Open grassland' },
  ],
  battle: [
    { id: 'forest', label: 'Forest clearing' },
    { id: 'river', label: 'Stream with ford' },
    { id: 'ruins', label: 'Ruined building' },
    { id: 'dungeon', label: 'Dungeon rooms & corridors' },
    { id: 'camp', label: 'Bandit camp (palisade, campfire, tents)' },
    { id: 'cave', label: 'Cave with stalagmites, fungi and pits' },
    { id: 'highlands', label: 'Highland pass (plateaus, stairs, cliffs)' },
    { id: 'village', label: 'Village square (houses, fences, well)' },
    { id: 'swamp', label: 'Swamp (bog, reeds, dead trees)' },
    { id: 'temple', label: 'Temple ruin (pillars, raised altar)' },
    { id: 'chasm', label: 'Chasm with a bridge' },
    { id: 'desert', label: 'Desert oasis (dunes, palms, water)' },
    { id: 'winter', label: 'Winter forest with a frozen lake' },
    // APEX 2.1 – rural and city layouts
    { id: 'farmstead', label: 'Rural · Farmstead (fields, barn, haystacks)' },
    { id: 'hamlet', label: 'Rural · Hamlet at a crossroads' },
    { id: 'orchard', label: 'Rural · Walled orchard with beehives' },
    { id: 'graveyard', label: 'Rural · Graveyard with a chapel' },
    { id: 'manor', label: 'Rural · Manor house and garden' },
    { id: 'market', label: 'City · Market square with fountain' },
    { id: 'streets', label: 'City · Streets, alleys and a canal' },
    { id: 'docks', label: 'City · Harbour docks and piers' },
    { id: 'citygate', label: 'City · City wall, towers and gate' },
    { id: 'tavern', label: 'Interior · Tavern (taproom, hearth, rooms)' },
    { id: 'crypt', label: 'Interior · Crypt (sarcophagi, bones, cages)' },
    // APEX 2.7 – encounter sites
    { id: 'bridge', label: 'Site · Stone bridge over a river' },
    { id: 'gorge', label: 'Site · Gorge between cliffs (rockfall, a way up)' },
    { id: 'tradingpost', label: 'Site · Abandoned trading post' },
    { id: 'crossroads', label: 'Site · Crossroads with a wayside shrine' },
    { id: 'watchtower', label: 'Site · Ruined watchtower on a hill' },
    { id: 'mine', label: 'Site · Mine entrance in a rock face' },
    { id: 'battlefield', label: 'Site · Old battlefield (trenches, stakes, bones)' },
    { id: 'stonecircle', label: 'Site · Standing stones on a mound' },
    { id: 'shipwreck', label: 'Site · Shipwreck on a beach' },
    { id: 'lavafield', label: 'Site · Lava field with basalt paths' },
    { id: 'waterfall', label: 'Site · Waterfall, pool and stream' },
    { id: 'caravan', label: 'Site · Ambushed caravan on a forest road' },
    { id: 'lakeshore', label: 'Site · Lake shore with a pier and a hut' },
    { id: 'spiderlair', label: 'Site · Webbed hollow (spider lair)' },
    ...LAYOUTS35,
    ...LAYOUTS32,
    { id: 'blank', label: 'Open field' },
  ],
};
export const HEX_PRESETS = PRESETS.region;

/** Region terrain with the Arena generator, shaped for the preset. Same seed → same map. */
export function generateHexScene(preset: HexPreset, radius: number, seed: number): HexSceneData {
  const r = clampRadius(radius);
  if (preset === 'blank' || preset === 'dungeon') return encodeTerrain(r, (h) => (valueNoise(h.q / 5, h.r / 5, seed) > 0.78 ? 'hills' : 'plains'));
  const arena = generateArena({ radius: r, seed, landmarkRadius: 0 });
  const base = (h: Axial): TerrainType => arena[hexKey(h)]?.terrain ?? 'plains';
  return encodeTerrain(r, (h) => {
    const n = valueNoise(h.q / 4 + 11, h.r / 4 - 7, seed);
    const d = distance(h, ORIGIN);
    switch (preset) {
      case 'wilderness':
        return base(h);
      case 'forest':
        if (d <= Math.max(1, Math.round(r / 4))) return n > 0.8 ? 'hills' : 'plains';
        return n > 0.32 ? 'forest' : n > 0.2 ? 'plains' : 'hills';
      case 'river': {
        if (riverRow(h, seed)) return Math.abs(h.q) <= 1 ? 'road' : 'river';
        if (h.q === 0 || h.q === -1) return Math.abs(h.r) <= 2 ? 'road' : n > 0.55 ? 'forest' : 'plains';
        return n > 0.6 ? 'forest' : n > 0.48 ? 'hills' : 'plains';
      }
      case 'ruins':
        if (d <= Math.max(2, Math.round(r / 3))) return n > 0.42 ? 'ruins' : n > 0.3 ? 'road' : 'plains';
        return n > 0.66 ? 'forest' : n > 0.55 ? 'hills' : 'plains';
      default:
        return base(h);
    }
  });
}

const riverRow = (h: Axial, seed: number) => h.r + Math.round(h.q / 2) - Math.round(Math.sin((h.q + (seed % 7)) / 3) * 1.5);

/** 5-foot battle tiles. Same seed → same map. */
/** A battle map for a preset (APEX 2.3: with the layout's default relief, unless the layout sets its own heights). */
export function generateBattleScene(preset: HexPreset, radius: number, seed: number): HexSceneData {
  const data = generateBattleSceneFlat(preset, radius, seed);
  const rel = LAYOUT_RELIEF[preset];
  return rel && !data.heights ? applyRelief(data, rel[0], rel[1], seed) : data;
}
function generateBattleSceneFlat(preset: HexPreset, radius: number, seed: number): HexSceneData {
  const r = clampRadius(radius);
  const rnd = (h: Axial, salt: number) => hash2(h.q * 7 + salt, h.r * 13 - salt, seed);
  const ground = (h: Axial): BattleTile => (valueNoise(h.q / 3 + 5, h.r / 3, seed) > 0.72 ? 'dirt' : 'grass');
  if (preset === 'dungeon') {
    const rooms: Array<{ c: Axial; r: number }> = [{ c: ORIGIN, r: 2 }];
    for (let i = 0; i < 8; i++) {
      const c = { q: Math.round((hash2(i, 1, seed) - 0.5) * 2 * (r - 3)), r: Math.round((hash2(i, 2, seed) - 0.5) * 2 * (r - 3)) };
      if (distance(c, ORIGIN) <= r - 3) rooms.push({ c, r: 1 + Math.floor(hash2(i, 3, seed) * 2.5) });
    }
    const floor = new Set<HexKey>();
    for (const room of rooms) for (const h of hexesInRange(room.c, room.r)) floor.add(hexKey(h));
    for (let i = 1; i < rooms.length; i++) for (const h of hexLine(rooms[i - 1].c, rooms[i].c)) floor.add(hexKey(h));
    return encodeTiles(r, 'battle', (h) => (floor.has(hexKey(h)) ? (rnd(h, 4) > 0.93 ? 'rubble' : 'stone') : 'wall'));
  }
  if (preset === 'ruins') {
    const half = Math.max(2, Math.round(r / 2.5));
    return encodeTiles(r, 'battle', (h) => {
      const d = distance(h, ORIGIN);
      if (d === half) return rnd(h, 1) > 0.78 ? 'rubble' : h.q === 0 || h.r === 0 ? 'stone' : 'wall';
      if (d < half) return rnd(h, 2) > 0.85 ? 'rubble' : d === 1 && rnd(h, 3) > 0.6 ? 'wall' : 'stone';
      if (rnd(h, 5) > 0.95) return 'boulder';
      return rnd(h, 6) > 0.9 ? 'undergrowth' : ground(h);
    });
  }
  if (preset === 'river') {
    return encodeTiles(r, 'battle', (h) => {
      const row = riverRow(h, seed);
      if (Math.abs(h.q) <= 1 && Math.abs(row) <= 1) return row === 0 ? 'shallow' : 'stone';
      if (row === 0) return 'deep';
      if (Math.abs(row) === 1) return 'shallow';
      if (rnd(h, 7) > 0.9) return 'tree';
      return rnd(h, 8) > 0.85 ? 'undergrowth' : ground(h);
    });
  }
  if (preset === 'forest') {
    const clearing = Math.max(1, Math.round(r / 3));
    return encodeTiles(r, 'battle', (h) => {
      const d = distance(h, ORIGIN);
      if (d <= clearing) return rnd(h, 9) > 0.9 ? 'undergrowth' : 'grass';
      const dense = valueNoise(h.q / 4, h.r / 4 + 3, seed);
      const roll = rnd(h, 10);
      if (roll < 0.18 + dense * 0.25) return 'tree';
      if (roll < 0.45 + dense * 0.2) return 'undergrowth';
      if (roll > 0.97) return 'boulder';
      return ground(h);
    });
  }
  const more = layout35(preset, r, seed, { encode: (fn) => encodeTiles(r, 'battle', fn), levels: withLevels, noise: valueNoise, hash: hash2, line: hexLine }) ?? layout32(preset, r, seed, { encode: (fn) => encodeTiles(r, 'battle', fn), levels: withLevels, noise: valueNoise, hash: hash2, line: hexLine });
  if (more) return more;
  const settled = settlementScene(preset, r, seed, rnd, ground);
  if (settled) return settled;
  const themed = themedBattleScene(preset, r, seed, rnd, ground);
  if (themed) return themed;
  const site = siteScene(preset, r, seed, rnd, ground);
  if (site) return site;
  return encodeTiles(r, 'battle', (h) => (rnd(h, 11) > 0.97 ? 'boulder' : rnd(h, 12) > 0.93 ? 'undergrowth' : ground(h)));
}

/** Ground heights (5-ft levels) for a generated map. */
function withLevels(data: HexSceneData, level: (h: Axial) => number): HexSceneData {
  const heights = hexesInRange(ORIGIN, data.radius).map((h) => levelCode(level(h))).join('');
  const { fine: _f, ...rest } = data; void _f;
  return /^0+$/.test(heights) ? rest : { ...rest, heights };
}

/**
 * APEX 2.7 – encounter sites: places a random encounter happens at (a bridge, a gorge, an abandoned trading post …).
 * `row` runs north–south (0 = the middle band), `h.q` west–east. Same seed → same map.
 */
function siteScene(preset: HexPreset, r: number, seed: number, rnd: (h: Axial, salt: number) => number, ground: (h: Axial) => BattleTile): HexSceneData | null {
  const noise = (h: Axial, sx: number, salt = 0) => valueNoise(h.q / sx + salt, h.r / sx - salt, seed);
  const d0 = (h: Axial) => distance(h, ORIGIN);
  const row = (h: Axial) => h.r + Math.round(h.q / 2);
  const wild = (h: Axial, salt: number, trees = 0.9): TileId => { const x = rnd(h, salt); return x > trees ? sized(noise(h, 5, 3) > 0.5 ? 'pine' : 'tree', rnd(h, salt + 71)) : x > trees - 0.08 ? 'bush' : x > trees - 0.2 ? 'tallgrass' : x < 0.03 ? 'rocks' : ground(h); };
  switch (preset) {
    case 'bridge': {
      // a wide river from west to east, a stone bridge three hexes wide in the middle, a road over it
      const data = encodeTiles(r, 'battle', (h) => {
        const y = row(h) - Math.round(Math.sin((h.q + (seed % 5)) / 4) * 1), ay = Math.abs(y);
        if (Math.abs(h.q) <= 1 && ay <= 2) return h.q === 0 ? 'cobbles' : 'bridge';
        if (ay <= 1) return 'deep';
        if (ay === 2) return rnd(h, 2) > 0.8 ? 'lilies' : 'shallow';
        if (h.q === 0) return 'dirt';
        if (ay === 3 && Math.abs(h.q) === 2) return y < 0 ? 'lamppost' : 'signpost';
        if (ay === 3 && rnd(h, 3) > 0.85) return 'rocks';
        return wild(h, 4, 0.88);
      });
      return withLevels(data, (h) => { const ay = Math.abs(row(h) - Math.round(Math.sin((h.q + (seed % 5)) / 4) * 1)); return ay <= 2 && Math.abs(h.q) > 1 ? 0 : 1; });
    }
    case 'gorge': {
      // a narrow canyon floor between two rims; a rockfall half-way, stairs up the southern rim
      const fall = Math.round((hash2(1, 2, seed) - 0.5) * r);
      const up = -fall >= 0 ? Math.max(2, -fall) : Math.min(-2, -fall);
      const data = encodeTiles(r, 'battle', (h) => {
        const y = row(h), ay = Math.abs(y), roll = rnd(h, 5);
        if (ay <= 1) return Math.abs(h.q - fall) <= 1 && roll > 0.35 ? (roll > 0.75 ? 'boulder' : 'rubble') : roll > 0.9 ? 'rocks' : roll > 0.55 ? 'dirt' : 'stone';
        if (y >= 2 && y <= 3 && h.q === up) return 'stairs';
        if (ay === 2) return roll > 0.6 ? 'rocks' : 'stone';
        return roll > 0.9 ? 'pine' : roll > 0.84 ? 'boulder' : roll > 0.7 ? 'tallgrass' : ground(h);
      });
      return withLevels(data, (h) => { const y = row(h), ay = Math.abs(y); if (ay <= 1) return 0; if (h.q === up && y === 2) return 1; if (h.q === up && y === 3) return 2; return 3; });
    }
    case 'tradingpost': {
      // a palisade with gaps, a gate on the road, shop, stalls, carts, crates, a well – overgrown
      const ring = Math.max(3, Math.round(r * 0.5));
      const sx = Math.round((hash2(3, 4, seed) - 0.5) * 2) || 1;
      const shop = (h: Axial) => distance(h, { q: sx * 2, r: -1 }) <= 1 && h.r <= -1;
      return encodeTiles(r, 'battle', (h) => {
        const d = d0(h), roll = rnd(h, 6);
        if (row(h) === 0 && d >= ring - 0) return d === ring ? 'gate' : 'dirt';
        if (d === ring) return roll > 0.8 ? 'ruinwall' : roll > 0.68 ? 'rubble' : 'palisade';
        if (d < ring) {
          if (d === 0) return 'well';
          if (shop(h)) return 'shop';
          if (row(h) === 0) return 'dirt';
          if (d === 2 && roll > 0.72) return roll > 0.86 ? 'stall' : 'cart';
          if (d === ring - 1 && roll > 0.7) return roll > 0.9 ? 'barrels' : roll > 0.8 ? 'crates' : 'woodpile';
          return roll > 0.55 ? 'tallgrass' : roll > 0.45 ? 'bush' : roll > 0.25 ? 'dirt' : 'grass';
        }
        return wild(h, 7, 0.87);
      });
    }
    case 'crossroads': {
      // two roads crossing, a signpost, a wayside shrine, a broken cart, low field walls
      return encodeTiles(r, 'battle', (h) => {
        const y = row(h), roll = rnd(h, 8);
        if (h.q === 1 && y === -1) return 'signpost';
        if (h.q === -2 && y === -2) return 'shrine';
        if (h.q === 2 && y === 1) return 'cart';
        if (h.q === -2 && y === 2) return 'well';
        if (y === 0 || h.q === 0) return roll > 0.92 ? 'rocks' : 'dirt';
        if ((Math.abs(y) === 3 && Math.abs(h.q) > 3) || (Math.abs(h.q) === 3 && Math.abs(y) > 3)) return roll > 0.25 ? 'stonewall' : 'grass';
        if (Math.abs(y) > 3 && Math.abs(h.q) > 3) return h.q > 0 === y > 0 ? (roll > 0.5 ? 'wheat' : 'grass') : wild(h, 9, 0.8);
        return roll > 0.93 ? 'tree' : roll > 0.85 ? 'flowers' : ground(h);
      });
    }
    case 'watchtower': {
      // a hill with a ruined tower: broken wall ring, stairs up, an old campfire
      const data = encodeTiles(r, 'battle', (h) => {
        const d = d0(h), roll = rnd(h, 10);
        if (d === 0) return 'tower';
        if (d === 1) return h.q === 1 && h.r === 0 ? 'campfire' : roll > 0.7 ? 'rubble' : 'stone';
        if (d === 2) return row(h) === 2 && h.q === 0 ? 'stairs' : roll > 0.45 ? 'ruinwall' : roll > 0.3 ? 'rubble' : 'stone';
        if (d === 3) return h.q === 0 && h.r > 0 ? 'stairs' : roll > 0.85 ? 'boulder' : roll > 0.7 ? 'rocks' : 'grass';
        return wild(h, 11, 0.9);
      });
      return withLevels(data, (h) => { const d = d0(h); return d <= 2 ? 3 : d === 3 ? 2 : d === 4 ? 1 : 0; });
    }
    case 'mine': {
      // a rock face in the north with a tunnel, a cart track, crates, a tent and a forge outside
      const face = -Math.max(2, Math.round(r * 0.3));
      const data = encodeTiles(r, 'battle', (h) => {
        const y = row(h), roll = rnd(h, 12);
        if (y < face) return Math.abs(h.q) <= 1 ? (roll > 0.9 ? 'rubble' : 'cavefloor') : Math.abs(h.q) === 2 && y === face - 2 ? 'cavefloor' : 'cavewall';
        if (y === face) return Math.abs(h.q) <= 1 ? (h.q === 1 ? 'ladder' : 'cavefloor') : 'cavewall';
        if (h.q === 0) return y === face + 2 ? 'cart' : 'dirt';
        if (y === face + 1 && Math.abs(h.q) === 2) return 'lamppost';
        if (h.q === -3 && y === face + 2) return 'forge';
        if (h.q === 3 && y === face + 2) return 'tent';
        if (y <= face + 3 && roll > 0.8) return roll > 0.93 ? 'barrels' : roll > 0.86 ? 'crates' : 'woodpile';
        if (y <= face + 3) return roll > 0.4 ? 'dirt' : 'rocks';
        return wild(h, 13, 0.9);
      });
      return withLevels(data, (h) => { const y = row(h); return y <= face && Math.abs(h.q) > 1 ? 4 : 0; });
    }
    case 'battlefield': {
      // trenches of mud, broken stakes, bones, banners and racks, dead trees, a wrecked cart
      return encodeTiles(r, 'battle', (h) => {
        const y = row(h), roll = rnd(h, 14);
        const trench = Math.abs(y - Math.round(Math.sin(h.q / 2 + seed) * 1) - 3) === 0 || Math.abs(y + Math.round(Math.cos(h.q / 2.5 + seed) * 1) + 3) === 0;
        if (d0(h) === 0) return 'banner';
        if (trench) return roll > 0.85 ? 'palisade' : 'mud';
        if (roll > 0.955) return 'bones';
        if (roll > 0.93) return 'weaponrack';
        if (roll > 0.905) return 'deadtree';
        if (roll > 0.88) return 'rubble';
        if (roll < 0.012) return 'cart';
        if (roll < 0.03) return 'banner';
        return roll < 0.3 ? 'mud' : roll < 0.6 ? 'dirt' : 'grass';
      });
    }
    case 'stonecircle': {
      // a mound with a ring of standing stones, an altar on a magic circle in the middle
      const ring = Math.max(3, Math.round(r * 0.4));
      const data = encodeTiles(r, 'battle', (h) => {
        const d = d0(h), roll = rnd(h, 15);
        if (d === 0) return 'altar';
        if (d === 1) return 'circle';
        if (d === ring) return (h.q + h.r * 2 + ring * 4) % 2 === 0 ? 'pillar' : roll > 0.85 ? 'rubble' : 'grass';
        if (d < ring) return roll > 0.85 ? 'flowers' : roll > 0.75 ? 'mushrooms' : 'grass';
        return wild(h, 16, 0.9);
      });
      return withLevels(data, (h) => { const d = d0(h); return d <= ring - 2 ? 2 : d <= ring ? 1 : 0; });
    }
    case 'shipwreck': {
      // a beach: sea in the south, a wreck on the sand, cargo washed ashore, dunes with grass in the north
      const shore = Math.max(1, Math.round(r * 0.25));
      const wx = Math.round((hash2(5, 6, seed) - 0.5) * 3);
      return encodeTiles(r, 'battle', (h) => {
        const y = row(h) - Math.round(noise(h, 4, 5) * 1.5), roll = rnd(h, 17);
        const hull = distance(h, { q: wx, r: shore - Math.round(wx / 2) }) <= 1 || distance(h, { q: wx + 2, r: shore - Math.round((wx + 2) / 2) }) <= 1;
        if (hull) return roll > 0.75 ? 'crates' : roll > 0.55 ? 'log' : 'boat';
        if (y > shore + 2) return 'deep';
        if (y > shore) return 'shallow';
        if (y >= shore - 3) return roll > 0.93 ? 'barrels' : roll > 0.88 ? 'crates' : roll > 0.82 ? 'rocks' : roll > 0.78 ? 'log' : 'sand';
        return roll > 0.9 ? 'bush' : roll > 0.6 ? 'tallgrass' : roll > 0.3 ? 'sand' : 'grass';
      });
    }
    case 'lavafield': {
      // streams of lava between basalt; the middle and wide paths stay safe
      const data = encodeTiles(r, 'battle', (h) => {
        const n = noise(h, 3.2, 9), roll = rnd(h, 18), d = d0(h);
        if (d > 1 && Math.abs(n - 0.5) < 0.055) return 'lava';
        if (roll > 0.93) return 'boulder';
        if (roll > 0.86) return 'rubble';
        if (roll > 0.8) return 'rocks';
        return roll > 0.4 ? 'stone' : 'dirt';
      });
      return withLevels(data, (h) => (Math.abs(noise(h, 3.2, 9) - 0.5) < 0.055 && d0(h) > 1 ? 0 : noise(h, 3.2, 9) > 0.62 ? 1 : 0));
    }
    case 'waterfall': {
      // a cliff in the north with a fall into a pool; the stream runs south, a log lies across it
      const face = -Math.max(2, Math.round(r * 0.35));
      const pool = { q: 0, r: face + 2 };
      const data = encodeTiles(r, 'battle', (h) => {
        const y = row(h), roll = rnd(h, 19), dp = distance(h, pool);
        if (y <= face) return h.q === 0 ? 'deep' : roll > 0.85 ? 'pine' : roll > 0.7 ? 'rocks' : 'stone';
        if (dp <= 1) return 'deep';
        if (dp === 2) return roll > 0.75 ? 'rocks' : 'shallow';
        const sx = Math.round(Math.sin(y / 2 + seed) * 1.2);
        if (h.q === sx && y > face + 2) return y === face + 6 ? 'log' : 'shallow';
        if (Math.abs(h.q - sx) === 1 && y > face + 3 && roll > 0.6) return roll > 0.85 ? 'lilies' : 'rocks';
        return wild(h, 20, 0.86);
      });
      return withLevels(data, (h) => (row(h) <= face ? 4 : distance(h, pool) <= 2 ? 0 : 0));
    }
    case 'caravan': {
      // a forest road with three stopped carts, cargo on the ground, a log across the road, thick cover both sides
      return encodeTiles(r, 'battle', (h) => {
        const y = row(h) - Math.round(Math.sin(h.q / 4 + seed) * 1), roll = rnd(h, 21);
        if (y === 0 || y === 1) {
          if (y === 0 && (h.q === -3 || h.q === 0 || h.q === 3)) return 'cart';
          if (h.q === Math.min(r - 2, 6)) return 'log';
          return roll > 0.9 ? 'crates' : roll > 0.84 ? 'barrels' : 'dirt';
        }
        if (Math.abs(y) <= 2 || y === 3) return roll > 0.7 ? 'bush' : roll > 0.5 ? 'tallgrass' : roll > 0.44 ? 'stump' : ground(h);
        return wild(h, 22, 0.72);
      });
    }
    case 'lakeshore': {
      // a lake in the east, reeds along the shore, a pier with a boat, a fisher's hut and nets
      const data = encodeTiles(r, 'battle', (h) => {
        const x = h.q + Math.round(noise(h, 4, 7) * 2) - 1, roll = rnd(h, 23), y = row(h);
        if (y === 0 && h.q >= 1 && h.q <= 4) return 'pier';
        if (y === 1 && h.q === 4) return 'boat';
        if (h.q === -2 && y === -1) return 'cottage';
        if (h.q === -3 && y === 1) return 'tent';
        if (h.q === -1 && y === 1) return 'campfire';
        if (x > 3) return 'deep';
        if (x > 1) return roll > 0.7 ? 'lilies' : 'shallow';
        if (x === 1) return roll > 0.5 ? 'tallgrass' : 'sand';
        if (x >= -1 && roll > 0.88) return roll > 0.94 ? 'crates' : 'log';
        return wild(h, 24, 0.86);
      });
      return withLevels(data, (h) => (h.q + Math.round(noise(h, 4, 7) * 2) - 1 > 0 ? 0 : h.q < -3 ? 1 : 0));
    }
    case 'spiderlair': {
      // a dim hollow: webs between dead trees, bones of earlier prey, a burrow in the middle
      const data = encodeTiles(r, 'battle', (h) => {
        const d = d0(h), roll = rnd(h, 25), n = noise(h, 3, 11);
        if (d === 0) return 'pit';
        if (d <= 2) return roll > 0.6 ? 'web' : roll > 0.45 ? 'bones' : 'dirt';
        if (roll > 0.86 - n * 0.2) return n > 0.5 ? 'deadtree' : 'tree';
        if (roll > 0.62) return 'web';
        if (roll > 0.56) return 'bones';
        if (roll > 0.5) return 'mushrooms';
        return roll > 0.25 ? 'undergrowth' : 'dirt';
      });
      return withLevels(data, (h) => (d0(h) <= 2 ? 0 : d0(h) <= 4 ? 1 : 1 + Math.round(noise(h, 4, 2))));
    }
    default:
      return null;
  }
}

/**
 * APEX 2.0 scenario presets – themed battle maps with ground heights (same seed → same map).
 */
function themedBattleScene(preset: HexPreset, r: number, seed: number, rnd: (h: Axial, salt: number) => number, ground: (h: Axial) => BattleTile): HexSceneData | null {
  const noise = (h: Axial, sx: number, salt = 0) => valueNoise(h.q / sx + salt, h.r / sx - salt, seed);
  const d0 = (h: Axial) => distance(h, ORIGIN);
  switch (preset) {
    case 'camp': {
      // a palisade ring with two gates, a campfire in the middle, tents (crates, beds), barrels, braziers at the gates
      const ring = Math.max(3, Math.round(r * 0.55));
      return encodeTiles(r, 'battle', (h) => {
        const d = d0(h);
        if (d === 0) return 'campfire';
        if (d === ring) return Math.abs(h.r) <= 0 || (h.q === 0 && h.r !== 0 && Math.abs(h.r) === ring) ? 'dirt' : rnd(h, 1) > 0.94 ? 'rubble' : 'palisade';
        if (d === ring + 1 && (h.r === 0 || (h.q === 0 && Math.abs(h.r) === ring + 1))) return 'brazier';
        if (d < ring) {
          const roll = rnd(h, 2);
          if (d === 2 && roll > 0.55) return roll > 0.8 ? 'bed' : 'crates';
          if (d === ring - 1 && roll > 0.82) return roll > 0.92 ? 'barrels' : 'table';
          return roll > 0.7 ? 'dirt' : 'grass';
        }
        return rnd(h, 3) > 0.88 ? 'tree' : rnd(h, 4) > 0.85 ? 'undergrowth' : ground(h);
      });
    }
    case 'cave': {
      const data = encodeTiles(r, 'battle', (h) => {
        const n = noise(h, 3.2, 7), d = d0(h);
        if (d >= r - 1 || n < 0.32) return 'cavewall';
        const roll = rnd(h, 5);
        if (n > 0.8 && roll > 0.6) return 'pit';
        if (roll > 0.93) return 'stalagmite';
        if (roll > 0.88) return 'mushrooms';
        if (roll > 0.8) return 'rubble';
        return roll > 0.97 ? 'web' : 'cavefloor';
      });
      return withLevels(data, (h) => Math.round(noise(h, 5, 3) * 3));
    }
    case 'highlands': {
      // two plateaus (15 and 25 ft) linked by stairs, a path through the valley
      const a = { q: -Math.round(r / 2), r: Math.round(r / 4) }, b = { q: Math.round(r / 2), r: -Math.round(r / 3) };
      const level = (h: Axial) => { const da = distance(h, a), db = distance(h, b); return da <= 3 ? 3 : db <= 3 ? 5 : db === 4 ? 3 : 0; };
      const data = encodeTiles(r, 'battle', (h) => {
        const lv = level(h), roll = rnd(h, 6);
        if (Math.abs(h.r + Math.round(h.q / 3)) <= 0 && lv === 0) return 'dirt';
        if (lv > 0 && roll > 0.9) return 'boulder';
        if (lv === 0 && roll > 0.9) return 'pine';
        return roll > 0.75 ? 'tallgrass' : 'grass';
      });
      return withLevels(data, (h) => {
        const lv = level(h), da = distance(h, a), db = distance(h, b);
        // stairs: one hex of each plateau steps down
        if (da === 4 && h.q === a.q + 4 - Math.abs(h.r - a.r)) return 1;
        if (db === 5 && h.r === b.r) return 1;
        if (da === 3 && h.r === a.r && h.q > a.q) return 2;
        return lv;
      });
    }
    case 'village': {
      const houses: Axial[] = [];
      for (let i = 0; i < 6; i++) { const ang = (i / 6) * Math.PI * 2 + hash2(i, 7, seed); const dist = Math.round(r * 0.6); houses.push({ q: Math.round(Math.cos(ang) * dist), r: Math.round(Math.sin(ang) * dist - Math.cos(ang) * dist / 2) }); }
      return encodeTiles(r, 'battle', (h) => {
        const d = d0(h);
        if (d === 0) return 'pillar'; // the well
        if (d <= 2) return 'cobbles';
        for (const [i, c] of houses.entries()) {
          const dh = distance(h, c);
          if (dh === 0) return 'table';
          if (dh === 1) return h.q === c.q && h.r === c.r + 1 ? 'door' : i % 2 ? 'wall' : 'palisade';
        }
        const roll = rnd(h, 8);
        if (roll > 0.94) return 'barrels';
        if (roll > 0.9) return 'fence';
        if (roll > 0.86) return 'tree';
        return d <= 4 && roll > 0.4 ? 'dirt' : 'grass';
      });
    }
    case 'swamp': {
      return encodeTiles(r, 'battle', (h) => {
        const n = noise(h, 3, 11), roll = rnd(h, 9);
        if (n > 0.66) return roll > 0.85 ? 'deep' : 'swampwater';
        if (n > 0.55) return 'mud';
        if (roll > 0.9) return 'stump';
        if (roll > 0.84) return 'tree';
        if (roll > 0.7) return 'bush';
        return roll > 0.45 ? 'undergrowth' : 'grass';
      });
    }
    case 'temple': {
      // a marble hall with two rows of pillars, a raised dais (10 ft) with the altar and statues, stairs up
      const hall = Math.max(4, Math.round(r * 0.65));
      const data = encodeTiles(r, 'battle', (h) => {
        const d = d0(h);
        if (d > hall) return rnd(h, 10) > 0.8 ? 'rubble' : rnd(h, 11) > 0.85 ? 'tree' : ground(h);
        if (d === hall) return h.q === 0 && h.r > 0 ? 'stairs' : rnd(h, 12) > 0.72 ? 'rubble' : 'wall';
        if (h.r === -hall + 1 && h.q === 0) return 'altar';
        if (h.r === -hall + 1 && Math.abs(h.q) === 2) return 'statue';
        if (Math.abs(h.q) === 2 && h.r % 2 === 0 && h.r > -hall + 2) return 'pillar';
        if (h.q === 0 && h.r === -hall + 3) return 'stairs';
        return rnd(h, 13) > 0.92 ? 'rubble' : h.q === 0 ? 'carpet' : 'marble';
      });
      return withLevels(data, (h) => (d0(h) < hall && h.r <= -hall + 2 ? 2 : d0(h) < hall && h.r === -hall + 3 && h.q === 0 ? 1 : 0));
    }
    case 'chasm': {
      // a deep chasm across the map (pits), a wooden bridge in the middle, rocky high banks
      const data = encodeTiles(r, 'battle', (h) => {
        const row = Math.abs(h.r + Math.round(h.q / 2));
        if (row <= 1) return Math.abs(h.q) <= 0 ? 'bridge' : 'pit';
        const roll = rnd(h, 14);
        if (roll > 0.9) return 'boulder';
        if (roll > 0.82) return 'rubble';
        return roll > 0.5 ? 'dirt' : 'grass';
      });
      return withLevels(data, (h) => (Math.abs(h.r + Math.round(h.q / 2)) <= 1 && h.q !== 0 ? 0 : 4));
    }
    case 'desert': {
      const data = encodeTiles(r, 'battle', (h) => {
        const d = d0(h), roll = rnd(h, 15);
        if (d <= 1) return 'shallow';
        if (d === 2) return roll > 0.6 ? 'tree' : 'grass';
        if (roll > 0.95) return 'boulder';
        return roll > 0.9 ? 'rubble' : 'sand';
      });
      return withLevels(data, (h) => (d0(h) <= 2 ? 0 : Math.round(noise(h, 2.5, 5) * 2)));
    }
    case 'winter': {
      const data = encodeTiles(r, 'battle', (h) => {
        const n = noise(h, 3.5, 13), roll = rnd(h, 16);
        if (d0(h) <= Math.max(2, Math.round(r / 3))) return 'ice';
        if (roll > 0.8 - n * 0.25) return 'pine';
        if (roll > 0.94) return 'boulder';
        return 'snow';
      });
      return withLevels(data, (h) => (d0(h) <= Math.max(2, Math.round(r / 3)) ? 0 : Math.round(noise(h, 4, 9) * 2)));
    }
    default:
      return null;
  }
}

/** APEX 2.1 – rural and city layouts. Buildings are clusters of building hexes (each hex a wall block with a roof). */
function settlementScene(preset: HexPreset, r: number, seed: number, rnd: (h: Axial, salt: number) => number, ground: (h: Axial) => BattleTile): HexSceneData | null {
  const tiles = new Map<HexKey, TileId>();
  const levels = new Map<HexKey, number>();
  const inside = (h: Axial) => distance(h, ORIGIN) <= r;
  const set = (h: Axial, t: TileId, force = true) => { const k = hexKey(h); if (inside(h) && (force || !tiles.has(k))) tiles.set(k, t); };
  const free = (h: Axial) => inside(h) && !tiles.has(hexKey(h));
  const at = (i: number, salt: number) => hash2(i, salt, seed);
  const polar = (ang: number, dist: number): Axial => ({ q: Math.round(Math.cos(ang) * dist), r: Math.round(Math.sin(ang) * dist - (Math.cos(ang) * dist) / 2) });
  const blob = (c: Axial, rad: number, t: TileId) => { for (const h of hexesInRange(c, rad)) set(h, t); };
  /** A house of `size` hexes grown around c (compact, slightly irregular). */
  const house = (c: Axial, size: number, t: TileId, salt: number) => {
    const cells: Axial[] = [c];
    for (let i = 0; cells.length < size && i < 40; i++) { const from = cells[Math.floor(at(i, salt) * cells.length)]; const n = neighbors(from)[Math.floor(at(i, salt + 1) * 6)]; if (!cells.some((x) => x.q === n.q && x.r === n.r) && inside(n)) cells.push(n); }
    cells.forEach((h) => set(h, t));
    return cells;
  };
  const line = (a: Axial, b: Axial, t: TileId, force = true) => hexLine(a, b).forEach((h) => set(h, t, force));
  const ringAt = (c: Axial, rad: number) => hexesInRange(c, rad).filter((h) => distance(h, c) === rad);
  const scatter = (n: number, t: TileId, salt: number, ok: (h: Axial) => boolean = () => true) => {
    const all = hexesInRange(ORIGIN, r).filter((h) => free(h) && ok(h));
    for (let i = 0; i < n && all.length; i++) { const j = Math.floor(at(i, salt) * all.length); set(all[j], t); all.splice(j, 1); }
  };
  const fill = (fn: (h: Axial) => TileId) => encodeTiles(r, 'battle', (h) => tiles.get(hexKey(h)) ?? fn(h));
  const withLv = (data: HexSceneData) => (levels.size ? withLevels(data, (h) => levels.get(hexKey(h)) ?? 0) : data);
  const lawn = (h: Axial): TileId => (rnd(h, 41) > 0.93 ? 'flowers' : rnd(h, 42) > 0.88 ? 'tallgrass' : ground(h));
  switch (preset) {
    case 'farmstead': {
      const home = polar(at(1, 1) * 6.28, Math.round(r * 0.35)), barnAt = polar(at(1, 1) * 6.28 + 2.2, Math.round(r * 0.4));
      house(home, 4, 'cottage', 10); house(barnAt, 5, 'barn', 20);
      line(home, barnAt, 'dirt', false); line(home, polar(at(2, 2) * 6.28, r), 'dirt', false);
      // fields: two fenced plots of wheat and vegetables
      const fieldA = polar(at(1, 1) * 6.28 + 4.2, Math.round(r * 0.55)), fieldB = polar(at(1, 1) * 6.28 + 5.4, Math.round(r * 0.5));
      const plot = (c: Axial, rad: number, crop: TileId) => { for (const h of hexesInRange(c, rad)) if (free(h)) set(h, distance(h, c) === rad ? (rnd(h, 3) > 0.25 ? 'fence' : 'grass') : crop); };
      plot(fieldA, 2, 'wheat'); plot(fieldB, 2, 'veggies');
      set(fieldA, 'scarecrow');
      for (const h of ringAt(barnAt, 2).slice(0, 3)) if (free(h)) set(h, 'haystack');
      const yard = ringAt(home, 2).filter(free);
      [['well', 0], ['cart', 2], ['woodpile', 4], ['trough', 6], ['beehives', 8]].forEach(([t, i]) => { const h = yard[(i as number) % Math.max(1, yard.length)]; if (h && free(h)) set(h, t as TileId); });
      scatter(Math.round(r * 0.8), 'tree', 5, (h) => distance(h, ORIGIN) >= r - 1);
      scatter(Math.round(r * 0.5), 'stonewall', 6, (h) => distance(h, ORIGIN) === r - 2);
      return fill(lawn);
    }
    case 'hamlet': {
      // two dirt roads crossing in the middle, a well and a signpost, cottages and gardens around
      for (let i = -r; i <= r; i++) { set({ q: i, r: 0 }, 'dirt'); set({ q: 0, r: i }, 'dirt'); }
      set(ORIGIN, 'well'); set({ q: 1, r: -1 }, 'signpost');
      for (let i = 0; i < 6; i++) {
        const c = polar(i * 1.047 + 0.5 + at(i, 3) * 0.3, Math.round(r * (0.45 + at(i, 4) * 0.2)));
        if (!free(c)) continue;
        house(c, 3 + Math.floor(at(i, 5) * 3), at(i, 6) > 0.3 ? 'cottage' : 'timberhouse', 30 + i);
        for (const h of ringAt(c, 2)) if (free(h) && rnd(h, 7) > 0.6) set(h, rnd(h, 8) > 0.5 ? 'fence' : rnd(h, 9) > 0.5 ? 'veggies' : 'flowers');
      }
      scatter(3, 'cart', 11, (h) => distance(h, ORIGIN) <= 3); scatter(2, 'woodpile', 12); scatter(3, 'barrels', 13);
      scatter(Math.round(r * 0.9), 'orchard', 14, (h) => distance(h, ORIGIN) >= r - 1);
      scatter(Math.round(r * 0.6), 'tree', 15, (h) => distance(h, ORIGIN) >= r - 2);
      return fill(lawn);
    }
    case 'orchard': {
      for (const h of ringAt(ORIGIN, r - 1)) set(h, Math.abs(h.q) <= 0 && h.r > 0 ? 'dirt' : 'stonewall');
      for (const h of hexesInRange(ORIGIN, r - 2)) if ((h.q % 2 === 0) && ((h.r + h.q / 2) % 2 === 0) && free(h) && distance(h, ORIGIN) > 1) set(h, rnd(h, 16) > 0.15 ? 'orchard' : 'stump');
      house(polar(at(1, 17) * 6.28, Math.round(r * 0.3)), 3, 'cottage', 40);
      scatter(4, 'beehives', 18, (h) => distance(h, ORIGIN) < r - 2); scatter(2, 'cart', 19, (h) => distance(h, ORIGIN) < r - 2); scatter(3, 'crates', 20, (h) => distance(h, ORIGIN) < r - 2);
      return fill((h) => (distance(h, ORIGIN) >= r ? (rnd(h, 21) > 0.6 ? 'tree' : 'grass') : lawn(h)));
    }
    case 'graveyard': {
      for (const h of ringAt(ORIGIN, r - 1)) set(h, h.q === 0 && h.r > 0 ? 'gate' : rnd(h, 22) > 0.9 ? 'rubble' : 'stonewall');
      const chapel = { q: 0, r: -Math.round(r * 0.55) };
      house(chapel, 6, 'townhouse', 50); set({ q: chapel.q, r: chapel.r + 2 }, 'door');
      for (const h of hexesInRange(ORIGIN, r - 2)) if (free(h) && h.q % 2 === 0 && h.r > chapel.r + 2 && Math.abs(h.q) > 0) set(h, rnd(h, 23) > 0.2 ? 'gravestone' : 'sarcophagus');
      for (let i = -r; i < r; i++) set({ q: 0, r: i }, i >= chapel.r + 2 ? 'dirt' : tiles.get(hexKey({ q: 0, r: i })) ?? 'dirt', false);
      scatter(Math.round(r * 0.6), 'deadtree', 24, (h) => distance(h, ORIGIN) <= r - 2); scatter(3, 'bones', 25); scatter(2, 'statue', 26, (h) => distance(h, ORIGIN) <= r - 2);
      scatter(2, 'lamppost', 27, (h) => distance(h, ORIGIN) <= 2);
      return fill((h) => (distance(h, ORIGIN) >= r ? (rnd(h, 28) > 0.55 ? 'deadtree' : 'undergrowth') : rnd(h, 29) > 0.8 ? 'mud' : 'grass'));
    }
    case 'manor': {
      const hall = { q: 0, r: -Math.round(r * 0.5) };
      blob(hall, 1, 'townhouse'); set({ q: hall.q - 2, r: hall.r + 1 }, 'townhouse'); set({ q: hall.q + 2, r: hall.r - 1 }, 'townhouse'); set({ q: hall.q, r: hall.r + 2 }, 'door');
      for (const h of ringAt(ORIGIN, r - 1)) set(h, h.q === 0 && h.r > 0 ? 'gate' : 'hedge');
      line({ q: 0, r: hall.r + 3 }, { q: 0, r: r - 1 }, 'dirt', false);
      set({ q: 0, r: Math.round(r * 0.25) }, 'fountain');
      for (const h of ringAt({ q: 0, r: Math.round(r * 0.25) }, 2)) if (free(h)) set(h, rnd(h, 30) > 0.5 ? 'planter' : 'cobbles');
      for (const h of hexesInRange(ORIGIN, r - 2)) if (free(h) && Math.abs(h.q) >= 3 && rnd(h, 31) > 0.55) set(h, rnd(h, 32) > 0.5 ? 'hedge' : 'flowers');
      scatter(2, 'statue', 33, (h) => distance(h, ORIGIN) < r - 2); scatter(3, 'bench', 34, (h) => distance(h, ORIGIN) < r - 2);
      return fill((h) => (distance(h, ORIGIN) >= r ? (rnd(h, 35) > 0.5 ? 'tree' : 'grass') : 'grass'));
    }
    case 'market': {
      const sq = Math.max(3, Math.round(r * 0.45));
      set(ORIGIN, 'fountain');
      for (const h of ringAt(ORIGIN, Math.max(2, sq - 1))) if (rnd(h, 36) > 0.45) set(h, 'stall');
      // streets leaving the square in three directions
      for (const d of [0, 2, 4]) line(ORIGIN, polar(d * 1.047, r), 'cobbles', false);
      // houses around the square form the street walls
      for (const h of hexesInRange(ORIGIN, r)) {
        const d = distance(h, ORIGIN);
        if (d > sq && free(h)) set(h, rnd(h, 37) > 0.2 ? (['townhouse', 'timberhouse', 'shop'] as const)[Math.floor(rnd(h, 38) * 3)] : 'cobbles');
      }
      for (const h of ringAt(ORIGIN, sq)) if (rnd(h, 39) > 0.8) set(h, 'lamppost');
      scatter(5, 'crates', 40, (h) => distance(h, ORIGIN) <= sq); scatter(4, 'barrels', 41, (h) => distance(h, ORIGIN) <= sq); scatter(2, 'cart', 42, (h) => distance(h, ORIGIN) <= sq); scatter(2, 'bench', 43, (h) => distance(h, ORIGIN) <= sq); scatter(2, 'banner', 44, (h) => distance(h, ORIGIN) <= sq);
      return fill(() => 'cobbles');
    }
    case 'streets': {
      // a grid of lanes (every 4th row and column), blocks of houses between, a canal with a bridge
      const lane = (h: Axial) => ((h.q % 4) + 4) % 4 === 0 || ((h.r % 4) + 4) % 4 === 0;
      const canalRow = (h: Axial) => h.r + Math.round(h.q / 2) === 2;
      for (const h of hexesInRange(ORIGIN, r)) {
        if (canalRow(h)) { set(h, h.q === 0 || h.q === -4 || h.q === 4 ? 'bridge' : 'canalwater'); continue; }
        if (lane(h)) { set(h, rnd(h, 45) > 0.93 ? 'grate' : 'cobbles'); continue; }
        set(h, rnd(h, 46) > 0.12 ? (['townhouse', 'timberhouse', 'timberhouse', 'shop'] as const)[Math.floor(rnd(h, 47) * 4)] : rnd(h, 48) > 0.5 ? 'crates' : 'barrels');
      }
      for (const h of hexesInRange(ORIGIN, r)) if (lane(h) && !canalRow(h) && rnd(h, 49) > 0.94) set(h, 'lamppost');
      return fill(() => 'cobbles');
    }
    case 'docks': {
      // water on the far side, a stone quay, piers into the water, a warehouse row and cargo
      const shore = (h: Axial) => h.r + Math.round(h.q / 2);
      for (const h of hexesInRange(ORIGIN, r)) {
        const s0 = shore(h);
        if (s0 < -1) set(h, 'deep');
        else if (s0 === -1) set(h, 'canalwater');
        else if (s0 <= 1) set(h, 'cobbles');
      }
      for (const q of [-Math.round(r * 0.6), 0, Math.round(r * 0.6)]) for (let k = 0; k < 4; k++) { const h = { q, r: -1 - Math.round(q / 2) - k }; if (inside(h)) set(h, 'pier'); }
      for (const h of hexesInRange(ORIGIN, r)) if (shore(h) >= Math.round(r * 0.5) && free(h)) set(h, rnd(h, 50) > 0.25 ? (rnd(h, 51) > 0.5 ? 'townhouse' : 'barn') : 'cobbles');
      scatter(8, 'crates', 52, (h) => shore(h) >= 0 && shore(h) < r * 0.5); scatter(6, 'barrels', 53, (h) => shore(h) >= 0 && shore(h) < r * 0.5); scatter(2, 'cart', 54, (h) => shore(h) > 1 && shore(h) < r * 0.5);
      scatter(3, 'lamppost', 55, (h) => shore(h) === 1);
      return fill((h) => (shore(h) > 1 ? 'cobbles' : 'cobbles'));
    }
    case 'citygate': {
      // the wall runs across the map; towers every few hexes and a gatehouse in the middle
      const wallRow = (h: Axial) => h.r + Math.round(h.q / 2);
      for (const h of hexesInRange(ORIGIN, r)) {
        const w = wallRow(h);
        if (w === 0) set(h, h.q === 0 ? 'gate' : Math.abs(h.q) % 5 === 2 ? 'tower' : 'citywall');
        else if (w > 0 && w <= 2 && Math.abs(h.q) <= 1) set(h, 'cobbles');
        else if (w < 0 && Math.abs(h.q) <= 1) set(h, 'dirt');
        else if (w > Math.round(r * 0.5) && free(h)) set(h, rnd(h, 56) > 0.3 ? (['townhouse', 'timberhouse', 'shop'] as const)[Math.floor(rnd(h, 57) * 3)] : 'cobbles');
      }
      set({ q: -2, r: 2 }, 'banner'); set({ q: 2, r: 0 }, 'banner'); scatter(3, 'crates', 58, (h) => wallRow(h) > 0); scatter(2, 'cart', 59, (h) => wallRow(h) < -1);
      scatter(Math.round(r * 0.6), 'tent', 60, (h) => wallRow(h) < -2 && Math.abs(h.q) > 2);
      scatter(Math.round(r * 0.5), 'tree', 61, (h) => wallRow(h) < -2);
      return fill((h) => (wallRow(h) > 0 ? 'cobbles' : lawn(h)));
    }
    case 'tavern': {
      const hall = r - 1;
      for (const h of ringAt(ORIGIN, hall)) set(h, h.q === 0 && h.r === hall ? 'door' : 'wall');
      // a side room (bedrooms) behind an inner wall with a door
      const split = (h: Axial) => h.r + Math.round(h.q / 2);
      for (const h of hexesInRange(ORIGIN, hall - 1)) if (split(h) === -Math.round(hall * 0.45)) set(h, h.q === 0 ? 'door' : 'wall');
      for (const h of hexesInRange(ORIGIN, hall - 1)) if (free(h) && split(h) < -Math.round(hall * 0.45) && rnd(h, 62) > 0.65) set(h, rnd(h, 63) > 0.4 ? 'bed' : 'chest');
      // the bar along one side, a hearth on the opposite wall, tables
      for (let i = -2; i <= 2; i++) set({ q: Math.round(hall * 0.6), r: i - Math.round(hall * 0.3) }, 'counter');
      for (let i = -2; i <= 2; i++) set({ q: Math.round(hall * 0.6) + 1, r: i - Math.round(hall * 0.3) }, rnd({ q: i, r: 0 }, 64) > 0.4 ? 'barrels' : 'crates', false);
      set({ q: -hall + 1, r: Math.round(hall * 0.3) }, 'hearth');
      scatter(Math.round(hall * 1.4), 'table', 65, (h) => split(h) > -Math.round(hall * 0.45) + 1 && distance(h, ORIGIN) < hall - 1 && h.q < Math.round(hall * 0.6) - 1);
      scatter(1, 'bookshelf', 66, (h) => distance(h, ORIGIN) === hall - 1);
      return fill((h) => (distance(h, ORIGIN) > hall ? (rnd(h, 67) > 0.7 ? 'tree' : 'grass') : 'wood'));
    }
    case 'crypt': {
      const rooms: Array<{ c: Axial; r: number }> = [{ c: ORIGIN, r: 2 + Math.floor(r / 6) }];
      for (let i = 0; i < 5 + Math.floor(r / 3); i++) { const c = polar(at(i, 68) * 6.28, Math.round((0.35 + at(i, 69) * 0.5) * (r - 2))); rooms.push({ c, r: 1 + Math.round(r / 6) + Math.floor(at(i, 70) * 1.6) }); }
      const floor = new Set<HexKey>();
      for (const room of rooms) for (const h of hexesInRange(room.c, room.r)) if (inside(h)) floor.add(hexKey(h));
      for (let i = 1; i < rooms.length; i++) for (const h of hexLine(rooms[i - 1].c, rooms[i].c)) { floor.add(hexKey(h)); floor.add(hexKey(neighbors(h)[i % 6])); }
      for (const h of hexesInRange(ORIGIN, r)) if (!floor.has(hexKey(h))) set(h, 'wall');
      set(ORIGIN, 'altar'); for (const h of ringAt(ORIGIN, 2)) if (rnd(h, 71) > 0.6) set(h, 'pillar');
      for (const room of rooms.slice(1)) { if (free(room.c)) set(room.c, at(room.c.q + 9, room.c.r + 3) > 0.4 ? 'sarcophagus' : 'cage'); }
      scatter(6, 'bones', 72, (h) => floor.has(hexKey(h))); scatter(4, 'brazier', 73, (h) => floor.has(hexKey(h))); scatter(3, 'rubble', 74, (h) => floor.has(hexKey(h))); scatter(2, 'web', 75, (h) => floor.has(hexKey(h)));
      for (const h of hexesInRange(ORIGIN, 2)) levels.set(hexKey(h), 0);
      return withLv(fill(() => 'stone'));
    }
    default:
      return null;
  }
}

/** APEX 2.3 – relief styles for battle maps (5-ft levels). */
export type ReliefStyle = 'none' | 'hills' | 'rolling' | 'terraces' | 'valley' | 'ridge' | 'canyon' | 'plateaus' | 'crags';
export const RELIEF_STYLES: Array<{ id: ReliefStyle; label: string }> = [
  { id: 'none', label: 'Flat' }, { id: 'hills', label: 'Gentle hills' }, { id: 'rolling', label: 'Rolling high ground' }, { id: 'terraces', label: 'Terraces (cliffs between steps)' },
  { id: 'valley', label: 'Valley (high edges)' }, { id: 'ridge', label: 'Ridge through the middle' }, { id: 'canyon', label: 'Canyon with sloped sides' }, { id: 'plateaus', label: 'Plateaus with slopes' }, { id: 'crags', label: 'Crags (steep, rocky)' },
];
const WATERY = /deep|shallow|water|swamp|lilies|pier|bridge|boat/;
const BUILDING = /wall|cottage|barn|windmill|townhouse|timberhouse|shop|tower|gate|palisade|hearth|counter|bookshelf/;

/**
 * Raises the ground of a battle map in a style (strength 1–5, seeded). Water sits in the lowest spots, every building
 * cluster stands on one level, and – except for terraces and crags – neighbouring hexes differ by at most one level
 * (a step you can walk), so the map stays playable.
 */
export function applyRelief(data: HexSceneData, style: ReliefStyle, strength: number, seed: number): HexSceneData {
  if (style === 'none') { const { heights: _h, fine: _f, ...flat } = data; void _h; void _f; return flat; }
  const r = data.radius, k = Math.max(1, Math.min(5, Math.round(strength)));
  const all = hexesInRange(ORIGIN, r);
  const tiles = decodeTiles(data);
  const n = (h: Axial, sx: number, salt: number) => valueNoise(h.q / sx + salt, h.r / sx - salt, seed);
  const raw = new Map<HexKey, number>();
  for (const h of all) {
    const d = distance(h, ORIGIN) / Math.max(1, r);
    const row = Math.abs(h.r + Math.round(h.q / 2) - Math.round((n(h, 6, 3) - 0.5) * 3));
    let v = 0;
    switch (style) {
      case 'hills': v = n(h, 4.5, 1) * k * 1.2; break;
      case 'rolling': v = (n(h, 6, 2) * 0.7 + n(h, 2.5, 5) * 0.3) * k * 1.6; break;
      case 'terraces': v = Math.floor(n(h, 5, 7) * (k + 1)) * 2; break;
      case 'valley': v = Math.max(0, d - 0.25) * k * 2.4 + n(h, 3, 9) * 0.8; break;
      case 'ridge': v = Math.max(0, 1 - row / Math.max(2, r * 0.45)) * k * 1.6 + n(h, 3, 11) * 0.6; break;
      case 'canyon': v = Math.min(k + 1, Math.max(0, row - 1)) ; break;
      case 'plateaus': {
        let best = 0;
        for (let i = 0; i < 3; i++) { const c = { q: Math.round((hash2(i, 61, seed) - 0.5) * r * 1.2), r: Math.round((hash2(i, 62, seed) - 0.5) * r * 1.2) }; const rad = 1 + Math.floor(hash2(i, 63, seed) * 2); best = Math.max(best, k + 1 - Math.max(0, distance(h, c) - rad)); }
        v = best; break;
      }
      case 'crags': v = Math.pow(n(h, 2.5, 13), 2) * k * 3.5; break;
    }
    raw.set(hexKey(h), Math.max(0, Math.round(v)));
  }
  // water in the hollows: a watery hex takes the lowest level around it
  for (const h of all) { const t = tiles.get(hexKey(h)); if (t && WATERY.test(t.id)) raw.set(hexKey(h), Math.min(...[h, ...neighbors(h)].map((x) => raw.get(hexKey(x)) ?? 99))); }
  // buildings: every cluster on one level (its lowest)
  const seen = new Set<HexKey>();
  for (const h of all) {
    const key = hexKey(h), t = tiles.get(key);
    if (!t || !BUILDING.test(t.id) || seen.has(key)) continue;
    const cluster: HexKey[] = []; const queue = [h]; seen.add(key);
    while (queue.length) { const c = queue.pop()!; cluster.push(hexKey(c)); for (const nb of neighbors(c)) { const nk = hexKey(nb), nt = tiles.get(nk); if (nt && BUILDING.test(nt.id) && !seen.has(nk)) { seen.add(nk); queue.push(nb); } } }
    const lv = Math.min(...cluster.map((c) => raw.get(c) ?? 0)); for (const c of cluster) raw.set(c, lv);
  }
  // walkable slopes: lower any hex that stands more than one level above a neighbour (repeat until stable)
  if (style !== 'terraces' && style !== 'crags') {
    for (let pass = 0; pass < 40; pass++) {
      let changed = false;
      for (const h of all) { const key = hexKey(h), v = raw.get(key)!; const lo = Math.min(...neighbors(h).filter(inRange(r)).map((x) => raw.get(hexKey(x))!)); if (v > lo + 1) { raw.set(key, lo + 1); changed = true; } }
      if (!changed) break;
    }
  }
  // APEX 2.5 – 1-ft ramps between the levels (not for terraces and crags: they are meant to be steps)
  const leveled = withLevels(data, (h) => Math.min(MAX_LEVEL, raw.get(hexKey(h)) ?? 0));
  return style === 'terraces' || style === 'crags' ? leveled : smoothHeights(leveled);
}
const inRange = (r: number) => (h: Axial) => distance(h, ORIGIN) <= r;
/** The relief a layout gets by default (more 3D life without hand work). */
export const LAYOUT_RELIEF: Partial<Record<HexPreset, [ReliefStyle, number]>> = {
  farmstead: ['hills', 2], hamlet: ['hills', 2], orchard: ['rolling', 2], graveyard: ['hills', 1], manor: ['rolling', 1], forest: ['hills', 2], river: ['valley', 2], swamp: ['hills', 1], winter: ['rolling', 2], ruins: ['hills', 1], camp: ['hills', 1], wilderness: ['rolling', 2],
};

function clampRadius(radius: number) {
  return Math.max(MIN_HEX_RADIUS, Math.min(MAX_HEX_RADIUS, Math.round(radius)));
}

/** Hexes on the straight line between two hexes (inclusive). */
export function hexLine(a: Axial, b: Axial, nudge = 1e-6): Axial[] {
  const n = distance(a, b);
  if (n === 0) return [a];
  const out: Axial[] = [];
  const as = -a.q - a.r, bs = -b.q - b.r;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const q = a.q + nudge + (b.q - a.q) * t, r = a.r + nudge + (b.r - a.r) * t, s = as - 2 * nudge + (bs - as) * t;
    let rq = Math.round(q), rr = Math.round(r);
    const rs = Math.round(s);
    const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
    if (dq > dr && dq > ds) rq = -rr - rs;
    else if (dr > ds) rr = -rq - rs;
    out.push({ q: rq + 0, r: rr + 0 });
  }
  return out;
}

/** A passable hex near the centre for the default spawn. */
export function centralPassableHex(data: HexSceneData): Axial {
  const tiles = decodeTiles(data);
  const ok = (h: Axial) => { const t = tiles.get(hexKey(h)); return !!t && t.cost !== null; };
  for (let d = 0; d <= data.radius; d++) for (const h of hexesInRange(ORIGIN, d)) if (distance(h, ORIGIN) === d && ok(h)) return h;
  return ORIGIN;
}

/** Builds a complete hex scene map. Scale is fixed by the tile set (5 ft or 3 mi per hex). */
export function hexSceneMap(base: SceneMap, data: HexSceneData, nodes: MapNode[] = []): SceneMap {
  const { width, height } = hexSceneSize(data.radius);
  const battle = tileSetOf(data) === 'battle';
  return { ...base, width, height, grid: 'none', cell: Math.round(SQRT3 * SCENE_HEX_SIZE * 1000) / 1000, unit: battle ? 'feet' : 'miles', unitsPerCell: battle ? BATTLE_FEET_PER_HEX : REGION_MILES_PER_HEX, nodes, routes: [], hex: data };
}

/** New battle/region map: generated tiles and a spawn on a passable hex near the centre. */
export function newHexScene(base: SceneMap, preset: HexPreset, radius: number, seed: number, set: TileSet = base.unit === 'feet' ? 'battle' : 'region'): SceneMap {
  const data = set === 'battle' ? generateBattleScene(preset, radius, seed) : generateHexScene(preset, radius, seed);
  const map = hexSceneMap(base, data);
  const spawn = hexCentre(map, centralPassableHex(data));
  map.nodes = [{ id: 'entry', x: spawn.x, y: spawn.y, label: 'Arrival', description: '', kind: 'spawn', visible: false, width: 50, height: 50, targetScene: null }];
  return map;
}

/**
 * Converts an old drawn map (before hex scenes) into a hex scene. Trees, rocks, obstacles, water and
 * walls drawn as objects become tiles; spawn, locations and labels keep their relative position.
 */
export function convertLegacyMap(map: SceneMap): SceneMap {
  const set: TileSet = map.unit === 'feet' ? 'battle' : 'region';
  const radius = clampRadius(Math.max(map.width, map.height) / Math.max(10, map.cell) / 2);
  const target = hexSceneMap(map, { radius, terrain: '', ...(set === 'battle' ? { set: 'battle' as const } : {}) });
  const sx = map.width / target.width, sy = map.height / target.height;
  const inside = (p: { x: number; y: number }, n: MapNode) => p.x >= n.x && p.x <= n.x + n.width && p.y >= n.y && p.y <= n.y + n.height;
  const pick: Record<string, Record<TileSet, TileId>> = {
    tree: { battle: 'tree', region: 'forest' }, rock: { battle: 'boulder', region: 'hills' }, obstacle: { battle: 'rubble', region: 'ruins' },
    water: { battle: 'deep', region: 'water' }, wall: { battle: 'wall', region: 'mountain' }, rough: { battle: 'undergrowth', region: 'hills' }, open: { battle: 'grass', region: 'plains' },
  };
  const data = encodeTiles(radius, set, (h) => {
    const c = hexCentre(target, h);
    const p = { x: c.x * sx, y: c.y * sy };
    const hits = map.nodes.filter((n) => (n.kind === 'wall' || n.kind === 'area') && inside(p, n));
    if (hits.some((n) => n.proceduralFeature === 'water')) return pick.water[set];
    if (hits.some((n) => n.kind === 'wall' && !n.proceduralFeature)) return pick.wall[set];
    const feature = hits.find((n) => n.proceduralFeature)?.proceduralFeature;
    if (feature) return pick[feature][set];
    if (hits.some((n) => (n.terrainCost ?? 1) > 1)) return pick.rough[set];
    return pick.open[set];
  });
  const kept = map.nodes
    .filter((n) => n.kind === 'spawn' || n.kind === 'location' || n.kind === 'label')
    .map((n) => ({ ...n, ...hexCentre(target, clampHex(hexAt(target, { x: n.x / sx, y: n.y / sy }), radius)) }));
  return withPassableMarkers(hexSceneMap(map, data, kept));
}

/** Region-terrain battle maps (created before the 5-ft tile set) → battle tiles. */
export function convertToBattleTiles(map: SceneMap, seed = 1): SceneMap {
  if (!map.hex || tileSetOf(map.hex) === 'battle') return map;
  const old = decodeTerrain(map.hex);
  const data = encodeTiles(map.hex.radius, 'battle', (h) => {
    const roll = hash2(h.q, h.r, seed);
    switch (old.get(hexKey(h))) {
      case undefined: return null;
      case 'forest': return roll < 0.35 ? 'tree' : roll < 0.75 ? 'undergrowth' : 'grass';
      case 'mountain': return 'wall';
      case 'hills': return roll < 0.25 ? 'boulder' : 'rubble';
      case 'water': return 'deep';
      case 'river': return 'shallow';
      case 'road': return 'dirt';
      case 'ruins': return roll < 0.3 ? 'wall' : roll < 0.65 ? 'rubble' : 'stone';
      case 'magic': return 'stone';
      default: return 'grass';
    }
  });
  return withPassableMarkers({ ...hexSceneMap(map, data, map.nodes) });
}

function withPassableMarkers(map: SceneMap): SceneMap {
  if (!map.hex) return map;
  const keys = map.nodes.filter((n) => n.kind === 'spawn' || n.kind === 'location').map((n) => hexKey(hexAt(map, n))).filter((k) => !passable(map, parseKey(k)));
  if (keys.length) map.hex = paintHexes(map.hex, keys, tileSetOf(map.hex) === 'battle' ? 'grass' : 'plains');
  return map;
}

function clampHex(h: Axial, radius: number): Axial {
  const d = distance(h, ORIGIN);
  if (d <= radius) return h;
  const f = radius / d;
  return fromPixel(toPixel(h, 1).x * f, toPixel(h, 1).y * f, 1);
}

// ---------------------------------------------------------------- movement

export function tileLookup(map: Pick<SceneMap, 'hex'>): (k: HexKey) => TileDef | undefined {
  const t = map.hex ? tilesToRead(map.hex) : new Map<HexKey, TileDef>();
  return (k) => t.get(k);
}
export function terrainLookup(map: Pick<SceneMap, 'hex'>): (k: HexKey) => TileId | undefined {
  const t = tileLookup(map);
  return (k) => t(k)?.id;
}
export function passable(map: Pick<SceneMap, 'hex'>, h: Axial): boolean {
  // hexesInRange writes columns from -radius to +radius. Sum their
  // lengths analytically so a single probe never decodes the whole scene.
  const data = map.hex;
  if (!data || !Number.isInteger(h.q) || !Number.isInteger(h.r) || distance(h, ORIGIN) > data.radius) return false;
  const radius = data.radius, col = h.q + radius;
  const before = col * (radius + 1) + col * (col - 1) / 2 - Math.max(0, h.q) * Math.max(0, h.q - 1);
  const index = before + h.r - Math.max(-radius, -h.q - radius);
  const t = BY_CODE[tileSetOf(data)].get(data.terrain[index]);
  return !!t && t.cost !== null;
}

/**
 * Cost of one step (in hexes): the tile cost, +1 for climbing one level up (a 5-ft step counts double); two or more
 * levels up or down are a cliff that walkers can't take. Flat maps: the tile cost only.
 */
export function stepCost(map: Pick<SceneMap, 'hex'>, lookup = tileLookup(map), opts: MoveMode = {}): (k: HexKey, from?: HexKey) => number | null {
  if (opts.crawl) { const walk = stepCost(map, lookup, { ...opts, crawl: undefined, fly: undefined }); return (k, from) => { const c = walk(k, from); return c === null ? null : c * 2; }; }
  const height = map.hex?.heights ? heightLookup(map) : null;
  return (k, from) => {
    const tile = lookup(k);
    if (!tile) return null;
    // APEX 1.9 – flying: over difficult ground, water, trees and boulders, steps and cliffs; walls still block
    if (opts.fly) return tile.id === 'wall' ? null : 1;
    // APEX 2.6 – a climbing speed climbs trees and walls (in the branches / on the wall: like difficult ground)
    if (tile.cost === null && opts.climb && CLIMBABLE.test(tile.id)) return 2;
    // APEX 2.6 – walkers may jump over lava, a pit or deep water (up to 10 ft, Athletics check on the move)
    if (tile.cost === null && opts.athletics && HAZARD.test(tile.id)) return 1;
    // APEX 3.3 – up a tree or a wall where the move ends; over a low obstacle (never two in a row)
    if (tile.cost === null && opts.into === k) return 1;
    if (tile.cost === null && opts.athletics && vaultable(tile)) return from !== undefined && lookup(from)?.cost === null ? null : 3;
    const c = opts.sure && tile.cost === 2 ? 1 : tile.cost;
    if (c === null || !height || from === undefined) return c;
    const dh = height(k) - height(from);
    // climbing speed: cliffs are climbable at normal cost (going up and down)
    if (opts.climb) return c;
    // APEX 2.6 – without a climbing speed a cliff can be climbed: double the height (Athletics check on the move)
    if (dh > 1 + 1e-9 && opts.athletics) return c + Math.ceil(dh * 2 - 1e-9);
    // APEX 2.0: jumping down a cliff is possible (falling damage from 10 ft); paths prefer stairs (+1 per jump)
    // APEX 2.5 – heights in 1-ft steps: up to 2 ft is walked freely, 3–5 ft up counts as climbing (double), more is a cliff
    if (dh <= -2 + 1e-9) return c + 1;
    if (dh > 1 + 1e-9) return null;
    return dh >= 0.6 - 1e-9 ? c + 1 : c;
  };
}
/** Drops of two or more levels along a walked path (jumping down a cliff): the fall in feet per jump. */
export function pathDrops(map: Pick<SceneMap, 'hex'>, path: Axial[], from?: Axial): number[] {
  if (!map.hex?.heights) return [];
  const h = heightLookup(map);
  const out: number[] = [];
  const pts = from ? [from, ...path] : path;
  for (let i = 1; i < pts.length; i++) { const d = h(hexKey(pts[i - 1])) - h(hexKey(pts[i])); if (d >= 2 - 1e-9) out.push(Math.round(d * 5)); }
  return out;
}
/** How a creature moves: flying (in the air) or with a climbing speed; `athletics` – may climb cliffs and jump hazards with a check (APEX 2.6). */
export interface MoveMode { /** APEX 4.1 – on the ground: every foot costs two */ crawl?: boolean; /** difficult ground costs nothing extra */ sure?: boolean; fly?: boolean; climb?: boolean; athletics?: boolean; /** APEX 3.3 – climb up onto this hex (a tree, a wall, a roof), `rise` feet high */ into?: HexKey; rise?: number }
/** APEX 2.6 – tiles a walker can jump over (lava, pits, chasms, deep water) and that a climbing speed climbs (trees, walls). */
export const HAZARD = /^(lava|lavafield|pit|deep|chasm|styx|sky)$/;
export const CLIMBABLE = /^(tree|pine|birch|deadtree|fruittree|orchard|oldtree|palm|giantoak|giantpine|wall|cavewall|rockwall|boulder|palisade)$/;
/** Feet a hazard tile does to a creature that falls in (APEX: lava 4d10 fire; a pit 2d6 falling, SRD 1d6 per 10 ft). */
export const HAZARD_HARM: Record<string, { dice: string; type: string; prone?: boolean; text: string }> = {
  lava: { dice: '4d10', type: 'fire', text: 'falls into the lava' }, lavafield: { dice: '4d10', type: 'fire', text: 'falls into the lava' },
  pit: { dice: '2d6', type: 'bludgeoning', prone: true, text: 'falls into the pit' }, chasm: { dice: '2d6', type: 'bludgeoning', prone: true, text: 'falls into the chasm' },
  deep: { dice: '0', type: 'none', text: 'lands in the deep water' },
};

/**
 * APEX 2.6 – Athletics checks a walked path needs: climbing a cliff without a climbing speed (DC 10, 15 above
 * 15 ft) and jumping over a hazard (DC 10 for 5 ft, 15 for 10 ft; wider gaps cannot be jumped). `at` is the index
 * in the path where the check happens (the cliff top / the first hazard hex).
 */
export function pathChecks(map: Pick<SceneMap, 'hex'>, path: Axial[], from: Axial, mode: MoveMode): PathCheck[] | string {
  if (mode.fly) return [];
  const look = tileLookup(map), h = map.hex?.heights ? heightLookup(map) : () => 0;
  const out: PathCheck[] = [];
  const pts = [from, ...path];
  for (let i = 1; i < pts.length; i++) {
    const k = hexKey(pts[i]), prev = hexKey(pts[i - 1]), t = look(k);
    if (!t) continue;
    if (t.cost === null && mode.into === k) { if (!mode.climb) out.push({ at: i - 1, kind: 'climb', dc: climbDc(t.id), ft: mode.rise ?? 5, tile: t.id, label: t.label }); continue; }
    if (t.cost === null && vaultable(t) && !(mode.climb && CLIMBABLE.test(t.id))) {
      if (i === pts.length - 1) return `You cannot end your move on the ${t.label.toLowerCase()}.`;
      out.push({ at: i - 1, kind: 'vault', dc: 10, ft: 5, tile: t.id, label: t.label }); continue;
    }
    if (t.cost === null && HAZARD.test(t.id) && !HAZARD.test(look(prev)?.id ?? '')) {
      let n = 0; while (i + n < pts.length && look(hexKey(pts[i + n]))?.cost === null && HAZARD.test(look(hexKey(pts[i + n]))?.id ?? '')) n++;
      if (i + n >= pts.length) return `You cannot end your move in ${t.label.toLowerCase()}.`;
      if (n > 2) return `${t.label} too wide to jump (${n * 5} ft – at most 10 ft).`;
      out.push({ at: i - 1, kind: 'jump', dc: n === 1 ? 10 : 15, ft: n * 5, tile: t.id });
    }
    const dh = h(k) - h(prev);
    if (!mode.climb && dh > 1 + 1e-9 && t.cost !== null) out.push({ at: i - 1, kind: 'climb', dc: dh > 3 + 1e-9 ? 15 : 10, ft: Math.round(dh * 5) });
  }
  // higher up in the tree it is already in
  if (!path.length && mode.into === hexKey(from) && mode.rise && !mode.climb) { const t = look(mode.into); out.push({ at: 0, kind: 'climb', dc: climbDc(t?.id), ft: mode.rise, tile: t?.id, label: t?.label }); }
  return out;
}

/** Feet of walking one goes round rather than to jump (in hexes): a jump needs a check and can fail. */
const JUMP_DREAD = 0.9;
/**
 * APEX 4.10 – the cheapest way that can really be gone. With jumps allowed, how far one is over the water already belongs to
 * the place one is at: a gap of more than 10 ft is no way at all, so the line goes round the fjord instead of into it.
 * `no` closes single steps (leaving the reach of an enemy).
 */
function findWay(map: HexMapLike, lookup: ReturnType<typeof tileLookup>, mode: MoveMode, from: HexKey, goal: HexKey, no?: (a: HexKey, b: HexKey) => boolean): Axial[] | null {
  const base = stepCost(map, lookup, mode), step = no ? (k: HexKey, f?: HexKey) => (f !== undefined && no(f, k) ? null : base(k, f)) : base;
  if (!mode.athletics || mode.fly) { const reach = dijkstra(from, step, Infinity, goal); return reach.has(goal) ? pathTo(reach, goal) ?? [] : null; }
  const gap = (k: HexKey) => { const t = lookup(k); return !!t && t.cost === null && HAZARD.test(t.id) && k !== mode.into && !(mode.climb && CLIMBABLE.test(t.id)); };
  type Node = { k: HexKey; /** hexes over the gap so far; -1: it stood in the water to begin with */ n: number; c: number; prev: Node | null };
  const best = new Map<string, number>(), heap: Node[] = [], push = (x: Node) => { let i = heap.length; heap.push(x); while (i) { const q = (i - 1) >> 1; if (heap[q].c <= x.c) break; heap[i] = heap[q]; i = q; } heap[i] = x; };
  const pop = () => { const top = heap[0], x = heap.pop()!; if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].c < heap[c].c) c++; if (heap[c].c >= x.c) break; heap[i] = heap[c]; i = c; } heap[i] = x; } return top; };
  push({ k: from, n: gap(from) ? -1 : 0, c: 0, prev: null });
  while (heap.length) {
    const at = pop(), id = `${at.k}|${at.n}`; if (best.has(id)) continue; best.set(id, at.c);
    if (at.k === goal) { const out: Axial[] = []; for (let x: Node | null = at; x?.prev; x = x.prev) out.unshift(parseKey(x.k)); return out; }
    for (const h of neighbors(parseKey(at.k))) {
      const k = hexKey(h), over = gap(k), n = over ? (at.n < 0 ? -1 : at.n + 1) : 0; if (n > 2 || best.has(`${k}|${n}`)) continue;
      const c = step(k, at.k); if (c !== null) push({ k, n, c: at.c + c + (over && n === 1 ? JUMP_DREAD : 0), prev: at });
    }
  }
  return null;
}

/** Movement on a hex scene: cheapest path by tile costs × units per hex (5 ft or 3 mi). */
export function hexMovementCost(map: HexMapLike, start: { x: number; y: number }, end: { x: number; y: number }, mode: MoveMode = {}): { ok: true; cost: number; to: { x: number; y: number }; path: Axial[]; steps: Array<{ x: number; y: number; cost: number }> } | { ok: false; error: string } {
  const lookup = tileLookup(map);
  const goal = hexAt(map, end);
  const goalTile = lookup(hexKey(goal));
  if (!goalTile) return { ok: false, error: 'Destination is outside the map.' };
  if (goalTile.cost === null && !(mode.fly && goalTile.id !== 'wall') && !(mode.climb && CLIMBABLE.test(goalTile.id)) && mode.into !== hexKey(goal)) return { ok: false, error: `${goalTile.label} cannot be entered.` };
  const from = hexAt(map, start);
  const path = findWay(map, lookup, mode, hexKey(from), hexKey(goal));
  if (!path) return { ok: false, error: 'No passable path to that hex.' };
  // every entered hex with the cumulative cost (feet / miles) – for previews, animation and interrupted moves
  return walkWay(map, start, path, mode) ?? { ok: true, cost: 0, to: hexCentre(map, goal), path: [], steps: [] };
}

/**
 * APEX 4.7 – the cost of exactly this way (`way`: every hex entered, in order), as hexMovementCost tells it for the cheapest
 * one. What a player has seen on the map is what the figure walks; null: somewhere it does not go on.
 */
export function walkWay(map: HexMapLike, start: { x: number; y: number }, way: readonly Axial[], mode: MoveMode = {}): Extract<ReturnType<typeof hexMovementCost>, { ok: true }> | null {
  const step = stepCost(map, tileLookup(map), mode); let at = hexAt(map, start), sum = 0; const steps: Array<{ x: number; y: number; cost: number }> = []; if (!way.length) return null;
  for (const h of way) { if (distance(at, h) !== 1) return null; const c = step(hexKey(h), hexKey(at)); if (c === null) return null; sum += c; steps.push({ ...hexCentre(map, h), cost: Math.round(sum * map.unitsPerCell * 1e6) / 1e6 }); at = h; }
  return { ok: true, cost: steps.at(-1)!.cost, to: hexCentre(map, at), path: [...way], steps };
}
/** Somebody who may strike when one leaves their reach. */
export interface Threat { x: number; y: number; reachFt: number; name?: string }
/** APEX 4.8 – where on a way somebody may strike: on leaving the hex `at` (0 = the start), and who. */
export interface StrikeAt { at: number; names: string[] }
/**
 * APEX 4.7 – the way a player means: the cheapest one, but round the reach of enemies when that costs nothing or still fits
 * into the movement left. `risky`: every way that fits leaves somebody's reach.
 */
export function carefulWay(map: HexMapLike, start: { x: number; y: number }, end: { x: number; y: number }, mode: MoveMode, threats: readonly Threat[], budget: number | null): (Extract<ReturnType<typeof hexMovementCost>, { ok: true }> & { risky?: boolean; strikes?: StrikeAt[] }) | Extract<ReturnType<typeof hexMovementCost>, { ok: false }> {
  const plain = hexMovementCost(map, start, end, mode); if (!plain.ok || !threats.length || mode.fly) return plain;
  const foes = threats.map((t) => ({ h: hexAt(map, t), n: Math.max(1, Math.round(t.reachFt / map.unitsPerCell)) })), leaves = (from: Axial, to: Axial) => foes.some((f) => distance(f.h, from) <= f.n && distance(f.h, to) > f.n);
  const strikesOn = (path: readonly Axial[]): StrikeAt[] => { let at = hexAt(map, start); const hit = new Set<number>(), out: StrikeAt[] = []; path.forEach((h, n) => { const who = foes.flatMap((f, j) => (!hit.has(j) && distance(f.h, at) <= f.n && distance(f.h, h) > f.n ? [j] : [])); who.forEach((j) => hit.add(j)); if (who.length) out.push({ at: n, names: who.map((j) => threats[j].name ?? 'An enemy') }); at = h; }); return out; };
  const provokes = (path: readonly Axial[]) => { let at = hexAt(map, start); for (const h of path) { if (leaves(at, h)) return true; at = h; } return false; };
  if (!provokes(plain.path)) return plain;
  const path = findWay(map, tileLookup(map), mode, hexKey(hexAt(map, start)), hexKey(hexAt(map, end)), (a, b) => leaves(parseKey(a), parseKey(b))), round = path && walkWay(map, start, path, mode);
  return round && (budget === null ? round.cost <= plain.cost + 30 : round.cost <= Math.max(budget, plain.cost) + 1e-9) ? round : { ...plain, risky: true, strikes: strikesOn(plain.path) };
}

/** Hexes reachable with a remaining budget (in feet or miles) – the gold movement area. */
export function hexReach(map: HexMapLike, start: { x: number; y: number }, budgetUnits: number, mode: MoveMode = {}): Map<HexKey, { cost: number; prev: HexKey | null }> {
  const lookup = tileLookup(map);
  return dijkstra(hexKey(hexAt(map, start)), stepCost(map, lookup, mode), Math.max(0, budgetUnits / map.unitsPerCell));
}

// ---------------------------------------------------------------- image import

/** Reference colours for sampling a picture into tiles (several per tile). */
const PALETTES: Record<TileSet, Array<[TileId, number, number, number]>> = {
  region: [
    ['plains', 123, 138, 69], ['plains', 150, 170, 90], ['plains', 105, 130, 70], ['plains', 190, 195, 120],
    ['forest', 47, 90, 51], ['forest', 30, 60, 35], ['forest', 60, 105, 55],
    ['hills', 138, 123, 76], ['hills', 160, 140, 95], ['hills', 120, 100, 60],
    ['mountain', 119, 112, 106], ['mountain', 160, 155, 150], ['mountain', 80, 75, 72], ['mountain', 225, 225, 230],
    ['river', 47, 111, 143], ['river', 90, 150, 190], ['river', 120, 175, 210],
    ['water', 29, 69, 96], ['water', 20, 45, 80], ['water', 40, 90, 150],
    ['road', 181, 154, 100], ['road', 210, 190, 140], ['road', 200, 170, 120],
    ['ruins', 139, 116, 88], ['ruins', 110, 95, 85],
    ['magic', 78, 48, 117], ['magic', 140, 90, 190],
  ],
  battle: [
    ['grass', 111, 138, 69], ['grass', 140, 165, 85], ['grass', 95, 125, 60],
    ['dirt', 138, 111, 74], ['dirt', 170, 140, 100], ['dirt', 200, 175, 130],
    ['stone', 141, 138, 131], ['stone', 175, 170, 160], ['stone', 205, 200, 190],
    ['wood', 138, 95, 54], ['wood', 160, 115, 70],
    ['undergrowth', 79, 110, 53], ['undergrowth', 70, 95, 45],
    ['rubble', 124, 113, 102],
    ['shallow', 79, 143, 174], ['shallow', 120, 175, 210],
    ['deep', 36, 87, 122], ['deep', 20, 45, 80],
    ['tree', 45, 90, 46], ['tree', 25, 55, 30],
    ['boulder', 119, 115, 108],
    ['wall', 74, 69, 64], ['wall', 40, 38, 36], ['wall', 15, 15, 15],
  ],
};
export function classifyColour(r: number, g: number, b: number, set: TileSet = 'region'): TileId {
  let best: TileId = PALETTES[set][0][0], bestD = Infinity;
  for (const [t, pr, pg, pb] of PALETTES[set]) {
    // "Redmean" weighting – cheap and close enough to perceived colour distance.
    const rm = (r + pr) / 2, dr = r - pr, dg = g - pg, db = b - pb;
    const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}

/**
 * Samples an RGBA picture (PNG/JPG or a rendered PDF page) into hex tiles. The picture is fitted into
 * the hexagon's bounding box; each hex averages five sample points.
 */
export function sampleImageToHex(pixels: Uint8ClampedArray, imgW: number, imgH: number, radius: number, cropToImage = true, set: TileSet = 'region'): HexSceneData {
  const r = clampRadius(radius);
  const box = { w: SQRT3 * SCENE_HEX_SIZE * (2 * r + 1), h: SCENE_HEX_SIZE * (3 * r + 2) };
  const k = Math.min(imgW / box.w, imgH / box.h);
  const ox = imgW / 2, oy = imgH / 2;
  const s = SCENE_HEX_SIZE * 0.45;
  const offsets = [[0, 0], [s, 0], [-s, 0], [0, s], [0, -s]];
  return encodeTiles(r, set, (h) => {
    const c = toPixel(h, SCENE_HEX_SIZE);
    let R = 0, G = 0, B = 0, n = 0;
    for (const [dx, dy] of offsets) {
      const x = Math.floor(ox + (c.x + dx) * k), y = Math.floor(oy + (c.y + dy) * k);
      if (x < 0 || y < 0 || x >= imgW || y >= imgH) continue;
      const i = (y * imgW + x) * 4;
      if (pixels[i + 3] < 32) continue; // transparent
      R += pixels[i]; G += pixels[i + 1]; B += pixels[i + 2]; n++;
    }
    if (!n) return cropToImage ? null : set === 'battle' ? 'grass' : 'plains';
    return classifyColour(R / n, G / n, B / n, set);
  });
}

/** Neighbouring hexes of a key (editor brush). */
export const neighbourKeys = (k: HexKey) => neighbors(parseKey(k)).map(hexKey);

/** Changes the hexagon radius; tiles and markers keep their hex (markers outside are pulled inside). */
export function resizeHexScene(map: SceneMap, radius: number): SceneMap {
  if (!map.hex) return map;
  const r = clampRadius(radius);
  const set = tileSetOf(map.hex);
  const old = decodeTerrain(map.hex);
  const fill: TileId = set === 'battle' ? 'grass' : 'plains';
  const data = encodeTiles(r, set, (h) => old.get(hexKey(h)) ?? (distance(h, ORIGIN) > map.hex!.radius ? fill : null));
  const next = hexSceneMap(map, carryFloors(map.hex, carryTurns(map.hex, data)), []);
  next.nodes = map.nodes.map((n) => ({ ...n, ...hexCentre(next, clampHex(hexAt(map, n), r)) }));
  return next;
}

/** Replaces the tiles but keeps markers on their hexes (a marker on impassable ground gets open ground). */
export function replaceTerrain(map: SceneMap, data: HexSceneData): SceneMap {
  const next = hexSceneMap(map, data, []);
  next.nodes = map.nodes.map((n) => ({ ...n, ...hexCentre(next, clampHex(hexAt(map, n), data.radius)) }));
  return withPassableMarkers(next);
}

/**
 * Arrival area: the 16 passable hexes closest to the spawn (≈ a 4 × 4 area), in a stable order
 * (breadth-first from the spawn, then by key). Arriving characters take the first free slots.
 */
export const SPAWN_SLOTS = 16;
export function spawnSlots(map: HexMapLike, spawn: { x: number; y: number }, count = SPAWN_SLOTS): Axial[] {
  const lookup = tileLookup(map);
  const start = hexAt(map, spawn);
  const ok = (k: HexKey) => { const t = lookup(k); return !!t && t.cost !== null; };
  const out: Axial[] = [];
  const seen = new Set<HexKey>([hexKey(start)]);
  let frontier = [start];
  while (frontier.length && out.length < count) {
    for (const h of frontier) if (ok(hexKey(h)) && out.length < count) out.push(h);
    const next: Axial[] = [];
    for (const h of frontier) for (const n of neighbors(h)) { const k = hexKey(n); if (!seen.has(k) && lookup(k)) { seen.add(k); next.push(n); } }
    frontier = next.sort((a, b) => a.r - b.r || a.q - b.q);
  }
  return out;
}
