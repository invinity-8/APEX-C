/**
 * APEX 3.4 – equipment counts EVERYWHERE. The stored sheet stays the imported baseline; whatever rolls dice reads
 * `gearSheet`: the same sheet with ability scores, saves, skills, passive Perception, spell numbers and the hit point
 * maximum as the worn gear makes them. NEVER save it – it is for reading only.
 *
 * Also here: Energy Shield (what is left of it) and the powers of unique items.
 */
import { activeSlots, deriveStats, equipmentOf, type Ability } from './equipment.js';
import { POWER_CAPS, modifier, type Element, type ModPower } from './items/modifiers.js';
import { applyDamage as reduce } from './items/resistance.js';
import { DEFAULT_ITEM_RULES, type ItemRules } from './items/rules.js';
import { artifactDef, type ArtifactDef } from './items/artifacts.js';
import { uniqueDef, type UniquePowers } from './items/uniques.js';
import type { CharacterSheet, SheetSkill } from './sheet.js';
import { activeEncounter } from './sceneTurns.js';
import type { GameState, Item, Token } from './types.js';
import { newEntryId } from './sheet.js';
import { itemSpell } from './sceneActions.js';
import { withSrdMechanics } from './srdSpellMechanics.js';

export type GearToken = Pick<Token, 'inventory' | 'equipment' | 'armorWornAt'>;
const SKILL_ABILITY: Record<string, Ability> = { athletics: 'str', acrobatics: 'dex', 'sleight of hand': 'dex', stealth: 'dex', arcana: 'int', history: 'int', investigation: 'int', nature: 'int', religion: 'int', 'animal handling': 'wis', insight: 'wis', medicine: 'wis', perception: 'wis', survival: 'wis', deception: 'cha', intimidation: 'cha', performance: 'cha', persuasion: 'cha' };
const ABILITIES: Array<[Ability, RegExp, string]> = [['str', /^str/i, 'Strength'], ['dex', /^dex/i, 'Dexterity'], ['con', /^con/i, 'Constitution'], ['int', /^int/i, 'Intelligence'], ['wis', /^wis/i, 'Wisdom'], ['cha', /^cha/i, 'Charisma']];
const num = (s: string | undefined) => { const m = /([+-−]?\s*\d{1,2})/.exec(s ?? ''); return m ? Number(m[1].replace(/\s/g, '').replace('−', '-')) : null; };
const sg = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/** Extra maximum hit points from worn items. */
export const hpBonusOf = (sheet: CharacterSheet, token: GearToken | undefined, rules: ItemRules = DEFAULT_ITEM_RULES): number => (token?.equipment && !sheet.wildShape ? deriveStats(sheet, token, rules).bonuses.maxHp.value : 0);

