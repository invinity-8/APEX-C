/**
 * Combat feedback for the battle map (APEX 1.6): short-lived visual events – a hit with its damage number, a miss,
 * a critical hit, healing, a buff, an area spell – that clients animate (floating numbers, a streak from the attacker,
 * a burst over the area). Creatures are referred to by participant id (`pc-<token>` / `npc-<id>`); a client only
 * animates what it can see. The scene keeps the last few events for a short while.
 */
import type { GameState } from './types.js';

export type FxElement = 'fire' | 'cold' | 'lightning' | 'thunder' | 'radiant' | 'necrotic' | 'acid' | 'poison' | 'psychic' | 'force' | 'physical' | 'heal' | 'arcane';
export interface SceneFx {
  id: string;
  /** Epoch milliseconds. */
  at: number;
  kind: 'hit' | 'crit' | 'miss' | 'heal' | 'buff' | 'debuff' | 'resist' | 'area' | 'move' | 'act'
    /** APEX 4.1 – somebody points at a hex (Ctrl + middle mouse button); `label` = who, `color` = theirs */
    | 'ping'
    /** APEX 4.2 – somebody casts: the whole show (gesture, flight, impact); the blows, marks and healing of the same cast carry its `cast` id and wait for it */
    | 'spell'
    /** APEX 4.7 – an animal of the land is petted: it comes close, hearts rise (`label` = which) */
    | 'pet'
    /** APEX 4.4 – something was found: the pictures rise over the hero */
    | 'loot'
    /** a spell is held ready in the hand (label '' = put away) */
    | 'hold';
  /** The cast an event belongs to. */
  cast?: string;
  /** spell / hold: what is cast, by whom (the class shapes the gesture) and at whom, in order, repeats allowed (darts, rays). */
  spell?: { name: string; level?: number; cls?: string; targets?: string[]; shape?: string; /** feet: a leap from here */ leap?: { x: number; y: number } };
  color?: string;
  /** APEX 3.1 – move: the way the creature really took (start first), so clients can walk the figure along it. */
  path?: Array<{ x: number; y: number }>;
  /** Move: the hidden creature is not drawn for this viewer beyond the path. */
  gone?: boolean;
  from?: string;
  to?: string;
  /** Area: centre and size. */
  point?: { x: number; y: number };
  sizeFt?: number;
  /** Area: the hexes it covers (hex keys), drawn as a coloured flash. */
  hexes?: string[];
  amount?: number;
  /** loot: coins and orbs (`orb`) or things (`base`), how many */
  got?: Array<{ orb?: string; base?: string; n: number; name: string; kind?: string; rarity?: string }>;
  /** Short label (spell or effect name). */
  label?: string;
  element: FxElement;
  /** Melee or ranged (spells and bows draw a streak from the attacker). */
  ranged?: boolean;
}

const KEEP = 40;
const MAX_AGE_MS = 20_000;

const ELEMENTS: FxElement[] = ['fire', 'cold', 'lightning', 'thunder', 'radiant', 'necrotic', 'acid', 'poison', 'psychic', 'force'];
/** Element from a damage text ("2d6 fire", "Fire Bolt"); weapons are physical, other spells arcane. */
export function elementOf(text: string | undefined, spell = false): FxElement {
  const t = (text ?? '').toLowerCase();
  const hit = ELEMENTS.find((e) => t.includes(e));
  if (hit) return hit;
  if (/flame|fire|burn|scorch/.test(t)) return 'fire';
  if (/frost|ice|cold/.test(t)) return 'cold';
  if (/shock|lightning|thunder/.test(t)) return 'lightning';
  return spell ? 'arcane' : 'physical';
}

