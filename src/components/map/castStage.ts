/**
 * APEX 4.2 – the director of the spells on the 3D map: turns a cast of the server into a show, one after the other, tells every number and
 * wound when its moment has come, and keeps the spells that somebody holds ready.
 */
import * as THREE from 'three';
import type { SceneFx } from '../../game/sceneFx';
import { castStyle, type SpellStyle } from '../../game/spellStyle';
import { auraShow, castShow, holdShow, Stage, type AuraKind, type Show } from './spell3d';

export interface StageHost { figure: (actor?: string) => THREE.Object3D | undefined; effects: THREE.Group; ground: (x: number, z: number) => number; /** scene units → world */ place: (p: { x: number; y: number }) => THREE.Vector3; px: number }
const v = () => new THREE.Vector3();
/** The right hand of a figure (or a spot beside its chest). */
export function handOf(who: THREE.Object3D): () => THREE.Vector3 { let bone: THREE.Object3D | undefined; who.traverse((o) => { if (o.name === 'hand_r') bone = o; }); return () => (bone ? bone.getWorldPosition(v()).add(new THREE.Vector3(0, 0.12, 0)) : who.getWorldPosition(v()).add(new THREE.Vector3(Math.sin(who.rotation.y) * 0.5, 1.15, Math.cos(who.rotation.y) * 0.5))); }

