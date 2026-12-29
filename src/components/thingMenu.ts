/** APEX 3.6 – the right-click menu of a thing on the map (rules: game/things.ts). */
import { hexAt, hexCentre, tileLookup } from '../campaign/hexScene';
import type { SceneMap } from '../campaign/maps';
import { distance, hexKey, neighbors, parseKey } from '../game/hex';
import { deedsFor, worthAsking, type Deed } from '../game/things';
import type { MapIntent, MapMenuItem } from './SceneSurface';

export interface ThingContext {
  map: Omit<SceneMap, 'gmNotes'>; /** where the acting character stands (null: the GM's own hand) */ from: { x: number; y: number } | null;
  act: (deed: Deed, hex: string) => void; /** walk to a point (undefined: cannot walk now) */ walk?: (x: number, y: number) => void; busy?: (hex: string) => boolean;
}
/** What can be done with the thing on a hex; null = nothing special here, the usual click applies. */
export function thingMenu(c: ThingContext, key: string): MapMenuItem[] | null {
  if (!c.map.hex) return null; const look = tileLookup(c.map), tile = look(key); if (!tile || c.busy?.(key)) return null;
  const deeds = deedsFor(tile.id), free = tile.cost !== null; if (!deeds.length || (free && !worthAsking(tile.id) && c.from)) return null;
  const h = parseKey(key), here = c.from ? hexAt(c.map, c.from) : null, near = !here || distance(here, h) <= 1, items: MapMenuItem[] = [];
  if (free && c.walk && c.from) { const p = hexCentre(c.map, h); items.push({ icon: '👣', label: `Go there (${tile.label.toLowerCase()})`, run: () => c.walk!(p.x, p.y) }); }
  if (near) for (const d of deeds) items.push({ icon: d.icon, label: `${d.label}${d.deed === 'look' || d.deed === 'light' || d.deed === 'smash' ? ` – ${tile.label.toLowerCase()}` : ''}`, ...(d.check && here ? { note: `${d.check.skill[0].toUpperCase()}${d.check.skill.slice(1)} DC ${d.check.dc}` } : d.free && here ? { note: 'free' } : {}), run: () => c.act(d.deed, key) });
  else if (!free && c.walk && here) {
    const to = neighbors(h).filter((n) => look(hexKey(n))?.cost != null && !c.busy?.(hexKey(n))).sort((a, b) => distance(a, here) - distance(b, here))[0]; if (!to) return null; const p = hexCentre(c.map, to);
    items.push({ icon: '👣', label: `Walk up to it – ${tile.label.toLowerCase()}`, run: () => c.walk!(p.x, p.y) });
  }
  return items.length ? items : null;
}
/** Getting over or onto it (vault, climb) stays possible: added when the usual click would move there. */
export const withWay = (items: MapMenuItem[], usual: MapIntent | null, go: () => void): MapMenuItem[] => (usual?.tone === 'move' && !items.some((i) => i.icon === '👣') ? [...items, { icon: usual.icon, label: usual.label, run: go }] : items);
