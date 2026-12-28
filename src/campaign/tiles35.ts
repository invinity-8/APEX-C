/**
 * APEX 3.5 – 30 tiles for lands that were missing: fire mountains, ice, red rock, salt, jungle temples, giant mushrooms,
 * crystal caves, coral shores, dragon bones, gardens of the east. Codes run on from tiles33.ts: **only add at the end**.
 */
import type { Def32 } from './tiles32.js';
const ROCK = 'Rock & cave', NAT = 'Nature', GROUND = 'Ground', HAZ = 'Hazards', CITY = 'Town & city';
export const TILES35: Def32[] = [
  ['ash', 'Ash', 1, false, '#5b5654', GROUND, 'dots', '#7a7370'],
  ['basalt', 'Basalt slabs', 1, false, '#46434a', GROUND, 'cobbles', '#2e2c31'],
  ['redsand', 'Red earth', 1, false, '#b5673f', GROUND, 'dots', '#d08a5a'],
  ['salt', 'Salt crust', 1, false, '#e4dfd3', GROUND, 'cobbles', '#c4bdae'],
  ['mossground', 'Deep moss', 1, false, '#4f7a3a', GROUND, 'dots', '#7aa84e'],
  ['mycelium', 'Mycelium', 1, false, '#6b5a78', GROUND, 'dots', '#9a86a8'],
  ['crystalfloor', 'Crystal floor', 1, false, '#54708f', GROUND, 'marble', '#9fd4f0'],
  ['rakedsand', 'Raked gravel', 1, false, '#d5ceba', GROUND, 'dots', '#b0a78e'],
  ['obsidianspire', 'Obsidian spire', null, true, '#46434a', ROCK, 'pillar', '#1c1a22'],
  ['ventrock', 'Smoking vent', 2, false, '#5b5654', HAZ, 'dots', '#e06a2c', 10, 'Hot steam and embers: whoever stays there gets burned.'],
  ['burnttree', 'Burnt tree', null, false, '#5b5654', NAT, 'trees', '#2a2422'],
  ['icespire', 'Ice spire', null, true, '#dfe6ec', ROCK, 'pillar', '#9cc8e4'],
  ['frozenfall', 'Frozen waterfall', null, true, '#dfe6ec', ROCK, 'pillar', '#b8dcf0'],
  ['hoodoo', 'Rock needle', null, true, '#b5673f', ROCK, 'pillar', '#8f4a2c'],
  ['rockarch', 'Rock arch', 1, false, '#b5673f', ROCK, 'pillar', '#c97a4c', undefined, 'You can walk under it.'],
  ['giantshroom', 'Giant mushroom', null, true, '#6b5a78', NAT, 'trees', '#b0483a'],
  ['glowcaps', 'Glowing mushrooms', 2, false, '#6b5a78', NAT, 'dots', '#6ff0d0', 10],
  ['jungletree', 'Jungle giant', null, true, '#4f7a3a', NAT, 'trees', '#2f6a30'],
  ['bamboo', 'Bamboo', 2, true, '#4f7a3a', NAT, 'tallgrass', '#8fb84a', undefined, 'Slow going, and you see nothing through it.'],
  ['bigflower', 'Giant flower', 2, false, '#4f7a3a', NAT, 'dots', '#d0486a'],
  ['crystalcluster', 'Great crystals', null, true, '#54708f', ROCK, 'pillar', '#8f7ae8', 15],
  ['coral', 'Coral', 2, false, '#d9c690', NAT, 'dots', '#e0647a'],
  ['giantshell', 'Giant shell', null, false, '#d9c690', NAT, 'dots', '#f0d8c8'],
  ['tidepool', 'Tide pool', 2, false, '#d9c690', 'Water', 'dots', '#5aa8b8'],
  ['ribcage', 'Ribs of a giant', 2, false, '#b5673f', ROCK, 'pillar', '#e0d6bc'],
  ['dragonskull', 'Dragon skull', null, false, '#b5673f', ROCK, 'pillar', '#e0d6bc'],
  ['hotspring', 'Hot spring', 2, false, '#8d8a83', 'Water', 'dots', '#6fd0c8'],
  ['redgate', 'Red gate', 1, false, '#d5ceba', CITY, 'door', '#b8402c', undefined, 'You walk through between the posts.'],
  ['stonelantern', 'Stone lantern', null, false, '#d5ceba', CITY, 'pillar', '#ffd080', 20],
  ['giantface', 'Mossy stone face', null, true, '#4f7a3a', CITY, 'pillar', '#8a8f78'],
];
