/** APEX 3.9 – walking past a secret (automatic Perception check) and getting it out. Kinds and rules: campaign/goodies.ts. */
import type { AuthUser, Repo } from './repo.js';
import type { SceneResult } from './scenes.js';
import type { GameState } from '../game/types.js';
import { GOODIE_FT, goodie, type GoodieState, type GoodieView } from '../campaign/goodies.js';
import { hexAt } from '../campaign/hexScene.js';
import { parseMap, type SceneMap } from '../campaign/maps.js';
import { distance, hexKey, type Axial, type HexKey } from '../game/hex.js';
import { pcPerception } from '../game/perception.js';
import { sheetLevel } from '../game/progression.js';
import { activeActors, useEconomy } from '../game/sceneActions.js';
import { logCombat } from '../game/sceneCombat.js';
import { pushFx } from '../game/sceneFx.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { noLoot } from '../game/downtime.js';
import { gearOf } from './sceneLocal.js';
import { sceneContext } from './sceneRuntime.js';
import { find, leaveTiles } from './sceneThings.js';
import { battleFigures, mutate, playerInScene, type Scene } from './sceneTurns.js';

const err = (status: number, error: string): SceneResult => ({ status, body: { error } });
const d20 = () => (crypto.getRandomValues(new Uint32Array(1))[0] % 20) + 1;
const of = (s: Pick<GameState, 'sceneGoodies'>, sceneId: string): Record<string, GoodieState> => s.sceneGoodies?.[sceneId] ?? {};
const nodes = (map: Pick<SceneMap, 'nodes'>) => map.nodes.filter((n) => n.kind === 'goodie' && goodie(n.group));
const put = (s: GameState, sceneId: string, id: string, x: GoodieState) => { s.sceneGoodies = { ...(s.sceneGoodies ?? {}), [sceneId]: { ...of(s, sceneId), [id]: x } }; };

/** After a move: the hero looks around by itself. Returns what it noticed ('' = nothing). */
export async function noticeGoodies(user: AuthUser, repo: Repo, scene: Scene, map: SceneMap, state: GameState, tokenId: string, path: Axial[]): Promise<string> {
  if (noLoot(state, scene.id)) return '';
  const near = nodes(map).filter((n) => { const x = of(state, scene.id)[n.id]; return !x?.found && path.some((h) => distance(h, hexAt(map, n)) * (map.unitsPerCell || 5) <= GOODIE_FT); }); if (!near.length) return '';
  const ctx = { ...(await sceneContext(repo, user.campaignId, state)), sceneId: scene.id }, bonus = pcPerception(await gearOf(ctx, tokenId)), name = state.tokens[tokenId]?.name ?? 'Somebody', said: string[] = [];
  const rolls = near.map((n) => { const g = goodie(n.group)!, tries = of(state, scene.id)[n.id]?.tries?.[tokenId] ?? 0, d = d20(); return { n, g, tries, total: d + bonus + tries * 4, ok: d === 20 || d + bonus + tries * 4 >= g.dc }; });
  await mutate(user, repo, (s) => {
    const st = structuredClone(s); said.length = 0;
    for (const r of rolls) { const now = of(st, scene.id)[r.n.id] ?? {}; if (now.found) continue; put(st, scene.id, r.n.id, r.ok ? { found: name } : { ...now, tries: { ...(now.tries ?? {}), [tokenId]: r.tries + 1 } }); if (!r.ok) continue;
      const text = `🔎 ${name} notices something (Perception ${r.total}): ${r.g.hint}.`; said.push(text); logCombat(st, scene.id, text); pushFx(st, scene.id, [{ kind: 'act', from: `pc-${tokenId}`, to: `pc-${tokenId}`, label: 'notices something', element: 'radiant' }]); }
    return { ok: true, state: st };
  });
  return said.join(' ');
}

/** What a viewer sees of the secrets: players only what somebody of the party has found. */
export function goodiesFor(state: GameState, sceneId: string, map: SceneMap, gm: boolean, visible: Set<HexKey> | null): GoodieView[] {
  return nodes(map).flatMap((n): GoodieView[] => { const x = of(state, sceneId)[n.id]; if (!gm && (!x?.found || (visible && !visible.has(hexKey(hexAt(map, n)))))) return []; return [{ id: n.id, type: n.group!, x: n.x, y: n.y, ...(x?.open ? { open: true } : {}), ...(gm && !x?.found ? { hidden: true } : {}) }]; });
}

/** Getting it out: next to it, an action in a fight. The GM may do it for a hero, or shows it to everybody. */
export async function goodieRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const gm = user.role === 'gm', map = parseMap(scene.published_metadata), n = map && nodes(map).find((x) => x.id === v.id), g = goodie(n?.group); if (!map?.hex || !n || !g) return err(404, 'There is nothing.');
  if (v.show === true) { if (!gm) return err(403, 'Only the GM.'); return mutate(user, repo, (s) => { const st = structuredClone(s); if (of(st, scene.id)[n.id]?.found) return { ok: true, state: s }; put(st, scene.id, n.id, { found: 'The GM' }); logCombat(st, scene.id, `🔎 The party notices something: ${g.hint}.`); return { ok: true, state: st, message: 'The players see it now.' }; }); }
  const tokenId = String(v.tokenId ?? ''); if (!gm && !user.tokenIds.includes(tokenId)) return err(403, 'This is not your character.'); if (!gm && !(await playerInScene(user, repo, scene.id))) return err(409, 'You are not in this scene.');
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id }, state = ctx.state; if (!state) return err(409, 'Campaign unavailable.');
  const was = of(state, scene.id)[n.id]; if (!was?.found && !gm) return err(404, 'There is nothing.'); if (was?.open) return err(409, 'It is empty.');
  const me = (await battleFigures(ctx, scene.id, map)).find((f) => f.kind === 'pc' && f.id === tokenId); if (!me) return err(409, 'This character is not on the map.'); if (me.down) return err(409, `${me.name} cannot do that now.`); if (distance(hexAt(map, me), hexAt(map, n)) > 1) return err(422, 'Not within reach (5 ft).');
  const enc = activeEncounter(state, scene.id), actor = `pc-${tokenId}`; if (enc && !gm && !activeActors(enc).includes(actor)) return err(409, 'It is not your turn.');
  const loot = find(g.worth, sheetLevel(await gearOf(ctx, tokenId)) ?? 1, `gd-${crypto.randomUUID().slice(0, 8)}`, state.day), text = `${g.icon} ${me.name} ${g.done}. 💰 ${loot.text}.`, change = g.leaves ? new Map<HexKey, string>([[hexKey(hexAt(map, n)), g.leaves]]) : null;
  const res = await mutate(user, repo, (s) => {
    const st = structuredClone(s), e = activeEncounter(st, scene.id); if (of(st, scene.id)[n.id]?.open) return { ok: false, error: 'Somebody was faster.' };
    if (e && !gm) { const live = st.sceneEncounters![scene.id], no = useEconomy(live, actor, 'action', { gm }); if (no) return { ok: false, error: no }; live.version++; }
    loot.give(st, tokenId); put(st, scene.id, n.id, { found: of(st, scene.id)[n.id]?.found ?? me.name, open: true }); logCombat(st, scene.id, text); pushFx(st, scene.id, [{ kind: 'buff', from: actor, to: actor, label: `${g.icon} ${g.label}`, element: 'radiant' }]);
    return { ok: true, state: st, message: text };
  });
  if (res.status === 200 && change) await leaveTiles(user, repo, scene, map, change);
  return res;
}
