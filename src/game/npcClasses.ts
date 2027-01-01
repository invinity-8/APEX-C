/**
 * APEX 3.8 – enemies with a class and a level. A goblin ranger of level 4 is the goblin of the library plus what four levels
 * of ranger give: hit points, proficiency, attacks, features, spell slots. Its id says it all – `goblin--ranger-4` – so
 * nothing has to be stored; `goblin--ranger-p` follows the party (p: a little below, l: a leader, b: a boss above it).
 */
import type { AbilityKey, NpcAttack, StatBlock } from './bestiary.js';
import type { FigureLook } from './figure.js';
import { npcSpell, spellDice } from './npcSpells.js';

export const NPC_CLASSES = ['fighter', 'barbarian', 'paladin', 'ranger', 'rogue', 'monk', 'cleric', 'druid', 'bard', 'sorcerer', 'warlock', 'wizard'] as const;
export type NpcClass = (typeof NPC_CLASSES)[number];
export interface NpcTalent { cls: NpcClass; level: number; prof: number; castMod: number; dc: number; toHit: number; spells: string[]; /** slots by level, first level first */ slots: number[];
  sneak?: number; secondWind?: number; surge?: number; rage?: number; smite?: boolean; layOnHands?: number; uncanny?: boolean; evasion?: boolean; flurry?: boolean; stun?: boolean; nimble?: boolean; reckless?: boolean; inspire?: number }
