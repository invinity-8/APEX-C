/**
 * APEX 3.6 – doing something with a thing on the map (op scene-turn, `thing`), fire that spreads, and what blasts leave.
 * The rules are in game/things.ts; the dice fall here. The changed tiles are written into the published map, what stood
 * there before is remembered in the state (`sceneThings`), so the GM can put everything back with `thingsReset`.
 */
import { cutAt, floorKey, floorTile, floorUnder, paintFloor, storeyAt } from '../campaign/storeys.js';
import type { AuthUser, Repo } from './repo.js';
import type { SceneResult } from './scenes.js';
import type { GameState, Item } from '../game/types.js';
import { decodeTiles, hexAt, hexCentre, heightLookup, paintHexes, tileDef } from '../campaign/hexScene.js';
import { parseMap, type SceneMap } from '../campaign/maps.js';
import { distance, hexKey, parseKey, type HexKey } from '../game/hex.js';
import { matsOf } from '../game/items/crafting.js';
import { CURRENCIES, currencyLabel, type CurrencyId } from '../game/items/currency.js';
import { seededRng, weightedPick } from '../game/items/generate.js';
import { noLoot } from '../game/downtime.js';
import { draftItem, addToInventory, audit } from '../game/items/loot.js';
import { rollDraft } from '../game/items/lootDraft.js';
import { addOrbs } from '../game/items/orbs.js';
import { pushFx, type SceneFx } from '../game/sceneFx.js';
import { baseItem } from '../game/items/bases.js';
import { createItem } from '../game/items/instance.js';
import { sheetLevel } from '../game/progression.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { activeActors, budgetOf, useEconomy, interactionsLeft, useInteraction } from '../game/sceneActions.js';
import { addEnemy, enemiesOf, logCombat, updateEnemy } from '../game/sceneCombat.js';
import { DEEDS, blast, burnRounds, burnStep, deedsFor, fallsOn, hides, whatYouSee, wreckOf, type Burning, type Deed } from '../game/things.js';
import { gearOf } from './sceneLocal.js';
import { sceneContext } from './sceneRuntime.js';
import { battleFigures, damagePc, healPc, mutate, playerInScene, type Scene } from './sceneTurns.js';

/** What has changed on a map since it was published. */
export interface SceneThings { was: Record<HexKey, string>; now: Record<HexKey, string>; fire: Burning; seen: HexKey[]; finds: number; at: number }
const EMPTY: SceneThings = { was: {}, now: {}, fire: {}, seen: [], finds: 0, at: 0 };
/** Real finds per scene: chests of the GM stay special, and nobody gets rich by searching barrels. */
export const MAX_FINDS = 4;
export const thingsOf = (s: Pick<GameState, 'sceneThings'>, scene: Pick<Scene, 'id'>): SceneThings => s.sceneThings?.[scene.id] ?? EMPTY;
/** A map that is published anew starts afresh. */
export async function forgetThings(user: AuthUser, repo: Repo, sceneId: string): Promise<void> {
  await mutate(user, repo, (s) => { if (!s.sceneThings?.[sceneId]) return { ok: true, state: s }; const { [sceneId]: _gone, ...rest } = s.sceneThings; void _gone; return { ok: true, state: { ...s, sceneThings: rest } }; });
}
const err = (status: number, error: string): SceneResult => ({ status, body: { error } });
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0], rnd = () => rand() / 4294967296, die = (n: number) => 1 + (rand() % n), dice = (n: number, s: number) => Array.from({ length: n }, () => die(s)).reduce((a, b) => a + b, 0);
const put = (s: GameState, id: string, t: SceneThings): GameState => ({ ...s, sceneThings: { ...s.sceneThings, [id]: t } });

