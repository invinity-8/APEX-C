/** APEX 2.9 – sound settings in the header: effects and music on/off, volumes, the track list. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addOwnMusic, onSoundSettings, ownMusic, play, refreshMusic, removeOwnMusic, setSoundSettings, soundSettings, TRACKS, unlockSound, type Mood } from '../audio/sound';

export function SoundMenu() {
  const [s, setS] = useState(soundSettings());
  const [open, setOpen] = useState(false);
  const [own, setOwn] = useState<string[]>([]);
  const [note, setNote] = useState('');
  useEffect(() => { if (open) void ownMusic().then(setOwn); }, [open]);
  const btn = useRef<HTMLButtonElement>(null);
  const r = open ? btn.current?.getBoundingClientRect() : undefined;
  useEffect(() => onSoundSettings(setS), []);
  const on = s.sfx || s.music;
  return (
    <span className="relative">
      <button ref={btn} type="button" className="btn btn-ghost px-2" aria-expanded={open} title="Sound and music" aria-label="Sound and music" onClick={() => { unlockSound(); setOpen(!open); }} data-testid="sound-menu">{on ? '🔊' : '🔇'}</button>
      {open && r && createPortal(
        <div className="fixed z-[90] w-72 space-y-2 rounded-xl border border-gold-400/40 bg-ink-950/95 p-3 text-xs text-marble-100 shadow-2xl" style={{ top: r.bottom + 6, left: Math.max(8, Math.min(window.innerWidth - 296, r.right - 288)) }} role="dialog" aria-label="Sound settings">
          <b className="font-display text-sm text-gold-200">🔊 Sound</b>
          <label className="flex items-center gap-2"><input type="checkbox" checked={s.sfx} onChange={(e) => { setSoundSettings({ sfx: e.target.checked }); if (e.target.checked) play('hit'); }} data-testid="sound-sfx" /> Effects (attacks, hits, spells, footsteps, gear …)</label>
          <input type="range" min={0} max={1} step={0.05} value={s.sfxVolume} disabled={!s.sfx} onChange={(e) => setSoundSettings({ sfxVolume: Number(e.target.value) })} onPointerUp={() => play('swing')} aria-label="Effects volume" className="w-full accent-amber-400" />
          <label className="flex items-center gap-2"><input type="checkbox" checked={s.music} onChange={(e) => setSoundSettings({ music: e.target.checked })} data-testid="sound-music" /> Music and ambience</label>
          <input type="range" min={0} max={1} step={0.05} value={s.musicVolume} disabled={!s.music} onChange={(e) => setSoundSettings({ musicVolume: Number(e.target.value) })} aria-label="Music volume" className="w-full accent-amber-400" />
          {!own.length && <p className="text-marble-400">No music yet: add your own files. They follow the game – battle, exploring, menus.</p>}
          <div className="space-y-0.5" role="radiogroup" aria-label="Track">
            {[...TRACKS, ...own.map((n) => ({ id: `own:${n}`, label: `📁 ${n}` }))].map((t) => (
              <span key={t.id} className="flex items-center"><button type="button" role="radio" aria-checked={s.track === t.id} disabled={!s.music} className={`block min-w-0 flex-1 truncate rounded px-2 py-0.5 text-left ${s.track === t.id ? 'bg-gold-500/25 text-gold-100' : 'text-marble-300 hover:bg-ink-800'} disabled:opacity-40`} onClick={() => setSoundSettings({ track: t.id })} data-testid={`sound-track-${t.id}`}>{t.label}</button>
                {t.id.startsWith('own:') && <select aria-label={`When ${t.label} plays`} className="rounded bg-ink-900 text-[10px] text-marble-300" value={s.moods?.[t.id.slice(4)] ?? ''} onChange={(e) => { const m = { ...s.moods }; if (e.target.value) m[t.id.slice(4)] = e.target.value as Mood; else delete m[t.id.slice(4)]; setSoundSettings({ moods: m }); refreshMusic(); }}><option value="">always</option><option value="battle">battle</option><option value="explore">exploring</option><option value="menu">menus</option></select>}
                {t.id.startsWith('own:') && <button type="button" aria-label={`Remove ${t.label}`} className="px-1 text-marble-500 hover:text-blood-400" onClick={() => { const n = t.id.slice(4); if (s.track === t.id) setSoundSettings({ track: 'auto' }); void removeOwnMusic(n).then(() => ownMusic()).then(setOwn); }}>✕</button>}</span>
            ))}
          </div>
          <label className="btn btn-ghost block w-full cursor-pointer py-0.5 text-center">＋ Own music file (mp3, ogg …)
            <input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addOwnMusic(f).then(() => ownMusic()).then((l) => { setOwn(l); setSoundSettings({ music: true }); refreshMusic(); }).catch(() => setNote('This file could not be kept (too large or private mode).')); }} data-testid="sound-own" /></label>
          {note && <p role="alert" className="text-blood-300">{note}</p>}
          <p className="text-[10px] text-marble-500">Your files stay on this device. Blades, axes, footsteps, gear, pages, coins and doors are recordings from Kenney's “RPG Audio” (CC0, kenney.nl). Settings are kept on this device.</p>
          <button type="button" className="btn btn-ghost w-full py-0.5" onClick={() => setOpen(false)}>Close</button>
        </div>, document.body)}
    </span>
  );
}
