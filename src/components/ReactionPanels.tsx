/**
 * APEX 4.5 – reactions where the eyes are: one card in the middle of the map asks for everything that waits for this
 * character (Shield, Silvery Barbs, Uncanny Dodge, Counterspell, opportunity attacks, the readied action), and a
 * window with check marks says when to ask, when to use it by itself and when not at all.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { REACTION_ICON, REACTION_KINDS, REACTION_LABEL, WORTH_LABEL, costsSlot, ruleOf, type ReactionKind, type ReactionPrefs, type ReactionRule } from '../game/reactionPrefs';
import type { ReactionOffer } from '../game/sceneActions';

const stage = () => document.fullscreenElement ?? document.body;

interface AskProps {
  /** slots left (Divine Smite asks which one) */
  slots?: Array<{ level: number; current: number }>;
  offers: ReactionOffer[];
  busy: boolean;
  act: (input: Record<string, unknown>) => void;
  melee: Array<{ a: { name: string }; i: number }>;
  /** the readied action is a move: the player clicks where to */
  readyMove?: { picking?: boolean; pick?: (done: (to: { x: number; y: number }) => void) => void };
  openSettings?: () => void;
}
export function ReactionAsk({ slots = [], offers, busy, act, melee, readyMove, openSettings }: AskProps) {
  const [weapon, setWeapon] = useState<number | null>(null), first = useRef<HTMLDivElement>(null), lead = offers[0]?.id;
  useEffect(() => { if (lead) first.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true }); }, [lead]);
  if (!offers.length) return null;
  const answer = (r: ReactionOffer, accept: boolean, more: Record<string, unknown> = {}) => act({ action: 'reaction', offerId: r.id, accept, ...more });
  const saves = offers.filter((r) => r.kind === 'barbsSave'), rest = offers.filter((r) => r.kind !== 'barbsSave');
  const card = (r: ReactionOffer, tone: string, id: string, title: string, text: ReactNode, yes: ReactNode, no: string) => (
    <div key={r.id} className={`rx-card rx-${tone}`} role="alertdialog" aria-label={title} data-testid={id}>
      <span className="rx-icon" aria-hidden>{REACTION_ICON[r.kind]}</span>
      <div className="rx-text"><b>{title}</b><p>{text}</p></div>
      <div className="rx-buttons">{yes}{no && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => answer(r, false)}>{no}</button>}</div>
    </div>
  );
  const yes = (r: ReactionOffer, label: string, more?: Record<string, unknown>) => <button type="button" className="btn btn-gold" disabled={busy} onClick={() => answer(r, true, more)}>{label}</button>;
  const roll = (r: ReactionOffer, against = 'AC') => (r.roll ? <> ({r.roll.total} vs {against} {r.roll.against})</> : null);
  return createPortal(
    <div className="rx-ask" ref={first} data-testid="reaction-ask">
      {rest.map((r) => {
        if (r.kind === 'shield') return card(r, 'shield', 'shield-prompt', 'Shield', <><b>{r.target.name}</b> hits you{roll(r)}. +5 AC until your next turn – {r.worth === false ? 'this hit still lands, the next ones may not' : <b>this hit turns into a miss</b>}.</>, yes(r, 'Cast Shield'), 'Take the hit');
        if (r.kind === 'barbs') return card(r, 'barbs', 'barbs-prompt', 'Silvery Barbs', <><b>{r.target.name}</b> hits <b>{r.victim}</b>{roll(r)}. Make it roll again and keep the lower one{r.chance !== undefined && <> – <b>{r.chance}%</b> to miss</>}. {r.victim} gets advantage on the next attack.</>, yes(r, 'Cast Silvery Barbs'), 'Let it hit');
        if (r.kind === 'smite') return card(r, 'ready', 'smite-prompt', 'Divine Smite', <>Your {r.what} hits <b>{r.target.name}</b>{r.crit ? <> – <b>critically, all smite dice count twice</b></> : ''}. Put a spell slot into the blow?</>, <>{slots.map((s) => <button key={s.level} type="button" className="btn btn-gold" disabled={busy} onClick={() => answer(r, true, { slot: s.level })} data-testid={`smite-${s.level}`}>Level {s.level} · {Math.min(5, 1 + s.level) * (r.crit ? 2 : 1)}d8<small> ({s.current} left)</small></button>)}</>, 'Keep it');
        if (r.kind === 'uncanny') return card(r, 'shield', 'uncanny-prompt', 'Uncanny Dodge', <><b>{r.target.name}</b> hits you{roll(r)}. Halve the damage?</>, yes(r, 'Halve it'), 'Take the hit');
        if (r.kind === 'counter') return card(r, 'barbs', 'counter-prompt', 'Counterspell', <><b>{r.target.name}</b> is casting <b>{r.what}</b>. Break it (a slot of level 3 or higher)?</>, yes(r, 'Counter it'), 'Let it happen');
        if (r.kind === 'ready') return r.to
          ? card(r, 'ready', 'ready-prompt', 'Readied move', <>Waiting for the GM to confirm your readied move …</>, null, '')
          : card(r, 'ready', 'ready-prompt', 'Your readied action', <><b>{r.target.name}</b> sets it off{r.trigger ? ` (${r.trigger})` : ''}: <b>{r.what}</b>?</>,
            readyMove
              ? <button type="button" className="btn btn-gold" disabled={busy || !readyMove.pick} onClick={() => readyMove.pick?.((to) => answer(r, true, { to }))}>{readyMove.picking ? 'Click a hex on the map …' : 'Choose where to go'}</button>
              : <button type="button" className="btn btn-gold" disabled={busy} onClick={() => answer(r, true)} data-testid="ready-yes">Do it: {r.what}</button>, 'Keep waiting');
        const with_ = weapon !== null && melee.some((m) => m.i === weapon) ? weapon : melee[0]?.i;
        return card(r, 'attack', 'reaction-prompt', r.what === 'sentinel' ? 'Sentinel' : 'Opportunity attack', r.what === 'sentinel' ? <><b>{r.target.name}</b> strikes at <b>{r.victim}</b> right beside you. Answer with your weapon?</> : <><b>{r.target.name}</b> leaves the reach of <b>{r.reactor.name}</b>.</>, <>
          {melee.length > 1 && <select aria-label="Opportunity attack with" value={with_} onChange={(e) => setWeapon(Number(e.target.value))}>{melee.map(({ a, i }) => <option key={i} value={i}>{a.name}</option>)}</select>}
          <button type="button" className="btn btn-gold" disabled={busy || with_ === undefined} onClick={() => answer(r, true, { attackIndex: with_ ?? 0 })}>Attack</button></>, 'Let them go');
      })}
      {!!saves.length && (
        <div className="rx-card rx-barbs" role="alertdialog" aria-label="Silvery Barbs" data-testid="barbs-save-prompt">
          <span className="rx-icon" aria-hidden>✨</span>
          <div className="rx-text"><b>Silvery Barbs</b><p>{saves.length > 1 ? 'They' : <b>{saves[0].target.name}</b>} made the save against <b>{saves[0].what}</b>. {saves.length > 1 ? 'Which one rolls' : 'Make it roll'} again (the lower one counts)?</p></div>
          <div className="rx-buttons">
            {saves.map((r) => <button key={r.id} type="button" className="btn btn-gold" disabled={busy} onClick={() => answer(r, true)}>{saves.length > 1 ? r.target.name : 'Cast Silvery Barbs'} · {r.chance}%</button>)}
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => answer(saves[0], false)}>Let it stand</button>
          </div>
        </div>
      )}
      {openSettings && <button type="button" className="rx-when" onClick={openSettings}>⚙ When do you want to be asked?</button>}
    </div>, stage());
}

