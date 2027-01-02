/**
 * APEX 4.10 – the hit points as the picture tells them. The server knows the end of an enemy's turn at once; the map plays it
 * blow by blow (state/stage.ts). The orb in the bar follows the map: first one is struck, then the life goes.
 */
import { useSyncExternalStore } from 'react';
import type { SceneSnapshot } from '../server/sceneRuntime';

type Life = NonNullable<SceneSnapshot['vitals']>;
/** From the release of a blow until weapon and body meet (HexScene3D: the flinch). */
export const IMPACT_MS = 260;
let shown: { scene: string; life: Life } | null = null;
const ears = new Set<() => void>(), timers = new Set<ReturnType<typeof setTimeout>>();
const set = (x: typeof shown) => { shown = x; for (const f of [...ears]) f(); };
const sum = (v?: Life[string]) => (v ? v.hp + v.temp + (v.es ?? 0) : 0);

/** The map shows these values now. */
export function showLife(scene: string, life: Life): void {
  const was = shown?.scene === scene ? shown.life : null, hurt = !!was && Object.keys(life).some((id) => was[id] && sum(life[id]) < sum(was[id]));
  if (!hurt) { for (const t of timers) clearTimeout(t); timers.clear(); set({ scene, life }); return; }
  const t = setTimeout(() => { timers.delete(t); set({ scene, life }); }, IMPACT_MS); timers.add(t);
}
/** No map, nothing to wait for. */
export function endLife(): void { for (const t of timers) clearTimeout(t); timers.clear(); set(null); }
/** What the orb shows: the picture's value while a map plays, else what the server says. */
export function useShownLife(scene: string | undefined, id: string, real: Life[string] | undefined): Life[string] | undefined {
  const s = useSyncExternalStore((f) => { ears.add(f); return () => ears.delete(f); }, () => shown, () => null);
  return (s && s.scene === scene && s.life[id]) || real;
}
