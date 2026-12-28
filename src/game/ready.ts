/**
 * APEX 3.1 – Ready (5e): on your turn you spend the action to prepare ONE thing (an attack, a spell, a move, anything
 * else) and name a trigger. When it happens before your next turn you may use your reaction to do it – or let the
 * trigger pass. Triggers the app understands are watched by the server; a free text is called by the player or the GM.
 * A readied spell spends its slot at once and is held with concentration. Pure rules, no I/O.
 */
export const READY_WHEN = ['reach', 'move', 'attack', 'custom'] as const;
export type ReadyWhen = (typeof READY_WHEN)[number];
export const READY_DO = ['attack', 'spell', 'move', 'other'] as const;
export type ReadyDo = (typeof READY_DO)[number];

export interface ReadiedAction {
  kind: ReadyDo;
  attackIndex?: number;
  spellId?: string;
  slotLevel?: number;
  /** Support spell: who it is for (scene actor id). */
  forActor?: string;
  /** What is prepared, in words ("Longbow", "Fire Bolt", "move", "pull the lever"). */
  label?: string;
  /** What the watcher waits for (older saves: only the text). */
  when?: ReadyWhen;
  withinFt?: number;
  /** Only this creature sets it off (scene actor id). */
  only?: string;
  trigger: string;
  readiedSerial: number;
}

/** The trigger in words. */
export function triggerText(when: ReadyWhen, withinFt: number, onlyName: string | undefined, text: string): string {
  const who = onlyName ?? 'an enemy';
  if (when === 'reach') return `${who} comes within ${withinFt} ft`;
  if (when === 'move') return `${who} moves within ${withinFt} ft`;
  if (when === 'attack') return `${who} attacks or casts within ${withinFt} ft`;
  return text.trim().slice(0, 120) || 'when I say so';
}

export interface Watcher { actor: string; when: ReadyWhen; only?: string; /** Can it act on somebody standing at path point `i`? */ covers: (i: number) => boolean }

/** The first point of a path (index 0 = start) where a readied action is set off, and by whom. The mover has arrived there. */
export function readyStop(mover: string, count: number, watchers: Watcher[]): { stop: number; actors: string[] } | null {
  const able = watchers.filter((w) => (w.when === 'reach' || w.when === 'move') && (!w.only || w.only === mover) && w.actor !== mover);
  for (let i = 1; i < count; i++) {
    const actors = able.filter((w) => w.covers(i) && (w.when === 'move' || !w.covers(i - 1))).map((w) => w.actor);
    if (actors.length) return { stop: i, actors };
  }
  return null;
}

/** The name a held spell has in the concentration slot; when it is gone the spell is lost. */
export const heldSpell = (label: string | undefined) => `${label ?? 'spell'} (readied)`;
