/**
 * Scene time and initiative – the rules behind "Game" on battle and region maps.
 *
 *  - Every scene has its own clock (day, day/night phase, battle lighting). The Arena's day/night and
 *    movement points are never read or changed here.
 *  - Battle maps start in initiative: when characters arrive, everyone rolls d20 + initiative
 *    modifier (rolled on the server). The order is fixed; each player ends their own turn, the next
 *    turn starts automatically. The GM can end initiative (free movement) and start it again.
 *  - Movement budgets are per "epoch": one turn in initiative (speed in feet), unlimited outside
 *    initiative on battle maps, one day on region maps (8 hexes at speed 30).
 */
import { orderParticipants } from './sceneOperations.js';
import { activeActors, blockOf } from './sceneActions.js';
import { concentrationOf, endConcentration, onTurnStart } from './combatEffects.js';
import { heldSpell } from './ready.js';
import type { GameState, SceneClockState, SceneEncounter, SceneEncounterParticipant } from './types.js';

import { SKIES, WEATHER_FX, weatherMix, weatherText, type Weather, type WeatherFx } from './worldTime.js';
export const defaultClock = (): SceneClockState => ({ day: 1, phase: 'day', lighting: 'bright', version: 0 });
export const clockOf = (state: Pick<GameState, 'sceneClocks'>, sceneId: string): SceneClockState => ({ ...defaultClock(), ...(state.sceneClocks?.[sceneId] ?? {}) });
export const activeEncounter = (state: Pick<GameState, 'sceneEncounters'>, sceneId: string): SceneEncounter | null => {
  const e = state.sceneEncounters?.[sceneId];
  return e && e.status === 'active' ? e : null;
};

type Result = { ok: true; state: GameState; message?: string } | { ok: false; error: string };

export function setClock(prev: GameState, sceneId: string, expectedVersion: number, change: { phase?: 'day' | 'night'; nextDay?: boolean; lighting?: SceneClockState['lighting']; weather?: Weather; weatherFx?: WeatherFx[]; followTime?: boolean }): Result {
  const clock = clockOf(prev, sceneId);
  if (clock.version !== expectedVersion) return { ok: false, error: 'The scene time changed. Refresh and try again.' };
  const next: SceneClockState = { ...clock, version: clock.version + 1 };
  if (change.nextDay) { next.day = clock.day + 1; next.phase = 'day'; }
  else if (change.phase) next.phase = change.phase;
  if (change.lighting) { next.lighting = change.lighting; next.followTime = false; }
  if (change.followTime !== undefined) next.followTime = change.followTime;
  if (change.weather || change.weatherFx) {
    // APEX 2.6 – a sky plus any rain / fog / snow; an old single weather is split into both
    const mix = weatherMix(change.weather ?? clock.weather, change.weatherFx ?? (change.weather && !SKIES.includes(change.weather as never) ? undefined : clock.weatherFx));
    next.weather = mix.sky; next.weatherFx = WEATHER_FX.filter((k) => mix[k]);
  }
  const state = structuredClone(prev);
  state.sceneClocks = { ...(state.sceneClocks ?? {}), [sceneId]: next };
  return { ok: true, state, message: change.nextDay ? `Day ${next.day} begins – travel is restored.` : change.phase ? `${next.phase === 'night' ? 'Night' : 'Day'} falls on the scene.` : change.weather || change.weatherFx ? `Weather: ${weatherText(weatherMix(next.weather, next.weatherFx))}.` : change.followTime ? 'Lighting follows the time of day.' : `Lighting: ${next.lighting}.` };
}

export interface InitiativeEntry { tokenId: string; name: string; roll: number; bonus: number }
const participantOf = (e: InitiativeEntry): SceneEncounterParticipant => ({ id: `pc-${e.tokenId}`, name: e.name.slice(0, 80), tokenId: e.tokenId, initiative: e.roll + e.bonus, bonus: e.bonus, visible: true });

/**
 * Arrivals join initiative. Without an active encounter a new one starts (order by the rolls);
 * otherwise new characters are inserted into the running order without changing whose turn it is.
 */