/** Writes tiles into the published map; tries again when somebody else changed the scene. */
async function writeTiles(repo: Repo, cid: string, sceneId: string, change: Map<HexKey, string>): Promise<boolean> {
  if (!change.size) return true; if (!repo.sceneCatalog) return false;
  for (let i = 0; i < 5; i++) {
    const row = await repo.sceneCatalog.get(cid, sceneId), map = row && parseMap(row.published_metadata); if (!row || !map?.hex) return false;
    const by = new Map<string, HexKey[]>(); for (const [k, id] of change) by.set(id, [...(by.get(id) ?? []), k]);
    let hex = map.hex; for (const [id, keys] of by) { const low = keys.filter((k) => !k.includes('^')); if (low.length) hex = paintHexes(hex, low, id); for (const k of keys) if (k.includes('^')) { const [at, f] = k.split('^'); hex = paintFloor(hex, Number(f), new Map([[at, id]])); } }
    if (await repo.sceneCatalog.update(cid, sceneId, row.revision, { published_metadata: { ...map, hex } })) return true;
  }
  return false;
}
const remember = (t: SceneThings, map: SceneMap, change: Map<HexKey, string>): SceneThings => { const tiles = decodeTiles(map.hex!), was = { ...t.was }; for (const k of change.keys()) was[k] ??= k.includes('^') ? floorTile(map, k.split('^')[0], Number(k.split('^')[1])) ?? 'wood' : tiles.get(k)?.id ?? 'grass'; return { ...t, was, now: { ...t.now, ...Object.fromEntries(change) } }; };
/** After an undo: the map shows again what the state says. */
export async function syncThings(repo: Repo, cid: string, scene: Scene, before: GameState, after: GameState): Promise<void> {
  const a = thingsOf(before, scene), b = thingsOf(after, scene), change = new Map<HexKey, string>();
  for (const k of new Set([...Object.keys(a.now), ...Object.keys(b.now)])) { const want = b.now[k] ?? a.was[k]; if (want && want !== a.now[k]) change.set(k, want); }
  await writeTiles(repo, cid, scene.id, change);
}

/** Changes tiles for good and remembers what stood there (secrets behind a wall). */
export async function leaveTiles(user: AuthUser, repo: Repo, scene: Scene, map: SceneMap, change: Map<HexKey, string>): Promise<void> {
  await mutate(user, repo, (s) => ({ ok: true, state: put(structuredClone(s), scene.id, remember(thingsOf(s, scene), map, change)) })); await writeTiles(repo, user.campaignId, scene.id, change);
}

/** Hurts whoever stands on some hexes. Returns the text. */
async function hurt(user: AuthUser, repo: Repo, sceneId: string, map: SceneMap, keys: Set<HexKey>, roll: (at: HexKey) => number, type: string, why: string, save?: { dc: number }): Promise<string> {
  const ctx = { ...(await sceneContext(repo, user.campaignId)), sceneId }; if (!ctx.state) return '';
  const lines: string[] = [], npcs: Array<{ id: string; n: number }> = [];
  for (const f of (await battleFigures(ctx, sceneId, map)).filter((x) => !x.down && keys.has(hexKey(hexAt(map, x))) && (x.z ?? 0) - heightLookup(map)(hexKey(hexAt(map, x))) * 5 < 10)) {
    let n = roll(hexKey(hexAt(map, f))), how = '';
    if (save) { const mod = f.kind === 'pc' ? Number(/([+-]?\d+)/.exec((await gearOf(ctx, f.id)).saves.find((s) => /^dex/i.test(s.name))?.value ?? '0')?.[1] ?? 0) : (() => { const e = enemiesOf(ctx.state!, sceneId).find((x) => x.id === f.id); return e?.saves?.dex ?? Math.floor(((e?.abilities?.dex ?? 10) - 10) / 2); })(), d = die(20), ok = d + mod >= save.dc; how = ` (Dex save ${d + mod} vs DC ${save.dc}: ${ok ? 'jumps aside' : 'hit'})`; if (ok) n = 0; }
    if (f.kind === 'pc') lines.push(`${f.name}${how}${n ? `: ${n} ${type}${await damagePc(user, repo, ctx, f.id, n, { type })}` : ''}`); else { if (n) npcs.push({ id: f.id, n }); lines.push(`${f.name}${how}${n ? `: ${n} ${type}` : ''}`); }
  }
  if (npcs.length) await mutate(user, repo, (s) => { let st = s; for (const x of npcs) { const r = updateEnemy(st, sceneId, x.id, { hpDelta: -x.n }); if (r.ok) st = r.state; } return { ok: true, state: st }; });
  return lines.length ? ` ${why}: ${lines.join('; ')}.` : '';
}

/**
 * `rounds` rounds of fire: it spreads, dies down and burns whoever stands in it. APEX 4.5: however many rounds have passed, they are worked out
 * together and written once; `since` = catching up outside a fight, where only the first who asks does the work.
 */
