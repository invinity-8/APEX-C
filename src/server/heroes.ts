/**
 * APEX 4.3 – the heroes of a player (op `heroes`): choosing one, writing a new one with a black quill (4d6, the lowest does not
 * count, no second throw – the dice are the server's), the last way to the Hall of Heroes, and personal quills.
 */
import { redactItem } from '../game/items/instance.js';
import type { AuthUser, Profile, Repo } from './repo.js';
import type { SceneResult } from './scenes.js';
import type { GameState, Item, Token } from '../game/types.js';
import { bury, cleanText, DEED, DEEDS, EPITAPH, fromBench, heroesOf, MAX_HEROES, MAX_QUILLS, quillItem, quillsOf, sameScores, toBench, toVoid, fromVoid, unbury, type Quills } from '../game/heroes.js';
import { ABILITY_IDS, type AbilityId } from '../game/ownNumbers.js';
import { parseSheet, type CharacterSheet } from '../game/sheet.js';
import { sheetLevel } from '../game/progression.js';
import { parseLook, type FigureLook } from '../game/figure.js';
import { shownLook } from '../game/gearLook.js';
import { baseItem } from '../game/items/bases.js';
import { createItem } from '../game/items/instance.js';
import { seededRng } from '../game/items/generate.js';
import { addToInventory, setBalance } from '../game/items/loot.js';
import { MAX_CURRENCY, type CurrencyId } from '../game/items/currency.js';
import { equipItem, type EquipSlot } from '../game/equipment.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { downtimeOf } from '../game/downtime.js';
import { groundItems } from '../game/groundItems.js';
import { parseMap } from '../campaign/maps.js';
import { decodeTiles, paintHexes } from '../campaign/hexScene.js';
import { GRAVE_SPOTS } from '../campaign/groupHome.js';
import { hexKey } from '../game/hex.js';
import { gmActor, update } from './obelisk.js';
import { foundGroup, restsNow } from './downtime.js';
import { parseStoredSheet } from './sceneLocal.js';
import { placeArrivals } from './sceneTurns.js';
import { bonusPool } from '../game/characterBuild.js';
import { wantsFeat } from '../game/peoples.js';
import { FEATS } from '../game/featList.js';
import type { RulesCore } from '../game/rules5e.js';
import { rulesRequest } from './rules.js';
import { fallenOf } from './rest.js';

const err = (status: number, error: string): SceneResult => ({ status, body: { error } }), done = (message: string, more: Record<string, unknown> = {}): SceneResult => ({ status: 200, body: { ok: true, message, ...more } });
const u32 = () => crypto.getRandomValues(new Uint32Array(1))[0], die = (n: number) => (u32() % n) + 1;
const line = (s: CharacterSheet | null) => s?.details.find((d) => /race, class|class & level|class and level/i.test(d.label))?.value ?? '';

/** What a new hero of a class sets out with. */
const KIT: Record<string, string[]> = {
  barbarian: ['srd-greataxe', 'srd-handaxe', 'srd-hide-armor'], bard: ['srd-rapier', 'srd-leather-armor', 'srd-dagger'], cleric: ['srd-mace', 'srd-shield', 'srd-scale-mail'], druid: ['srd-quarterstaff', 'srd-leather-armor', 'srd-shield'], fighter: ['srd-longsword', 'srd-shield', 'srd-chain-mail'],
  monk: ['srd-quarterstaff', 'srd-dart'], paladin: ['srd-longsword', 'srd-shield', 'srd-chain-mail'], ranger: ['srd-longbow', 'srd-shortsword', 'srd-scale-mail', 'srd-arrow'], rogue: ['srd-shortsword', 'srd-shortbow', 'srd-leather-armor', 'srd-thieves-tools', 'srd-arrow'],
  sorcerer: ['srd-quarterstaff', 'srd-dagger', 'apex-acolyte-robe'], warlock: ['srd-quarterstaff', 'srd-dagger', 'srd-leather-armor'], wizard: ['srd-quarterstaff', 'srd-dagger', 'apex-acolyte-robe'], artificer: ['srd-light-crossbow', 'srd-light-hammer', 'srd-scale-mail', 'srd-crossbow-bolt'],
};
export function setOut(t: Token, cls: string, day: number) {
  const slots: Record<string, EquipSlot> = { weapon: 'main1', shield: 'off1', armor: 'chest' }, used = new Set<string>();
  for (const id of [...(KIT[cls] ?? KIT.fighter), 'srd-bedroll', 'srd-rations-1-day', 'srd-torch', 'srd-potion-of-healing']) {
    const b = baseItem(id); if (!b) continue; const n = /arrow|bolt/.test(id) ? 20 : /ration|torch/.test(id) ? 5 : /dart/.test(id) ? 10 : 1, item = createItem(b, { id: `it-${crypto.randomUUID().slice(0, 8)}`, rarity: 'normal', itemLevel: 1, rng: seededRng(1), quantity: n, source: { kind: 'gm', label: 'Setting out', day } });
    if (addToInventory(t, item)) continue; const slot = slots[b.category]; if (slot && !used.has(slot) && !(slot === 'off1' && /greataxe/.test(id))) { used.add(slot); equipItem(t, item.id, slot); }
  }
  setBalance(t, 'gold', 15);
}

