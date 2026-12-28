/** APEX 3.5 – 12 lands: each a few rules on the same tools as layouts32.ts. Same seed → same map. */
import { ORIGIN, distance, hexKey, hexesInRange, neighbors, type Axial, type HexKey } from '../game/hex.js';
import type { HexSceneData, TileId } from './hexScene.js';
import type { LayoutTools } from './layouts32.js';

export const LAYOUTS35 = [
  { id: 'volcano', label: 'Wild · Fire mountain (lava, basalt, vents)' }, { id: 'ashforest', label: 'Wild · Burnt forest under ash' }, { id: 'glacier', label: 'Wild · Glacier with crevasses' }, { id: 'redcanyon', label: 'Wild · Red canyon with rock needles' },
  { id: 'saltflats', label: 'Wild · Salt flats and dragon bones' }, { id: 'jungletemple', label: 'Site · Overgrown jungle temple' }, { id: 'mushroomwood', label: 'Wild · Giant mushroom wood' }, { id: 'crystalcave', label: 'Site · Crystal cave with a lake' },
  { id: 'coralshore', label: 'Wild · Coral shore at low tide' }, { id: 'easterngarden', label: 'Site · Temple garden with a red gate' }, { id: 'hotsprings', label: 'Wild · Hot springs on terraces' }, { id: 'spireisles', label: 'Wild · Stone towers over the mist' },
] as const;
export type Layout35 = (typeof LAYOUTS35)[number]['id'];

