/**
 * APEX 4.5 – trading from hero to hero: both lay things and gold on the table, both agree, then everything changes hands at
 * once. Any change takes the agreement of both back. Not in a fight, not inside the Obelisk.
 */
import type { GameState, Item, Token } from './types.js';
import { giveItem, keepReason } from './groundItems.js';
import { balanceOf } from './items/currency.js';
import { redactItem } from './items/instance.js';

export interface TradeSide { items: Array<{ id: string; n: number }>; gold: number; ok: boolean }
export interface Trade { id: string; from: string; to: string; at: string; sides: Record<string, TradeSide> }
export type TradeCommand =
  | { type: 'tradeOpen'; tokenId: string; to: string; tradeId: string }
  | { type: 'tradeSet'; tokenId: string; tradeId: string; items: Array<{ id: string; n: number }>; gold: number }
  | { type: 'tradeOk'; tokenId: string; tradeId: string; ok: boolean; /** what the other side looked like when agreeing */ seen?: string }
  | { type: 'tradeEnd'; tokenId: string; tradeId: string };
export const TRADE_COMMANDS: ReadonlySet<string> = new Set(['tradeOpen', 'tradeSet', 'tradeOk', 'tradeEnd']);
export const MAX_TRADE_ITEMS = 24;

/** What lies on a side, in one word: agreeing counts only for what one has seen. */
export const sideKey = (s: Pick<TradeSide, 'items' | 'gold'>) => JSON.stringify([s.gold, s.items.map((i) => [i.id, i.n])]);
/** Why a hero cannot trade now. */
export function tradeBusy(s: GameState, id: string): string | null {
  const t = s.tokens[id]; if (!t || t.kind !== 'player') return 'Choose another hero.';
  if (Object.values(s.obelisk?.runs ?? {}).some((r) => r.tokenIds?.includes(id))) return `${t.name} is inside the Obelisk.`;
  if (Object.values(s.sceneEncounters ?? {}).some((e) => e.status === 'active' && e.participants.some((p) => p.tokenId === id))) return `${t.name} is in a fight.`;
  return null;
}
const empty = (): TradeSide => ({ items: [], gold: 0, ok: false });
type R = { ok: true; state: GameState; message?: string } | { ok: false; error: string };
const no = (error: string): R => ({ ok: false, error });

export function executeTrade(prev: GameState, cmd: TradeCommand): R {
  const me = cmd.tokenId;
  if (cmd.type === 'tradeOpen') {
    if (cmd.to === me) return no('Choose another hero.'); const busy = tradeBusy(prev, me) ?? tradeBusy(prev, cmd.to); if (busy) return no(busy);
    const now = (prev.trades ?? []).find((x) => [x.from, x.to].includes(me) || [x.from, x.to].includes(cmd.to));
    if (now) return [now.from, now.to].includes(me) && [now.from, now.to].includes(cmd.to) ? { ok: true, state: prev } : no(`${prev.tokens[[now.from, now.to].includes(me) ? me : cmd.to].name} is already trading.`);
    return { ok: true, state: { ...prev, trades: [...(prev.trades ?? []), { id: cmd.tradeId, from: me, to: cmd.to, at: new Date().toISOString(), sides: { [me]: empty(), [cmd.to]: empty() } }] }, message: `${prev.tokens[cmd.to].name} is asked to the table.` };
  }
  const trade = (prev.trades ?? []).find((x) => x.id === cmd.tradeId && x.sides[me]); if (!trade) return no('This trade is over.');
  const others = prev.trades!.filter((x) => x !== trade), you = trade.from === me ? trade.to : trade.from, put = (t: Trade): GameState => ({ ...prev, trades: [...others, t] });
  if (cmd.type === 'tradeEnd') return { ok: true, state: { ...prev, trades: others }, message: 'The trade is called off.' };
  const t = prev.tokens[me]; if (!t) return no('Character not found.');
  if (cmd.type === 'tradeSet') {
    if (cmd.gold > balanceOf(t, 'gold')) return no(`You have ${balanceOf(t, 'gold')} gold.`); if (new Set(cmd.items.map((i) => i.id)).size !== cmd.items.length) return no('Every thing once.');
    for (const x of cmd.items) { const item = t.inventory.find((i) => i.id === x.id); if (!item || x.n > item.quantity) return no('This is no longer in your pack.'); const why = keepReason(t, item, x.n, true); if (why) return no(why); }
    return { ok: true, state: put({ ...trade, sides: { [me]: { items: cmd.items, gold: cmd.gold, ok: false }, [you]: { ...trade.sides[you], ok: false } } }) };
  }
  if (!cmd.ok) return { ok: true, state: put({ ...trade, sides: { ...trade.sides, [me]: { ...trade.sides[me], ok: false } } }) };
  if (cmd.seen !== undefined && cmd.seen !== sideKey(trade.sides[you])) return no('The other side has just changed – look again.');
  if (!trade.sides[you].ok) return { ok: true, state: put({ ...trade, sides: { ...trade.sides, [me]: { ...trade.sides[me], ok: true } } }) };
  // both agree: everything changes hands, or nothing does
  const busy = tradeBusy(prev, me) ?? tradeBusy(prev, you); if (busy) return no(busy);
  const s: GameState = { ...prev, trades: others, tokens: { ...prev.tokens, [me]: structuredClone(t), [you]: structuredClone(prev.tokens[you]) } }; let n = 0;
  for (const [a, b] of [[me, you], [you, me]]) {
    const side = trade.sides[a], from = s.tokens[a], to = s.tokens[b]; if (side.gold > balanceOf(from, 'gold')) return no(`${from.name} does not have that much gold any more.`);
    if (side.gold) for (const [x, d] of [[from, -side.gold], [to, side.gold]] as Array<[Token, number]>) { x.currency = { ...(x.currency ?? {}), gold: balanceOf(x, 'gold') + d }; x.currencyRev = (x.currencyRev ?? 0) + 1; }
    for (const i of side.items) { const r = giveItem(s, a, b, i.id, i.n, () => `tr-${trade.id.slice(-10)}-${n++}`); if (typeof r === 'string') return no(`${from.name}: ${r}`); }
  }
  return { ok: true, state: s, message: 'Agreed – everything has changed hands.' };
}

export interface TradeView { id: string; with: { id: string; name: string }; mine: TradeSide; theirs: TradeSide & { things: Item[] }; asked: boolean }
/** The trade a hero stands in, with the things of the other side as they show themselves. */
export function tradeView(s: Pick<GameState, 'trades' | 'tokens'>, me: string): TradeView | undefined {
  const t = (s.trades ?? []).find((x) => x.sides[me]); if (!t) return undefined; const you = t.from === me ? t.to : t.from, them = s.tokens[you]; if (!them) return undefined;
  const theirs = t.sides[you]; return { id: t.id, with: { id: you, name: them.name }, mine: t.sides[me], theirs: { ...theirs, things: theirs.items.flatMap((x) => { const i = them.inventory.find((y) => y.id === x.id); return i ? [{ ...redactItem(structuredClone(i)), quantity: x.n }] : []; }) }, asked: t.to === me };
}
