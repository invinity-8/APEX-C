/**
 * APEX 3.6 – enemies wear things. Whoever has hands gets a weapon that fits its attacks and pieces of armour or a jewel
 * by its strength; they make it a little tougher (bounded). When the fight is won, each piece may have broken in it –
 * then its fragments are left – and what survived is rolled for by the party (partyLoot.ts). Legends never break, and an
 * enemy that wears one is very, very rare.
 */
import type { StatBlock } from '../bestiary.js';
import type { SceneEnemy } from '../sceneCombat.js';
import type { GameState, Item } from '../types.js';
import { BASE_ITEMS, type BaseItem } from './bases.js';
import { CURRENCIES } from './currency.js';
import { canRollMods, seededRng, weightedPick, type Rng } from './generate.js';
import { createItem } from './instance.js';
import { addHistory, addToInventory, audit, salvageReward, uniqueItem } from './loot.js';
import type { DraftRarity, Encounter } from './lootDraft.js';
import { modifier } from './modifiers.js';
import { addOrbs } from './orbs.js';
import { MAX_OPEN_ROLLS, type LootRoll } from './partyLoot.js';
import { itemRulesOf } from './rules.js';
import { droppableUniques } from './uniques.js';

/** One worn thing; `breaks`: it will not survive the fight (decided when it was rolled, the GM sees it). */
export interface WornByEnemy { item: Item; breaks?: boolean }
const crOf = (cr: string) => { const [a, b] = cr.split('/').map(Number); return b ? a / b : a || 0; };
/** Hands, a body for armour, and reason enough to use both. */
export const carriesGear = (b: Pick<StatBlock, 'type' | 'name'>) => /humanoid|giant/i.test(b.type) || (/undead|fiend|fey|celestial/i.test(b.type) && /skelet|zombie|wight|knight|vampire|devil|death|lich|warrior|guard|captain|archer|eladrin|revenant/i.test(b.name));
export const gearClass = (b: Pick<StatBlock, 'cr' | 'elite' | 'name'>): Encounter => { const c = crOf(b.cr); return /boss|king|queen|lord|chief|warlord/i.test(b.name) || c >= 9 ? 'boss' : b.elite || c >= 4 ? 'elite' : c >= 1 ? 'standard' : 'minion'; };
const TABLE: Record<Encounter, { pieces: [number, number]; rarity: [number, number, number]; unique: number }> = {
  minion: { pieces: [0, 1], rarity: [90, 9, 1], unique: 0.0002 }, standard: { pieces: [1, 2], rarity: [76, 21, 3], unique: 0.0006 }, elite: { pieces: [2, 4], rarity: [44, 44, 12], unique: 0.002 }, boss: { pieces: [4, 6], rarity: [15, 57, 28], unique: 0.008 },
};
/** Chance that a piece breaks in the fight. */
export const BREAK: Record<DraftRarity, number> = { normal: 0.65, magic: 0.5, rare: 0.3 };
const PIECES: Array<{ cats: BaseItem['category'][]; weight: number }> = [{ cats: ['armor'], weight: 5 }, { cats: ['head'], weight: 4 }, { cats: ['shoulders'], weight: 3 }, { cats: ['gloves'], weight: 4 }, { cats: ['boots'], weight: 4 }, { cats: ['shield'], weight: 3 }, { cats: ['cloak', 'belt'], weight: 3 }, { cats: ['ring', 'amulet'], weight: 3 }];
const between = (rng: Rng, a: number, b: number) => a + Math.floor(rng() * (b - a + 1)), one = <T>(rng: Rng, l: T[]): T => l[Math.floor(rng() * l.length) % l.length];

