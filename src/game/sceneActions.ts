/**
 * Turn economy, reactions and spells on battle maps (D&D 5e 2014 / SRD 5.1) – pure rules shared by the server and
 * the UI.
 *
 *  - Every creature in initiative has, per own turn: one ACTION, one BONUS ACTION, its movement, and one REACTION
 *    that refreshes at the start of its own turn. Budgets are stored per turn serial, so a new turn is always
 *    fresh and an old budget can never be reused.
 *  - Standard actions: Attack (Extra Attack → several attacks per Attack action), Cast a Spell, Dash (movement
 *    doubled this turn), Disengage (no opportunity attacks against you this turn), Dodge, Help, Hide, Ready,
 *    Search, Use an Object. Outside initiative nothing is limited (free play).
 *  - Opportunity attacks: when a creature leaves the reach of a hostile creature without Disengage, the hostile may
 *    use its reaction to make one melee attack. APEX offers it as a prompt to whoever controls the reactor (the GM
 *    for enemies and allies, the player for their character) – nothing happens automatically.
 *  - Spells: a known spell (cantrip, or prepared), cast with a slot of its level or higher (upcasting); the slot is
 *    spent on the server. Attack-roll spells roll against AC; saving-throw spells roll the damage and show the DC
 *    – the GM applies the result.
 */
import type { GameState, SceneEncounter } from './types.js';
import type { CharacterSheet, SheetSpell } from './sheet.js';
import { SLOT_RE } from './resources.js';
import { addEffect } from './combatEffects.js';
import { withSrdMechanics } from './srdSpellMechanics.js';

export type StandardAction = 'dash' | 'disengage' | 'dodge' | 'help' | 'hide' | 'ready' | 'search' | 'useObject';
export const STANDARD_ACTIONS: Array<{ id: StandardAction; label: string; text: string }> = [
  { id: 'dash', label: 'Dash', text: 'Extra movement equal to your speed this turn.' },
  { id: 'disengage', label: 'Disengage', text: 'Your movement does not provoke opportunity attacks this turn.' },
  { id: 'dodge', label: 'Dodge', text: 'Until your next turn, attacks against you have disadvantage (if you can see the attacker) and you have advantage on Dex saves.' },
  { id: 'help', label: 'Help', text: 'An ally gains advantage on its next ability check or attack against a creature within 5 ft of you.' },
  { id: 'hide', label: 'Hide', text: 'Make a Dexterity (Stealth) check – the GM decides.' },
  { id: 'ready', label: 'Ready', text: 'Prepare an action with a trigger; it uses your reaction when it happens.' },
  { id: 'search', label: 'Search', text: 'Make a Wisdom (Perception) or Intelligence (Investigation) check.' },
  { id: 'useObject', label: 'Use an object', text: 'Interact with a second object, drink a potion …' },
];

/** What one creature has used in the current turn (valid only while `serial` equals the encounter turn serial). */
export interface TurnBudget {
  serial: number;
  /** APEX 4.0 – got up from the ground this turn (half the speed is gone) */
  stood?: boolean;
  action?: boolean;
  bonus?: boolean;
  /** The action was the Attack action; `attacks` counts its attacks (Extra Attack). */
  attackAction?: boolean;
  attacks?: number;
  dash?: boolean;
  disengage?: boolean;
  dodge?: boolean;
  /** Last standard action, for the log and the UI. */
  last?: string;
  /** Feet moved this turn (NPCs; characters use the scene movement ledger). */
  moved?: number;
  /** Sneak Attack used this turn. */
  sneak?: boolean;
  /** Action Surge used this turn (one extra action). */
  surged?: boolean;
  /** APEX 4.7 – actions in hand besides the usual one (Action Surge before the first is spent) */
  extra?: number;
  /** APEX 4.7 – an Attack action was finished this turn, whatever came after it (the off hand may follow) */
  struck?: boolean;
  /** APEX 1.6 – the extra action of Haste was used (one weapon attack, Dash, Disengage, Hide or Use an Object). */
  hasted?: boolean;
  /** APEX 3.0 – the free object interaction of the turn (pick up or draw one thing). */
  interact?: boolean;
  /** APEX 4.1 – quick things done this turn (pick up, open, hand over, change weapons or gear): two are free. */
  interacts?: number;
  /** APEX 4.8 – the luck of this turn is rolled: one more weapon attack (Attack Speed), a spell up to this level without a slot (Spellslinging) */
  luck?: boolean;
  quick?: boolean;
  slung?: number;
  /** APEX 3.1 – a weapon with Loading was shot in this Attack action. */
  loaded?: boolean;
  /** APEX 3.0 – feet given back this turn (a move was taken back). */
  refund?: number;
}

