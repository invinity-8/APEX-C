/** APEX 4.10 – what one hears where, the sky over a map, broad bridges, trusting animals, keys. */
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { bedsOf, groundOf, PIECES, playlist, SUNG, sungAt, TUNES } from '../src/audio/score';
import { LANDS } from '../src/campaign/biomes';
import { lieOf } from '../src/campaign/landOf';
import { deckOf, deckPlanks, wayOf } from '../src/campaign/ways';
import { decodeTiles, generateBattleScene, paintHexes, PRESETS, hexMovementCost, hexCentre, hexSceneMap, pathChecks } from '../src/campaign/hexScene';
import { emptyMap } from '../src/campaign/maps';
import { hexesInRange, hexKey, ORIGIN, type HexKey } from '../src/game/hex';
import { skyOver } from '../src/game/landWeather';
import { FAUNA, shyOf } from '../src/game/fauna';
import { bindKey, defaultKeys, isKey, KEY_ACTS, prefsNow, setPrefs } from '../src/state/prefs';
import { spriteOf } from '../src/components/items/itemSprites';

describe('music and sounds follow the place', () => {
  it('every land has music that exists, by day, by night and in a fight', () => {
    for (const p of PIECES) expect(existsSync(`public/audio/music/${p.file}`), p.file).toBe(true);
    for (const land of LANDS) for (const fight of [false, true]) for (const seed of [0, 1]) { const l = playlist({ where: 'land', land, fight, seed })!; expect(l.list.length).toBeGreaterThan(0); for (const id of l.list) expect(id.startsWith('tune:') ? !!TUNES[id.slice(5)] : PIECES.some((p) => p.id === id), id).toBe(true); expect(l.drums).toBe(fight); expect(l.list).not.toContain('battle'); }
  });
  it('the hideout has several pieces, the guardian his song, the gate its own; a window changes nothing', () => {
    expect(playlist({ where: 'home', land: 'forest' })!.list.length).toBeGreaterThan(2); expect(playlist({ where: 'land', land: 'cave', fight: true, boss: 'Ossian' })).toEqual({ list: ['kneel', 'battle'], drums: false }); expect(playlist({ where: 'gate' })!.list).toEqual(['welcome', 'lanterns', 'embers']); expect(playlist({ where: 'menu' })).toBeNull();
  });
  it('birds sing by day, crickets at night, and the rain drives them off; no rain in a cave', () => {
    const day = bedsOf({ where: 'land', land: 'forest' }), night = bedsOf({ where: 'land', land: 'forest', night: true }), wet = bedsOf({ where: 'land', land: 'forest', weather: { rain: true, dark: true } });
    expect(day.birds).toBeGreaterThan(0.5); expect(day.owls).toBe(0); expect(night.birds).toBe(0); expect(night.crickets).toBeGreaterThan(day.crickets); expect(wet.birds).toBeLessThan(0.3); expect(wet.rain).toBe(1); expect(wet.thunder).toBeGreaterThan(0); expect(bedsOf({ where: 'land', land: 'cave', weather: { rain: true } }).rain).toBe(0);
  });
  it('a step sounds like the ground', () => {
    expect(['bridge', 'snow', 'shallow', 'grass', 'undergrowth', 'cobbles', 'sand', 'mud', 'carpet', 'ash'].map((t) => groundOf(t))).toEqual(['wood', 'snow', 'water', 'grass', 'leaves', 'stone', 'sand', 'mud', 'cloth', 'ash']); expect(groundOf('unheard-of', 'snow')).toBe('snow');
  });
  it('the words of the song are in order and found by time', () => { for (let i = 1; i < SUNG.length; i++) expect(SUNG[i][0]).toBeGreaterThanOrEqual(SUNG[i - 1][1]); expect(sungAt(62)).toBe('Kneel before the stone!'); expect(sungAt(100)).toBeNull(); });
});
describe('the sky over a map', () => {
  it('fits the land, stays for the day and never closes the sight', () => {
    const many = (land: string, o = {}) => Array.from({ length: 300 }, (_, i) => skyOver(land, `s${i}:1`, o)), rain = (l: ReturnType<typeof many>) => l.filter((x) => x.weatherFx.includes('rain')).length;
    expect(many('snow').filter((x) => x.weatherFx.includes('snow')).length).toBeGreaterThan(120); expect(rain(many('snow'))).toBe(0); expect(rain(many('desert'))).toBe(0); expect(rain(many('forest'))).toBeGreaterThan(30); expect(rain(many('forest', { home: true }))).toBeLessThan(rain(many('forest'))); expect(rain(many('plains', { season: 'winter' }))).toBe(0);
    expect(skyOver('forest', 'a:3')).toEqual(skyOver('forest', 'a:3')); for (const l of LANDS) for (const x of many(l)) expect(x.weatherFx).not.toContain('fog');
  });
  it('knows what is under a roof', () => { const lie = (id: string) => lieOf(generateBattleScene(id as never, 12, 5))!; expect(lie('crypt').inside).toBe('hall'); expect(lie('dungeon').inside).toBe('hall'); expect(lie('tavern').inside).toBe('inn'); for (const id of ['forest', 'village', 'streets', 'market', 'swamp']) expect(lie(id).inside, id).toBeNull(); expect(lie('winter').land).toBe('snow'); for (const p of PRESETS.battle) expect(lie(p.id)).toBeTruthy(); });
});
describe('broad bridges', () => {
  const river = (wide: number) => { let d = generateBattleScene('forest', 7, 1); d = paintHexes({ ...d, heights: undefined, fine: undefined }, hexesInRange(ORIGIN, 7).map(hexKey), 'grass'); const wet = hexesInRange(ORIGIN, 7).filter((h) => Math.abs(h.q + h.r / 2) < 2.6); d = paintHexes(d, wet.map(hexKey), 'deep'); d = paintHexes(d, wet.filter((h) => h.r >= 0 && h.r < wide).map(hexKey), 'bridge'); const t = decodeTiles(d); return (k: HexKey) => t.get(k) as never; };
  it('one hex wide stays a lane, two and three are one floor straight over the water', () => {
    expect(deckOf(river(1), '0,0')).toBeNull(); expect(wayOf(river(1), '0,0')).toBeTruthy();
    for (const w of [2, 3]) { const look = river(w), all = hexesInRange(ORIGIN, 7).filter((h) => h.r >= 0 && h.r < w && Math.abs(h.q + h.r / 2) < 2.6).map((h) => deckOf(look, hexKey(h))!); expect(all.every(Boolean)).toBe(true); const turn = (a: number) => Math.abs(Math.sin(a)); for (const d of all) { expect(d.angle).toBeCloseTo(all[0].angle, 6); expect(turn(d.angle)).toBeLessThan(0.45); } }
    // planks fill the hex, no wider than it is
    const p = deckPlanks('0,0', 0.3); expect(p.length).toBeGreaterThan(6); for (const x of p) expect(x.to - x.from).toBeLessThanOrEqual(2.01); expect(p.reduce((n, x) => n + (x.to - x.from) * 0.217, 0)).toBeCloseTo(2.598, 0);
  });
});
describe('ways along deep water', () => {
  it('whatever is proposed can be gone: round the fjord, over a narrow brook with one leap', () => {
    const land = (wet: (h: { q: number; r: number }) => boolean) => { let d = generateBattleScene('forest', 8, 1); d = paintHexes({ ...d, heights: undefined, fine: undefined }, hexesInRange(ORIGIN, 8).map(hexKey), 'grass'); d = paintHexes(d, hexesInRange(ORIGIN, 8).filter(wet).map(hexKey), 'deep'); return hexSceneMap(emptyMap('battle'), d); }, go = (m: ReturnType<typeof land>, a: [number, number], b: [number, number]) => { const from = { q: a[0], r: a[1] }, r = hexMovementCost(m, hexCentre(m, from), hexCentre(m, { q: b[0], r: b[1] }), { athletics: true }); return r.ok ? { ...r, checks: pathChecks(m, r.path, from, { athletics: true }) } : null; };
    const fjord = land((h) => h.q >= -1 && h.q <= 2 && h.r > -5), round = go(fjord, [-3, 0], [4, 0])!; expect(Array.isArray(round.checks)).toBe(true); for (const b of hexesInRange(ORIGIN, 8).filter((h) => h.q > 2 || h.q < -1)) { const r = go(fjord, [-3, 0], [b.q, b.r]); expect(typeof r?.checks).not.toBe('string'); }
    const brook = go(land((h) => h.q === 0), [-2, 0], [2, 0])!; expect(brook.checks).toMatchObject([{ kind: 'jump', ft: 5 }]); expect(go(land((h) => h.q >= 0 && h.q <= 2), [-2, 0], [4, 0])).toBeNull();
  });
});
describe('small things', () => {
  it('a dog trusts nearly everybody, a fox hardly anybody', () => { expect(shyOf('dog')).toBeLessThan(9); expect(shyOf('fox')).toBeGreaterThan(12); for (const f of FAUNA) expect(shyOf(f.id)).toBeGreaterThan(5); });
  it('gold is gold', () => { const g = spriteOf({ name: 'Gold Pieces' } as never); expect(g).toBeTruthy(); expect(spriteOf({ name: 'x', grant: { currency: 'gold', amount: 5 } } as never)).toEqual(g); expect(spriteOf({ name: 'Scroll of Light' } as never)).not.toEqual(g); });
  it('keys: ending the turn has none at first; a key belongs to one thing only', () => {
    setPrefs({ keys: defaultKeys() }); expect(prefsNow().keys.endTurn).toBe(''); expect(isKey({ key: ' ' }, 'endTurn')).toBe(false); expect(bindKey('endTurn', 'space')).toBeNull(); expect(isKey({ key: ' ' }, 'endTurn')).toBe(true); expect(bindKey('endTurn', 'r')).toBe('again'); expect(isKey({ key: 'R' }, 'endTurn')).toBe(true); expect(isKey({ key: 'r' }, 'again')).toBe(false);
    const keys = KEY_ACTS.map(([, , k]) => k).filter(Boolean); expect(new Set(keys).size).toBe(keys.length); setPrefs({ keys: defaultKeys() });
  });
});
