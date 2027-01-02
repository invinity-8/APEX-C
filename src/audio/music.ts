/**
 * APEX 4.10 – the music of a place: pieces that run into each other, tunes played live in the colour of the land, war drums
 * under an ordinary fight. What is interrupted is remembered and goes on later where it stopped.
 */
import { pieceOf, TUNES, type Tune } from './score';

interface Deck { id: string; gain: GainNode; level: number; el?: HTMLAudioElement; url?: string; stop: (after: number) => void; /** seconds left, if it has an end */ left: () => number }
export interface JukeboxHost { c: AudioContext; out: AudioNode; echo: AudioNode; noise: AudioBuffer; base: string; /** a file of one's own */ own: (name: string) => Promise<Blob | null> }

const CROSS = 6;
export class Jukebox {
  private list: string[] = []; private key = ''; private at = 0; private deck: Deck | null = null; private timer: ReturnType<typeof setInterval> | null = null; private resume = new Map<string, number>(); private drum: (() => void) | null = null; private turn = 0; private tried = 0;
  constructor(private h: JukeboxHost) {}
  /** The piece that plays (its id), and how far it is. */
  get now(): { id: string; at: number } | null { return this.deck ? { id: this.deck.id, at: this.deck.el?.currentTime ?? 0 } : null; }
  set(list: string[], drums: boolean, fast = false) {
    if (drums && list.length && !this.drum) this.drum = this.drums(); if (!drums && this.drum) { this.drum(); this.drum = null; }
    const key = list.join('|'); if (key === this.key) return; this.key = key; this.list = list; this.at = 0; this.tried = 0;
    if (!list.length) { this.drop(1.2); if (this.timer) clearInterval(this.timer); this.timer = null; return; }
    this.timer ??= setInterval(() => this.watch(), 500);
    // what plays already fits here as well: it simply goes on
    if (this.deck && list.includes(this.deck.id)) { this.at = list.indexOf(this.deck.id); return; }
    void this.start(list[0], fast ? 0.8 : 3.2);
  }
  /** Another piece, please. */
  skip() { if (this.list.length) { this.at = (this.at + 1) % this.list.length; void this.start(this.list[this.at], 1.5, true); } }
  private watch() { const d = this.deck; if (d && d.left() < CROSS) { this.at = (this.at + 1) % this.list.length; void this.start(this.list[this.at], CROSS, true); } }
  private drop(fade: number) { const d = this.deck; if (!d) return; this.deck = null; if (d.el && d.left() > 12) this.resume.set(d.id, d.el.currentTime); else this.resume.delete(d.id); d.gain.gain.cancelScheduledValues(this.h.c.currentTime); d.gain.gain.setTargetAtTime(0, this.h.c.currentTime, fade / 3); d.stop(fade); }
  private async start(id: string, fade: number, fresh = false) {
    const mine = ++this.turn, next = id.startsWith('tune:') ? this.tune(id) : await this.file(id, fresh); if (mine !== this.turn) { next?.stop(0); return; }
    // a file that cannot be played: on to the next one, but not for ever
    if (!next) { if (++this.tried <= this.list.length) { this.at = (this.at + 1) % this.list.length; void this.start(this.list[this.at], fade); } return; }
    this.tried = 0; this.drop(fade); this.deck = next; const t = this.h.c.currentTime; next.gain.gain.setValueAtTime(0, t); next.gain.gain.linearRampToValueAtTime(next.level, t + fade);
  }
  private async file(id: string, fresh: boolean): Promise<Deck | null> {
    const { c, out, base, own } = this.h, p = pieceOf(id); let src: string, url: string | undefined;
    if (p) src = `${base}audio/music/${p.file}`; else { const b = await own(id.replace(/^own:/, '')).catch(() => null); if (!b) return null; src = url = URL.createObjectURL(b); }
    const el = new Audio(); el.preload = 'auto'; el.src = src; const gain = c.createGain(); gain.gain.value = 0; c.createMediaElementSource(el).connect(gain).connect(out);
    const from = (!fresh && this.resume.get(id)) || p?.from || 0; if (from) el.currentTime = from; let over = false; el.onended = () => { over = true; };
    try { await el.play(); } catch { gain.disconnect(); if (url) URL.revokeObjectURL(url); return null; }
    return { id, gain, level: p?.gain ?? 0.9, el, url, left: () => (over ? 0 : Number.isFinite(el.duration) ? el.duration - el.currentTime : Infinity), stop: (after) => { setTimeout(() => { el.pause(); el.removeAttribute('src'); el.load(); gain.disconnect(); if (url) URL.revokeObjectURL(url); }, after * 1000 + 400); } };
  }
  // ---------------------------------------------------------------- tunes played live
  private tune(id: string): Deck {
    const { c, out, echo } = this.h, t = TUNES[id.slice(5)] ?? TUNES.plains, gain = c.createGain(); gain.gain.value = 0; gain.connect(out); const wet = c.createGain(); wet.gain.value = 0.55; gain.connect(wet).connect(echo);
    const born = c.currentTime, lasts = 95 + Math.random() * 40; let at = born + 0.4, step = 0, place = t.scale.length; const off: Array<() => void> = [this.drone(t, gain)];
    // a small motif comes back again and again, a little changed: that is what makes it a tune and not rain on strings
    const motif = Array.from({ length: 5 }, () => Math.floor(Math.random() * 5) - 2);
    const timer = setInterval(() => { while (at < c.currentTime + 1.2) { const bar = step % 8, strong = bar === 0 || bar === 4; if (Math.random() < t.busy * (strong ? 1.7 : bar % 2 ? 0.7 : 1)) { place = Math.max(0, Math.min(t.scale.length * 2, place + motif[step % motif.length] + (Math.random() < 0.2 ? (Math.random() < 0.5 ? -1 : 1) : 0))); this.voice(t, gain, at + Math.random() * 0.02, place, strong ? 1 : 0.7); } if (bar === 0 && Math.random() < 0.5) this.voice(t, gain, at, 0, 0.8); at += t.beat; step++; } }, 300);
    return { id, gain, level: 0.85, left: () => lasts - (c.currentTime - born), stop: (after) => setTimeout(() => { clearInterval(timer); off.forEach((f) => f()); gain.disconnect(); wet.disconnect(); }, after * 1000 + 600) };
  }
  private drone(t: Tune, out: AudioNode): () => void {
    const c = this.h.c, g = c.createGain(), lp = c.createBiquadFilter(); g.gain.value = 0.05 * t.drone; lp.type = 'lowpass'; lp.frequency.value = 420; lp.connect(g).connect(out); const sway = c.createOscillator(), depth = c.createGain(); sway.frequency.value = 0.05; depth.gain.value = 180; sway.connect(depth).connect(lp.frequency); sway.start();
    const os = [0.5, 0.501, 1, 1.5, 0.749].map((m, i) => { const o = c.createOscillator(); o.type = i < 3 ? 'sawtooth' : 'triangle'; o.frequency.value = t.root * m; o.detune.value = (i - 2) * 4; o.connect(lp); o.start(); return o; }); return () => { os.forEach((o) => o.stop()); sway.stop(); };
  }
  private voice(t: Tune, out: AudioNode, at: number, step: number, loud: number) {
    const c = this.h.c, n = t.scale.length, f = t.root * 2 ** (Math.floor(step / n) + t.scale[((step % n) + n) % n] / 12);
    const part = (freq: number, type: OscillatorType, a: number, d: number, peak: number, cut?: number) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak * loud, at + a); g.gain.exponentialRampToValueAtTime(0.0001, at + a + d); if (cut) { const b = c.createBiquadFilter(); b.type = 'lowpass'; b.frequency.setValueAtTime(cut, at); b.frequency.exponentialRampToValueAtTime(Math.max(200, cut * 0.25), at + a + d); o.connect(b).connect(g); } else o.connect(g); g.connect(out); o.start(at); o.stop(at + a + d + 0.05); return o; };
    if (t.voice === 'harp') { part(f, 'triangle', 0.004, 1.9, 0.13); part(f * 2, 'sine', 0.004, 0.9, 0.05); }
    if (t.voice === 'oud') { part(f, 'sawtooth', 0.004, 1, 0.11, 1900); part(f * 1.003, 'square', 0.004, 0.5, 0.035, 1200); if (Math.random() < 0.3) { const o = part(f, 'triangle', 0.02, 0.6, 0.05); o.frequency.setValueAtTime(f * 1.06, at); o.frequency.exponentialRampToValueAtTime(f, at + 0.12); } }
    if (t.voice === 'bell') { part(f * 2, 'sine', 0.003, 3.2, 0.075); part(f * 5.43, 'sine', 0.002, 1, 0.02); part(f, 'sine', 0.01, 3.6, 0.06); }
    if (t.voice === 'kalimba') { part(f, 'sine', 0.003, 0.9, 0.15); part(f * 3.01, 'sine', 0.002, 0.14, 0.05); }
    if (t.voice === 'flute') { const o = part(f * 2, 'sine', 0.13, 1.4, 0.07), v = c.createOscillator(), a = c.createGain(); v.frequency.value = 4.8; a.gain.value = f * 0.014; v.connect(a).connect(o.frequency); v.start(at); v.stop(at + 1.7); part(f * 4, 'sine', 0.1, 0.8, 0.012); }
    if (t.voice === 'choir') for (const m of [1, 1.006, 2.004]) part(f * m, 'sawtooth', 0.9, 2.6, 0.035, 620);
  }
  // ---------------------------------------------------------------- war drums
  private drums(): () => void {
    const { c, out, noise, echo } = this.h, g = c.createGain(); g.gain.value = 0; g.connect(out); const wet = c.createGain(); wet.gain.value = 0.25; g.connect(wet).connect(echo); g.gain.linearRampToValueAtTime(0.8, c.currentTime + 2);
    const beat = 60 / 92 / 2, bars = [['B..b..B.', 'B.b.B.tt'], ['B...B.b.', 'B.bb..tB'], ['B..bB..b', 'B.ttB.BB']]; let at = c.currentTime + 0.1, step = 0;
    const hit = (t: number, f: number, loud: number, d: number) => { const o = c.createOscillator(), a = c.createGain(); o.frequency.setValueAtTime(f * 1.7, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06); a.gain.setValueAtTime(loud, t); a.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(a).connect(g); o.start(t); o.stop(t + d + 0.02); const s = c.createBufferSource(), b = c.createBiquadFilter(), n = c.createGain(); s.buffer = noise; b.type = 'lowpass'; b.frequency.value = f * 9; n.gain.setValueAtTime(loud * 0.35, t); n.gain.exponentialRampToValueAtTime(0.0001, t + 0.09); s.connect(b).connect(n).connect(g); s.start(t, Math.random()); s.stop(t + 0.12); };
    const timer = setInterval(() => { while (at < c.currentTime + 1) { const bar = Math.floor(step / 8), x = bars[Math.floor(bar / 4) % bars.length][bar % 2][step % 8]; if (x === 'B') hit(at, 52, 0.85, 0.55); if (x === 'b') hit(at, 74, 0.5, 0.35); if (x === 't') hit(at, 130, 0.3, 0.2); if (bar % 8 === 7 && step % 8 > 3) hit(at, 96 + (step % 8) * 8, 0.32, 0.22); at += beat; step++; } }, 250);
    return () => { clearInterval(timer); g.gain.cancelScheduledValues(c.currentTime); g.gain.setTargetAtTime(0, c.currentTime, 0.9); setTimeout(() => { g.disconnect(); wet.disconnect(); }, 4500); };
  }
}
