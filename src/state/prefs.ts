/** APEX 4.10 – what somebody has set on this device: graphics, comfort, keys. Sound has its own store (audio/sound.ts). */
import { useSyncExternalStore } from 'react';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export interface Prefs { /** the picture shakes with heavy blows */ shake: boolean; /** pollen, embers, blown sand … */ air: boolean; mist: boolean; /** footprints and dust */ tracks: boolean; /** the words the guardian sings */ songText: boolean; /** pictures a second at most (0: as the quality says) */ fps: number; perf: boolean; keys: Record<KeyAct, string> }
export const KEY_ACTS = [
  ['endTurn', 'End turn', ''], ['again', 'Do the last thing again', 'r'], ['bag', 'Backpack', 'i'], ['weapons', 'Switch weapon set', 'x'], ['sneak', 'Sneak (outside a fight)', 'c'], ['perf', 'Performance overlay', 'f1'], ['settings', 'Settings', 'f10'],
  ['camUp', 'Map: forward', 'w'], ['camLeft', 'Map: left', 'a'], ['camDown', 'Map: back', 's'], ['camRight', 'Map: right', 'd'],
  ['slot1', 'Quick bar 1', '1'], ['slot2', 'Quick bar 2', '2'], ['slot3', 'Quick bar 3', '3'], ['slot4', 'Quick bar 4', '4'], ['slot5', 'Quick bar 5', '5'], ['slot6', 'Quick bar 6', '6'], ['slot7', 'Quick bar 7', '7'], ['slot8', 'Quick bar 8', '8'],
] as const;
export type KeyAct = (typeof KEY_ACTS)[number][0];
const KEY = 'apex.prefs', QUALITY_KEY = 'apex.3d.quality';
export const defaultKeys = () => Object.fromEntries(KEY_ACTS.map(([id, , k]) => [id, k])) as Record<KeyAct, string>;
const fresh = (): Prefs => ({ shake: true, air: true, mist: true, tracks: true, songText: true, fps: 0, perf: false, keys: defaultKeys() });
const load = (): Prefs => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>, d = fresh(); return { ...d, ...v, perf: false, keys: { ...d.keys, ...(v.keys ?? {}) } }; } catch { return fresh(); } };
let prefs = load(); const ears = new Set<() => void>(), tell = () => { for (const f of [...ears]) f(); };
export const prefsNow = () => prefs;
export function setPrefs(change: Partial<Prefs>) { prefs = { ...prefs, ...change }; try { localStorage.setItem(KEY, JSON.stringify({ ...prefs, perf: undefined })); } catch { /* private mode */ } tell(); }
const listen = (f: () => void) => { ears.add(f); return () => { ears.delete(f); }; };
export const usePrefs = (): Prefs => useSyncExternalStore(listen, () => prefs, () => prefs);

// ---- quality: an own key since 1.8 (also read before anything else is there)
export function chosenQuality(): Quality | null { try { const v = localStorage.getItem(QUALITY_KEY); return v === 'low' || v === 'medium' || v === 'high' || v === 'ultra' ? v : null; } catch { return null; } }
/** What a device gets that has not chosen: weak ones less. */
export const guessQuality = (): Quality => { const nav = navigator as Navigator & { deviceMemory?: number }; return (nav.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4 ? 'low' : 'medium'; };
export const readQuality = (): Quality => chosenQuality() ?? guessQuality();
export function setQuality(v: Quality) { try { localStorage.setItem(QUALITY_KEY, v); } catch { /* private mode */ } qualityHere = v; tell(); }
/** For now only: this device is overloaded. */
export function easeQuality(v: Quality) { qualityHere = v; tell(); }
let qualityHere: Quality | null = null;
export const useQuality = (): Quality => useSyncExternalStore(listen, () => qualityHere ?? readQuality(), () => 'medium');

// ---- keys
/** The name of a pressed key as it is stored: “w”, “space”, “f1”. */
export const keyName = (e: Pick<KeyboardEvent, 'key'>) => (e.key === ' ' || e.key === 'Spacebar' ? 'space' : e.key.toLowerCase());
export const showKey = (k: string) => (!k ? 'not set' : k === 'space' ? 'Space' : /^f\d+$/.test(k) || k.length === 1 ? k.toUpperCase() : k.replace('arrow', '').replace(/^./, (c) => c.toUpperCase()));
/** Keys that always mean something else: Escape closes, Alt and Shift show things while held, Enter confirms. */
export const RESERVED = new Set(['escape', 'alt', 'shift', 'control', 'meta', 'enter', 'tab', 'altgraph', 'capslock', 'dead', 'unidentified']);
export const isKey = (e: Pick<KeyboardEvent, 'key'>, act: KeyAct) => !!prefs.keys[act] && prefs.keys[act] === keyName(e);
export const typingIn = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName ?? '')); };
/** Gives a key to something; whatever had it before has none now. Returns what lost it. */
export function bindKey(act: KeyAct, key: string): KeyAct | null {
  const lost = key ? (Object.keys(prefs.keys) as KeyAct[]).find((a) => a !== act && prefs.keys[a] === key) ?? null : null;
  setPrefs({ keys: { ...prefs.keys, [act]: key, ...(lost ? { [lost]: '' } : {}) } }); return lost;
}

// ---- the picture shakes (the map asks every frame)
let quake = { power: 0, at: 0 };
/** 0.1 a heavy blow … 1 the tower trembles. */
export function shake(power: number) { if (!prefs.shake || (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)) return; const now = performance.now(); quake = { power: Math.max(power, shaking(now)), at: now }; }
export const shaking = (now: number) => { const k = 1 - (now - quake.at) / (260 + quake.power * 500); return k > 0 ? quake.power * k * k : 0; };

// ---- numbers for the overlay
export const perf = { frameMs: 0, calls: 0, triangles: 0, textures: 0, geometries: 0, programs: 0, size: '', gpu: '', live: '', at: 0 };
/** Answers of the server: how long, newest last. */
export const pings: Array<{ ms: number; server: number | null; at: number }> = [];
export function notePing(ms: number, server: number | null) { pings.push({ ms, server, at: Date.now() }); if (pings.length > 60) pings.shift(); }
