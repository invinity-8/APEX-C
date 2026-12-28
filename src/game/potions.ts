/** What a consumable does when used (APEX 3.4), and the damage range of a dice text. */
import type { Item } from './types.js';

export interface UseEffect { kind: 'heal' | 'stabilise' | 'throw' | 'other'; dice?: string; type?: string; label: string }
const TIERS: Array<[RegExp, string]> = [[/supreme/i, '10d4+20'], [/superior/i, '8d4+8'], [/greater/i, '4d4+4']];
/** null: nothing you could use up. */
export function useOf(i: Pick<Item, 'name' | 'kind' | 'description' | 'baseId'>): UseEffect | null {
  const t = `${i.name} ${i.description}`;
  if (/heal|heil/i.test(i.name) && /potion|trank|elixir|flask|draught/i.test(i.name)) { const dice = TIERS.find(([re]) => re.test(i.name))?.[1] ?? '2d4+2'; return { kind: 'heal', dice, label: `Regain ${dice} hit points` }; }
  const m = /regains? (\d{1,2}d\d{1,2}(?:\s*\+\s*\d{1,3})?) hit points/i.exec(t);
  if (m) return { kind: 'heal', dice: m[1].replace(/\s/g, ''), label: `Regain ${m[1]} hit points` };
  if (/healer.?s kit|goodberr/i.test(i.name)) return { kind: 'stabilise', label: 'Bring a fallen ally back with 1 hit point' };
  if (/alchemist.?s fire/i.test(i.name)) return { kind: 'throw', dice: '2d4', type: 'fire', label: '2d4 fire damage to a creature within 20 ft' };
  if (/\bacid\b.*(vial|flask)|(vial|flask).*\bacid\b/i.test(i.name)) return { kind: 'throw', dice: '2d6', type: 'acid', label: '2d6 acid damage to a creature within 20 ft' };
  if (/holy water/i.test(i.name)) return { kind: 'throw', dice: '2d6', type: 'radiant', label: '2d6 radiant damage to a creature within 20 ft' };
  return i.kind === 'consumable' || /potion|trank|scroll|elixir/i.test(i.name) ? { kind: 'other', label: 'Use it up – the GM says what happens' } : null;
}
/** “4–11 (avg 7.5)” for “1d8+3 slashing”. */
export function damageRange(text: string | null | undefined, plus = 0): string {
  let lo = plus, hi = plus, any = false;
  for (const m of (text ?? '').matchAll(/(\d{1,2})d(\d{1,3})/g)) { any = true; lo += Number(m[1]); hi += Number(m[1]) * Number(m[2]); }
  const mod = /d\d{1,3}\s*([+-−]\s*\d{1,3})/.exec(text ?? ''); if (mod) { const n = Number(mod[1].replace(/\s/g, '').replace('−', '-')); lo += n; hi += n; }
  if (!any) return '';
  lo = Math.max(1, lo); hi = Math.max(1, hi);
  return `${lo}–${hi} damage (avg ${((lo + hi) / 2).toFixed(1).replace('.0', '')})`;
}
