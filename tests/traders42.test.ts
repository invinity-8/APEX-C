/** APEX 4.2 – merchants out of the box: wares that fit, prices one can pay, what the GM laid out stays. */
import { describe, expect, it } from 'vitest';
import { purseFor, rollTrader, TRADE_IDS } from '../src/game/items/traders';
import { executeMerchant, itemValue, merchantView, merchantsOf } from '../src/game/items/merchant';
import { createDemoState } from '../src/data/demo';
import { parseCommand } from '../src/server/validate';
import { TRADER_LOOKS } from '../src/components/map/trader3d';
import type { GameState, Item } from '../src/game/types';

const state = (level: number): GameState => { const s = createDemoState({ radius: 6, seed: 3 }); s.party = { ...(s.party ?? {}), level } as never; const t = Object.values(s.tokens).find((x) => x.kind === 'player')!; t.inventory = [{ id: 'bow', name: 'Longbow', baseId: 'srd-longbow', kind: 'weapon', quantity: 1, description: '' } as Item, ...t.inventory]; t.equipment = { slots: { main1: 'bow' }, activeSet: 1, resting: false, restingKeep: [] }; return s; };
describe('travelling traders', () => {
  it('every trade on every level: real wares, own ids, fair prices, a look of its own', () => {
    expect(Object.keys(TRADER_LOOKS).sort()).toEqual([...TRADE_IDS].sort());
    for (const level of [1, 5, 11, 20]) for (const kind of TRADE_IDS) for (const seed of [1, 77, 4242]) { const t = rollTrader(state(level), kind, seed); expect(t.stock.length, kind).toBeGreaterThanOrEqual(8); expect(t.stock.length).toBeLessThanOrEqual(36); expect(new Set(t.stock.map((s) => s.id)).size).toBe(t.stock.length); expect(t.gold).toBeGreaterThan(50); for (const s of t.stock) { expect(s.price).toBeGreaterThanOrEqual(1); expect(Number.isInteger(s.price)).toBe(true); expect(s.item.quantity).toBeGreaterThanOrEqual(1); expect(s.rolled).toBe(true); const v = itemValue(s.item); if (v && s.item.rarity === 'normal' && !s.lot && v >= 5) expect(s.price / v, s.item.name).toBeLessThan(1.6); } }
    expect(rollTrader(state(5), 'smith', 9)).toEqual(rollTrader(state(5), 'smith', 9)); expect([1, 5, 10, 20].map(purseFor)).toEqual([150, 1010, 3180, 10490]);
  });
  it('fits the party: arrows for the bow, no artifacts for beginners, better things later', () => {
    const h = rollTrader(state(1), 'hunter', 5).stock; const arrows = h.find((s) => s.item.baseId === 'srd-arrow')!; expect(arrows).toMatchObject({ lot: 10, price: 1, item: { quantity: 40 } }); expect(h.some((s) => s.item.baseId === 'srd-crossbow-bolt')).toBe(false);
    for (let i = 0; i < 40; i++) { expect(rollTrader(state(1), 'arcanist', i).stock.some((s) => s.item.uniqueId)).toBe(false); expect(rollTrader(state(1), 'smith', i).stock.every((s) => s.item.rarity !== 'rare')).toBe(true); } expect(Array.from({ length: 20 }, (_, i) => rollTrader(state(8), 'arcanist', i).stock.filter((s) => s.item.uniqueId).length).reduce((a, b) => a + b)).toBeGreaterThan(20);
  });
  it('one command: spawn, new wares, the GM’s own offer stays, arrows by the bundle', () => {
    expect(parseCommand({ type: 'merchantSpawn', kind: 'smith', seed: 5 })).toEqual({ ok: true, command: { type: 'merchantSpawn', kind: 'smith' } }); expect(parseCommand({ type: 'merchantSpawn', kind: 'dragon' }).ok).toBe(false);
    const s = state(1), gm = { role: 'gm' } as const; s.merchant = { active: false, name: 'x', gold: 0, buyRate: 50, rev: 0, stock: [{ id: 'mine', price: 7, currency: 'gold', item: { id: 'mine', name: 'Map', kind: 'misc', quantity: 1, description: '' } as Item }] };
    expect(executeMerchant(s, { role: 'player', tokenId: 'sinna' }, { type: 'merchantSpawn', kind: 'hunter', seed: 5 }).ok).toBe(false); const a = executeMerchant(s, gm, { type: 'merchantSpawn', kind: 'hunter', seed: 5 }); expect(a.ok).toBe(true); expect(a.state.merchant).toMatchObject({ active: true, kind: 'hunter', visit: 1 }); expect(a.state.merchant!.stock[0].id).toBe('mine');
    const b = executeMerchant(a.state, gm, { type: 'merchantSpawn', kind: 'hunter', seed: 6, wares: true }); expect(b.state.merchant).toMatchObject({ visit: 1, name: a.state.merchant!.name }); expect(b.state.merchant!.stock.filter((x) => x.id === 'mine')).toHaveLength(1); expect(merchantsOf(executeMerchant(b.state, gm, { type: 'merchantSpawn', kind: 'shade', seed: 7 }).state).map((m) => m.kind)).toEqual(['hunter', 'shade']);
    const id = Object.values(b.state.tokens).find((t) => t.kind === 'player')!.id, t = b.state.tokens[id]; t.currency = { gold: 5 }; const ar = b.state.merchant!.stock.find((x) => x.item.baseId === 'srd-arrow')!, r = executeMerchant(b.state, { role: 'player', tokenId: id }, { type: 'merchantBuy', tokenId: id, stockId: ar.id, quantity: 2, merchantRev: b.state.merchant!.rev, currencyRev: t.currencyRev ?? 0 }); expect(r.ok, JSON.stringify(r)).toBe(true); expect(r.state.tokens[id].inventory.find((x) => x.baseId === 'srd-arrow')!.quantity).toBe(20); expect(r.state.tokens[id].currency!.gold).toBe(3); expect(merchantView(r.state, (i) => i)!.stock.find((x) => x.id === ar.id)!.item.quantity).toBe(20);
  });
  it('APEX 4.4 – several at once: each with purse and wares of its own; a trade names the one it means', () => {
    const gm = { role: 'gm' } as const; let s = state(5); const send = (c: Record<string, unknown>) => { const r = executeMerchant(s, gm, c as never); expect(r.ok, JSON.stringify(r)).toBe(true); s = r.state; };
    send({ type: 'merchantSpawn', kind: 'smith', seed: 1 }); send({ type: 'merchantSpawn', kind: 'hunter', seed: 2 }); send({ type: 'merchantSpawn', kind: 'shade', seed: 3 }); expect(merchantsOf(s).map((m) => m.kind)).toEqual(['smith', 'hunter', 'shade']); expect(executeMerchant(s, gm, { type: 'merchantSpawn', kind: 'hunter', seed: 9 }).ok).toBe(false);
    const h = merchantsOf(s)[1], id = Object.values(s.tokens).find((t) => t.kind === 'player')!.id; s.tokens[id].currency = { gold: 50 }; const arrow = h.stock.find((x) => x.item.baseId === 'srd-arrow')!; expect(h.since).toBeGreaterThan(0);
    const cmd = parseCommand({ type: 'merchantBuy', tokenId: id, stockId: arrow.id, quantity: 1, merchantRev: h.rev, currencyRev: s.tokens[id].currencyRev ?? 0, merchantId: h.id }); expect(cmd.ok).toBe(true); const r = executeMerchant(s, { role: 'player', tokenId: id }, (cmd as unknown as { command: never }).command); expect(r.ok, JSON.stringify(r)).toBe(true); expect(merchantsOf(r.state)[1].gold).toBe(h.gold + arrow.price); expect(r.state.merchant!.gold).toBe(s.merchant!.gold);
    s = r.state; send({ type: 'merchantSetup', active: false, merchantId: h.id }); expect(merchantsOf(s).map((m) => m.kind)).toEqual(['smith', 'shade']); expect(executeMerchant(s, gm, { type: 'merchantSetup', active: false, merchantId: 'm-none' }).ok).toBe(false); expect(parseCommand({ type: 'merchantSetup', active: true, merchantId: '../x' }).ok).toBe(false);
  });
});
