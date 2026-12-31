/**
 * APEX 2.9 – sound: effects and music, synthesised in the browser with Web Audio.
 * APEX 2.10 – plus recorded Foley from Kenney's "RPG Audio" pack (CC0, public/audio/kenney): blade swishes and slices,
 * an axe chop, footsteps, cloth and belt sounds when gear is equipped, book pages, coins, doors. The recordings load
 * after the first click; until they are there (or if a browser cannot play them) the synthesised sound plays instead.
 *
 *  - Effects: sword swing, hit, critical hit, miss, bow shot, bite, growl, spells by element (fire roar, frost
 *    tinkle, lightning crackle, thunder boom, radiant bells, necrotic drone, acid bubbles, psychic warble, arcane
 *    shimmer), healing chime, buff shimmer, a soft click for the interface.
 *  - Music (APEX 3.5): only the person's own files, kept in this browser. Every file can be meant for battle, exploring
 *    or the menus; "Auto" picks among those that fit and goes on to the next. Without files there is no music.
 *  - Settings per browser: effects and music on/off and volume, the track. Browsers only allow sound after a click,
 *    so nothing plays before the first interaction.
 */


/** 'auto' or 'own:<name>' – a music file added on this device. */
export type Track = string;
export type Mood = 'battle' | 'explore' | 'menu';
export const TRACKS: Array<{ id: Track; label: string }> = [{ id: 'auto', label: '✨ Auto (follows the game)' }];
export interface SoundSettings { sfx: boolean; music: boolean; sfxVolume: number; musicVolume: number; track: Track; /** what an own file is meant for (missing: everything) */ moods?: Record<string, Mood> }
const KEY = 'apex.sound';
const DEFAULTS: SoundSettings = { sfx: true, music: false, sfxVolume: 0.7, musicVolume: 0.35, track: 'auto' };

