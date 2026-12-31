/**
 * APEX 4.3 – heroes and quills (pure). A black quill writes a new hero into the world, a white one takes a death back. Who dies
 * for good goes to the Hall of Heroes; what they carried waits in a chest in the group hideout.
 */
import type { FigureLook } from './figure.js';
import type { CurrencyId } from './items/currency.js';
import type { Fact } from './chronicle.js';
import type { GameState, Item, Token } from './types.js';

export type Quill = 'black' | 'white';
export interface Quills { black: number; white: number; /** black ones used up so far (each hero cost one) */ spent: number }
/** Six results; each the four dice as they fell (the lowest does not count). */
export type StatRolls = number[][];
export interface FallenHero {
  id: string; name: string; title: string; color: string; owner: string; player: string; /** “Level 3 Elf Wizard” */ line: string; level: number; look?: FigureLook;
  day: number; at: string; by?: string; where?: string; epitaph: string; /** in the player's own words, or gathered from the journal */ deeds: string[]; record: { fights: number; foes: number; finds: number; tier: number };
  /** APEX 4.7 – went of their own will, alive */ retired?: boolean;
  /** to bring them back (GM) */ token: Token;
}
/** What a fallen hero left, in a chest on the common ground (`hex`: “q,r”). */
export interface Grave { id: string; name: string; hex?: string; items: Item[]; currency: Partial<Record<CurrencyId, number>> }
export interface HeroesState {
  quills?: Record<string, Quills>;
  /** paid for, not finished yet: the dice stay as they fell */ drafts?: Record<string, { rolls: StatRolls; at: string; individual?: boolean }>;
  /** heroes that rest: out of the world until their player takes them up again */ bench?: Record<string, { owner: string; token: Token }>;
  /** APEX 4.7 – sent away by their player or the GM, with everything they own; they can be called back */ void?: Record<string, { owner: string; token: Token; at: string }>;
  hall?: FallenHero[]; graves?: Grave[];
  /** quills somebody picked up and nobody owns yet */ found?: Array<{ id: string; kind: Quill; by: string }>;
  /** hit dice rolled for the next level (once): token → level, die */ hp?: Record<string, { level: number; roll: number }>;
}
export const MAX_HEROES = 3, MAX_QUILLS = 9, EPITAPH = 240, DEEDS = 8, DEED = 160;
/** One won fight in the wide world in about ninety leaves a black quill, one in about four hundred a white one. */
export const QUILL_CHANCE: Record<Quill, number> = { black: 0.011, white: 0.0025 };
export const QUILL_NAME: Record<Quill, string> = { black: 'Black quill', white: 'White quill' };
export const quillOf = (i: Pick<Item, 'baseId'>): Quill | null => (i.baseId === 'quill-black' ? 'black' : i.baseId === 'quill-white' ? 'white' : null);
export const quillItem = (kind: Quill, id: string): Item => ({ id, name: QUILL_NAME[kind], baseId: `quill-${kind}`, kind: 'misc', quantity: 1, rarity: 'unique', locked: true, description: kind === 'black' ? 'It writes a new hero into the world. Once.' : 'It strikes out one death. Once.' });
export const heroesOf = (s: Pick<GameState, 'heroes'>): HeroesState => s.heroes ?? {};
/** Whoever played before there were quills has used one for the hero they have, and holds one more; somebody new (APEX 4.4) starts with both. */
export const quillsOf = (s: Pick<GameState, 'heroes'>, profile: string, hasHero: boolean): Quills => heroesOf(s).quills?.[profile] ?? (hasHero ? { black: 1, white: 0, spent: 1 } : { black: 2, white: 0, spent: 0 });

