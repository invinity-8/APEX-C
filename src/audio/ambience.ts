/**
 * APEX 4.10 – the sounds under everything: wind, water, rain, fire, and the voices of the land (birds by day, crickets, frogs,
 * owls and wolves by night, drops in a cave …). All of it is made in the browser; nothing is loaded.
 */
import type { Beds } from './score';

type Loop = 'wind' | 'water' | 'waves' | 'rain' | 'fire' | 'rumble';
export class Ambience {
  private loops: Partial<Record<Loop, GainNode>> = {}; private want: Beds | null = null; private timer: ReturnType<typeof setInterval> | null = null; private next: Record<string, number> = {}; private echo: ConvolverNode;
  constructor(private c: AudioContext, private out: AudioNode, private noise: AudioBuffer, echo: ConvolverNode) { this.echo = echo; }
  set(beds: Beds) {
    this.want = beds; const t = this.c.currentTime;
    const level: Record<Loop, number> = { wind: beds.wind * 0.2, water: beds.water * 0.13, waves: beds.waves * 0.26, rain: beds.rain * 0.3, fire: beds.fire * 0.1, rumble: beds.rumble * 0.34 };
    for (const k of Object.keys(level) as Loop[]) { if (level[k] > 0 && !this.loops[k]) this.loops[k] = this.loop(k); this.loops[k]?.gain.setTargetAtTime(level[k], t, 1.6); }
    this.timer ??= setInterval(() => this.tick(), 400);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; for (const g of Object.values(this.loops)) g!.gain.setTargetAtTime(0, this.c.currentTime, 0.8); this.want = null; }
  /** A noise that never ends, shaped into what it is. */
  private loop(kind: Loop): GainNode {
    const c = this.c, g = c.createGain(); g.gain.value = 0; g.connect(this.out);
    const src = (rate = 1) => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate; s.start(0, Math.random() * 1.9); return s; }, filter = (type: BiquadFilterType, f: number, q = 0.7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const sway = (p: AudioParam, hz: number, depth: number) => { const o = c.createOscillator(), a = c.createGain(); o.frequency.value = hz; a.gain.value = depth; o.connect(a).connect(p); o.start(); }, level = (v: number) => { const x = c.createGain(); x.gain.value = v; return x; };
    if (kind === 'wind') { for (const [f, pan, hz] of [[340, -0.5, 0.07], [520, 0.5, 0.045]] as const) { const b = filter('bandpass', f, 0.9), l = level(0.55), p = c.createStereoPanner(); p.pan.value = pan; sway(b.frequency, hz, f * 0.5); sway(l.gain, hz * 1.7, 0.35); src(0.7).connect(b).connect(l).connect(p).connect(g); } }
    if (kind === 'water') { const b = filter('bandpass', 900, 0.5), l = level(0.6); sway(b.frequency, 0.31, 320); sway(l.gain, 0.9, 0.16); src().connect(b).connect(l).connect(g); src(0.5).connect(filter('lowpass', 380)).connect(level(0.7)).connect(g); }
    if (kind === 'waves') { const b = filter('lowpass', 700), l = level(0.5); sway(b.frequency, 0.11, 420); sway(l.gain, 0.11, 0.42); src(0.8).connect(b).connect(l).connect(g); }
    if (kind === 'rain') { src().connect(filter('highpass', 2400)).connect(level(0.34)).connect(g); const l = level(0.5); sway(l.gain, 0.06, 0.18); src(0.9).connect(filter('bandpass', 1100, 0.4)).connect(l).connect(g); }
    if (kind === 'fire') { const l = level(0.9); sway(l.gain, 0.7, 0.3); src(0.45).connect(filter('lowpass', 420)).connect(l).connect(g); }
    if (kind === 'rumble') { const l = level(0.8); sway(l.gain, 0.05, 0.3); src(0.25).connect(filter('lowpass', 110)).connect(l).connect(g); for (const f of [41, 43.5]) { const o = c.createOscillator(), a = level(0.12); o.frequency.value = f; o.connect(a).connect(g); o.start(); } }
    return g;
  }
  /** A short tone that glides, somewhere between left and right, near or far. */
  private note(t: number, f: number, to: number, d: number, peak: number, pan: number, type: OscillatorType = 'sine', wet = 0.5) {
    const c = this.c, o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + d); p.pan.value = pan;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.03, d * 0.3)); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(p); p.connect(this.out); if (wet) { const w = c.createGain(); w.gain.value = wet; p.connect(w).connect(this.echo); } o.start(t); o.stop(t + d + 0.05);
  }
  private puff(t: number, type: BiquadFilterType, f: number, d: number, peak: number, pan = 0, q = 1) {
    const c = this.c, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = this.noise; b.type = type; b.frequency.value = f; b.Q.value = q; p.pan.value = pan; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.2, d * 0.25)); g.gain.exponentialRampToValueAtTime(0.0001, t + d); s.connect(b).connect(g).connect(p).connect(this.out); s.start(t, Math.random()); s.stop(t + d + 0.05);
  }
  private tick() {
    const w = this.want, c = this.c; if (!w || c.state !== 'running') return; const now = c.currentTime, r = Math.random, pan = () => (r() - 0.5) * 1.7;
    /** Once in about `gap` seconds, more often where there is more of it. */
    const due = (k: keyof Beds, gap: number): number => { const v = w[k]; if (v <= 0.02) { delete this.next[k]; return 0; } const at = this.next[k] ?? now + r() * gap; if (at > now) { this.next[k] = at; return 0; } this.next[k] = now + ((0.35 + r() * 1.3) * gap) / Math.max(0.25, v); return 0.35 + r() * 0.65; };
    let v: number;
    if ((v = due('birds', 2.6))) this.bird(now + 0.05, v * 0.05, pan());
    if ((v = due('crickets', 1.5))) { const f = 4100 + r() * 900, p = pan(), n = 3 + Math.floor(r() * 4); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) this.note(now + i * 0.19 + j * 0.032, f, f, 0.024, v * 0.016, p, 'sine', 0); }
    if ((v = due('frogs', 3))) { const f = 150 + r() * 130, p = pan(), n = 1 + Math.floor(r() * 3); for (let i = 0; i < n; i++) for (let j = 0; j < 6; j++) this.note(now + i * 0.42 + j * 0.03, f * (1 + j * 0.05), f * 0.9, 0.028, v * 0.045, p, 'square', 0.25); }
    if ((v = due('gulls', 9))) { const p = pan(), n = 2 + Math.floor(r() * 4); for (let i = 0; i < n; i++) { this.note(now + i * 0.34, 1150 - i * 40, 720, 0.26, v * 0.03, p, 'sawtooth', 0.7); } }
    if ((v = due('owls', 22))) { const p = pan(); for (const [at, d] of [[0, 0.22], [0.5, 0.12], [0.68, 0.5]] as const) this.note(now + at, 395, 360, d, v * 0.055, p, 'sine', 0.9); }
    if ((v = due('wolves', 60))) { const p = pan(), f = 300 + r() * 60; this.note(now, f, f * 1.55, 0.7, v * 0.03, p, 'triangle', 1); this.note(now + 0.66, f * 1.55, f * 1.4, 1.7, v * 0.035, p, 'triangle', 1); this.note(now + 2.3, f * 1.4, f * 0.9, 0.8, v * 0.02, p, 'triangle', 1); }
    if ((v = due('drips', 2.2))) { const p = pan(), f = 700 + r() * 900; this.note(now, f, f * 1.9, 0.07, v * 0.09, p, 'sine', 1.2); if (r() < 0.4) this.note(now + 0.14, f * 1.2, f * 2.1, 0.05, v * 0.045, p, 'sine', 1.2); }
    if ((v = due('bubbles', 2.4))) { const p = pan(); for (let i = 0; i < 3 + r() * 5; i++) { const f = 190 + r() * 320; this.note(now + i * 0.07 + r() * 0.04, f, f * 1.9, 0.06, v * 0.05, p, 'sine', 0.3); } }
    if ((v = due('fire', 0.6))) for (let i = 0; i < 1 + r() * 4; i++) this.puff(now + r() * 0.4, 'bandpass', 1500 + r() * 3500, 0.02 + r() * 0.02, v * 0.16 * r(), pan() * 0.5, 2);
    if ((v = due('thunder', 34))) { this.puff(now, 'lowpass', 160, 3.5 + r() * 2, v * 0.9, pan() * 0.5, 0.5); this.puff(now + 0.25 + r() * 0.4, 'lowpass', 90, 4, v * 0.9, pan() * 0.5, 0.5); }
    if ((v = due('whispers', 7))) { const p = pan(); for (let i = 0; i < 4 + r() * 5; i++) this.puff(now + i * 0.16 + r() * 0.06, 'bandpass', 1400 + r() * 2200, 0.14 + r() * 0.1, v * 0.05, p + (r() - 0.5) * 0.3, 5); }
    if ((v = due('chimes', 6))) { const p = pan(), s = [1046, 1318, 1568, 1760, 2093]; for (let i = 0; i < 2 + r() * 4; i++) { const f = s[Math.floor(r() * s.length)]; this.note(now + i * 0.17, f, f * 0.998, 1.4, v * 0.018, p, 'sine', 1); } }
    if ((v = due('ticks', 1.1))) { const p = pan(); for (let i = 0; i < 4; i++) this.puff(now + i * 0.25, 'bandpass', i % 2 ? 2600 : 3400, 0.03, v * 0.1, p, 6); }
  }
  /** One of four songs: a trill, two falling notes, a warble, a quick chatter. */
  private bird(t: number, v: number, pan: number) {
    const r = Math.random, f = 2300 + r() * 2100, kind = Math.floor(r() * 4), far = 0.5 + r() * 0.6;
    if (kind === 0) for (let i = 0; i < 6 + r() * 7; i++) this.note(t + i * 0.075, f * (1 + (i % 2) * 0.1), f * 1.06, 0.055, v * 0.8, pan, 'sine', far);
    else if (kind === 1) { const n = 1 + Math.floor(r() * 3); for (let i = 0; i < n; i++) { this.note(t + i * 0.62, f * 1.25, f * 1.2, 0.2, v, pan, 'sine', far); this.note(t + 0.25 + i * 0.62, f, f * 0.96, 0.26, v, pan, 'sine', far); } }
    else if (kind === 2) { let at = t; for (let i = 0; i < 5 + r() * 5; i++) { const a = f * (0.8 + r() * 0.5), d = 0.06 + r() * 0.12; this.note(at, a, f * (0.8 + r() * 0.5), d, v * 0.9, pan, 'sine', far); at += d + 0.03 + r() * 0.05; } }
    else for (let i = 0; i < 3 + r() * 5; i++) this.note(t + i * 0.13, f * 1.35, f * 0.8, 0.07, v * 0.75, pan, 'triangle', far);
  }
}