interface Def { die: number; main: AbilityKey[]; cast?: AbilityKey; caster?: 'full' | 'half' | 'pact'; ac: (dex: number, lvl: number) => number; saves: AbilityKey[]; melee: [string, number, number, string]; ranged?: [string, number, number, string, number, number]; finesse?: boolean; look: Partial<FigureLook>; spells?: string; label: string; icon: string; text: string }
const heavy = (_: number, l: number) => (l >= 9 ? 19 : l >= 5 ? 18 : l >= 3 ? 17 : 16), medium = (d: number, l: number) => (l >= 5 ? 15 : 14) + Math.min(2, d), light = (d: number, l: number) => (l >= 5 ? 12 : 11) + d, robe = (d: number) => 13 + d;
export const CLASS_DEFS: Record<NpcClass, Def> = {
  fighter: { label: 'fighter', icon: '⚔', text: 'Second Wind, Action Surge, Extra Attack', die: 10, main: ['str', 'con'], ac: heavy, saves: ['str', 'con'], melee: ['Longsword', 1, 8, 'slashing'], ranged: ['Javelin', 1, 6, 'piercing', 30, 120], look: { torso: 'plate', main: 'longsword', off: 'kiteshield', hat: 'helmet', shoulders: 'plate' } },
  barbarian: { label: 'berserker', icon: '🪓', text: 'Rage, Reckless Attack, Extra Attack', die: 12, main: ['str', 'con'], ac: (d) => 10 + d + 3, saves: ['str', 'con'], melee: ['Greataxe', 1, 12, 'slashing'], ranged: ['Handaxe', 1, 6, 'slashing', 20, 60], look: { torso: 'furs', main: 'greataxe', off: 'none', hat: 'horned', shoulders: 'fur', extra: 'warpaint' } },
  paladin: { label: 'paladin', icon: '🛡', text: 'Divine Smite, Lay on Hands, Extra Attack', die: 10, main: ['str', 'cha'], cast: 'cha', caster: 'half', ac: heavy, saves: ['wis', 'cha'], melee: ['Warhammer', 1, 8, 'bludgeoning'], look: { torso: 'plate', main: 'warhammer', off: 'holy', hat: 'greathelm', shoulders: 'plate', cloak: 'cape' }, spells: 'bless shield-of-faith cure-wounds command' },
  ranger: { label: 'ranger', icon: '🏹', text: "Hunter's Mark, Extra Attack, keeps its distance", die: 10, main: ['dex', 'wis'], cast: 'wis', caster: 'half', ac: medium, saves: ['str', 'dex'], finesse: true, melee: ['Shortsword', 1, 6, 'piercing'], ranged: ['Longbow', 1, 8, 'piercing', 150, 600], look: { torso: 'leather', main: 'bow', off: 'none', hat: 'hood', back: 'quiver', cloak: 'short' }, spells: 'hunters-mark cure-wounds entangle' },
  rogue: { label: 'rogue', icon: '🗡', text: 'Sneak Attack, Cunning Action, Uncanny Dodge', die: 8, main: ['dex', 'int'], ac: light, saves: ['dex', 'int'], finesse: true, melee: ['Shortsword', 1, 6, 'piercing'], ranged: ['Shortbow', 1, 6, 'piercing', 80, 320], look: { torso: 'studded', main: 'dagger', off: 'dagger', hat: 'cowl', cloak: 'short' } },
  monk: { label: 'monk', icon: '👊', text: 'Flurry of Blows, Stunning Strike, fast on its feet', die: 8, main: ['dex', 'wis'], ac: (d) => 12 + d + 1, saves: ['str', 'dex'], finesse: true, melee: ['Quarterstaff', 1, 8, 'bludgeoning'], look: { torso: 'vest', main: 'staff', off: 'none', hat: 'headband', boots: 'wraps' } },
  cleric: { label: 'cleric', icon: '✝', text: 'Heals, blesses, calls down fire', die: 8, main: ['wis', 'con'], cast: 'wis', caster: 'full', ac: medium, saves: ['wis', 'cha'], melee: ['Mace', 1, 6, 'bludgeoning'], look: { torso: 'chain', main: 'mace', off: 'holy', hat: 'skullcap', extra: 'amulet' }, spells: 'sacred-flame toll-the-dead healing-word bless guiding-bolt bane inflict-wounds blindness spiritual-weapon hold-person spirit-guardians mass-healing-word blight flame-strike mass-cure-wounds fire-storm' },
  druid: { label: 'druid', icon: '🌿', text: 'Roots, moonlight, lightning – and mending', die: 8, main: ['wis', 'con'], cast: 'wis', caster: 'full', ac: medium, saves: ['int', 'wis'], melee: ['Quarterstaff', 1, 6, 'bludgeoning'], look: { torso: 'furs', main: 'staff', off: 'none', hat: 'antlers', extra: 'warpaint' }, spells: 'produce-flame thorn-whip entangle healing-word thunderwave ice-knife faerie-fire moonbeam hold-person call-lightning ice-storm blight mass-cure-wounds fire-storm' },
  bard: { label: 'bard', icon: '🎵', text: 'Mocks, inspires, mends, charms', die: 8, main: ['cha', 'dex'], cast: 'cha', caster: 'full', ac: light, saves: ['dex', 'cha'], finesse: true, melee: ['Rapier', 1, 8, 'piercing'], look: { torso: 'vest', main: 'lute', off: 'none', hat: 'feathercap', cloak: 'cape' }, spells: 'vicious-mockery healing-word dissonant-whispers faerie-fire thunderwave bane blindness shatter hold-person hypnotic-pattern fear greater-invisibility hold-monster mass-cure-wounds' },
  sorcerer: { label: 'sorcerer', icon: '🔥', text: 'Raw fire and lightning', die: 6, main: ['cha', 'con'], cast: 'cha', caster: 'full', ac: robe, saves: ['con', 'cha'], melee: ['Dagger', 1, 4, 'piercing'], look: { torso: 'robe', legs: 'robe', main: 'wand', off: 'orb', hat: 'circlet' }, spells: 'fire-bolt shield magic-missile chromatic-orb burning-hands scorching-ray mind-spike misty-step fireball counterspell haste ice-storm cone-of-cold disintegrate fire-storm' },
  warlock: { label: 'warlock', icon: '👁', text: 'Eldritch Blast, Hex, dark bargains', die: 8, main: ['cha', 'con'], cast: 'cha', caster: 'pact', ac: light, saves: ['wis', 'cha'], melee: ['Dagger', 1, 4, 'piercing'], look: { torso: 'cultrobe', legs: 'robe', main: 'sickle', off: 'skull', hat: 'hood' }, spells: 'eldritch-blast hex arms-of-hadar burning-hands mind-spike hold-person misty-step counterspell fear hypnotic-pattern blight hold-monster' },
  wizard: { label: 'wizard', icon: '🔮', text: 'Fireball, Counterspell, Shield', die: 6, main: ['int', 'con'], cast: 'int', caster: 'full', ac: robe, saves: ['int', 'wis'], melee: ['Quarterstaff', 1, 6, 'bludgeoning'], look: { torso: 'robe', legs: 'robe', main: 'staff', off: 'book', hat: 'wizard' }, spells: 'fire-bolt ray-of-frost shield magic-missile ray-of-sickness burning-hands misty-step web acid-arrow scorching-ray slow fireball counterspell lightning-bolt ice-storm cone-of-cold hold-monster chain-lightning finger-of-death' },
};
/** What some peoples call their casters and fighters. */
const tribal = /goblinoid|orc|gnoll|kobold|lizardfolk/i;
const CALLED: Partial<Record<NpcClass, string>> = { druid: 'shaman', cleric: 'war priest', wizard: 'spellcaster', sorcerer: 'fire-caller', warlock: 'hexer', fighter: 'warrior', bard: 'drummer', barbarian: 'berserker' };