/** Participant id of a character / NPC in the encounter. */
export const pcActor = (tokenId: string) => `pc-${tokenId}`;
export const npcActor = (npcId: string) => `npc-${npcId}`;

export function budgetOf(e: (Pick<SceneEncounter, 'economy' | 'turnSerial'> & Partial<Pick<SceneEncounter, 'opened' | 'round'>>) | null, actor: string): TurnBudget {
  const serial = e?.turnSerial ?? 0;
  const b = e?.economy?.[actor];
  if (b && b.serial === serial) return b;
  // APEX 3.3: the strike that opened the fight was this creature's action of the first round
  return e?.opened === actor && e.round === 1 ? { serial, action: true, attackAction: true, attacks: 1, last: 'opening strike' } : { serial };
}
export const reactionUsed = (e: Pick<SceneEncounter, 'reactions'> | null, actor: string) => !!e?.reactions?.[actor];
/**
 * Who may act right now: the creature whose turn it is. Characters that follow each other directly in the order
 * act TOGETHER (a block, e.g. enemy · Sinna · Aster · enemy): each ends its own part, the block ends when all are done.
 */
export function blockOf(e: Pick<SceneEncounter, 'participants' | 'turnIndex'> | null): string[] {
  if (!e) return [];
  const first = e.participants[e.turnIndex];
  if (!first) return [];
  if (!first.tokenId) return [first.id];
  const out: string[] = [];
  for (let i = e.turnIndex; i < e.participants.length && e.participants[i].tokenId; i++) out.push(e.participants[i].id);
  return out;
}
export const activeActors = (e: Pick<SceneEncounter, 'participants' | 'turnIndex' | 'blockDone'> | null) => blockOf(e).filter((id) => !e?.blockDone?.includes(id));
export const isActiveActor = (e: Pick<SceneEncounter, 'participants' | 'turnIndex' | 'blockDone'> | null, actor: string) => activeActors(e).includes(actor);

/** Number of attacks one Attack action allows, from the sheet's features (Extra Attack, Fighter 11/20). */
export function attacksPerAction(sheet: Pick<CharacterSheet, 'abilities' | 'details'> | null): number {
  if (!sheet) return 1;
  const names = sheet.abilities.map((a) => `${a.name} ${a.text.slice(0, 120)}`.toLowerCase());
  const fighter = sheet.details.map((d) => `${d.label} ${d.value}`.toLowerCase()).join(' ');
  const lvl = /fighter\s*(\d{1,2})/.exec(fighter)?.[1];
  if (lvl && Number(lvl) >= 20) return 4;
  if (lvl && Number(lvl) >= 11) return 3;
  if (names.some((n) => /extra attack/.test(n))) return /three times|\(3\)|attack three/.test(names.join(' ')) ? 3 : 2;
  return 1;
}

type Result = { ok: true; state: GameState; message?: string } | { ok: false; error: string };
const clone = (s: GameState) => structuredClone(s);

/** Mutates `e` – call on a cloned state. */
export function spend(e: SceneEncounter, actor: string, change: Partial<Omit<TurnBudget, 'serial'>>) {
  const b = { ...budgetOf(e, actor), ...change };
  e.economy = { ...(e.economy ?? {}), [actor]: b };
}