/** What a creature wears (pure; seeded by the server). `generous` 0 = nothing, 1 = as intended, 2 = more. */
export function rollEnemyGear(b: StatBlock, id: string, seed: number, day: number, generous = 1, /** APEX 4.6 – somebody of rank: a weapon and at least three good pieces */ rich = false): WornByEnemy[] {
  if (!generous || !(rich || carriesGear(b))) return [];
  const rng = seededRng(seed), own = gearClass(b), cls: Encounter = rich && own !== 'boss' ? 'elite' : own, t = rich ? { ...TABLE[cls], pieces: [3, 5] as [number, number], rarity: [0, 72, 28] as [number, number, number] } : TABLE[cls], ilvl = Math.max(1, Math.min(30, Math.round(1 + crOf(b.cr) * 1.8) + between(rng, 0, 2))), out: WornByEnemy[] = [], source = { kind: 'loot' as const, label: `Worn by ${b.name}`, day };
  const make = (base: BaseItem) => {
    const [n, m, r] = t.rarity, rarity = canRollMods(base) ? weightedPick<DraftRarity>(rng, [{ value: 'normal', weight: n }, { value: 'magic', weight: m * generous }, { value: 'rare', weight: r * generous }])! : 'normal';
    const item = createItem(base, { id: `${id}-g${out.length + 1}`, rarity, itemLevel: ilvl, rng, identified: rarity === 'normal', quantity: 1, source }); if (item.identified === false) item.name = base.name;
    item.history = [{ day, text: `Worn by ${b.name}` }]; out.push({ item, ...(rng() < BREAK[rarity] ? { breaks: true } : {}) });
  };
  // the weapon it fights with, by the name of its attacks
  const arms = b.attacks.map((a) => BASE_ITEMS.find((x) => x.category === 'weapon' && (a.name.toLowerCase() === x.name.toLowerCase() || a.name.toLowerCase().includes(x.name.toLowerCase())))).filter((x): x is BaseItem => !!x);
  if (arms.length && rng() < (rich ? 1 : cls === 'minion' ? 0.55 : 0.9)) make(one(rng, arms));
  const pool = PIECES.map((x) => ({ ...x })), n = between(rng, ...t.pieces);
  for (let i = 0; i < n && pool.length; i++) { const p = weightedPick(rng, pool.map((x) => ({ value: x, weight: x.weight })))!; pool.splice(pool.indexOf(p), 1); const l = BASE_ITEMS.filter((x) => p.cats.includes(x.category) && (x.dropLevel ?? 1) <= ilvl && !(p.cats[0] === 'armor' && crOf(b.cr) < 1 && (x.price ?? 0) > 100)); if (l.length) make(one(rng, l)); }
  const legends = rng() < t.unique * generous ? droppableUniques(ilvl) : []; if (legends.length) { const u = uniqueItem(`${id}-u`, one(rng, legends).id, day, source); if (u) out.push({ item: u }); }
  return out;
}

/** What the worn things do for their wearer: small, bounded steps. */
export function gearPower(gear: WornByEnemy[]): { hp: number; ac: number; toHit: number; damage: number; notes: string[] } {
  let hp = 0, ac = 0, toHit = 0, damage = 0; const notes: string[] = [];
  for (const { item } of gear) {
    const step = item.rarity === 'unique' ? 3 : item.rarity === 'rare' ? 2 : item.rarity === 'magic' ? 1 : 0, weapon = item.equip?.kind === 'weapon';
    if (weapon) { damage += step; if (step >= 2) toHit += 1; } else hp += step * 4; if (item.equip?.kind === 'armor' && step >= 2) ac += 1;
    for (const m of item.mods ?? []) { const e = modifier(m.modId)?.effect; if (e?.type === 'maxHp' || e?.type === 'energyShield') hp += m.value; if (e?.type === 'resistance') hp += Math.round(m.value / 5); if (e?.type === 'ac') ac += 1; if (e?.type === 'toHit') toHit += 1; if (e?.type === 'flatDamage') damage += m.value; if (e?.type === 'power' && e.power === 'startTemp') hp += m.value; }
  }
  const p = { hp: Math.min(60, hp), ac: Math.min(2, ac), toHit: Math.min(2, toHit), damage: Math.min(5, damage), notes };
  if (p.hp) notes.push(`+${p.hp} HP`); if (p.ac) notes.push(`+${p.ac} AC`); if (p.toHit) notes.push(`+${p.toHit} to hit`); if (p.damage) notes.push(`+${p.damage} damage`); return p;
}
const plus = (dice: string, n: number) => { if (!n) return dice; const m = /^(\s*\d+d\d+)\s*(?:([+-])\s*(\d+))?(.*)$/.exec(dice); if (!m) return dice; const v = (m[2] === '-' ? -1 : 1) * Number(m[3] ?? 0) + n; return `${m[1]}${v ? ` ${v > 0 ? '+' : '-'} ${Math.abs(v)}` : ''}${m[4]}`; };
/** Puts the things on. Mutates the enemy. HP grow with the creature: never more than a quarter on top. */
export function dressEnemy(e: SceneEnemy, gear: WornByEnemy[]): void {
  if (!gear.length) return; const p = gearPower(gear), hp = Math.min(p.hp, Math.max(2, Math.round(e.maxHp * 0.25)));
  e.gear = gear; e.maxHp += p.hp ? hp : 0; e.hp += p.hp ? hp : 0; e.ac += p.ac;
  if (e.attacks) e.attacks = e.attacks.map((a) => (a.kind === 'spell' ? a : { ...a, bonus: a.bonus + p.toHit, damage: plus(a.damage, p.damage) }));
}

