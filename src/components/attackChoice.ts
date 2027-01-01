/**
 * APEX 3.2 – what a character can do to a target right now: every usable attack and attack cantrip with advantage or
 * disadvantage, cover and the walk it needs, best first. The pointer, the short right-click menu and "Again" use it.
 * A preview: the server rolls with the same rules (combatEffects.attackMods, campaign/cover).
 */
import type { SceneSnapshot } from '../server/sceneRuntime';
import type { SheetAttack, CharacterSheet } from '../game/sheet';
import type { Item } from '../game/types';
import { coverBetween } from '../campaign/cover';
import { hexAt } from '../campaign/hexScene';
import { sightRules } from '../campaign/hexVision';
import { attackMods, flanks } from '../game/combatEffects';
import { distance } from '../game/hex';
import { parseBonus, parseDamage, parseRangeFt } from '../game/sceneCombat';
import { damageRange } from '../game/potions';
import { characterLevel, planSpell, spellRangeFt } from '../game/sceneActions';
import { supportive } from '../game/spellEffects';
import { classLevel } from '../game/abilities';
import { heavyForSmall, isMounted, lanceTrouble, weaponUse } from '../game/weaponRules';
import { parseArea } from '../campaign/hexArea';

type Fig = NonNullable<SceneSnapshot['figures']>[number];
export type Standard = { k: 'attack'; i: number } | { k: 'spell'; id: string };
export interface AttackChoice {
  key: string; what: Standard; icon: string; name: string;
  /** Usable now (in reach, or after a walk the movement left pays for). */
  ok: boolean; why?: string;
  /** Walk here first (melee). */
  walk?: { x: number; y: number; cost: number };
  edge: 'adv' | 'dis' | null; reasons: string[]; cover: 0 | 2 | 5; coverWhy: string; score: number;
  /** APEX 3.4 – “4–11 damage (avg 7.5)” */ hurt: string;
}
export const sameStandard = (a: Standard | null | undefined, b: Standard | null | undefined) => !!a && !!b && a.k === b.k && (a.k === 'attack' ? a.i === (b as { i: number }).i : a.id === (b as { id: string }).id);

const actorOf = (f: Fig) => (f.kind === 'pc' ? `pc-${f.tokenId}` : `npc-${f.id}`);
/** Advantage / disadvantage of one attack, from what everybody can see. */
export function previewEdge(snap: SceneSnapshot, me: { actor: string; x: number; y: number; party: boolean }, f: Fig, o: { melee: boolean; rangeFt?: number; heavy?: boolean; awkward?: string | null }): { edge: 'adv' | 'dis' | null; reasons: string[]; distanceFt: number } {
  const map = snap.scene!.map, at = (p: { x: number; y: number }) => hexAt(map, p), here = at(me), there = at(f);
  const figures = snap.figures ?? [];
  const effects: Record<string, never[]> = {};
  for (const x of figures) effects[actorOf(x)] = (x.effects ?? []).map((e) => ({ mods: {}, ...e })) as never[];
  for (const [id, s] of Object.entries(snap.self ?? {})) effects[`pc-${id}`] = s.effects.map((e) => ({ mods: {}, ...e })) as never[];
  const party = (x: Fig) => x.kind === 'pc' || x.side === 'ally';
  const up = figures.filter((x) => x.condition !== 'down' && actorOf(x) !== me.actor && x !== f);
  const out = (x: Fig) => (x.effects ?? []).some((e) => e.mods?.incapacitated);
  const distanceFt = distance(here, there) * 5;
  const m = attackMods({ sceneEffects: { s: effects } } as never, 's', {
    attacker: me.actor, target: actorOf(f), melee: o.melee, distanceFt, heavy: o.heavy, awkward: o.awkward,
    longRange: !!o.rangeFt && distanceFt > o.rangeFt,
    hostileAdjacent: [...up, f].some((x) => party(x) !== me.party && !out(x) && distance(at(x), here) <= 1),
    flanking: o.melee && distanceFt <= 5 && up.some((x) => party(x) === me.party && !out(x) && flanks(here, there, at(x))),
  });
  return { edge: m.mode === 'normal' ? null : m.mode, reasons: m.reasons.map((r) => r.replace(/^[+−] /, '')), distanceFt };
}

