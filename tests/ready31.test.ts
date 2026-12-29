/** APEX 3.1 – Ready (attack, spell, move, anything; watched triggers) and the stage that plays what creatures did. */
import { describe, expect, it } from 'vitest';
import { fxFor, type SceneFx } from '../src/game/sceneFx';
import { readyStop } from '../src/game/ready';
import { reactionsOf } from '../src/game/sceneActions';
import { Stage, beatsOf } from '../src/state/stage';
import { battleSetup, fighter, STEP } from './battleSetup';

const caster = () => ({
  ...fighter(),
  details: [{ id: 'c', label: 'Class & level', value: 'Wizard 5' }],
  attributes: [...fighter().attributes, { id: 'i', name: 'Intelligence', value: '16', modifier: '+3' }],
  resources: [{ id: 'sl1', name: 'Spell slots (level 1)', current: 2, max: 4, reset: 'long', notes: '' }],
  spells: [
    { id: 'mm', name: 'Magic Missile', level: 1, prepared: true, castingTime: '1 action', range: '120 feet', components: '', duration: '', description: '', notes: '', school: '', concentration: false, ritual: false },
    { id: 'hw', name: 'Healing Word', level: 1, prepared: true, castingTime: '1 bonus action', range: '60 feet', components: '', duration: '', description: '', notes: '', school: '', concentration: false, ritual: false },
  ],
  attacks: [...fighter().attacks, { id: 'b', name: 'Longbow', bonus: '+20', damage: '1d8+2 piercing', range: '150/600 ft', notes: '' }],
}) as unknown as ReturnType<typeof fighter>;

/** Hannah, a goblin eight hexes east, the hero's turn. */
async function watch(cid: string, away = 8) {
  const b = await battleSetup(cid);
  await b.saveSheet(caster());
  const me = await b.place();
  // the hero arrives on one of several slots: the fight runs towards the middle of the map
  const dir = me.x > (await b.view()).scene!.map.width / 2 ? 1 : -1;
  expect((await b.turn({ action: 'enemyAdd', templateId: 'goblin', x: me.x - dir * away * STEP, y: me.y }, 'gm')).status).toBe(200);
  const goblin = b.st().sceneEnemies![b.scene.id][0];
  Object.assign(goblin, { hp: 200, maxHp: 200, ac: 5, speedFt: 60 });
  expect((await b.turn({ action: 'startInitiative' }, 'gm')).status).toBe(200);
  b.heroTurn();
  const actor = { kind: 'pc', tokenId: b.hero };
  const gob = () => b.st().sceneEnemies![b.scene.id][0];
  const goblinTurn = () => { const e = b.st().sceneEncounters![b.scene.id]; e.turnIndex = e.participants.findIndex((p) => p.id === `npc-${goblin.id}`); e.turnSerial = (e.turnSerial ?? 0) + 1; };
  const goblinTo = (hexes: number) => b.turn({ action: 'enemyMove', id: goblin.id, x: me.x - dir * hexes * STEP, y: me.y }, 'gm');
  const readied = () => b.st().sceneReadied?.[b.scene.id]?.[`pc-${b.hero}`];
  const offers = () => reactionsOf(b.st(), b.scene.id);
  return { ...b, me, dir, goblin, gob, actor, goblinTurn, goblinTo, readied, offers };
}

