/** Feats and fighting styles that change the numbers of equipped weapons and armour (APEX 3.4), read from the sheet's features. */
import type { CharacterSheet } from './sheet.js';
import type { ItemEquip } from './equipment.js';

const STEP: Record<string, string> = { '1d4': '1d6', '1d6': '1d8', '1d8': '1d10', '1d10': '1d12' };
/** One die size up (Spear Mastery): d6 → d8, d8 → d10. */
export const stepUp = (dice: string) => STEP[dice] ?? dice;
export interface Feats { spear: boolean; archery: boolean; dueling: boolean; defense: boolean; twoWeapon: boolean }
export function featsOf(sheet: Pick<CharacterSheet, 'abilities' | 'details'>): Feats {
  const names = [...sheet.abilities.map((a) => a.name), ...sheet.details.filter((d) => /feat|style/i.test(d.label)).map((d) => d.value)].join(' | ').toLowerCase();
  // a style may be written as “Fighting Style” with the choice in the text
  const style = sheet.abilities.filter((a) => /fighting style/i.test(a.name)).map((a) => `${a.name} ${a.text.slice(0, 60)}`).join(' | ').toLowerCase();
  const has = (re: RegExp) => re.test(names) || re.test(style);
  return { spear: /spear master(y)?/.test(names), archery: has(/\barchery\b/), dueling: has(/\bduell?ing\b/), defense: has(/\b(style[:\s(–-]*)defen[cs]e\b|^defen[cs]e$|\| defen[cs]e( \||$)/), twoWeapon: has(/two.weapon fighting/) };
}
export const isSpear = (name: string, baseId?: string) => /\bspear\b|speer/i.test(name) || baseId === 'srd-spear';
/** The weapon as the feats make it. */
export function trainedWeapon(e: ItemEquip, name: string, baseId: string | undefined, f: Feats): { equip: ItemEquip; toHit: number; why: string } {
  if (f.spear && isSpear(name, baseId)) return { equip: { ...e, ...(e.damage ? { damage: stepUp(e.damage) } : {}), ...(e.versatileDamage ? { versatileDamage: stepUp(e.versatileDamage) } : {}) }, toHit: 1, why: 'Spear Mastery' };
  if (f.archery && e.properties?.includes('ranged')) return { equip: e, toHit: 2, why: 'Archery' };
  return { equip: e, toHit: 0, why: '' };
}
