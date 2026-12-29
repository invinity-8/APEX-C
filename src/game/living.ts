/**
 * APEX 3.8 – one source for made-up fights: “Create random encounter” and the Obelisk draw from the same lands, “What
 * happens” and enemy groups as the scene editor. A band is measured to the party: somebody with a class leads, foot
 * soldiers follow, and nobody faces twenty enemies of their own level. Same seed → same fight.
 */
import { hideGoodies } from '../campaign/goodies.js';
import { BIOMES, biomeDef } from '../campaign/biomes.js';
import { craftOf } from '../campaign/crafts.js';
import { hexCentre, hexSceneMap } from '../campaign/hexScene.js';
import type { MapNode, SceneMap } from '../campaign/maps.js';
import { SITUATIONS, buildSituation, recommendedGroups, situation } from '../campaign/situations.js';
import { findBlock, statBlock, type StatBlock } from './bestiary.js';
import { crXp, partyThreshold, rate, type Difficulty, type EncounterEntry } from './encounters.js';
import { allGroups, type EnemyGroup } from './groups.js';
import { classedId, concreteId } from './npcClasses.js';

export interface LivingInput { biome: string | 'any'; sit: string | 'any'; group: string | 'any'; difficulty: Difficulty; partySize: number; partyLevel: number; seed: number; blocks: StatBlock[]; groups?: EnemyGroup[]; radius?: number; /** more than one band when the budget allows it */ bands?: number }
export interface LivingEntry extends EncounterEntry { /** which place of the situation it holds */ spot: number }
export interface LivingProposal { name: string; biome: string; sit: string; groups: string[]; radius: number; seed: number; entries: LivingEntry[]; budget: number; rating: ReturnType<typeof rate> }

