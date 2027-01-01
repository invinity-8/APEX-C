/** Weapon properties in an attack (5e, APEX 3.1): Loading, Heavy, fighting with two weapons. Pure. */
import type { CharacterSheet } from './sheet.js';
import type { Token } from './types.js';
import type { TurnBudget } from './sceneActions.js';
import type { WeaponProperty } from './equipment.js';

const has = (sheet: Pick<CharacterSheet, 'abilities'> | null, re: RegExp) => !!sheet?.abilities.some((a) => re.test(a.name) || (/feat|fighting style/i.test(a.name) && re.test(a.text ?? '')));
/** Things that allow a weapon attack as a bonus action without two light weapons. */
const BONUS_ATTACKS = /martial arts|flurry of blows|polearm master|crossbow expert|great weapon master|frenzy|war priest|berserk|dual wielder|battle magic|war magic|shield master|telekinetic|dread ambusher|horde breaker|bonus attack/i;

export interface WeaponUse { name: string; properties: WeaponProperty[]; /** Hand slot of the weapon (off1 / off2 = off hand). */ slot?: string }

export function weaponUse(token: Pick<Token, 'inventory' | 'equipment'>, itemId: string | undefined, name: string): WeaponUse | null {
  const item = itemId ? token.inventory.find((i) => i.id === itemId) : undefined;
  if (!item?.equip) return null;
  const slot = Object.entries(token.equipment?.slots ?? {}).find(([, id]) => id === itemId)?.[0];
  return { name, properties: item.equip.properties ?? [], ...(slot ? { slot } : {}) };
}

/** Why this attack is not possible now; null when it is. `budget` = what the turn already used. */
export function weaponProblem(use: WeaponUse | null, kind: 'attack' | 'bonus' | 'reaction', budget: TurnBudget | null, sheet: Pick<CharacterSheet, 'abilities'> | null, main: WeaponUse | null): string | null {
  if (!budget || !use) return null;
  if (kind === 'attack' && use.properties.includes('loading') && budget.attackAction && budget.loaded && !has(sheet, /crossbow expert/i)) return `${use.name} has to be loaded: only one shot with it per action (Loading).`;
  if (kind === 'bonus' && !has(sheet, BONUS_ATTACKS)) {
    if (!budget.attackAction && !budget.struck) return 'The off-hand attack follows the Attack action: attack with the main weapon first.';
    if (!use.slot?.startsWith('off')) return 'The bonus attack is made with the weapon in the other hand (Two-Weapon Fighting) – take a light weapon in the off hand.';
    if (!use.properties.includes('light') || (main && !main.properties.includes('light'))) return 'Two-Weapon Fighting needs a light melee weapon in each hand.';
  }
  return null;
}

/** Small creatures have disadvantage with heavy weapons. */
export const heavyForSmall = (use: WeaponUse | null, sheet: Pick<CharacterSheet, 'details'> | null) => !!use?.properties.includes('heavy') && !!sheet?.details.some((d) => (/race|species|size|volk/i.test(d.label) && /halfling|gnome|goblin|kobold|\bsmall\b|\bklein\b/i.test(d.value)));

/** APEX 4.8 – a lance is made for the saddle: on foot it is unwieldy, and mounted it is too long for whoever stands right beside. */
export const lanceTrouble = (use: WeaponUse | null, mounted: boolean, feet: number): string | null => (!use || !/\blance\b/i.test(use.name) ? null : !mounted ? 'a lance on foot' : feet <= 5 ? 'lance: too close' : null);
export const isMounted = (t: { figure?: { mount?: string } } | undefined | null): boolean => !!t?.figure?.mount && t.figure.mount !== 'none';

/** Longest melee reach of what the character holds (for opportunity attacks). */
export function reachOf(token: Pick<Token, 'inventory' | 'equipment'>): number {
  const e = token.equipment;
  if (!e || e.resting) return 5;
  const hands = e.activeSet === 2 ? ['main2', 'off2'] : ['main1', 'off1'];
  return hands.some((h) => { const it = token.inventory.find((i) => i.id === (e.slots as Record<string, string | undefined>)[h]); return it?.equip?.kind === 'weapon' && !!it.equip.properties?.includes('reach') && !it.equip.properties.includes('ranged'); }) ? 10 : 5;
}
