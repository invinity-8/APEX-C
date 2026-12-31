/**
 * APEX 3.1 – the stage: what the creatures did is played one after the other, instead of everything jumping to the end
 * result at once. Several steps of the enemies often arrive in one update; the stage keeps a figure where it was (and
 * its old hit points) until its turn to move or be hit has come, walks it along the way it really took, and only then
 * shows the blow. Purely the viewer's picture – rules and permissions always use the real snapshot.
 */
import { useEffect, useReducer, useRef } from 'react';
import type { SceneSnapshot } from '../server/sceneRuntime';
import type { SceneFigure } from '../server/sceneLocal';
import type { SceneFx } from '../game/sceneFx';
import { waitFor } from '../game/spellStyle';

export interface Walk { id: string; path: Array<{ x: number; y: number }>; dur: number }
interface Beat { fx: SceneFx[]; actor: string; move?: SceneFx; dur: number; pause: number; /** APEX 3.8 – ms of announcing before it happens: who is about to do what to whom */ wind?: number; /** APEX 4.2 – a cast: its show starts at once, what it does to anybody counts when it arrives (`wind`) */ cast?: string }
export interface Caption { id: string; text: string; tone: 'move' | 'attack' | 'act'; /** the same in parts, for the plate */ who?: string; foe?: boolean; verb?: string; target?: string; result?: string; good?: boolean; pending?: boolean }
export interface StageView { figures: SceneFigure[]; fx: SceneFx[]; walks: Record<string, Walk>; caption: Caption | null; busy: boolean; /** who acts on whom right now */ focus?: { from?: string; to: string[] } }

const STEP_MS = 210;
/** A longer queue than this is played faster. */
const PATIENCE_MS = 9000;
export const actorOfFigure = (f: SceneFigure) => (f.kind === 'pc' ? `pc-${f.tokenId}` : `npc-${f.id}`);

/** New events in order, grouped into beats: one walk, or everything one creature did in one go. */
export function beatsOf(fresh: SceneFx[]): Beat[] {
  const out: Beat[] = [];
  for (const f of [...fresh].sort((a, b) => a.at - b.at)) {
    if (f.kind === 'move' && f.path?.length) {
      out.push({ fx: [f], actor: f.to!, move: f, dur: Math.max(280, Math.min(2200, (f.path.length - 1) * STEP_MS)), pause: 90 });
      continue;
    }
    // APEX 4.2 – a spell in the hand is no event of its own; a cast and everything it does are one beat
    if (f.kind === 'hold' || f.kind === 'pet') { const l = out.at(-1); if (l) l.fx.push(f); else out.push({ fx: [f], actor: f.from ?? '', dur: 0, pause: 0 }); continue; }
    if (f.kind === 'spell') { out.push({ fx: [f], actor: f.from ?? '', dur: 900, pause: 120, wind: waitFor([f]), ...(f.cast ? { cast: f.cast } : {}) }); continue; }
    const mine = f.cast ? out.find((b) => b.cast === f.cast) : undefined; if (mine) { mine.fx.push(f); mine.dur = Math.min(2000, mine.dur + 160); continue; }
    const last = out.at(-1), actor = f.from ?? '';
    if (last && !last.move && !last.cast && last.actor === actor && f.at - last.fx.at(-1)!.at <= 130 && f.kind !== 'act') { last.fx.push(f); last.dur += 220; } else out.push({ fx: [f], actor, dur: f.kind === 'act' ? 850 : 1000, pause: 120, ...(actor.startsWith('npc-') && f.kind !== 'act' && f.kind !== 'heal' && f.kind !== 'buff' && f.to !== actor ? { wind: 520 } : {}) });
  }
  return out;
}