/**
 * Checks (and with `apply` spends) one use of the action economy. `gm` may act out of turn (table authority), but
 * the budget is still recorded so everyone sees what was used.
 */
export const INTERACTIONS = 2;
export const interactionsLeft = (b: Pick<TurnBudget, 'interacts' | 'interact'>) => Math.max(0, INTERACTIONS - (b.interacts ?? (b.interact ? 1 : 0)));
/** One quick thing, if the turn still has one. */
export function useInteraction(e: SceneEncounter, actor: string): boolean { const b = budgetOf(e, actor); if (!interactionsLeft(b)) return false; spend(e, actor, { interacts: (b.interacts ?? (b.interact ? 1 : 0)) + 1 }); return true; }
/** APEX 4.7 – actions still to be spent; an Attack action with blows left counts as begun, not as one of these. */
export const actionsLeft = (b: TurnBudget): number => (b.action ? 0 : 1) + (b.extra ?? 0);
/** No action is left for anything but the blows of the Attack action that has begun. */
export const actionSpent = (b: TurnBudget): boolean => actionsLeft(b) < 1;
/** The next of several actions begins: a new Attack action has all its blows again. */
const nextAction = { attackAction: false, attacks: 0, loaded: false };
/** Action Surge: one more action. Before the first is spent there are two; afterwards the spent one is free again. */
export function surge(e: SceneEncounter, actor: string) { const b = budgetOf(e, actor); spend(e, actor, b.action ? { action: false, ...nextAction, ...(b.attackAction ? { struck: true } : {}), surged: true } : { extra: (b.extra ?? 0) + 1, surged: true }); }

export function useEconomy(e: SceneEncounter | null, actor: string, kind: 'action' | 'bonus' | 'attack' | 'reaction', opts: { gm: boolean; attacksAllowed?: number; /** Hasted and this use is allowed for the Haste action. */ haste?: boolean }): string | null {
  if (!e) return null; // no initiative: free play
  const active = isActiveActor(e, actor);
  if (kind === 'reaction') {
    if (reactionUsed(e, actor)) return 'The reaction was already used this round.';
    e.reactions = { ...(e.reactions ?? {}), [actor]: e.turnSerial ?? 0 };
    return null;
  }
  // only the active creature acts – the GM too (the GM can still adjust hit points, positions and the order)
  if (!active) return 'Wait for your turn – only the creature whose turn it is can act.';
  const b = budgetOf(e, actor);
  if (kind === 'bonus') {
    if (b.bonus) return 'The bonus action was already used this turn.';
    spend(e, actor, { bonus: true });
    return null;
  }
  if (kind === 'attack') {
    const allowed = Math.max(1, opts.attacksAllowed ?? 1);
    if (b.action) {
      const spent = !b.attackAction || (b.attacks ?? 0) >= allowed;
      // Attack Speed: one more blow, whatever the action was
      if (spent && b.quick) { spend(e, actor, { quick: false, last: 'attack (Attack Speed)' }); return null; }
      if (spent && b.extra) { spend(e, actor, { ...nextAction, attackAction: true, attacks: 1, extra: b.extra - 1, last: 'attack', ...(b.attackAction ? { struck: true } : {}) }); return null; }
      // Haste: one more weapon attack (only one, even with Extra Attack)
      if (spent && opts.haste && !b.hasted) { spend(e, actor, { hasted: true, last: 'attack (Haste)' }); return null; }
      if (!b.attackAction) return 'The action was already used this turn.';
      if ((b.attacks ?? 0) >= allowed) return allowed > 1 ? `All ${allowed} attacks of the Attack action are used.` : 'The attack was already made this turn.';
    }
    spend(e, actor, { action: true, attackAction: b.action ? b.attackAction : true, attacks: (b.attackAction ? b.attacks ?? 0 : 0) + 1, last: 'attack' });
    return null;
  }
  if (b.action && b.extra) { spend(e, actor, { extra: b.extra - 1, ...((b.attackAction && (b.attacks ?? 0) >= Math.max(1, opts.attacksAllowed ?? 1)) ? { struck: true } : {}) }); return null; }
  if (b.action) {
    if (opts.haste && !b.hasted) { spend(e, actor, { hasted: true }); return null; }
    return 'The action was already used this turn.';
  }
  spend(e, actor, { action: true });
  return null;
}

