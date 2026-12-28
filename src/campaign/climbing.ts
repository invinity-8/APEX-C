/**
 * APEX 3.3 – getting over and up things with an Athletics check (pure): vaulting low obstacles, climbing trees, walls,
 * roofs and statues. Which tile lets you do what, how high it is, how hard it is, and what a slip costs.
 */
const FT: Array<[RegExp, number, number]> = [ // tiles, feet up to the top, DC
  [/^(tree|birch|deadtree|palm|oldtree)$/, 20, 10], [/^(giantoak|giantpine)$/, 35, 10], [/^pine$/, 25, 10], [/^orchard$/, 10, 10],
  [/^(boulder|crates|barrels|cratestack|barrelstack|haystack|haybales|woodpile|lumber|cart|merchantcart|minecart|goods|bricks|mossrock)$/, 5, 10],
  [/^(coveredwagon|stalagmite|palisade|hedge|catapult|sarcophagus|tent|yurt|pavilion|stall|bookshelf)$/, 10, 10],
  [/^(wall|timberwall|logwall|crackedwall|cavewall|ruinwall|pillar|obelisk|totem|watchpost|shrine|window)$/, 15, 15], [/^(statue|lionstatue|equestrian|saint)$/, 10, 15],
  [/^(cottage|shop|barn|coop|stable)$/, 15, 15], [/^(townhouse|timberhouse|citywall|windmill|belltower|tower|watergate)$/, 25, 15],
];
/** How high a creature can climb up on this tile (0: nothing to climb). */
export const climbFt = (id: string | undefined): number => (id ? FT.find(([re]) => re.test(id))?.[1] ?? 0 : 0);
export const climbDc = (id: string | undefined): number => (id ? FT.find(([re]) => re.test(id))?.[2] ?? 10 : 10);

const HARD = /^(lava|lavafield|pit|deep|chasm|canalwater|well|campfire|brazier|hearth|forge|cookpot|cauldron|vat|bars|portcullis|foldscreen|pillar|statue|lamppost|cage|gallows|ironmaiden|mimic|banner|tavernsign|noticeboard|scarecrow|saint|telescope|orrery|magicmirror|standmirror|windmill|cactus|fountain|obelisk|totem|dummy|crystals|bloodaltar|stalagmite|runestone)$/;
/** A low obstacle that walkers can get over in one go (tables, barrels, fences, a boulder, through a window). */
export const vaultable = (t: { id: string; cost: number | null; blocksSight?: boolean } | undefined): boolean => !!t && t.cost === null && (!t.blocksSight || t.id === 'window') && !HARD.test(t.id) && climbFt(t.id) <= 15;

export interface PathCheck { at: number; kind: 'climb' | 'jump' | 'vault'; dc: number; ft: number; tile?: string; label?: string }
const diceFor = (ft: number) => { const n = Math.min(20, Math.floor(ft / 10)); return n > 0 ? `${n}d6` : null; };
const HARM: Record<string, string> = { lava: '4d10 fire', lavafield: '4d10 fire', pit: '2d6', chasm: '2d6' };
/** What failing can cost (null: only the way ends there). */
export const riskOf = (c: PathCheck): string | null => (c.kind === 'climb' ? diceFor(c.ft) : c.kind === 'jump' ? HARM[c.tile ?? ''] ?? null : null);
export const chanceOf = (dc: number, bonus: number) => Math.max(5, Math.min(100, Math.round((21 - (dc - bonus)) * 5)));
/** “climb 20 ft: Athletics DC 10 (70 %) – risk 2d6 damage when falling” */
export function checkText(c: PathCheck, bonus?: number): string {
  const what = c.kind === 'climb' ? `climb ${c.ft} ft` : c.kind === 'jump' ? `jump ${c.ft} ft` : `over the ${(c.label ?? 'obstacle').toLowerCase()}`, risk = riskOf(c);
  return `${what}: Athletics DC ${c.dc}${bonus === undefined ? '' : ` (${chanceOf(c.dc, bonus)} %)`}${risk ? ` – risk ${risk} damage when falling` : ''}`;
}
export const CHECK_ICON = { climb: '🧗', jump: '🤸', vault: '🤸' } as const;
/** Client: how a move onto this hex works at this aim height – up a tree or a wall for walkers (else the usual mode). */
export function modeFor<M extends { fly?: boolean; climb?: boolean; athletics?: boolean }>(mode: M, goal: string, tile: string | undefined, aimFt: number, here?: { key: string; alt: number }): { mode: M & { into?: string; rise?: number }; extraFt: number } {
  const alt = here?.alt ?? 0, each = mode.climb ? 1 : 2;
  if (mode.fly || (!aimFt && !alt)) return { mode, extraFt: 0 };
  const rise = Math.min(aimFt, climbFt(tile)), same = here?.key === goal;
  if (!rise) return { mode, extraFt: alt * each };
  return { mode: { ...mode, into: goal, ...(same && rise <= alt ? {} : { rise }) }, extraFt: (same ? Math.abs(rise - alt) : rise + alt) * each };
}
/** What the way holds besides walking: checks, risks and long drops – one line for the pointer. */
export const wayText = (checks: PathCheck[], drops: number[], bonus?: number) => [...checks.map((c) => checkText(c, bonus)), ...drops.map((ft) => `jump down ${ft} ft${diceFor(ft) ? `: ${diceFor(ft)} falling damage` : ''}`)].join(' · ');
/** APEX 3.3 – woods are not planted by ruler: some trees are young, a few are giants (`roll` 0 … 1). */
export const sized = (id: string, roll: number): string => (id === 'tree' ? (roll < 0.16 ? 'youngtree' : roll > 0.93 ? 'giantoak' : id) : id === 'pine' ? (roll < 0.16 ? 'youngpine' : roll > 0.92 ? 'giantpine' : id) : id);
