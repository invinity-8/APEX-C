/**
 * APEX 2.9 – sound: effects and music, synthesised in the browser with Web Audio.
 * APEX 2.10 – plus recorded Foley from Kenney's "RPG Audio" pack (CC0, public/audio/kenney): blade swishes and slices,
 * an axe chop, footsteps, cloth and belt sounds when gear is equipped, book pages, coins, doors. The recordings load
 * after the first click; until they are there (or if a browser cannot play them) the synthesised sound plays instead.
 *
 *  - Effects: sword swing, hit, critical hit, miss, bow shot, bite, growl, spells by element (fire roar, frost
 *    tinkle, lightning crackle, thunder boom, radiant bells, necrotic drone, acid bubbles, psychic warble, arcane
 *    shimmer), healing chime, buff shimmer, a soft click for the interface.
 *  - Music (APEX 4.10): pieces for the gate, the hideout, the lands and the guardians, and tunes played live (score.ts says
 *    which, music.ts plays them); files of one's own, kept in this browser, join in where they are meant to.
 *  - Ambience (APEX 4.10): wind, water, birds … (ambience.ts). Footsteps sound like the ground (playStep).
 *  - Settings per browser: a volume for everything, effects, music, ambience and voices. Browsers only allow sound after a
 *    click, so nothing plays before the first interaction.
 */
import { Ambience } from './ambience';
import { Jukebox } from './music';
import { TAKES } from './takes';
import { bedsOf, pieceOf, playlist, sungAt, TUNES, type Ground, type Place } from './score';


/** 'auto' or 'own:<name>' – a music file added on this device. */
export type Track = string;
export type Mood = 'battle' | 'explore' | 'menu';
export const TRACKS: Array<{ id: Track; label: string }> = [{ id: 'auto', label: '✨ Follows the game' }];
export interface SoundSettings { sfx: boolean; music: boolean; sfxVolume: number; musicVolume: number; /** APEX 4.10 – everything together, nature, voices (creatures, later dialogue); quiet while the window is in the background */ master: number; ambience: boolean; ambienceVolume: number; voiceVolume: number; quietBehind: boolean; rev?: number; track: Track; /** what an own file is meant for (missing: everything) */ moods?: Record<string, Mood> }
const KEY = 'apex.sound';
const REV = 410;
const DEFAULTS: SoundSettings = { sfx: true, music: true, sfxVolume: 0.7, musicVolume: 0.45, master: 0.9, ambience: true, ambienceVolume: 0.6, voiceVolume: 0.8, quietBehind: false, track: 'auto', rev: REV };

let settings: SoundSettings = (() => { try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SoundSettings>) }; } catch { return { ...DEFAULTS }; } })();
// before 4.10 there was no music in the game: “off” meant nothing then
if (settings.rev !== REV || !localStorageHas()) settings = { ...settings, music: true, musicVolume: Math.max(settings.musicVolume, 0.35), rev: REV };
function localStorageHas() { try { return localStorage.getItem(KEY) !== null; } catch { return false; } }
if (settings.track !== 'auto' && !settings.track.startsWith('own:')) settings = { ...settings, track: 'auto' }; // the built-in tunes are gone
const listeners = new Set<(s: SoundSettings) => void>();
export const soundSettings = () => settings;
export function setSoundSettings(change: Partial<SoundSettings>) {
  settings = { ...settings, ...change };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
  level(); syncMusic();
  for (const l of listeners) l(settings);
}
export const onSoundSettings = (f: (s: SoundSettings) => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** Puts the sliders onto the buses. */
function level() {
  if (!ctx) return; const t = ctx.currentTime, set = (g: GainNode | null, v: number) => g?.gain.setTargetAtTime(v, t, 0.08), away = settings.quietBehind && typeof document !== 'undefined' && document.hidden;
  set(mainBus, away ? 0 : settings.master); set(sfxBus, settings.sfx ? settings.sfxVolume : 0); set(voiceBus, settings.sfx ? settings.voiceVolume : 0); set(musicBus, settings.music ? settings.musicVolume : 0); set(ambBus, settings.ambience ? settings.ambienceVolume : 0);
}
let ctx: AudioContext | null = null;
let meter: AnalyserNode | null = null;
/** Loudness of what plays right now (0 … 1) – for the settings' level light and for checks. */
export function soundLevel(): number {
  if (!meter) return 0;
  const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d);
  return Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length);
}
let mainBus: GainNode | null = null, voiceBus: GainNode | null = null, ambBus: GainNode | null = null, echo: ConvolverNode | null = null, musicEcho: ConvolverNode | null = null, jukebox: Jukebox | null = null, ambience: Ambience | null = null;
let sfxBus: GainNode | null = null, musicBus: GainNode | null = null, noiseBuf: AudioBuffer | null = null;
function audio(): AudioContext | null {
  if (ctx) return ctx;
  const C = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return null;
  ctx = new C();
  const master = ctx.createDynamicsCompressor(), c = ctx, bus = (to: AudioNode) => { const g = c.createGain(); g.gain.value = 0; g.connect(to); return g; };
  meter = ctx.createAnalyser(); meter.fftSize = 2048;
  mainBus = bus(ctx.destination); master.connect(mainBus); mainBus.connect(meter); mainBus.gain.value = settings.master;
  sfxBus = bus(master); voiceBus = bus(master);
  // music and nature do not pass the compressor: a sword stroke must not make the birds fall silent
  musicBus = bus(mainBus); ambBus = bus(mainBus);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // the space around it: a short tail of fading noise, left and right apart
  const tail = ctx.createBuffer(2, ctx.sampleRate * 2.4, ctx.sampleRate); for (let ch = 0; ch < 2; ch++) { const x = tail.getChannelData(ch); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / x.length) ** 3 * 0.5; }
  const room = (to: AudioNode) => { const v = c.createConvolver(); v.buffer = tail; v.connect(to); return v; }; echo = room(ambBus); musicEcho = room(musicBus);
  level(); document.addEventListener?.('visibilitychange', level);
  return ctx;
}
/** Call once from a user gesture (the app does it on the first click). */
export function unlockSound() { const c = audio(); if (c?.state === 'suspended') void c.resume(); syncMusic(); loadSamples(); }