/** Standard actions the extra action of Haste may be used for (5e: Attack – one weapon attack –, Dash, Disengage, Hide, Use an Object). */
export const HASTE_ACTIONS = new Set(['dash', 'disengage', 'hide', 'useObject']);

/** A standard action (Dash, Disengage, Dodge …): uses the action (or the bonus action, e.g. Cunning Action). */
export function takeStandardAction(prev: GameState, sceneId: string, actor: string, name: string, act: StandardAction, viaBonus: boolean, gm: boolean, hasted = false): Result {
  const state = clone(prev);
  const e = state.sceneEncounters?.[sceneId];
  if (!e || e.status !== 'active') return { ok: false, error: 'Actions are tracked while initiative runs.' };
  const err = useEconomy(e, actor, viaBonus ? 'bonus' : 'action', { gm, haste: hasted && !viaBonus && HASTE_ACTIONS.has(act) });
  if (err) return { ok: false, error: err };
  spend(e, actor, { last: act, ...(act === 'dash' ? { dash: true } : act === 'disengage' ? { disengage: true } : act === 'dodge' ? { dodge: true } : {}) });
  // Dodge: attacks against it have disadvantage until the start of its next turn
  if (act === 'dodge') addEffect(state, sceneId, actor, { id: `fx-dodge-${e.turnSerial ?? 0}`, name: 'Dodging', key: 'dodge', mods: { attacked: 'dis' }, untilStartOf: actor });
  e.version++;
  const label = STANDARD_ACTIONS.find((a) => a.id === act)?.label ?? act;
  return { ok: true, state, message: `${name} takes the ${label} ${viaBonus ? 'bonus action' : 'action'}.` };
}

// ---------------------------------------------------------------- opportunity attacks

export interface ReactionOffer {
  id: string;
  /** opportunity attack, Shield against a hit (pending hit id in `hitId`), or a readied action whose trigger happened. */
  /** APEX 3.8 – `counter`: an enemy casts, Counterspell could break it (pending cast in `hitId`). */
  kind: 'opportunity' | 'shield' | 'ready' | 'counter' | /** APEX 4.5 – against a pending hit (`hitId`) or a save that was made */ 'barbs' | 'barbsSave' | 'uncanny' | /** APEX 4.7 – a melee hit of a paladin: a slot turns it into a Divine Smite (costs no reaction) */ 'smite';
  crit?: boolean;
  /** APEX 4.5 – the roll in question, whether the reaction would (likely) change it, the chance in percent, who is hit */
  roll?: { total: number; against: number };
  worth?: boolean;
  chance?: number;
  victim?: string;
  /** Readied action: what would be done. */
  what?: string;
  trigger?: string;
  /** Readied move of a player: where to – the GM confirms it (only the GM may place a figure out of turn). */
  to?: { x: number; y: number };
  hitId?: string;
  /** Who may react: an NPC (GM decides) or a character (its player decides; the GM may too). */
  reactor: { kind: 'pc' | 'npc'; id: string; name: string };
  target: { kind: 'pc' | 'npc'; id: string; name: string };
  turnSerial: number;
  at: string;
  /** Where the target was when it left the reach (the attack happens there). */
  from: { x: number; y: number };
  /** The interrupted move that continues after the decision. */
  moveId?: string;
}

/** `z`: absolute height in feet (ground level × 5 + altitude), APEX 1.9. */
export interface Figure { kind: 'pc' | 'npc'; id: string; name: string; side: 'party' | 'enemy'; x: number; y: number; z?: number; reachFt: number; down?: boolean }

