/** APEX 3.9 – the right-click on a secret that was found: get it out, walking up first; the GM can show a hidden one. */
import { goodie, type GoodieView } from '../campaign/goodies';
import { hexAt, hexCentre, tileLookup } from '../campaign/hexScene';
import type { SceneMap } from '../campaign/maps';
import { distance, hexKey, neighbors, parseKey } from '../game/hex';
import type { MapMenuItem } from './SceneSurface';

export function goodieMenu(o: { map: Omit<SceneMap, 'gmNotes'>; goodies: GoodieView[] | undefined; key: string; from: { x: number; y: number } | null; tokenId?: string; act: (input: Record<string, unknown>) => void; walk?: (x: number, y: number) => Promise<unknown> | void; busy?: (hex: string) => boolean; gm?: boolean }): MapMenuItem[] {
  const g = o.goodies?.find((x) => !x.open && hexKey(hexAt(o.map, x)) === o.key), def = goodie(g?.type); if (!g || !def) return [];
  const out: MapMenuItem[] = [], h = parseKey(o.key), here = o.from ? hexAt(o.map, o.from) : null, take = (way?: string) => o.act({ action: 'goodie', id: g.id, tokenId: o.tokenId, ...(way ? { way } : {}) });
  if (here && o.tokenId) {
    // APEX 4.4 – more than one way: a line for each; what this hero has failed at is grey (a lock can be tried again with a lockpick)
    if (distance(here, h) <= 1) { if (def.ways) for (const w of def.ways) { const tried = !!g.failed?.includes(w.id), lock = w.skill?.includes('tools'); out.push({ icon: w.icon, label: `${w.label}${w.dc ? ` · DC ${w.dc}` : ''}`, note: tried ? (lock ? 'Another try: it costs a lockpick if it fails' : 'You have tried. Somebody else may') : lock ? 'Dexterity – with thieves’ tools or a lockpick' : def.hint, ...(tried && !lock ? { disabled: true } : {}), run: () => take(w.id) }); } else out.push({ icon: def.icon, label: def.deed, note: def.hint, run: () => take() }); }
    else if (o.walk) { const look = tileLookup(o.map), to = [h, ...neighbors(h)].filter((n) => look(hexKey(n))?.cost != null && !o.busy?.(hexKey(n))).sort((a, b) => distance(a, here) - distance(b, here))[0]; if (to) { const p = hexCentre(o.map, to); out.push({ icon: `👣${def.icon}`, label: `Walk over: ${def.deed.toLowerCase()}`, note: def.hint, run: () => { void Promise.resolve(o.walk!(p.x, p.y)).then((ok) => { if (ok !== false && !def.ways) take(); }); } }); } }
  }
  if (o.gm && def.ways && o.tokenId && here && distance(here, h) <= 1) out.push({ icon: '👑', label: 'Let it open (no check)', run: () => take() });
  if (o.gm && g.hidden) out.push({ icon: '👁', label: `Let the players notice it (${def.label.toLowerCase()})`, run: () => o.act({ action: 'goodie', id: g.id, show: true }) });
  return out;
}