export interface ChoiceInput {
  snapshot: SceneSnapshot; tokenId: string; pos: { x: number; y: number }; attacks: SheetAttack[]; sheet: CharacterSheet | null;
  token?: { inventory: Item[]; equipment?: never } | null;
  /** Cheapest free hex in reach of the target, if the movement left pays for it. */
  approach: (reachFt: number) => { x: number; y: number; cost: number } | null;
}
export function attackChoices(i: ChoiceInput, f: Fig): AttackChoice[] {
  const map = i.snapshot.scene?.map;
  if (!map?.hex) return [];
  const actor = `pc-${i.tokenId}`, sight = sightRules(map), myAlt = (i.snapshot.movement?.tokenId === i.tokenId ? i.snapshot.movement : i.snapshot.pcMovement?.[i.tokenId])?.alt ?? 0;
  const others = (i.snapshot.figures ?? []).filter((o) => o !== f && o.condition !== 'down' && !(o.kind === 'pc' && o.tokenId === i.tokenId)).map((o) => ({ x: o.x, y: o.y, z: o.alt ?? 0, name: o.name }));
  const judge = (from: { x: number; y: number }, melee: boolean, rangeFt: number | undefined, heavy: boolean, awkward: string | null = null) => {
    const e = previewEdge(i.snapshot, { actor, ...from, party: true }, f, { melee, rangeFt, heavy, awkward });
    const c = coverBetween(map, from, { x: f.x, y: f.y, z: f.alt ?? 0 }, others);
    return { ...e, cover: c.ac, coverWhy: c.why };
  };
  const chance = (bonus: number, cover: number, edge: AttackChoice['edge']) => { const p = Math.max(0.05, Math.min(0.95, (21 + bonus - 14 - cover) / 20)); return edge === 'adv' ? 1 - (1 - p) ** 2 : edge === 'dis' ? p * p : p; };
  const list: AttackChoice[] = [];
  const add = (key: string, what: Standard, icon: string, name: string, bonus: number, avg: number, r: { reachFt: number; rangeFt?: number; longRangeFt?: number }, heavy = false, hurt = '', awkward: string | null = null) => {
    const far = distance(hexAt(map, i.pos), hexAt(map, f)) * 5, max = r.longRangeFt ?? r.rangeFt ?? r.reachFt;
    const seen = far <= 5 || sight.line(hexAt(map, i.pos), hexAt(map, f), { a: myAlt / 5, b: (f.alt ?? 0) / 5 });
    let walk: AttackChoice['walk'], ok = far <= max && seen, why = ok ? undefined : far > max ? `${far} ft away` : 'no line of sight';
    if (!ok && !r.rangeFt) { const w = i.approach(r.reachFt); if (w) { walk = w; ok = true; why = undefined; } else why = 'too far to walk up'; }
    const j = judge(walk ?? i.pos, !r.rangeFt, r.rangeFt, heavy, awkward);
    list.push({ key, what, icon, name, ok, why, walk, edge: j.edge, reasons: j.reasons, cover: j.cover, coverWhy: j.coverWhy, hurt, score: (ok ? 100 : 0) + chance(bonus, j.cover, j.edge) * avg - (walk ? 0.5 : 0) });
  };
  i.attacks.forEach((a, index) => {
    const r = parseRangeFt(`${a.range} ${a.notes}`), d = parseDamage(a.damage);
    const itemId = (a as { itemId?: string }).itemId;
    const heavy = !!i.token && heavyForSmall(weaponUse(i.token, itemId, a.name), i.sheet);
    const off = /-other$/.test(a.id); // the other weapon set: possible, but not what one means by "attack"
    add(`a${index}`, { k: 'attack', i: index }, /\(throw\)/i.test(a.name) ? '🎯' : r.rangeFt ? '🏹' : '🗡️', a.name.replace(' (equipped)', ''), parseBonus(a.bonus) ?? 0, d ? (d.count * (d.sides + 1)) / 2 + d.mod - (off ? 3 : 0) : 1, r, heavy, damageRange(a.damage), lanceTrouble(i.token ? weaponUse(i.token, itemId, a.name) : null, isMounted(i.token as never), distance(hexAt(i.snapshot.scene!.map!, i.pos), hexAt(i.snapshot.scene!.map!, f)) * 5));
  });
  if (!i.sheet?.wildShape) for (const s of i.sheet?.spells ?? []) {
    if (s.level !== 0 || supportive(s) || parseArea(`${s.range} ${s.description}`) || !/spell attack|saving throw|\bdamage\b/i.test(s.description)) continue;
    const plan = planSpell(i.sheet!, s.id, 0, characterLevel(i.sheet!)), text = 'error' in plan ? '' : plan.damage ?? '';
    const dice = /(\d{1,2})d(\d{1,3})/.exec(text || s.description);
    const rangeFt = spellRangeFt(s.range) ?? 5, touch = rangeFt <= 5;
    add(`s${s.id}`, { k: 'spell', id: s.id }, '✨', s.name, 5, dice ? (Number(dice[1]) * (Number(dice[2]) + 1)) / 2 : 2, touch ? { reachFt: 5 } : { reachFt: 5, rangeFt }, false, damageRange(text));
    // a saving throw instead of an attack roll: advantage, disadvantage and cover of the attack do not matter
    if (!/spell attack/i.test(s.description)) Object.assign(list[list.length - 1], { edge: null, reasons: ['saving throw'], cover: 0, coverWhy: '' });
  }
  return list.sort((a, b) => b.score - a.score);
}

