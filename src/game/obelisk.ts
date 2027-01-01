/**
 * APEX 2.11 – the Obelisk: solo trials between sessions; APEX 3.4 – the climb. A player sends their own character into
 * a random fight – no GM needed. Tiers run from 1 to 150 (tier 1 is a level-1 fight, tier 150 like level 25).
 *
 *   1 · 2 · 3 · 4 · BOSS · 5 · 6 · 7 · 8 · BOSS · 9 …
 *
 * A cleared tier opens the next one. After every fourth waits a GUARDIAN: his gate costs one key, his fall is a SAFE
 * POINT. Death takes no items and no level – but the climb starts again at the last safe point (tier 1 without one).
 * Keys are found in the Obelisk itself; whoever stands before a gate without one is given it. A trial is left only at
 * its EXTRACTION OBELISK, somewhere on the map – fleeing enemies run there, too. Times go on a leaderboard.
 *
 * This module is pure (no I/O): tiers, proposals, records, loot, the wipe and the restore.
 */
import { proposeLiving, type LivingProposal } from './living.js';
import type { Difficulty } from './encounters.js';
import { THEMES } from './encounters.js';
import type { StatBlock } from './bestiary.js';
import type { CharacterSheet } from './sheet.js';
import type { Item, Token } from './types.js';
import { proposeEncounter, type EncounterProposal } from './randomEncounter.js';
import { rollDraft, ROLLED_CATEGORIES, type Encounter } from './items/lootDraft.js';
import { currencyLabel, type CurrencyId } from './items/currency.js';
import { addToInventory, draftItem } from './items/loot.js';
import { addOrbs, orbItem } from './items/orbs.js';
import { seededRng } from './items/generate.js';

export const OBELISK_MAX = 150;
/** The level tier 150 is worth. */
export const OBELISK_TOP_LEVEL = 25;
/** Tiers opened by a clear. */
export const OBELISK_UNLOCK_STEP = 1;
/** A guardian stands after every so many tiers. */
export const GATE_EVERY = 4;
/** Chance that a cleared tier holds a key. */
export const KEY_CHANCE = 0.3;
export const isGate = (tier: number) => tier % GATE_EVERY === 0;
/** The safe point a guardian after `tier` opens. */
export const floorAfter = (tier: number) => Math.min(OBELISK_MAX, tier + 1);
export const MAX_KEYSTONES = 999;
export const MAX_ALERTS = 30;
const MAX_LOG = 40;

export const clampTier = (n: number) => Math.max(1, Math.min(OBELISK_MAX, Math.floor(Number.isFinite(n) ? n : 1)));
/** The level a tier is worth: tier 1 = 1, tier 150 = 25, linear in between. */
export const tierLevel = (tier: number) => 1 + ((clampTier(tier) - 1) * (OBELISK_TOP_LEVEL - 1)) / (OBELISK_MAX - 1);

export interface TierPlan {
  tier: number;
  /** The level the tier is worth (fractional, up to 25). */
  level: number;
  /** The level the encounter is planned for (1–20). */
  partyLevel: number;
  /** The party size the encounter is planned for (grows beyond level 20 – the fight is "level 25"). */
  partySize: number;
  difficulty: Difficulty;
  /** Loot class of the fight: every 4th tier an elite, its guardian a boss. */
  loot: Encounter;
}

/**
 * The plan of a tier for `members` characters. Within one level the tiers climb from easy to deadly; above level
 * 20 the XP budget keeps growing (20 % more per level, ×2 at tier 150).
 */
export function tierPlan(tier: number, members = 1): TierPlan {
  const t = clampTier(tier), L = tierLevel(t);
  const whole = Math.floor(L + 1e-9), frac = L - whole;
  const partyLevel = Math.max(1, Math.min(20, whole));
  const over = Math.max(0, L - 20);
  const partySize = Math.max(1, members) * (1 + over * 0.2);
  const difficulty: Difficulty = L >= 20 ? 'deadly' : frac < 0.25 ? 'easy' : frac < 0.5 ? 'medium' : frac < 0.8 ? 'hard' : 'deadly';
  const loot: Encounter = t % GATE_EVERY === 0 ? 'elite' : 'standard';
  return { tier: t, level: L, partyLevel, partySize, difficulty, loot };
}