const FULL = ['2', '3', '42', '43', '432', '433', '4331', '4332', '43331', '43332', '433321', '433321', '4333211', '4333211', '43332111', '43332111', '433321111', '433331111', '433332111', '433332211'];
export function slotsOf(kind: Def['caster'], level: number): number[] {
  if (!kind) return []; if (kind === 'full') return [...FULL[level - 1]].map(Number);
  if (kind === 'half') return level < 2 ? [] : [...FULL[Math.ceil(level / 2) - 1]].map(Number);
  const l = Math.min(5, Math.ceil(level / 2)), n = level >= 17 ? 4 : level >= 11 ? 3 : level >= 2 ? 2 : 1; return Array.from({ length: l }, (_, i) => (i === l - 1 ? n : 0));
}
const m = (n: number) => Math.floor((n - 10) / 2), profOf = (l: number) => 2 + Math.floor((l - 1) / 4);
const ID = /^([a-z0-9]+(?:-[a-z0-9]+)*)--([a-z]+)(?:-(?:(\d{1,2})(b?)|(p|l|b)))?$/;
export interface ClassedId { base: string; cls: NpcClass; level: number | 'p' | 'l' | 'b'; boss?: boolean }
export function classedId(id: string): ClassedId | null { const x = ID.exec(id); if (!x || !(NPC_CLASSES as readonly string[]).includes(x[2])) return null; return { base: x[1], cls: x[2] as NpcClass, level: x[3] ? Math.max(1, Math.min(20, Number(x[3]))) : (x[5] as 'p' | 'l' | 'b' | undefined) ?? 'p', ...(x[4] || x[5] === 'b' ? { boss: true } : {}) }; }
/** The level a rank stands for with a party of this level: followers a little below, leaders at it, bosses above. */
export const rankLevel = (l: ClassedId['level'], party: number) => (typeof l === 'number' ? l : Math.max(1, Math.min(20, l === 'b' ? party + 2 + Math.floor(party / 8) : l === 'l' ? party : Math.max(1, Math.round(party * 0.7) - (party > 3 ? 1 : 0)))));
export const concreteId = (id: string, party: number) => { const c = classedId(id); return c ? `${c.base}--${c.cls}-${rankLevel(c.level, party)}${c.boss ? 'b' : ''}` : id; };