const HINT: Partial<Record<ReactionKind, string>> = { opportunity: 'By itself: with your first melee weapon.', ready: 'A readied move always asks where to go.' };
/** Which reactions this character has at all comes first; the others stay available below. */
export function ReactionSettings({ prefs, has, change, close }: { prefs?: ReactionPrefs; has: (k: ReactionKind) => boolean; change: (k: ReactionKind, rule: ReactionRule) => void; close: () => void }) {
  // a click shows at once; the server's answer follows
  const [mine, setMine] = useState<Partial<Record<ReactionKind, ReactionRule>>>({});
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }; window.addEventListener('keydown', esc, true); return () => window.removeEventListener('keydown', esc, true); }, [close]);
  const row = (k: ReactionKind) => {
    const r = mine[k] ?? ruleOf(prefs, k), set = (n: ReactionRule) => { setMine((m) => ({ ...m, [k]: n })); change(k, n); }, off = r.mode === 'never';
    return (
      <li key={k} className={off ? 'is-off' : ''} data-testid={`reaction-pref-${k}`}>
        <label className="rx-main"><input type="checkbox" checked={!off} disabled={k === 'ready'} onChange={(e) => set({ ...r, mode: e.target.checked ? 'ask' : 'never' })} /><span aria-hidden>{REACTION_ICON[k]}</span> <b>{REACTION_LABEL[k]}</b></label>
        {!off && <div className="rx-more">
          <span className="rx-switch" role="radiogroup" aria-label={`${REACTION_LABEL[k]}: how`}>
            <button type="button" role="radio" aria-checked={r.mode === 'ask'} onClick={() => set({ ...r, mode: 'ask' })}>Ask me</button>
            <button type="button" role="radio" aria-checked={r.mode === 'auto'} onClick={() => set({ ...r, mode: 'auto', ...(WORTH_LABEL[k] ? { turns: true } : {}) })}>By itself</button>
          </span>
          {WORTH_LABEL[k] && <label><input type="checkbox" checked={!!r.turns} onChange={(e) => set({ ...r, turns: e.target.checked })} /> {WORTH_LABEL[k]}</label>}
          {costsSlot(k) && <label><input type="checkbox" checked={!!r.keep} onChange={(e) => set({ ...r, keep: e.target.checked })} /> Always keep one spell slot back</label>}
          {HINT[k] && <small>{HINT[k]}</small>}
        </div>}
      </li>
    );
  };
  const own = REACTION_KINDS.filter(has), other = REACTION_KINDS.filter((k) => !has(k));
  return createPortal(
    <div className="rx-back" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <section className="rx-window" role="dialog" aria-modal="true" aria-label="Reaction settings" data-testid="reaction-window">
        <header><h2>Reactions</h2><p>Checked: you may use it. Unchecked: nobody asks.</p><button type="button" className="btn btn-ghost" onClick={close} aria-label="Close">✕</button></header>
        <ul>{own.map(row)}</ul>
        {!!other.length && <details><summary>Not available to this character now ({other.length})</summary><ul>{other.map(row)}</ul></details>}
      </section>
    </div>, stage());
}