/** How dangerous a tier looks to a character of `level` (the tiers are not labelled with levels, as in the game). */
export type Danger = 'trivial' | 'comfortable' | 'challenging' | 'dangerous' | 'deadly';
export function dangerFor(tier: number, level: number | null): Danger {
  const d = tierLevel(tier) - Math.max(1, level ?? 1);
  return d <= -3 ? 'trivial' : d <= -1 ? 'comfortable' : d < 0.75 ? 'challenging' : d < 2 ? 'dangerous' : 'deadly';
}
export const DANGER_LABEL: Record<Danger, string> = { trivial: 'Trivial', comfortable: 'Comfortable', challenging: 'Challenging', dangerous: 'Dangerous', deadly: 'Deadly' };

const SITUATIONS = ['camp', 'patrol', 'lair', 'ambush'] as const;
/**
 * A fight for a tier: among a few bands and settings it takes the one whose (DMG-adjusted) XP comes closest to the
 * tier's budget without overshooting it much – so a level-1 hero never meets a hill giant. Same seed → same fight.
 */
/** Farm and riding animals and harmless critters do not guard the Obelisk. */
const TAME = /^(cat|jackal|deer|goat|lion-cub|eagle|raven|sheep|cow|bull|riding-horse|warhorse|pony|mule|camel|mastiff|elk|commoner)$/;
export const obeliskFoes = (blocks: StatBlock[]) => blocks.filter((b) => b.cr.trim() !== '0' && !TAME.test(b.id));

/** APEX 3.8 – the trial as a living place: a land, something that happens there, and the people of it, measured to the tier. */
export function obeliskLiving(tier: number, members: number, seed: number, all: StatBlock[]): LivingProposal & { budget: number } {
  const p = tierPlan(tier, members), blocks = obeliskFoes(all), mix = (x: number) => { x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); return (x ^ (x >>> 16)) >>> 0; };
  const found = Array.from({ length: 14 }, (_, i) => proposeLiving({ biome: 'any', sit: 'any', group: 'any', difficulty: p.difficulty, partySize: p.partySize, partyLevel: p.partyLevel, seed: mix((seed >>> 0) + i * 0x9e3779b1) & 0x7fffffff, blocks, radius: 14, bands: 1 }))
    .filter((x) => x.entries.length && !x.entries.some((e) => TAME.test(e.templateId) || e.cr === '0')).map((x) => { const a = x.rating.adjusted / Math.max(1, x.budget); return { x, score: a > 1.1 ? 1 + a : a > 1 ? (a - 1) * 3 : 1 - a }; }).sort((a, b) => a.score - b.score);
  const good = found.filter((f) => f.score <= Math.max(0.25, found[0].score + 0.05)), x = good.length ? good[mix(seed ^ 0x2545f491) % good.length].x : undefined;
  // the oldest rule of the Obelisk: nobody meets what they cannot stand against
  const old = !x || found[0].score > 0.35 ? obeliskProposal(tier, members, seed, all) : null;
  if (!old) return x!; const place = x ?? proposeLiving({ biome: 'any', sit: 'any', group: 'any', difficulty: 'easy', partySize: 1, partyLevel: 1, seed, blocks, radius: 14, bands: 1 });
  return { ...place, entries: old.plan.entries.map((e) => ({ ...e, spot: 0 })), budget: old.budget, rating: old.plan.rating };
}
export function obeliskProposal(tier: number, members: number, seed: number, all: StatBlock[]): EncounterProposal & { budget: number } {
  const p = tierPlan(tier, members);
  const blocks = obeliskFoes(all);
  const mix = (x: number) => { x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); return (x ^ (x >>> 16)) >>> 0; };
  const found: Array<EncounterProposal & { budget: number; score: number }> = [];
  for (let i = 0; i < 24; i++) {
    const s = mix((seed >>> 0) + i * 0x9e3779b1);
    const theme = THEMES[s % THEMES.length].id;
    const situation = SITUATIONS[(s >>> 8) % SITUATIONS.length];
    const prop = proposeEncounter({ site: 'any', theme, situation, difficulty: p.difficulty, partySize: p.partySize, partyLevel: p.partyLevel, seed: s & 0x7fffffff, blocks });
    if (!prop.plan.entries.length) continue;
    const budget = prop.plan.budget, got = prop.plan.rating.adjusted;
    // closeness to the budget; overshooting costs three times as much as falling short
    found.push({ ...prop, budget, score: got > budget ? (got / budget - 1) * 3 : 1 - got / budget });
  }
  if (!found.length) { const prop = proposeEncounter({ site: 'any', theme: 'any', situation: 'camp', difficulty: p.difficulty, partySize: p.partySize, partyLevel: p.partyLevel, seed, blocks }); return { ...prop, budget: prop.plan.budget }; }
  // every band that fits well enough has a chance (variety); otherwise the closest one
  const best = Math.min(...found.map((f) => f.score));
  const good = found.filter((f) => f.score <= Math.max(0.3, best + 0.05));
  const { score: _score, ...out } = good[mix(seed ^ 0x2545f491) % good.length];
  return out;
}