export function layout35(preset: string, r: number, seed: number, T: LayoutTools): HexSceneData | null {
  const at = (i: number, salt = 0) => T.hash(i, salt + 900, seed), rnd = (h: Axial, s: number) => T.hash(h.q * 131 + s, h.r * 57 - s * 3, seed), n = (h: Axial, s: number, o = 0) => T.noise(h.q / s + o, h.r / s - o, seed);
  const tiles = new Map<HexKey, TileId>(), all = hexesInRange(ORIGIN, r), get = (h: Axial) => tiles.get(hexKey(h)), set = (h: Axial, t: TileId, force = true) => { if (distance(h, ORIGIN) <= r && (force || !get(h))) tiles.set(hexKey(h), t); };
  const polar = (a: number, d: number): Axial => { const y = (Math.sin(a) * d) / 0.866, x = Math.cos(a) * d; return { q: Math.round(x - y / 2), r: Math.round(y) }; }, row = (h: Axial) => h.r + Math.round(h.q / 2), t0 = at(1, 1) * 6.283;
  const way = (a: Axial, b: Axial, t: TileId, wide = 0) => { const m = { q: Math.round((a.q + b.q) / 2 + (at(a.q + 7, b.r) - 0.5) * r * 0.5), r: Math.round((a.r + b.r) / 2 + (at(a.r + 3, b.q) - 0.5) * r * 0.5) }; for (const h of [...T.line(a, m), ...T.line(m, b)]) for (const x of hexesInRange(h, wide)) set(x, t); };
  const strew = (count: number, t: TileId, salt: number, ok: (h: Axial) => boolean = () => true) => { const free = all.filter((h) => !get(h) && ok(h)); for (let i = 0; i < count && free.length; i++) set(free.splice(Math.floor(at(i, salt) * free.length), 1)[0], t); };
  const done = (ground: (h: Axial) => TileId, level?: (h: Axial) => number) => { const d = T.encode((h) => get(h) ?? ground(h)); return level ? T.levels(d, (h) => Math.max(0, Math.round(level(h)))) : d; };
  const many = (k: number) => Math.max(1, Math.round((k * r) / 10));
  switch (preset as Layout35) {
    case 'volcano': {
      const c = polar(t0, r * 0.35), peak = (h: Axial) => Math.max(0, (r * 0.62 - distance(h, c)) * 1.15);
      for (const h of hexesInRange(c, 1)) set(h, 'lava');
      way(c, polar(t0 + 2.6, r), 'lava'); way(c, polar(t0 - 2.2, r), 'lava'); way(polar(t0 + 4, r), polar(t0 + 1.2, r), 'basalt');
      strew(many(7), 'obsidianspire', 3, (h) => distance(h, c) > 2); strew(many(6), 'ventrock', 4, (h) => distance(h, c) > 2); strew(many(5), 'burnttree', 5, (h) => distance(h, c) > r * 0.6); strew(many(8), 'boulder', 6);
      return done((h) => (n(h, 3, 2) > 0.52 ? 'ash' : 'basalt'), (h) => (distance(h, c) <= 1 ? peak(c) - 2 : get(h) === 'lava' ? peak(h) - 0.6 : peak(h)));
    }
    case 'ashforest': {
      way(polar(t0, r), polar(t0 + 3.2, r), 'dirt'); strew(many(26), 'burnttree', 3); strew(many(7), 'log', 4); strew(many(4), 'ventrock', 5); strew(many(4), 'stump', 6); strew(many(5), 'boulder', 7);
      return done((h) => (n(h, 3) > 0.7 ? 'dirt' : rnd(h, 2) > 0.95 ? 'undergrowth' : 'ash'), (h) => n(h, 5, 4) * 4 - 1);
    }
    case 'glacier': {
      const crack = (h: Axial) => Math.abs(row(h) + Math.sin(h.q / 2.4 + t0) * 2 - r * 0.28) < 0.9 || Math.abs(h.q + Math.sin(h.r / 2 + t0) * 1.7 + r * 0.45) < 0.7;
      for (const h of all) if (crack(h) && rnd(h, 1) > 0.12) set(h, 'pit');
      strew(many(9), 'icespire', 3); strew(many(3), 'frozenfall', 4, (h) => row(h) < -r * 0.3); strew(many(5), 'boulder', 5);
      return done((h) => (n(h, 4, 1) > 0.55 ? 'ice' : 'snow'), (h) => (get(h) === 'pit' ? 0 : Math.max(0, (-row(h) + r * 0.1) * 0.42) + n(h, 4, 6) * 2));
    }
    case 'redcanyon': {
      const mid = (h: Axial) => h.q + Math.round(Math.sin(h.r / 3 + t0) * 2.4) + Math.round(h.r / 2), wide = 2;
      for (const h of all) if (Math.abs(mid(h)) === 0 && rnd(h, 1) > 0.25) set(h, 'shallow');
      strew(many(7), 'hoodoo', 3, (h) => Math.abs(mid(h)) > wide); strew(1, 'rockarch', 4, (h) => Math.abs(mid(h)) === 1); strew(many(3), 'cactus', 5); strew(1, 'ribcage', 6, (h) => Math.abs(mid(h)) <= wide); strew(many(5), 'boulder', 7); strew(many(4), 'tallgrass', 8, (h) => Math.abs(mid(h)) <= wide);
      return done((h) => (n(h, 3) > 0.78 ? 'sand' : 'redsand'), (h) => { const d = Math.abs(mid(h)); return d <= wide ? 0 : Math.min(7, 3 + Math.floor((d - wide) / 2.5) * 2) + (n(h, 3, 5) > 0.7 ? 1 : 0); });
    }
    case 'saltflats': {
      const bones = polar(t0, r * 0.35); set(bones, 'dragonskull'); for (let i = 1; i <= 4; i++) set({ q: bones.q - i, r: bones.r + (i % 2) }, 'ribcage');
      for (const h of all) if (!get(h) && n(h, 3.5, 3) > 0.74) set(h, 'shallow'); strew(many(4), 'hoodoo', 3, (h) => distance(h, ORIGIN) > r * 0.5); strew(many(4), 'bones', 4); strew(many(3), 'rocks', 5);
      return done(() => 'salt', (h) => (n(h, 6, 2) > 0.66 && get(h) !== 'shallow' ? 1 : 0));
    }
    case 'jungletemple': {
      const half = Math.max(3, Math.round(r * 0.42)), d = (h: Axial) => distance(h, ORIGIN);
      for (const h of all) { if (d(h) === half && rnd(h, 1) > 0.45) set(h, rnd(h, 2) > 0.4 ? 'brokenpillar' : 'rubble'); else if (d(h) < half) set(h, rnd(h, 3) > 0.8 ? 'mossground' : 'stone'); }
      set(ORIGIN, 'altar'); set({ q: 0, r: -half + 1 }, 'giantface'); set({ q: half - 1, r: 0 }, 'giantface'); for (const [q, r2] of [[1, -2], [-1, 2], [2, -1], [-2, 1]]) set({ q, r: r2 }, 'brazier');
      way({ q: 0, r: half }, { q: -Math.round(r / 2), r: r }, 'stone'); way(polar(t0, r), polar(t0 + 1.3, r), 'shallow');
      strew(many(16), 'jungletree', 3, (h) => d(h) > half + 1); strew(many(6), 'bigflower', 4, (h) => d(h) > half); strew(many(7), 'bamboo', 5, (h) => d(h) > half); strew(many(8), 'fernery', 6, (h) => d(h) > half);
      return done((h) => (rnd(h, 7) > 0.86 ? 'undergrowth' : 'mossground'), (h) => (d(h) < 2 ? 2 : d(h) < half ? 1 : n(h, 5, 4) * 2.4 - 0.6));
    }
    case 'mushroomwood': {
      way(polar(t0, r), polar(t0 + 2.9, r), 'dirt'); for (const h of all) if (!get(h) && n(h, 3, 8) > 0.8) set(h, 'swampwater');
      strew(many(16), 'giantshroom', 3); strew(many(10), 'glowcaps', 4); strew(many(5), 'mushrooms', 5); strew(many(4), 'log', 6); strew(1, 'fairyring', 7);
      return done((h) => (n(h, 3, 2) > 0.6 ? 'mossground' : 'mycelium'), (h) => n(h, 4.5, 5) * 3.4 - 0.9);
    }
    case 'crystalcave': {
      const wild = (h: Axial) => distance(h, ORIGIN) + n(h, 2.6, 3) * 4 > r + 1.2, lake = polar(t0, r * 0.38);
      for (const h of all) if (wild(h)) set(h, 'cavewall'); for (const h of hexesInRange(lake, 2)) if (get(h) !== 'cavewall') set(h, distance(h, lake) < 2 ? 'deep' : 'shallow');
      strew(many(9), 'crystalcluster', 3); strew(many(6), 'crystals', 4); strew(many(5), 'stalagmite', 5); strew(many(4), 'glowcaps', 6);
      return done((h) => (n(h, 3) > 0.6 ? 'crystalfloor' : 'cavefloor'), (h) => (get(h) === 'cavewall' || /deep|shallow/.test(get(h) ?? '') ? 0 : n(h, 4, 7) > 0.62 ? 2 : 0));
    }
    case 'coralshore': {
      const sea = (h: Axial) => row(h) + Math.sin(h.q / 2.6 + t0) * 1.6 - r * 0.3;
      for (const h of all) if (sea(h) > 3) set(h, 'deep'); else if (sea(h) > 0.8) set(h, 'shallow');
      strew(many(10), 'coral', 3, (h) => sea(h) > -4); strew(many(6), 'tidepool', 4, (h) => sea(h) > -3.5); strew(many(2), 'giantshell', 5, (h) => sea(h) > -5); strew(many(6), 'palm', 6, (h) => sea(h) < -4); strew(many(4), 'driftwood', 7); strew(many(4), 'rocks', 8);
      return done((h) => (sea(h) < -r * 0.75 && rnd(h, 2) > 0.3 ? 'grass' : 'sand'), (h) => (sea(h) > -1 ? 0 : Math.min(4, (-sea(h) - 1) * 0.3) + n(h, 3, 4)));
    }
    case 'easterngarden': {
      const pond = polar(t0, r * 0.45); for (const h of hexesInRange(pond, 2)) set(h, rnd(h, 1) > 0.75 ? 'lilies' : 'shallow'); set(pond, 'rocks');
      way({ q: Math.round(r / 2), r: -r }, { q: -Math.round(r / 2), r: r }, 'gravelpath'); set(ORIGIN, 'redgate'); set({ q: Math.round(r / 2) - 1, r: -r + 2 }, 'redgate'); const hut = { q: -Math.round(r * 0.45), r: -Math.round(r * 0.1) };
      for (const h of hexesInRange(hut, 2)) if (get(h) !== 'gravelpath') set(h, 'wood'); set(hut, 'shrine'); for (const x of neighbors(hut).slice(0, 2)) set(x, 'prayercandles');
      strew(many(6), 'stonelantern', 3, (h) => neighbors(h).some((x) => get(x) === 'gravelpath')); strew(many(8), 'orchard', 4); strew(many(10), 'bamboo', 5, (h) => distance(h, ORIGIN) > r * 0.6); strew(many(4), 'mossrock', 6); strew(many(3), 'bench', 7);
      return done((h) => (n(h, 3, 2) > 0.52 ? 'rakedsand' : 'mossground'), (h) => (get(h) === 'gravelpath' || get(h) === 'shallow' || get(h) === 'lilies' ? 0 : n(h, 5, 6) > 0.64 ? 1 : 0));
    }
    case 'hotsprings': {
      const step = (h: Axial) => Math.max(0, Math.floor((r * 0.75 - row(h) + Math.sin(h.q / 2 + t0) * 1.4) / 3.2));
      for (let i = 0; i < many(5) + 2; i++) { const c = polar(at(i, 2) * 6.283, r * (0.15 + at(i, 3) * 0.7)); set(c, 'hotspring'); for (const h of neighbors(c)) if (rnd(h, 4) > 0.45) set(h, 'shallow', false); }
      way(polar(1.6, r), polar(4.6, r), 'gravelpath'); strew(many(7), 'pine', 5); strew(many(5), 'boulder', 6); strew(many(2), 'bench', 7); strew(1, 'yurt', 8);
      return done((h) => (n(h, 3) > 0.6 ? 'rocks' : n(h, 4, 3) > 0.5 ? 'snow' : 'grass'), (h) => step(h) * 1.5);
    }
    case 'spireisles': {
      const isles = Array.from({ length: 5 + Math.round(r / 4) }, (_, i) => ({ c: i ? polar(t0 + i * 2.4, r * (0.3 + 0.62 * ((i * 0.618) % 1))) : ORIGIN, size: 1 + Math.round(at(i, 5) * 1.6) + (i ? 0 : 1), up: 5 + Math.round(at(i, 6) * 3) }));
      const isle = (h: Axial) => isles.find((x) => distance(h, x.c) <= x.size);
      for (let i = 1; i < isles.length; i++) { const to = [...isles.slice(0, i)].sort((a, b) => distance(a.c, isles[i].c) - distance(b.c, isles[i].c))[0]; for (const h of T.line(isles[i].c, to.c)) if (!isle(h)) set(h, 'bridge'); isles[i].up = to.up + (i % 2 ? 1 : 0); }
      strew(many(7), 'pine', 3, (h) => !!isle(h)); strew(many(4), 'mossrock', 4, (h) => !!isle(h)); set(ORIGIN, 'shrine');
      return done((h) => (isle(h) ? (rnd(h, 2) > 0.8 ? 'tallgrass' : 'grass') : 'pit'), (h) => { const x = isle(h); if (x) return x.up; if (get(h) === 'bridge') { const near = [...isles].sort((a, b) => distance(a.c, h) - a.size - distance(b.c, h) + b.size)[0]; return near.up; } return 0; });
    }
    default: return null;
  }
}
