/**
 * APEX 3.2 – what grows and lies on each tile (nature3d.ts has the models). Reads the neighbours: a path is paved in its
 * middle and pebbly at its edges, reeds stand where water meets land, ferns gather under trees, moss and mushrooms on old
 * wood. Everything follows from the hex, so a map always looks the same. Purely visual.
 */
import * as THREE from 'three';
import type { HexKey } from '../../game/hex';
import type { Look } from '../../campaign/smartTiles';
import { beside, dirAngle, isPath } from '../../campaign/smartTiles';
import type { Biome } from './environment3d';
import type { Planter, RockLook } from './nature3d';

const TREES: Record<string, Array<[string, number]>> = {
  tree: [['CommonTree_1', 0.72], ['CommonTree_2', 0.68], ['CommonTree_3', 0.6], ['CommonTree_5', 0.72], ['CommonTree_4', 0.58], ['TwistedTree_2', 0.3], ['TallThick_1', 0.36]],
  pine: [['Pine_1', 0.72], ['Pine_2', 0.7], ['Pine_3', 0.72], ['Pine_4', 0.54], ['Pine_5', 0.6], ['GiantPine_1', 0.34], ['GiantPine_4', 0.33]],
  birch: [['Birch_1', 0.4], ['Birch_3', 0.42], ['Birch_5', 0.4]],
  orchard: [['CherryBlossom_2', 0.28], ['CherryBlossom_5', 0.27]],
  youngtree: [['CommonTree_3', 0.26], ['CommonTree_5', 0.3], ['CommonTree_1', 0.27]],
  youngpine: [['Pine_5', 0.24], ['Pine_4', 0.22], ['Pine_2', 0.24]],
  giantoak: [['CommonTree_1', 1.25], ['CommonTree_2', 1.2], ['TallThick_1', 0.62], ['TwistedTree_2', 0.5]],
  giantpine: [['GiantPine_1', 0.52], ['GiantPine_4', 0.5], ['Pine_1', 1.2]],
  deadtree: [['DeadTree_1', 0.46], ['DeadTree_2', 0.42], ['DeadTree_3', 0.36], ['DeadTree_4', 0.36]],
};
/** Trees with few triangles. */
const LIGHT = new Set(['CommonTree_3', 'CommonTree_5', 'Pine_5', 'Pine_4', 'Birch_5']);
const BUSHES = ['Bush_Common', 'Bush_Common_Flowers', 'Bush_Large', 'Bush_Large_Flowers', 'Bush_Long_1'];
const FLOWERS = ['Flower_1_Group', 'Flower_2_Group', 'Flower_3_Group', 'Flower_4_Group', 'Flower_7_Group'];
const TALL = ['Grass_Common_Tall', 'Grass_Wispy_Tall'];
/** Tiles whose old prop is replaced by plants and rocks. */
export const GROWS = new Set(['tree', 'youngtree', 'youngpine', 'giantoak', 'giantpine', 'pine', 'birch', 'orchard', 'deadtree', 'bush', 'boulder', 'rocks', 'rubble', 'undergrowth', 'tallgrass', 'wheat', 'flowers', 'swampwater', 'lilies', 'oldtree', 'fernery', 'reeds', 'mossrock', 'gravelpath', 'sand', 'snow']);
export const rockLook = (b: Biome): RockLook => (b === 'desert' ? 'sand' : b === 'snow' ? 'snow' : b === 'cave' || b === 'town' || b === 'hell' || b === 'ember' || b === 'underdark' || b === 'shadow' || b === 'clockwork' ? 'bare' : 'moss');
const isWet = (id: string) => /water|deep|shallow|lilies/.test(id);
const isTree = (id: string) => id in TREES;
const soft = (id: string) => /grass|undergrowth|flowers|tree$|^tree|pine|birch|orchard|bush|oak/.test(id);

export interface Spot { id: string; look: Look; k: HexKey; rnd: (i: number) => number; x: number; z: number; /** ground at a point of the hex */ y: (dx: number, dz: number) => number; biome: Biome;
  /** Season / scheme applied to a leaf colour. */ tint: (c: THREE.Color) => THREE.Color; /** 0 … 1: how much small stuff */ dense: number; /** only the lightest trees (weak devices) */ light?: boolean }