// ---------------------------------------------------------------- recorded Foley (Kenney RPG Audio, CC0)
const SAMPLE_FILES: Record<string, string[]> = {
  whoosh: ['drawKnife1', 'drawKnife2', 'drawKnife3'], slice: ['knifeSlice', 'knifeSlice2'], chop: ['chop'],
  step: ['footstep00', 'footstep02', 'footstep05', 'footstep07'], cloth: ['cloth1', 'cloth2', 'cloth3', 'cloth4', 'clothBelt'], belt: ['beltHandle1', 'metalLatch'],
  book: ['bookOpen'], page: ['bookFlip1', 'bookFlip2', 'bookFlip3'], bookClose: ['bookClose'], coins: ['handleCoins', 'handleCoins2'],
  door: ['doorOpen_1'], doorClose: ['doorClose_1'], drop: ['dropLeather'], latch: ['metalClick'],
};
const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const buffers = new Map<string, AudioBuffer>();
let loading = false;
/** Fetches and decodes the recordings once (after the first user gesture). */
function loadSamples() {
  const c = ctx; if (!c || loading || typeof fetch !== 'function') return;
  loading = true;
  const base = `${BASE}audio/kenney/`;
  fetch(`${BASE}audio/eleven/takes.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => c.decodeAudioData(b)).then((b) => { reel = b; }).catch(() => { /* the synthesised steps stay */ });
  for (const name of new Set(Object.values(SAMPLE_FILES).flat())) {
    fetch(`${base}${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => c.decodeAudioData(b)).then((buf) => { buffers.set(name, buf); }).catch(() => { /* the synthesised sound stays */ });
  }
}
/** Plays one recording of a group (random take, slight pitch variation); false when none is loaded. */
function sample(group: string, t: number, gain = 1, rate = 1): boolean {
  const c = ctx; if (!c || !sfxBus) return false;
  const takes = (SAMPLE_FILES[group] ?? []).filter((n) => buffers.has(n));
  if (!takes.length) return false;
  const src = c.createBufferSource(); src.buffer = buffers.get(takes[Math.floor(Math.random() * takes.length)])!;
  src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
  const g = c.createGain(); g.gain.value = gain;
  src.connect(g).connect(sfxBus); src.start(t);
  return true;
}
/** APEX 4.11 – one take out of the long recording (steps, blows, magic); false while it is not there. */
let reel: AudioBuffer | null = null; const lastTake = new Map<string, number>();
function take(group: string, out: AudioNode, t: number, gain = 1, rate = 1): boolean {
  const c = ctx, l = TAKES[group]; if (!c || !reel || !l?.length) return false;
  // never the same one twice in a row
  let n = Math.floor(Math.random() * l.length); if (l.length > 1 && n === lastTake.get(group)) n = (n + 1) % l.length; lastTake.set(group, n);
  const src = c.createBufferSource(), g = c.createGain(); src.buffer = reel; src.playbackRate.value = rate * (0.94 + Math.random() * 0.12); g.gain.value = gain; src.connect(g).connect(out); src.start(t, l[n][0], l[n][1]); return true;
}
const SPEAKERS = new Set(['gatewolf', 'bonewarden', 'spidermother', 'forgemaster', 'hagqueen', 'ironking', 'dragon', 'lich']), spoken = new Map<string, AudioBuffer>();
/** APEX 4.11 – a guardian speaks (or howls) when he shows himself; fetched when he is met. */
export async function speak(id: string, delay = 0): Promise<void> {
  const c = audio(); if (!c || !voiceBus || !settings.sfx || !SPEAKERS.has(id)) return;
  try {
    let b = spoken.get(id); const due = c.currentTime + delay; if (!b) { const r = await fetch(`${BASE}audio/eleven/${id}.mp3`); if (!r.ok) return; b = await c.decodeAudioData(await r.arrayBuffer()); spoken.set(id, b); }
    const s = c.createBufferSource(); s.buffer = b; s.connect(voiceBus); s.start(Math.max(c.currentTime, due));
  } catch { /* his words still stand on the screen */ }
}
/** Whether the recordings are ready (for tests and the settings). */
export const samplesLoaded = () => buffers.size;