// ---------------------------------------------------------------- records

/** A death: what the inventory held (the GM can give it back item by item). */
export interface ObeliskLoss { id: string; at: string; tier: number; items: Item[] }
/** One character's standing at the Obelisk. */
export interface ObeliskRecord {
  /** Highest tier the character may enter. */
  unlocked: number;
  /** Highest tier cleared. */
  best: number;
  keystones: number;
  /** APEX 3.4 – the tier a death throws back to. */
  floor?: number;
  /** The guardian after this tier waits (the next tiers stay shut until he falls). */
  gate?: number;
  /** Guardians slain. */
  bosses?: number;
  /** APEX 4.0 – which of them (by the tier they stand after): the safe point is counted from this list. */
  slain?: number[];
  /** Highest tier of the old climb: the guardians below it, never fought, wait without the tiers between them. */
  owed?: number;
  clears: number;
  deaths: number;
  /** A wipe the player has not accepted yet (no new trial until then). */
  wipe?: { lossId: string; at: string; tier: number; count: number };
  losses?: ObeliskLoss[];
}
/** What a sheet looked like before a trial. Put back only when the trial is called off, or with `fresh` (4.8: what a trial costs is spent). */
export type SheetSnap = Pick<CharacterSheet, 'hitPoints' | 'resources' | 'spellEffects' | 'beastHp'> & { wildShape?: CharacterSheet['wildShape'] };
export interface ObeliskRun {
  id: string;
  userId: string;
  /** The character whose record the trial counts for. */
  tokenId: string;
  /** Every character of the profile that went in (normally one). */
  tokenIds: string[];
  tier: number;
  sceneId: string;
  /** Where the player was before (back there afterwards; null = Sanctuary). */
  prevSceneId: string | null;
  startedAt: string;
  name: string;
  snapshot: Record<string, SheetSnap>;
  /** APEX 4.8 – began at full strength; the snapshot comes back afterwards (runs from before 4.8: missing together with `spends`) */
  spends?: boolean;
  /** APEX 3.4 – a guardian's fight; which of his tricks were played. */
  boss?: { id: string; name: string; enemyId?: string; done: string[] };
  /** Where the extraction obelisk stands. */
  extract?: { x: number; y: number };
  /** APEX 4.0 – everybody inside (up to four players); missing in runs from before: the one who started it. */
  party?: ObeliskMember[];
  /** Waiting for “Are you ready?”, then the count of three; missing: the trial runs. */
  phase?: 'ready' | 'count';
  ready?: string[];
  goAt?: number;
  /** The foes are beaten: the party looks round until it leaves. */
  won?: string;
  /** What was worn on entering (it is in the hands again afterwards); `used`: from older runs, no longer read. */
  gear?: Record<string, { slots: Record<string, string>; activeSet?: 1 | 2 }>;
  used?: Record<string, Item[]>;
}
export interface ObeliskMember { userId: string; tokenId: string; tokenIds: string[]; prevSceneId: string | null }
/** At the Obelisk of the group hideout: the leader asks friends to come along. */
export interface ObeliskInvite { id: string; userId: string; tokenId: string; name: string; tier: number; boss: boolean; at: string; guests: Array<{ userId: string; name: string; tokenId?: string; answer?: 'yes' | 'no' }> }
export const MAX_PARTY = 4;
export const partyOf = (r: ObeliskRun): ObeliskMember[] => r.party ?? [{ userId: r.userId, tokenId: r.tokenId, tokenIds: r.tokenIds, prevSceneId: r.prevSceneId }];
/** The run a player is in – as its leader or as a guest. */
export const runOf = (s: { obelisk?: ObeliskState }, userId: string): ObeliskRun | undefined => Object.values(s.obelisk?.runs ?? {}).find((r) => partyOf(r).some((m) => m.userId === userId));
export const inviteFor = (s: { obelisk?: ObeliskState }, userId: string): ObeliskInvite[] => Object.values(s.obelisk?.invites ?? {}).filter((i) => i.userId === userId || i.guests.some((g) => g.userId === userId));
/** Leaderboard entry: the best time of a character on a tier. */
export interface ObeliskTime { /** APEX 4.1 – 2: a pair (tokenId = both, joined) */ party?: 2; tokenId: string; name: string; tier: number; boss?: boolean; ms: number; at: string }
export interface ObeliskAlert { /** APEX 3.4 – what killed them */ killer?: string; id: string; at: string; tokenId: string; name: string; tier: number; count: number; lossId: string }
export interface ObeliskState {
  /** The GM's choice: a trial costs one keystone. */
  keystonesRequired?: boolean;
  /** APEX 4.8 – the GM's choice for trying things out: everybody enters at full strength and gets back what the trial cost */
  fresh?: boolean;
  /** APEX 2.12 – the GM keeps the Obelisk open outside downtime too. */
  anytime?: boolean;
  records: Record<string, ObeliskRecord>;
  /** Trials in progress, by profile (user id). */
  runs?: Record<string, ObeliskRun>;
  /** APEX 4.0 – open invitations, by the leader's profile. */
  invites?: Record<string, ObeliskInvite>;
  /** Deaths the GM has not looked at yet. */
  alerts?: ObeliskAlert[];
  log?: Array<{ at: string; text: string }>;
  /** APEX 3.4 – best times (sorted: higher tiers first, then faster). */
  board?: ObeliskTime[];
}