interface Ctx { user: AuthUser; repo: Repo; state: GameState; profiles: Profile[] }
const ownerOf = (c: Ctx, id: string) => c.profiles.find((p) => p.role === 'player' && p.tokenIds.includes(id)) ?? c.profiles.find((p) => p.key === heroesOf(c.state).bench?.[id]?.owner) ?? null;
const purseOf = (c: Pick<Ctx, 'state'>, p: Profile): Quills => quillsOf(c.state, p.key, p.tokenIds.length > 0 || Object.values(heroesOf(c.state).bench ?? {}).some((b) => b.owner === p.key) || Object.values(heroesOf(c.state).void ?? {}).some((b) => b.owner === p.key) || !!heroesOf(c.state).hall?.some((f) => f.owner === p.key));
const setQuills = (s: GameState, key: string, q: Quills) => { const h = heroesOf(s); s.heroes = { ...h, quills: { ...(h.quills ?? {}), [key]: q } }; };
const busy = (s: GameState, id: string): string | null => (Object.values(s.obelisk?.runs ?? {}).some((r) => r.tokenId === id || r.tokenIds?.includes(id)) ? 'Not from inside the Obelisk.' : Object.keys(s.sceneEncounters ?? {}).some((k) => activeEncounter(s, k)?.participants.some((p) => p.tokenId === id)) ? 'The fight is still running – it has to end first.' : null);

/** Takes a hero into play: the one before rests. */
async function play(c: Ctx, p: Profile, id: string): Promise<string | null> {
  const { repo, user } = c, cid = user.campaignId; const r = await update(repo, cid, user.id, (s) => { for (const old of p.tokenIds) { if (old === id || !s.tokens[old]) continue; const no = busy(s, old); if (no) return no; if (fallenOf(s, old)) return `${s.tokens[old].name} lies on the ground – nobody walks away from that.`; toBench(s, old, p.key); } if (!s.tokens[id] && !fromBench(s, id)) return 'This hero is not yours to play.'; }); if (!r.ok) return r.error;
  for (const old of p.tokenIds) if (old !== id) await repo.assignToken(cid, old, null); await repo.updateProfile(cid, p.key, { tokenIds: [id] }); await repo.assignToken(cid, id, p.userId);
  const gm = await gmActor(user, repo), at = gm && repo.sceneRuntime ? (await repo.sceneRuntime.assignments(cid)).find((a) => a.user_id === p.userId)?.scene_id : null; if (gm && at) await placeArrivals(gm, repo, at).catch(() => undefined); return null;
}

/** APEX 4.4 – a player stops: the hero in play rests with everything it owns and waits. Returns why not. */
export async function restHeroes(user: AuthUser, repo: Repo, p: Profile): Promise<string | null> {
  const cid = user.campaignId, r = await update(repo, cid, user.id, (s) => { for (const id of p.tokenIds) { if (!s.tokens[id]) continue; const no = busy(s, id); if (no) return no; toBench(s, id, p.key); } }); if (!r.ok) return r.error;
  for (const id of p.tokenIds) await repo.assignToken(cid, id, null); await repo.updateProfile(cid, p.key, { tokenIds: [] }); return null;
}

