/** APEX 3.2 – customise the action bar: size, rows, what it shows – and the form for one's own buttons. */
import { useState } from 'react';
import { BAR_DEFAULTS, type BarPrefs, type OwnButton } from './barPrefs';

export function BarCustomize({ prefs, set, onReset, onClose }: { prefs: BarPrefs; set: (c: Partial<BarPrefs>) => void; onReset: () => void; onClose: () => void }) {
  const pick = <T extends string | number>(label: string, value: T, options: Array<[T, string]>, change: (v: T) => void) => (
    <div className="flex items-center gap-2"><span className="w-16 text-marble-400">{label}</span>
      <span className="flex gap-1" role="radiogroup" aria-label={label}>{options.map(([v, l]) => <button key={String(v)} type="button" role="radio" aria-checked={v === value} className={`rounded border px-2 py-0.5 ${v === value ? 'border-gold-400 bg-gold-500/20 text-gold-100' : 'border-ink-600 text-marble-300'}`} onClick={() => change(v)}>{l}</button>)}</span></div>
  );
  const tick = (label: string, k: 'labels' | 'keys' | 'targets' | 'again') => <label className="flex items-center gap-2"><input type="checkbox" checked={prefs[k]} onChange={(e) => set({ [k]: e.target.checked })} />{label}</label>;
  return (
    <div className="bar-customize" role="dialog" aria-label="Customise the action bar" data-testid="bar-customize">
      <div className="flex items-center"><b className="flex-1 text-gold-200">Your action bar</b><button type="button" aria-label="Close" className="text-marble-500 hover:text-gold-200" onClick={onClose}>✕</button></div>
      {pick('Buttons', prefs.size, [['s', 'small'], ['m', 'medium'], ['l', 'large']], (size) => set({ size }))}
      {pick('Rows', prefs.rows, [[0, 'as needed'], [1, '1'], [2, '2'], [3, '3']], (rows) => set({ rows }))}
      {pick('Place', prefs.side, [['left', 'left'], ['center', 'middle'], ['right', 'right']], (side) => set({ side }))}
      {tick('Names under the icons', 'labels')}{tick('Number keys 1–9', 'keys')}{tick('Target strip above the bar', 'targets')}{tick('“Again” button', 'again')}
      <p className="text-marble-500">Drag anything from “More actions” or the spellbook onto the bar, drag within the bar to sort, right-click to take off. Kept on this device.</p>
      <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => { set(BAR_DEFAULTS); onReset(); }}>Reset the bar</button>
    </div>
  );
}

const ICONS = ['⚔', '🗡', '🏹', '🎯', '🛡', '✨', '🔥', '❄', '⚡', '☠', '💚', '👣', '🥷', '⏳', '🪄', '💥', '🌿', '🐺', '⭐', '❗'];
export function OwnButtonForm({ attacks, spells, acts, onSave, onClose }: { attacks: Array<{ i: number; name: string }>; spells: Array<{ id: string; name: string; level: number; slots: number[] }>; acts: Array<{ id: string; label: string }>; onSave: (b: OwnButton) => void; onClose: () => void }) {
  const [does, setDoes] = useState(attacks.length ? `attack:${attacks[0].i}` : spells.length ? `spell:${spells[0].id}` : `act:${acts[0]?.id}`);
  const [icon, setIcon] = useState('⭐');
  const [name, setName] = useState('');
  const [slot, setSlot] = useState(0);
  const [t, ...rest] = does.split(':'), id = rest.join(':');
  const spell = t === 'spell' ? spells.find((s) => s.id === id) : undefined;
  const plain = t === 'attack' ? attacks.find((a) => String(a.i) === id)?.name : spell?.name ?? acts.find((a) => a.id === id)?.label;
  const level = spell && spell.level ? (spell.slots.includes(slot) ? slot : spell.slots[0] ?? spell.level) : 0;
  return (
    <div className="space-y-1.5 rounded-lg border border-gold-500/60 bg-ink-900/90 p-2" role="dialog" aria-label="Make your own button" data-testid="own-form">
      <div className="flex items-center"><b className="flex-1 text-gold-200">Your own button</b><button type="button" aria-label="Close" className="text-marble-500 hover:text-gold-200" onClick={onClose}>✕</button></div>
      <label className="flex items-center gap-2"><span className="w-12 text-marble-400">Does</span>
        <select className="min-w-0 flex-1 rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={does} onChange={(e) => { setDoes(e.target.value); setSlot(0); }} data-testid="own-does">
          {!!attacks.length && <optgroup label="Attacks">{attacks.map((a) => <option key={a.i} value={`attack:${a.i}`}>{a.name}</option>)}</optgroup>}
          {!!spells.length && <optgroup label="Spells">{spells.map((s) => <option key={s.id} value={`spell:${s.id}`}>{s.name}</option>)}</optgroup>}
          <optgroup label="Actions">{acts.map((a) => <option key={a.id} value={`act:${a.id}`}>{a.label}</option>)}</optgroup>
        </select>
        {!!spell?.level && <select aria-label="Slot level" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={level} onChange={(e) => setSlot(Number(e.target.value))}>{(spell.slots.length ? spell.slots : [spell.level]).map((l) => <option key={l} value={l}>level {l}</option>)}</select>}
      </label>
      <label className="flex items-center gap-2"><span className="w-12 text-marble-400">Name</span><input className="min-w-0 flex-1 rounded border border-ink-600 bg-ink-900 px-1.5 py-0.5" maxLength={24} placeholder={plain} value={name} onChange={(e) => setName(e.target.value)} data-testid="own-name" /></label>
      <div className="flex flex-wrap gap-0.5" role="radiogroup" aria-label="Icon">{ICONS.map((x) => <button key={x} type="button" role="radio" aria-checked={icon === x} className={`h-7 w-7 rounded ${icon === x ? 'bg-gold-500/30 outline outline-1 outline-gold-400' : 'hover:bg-ink-700'}`} onClick={() => setIcon(x)}>{x}</button>)}</div>
      <p className="text-marble-500">For a readied action: open “Ready …” and choose “Keep as a button”.</p>
      <button type="button" className="btn btn-gold px-3 py-0.5" onClick={() => { onSave({ id: `own-${Date.now().toString(36)}`, name: name.trim() || plain || 'Button', icon, does: t === 'attack' ? { t, i: Number(id) } : t === 'spell' ? { t, id, slot: level } : { t: 'act', id } }); onClose(); }} data-testid="own-save">Put it on the bar</button>
    </div>
  );
}
