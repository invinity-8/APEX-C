/** APEX 4.3 – landmarks and oddities. Codes run on from tiles36.ts: **only add at the end**. */
import type { Def32 } from './tiles32.js';
const LAND = 'Landmarks', WAR = 'War';
export const TILES43: Def32[] = [
  ['oldgate', 'Ancient gate', null, false, '#8d8a83', LAND, 'door', '#5ab8ff', 20, 'A half-round arch of old blocks. Inside it a blue whirl turns – somebody has woken it.'],
  ['heroniche', 'Niche of a hero', null, true, '#8d8a83', LAND, 'statue', '#c4ccd8', 5, 'Who stood here is carved below. The light comes from nowhere.'],
  ['scriptdesk', 'Scribe’s desk', null, false, '#8a5f36', LAND, 'crates', '#7a5cc0', 10, 'A black quill stands in the ink. It does not belong to you.'],
  ['beacon', 'Beacon', null, false, '#8d8a83', WAR, 'brazier', '#ff9a3a', 40, 'Its fire can be seen for miles.'],
  ['siegetower', 'Siege tower', null, true, '#8a6f4a', WAR, 'crates', '#7a5236'],
  ['wardrum', 'War drums', 2, false, '#8a6f4a', WAR, 'crates', '#a8322a', undefined, 'Whoever beats them is heard across the field.'],
  ['warpavilion', 'Commander’s pavilion', null, true, '#8a6f4a', WAR, 'crates', '#8a2a3a'],
  ['toadhouse', 'Mushroom house', null, true, '#5f9a70', LAND, 'mushrooms', '#c8483a', 10, 'Somebody small lives here. The door reaches to your knee.'],
  ['shipbow', 'Stranded ship’s bow', null, true, '#d6bd85', LAND, 'planks', '#6a4a30'],
  ['hangcages', 'Hanging cages', null, false, '#54565c', LAND, 'fence', '#4a4d52', undefined, 'Not all of them are empty.'],
  ['golddial', 'Golden sundial', null, false, '#8d8a83', LAND, 'circle', '#d8b25a'],
  ['stonehead', 'Fallen stone head', null, true, '#8aa05a', LAND, 'statue', '#8f8a7c', undefined, 'It was part of something as tall as a mountain.'],
  ['chainedtome', 'Chained book', null, false, '#8d8a83', LAND, 'circle', '#9a5ae0', 5, 'The chains are there to keep it shut.'],
  ['lavafall', 'Fall of lava', null, true, '#4d2f28', 'Hazards', 'fire', '#ff7a2a', 25, 'Heat that can be felt ten steps away.'],
  ['wishwell', 'Wishing well', null, false, '#8aa05a', LAND, 'circle', '#7fd6ff', 5, 'Coins glitter far below.'],
  ['totemgate', 'Tusk gate', 1, false, '#8a6f4a', WAR, 'door', '#e0d6ba', undefined, 'You walk through under it.'],
  ['runetable', 'Rune table', null, false, '#8d8a83', LAND, 'circle', '#7fd6ff', 5, 'Three wheels of runes round a bowl. The right three call something.'],
];
