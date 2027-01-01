/**
 * APEX 4.6 – who waits in the Obelisk. The band of a place (living.ts) is no longer the whole fight: people with names and
 * classes stand among them – a paladin who smites, archers nobody sees, a druid, a champion – and all of it is measured to
 * the heroes who really go in: their Armour Class, their hit points and what they deal in a round, gear included. Pure, same
 * seed → same fight; server/obelisk.ts places it.
 */
import { findBlock, statBlock, type StatBlock } from './bestiary.js';
import { crXp, rate } from './encounters.js';
import { withClass, classedId, FOLK, type NpcClass } from './npcClasses.js';
import { obeliskFoes, obeliskLiving, tierLevel, tierPlan } from './obelisk.js';
import type { LivingEntry, LivingProposal } from './living.js';

/** What a hero can take and deal. `hit`: attack bonus, `dpr`: damage a round if everything hits. */
export interface HeroRead { level: number; ac: number; hp: number; hit: number; dpr: number; attacks: number }
export type NamedRole = 'champion' | 'paladin' | 'sniper' | 'druid' | 'caster' | 'priest';
export interface MusterEntry extends LivingEntry { /** somebody with a name */ as?: { name: string; role: NamedRole }; /** waits unseen */ hide?: boolean }
export interface Muster extends LivingProposal { entries: MusterEntry[]; /** on top of every attack roll: named / others */ edge: { named: number; troop: number }; /** share of the party's hit points a plain exchange of blows would cost */ pressure: number }

/** A hero of this level as the rules expect one: decent armour, no magic. */
export const plainHero = (L: number): HeroRead => ({ level: L, ac: Math.round(15 + Math.min(20, L) / 5), hp: Math.round(10 + (L - 1) * 7.5), hit: Math.round(5 + L / 2.6), dpr: Math.round(6 + L * 2.7), attacks: L >= 11 ? 3 : L >= 5 ? 2 : 1 });
const worth = (h: HeroRead) => h.hp * h.dpr * 1.08 ** (h.ac - 15) * 1.05 ** (h.hit - 5);
/**
 * APEX 4.7 – how much of a hero's strength above the tier the Obelisk answers: nothing on the first three tiers (whoever is strong
 * may enjoy it), then more from tier to tier, never more than three quarters (4.8: it draws tighter from tier 4 on).
 */
export const answered = (tier: number) => Math.max(0, Math.min(0.72, (tier - 3) / 38));
const between2 = (a: number, b: number, k: number) => a + (b - a) * k;
/** The hero a tier is measured to: on the first eight the one who comes, however weak; later the one the tier expects. */
export const yardstick = (h: HeroRead, tier: number): HeroRead => {
  const p = plainHero(tierLevel(tier)), k = worth(h) > worth(p) ? answered(tier) : Math.max(0, Math.min(1, (12 - tier) / 4)); if (!k) return p;
  return { level: Math.round(between2(p.level, h.level, k)), ac: Math.round(between2(p.ac, h.ac, k)), hp: Math.round(between2(p.hp, h.hp, k)), hit: Math.round(between2(p.hit, h.hit, k)), dpr: Math.round(between2(p.dpr, h.dpr, k)), attacks: worth(h) > worth(p) ? h.attacks : p.attacks };
};

