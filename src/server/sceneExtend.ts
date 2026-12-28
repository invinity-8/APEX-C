/**
 * APEX 3.5 – a map that grows (op scene-turn, `extendAsk` / `extendDecide`): a player who wants to walk off the edge asks
 * the GM; with a yes the land goes on in the style of the edge (campaign/extend.ts) and everything on the map moves along.
 */
import type { AuthUser, Repo } from './repo.js';
import type { SceneDefinition, SceneResult } from './scenes.js';
import type { GameState } from '../game/types.js';
import { MAX_HEX_RADIUS } from '../campaign/hexScene.js';
import { EXTEND_RINGS, extendMap, ringsOut } from '../campaign/extend.js';
import { parseMap } from '../campaign/maps.js';
import { logCombat } from '../game/sceneCombat.js';
import { mutate, playerInScene } from './sceneTurns.js';

const err = (status: number, error: string): SceneResult => ({ status, body: { error } });

/** Moves every position kept for this scene (enemies, lights, things on the ground, readied moves …) by the same amount. */
export function shiftScene(state: GameState, sceneId: string, dx: number, dy: number): GameState {
  const st = structuredClone(state) as unknown as Record<string, unknown>;
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (typeof o.x === 'number' && typeof o.y === 'number') { o.x += dx; o.y += dy; }
    for (const k of Object.keys(o)) walk(o[k]);
  };
  for (const [k, v] of Object.entries(st)) if (k.startsWith('scene') && v && typeof v === 'object' && !Array.isArray(v)) walk((v as Record<string, unknown>)[sceneId]);
  // steps back point at the old map
  const undo = st.sceneUndo as Record<string, unknown> | undefined; if (undo) delete undo[sceneId];
  return st as unknown as GameState;
}

export async function extendRequest(user: AuthUser, repo: Repo, scene: SceneDefinition, v: Record<string, unknown>): Promise<SceneResult> {
  const map = parseMap(scene.published_metadata), gm = user.role === 'gm', cid = user.campaignId;
  if (!map?.hex || map.unit !== 'feet') return err(400, 'Only battle maps grow.');
  if (map.hex.radius >= MAX_HEX_RADIUS) return err(409, 'This map is as large as maps get.');
  if (v.action === 'extendAsk' && !gm) {
    const p = v.point as { x?: unknown; y?: unknown } | undefined;
    if (typeof p?.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return err(400, 'Choose where to go.');
    if (!(await playerInScene(user, repo, scene.id))) return err(409, 'You are not in this scene.');
    if (!ringsOut(map, { x: p.x, y: p.y })) return err(422, 'That is still on the map.');
    const name = user.tokenIds[0];
    return mutate(user, repo, (s) => {
      if (Object.values(s.obelisk?.runs ?? {}).some((r) => r.sceneId === scene.id)) return { ok: false, error: 'The Obelisk’s ground ends here.' };
      if (s.sceneExtend?.[scene.id]) return { ok: false, error: 'The GM has already been asked.' };
      return { ok: true, state: { ...s, sceneExtend: { ...s.sceneExtend, [scene.id]: { by: user.id, name: s.tokens[name]?.name ?? user.displayName, at: new Date().toISOString() } } }, message: 'The GM was asked to let the land go on.' };
    });
  }
  if (!gm) return err(403, 'Only the GM decides this.');
  const drop = (s: GameState): GameState => { const { [scene.id]: _asked, ...rest } = s.sceneExtend ?? {}; void _asked; return { ...s, sceneExtend: rest }; };
  if (v.action === 'extendDecide' && v.accept !== true) return mutate(user, repo, (s) => ({ ok: true, state: drop(s), message: 'The map stays as it is.' }));
  if (!repo.sceneCatalog || !repo.sceneMotion) return err(503, 'Scenes are unavailable.');
  const row = await repo.sceneCatalog.get(cid, scene.id);
  if (!row) return err(404, 'Scene unavailable.');
  const seed = Number.isSafeInteger(v.seed) ? (v.seed as number) : crypto.getRandomValues(new Uint32Array(1))[0], grown = extendMap(map, EXTEND_RINGS, seed);
  if (!grown) return err(409, 'This map cannot grow.');
  const draft = parseMap(row.metadata), same = JSON.stringify(row.metadata) === JSON.stringify(row.published_metadata), draftGrown = same || !draft?.hex || draft.hex.radius !== map.hex.radius ? grown.map : extendMap(draft, EXTEND_RINGS, seed)!.map;
  const state = (await repo.loadState(cid))?.state, ids = Object.keys(state?.tokens ?? {});
  const before = await repo.sceneMotion.localSnapshot(cid, scene.id, user.id, ids);
  if (!(await repo.sceneCatalog.update(cid, scene.id, row.revision, { metadata: draftGrown, published_metadata: grown.map }))) return err(409, 'The scene changed at the same time. Try again.');
  const done = await mutate(user, repo, (s) => { const st = shiftScene(drop(s), scene.id, grown.dx, grown.dy); logCombat(st, scene.id, '🗺 The land goes on – the map has grown.'); return { ok: true, state: st, message: 'The map has grown.' }; });
  const now = await repo.sceneRuntime?.scene(cid, scene.id), lost: string[] = [];
  for (const t of before.tokens) { const w = await repo.sceneMotion.localWrite(user, { action: 'place', requestId: crypto.randomUUID(), sceneId: scene.id, sceneRevision: now?.revision ?? scene.revision, tokenId: t.tokenId, tokenVersion: t.version, assignmentRevision: 0, epoch: 0, x: t.x + grown.dx, y: t.y + grown.dy }, 0, 0, 'free', [], []); if (!w.ok) lost.push(state?.tokens[t.tokenId]?.name ?? t.tokenId); }
  if (lost.length) return err(409, `The map has grown, but ${lost.join(', ')} could not be moved along – place them by hand.`);
  return done;
}
