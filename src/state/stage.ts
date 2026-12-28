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

export interface Walk { id: string; path: Array<{ x: number; y: number }>; dur: number }
interface Beat { fx: SceneFx[]; actor: string; move?: SceneFx; dur: number; pause: number }
export interface StageView { figures: SceneFigure[]; fx: SceneFx[]; walks: Record<string, Walk>; caption: { id: string; text: string; tone: 'move' | 'attack' | 'act' } | null; busy: boolean }

const STEP_MS = 210;
/** A longer queue than this is played faster. */
const PATIENCE_MS = 6000;
export const actorOfFigure = (f: SceneFigure) => (f.kind === 'pc' ? `pc-${f.tokenId}` : `npc-${f.id}`);

/** New events in order, grouped into beats: one walk, or everything one creature did in one go. */
export function beatsOf(fresh: SceneFx[]): Beat[] {
  const out: Beat[] = [];
  for (const f of [...fresh].sort((a, b) => a.at - b.at)) {
    if (f.kind === 'move' && f.path?.length) {
      out.push({ fx: [f], actor: f.to!, move: f, dur: Math.max(280, Math.min(2200, (f.path.length - 1) * STEP_MS)), pause: 90 });
      continue;
    }
    const last = out.at(-1), actor = f.from ?? '';
    if (last && !last.move && last.actor === actor && f.at - last.fx.at(-1)!.at <= 130 && f.kind !== 'act') { last.fx.push(f); last.dur += 220; } else out.push({ fx: [f], actor, dur: f.kind === 'act' ? 620 : 760, pause: 60 });
  }
  return out;
}

export class Stage {
  private seen: Set<string> | null = null;
  private scene = '';
  private queue: Beat[] = [];
  private playing: { beat: Beat; until: number } | null = null;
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
      if (this.playing && now < this.playing.until) return this.playing.until - now;
      if (this.playing?.beat.move) delete this.walks[this.playing.beat.actor];
      this.playing = null;
      const beat = this.queue.shift();
      if (!beat) { this.held.clear(); return this.caption && now < this.captionUntil ? this.captionUntil - now : (this.caption = null); }
      const waiting = beat.dur + beat.pause + this.queue.reduce((n, b) => n + b.dur + b.pause, 0);
      const speed = Math.max(0.35, Math.min(1, PATIENCE_MS / waiting));
      const dur = beat.dur * speed;
      if (beat.move) this.walks[beat.actor] = { id: beat.move.id, path: beat.move.path!, dur };
      this.released = [...this.released, ...beat.fx].slice(-60);
      this.playing = { beat, until: now + dur + beat.pause * speed };
      const text = captionOf(beat, (a) => (figures.find((f) => actorOfFigure(f) === a) ?? this.drawn.get(a) ?? this.held.get(a))?.name ?? this.names[a]);
      if (text) { this.caption = { id: beat.fx[0].id, ...text }; this.captionUntil = this.playing.until + 1400; }
    }
  }

  /** Hit points of the characters: the old ones until the blow is played. */
  vitals(now: NonNullable<SceneSnapshot['vitals']>): NonNullable<SceneSnapshot['vitals']> {
    const waits = Object.keys(now).filter((id) => this.life[id] && this.queue.some((b) => b.fx.some((f) => f.to === `pc-${id}` && f.kind !== 'act')));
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
      const wounded = this.queue.some((b) => b.fx.some((f) => f.to === actor && f.kind !== 'move' && f.kind !== 'act'));
      const old = this.held.get(actor);
      const looks = wounded && old ? { ...base, condition: old.condition, hp: old.hp, tempHp: old.tempHp, effects: old.effects } : base;
      const walk = this.walks[actor];
      const at = walk ? walk.path.at(-1)! : next ? next.path![0] : real.has(actor) ? null : base;
      out.push(at && (at.x !== looks.x || at.y !== looks.y) ? { ...looks, x: at.x, y: at.y } : looks);
    }
    this.drawn = new Map(out.map((f) => [actorOfFigure(f), f]));
    return { figures: busy ? out : figures, fx: this.seen ? this.released : fx, walks: { ...this.walks }, caption: this.caption, busy };
  }
}

function captionOf(b: Beat, name: (actor: string) => string | undefined): { text: string; tone: 'move' | 'attack' | 'act' } | null {
  const who = name(b.actor);
  if (b.move) return who ? { text: b.move.amount ? `${who} moves ${Math.round(b.move.amount)} ft` : b.move.gone ? `${who} moves out of sight` : `${who} moves`, tone: 'move' } : null;
  const f = b.fx[0];
  if (f.kind === 'act') return who ? { text: `${who}: ${f.label}`, tone: 'act' } : null;
  const by = who ?? 'Something unseen';
  if (f.kind === 'area') return { text: `${by}: ${f.label ?? 'area attack'}`, tone: 'attack' };
  const target = f.to ? name(f.to) : undefined;
  if (!target) return null;
  const sum = b.fx.reduce((n, x) => n + ((x.kind === 'hit' || x.kind === 'crit') && x.to === f.to ? x.amount ?? 0 : 0), 0);
  if (f.kind === 'heal' || f.kind === 'buff') return b.actor === f.to || !who ? { text: `${target}: ${f.label ?? 'healed'}`, tone: 'act' } : { text: `${by} helps ${target}: ${f.label ?? ''}`.replace(/: $/, ''), tone: 'act' };
  const how = f.label ? ` with ${f.label}` : '';
  if (f.kind === 'miss' && !sum) return { text: `${by} attacks ${target}${how} – miss`, tone: 'attack' };
  if (f.kind === 'resist') return { text: `${target} resists ${f.label ?? ''}`.trim(), tone: 'attack' };
  if (f.kind === 'debuff') return { text: `${target}: ${f.label ?? 'affected'}`, tone: 'attack' };
  return { text: `${by} hits ${target}${how}${sum ? ` – ${sum}` : ''}${f.kind === 'crit' ? ' (critical!)' : ''}`, tone: 'attack' };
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
