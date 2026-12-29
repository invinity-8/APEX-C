/**
 * APEX 3.0 – "what did I just do, and is it confirmed?" One small feed for every action that changes the game:
 * it shows the action the moment it is clicked (sending), then the server's answer (done / refused).
 * Module store, so the API layer can report without passing callbacks through every component.
 */
import { blink, spentBy } from './blink';

export type ActionState = 'sending' | 'done' | 'failed' | 'info';
export interface ActionNote { id: number; label: string; state: ActionState; text?: string; at: number }

let notes: ActionNote[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const emit = () => { for (const l of listeners) l(); };

export const actionNotes = () => notes;
export const subscribeActions = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };
export function dismissAction(id: number) {
  const t = timers.get(id);
  if (t) { clearTimeout(t); timers.delete(id); }
  if (notes.some((n) => n.id === id)) { notes = notes.filter((n) => n.id !== id); emit(); }
}
function put(n: ActionNote, ttl?: number) {
  notes = [...notes.filter((x) => x.id !== n.id), n].slice(-4);
  if (ttl) timers.set(n.id, setTimeout(() => dismissAction(n.id), ttl));
  emit();
}
/** Long results stay readable longer. */
const readable = (text: string) => Math.min(9000, 2600 + text.length * 35);

export function beginAction(label: string): number {
  const id = nextId++;
  put({ id, label, state: 'sending', at: Date.now() });
  return id;
}
export function endAction(id: number, ok: boolean, text?: string) {
  const n = notes.find((x) => x.id === id);
  const label = n?.label ?? '';
  // APEX 4.1 – nothing left to do it with: the empty sign in the bar blinks, no message
  const gone = ok ? null : spentBy(text); if (gone) { blink(gone); dismissAction(id); return; }
  // APEX 4.2 – the result of a spell is told when it has arrived, not while it still flies
  if (ok && text && label === 'Cast spell' && typeof window !== 'undefined') { put({ id, label, state: 'done', at: Date.now() }); timers.set(id, setTimeout(() => put({ id, label, state: 'done', text, at: Date.now() }, readable(text)), CAST_MS)); return; }
  put({ id, label, state: ok ? 'done' : 'failed', text, at: Date.now() }, ok ? readable(text ?? '') : 12_000);
}
/** About what winding up and flying take (spellStyle.ts). */
const CAST_MS = 2400;
export function noteError(text: string) { put({ id: nextId++, label: 'Not possible', state: 'failed', text, at: Date.now() }, 7000); }
export function noteInfo(label: string, text?: string) { put({ id: nextId++, label, state: 'info', text, at: Date.now() }, readable(text ?? '')); }

/** "equipItem" → "Equip item" */
export const commandLabel = (type: string) => { const t = type.replace(/([A-Z])/g, ' $1').toLowerCase().trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const nice = (s: string) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
/** A plain name for a scene action. null = automatic step, not something the person just did. */
export function sceneActionLabel(input: Record<string, unknown>): string | null {
  switch (input.action) {
    case 'ping': case 'hold': case 'aiStep': case 'deathSave': case 'mercy': return null;
    case 'thing': return ({ look: 'Take a closer look', open: 'Open', light: 'Set on fire', douse: 'Put out the fire', topple: 'Topple', fell: 'Fell', smash: 'Smash', openDoor: 'Open the door', closeDoor: 'Close the door', barDoor: 'Bar the door', shut: 'Close the shutters', unshut: 'Open the shutters' } as Record<string, string>)[String(input.deed)] ?? 'Use';
    case 'thingsReset': return 'Put the map back';
    case 'extendAsk': return 'Ask for more land';
    case 'move': return 'Move';
    case 'place': return 'Place figure';
    case 'strike': case 'attack': case 'enemyAttack': return 'Attack';
    case 'cast': return 'Cast spell';
    case 'endTurn': return 'End turn';
    case 'torch': return input.on ? 'Light a torch' : 'Put out light';
    case 'standard': return typeof input.act === 'string' ? nice(input.act) : 'Action';
    case 'feature': return 'Class feature';
    case 'reaction': return input.accept === false ? 'Decline reaction' : 'Reaction';
    case 'hide': return typeof input.op === 'string' ? nice(input.op) : 'Hide';
    case 'pickup': return 'Pick up';
    case 'dropItem': return 'Lay down';
    case 'giveItem': return 'Hand over';
    case 'undo': case 'undoMove': return input.cancel ? 'Withdraw request' : 'Undo last action';
    case 'undoDecide': return input.accept ? 'Take back' : 'Let it stand';
    case 'enemyAdd': return 'Add creature';
    case 'enemyMove': return 'Move creature';
    case 'enemyHp': return 'Hit points';
    case 'enemyRemove': return 'Remove creature';
    case 'startInitiative': return 'Start initiative';
    case 'endInitiative': return 'End initiative';
    case 'encounter': return input.op === 'plan' ? null : 'Encounter';
    default: return typeof input.action === 'string' ? nice(input.action) : 'Action';
  }
}