// ---------------------------------------------------------------- building blocks
type Env = { a?: number; d: number; peak?: number };
function env(g: GainNode, t: number, e: Env) { const p = e.peak ?? 1; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(p, t + (e.a ?? 0.005)); g.gain.exponentialRampToValueAtTime(0.0001, t + (e.a ?? 0.005) + e.d); }
function tone(out: AudioNode, t: number, freq: number, e: Env, type: OscillatorType = 'sine', glide?: number, detune = 0) {
  const c = ctx!; const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune; if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, glide), t + (e.a ?? 0.005) + e.d);
  env(g, t, e); o.connect(g).connect(out); o.start(t); o.stop(t + (e.a ?? 0.005) + e.d + 0.05);
}
function noise(out: AudioNode, t: number, e: Env, filter: BiquadFilterType, f0: number, f1?: number, q = 1) {
  const c = ctx!; const s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = c.createBiquadFilter(); f.type = filter; f.frequency.setValueAtTime(f0, t); f.Q.value = q; if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + (e.a ?? 0.005) + e.d);
  const g = c.createGain(); env(g, t, e); s.connect(f).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + (e.a ?? 0.005) + e.d + 0.05);
}

// ---------------------------------------------------------------- effects
export type Sfx = 'swing' | 'hit' | 'crit' | 'miss' | 'bow' | 'bite' | 'growl' | 'heal' | 'buff' | 'click' | 'fire' | 'cold' | 'lightning' | 'thunder' | 'radiant' | 'necrotic' | 'acid' | 'poison' | 'psychic' | 'force' | 'arcane'
  /** APEX 2.10 – recorded: a blade slicing, an axe / club chopping, a footstep, gear equipped, a page, a book, coins, a door, something dropped */
  | 'slice' | 'chop' | 'step' | 'equip' | 'page' | 'book' | 'coins' | 'door' | 'drop'
  /** APEX 3.9 – blades meet: a fight begins */
  | 'clash'
  /** APEX 4.11 – the Obelisk wakes */
  | 'obelisk'
  /** APEX 4.2 – magic gathers in a hand; the void opens */
  | 'charge' | 'void'
  /** APEX 4.10 – things one does: drinking, lighting, putting out, breaking, a tree falls, a lid, a bell, a leap, a rustle */
  | 'gulp' | 'light' | 'snuff' | 'smash' | 'fall' | 'lid' | 'bell' | 'leap' | 'rustle'
  /** APEX 4.6 – how it ends: a body is hit; the blade cuts air; steel turns it aside; an arrow flies past and into wood; jaws snap shut on nothing; a spell goes out; a ward holds */
  | 'thud' | 'whiff' | 'parry' | 'whizz' | 'snap' | 'fizzle' | 'ward';