let settings: SoundSettings = (() => { try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SoundSettings>) }; } catch { return { ...DEFAULTS }; } })();
if (settings.track !== 'auto' && !settings.track.startsWith('own:')) settings = { ...settings, track: 'auto' }; // the built-in tunes are gone
const listeners = new Set<(s: SoundSettings) => void>();
export const soundSettings = () => settings;
export function setSoundSettings(change: Partial<SoundSettings>) {
  settings = { ...settings, ...change };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
  if (sfxBus) sfxBus.gain.value = settings.sfx ? settings.sfxVolume : 0;
  if (musicBus) musicBus.gain.setTargetAtTime(settings.music ? settings.musicVolume : 0, ctx!.currentTime, 0.3);
  syncMusic();
  for (const l of listeners) l(settings);
}
export const onSoundSettings = (f: (s: SoundSettings) => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

let ctx: AudioContext | null = null;
let meter: AnalyserNode | null = null;
/** Loudness of what plays right now (0 … 1) – for the settings' level light and for checks. */
export function soundLevel(): number {
  if (!meter) return 0;
  const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d);
  return Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length);
}
let sfxBus: GainNode | null = null, musicBus: GainNode | null = null, noiseBuf: AudioBuffer | null = null;
function audio(): AudioContext | null {
  if (ctx) return ctx;
  const C = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return null;
  ctx = new C();
  const master = ctx.createDynamicsCompressor(); master.connect(ctx.destination);
  meter = ctx.createAnalyser(); meter.fftSize = 2048; master.connect(meter);
  sfxBus = ctx.createGain(); sfxBus.gain.value = settings.sfx ? settings.sfxVolume : 0; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = settings.music ? settings.musicVolume : 0; musicBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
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
const buffers = new Map<string, AudioBuffer>();
let loading = false;
/** Fetches and decodes the recordings once (after the first user gesture). */
function loadSamples() {
  const c = ctx; if (!c || loading || typeof fetch !== 'function') return;
  loading = true;
  const base = `${(import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'}audio/kenney/`;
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
  /** APEX 4.2 – magic gathers in a hand; the void opens */
  | 'charge' | 'void'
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
    case 'slice': play('swing', delay); tone(o, t + 0.12, 140, { d: 0.18, peak: 0.6 }, 'sine', 45); if (!sample('slice', t + 0.1, 0.9)) noise(o, t + 0.12, { d: 0.12, peak: 0.6 }, 'highpass', 2600); break;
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
    case 'bow': tone(o, t, 220, { d: 0.18, peak: 0.4 }, 'sawtooth', 90); noise(o, t + 0.03, { a: 0.03, d: 0.35, peak: 0.25 }, 'highpass', 2500, 900); break;
    case 'bite': for (const k of [0, 0.09]) { noise(o, t + k, { d: 0.07, peak: 0.8 }, 'bandpass', 1400, 600, 2); tone(o, t + k, 120, { d: 0.08, peak: 0.5 }, 'square', 60); } break;
    case 'growl': {
      const g = c.createGain(); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; g.connect(lp).connect(o);
      const lfo = c.createOscillator(); const lg = c.createGain(); lfo.frequency.value = 23; lg.gain.value = 18;
      const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.setValueAtTime(78, t); osc.frequency.linearRampToValueAtTime(62, t + 0.9);
      lfo.connect(lg).connect(osc.frequency); osc.connect(g); env(g, t, { a: 0.12, d: 0.85, peak: 0.55 });
      osc.start(t); lfo.start(t); osc.stop(t + 1.1); lfo.stop(t + 1.1); noise(o, t, { a: 0.1, d: 0.8, peak: 0.15 }, 'bandpass', 300, 200, 3); break;
    }
    case 'heal': [523, 659, 784, 1047].forEach((f, i) => tone(o, t + i * 0.08, f, { a: 0.01, d: 0.7, peak: 0.25 }, 'sine')); break;
    case 'buff': [784, 988, 1175].forEach((f, i) => tone(o, t + i * 0.05, f, { a: 0.02, d: 0.5, peak: 0.15 }, 'triangle')); noise(o, t, { a: 0.1, d: 0.4, peak: 0.08 }, 'highpass', 5000); break;
    case 'click': tone(o, t, 1800, { d: 0.03, peak: 0.12 }, 'square'); break;
    case 'fire': noise(o, t, { a: 0.08, d: 0.9, peak: 0.6 }, 'lowpass', 900, 300); tone(o, t, 70, { a: 0.05, d: 0.8, peak: 0.5 }, 'sine', 40); break;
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

// ---------------------------------------------------------------- music (APEX 3.2: tunes.ts + instruments.ts)
let mood: Mood = 'menu';
let playing: string | null = null;
let listAt = 0;
export function setMusicMood(m: Mood) { if (m !== mood) { mood = m; listAt = 0; syncMusic(); } }
const wanted = (): string | null => (!settings.music ? null : settings.track !== 'auto' ? settings.track : `auto:${mood}`);
let ownAudio: { el: HTMLAudioElement; name: string } | null = null;
/** Fades out and stops. */
function stopPiece() {
  const o = ownAudio; ownAudio = null; if (!o) return;
  const from = o.el.volume, t0 = Date.now(), t = window.setInterval(() => { const k = 1 - (Date.now() - t0) / 900; if (k <= 0) { clearInterval(t); o.el.pause(); URL.revokeObjectURL(o.el.src); } else o.el.volume = from * k; }, 60);
}
function syncMusic() {
  const w = wanted();
  if (w === playing) return;
  const c = audio();
  stopPiece();
  playing = w;
  if (!w || !c || !musicBus) return;
  if (w.startsWith('own:')) void playOwn(w.slice(4), w, true); else void nextAuto(w);
}
/** Files that fit the moment: meant for it, else those meant for everything. */
export function fitting(files: string[], moods: Record<string, Mood> | undefined, now: Mood): string[] { const own = files.filter((f) => moods?.[f] === now); return own.length ? own : files.filter((f) => !moods?.[f]); }
async function nextAuto(key: string) { const list = fitting(await ownMusic(), settings.moods, mood); if (list.length && playing === key) void playOwn(list[listAt++ % list.length], key, list.length < 2); }

// ---- own music files: kept in this browser only (IndexedDB), never sent anywhere
const db = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('apex-music', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const ask = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => { const d = await db(); return new Promise<T>((ok, no) => { const r = f(d.transaction('files', mode).objectStore('files')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
export const ownMusic = async (): Promise<string[]> => { try { return ((await ask('readonly', (s) => s.getAllKeys())) as string[]).map(String); } catch { return []; } };
export const addOwnMusic = (file: File) => ask('readwrite', (s) => s.put(file, file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60)));
export const removeOwnMusic = (name: string) => ask('readwrite', (s) => s.delete(name));
async function playOwn(name: string, key: string, loop: boolean) {
  try {
    const file = (await ask('readonly', (s) => s.get(name))) as Blob | undefined;
    if (!file || playing !== key || !ctx || !musicBus) return;
    const el = new Audio(URL.createObjectURL(file)); el.loop = loop; el.onended = () => { if (playing === key) { ownAudio = null; URL.revokeObjectURL(el.src); void nextAuto(key); } };
    ctx.createMediaElementSource(el).connect(musicBus);
    ownAudio = { el, name }; await el.play();
  } catch { /* the browser cannot play this file */ }
}
/** Something about the own files changed: choose again. */
export function refreshMusic() { stopPiece(); playing = null; syncMusic(); }
