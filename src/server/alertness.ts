/**
 * APEX 3.3 – the tension before a fight on the server (rules: src/game/alertness.ts). After every move outside
 * initiative the other side looks and listens; enemies hide, look up or run by their temper, and once one of them is
 * sure – or somebody strikes – initiative starts by itself.
 */
import type { AuthUser, Repo } from './repo.js';
import type { SceneResult } from './scenes.js';
import type { GameState } from '../game/types.js';
import type { SceneMap } from '../campaign/maps.js';
import type { SceneEnemy } from '../game/sceneCombat.js';
import { enemiesOf, torchesOf, updateEnemy } from '../game/sceneCombat.js';
import { statBlock } from '../game/bestiary.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { addEffect, hiddenEffect, hiddenOf, incapacitated } from '../game/combatEffects.js';
import { altitudeOf } from '../game/altitude.js';
import { hexAt, hexCentre, hexReach } from '../campaign/hexScene.js';
import { sightRules } from '../campaign/hexVision.js';
import { distance, hexKey, parseKey, type Axial, type HexKey } from '../game/hex.js';
import { pushFx } from '../game/sceneFx.js';
import { npcPassivePerception, npcStealth, pcPassivePerception, pcStealth } from '../game/perception.js';
import { LIMIT, WARY, attention, hears, nearness, nextLevel, rimOf, sensed, soundOf, temperOf, type Heard, type HeardView, type SceneAlert, type Temper } from '../game/alertness.js';
import { clockFor, gearOf } from './sceneLocal.js';
import { sceneContext } from './sceneRuntime.js';
import { aiProfileOf, battleFigures, mutate, personalityFor, startFight, type Scene } from './sceneTurns.js';

const d20 = () => (crypto.getRandomValues(new Uint32Array(1))[0] % 20) + 1;
const seedOf = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
export const alertOf = (state: Pick<GameState, 'sceneAlert'> | null, sceneId: string): SceneAlert => state?.sceneAlert?.[sceneId] ?? {};
const write = (st: GameState, sceneId: string, a: SceneAlert) => { st.sceneAlert = { ...(st.sceneAlert ?? {}), [sceneId]: a }; };
const foes = (state: GameState, sceneId: string) => enemiesOf(state, sceneId).filter((e) => !e.defeated && e.side !== 'ally' && !e.calm);
export const temperFor = (state: GameState, e: SceneEnemy): Temper => temperOf(personalityFor(state, e), aiProfileOf(state, e), statBlock(state, e.templateId)?.type ?? '', e.temper);
/** Is there anybody who could notice something right now? (cheap: no extra work on maps without enemies) */
export const tense = (state: GameState | null | undefined, sceneId: string) => !!state && !alertOf(state, sceneId).off && !activeEncounter(state, sceneId) && foes(state, sceneId).length > 0;

type Mover = { kind: 'pc'; id: string } | { kind: 'npc'; id: string };
/**
 * After a move outside initiative. `path`: the hexes walked. Enemies notice a moving character; characters hear
 * enemies they do not see. Returns the text of a fight that broke out ('' otherwise).
 */
