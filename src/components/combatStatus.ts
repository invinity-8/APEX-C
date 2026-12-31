/** APEX 3.0 – one plain sentence for "whose turn is it, what can I still do, how do I do it" (pure, tested). */
import type { SceneEncounter } from '../game/types';
import type { SheetAttack } from '../game/sheet';
import { actionsLeft, activeActors, budgetOf } from '../game/sceneActions';
import { parseRangeFt } from '../game/sceneCombat';

/** Distinct symbols: one hand, two hands, thrown, ranged. */
export function attackIcon(a: Pick<SheetAttack, 'name' | 'range' | 'notes'>): { icon: string; kind: string; reach: string } {
  const r = parseRangeFt(`${a.range} ${a.notes}`);
  if (/\(throw\)/i.test(a.name)) return { icon: '🎯', kind: 'throw', reach: `${r.rangeFt ?? 20}/${r.longRangeFt ?? 60}` };
  if (r.rangeFt) return { icon: '🏹', kind: 'ranged', reach: r.longRangeFt ? `${r.rangeFt}/${r.longRangeFt}` : `${r.rangeFt} ft` };
  if (/two-handed/i.test(`${a.name} ${a.notes}`)) return { icon: '⚔', kind: 'melee, two hands', reach: `${r.reachFt} ft` };
  return { icon: '🗡', kind: 'melee', reach: `${r.reachFt} ft` };
}

export type StatusTone = 'go' | 'wait' | 'done' | 'free' | 'ask';
export function combatStatus(i: { encounter: SceneEncounter | null; actor: string; myTurn: boolean; free: boolean; pending: boolean; moveLeft: number; reaction?: boolean; hidden?: boolean }): { tone: StatusTone; text: string; nothingLeft: boolean } {
  if (i.reaction) return { tone: 'ask', text: 'Your decision: use your reaction?', nothingLeft: false };
  if (i.free || !i.encounter) return { tone: 'free', text: `Free play – move and act as you like${i.hidden ? ' · 🥷 sneaking' : ''}`, nothingLeft: false };
  if (!i.myTurn) {
    const names = activeActors(i.encounter).map((a) => i.encounter!.participants.find((p) => p.id === a || (p.tokenId && `pc-${p.tokenId}` === a))?.name).filter(Boolean);
    return { tone: 'wait', text: `Waiting for ${names.length ? names.join(' and ') : 'the next turn'}`, nothingLeft: false };
  }
  const b = budgetOf(i.encounter, i.actor);
  const left = [i.moveLeft > 0 ? `${Math.round(i.moveLeft)} ft` : '', actionsLeft(b) ? actionsLeft(b) > 1 ? `${actionsLeft(b)} actions` : 'action' : '', b.bonus ? '' : 'bonus action'].filter(Boolean);
  const nothingLeft = i.moveLeft < 5 && !actionsLeft(b);
  return { tone: nothingLeft ? 'done' : 'go', text: nothingLeft ? `Your turn – ${left.includes('bonus action') ? 'only a bonus action left' : 'nothing left'}: end your turn` : `Your turn – left: ${left.join(', ')}`, nothingLeft };
}

/** What a click does with the thing in hand. */
export const handHint = (ready: { kind: 'attack'; name: string; reach: string } | { kind: 'spell'; name: string } | null): string =>
  ready?.kind === 'attack' ? `Right-click an enemy: ${ready.name} (${ready.reach}). Right-click the ground: walk.` : ready?.kind === 'spell' ? `Right-click the target of ${ready.name}. Click the spell again to put it away.` : 'Right-click the ground to walk, an enemy to attack it. Touch: press and hold.';