const roll = (d: string) => { let n = 0; for (const x of d.matchAll(/(\d+)d(\d+)/g)) n += (Number(x[1]) * (Number(x[2]) + 1)) / 2; const f = /(?:^|[^d\d])([+-]\s*\d+)\s*$/.exec(d); return n + (f ? Number(f[1].replace(/\s/g, '')) : 0); };
const chance = (bonus: number, ac: number) => Math.max(0.05, Math.min(0.95, (21 + bonus - ac) / 20));
const DPR = [2, 3, 5, 8, 14, 20, 26, 32, 38, 44, 50, 56, 62, 68, 74, 80, 86, 92, 98, 104, 110, 116, 122, 130];
const crStep = (cr: string) => (cr === '0' ? 0 : cr === '1/8' ? 1 : cr === '1/4' ? 2 : cr === '1/2' ? 3 : Math.min(23, 3 + Number(cr)));
/** Damage a foe does in a round against this Armour Class. Spells and areas ask for saves: armour does not help. */
export function threat(b: StatBlock, ac: number, edge = 0, plus = 0): number {
  const best = Math.max(0, ...b.attacks.map((a) => chance(a.bonus + edge, ac) * (roll(a.damage) + plus))) * Math.max(1, b.multiattack ?? 1), t = b.talent;
  const more = (t?.sneak ? t.sneak * 3.5 * 0.65 * chance((b.attacks[0]?.bonus ?? 4) + edge, ac) : 0) + (t?.smite ? 7 * chance((b.attacks[0]?.bonus ?? 5) + edge, ac) : 0);
  const magic = t?.slots.length && t.spells.length && t.cls !== 'paladin' && t.cls !== 'ranger' ? DPR[crStep(b.cr)] * 0.45 : b.areas?.length ? DPR[crStep(b.cr)] * 0.35 : 0;
  return Math.max(best + more, magic);
}
/**
 * The share of the party's hit points a fight costs when everybody just stands and trades blows: the foes fall one after the
 * other (no blow fells two), those still standing go on striking. wantedPressure below is the one
 * number to turn when trials are too hard or too easy.
 */
export function pressure(foes: StatBlock[], heroes: HeroRead[], edge: { named: number; troop: number } = { named: 0, troop: 0 }, named: ReadonlySet<StatBlock> = new Set()): number {
  const ac = heroes.reduce((n, h) => n + h.ac, 0) / heroes.length, hp = heroes.reduce((n, h) => n + h.hp, 0), hit = heroes.reduce((n, h) => n + h.hit, 0) / heroes.length, dpr = heroes.reduce((n, h) => n + h.dpr, 0), blows = heroes.reduce((n, h) => n + h.attacks, 0);
  // what they wear counts: good things on people of rank, a little on the others (enemyGear.ts); and the way to them is under fire
  let t = 0.6, cost = 0; const line = foes.map((b) => { const own = named.has(b), c = chance(hit, b.ac + (own ? 1 : 0)), dealt = threat(b, ac, (own ? edge.named : edge.troop) + (own ? 1 : 0), own ? 2.5 : 0.5); return { need: Math.max(1 / blows / c, (b.hp * (own ? 1.2 : 1.05)) / Math.max(1, dpr * c)), dealt }; }).sort((a, b) => b.dealt / b.need - a.dealt / a.need);
  for (const f of line) { t += f.need; cost += f.dealt * Math.max(0.5, t - 0.5) * 0.7; } // the way to each other, and somebody always waits for room
  return cost / Math.max(1, hp);
}

