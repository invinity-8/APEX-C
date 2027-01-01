/**
 * What did I just do, and did it work? APEX 4.8 – the game answers where one looks, not with a message to read:
 *   it worked       → nothing (the map shows it); things without a picture of their own leave a ring at the pointer
 *   it takes long   → the pointer waits
 *   it cannot be    → a cross at the pointer, and what is missing lights up (action, movement, whose turn it is);
 *                     a few words stand beside the cross only when nothing else can say it
 * The feed at the top is left for what has no place on the screen: trouble with the connection, long answers, what a look finds.
 * Module store, so the API layer can report without passing callbacks through every component.
 */
import { blink, call, missing } from './blink';
import { markAt } from './pointerMark';

export type ActionState = 'failed' | 'info';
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
function put(n: ActionNote, ttl: number) {
  notes = [...notes.filter((x) => x.id !== n.id), n].slice(-3);
  timers.set(n.id, setTimeout(() => dismissAction(n.id), ttl));
  emit();
}
/** Long results stay readable longer. */
const readable = (text: string) => Math.min(9000, 2600 + text.length * 35);

const running = new Map<number, { label: string; slow: ReturnType<typeof setTimeout> }>();
const waiting = (on: boolean) => { if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-waiting', on); };
/** Longer than this and the pointer shows that the server is still thinking. */
const SLOW_MS = 450;
export function beginAction(label: string): number {
  const id = nextId++; running.set(id, { label, slow: setTimeout(() => waiting(true), SLOW_MS) }); return id;
}
export const actionsRunning = () => running.size;
function finish(id: number): string { const r = running.get(id); if (r) { clearTimeout(r.slow); running.delete(id); if (!running.size) waiting(false); } return r?.label ?? ''; }
/** The answer itself is what was asked for: a closer look, a search, how well one hides. */
const ASKED = /look|search|hide|sneak|listen|insight/i;
export function endAction(id: number, ok: boolean, text?: string) {
  const label = finish(id);
  if (!ok) { refuse(text ?? 'That did not work.', label); return; }
  if (text && ASKED.test(label)) put({ id, label: '', state: 'info', text, at: Date.now() }, readable(text));
}
/** Nothing one can change by clicking elsewhere: the line, the server, a state that moved on. */
const TROUBLE = /server|connection|offline|network|reload|signed out|sign in|try again|changed (at the same time|meanwhile)/i;
function refuse(text: string, label = '') {
  const what = missing(text); if (what === 'turn' || what === 'move') call(what); else if (what) blink(what);
  if (!TROUBLE.test(text) && text.length <= 110 && markAt('no', what ? undefined : text)) return;
  if (what) return;
  put({ id: nextId++, label, state: 'failed', text, at: Date.now() }, 7000);
}
export const noteError = (text: string) => refuse(text);
/** It is done, and nothing on the screen shows it (something was saved or sent). */
export const noteDone = () => { markAt('yes'); };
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