const rng = (seed: number) => { let s = (seed >>> 0) || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const MAX = 14;

/** A band cut to the budget: its leaders first, then as many followers as fit; too few, and more of them come. */
export function fitGroup(g: EnemyGroup, o: { budget: number; partySize: number; partyLevel: number; blocks: StatBlock[]; room?: number; have?: number[] }): EncounterEntry[] {
  const room = o.room ?? MAX, have = o.have ?? [], out: EncounterEntry[] = [], xps = () => [...have, ...out.map((e) => e.xp)], fits = (xp: number) => rate([...xps(), xp], o.partySize, o.partyLevel).adjusted <= o.budget * 1.1;
  const block = (id: string) => { const c = concreteId(id, o.partyLevel); return findBlock(o.blocks, c) ?? statBlock({ enemyLibrary: o.blocks }, c); };
  const add = (b: StatBlock, role: EncounterEntry['role']) => out.push({ templateId: b.id, name: b.name, cr: b.cr, xp: crXp(b.cr), role });
  const list = g.members.map((m) => ({ ...m, b: block(m.templateId) })).filter((m): m is typeof m & { b: StatBlock } => !!m.b).sort((a, b) => crXp(b.b.cr) - crXp(a.b.cr)), top = list[0]; if (!top) return [];
  const isLeader = (m: (typeof list)[number]) => m.count === 1 && list.length > 1 && (!!m.b.talent || m === top);
  // a leader too strong for this party comes at a lower level
  // a band is more than its leader: room for at least two who follow
  const crew = list.filter((m) => !isLeader(m)).map((m) => crXp(m.b.cr)).sort((a, b) => a - b)[0], leads = (xp: number) => rate([...xps(), xp, ...(crew !== undefined ? [crew, crew] : [])], o.partySize, o.partyLevel).adjusted <= o.budget * 1.1;
  const lowered = (id: string): StatBlock | undefined => { const c = classedId(id); if (!c) return undefined; const l0 = classedId(concreteId(id, o.partyLevel))!.level as number; for (let l = l0 - 1; l >= 1; l--) { const b = block(`${c.base}--${c.cls}-${l}`); if (b && leads(crXp(b.cr))) return b; } return undefined; };
  for (const m of list.filter(isLeader)) if (out.length < room) { if (leads(crXp(m.b.cr))) add(m.b, out.length ? 'support' : 'leader'); else { const low = lowered(m.templateId); if (low) add(low, out.length ? 'support' : 'leader'); } }
  const troops = list.filter((m) => !isLeader(m)).reverse(), line = troops.length ? troops : list;
  for (const m of line) for (let i = 0; i < m.count && out.length < room; i++) if (fits(crXp(m.b.cr))) add(m.b, 'troop');
  for (let guard = 0; guard < 40 && out.length < room && rate(xps(), o.partySize, o.partyLevel).adjusted < o.budget * 0.85; guard++) { const c = line.filter((m) => fits(crXp(m.b.cr))); if (!c.length) break; add(c[guard % c.length].b, 'troop'); }
  // nobody else fits: the leader comes alone after all
  if (!out.length && fits(crXp(top.b.cr))) add(top.b, 'leader');
  // still far too weak (high levels): foot soldiers learn a trade, one after the other
  for (let i = 0; i < out.length && rate(xps(), o.partySize, o.partyLevel).adjusted < o.budget * 0.8; i++) {
    const e = out[i]; if (e.role !== 'troop') continue; const base = classedId(e.templateId)?.base ?? e.templateId, b0 = block(base); if (!b0 || !/humanoid|undead|giant|fiend/i.test(b0.type)) continue;
    const cls = (['fighter', 'ranger', 'barbarian', 'rogue'] as const)[i % 4]; for (let l = o.partyLevel; l >= 1; l--) { const b = block(`${base}--${cls}-${l}`); if (!b || crXp(b.cr) <= e.xp) break; const rest = [...have, ...out.filter((_, j) => j !== i).map((x) => x.xp), crXp(b.cr)]; if (rate(rest, o.partySize, o.partyLevel).adjusted <= o.budget * 1.1) { out[i] = { ...e, templateId: b.id, name: b.name, cr: b.cr, xp: crXp(b.cr) }; break; } }
  }
  return out;
}

/** A whole fight: where, what happens, who. What is left open is drawn so that it fits together. */
export function proposeLiving(o: LivingInput): LivingProposal {
  const r = rng(o.seed * 104729 + 17); for (let i = 0; i < 3; i++) r(); const pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length) % l.length], groups = allGroups(o.groups), known = (id: string) => groups.find((g) => g.id === id);
  const wanted = o.group !== 'any' ? known(o.group) : undefined;
  let sit = o.sit !== 'any' && situation(o.sit) ? o.sit : '', biome = o.biome !== 'any' && biomeDef(o.biome) ? o.biome : '';
  if (!sit) { const suits = wanted ? SITUATIONS.filter((s) => s.group === wanted.id) : []; sit = pick(suits.length ? suits : SITUATIONS).id; }
  if (!biome) { // the chosen people decide where they live; else any land, the planes now and then
    const home = wanted ? BIOMES.filter((b) => recommendedGroups(null, b.id).includes(wanted.id)) : [], far = r() < 0.25; biome = pick(home.length ? home : BIOMES.filter((b) => (b.family === 'Planes') === far)).id; }
  const budget = partyThreshold(o.partySize, o.partyLevel, o.difficulty), fit = recommendedGroups(sit, biome).map(known).filter((g): g is EnemyGroup => !!g);
  // the best measured of the people who belong here (a little luck keeps it varied)
  const tryOut = (g: EnemyGroup, have: number[], room: number) => { const e = fitGroup(g, { budget, partySize: o.partySize, partyLevel: o.partyLevel, blocks: o.blocks, room, have }), a = e.length ? rate([...have, ...e.map((x) => x.xp)], o.partySize, o.partyLevel).adjusted / Math.max(1, budget) : 9; return { g, e, score: (a > 1 ? (a - 1) * 3 : 1 - a) + r() * 0.12 }; };
  const plans = (wanted ? [wanted] : fit).map((g) => tryOut(g, [], MAX)).filter((x) => x.e.length).sort((a, b) => a.score - b.score), first = plans[0] && plans.filter((p) => p.score <= plans[0].score + 0.2)[0];
  let entries: LivingEntry[] = (first?.e ?? []).map((e) => ({ ...e, spot: 0 })); const used = first ? [first.g.id] : [];
  if (!entries.length) { const cheap = o.blocks.filter((b) => crXp(b.cr) >= 25).sort((a, b) => crXp(a.cr) - crXp(b.cr))[0]; if (cheap) entries = [{ templateId: cheap.id, name: cheap.name, cr: cheap.cr, xp: crXp(cheap.cr), role: 'troop', spot: 0 }]; }
  // a second band where there is room for one
  if ((o.bands ?? 2) > 1 && !wanted && entries.length <= 6) { const have = entries.map((e) => e.xp), more = plans.slice(1).map((p) => tryOut(p.g, have, MAX - entries.length - 2)).filter((x) => x.e.length > 1 && x.score < (first?.score ?? 0) - 0.05).sort((a, b) => a.score - b.score)[0]; if (more) { entries.push(...more.e.map((e) => ({ ...e, spot: 1 }))); used.push(more.g.id); } }
  const s = situation(sit)!, radius = o.radius ?? (entries.length > 8 || o.partySize > 5 ? 22 : 20);
  return { name: `${s.label} – ${biomeDef(biome)!.label.replace(/ \(.*\)$/, '')}`.slice(0, 80), biome, sit, groups: used, radius, seed: o.seed, entries, budget, rating: rate(entries.map((e) => e.xp), o.partySize, o.partyLevel) };
}

/** The map of a proposal, dressed in its land, and the places where its people stand. */
export function livingMap(base: SceneMap, p: Pick<LivingProposal, 'biome' | 'sit' | 'radius'>, seed: number): { map: SceneMap; spots: Array<{ x: number; y: number; up?: number }> } | null {
  const plan = buildSituation(p.sit, p.biome, p.radius, seed); if (!plan) return null; const b = biomeDef(p.biome)!;
  const map: SceneMap = { ...hexSceneMap(base, plan.hex), craft: craftOf(p.biome), ...(b.palette ? { palette: b.palette } : {}) }, at = hexCentre(map, plan.start);
  const spawn: MapNode = { id: 'entry', x: at.x, y: at.y, label: 'Arrival', description: '', kind: 'spawn', visible: false, width: 50, height: 50, targetScene: null }; map.nodes = [spawn]; map.nodes.push(...hideGoodies(map, 2 + (seed % 2), seed));
  return { map, spots: [...plan.foes.map((h) => hexCentre(map, h)), ...(plan.above ?? []).map((l) => ({ ...hexCentre(map, l.at), up: l.up }))] };
}