/** The chest of a fallen hero on the common ground of the group hideout; returns its hex. */
async function digChest(gm: AuthUser, repo: Repo, state: GameState): Promise<string | undefined> {
  const id = repo.sceneCatalog && repo.sceneRuntime ? await foundGroup(gm, repo, state) : null; if (!id) return undefined;
  for (let i = 0; i < 3; i++) {
    const sc = await repo.sceneCatalog!.get(gm.campaignId, id), map = parseMap(sc?.published_metadata); if (!sc || !map?.hex) return undefined; const taken = new Set((heroesOf(state).graves ?? []).map((g) => g.hex)), spot = GRAVE_SPOTS.map(hexKey).find((k) => !taken.has(k)); if (!spot) return undefined;
    const next = { ...map, hex: paintHexes(map.hex, [spot], 'chest') }; if (await repo.sceneCatalog!.update(gm.campaignId, id, sc.revision, { metadata: next, published_metadata: next })) return spot;
  }
  return undefined;
}
async function clearChest(gm: AuthUser, repo: Repo, state: GameState, hex: string) {
  const id = downtimeOf(state).group?.sceneId, sc = id ? await repo.sceneCatalog?.get(gm.campaignId, id) : null, map = parseMap(sc?.published_metadata); if (!sc || !map?.hex || decodeTiles(map.hex).get(hex as never)?.id !== 'chest') return;
  const next = { ...map, hex: paintHexes(map.hex, [hex as never], 'flowers') }; await repo.sceneCatalog!.update(gm.campaignId, sc.id, sc.revision, { metadata: next, published_metadata: next });
}

async function overview(c: Ctx) {
  const { user, repo, state } = c, cid = user.campaignId, h = heroesOf(state), me = c.profiles.find((p) => p.userId === user.id)!, players = c.profiles.filter((p) => p.active && p.role === 'player');
  const mine = user.role === 'gm' ? [] : [...me.tokenIds.filter((id) => state.tokens[id]?.kind === 'player').map((id) => ({ t: state.tokens[id], on: true })), ...Object.values(h.bench ?? {}).filter((b) => b.owner === me.key).map((b) => ({ t: b.token, on: false }))];
  const card = async ({ t, on }: { t: Token; on: boolean }) => { const sheet = parseStoredSheet((await repo.loadSheet(cid, t.id).catch(() => null))?.data); return { tokenId: t.id, name: t.name, title: t.title, color: t.color, active: on, level: sheetLevel(sheet), line: line(sheet), look: shownLook(t) ?? null, ...(on && fallenOf(state, t.id) ? { fallen: fallenOf(state, t.id) } : {}) }; };
  return {
    role: user.role, me: { key: me?.key, name: user.displayName }, heroes: await Promise.all(mine.map(card)), quills: user.role === 'gm' ? null : purseOf(c, me), draft: user.role === 'gm' ? null : h.drafts?.[me.key] ?? null, max: MAX_HEROES,
    void: Object.entries(h.void ?? {}).filter(([, b]) => user.role === 'gm' || b.owner === me.key).map(([id, b]) => ({ id, name: b.token.name, color: b.token.color, look: shownLook(b.token) ?? null, at: b.at, player: c.profiles.find((p) => p.key === b.owner)?.displayName ?? '' })),
    party: players.map((p) => ({ key: p.key, name: p.displayName, quills: purseOf(c, p), heroes: [...p.tokenIds.flatMap((id) => (state.tokens[id] ? [{ id, name: state.tokens[id].name, fallen: fallenOf(state, id) }] : [])), ...Object.entries(h.bench ?? {}).filter(([, b]) => b.owner === p.key).map(([id, b]) => ({ id, name: b.token.name, fallen: null, rests: true }))] })),
    hall: (h.hall ?? []).map(({ token: _t, ...f }) => { void _t; return { ...f, mine: user.role === 'gm' || f.owner === me.key }; }), graves: h.graves ?? [], found: h.found ?? [],
  };
}

