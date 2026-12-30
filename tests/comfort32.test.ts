/** APEX 3.2 – attack suggestions with advantage, “Again”, own buttons, and where downtime really is. */
import { describe, expect, it } from 'vitest';
import { attackChoices, previewEdge } from '../src/components/attackChoice';
import { againOf, lastActOf } from '../src/components/again';
import { inOrder } from '../src/components/FightBar';
import { spentBy } from '../src/state/blink';
import { pcInteraction } from '../src/components/pcInteraction';
import { encodeTiles, hexCentre } from '../src/campaign/hexScene';
import { downtimePlace } from '../src/game/downtime';

const map = { width: 2000, height: 2000, nodes: [], unitsPerCell: 5, hex: encodeTiles(12, 'battle', () => 'grass') } as never;
const at = (q: number, r: number) => hexCentre(map, { q, r });
const foe = (id: string, q: number, r: number, extra = {}) => ({ kind: 'enemy', id, name: id, side: 'enemy', color: '#fff', condition: 'healthy', ...at(q, r), ...extra });
const ally = (id: string, q: number, r: number) => ({ kind: 'pc', id: `pc-${id}`, tokenId: id, name: id, color: '#fff', condition: 'healthy', ...at(q, r) });
const snap = (figures: unknown[], effects: unknown[] = []) => ({ scene: { map }, figures, self: { me: { effects } }, motion: { tokens: [{ tokenId: 'me', ...at(0, 0) }] } }) as never;
const sword = { id: 's', name: 'Longsword', bonus: '+6', damage: '1d8+3', range: '5 ft', notes: '' }, bow = { id: 'b', name: 'Longbow', bonus: '+5', damage: '1d8+2', range: '150/600 ft', notes: '' };
const bolt = { id: 'fb', name: 'Fire Bolt', level: 0, prepared: true, castingTime: '1 action', range: '120 feet', components: '', duration: '', description: 'Make a ranged spell attack. On a hit it takes 1d10 fire damage.', notes: '', school: '', concentration: false, ritual: false };
const sheet = { spells: [bolt], abilities: [], details: [], combat: [], attributes: [] } as never;
const input = (s: never, over = {}) => ({ snapshot: s, tokenId: 'me', name: 'Me', sheet, attacks: [sword, bow], acting: true, canMove: true, remaining: 30, ready: null, setReady: () => undefined, setSpellTargets: () => undefined, act: async () => true, move: async () => true, openTargetMenu: () => undefined, notify: () => undefined, ...over }) as never;

describe('attack suggestions', () => {
  const choices = (s: never, f: unknown, approach: () => { x: number; y: number; cost: number } | null = () => null) => attackChoices({ snapshot: s, tokenId: 'me', pos: at(0, 0), attacks: [sword, bow], sheet, approach }, f as never);
  it('next to an enemy the sword is best; shooting has disadvantage', () => {
    const f = foe('wolf', 1, 0), c = choices(snap([f]), f);
    expect(c[0]).toMatchObject({ name: 'Longsword', ok: true, edge: null });
    expect(c.find((x) => x.name === 'Longbow')).toMatchObject({ ok: true, edge: 'dis' });
    expect(c.find((x) => x.name === 'Fire Bolt')!.reasons.join()).toContain('within 5 ft');
  });
  it('flanking gives advantage; out of reach needs a walk or is not possible', () => {
    const f = foe('wolf', 1, 0), s = snap([f, ally('friend', 2, 0)]);
    expect(choices(s, f)[0]).toMatchObject({ name: 'Longsword', edge: 'adv', reasons: ['flanking'] });
    const far = foe('orc', 5, 0);
    expect(choices(snap([far]), far).find((x) => x.name === 'Longsword')).toMatchObject({ ok: false, why: 'too far to walk up' });
    expect(choices(snap([far]), far, () => ({ ...at(4, 0), cost: 20 })).find((x) => x.name === 'Longsword')).toMatchObject({ ok: true, walk: { cost: 20 } });
  });
  it('sees conditions of both sides', () => {
    const prone = foe('wolf', 1, 0, { effects: [{ id: 'e', name: 'Restrained', key: 'restrained', mods: { attacked: 'adv' } }] });
    expect(previewEdge(snap([prone]), { actor: 'pc-me', ...at(0, 0), party: true }, prone as never, { melee: true }).edge).toBe('adv');
    const f = foe('wolf', 1, 0);
    expect(previewEdge(snap([f], [{ id: 'p', name: 'Poisoned', key: 'poisoned', mods: { attack: 'dis' } }]), { actor: 'pc-me', ...at(0, 0), party: true }, f as never, { melee: true }).edge).toBe('dis');
  });
  it('a right-click opens the short menu, or attacks at once with the standard attack', async () => {
    const f = foe('wolf', 1, 0), acts: Array<Record<string, unknown>> = [];
    const act = async (x: Record<string, unknown>) => { acts.push(x); return true; };
    const menu = pcInteraction(input(snap([f]), { act })).tokenMenu!('wolf')!;
    expect(menu.map((m) => m.label)).toEqual(['Longsword', 'Longbow', 'Fire Bolt', 'All options …']);
    const std = pcInteraction(input(snap([f]), { act, standard: { k: 'attack', i: 1 } }));
    expect(std.tokenMenu!('wolf')).toBeNull();
    expect(std.intentAt!('1,0')).toMatchObject({ label: 'Longbow → wolf', edge: 'dis' });
    std.onTokenContext!('wolf');
    expect(acts).toMatchObject([{ action: 'strike', attackIndex: 1, target: { id: 'wolf' } }]);
  });
});

