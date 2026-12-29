/**
 * APEX 3.9 – everything a hero can do for somebody who lies on the ground: a potion in the mouth or thrown over, a hand on
 * the wound (Medicine), a healer's kit, Healing Word from afar, Cure Wounds by touch. Used by the right-click menu and the
 * list of the fallen; the server checks reach, action and slot.
 */
import type { CharacterSheet } from '../game/sheet';
import type { Item } from '../game/types';
import { spellRangeFt, spellSlots } from '../game/sceneActions';
import { spellHealing } from '../game/spellEffects';
import { useOf } from '../game/potions';

export interface HelpOption { key: string; icon: string; label: string; note: string; /** how near the helper must be */ reachFt: number; ok: boolean; why?: string; input: Record<string, unknown> }
const RANK = [/supreme/i, /superior/i, /greater/i], rank = (n: string) => { const i = RANK.findIndex((r) => r.test(n)); return i < 0 ? 0 : 3 - i; };

export function helpOptions(o: { me: string; target: string; name: string; feet: number; items: Item[]; sheet: CharacterSheet | null; /** already stable: no Medicine check */ stable?: boolean }): HelpOption[] {
  const out: HelpOption[] = [], to = { kind: 'pc', tokenId: o.target };
  const potion = o.items.filter((i) => i.quantity > 0 && useOf(i)?.kind === 'heal').sort((a, b) => rank(a.name) - rank(b.name))[0], kit = o.items.find((i) => i.quantity > 0 && useOf(i)?.kind === 'stabilise');
  if (potion) {
    const dice = useOf(potion)!.dice;
    out.push({ key: 'give', icon: '🧪', label: `Give ${potion.name}`, note: `action · ${dice} HP`, reachFt: 5, ok: true, input: { action: 'useItem', tokenId: o.me, itemId: potion.id, target: to } });
    out.push({ key: 'throw', icon: '🫗', label: `Throw ${potion.name}`, note: `action · 20 ft · half of ${dice}`, reachFt: 20, ok: true, input: { action: 'useItem', tokenId: o.me, itemId: potion.id, target: to, thrown: true } });
  }
  if (kit) out.push({ key: 'kit', icon: '🩹', label: `Use ${kit.name}`, note: 'action · back with 1 HP', reachFt: 5, ok: true, input: { action: 'useItem', tokenId: o.me, itemId: kit.id, target: to } });
  const slots = o.sheet && !o.sheet.wildShape ? spellSlots(o.sheet) : [];
  for (const sp of o.sheet && !o.sheet.wildShape ? o.sheet.spells : []) {
    if (!(sp.level === 0 || sp.prepared) || !spellHealing(sp, sp.level) || /10 min|hour/i.test(sp.castingTime)) continue;
    const slot = sp.level ? slots.find((x) => x.level >= sp.level && x.current > 0)?.level : 0, range = spellRangeFt(sp.range) ?? 5;
    out.push({ key: `spell-${sp.id}`, icon: '✨', label: sp.name, note: `${/bonus/i.test(sp.castingTime) ? 'bonus action' : 'action'} · ${range} ft${slot ? ` · level ${slot} slot` : ''}`, reachFt: Math.max(5, range), ok: slot !== undefined, ...(slot === undefined ? { why: 'no spell slot left' } : {}), input: { action: 'cast', tokenId: o.me, spellId: sp.id, slotLevel: slot ?? sp.level, targets: [to] } });
  }
  if (!o.stable) out.push({ key: 'medicine', icon: '✚', label: 'Stop the bleeding (Medicine)', note: 'action · DC 10 · stable, still asleep', reachFt: 5, ok: true, input: { action: 'stabilise', tokenId: o.me, target: o.target } });
  return out;
}
/** What works from here comes first. */
export const inReach = (x: HelpOption, feet: number) => x.ok && feet <= x.reachFt;