export const emptyRecord = (): ObeliskRecord => ({ unlocked: 1, best: 0, keystones: 0, clears: 0, deaths: 0 });
export const obeliskOf = (s: { obelisk?: ObeliskState }): ObeliskState => s.obelisk ?? { records: {} };
export const recordOf = (s: { obelisk?: ObeliskState }, tokenId: string): ObeliskRecord => climbOf({ ...emptyRecord(), ...(s.obelisk?.records[tokenId] ?? {}) }, slainOn(s.obelisk?.board, tokenId));
/** Guardians the leaderboard proves. */
export const slainOn = (board: ObeliskTime[] | undefined, tokenId: string): number[] => (board ?? []).filter((b) => b.boss && b.tokenId === tokenId).map((b) => b.tier);
/**
 * APEX 4.0 – the safe point that slain guardians have earned: every one of them counts for itself, and only an unbroken row
 * from the first one on holds. (Before, a high tier alone was taken for the guardians below it.)
 */
export const safeFloor = (slain: readonly number[]): number => { let f = 1; while (slain.includes(f + GATE_EVERY - 1) && f + GATE_EVERY <= OBELISK_MAX) f += GATE_EVERY; return f; };
/** The guardian a hero has to face next. */
export const nextGate = (floor: number) => floor + GATE_EVERY - 1;
/** Records from before 4.0: `known` are the guardians the leaderboard proves. Whoever climbed past guardians owes them: they wait right away. */
export function climbOf(r: ObeliskRecord, known: readonly number[] = []): ObeliskRecord {
  const { wipe: _old, ...rest } = r; void _old;
  if (rest.slain) return rest;
  const slain = [...new Set(known)].filter(isGate).sort((a, b) => a - b), floor = safeFloor(slain), gate = nextGate(floor), { gate: _g, ...base } = rest; void _g;
  return { ...base, slain, floor, bosses: slain.length, owed: rest.best, unlocked: Math.max(floor, Math.min(Math.max(rest.unlocked, rest.best >= gate ? gate : 1), gate)), ...(rest.best >= gate ? { gate } : {}) };
}