describe('again', () => {
  const known = (figures: unknown[]) => ({ attacks: [sword, bow], sheet, figures: figures as never });
  it('repeats the same thing, takes it in hand when the target is gone', () => {
    const done = lastActOf({ action: 'strike', attacker: { kind: 'pc', tokenId: 'me' }, target: { kind: 'npc', id: 'wolf' }, attackIndex: 0, adv: 'adv' }, known([]))!;
    expect(done).toMatchObject({ name: 'Longsword' });
    expect(done.input.adv).toBeUndefined();
    const acts: unknown[] = [], hands: unknown[] = [];
    const o = { act: (x: unknown) => acts.push(x), hand: (x: unknown) => hands.push(x) };
    const live = againOf(done, { ...known([foe('wolf', 1, 0)]), ...o })!;
    expect(live.label).toBe('Longsword → wolf'); live.run();
    const gone = againOf(done, { ...known([foe('wolf', 1, 0, { condition: 'down' })]), ...o })!;
    expect(gone.label).toBe('Longsword → new target'); gone.run();
    expect([acts.length, hands]).toEqual([1, [{ kind: 'attack', index: 0 }]]);
  });
  it('a readied action for one enemy becomes one for any enemy when that one is gone', () => {
    const done = lastActOf({ action: 'ready', kind: 'spell', spellId: 'fb', when: 'reach', trigger: 'wolf comes within 30 ft', only: { kind: 'npc', id: 'wolf' } }, known([]))!;
    expect(done.name).toBe('Ready: Fire Bolt');
    let sent: Record<string, unknown> = {};
    againOf(done, { ...known([]), act: (x) => { sent = x; }, hand: () => undefined })!.run();
    expect(sent).toEqual({ action: 'ready', kind: 'spell', spellId: 'fb', when: 'reach' });
  });
  it('reactions and torches are not repeated; the row keeps its order and has no holes; “used up” blinks instead of talking', () => {
    expect(lastActOf({ action: 'reaction' }, known([]))).toBeNull();
    expect(inOrder([{ key: 'a' }, { key: 'b' }, { key: 'new' }, { key: 'c' }], ['c', 'gone', 'a']).map((x) => x.key)).toEqual(['c', 'a', 'b', 'new']);
    expect([spentBy('The action was already used this turn.'), spentBy('The bonus action was already used this turn.'), spentBy('Both quick interactions of this turn are used.'), spentBy('Only 5 ft of movement left this turn.'), spentBy('Goblin is out of reach.')]).toEqual(['action', 'bonus', 'interact', 'move', null]);
  });
});

it('downtime counts only for those who are really there (4.4: also as a guest in somebody’s hideout)', () => {
  const dt = { active: true, campSceneId: 'camp', hideouts: { u: { sceneId: 'hut' } } } as never;
  expect([downtimePlace(dt, 'u', 'hut'), downtimePlace(dt, 'v', 'hut'), downtimePlace(dt, 'u', 'camp'), downtimePlace(dt, 'u', 'battle'), downtimePlace(dt, 'u', null)]).toEqual(['home', 'home', 'camp', 'away', 'away']);
});

it('APEX 3.5: music is only what the person adds; files follow the mood they are meant for', async () => {
  const { fitting, TRACKS } = await import('../src/audio/sound');
  expect(TRACKS.map((t) => t.id)).toEqual(['auto']);
  expect(fitting(['a', 'b', 'c'], { a: 'battle' }, 'battle')).toEqual(['a']); expect(fitting(['a', 'b', 'c'], { a: 'battle' }, 'explore')).toEqual(['b', 'c']); expect(fitting([], undefined, 'menu')).toEqual([]);
});