export function joinInitiative(prev: GameState, sceneId: string, encounterId: string, entries: InitiativeEntry[], title = 'Initiative'): Result {
  const current = activeEncounter(prev, sceneId);
  const fresh = entries.filter((e) => prev.tokens[e.tokenId] && !current?.participants.some((p) => p.tokenId === e.tokenId));
  if (!fresh.length) return { ok: true, state: prev };
  const state = structuredClone(prev);
  if (!current) {
    state.sceneEncounters = { ...(state.sceneEncounters ?? {}), [sceneId]: { id: encounterId, sceneId, title, round: 1, turnIndex: 0, version: 1, turnSerial: 1, status: 'active', participants: orderParticipants(fresh.map(participantOf)) } };
    return { ok: true, state, message: 'Initiative rolled.' };
  }
  const e = state.sceneEncounters![sceneId];
  const activeId = e.participants[e.turnIndex]?.id;
  e.participants = orderParticipants([...e.participants, ...fresh.map(participantOf)]);
  e.turnIndex = Math.max(0, e.participants.findIndex((p) => p.id === activeId));
  e.version++;
  return { ok: true, state, message: `${fresh.map((f) => f.name).join(', ')} joined initiative.` };
}

/**
 * Ends a turn. Players end their own part of the current block (consecutive characters act together); the block
 * – and with it the turn – ends when every character in it is done. `force` (GM “Next turn”) ends the whole block.
 */
export function endTurn(prev: GameState, sceneId: string, encounterId: string, turnSerial: number, controls: (tokenId: string) => boolean, force = false, only?: string): Result {
  const e = activeEncounter(prev, sceneId);
  if (!e || e.id !== encounterId) return { ok: false, error: 'Initiative is not running in this scene.' };
  if ((e.turnSerial ?? 0) !== turnSerial) return { ok: false, error: 'The turn already changed.' };
  const active = e.participants[e.turnIndex];
  if (!active) return { ok: false, error: 'Nobody is in the initiative order.' };
  const block = blockOf(e);
  const open = activeActors(e);
  const state = structuredClone(prev);
  const enc = state.sceneEncounters![sceneId];
  if (!force) {
    // the character that ends its part (one of a block may finish earlier; the others keep acting)
    const mine = open.find((id) => (only ? id === only : true) && (controls(e.participants.find((p) => p.id === id)?.tokenId ?? '') || (!!only && !e.participants.find((p) => p.id === id)?.tokenId && controls(''))));
    if (!mine) return { ok: false, error: `It is ${open.map((id) => e.participants.find((p) => p.id === id)?.name).join(' & ') || active.name}'s turn.` };
    if (open.length > 1) {
      enc.blockDone = [...(enc.blockDone ?? []), mine];
      enc.version++;
      const name = e.participants.find((p) => p.id === mine)?.name ?? 'Character';
      return { ok: true, state, message: `${name} is done – waiting for ${open.filter((id) => id !== mine).map((id) => e.participants.find((p) => p.id === id)?.name).join(' & ')}.` };
    }
  }
  // APEX 3.3: the surprise of the first round is over after the lost turn
  for (const id of block) { const list = state.sceneEffects?.[sceneId]?.[id]; if (list?.some((x) => x.key === 'surprised')) state.sceneEffects![sceneId][id] = list.filter((x) => x.key !== 'surprised'); }
  enc.turnIndex += Math.max(1, block.length);
  if (enc.turnIndex >= enc.participants.length) { enc.turnIndex = 0; enc.round++; }
  enc.turnSerial = (enc.turnSerial ?? 0) + 1;
  enc.blockDone = [];
  // the new active creatures get their reaction back (5e: it refreshes at the start of your turn); effects that
  // last "until the start of its next turn" end, turn-counted effects tick, readied actions lapse
  const endedFx: string[] = [];
  let lapsed = '';
  for (const id of blockOf(enc)) {
    if (enc.reactions?.[id] !== undefined) { const { [id]: _r, ...rest } = enc.reactions; void _r; enc.reactions = rest; }
    endedFx.push(...onTurnStart(state, sceneId, id));
    const ready = state.sceneReadied?.[sceneId]?.[id];
    if (ready) {
      dropReadied(state, sceneId, id);
      lapsed += ` The readied ${ready.label ?? 'action'} of ${enc.participants.find((p) => p.id === id)?.name ?? 'a creature'} lapses.`;
    }
  }
  void endedFx;
  enc.version++;
  const names = blockOf(enc).map((id) => enc.participants.find((p) => p.id === id)?.name).join(' & ');
  return { ok: true, state, message: `${names}'s turn${enc.turnIndex === 0 ? ` · round ${enc.round}` : ''}.${lapsed}` };
}