/**
 * Hostiles whose reach the mover leaves: within reach at the start, out of reach at the destination. `dist` returns
 * feet between two points. (Reach is checked at start and end of the move; a path that only brushes past a
 * creature is not tracked – the GM can still call for it.)
 */
export function opportunityOffers(mover: Figure, to: { x: number; y: number }, others: Figure[], dist: (a: { x: number; y: number }, b: { x: number; y: number }) => number, e: SceneEncounter | null, makeId: () => string, now: string): ReactionOffer[] {
  if (!e || e.status !== 'active') return [];
  const moverActor = mover.kind === 'pc' ? pcActor(mover.id) : npcActor(mover.id);
  if (budgetOf(e, moverActor).disengage) return [];
  const out: ReactionOffer[] = [];
  for (const o of others) {
    if (o.down || o.side === mover.side || (o.kind === mover.kind && o.id === mover.id)) continue;
    const actor = o.kind === 'pc' ? pcActor(o.id) : npcActor(o.id);
    if (!e.participants.some((p) => p.id === actor) || reactionUsed(e, actor)) continue;
    if (dist(o, mover) <= o.reachFt && dist(o, to) > o.reachFt) {
      out.push({ id: makeId(), kind: 'opportunity', reactor: { kind: o.kind, id: o.id, name: o.name }, target: { kind: mover.kind, id: mover.id, name: mover.name }, turnSerial: e.turnSerial ?? 0, at: now, from: { x: mover.x, y: mover.y } });
    }
  }
  return out;
}

/**
 * Walks a path (start first) and finds the first step that leaves the reach of hostiles who may react: the move
 * stops on the hex BEFORE that step (the attack happens as the mover leaves). `declined` = reactors that already
 * let this mover go during this move.
 */
export function firstOpportunity(mover: Figure, points: Array<{ x: number; y: number }>, others: Figure[], dist: (a: { x: number; y: number }, b: { x: number; y: number }) => number, e: SceneEncounter | null, declined: string[] = [], /** APEX 4.7 – Sentinels: Disengage does not help against them */ sentinels: readonly string[] = []): { stop: number; reactors: Figure[] } | null {
  if (!e || e.status !== 'active') return null;
  const careful = !!budgetOf(e, mover.kind === 'pc' ? pcActor(mover.id) : npcActor(mover.id)).disengage;
  if (careful && !sentinels.length) return null;
  const able = others.filter((o) => {
    const actor = o.kind === 'pc' ? pcActor(o.id) : npcActor(o.id);
    return !o.down && o.side !== mover.side && e.participants.some((p) => p.id === actor) && !reactionUsed(e, actor) && !declined.includes(actor) && (!careful || sentinels.includes(actor));
  });
  for (let i = 1; i < points.length; i++) {
    const reactors = able.filter((o) => dist(o, points[i - 1]) <= o.reachFt && dist(o, points[i]) > o.reachFt);
    if (reactors.length) return { stop: i - 1, reactors };
  }
  return null;
}

/** An attack that hit a character who may still react (Shield): damage waits for the decision. */
export interface PendingHit {
  id: string;
  attacker: { kind: 'pc' | 'npc'; id: string; name: string };
  target: { kind: 'pc'; id: string; name: string };
  total: number;
  ac: number;
  crit: boolean;
  natural20: boolean;
  damage: number;
  damageType?: string;
  text: string;
  turnSerial: number;
  /** APEX 4.5 – the die itself and the damage without the critical dice (Silvery Barbs rolls again); a helpless target is always hit critically */
  d20?: number;
  plain?: number;
  always?: boolean;
  /** APEX 4.7 – a melee blow: once it is turned into a miss, Retort answers */
  melee?: boolean;
}

/** APEX 4.5 – an enemy made its save against a character's spell: what a failure would have done. */
export interface PendingSave { id: string; npcId: string; caster: string; spell: string; d20: number; total: number; dc: number; extra: number; element?: string; effects: import('./combatEffects.js').SceneEffect[]; turnSerial: number }