export class Stage {
  private seen: Set<string> | null = null;
  private scene = '';
  private queue: Beat[] = [];
  private playing: { beat: Beat; until: number; strikeAt?: number } | null = null;
  private walks: Record<string, Walk> = {};
  private released: SceneFx[] = [];
  /** Figures as they are drawn right now. */
  private drawn = new Map<string, SceneFigure>();
  /** Old looks of creatures that still wait for their blow. */
  private held = new Map<string, SceneFigure>();
  /** Names of characters that are no figures here (the viewer's own). */
  names: Record<string, string> = {};
  private life: NonNullable<SceneSnapshot['vitals']> = {};
  private caption: StageView['caption'] = null;
  private captionUntil = 0;

  /** Takes a new snapshot in (pure bookkeeping, no timers). `instant`: no animation wanted. */
  feed(snap: Pick<SceneSnapshot, 'figures' | 'fx' | 'scene'>, now: number, instant = false) {
    const fx = snap.fx ?? [];
    const scene = snap.scene?.id ?? '';
    if (!this.seen || scene !== this.scene || instant) {
      this.scene = scene; this.seen = new Set(fx.map((f) => f.id)); this.queue = []; this.playing = null; this.walks = {}; this.held.clear(); this.drawn.clear(); this.caption = null;
      this.released = [...fx];
      return;
    }
    const fresh = fx.filter((f) => !this.seen!.has(f.id));
    if (!fresh.length) return;
    for (const f of fresh) this.seen.add(f.id);
    const here = new Set((snap.figures ?? []).map(actorOfFigure));
    for (const b of beatsOf(fresh)) {
      // a creature that was never in view and is gone again: there is no figure to walk
      if (b.move && !here.has(b.actor) && !this.drawn.has(b.actor)) continue;
      this.queue.push(b);
      for (const f of b.fx) for (const a of [f.to, f.from]) if (a && !this.held.has(a) && this.drawn.has(a)) this.held.set(a, this.drawn.get(a)!);
    }
    this.advance(now, snap.figures ?? []);
  }

  /** Starts the next beat when the current one is over. Returns ms until it wants to be called again (null = idle). */
  advance(now: number, figures: SceneFigure[] = []): number | null {
    while (true) {
      const strikeAt = this.playing?.strikeAt;
      if (strikeAt !== undefined && now < strikeAt) return strikeAt - now;
      // the blow itself after it was announced
      if (this.playing && strikeAt !== undefined) { const b = this.playing.beat; delete this.playing.strikeAt; if (!b.cast) this.released = [...this.released, ...b.fx].slice(-60); this.say(b, figures, false); }
      if (this.playing && now < this.playing.until) return this.playing.until - now;
      if (this.playing?.beat.move) delete this.walks[this.playing.beat.actor];
      this.playing = null;
      const beat = this.queue.shift();
      if (!beat) { this.held.clear(); return this.caption && now < this.captionUntil ? this.captionUntil - now : (this.caption = null); }
      const waiting = beat.dur + beat.pause + this.queue.reduce((n, b) => n + b.dur + b.pause, 0);
      const speed = Math.max(0.35, Math.min(1, PATIENCE_MS / waiting));
      const wind = (beat.wind ?? 0) * (beat.cast ? 1 : speed), dur = beat.dur * speed + wind;
      if (beat.move) this.walks[beat.actor] = { id: beat.move.id, path: beat.move.path!, dur };
      if (!wind || beat.cast) this.released = [...this.released, ...beat.fx].slice(-60);
      this.playing = { beat, until: now + dur + beat.pause * speed, ...(wind ? { strikeAt: now + wind } : {}) };
      this.say(beat, figures, !!wind);
    }
  }
  private say(beat: Beat, figures: SceneFigure[], pending: boolean) {
    const of = (a: string) => figures.find((f) => actorOfFigure(f) === a) ?? this.drawn.get(a) ?? this.held.get(a);
    const text = captionOf(beat, (a) => of(a)?.name ?? this.names[a], pending);
    if (text) { const side = beat.actor ? of(beat.actor) : undefined; this.caption = { id: beat.fx[0].id, ...text, ...(side?.kind === 'enemy' && side.side !== 'ally' ? { foe: true } : {}), ...(pending ? { pending } : {}) }; this.captionUntil = (this.playing?.until ?? 0) + 1500; }
  }
  /** Beats whose blow has not been shown yet. */
  private get coming(): Beat[] { return this.playing?.strikeAt !== undefined ? [this.playing.beat, ...this.queue] : this.queue; }