const CR = ['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))];
const HP_AT = [6, 35, 49, 70, 85, 100, 115, 130, 145, 160, 175, 190, 205, 220, 235, 250, 265, 280, 295, 310, 325, 340, 355, 400], AC_AT = [13, 13, 13, 13, 13, 13, 13, 14, 15, 15, 15, 16, 16, 17, 17, 17, 18, 18, 18, 18, 19, 19, 19, 19], DPR_AT = [1, 3, 5, 8, 14, 20, 26, 32, 38, 44, 50, 56, 62, 68, 74, 80, 86, 92, 98, 104, 110, 116, 122, 140], HIT_AT = [3, 3, 3, 3, 3, 3, 4, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8, 8, 8, 9, 10, 10, 10, 10];
/** Challenge rating from hit points, armour, damage per round and accuracy (DMG, monster statistics by challenge rating). */
export function estimateCr(hp: number, ac: number, dpr: number, toHit: number): string {
  const step = (l: number[], v: number) => { let i = l.findIndex((x) => v <= x); if (i < 0) i = l.length - 1; return i; };
  let d = step(HP_AT, hp), o = step(DPR_AT, dpr); d += Math.trunc((ac - AC_AT[d]) / 2); o += Math.trunc((toHit - HIT_AT[o]) / 2); return CR[Math.max(0, Math.min(CR.length - 1, Math.round((Math.max(0, d) + Math.max(0, o)) / 2)))];
}
const avg = (d: string) => { const x = /^(\d+)d(\d+)([+-]\d+)?$/.exec(d); return x ? (Number(x[1]) * (Number(x[2]) + 1)) / 2 + Number(x[3] ?? 0) : 0; };
const dmg = (n: number, die: number, mod: number) => `${n}d${die}${mod ? (mod > 0 ? `+${mod}` : mod) : ''}`;

/** What a class of this level brings: spells, slots, features. */
export function talentOf(cls: NpcClass, level: number, ab: Record<AbilityKey, number>, traits: Array<{ name: string }> = []): NpcTalent {
  const D = CLASS_DEFS[cls], prof = profOf(level), castMod = D.cast ? m(ab[D.cast]) : 0, slots = slotsOf(D.caster, level), spells = (D.spells ?? '').split(' ').filter((s) => s && npcSpell(s)!.level <= slots.length);
  const t: NpcTalent = { cls, level, prof, castMod, dc: 8 + prof + castMod, toHit: prof + castMod, spells, slots,
    ...(cls === 'fighter' ? { secondWind: 1, ...(level >= 2 ? { surge: level >= 17 ? 2 : 1 } : {}) } : {}), ...(cls === 'barbarian' ? { rage: level >= 16 ? 4 : level >= 9 ? 3 : 2, ...(level >= 2 ? { reckless: true } : {}) } : {}), ...(cls === 'paladin' ? { layOnHands: level * 5, ...(level >= 2 ? { smite: true } : {}) } : {}),
    ...(cls === 'rogue' ? { sneak: Math.ceil(level / 2), ...(level >= 2 ? { nimble: true } : {}), ...(level >= 5 ? { uncanny: true } : {}), ...(level >= 7 ? { evasion: true } : {}) } : {}), ...(cls === 'monk' ? { flurry: true, ...(level >= 5 ? { stun: true } : {}), ...(level >= 7 ? { evasion: true } : {}), ...(level >= 2 ? { nimble: true } : {}) } : {}), ...(cls === 'bard' ? { inspire: Math.max(1, castMod) } : {}) };
  if (/nimble escape/i.test(traits.map((x) => x.name).join())) t.nimble = true;
  return t;
}
/** Creatures of the book that already are somebody: their numbers stay, their class comes with it. */
const BORN: Record<string, [NpcClass, number]> = { mage: ['wizard', 9], necromancer: ['wizard', 9], priest: ['cleric', 5], acolyte: ['cleric', 1], 'cult-fanatic': ['cleric', 4], 'goblin-shaman': ['druid', 3], archmage: ['wizard', 18], lich: ['wizard', 18], 'night-hag': ['warlock', 7], 'green-hag': ['druid', 3], 'sea-hag': ['druid', 3], 'ogre-mage': ['sorcerer', 7], 'cult-leader': ['warlock', 6], witch: ['warlock', 4], 'orc-bloodcaller': ['druid', 3], druid: ['druid', 4], 'bard-npc': ['bard', 3], veteran: ['fighter', 5], knight: ['paladin', 5], gladiator: ['fighter', 7], berserker: ['barbarian', 3], assassin: ['rogue', 9], scout: ['ranger', 2], 'hobgoblin-captain': ['fighter', 5], 'goblin-boss': ['fighter', 2], 'orc-chief': ['fighter', 6], 'watch-captain': ['fighter', 4], 'bandit-captain': ['rogue', 4], 'gnoll-packlord': ['barbarian', 3], spy: ['rogue', 3] };
export function born(b: StatBlock): StatBlock {
  const x = BORN[b.id]; if (!x || b.talent) return b; const t = talentOf(x[0], x[1], b.abilities, b.traits), D = CLASS_DEFS[x[0]], names = new Set(t.spells.map((s) => npcSpell(s)!.name.toLowerCase()));
  return { ...b, talent: t, /* missiles never miss: the spell does that, not an attack roll */ attacks: b.attacks.filter((a, _i, l) => l.length < 2 || !/magic missile/i.test(a.name)), areas: b.areas?.filter((a) => !names.has(a.name.toLowerCase())), traits: [...b.traits, { name: `${D.label[0].toUpperCase()}${D.label.slice(1)} ${x[1]}`, text: `${D.text}.${t.spells.length ? ` Spell save DC ${t.dc}, spell attack +${t.toHit}. Knows: ${t.spells.map((s) => npcSpell(s)!.name).join(', ')}.` : ''}` }] };
}

const made = new WeakMap<StatBlock, Map<string, StatBlock>>();
/** A creature of the library with a class. */
export function withClass(b: StatBlock, cls: NpcClass, level: number, rank?: 'p' | 'l' | 'b' | 'nb'): StatBlock {
  const key = `${cls}-${level}-${rank ?? ''}`, have = made.get(b)?.get(key); if (have) return have;
  const boss = rank === 'b' || rank === 'nb', D = CLASS_DEFS[cls], prof = profOf(level), ab = { ...b.abilities }; const want = level >= 12 ? 20 : level >= 8 ? 18 : level >= 4 ? 17 : 15;
  ab[D.main[0]] = Math.max(ab[D.main[0]], want); ab[D.main[1]] = Math.max(ab[D.main[1]], Math.min(16, 12 + Math.floor(level / 4))); if (D.main[0] !== 'dex') ab.dex = Math.max(ab.dex, 12); ab.con = Math.max(ab.con, level >= 5 ? 14 : 12);
  const hit = m(D.finesse ? ab.dex : ab.str), castMod = D.cast ? m(ab[D.cast]) : 0, big = /large|huge|gargantuan/i.test(b.size) ? 2 : 1;
  const hp = Math.round(b.hp * 0.7) + Math.round(level * (D.die / 2 + 0.5 + m(ab.con))) + (boss ? level * 6 : 0), ac = Math.max(b.ac, D.ac(m(ab.dex), level));
  const multi = cls === 'fighter' ? (level >= 20 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1) : ['barbarian', 'paladin', 'ranger', 'monk'].includes(cls) && level >= 5 ? 2 : 1;
  const attacks: NpcAttack[] = [{ name: D.melee[0], kind: 'melee', bonus: prof + hit, damage: dmg(D.melee[1] * big, D.melee[2], hit), damageType: D.melee[3], reachFt: b.attacks[0]?.kind === 'melee' ? b.attacks[0].reachFt : 5 }];
  if (D.ranged) attacks.push({ name: D.ranged[0], kind: 'ranged', bonus: prof + (D.ranged[0].endsWith('bow') ? m(ab.dex) : hit), damage: dmg(D.ranged[1] * big, D.ranged[2], D.ranged[0].endsWith('bow') ? m(ab.dex) : hit), damageType: D.ranged[3], reachFt: 5, rangeFt: D.ranged[4], longRangeFt: D.ranged[5] }); if (cls === 'ranger') attacks.reverse();
  // natural weapons the class does not replace stay (a bite, a breath)
  for (const a of b.attacks) if (/bite|claw|tail|horn|gore|slam|tusk/i.test(a.name) && attacks.length < 4) attacks.push({ ...a, bonus: Math.max(a.bonus, prof + hit) });
  const t = talentOf(cls, level, ab, b.traits), hitDie = dmg(1, 6, hit);
  const slots = t.slots, top = slots.length, spells = t.spells;
  // damage per round over three rounds, areas counted for two targets
  const weapon = avg(attacks[0].damage) * multi + (t.sneak ?? 0) * 3.5 + (cls === 'barbarian' ? 2 * multi : 0) + (t.flurry ? avg(hitDie) : 0) + (cls === 'ranger' ? 3.5 * multi : 0) + (t.surge ? (avg(attacks[0].damage) * multi) / 3 : 0) + (t.smite ? 3 : 0);
  const casts = spells.map((s) => npcSpell(s)!).filter((s) => s.dice && s.kind !== 'heal' && s.cost === 'action').map((s) => { const slot = s.level && slots.length ? Math.max(s.level, D.caster === 'pact' ? top : s.level) : 0, x = spellDice(s, slot, level, castMod); return { s, v: avg(x.damage) * x.shots * (s.kind === 'area' ? 2 * 0.75 : s.kind === 'missiles' ? 1 : 0.65), n: s.level ? slots[slot - 1] ?? 0 : 99 }; }).sort((x, y) => y.v - x.v);
  let left = 3, sum = 0; for (const c of casts) { const n = Math.min(left, c.n); sum += c.v * n; left -= n; if (!left) break; }
  const cr = estimateCr(hp, ac, Math.max(weapon * 0.9, sum / 3), Math.max(attacks[0].bonus, D.cast ? t.toHit : 0));
  const word = tribal.test(b.type) ? CALLED[cls] ?? D.label : D.label, plain = b.name.replace(/ \(.*\)$/, ''), name = /^(bandit|thug|commoner|guard|cultist|villager|soldier|noble)$/i.test(plain) ? `${plain} ${word}` : `${plain} ${word}`;
  const out: StatBlock = { ...b, id: `${b.id}--${cls}-${rank === 'nb' ? `${level}b` : rank ?? level}`, name, ...(boss ? { elite: true } : {}), type: b.type, ac, acNote: undefined, hp, hitDice: `${level}d${D.die}`, speedFt: b.speedFt + (cls === 'monk' || (cls === 'barbarian' && level >= 5) ? 10 : 0), abilities: ab,
    saves: { ...(b.saves ?? {}), ...Object.fromEntries(D.saves.map((s) => [s, m(ab[s]) + prof])) }, cr, attacks, multiattack: multi, areas: b.areas, buffs: cls === 'bard' ? [{ name: 'Bardic Inspiration', radiusFt: 30, toHit: 2, uses: t.inspire, cost: 'bonus' }] : b.buffs,
    traits: [...b.traits.filter((x) => !/spellcasting/i.test(x.name)), { name: `${D.label[0].toUpperCase()}${D.label.slice(1)} ${level}`, text: `${D.text}.${spells.length ? ` Spell save DC ${t.dc}, spell attack +${t.toHit}. Slots: ${slots.map((n, i) => (n ? `${n}× level ${i + 1}` : '')).filter(Boolean).join(', ') || 'none'}. Knows: ${spells.map((s) => npcSpell(s)!.name).join(', ')}.` : ''}` }], source: 'APEX', talent: t, ...(b.look ? { look: { ...b.look, ...D.look } } : {}) };
  const store = made.get(b) ?? new Map<string, StatBlock>(); made.set(b, store); store.set(key, out); return out;
}
/** Peoples and the classes one meets among them (library and random bands). */
export const FOLK: Array<[string, NpcClass[]]> = [
  ['goblin', ['ranger', 'rogue', 'druid', 'fighter', 'warlock']], ['hobgoblin', ['fighter', 'paladin', 'wizard', 'cleric', 'ranger']], ['bugbear', ['barbarian', 'rogue', 'fighter']], ['orc', ['barbarian', 'fighter', 'druid', 'cleric', 'ranger']], ['kobold', ['rogue', 'sorcerer', 'ranger']], ['gnoll', ['barbarian', 'ranger', 'warlock']],
  ['lizardfolk', ['druid', 'barbarian', 'ranger']], ['drow', ['rogue', 'wizard', 'cleric', 'warlock', 'fighter']], ['bandit', ['rogue', 'fighter', 'ranger', 'sorcerer', 'bard']], ['thug', ['fighter', 'barbarian', 'monk']], ['guard', ['fighter', 'paladin', 'cleric', 'wizard']], ['cultist', ['warlock', 'cleric', 'sorcerer', 'rogue']], ['skeleton', ['fighter', 'ranger', 'wizard']], ['ogre', ['barbarian', 'fighter']],
];
export const CLASSED: string[] = FOLK.flatMap(([b, l]) => l.flatMap((c) => ['p', 'l', 'b'].map((r) => `${b}--${c}-${r}`)));
