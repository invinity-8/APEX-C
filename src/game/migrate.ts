/**
 * Upgrades older save games to the current STATE_VERSION.
 * v1 (APEX 0.1) → v2: adds day/night phase and phase rules.
 * v2 → v3 (APEX 0.7): removes the legacy Willpower resource (token.will, will-vessel items) – see stripLegacy().
 */
import { DEFAULT_PHASE_RULES, STATE_VERSION, type GameState } from './types.js';
import { reconcileEquipment } from './equipment.js';

/** APEX 3.8 – an item without its weight and without modifiers that only helped to carry more. */
function dropCarrying(i: Record<string, unknown>): boolean {
  let hit = false; if ('weightKg' in i) { delete i.weightKg; hit = true; }
  for (const k of ['mods', 'crafted'] as const) { const l = i[k]; if (Array.isArray(l) && l.some((m) => /^(carry|trailworn|featherweight)$/.test(String((m as { modId?: unknown })?.modId)))) { i[k] = l.filter((m) => !/^(carry|trailworn|featherweight)$/.test(String((m as { modId?: unknown })?.modId))); hit = true; } }
  return hit;
}

export function migrateState(raw: unknown): GameState {
  if (!raw || typeof raw !== 'object') throw new Error('Not a valid save file.');
  const data = raw as Record<string, unknown>;
  const required = ['config', 'day', 'hexes', 'tokens', 'teams', 'sites', 'events', 'knowledge', 'log'];
  for (const k of required) if (!(k in data)) throw new Error(`Field "${k}" is missing – not an APEX save game.`);
  const version = Number(data.version);
  if (version > STATE_VERSION || version < 1 || !Number.isInteger(version)) {
    throw new Error(`Save version ${String(data.version)} is not supported (expected ≤ ${STATE_VERSION}).`);
  }
  const state = structuredClone(data) as unknown as GameState;
  if (version < 2) {
    state.phase = 'day';
    state.config.phases = structuredClone(DEFAULT_PHASE_RULES);
    for (const e of state.log) e.phase ??= 'day';
  }
  state.phase ??= 'day';
  state.config.phases ??= structuredClone(DEFAULT_PHASE_RULES);
  stripLegacy(state);
  state.version = STATE_VERSION;
  return state;
}

/**
 * Legacy reader (APEX 0.7): removes the obsolete Willpower resource from a state IN PLACE and reports whether it
 * changed anything. Every other character field, item and resource is left untouched:
 *  - token.will is dropped;
 *  - "will-vessel" items become ordinary "misc" items (name, description, notes, quantity kept), their willCharge /
 *    willCapacity fields are dropped.
 * Used for every state the server reads (live state, snapshots, archives, imports) and for demo saves, so states
 * that are written again never contain Willpower. Archives in the database are not rewritten – they are cleaned
 * when they are read.
 */
export function stripLegacy(state: GameState): boolean {
  let changed = dropCube(state);
  for (const t of Object.values(state.tokens ?? {})) {
    const tok = t as unknown as Record<string, unknown>;
    if ('will' in tok) {
      delete tok.will;
      changed = true;
    }
    for (const i of [...(t.inventory ?? []), ...(t.stash ?? [])] as unknown as Array<Record<string, unknown>>) {
      if (i.kind === 'will-vessel') {
        i.kind = 'misc';
        changed = true;
      }
      if ('willCharge' in i || 'willCapacity' in i) {
        delete i.willCharge;
        delete i.willCapacity;
        changed = true;
      }
      // APEX 3.8: weight and carrying capacity are gone – also from what was made before
      if (dropCarrying(i)) changed = true;
    }
  }
  if (changed && typeof state.version === 'number' && state.version < STATE_VERSION) state.version = STATE_VERSION;
  return changed;
}

const CUBE_BASE = 'apex-imperial-transmutation-cube';
/** APEX 3.4 – the Transmutation Cube is gone: every currency works for everybody. Its fragments become Arcane Fragments. */
export function dropCube(state: GameState): boolean {
  let changed = false;
  for (const t of Object.values(state.tokens ?? {})) {
    const old = t as typeof t & { cubeAccess?: unknown; cubeProgression?: unknown; currency?: Record<string, number> };
    const has = (l?: Array<{ baseId?: string }>) => !!l?.some((i) => i.baseId === CUBE_BASE);
    if (!('cubeAccess' in old || 'cubeProgression' in old || old.currency?.cubeFragment !== undefined || has(t.stash) || has(t.inventory))) continue;
    changed = true;
    delete old.cubeAccess; delete old.cubeProgression;
    const n = old.currency?.cubeFragment;
    if (n !== undefined) { const { cubeFragment: _gone, ...rest } = old.currency!; void _gone; t.currency = { ...rest, fragment: (rest.fragment ?? 0) + Math.max(0, n) }; }
    if (t.stash?.some((i) => i.baseId === CUBE_BASE)) t.stash = t.stash.filter((i) => i.baseId !== CUBE_BASE);
    if (t.inventory.some((i) => i.baseId === CUBE_BASE)) { t.inventory = t.inventory.filter((i) => i.baseId !== CUBE_BASE); reconcileEquipment(t); }
  }
  for (const r of Object.keys(state.itemRules ?? {})) if (r.startsWith('cubeLevel')) { delete (state.itemRules as Record<string, unknown>)[r]; changed = true; }
  return changed;
}
