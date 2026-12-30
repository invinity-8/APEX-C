/** APEX 3.9 – ways that run straight, gates between rocks, secrets, where enemies look, and who stands where. */
import { beforeEach, describe, expect, it } from 'vitest';
import { GOODIES, fits, hideGoodies } from '../src/campaign/goodies';
import { decodeTiles, encodeTiles, hexAt, hexCentre, hexLine, hexSceneMap } from '../src/campaign/hexScene';
import { emptyMap, parseMap, type SceneMap } from '../src/campaign/maps';
import { buildSituation, SITUATIONS } from '../src/campaign/situations';
import { linksOf } from '../src/campaign/smartTiles';
import { wayOf } from '../src/campaign/ways';
import { roomy, spotsAround } from '../src/game/groups';
import { ORIGIN, distance, hexKey, parseKey } from '../src/game/hex';
import { hideSpot, watchField, watchersOf } from '../src/game/watchField';
import { withSrdSpells } from '../src/game/sceneActions';
import { sensed } from '../src/game/alertness';
import { planAiStep } from '../src/game/enemyAi';
import { helpOptions, inReach } from '../src/components/helpFallen';
import { baseItem } from '../src/game/items/bases';
import { createItem } from '../src/game/items/instance';
import { seededRng } from '../src/game/items/generate';
import { battleSetup, fighter, type Battle } from './battleSetup';

const board = (r: number, f: (q: number, r: number) => string): SceneMap => hexSceneMap(emptyMap('battle'), encodeTiles(r, 'battle', (h) => f(h.q, h.r)));
const lookOf = (m: SceneMap) => { const t = decodeTiles(m.hex!); return (k: string) => t.get(k); };

