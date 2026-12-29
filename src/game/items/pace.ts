/** How fast a character walks: the sheet's speed plus what the worn gear adds. What somebody carries plays no part (APEX 3.8). */
import type { CharacterSheet } from '../sheet.js';
import { activeSlots, equipmentOf, itemBonuses, type EquipSlot } from '../equipment.js';
import { movePointsForSpeed, walkingSpeed } from '../resources.js';
import type { GameState, Token } from '../types.js';
import { itemRulesOf } from './rules.js';

export interface PaceStep { label: string; value: number; op: '=' | '+' }
export interface Pace { speedFt: number; speedSteps: PaceStep[]; maxMovePoints: number; spentMovePoints: number; remainingMovePoints: number }

export function pace(baseFt: number, itemBonusFt: number): { speedFt: number; steps: PaceStep[] } {
  return { speedFt: Math.max(0, baseFt + itemBonusFt), steps: [{ label: 'Walking speed', value: baseFt, op: '=' }, ...(itemBonusFt ? [{ label: 'Equipped modifiers', value: itemBonusFt, op: '+' as const }] : [])] };
}
/** The one calculation behind the server's movement checks and the player's view. */
export function characterPace(state: Pick<GameState, 'itemRules'>, token: Token, sheet: CharacterSheet | null): Pace {
  const equipment = equipmentOf(token), items = new Map(token.inventory.map((item) => [item.id, item]));
  const worn = activeSlots(equipment).flatMap((slot: EquipSlot) => { const item = equipment.slots[slot] ? items.get(equipment.slots[slot]!) : undefined; return item?.equip ? [{ slot, item }] : []; });
  const { speedFt, steps } = pace(token.speedFt ?? (sheet ? walkingSpeed(sheet) : null) ?? 30, itemBonuses(worn, itemRulesOf(state)).speed.value);
  const maxMovePoints = Math.min(Math.max(0, token.maxMovePoints), speedFt <= 0 ? 0 : movePointsForSpeed(speedFt)), spentMovePoints = Math.max(0, token.maxMovePoints - token.movePoints);
  return { speedFt, speedSteps: steps, maxMovePoints, spentMovePoints, remainingMovePoints: Math.max(0, Math.min(token.movePoints, maxMovePoints - spentMovePoints)) };
}
