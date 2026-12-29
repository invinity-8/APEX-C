/**
 * APEX 3.7 – what people build with here. A craft recolours only what was made – houses, furniture, floors, tents –
 * and leaves the land alone (that is the colour scheme's part): an inn on the Plane of Fire is basalt and brass, not
 * oak. Every land has its own; the GM can choose any other, mix colours or roll the dice.
 */
import type { ScenePalette } from './palette.js';

const C = (id: string, label: string, colors: string[], strength = 0.78) => ({ id, label, palette: { colors, strength } as ScenePalette });
export const CRAFTS = [
  C('basalt', 'Basalt & ember', ['#120c0b', '#3a2622', '#6b3a28', '#c8602a', '#ffc27a']), C('bone', 'Iron & bone', ['#140d0d', '#3b2422', '#6e4a40', '#b59c84', '#efe3cd']),
  C('ice', 'Ice & whalebone', ['#16242f', '#41657e', '#83aec6', '#cfe4ee', '#ffffff']), C('coral', 'Coral & shell', ['#0f2a35', '#2b6673', '#c0766c', '#eab9a2', '#fdf1e2']),
  C('sunstone', 'White stone & gold', ['#5a4628', '#a98a4e', '#d9c48e', '#f3ead2', '#ffffff'], 0.82), C('brass', 'Brass & steel', ['#1c1712', '#4d3f2b', '#8c6d38', '#cfa351', '#f6e2a6']),
  C('livingwood', 'Living wood & blossom', ['#1d1a2c', '#3d5a45', '#76955f', '#cfa3cf', '#fbeefa']), C('mushroom', 'Mushroom flesh', ['#1e1524', '#4d3a5c', '#8a6a92', '#cbb0a8', '#f5e6d2']),
  C('obsidian', 'Obsidian & violet', ['#08070d', '#241d38', '#473a6b', '#7f6fb5', '#cfc4f2']), C('ghostwood', 'Grey dead wood', ['#0f0f12', '#2f2f35', '#5a5a60', '#8f8e90', '#cfccc6']),
  C('sandstone', 'Sandstone & clay', ['#3a2214', '#7d5030', '#bb8650', '#e2bd86', '#faebcb']), C('redclay', 'Red clay', ['#2c120c', '#6b2e1c', '#a8512f', '#d58c5a', '#f4cf9f']),
  C('driftwood', 'Driftwood & whitewash', ['#22303a', '#5d6f76', '#a59f8f', '#dcd5c3', '#ffffff'], 0.65), C('jungle', 'Bamboo & palm leaf', ['#1c2212', '#47532a', '#8a8540', '#cdb768', '#f4eab6'], 0.7),
  C('bogoak', 'Bog oak & moss', ['#10130c', '#2c2f1d', '#51502f', '#83805a', '#c4c09c'], 0.7), C('crystal', 'Cut crystal', ['#0d1b2c', '#24507a', '#4d9cc4', '#a5dcec', '#f2feff']),
];
/** What each land builds with; lands not listed build with oak, stone and tile as drawn. */
const LOCAL: Record<string, string> = { fire: 'basalt', ash: 'basalt', hell: 'bone', snow: 'ice', frozenhell: 'ice', glacier: 'ice', sea: 'coral', coast: 'driftwood', heaven: 'sunstone', air: 'sunstone', clockwork: 'brass', fey: 'livingwood', blossom: 'livingwood', fungal: 'mushroom', underdark: 'obsidian', crystal: 'crystal', astral: 'crystal', shadow: 'ghostwood', bloodmoor: 'ghostwood', graveland: 'ghostwood', desert: 'sandstone', oasis: 'sandstone', salt: 'sandstone', savanna: 'redclay', redrock: 'redclay', jungle: 'jungle', swamp: 'bogoak' };
export const craftOf = (biome: string | undefined | null): ScenePalette | undefined => { const c = CRAFTS.find((x) => x.id === LOCAL[biome ?? '']); return c ? { ...c.palette, colors: [...c.palette.colors] } : undefined; };

const hsl = (h: number, s: number, l: number) => { const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h * 12) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return `#${f(0)}${f(8)}${f(4)}`; };
/** A scheme from the dice: a dark ground tone, a main colour, a related or an opposite accent, a light. Same seed → same colours. */
export function rollColours(seed: number, strength = 0.7): ScenePalette {
  let s = (seed ^ 0x9e3779b9) >>> 0; const r = () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; }; for (let i = 0; i < 3; i++) r();
  const h = r(), kin = [0.08, 0.5, 0.33, -0.1][Math.floor(r() * 4)], sat = 0.18 + r() * 0.4;
  return { colors: [hsl((h + 0.95) % 1, sat * 0.7, 0.08), hsl(h, sat, 0.25), hsl((h + kin / 2 + 1) % 1, sat, 0.44), hsl((h + kin + 1) % 1, sat * 1.1, 0.65), hsl((h + kin + 1) % 1, sat * 0.6, 0.9)], strength };
}