export function gearSheet(sheet: CharacterSheet, token: GearToken | undefined, rules: ItemRules = DEFAULT_ITEM_RULES): CharacterSheet {
  if (!token?.equipment || sheet.wildShape) return sheet;
  const d = deriveStats(sheet, token, rules), b = d.bonuses;
  const gain = Object.fromEntries(ABILITIES.map(([a]) => { const s = d.abilityScores[a]; return [a, s ? Math.floor((s.value - 10) / 2) - Math.floor((s.base - 10) / 2) : 0]; })) as Record<Ability, number>;
  const any = Object.values(gain).some(Boolean) || b.maxHp.value || Object.values(b.saves).some((x) => x?.value) || Object.values(b.skills).some((x) => x.value) || Object.values(d.abilityScores).some((s) => s?.bonus);
  if (!any) return sheet;
  const lift = (rows: SheetSkill[], by: (name: string) => number): SheetSkill[] => rows.map((r) => { const n = by(r.name.trim().toLowerCase()), v = num(r.value); return n && v !== null ? { ...r, value: sg(v + n) } : r; });
  const skillBy = (name: string) => (gain[SKILL_ABILITY[name]] ?? 0) + (Object.entries(b.skills).find(([k]) => k.toLowerCase() === name)?.[1].value ?? 0);
  const saveBy = (name: string) => { const a = ABILITIES.find(([, re]) => re.test(name)); return a ? gain[a[0]] + (b.saves[a[0]]?.value ?? 0) : 0; };
  const mods = d.abilityMods, skills = lift(sheet.skills, skillBy), saves = lift(sheet.saves, saveBy);
  // a bonus on something the sheet does not list: the ability modifier plus the bonus
  for (const [k, l] of Object.entries(b.skills)) if (l.value && !skills.some((s) => s.name.trim().toLowerCase() === k.toLowerCase())) skills.push({ id: newEntryId('g'), name: k, value: sg((mods[SKILL_ABILITY[k.toLowerCase()]] ?? 0) + l.value) } as SheetSkill);
  for (const [a, , label] of ABILITIES) { const l = b.saves[a]; if (l?.value && !saves.some((s) => s.name.toLowerCase().startsWith(label.slice(0, 3).toLowerCase()))) saves.push({ id: newEntryId('g'), name: label, value: sg((mods[a] ?? 0) + l.value) } as SheetSkill); }
  const caster = ABILITIES.find(([, re]) => re.test((sheet.spellcasting.find((x) => /ability/i.test(x.label))?.value ?? '').trim()))?.[0];
  const passive = skillBy('perception');
  return {
    ...sheet, skills, saves,
    attributes: sheet.attributes.map((x) => { const a = ABILITIES.find(([, re]) => re.test(x.name.trim()))?.[0], s = a && d.abilityScores[a]; return s && s.bonus ? { ...x, value: String(s.value), modifier: sg(Math.floor((s.value - 10) / 2)) } : x; }),
    combat: sheet.combat.map((c) => (passive && /passive (wisdom \()?perception/i.test(c.label) && num(c.value) !== null ? { ...c, value: String(num(c.value)! + passive) } : c)),
    spellcasting: caster && gain[caster] ? sheet.spellcasting.map((x) => (/spell attack|save dc/i.test(x.label) && num(x.value) !== null ? { ...x, value: /dc/i.test(x.label) ? String(num(x.value)! + gain[caster]) : sg(num(x.value)! + gain[caster]) } : x)) : sheet.spellcasting,
    hitPoints: sheet.hitPoints && b.maxHp.value ? { ...sheet.hitPoints, max: sheet.hitPoints.max + b.maxHp.value } : sheet.hitPoints,
  };
}

// ---------------------------------------------------------------- damage a character takes

const ELEMENT = /\b(fire|cold|lightning|poison|necrotic|radiant)\b/i;
/** Damage after the item resistances of its element. */
export function resisted(sheet: CharacterSheet, token: GearToken | undefined, amount: number, type: string | undefined, rules: ItemRules = DEFAULT_ITEM_RULES): number {
  const el = ELEMENT.exec(type ?? '')?.[1].toLowerCase() as Element | undefined;
  if (!token?.equipment || sheet.wildShape) return amount;
  // APEX 4.1 – Endurance: 2 points = 1 % off every plain blow
  if (!el) { const e = /bludgeoning|piercing|slashing/i.test(type ?? '') ? powersOf(token).endurance ?? 0 : 0; return e ? Math.max(Math.min(1, amount), amount - Math.round((amount * e) / 200)) : amount; }
  const left = reduce({ amount, apexPoints: deriveStats(sheet, token, rules).bonuses.resistances[el].value }).final;
  return powersOf(token).half?.includes(el) ? Math.floor(left / 2) : left;
}

/** What an Energy Shield has lost: it returns when that fight is over (outside a fight after a minute). */
export interface ShieldLoss { n: number; fight: string; at: number }
export const RECHARGE_MS = 60_000;
export function shieldOf(state: Pick<GameState, 'sceneShield' | 'sceneEncounters'>, sceneId: string, tokenId: string, max: number, now = Date.now()): { value: number; max: number } {
  const lost = state.sceneShield?.[sceneId]?.[tokenId], fight = activeEncounter(state, sceneId)?.id ?? '';
  const n = lost && lost.fight === fight && (fight || now - lost.at < RECHARGE_MS) ? lost.n : 0;
  return { value: Math.max(0, max - n), max };
}
/** Mutates: the shield takes `n` more. */
export function hurtShield(state: GameState, sceneId: string, tokenId: string, n: number, max: number, now = Date.now()) {
  const left = shieldOf(state, sceneId, tokenId, max, now).value;
  state.sceneShield = { ...(state.sceneShield ?? {}), [sceneId]: { ...(state.sceneShield?.[sceneId] ?? {}), [tokenId]: { n: Math.max(0, max - left + Math.min(left, n)), fight: activeEncounter(state, sceneId)?.id ?? '', at: now } } };
}
export const shieldMax = (sheet: CharacterSheet, token: GearToken | undefined, rules: ItemRules = DEFAULT_ITEM_RULES) => (token?.equipment && !sheet.wildShape ? deriveStats(sheet, token, rules).energyShield.value : 0);

// ---------------------------------------------------------------- unique powers

/** The powers of the worn uniques; a weapon's own powers count only for blows with that weapon (`itemId`). */
export function powersOf(token: Pick<Token, 'inventory' | 'equipment'> | undefined, itemId?: string): UniquePowers & { names: string[] } {
  const out: UniquePowers & { names: string[] } = { names: [] };
  if (!token?.equipment) return out;
  const eq = equipmentOf(token), seen = new Set<string>(), rolled = new Map<ModPower, number>();
  for (const s of activeSlots(eq)) {
    const item: Item | undefined = token.inventory.find((i) => i.id === eq.slots[s]);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    if (item.identified !== false) for (const m of item.mods ?? []) { const d = modifier(m.modId); if (d?.effect.type === 'power' && (!d.local || item.id === itemId)) rolled.set(d.effect.power, (rolled.get(d.effect.power) ?? 0) + m.value); }
    if (!item.uniqueId) continue;
    const p = uniqueDef(item.uniqueId)?.powers;
    if (!p) continue;
    out.names.push(item.name);
    const { hitDice, critFrom, lifeOnHit, toll, weak, half, setAbility: _set, critDice, thrownDice, returns, ...always } = p;
    if (half) out.half = [...(out.half ?? []), ...half];
    if (weak) out.weak = [...(out.weak ?? []), ...weak];
    if (item.equip?.kind !== 'weapon' || item.id === itemId) {
      if (hitDice) out.hitDice = [...(out.hitDice ?? []), ...hitDice];
      if (critDice) out.critDice = critDice;
      if (thrownDice) out.thrownDice = thrownDice;
      if (returns) out.returns = true;
      if (critFrom) out.critFrom = Math.min(out.critFrom ?? 20, critFrom);
      if (toll) out.toll = (out.toll ?? 0) + toll;
      if (lifeOnHit) out.lifeOnHit = (out.lifeOnHit ?? 0) + lifeOnHit;
    }
    for (const [k, v] of Object.entries(always) as Array<[keyof typeof always, never]>) (out as unknown as Record<string, unknown>)[k] = typeof v === 'number' ? ((out[k] as number | undefined) ?? 0) + (v as number) : v;
  }
  // rolled modifiers are capped among themselves, uniques come on top
  for (const [k, v] of rolled) out[k] = (out[k] ?? 0) + Math.min(v, POWER_CAPS[k]);
  return out;
}

// ---------------------------------------------------------------- APEX 4.1: attack speed and mana

/** Attack speed at which every turn has one light extra blow. */
export const SWIFT_AT = 100;
export const MANA_PER_SLOT = 60;
/** Extra spell slots (levels) that worn mana gives and that are not used up since the last long rest. */
export function manaSlots(token: (Pick<Token, 'inventory' | 'equipment'> & { manaUsed?: number[] }) | undefined): { level: number; used: boolean }[] {
  const n = Math.floor((powersOf(token).mana ?? 0) / MANA_PER_SLOT); return Array.from({ length: n }, (_, i) => ({ level: i + 1, used: !!token?.manaUsed?.includes(i + 1) }));
}
/** The spell inside a worn artifact and its charges. */
export function castsOf(token: Pick<Token, 'inventory' | 'equipment'> | undefined): Array<{ item: Item; def: ArtifactDef; left: number; max: number }> {
  if (!token?.equipment) return []; const eq = equipmentOf(token), on = new Set(activeSlots(eq).map((s) => eq.slots[s]));
  return token.inventory.flatMap((item) => { const def = on.has(item.id) && item.identified !== false ? artifactDef(item.uniqueId) : undefined, max = def?.casts?.charges ?? (def?.slotBack ? 1 : 0); return def && max ? [{ item, def, max, left: Math.max(0, max - (item.used ?? 0)) }] : []; });
}
/** The sheet with the spells of worn artifacts, for the bar and the map. NEVER save it. */
export function withItemSpells(sheet: CharacterSheet, token: Pick<Token, 'inventory' | 'equipment'> | undefined): CharacterSheet {
  const own = castsOf(token).flatMap(({ item, def, left }) => (def.casts ? [{ ...withSrdMechanics(itemSpell(`item-${item.id}`, def.casts.spell, def.casts.level)), prepared: left > 0, notes: `From ${item.name}: ${left} charge${left === 1 ? '' : 's'} left.` }] : [])); return own.length ? { ...sheet, spells: [...sheet.spells, ...own] } : sheet;
}