export function play(s: Sfx, delay = 0) {
  if (!settings.sfx) return;
  const c = audio(); if (!c || c.state !== 'running' || !sfxBus) return;
  const t = c.currentTime + delay, o = sfxBus;
  switch (s) {
    case 'swing': if (!sample('whoosh', t, 0.8)) noise(o, t, { a: 0.04, d: 0.22, peak: 1 }, 'bandpass', 600, 2600, 1.1); break;
    case 'miss': if (!sample('whoosh', t, 0.7, 1.15)) noise(o, t, { a: 0.05, d: 0.28, peak: 0.8 }, 'bandpass', 900, 3200, 1.2); break;
    case 'hit': play('swing', delay); tone(o, t + 0.12, 140, { d: 0.22, peak: 0.9 }, 'sine', 45); noise(o, t + 0.12, { d: 0.09, peak: 0.6 }, 'lowpass', 1800); break;
    case 'slice': play('swing', delay); if (take('x_slice', o, t + 0.05, 0.9)) break; tone(o, t + 0.12, 140, { d: 0.18, peak: 0.6 }, 'sine', 45); if (!sample('slice', t + 0.1, 0.9)) noise(o, t + 0.12, { d: 0.12, peak: 0.6 }, 'highpass', 2600); break;
    case 'chop': play('swing', delay); tone(o, t + 0.12, 120, { d: 0.25, peak: 0.9 }, 'sine', 40); if (!sample('chop', t + 0.1, 1)) noise(o, t + 0.12, { d: 0.1, peak: 0.7 }, 'lowpass', 1500); break;
    case 'step': if (!sample('step', t, 0.45)) noise(o, t, { d: 0.06, peak: 0.25 }, 'lowpass', 500); break;
    case 'equip': if (!sample('cloth', t, 0.8)) noise(o, t, { a: 0.02, d: 0.2, peak: 0.3 }, 'bandpass', 1500, 900, 0.8); sample('belt', t + 0.12, 0.5); break;
    case 'page': if (!sample('page', t, 1.6)) noise(o, t, { a: 0.03, d: 0.25, peak: 0.3 }, 'highpass', 3000, 1500); break;
    case 'book': if (!sample('book', t, 0.8)) noise(o, t, { a: 0.02, d: 0.3, peak: 0.35 }, 'bandpass', 1200, 500); break;
    case 'coins': if (!sample('coins', t, 0.8)) [2637, 3136, 2794].forEach((f, i) => tone(o, t + i * 0.05, f, { d: 0.18, peak: 0.1 }, 'triangle')); break;
    case 'door': if (!sample('door', t, 0.8)) tone(o, t, 180, { a: 0.1, d: 0.6, peak: 0.15 }, 'sawtooth', 120); break;
    case 'drop': if (!sample('drop', t, 0.8)) tone(o, t, 110, { d: 0.12, peak: 0.4 }, 'sine', 60); break;
    case 'clash': {
      sample('whoosh', t, 0.9, 0.9);
      // two blades: a hard click, then the long, slightly off-key ring of steel, twice
      for (const [k, base, loud] of [[0.1, 1180, 1], [0.34, 1420, 0.8]] as const) {
        noise(o, t + k, { d: 0.05, peak: 0.9 * loud }, 'highpass', 3200);
        [1, 1.52, 2.31, 2.97, 4.18].forEach((m, i) => tone(o, t + k, base * m, { a: 0.002, d: 1.5 / (1 + i * 0.7), peak: (0.2 * loud) / (1 + i * 0.6) }, i % 2 ? 'triangle' : 'sine', base * m * 0.994));
      }
      tone(o, t + 0.1, 70, { a: 0.01, d: 0.9, peak: 0.6 }, 'sine', 42); break;
    }
    case 'gulp': if (take('x_gulp', o, t, 0.9)) break; for (let i = 0; i < 3; i++) { tone(o, t + i * 0.2, 240 + i * 25, { a: 0.02, d: 0.09, peak: 0.3 }, 'sine', 430 + i * 40); noise(o, t + i * 0.2, { a: 0.02, d: 0.06, peak: 0.07 }, 'bandpass', 800, 1400, 2); } tone(o, t + 0.7, 1560, { d: 0.25, peak: 0.05 }, 'sine', 1540); break;
    case 'light': noise(o, t, { a: 0.02, d: 0.1, peak: 0.35 }, 'highpass', 3200, 5200); noise(o, t + 0.14, { a: 0.1, d: 0.6, peak: 0.4 }, 'lowpass', 1100, 380); break;
    case 'snuff': noise(o, t, { a: 0.01, d: 0.5, peak: 0.3 }, 'highpass', 4200, 2200); break;
    case 'smash': noise(o, t, { d: 0.12, peak: 0.9 }, 'lowpass', 2200); tone(o, t, 120, { d: 0.18, peak: 0.6 }, 'sine', 50); for (let i = 0; i < 7; i++) noise(o, t + 0.05 + Math.random() * 0.35, { d: 0.03, peak: 0.35 * Math.random() }, 'bandpass', 900 + Math.random() * 2600, undefined, 3); break;
    case 'fall': tone(o, t, 190, { a: 0.3, d: 0.5, peak: 0.07 }, 'sawtooth', 95); noise(o, t + 0.25, { a: 0.35, d: 0.3, peak: 0.35 }, 'bandpass', 2600, 1200, 0.6); tone(o, t + 0.85, 75, { d: 0.6, peak: 1 }, 'sine', 30); noise(o, t + 0.85, { d: 0.35, peak: 0.6 }, 'lowpass', 900); break;
    case 'lid': if (take('x_lid', o, t, 0.9)) break; if (!sample('latch', t, 0.7)) noise(o, t, { d: 0.03, peak: 0.4 }, 'highpass', 2500); tone(o, t + 0.1, 170, { a: 0.12, d: 0.34, peak: 0.07 }, 'sawtooth', 250); tone(o, t + 0.5, 110, { d: 0.1, peak: 0.35 }, 'sine', 70); break;
    case 'bell': [1, 2.01, 2.76, 4.1].forEach((m, i) => tone(o, t, 392 * m, { a: 0.004, d: 2.4 / (1 + i * 0.6), peak: 0.16 / (1 + i) }, 'sine')); break;
    case 'leap': if (!sample('whoosh', t, 0.45, 0.8)) noise(o, t, { a: 0.1, d: 0.25, peak: 0.3 }, 'bandpass', 500, 1500, 1); tone(o, t + 0.42, 100, { d: 0.14, peak: 0.5 }, 'sine', 48); break;
    case 'rustle': for (let i = 0; i < 6; i++) noise(o, t + i * 0.07 + Math.random() * 0.03, { a: 0.01, d: 0.06, peak: 0.16 }, 'bandpass', 2600 + Math.random() * 2200, undefined, 0.8); break;
    case 'thud': tone(o, t, 135, { d: 0.24, peak: 1 }, 'sine', 42); noise(o, t, { d: 0.1, peak: 0.7 }, 'lowpass', 1300); break;
    case 'whiff': if (!sample('whoosh', t, 0.7, 1.35)) noise(o, t, { a: 0.05, d: 0.24, peak: 0.7 }, 'bandpass', 1100, 4200, 1.3); noise(o, t + 0.07, { a: 0.05, d: 0.18, peak: 0.22 }, 'highpass', 3800, 6500); break;
    case 'parry': sample('whoosh', t, 0.5, 1.1); noise(o, t + 0.1, { d: 0.04, peak: 0.7 }, 'highpass', 3600); [1, 1.52, 2.31].forEach((m, i) => tone(o, t + 0.1, 1560 * m, { a: 0.002, d: 0.42 / (1 + i * 0.6), peak: 0.13 / (1 + i * 0.6) }, i % 2 ? 'triangle' : 'sine', 1545 * m)); break;
    case 'whizz': noise(o, t, { a: 0.09, d: 0.2, peak: 0.45 }, 'bandpass', 4200, 1500, 3); noise(o, t + 0.27, { d: 0.05, peak: 0.45 }, 'bandpass', 900, 700, 4); tone(o, t + 0.27, 520, { d: 0.09, peak: 0.2 }, 'triangle', 380); break;
    case 'snap': noise(o, t, { d: 0.035, peak: 0.8 }, 'highpass', 2300); tone(o, t, 900, { d: 0.04, peak: 0.25 }, 'square', 500); noise(o, t + 0.05, { a: 0.03, d: 0.2, peak: 0.25 }, 'bandpass', 900, 2200, 1); break;
    case 'fizzle': noise(o, t, { a: 0.02, d: 0.42, peak: 0.34 }, 'highpass', 5200, 1500); tone(o, t, 620, { a: 0.02, d: 0.34, peak: 0.13 }, 'triangle', 170); break;
    case 'ward': [988, 1482].forEach((f, i) => tone(o, t + i * 0.04, f, { a: 0.004, d: 0.55, peak: 0.16 }, 'sine', f * 1.01)); noise(o, t, { d: 0.05, peak: 0.25 }, 'highpass', 4200); break;
    case 'charge': [220, 330, 495].forEach((f, i) => tone(o, t + i * 0.09, f, { a: 0.3, d: 0.55, peak: 0.1 }, 'sine', f * 1.5)); noise(o, t, { a: 0.45, d: 0.3, peak: 0.16 }, 'bandpass', 500, 3400, 1.4); break;
    case 'void': tone(o, t, 62, { a: 0.5, d: 1.6, peak: 0.75 }, 'sine', 28); tone(o, t + 0.1, 93, { a: 0.6, d: 1.3, peak: 0.25 }, 'triangle', 41); noise(o, t, { a: 0.8, d: 0.9, peak: 0.3 }, 'bandpass', 1600, 180, 2); break;
    case 'crit': critBell(o, t); tone(o, t + 0.12, 90, { d: 0.35, peak: 0.8 }, 'sine', 34); break;
    case 'obelisk': if (!take('x_obelisk', o, t, 0.8)) play('void', delay); break;
    case 'bow': if (take('x_bow', o, t, 1)) break; tone(o, t, 220, { d: 0.18, peak: 0.4 }, 'sawtooth', 90); noise(o, t + 0.03, { a: 0.03, d: 0.35, peak: 0.25 }, 'highpass', 2500, 900); break;
    case 'bite': for (const k of [0, 0.09]) { noise(o, t + k, { d: 0.07, peak: 0.8 }, 'bandpass', 1400, 600, 2); tone(o, t + k, 120, { d: 0.08, peak: 0.5 }, 'square', 60); } break;
    case 'growl': {
      const o = voiceBus ?? sfxBus, g = c.createGain(); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; g.connect(lp).connect(o);
      const lfo = c.createOscillator(); const lg = c.createGain(); lfo.frequency.value = 23; lg.gain.value = 18;
      const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.setValueAtTime(78, t); osc.frequency.linearRampToValueAtTime(62, t + 0.9);
      lfo.connect(lg).connect(osc.frequency); osc.connect(g); env(g, t, { a: 0.12, d: 0.85, peak: 0.55 });
      osc.start(t); lfo.start(t); osc.stop(t + 1.1); lfo.stop(t + 1.1); noise(o, t, { a: 0.1, d: 0.8, peak: 0.15 }, 'bandpass', 300, 200, 3); break;
    }
    case 'heal': if (take('x_heal', o, t, 0.8)) break; [523, 659, 784, 1047].forEach((f, i) => tone(o, t + i * 0.08, f, { a: 0.01, d: 0.7, peak: 0.25 }, 'sine')); break;
    case 'buff': [784, 988, 1175].forEach((f, i) => tone(o, t + i * 0.05, f, { a: 0.02, d: 0.5, peak: 0.15 }, 'triangle')); noise(o, t, { a: 0.1, d: 0.4, peak: 0.08 }, 'highpass', 5000); break;
    case 'click': tone(o, t, 1800, { d: 0.03, peak: 0.12 }, 'square'); break;
    case 'fire': if (take('x_fire', o, t, 0.9)) break; noise(o, t, { a: 0.08, d: 0.9, peak: 0.6 }, 'lowpass', 900, 300); tone(o, t, 70, { a: 0.05, d: 0.8, peak: 0.5 }, 'sine', 40); break;
    case 'cold': [1568, 2093, 2637, 2093].forEach((f, i) => tone(o, t + i * 0.05, f, { d: 0.35, peak: 0.12 }, 'sine')); noise(o, t, { a: 0.05, d: 0.5, peak: 0.12 }, 'highpass', 6000); break;
    case 'lightning': for (let i = 0; i < 6; i++) noise(o, t + i * 0.035 + Math.random() * 0.02, { d: 0.04, peak: 0.6 }, 'highpass', 2500); tone(o, t + 0.2, 60, { d: 0.6, peak: 0.5 }, 'sine', 35); break;
    case 'thunder': noise(o, t, { a: 0.02, d: 1.3, peak: 0.9 }, 'lowpass', 400, 80); tone(o, t, 55, { d: 1.2, peak: 0.6 }, 'sine', 30); break;
    case 'radiant': [880, 1109, 1319, 1760].forEach((f) => tone(o, t, f, { a: 0.02, d: 1.0, peak: 0.12 }, 'sine')); break;
    case 'necrotic': [110, 116.5].forEach((f) => tone(o, t, f, { a: 0.15, d: 0.9, peak: 0.3 }, 'sawtooth', f * 0.7)); break;
    case 'acid': case 'poison': for (let i = 0; i < 5; i++) tone(o, t + i * 0.07, 300 + Math.random() * 500, { d: 0.08, peak: 0.25 }, 'sine', 900); break;
    case 'psychic': tone(o, t, 440, { a: 0.1, d: 0.8, peak: 0.25 }, 'sine', 220, 0); tone(o, t, 447, { a: 0.1, d: 0.8, peak: 0.25 }, 'sine', 230); break;
    case 'force': case 'arcane': [659, 880, 1175, 1568].forEach((f, i) => tone(o, t + i * 0.04, f, { d: 0.4, peak: 0.14 }, 'triangle')); break;
  }
}