/** Takes a readied action away; a spell that was held ends its concentration. */
export function dropReadied(state: GameState, sceneId: string, actor: string) {
  const ready = state.sceneReadied?.[sceneId]?.[actor];
  if (!ready) return;
  const rest = { ...state.sceneReadied![sceneId] };
  delete rest[actor];
  state.sceneReadied = { ...state.sceneReadied, [sceneId]: rest };
  if (ready.kind === 'spell' && concentrationOf(state, sceneId, actor)?.spell === heldSpell(ready.label)) endConcentration(state, sceneId, actor);
}

export function endInitiative(prev: GameState, sceneId: string): Result {
  const e = activeEncounter(prev, sceneId);
  if (!e) return { ok: false, error: 'Initiative is not running.' };
  const state = structuredClone(prev);
  const enc = state.sceneEncounters![sceneId];
  enc.status = 'ended';
  // APEX 3.3: whoever is still alive keeps the peace until somebody strikes again
  for (const x of state.sceneEnemies?.[sceneId] ?? []) if (!x.defeated) x.calm = true;
  enc.version++;
  enc.turnSerial = (enc.turnSerial ?? 0) + 1;
  for (const id of Object.keys(state.sceneReadied?.[sceneId] ?? {})) dropReadied(state, sceneId, id);
  return { ok: true, state, message: 'Initiative ended – free movement.' };
}

export type MovementMode = 'turn' | 'free' | 'day';
export interface MovementEpoch { mode: MovementMode; epoch: string; canMove: boolean; reason?: string; allowanceFt?: number }

/**
 * Which movement budget applies. `epoch` is checked again inside the database transaction against
 * the stored game state, so a turn change between check and write can never be exploited.
 */
export function movementEpoch(state: Pick<GameState, 'sceneEncounters' | 'sceneClocks'>, sceneId: string, category: 'battle' | 'region', tokenId: string, gm: boolean): MovementEpoch {
  if (category === 'region') return { mode: 'day', epoch: `d:${clockOf(state, sceneId).day}`, canMove: true };
  const e = activeEncounter(state, sceneId);
  if (!e) return { mode: 'free', epoch: 'free', canMove: true };
  const active = e.participants[e.turnIndex];
  const epoch = `t:${e.id}:${e.turnSerial ?? 0}`;
  if (activeActors(e).includes(`pc-${tokenId}`)) return { mode: 'turn', epoch, canMove: true };
  void gm; // in initiative only the active creature moves – the GM places a figure to correct a position
  return { mode: 'turn', epoch, canMove: false, reason: active ? `Wait for your turn – it is ${active.name}'s turn.` : 'Nobody is in the initiative order.' };
}

/** Allowance for one epoch: speed (ft) per turn, unlimited when free, 8 hexes × 3 mi per day at speed 30. */
export function epochAllowance(mode: MovementMode, speedFt: number): number {
  if (mode === 'free') return 1_000_000;
  if (mode === 'turn') return Math.max(0, speedFt);
  return Math.max(0, (speedFt / 30) * 8 * 3);
}

/** d20 + modifier from the sheet: "Initiative" combat value, else the Dexterity modifier. */
export function initiativeBonus(sheet: { combat: Array<{ label: string; value: string }>; attributes: Array<{ name: string; modifier: string }> } | null): number {
  const parse = (v: string | undefined) => { const m = /^\s*([+-−]?\s*\d{1,2})/.exec(v ?? ''); return m ? Number(m[1].replace(/[\s−]/g, (c) => (c === '−' ? '-' : ''))) : null; };
  const init = parse(sheet?.combat.find((c) => /^initiative/i.test(c.label))?.value);
  if (init !== null) return init;
  return parse(sheet?.attributes.find((a) => /^dex/i.test(a.name))?.modifier) ?? 0;
}