/** APEX 3.9 – would this attack be a Sneak Attack? (null: this character or weapon has none.) The server decides by the same rule. */
export interface SneakView { dice: string; ok: boolean; why: string }
export function sneakView(i: Pick<ChoiceInput, 'snapshot' | 'tokenId' | 'attacks' | 'sheet' | 'token'> & { used: boolean }, f: Fig, c: Pick<AttackChoice, 'what' | 'edge' | 'reasons'>): SneakView | null {
  const rogue = i.sheet && !i.sheet.wildShape && i.sheet.abilities.some((x) => /sneak attack/i.test(x.name)) ? classLevel(i.sheet, 'rogue') : null, map = i.snapshot.scene?.map; if (!rogue || c.what.k !== 'attack' || !map?.hex) return null;
  const a = i.attacks[c.what.i], r = parseRangeFt(`${a.range} ${a.notes}`), dice = `${Math.ceil(rogue / 2)}d6`;
  if (!r.rangeFt && !/finesse|dagger|rapier|shortsword|scimitar|whip/i.test(`${a.name} ${a.notes}`)) return null;
  if (i.used) return { dice, ok: false, why: 'used this turn' }; if (c.edge === 'dis') return { dice, ok: false, why: 'you have disadvantage' };
  if (c.edge === 'adv') return { dice, ok: true, why: c.reasons[0] ?? 'advantage' };
  const at = hexAt(map, f), ally = (i.snapshot.figures ?? []).find((x) => x !== f && (x.kind === 'pc' ? x.tokenId !== i.tokenId && !i.snapshot.dying?.[x.tokenId ?? ''] : x.side === 'ally' && x.condition !== 'down') && !(x.effects ?? []).some((e) => e.mods?.incapacitated) && distance(hexAt(map, x), at) <= 1);
  return ally ? { dice, ok: true, why: `${ally.name} stands next to it` } : { dice, ok: false, why: 'needs advantage or an ally next to the target' };
}

/** "+" / "−" with the reasons, for the pointer and the menu. */
export const edgeText = (c: Pick<AttackChoice, 'edge' | 'reasons' | 'cover'>) => [c.edge === 'adv' ? 'advantage' : c.edge === 'dis' ? 'disadvantage' : '', c.edge ? c.reasons.join(', ') : '', c.cover ? `cover +${c.cover} AC` : ''].filter(Boolean);

const KEY = (tokenId: string) => `apex.standard.${tokenId}`;
export function loadStandard(tokenId: string): Standard | null { try { const v = JSON.parse(localStorage.getItem(KEY(tokenId)) ?? 'null') as Standard | null; return v && (v.k === 'attack' ? Number.isInteger(v.i) : typeof v.id === 'string') ? v : null; } catch { return null; } }
export function saveStandard(tokenId: string, s: Standard | null) { try { if (s) localStorage.setItem(KEY(tokenId), JSON.stringify(s)); else localStorage.removeItem(KEY(tokenId)); } catch { /* private mode */ } }