describe('ways', () => {
  it('rails along a crooked line of hexes lie on one line and meet at every border', () => {
    const line = hexLine({ q: 2, r: -5 }, { q: -3, r: 5 }).map(hexKey), m = board(6, (q, r) => (line.includes(hexKey({ q, r })) ? 'rails' : 'cavefloor')), look = lookOf(m), xs: number[] = [];
    for (let i = 1; i + 2 < line.length; i++) {
      const at = (k: string) => { const h = parseKey(k); return { x: Math.sqrt(3) * (h.q + h.r / 2), y: 1.5 * h.r }; }, a = wayOf(look, line[i])!, b = wayOf(look, line[i + 1])!, A = at(line[i]), B = at(line[i + 1]);
      expect(Math.min(...a.ends.flatMap((p) => b.ends.map((q) => Math.hypot(A.x + p.x - B.x - q.x, A.y + p.y - B.y - q.y))))).toBeLessThan(1e-6); xs.push(A.x + a.mid.x);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.9); // the hexes themselves swing twice as far
  });
  it('a gate between rocks closes the gap at any angle', () => {
    const gap = board(4, (q, r) => (q === 0 && r === 0 ? 'archway' : (q === 1 && r === 0) || (q === 2 && r === -1) || (q === -1 && r === 0) || (q === -2 && r === 1) ? 'boulder' : 'grass')), a = linksOf(lookOf(gap), '0,0').angle!;
    expect(Math.abs(Math.sin(a))).toBeLessThan(0.45); expect(Math.abs(Math.sin(a))).toBeGreaterThan(0.01);
  });
});
describe('places to stand', () => {
  it('nobody starts in a hollow inside the rock', () => {
    const m = board(6, (q, r) => (Math.abs(q) + Math.abs(r) === 0 ? 'cavefloor' : distance({ q, r }, ORIGIN) <= 2 ? 'cavewall' : 'cavefloor')); expect(roomy(m)('0,0')).toBe(false);
    for (const p of spotsAround(m, hexCentre(m, ORIGIN), 5, new Set())) expect(distance(hexAt(m, p), ORIGIN)).toBeGreaterThan(2);
  });
});
describe('where enemies look', () => {
  const m = board(10, (q, r) => (q === 3 && Math.abs(r) <= 2 ? 'wall' : 'grass')), foe = { id: 'e', kind: 'enemy' as const, name: 'Orc', ...hexCentre(m, ORIGIN), perception: 10 };
  it('behind a wall one may hide, in the open one is seen; near ones notice more', () => {
    const w = watchersOf(m, [foe], 'bright'), f = watchField(m, w, () => true); expect(f.seen.has('-6,0')).toBe(true); expect(f.care.get('-6,0')).toBe(10); expect(f.seen.has('6,-1')).toBe(false);
    expect(hideSpot(m, w, { q: 6, r: -1 }, 5).seenBy).toEqual([]); const open = hideSpot(m, w, { q: -4, r: 0 }, 5); expect(open.seenBy).toEqual(['Orc']); expect(open.chance).toBeCloseTo(0.75);
    expect(watchField(m, watchersOf(m, [foe], 'dark'), () => true).seen.has('-6,0')).toBe(false); expect(watchersOf(m, [{ ...foe, condition: 'down' as const }], 'bright')).toEqual([]);
  });
  it('danger within 60 ft is felt, unless it hides well', () => { expect(sensed(12, null, 60)).toBe(true); expect(sensed(12, null, 65)).toBe(false); expect(sensed(12, 17, 30)).toBe(true); expect(sensed(12, 18, 30)).toBe(false); });
  it('an enemy that sees nobody looks for them instead of knowing', () => {
    const me = { id: 'npc-e', name: 'Orc', side: 'enemy', ...hexCentre(m, ORIGIN), alt: 0, hp: 1, profile: { tactic: 'brute', mood: 'aggressive' }, attacks: [], attacksLeft: 1, actionFree: true, bonusFree: true, dashed: false, moveLeft: 30, areas: [], buffs: [] } as never, far = { id: 'pc-a', name: 'A', side: 'party' as const, ...hexCentre(m, { q: -9, r: 0 }), alt: 0, hp: 1, unseen: true };
    expect(planAiStep(m, me, [far])).toMatchObject({ kind: 'end' }); const s = planAiStep(m, { ...(me as object), rumour: { x: far.x, y: far.y } } as never, [far]); expect(s).toMatchObject({ kind: 'move', why: 'searches for the intruders' }); expect(distance(hexAt(m, s as { x: number; y: number } as never), { q: -9, r: 0 })).toBeLessThan(9);
  });
});
describe('secrets', () => {
  it('twenty kinds; the app finds fitting, reachable places on every kind of map', () => {
    expect(GOODIES).toHaveLength(20); expect(new Set(GOODIES.map((g) => g.id)).size).toBe(20); let found = 0;
    for (const s of SITUATIONS.slice(0, 14)) { const p = buildSituation(s.id, 'meadow', 14, 5); if (!p) continue; const m = hexSceneMap(emptyMap('battle'), p.hex), list = hideGoodies(m, 4, 9); found += list.length; expect(parseMap({ ...m, nodes: list })).toBeTruthy(); for (const n of list) { expect(n.visible).toBe(false); expect(fits(m, GOODIES.find((g) => g.id === n.group)!, hexKey(hexAt(m, n)))).toBe(true); } }
    expect(found).toBeGreaterThan(30);
    // APEX 4.4 – something for nimble hands, for casters and for friendly people on most maps
    const p = buildSituation(SITUATIONS[0].id, 'meadow', 16, 5)!, m = hexSceneMap(emptyMap('battle'), p.hex), kinds = hideGoodies(m, 4, 3).map((n) => GOODIES.find((g) => g.id === n.group)!.family); expect(new Set(kinds.filter(Boolean))).toEqual(new Set(['being', 'seal', 'lock']));
  });
  const beside = (m: SceneMap) => { const h = hexAt(m, m.nodes.find((x) => x.kind === 'spawn')!); return hexCentre(m, { q: h.q + 1, r: h.r }); };
  let b: Battle, n = 0; beforeEach(async () => { b = await battleSetup(`39390002-0000-4000-8000-${String(++n).padStart(12, '0')}`, (m) => ({ ...m, nodes: [...m.nodes, { id: 'sec', ...beside(m), label: 'x', description: '', kind: 'goodie', group: 'traveller', visible: false, width: 50, height: 50, targetScene: null }] })); await b.saveSheet(fighter()); });
  it('stays unknown until somebody walks past; then it can be opened once', async () => {
    expect(JSON.stringify(await b.view())).not.toContain('traveller'); await b.place(); b.heroTurn(); const at = beside(b.scene.published_metadata as unknown as SceneMap);
    expect((await b.turn({ action: 'goodie', id: 'sec', tokenId: b.hero })).status).toBe(404); expect((await b.turn({ action: 'goodie', id: 'sec', show: true })).status).toBe(403); expect((await b.turn({ action: 'goodie', id: 'sec', show: true }, 'gm')).status).toBe(200);
    expect((await b.view()).goodies).toEqual([{ id: 'sec', type: 'traveller', x: at.x, y: at.y }]);
    const r = await b.turn({ action: 'goodie', id: 'sec', tokenId: b.hero }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect((await b.turn({ action: 'goodie', id: 'sec', tokenId: b.hero })).status).toBe(409); expect((await b.view()).goodies![0].open).toBe(true);
  });
  it('APEX 4.4 – locks need tools and dexterity, seals Arcana or a slot; a failure is remembered', async () => {
    const node = (id: string, m: SceneMap) => ({ id, ...beside(m), label: 'x', description: '', kind: 'goodie' as const, group: id, visible: false, width: 50, height: 50, targetScene: null }); b = await battleSetup('39390002-0000-4000-8000-000000000999', (m) => ({ ...m, nodes: [...m.nodes, ...['lockbox', 'arcanestash', 'hermit'].map((x) => node(x, m))] })); await b.saveSheet(fighter());
    let at = ''; const kind = async (group: string) => { at = group; const st = b.repo.states.get(b.cid)!.state; delete st.sceneGoodies; await b.turn({ action: 'goodie', id: at, show: true }, 'gm'); return b.repo.states.get(b.cid)!.state; }, go = async (more: Record<string, unknown>) => { b.heroTurn(); return b.turn({ action: 'goodie', id: at, tokenId: b.hero, ...more }); };
    await b.place(); let st = await kind('lockbox'); st.tokens[b.hero].inventory = []; expect((await go({})).status).toBe(400); expect((await go({ way: 'pick' })).body).toMatchObject({ error: expect.stringMatching(/thieves/) });
    const pick = createItem(baseItem('apex-lockpick')!, { id: 'lp', rarity: 'normal', itemLevel: 1, rng: seededRng(1), quantity: 40, source: { kind: 'gm', label: 'x', day: 1 } }); st.tokens[b.hero].inventory = [pick];
    let broke = 0, open = false; for (let i = 0; i < 40 && !open; i++) { const r = await go({ way: 'pick' }); expect(r.status, JSON.stringify(r.body)).toBe(200); if (/breaks/.test(JSON.stringify(r.body))) broke++; else open = true; } expect(open).toBe(true); st = b.repo.states.get(b.cid)!.state; expect(st.tokens[b.hero].inventory.find((i) => i.id === 'lp')!.quantity).toBe(40 - broke); expect((st.sceneFx?.[b.scene.id] ?? []).some((f) => f.kind === 'loot' && f.got!.some((g) => g.orb === 'gold' && g.n > 0))).toBe(true); expect(st.tokens[b.hero].currency!.gold).toBeGreaterThan(0);
    await kind('arcanestash'); expect((await go({ way: 'force' })).status).toBe(409); await b.saveSheet({ ...fighter(), resources: [{ id: 's2', name: 'Spell slots (level 2)', current: 1, max: 1, reset: 'Long rest' }] } as never); const f = await go({ way: 'force' }); expect(f.status, JSON.stringify(f.body)).toBe(200); expect(JSON.stringify(await b.repo.loadSheet(b.cid, b.hero))).toMatch(/"current":0,"max":1/);
    await kind('hermit'); let said = false; for (let i = 0; i < 30 && !said; i++) { await kind('hermit'); const r = await go({ way: 'talk' }); if (/looks past/.test(JSON.stringify(r.body))) { said = true; expect((await go({ way: 'talk' })).status).toBe(409); expect((await b.view()).goodies![0]).toMatchObject({ failed: ['talk'] }); expect((await go({ way: 'song' })).status).toBe(200); } } expect(said).toBe(true);
  });
  it('whoever walks past rolls Perception without asking and finds it after a few tries at the latest', async () => {
    await b.turn({ action: 'endInitiative' }, 'gm'); const m = b.scene.published_metadata as unknown as SceneMap, h = hexAt(m, await b.place()), there = hexCentre(m, { q: h.q, r: h.r + 1 }), back = hexCentre(m, h); let said = '';
    for (let i = 0; i < 6 && !said; i++) { const to = i % 2 ? back : there, r = await b.move(to.x, to.y); expect(r.status, JSON.stringify(r.body)).toBe(200); if (JSON.stringify(r.body).includes('notices something')) said = 'yes'; else expect((await b.view()).goodies).toBeUndefined(); }
    expect(said).toBe('yes'); expect((await b.view()).goodies).toHaveLength(1);
  });
});
describe('help for the fallen', () => {
  it('lists potion, throw, kit, spells and Medicine with their reach', () => {
    const sheet = withSrdSpells({ ...fighter(), resources: [{ id: 'r1', name: 'Spell slots (level 1)', current: 1, max: 2 }], spells: [{ id: 'hw', name: 'Healing Word', level: 1, prepared: true, source: '', notes: '', school: '', castingTime: '1 bonus action', range: '60 feet', components: '', duration: '', description: '', concentration: false, ritual: false }] } as never);
    const item = (id: string, name: string) => ({ id, name, quantity: 1 }) as never, o = { me: 'a', target: 'b', name: 'B', feet: 15, items: [item('p', 'Potion of Healing')], sheet }, list = helpOptions(o);
    expect(list.map((x) => x.key)).toEqual(['give', 'throw', 'spell-hw', 'medicine']); expect(list.filter((x) => inReach(x, 15)).map((x) => x.key)).toEqual(['throw', 'spell-hw']); expect(helpOptions({ ...o, stable: true }).some((x) => x.key === 'medicine')).toBe(false);
  });
});