export type { ReadiedAction } from './ready.js';

/** A move that waits for opportunity attacks; it continues when every offer of it is decided. */
export interface PendingMove { id: string; mover: { kind: 'pc' | 'npc'; id: string }; to: { x: number; y: number }; declined: string[]; turnSerial: number; /** APEX 4.7 – the rest of the way the player chose */ way?: string[] }

export const reactionsOf = (state: Pick<GameState, 'sceneReactions' | 'sceneEncounters'>, sceneId: string): ReactionOffer[] => {
  const serial = state.sceneEncounters?.[sceneId]?.turnSerial ?? 0;
  return (state.sceneReactions?.[sceneId] ?? []).filter((r) => r.turnSerial === serial);
};

export function addOffers(state: GameState, sceneId: string, offers: ReactionOffer[]) {
  if (!offers.length) return;
  state.sceneReactions = { ...(state.sceneReactions ?? {}), [sceneId]: [...reactionsOf(state, sceneId), ...offers].slice(-20) };
}
export function dropOffer(state: GameState, sceneId: string, id: string) {
  state.sceneReactions = { ...(state.sceneReactions ?? {}), [sceneId]: reactionsOf(state, sceneId).filter((r) => r.id !== id) };
}

// ---------------------------------------------------------------- spells

export interface SpellPlan {
  spell: SheetSpell;
  /** 0 = cantrip */
  slotLevel: number;
  mode: 'attack' | 'save' | 'utility';
  /** APEX 3.4 – half the damage on a successful save */
  half?: boolean;
  save?: string;
  rangeFt: number | null;
  damage: string | null;
  bonusAction: boolean;
  reaction: boolean;
}

/** Spell slot resources by level: current / max. */
export function spellSlots(sheet: Pick<CharacterSheet, 'resources'>): Array<{ level: number; current: number; max: number | null; id: string }> {
  return sheet.resources.flatMap((r) => {
    const m = SLOT_RE.exec(r.name.trim());
    return m ? [{ level: Number(m[1]), current: r.current, max: r.max, id: r.id }] : [];
  }).sort((a, b) => a.level - b.level);
}

/** Range in feet ("120 feet", "Touch" → 5, "Self (15-foot cone)" → 15, "Self" → null). */
export function spellRangeFt(range: string): number | null {
  const r = range.toLowerCase();
  if (/touch/.test(r)) return 5;
  const ft = /(\d{1,4})\s*(?:-\s*)?(?:feet|foot|ft)/.exec(r);
  if (ft) return Number(ft[1]);
  const mi = /(\d{1,2})\s*mile/.exec(r);
  if (mi) return Number(mi[1]) * 5280;
  return null;
}

/**
 * Damage dice of a spell at a slot level: the first "XdY [type] damage" in the description, plus "increases by
 * 1dY for each slot level above Nth" (upcasting) or the cantrip steps at levels 5/11/17.
 */
export function spellDamage(spell: Pick<SheetSpell, 'description' | 'level'>, slotLevel: number, characterLevel = 1): string | null {
  const text = spell.description.replace(/\s+/g, ' ');
  const m = /(\d{1,2})d(\d{1,2})(?:\s*\+\s*(\d{1,2}))?\s+(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)?\s*damage/i.exec(text);
  if (!m) return null;
  let count = Number(m[1]);
  const sides = Number(m[2]);
  const flat = m[3] ? Number(m[3]) : 0;
  if (spell.level === 0) {
    count *= characterLevel >= 17 ? 4 : characterLevel >= 11 ? 3 : characterLevel >= 5 ? 2 : 1;
  } else if (slotLevel > spell.level) {
    const up = /increases by (\d{1,2})d(\d{1,2}) for each (?:slot )?level above (\d)/i.exec(text) ?? /(\d{1,2})d(\d{1,2}) for each slot level above (\d)/i.exec(text);
    if (up && Number(up[2]) === sides) count += Number(up[1]) * (slotLevel - Math.max(spell.level, Number(up[3])));
  }
  return `${count}d${sides}${flat ? `+${flat}` : ''}${m[4] ? ` ${m[4].toLowerCase()}` : ''}`;
}