const DEEDS: Record<string, Sfx> = { open: 'lid', light: 'light', douse: 'snuff', openDoor: 'door', closeDoor: 'drop', barDoor: 'lid', shut: 'drop', unshut: 'door', clear: 'rustle', smash: 'smash', topple: 'smash', fell: 'fall', drink: 'gulp', play: 'bell', pray: 'radiant', look: 'page' };
/** APEX 4.10 – what a deed on the map sounds like once it has worked. */
export function playDeed(x: { action?: unknown; deed?: unknown }) { const s = x.action === 'thing' ? DEEDS[String(x.deed)] : x.action === 'goodie' ? 'rustle' : x.action === 'useItem' ? 'gulp' : x.action === 'jump' ? 'leap' : x.action === 'pickup' ? 'equip' : x.action === 'torch' ? 'light' : undefined; if (s) play(s); }
const STEP_GAIN: Partial<Record<Ground, number>> = { grass: 0.75, leaves: 0.6, stone: 0.8, wood: 0.8, gravel: 0.6, water: 0.7, sand: 0.6, snow: 0.7, mud: 0.7 };
/** APEX 4.10 – a footstep: the sole on this ground. `loud` 0–1 (how near), `heavy` > 1 for big creatures. */
export function playStep(ground: Ground, loud = 1, heavy = 1) {
  if (!settings.sfx || loud < 0.04) return; const c = audio(); if (!c || c.state !== 'running' || !sfxBus) return;
  const t = c.currentTime, o = c.createGain(), r = Math.random; o.gain.value = Math.min(1, loud) * (0.85 + r() * 0.3); o.connect(sfxBus); setTimeout(() => o.disconnect(), 900);
  const thump = (f: number, peak: number, d = 0.07) => tone(o, t, (f * (0.94 + r() * 0.12)) / Math.sqrt(heavy), { d: d * heavy, peak: peak * Math.min(1.8, heavy) }, 'sine', (f * 0.55) / Math.sqrt(heavy)), rustle = (n: number, type: BiquadFilterType, f: number, peak: number, d: number, gap: number, q = 1) => { for (let i = 0; i < n; i++) noise(o, t + i * gap + r() * 0.012, { a: 0.004, d: d * (0.7 + r() * 0.6), peak: peak * (1 - i / (n + 1)) }, type, f * (0.85 + r() * 0.3), undefined, q); };
  // recorded steps first; big creatures tread slower and deeper
  if (take(ground === 'ash' ? 's_dirt' : `s_${ground}`, o, t, STEP_GAIN[ground] ?? 0.8, 1 / Math.sqrt(Math.max(1, heavy)))) { if (heavy > 1.2) thump(70, 0.3); return; }
  switch (ground) {
    case 'grass': thump(85, 0.16); rustle(2, 'lowpass', 900, 0.1, 0.07, 0.03, 0.7); break;
    case 'leaves': thump(85, 0.14); rustle(5, 'bandpass', 4200, 0.16, 0.03, 0.022, 0.9); if (r() < 0.18) noise(o, t + 0.05, { d: 0.018, peak: 0.45 }, 'bandpass', 2100, 1500, 4); break;
    case 'dirt': thump(95, 0.26); rustle(2, 'lowpass', 900, 0.16, 0.06, 0.03); break;
    case 'gravel': thump(110, 0.16); rustle(6, 'bandpass', 2600, 0.24, 0.022, 0.017, 2.2); break;
    case 'sand': rustle(2, 'bandpass', 1700, 0.14, 0.13, 0.05, 0.6); thump(70, 0.1); break;
    case 'snow': thump(75, 0.1); for (let i = 0; i < 7; i++) noise(o, t + i * 0.019 + r() * 0.008, { d: 0.026, peak: 0.17 * (1 - Math.abs(i - 2.5) / 6) }, 'bandpass', 1500 + r() * 900, undefined, 2.6); break;
    case 'ice': thump(190, 0.14, 0.04); tone(o, t, 2300 + r() * 700, { d: 0.1, peak: 0.035 }, 'sine', 1900); noise(o, t, { d: 0.05, peak: 0.1 }, 'highpass', 5200); break;
    case 'water': noise(o, t, { a: 0.012, d: 0.2, peak: 0.3 }, 'bandpass', 950, 2300, 0.9); for (let i = 0; i < 3; i++) tone(o, t + 0.06 + r() * 0.16, 500 + r() * 600, { d: 0.045, peak: 0.07 }, 'sine', 1300); thump(80, 0.1); break;
    case 'mud': noise(o, t, { a: 0.02, d: 0.13, peak: 0.34 }, 'lowpass', 620, 260, 3); tone(o, t + 0.09, 210, { a: 0.015, d: 0.07, peak: 0.13 }, 'sine', 430); break;
    case 'wood': thump(165, 0.42, 0.1); tone(o, t, 330 + r() * 60, { d: 0.055, peak: 0.13 }, 'triangle', 240); if (!sample('step', t, 0.22)) rustle(1, 'bandpass', 1100, 0.2, 0.04, 0); if (r() < 0.05) tone(o, t + 0.1, 410, { a: 0.07, d: 0.16, peak: 0.022 }, 'sawtooth', 560); break;
    case 'metal': thump(140, 0.2); [1, 1.62, 2.4].forEach((m, i) => tone(o, t, 620 * m, { a: 0.001, d: 0.2 / (i + 1), peak: 0.06 }, 'triangle', 610 * m)); break;
    case 'cloth': thump(75, 0.18); rustle(1, 'lowpass', 700, 0.08, 0.09, 0); break;
    case 'ash': thump(80, 0.18); rustle(4, 'bandpass', 2100, 0.13, 0.032, 0.024, 1.6); break;
    case 'crystal': thump(150, 0.16); tone(o, t, [1568, 1760, 2093, 2349][Math.floor(r() * 4)], { a: 0.002, d: 0.5, peak: 0.03 }, 'sine'); if (!sample('step', t, 0.2)) rustle(1, 'highpass', 3000, 0.12, 0.04, 0); break;
    default: thump(120, 0.2); if (!sample('step', t, 0.42 * loud)) rustle(1, 'lowpass', 1500, 0.24, 0.05, 0);
  }
}