export async function heroesRequest(user: AuthUser, method: string, body: unknown, repo: Repo): Promise<SceneResult> {
  const cid = user.campaignId, stored = await repo.loadState(cid); if (!stored) return err(409, 'The campaign has not been initialised yet.');
  const c: Ctx = { user, repo, state: stored.state, profiles: await repo.profiles(cid) }, gm = user.role === 'gm'; if (method === 'GET') return { status: 200, body: await overview(c) }; if (method !== 'POST') return err(405, 'Method not allowed.');
  const v = body as Record<string, unknown> | null; if (!v || typeof v.action !== 'string') return err(400, 'Invalid action.'); const me = c.profiles.find((p) => p.userId === user.id); if (!me) return err(403, 'No profile.');
  const edit = (fn: Parameters<typeof update>[3]) => update(repo, cid, user.id, fn), kind = v.kind === 'white' ? 'white' as const : v.kind === 'black' ? 'black' as const : null;

  // ---------------------------------------------------------------- choosing and writing (players)
  if (v.action === 'choose') { if (gm) return err(403, 'The Game Master plays everybody else.'); if (typeof v.tokenId !== 'string') return err(400, 'Choose a hero.'); if (!me.tokenIds.includes(v.tokenId) && heroesOf(c.state).bench?.[v.tokenId]?.owner !== me.key) return err(403, 'This hero is not yours to play.'); if (me.tokenIds.length === 1 && me.tokenIds[0] === v.tokenId) return done('Ready.', { tokenId: v.tokenId }); const no = await play(c, me, v.tokenId); return no ? err(409, no) : done('Ready.', { tokenId: v.tokenId }); }
  if (v.action === 'begin') {
    if (gm) return err(403, 'Quills belong to the players.'); if (heroesOf(c.state).drafts?.[me.key]) return done('Your quill is still wet.', { rolls: heroesOf(c.state).drafts![me.key].rolls });
    const living = me.tokenIds.filter((id) => c.state.tokens[id]).length + Object.values(heroesOf(c.state).bench ?? {}).filter((b) => b.owner === me.key).length; if (living >= MAX_HEROES) return err(409, `${MAX_HEROES} living heroes are as many as one player can lead.`);
    const rolls: number[][] = Array.from({ length: 6 }, () => []); let kept = rolls;
    const r = await edit((s) => { const q = purseOf({ state: s }, me), h = heroesOf(s); if (h.drafts?.[me.key]) { kept = h.drafts[me.key].rolls; return; } if (q.black < 1) return 'You have no black quill left.'; setQuills(s, me.key, { ...q, black: q.black - 1, spent: q.spent + 1 }); s.heroes = { ...heroesOf(s), drafts: { ...(h.drafts ?? {}), [me.key]: { rolls, individual: true, at: new Date().toISOString() } } }; });
    return r.ok ? done('Roll each score once.', { rolls: kept }) : err(409, r.error);
  }
  if (v.action === 'rollStat') {
    const index = Number(v.index);
    if (gm || typeof v.index !== 'number' || !Number.isInteger(index) || index < 0 || index >= 6) return err(400, 'Choose a score.');
    const draft = heroesOf(c.state).drafts?.[me.key];
    if (!draft) return err(409, 'Start a hero first.');
    const dice = Array.from({ length: 4 }, () => die(6));
    let rolls = draft.rolls;
    const r = await edit((s) => {
      const h = heroesOf(s), live = h.drafts?.[me.key];
      if (!live || live.at !== draft.at) return 'This draft has changed.';
      rolls = live.rolls;
      if (rolls[index]?.length) return;
      rolls = rolls.map((row, i) => i === index ? dice : row);
      s.heroes = { ...h, drafts: { ...h.drafts, [me.key]: { ...live, rolls } } };
    });
    return r.ok ? done('Score locked.', { rolls }) : err(409, r.error);
  }
  if (v.action === 'finish') {
    const draft = heroesOf(c.state).drafts?.[me.key]; if (gm || !draft) return err(409, 'Take a black quill first.');
    const name = cleanText(v.name, 40); if (!name) return err(400, 'Every hero has a name.'); const parsed = parseSheet(v.sheet); if (!parsed.ok) return err(400, parsed.error); const sheet = parsed.sheet, scores = v.scores as Record<AbilityId, unknown> | null;
    if (draft.rolls.length !== 6 || draft.rolls.some(row => row.length !== 4) || !scores || !ABILITY_IDS.every((a) => Number.isInteger(scores[a])) || !sameScores(draft.rolls, ABILITY_IDS.map((a) => scores[a] as number))) return err(422, 'These are not the numbers the dice gave you.');
    const plus = ABILITY_IDS.map((a) => (Number(/\d+/.exec(sheet.attributes.find((x) => x.name.toLowerCase().startsWith(a))?.value ?? '')?.[0]) || 0) - Math.min(20, scores[a] as number)); if (plus.some((n) => n < 0 || n > 4) || plus.reduce((a, b) => a + b, 0) > 7) return err(422, 'The scores do not fit the dice and the people.');
    if (draft.individual || v.ancestryPoints) {
      const allocation = v.ancestryPoints as { race: string | null; subrace: string | null; extra: Partial<Record<AbilityId, number>>; feat?: { slug: string; raise?: AbilityId } } | undefined;
      if (!allocation?.extra) return err(422, 'Allocate your ability points first.');
      const { race, subrace, extra, feat } = allocation;
      const response = await rulesRequest(user, 'GET', { part: 'core' }, null, repo);
      if (response.status !== 200) return err(503, 'Cannot verify ancestry right now.');
      const core = response.body as RulesCore;
      if ((race !== null && !core.races.some(x => x.slug === race)) ||
          (subrace !== null && !core.subraces.some(x => x.slug === subrace && x.raceSlug === race)))
        return err(422, 'Unknown ancestry.');
      const points = ABILITY_IDS.map(a => extra[a] ?? 0);
      if (points.some(n => !Number.isInteger(n) || n < 0 || n > 2) ||
          points.reduce((a,b) => a+b, 0) !== bonusPool(core, race, subrace)) return err(422, 'Check the ancestry point pool.');
      const raises = wantsFeat(race, subrace) && feat ? FEATS.find(x => x.slug === feat.slug)?.raise : undefined;
      const raised = raises && feat?.raise && raises.includes(feat.raise) ? feat.raise : raises?.[0];
      if (ABILITY_IDS.some((a,i) => plus[i] !== Math.min(20 - Number(scores[a]), points[i] + Number(raised === a))))
        return err(422, 'The sheet does not match your rolls and ability points.');
    }
    if (sheetLevel(sheet) !== 1) return err(422, 'Every hero begins at level 1.'); if ((sheet.hitPoints?.max ?? 0) > 20) return err(422, 'Too many hit points for level 1.');
    const look: FigureLook | null = v.look ? parseLook(v.look) : null, color = typeof v.color === 'string' && /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : '#8bb5dc', id = `hero-${crypto.randomUUID().slice(0, 10)}`, cls = typeof v.cls === 'string' ? v.cls : '';
    if ((await repo.saveSheet(cid, id, sheet, 0, user.id)) === null) return err(409, 'Please try again.');
    const r = await edit((s) => {
      const h = heroesOf(s); if (h.drafts?.[me.key]?.at !== draft.at) return 'This quill has been used already.'; const like = Object.values(s.tokens).find((t) => t.kind === 'player') ?? Object.values(h.bench ?? {})[0]?.token ?? h.hall?.at(-1)?.token, party = like?.teamId ?? 'party';
      const t: Token = { id, name, kind: 'player', teamId: party, title: cleanText(v.title, 60) || line(sheet), color, initials: name.slice(0, 2).toUpperCase(), pos: like ? { ...like.pos } : { q: 0, r: 0 }, movePoints: s.config.defaultMovePoints, maxMovePoints: s.config.defaultMovePoints, visionRadius: s.config.defaultVisionRadius, visionBonus: 0, controllers: [], sharesWithParty: true, inventory: [], ...(look ? { figure: look } : {}) };
      setOut(t, cls, s.day); const { [me.key]: _x, ...drafts } = h.drafts; void _x; s.heroes = { ...h, drafts, bench: { ...(h.bench ?? {}), [id]: { owner: me.key, token: t } } };
    });
    return r.ok ? done(`${name} enters the world.`, { tokenId: id }) : err(409, r.error);
  }
  if (v.action === 'rollHp') { // once per level: whoever closes the window finds the same die again
    const id = String(v.tokenId); if (!gm && !me.tokenIds.includes(id)) return err(403, 'This is not your character.'); const sides = Number(v.die); if (![6, 8, 10, 12].includes(sides)) return err(400, 'Unknown die.'); const level = (sheetLevel(parseStoredSheet((await repo.loadSheet(cid, id))?.data)) ?? 0) + 1, n = die(sides); let roll = n;
    const r = await edit((s) => { const h = heroesOf(s), was = h.hp?.[id]; if (was?.level === level) { roll = Math.min(sides, was.roll); return; } s.heroes = { ...h, hp: { ...(h.hp ?? {}), [id]: { level, roll: n } } }; }); return r.ok ? done(`${roll} on the d${sides}.`, { roll }) : err(409, r.error);
  }

  // APEX 4.9 – a look at what somebody else wears (only what is worn; unknown magic stays unknown)
  if (v.action === 'inspect') {
    const t = typeof v.tokenId === 'string' ? c.state.tokens[v.tokenId] : undefined; if (!t || t.kind !== 'player') return err(404, 'Nobody to look at.'); const ids = new Set(Object.values(t.equipment?.slots ?? {}));
    return done('', { hero: { tokenId: t.id, name: t.name, title: t.title, ...(t.equipment ? { equipment: { ...structuredClone(t.equipment) } } : {}), inventory: t.inventory.filter((i) => ids.has(i.id)).map((i) => redactItem(structuredClone(i))) } });
  }
  // ---------------------------------------------------------------- quills
  if (v.action === 'claim') {
    if (gm) return err(403, 'Only the finder may claim a quill.');
    const r = await edit((s) => {
      const h = heroesOf(s), f = h.found?.find(x => x.id === v.id);
      if (!f || !me.tokenIds.includes(f.by)) return 'Only the finder may claim this quill.';
      const q = purseOf({ state: s }, me);
      if (q[f.kind] >= (f.kind === 'black' ? 3 : MAX_QUILLS)) return 'No room. Spend a quill first.';
      s.heroes = { ...h, found: h.found!.filter(x => x !== f) };
      setQuills(s, me.key, { ...q, [f.kind]: q[f.kind] + 1 });
    });
    return r.ok ? done('Quill collected.') : err(409, r.error);
  }
  if (v.action === 'grant') {
    const to = c.profiles.find((p) => p.key === v.to && p.role === 'player'), n = Number(v.n ?? 1); if (!gm) return err(403, 'Only the Game Master.'); if (!kind || !to || !Number.isInteger(n) || Math.abs(n) > MAX_QUILLS) return err(400, 'Choose a quill and somebody.');
    const r = await edit((s) => { const q = purseOf({ state: s }, to); setQuills(s, to.key, { ...q, [kind]: Math.max(0, Math.min(kind === 'black' ? Math.max(3, q.black) : MAX_QUILLS, q[kind] + n)) }); }); return r.ok ? done(`${to.displayName}: ${n > 0 ? 'one more' : 'one less'} ${kind} quill.`) : err(409, r.error);
  }
  if (v.action === 'drop') { // GM: lay one down on a map by hand
    if (!gm) return err(403, 'Only the Game Master.'); const sc = typeof v.sceneId === 'string' && repo.sceneRuntime ? await repo.sceneRuntime.scene(cid, v.sceneId) : null, map = parseMap(sc?.published_metadata); if (!sc || !map?.hex || !kind) return err(400, 'Choose a battle map and a quill.'); const spawn = map.nodes.find((n) => n.kind === 'spawn'), at = Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: Number(v.x), y: Number(v.y) } : spawn; if (!at) return err(400, 'Choose a place.');
    const r = await edit((s) => { const id = `quill-${crypto.randomUUID().slice(0, 8)}`; s.sceneItems = { ...(s.sceneItems ?? {}), [sc.id]: [...groundItems(s, sc.id), { id, item: quillItem(kind, id), x: at.x, y: at.y }] }; }); return r.ok ? done(`A ${kind} quill lies on the map.`) : err(409, r.error);
  }

  // ---------------------------------------------------------------- death
  if (v.action === 'unwrite') { // a white quill strikes out one death
    const id = String(v.tokenId), t = c.state.tokens[id]; if (!t || fallenOf(c.state, id) !== 'dead') return err(409, 'Nobody lies dead there.');
    const payer = gm ? null : me, paid = await edit((s) => { if (fallenOf(s, id) !== 'dead') return 'Too late.'; if (payer) { const q = purseOf({ state: s }, payer); if (q.white < 1) return 'You have no white quill.'; setQuills(s, payer.key, { ...q, white: q.white - 1 }); } for (const k of ['sceneDying', 'sceneEffects'] as const) if (s[k]) (s as unknown as Record<string, unknown>)[k] = structuredClone(s[k]); for (const [scene, l] of Object.entries(s.sceneDying ?? {})) { if (!l[id]) continue; delete l[id]; const fx = s.sceneEffects?.[scene]; if (fx?.[`pc-${id}`]) fx[`pc-${id}`] = fx[`pc-${id}`].filter((e) => !(e.key === 'unconscious' && e.name.startsWith('Down'))); } }); if (!paid.ok) return err(409, paid.error);
    for (let i = 0; i < 4; i++) { const row = await repo.loadSheet(cid, id), sheet = parseStoredSheet(row?.data); if (!row || !sheet.hitPoints) break; if ((await repo.saveSheet(cid, id, { ...sheet, hitPoints: { ...sheet.hitPoints, current: Math.max(1, Math.ceil(sheet.hitPoints.max / 2)) } }, row.version, user.id)) !== null) break; }
    return done(`The death of ${t.name} has been struck out.`);
  }
  // APEX 4.7 – a hero nobody wants to play any more: into the void (with everything, to be called back) or, alive, to the hall
  if (v.action === 'toVoid' || v.action === 'retire') {
    const id = String(v.tokenId), h = heroesOf(c.state), t = c.state.tokens[id] ?? h.bench?.[id]?.token, p = ownerOf(c, id); if (!t || t.kind !== 'player') return err(404, 'Character not found.');
    if (!gm && p?.key !== me.key) return err(403, 'This is not your hero.'); const no = busy(c.state, id); if (no) return err(409, no);
    const fallen = c.state.tokens[id] ? fallenOf(c.state, id) : null; if (fallen === 'dead' && v.action === 'retire') return err(409, `${t.name} is dead. The Game Master confirms that at the figure.`); if (fallen && !gm) return err(409, `${t.name} lies on the ground – nobody walks away from that.`);
    const at = new Date().toISOString(); let hex: string | undefined;
    if (v.action === 'retire') { const master = gm ? user : await gmActor(user, repo), things = t.inventory.length + (t.stash?.length ?? 0) + Object.values(t.currency ?? {}).reduce((a, n) => a + (n ?? 0), 0); if (master && things) hex = await digChest(master, repo, c.state).catch(() => undefined); }
    const sheet = v.action === 'retire' ? parseStoredSheet((await repo.loadSheet(cid, id))?.data) : null;
    const r = await edit((s) => {
      const n = busy(s, id); if (n) return n;
      if (v.action === 'toVoid') return toVoid(s, id, p?.key ?? '', at) ? undefined : 'This hero is gone already.';
      if (!s.tokens[id] && !fromBench(s, id)) return 'This hero is gone already.';
      if (!bury(s, id, { owner: p?.key ?? '', player: p?.displayName ?? '', line: line(sheet!), level: sheetLevel(sheet!) ?? 1, look: shownLook(s.tokens[id]), tier: (s.obelisk?.records?.[id] as { best?: number } | undefined)?.best, at, retired: true, ...(hex ? { hex } : {}) })) return 'This hero is gone already.';
    });
    if (!r.ok) return err(409, r.error); if (p?.tokenIds.includes(id)) await repo.updateProfile(cid, p.key, { tokenIds: p.tokenIds.filter((x) => x !== id) }); await repo.assignToken(cid, id, null);
    return done(v.action === 'toVoid' ? `${t.name} is in the void, with everything they own. They can be called back.` : `${t.name} has earned some peace and stands in the Hall of Heroes.${hex ? ' What they carried lies in a chest in the group hideout.' : ''}`);
  }
  if (v.action === 'fromVoid') {
    const id = String(v.tokenId), b = heroesOf(c.state).void?.[id]; if (!b) return err(404, 'Nobody of that name is in the void.'); if (!gm && b.owner !== me.key) return err(403, 'This is not your hero.'); let name = '';
    const owner = c.profiles.find((p) => p.key === b.owner), r = await edit((s) => { const h = heroesOf(s), living = (owner?.tokenIds ?? []).filter((x) => s.tokens[x]).length + Object.values(h.bench ?? {}).filter((x) => x.owner === b.owner).length; if (living >= MAX_HEROES) return `${MAX_HEROES} living heroes are as many as one player can lead. Send another one away first.`; const n = fromVoid(s, id); if (!n) return 'Nobody of that name is in the void.'; name = n; });
    return r.ok ? done(`${name} is back and waits to be chosen.`, { tokenId: id }) : err(409, r.error);
  }
  if (v.action === 'toHall') {
    if (!gm) return err(403, 'Only the Game Master confirms a death.'); const id = String(v.tokenId), t = c.state.tokens[id]; if (!t || t.kind !== 'player') return err(404, 'Character not found.'); if (fallenOf(c.state, id) !== 'dead') return err(409, `${t.name} is not dead.`); const no = busy(c.state, id); if (no) return err(409, no);
    const p = ownerOf(c, id), sheet = parseStoredSheet((await repo.loadSheet(cid, id))?.data), at = Object.entries(c.state.sceneDying ?? {}).find(([, l]) => l[id]?.dead), where = at && repo.sceneRuntime ? (await repo.sceneRuntime.scene(cid, at[0]))?.name : undefined, hex = await digChest(user, repo, c.state).catch(() => undefined);
    const r = await edit((s) => { const n = busy(s, id); if (n) return n; const x = Object.values(s.sceneDying ?? {}).find((l) => l[id]?.dead)?.[id]; if (!x) return `${t.name} is not dead.`; bury(s, id, { owner: p?.key ?? '', player: p?.displayName ?? '', line: line(sheet), level: sheetLevel(sheet) ?? 1, look: shownLook(s.tokens[id]), by: x.by, where, tier: (s.obelisk?.records?.[id] as { best?: number } | undefined)?.best, at: new Date().toISOString(), hex }); }); if (!r.ok) return err(409, r.error);
    if (p) await repo.updateProfile(cid, p.key, { tokenIds: p.tokenIds.filter((x) => x !== id) }); await repo.assignToken(cid, id, null);
    return done(`${t.name} has gone to the Hall of Heroes. ${hex ? 'What they carried lies in a chest in the group hideout.' : 'What they carried is kept for the group.'}`);
  }
  if (v.action === 'fromHall') { const was = heroesOf(c.state).hall?.find((x) => x.id === v.id); if (!gm && !(was?.retired && was.owner === me.key)) return err(403, 'Only the Game Master.'); if (!gm && me.tokenIds.filter((x) => c.state.tokens[x]).length + Object.values(heroesOf(c.state).bench ?? {}).filter((x) => x.owner === me.key).length >= MAX_HEROES) return err(409, `${MAX_HEROES} living heroes are as many as one player can lead.`); let name = ''; const r = await edit((s) => { const f = unbury(s, String(v.id)); if (!f) return 'Nobody of that name is in the hall.'; name = f.name; }); return r.ok ? done(`${name} lives again and waits to be chosen. The chest stays where it is.`) : err(409, r.error); }
  if (v.action === 'inscribe') {
    const deeds = Array.isArray(v.deeds) ? v.deeds.slice(0, DEEDS).map((d) => cleanText(d, DEED)).filter(Boolean) : [], epitaph = cleanText(v.epitaph, EPITAPH);
    const r = await edit((s) => { const h = heroesOf(s), f = h.hall?.find((x) => x.id === v.id); if (!f) return 'Nobody of that name is in the hall.'; if (!gm && f.owner !== me.key) return 'Only the player who led this hero writes here.'; s.heroes = { ...h, hall: h.hall!.map((x) => (x === f ? { ...x, epitaph, deeds } : x)) }; }); return r.ok ? done('Carved in stone.') : err(409, r.error);
  }
  if (v.action === 'takeGrave') { // from the chest of a fallen friend into the own pack
    const to = String(v.tokenId); if (!gm && !me.tokenIds.includes(to)) return err(403, 'This is not your character.'); if (!gm && !c.state.obelisk?.anytime && !(await restsNow(repo, cid, user.id, c.state))) return err(409, 'The chest stands in the group hideout – it opens during downtime.'); let said = '', empty: string | undefined;
    const r = await edit((s, _ob, own) => {
      const h = heroesOf(s), g = h.graves?.find((x) => x.id === v.id); if (!g) return 'The chest is empty.'; if (s.tokens[to]?.kind !== 'player') return 'Character not found.'; const t = own(to); let items = g.items, currency = g.currency;
      if (v.itemId === 'purse') { for (const [k, n] of Object.entries(currency)) setBalance(t, k as CurrencyId, Math.min(MAX_CURRENCY, (t.currency?.[k as CurrencyId] ?? 0) + (n ?? 0))); currency = {}; said = `${t.name} takes the purse.`; }
      else { const item = items.find((x: Item) => x.id === v.itemId); if (!item) return 'Somebody else took it already.'; const no = addToInventory(t, structuredClone(item)); if (no) return no; items = items.filter((x) => x !== item); said = `${t.name} takes ${item.name}.`; }
      const left = items.length || Object.keys(currency).length; if (!left) empty = g.hex; s.heroes = { ...h, graves: left ? h.graves!.map((x) => (x === g ? { ...g, items, currency } : x)) : h.graves!.filter((x) => x !== g) };
    }); if (!r.ok) return err(409, r.error); if (empty) { const g = await gmActor(user, repo); if (g) await clearChest(g, repo, r.state, empty).catch(() => undefined); } return done(said);
  }
  return err(400, 'Unknown action.');
}