const BARREN = new Set<Biome>(['hell', 'ember', 'underdark', 'shadow', 'volcanic', 'sea', 'clockwork', 'redrock', 'cave', 'desert', 'snow', 'fungal', 'heaven']);
export function growOn(p: Planter, s: Spot): void {
  const { id, rnd } = s;
  const leaf = (hex: string, spread = 0.05, i = 0) => { const c = new THREE.Color(hex); c.offsetHSL((rnd(200 + i) - 0.5) * spread, (rnd(210 + i) - 0.5) * 0.12, (rnd(220 + i) - 0.5) * 0.1); return s.tint(c); };
  // APEX 3.6 – no grass at the foot of things where no grass grows
  const barren = BARREN.has(s.biome) && !/grass|wheat|flowers|reeds|fern|undergrowth|bush|lilies|tree|pine|birch|dream|moss/.test(id);
  const put = (name: string, dx: number, dz: number, size: number, c: THREE.Color, i: number, squash = 1, sink = 0) => barren && /^(Grass|Clover|Fern|Plant|Flower|Bush)/.test(name) ? undefined : p.add(name, s.x + dx, s.y(dx, dz) - sink, s.z + dz, rnd(300 + i) * 6.283, size, c, 0.86 + rnd(310 + i) * 0.28, squash);
  const ring = (i: number, r0: number, r1: number) => { const a = rnd(400 + i) * 6.283, r = r0 + rnd(420 + i) * (r1 - r0); return [Math.cos(a) * r, Math.sin(a) * r] as const; };
  const dry = s.biome === 'desert', cold = s.biome === 'snow';
  const GREEN = dry ? '#a8a04a' : cold ? '#6f8f62' : s.biome === 'swamp' ? '#6f8a3a' : '#7aa83e', DARK = cold ? '#4f7a5a' : '#4f8a3a';
  const few = (n: number) => Math.round(n * s.dense);

  if (isTree(id)) {
    const all = TREES[id], few1 = s.light ? all.filter(([m]) => LIGHT.has(m)) : all, list = few1.length ? few1 : all, [name, size] = list[Math.floor(rnd(1) * rnd(2) * list.length * 0.999 + (rnd(3) > 0.5 ? rnd(4) * list.length * 0.3 : 0)) % list.length];
    const [dx, dz] = ring(0, 0, 0.28), hue = /pine/.test(id) ? (/Giant/.test(name) ? '#3f7044' : '#3f7d46') : id === 'birch' ? '#a9b44a' : id === 'orchard' ? '#f2aec6' : /Thick/.test(name) ? '#5d9440' : /Twisted/.test(name) ? '#8cab45' : '#78a83c';
    put(name, dx, dz, size * (id.startsWith('giant') ? 0.92 + rnd(5) * 0.26 : 0.66 + rnd(5) * rnd(7) * 0.55 + rnd(9) * 0.32), leaf(hue, 0.07), 0, 0.94 + rnd(6) * 0.12, 0.04);
    for (let i = 0; i < few(3); i++) { const [x, z] = ring(10 + i, 0.55, 0.95); const r = rnd(30 + i); if (r < 0.4) put(id === 'pine' ? 'Fern_2' : 'Fern_1', x, z, 0.13 + r * 0.08, leaf(DARK), 10 + i); else if (r < 0.62) put(TALL[i % 2], x, z, 0.28, leaf(GREEN), 10 + i); else if (r < 0.74 && id !== 'deadtree') put('Mushroom_Common', x, z, 0.4, leaf('#fff'), 10 + i); else if (r < 0.84) put(`Pebble_Round_${1 + (i % 5)}`, x, z, 0.8, leaf('#fff'), 10 + i); }
    if (id === 'pine' && rnd(8) > 0.7) put('Mushroom_RedCap', ...ring(18, 0.5, 0.8), 0.22, leaf('#fff'), 18);
    return;
  }
  switch (id) {
    case 'oldtree': { put('CherryBlossom_5', 0, 0, 0.4, leaf('#86a83e', 0.03), 0, 1.05, 0.05); for (let i = 0; i < 4; i++) put(i % 2 ? 'Fern_1' : 'Mushroom_RedCap', ...ring(i, 0.6, 0.92), i % 2 ? 0.17 : 0.24, leaf(DARK), 4 + i); put('Mushroom_Laetiporus', 0.22, 0.2, 0.3, leaf('#fff'), 9, 1, -0.75); break; }
    case 'fernery': for (let i = 0; i < 9; i++) put(i % 4 === 3 ? 'Fern_2' : 'Fern_1', ...ring(i, 0.08, 0.86), 0.17 + rnd(i + 5) * 0.1, leaf(DARK, 0.05, i), i); break;
    case 'reeds': for (let i = 0; i < 12; i++) put(i % 3 ? 'Grass_Wispy_Tall' : 'Grass_Common_Tall', ...ring(i, 0.05, 0.92), 0.62 + rnd(i + 5) * 0.3, leaf('#93994f', 0.03, i), i, 1.35); break;
    case 'berrybush': put('Bush_Common', 0, 0, 1.0, leaf('#5f8a38'), 0, 1, 0.05); break;
    case 'mossrock': put(`Rock_Big_${1 + Math.floor(rnd(2) * 2)}`, 0, 0, 0.42, leaf('#fff'), 0, 1.35, 0.12); put('Rock_Medium_3', ...ring(1, 0.5, 0.65), 0.3, leaf('#fff'), 1, 1, 0.08); put('Bush_Common', ...ring(2, 0.5, 0.7), 0.45, leaf('#6b9a3c'), 2); put('Fern_1', ...ring(3, 0.7, 0.9), 0.18, leaf(DARK), 3); break;
    case 'gravelpath': put('RockPath_Round_Wide', 0, 0, 0.74, leaf('#fff'), 0, 1, 0.01); break;
    case 'fairyring': case 'runestone': case 'laundry': case 'doghouse': case 'archerytarget': case 'cookpot': for (let i = 0; i < 4; i++) put(i % 2 ? 'Clover_1' : 'Grass_Common_Short', ...ring(i, 0.5, 0.92), i % 2 ? 0.17 : 0.3, leaf(GREEN, 0.05, i), i); break;
    case 'bush': { const n = 1 + Math.round(rnd(1)); for (let i = 0; i < n; i++) { const b = BUSHES[Math.floor(rnd(2 + i) * BUSHES.length)]; const [x, z] = n > 1 ? ring(i, 0.2, 0.42) : [0, 0]; put(b, x, z, (/Large/.test(b) ? 0.46 : /Long/.test(b) ? 0.7 : 0.9) * (0.85 + rnd(5 + i) * 0.3), leaf('#6b9a3c', 0.06, i), i, 1, 0.05); } break; }
    case 'boulder': { const big = rnd(1) > 0.6; put(big ? `Rock_Big_${1 + Math.floor(rnd(2) * 2)}` : `Rock_Medium_${1 + Math.floor(rnd(2) * 4)}`, 0, 0, big ? 0.34 : 0.47, leaf('#fff'), 0, 0.9 + rnd(3) * 0.3, 0.12); if (rnd(4) > 0.4) put(`Rock_Medium_${1 + Math.floor(rnd(5) * 4)}`, ...ring(3, 0.6, 0.75), 0.16, leaf('#fff'), 3, 1, 0.05); if (!dry && s.biome !== 'cave') put(rnd(6) > 0.5 ? 'Fern_1' : 'Grass_Wispy_Short', ...ring(5, 0.7, 0.9), rnd(6) > 0.5 ? 0.14 : 0.35, leaf(GREEN), 5); break; }
    case 'rocks': for (let i = 0; i < 3; i++) put(`Rock_Medium_${1 + Math.floor(rnd(i) * 4)}`, ...ring(i, 0.15, 0.7), 0.09 + rnd(i + 5) * 0.09, leaf('#fff'), i, 0.8, 0.03); for (let i = 0; i < 5; i++) put(i % 2 ? `Pebble_Round_${i}` : ['Pebble_Square_1', 'Pebble_Square_4', 'Pebble_Square_6'][i >> 1], ...ring(10 + i, 0.2, 0.9), 0.7 + rnd(i + 20) * 0.7, leaf('#fff'), 10 + i); break;
    case 'rubble': for (let i = 0; i < 4; i++) put(`Rock_Medium_${1 + Math.floor(rnd(i) * 4)}`, ...ring(i, 0.05, 0.68), 0.12 + rnd(i + 5) * 0.12, leaf('#fff'), i, 0.75, 0.04); for (let i = 0; i < 7; i++) put(['Pebble_Square_1', 'Pebble_Square_4', 'Pebble_Square_6'][i % 3], ...ring(10 + i, 0.1, 0.92), 0.9 + rnd(i + 20) * 1.1, leaf('#fff'), 10 + i); break;
    case 'undergrowth': { for (let i = 0; i < 6; i++) { const r = rnd(i + 1), [x, z] = ring(i, 0.1 + i * 0.1, 0.4 + i * 0.09); if (r < 0.34) put('Fern_1', x, z, 0.15 + r * 0.14, leaf(DARK, 0.05, i), i); else if (r < 0.5) put('Fern_2', x, z, 0.2, leaf(DARK, 0.05, i), i); else if (r < 0.66) put('Plant_5', x, z, 0.36, leaf(GREEN), i); else if (r < 0.8) put('Bush_Common', x, z, 0.36, leaf('#6a9440', 0.05, i), i); else put(TALL[i % 2], x, z, 0.4, leaf(GREEN, 0.05, i), i); } if (rnd(40) > 0.75) put('Mushroom_RedCap', ...ring(8, 0.2, 0.7), 0.2, leaf('#fff'), 8); break; }
    case 'tallgrass': for (let i = 0; i < 6 + few(5); i++) put(i % 3 ? TALL[i % 2] : 'Grass_Common_Tall', ...ring(i, 0.05, 0.9), 0.36 + rnd(i + 60) * 0.18, leaf(dry ? '#c2ab58' : '#93a850', 0.05, i), i); if (rnd(3) > 0.6) put(FLOWERS[Math.floor(rnd(4) * 5)], ...ring(20, 0.2, 0.7), 0.3, leaf('#fff'), 20); break;
    case 'wheat': for (let i = 0; i < 8 + few(7); i++) put('Grass_Wheat', ...ring(i, 0.03, 0.92), 0.44 + rnd(i + 60) * 0.12, leaf('#dcb64e', 0.03, i), i); if (rnd(3) > 0.85) put('Flower_3_Group', ...ring(20, 0.2, 0.7), 0.28, leaf('#fff'), 20); break;
    case 'flowers': { const main = Math.floor(rnd(1) * 5); for (let i = 0; i < 4 + few(3); i++) put(FLOWERS[rnd(i + 2) > 0.35 ? main : Math.floor(rnd(i + 20) * 5)], ...ring(i, 0.05, 0.86), 0.24 + rnd(i + 50) * 0.12, leaf('#fff'), i); for (let i = 0; i < few(4); i++) put('Grass_Common_Short', ...ring(12 + i, 0.1, 0.9), 0.32, leaf(GREEN, 0.05, i), 12 + i); if (rnd(9) > 0.5) put('Clover_1', ...ring(30, 0.2, 0.8), 0.2, leaf('#fff'), 30); break; }
    case 'swampwater': if (rnd(1) > 0.35) { const a = rnd(2) * 6.28, n = 2 + few(3); for (let i = 0; i < n; i++) put('Grass_Wispy_Tall', Math.cos(a) * 0.55 + (rnd(i + 3) - 0.5) * 0.4, Math.sin(a) * 0.55 + (rnd(i + 6) - 0.5) * 0.4, 0.5 + rnd(i + 9) * 0.3, leaf('#7d8a45', 0.04, i), i, 1.25, 0.1); } if (rnd(3) > 0.6) for (let i = 0; i < 3; i++) put(i ? 'Plant_7' : 'Flower_6', ...ring(9 + i, 0, 0.6), 0.45, leaf('#fff'), 9, 1, -0.08); break;
    case 'lilies': for (let i = 0; i < 5; i++) put('Flower_6', ...ring(i, 0.05, 0.72), 0.36 + rnd(i + 9) * 0.3, leaf('#fff'), i, 1, -0.08); break;
    case 'log': case 'stump': put('Mushroom_Oyster', ...ring(1, 0.35, 0.5), 0.13, leaf('#fff'), 1); put('Fern_1', ...ring(2, 0.6, 0.85), 0.14, leaf(DARK), 2); break;
    case 'gravestone': case 'well': case 'shrine': case 'statue': case 'ruinwall': case 'fence': case 'stonewall': case 'palisade': for (let i = 0; i < few(3); i++) put(i % 2 ? 'Grass_Wispy_Short' : rnd(i + 3) > 0.5 ? 'Clover_1' : 'Grass_Common_Short', ...ring(i, 0.6, 0.9), i % 2 ? 0.4 : 0.26, leaf(GREEN, 0.05, i), i); break;
    case 'grass': {
      // open ground stays open: a little something on some hexes, more at the foot of trees and walls
      const near = beside(s.look, s.k, (n) => isTree(n) || n === 'bush' || n === 'boulder' || n === 'wall' || n === 'undergrowth').length, r = rnd(1);
      if (near && rnd(2) < 0.35 + near * 0.12) put(r < 0.45 ? 'Fern_1' : r < 0.7 ? 'Grass_Wispy_Short' : 'Plant_5', ...ring(1, 0.45, 0.85), r < 0.45 ? 0.13 : 0.34, leaf(r < 0.45 ? DARK : GREEN), 1);
      if (r > 0.86) put(FLOWERS[Math.floor(rnd(5) * 5)], ...ring(3, 0.2, 0.8), 0.2, leaf('#fff'), 3); else if (r > 0.76) put('Clover_1', ...ring(4, 0.2, 0.8), 0.16, leaf('#fff'), 4); else if (r < 0.07) put(`Rock_Medium_${1 + Math.floor(rnd(6) * 4)}`, ...ring(5, 0.3, 0.75), 0.07 + rnd(7) * 0.06, leaf('#fff'), 5, 0.8, 0.03);
      break;
    }
    case 'dirt': case 'mud': case 'sand': {
      const edges = beside(s.look, s.k, soft);
      for (const d of edges) for (let i = 0; i < 2; i++) { const a = dirAngle(d) + (rnd(d * 3 + i) - 0.5) * 0.9, r = 0.7 + rnd(d * 5 + i) * 0.16; if (rnd(d + i * 7) > 0.45) put(`Pebble_Round_${1 + Math.floor(rnd(d * 7 + i) * 5)}`, Math.cos(a) * r, Math.sin(a) * r, 0.6 + rnd(d + i) * 0.6, leaf('#fff'), d * 2 + i); else if (id === 'dirt') put('Grass_Common_Short', Math.cos(a) * 0.86, Math.sin(a) * 0.86, 0.26, leaf(GREEN, 0.05, i), d * 2 + i); }
      if (id === 'dirt' && s.biome !== 'cave' && rnd(1) > 0.5) { const [x, z] = ring(2, 0, 0.35); put(`RockPath_Round_Small_${1 + Math.floor(rnd(2) * 3)}`, x, z, 0.62, leaf('#fff'), 2, 1, 0.015); }
      if (id === 'sand' && rnd(1) > 0.8) put(rnd(2) > 0.5 ? 'Grass_Wispy_Short' : 'Plant_1', ...ring(3, 0.1, 0.7), 0.34, leaf('#b7a24c'), 3);
      break;
    }
    case 'cobbles': if (rnd(1) > 0.8 && beside(s.look, s.k, isPath).length < 6) put('Grass_Wispy_Short', ...ring(1, 0.6, 0.85), 0.24, leaf(GREEN), 1); break;
    case 'cavefloor': if (rnd(1) > 0.72) put(`Rock_Medium_${1 + Math.floor(rnd(2) * 4)}`, ...ring(1, 0.3, 0.8), 0.06 + rnd(3) * 0.07, leaf('#fff'), 1, 0.8, 0.02); if (rnd(4) > 0.9) put('Mushroom_Common', ...ring(5, 0.4, 0.8), 0.45, leaf('#fff'), 5); break;
    case 'shallow': case 'deep': case 'canalwater': break;
    default: break;
  }
  // reeds and stones where the water meets land that is not paved
  if (isWet(id) && id !== 'canalwater' && id !== 'swampwater') for (const d of beside(s.look, s.k, (n) => soft(n) || n === 'dirt' || n === 'mud' || n === 'sand')) {
    if (rnd(d + 70) < 0.35) continue;
    for (let i = 0; i < 2; i++) { const a = dirAngle(d) + (rnd(d * 3 + i + 80) - 0.5) * 0.8, r = 0.72 + rnd(d + i * 5 + 90) * 0.12, stone = rnd(d * 11 + i) > 0.6; put(stone ? `Rock_Medium_${1 + (d % 4)}` : 'Grass_Wispy_Tall', Math.cos(a) * r, Math.sin(a) * r, stone ? 0.1 : 0.42 + rnd(i + d) * 0.2, leaf('#8a9a48', 0.04, i), 60 + d * 2 + i, 1, 0.06); }
  }
}
