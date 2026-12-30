/**
 * Rarity and balance rules (APEX 0.6). Defaults live here; the GM can override them per campaign through
 * `GameState.itemRules` (validated, bounded) – see docs/game/ITEMIZATION_BALANCE.md.
 */
export type Rarity = 'normal' | 'magic' | 'rare' | 'unique' | 'artifact';
/** Rarities that carry rolled modifiers (or none). */
export type RollRarity = 'normal' | 'magic' | 'rare';
/** Unique is reserved for a later release: it cannot be generated or created yet. */
export const GENERATABLE_RARITIES: Rarity[] = ['normal', 'magic', 'rare'];

/** 2: weapon suffixes (of Ruin, of Alacrity on weapons) so rare weapons can reach 3–4 modifiers. */
/** 3 (APEX 0.7): low-impact situational and cosmetic flavour modifiers. */
/** 5 (APEX 3.4): Energy Shield (Warded). */
/** 6 (APEX 3.6): finer tiers, T1 = best; modifiers the fight applies by itself. */
/** 4 (APEX 1.0): attribute bonuses on all worn slots (+1 at ilvl 10, +2 at ilvl 24), Hale tier 4, March tier 2. */
/** 7 (APEX 4.1): endurance, attack speed, mana, spider climb, darkvision; resistances and skills are no longer most of what is rolled. */
export const MODIFIER_VERSION = 7;
export const MAX_ITEM_LEVEL = 30;

export interface AffixRule {
  min: number;
  max: number;
  maxPrefixes: number;
  maxSuffixes: number;
}
export const AFFIX_RULES: Record<RollRarity, AffixRule> = {
  normal: { min: 0, max: 0, maxPrefixes: 0, maxSuffixes: 0 },
  magic: { min: 1, max: 2, maxPrefixes: 1, maxSuffixes: 1 },
  rare: { min: 3, max: 4, maxPrefixes: 2, maxSuffixes: 2 },
};

/** Bounded-accuracy caps for everything equipment modifiers can add (totals across all equipped items). */
export interface ItemRules {
  /** Effective resistance points (100 = 50 % reduction). The GM may lower it, never raise it above 100. */
  resistanceCap: number;
  /** Attack-roll bonus from modifiers on ONE weapon. */
  toHitCap: number;
  /** Armour Class from all equipped modifiers. */
  acCap: number;
  /** Saving-throw bonus from modifiers, per ability. */
  saveCap: number;
  /** Skill bonus from modifiers, per skill. */
  skillCap: number;
  initiativeCap: number;
  maxHpCap: number;
  /** Walking speed bonus in feet (character sheet speed only – never map movement points). */
  speedCap: number;
  /** Flat bonus damage per weapon hit from modifiers (all elements together). */
  flatDamageCap: number;
  /** APEX 0.7 – additional families: spell attack, spell save DC, per-ability score, thorns (sum of all items). */
  spellAttackCap: number;
  spellDcCap: number;
  abilityCap: number;
  thornsCap: number;
  /** Economy: Arcane Fragments needed for one Seal of Revelation (APEX 4.5; an Orb of Renewal comes from the rune table). */
  fragmentsPerSeal: number;
  /** APEX 0.7 – Arcane Transmutation: fragments per random Orb and the relative weights of the outcomes. */
  fragmentsPerRandomOrb: number;
  transmuteWeightRenewal: number;
  transmuteWeightAugment: number;
  transmuteWeightAscension: number;
  /** Carrying: 0 = SRD standard (capacity STR × 15 lb, no slowdown), 1 = SRD variant (×5 / ×10 lb: −10 / −20 ft),
   *  2 = APEX (default since 1.0): above 50 % / 75 % of capacity speed −25 % / −50 %. */
  /** APEX 3.6 – enemies wear things: 0 = no, 1 = as intended, 2 = generous. */
  enemyGear: number;
}

export const DEFAULT_ITEM_RULES: ItemRules = {
  resistanceCap: 100,
  toHitCap: 2,
  acCap: 1,
  saveCap: 2,
  skillCap: 2,
  initiativeCap: 2,
  maxHpCap: 20,
  speedCap: 10,
  flatDamageCap: 6,
  spellAttackCap: 1,
  spellDcCap: 1,
  abilityCap: 2,
  thornsCap: 4,
  fragmentsPerSeal: 5,
  fragmentsPerRandomOrb: 10,
  transmuteWeightRenewal: 65,
  transmuteWeightAugment: 30,
  transmuteWeightAscension: 5,
  enemyGear: 1,
};

/** Hard limits the GM's overrides must stay within (validation). */
export const ITEM_RULE_LIMITS: Record<keyof ItemRules, [number, number]> = {
  resistanceCap: [0, 100],
  toHitCap: [0, 3],
  acCap: [0, 3],
  saveCap: [0, 3],
  skillCap: [0, 5],
  initiativeCap: [0, 5],
  maxHpCap: [0, 60],
  speedCap: [0, 30],
  flatDamageCap: [0, 12],
  spellAttackCap: [0, 2],
  spellDcCap: [0, 1],
  abilityCap: [0, 4],
  thornsCap: [0, 8],
  fragmentsPerSeal: [2, 100],
  fragmentsPerRandomOrb: [2, 100],
  transmuteWeightRenewal: [0, 1000],
  transmuteWeightAugment: [0, 1000],
  transmuteWeightAscension: [0, 1000],
  enemyGear: [0, 2],
};

export function itemRulesOf(state: { itemRules?: Partial<ItemRules> }): ItemRules {
  const out = { ...DEFAULT_ITEM_RULES };
  for (const k of Object.keys(out) as Array<keyof ItemRules>) {
    const v = state.itemRules?.[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(ITEM_RULE_LIMITS[k][0], Math.min(ITEM_RULE_LIMITS[k][1], Math.round(v)));
  }
  return out;
}

export const RARITY_LABEL: Record<Rarity, string> = { normal: 'Normal', magic: 'Magic', rare: 'Rare', unique: 'Legendary', artifact: 'Artifact' };