/** Validated plan for casting `spell` with a slot level (0 for cantrips). */
export function planSpell(sheet: CharacterSheet, spellId: string, slotLevel: number, characterLevel = 1): SpellPlan | { error: string } {
  const found = sheet.spells.find((s) => s.id === spellId);
  if (!found) return { error: 'Choose a spell from your character sheet.' };
  const spell = withSrdMechanics(found); // imported sheets often list spells without range or text
  if (spell.level > 0 && !spell.prepared) return { error: `${spell.name} is not prepared.` };
  if (spell.level === 0) slotLevel = 0;
  else if (spellId.startsWith('item-')) slotLevel = spell.level; // APEX 4.1 – a charge of the thing, no slot
  else {
    if (!Number.isInteger(slotLevel) || slotLevel < spell.level || slotLevel > 9) return { error: `${spell.name} needs a slot of level ${spell.level} or higher.` };
    const slot = spellSlots(sheet).find((s) => s.level === slotLevel);
    if (!slot) return { error: `There is no “Spell slots (level ${slotLevel})” resource on the sheet.` };
    if (slot.current < 1) return { error: `No level-${slotLevel} spell slot left.` };
  }
  const text = `${spell.description} ${spell.notes}`.toLowerCase();
  const save = /(strength|dexterity|constitution|intelligence|wisdom|charisma) saving throw/.exec(text)?.[1];
  const mode: SpellPlan['mode'] = /(ranged|melee) spell attack/.test(text) ? 'attack' : save ? 'save' : 'utility';
  const ct = spell.castingTime.toLowerCase();
  // nothing on a successful save, unless the spell says “half”
  const half = mode === 'save' && spell.level > 0 && /half/.test(text);
  return { spell, slotLevel, mode, save, half, rangeFt: spellRangeFt(spell.range), damage: spellDamage(spell, slotLevel, characterLevel), bonusAction: /bonus/.test(ct), reaction: /reaction/.test(ct) };
}

/** APEX 4.1 – a spell that lies in a thing (its numbers come from the SRD mechanics). */
export const itemSpell = (id: string, name: string, level: number): SheetSpell => ({ id, name, level, prepared: true, source: 'Item', notes: '', school: '', castingTime: '1 action', range: '', components: '', duration: '', concentration: false, ritual: false, description: '' });

/** Sheet with one slot of the level spent (null for cantrips: no slot). */
export function spendSlot(sheet: CharacterSheet, slotLevel: number): CharacterSheet {
  if (!slotLevel) return sheet;
  const next = structuredClone(sheet);
  const slot = next.resources.find((r) => SLOT_RE.exec(r.name.trim())?.[1] === String(slotLevel));
  if (slot) slot.current = Math.max(0, slot.current - 1);
  return next;
}

/** "Spell attack bonus" / "Spell save DC" from the sheet's spellcasting block (first source). */
export function spellNumbers(sheet: Pick<CharacterSheet, 'spellcasting'> & Partial<Pick<CharacterSheet, 'attributes' | 'details' | 'combat'>>): { attack: number | null; dc: number | null } {
  const val = (re: RegExp) => {
    const e = sheet.spellcasting.find((x) => re.test(x.label));
    const m = e ? /([+-]?\d{1,2})/.exec(e.value) : null;
    return m ? Number(m[1]) : null;
  };
  const attack = val(/spell attack/i), dc = val(/save dc/i);
  if (attack !== null && dc !== null) return { attack, dc };
  // APEX 1.7 – no numbers on the sheet: proficiency + the class's spellcasting ability (5e: 8 + that for the DC)
  const derived = derivedSpellNumbers(sheet);
  return { attack: attack ?? derived?.attack ?? null, dc: dc ?? derived?.dc ?? null };
}

