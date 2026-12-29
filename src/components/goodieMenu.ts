/** APEX 3.9 – the right-click on a secret that was found: get it out, walking up first; the GM can show a hidden one. */
import { goodie, type GoodieView } from '../campaign/goodies';
import { hexAt, hexCentre, tileLookup } from '../campaign/hexScene';
import type { SceneMap } from '../campaign/maps';
import { distance, hexKey, neighbors, parseKey } from '../game/hex';
import type { MapMenuItem } from './SceneSurface';

export function goodieMenu(o: { map: Omit<SceneMap, 'gmNotes'>; goodies: GoodieView[] | undefined; key: string; from: { x: number; y: number } | null; tokenId?: string; act: (input: Record<string, unknown>) => void; walk?: (x: number, y: number) => Promise<unknown> | void; busy?: (hex: string) => boolean; gm?: boolean }): MapMenuItem[] {
  const g = o.goodies?.find((x) => !x.open && hexKey(hexAt(o.map, x)) === o.key), def = goodie(g?.type); if (!g || !def) return [];
  const out: MapMenuItem[] = [], h = parseKey(o.key), here = o.from ? hexAt(o.map, o.from) : null, take = () => o.act({ action: 'goodie', id: g.id, tokenId: o.tokenId });
  if (here && o.tokenId) {
    if (distance(here, h) <= 1) out.push({ icon: def.icon, label: def.deed, note: def.hint, run: take });
    else if (o.walk) { const look = tileLookup(o.map), to = [h, ...neighbors(h)].filter((n) => look(hexKey(n))?.cost != null && !o.busy?.(hexKey(n))).sort((a, b) => distance(a, here) - distance(b, here))[0]; if (to) { const p = hexCentre(o.map, to); out.push({ icon: `👣${def.icon}`, label: `Walk over: ${def.deed.toLowerCase()}`, note: def.hint, run: () => { void Promise.resolve(o.walk!(p.x, p.y)).then((ok) => { if (ok !== false) take(); }); } }); } }
  }
  if (o.gm && g.hidden) out.push({ icon: '👁', label: `Let the players notice it (${def.label.toLowerCase()})`, run: () => o.act({ action: 'goodie', id: g.id, show: true }) });
  return out;
}
