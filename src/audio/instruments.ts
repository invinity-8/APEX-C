/**
 * APEX 3.2 – three small instruments for the music (tunes.ts): lute and harp are plucked strings (Karplus–Strong: a
 * short noise running round in a loop that gets duller, which is what a string does), the flute is a soft tone with
 * breath and vibrato. Everything goes through one small room. Works on any BaseAudioContext, so tests can render it.
 */
import type { Tune } from './tunes';

const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
export interface Band { ctx: BaseAudioContext; dry: GainNode; room: GainNode; strings: Map<string, AudioBuffer>; noise: AudioBuffer }

export function makeBand(ctx: BaseAudioContext, out: AudioNode): Band {
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 5200; tone.Q.value = 0.3; tone.connect(out);
  const dry = ctx.createGain(); dry.gain.value = 0.8; dry.connect(tone);
  const room = ctx.createGain(); room.gain.value = 0.55;
  const ir = ctx.createBuffer(2, Math.round(ctx.sampleRate * 2.4), ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / d.length; lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.45 * t); d[i] = lp * (1 - t) ** 3.2 * (i < 900 ? i / 900 : 1); } }
  const conv = ctx.createConvolver(); conv.buffer = ir; room.connect(conv).connect(tone);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const n = noise.getChannelData(0); for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
  return { ctx, dry, room, strings: new Map(), noise };
}

/** One plucked string as a sound of its own (kept per note). */
function string(b: Band, note: number, kind: 'lute' | 'harp'): AudioBuffer {
  const key = `${kind}${note}`, hit = b.strings.get(key);
  if (hit) return hit;
  const sr = b.ctx.sampleRate, f = hz(note), len = Math.round(sr * (kind === 'harp' ? 3.2 : 2.2)), buf = b.ctx.createBuffer(1, len, sr), out = buf.getChannelData(0);
  const period = sr / f - 0.5, N = Math.max(2, Math.floor(period)), frac = period - N;
  const line = new Float32Array(N + 1);
  // the pluck: smoothed noise (a finger, not a pick) taken from one point of the string
  let lp = 0; const soft = kind === 'harp' ? 0.22 : 0.38;
  for (let i = 0; i <= N; i++) { lp += (Math.random() * 2 - 1 - lp) * soft; line[i] = lp; }
  const at = Math.max(1, Math.floor(N * (kind === 'harp' ? 0.45 : 0.2))), ex = Float32Array.from(line, (v, i) => v - line[(i + at) % (N + 1)] * 0.7);
  let mean = 0; for (const v of ex) mean += v / ex.length;
  let peak = 0; for (let i = 0; i <= N; i++) { line[i] = ex[i] - mean; peak = Math.max(peak, Math.abs(line[i])); }
  for (let i = 0; i <= N; i++) line[i] /= peak || 1;
  // loss per round so that every note rings about as long
  const ring = (kind === 'harp' ? 2.6 : 1.5) * (note < 55 ? 1.2 : 1), g = 10 ** (-3 / (f * ring));
  let p = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const a = line[p], c = line[(p + 1) % (N + 1)], v = c + (a - c) * frac;
    const y = g * (0.5 * v + 0.5 * last); last = v;
    out[i] = v * Math.min(1, i / 40) * Math.min(1, (len - i) / (sr * 0.2));
    line[p] = y; p = (p + 1) % (N + 1);
  }
  b.strings.set(key, buf);
  return buf;
}
function send(b: Band, node: AudioNode, wet: number) { node.connect(b.dry); const w = b.ctx.createGain(); w.gain.value = wet; node.connect(w).connect(b.room); }