export async function burnOn(user: AuthUser, repo: Repo, scene: Scene, rounds = 1, since?: number): Promise<void> {
  const fresh = await repo.sceneRuntime!.scene(user.campaignId, scene.id), map = fresh && parseMap(fresh.published_metadata); if (!map?.hex) return;
  let change = new Map<HexKey, string>(), hot = new Map<HexKey, number>();
  const r = await mutate(user, repo, (s) => {
    change = new Map(); hot = new Map(); const t = thingsOf(s, scene); if (!Object.keys(t.fire).length || (since !== undefined && t.at !== since)) return { ok: true, state: s };
    const tiles = decodeTiles(map.hex!); let burning: Burning = t.fire, was = t.was, caught = 0, out = 0;
    for (let i = 0; i < rounds && Object.keys(burning).length; i++) {
      const step = burnStep(tiles, burning, was, rnd); was = { ...was }; for (const [k, id] of step.change) { was[k] ??= tiles.get(k)?.id ?? 'grass'; const d = tileDef('battle', id); if (d) tiles.set(k, d); change.set(k, id); }
      burning = step.burning; caught += step.caught.length; out += step.out.length; for (const k of Object.keys(burning)) hot.set(k as HexKey, (hot.get(k as HexKey) ?? 0) + 1);
    }
    const st = put(structuredClone(s), scene.id, { ...remember(t, map, change), fire: burning, at: Date.now() }), left = Object.keys(burning).length;
    if (caught || (out && !left)) logCombat(st, scene.id, caught ? `🔥 The fire spreads (${left} hexes burn).` : '🔥 The fire has burned down.'); return { ok: true, state: st };
  });
  if (r.status !== 200 || (!change.size && !hot.size)) return;
  if (change.size) await writeTiles(repo, user.campaignId, scene.id, change);
  // whoever stands in it burns for every round it burned there
  const said = hot.size ? await hurt(user, repo, scene.id, map, new Set(hot.keys()), (k) => Array.from({ length: hot.get(k) ?? 1 }, () => die(10)).reduce((a, b) => a + b, 0), 'fire', 'In the flames') : '';
  if (said) await mutate(user, repo, (s) => { const st = structuredClone(s); logCombat(st, scene.id, `🔥${said}`); return { ok: true, state: st }; });
}
/** Outside initiative a round is six seconds: catches up with the time that has passed. */
export async function burnMeanwhile(user: AuthUser, repo: Repo, scene: Scene, state: GameState): Promise<void> {
  const t = thingsOf(state, scene); if (!Object.keys(t.fire).length || activeEncounter(state, scene.id)) return;
  const n = Math.min(4, Math.floor((Date.now() - t.at) / 6000)); if (n > 0) await burnOn(user, repo, scene, n, t.at);
}
/** After an area spell: things in it burn or break. Returns the text ('' = nothing happened). */
export async function blastThings(user: AuthUser, repo: Repo, scene: Scene, map: SceneMap, area: Iterable<HexKey>, damage: number, type: string): Promise<string> {
  if (!map.hex || damage <= 0) return ''; const b = blast(decodeTiles(map.hex), area, damage, type, rnd); if (!b.change.size) return '';
  const tiles = decodeTiles(map.hex), text = [b.broken.length ? `${[...new Set(b.broken.map((k) => tiles.get(k)!.label.toLowerCase()))].slice(0, 4).join(', ')} ${b.broken.length === 1 ? 'is' : 'are'} blown apart` : '', b.lit.length ? `${b.lit.length} hex${b.lit.length === 1 ? '' : 'es'} catch${b.lit.length === 1 ? 'es' : ''} fire` : '', b.quenched.length ? 'the flames freeze and die' : ''].filter(Boolean).join('; ');
  await mutate(user, repo, (s) => { const st = structuredClone(s), t = remember(thingsOf(s, scene), map, b.change), fire = { ...t.fire }; for (const k of b.quenched) delete fire[k]; for (const k of b.lit) fire[k] = burnRounds(tiles.get(k)!.id); logCombat(st, scene.id, `💥 ${text[0].toUpperCase()}${text.slice(1)}.`); return { ok: true, state: put(st, scene.id, { ...t, fire, at: Date.now() }) }; });
  await writeTiles(repo, user.campaignId, scene.id, b.change); return ` ${text[0].toUpperCase()}${text.slice(1)}.`;
}