/** The bright ring of a critical hit. */
function critBell(o: AudioNode, t: number) { tone(o, t + 0.13, 1320, { d: 0.6, peak: 0.25 }, 'triangle'); tone(o, t + 0.13, 1980, { d: 0.5, peak: 0.12 }, 'sine'); }

export interface Cue { s: Sfx; at: number }
/**
 * APEX 4.6 – the sounds of a combat event, so that one hears how it ended without looking: whatever hits ends in a low blow,
 * whatever misses in something high and airy (air, steel, an arrow in the wood, a spell going out), a passed save in a ward.
 */
export function cuesOf(f: { id?: string; kind: string; element: string; ranged?: boolean; label?: string }): Cue[] {
  const label = f.label ?? '', magic = f.element !== 'physical' && f.element !== 'heal', el = f.element as Sfx, c = (s: Sfx, at = 0): Cue => ({ s, at });
  if (f.kind === 'hold') return label ? [c('charge')] : [];
  if (f.kind === 'spell') return [c(/gravit|void|dark star|pulse wave/i.test(label) ? 'void' : 'charge')];
  if (f.kind === 'pet') return [c('buff')];
  if (f.kind === 'heal' || f.kind === 'buff') return [c(f.kind)];
  if (f.kind === 'debuff') return [c(magic ? el : 'necrotic')];
  if (f.kind === 'area') return [c(f.element === 'physical' ? 'thunder' : f.element === 'heal' ? 'heal' : el)];
  if (f.kind === 'resist') return [c('ward')];
  const beastly = /bite|claw|gore|tusk|maul|talon|sting|tail|horn/i.test(label), bow = !!f.ranged && !magic;
  if (f.kind === 'miss') return magic ? [c('fizzle')] : bow ? [c('bow'), c('whizz', 0.2)] : beastly ? [c('snap')] : [c([...(f.id ?? label)].reduce((n, x) => n + x.charCodeAt(0), 0) % 2 ? 'parry' : 'whiff')];
  const crit = f.kind === 'crit' ? [c('crit', bow ? 0.25 : 0)] : [];
  if (magic) return [c(el), c('thud', 0.12), ...crit];
  if (bow) return [c('bow'), c('thud', 0.25), ...crit];
  if (beastly) return [c('bite'), c('thud', 0.1), ...crit];
  return [c(/axe|hammer|maul|club|mace|flail|morningstar|staff|fist|slam|unarmed|greatclub|pick/i.test(label) ? 'chop' : /sword|dagger|scimitar|rapier|blade|knife|sickle|scythe|glaive|halberd|spear|trident/i.test(label) ? 'slice' : 'hit'), ...crit];
}
/** The sound of a combat event (from the scene's visual effects). */
export function playFx(f: Parameters<typeof cuesOf>[0] & { from?: string }) {
  for (const x of cuesOf(f)) play(x.s, x.at);
  if (f.kind !== 'miss' && f.kind !== 'resist' && /bite|claw|gore|maul/i.test(f.label ?? '') && Math.random() < 0.4) play('growl', 0.15);
}