  /** Hit points of the characters: the old ones until the blow is played. */
  vitals(now: NonNullable<SceneSnapshot['vitals']>): NonNullable<SceneSnapshot['vitals']> {
    const waits = Object.keys(now).filter((id) => this.life[id] && this.coming.some((b) => b.fx.some((f) => f.to === `pc-${id}` && f.kind !== 'act')));
    return (this.life = waits.length ? { ...now, ...Object.fromEntries(waits.map((id) => [id, this.life[id]])) } : now);
  }

  view(figures: SceneFigure[], fx: SceneFx[]): StageView {
    const busy = !!this.playing || this.queue.length > 0;
    const out: SceneFigure[] = [];
    const real = new Map(figures.map((f) => [actorOfFigure(f), f]));
    const actors = new Set(real.keys());
    // walked out of view: still drawn until its way is played
    for (const b of [this.playing?.beat, ...this.queue]) if (b?.move?.gone) actors.add(b.actor);
    for (const actor of actors) {
      const next = this.queue.find((b) => b.move && b.actor === actor)?.move;
      const base = real.get(actor) ?? this.drawn.get(actor) ?? this.held.get(actor);
      if (!base) continue;
      const wounded = this.coming.some((b) => b.fx.some((f) => f.to === actor && f.kind !== 'move' && f.kind !== 'act'));
      const old = this.held.get(actor);
      const looks = wounded && old ? { ...base, condition: old.condition, hp: old.hp, tempHp: old.tempHp, effects: old.effects } : base;
      const walk = this.walks[actor];
      const at = walk ? walk.path.at(-1)! : next ? next.path![0] : real.has(actor) ? null : base;
      out.push(at && (at.x !== looks.x || at.y !== looks.y) ? { ...looks, x: at.x, y: at.y } : looks);
    }
    this.drawn = new Map(out.map((f) => [actorOfFigure(f), f]));
    return { figures: busy ? out : figures, fx: this.seen ? this.released : fx, walks: { ...this.walks }, caption: this.caption, busy, ...(this.playing && !this.playing.beat.move ? { focus: { from: this.playing.beat.actor, to: [...new Set(this.playing.beat.fx.map((f) => f.to).filter((x): x is string => !!x && x !== this.playing!.beat.actor))] } } : {}) };
  }
}