/** After a cleared tier: the next one opens – or, after every fourth, the guardian's gate. A tier far above one's own (as a guest) opens nothing. */
export function afterClear(r: ObeliskRecord, tier: number, boss = false): ObeliskRecord {
  const t = clampTier(tier), next = floorAfter(t), was = climbOf(r), base = { ...was, clears: r.clears + 1 }, slain = was.slain ?? [];
  if (boss) {
    if (slain.includes(t)) return base; // slain once is slain
    if (was.gate !== t) return base;
    const { gate: _open, ...rest } = base, all = [...slain, t].sort((a, b) => a - b), floor = safeFloor(all), again = nextGate(floor), owes = (was.owed ?? 0) >= again; void _open;
    return { ...rest, best: Math.max(r.best, t), slain: all, floor, bosses: all.length, unlocked: owes ? again : Math.max(base.unlocked, next), ...(owes ? { gate: again } : {}) };
  }
  if (t > was.unlocked) return base;
  const up = { ...base, best: Math.max(r.best, t) };
  if (isGate(t) && !slain.includes(t)) return { ...up, gate: t };
  return { ...up, unlocked: Math.max(base.unlocked, next) };
}
/** A death: no item is lost, the climb begins again at the safe point (an owed guardian goes on waiting). */
export function afterDeath(r: ObeliskRecord): ObeliskRecord { const { gate: _g, ...rest } = climbOf(r), floor = rest.floor ?? 1, gate = nextGate(floor), owes = (rest.owed ?? 0) >= gate; void _g; return { ...rest, unlocked: owes ? gate : floor, deaths: r.deaths + 1, ...(owes ? { gate } : {}) }; }
/** Everything one has done and may do, from the bottom up: tiers and the guardians between them. */
export interface ClimbStep { tier: number; boss: boolean; done: boolean; open: boolean }
export function climbSteps(r0: ObeliskRecord): ClimbStep[] {
  const r = climbOf(r0), slain = r.slain ?? [], top = Math.max(r.unlocked, r.best), out: ClimbStep[] = [];
  for (let t = 1; t <= top; t++) {
    out.push({ tier: t, boss: false, done: t <= r.best, open: t <= r.unlocked });
    if (isGate(t) && (t <= r.best || slain.includes(t) || r.gate === t)) out.push({ tier: t, boss: true, done: slain.includes(t), open: r.gate === t });
  }
  return out;
}
/** Keys found with a clear (`roll` 0…1): by luck, always before a gate one cannot pay. */
export const keysFound = (after: ObeliskRecord, roll: number, boss: boolean) => Math.max(boss || roll < KEY_CHANCE ? 1 : 0, after.gate && after.keystones < 1 ? 1 : 0);

/** Puts a time on the board; returns the place among all who cleared that tier (1 = fastest). */
export function rankTime(ob: ObeliskState, e: ObeliskTime): { place: number; of: number; best: boolean } {
  const same = (x: ObeliskTime) => x.tier === e.tier && !!x.boss === !!e.boss && (x.party ?? 1) === (e.party ?? 1), old = (ob.board ?? []).find((x) => same(x) && x.tokenId === e.tokenId), best = !old || e.ms < old.ms;
  const list = [...(ob.board ?? []).filter((x) => x !== old), best ? e : old!].sort((a, b) => b.tier - a.tier || Number(!!b.boss) - Number(!!a.boss) || a.ms - b.ms);
  ob.board = list.slice(0, 200);
  const here = list.filter(same);
  return { place: here.filter((x) => x.tokenId !== e.tokenId && x.ms < e.ms).length + 1, of: here.length, best };
}
export const clockText = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** The GM gives one lost item back (or all of a loss). Mutates the token and `ob`; returns an error text or null. */
export function restoreLost(ob: ObeliskState, t: Token, lossId: string, itemId: string | null): string | null {
  const r = ob.records[t.id];
  const loss = r?.losses?.find((l) => l.id === lossId);
  if (!r || !loss) return 'This loss is no longer kept.';
  const items = itemId ? loss.items.filter((i) => i.id === itemId) : [...loss.items];
  if (!items.length) return 'This item was already given back.';
  for (const item of items) {
    // an item of the same id may exist again (given back before): a fresh id keeps both
    const copy = t.inventory.some((i) => i.id === item.id) ? { ...item, id: `${item.id}-r${Date.now().toString(36)}` } : item;
    const err = addToInventory(t, { ...copy, history: [...(copy.history ?? []), { day: copy.history?.at(-1)?.day ?? 1, text: 'Given back by the GM after an Obelisk death' }].slice(-10) });
    if (err) return err;
    loss.items = loss.items.filter((i) => i.id !== item.id);
  }
  return null;
}

