/**
 * APEX 2.9 – reaction settings per character (like Baldur's Gate 3): for every reaction the player chooses whether
 * it is used automatically, asked for, or never offered – for reactions that cost a spell slot also "ask only while
 * I have a slot" and "ask only while I have more than one slot". The server leaves out the offers a character does
 * not want; the player's client answers "automatic" offers on its own.
 */
export const REACTION_KINDS = ['shield', 'barbs', 'barbsSave', 'counter', 'uncanny', 'smite', 'opportunity', 'ready'] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];
export const REACTION_MODES = ['ask', 'auto', 'never', 'askIfSlot', 'askIf2Slots'] as const;
export type ReactionMode = (typeof REACTION_MODES)[number];
/** APEX 4.5 – a rule with check marks: asked or used by itself, only when it is worth it, only while a slot stays back. */
export interface ReactionRule { mode: 'ask' | 'auto' | 'never'; turns?: boolean; keep?: boolean }
export type ReactionPrefs = Partial<Record<ReactionKind, ReactionMode | ReactionRule>>;

export const REACTION_LABEL: Record<ReactionKind, string> = { shield: 'Shield', barbs: 'Silvery Barbs – one of us is hit', barbsSave: 'Silvery Barbs – an enemy makes its save', counter: 'Counterspell', uncanny: 'Uncanny Dodge', smite: 'Divine Smite – after a melee hit (no reaction needed)', opportunity: 'Opportunity attack', ready: 'Readied action' };
export const REACTION_ICON: Record<ReactionKind, string> = { shield: '🛡', barbs: '✨', barbsSave: '✨', counter: '🚫', uncanny: '🤸', smite: '☀', opportunity: '⚡', ready: '⏳' };
/** What “only when it is worth it” means for a reaction; undefined: there is nothing to weigh. */
export const WORTH_LABEL: Partial<Record<ReactionKind, string>> = { shield: 'Only when it turns the hit into a miss', barbs: 'Only when the new roll will more likely miss', barbsSave: 'Only when the new roll will more likely fail' };
const SPELLS: ReactionKind[] = ['shield', 'counter', 'barbs', 'barbsSave', 'smite'];
export const costsSlot = (k: ReactionKind) => SPELLS.includes(k);
/** Which modes make sense for a reaction (slot conditions only for spells). */
export const modesFor = (k: ReactionKind): ReactionMode[] => (costsSlot(k) ? [...REACTION_MODES] : k === 'ready' ? ['ask', 'auto'] : ['ask', 'auto', 'never']);

/** The rule behind a stored setting (older settings are plain words). */
export const ruleOf = (prefs: ReactionPrefs | undefined, k: ReactionKind): ReactionRule => {
  const m = prefs?.[k] ?? 'ask';
  return typeof m === 'object' ? m : m === 'askIf2Slots' ? { mode: 'ask', keep: true } : m === 'askIfSlot' ? { mode: 'ask' } : { mode: m };
};
/**
 * What happens with an offer: 'skip' (not offered at all), 'ask' or 'auto'. `slots`: spell slots of 1st level or
 * higher the character has left (for slot-based reactions); `worth`: whether it would (likely) change the outcome.
 */
export function offerFor(prefs: ReactionPrefs | undefined, k: ReactionKind, slots = 0, worth = true): 'skip' | 'ask' | 'auto' {
  if (prefs?.[k] === 'askIfSlot' && slots < 1) return 'skip';
  const r = ruleOf(prefs, k);
  if (r.mode === 'never' || (r.keep && slots < 2) || (r.turns && !worth)) return 'skip';
  return r.mode;
}
export function parseReactionPref(kind: unknown, mode: unknown): { kind: ReactionKind; mode: ReactionMode | ReactionRule } | null {
  if (!(REACTION_KINDS as readonly unknown[]).includes(kind)) return null;
  const k = kind as ReactionKind;
  if (mode && typeof mode === 'object') {
    const r = mode as Record<string, unknown>;
    if (!['ask', 'auto', 'never'].includes(r.mode as string) || !modesFor(k).includes(r.mode as ReactionMode)) return null;
    return { kind: k, mode: { mode: r.mode as ReactionRule['mode'], ...(r.turns === true && WORTH_LABEL[k] ? { turns: true } : {}), ...(r.keep === true && costsSlot(k) ? { keep: true } : {}) } };
  }
  return modesFor(k).includes(mode as ReactionMode) ? { kind: k, mode: mode as ReactionMode } : null;
}