export function pushFx(state: GameState, sceneId: string, events: Array<Omit<SceneFx, 'id' | 'at'>>, now = Date.now()) {
  if (!events.length) return;
  const old = (state.sceneFx?.[sceneId] ?? []).filter((f) => now - f.at < MAX_AGE_MS);
  const add = events.map((e, i) => ({ ...e, id: `vfx-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}-${i}`, at: now + i * 120 }));
  state.sceneFx = { ...(state.sceneFx ?? {}), [sceneId]: [...old, ...add].slice(-KEEP) };
}

/** The events of one cast: everything new since `before` belongs to it, and the show stands in front. */
export function wrapCast(state: GameState, sceneId: string, before: Set<string>, info: { from: string; spell: NonNullable<SceneFx['spell']>; element: FxElement; point?: { x: number; y: number }; sizeFt?: number }, now = Date.now()): void {
  const list = state.sceneFx?.[sceneId] ?? [], fresh = list.filter((f) => !before.has(f.id)), cast = `cast-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`, area = fresh.find((f) => f.kind === 'area');
  const targets = info.spell.targets?.length ? info.spell.targets : [...new Set(fresh.flatMap((f) => (f.to && f.to !== info.from ? [f.to] : [])))];
  for (const f of fresh) f.cast = cast;
  const show: SceneFx = { id: cast, at: Math.min(now, ...fresh.map((f) => f.at)) - 1, kind: 'spell', from: info.from, cast, element: info.element, label: info.spell.name, ranged: true, spell: { ...info.spell, targets }, ...(info.point ?? area?.point ? { point: info.point ?? area!.point } : {}), ...(area?.hexes ? { hexes: area.hexes } : {}), ...(info.sizeFt ?? area?.sizeFt ? { sizeFt: info.sizeFt ?? area!.sizeFt } : {}) };
  state.sceneFx = { ...(state.sceneFx ?? {}), [sceneId]: [...list.filter((f) => before.has(f.id)), show, ...fresh].slice(-KEEP) };
}
export const fxIds = (state: Pick<GameState, 'sceneFx'>, sceneId: string) => new Set((state.sceneFx?.[sceneId] ?? []).map((f) => f.id));

/** Events still worth animating for a snapshot. */
export const recentFx = (state: Pick<GameState, 'sceneFx'>, sceneId: string, now = Date.now()) => (state.sceneFx?.[sceneId] ?? []).filter((f) => now - f.at < MAX_AGE_MS);

/**
 * What one player may see of the events (APEX 3.1). `seen`: creatures in view now. A move shows only the points in
 * sight; a creature that walked out of view still shows the part before it (`gone`), an unnoticed sneaking one nothing.
 */
export function fxFor(list: SceneFx[], seen: Set<string>, inSight: (p: { x: number; y: number }) => boolean, sneaking: (actor: string) => boolean): SceneFx[] {
  return list.flatMap((f): SceneFx[] => {
    if (f.kind === 'move') {
      if (!f.to || !f.path) return [];
      if (!seen.has(f.to) && sneaking(f.to)) return [];
      const path = f.path.filter(inSight);
      if (!path.length) return [];
      // the distance would tell how far it went on unseen
      const whole = path.length === f.path.length;
      return [{ ...f, path, ...(whole ? {} : { amount: undefined }), ...(seen.has(f.to) ? {} : { gone: true }) }];
    }
    if (f.kind === 'hold') return f.from && seen.has(f.from) ? [f] : [];
    // a cast: whoever is out of sight is left out of it; the place alone is enough to see an explosion
    if (f.kind === 'spell') { const targets = (f.spell?.targets ?? []).filter((a) => seen.has(a)), from = f.from && seen.has(f.from), place = !!f.point && inSight(f.point); return from || targets.length || place ? [{ ...f, ...(from ? {} : { from: undefined }), ...(place ? {} : { point: undefined, hexes: undefined }), spell: { ...f.spell!, targets } }] : []; }
    if (f.to && !seen.has(f.to)) return [];
    if (f.from && !seen.has(f.from)) return f.to ? [{ ...f, from: undefined }] : [];
    return [f];
  });
}
