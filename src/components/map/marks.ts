/** APEX 4.0 – hold Shift: everything on the map one can do something with lights up, with its name. */
import { decodeTiles, hexAt, hexCentre } from '../../campaign/hexScene';
import { goodie, type GoodieView } from '../../campaign/goodies';
import type { SceneMap } from '../../campaign/maps';
import { hexKey, parseKey, type HexKey } from '../../game/hex';
import { deedsFor } from '../../game/things';

export interface MapMark { key: HexKey; label: string; icon: string; tone: 'door' | 'box' | 'thing' | 'item' }
/** Trees, walls and plants can be felled or burnt, too – but nobody looks for them. */
const DULL = /tree|grass|bush|hedge|fern|reed|vine|log|stump|flower|undergrowth|wall|palisade|fence$|rock|boulder|splinter|rubble|haystack|crop|cactus|bamboo|mushroom|shroom|roots|kelp|coral|cottage|timberhouse|barn$|windmill|shop$|pillar|column|crystal|stalag|bones?$|remains|skull|tent|bedroll|carpet|rug|web/;
export function marksOf(map: Pick<SceneMap, 'hex' | 'width' | 'height'>, o: { fog?: string[] | null; seen: (k: HexKey) => boolean; items?: Array<{ name: string; x: number; y: number }>; goodies?: GoodieView[] }): MapMark[] {
  const out: MapMark[] = [], at = new Set<HexKey>(), add = (m: MapMark) => { if (!at.has(m.key)) { at.add(m.key); out.push(m); } }; if (!map.hex) return out;
  for (const i of o.items ?? []) add({ key: hexKey(hexAt(map, i)), label: i.name, icon: '✋', tone: 'item' });
  for (const g of o.goodies ?? []) if (!g.open) { const d = goodie(g.type); if (d) add({ key: hexKey(hexAt(map, g)), label: d.label, icon: d.icon, tone: 'item' }); }
  for (const [k, t] of decodeTiles(map.hex)) {
    if (!o.seen(k)) continue; if (t.id === 'obelisk') { add({ key: k, label: 'Obelisk', icon: '◭', tone: 'thing' }); continue; } if (/^stairs|ladder/.test(t.id)) { add({ key: k, label: t.label, icon: '🪜', tone: 'door' }); continue; }
    if (DULL.test(t.id)) continue; const deeds = deedsFor(t.id); if (!deeds.length || deeds.some((d) => d.deed === 'fell')) continue; const door = deeds.some((d) => /door|shut|unshut/i.test(d.deed)), box = deeds.some((d) => d.deed === 'open');
    add({ key: k, label: t.label, icon: door ? '🚪' : box ? '🧰' : '🔎', tone: door ? 'door' : box ? 'box' : 'thing' });
  }
  return out.slice(0, 90);
}
export const markPoint = (map: Pick<SceneMap, 'hex' | 'width' | 'height'>, m: MapMark) => hexCentre(map as SceneMap, parseKey(m.key));
export const MARK_COLOUR: Record<MapMark['tone'], string> = { door: '#8fd3ff', box: '#ffd36a', thing: '#e8dcc0', item: '#9dffb0' };