const CASTER_ABILITY: Array<[RegExp, RegExp]> = [[/druid|cleric|ranger|monk/i, /^wis/i], [/wizard|artificer|eldritch knight|arcane trickster/i, /^int/i], [/sorcerer|warlock|bard|paladin/i, /^cha/i]];
function derivedSpellNumbers(sheet: Partial<Pick<CharacterSheet, 'attributes' | 'details' | 'combat' | 'spellcasting'>>): { attack: number; dc: number } | null {
  if (!sheet.attributes || !sheet.details) return null;
  const named = sheet.spellcasting?.find((x) => /spellcasting ability/i.test(x.label))?.value;
  const classes = sheet.details.filter((d) => /class/i.test(d.label)).map((d) => d.value).join(' ');
  const abilityRe = named ? new RegExp(`^${named.trim().slice(0, 3)}`, 'i') : CASTER_ABILITY.find(([cls]) => cls.test(classes))?.[1];
  if (!abilityRe) return null;
  const a = sheet.attributes.find((x) => abilityRe.test(x.name.trim()));
  const score = Number(/\d+/.exec(a?.value ?? '')?.[0]);
  if (!Number.isFinite(score) || score <= 0) return null;
  const mod = Math.floor((score - 10) / 2);
  const prof = Number(/[+-]?\d+/.exec(sheet.combat?.find((c) => /proficiency/i.test(c.label))?.value ?? '')?.[0]) || Math.ceil(characterLevel({ details: sheet.details }) / 4) + 1;
  return { attack: prof + mod, dc: 8 + prof + mod };
}

/** Total character level from "Wizard 5 / Cleric 2" style details (for cantrip scaling), default 1. */
export function characterLevel(sheet: Pick<CharacterSheet, 'details'>): number {
  const text = sheet.details.filter((d) => /class|level/i.test(d.label)).map((d) => d.value).join(' ');
  const nums = [...text.matchAll(/(?:^|\D)(\d{1,2})(?!\d)/g)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= 20);
  const sum = nums.reduce((a, b) => a + b, 0);
  return Math.max(1, Math.min(20, sum || 1));
}

export const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

/** The sheet with SRD mechanics filled into spells that have no details (for the battle UI). */
export const withSrdSpells = <T extends Pick<CharacterSheet, 'spells'>>(sheet: T): T => ({ ...sheet, spells: sheet.spells.map(withSrdMechanics) });

/**
 * Shillelagh (APEX 1.7): while it lasts, a club or quarterstaff attack uses the spellcasting ability (the spell
 * attack bonus, else proficiency + Wisdom) and deals 1d8 + Wisdom bludgeoning damage (magical). Beast attacks in
 * Wild Shape are not touched.
 */
export function withShillelagh<T extends { name: string; bonus: string; damage: string }>(attacks: T[], sheet: Pick<CharacterSheet, 'spellcasting' | 'attributes' | 'combat' | 'details'>, active: boolean): T[] {
  if (!active) return attacks;
  const wisAttr = sheet.attributes.find((a) => /^wis/i.test(a.name.trim()));
  const score = Number(/\d+/.exec(wisAttr?.value ?? '')?.[0]);
  const wis = Number.isFinite(score) && score > 0 ? Math.floor((score - 10) / 2) : Number(/[+-]?\d+/.exec(wisAttr?.modifier ?? '')?.[0] ?? 0);
  const profText = sheet.combat.find((c) => /proficiency/i.test(c.label))?.value;
  const prof = Number(/[+-]?\d+/.exec(profText ?? '')?.[0]) || Math.ceil(characterLevel(sheet) / 4) + 1;
  const attack = spellNumbers(sheet).attack ?? prof + wis;
  const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
  return attacks.map((a) => (/quarterstaff|\bclub\b/i.test(a.name) && !/shillelagh/i.test(a.name) ? { ...a, name: `${a.name} (Shillelagh)`, bonus: sign(attack), damage: `1d8${wis ? sign(wis) : ''} bludgeoning (magical)` } : a));
}