/** Names of its own making, and what the people say of them. */
const FIRST = ['Aldric', 'Brenna', 'Corvath', 'Dessa', 'Eskil', 'Fenna', 'Gorrim', 'Hesket', 'Irja', 'Jorund', 'Kessia', 'Lothar', 'Maelis', 'Nyx', 'Oswin', 'Petra', 'Quillon', 'Ragna', 'Sorrel', 'Tamsin', 'Ulfar', 'Veska', 'Wystan', 'Ysolde', 'Zarek', 'Morwen', 'Hald', 'Ciriath', 'Orla', 'Thessaly'];
const TITLE: Record<NamedRole, string[]> = {
  champion: ['the Unbowed', 'Twice-Buried', 'of the Red Ring', 'the Wall-Breaker', 'who counts to nine'], paladin: ['the Oathbound', 'of the Ninth Bell', 'the Last Sermon', 'the Unforgiving Light', 'Hammer of Dawn'],
  sniper: ['the Unseen', 'One-Breath', 'of the Long Silence', 'the Grey Feather', 'who never misses twice'], druid: ['Rootmother', 'of the Wet Moss', 'the Thornspeaker', 'Storm-in-Leaves', 'the Old Green'],
  caster: ['the Ash-Tongue', 'of the Broken Star', 'Seven-Candles', 'the Cold Lamp', 'the Unwritten'], priest: ['the Bone-Mender', 'of the Black Font', 'the Kind Knife', 'Bell-Ringer', 'the Patient'],
};
const CLS: Record<NamedRole, NpcClass[]> = { champion: ['fighter', 'barbarian', 'monk'], paladin: ['paladin'], sniper: ['ranger', 'rogue'], druid: ['druid'], caster: ['wizard', 'sorcerer', 'warlock'], priest: ['cleric', 'bard'] };
/** The order in which they join. A lone hero of the first levels meets one of them. */
const ORDER: NamedRole[][] = [['paladin', 'caster', 'sniper', 'druid', 'champion', 'sniper', 'priest'], ['caster', 'paladin', 'sniper', 'druid', 'sniper', 'champion', 'priest'], ['druid', 'champion', 'sniper', 'priest', 'paladin', 'sniper', 'caster'], ['sniper', 'druid', 'champion', 'caster', 'paladin', 'sniper', 'priest'], ['priest', 'sniper', 'caster', 'champion', 'paladin', 'druid', 'sniper'], ['champion', 'caster', 'sniper', 'druid', 'paladin', 'priest', 'sniper']];
/** People of rank: none on the first four tiers, then one, two, three … */
export const namedFor = (tier: number, members: number) => (tier < 5 ? 0 : Math.min(7, (tier < 13 ? 1 : tier < 30 ? 2 : tier < 70 ? 3 : 4) + Math.floor((members - 1) * 0.8)));
export const crowdFor = (tier: number, members: number) => Math.min(18, (tier < 5 ? 3 : tier < 13 ? 5 : tier < 30 ? 8 : 11) + (members - 1) * (tier < 5 ? 2 : 3));
/**
 * What a trial should cost, as a share of the party's hit points when everybody just trades blows. One line from bottom to top,
 * without the saw teeth of 4.6: tiers 1 to 3 are an exercise, from the fourth on it pulls (4.8), tier 30 is a real fight, tier 100 asks
 * for everything.
 */
export const wantedPressure = (tier: number): number => (tier < 3 ? 0.2 : 0.1 + 0.48 * (Math.min(150, tier) / 150) ** 0.22 + Math.min(0.09, Math.max(0, tier - 3) * 0.009));

