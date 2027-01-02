/** APEX 4.10 – the settings: sound, graphics, game, keys. Kept on this device. The button stands in the header and at the gate. */
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { addOwnMusic, musicNow, nextPiece, onSoundSettings, ownMusic, play, playStep, refreshMusic, removeOwnMusic, setSoundSettings, soundSettings, unlockSound, type Mood, type SoundSettings } from '../audio/sound';
import { bindKey, defaultKeys, isKey, KEY_ACTS, keyName, prefsNow, RESERVED, setPrefs, setQuality, shake, showKey, typingIn, usePrefs, useQuality, type KeyAct, type Prefs, type Quality } from '../state/prefs';
import './settings.css';

const TABS = [['sound', '🔊', 'Sound'], ['graphics', '🖼', 'Graphics'], ['game', '🎲', 'Game'], ['keys', '⌨', 'Keys']] as const;
type Tab = (typeof TABS)[number][0];
const QUALITY: Array<[Quality, string, string]> = [['low', 'Low', 'no shadows, a still picture – for weak devices'], ['medium', 'Medium', 'shadows, grass, 30 pictures a second'], ['high', 'High', 'soft shadows, glow, 60 pictures a second'], ['ultra', 'Ultra', 'also shade in every corner – for strong graphics cards']];

export function SettingsMenu({ floating = false }: { /** at the gate: in the corner of the window */ floating?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.repeat || typingIn(e.target)) return; if (isKey(e, 'perf')) { e.preventDefault(); setPrefs({ perf: !prefsNow().perf }); } else if (isKey(e, 'settings')) { e.preventDefault(); setOpen((o) => !o); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  return <>
    <button type="button" className={floating ? 'settings-float' : 'btn btn-ghost px-2'} aria-expanded={open} title="Settings: sound, graphics, keys" aria-label="Settings" onClick={(e) => { e.stopPropagation(); unlockSound(); setOpen(!open); }} data-testid="settings">⚙</button>
    {open && createPortal(<Window close={() => setOpen(false)} />, document.body)}
  </>;
}
const Switch = ({ on, set, label, note, id }: { on: boolean; set: (v: boolean) => void; label: string; note?: string; id?: string }) => <label className="set-row"><span><b>{label}</b>{note && <small>{note}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} data-testid={id} /></label>;
const Slider = ({ value, set, label, note, done, id }: { value: number; set: (v: number) => void; label: string; note?: string; done?: () => void; id?: string }) => <label className="set-row"><span><b>{label}</b>{note && <small>{note}</small>}</span><span className="set-slide"><input type="range" min={0} max={1} step={0.05} value={value} onChange={(e) => set(Number(e.target.value))} onPointerUp={done} onKeyUp={done} style={{ ['--v' as string]: `${value * 100}%` }} data-testid={id} /><output>{Math.round(value * 100)}</output></span></label>;

function Window({ close }: { close: () => void }) {
  const [tab, setTab] = useState<Tab>('sound'), p = usePrefs();
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [close]);
  const body: Record<Tab, () => ReactNode> = { sound: () => <Sound />, graphics: () => <Graphics p={p} />, game: () => <Game p={p} />, keys: () => <Keys p={p} /> };
  return <div className="set-back" onClick={close}><section className="set-window" role="dialog" aria-modal="true" aria-label="Settings" onClick={(e) => e.stopPropagation()} data-testid="settings-window">
    <header><h2>Settings</h2><button type="button" aria-label="Close the settings" onClick={close}>✕</button></header>
    <nav role="tablist">{TABS.map(([id, icon, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); play('click'); }} data-testid={`settings-${id}`}><i aria-hidden>{icon}</i>{label}</button>)}</nav>
    <div className="set-body" role="tabpanel">{body[tab]()}</div>
  </section></div>;
}
function Sound() {
  const [s, setS] = useState(soundSettings()), [own, setOwn] = useState<string[]>([]), [note, setNote] = useState(''), [now, setNow] = useState(musicNow()), set = (x: Partial<SoundSettings>) => setSoundSettings(x);
  useEffect(() => onSoundSettings(setS), []); useEffect(() => { void ownMusic().then(setOwn); const t = setInterval(() => setNow(musicNow()), 700); return () => clearInterval(t); }, []);
  const mood = (n: string, m: string) => { const moods = { ...s.moods }; if (m) moods[n] = m as Mood; else delete moods[n]; set({ moods }); refreshMusic(); };
  return <>
    <Slider label="Everything" value={s.master} set={(master) => set({ master })} done={() => play('buff')} id="vol-master" />
    <Slider label="Effects" note="blows, spells, footsteps, doors, coins" value={s.sfx ? s.sfxVolume : 0} set={(v) => set({ sfxVolume: v, sfx: v > 0 })} done={() => play('slice')} id="vol-sfx" />
    <Slider label="Music" value={s.music ? s.musicVolume : 0} set={(v) => set({ musicVolume: v, music: v > 0 })} id="vol-music" />
    <Slider label="Nature" note="birds, wind, water, rain, fire" value={s.ambience ? s.ambienceVolume : 0} set={(v) => set({ ambienceVolume: v, ambience: v > 0 })} id="vol-nature" />
    <Slider label="Voices" note="creatures now, people when they begin to speak" value={s.voiceVolume} set={(voiceVolume) => set({ voiceVolume })} done={() => play('growl')} id="vol-voices" />
    <Switch label="Quiet in the background" note="no sound while another window or tab is in front" on={s.quietBehind} set={(quietBehind) => set({ quietBehind })} />
    <h3>Music</h3>
    <p className="set-now">{s.music && now ? <>♪ <b>{now}</b> <button type="button" onClick={() => nextPiece()}>next piece</button></> : 'Nothing plays right now.'}</p>
    <div className="set-tracks" role="radiogroup" aria-label="What plays">{[['auto', 'Follows the game'], ...own.map((n) => [`own:${n}`, n])].map(([id, label]) => <div key={id}><button type="button" role="radio" aria-checked={s.track === id} onClick={() => set({ track: id, music: true })}>{label}</button>
      {id !== 'auto' && <><select aria-label={`When ${label} plays`} value={s.moods?.[label] ?? ''} onChange={(e) => mood(label, e.target.value)}><option value="">only when chosen</option><option value="battle">in battle</option><option value="explore">out in the land</option><option value="menu">at home</option></select><button type="button" aria-label={`Remove ${label}`} onClick={() => { if (s.track === id) set({ track: 'auto' }); void removeOwnMusic(label).then(() => ownMusic()).then((l) => { setOwn(l); refreshMusic(); }); }}>✕</button></>}</div>)}</div>
    <label className="set-file">＋ Add a music file of your own<input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addOwnMusic(f).then(() => ownMusic()).then((l) => { setOwn(l); refreshMusic(); }).catch(() => setNote('This file could not be stored in this browser.')); }} /></label>{note && <p role="alert" className="set-bad">{note}</p>}
    <p className="set-small">Your own files stay on this device. The pieces of the game were made with Suno from our own descriptions; blades, pages, coins and doors are recordings from Kenney’s “RPG Audio” (CC0); everything else is made live in your browser.</p>
  </>;
}
function Graphics({ p }: { p: Prefs }) {
  const q = useQuality();
  return <>
    <div className="set-quality" role="radiogroup" aria-label="Quality">{QUALITY.map(([id, label, note]) => <button key={id} type="button" role="radio" aria-checked={q === id} onClick={() => setQuality(id)} data-testid={`quality-${id}`}><b>{label}</b><small>{note}</small></button>)}</div>
    <label className="set-row"><span><b>Pictures a second</b><small>fewer keep a laptop cool and its battery full</small></span><select value={p.fps} onChange={(e) => setPrefs({ fps: Number(e.target.value) })}><option value={0}>as the quality says</option><option value={24}>at most 24</option><option value={30}>at most 30</option><option value={45}>at most 45</option></select></label>
    <Switch label="Mist on the ground" on={p.mist} set={(mist) => setPrefs({ mist })} />
    <Switch label="Life in the air" note="pollen, fireflies, embers, blown sand" on={p.air} set={(air) => setPrefs({ air })} />
    <Switch label="Footprints and dust" on={p.tracks} set={(tracks) => { setPrefs({ tracks }); if (tracks) playStep('snow'); }} />
    <Switch label="Performance overlay" note={`pictures a second, ping, memory${p.keys.perf ? ` – also with ${showKey(p.keys.perf)}` : ''}`} on={p.perf} set={(perf) => setPrefs({ perf })} id="toggle-perf" />
  </>;
}
function Game({ p }: { p: Prefs }) {
  return <>
    <Switch label="Screen shake" note="heavy blows and the steps of giants shake the picture" on={p.shake} set={(on) => { setPrefs({ shake: on }); if (on) { shake(0.6); play('thud'); } }} id="toggle-shake" />
    <Switch label="Words of the guardians’ song" note="what he sings stands under the map" on={p.songText} set={(songText) => setPrefs({ songText })} />
    <p className="set-small">The camera follows your figure, 2D or 3D, and how roofs are shown are buttons right on the map. When to be asked for reactions is set in a fight under “⚙ Reactions”.</p>
  </>;
}
function Keys({ p }: { p: Prefs }) {
  const [wait, setWait] = useState<KeyAct | null>(null), [note, setNote] = useState('');
  useEffect(() => { if (!wait) return; const k = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); const name = keyName(e); if (name === 'escape') { setWait(null); return; } if (name === 'backspace' || name === 'delete') { bindKey(wait, ''); setWait(null); setNote(''); return; } if (RESERVED.has(name)) { setNote(`${showKey(name)} is needed for something else.`); return; } const lost = bindKey(wait, name); setNote(lost ? `“${KEY_ACTS.find(([a]) => a === lost)![1]}” has no key any more.` : ''); setWait(null); }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [wait]);
  return <>
    <p className="set-small">Click a key, then press the new one. Backspace takes it away, Esc leaves it as it was.</p>{note && <p role="status" className="set-bad">{note}</p>}
    <div className="set-keys">{KEY_ACTS.map(([id, label]) => <div key={id}><span>{label}</span><button type="button" className={wait === id ? 'is-waiting' : p.keys[id] ? '' : 'is-empty'} onClick={() => setWait(id)} data-testid={`key-${id}`}>{wait === id ? 'press a key …' : showKey(p.keys[id])}</button></div>)}</div>
    <button type="button" className="set-reset" onClick={() => { setPrefs({ keys: defaultKeys() }); setNote(''); }}>All keys as they were</button>
    <p className="set-small">Always the same: Esc closes, Enter confirms, hold Alt to see where enemies look, hold Shift to see what can be used.</p>
  </>;
}