const MINUTES = 10;
/**
 * The fight is over: broken things become fragments, shared evenly; whole ones are rolled for (Need / Distribute / Pass).
 * One hero alone simply takes them. Mutates; returns the text for the log, '' if nothing was worn.
 */
export function shareSpoils(state: GameState, sceneId: string, heroes: string[], now: number): string {
  const party = heroes.filter((id) => state.tokens[id]?.kind === 'player'), beaten = (state.sceneEnemies?.[sceneId] ?? []).filter((e) => e.side !== 'ally' && e.gear?.length && !e.escaped && (e.defeated || e.hp <= 0 || e.morale?.surrendered));
  if (!party.length || !beaten.length) return '';
  const whole: Item[] = []; let shards = 0, broken = 0;
  // whoever gave up hands over everything unharmed
  for (const e of beaten) for (const g of e.gear!) { if (g.breaks && !e.morale?.surrendered) { shards += salvageReward(g.item); broken++; } else whole.push(structuredClone(g.item)); }
  const gone = new Set(beaten.map((e) => e.id)); state.sceneEnemies = { ...state.sceneEnemies, [sceneId]: state.sceneEnemies![sceneId].map((e) => { if (!gone.has(e.id)) return e; const { gear: _g, ...rest } = e; void _g; return rest; }) };
  state.tokens = { ...state.tokens }; for (const id of party) state.tokens[id] = structuredClone(state.tokens[id]);
  const share = Math.floor(shards / party.length), rest = shards % party.length; party.forEach((id, i) => { const n = share + (i < rest ? 1 : 0); if (n) addOrbs(state.tokens[id], 'fragment', n, `sp-${now.toString(36)}-${i}`); });
  if (broken) party.forEach((id, i) => addOrbs(state.tokens[id], 'scrap', Math.max(1, Math.round(broken / party.length)), `sc-${now.toString(36)}-${i}`));
  const said: string[] = [];
  if (whole.length) {
    if (party.length === 1) { const t = state.tokens[party[0]]; for (const i of whole) { addHistory(state, i, `Taken by ${t.name}`); if (addToInventory(t, i)) state.arsenal = { ...(state.arsenal ?? { staged: [] }), staged: [...(state.arsenal?.staged ?? []), i] }; audit(state, { by: 'Spoils', action: 'give', tokenId: t.id, itemId: i.id, itemName: i.name, detail: 'Worn by a beaten enemy' }); } said.push(`${whole.map((i) => i.name).join(', ')} ${whole.length === 1 ? 'is' : 'are'} yours`); }
    else {
      const rolls = [...(state.lootRolls ?? [])], open = rolls.filter((r) => r.status === 'open').length, rank = (i: Item) => ['normal', 'magic', 'rare', 'artifact', 'unique'].indexOf(i.rarity ?? 'normal'); whole.sort((a, b) => rank(b) - rank(a));
      whole.forEach((item, n) => {
        // more than can be voted on at once: the plainest things go round in turn
        if (open + n >= MAX_OPEN_ROLLS) { const t = state.tokens[party[n % party.length]]; addHistory(state, item, `Taken by ${t.name}`); addToInventory(t, item); return; }
        rolls.push({ id: `sp-${now.toString(36)}-${n + 1}`, sceneId, item, itemName: item.name, ...(item.rarity ? { rarity: item.rarity } : {}), eligible: party, choices: {}, createdAt: new Date(now).toISOString(), deadline: new Date(now + MINUTES * 60_000).toISOString(), status: 'open' } satisfies LootRoll);
      }); state.lootRolls = rolls; said.push(`${whole.length} thing${whole.length === 1 ? '' : 's'} to roll for: ${whole.slice(0, 6).map((i) => i.name).join(', ')}${whole.length > 6 ? ' …' : ''}`);
    }
  }
  if (broken) said.push(`${broken} broke in the fight (${shards} ${CURRENCIES.fragment.plural}${party.length > 1 ? ', shared' : ''}, and Scrap)`);
  return said.length ? `Spoils: ${said.join('; ')}.` : '';
}
export const gearRules = (s: Pick<GameState, 'itemRules'>) => itemRulesOf(s).enemyGear;
