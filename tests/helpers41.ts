import { obeliskTierFor } from '../src/components/items/ModTables';
/** Every tier of a modifier can really be found in the Obelisk. */
export const eliteTierOk = (ilvl: number) => { return obeliskTierFor(ilvl) !== null; };
