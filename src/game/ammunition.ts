/**
 * Ammunition (5e, APEX 3.1): a bow shoots arrows, a crossbow bolts, a sling bullets, a blowgun needles – taken from the
 * pack with every shot; after the fight half of what was shot can be found again. A table that does not write its
 * ammunition down is left alone: only a character that carries (or has shot the last of) such ammunition is counted.
 */
import type { GameState, Item, Token } from './types.js';
import { baseItem } from './items/bases.js';

export interface AmmoKind { id: 'arrow' | 'bolt' | 'bullet' | 'needle'; label: string; re: RegExp; /** its base item */ base: string }
const KINDS: AmmoKind[] = [
  { id: 'arrow', label: 'arrows', re: /\barrows?\b|\bpfeile?\b/i, base: 'Arrow' },
  { id: 'bolt', label: 'bolts', re: /\bbolts?\b|\bbolzen\b/i, base: 'Crossbow Bolt' },
  { id: 'bullet', label: 'sling bullets', re: /\b(sling )?bullets?\b|\bschleuderkugeln?\b/i, base: 'Sling Bullet' },
  { id: 'needle', label: 'needles', re: /\bneedles?\b/i, base: 'Blowgun Needle' },
];
/** What a weapon shoots (by its name); null = no ammunition (thrown weapons, spells, melee). */
export function ammoOf(weapon: string): AmmoKind | null {
  const id = /crossbow|armbrust/i.test(weapon) ? 'bolt' : /\b(long|short)?\s?bow\b|langbogen|kurzbogen/i.test(weapon) ? 'arrow' : /\bsling\b|schleuder/i.test(weapon) ? 'bullet' : /blowgun|blasrohr/i.test(weapon) ? 'needle' : null;
  return KINDS.find((k) => k.id === id) ?? null;
}
const stacks = (t: Pick<Token, 'inventory'>, kind: AmmoKind): Item[] => (t.inventory ?? []).filter((i) => baseItem(i.baseId)?.ammo === kind.id || !i.baseId && !i.equip && i.quantity > 0 && kind.re.test(i.name) && !/quiver|case|bow\b|köcher|scroll|wand|staff|spell|potion|lightning|cutter|cloth|thread|sewing/i.test(i.name));
/** The piles that fit, the plain ones first (what the ammunition slot shows). */
export const ammoPiles = (t: Pick<Token, 'inventory'>, kind: AmmoKind): Item[] => stacks(t, kind).sort((a, b) => Number(!!baseItem(a.baseId)?.ammoDice) - Number(!!baseItem(b.baseId)?.ammoDice));
/** Pieces left; null when this character's ammunition is not tracked (`always`: a real bow in the hand is, APEX 4.1). */
export function ammoLeft(t: Pick<Token, 'inventory' | 'ammoOut'>, kind: AmmoKind, always = false): number | null {
  const n = stacks(t, kind).reduce((s, i) => s + i.quantity, 0);
  return n || always || t.ammoOut?.includes(kind.id) ? n : null;
}

/** One shot: takes a piece from the pack and remembers it for the search after the fight. Mutates `state`. */
export function shoot(state: GameState, sceneId: string, tokenId: string, kind: AmmoKind, /** the pile chosen in the ammunition slot */ pile?: string): { left: number; name: string } | null {
  const t = state.tokens[tokenId];
  if (!t) return null;
  const piles = ammoPiles(t, kind), item = piles.find((i) => i.id === pile) ?? piles[0];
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

/** The chance that a shot piece is found whole (the others are broken or lost). */
export const FOUND = 0.55;
/** Pieces that lie about and can be looked for. */
export const recoverable = (state: Pick<GameState, 'sceneAmmo'>, sceneId: string, tokenId: string) => (state.sceneAmmo?.[sceneId]?.[tokenId] ?? []).reduce((s, x) => s + (baseItem(x.item.baseId)?.ammoDice ? 0 : x.shot), 0);

/** Searches the battlefield: half of the shot pieces go back into the pack, the rest is lost. Mutates `state`. */
export function recoverAmmo(state: GameState, sceneId: string, tokenId: string, newId: () => string, /** every piece (a trial costs none) */ all = false, /** 0…1; APEX 4.1: every piece has its own luck – special ones are used up */ rnd: () => number = Math.random): string[] {
  const t = state.tokens[tokenId], spent = state.sceneAmmo?.[sceneId]?.[tokenId];
  if (!t || !spent) return [];
  const out: string[] = [];
  for (const { item, shot } of spent) {
    const burnt = !!baseItem(item.baseId)?.ammoDice; let n = all ? shot : 0; if (!all && !burnt) for (let i = 0; i < shot; i++) if (rnd() < FOUND) n++;
    if (!n) continue;
    const pile = t.inventory.find((i) => i.name === item.name && (i.baseId ?? '') === (item.baseId ?? '') && !i.equip);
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