/** A find: coins, an orb, now and then a thing. */
/** One thing somebody found, as the picture that pops up over the hero shows it. */
export type Got = NonNullable<SceneFx['got']>[number];
export function find(worth: 0 | 1 | 2 | 3, level: number, key: string, day: number, /** what it is likely to be */ holds?: 'light' | 'arcane'): { text: string; got: Got[]; give: (s: GameState, tokenId: string) => void } {
  const gold = worth === 3 ? dice(6, 6) * (4 + level) : worth === 2 ? dice(4, 6) * (3 + level) : worth === 1 ? dice(3, 6) + level * 2 : die(6), more = rnd(), given: Array<{ c: CurrencyId; n: number }> = [{ c: 'gold', n: gold }], items: Item[] = [];
  if (more < [0.12, 0.35, 0.7, 1][worth]) given.push({ c: weightedPick<CurrencyId>(rnd, [{ value: 'fragment', weight: 45 }, { value: 'seal', weight: 25 }, { value: 'orb', weight: 12 }, { value: 'augment', weight: 8 }, { value: 'cleansing', weight: 5 }, { value: 'perfection', weight: 5 }])!, n: worth === 3 ? 2 : 1 });
  if (rnd() < [0.02, 0.16, 0.5, 0.9][worth]) { const e = rollDraft(worth === 3 ? 'standard' : 'minion', Math.max(1, level), holds === 'arcane' ? ['accessory', 'potion'] : holds === 'light' ? ['weapon', 'accessory'] : ['weapon', 'armor', 'accessory', 'potion'], seededRng(rand()), key)[0]; const x = e && draftItem(e, `${key}-i`, rand(), day); if (x) items.push(x); }
  // small things for the pocket: a lockpick here, a flask there
  if (worth && rnd() < 0.3) { const b = baseItem(weightedPick<string>(rnd, [{ value: 'apex-lockpick', weight: holds === 'light' ? 50 : 25 }, { value: 'srd-potion-of-healing', weight: 30 }, { value: 'srd-alchemist-s-fire-flask', weight: 12 }, { value: 'srd-holy-water-flask', weight: 12 }, { value: 'srd-torch', weight: 10 }])!); if (b) items.push(createItem(b, { id: `${key}-s`, rarity: 'normal', itemLevel: 1, rng: seededRng(1), quantity: b.id === 'apex-lockpick' ? die(3) : 1, source: { kind: 'loot', label: 'Found on the map', day } })); }
  return { text: [...given.map((g) => currencyLabel(g.c, g.n)), ...items.map((x) => `${x.name}${x.quantity > 1 ? ` × ${x.quantity}` : ''}`)].join(', '), got: [...given.map((g): Got => ({ orb: g.c, n: g.n, name: CURRENCIES[g.c].name })), ...items.map((x): Got => ({ base: x.baseId, n: x.quantity, name: x.name, kind: x.kind, rarity: x.rarity }))],
    give: (s, id) => { const t = structuredClone(s.tokens[id]); given.forEach((g, i) => addOrbs(t, g.c, g.n, `${key}-${i}`)); for (const item of items) { addToInventory(t, item); audit(s, { by: 'Found on the map', action: 'give', tokenId: id, itemId: item.id, itemName: item.name, detail: 'Found on the map' }); } s.tokens = { ...s.tokens, [id]: t }; } };
}

