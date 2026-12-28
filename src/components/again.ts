/** APEX 3.2 – “Again”: the last attack, spell, readied action or standard action of a character, one click away. */
import type { SceneSnapshot } from '../server/sceneRuntime';
import type { CharacterSheet, SheetAttack } from '../game/sheet';
import { STANDARD_ACTIONS } from '../game/sceneActions';
import type { ReadyAction } from './PlayerCombat';

type Fig = NonNullable<SceneSnapshot['figures']>[number];
export interface LastAct { input: Record<string, unknown>; /** “Fire Bolt” */ name: string; icon: string }
interface Known { attacks: SheetAttack[]; sheet: CharacterSheet | null; figures: Fig[] }

const plain = (n: string) => n.replace(' (equipped)', '');
/** What to remember of an action (null: nothing one repeats – reactions, torches, undo …). */
export function lastActOf(input: Record<string, unknown>, k: Known): LastAct | null {
  switch (input.action) {
    case 'strike': { const a = k.attacks[Number(input.attackIndex)]; if (!a) return null; const { adv: _a, ...rest } = input; return { input: rest, name: plain(a.name), icon: '⚔' }; }
    case 'cast': { const s = k.sheet?.spells.find((x) => x.id === input.spellId); if (!s) return null; const { point: _p, ...rest } = input; return { input: input.point ? { ...rest, area: true } : rest, name: s.name, icon: '✦' }; }
    case 'ready': { const s = k.sheet?.spells.find((x) => x.id === input.spellId); const what = input.kind === 'attack' ? plain(k.attacks[Number(input.attackIndex)]?.name ?? 'attack') : input.kind === 'spell' ? s?.name ?? 'spell' : input.kind === 'move' ? 'move' : String(input.what ?? 'action'); return { input, name: `Ready: ${what}`, icon: '⏳' }; }
    case 'standard': { const a = STANDARD_ACTIONS.find((x) => x.id === input.act); return a ? { input, name: a.label, icon: '↻' } : null; }
    case 'hide': return input.off ? null : { input, name: 'Hide', icon: '🥷' };
    default: return null;
  }
}
const targetOf = (input: Record<string, unknown>): { kind?: string; id?: string; tokenId?: string } | null => (Array.isArray(input.targets) ? input.targets[0] ?? null : input.target ?? null) as never;

/** The button: `label` says exactly what the click does. */
export function againOf(last: LastAct, o: Known & { act: (input: Record<string, unknown>) => void; hand: (r: ReadyAction) => void }): { label: string; icon: string; title: string; run: () => void } | null {
  const { input, name, icon } = last;
  if (input.action === 'strike' && !o.attacks[Number(input.attackIndex)]) return null;
  if ((input.action === 'cast' || input.kind === 'spell') && !o.sheet?.spells.some((x) => x.id === input.spellId)) return null;
  if (input.action === 'strike' || input.action === 'cast') {
    const t = targetOf(input), f = t && o.figures.find((x) => (t.kind === 'pc' ? x.tokenId === t.tokenId : x.id === t.id));
    const self = t?.kind === 'pc' && t.tokenId === input.tokenId;
    const gone = !!t && !self && (!f || f.condition === 'down');
    if (input.area || gone) return { label: `${name} → new target`, icon, title: 'The last target is gone: takes it in hand, then right-click the next target', run: () => o.hand(input.action === 'strike' ? { kind: 'attack', index: Number(input.attackIndex) } : { kind: 'spell', spellId: String(input.spellId), slotLevel: Number(input.slotLevel) || 0 }) };
    return { label: `${name}${f ? ` → ${f.name}` : ''}`, icon, title: 'The same again (key R)', run: () => o.act(input) };
  }
  if (input.action === 'ready' && input.only) {
    const w = input.only as { id?: string; tokenId?: string };
    if (!o.figures.some((x) => x.condition !== 'down' && (x.id === w.id || (w.tokenId && x.tokenId === w.tokenId)))) { const { only: _o, trigger: _t, ...rest } = input; return { label: name, icon, title: 'Ready the same again, for any enemy (key R)', run: () => o.act(rest) }; }
  }
  return { label: `${name}${input.action === 'ready' && input.trigger ? ` – when ${String(input.trigger)}` : ''}`, icon, title: 'The same again (key R)', run: () => o.act(input) };
}
const KEY = (id: string) => `apex.last.${id}`;
export function loadLast(id: string): LastAct | null { try { const v = JSON.parse(localStorage.getItem(KEY(id)) ?? 'null') as LastAct | null; return v?.input && v.name ? v : null; } catch { return null; } }
export function saveLast(id: string, l: LastAct) { try { localStorage.setItem(KEY(id), JSON.stringify(l)); } catch { /* private mode */ } }