export async function afterMove(user: AuthUser, repo: Repo, scene: Scene, map: SceneMap, mover: Mover, path: Axial[]): Promise<string> {
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id }, state = ctx.state;
  if (!state || !map.hex || !path.length || !tense(state, scene.id)) return '';
  const figures = await battleFigures(ctx, scene.id, map), pcs = figures.filter((f) => f.kind === 'pc' && !f.down);
  if (!pcs.length) return '';
  const lighting = clockFor(state, scene.id).lighting, rules = sightRules(map), alert = alertOf(state, scene.id), level = { ...(alert.level ?? {}) }, list = foes(state, scene.id);
  const sees = (a: Axial, b: Axial, za = 0, zb = 0) => rules.line(a, b, { a: za / 5, b: zb / 5 });
  const alt = (actor: string) => altitudeOf(state, scene.id, actor), unit = map.unitsPerCell || 5;

  // 1. who of the enemies notices something
  const movers = mover.kind === 'pc' ? pcs.filter((f) => f.id === mover.id) : pcs;
  const alarmed: Array<{ e: SceneEnemy; temper: Temper; at: Axial }> = [];
  for (const e of list) {
    if (mover.kind === 'npc' && e.id !== mover.id) continue;
    if (incapacitated(state, scene.id, `npc-${e.id}`)) continue;
    let gain = 0, at: Axial | null = null;
    for (const f of movers) {
      const actor = `pc-${f.id}`, hidden = hiddenOf(state, scene.id, actor), ways = mover.kind === 'pc' ? path : [hexAt(map, f)];
      const bonus = hidden ? pcStealth(await gearOf(ctx, f.id)) : 0;
      const r = attention(map, lighting, { at: hexAt(map, e), altFt: alt(`npc-${e.id}`), passive: npcPassivePerception(state, e), darkvisionFt: e.darkvisionFt }, { path: ways, altFt: alt(actor), sneak: hidden ? { total: hidden.value ?? 0, check: d20() + bonus } : null, lit: torchesOf(state, scene.id).includes(f.id) });
      if (r.gain > gain) { gain = r.gain; at = ways[ways.length - 1]; }
    }
    const before = level[e.id] ?? 0, now = nextLevel(before, gain), temper = temperFor(state, e);
    if (now) level[e.id] = now; else delete level[e.id];
    if (at && now >= Math.min(WARY, LIMIT[temper])) alarmed.push({ e, temper, at });
  }
  for (const id of Object.keys(level)) if (!list.some((e) => e.id === id)) delete level[id];

  // 2. what the characters hear of enemies they do not see
  let heard = (alert.heard ?? []).filter((h) => list.some((e) => e.id === h.from));
  for (const f of mover.kind === 'pc' ? movers : pcs) {
    const passive = pcPassivePerception(await gearOf(ctx, f.id)), own = hexAt(map, f);
    const from = mover.kind === 'pc' ? list : list.filter((e) => e.id === mover.id);
    heard = heard.filter((h) => h.by !== f.id || (mover.kind === 'npc' && h.from !== mover.id));
    heard.push(...listen(state, scene.id, map, f.id, own, passive, from, sees));
  }
  const next: SceneAlert = { ...alert, level, heard: heard.slice(-60) };

  // 3. the tempers: run, hide, or fight
  const sure = alarmed.filter((a) => (level[a.e.id] ?? 0) >= LIMIT[a.temper]);
  const fighters = sure.filter((a) => a.temper !== 'shy' && a.temper !== 'peaceful');
  const runners = sure.filter((a) => a.temper === 'shy' && !a.e.ai?.off), lurkers = alarmed.filter((a) => a.temper === 'cunning' && !fighters.includes(a) && !a.e.ai?.off && !hiddenOf(state, scene.id, `npc-${a.e.id}`) && !pcs.some((f) => sees(hexAt(map, f), hexAt(map, a.e))));
  const taken = new Set(figures.filter((f) => !f.down).map((f) => hexKey(hexAt(map, f))));
  const runs = runners.flatMap((a) => { const to = away(map, a.e, pcs.map((f) => hexAt(map, f)), taken); if (to) taken.add(hexKey(to[to.length - 1])); return to ? [{ e: a.e, way: to }] : []; });
  const hides = lurkers.map((a) => ({ e: a.e, total: d20() + npcStealth(a.e) }));
  if (JSON.stringify(next) !== JSON.stringify(alert) || runs.length || hides.length) await mutate(user, repo, (s) => {
    let st = structuredClone(s); write(st, scene.id, { ...next, ...(alertOf(s, scene.id).off ? { off: true } : {}) });
    for (const r of runs) {
      const end = hexCentre(map, r.way[r.way.length - 1]), u = updateEnemy(st, scene.id, r.e.id, end); if (!u.ok) continue;
      st = u.state === s ? structuredClone(u.state) : u.state;
      pushFx(st, scene.id, [{ kind: 'move', to: `npc-${r.e.id}`, path: r.way.map((h) => { const c = hexCentre(map, h); return { x: Math.round(c.x * 10) / 10, y: Math.round(c.y * 10) / 10 }; }), amount: (r.way.length - 1) * unit, element: 'physical' }]);
      st.sceneAlert![scene.id].level![r.e.id] = WARY;
    }
    for (const h of hides) addEffect(st, scene.id, `npc-${h.e.id}`, hiddenEffect(h.total, () => `fx-${crypto.randomUUID().slice(0, 8)}`));
    return { ok: true, state: st };
  });
  if (!fighters.length) return '';
  const first = fighters[0].e, open = pcs.some((f) => sees(hexAt(map, f), hexAt(map, first)) && !hiddenOf(state, scene.id, `npc-${first.id}`));
  return startFight(user, repo, scene, { text: open ? `${first.name} has noticed the party – initiative!` : 'Something has noticed the party – initiative!' });
}

