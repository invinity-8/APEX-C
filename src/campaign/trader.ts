/** APEX 4.8 – every merchant has a pitch in the market of the group hideout (campaign/groupHome.ts). */
import { MARKET } from './groupHome.js';
import type { Axial } from '../game/hex.js';
export const traderSpots = (n: number): Axial[] => MARKET.slice(0, n);
