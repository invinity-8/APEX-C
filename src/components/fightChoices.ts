/** APEX 4.1 – which potion and which ammunition lie in the bar (by name: a new stack of the same thing takes its place). */
import type { Item } from '../game/types';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
export const potionChoice = (tokenId: string) => read(`apex.potion.${tokenId}`), choosePotion = (tokenId: string, name: string) => write(`apex.potion.${tokenId}`, name);
export const ammoChoice = (tokenId: string) => read(`apex.ammo.${tokenId}`), chooseAmmo = (tokenId: string, name: string) => write(`apex.ammo.${tokenId}`, name);
/** The pile an attack takes its arrow from (undefined: the server takes the plain one). */
export const ammoPile = (tokenId: string, inventory: Item[]): string | undefined => { const n = ammoChoice(tokenId); return n ? inventory.find((i) => i.name === n && i.quantity > 0)?.id : undefined; };
/** Spells the player keeps in the bar. */
export const pinsOf = (tokenId: string): string[] => { try { const v = JSON.parse(read(`apex.pins.${tokenId}`) ?? '[]') as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
export const savePins = (tokenId: string, list: string[]) => write(`apex.pins.${tokenId}`, JSON.stringify(list));