export function muster(tier: number, party: HeroRead[], seed: number, all: StatBlock[]): Muster {
  const n = Math.max(1, party.length), heroes = (party.length ? party : [plainHero(tierLevel(tier))]).map((h) => yardstick(h, tier)), L = Math.max(1, Math.min(20, Math.round(heroes.reduce((x, h) => x + h.level, 0) / n)));
  let s = (seed ^ 0x3c6ef372) >>> 0 || 1; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; for (let i = 0; i < 3; i++) r(); const pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length) % l.length];
  // the land, what happens there and its people: as the tier says, among those who suit the heroes' level
  const place = obeliskLiving(tier < 13 ? tier : Math.max(tier, Math.min(150, Math.round(1 + ((L - 1) * 149) / 24))), n, seed, all), blocks = obeliskFoes(all), of = (id: string) => findBlock(blocks, id) ?? statBlock({ enemyLibrary: all }, id);
  const want = wantedPressure(tier), ac = heroes.reduce((x, h) => x + h.ac, 0) / n;
  // blades that know good armour: an ordinary blow should land four times in ten
  const typical = 3 + Math.round(L * 0.35), edge = Math.max(0, Math.min(6, Math.round(ac - 13 - typical))), edges = { named: edge, troop: Math.ceil(edge * 0.6) };
  const folkBase = place.entries.map((e) => classedId(e.templateId)?.base ?? e.templateId), own = FOLK.filter(([b]) => folkBase.includes(b)), folk = own.length ? own : [pick(FOLK), pick(FOLK)];
  const order = pick(ORDER), used = new Set<string>();
  const nameOf = (role: NamedRole) => { let x = ''; for (let i = 0; i < 20; i++) { x = pick(FIRST); if (!used.has(x)) break; } used.add(x); return `${x} ${pick(TITLE[role])}`; };
  const person = (role: NamedRole, level: number, boss: boolean): { b: StatBlock; role: NamedRole } => {
    const options = CLS[role], kin = folkBase.filter((b) => /humanoid|undead/i.test(of(b)?.type ?? '')), home = folk.find(([, l]) => options.some((c) => l.includes(c))) ?? (kin.length && r() < 0.6 ? [pick(kin), options] as [string, NpcClass[]] : undefined) ?? pick(FOLK.filter(([, l]) => options.some((c) => l.includes(c)))), base = of(home?.[0] ?? 'bandit') ?? of('bandit')!, fits = options.filter((c) => home?.[1].includes(c));
    return { b: withClass(base, pick(fits.length ? fits : options), Math.max(1, Math.min(20, level)), boss ? 'nb' : undefined), role };
  };
  // nobody shoots from hiding before tier 12: one learns the place first
  const folks = order.filter((x) => tier >= 12 || x !== 'sniper').slice(0, namedFor(tier, n)); let drop = 0; const crowd = crowdFor(tier, n);
  const seeds = folks.map(() => s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
  const cast = (level: number, count: number) => folks.slice(0, count).map((role, i) => { s = seeds[i]; return person(role, level - (i ? 1 : 0), i === 0 && level >= 3); });
  // the foot soldiers of the band: the weaker half of its people, so that there is a crowd
  const line = [...new Map(place.entries.map((e) => [e.templateId, e])).values()].map((e) => ({ e, b: of(e.templateId) })).filter((x): x is { e: LivingEntry; b: StatBlock } => !!x.b).sort((a, b) => crXp(a.b.cr) - crXp(b.b.cr)), foot = line.slice(0, Math.max(1, Math.ceil(line.length * 0.6)));
  let level = Math.max(1, L - (n < 2 ? 1 : 0)), people = cast(level, folks.length), troops: Array<{ e: LivingEntry; b: StatBlock }> = [];
  const load = () => pressure([...people.map((p) => p.b), ...troops.map((t) => t.b)], heroes, edges, new Set(people.map((p) => p.b)));
  // the people with names first: weaker, then fewer, until they leave room for a band
  const share = L >= 8 ? 0.55 : 0.64;
  // fewer and stronger is better than many who are nobody: first a little weaker, then two of them, then weaker still, then one
  for (const [low, few] of [[Math.ceil(L * 0.55), 0], [Math.ceil(L * 0.55), 2], [Math.min(2, L), 2], [Math.min(2, L), 1], [1, 1]] as const) while (load() > want * share && (level > low || (few && folks.length - drop > few))) { if (few && folks.length - drop > few) drop++; else level--; people = cast(level, folks.length - drop); }
  if (load() > want * (tier < 13 ? 0.85 : 1.3)) people = []; // too much for these heroes: a small band, nobody of rank
  // whoever serves people of rank: the plain ones of their folk, when the beasts of the place are too big for a crowd
  const least = tier < 3 ? 1 : tier < 5 ? 2 : tier < 13 ? 3 + (n - 1) : 4 + Math.floor(L / 6) + (n - 1), cheap = [...new Set([...people.map((p) => classedId(p.b.id)?.base ?? ''), ...(tier < 13 ? ['giant-rat', 'kobold', 'cultist', 'bandit'] : ['bandit', 'goblin', 'skeleton'])])].map(of).filter((b): b is StatBlock => !!b && crXp(b.cr) >= 25).sort((a, b) => crXp(a.cr) - crXp(b.cr) || threat(a, ac) * a.hp - threat(b, ac) * b.hp).slice(0, tier < 13 ? 3 : 2).map((b) => ({ e: { templateId: b.id, name: b.name, cr: b.cr, xp: crXp(b.cr), role: 'troop' as const, spot: 0 }, b }));
  for (let i = 0; troops.length + people.length < crowd; i++) { const x = foot[i % foot.length], next = [...troops, x], was = troops; troops = next; if (load() > want * 1.08) { troops = was; if (i >= foot.length - 1 && !foot.some((f) => { troops = [...was, f]; const ok = load() <= want * 1.08; troops = was; return ok; })) break; if (i > 60) break; } }
  for (let i = 0; troops.length + people.length < least && i < 12; i++) { const was = troops; troops = [...troops, cheap[(i + (seed % 3)) % cheap.length]]; if (load() > want * 1.3 && was.length + people.length >= (tier < 13 ? 1 : 3)) { troops = was; break; } }
  while (tier >= 4 && load() > want * 1.45 && troops.length + people.length > 2) { if (troops.length > 1) troops = troops.slice(0, -1); else people = people.slice(0, -1); }
  // APEX 4.8 – from the fourth tier on somebody in the crowd knows a spell or two (from the eighth two of them in a larger one)
  const schools = ['sorcerer', 'cleric', 'druid', 'wizard', 'warlock', 'bard'] as const, adepts = tier < 4 ? 0 : tier < 8 || troops.length < 5 ? 1 : 2, spoken = people.filter((p) => p.b.talent?.slots.length && !['paladin', 'ranger'].includes(p.b.talent.cls)).length;
  for (let k = 0, i = troops.length - 1; k < adepts - (adepts > 1 ? 0 : spoken) && i >= 0; i--) {
    const heavy = load();
    const own0 = of(classedId(troops[i].e.templateId)?.base ?? troops[i].e.templateId), b0 = own0 && /humanoid|undead|giant/i.test(own0.type) ? own0 : tier >= 6 || troops.length > 1 ? of('cultist') : undefined; if (!b0) continue;
    for (let l = Math.max(1, Math.round(L * 0.7)); l >= 1; l--) { const b = withClass(b0, schools[(seed + k * 7 + tier) % schools.length], l), was = troops; troops = troops.map((t, j) => (j === i ? { e: { ...t.e, templateId: b.id, name: b.name, cr: b.cr, xp: crXp(b.cr) }, b } : t)); if (load() <= Math.max(want * (tier < 6 ? 1.1 : 1.25), heavy * 1.1)) { k++; break; } troops = was; }
  }
  // still too easy with a full field: the foot soldiers learn a trade, then the named grow
  for (let i = 0; tier >= 9 && i < troops.length && load() < want * 0.92; i++) { if (troops[i].b.talent?.slots.length) continue; const base = classedId(troops[i].e.templateId)?.base ?? troops[i].e.templateId, b0 = of(base); if (!b0 || !/humanoid|undead|giant/i.test(b0.type)) continue; for (let l = L; l >= 1; l--) { const b = withClass(b0, (['fighter', 'ranger', 'barbarian', 'paladin'] as const)[i % 4], l), was = troops; if (crXp(b.cr) <= crXp(troops[i].b.cr)) break; troops = troops.map((t, j) => (j === i ? { e: { ...t.e, templateId: b.id, name: b.name, cr: b.cr, xp: crXp(b.cr) }, b } : t)); if (load() <= want * 1.08) break; troops = was; } }
  for (let i = 0; i < 6 && tier >= 5 && people.length && load() < want * 0.92 && level < Math.min(20, L + 3); i++) { const was = people; level++; people = cast(level, folks.length - drop); if (load() > want * 1.12) { people = was; break; } }
  if (!people.length && !troops.length) troops = [cheap[seed % cheap.length]];
  const entries: MusterEntry[] = [...people.map(({ b, role }, i) => ({ templateId: b.id, name: b.name, cr: b.cr, xp: crXp(b.cr), role: (i ? 'support' : 'leader') as LivingEntry['role'], spot: i % 2, as: { name: nameOf(role), role }, ...(role === 'sniper' ? { hide: true } : {}) })), ...troops.map((t, i) => ({ ...t.e, role: 'troop' as const, spot: i % 3 === 2 ? 1 : 0 }))];
  const radius = entries.length > 9 || n > 2 ? 24 : tier < 9 ? 19 : 22, planLevel = tierPlan(tier).partyLevel;
  return { ...place, entries, radius, edge: edges, pressure: load(), rating: rate(entries.map((e) => e.xp), n, planLevel) };
}
