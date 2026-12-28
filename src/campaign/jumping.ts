/** APEX 3.4 – jumping: shared by the server (it decides) and the pointer on the map (it tells beforehand). */
import type { SceneMap } from './maps.js';
import type { CharacterSheet } from '../game/sheet.js';
import { HAZARD, heightLookup, hexAt, hexLine, passable, tileLookup } from './hexScene.js';
import { vaultable } from './climbing.js';
import { hexKey } from '../game/hex.js';

/** How far and how hard a jump is: a running long jump of Strength feet (at least 10 ft; three times that with Jump). */
export function jumpPlan(map: Omit<SceneMap, 'gmNotes'>, from: { x: number; y: number }, to: { x: number; y: number }, sheet: CharacterSheet, magic: boolean): { ft: number; dc: number; edge: number; tile?: string } | string {
  const a = hexAt(map, from), b = hexAt(map, to), line = hexLine(a, b), ft = (line.length - 1) * (map.unitsPerCell || 5), look = tileLookup(map), h = heightLookup(map);
  const str = Number(/\d+/.exec(sheet.attributes.find((x) => /^str/i.test(x.name.trim()))?.value ?? '')?.[0]) || 10, max = Math.max(10, Math.floor(str / 5) * 5) * (magic ? 3 : 1);
  if (!ft) return 'needs somewhere to jump to.';
  if (ft > max) return `can jump ${max} ft (that is ${ft} ft).`;
  if (!passable(map, b)) return `cannot land on ${look(hexKey(b))?.label.toLowerCase() ?? 'nothing'}.`;
  const up = (h(hexKey(b)) - h(hexKey(a))) * 5;
  if (up > 5) return `cannot jump ${Math.round(up)} ft up – climb it.`;
  const between = line.slice(1, -1), wall = between.find((x) => { const t = look(hexKey(x)); return t && t.cost === null && !HAZARD.test(t.id) && !vaultable(t) || (h(hexKey(x)) - h(hexKey(a))) * 5 > 5; });
  if (wall) return `cannot jump through ${look(hexKey(wall))?.label.toLowerCase() ?? 'that'}.`;
  const at = between.findIndex((x) => look(hexKey(x))?.cost === null), tile = at >= 0 ? look(hexKey(between[at]))!.id : undefined;
  return { ft, dc: tile || ft > max / 2 || up > 2 ? 10 + (ft > (max * 2) / 3 ? 5 : 0) : 0, edge: at >= 0 ? at : Math.max(0, line.length - 2), ...(tile ? { tile } : {}) };
}