export function pluck(b: Band, t: number, note: number, vel: number, kind: 'lute' | 'harp') {
  const s = b.ctx.createBufferSource(); s.buffer = string(b, note, kind);
  const g = b.ctx.createGain(); g.gain.value = vel * (note < 50 ? 0.8 : 1);
  s.connect(g); send(b, g, kind === 'harp' ? 0.6 : 0.4); s.start(Math.max(0, t));
}
export function flute(b: Band, t: number, note: number, dur: number, vel: number) {
  const c = b.ctx, f = hz(note), g = c.createGain(), end = t + dur;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.09); g.gain.setValueAtTime(vel * 0.9, Math.max(t + 0.1, end - 0.12)); g.gain.linearRampToValueAtTime(0, end + 0.08);
  const vib = c.createOscillator(), depth = c.createGain(); vib.frequency.value = 4.7; depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(f * 0.004, t + Math.min(0.6, dur)); vib.connect(depth); vib.start(t); vib.stop(end + 0.1);
  for (const [k, a] of [[1, 1], [2, 0.16], [3, 0.05]] as const) { const o = c.createOscillator(), og = c.createGain(); o.frequency.value = f * k; og.gain.value = a; depth.connect(o.frequency); o.connect(og).connect(g); o.start(t); o.stop(end + 0.1); }
  const air = c.createBufferSource(), bp = c.createBiquadFilter(), ag = c.createGain(); air.buffer = b.noise; air.loop = true; bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 2; ag.gain.value = 0.05; air.connect(bp).connect(ag).connect(g); air.start(t); air.stop(end + 0.1);
  send(b, g, 0.7);
}
export function drum(b: Band, t: number, vel: number, low: boolean) {
  const c = b.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(low ? 96 : 150, t); o.frequency.exponentialRampToValueAtTime(low ? 48 : 90, t + 0.12);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + (low ? 0.55 : 0.25)); o.connect(g); o.start(t); o.stop(t + 0.7);
  const s = c.createBufferSource(), lp = c.createBiquadFilter(), sg = c.createGain(); s.buffer = b.noise; lp.type = 'lowpass'; lp.frequency.value = low ? 380 : 900; sg.gain.setValueAtTime(vel * 0.35, t); sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.07); s.connect(lp).connect(sg); s.start(t); s.stop(t + 0.1);
  send(b, g, 0.35); send(b, sg, 0.2);
}
/** Quiet bowed chord under slow pieces. */
function pad(b: Band, t: number, notes: number[], dur: number, vel: number) {
  const c = b.ctx, lp = c.createBiquadFilter(), g = c.createGain(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.connect(g);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + dur * 0.35); g.gain.linearRampToValueAtTime(0, t + dur * 1.1);
  for (const n of notes) for (const d of [-5, 4]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + dur * 1.15); }
  send(b, g, 0.8);
}

/** Schedules one round of a tune from `t0`; returns when the next one may start. */
export function playRound(b: Band, tune: Tune, round: number, t0: number, part?: { from: number; to: number }): number {
  const beat = 60 / tune.bpm, bars = tune.chords.length, lead = tune.lead[round % 2], from = part?.from ?? 0, to = part?.to ?? Infinity;
  const human = () => (Math.random() - 0.5) * 0.016, ok = (x: number) => x >= from - 1e-6 && x < to - 1e-6;
  let at = 0;
  for (const [n, len] of tune.melody) {
    if (n !== null && ok(at)) {
      const t = t0 + at * beat + human(), strong = at % tune.bar === 0 ? 1.1 : 1;
      if (lead === 'flute') flute(b, t, n, len * beat * 0.96, 0.17 * strong); else pluck(b, t, n, 0.5 * strong * (0.92 + Math.random() * 0.12), lead);
    }
    at += len;
  }
  for (let bar = 0; bar < bars; bar++) tune.chords[bar].forEach((ch, half, all) => {
    const start = bar * tune.bar + (half * tune.bar) / all.length, span = tune.bar / all.length;
    const hit = (off: number, i: number, v: number, kind: 'lute' | 'harp' = 'lute') => { if (off < span && ok(start + off)) pluck(b, t0 + (start + off) * beat + human(), ch[i % ch.length], v, kind); };
    if (tune.comp === 'arpeggio') { const pat = [0, 2, 3, 4, 3, 2]; for (let k = 0; k < span; k++) hit(k, tune.bar === 6 ? pat[k % 6] : [0, 2, 3, 4][k % 4], k === 0 ? 0.36 : 0.2, 'harp'); }
    else if (tune.comp === 'waltz') { hit(0, 0, 0.36); hit(1, 2, 0.17); hit(1.02, 3, 0.15); hit(2, 3, 0.17); hit(2.02, 4, 0.14); }
    else if (tune.comp === 'strum') for (let k = 0; k < span; k += 1) { if (k % 2 === 0) hit(k, k % 4 === 0 ? 0 : 1, 0.34); else for (let i = 2; i < 5; i++) hit(k + (i - 2) * 0.02, i, 0.13); }
    else if (tune.comp === 'slow') { hit(0, 0, 0.3, 'harp'); if (ok(start)) pad(b, t0 + start * beat, ch.slice(0, 3), span * beat, 0.028); hit(span / 2, 2, 0.13, 'harp'); }
    else { for (let k = 0; k < span; k += 0.5) hit(k, k % 2 === 1.5 ? 1 : 0, k % 1 === 0 ? 0.3 : 0.16); if (ok(start)) pad(b, t0 + start * beat, ch.slice(0, 3), span * beat, 0.03); }
  });
  if (tune.drum) for (let k = 0; k < bars * tune.bar; k += 0.5) {
    if (!ok(k)) continue;
    const i = k % tune.bar, t = t0 + k * beat + human() * 0.4;
    if (tune.drum === 'soft') { if (i === 0) drum(b, t, 0.3, true); else if (i === 2) drum(b, t, 0.2, false); else if (i === 3.5) drum(b, t, 0.1, false); }
    else if (i === 0 || i === 1.5 || i === 2) drum(b, t, i === 0 ? 0.5 : 0.32, true); else if (i === 3 || i === 3.5) drum(b, t, 0.18, false);
  }
  return t0 + (bars + tune.rest) * tune.bar * beat;
}