type Said = Omit<Caption, 'id'>;
const DOES: Array<[RegExp, string]> = [[/^dash$/i, 'runs – twice as far this turn'], [/^dodge$/i, 'takes cover behind its guard: harder to hit'], [/^disengage$/i, 'steps back without giving an opening'], [/^hide$/i, 'tries to hide'], [/^ready$/i, 'waits for the right moment (readied action)'], [/^search$/i, 'searches'], [/^help$/i, 'helps']];
function captionOf(b: Beat, name: (actor: string) => string | undefined, pending = false): Said | null {
  const who = name(b.actor), plate = (tone: Said['tone'], x: Partial<Said>, text: string): Said => ({ tone, text, ...x });
  if (b.move) { if (!who) return null; const verb = b.move.amount ? `moves ${Math.round(b.move.amount)} ft` : b.move.gone ? 'moves out of sight' : 'moves'; return plate('move', { who, verb }, `${who} ${verb}`); }
  const f = b.fx[0];
  if (f.kind === 'hold' || f.kind === 'pet') return null;
  if (f.kind === 'spell') { const rest = b.fx.slice(1).filter((x) => x.kind !== 'hold'), l = f.spell?.name ?? 'a spell', to = [...new Set(f.spell?.targets ?? [])].filter((t) => t !== b.actor); if (!pending && rest.length) { const said = captionOf({ ...b, fx: rest }, name); if (said) return said; } return plate('act', { who: who ?? 'Something unseen', verb: `casts ${l}${to.length === 1 && name(to[0]) ? ' →' : ''}`, ...(to.length === 1 && name(to[0]) ? { target: name(to[0]) } : {}) }, `${who ?? 'Something unseen'} casts ${l}`); }
  if (f.kind === 'act') { if (!who) return null; const l = f.label ?? '', cast = /^✨ /.test(l); return plate('act', { who, verb: cast ? `casts ${l.slice(2).trim()}` : DOES.find(([re]) => re.test(l))?.[1] ?? l }, `${who}: ${l}`); }
  const by = who ?? 'Something unseen';
  if (f.kind === 'area') { const l = f.label ?? 'area attack', n = b.fx.filter((x) => x.to && x.kind === 'hit').length; return plate('attack', { who: by, verb: l, ...(pending ? {} : { result: n ? `${n} hit` : undefined }) }, `${by}: ${l}`); }
  const target = f.to ? name(f.to) : undefined;
  if (!target) return null;
  const sum = b.fx.reduce((n, x) => n + ((x.kind === 'hit' || x.kind === 'crit') && x.to === f.to ? x.amount ?? 0 : 0), 0), how = f.label ? ` with ${f.label}` : '';
  if (f.kind === 'heal' || f.kind === 'buff') { const l = f.label ?? 'healed', self = b.actor === f.to || !who; return plate('act', self ? { who: target, verb: l, ...(f.amount ? { result: `+${f.amount}`, good: true } : {}) } : { who: by, verb: `${l} →`, target, ...(f.amount ? { result: `+${f.amount}`, good: true } : {}) }, self ? `${target}: ${l}` : `${by} helps ${target}: ${f.label ?? ''}`.replace(/: $/, '')); }
  if (pending) return plate('attack', { who: by, verb: f.kind === 'debuff' || f.kind === 'resist' ? `${f.label ?? 'acts'} →` : `attacks${how} →`, target }, `${by} attacks ${target}${how} …`);
  if (f.kind === 'miss' && !sum) return plate('attack', { who: by, verb: `attacks${how} →`, target, result: 'miss', good: f.to?.startsWith('pc-') }, `${by} attacks ${target}${how} – miss`);
  if (f.kind === 'resist') return plate('attack', { who: target, verb: `resists ${f.label ?? ''}`.trim(), good: f.to?.startsWith('pc-') }, `${target} resists ${f.label ?? ''}`.trim());
  if (f.kind === 'debuff') return plate('attack', { who: target, verb: f.label ?? 'affected' }, `${target}: ${f.label ?? 'affected'}`);
  const crit = b.fx.some((x) => x.kind === 'crit');
  return plate('attack', { who: by, verb: `hits${how} →`, target, result: `${crit ? 'critical! ' : ''}${sum ? `−${sum}` : ''}`.trim() || undefined }, `${by} hits ${target}${how}${sum ? ` – ${sum}` : ''}${f.kind === 'crit' ? ' (critical!)' : ''}`);
}

/** The staged picture of a battle scene. Reduced motion and hidden tabs get the plain result. */
export function useStage(snap: SceneSnapshot, names: Record<string, string> = {}): StageView & { vitals?: SceneSnapshot['vitals'] } {
  const stage = useRef<Stage | null>(null);
  stage.current ??= new Stage();
  const [, again] = useReducer((n: number) => n + 1, 0);
  const s = stage.current;
  s.names = names;
  const instant = typeof document !== 'undefined' && (document.hidden || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const now = performance.now();
  const off = snap.scene?.category !== 'battle';
  if (!off) s.feed(snap, now, instant);
  const wait = off ? null : s.advance(now, snap.figures ?? []);
  useEffect(() => {
    if (wait === null) return;
    const t = window.setTimeout(again, Math.max(16, wait));
    return () => window.clearTimeout(t);
  });
  return off ? { figures: snap.figures ?? [], fx: snap.fx ?? [], walks: {}, caption: null, busy: false } : { ...s.view(snap.figures ?? [], snap.fx ?? []), ...(snap.vitals ? { vitals: s.vitals(snap.vitals) } : {}) };
}
