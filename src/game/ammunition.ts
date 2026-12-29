/**
 * Ammunition (5e, APEX 3.1): a bow shoots arrows, a crossbow bolts, a sling bullets, a blowgun needles – taken from the
 * pack with every shot; after the fight half of what was shot can be found again. A table that does not write its
 * ammunition down is left alone: only a character that carries (or has shot the last of) such ammunition is counted.
 */
import type { GameState, Item, Token } from './types.js';

export interface AmmoKind { id: 'arrow' | 'bolt' | 'bullet' | 'needle'; label: string; re: RegExp }
const KINDS: AmmoKind[] = [
  { id: 'arrow', label: 'arrows', re: /\barrows?\b|\bpfeile?\b/i },
  { id: 'bolt', label: 'bolts', re: /\bbolts?\b|\bbolzen\b/i },
  { id: 'bullet', label: 'sling bullets', re: /\b(sling )?bullets?\b|\bschleuderkugeln?\b/i },
  { id: 'needle', label: 'needles', re: /\bneedles?\b/i },
];
/** What a weapon shoots (by its name); null = no ammunition (thrown weapons, spells, melee). */
export function ammoOf(weapon: string): AmmoKind | null {
  const id = /crossbow|armbrust/i.test(weapon) ? 'bolt' : /\b(long|short)?\s?bow\b|langbogen|kurzbogen/i.test(weapon) ? 'arrow' : /\bsling\b|schleuder/i.test(weapon) ? 'bullet' : /blowgun|blasrohr/i.test(weapon) ? 'needle' : null;
  return KINDS.find((k) => k.id === id) ?? null;
}
const stacks = (t: Pick<Token, 'inventory'>, kind: AmmoKind): Item[] => (t.inventory ?? []).filter((i) => !i.equip && i.quantity > 0 && kind.re.test(i.name) && !/quiver|case|bow\b|köcher|scroll|wand|staff|spell|potion|lightning|cutter|cloth|thread|sewing/i.test(i.name));
/** Pieces left; null when this character's ammunition is not tracked. */
export function ammoLeft(t: Pick<Token, 'inventory' | 'ammoOut'>, kind: AmmoKind): number | null {
  const n = stacks(t, kind).reduce((s, i) => s + i.quantity, 0);
  return n || t.ammoOut?.includes(kind.id) ? n : null;
}

/** One shot: takes a piece from the pack and remembers it for the search after the fight. Mutates `state`. */
export function shoot(state: GameState, sceneId: string, tokenId: string, kind: AmmoKind): { left: number; name: string } | null {
  const t = state.tokens[tokenId];
  if (!t) return null;
  const item = stacks(t, kind)[0];
  if (!item) return null;
  const { quantity: _q, ...rest } = item;
  if (item.quantity > 1) item.quantity -= 1; else t.inventory = t.inventory.filter((i) => i !== item);
  const left = stacks(t, kind).reduce((s, i) => s + i.quantity, 0);
  if (!left) t.ammoOut = [...new Set([...(t.ammoOut ?? []), kind.id])];
  const all = state.sceneAmmo?.[sceneId] ?? {}, mine = all[tokenId] ?? [];
  const known = mine.find((x) => x.item.name === item.name);
  const next = known ? mine.map((x) => (x === known ? { ...x, shot: x.shot + 1 } : x)) : [...mine, { item: structuredClone(rest), shot: 1 }];
  state.sceneAmmo = { ...(state.sceneAmmo ?? {}), [sceneId]: { ...all, [tokenId]: next } };
  return { left, name: item.name };
}

/** Pieces that a minute of searching brings back (half, rounded down). */
export const recoverable = (state: Pick<GameState, 'sceneAmmo'>, sceneId: string, tokenId: string) => (state.sceneAmmo?.[sceneId]?.[tokenId] ?? []).reduce((s, x) => s + Math.floor(x.shot / 2), 0);

/** Searches the battlefield: half of the shot pieces go back into the pack, the rest is lost. Mutates `state`. */
export function recoverAmmo(state: GameState, sceneId: string, tokenId: string, newId: () => string, /** every piece (a trial costs none) */ all = false): string[] {
  const t = state.tokens[tokenId], spent = state.sceneAmmo?.[sceneId]?.[tokenId];
  if (!t || !spent) return [];
  const out: string[] = [];
  for (const { item, shot } of spent) {
    const n = all ? shot : Math.floor(shot / 2);
    if (!n) continue;
    const pile = t.inventory.find((i) => i.name === item.name && !i.equip);
    if (pile) pile.quantity += n; else t.inventory = [...t.inventory, { ...structuredClone(item), id: newId(), quantity: n } as Item];
    const kind = KINDS.find((k) => k.re.test(item.name));
    if (kind && t.ammoOut) t.ammoOut = t.ammoOut.filter((x) => x !== kind.id);
    out.push(`${n} of ${shot} ${item.name}`);
  }
  const rest = { ...state.sceneAmmo![sceneId] };
  delete rest[tokenId];
  state.sceneAmmo = { ...state.sceneAmmo, [sceneId]: rest };
  return out;
}