export function obeliskLog(ob: ObeliskState, at: string, text: string): void {
  ob.log = [{ at, text }, ...(ob.log ?? [])].slice(0, MAX_LOG);
}

// ---------------------------------------------------------------- loot

/**
 * The reward of a cleared tier: one loot draft of the tier's class at the tier's level (more item level beyond
 * 20 through the elite/boss tables), straight into the character's inventory; currency bundles go into the purse.
 * Returns the names of what was given. Mutates the token.
 */
export function obeliskLoot(t: Token, tier: number, seed: number, day: number, runId: string, boss = false, items: Item[] = []): string[] {
  const p = tierPlan(tier);
  const cls: Encounter = boss ? 'boss' : p.level > 20 && p.loot === 'standard' ? 'elite' : p.loot;
  const entries = rollDraft(cls, Math.round(p.level), ROLLED_CATEGORIES, seededRng(seed), `ob-${runId.slice(0, 8)}`);
  // every hero of a group counts from 1: the hero is part of the id
  const mark = `ob-${runId.slice(0, 8)}-${t.id.slice(-10)}`;
  const got: string[] = [], mr = seededRng((seed ^ 0x51ed) >>> 0);
  // APEX 4.1 – materials for the rune table
  for (const [m, n] of [['ember', 1 + (boss ? 2 : 0)], ['scrap', 1 + Math.floor(mr() * 3)], ['herb', Math.floor(mr() * 3)]] as Array<[CurrencyId, number]>) if (n) { addOrbs(t, m, n, `${mark}-${m}`); got.push(currencyLabel(m, n)); const i = orbItem(m, n, `${mark}-${m}`); items.push({ ...i, grant: { currency: m, amount: n } }); }
  // APEX 4.8 – whoever finds sealed things finds the means to open some of them
  const sealed = entries.filter((e) => e.identified === false).length, seals = Math.ceil(sealed / 2) + (mr() < 0.35 ? 1 : 0); if (seals) { addOrbs(t, 'seal', seals, `${mark}-seal`); got.push(currencyLabel('seal', seals)); items.push({ ...orbItem('seal', seals, `${mark}-seal`), grant: { currency: 'seal', amount: seals } }); }
  entries.forEach((e, n) => {
    const item = draftItem(e, `${mark}-${n + 1}`, (seed + n * 0x9e3779b1) >>> 0, day);
    if (!item) return;
    item.source = { kind: 'loot', label: `Obelisk tier ${clampTier(tier)}`, day };
    item.history = [{ day, text: `Won at the Obelisk (tier ${clampTier(tier)})` }];
    if (item.grant) {
      addOrbs(t, item.grant.currency, item.grant.amount, item.id);
      got.push(item.name); items.push(item);
    } else if (!addToInventory(t, item) && items.push(item)) got.push(item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name);
  });
  return got;
}

// ---------------------------------------------------------------- the outcome of a fight

export interface FightView {
  /** Enemies of the trial: still standing and hostile? */
  foes: Array<{ defeated?: boolean; hp: number; side?: 'enemy' | 'ally'; morale?: { surrendered?: boolean; broken?: boolean } }>;
  /** Hit points of the trial's characters. */
  heroes: Array<{ current: number; wildShape?: boolean }>;
}
/** Victory when no foe stands and fights any more (defeated – or, for foes that have morale, surrendered; who only runs is still in the fight until it has escaped); defeat when every hero is down. */
export function fightOutcome(v: FightView): 'victory' | 'defeat' | null {
  if (v.heroes.length && v.heroes.every((h) => h.current <= 0 && !h.wildShape)) return 'defeat';
  const hostile = v.foes.filter((e) => (e.side ?? 'enemy') === 'enemy');
  if (hostile.length && hostile.every((e) => e.defeated || e.hp <= 0 || e.morale?.surrendered)) return 'victory';
  return null;
}

/** Full strength for the trial: hit points, no temporary HP, every resource (spell slots, uses) refilled. */
export function freshSheet<T extends Pick<CharacterSheet, 'hitPoints' | 'resources'>>(s: T, extraHp = 0): T {
  return {
    ...s,
    hitPoints: s.hitPoints ? { ...s.hitPoints, current: s.hitPoints.max + extraHp, temp: 0 } : s.hitPoints,
    resources: s.resources.map((r) => (r.max !== null && r.max > 0 ? { ...r, current: r.max } : r)),
  };
}
