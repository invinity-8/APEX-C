/** APEX 3.2 – attack suggestions with advantage, “Again”, own buttons, and where downtime really is. */
import { describe, expect, it } from 'vitest';
import { attackChoices, previewEdge } from '../src/components/attackChoice';
import { againOf, lastActOf } from '../src/components/again';
import { parseOwn } from '../src/components/barPrefs';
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
  it('reactions and torches are not repeated; own buttons are checked when loaded', () => {
    expect(lastActOf({ action: 'reaction' }, known([]))).toBeNull();
    expect(parseOwn([{ id: 'a', name: 'x', icon: '⭐', does: { t: 'attack', i: 0 } }, { id: 'b' }, null, { id: 'c', name: 'y', icon: '!', does: { t: 'evil' } }])).toHaveLength(1);
  });
});

it('downtime counts only for those who are really there', () => {
  const dt = { active: true, campSceneId: 'camp', hideouts: { u: { sceneId: 'hut' } } } as never;
  expect([downtimePlace(dt, 'u', 'hut'), downtimePlace(dt, 'v', 'hut'), downtimePlace(dt, 'u', 'camp'), downtimePlace(dt, 'u', 'battle'), downtimePlace(dt, 'u', null)]).toEqual(['home', 'away', 'camp', 'away', 'away']);
});

it('every tune fits its bars, stays singable and has five-note chords', async () => {
  const { TUNES, PLAYLIST, tuneBars, tuneById } = await import('../src/audio/tunes');
  for (const t of TUNES) {
    expect([t.id, tuneBars(t)]).toEqual([t.id, t.chords.length]);
    const notes = t.melody.flatMap((n) => (n[0] === null ? [] : [n[0]]));
    expect(Math.min(...notes)).toBeGreaterThanOrEqual(57); expect(Math.max(...notes)).toBeLessThanOrEqual(84);
    for (let i = 1; i < notes.length; i++) expect(Math.abs(notes[i] - notes[i - 1]), `${t.id} ${i}`).toBeLessThanOrEqual(15);
    for (const c of t.chords.flat()) expect(c).toHaveLength(5);
  }
  for (const id of Object.values(PLAYLIST).flat()) expect(tuneById(id)).toBeTruthy();
});