export async function thingRequest(user: AuthUser, repo: Repo, scene: Scene, v: Record<string, unknown>): Promise<SceneResult> {
  const gm = user.role === 'gm', cid = user.campaignId, map = parseMap(scene.published_metadata);
  if (!map?.hex || scene.category !== 'battle') return err(400, 'Things are handled on battle maps.');
  if (v.action === 'thingsReset') {
    if (!gm) return err(403, 'Only the GM puts the map back.');
    let back: Record<HexKey, string> = {}; const r = await mutate(user, repo, (s) => { const t = thingsOf(s, scene); back = t.was; const { [scene.id]: _gone, ...rest } = s.sceneThings ?? {}; void _gone; const st = structuredClone({ ...s, sceneThings: rest }); logCombat(st, scene.id, 'The map is as it was.'); return { ok: true, state: st, message: 'The map is as it was before anything was opened, burned or broken.' }; });
    if (r.status === 200) await writeTiles(repo, cid, scene.id, new Map(Object.entries(back))); return r;
  }
  const deed = v.deed as Deed, spot = v.hex, tokenId = typeof v.tokenId === 'string' ? v.tokenId : null;
  if (!DEEDS.includes(deed) || typeof spot !== 'string' || !/^-?\d{1,2},-?\d{1,2}$/.test(spot)) return err(400, 'Unknown deed.');
  if (!gm && (!tokenId || !user.tokenIds.includes(tokenId))) return err(403, 'This is not your character.');
  if (!gm && !(await playerInScene(user, repo, scene.id))) return err(409, 'You are not in this scene.');
  const ctx = { ...(await sceneContext(repo, cid)), sceneId: scene.id }; if (!ctx.state) return err(409, 'Campaign unavailable.');
  // APEX 3.7 – on the floor the character stands on (the GM: the one that is shown)
  const state = ctx.state, figures = await battleFigures(ctx, scene.id, map), me = tokenId ? figures.find((f) => f.kind === 'pc' && f.id === tokenId) : undefined, ground = heightLookup(map);
  const storeyOf = (f: { x: number; y: number; z?: number }) => { const k = hexKey(hexAt(map, f)); return storeyAt(map, k, (f.z ?? 0) - ground(k) * 5); }, floor = floorUnder(map, spot, me ? storeyOf(me) : Number.isInteger(v.storey) ? v.storey as number : 0), key = floorKey(spot, floor);
  const tiles = decodeTiles(cutAt(map, floor).hex!), tile = tiles.get(spot); if (!tile) return err(422, 'There is nothing there.');
  if (floor && /^(light|douse|topple|fell)$/.test(deed)) return err(422, 'Not up here – the whole house would go.');
  const t0 = thingsOf(state, scene), info = deedsFor(tile.id, { searched: t0.seen.includes(key) }).find((d) => d.deed === deed); if (!info) return err(422, t0.seen.includes(key) && deed === 'look' ? 'You have already searched this.' : `That cannot be done with ${tile.label.toLowerCase()}.`);
  const at = parseKey(spot), name = tokenId ? state.tokens[tokenId]?.name ?? 'Someone' : 'The GM';
  if (tokenId && !me) return err(409, 'This character is not on the map.'); if (me?.down && !gm) return err(409, `${name} cannot do that now.`);
  if (me && !gm && distance(hexAt(map, me), at) > 1) return err(422, `${tile.label} is not within reach (5 ft).`);
  if (/^(closeDoor|barDoor|shut)$/.test(deed) && figures.some((f) => !f.down && hexKey(hexAt(map, f)) === spot && storeyOf(f) === floor)) return err(409, 'Somebody stands in the way.');
  const enc = activeEncounter(state, scene.id), actor = tokenId ? `pc-${tokenId}` : null;
  if (enc && actor && !gm && !activeActors(enc).includes(actor)) return err(409, 'It is not your turn.');
  const pre = enc && actor && !gm && !(info.free && interactionsLeft(budgetOf(enc, actor)) > 0) ? useEconomy(structuredClone(enc), actor, 'action', { gm }) : null; if (pre) return err(409, pre);
  const sheet = tokenId ? await gearOf(ctx, tokenId) : null, day = state.day;
  const num = (rows: Array<{ name: string; value?: string }> | undefined, re: RegExp) => { const m = /([+-]?\d+)/.exec(rows?.find((r) => re.test(r.name))?.value ?? ''); return m ? Number(m[1]) : null; }, ability = (re: RegExp) => { const a = sheet?.attributes.find((x) => re.test(x.name)); return a ? Math.floor((Number(a.value) - 10) / 2) : 0; };
  // the check
  let ok = true, roll = '';
  if (info.check && !gm) { const c = info.check, bonus = c.skill === 'strength' ? ability(/^str/i) : c.skill === 'dexterity' ? ability(/^dex/i) : num(sheet?.skills, new RegExp(c.skill, 'i')) ?? ability(c.skill === 'athletics' ? /^str/i : c.skill === 'investigation' ? /^int/i : /^cha/i), axe = deed === 'fell' && (state.tokens[tokenId!]?.inventory ?? []).some((i) => /axe|\baxt\b/i.test(i.name)), a = die(20), b = axe ? die(20) : a, d = Math.max(a, b); ok = d + bonus >= c.dc; roll = ` (${c.skill} ${d}${bonus >= 0 ? '+' : '−'}${Math.abs(bonus)} = ${d + bonus} vs DC ${c.dc}${axe ? ', with the axe: advantage' : ''})`; }
  const change = new Map<HexKey, string>(), low = tile.label.toLowerCase(), fire: Burning = {}, quench: HexKey[] = []; let text = '', after: (() => Promise<string>) | null = null, seen = false, loot: ReturnType<typeof find> | null = null, mimic = false, heal = 0;
  const search = (chance: number, worth: 0 | 1 | 2, better = 0) => { seen = true; if (noLoot(state, scene.id)) return false; const h = rnd(); if (tokenId && t0.finds < MAX_FINDS && h < chance + better) { loot = find(worth, sheet ? sheetLevel(sheet) ?? 1 : 1, `fd-${rand().toString(36)}`, day); return true; } return false; };
  const was = t0.was[key];
  switch (deed) {
    case 'look': { const h = hides(tile.id), got = search(h.chance, h.worth, ok ? 0.08 : -0.03); text = `${name} searches the ${low}${roll}. ${got ? 'There is something!' : whatYouSee(tile.id, rnd())}`; break; }
    case 'open': {
      if (tile.id === 'mimic') { mimic = true; change.set(key, tileDef('battle', 'charred') ? 'stone' : 'grass'); text = `${name} opens the chest – and the chest opens its eyes!`; break; }
      if (!ok) { text = `${name} cannot move the lid${roll}.`; break; }
      const h = hides(tile.id), again = t0.seen.includes(key), got = !again && search(h.chance, h.worth); if (/chest|trunks/.test(tile.id)) change.set(key, 'openchest'); text = `${name} opens the ${low}${roll}. ${got ? '' : again ? 'It is empty.' : whatYouSee(tile.id, rnd())}`.trim();
      if (!got && !again && rnd() < 0.12 && tokenId) { const n = dice(1, 4); after = async () => ` A needle in the lock: ${n} poison damage${await damagePc(user, repo, ctx, tokenId, n, { type: 'poison' })}.`; } break;
    }
    case 'light': change.set(key, 'fire'); fire[key] = burnRounds(tile.id); text = `🔥 ${name} sets the ${low} on fire.`; break;
    case 'douse': if (ok) { change.set(key, 'charred'); quench.push(key); text = `${name} puts the fire out${roll}.`; } else { const n = die(4); text = `${name} beats at the flames in vain${roll}.`; if (tokenId) after = async () => ` Singed: ${n} fire damage${await damagePc(user, repo, ctx, tokenId, n, { type: 'fire' })}.`; } break;
    case 'openDoor': change.set(key, 'dooropen'); text = `${name} opens the ${low} wide.`; break;
    case 'closeDoor': change.set(key, was && was !== 'dooropen' && was !== 'doorshut' ? was : 'door'); text = tile.id === 'doorshut' ? `${name} lifts the bar.` : `${name} closes the door.`; break;
    case 'barDoor': change.set(key, 'doorshut'); text = `${name} shuts and bars the door.`; break;
    case 'shut': change.set(key, 'shutters'); text = `${name} closes the shutters.`; break;
    case 'unshut': change.set(key, 'window'); text = `${name} opens the shutters.`; break;
    case 'clear': change.set(key, tile.id === 'web' ? 'cavefloor' : 'bones'); text = `${name} cuts the ${low} away.`; break;
    case 'smash': if (ok) { change.set(key, wreckOf(tile.id)); text = `${name} smashes the ${low}${roll}.`; const h = hides(tile.id); if (!t0.seen.includes(key) && h.chance > 0.1 && search(h.chance, h.worth)) text += ' Something rolls out of it.'; } else text = `${name} throws themselves against the ${low}; it holds${roll}.`; break;
    case 'topple': case 'fell': {
      if (!ok) { text = `${name} ${deed === 'fell' ? 'hacks at' : 'pushes'} the ${low}; it stands${roll}.`; break; }
      const on = fallsOn(me ? hexAt(map, me) : { q: at.q - 1, r: at.r }, at), hit = tiles.get(on); change.set(key, deed === 'fell' ? 'stump' : wreckOf(tile.id)); if (hit && hit.cost === 1 && deed === 'fell') change.set(on, 'log'); else if (hit && wreckOf(hit.id) !== 'log' && /table|crate|barrel|tent|stall|fence|cart|chair/.test(hit.id)) change.set(on, 'splinters');
      text = `${name} ${deed === 'fell' ? 'fells' : 'topples'} the ${low}${roll}. It comes down with a crash.`; after = () => hurt(user, repo, scene.id, map, new Set([on]), () => dice(deed === 'fell' ? 3 : 2, 6), 'bludgeoning', 'Under it', { dc: 13 }); break;
    }
    case 'drink': text = `${name} drinks from the ${low}. ${['Cold and clear.', 'It tastes of iron and leaves.', 'Better than the last tavern.', 'Something moves at the bottom. Probably a frog.'][die(4) - 1]}`; if (tokenId && !t0.seen.includes(key)) { seen = true; heal = 1; } break;
    case 'play': text = /bell/.test(tile.id) ? `🔔 ${name} rings the ${low}. Everybody within a mile has heard it.` : ok ? `🎵 ${name} plays the ${low}${roll}. For a moment nobody speaks.` : `🎵 ${name} plays the ${low}${roll}. A dog howls.`; break;
    case 'pray': text = `🙏 ${name} says a prayer. ${['The wind stops for a breath.', 'Nothing answers. But nothing laughs either.', 'A candle flickers although there is none.', 'It is quiet, and that is enough.'][die(4) - 1]}`; break;
  }
  const mats = tokenId && !(t0.seen.includes(key) && (deed === 'look' || deed === 'open')) && (deed === 'look' || change.has(key)) && ctx.state && !noLoot(ctx.state, scene.id) ? matsOf(tile.id, deed === 'look' ? 'search' : deed, rnd) : []; if (mats.length) text += ` +${mats.map((x) => `${x.n} ${CURRENCIES[x.m].name}`).join(', ')}.`;
  const found = loot as ReturnType<typeof find> | null; if (found) text += ` 💰 ${found.text}.`;
  const res = await mutate(user, repo, (s) => {
    const st = structuredClone(s), e = activeEncounter(st, scene.id), t = remember(thingsOf(s, scene), map, change);
    if (e && actor && !gm) { const live = st.sceneEncounters![scene.id]; if (info.free && useInteraction(live, actor)) { /* one of the two quick things of the turn */ } else { const no = useEconomy(live, actor, 'action', { gm }); if (no) return { ok: false, error: no }; } live.version++; }
    if (seen && thingsOf(s, scene).seen.includes(key)) return { ok: false, error: 'Somebody was faster.' };
    if (found && tokenId) found.give(st, tokenId);
    if (tokenId && (found || mats.length)) pushFx(st, scene.id, [{ kind: 'loot', to: `pc-${tokenId}`, got: [...(found?.got ?? []), ...mats.map((x): Got => ({ orb: x.m, n: x.n, name: CURRENCIES[x.m].name }))], element: 'radiant' }]);
    if (mats.length && tokenId) { const own = structuredClone(st.tokens[tokenId]); mats.forEach((x, i) => addOrbs(own, x.m, x.n, `mat-${rand().toString(16)}-${i}`)); st.tokens = { ...st.tokens, [tokenId]: own }; }
    logCombat(st, scene.id, text); const burning = { ...t.fire, ...fire }; for (const k of quench) delete burning[k];
    let out = put(st, scene.id, { ...t, fire: burning, seen: seen ? [...t.seen, key].slice(-400) : t.seen, finds: t.finds + (found ? 1 : 0), at: Object.keys(t.fire).length ? t.at : Date.now() });
    if (mimic) { const p = hexCentre(map, at), r = addEnemy(out, scene.id, `en-${rand().toString(16)}`, 'mimic', p, undefined, die(20)); if (r.ok) out = r.state; }
    return { ok: true, state: out, message: text };
  });
  if (res.status !== 200) return res;
  if (!(await writeTiles(repo, cid, scene.id, change))) return err(409, 'The map changed at the same time – look again.');
  if (heal && tokenId) await healPc(user, repo, ctx, tokenId, heal, true);
  if (after) { const more = await after(); if (more) { (res.body as { message?: string }).message = `${text}${more}`; await mutate(user, repo, (s) => { const st = structuredClone(s); logCombat(st, scene.id, more.trim()); return { ok: true, state: st }; }); } }
  return res;
}
