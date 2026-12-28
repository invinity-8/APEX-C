/** APEX 3.1 – prepare an action: what, when, for whom – read back as one sentence before it is confirmed. */
import { useState } from 'react';

export type ReadyWhat =
  | { kind: 'attack'; index: number; label: string; rangeFt: number }
  | { kind: 'spell'; id: string; level: number; label: string; rangeFt: number; support: boolean; note?: string }
  | { kind: 'move' | 'other'; label: string; rangeFt: number };
export interface ReadyTarget { id: string; name: string; side: Record<string, unknown> }

const WHEN = [
  { id: 'reach', label: 'comes close' },
  { id: 'move', label: 'moves' },
  { id: 'attack', label: 'attacks or casts' },
  { id: 'custom', label: 'my own words' },
] as const;

export function ReadyPanel({ options, foes, friends = [], concentrating, pending, slotFor, onReady, onKeep, onClose, first = 0 }: {
  options: ReadyWhat[]; foes: ReadyTarget[]; friends?: ReadyTarget[]; concentrating?: string; pending: boolean; first?: number;
  slotFor?: (id: string, level: number) => number; onReady: (input: Record<string, unknown>) => void; /** APEX 3.2 – keep this combination as an own button */ onKeep?: (input: Record<string, unknown>, name: string) => void; onClose: () => void;
}) {
  const [pick, setPick] = useState(first);
  const [when, setWhen] = useState<(typeof WHEN)[number]['id']>('reach');
  const [only, setOnly] = useState('');
  const [ft, setFt] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [what, setWhat] = useState('');
  const [helped, setHelped] = useState('');
  const o = options[pick] ?? options[0];
  if (!o) return null;
  const free = o.kind === 'move' || o.kind === 'other' || (o.kind === 'spell' && o.support);
  const within = free ? ft ?? 30 : Math.min(ft ?? o.rangeFt, Math.max(5, o.rangeFt));
  const steps = [...new Set([5, 10, 15, 30, 60, 120, within, ...(free ? [] : [o.rangeFt])])].filter((n) => free || n <= o.rangeFt).sort((a, b) => a - b);
  const who = foes.find((f) => f.id === only)?.name ?? 'an enemy';
  const trigger = when === 'reach' ? `${who} comes within ${within} ft` : when === 'move' ? `${who} moves within ${within} ft` : when === 'attack' ? `${who} attacks or casts within ${within} ft` : text.trim() || '…';
  const label = o.kind === 'other' ? what.trim() || 'something else' : o.label;
  const incomplete = (when === 'custom' && !text.trim()) || (o.kind === 'other' && !what.trim());
  const chip = (on: boolean) => `rounded-full border px-2 py-0.5 ${on ? 'border-gold-400 bg-gold-500/20 text-gold-100' : 'border-ink-600 text-marble-300 hover:border-gold-700'}`;
  return (
    <div className="space-y-1.5 rounded-lg border border-gold-500/60 bg-ink-900/90 p-2" role="dialog" aria-label="Ready an action" data-testid="ready-panel">
      <div className="flex items-start gap-2"><p className="flex-1 text-marble-300"><b className="text-gold-200">⏳ Ready</b> – spend your action now, do it with your <b>reaction</b> when the trigger happens (until your next turn).</p><button type="button" aria-label="Close" className="text-marble-500 hover:text-gold-200" onClick={onClose}>✕</button></div>
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="What to do">
        <span className="w-12 text-marble-500">I will</span>
        {options.map((x, i) => x.kind !== 'spell' && <button key={i} type="button" role="radio" aria-checked={pick === i} className={chip(pick === i)} onClick={() => setPick(i)}>{x.kind === 'move' ? '👣 ' : x.kind === 'other' ? '✋ ' : ''}{x.label}</button>)}
        {options.some((x) => x.kind === 'spell') && (
          <select aria-label="Ready a spell" className={`${chip(o.kind === 'spell')} bg-ink-900`} value={o.kind === 'spell' ? pick : ''} onChange={(e) => e.target.value && setPick(Number(e.target.value))}>
            <option value="">✦ a spell…</option>
            {options.map((x, i) => x.kind === 'spell' && <option key={i} value={i}>{x.label}{x.level ? ` (level ${slotFor?.(x.id, x.level) ?? x.level} slot)` : ''}</option>)}
          </select>
        )}
        {o.kind === 'other' && <input aria-label="What will you do" className="w-48 rounded border border-ink-600 bg-ink-900 px-1.5 py-0.5" placeholder="e.g. pull the lever" value={what} onChange={(e) => setWhat(e.target.value)} />}
        {o.kind === 'spell' && o.support && <select aria-label="Spell for" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={helped} onChange={(e) => setHelped(e.target.value)}><option value="">on yourself</option>{friends.map((f) => <option key={f.id} value={f.id}>on {f.name}</option>)}</select>}
      </div>
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Trigger">
        <span className="w-12 text-marble-500">when</span>
        {when !== 'custom' && <select aria-label="Who sets it off" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={only} onChange={(e) => setOnly(e.target.value)}><option value="">any enemy</option>{foes.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>}
        {WHEN.map((w) => <button key={w.id} type="button" role="radio" aria-checked={when === w.id} className={chip(when === w.id)} onClick={() => setWhen(w.id)}>{w.label}</button>)}
        {when === 'custom'
          ? <input aria-label="Trigger in your words" className="w-60 rounded border border-ink-600 bg-ink-900 px-1.5 py-0.5" placeholder="e.g. the door opens" value={text} onChange={(e) => setText(e.target.value)} />
          : <label className="text-marble-300">within <select aria-label="Distance" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={within} onChange={(e) => setFt(Number(e.target.value))}>{steps.map((n) => <option key={n} value={n}>{n} ft</option>)}</select></label>}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-ink-700 pt-1.5">
        <span className="flex-1 text-marble-100" data-testid="ready-sentence">“When {trigger}: <b className="text-gold-200">{label}</b>.”
          <small className="block text-marble-500">{when === 'custom' ? 'You (or the GM) say when it happens – then press “Do it now”.' : 'The app watches for it and asks you.'}{o.kind === 'spell' ? ` ${o.level ? 'The slot is spent now. ' : ''}The spell is held with concentration${concentrating ? ` – ${concentrating} ends` : ''}.` : ''}{o.kind === 'move' ? ' You choose where to go when it happens; the GM confirms the move.' : ''}</small>
        </span>
        {onKeep && <button type="button" className="btn btn-ghost px-2 py-1" disabled={incomplete} title="Puts exactly this on your action bar" onClick={() => onKeep(input(false), label)} data-testid="ready-keep">☆ Keep as a button</button>}
        <button type="button" className="btn btn-gold px-3 py-1" disabled={pending || incomplete} data-testid="ready-confirm" onClick={() => { onReady(input(true)); onClose(); }}>⏳ Ready it</button>
      </div>
    </div>
  );
  function input(withWho: boolean): Record<string, unknown> {
          const foe = withWho ? foes.find((f) => f.id === only) : undefined, friend = withWho ? friends.find((f) => f.id === helped) : undefined;
          return ({ kind: o.kind, when, withinFt: within, ...(withWho || when === 'custom' ? { trigger: text } : {}), ...(foe && when !== 'custom' ? { only: foe.side } : {}), ...(o.kind === 'attack' ? { attackIndex: o.index } : o.kind === 'spell' ? { spellId: o.id, slotLevel: slotFor?.(o.id, o.level) ?? o.level, ...(friend ? { forTarget: friend.side } : {}) } : o.kind === 'other' ? { what } : {}) });
  }
}
