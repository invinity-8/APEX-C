/** APEX 4.0 – weapons a hero no longer has: their attacks written on the sheet rest until such a weapon is back. */
import type { Item, Token } from './types.js';
export const bareWeapon = (s: string) => s.toLowerCase().replace(/\(.*?\)|[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
export function weaponGone(t: Token, item: Item) { const n = bareWeapon(item.name); if (item.equip?.kind !== 'weapon' || t.inventory.some((i) => i.equip?.kind === 'weapon' && bareWeapon(i.name) === n)) return; t.weaponsAway = [...new Set([...(t.weaponsAway ?? []), n])].slice(-30); }
export function weaponHere(t: Token, item: Item) { if (!t.weaponsAway) return; const n = bareWeapon(item.name), left = t.weaponsAway.filter((x) => x !== n); if (left.length) t.weaponsAway = left; else delete t.weaponsAway; }