interface Running { show: Show; born: number; used: Map<string, number> }
export class Director {
  private casts = new Map<string, Running>(); private holds = new Map<string, { stage: Stage; born: number; who: THREE.Object3D }>(); private free = 0; private aimed: Stage | null = null; private aimedAt = 0; private at = 0; private last = 0;
  constructor(private host: () => StageHost | null) {}
  get busy() { return this.casts.size > 0 || this.holds.size > 0 || !!this.aimed || this.around.size > 0; }
  /** The time on stage. It never jumps: where the machine is slow, the spell takes longer, but nobody misses it. */
  now(now: number): number { if (!this.casts.size) { this.at = now; this.last = now; return now; } this.at += Math.min(Math.max(0, now - this.last), 75); this.last = now; return this.at; }
  get time() { return this.casts.size ? this.at : performance.now(); }
  /** How far the stage is behind the clock on the wall. */
  get lag() { return this.casts.size ? Math.max(0, performance.now() - this.at) : 0; }
  /** Starts a cast; returns when the hand opens (for the pose). */
  cast(f: SceneFx, wall: number, friendly = false): { born: number; release: number; style: SpellStyle } | null {
    const now = this.now(wall), h = this.host(); if (!h) return null; const style = castStyle(f), who = h.figure(f.from), held = !!f.from && this.holds.has(f.from), names = f.spell?.targets ?? [], self = names.length > 0 && names.every((t) => t === f.from);
    const targets = names.flatMap((t) => { const g = h.figure(t); return g ? [g.position.clone().add(new THREE.Vector3(0, 1.1, 0))] : []; }), point = f.point ? h.place(f.point) : null; if (!who && !targets.length && !point) return null;
    if (who && !self) { const to = point ?? targets[0]; if (to && Math.hypot(to.x - who.position.x, to.z - who.position.z) > 0.3) who.rotation.y = Math.atan2(to.x - who.position.x, to.z - who.position.z); }
    const born = Math.max(now, Math.min(this.free, now + 4500)), feet = (f.sizeFt ?? 0), radius = feet ? (feet / 5) * (f.spell?.shape === 'cube' || f.spell?.shape === 'cone' || f.spell?.shape === 'line' ? 0.87 : 1.73) : 0;
    const show = castShow({ style, cls: f.spell?.cls, hand: who ? handOf(who) : null, foot: who ? () => who.position.clone() : null, facing: () => who?.rotation.y ?? 0, targets: self ? [] : targets, point, radius: Math.min(radius, 26), shape: f.spell?.shape, leap: f.spell?.leap ? h.place(f.spell.leap) : null, held, ground: h.ground, px: h.px, friendly }, born % 997);
    if (f.from) this.drop(f.from); h.effects.add(show.stage.group); show.stage.group.visible = false; if (f.cast) this.casts.set(f.cast, { show, born, used: new Map() }); this.free = born + Math.max(show.area, ...show.hits) + 350;
    // a target named several times is struck several times
    const run = f.cast ? this.casts.get(f.cast) : undefined; if (run) (run as Running & { order: string[] }).order = self ? [] : names.filter((t) => h.figure(t));
    return { born, release: born + (held ? Math.min(420, style.windup) : style.windup), style };
  }
  /** When this event of a cast is due (null: it belongs to no cast that is running). */
  due(f: SceneFx): number | null { const run = f.cast ? this.casts.get(f.cast) as (Running & { order?: string[] }) | undefined : undefined; if (!run) return null; if (!f.to) return run.born + run.show.area; const nth = run.used.get(f.to) ?? 0, mine = (run.order ?? []).flatMap((t, i) => (t === f.to ? [run.show.hits[i]] : [])); run.used.set(f.to, nth + 1); return run.born + (mine.length ? mine[Math.min(nth, mine.length - 1)] : run.show.area) + (nth >= mine.length && nth ? 260 * (nth - Math.max(0, mine.length - 1)) : 0); }
  hold(actor: string, f: Pick<SceneFx, 'spell' | 'element' | 'label'> | null, now: number) { this.drop(actor); const h = this.host(); if (!f || !h) return; const who = h.figure(actor); if (!who) return; const stage = holdShow(castStyle(f), f.spell?.cls, handOf(who), () => who.position.clone(), () => who.rotation.y, h.px); h.effects.add(stage.group); this.holds.set(actor, { stage, born: now, who }); who.userData.holding = ['sorcerer', 'druid', 'warlock', 'barbarian'].includes(f.spell?.cls ?? '') ? 'both' : 'one'; }
  /** The target that is chosen but not yet confirmed: a thread of light from the hand and a ring that waits. */
  aim(actor: string, to: string | { x: number; y: number } | null, colors?: [string, string, string]) { this.aimed?.dispose(); this.aimed = null; const h = this.host(), who = h?.figure(actor); if (!h || !who || !to || !colors) return; const hand = handOf(who), goal = () => (typeof to === 'string' ? h.figure(to)?.position.clone() : h.place(to)) ?? who.position.clone(), st = new Stage(3, h.px), ring = st.ring(colors[1], 0.12), ring2 = st.ring(colors[0], 0.06), line = st.ribbon(colors[1], 0.05, 40);
    const path = () => { const a = hand(), b = goal().add(new THREE.Vector3(0, typeof to === 'string' ? 1 : 0.15, 0)); return new THREE.QuadraticBezierCurve3(a, a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0.6 + a.distanceTo(b) * 0.16, 0)), b); }; let curve = path();
    st.on((ms) => { curve = path(); line.draw((t) => curve.getPoint(t), 1, 0, 0.5); const g = goal(); ring.o.position.copy(g).y += 0.12; ring2.o.position.copy(ring.o.position); const b = (ms * 0.0011) % 1; ring.set(0.72 + Math.sin(ms * 0.006) * 0.06, 0.95); ring2.set(1.5 - b * 0.85, 0.8 * b); });
    st.dots(16, (k, ms, d) => { const t = (ms * 0.00045 + k / 16) % 1; d.p.copy(curve.getPoint(t)); d.s = 0.13; d.a = Math.min(1, t * 5, (1 - t) * 6); d.c.set(colors[0]); }); h.effects.add(st.group); this.aimed = st; this.aimedAt = performance.now(); }
  drop(actor: string) { const x = this.holds.get(actor); if (!x) return; x.stage.dispose(); delete x.who.userData.holding; this.holds.delete(actor); }
  /** What surrounds whom right now (by the effects on the figures). */
  private around = new Map<string, { stage: Stage; born: number; who: THREE.Object3D }>();
  auras(list: Array<{ actor: string; kind: AuraKind; ft: number }>) { const want = new Set(list.map((a) => `${a.actor}|${a.kind}`)); for (const [k, x] of this.around) { const actor = k.split('|')[0], h = this.host(); if (!want.has(k) || h?.figure(actor) !== x.who) { x.stage.dispose(); this.around.delete(k); } } const h = this.host(); if (!h) return; for (const a of list) { const k = `${a.actor}|${a.kind}`, who = h.figure(a.actor); if (!who || this.around.has(k)) continue; const stage = auraShow(a.kind, () => who.position.clone(), (a.ft / 5) * 1.73, h.ground, h.px); h.effects.add(stage.group); this.around.set(k, { stage, born: performance.now(), who }); } }
  /** Every frame. */
  step(wall: number): boolean {
    const now = this.now(wall);
    for (const [id, c] of this.casts) { const ms = now - c.born; if (ms > c.show.life) { if (c.show.stage.group.parent) c.show.stage.dispose(); if (ms > c.show.life + 4000) this.casts.delete(id); continue; } if (ms >= 0) { c.show.stage.group.visible = true; c.show.stage.step(ms); } }
    for (const [actor, x] of this.holds) { if (!x.who.parent || wall - x.born > 120000) { this.drop(actor); continue; } x.stage.step(wall - x.born); }
    for (const x of this.around.values()) x.stage.step(wall - x.born);
    this.aimed?.step(wall - this.aimedAt);
    return this.busy;
  }
  clear() { for (const c of this.casts.values()) c.show.stage.dispose(); this.casts.clear(); for (const a of [...this.holds.keys()]) this.drop(a); }
}