/** The noises one character makes out: `total` is its passive Perception or a rolled Search. */
export function listen(state: GameState, sceneId: string, map: SceneMap, by: string, own: Axial, total: number, list: SceneEnemy[], sees: (a: Axial, b: Axial) => boolean, search = false): Heard[] {
  const unit = map.unitsPerCell || 5;
  return list.flatMap((e): Heard[] => {
    const at = hexAt(map, e), hidden = hiddenOf(state, sceneId, `npc-${e.id}`), ft = distance(own, at) * unit, open = sees(own, at), block = statBlock(state, e.templateId);
    // a creature that does not try to be quiet is a little easier to hear than one that hides
    if (!hears(total, hidden ? hidden.value ?? 10 : 8 + npcStealth(e), ft, open)) return [];
    return [{ by, from: e.id, at: hexKey(at), ft, sound: soundOf(e.name, block?.type ?? ''), ...(search ? { search: true } : {}), t: Date.now() }];
  });
}
/** The best way to run from everybody within twice the speed. */
function away(map: SceneMap, e: SceneEnemy, from: Axial[], taken: Set<HexKey>): Axial[] | null {
  const reach = hexReach(map, e, e.speedFt * 2), start = hexKey(hexAt(map, e)), near = (h: Axial) => Math.min(...from.map((f) => distance(f, h)));
  let best: HexKey | null = null, score = near(parseKey(start)) + 1;
  for (const [k, r] of reach) { if (k === start || taken.has(k)) continue; const s = near(parseKey(k)) - r.cost * 0.02; if (s > score) { score = s; best = k; } }
  if (!best) return null;
  const way: Axial[] = []; for (let k: HexKey | null = best; k; k = reach.get(k)?.prev ?? null) way.unshift(parseKey(k));
  return way;
}

/**
 * Somebody struck outside initiative: the fight begins. Those who had no idea are surprised (they lose their first
 * turn), and the opening strike is the attacker's action of the first round.
 */
export async function afterStrike(user: AuthUser, repo: Repo, scene: Scene, map: SceneMap, attacker: Mover, wasHidden: boolean): Promise<string> {
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId: scene.id }, state = ctx.state;
  if (!state || alertOf(state, scene.id).off || activeEncounter(state, scene.id) || !enemiesOf(state, scene.id).some((e) => !e.defeated && e.side !== 'ally')) return '';
  const rules = sightRules(map), sees = (a: Axial, b: Axial) => rules.line(a, b), figures = (await battleFigures(ctx, scene.id, map)).filter((f) => !f.down);
  const level = alertOf(state, scene.id).level ?? {}, heard = alertOf(state, scene.id).heard ?? [], surprised: string[] = [];
  const pcs = figures.filter((f) => f.kind === 'pc'), npcs = figures.filter((f) => f.kind === 'npc' && f.side === 'enemy');
  if (attacker.kind === 'pc') for (const n of npcs) {
    const knows = (level[n.id] ?? 0) >= WARY || pcs.some((f) => (f.id === attacker.id ? !wasHidden : !hiddenOf(state, scene.id, `pc-${f.id}`)) && sees(hexAt(map, n), hexAt(map, f)));
    if (!knows) surprised.push(`npc-${n.id}`);
  } else for (const f of pcs) {
    // APEX 3.9 – whoever felt the danger (within 60 ft, not perfectly hidden) is ready for it: no lost turn
    const own = hexAt(map, f), passive = pcPassivePerception(await gearOf(ctx, f.id));
    const knows = npcs.some((n) => { const h = hiddenOf(state, scene.id, `npc-${n.id}`); return sensed(passive, h ? h.value ?? 0 : null, distance(own, hexAt(map, n)) * (map.unitsPerCell || 5)); }) || heard.some((h) => h.by === f.id) || npcs.some((n) => (n.id === attacker.id ? !wasHidden : !hiddenOf(state, scene.id, `npc-${n.id}`)) && sees(hexAt(map, f), hexAt(map, n)));
    if (!knows) surprised.push(`pc-${f.id}`);
  }
  return startFight(user, repo, scene, { text: 'The first blow has fallen – initiative!', surprised, opened: `${attacker.kind}-${attacker.id}` });
}