/** 4d6, the lowest does not count; six times. `d6` comes from the server. */
export const rollStats = (d6: () => number): StatRolls => Array.from({ length: 6 }, () => Array.from({ length: 4 }, d6));
export const statOf = (dice: number[]) => dice.reduce((n, d) => n + d, 0) - Math.min(...dice);
export const sameScores = (rolls: StatRolls, scores: number[]) => rolls.map(statOf).sort((a, b) => a - b).join() === [...scores].sort((a, b) => a - b).join();

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** What the journal knows about a life, in a few plain lines. */
export function deedsOf(facts: Fact[] | undefined, tier = 0): { deeds: string[]; record: FallenHero['record'] } {
  const f = facts ?? [], fights = f.filter((x) => x.kind === 'fight' && x.how !== 'fled'), foes = new Map<string, number>(); for (const x of fights) for (const n of x.what ?? []) { const k = n.replace(/\s+\d+$/, ''); foes.set(k, (foes.get(k) ?? 0) + 1); }
  const best = [...foes].sort((a, b) => b[1] - a[1]).slice(0, 3), finds = f.filter((x) => x.kind === 'find'), trials = f.filter((x) => x.kind === 'trial' && /won|victory|clear/i.test(x.how ?? '')), last = fights.filter((x) => x.how === 'final'), places = [...new Set(f.filter((x) => x.kind === 'place').flatMap((x) => x.what ?? []))], friends = [...new Set(f.flatMap((x) => x.with ?? []))], out: string[] = [];
  if (fights.length) out.push(`Won ${fights.length} fight${fights.length > 1 ? 's' : ''}${best.length ? `, most of them against ${best.map(([n]) => n).join(', ')}` : ''}.`);
  if (last.length) out.push(`Struck the last blow ${last.length === 1 ? 'once' : `${last.length} times`}.`);
  const high = Math.max(tier, ...trials.map((x) => x.n ?? 0), 0); if (high) out.push(`Stood on tier ${high} of the Obelisk.`);
  if (finds.length) out.push(`Found ${finds.slice(-3).flatMap((x) => x.what ?? []).join(', ')}.`);
  if (places.length) out.push(`Walked through ${places.slice(-4).join(', ')}.`); if (friends.length) out.push(`Fought beside ${friends.slice(0, 5).join(', ')}.`);
  return { deeds: out.map(cap).map((x) => x.slice(0, DEED)).slice(0, DEEDS), record: { fights: fights.length, foes: [...foes.values()].reduce((a, b) => a + b, 0), finds: finds.length, tier: high } };
}
const without = <T,>(r: Record<string, T> | undefined, ...ids: string[]) => Object.fromEntries(Object.entries(r ?? {}).filter(([k]) => !ids.includes(k))) as Record<string, T>;
/** Takes a figure out of the world: nothing keeps pointing at it. Returns the token as it was. Mutates `s`. */
function lift(s: GameState, id: string): Token | null {
  const t = s.tokens[id]; if (!t || t.kind !== 'player') return null;
  s.tokens = Object.fromEntries(Object.entries(without(s.tokens, id)).map(([k, x]) => [k, x.controllers.includes(id) ? { ...x, controllers: x.controllers.filter((c) => c !== id) } : x]));
  if (s.knowledge?.[id]) s.knowledge = without(s.knowledge, id);
  for (const k of ['sceneDying', 'sceneEffects', 'sceneConcentration', 'sceneAltitude', 'sceneReadied', 'sceneShield', 'sceneUsed'] as const) { const all = s[k] as Record<string, Record<string, unknown>> | undefined; if (all) (s as unknown as Record<string, unknown>)[k] = Object.fromEntries(Object.entries(all).map(([scene, l]) => [scene, without(l, id, `pc-${id}`)])); }
  if (s.sceneLights) s.sceneLights = Object.fromEntries(Object.entries(s.sceneLights).map(([k, l]) => [k, l.filter((x) => x !== id && x !== `pc-${id}`)]));
  return t;
}
/** The hero rests: out of the world with everything they own. */
export function toBench(s: GameState, id: string, owner: string): boolean { const t = lift(s, id); if (!t) return false; const h = heroesOf(s); s.heroes = { ...h, bench: { ...(h.bench ?? {}), [id]: { owner, token: structuredClone(t) } } }; return true; }
export function fromBench(s: GameState, id: string): boolean { const h = heroesOf(s), b = h.bench?.[id]; if (!b || s.tokens[id]) return false; s.tokens = { ...s.tokens, [id]: structuredClone(b.token) }; s.heroes = { ...h, bench: without(h.bench, id) }; return true; }
/** APEX 4.7 – into the void: neither played nor counted, but not lost. `owner`: who may call them back. Mutates `s`. */
export function toVoid(s: GameState, id: string, owner: string, at: string): Token | null {
  const h0 = heroesOf(s), resting = h0.bench?.[id], t = resting ? resting.token : lift(s, id); if (!t) return null; const h = heroesOf(s);
  s.heroes = { ...h, ...(resting ? { bench: without(h.bench, id) } : {}), void: { ...(h.void ?? {}), [id]: { owner: resting?.owner ?? owner, token: structuredClone(t), at } } }; return t;
}
/** Called back: the hero rests until somebody plays them. */
export function fromVoid(s: GameState, id: string): string | null { const h = heroesOf(s), b = h.void?.[id]; if (!b || s.tokens[id] || h.bench?.[id]) return null; s.heroes = { ...h, void: without(h.void, id), bench: { ...(h.bench ?? {}), [id]: { owner: b.owner, token: structuredClone(b.token) } } }; return b.token.name; }
/** The hero leaves the living: a place in the hall, the gear in a chest. Mutates `s`. */
export function bury(s: GameState, id: string, o: { owner: string; player: string; line: string; level: number; look?: FigureLook; by?: string; where?: string; tier?: number; at: string; hex?: string; retired?: boolean }): FallenHero | null {
  const t = lift(s, id); if (!t) return null; const h = { ...heroesOf(s) }, { deeds, record } = deedsOf(t.chronicle, o.tier), items = [...t.inventory, ...(t.stash ?? [])].map((i) => { const { container: _c, prevContainer: _p, ...rest } = structuredClone(i); void _c; void _p; return rest as Item; });
  const { stash: _s, itemRequests: _r, equipment: _e, containers: _k, ...rest } = structuredClone(t); void _s; void _r; void _e; void _k; const bare: Token = { ...rest, inventory: [], currency: {} };
  const fallen: FallenHero = { id, name: t.name, title: t.title, color: t.color, owner: o.owner, player: o.player, line: o.line, level: o.level, ...(o.look ? { look: o.look } : {}), day: s.day, at: o.at, ...(o.retired ? { retired: true } : {}), ...(o.by ? { by: o.by } : {}), ...(o.where ? { where: o.where } : {}), epitaph: '', deeds, record, token: bare };
  h.hall = [...(h.hall ?? []).filter((x) => x.id !== id), fallen]; h.hp = without(h.hp, id);
  const purse = Object.fromEntries(Object.entries(t.currency ?? {}).filter(([, n]) => (n ?? 0) > 0)); if (items.length || Object.keys(purse).length) h.graves = [...(h.graves ?? []).filter((g) => g.id !== id), { id, name: t.name, ...(o.hex ? { hex: o.hex } : {}), items, currency: purse }];
  s.heroes = h; if (s.party) s.party = { ...s.party, allowed: without(s.party.allowed, id), asks: without(s.party.asks, id), respec: without(s.party.respec, id) };
  return fallen;
}
/** Back among the living: resting, until the player takes them up (the chest keeps what is still in it). */
export function unbury(s: GameState, id: string): FallenHero | null { const h = heroesOf(s), f = h.hall?.find((x) => x.id === id); if (!f || s.tokens[id]) return null; s.heroes = { ...h, hall: h.hall!.filter((x) => x.id !== id), bench: { ...(h.bench ?? {}), [id]: { owner: f.owner, token: structuredClone(f.token) } } }; return f; }
export const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '');
