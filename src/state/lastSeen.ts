/**
 * APEX 3.0 – creatures that went out of sight stay on the map as grey figures where the viewer last saw them. This is
 * purely the viewer's own memory: it is built from the views this browser already received (the server never sends a
 * hidden position), costs nothing on the server and is forgotten with the scene.
 */
import { useMemo, useRef } from 'react';
import type { SceneSnapshot } from '../server/sceneRuntime';
import type { SceneFigure } from '../server/sceneLocal';
import { hexAt } from '../campaign/hexScene';
import { ORIGIN, hexKey, hexesInRange } from '../game/hex';

export interface Ghost { figure: SceneFigure; round: number }
export interface Memory { scene: string; seen: Map<string, Ghost>; fight: string | null }
/** Rounds after which a sighting is too old to matter. */
export const GHOST_ROUNDS = 3;

/** Next memory from the last one and a new view (pure). `alive`: ids still in the turn order (null = no initiative). */
export function remember(prev: Memory | null, snap: SceneSnapshot, fight: string | null, round: number, alive: Set<string> | null): { memory: Memory; ghosts: Ghost[] } {
  const scene = snap.scene?.id ?? '';
  const seen = new Map(prev && prev.scene === scene && prev.fight === fight ? prev.seen : []);
  const now = new Set<string>();
  for (const f of snap.figures ?? []) if (f.kind === 'enemy') { now.add(f.id); if (f.condition === 'down') seen.delete(f.id); else seen.set(f.id, { figure: f, round }); }
  const map = snap.scene?.map;
  const visible = new Set<string>();
  if (map?.hex && snap.fog) hexesInRange(ORIGIN, map.hex.radius).forEach((h, i) => { if (snap.fog![i] === 'v') visible.add(hexKey(h)); });
  const ghosts: Ghost[] = [];
  for (const [id, g] of seen) {
    if (now.has(id)) continue;
    const empty = !!map?.hex && visible.has(hexKey(hexAt(map, g.figure)));
    // gone from the turn order, too long ago, or (outside a fight) the place is plainly empty
    if ((alive && !alive.has(`npc-${id}`)) || round - g.round > GHOST_ROUNDS || (!alive && empty)) { seen.delete(id); continue; }
    ghosts.push(g);
  }
  return { memory: { scene, seen, fight }, ghosts };
}

export function useLastSeen(snap: SceneSnapshot | null | undefined, encounter: { id: string; round: number; participants: Array<{ id: string }> } | null): Ghost[] {
  const memory = useRef<Memory | null>(null);
  return useMemo(() => {
    if (!snap?.scene || snap.scene.category !== 'battle') return [];
    const r = remember(memory.current, snap, encounter?.id ?? null, encounter?.round ?? 0, encounter ? new Set(encounter.participants.map((p) => p.id)) : null);
    memory.current = r.memory;
    return r.ghosts;
  }, [snap?.scene?.id, snap?.figures, snap?.fog, encounter]); // eslint-disable-line react-hooks/exhaustive-deps
}