/**
 * The noises of the player's own characters as their map shows them (sources they see by now are left out). APEX 3.9: what is
 * within 60 ft shows without any roll, before and in a fight – a red mist where the sight ends, never the hex itself.
 */
export function heardView(state: GameState, sceneId: string, map: SceneMap, own: Array<{ tokenId: string; x: number; y: number }>, visible: Set<HexKey> | null, seenIds: Set<string>, passive = 10): HeardView[] {
  if (!visible || alertOf(state, sceneId).off) return [];
  const out = new Map<string, HeardView>(), fight = !!activeEncounter(state, sceneId), unit = map.unitsPerCell || 5;
  const near: Heard[] = own.flatMap((me) => foes(state, sceneId).filter((e) => !seenIds.has(e.id)).flatMap((e): Heard[] => { const at = hexAt(map, e), ft = distance(hexAt(map, me), at) * unit, h = hiddenOf(state, sceneId, `npc-${e.id}`); return sensed(passive, h ? h.value ?? 0 : null, ft) ? [{ by: me.tokenId, from: e.id, at: hexKey(at), ft, sound: soundOf(e.name, statBlock(state, e.templateId)?.type ?? ''), t: 0 }] : []; }));
  for (const h of [...(fight ? [] : alertOf(state, sceneId).heard ?? []), ...near]) {
    const me = own.find((p) => p.tokenId === h.by); if (!me || seenIds.has(h.from)) continue;
    const rim = rimOf(hexAt(map, me), parseKey(h.at), (k) => visible.has(k), seedOf(h.from + h.at)); if (!rim.length) continue;
    const id = `${rim[0]}|${h.sound}`, was = out.get(id), close = nearness(h.ft);
    if (!was || was.near < close) out.set(id, { rim, near: close, sound: h.sound, ...(h.search ? { search: true } : {}) });
  }
  return [...out.values()].slice(0, 8);
}

/** GM: the tension of the scene on or off, or one creature's temper. */
export async function alertRequest(user: AuthUser, repo: Repo, sceneId: string, v: Record<string, unknown>, tempers: readonly string[]): Promise<SceneResult> {
  if (user.role !== 'gm') return { status: 403, body: { error: 'Only the GM sets how enemies react.' } };
  if (typeof v.on === 'boolean') return mutate(user, repo, (s) => { const st = structuredClone(s); write(st, sceneId, v.on ? {} : { off: true }); if (v.on) for (const e of enemiesOf(st, sceneId)) delete e.calm; return { ok: true, state: st, message: v.on ? 'Enemies notice the party and start the fight themselves.' : 'Enemies wait until you start initiative.' }; });
  if (typeof v.id === 'string' && (v.temper === null || tempers.includes(v.temper as string))) return mutate(user, repo, (s) => {
    const st = structuredClone(s), e = enemiesOf(st, sceneId).find((x) => x.id === v.id); if (!e) return { ok: false, error: 'Creature not found.' };
    if (v.temper === null) delete e.temper; else e.temper = v.temper as Temper;
    return { ok: true, state: st };
  });
  return { status: 400, body: { error: 'Invalid reaction setting.' } };
}