// ---------------------------------------------------------------- music and ambience (APEX 4.10: score.ts, music.ts, ambience.ts)
let place: Place = { where: 'gate' }, held: { list: string[]; drums: boolean } = { list: [], drums: false }, placeKey = '', mine: string[] | null = null;
/** Where the player is now; music and nature follow. */
export function setPlace(p: Place) { const key = JSON.stringify(p); if (key === placeKey) return; placeKey = key; const was = place; place = p; syncMusic(!!p.boss && !was.boss); }
export const placeNow = () => place;
const moodOf = (p: Place): Mood => (p.fight || p.boss ? 'battle' : p.where === 'land' ? 'explore' : 'menu');
function syncMusic(fast = false) {
  const c = ctx; if (!c || !musicBus || !ambBus || !noiseBuf || !echo || !musicEcho) return;
  ambience ??= new Ambience(c, ambBus, noiseBuf, echo); if (!settings.ambience) ambience.stop(); else if (place.where !== 'menu') ambience.set(bedsOf(place));
  if (!mine) { mine = []; void ownMusic().then((l) => { mine = l; if (l.length) syncMusic(); }); }
  jukebox ??= new Jukebox({ c, out: musicBus, echo: musicEcho, noise: noiseBuf, base: (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/', own: async (name) => ((await ask('readonly', (st) => st.get(name))) as Blob | undefined) ?? null });
  const game = playlist(place); if (game) held = game;
  if (!settings.music) { jukebox.set([], false); return; }
  if (settings.track !== 'auto') { jukebox.set([settings.track], false, fast); return; }
  // files of one's own that are meant for this moment come first, the guardian's song stays his
  const own = place.boss ? [] : mine.filter((f) => settings.moods?.[f] === moodOf(place)).map((f) => `own:${f}`);
  jukebox.set([...own, ...held.list], held.drums && !own.length, fast);
}
/** What plays right now, for people. */
export function musicNow(): string | null { const n = jukebox?.now; if (!n || !settings.music) return null; return n.id.startsWith('own:') ? n.id.slice(4) : n.id.startsWith('tune:') ? `A tune of the land (${n.id.slice(5) in TUNES ? n.id.slice(5) : 'plains'})` : pieceOf(n.id)?.title ?? n.id; }
/** The line the guardian sings at this moment. */
export function sungNow(): string | null { const n = jukebox?.now; return n?.id === 'kneel' && settings.music && settings.musicVolume > 0 ? sungAt(n.at) : null; }
export const nextPiece = () => jukebox?.skip();
// for checks in the browser only (localStorage apex.debug3d, like the 3D map)
try { if (typeof window !== 'undefined' && localStorage.getItem('apex.debug3d')) (window as unknown as { __apexSound?: object }).__apexSound = { level: soundLevel, now: () => jukebox?.now ?? null, place: () => place }; } catch { /* private mode */ }
/** Files that fit the moment: meant for it, else those meant for everything. */
export function fitting(files: string[], moods: Record<string, Mood> | undefined, now: Mood): string[] { const own = files.filter((f) => moods?.[f] === now); return own.length ? own : files.filter((f) => !moods?.[f]); }

// ---- own music files: kept in this browser only (IndexedDB), never sent anywhere
const db = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('apex-music', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const ask = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => { const d = await db(); return new Promise<T>((ok, no) => { const r = f(d.transaction('files', mode).objectStore('files')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
export const ownMusic = async (): Promise<string[]> => { try { return ((await ask('readonly', (s) => s.getAllKeys())) as string[]).map(String); } catch { return []; } };
export const addOwnMusic = (file: File) => ask('readwrite', (s) => s.put(file, file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60)));
export const removeOwnMusic = (name: string) => ask('readwrite', (s) => s.delete(name));
/** Something about the own files changed: choose again. */
export function refreshMusic() { mine = null; syncMusic(); }