describe('ready', () => {
  it('finds the first point where a trigger happens', () => {
    const near = (from: number) => (i: number) => i >= from;
    expect(readyStop('npc-a', 6, [{ actor: 'pc-1', when: 'reach', covers: near(3) }])).toEqual({ stop: 3, actors: ['pc-1'] });
    expect(readyStop('npc-a', 6, [{ actor: 'pc-1', when: 'reach', covers: near(0) }])).toBeNull(); // was there already
    expect(readyStop('npc-a', 6, [{ actor: 'pc-1', when: 'move', covers: near(0) }])).toEqual({ stop: 1, actors: ['pc-1'] });
    expect(readyStop('npc-a', 6, [{ actor: 'pc-1', when: 'move', only: 'npc-b', covers: near(0) }])).toBeNull();
    expect(readyStop('npc-a', 6, [{ actor: 'pc-1', when: 'attack', covers: near(0) }])).toBeNull();
  });

  it('a readied attack: the enemy stops when it comes into reach, the hero strikes, the enemy goes on', async () => {
    const b = await watch('c0000000-0000-4000-8000-000000000101', 6);
    const r = await b.turn({ action: 'ready', actor: b.actor, kind: 'attack', attackIndex: 0, when: 'reach' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(b.readied()).toMatchObject({ kind: 'attack', when: 'reach', withinFt: 5, label: 'Club', trigger: 'an enemy comes within 5 ft' });
    b.goblinTurn();
    // it wants to run past: three hexes beyond the hero, one row lower
    const past = await b.turn({ action: 'enemyMove', id: b.goblin.id, x: b.me.x + b.dir * 1.5 * STEP, y: b.me.y + 45 }, 'gm');
    expect((past.body as { message: string }).message).toContain('may use a readied action');
    const [offer] = b.offers();
    expect(offer).toMatchObject({ kind: 'ready', what: 'Club', target: { id: b.goblin.id } });
    expect((await b.view()).reactions).toHaveLength(1);
    const at = { ...b.gob() };
    const hit = await b.turn({ action: 'reaction', offerId: offer.id, accept: true });
    expect(hit.status, JSON.stringify(hit.body)).toBe(200);
    expect(b.readied()).toBeUndefined();
    expect(b.gob().x).not.toBe(at.x); // went on
    expect(b.offers().filter((o) => o.reactor.id === b.hero)).toHaveLength(0); // the reaction is used: no opportunity attack on top
  });

  it('letting the trigger pass keeps the action ready; it lapses when the hero is on turn again', async () => {
    const b = await watch('c0000000-0000-4000-8000-000000000102');
    await b.turn({ action: 'ready', actor: b.actor, kind: 'attack', attackIndex: 1, when: 'move' });
    b.goblinTurn();
    await b.goblinTo(5);
    expect((await b.turn({ action: 'reaction', offerId: b.offers()[0].id, accept: false })).status).toBe(200);
    expect(b.offers()).toHaveLength(0);
    expect(Math.round(Math.abs(b.me.x - b.gob().x) / STEP)).toBe(5); // arrived
    expect(b.readied()).toBeDefined();
    const e = b.st().sceneEncounters![b.scene.id];
    const end = await b.turn({ action: 'endTurn', encounterId: e.id, turnSerial: e.turnSerial }, 'gm');
    expect(end.status, JSON.stringify(end.body)).toBe(200);
    expect(b.readied()).toBeUndefined();
  });

  it('a readied spell pays its slot at once, is held with concentration and goes off on the attack', async () => {
    const b = await watch('c0000000-0000-4000-8000-000000000103', 1);
    expect((await b.turn({ action: 'ready', actor: b.actor, kind: 'spell', spellId: 'hw', slotLevel: 1, when: 'attack' })).status).toBe(422); // a bonus action spell
    const r = await b.turn({ action: 'ready', actor: b.actor, kind: 'spell', spellId: 'mm', slotLevel: 1, when: 'attack' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const slots = async () => ((await b.repo.loadSheet(b.cid, b.hero))!.data as { resources: Array<{ current: number }> }).resources[0].current;
    expect(await slots()).toBe(1);
    expect(b.st().sceneConcentration?.[b.scene.id]?.[`pc-${b.hero}`]?.spell).toBe('Magic Missile (readied)');
    // the goblin attacks somebody (a miss cannot break the concentration)
    b.goblinTurn();
    for (const a of (b.gob() as unknown as { attacks?: Array<{ bonus: number }> }).attacks ?? []) a.bonus = -30;
    let hit = await b.turn({ action: 'strike', attacker: { kind: 'npc', id: b.goblin.id }, target: b.actor, attackIndex: 0 }, 'gm');
    expect(hit.status, JSON.stringify(hit.body)).toBe(200);
    if (!b.readied()) return; // a natural 20 broke it: covered below
    const [offer] = b.offers().filter((o) => o.kind === 'ready');
    hit = await b.turn({ action: 'reaction', offerId: offer.id, accept: true });
    expect(hit.status, JSON.stringify(hit.body)).toBe(200);
    expect(b.gob().hp).toBeLessThan(200);
    expect(await slots()).toBe(1); // not paid twice
    expect(b.st().sceneConcentration?.[b.scene.id]?.[`pc-${b.hero}`]).toBeUndefined();
    expect(b.readied()).toBeUndefined();
  });

  it('losing concentration loses the readied spell', async () => {
    const b = await watch('c0000000-0000-4000-8000-000000000104');
    await b.turn({ action: 'ready', actor: b.actor, kind: 'spell', spellId: 'mm', slotLevel: 1, when: 'reach' });
    expect(b.readied()?.kind).toBe('spell');
    const { endConcentration } = await import('../src/game/combatEffects');
    endConcentration(b.st(), b.scene.id, `pc-${b.hero}`);
    expect(b.readied()).toBeUndefined();
  });

  it('a readied move goes up to the speed, with the reaction; anything else is just done', async () => {
    const b = await watch('c0000000-0000-4000-8000-000000000105');
    await b.turn({ action: 'ready', actor: b.actor, kind: 'move', when: 'custom', trigger: 'the bridge falls' });
    b.goblinTurn();
    const release = (hexes: number) => b.turn({ action: 'release', actor: b.actor, to: { x: b.me.x - b.dir * hexes * STEP, y: b.me.y } });
    expect((await release(9)).status).toBe(422);
    const asked = await release(4);
    expect((asked.body as { message: string }).message).toContain('GM confirms');
    expect((await b.place()).x).toBe(b.me.x);
    const r = await b.turn({ action: 'reaction', offerId: b.offers()[0].id, accept: true }, 'gm');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(Math.round(Math.abs((await b.place()).x - b.me.x) / STEP)).toBe(4);
    expect((await release(1)).status).toBe(409);
    b.heroTurn();
    const e = b.st().sceneEncounters![b.scene.id];
    (e as { economy?: unknown }).economy = {};
    expect((await b.turn({ action: 'ready', actor: b.actor, kind: 'other', what: 'pull the lever', when: 'custom', trigger: '' })).status).toBe(400);
  });

  it('what an enemy waits for stays with the GM, and only its controller decides', async () => {
    const b = await watch('c0000000-0000-4000-8000-000000000106', 5);
    b.goblinTurn();
    const npc = { kind: 'npc', id: b.goblin.id };
    expect((await b.turn({ action: 'ready', actor: npc, kind: 'attack', when: 'custom', trigger: 'the mage casts' })).status).toBe(400); // a player cannot
    expect((await b.turn({ action: 'ready', actor: npc, kind: 'attack', attackIndex: 0, when: 'custom', trigger: 'the mage casts' }, 'gm')).status).toBe(200);
    expect(JSON.stringify(await b.view())).not.toContain('the mage casts');
  });
});

describe('what the creatures did', () => {
  const move = (o: Partial<SceneFx> = {}): SceneFx => ({ id: 'm1', at: 1000, kind: 'move', to: 'npc-g', path: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 150, y: 0 }], amount: 15, element: 'physical', ...o });
  const hit = (o: Partial<SceneFx> = {}): SceneFx => ({ id: 'h1', at: 1500, kind: 'hit', from: 'npc-g', to: 'pc-t', amount: 7, label: 'Scimitar', element: 'physical', ...o });

  it('a player only gets the part of a way in sight – and nothing of an unnoticed sneaker', () => {
    const sight = (p: { x: number }) => p.x <= 50;
    const [gone] = fxFor([move()], new Set(['pc-t']), sight, () => false);
    expect(gone).toMatchObject({ gone: true, path: [{ x: 0, y: 0 }, { x: 50, y: 0 }] });
    expect(gone.amount).toBeUndefined();
    expect(fxFor([move()], new Set(['pc-t']), sight, () => true)).toEqual([]);
    expect(fxFor([move()], new Set(['pc-t']), () => false, () => false)).toEqual([]);
    expect(fxFor([move()], new Set(['npc-g']), () => true, () => false)[0]).toEqual(move());
    expect(fxFor([hit()], new Set(['pc-t']), () => true, () => false)[0].from).toBeUndefined();
  });

  it('the server records the true way of an NPC', async () => {
    const b = await watch('c0000000-0000-4000-8000-000000000107');
    b.goblinTurn();
    expect((await b.goblinTo(4)).status).toBe(200);
    const fx = (await b.view()).fx!.find((f) => f.kind === 'move')!;
    expect(fx.path).toHaveLength(5);
    expect(fx.path!.at(-1)!.x).toBeCloseTo(b.gob().x, 0);
  });

  const figure = (id: string, x: number, o = {}) => ({ id, kind: id === 't' ? 'pc' : 'enemy', ...(id === 't' ? { tokenId: 't' } : {}), name: id === 't' ? 'Hannah' : 'Goblin', x, y: 0, color: '#fff', condition: 'healthy', ...o }) as never;
  const snap = (figures: unknown[], fx: SceneFx[]) => ({ scene: { id: 's' }, figures, fx }) as never;

  it('plays walk, then blow, one after the other', () => {
    const s = new Stage();
    const start = [figure('g', 0), figure('t', 200, { hp: 20 })];
    s.feed(snap(start, []), 0); s.advance(0, start); s.view(start, []);
    const now = [figure('g', 150), figure('t', 200, { hp: 13 })], fx = [move(), hit(), move({ id: 'm2', at: 3000, path: [{ x: 150, y: 0 }, { x: 100, y: 0 }] })];
    now[0] = figure('g', 100);
    s.feed(snap(now, fx), 10); s.advance(10, now);
    let v = s.view(now, fx);
    expect(v.busy).toBe(true);
    expect(v.walks['npc-g'].path).toHaveLength(4);
    expect(v.figures[0].x).toBe(150); // end of the first walk, not of the last
    expect((v.figures[1] as { hp?: number }).hp).toBe(20); // not hit yet
    expect(v.fx.map((f) => f.id)).toEqual(['m1']);
    expect(v.caption?.text).toBe('Goblin moves 15 ft');
    let t = 10, guard = 0;
    for (let w = s.advance(t, now); w !== null && guard++ < 20; w = s.advance(t, now)) { t += w; s.advance(t, now); v = s.view(now, fx); if (v.fx.length === 2) { expect((v.figures[1] as { hp?: number }).hp).toBe(13); expect(v.figures[0].x).toBe(150); expect(v.caption?.text).toBe('Goblin hits Hannah with Scimitar – 7'); } }
    v = s.view(now, fx);
    expect(v.busy).toBe(false);
    expect(v.figures).toBe(now);
  });

  it('a creature leaving the view walks to the last point in sight and only then disappears', () => {
    const s = new Stage();
    const a = [figure('g', 0)];
    s.feed(snap(a, []), 0); s.view(a, []);
    s.feed(snap([], [move({ gone: true, amount: undefined })]), 5);
    let v = s.view([], []);
    expect(v.figures[0].x).toBe(150);
    expect(v.caption?.text).toBe('Goblin moves out of sight');
    s.advance(10_000, []);
    v = s.view([], []);
    expect(v.figures).toEqual([]);
  });

  it('what happened before the viewer came is not replayed, and long queues speed up', () => {
    const s = new Stage();
    s.feed(snap([figure('g', 150)], [move()]), 0);
    expect(s.view([figure('g', 150)], [move()]).busy).toBe(false);
    const many = Array.from({ length: 30 }, (_, i) => move({ id: `x${i}`, at: 2000 + i * 500 }));
    s.feed(snap([figure('g', 150)], [move(), ...many]), 0);
    expect(s.view([figure('g', 150)], []).walks['npc-g'].dur).toBeLessThan(beatsOf([many[0]])[0].dur);
  });
});
