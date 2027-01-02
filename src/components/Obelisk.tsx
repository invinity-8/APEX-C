/**
 * APEX 2.11 – the Obelisk in the client. Players: the Obelisk tab (tiers, keystones, the last result, the wipe to
 * accept), a runner that keeps a trial going (one server beat after the other – the enemies act through the
 * server's AI), and the result dialog. GM: the Obelisk tab (records, keystones, losses to give back, trials in
 * progress) and an alert when a character falls (a toast, and a browser notification while APEX is open).
 */
import { GuardianStage } from './GuardianStage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type ObeliskReply, type ObeliskStatus } from '../online/api';
import { liveServer } from '../online/config';
import { onLive } from '../online/live';
import { DANGER_LABEL, OBELISK_MAX, clockText, climbOf, climbSteps, dangerFor, emptyRecord, nextGate, slainOn, tierPlan, type Danger, type ObeliskAlert, type ObeliskTime } from '../game/obelisk';
import type { GameState } from '../game/types';
import { play } from '../audio/sound';
import { guardianOf } from '../game/obeliskBosses';
import type { DeathRecap } from '../game/deathRecap';
import { ItemReveal } from './ItemReveal';
import { playVortex } from './Vortex';
import type { GameApi } from '../state/gameApi';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const DANGER_TONE: Record<Danger, string> = {
  trivial: 'text-marble-500', comfortable: 'text-emerald-300', challenging: 'text-gold-300', dangerous: 'text-amber-400', deadly: 'text-blood-400',
};

/** The obelisk emblem (inline SVG, glowing runes). */
export function ObeliskGlyph({ className = 'h-10 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 40" className={className} aria-hidden="true">
      <defs><linearGradient id="og-s" x1="0" x2="1"><stop offset="0" stopColor="#14121a" /><stop offset=".55" stopColor="#34303c" /><stop offset="1" stopColor="#0d0c11" /></linearGradient></defs>
      <polygon points="7,38 17,38 15.5,8 8.5,8" fill="url(#og-s)" stroke="#c09b58" strokeOpacity=".5" strokeWidth=".6" />
      <polygon points="8.5,8 15.5,8 12,2" fill="#3a3542" stroke="#c09b58" strokeOpacity=".5" strokeWidth=".6" />
      {[12, 17, 22, 27, 32].map((y) => <rect key={y} x="10.8" y={y} width="2.4" height="2.6" rx=".6" fill="#9be4ff" className="obelisk-rune" style={{ animationDelay: `${y * 0.07}s` }} />)}
    </svg>
  );
}

/** Obelisk status for the signed-in user, reloaded when the game view changes (throttled). */
export function useObelisk(enabled: boolean, trigger: unknown) {
  const [status, setStatus] = useState<ObeliskStatus | null>(null);
  const [error, setError] = useState('');
  const last = useRef(0);
  const load = useCallback(async () => {
    try { last.current = Date.now(); setStatus(await api.obelisk()); setError(''); } catch (e) { setError(msg(e)); }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const t = window.setTimeout(() => void load(), Math.max(0, 1200 - (Date.now() - last.current)));
    return () => window.clearTimeout(t);
  }, [enabled, trigger, load]);
  return { status, error, load };
}
export type ObeliskHook = ReturnType<typeof useObelisk>;

// ---------------------------------------------------------------- players
type Trial = NonNullable<GameApi['view']['trial']>;
/** Has the other side arrived? The map of the scene stands on the screen (the spiral opens then). */
const mapThere = () => !!document.querySelector('[data-testid="hex-scene-3d"] canvas, .hex-scene-frame svg');

/** … and “Are you ready?” is waiting. */
const arrived = (since: number) => Date.now() - since > 2200 && mapThere() && !!document.querySelector('[data-testid="ready-check"], [data-testid="obelisk-banner"]');

/** The player's Obelisk window: everything climbed so far, the next step, alone or with friends. */
export function ObeliskPanel({ ob, onEntered, trial }: { ob: ObeliskHook; onEntered: () => void; trial?: Trial }) {
  const { status, error, load } = ob;
  const chars = status?.characters ?? [];
  const [pick, setPick] = useState<string | null>(null);
  const me = chars.find((c) => c.tokenId === pick) ?? chars[0] ?? null;
  const [choice, setChoice] = useState<{ tier: number; boss: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<string[] | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const r = me ? climbOf({ ...emptyRecord(), ...me.record }) : null, last = me?.record.last;
  const step = r ? `${me!.tokenId}:${r.unlocked}:${r.gate ?? ''}` : '';
  useEffect(() => { if (r) setChoice(r.gate ? { tier: r.gate, boss: true } : { tier: r.unlocked, boss: false }); }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  // the list opens where the climb stands
  useEffect(() => { const box = list.current, on = box?.querySelector<HTMLElement>('[aria-selected="true"]'); if (box && on) box.scrollTop = on.offsetTop - box.clientHeight / 2 + on.clientHeight / 2; }, [step, !!status]);
  if (!status) return <div className="p-6 text-sm text-marble-500">{error || 'The Obelisk stirs…'}</div>;
  if (!me || !r) return <div className="p-6 text-sm text-marble-500">No character of yours can enter the Obelisk yet.</div>;
  const call = async (input: Record<string, unknown>, then?: () => void) => { setBusy(true); setNote(''); try { const a = await api.obeliskAction(input); if (a.message && !a.run) setNote(a.message); then?.(); if (a.run) onEntered(); await load(); } catch (e) { setNote(msg(e)); } finally { setBusy(false); } };
  const what = choice ? { tokenId: me.tokenId, tier: choice.tier, ...(choice.boss ? { boss: true } : {}) } : null;
  const enter = (party: boolean) => {
    if (!what) return; const at = Date.now(); let failed = false; play('obelisk'); playVortex(() => failed || arrived(at)); setBusy(true); setNote('');
    void api.obeliskAction({ action: 'start', ...what, ...(party ? { party: true } : {}) }).then(async (a) => { if (a.run) onEntered(); await load(); }).catch((e) => { failed = true; setNote(msg(e)); }).finally(() => setBusy(false));
  };
  const run = status.run, closed = !status.anytime && !status.downtime, floor = r.floor ?? 1, mine = (trial?.invites ?? status.invites ?? []).find((i) => i.userId === status.userId);
  const price = choice && (choice.boss || status.keystonesRequired) ? 1 : 0, plan = choice ? tierPlan(choice.tier) : null, guard = choice?.boss ? guardianOf(choice.tier) : null;
  const danger: Danger | null = choice ? (choice.boss ? 'deadly' : dangerFor(choice.tier, me.level)) : null;
  const steps = climbSteps(r), gate = nextGate(floor), yes = mine?.guests.filter((g) => g.answer === 'yes').length ?? 0;
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4" data-testid="obelisk-panel">
      <header className="obelisk-hero relative overflow-hidden rounded-2xl border border-gold-700/40 p-5">
        <div className="relative z-10 flex flex-wrap items-center gap-4">
          <ObeliskGlyph className="h-20 w-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-3xl font-bold tracking-wide text-marble-50">The Obelisk</h1>
            <p className="mt-1 max-w-xl text-sm text-marble-300">Alone, or with up to three friends from the group hideout. After every fourth tier stands a guardian; the safe point counts only the guardians you have slain yourself. Death costs you no item – only the way back up.</p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat label="Highest" value={r.best || '–'} />
            <Stat label="Keys" value={r.keystones} />
            <Stat label="Safe at" value={floor} />
          </div>
          <BoardButton board={status.board ?? []} me={me.tokenId} tier={r.best || 1} />
        </div>
      </header>
      {chars.length > 1 && <div className="flex flex-wrap gap-1.5">{chars.map((c) => <button key={c.tokenId} className={`btn ${c.tokenId === me.tokenId ? 'btn-active' : 'btn-ghost'}`} onClick={() => setPick(c.tokenId)}>{c.name}{c.level ? ` · Lv ${c.level}` : ''}</button>)}</div>}
      {note && <p role="status" className="rounded-lg border border-gold-700/40 bg-ink-900/80 px-3 py-2 text-sm text-gold-200">{note}</p>}
      {run ? (
        <section className="panel p-4">
          <p className="panel-title">Trial in progress</p>
          <p className="mt-1 text-sm text-marble-200">{run.name}. {run.won ? 'The foes are beaten – look round, and leave when you like.' : 'The extraction obelisk on the map is the only way out.'}</p>
          <button className="btn btn-gold mt-3 px-4 py-2 text-sm" onClick={onEntered}>To the map</button>
        </section>
      ) : (
        <section className="panel space-y-4 p-4">
          <div className="climb-list" role="listbox" aria-label="Obelisk tiers" ref={list} data-testid="climb-list">
            {steps.map((x) => {
              const g = x.boss ? guardianOf(x.tier) : null, on = !!choice && choice.tier === x.tier && choice.boss === x.boss;
              return <button key={`${x.boss ? 'g' : 't'}${x.tier}`} type="button" role="option" aria-selected={on} disabled={!x.open} onClick={() => setChoice({ tier: x.tier, boss: x.boss })} className={`climb-row${x.boss ? ' is-boss' : ''}${x.done ? ' is-done' : ''}${x.open ? ' is-open' : ''}`} data-testid={x.boss ? 'obelisk-gate' : undefined}>
                <i aria-hidden>{x.boss ? '☠' : x.tier}</i>
                <span><b>{g ? g.name : `Tier ${x.tier}`}</b><small>{g ? (x.done ? 'Guardian slain' : x.open ? `${g.title} – waits for you` : 'Guardian – not fought yet') : x.open ? DANGER_LABEL[dangerFor(x.tier, me.level)] : `Cleared before · climb back to it`}</small></span>
                {x.done && <em aria-label="done">✔</em>}</button>;
            })}
          </div>
          <p className="text-xs text-marble-400">{r.gate ? `${guardianOf(r.gate).name} bars the way after tier ${r.gate}.` : `The next guardian waits after tier ${gate}.`}</p>
          {choice && plan && danger && (
            <div className="space-y-3 rounded-lg border border-ink-600 bg-ink-900/70 p-3">
              <div>
                <p className="font-display text-lg text-marble-50">{guard ? `${guard.name}, ${guard.title}` : `Tier ${choice.tier}`}</p>
                <p className={`text-sm ${DANGER_TONE[danger]}`}>{guard ? guard.hint : `${DANGER_LABEL[danger]} for ${me.name}`}</p>
                {price > 0 && <p className="text-xs text-marble-400">Costs 1 key · you hold {r.keystones}</p>}
              </div>
              {mine ? <div className="space-y-2" data-testid="party-waiting">
                <p className="text-sm text-gold-200">Going together – {mine.boss ? guardianOf(mine.tier).name : `tier ${mine.tier}`}</p>
                <ul className="flex flex-wrap gap-2 text-sm">{mine.guests.map((g) => <li key={g.userId} className={`chip ${g.answer === 'yes' ? 'text-emerald-300' : g.answer === 'no' ? 'text-blood-300' : ''}`}>{g.answer === 'yes' ? '✔' : g.answer === 'no' ? '✕' : '…'} {g.name}</li>)}</ul>
                <div className="flex gap-2"><button className="btn btn-gold flex-1 px-5 py-2" disabled={busy || !yes} onClick={() => enter(true)} data-testid="party-enter">{yes ? `Enter together (${yes + 1})` : 'Waiting for an answer …'}</button><button className="btn btn-ghost" disabled={busy} onClick={() => void call({ action: 'uninvite' })}>Cancel</button></div>
              </div> : asking ? <div className="space-y-2" data-testid="party-choose">
                <p className="text-sm text-marble-300">Who comes along? (up to 3)</p>
                {(status.friends ?? []).map((f) => <label key={f.userId} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={asking.includes(f.userId)} disabled={!asking.includes(f.userId) && asking.length >= 3} onChange={() => setAsking(asking.includes(f.userId) ? asking.filter((x) => x !== f.userId) : [...asking, f.userId])} /> {f.name}</label>)}
                {!status.friends?.length && <p className="text-sm text-marble-400">Nobody else is here right now.</p>}
                <div className="flex gap-2"><button className="btn btn-gold flex-1 px-5 py-2" disabled={busy || !asking.length} onClick={() => void call({ action: 'invite', ...what, userIds: asking }, () => setAsking(null))} data-testid="party-invite">Send the invitation</button><button className="btn btn-ghost" onClick={() => setAsking(null)}>Back</button></div>
              </div> : <div className="flex flex-wrap gap-2">
                <button className="btn btn-gold flex-1 px-5 py-2 text-sm" disabled={busy || closed || r.keystones < price} data-testid="obelisk-enter" onClick={() => enter(false)}>{busy ? 'The Obelisk wakes…' : guard ? 'Open the gate alone' : status.together ? 'Enter alone' : 'Enter the Obelisk'}</button>
                {status.together && <button className="btn btn-ghost flex-1 px-5 py-2 text-sm" disabled={busy || closed || r.keystones < price} onClick={() => { setAsking([]); void load(); }} data-testid="obelisk-together">👥 Invite friends</button>}
              </div>}
            </div>
          )}
        </section>
      )}
      {closed && <p role="note" className="rounded-lg border border-arcane-500/40 bg-ink-900/70 px-3 py-2 text-sm text-arcane-300">The Obelisk sleeps while the adventure runs. It opens during downtime.</p>}
      {last?.outcome === 'defeat' && last.recap && <section className="panel p-4"><p className="panel-title text-blood-400">What killed you last time</p><Recap recap={last.recap} /></section>}
      <p className="text-xs text-marble-500">{status.fresh ? 'Playtest: everybody enters at full strength, and hit points and spell slots come back afterwards.' : 'You enter as you are: hit points and spell slots you spend inside stay spent until you rest.'} Thrown weapons and arrows come back; potions do not.</p>
    </div>
  );
}

/** APEX 4.1 – one list: whoever climbed highest stands first, the faster one before the slower. Alone or in pairs. */
export function ranking(board: ObeliskTime[], duo: boolean): ObeliskTime[] {
  const best = new Map<string, ObeliskTime>(), rank = (b: ObeliskTime) => b.tier * 2 + (b.boss ? 1 : 0), over = (a: ObeliskTime, b: ObeliskTime) => rank(b) - rank(a) || a.ms - b.ms;
  for (const b of board) if ((b.party === 2) === duo) { const h = best.get(b.tokenId); if (!h || over(b, h) < 0) best.set(b.tokenId, b); } return [...best.values()].sort(over);
}
function BoardButton({ board, me = '' }: { board: ObeliskTime[]; me?: string; tier?: number }) {
  const [open, setOpen] = useState(false), [duo, setDuo] = useState(false), rows = useMemo(() => ranking(board, duo).slice(0, 20), [board, duo]), medal = ['🥇', '🥈', '🥉'];
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [open]);
  const tab = (on: boolean, label: string) => <button type="button" className={`btn px-5 py-1.5 ${duo === on ? 'btn-active' : 'btn-ghost'}`} aria-pressed={duo === on} onClick={() => setDuo(on)} data-testid={`board-${label.toLowerCase()}`}>{label}</button>;
  return <>
    <button type="button" className="btn btn-gold px-3 py-2 text-sm" onClick={() => setOpen(true)} data-testid="obelisk-board-open">🏆 Leaderboard</button>
    {open && createPortal(<div className="bag-overlay" onClick={() => setOpen(false)}><div role="dialog" aria-modal="true" aria-label="Leaderboard of the Obelisk" className="panel space-y-4 p-5" style={{ width: 'min(36rem, 94vw)' }} onClick={(e) => e.stopPropagation()} data-testid="obelisk-board">
      <div className="flex items-center justify-between"><h2 className="font-display text-2xl text-gold-200">Leaderboard of the Obelisk</h2><button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>✕ Esc</button></div>
      <div className="flex gap-2">{tab(false, 'Solo')}{tab(true, 'Duo')}</div>
      {rows.length ? <ol className="space-y-1">{rows.map((b, i) => <li key={b.tokenId} className={`flex items-center gap-3 rounded-lg border px-3 py-1.5 ${me && b.tokenId.split('+').includes(me) ? 'border-gold-400/60 bg-gold-400/10 text-gold-100' : 'border-ink-700 text-marble-200'}`}><b className="w-7 text-center">{medal[i] ?? `${i + 1}.`}</b><span className="flex-1">{b.name}</span><span>{b.boss ? `Tier ${b.tier} · ${guardianOf(b.tier).name}` : `Tier ${b.tier}`}</span><span className="w-14 text-right tabular-nums">{clockText(b.ms)}</span></li>)}</ol> : <p className="text-marble-400">{duo ? 'No pair has cleared a tier yet.' : 'Nobody has cleared a tier alone yet.'}</p>}
    </div></div>, document.body)}
  </>;
}

/** Death recap: the last blow, where the damage came from, the last lines of the fight. */
function Recap({ recap }: { recap: DeathRecap }) {
  const most = recap.sources[0]?.total || 1;
  return (
    <div className="mt-2 space-y-2 text-left text-sm text-marble-200" data-testid="death-recap">
      {recap.killer ? <p>Killing blow: <b className="text-blood-300">{recap.killer}</b>{recap.blow ? ` with ${recap.blow}` : ''}{recap.amount ? ` for ${recap.amount} damage` : ''}.</p> : <p>The last blow was not seen.</p>}
      {recap.sources.length > 0 && <ul className="space-y-1">{recap.sources.map((s) => <li key={s.name} className="text-xs"><span className="flex justify-between"><span>{s.name} · {s.hits} hit{s.hits === 1 ? '' : 's'}</span><b className="tabular-nums">{s.total}</b></span><span className="block h-1.5 rounded bg-ink-700"><span className="block h-full rounded bg-blood-500" style={{ width: `${(s.total / most) * 100}%` }} /></span></li>)}</ul>}
      {recap.lines.length > 0 && <details><summary className="cursor-pointer text-xs text-marble-400">The last moments{recap.rounds ? ` (round ${recap.rounds})` : ''}</summary><ol className="mt-1 max-h-40 space-y-1 overflow-y-auto text-xs text-marble-400">{recap.lines.map((l, i) => <li key={i}>{l}</li>)}</ol></details>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return <div className="rounded-lg border border-gold-700/30 bg-ink-950/60 px-3 py-1.5"><p className="font-display text-xl text-gold-200 tabular-nums">{value}</p><p className="text-[10px] uppercase tracking-wider text-marble-500">{label}</p></div>;
}

/**
 * Keeps a trial going while the player is in one: the spiral on the way in, “Are you ready?”, the count of three, one server
 * beat after the other (one client moves the enemies), the outcome – and after a victory as much time as one likes.
 */
export function ObeliskRunner({ ob, refresh, onResult, trial, sceneId, toMap }: { ob: ObeliskHook; refresh: () => void; /** a result is (no longer) on the screen */ onResult?: (open: boolean) => void; trial?: Trial; /** where the player stands now */ sceneId?: string | null; toMap: () => void }) {
  const run = ob.status?.run ?? null;
  const [result, setResult] = useState<ObeliskReply | null>(null);
  const [tickNo, setTickNo] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [spoils, setSpoils] = useState(false), [choose, setChoose] = useState(false);
  const [now, setNow] = useState(() => Date.now()), [zero, setZero] = useState(0);
  const runId = run?.id, shown = useRef<string | null>(null), beat = useRef({ text: '', at: 0 }), here = useRef(sceneId); here.current = sceneId;
  useEffect(() => { if (!runId) return; const t = window.setInterval(() => setNow(Date.now()), 250); return () => window.clearInterval(t); }, [runId]);
  useEffect(() => { onResult?.(!!result || choose); }, [!!result, choose]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The outcome of a run, once (also when a friend's client was the one that saw it). */
  const tell = useCallback(async (id: string, r?: ObeliskReply) => {
    if (shown.current === id) return; let x = r?.outcome ? r : null;
    if (!x) { const l = (await api.obelisk()).characters.map((c) => c.record.last).find((y) => y?.run === id); x = l ? { ...l, run: undefined, party: undefined } as ObeliskReply : null; }
    if (!x?.outcome || shown.current === id) return; shown.current = id; setResult(x); play(x.outcome === 'victory' ? 'coins' : x.outcome === 'defeat' ? 'necrotic' : 'door');
  }, []);
  // the way in: the spiral closes, the map of the trial loads, it opens again
  const phase = trial?.run?.phase ?? run?.phase ?? null, inId = trial?.run?.id ?? runId;
  const entered = useRef<string | null>(null);
  useEffect(() => { if (!inId || entered.current === inId || !phase) return; entered.current = inId; const from = Date.now(); toMap(); playVortex(() => arrived(from)); }, [inId, phase]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (trial?.run && trial.run.id !== runId) void ob.load(); }, [trial?.run?.id, runId]); // eslint-disable-line react-hooks/exhaustive-deps
  const wasRun = useRef<string | null>(null);
  useEffect(() => { if (runId) wasRun.current = runId; else if (wasRun.current && ob.status) { const id = wasRun.current; wasRun.current = null; void tell(id).catch(() => undefined); } }, [runId, ob.status, tell]);
  /** What a beat of the trial brought; answers how long to wait for the next one (null: the trial is over). */
  const hear = async (r: ObeliskReply): Promise<number | null> => {
    if (!runId) return null; let wait = 1100;
    if (r.beat !== undefined) { if (r.beat !== beat.current.text) beat.current = { text: r.beat, at: Date.now() }; } else beat.current = { text: '', at: 0 };
    if (r.run?.phase === 'count' && r.run.goIn !== undefined) { setZero(Date.now() + r.run.goIn); wait = Math.max(150, r.run.goIn + 60); } else if (r.run?.phase === 'ready') wait = 900;
    if (r.run?.won && !run?.won) { refresh(); await ob.load(); }
    if (r.outcome || r.won) await tell(runId, r);
    if (r.outcome && !r.run) { refresh(); await ob.load(); return null; }
    if (r.run === null) { refresh(); await ob.load(); return null; }
    if (r.run && r.run.phase !== run?.phase) { if (!r.run.phase) refresh(); await ob.load(); if (r.message && !r.run.phase) setNote(r.message); }
    const acting = r.ai && !r.ai.idle && !r.ai.wait;
    if (acting && !liveServer) refresh();
    if (!r.run?.phase) wait = r.won ? 5000 : acting ? 650 : r.ai?.wait ? 1800 : 2400;
    return wait;
  };
  const hearing = useRef(hear); hearing.current = hear;
  // the game server keeps the beat itself and tells this device; a beat missed while the line was down shows in the view
  useEffect(() => { if (!liveServer || !runId) return; return onLive('trial', (m) => { if (m.runId === runId) void hearing.current(m.reply as ObeliskReply).catch(() => undefined); }); }, [runId]);
  useEffect(() => { if (liveServer && runId && !trial?.run) void ob.load(); }, [trial?.run?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (liveServer || !runId) return;
    let live = true;
    let wait = 1100;
    const timer = window.setTimeout(async () => {
      try {
        const quiet = beat.current.at && Date.now() - beat.current.at > 15_000, r = await api.obeliskAction({ action: 'tick', ...(quiet ? { lead: true } : {}) });
        if (!live) return;
        const next = await hearing.current(r); if (next === null) return; wait = next;
      } catch { wait = 4000; }
      if (live) window.setTimeout(() => live && setTickNo((n) => n + 1), wait);
    }, 200);
    return () => { live = false; window.clearTimeout(timer); };
  }, [runId, tickNo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!note) return; const t = window.setTimeout(() => setNote(''), 7000); return () => window.clearTimeout(t); }, [note]);
  const left = Math.max(0, zero - now), count = Math.min(3, Math.ceil(left / 1000));
  useEffect(() => { if (run?.phase === 'count' && count > 0) play('page'); }, [count, run?.phase]);
  const leave = async () => {
    const from = here.current; setBusy(true); setNote(''); setChoose(false); if (run?.won) { const at = Date.now(); playVortex(() => here.current !== from && Date.now() - at > 1800); }
    try { const r = await api.obeliskAction({ action: 'withdraw' }); if (r.outcome && runId) await tell(runId, r); refresh(); await ob.load(); } catch (e) { setNote(msg(e)); } finally { setBusy(false); }
  };
  const amReady = async () => { setBusy(true); try { const r = await api.obeliskAction({ action: 'ready' }); if (r.run?.goIn !== undefined) setZero(Date.now() + r.run.goIn); await ob.load(); setTickNo((n) => n + 1); } catch (e) { setNote(msg(e)); } finally { setBusy(false); } };
  const after = () => { const won = result?.outcome === 'victory'; setResult(null); setSpoils(false); refresh(); if (won && ob.status?.run) setChoose(true); };
  const mineReady = !!run?.party?.find((m) => m.userId === ob.status?.userId)?.ready, asks = (trial?.invites ?? []).filter((i) => i.userId !== ob.status?.userId && !i.guests.find((g) => g.userId === ob.status?.userId)?.answer);
  const answer = async (from: string, yes: boolean) => { setBusy(true); try { const r = await api.obeliskAction({ action: 'answer', from, yes }); if (r.message) setNote(r.message); refresh(); } catch (e) { setNote(msg(e)); } finally { setBusy(false); } };
  return (
    <>
      <GuardianStage boss={trial?.run?.boss ?? null} won={!!trial?.run?.won || !!result} />
      {run && !run.phase && (
        <div className="fixed top-2 left-1/2 z-40 flex max-w-[94vw] -translate-x-1/2 items-center gap-3 rounded-full border border-arcane-400/50 bg-ink-950/90 px-4 py-1.5 text-xs text-marble-100 shadow-[0_0_24px_-6px_rgba(127,214,255,.6)]" data-testid="obelisk-banner">
          <ObeliskGlyph className="h-6 w-4" />
          <span className="font-display tracking-wide">{run.boss ?? `Obelisk · Tier ${run.tier}`}{(run.party?.length ?? 1) > 1 ? ` · ${run.party!.length} heroes` : ''}</span>
          {!run.won && <span className="tabular-nums text-gold-200">{clockText(now - Date.parse(run.startedAt))}</span>}
          {!run.won && <button className="btn btn-ghost px-2 py-0.5 text-[11px]" disabled={busy} title="Works only next to the extraction obelisk on this map" onClick={() => void leave()} data-testid="obelisk-extract">Extract</button>}
          {note && <span className="text-gold-200">{note}</span>}
        </div>
      )}
      {!run && note && <div className="fixed top-2 left-1/2 z-40 -translate-x-1/2 rounded-full border border-arcane-400/50 bg-ink-950/90 px-4 py-1.5 text-xs text-gold-200" role="status">{note}</div>}
      {run?.won && !result && !choose && <button type="button" className="leave-sign" disabled={busy} onClick={() => void leave()} data-testid="leave-obelisk"><ObeliskGlyph className="h-9 w-6" /><span>Leave Obelisk</span></button>}
      {run?.phase === 'ready' && createPortal(<div className="ready-veil" role="dialog" aria-modal="true" aria-label="Are you ready?" data-testid="ready-check">
        <div><ObeliskGlyph className="mx-auto h-16 w-10" /><p className="font-display text-xs uppercase tracking-[0.4em] text-arcane-300">{run.boss ?? `Tier ${run.tier}`}</p><h2>Are you ready?</h2><p>{run.name}. You enter unseen – sneak, look for them, strike first.</p>
          {(run.party?.length ?? 1) > 1 && <ul>{run.party!.map((m) => <li key={m.userId} className={m.ready ? 'is-ready' : ''}>{m.ready ? '✔' : '…'} {m.name}</li>)}</ul>}
          <button autoFocus className="btn btn-gold px-10 py-3 text-lg" disabled={busy || mineReady} onClick={() => void amReady()} data-testid="im-ready">{mineReady ? 'Waiting for the others …' : 'I am ready'}</button></div></div>, document.body)}
      {run?.phase === 'count' && createPortal(<div className="ready-veil is-count" aria-live="assertive" data-testid="ready-count"><b key={count}>{count || 'Go'}</b></div>, document.body)}
      {asks[0] && !run && createPortal(<div className="fixed inset-0 z-[88] grid place-items-center bg-black/65 p-4" role="dialog" aria-modal="true" aria-label="Invitation to the Obelisk" data-testid="obelisk-asked"><div className="panel max-w-md space-y-3 p-6 text-center">
        <ObeliskGlyph className="mx-auto h-14 w-9" /><h2 className="font-display text-2xl text-gold-200">{asks[0].name} calls you to the Obelisk</h2><p className="text-sm text-marble-300">{asks[0].boss ? `${guardianOf(asks[0].tier).name}, ${guardianOf(asks[0].tier).title}` : `Tier ${asks[0].tier}`}. Everybody gets loot of their own; whoever dies loses only the way back up.</p>
        <div className="flex justify-center gap-2"><button autoFocus className="btn btn-gold px-6 py-2" disabled={busy} onClick={() => void answer(asks[0].userId, true)} data-testid="invite-yes">Come along</button><button className="btn btn-ghost px-6 py-2" disabled={busy} onClick={() => void answer(asks[0].userId, false)}>Not now</button></div></div></div>, document.body)}
      {result && spoils && <ItemReveal items={result.items ?? []} title="The Obelisk yields" onDone={after} />}
      {result && !spoils && createPortal(
        <div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-black/75 p-4" role="dialog" aria-modal="true" data-testid="obelisk-result">
          <div className={`obelisk-result panel w-full max-w-lg p-6 text-center ${result.outcome === 'defeat' ? 'border-blood-600/70' : ''}`}>
            <ObeliskGlyph className="mx-auto h-16 w-10" />
            {result.outcome === 'victory' ? <>
              <p className="mt-2 font-display text-xs uppercase tracking-[0.4em] text-gold-400">Congratulations</p>
              <h2 className="font-display text-3xl tracking-wide text-gold-200">{result.boss ? `${result.boss} is slain` : `Tier ${result.tier} cleared`}</h2>
              <div className={`mt-4 grid gap-3 ${result.place ? 'grid-cols-2' : ''}`}>
                <Stat label={result.best ? 'Time · your best' : 'Time'} value={clockText(result.ms ?? 0)} />
                {result.place && <Stat label={`Leaderboard, of ${result.of ?? 1}`} value={`#${result.place}`} />}
              </div>
              <p className="mt-4 text-sm text-gold-300">{result.gate ? `A guardian bars the way: ${guardianOf(result.gate).name}, ${guardianOf(result.gate).title}.` : result.boss ? `Safe point: you will never fall below tier ${result.floor}.` : `Open for you: up to tier ${result.unlocked}.`}</p>
              {!!result.keys && <p className="mt-1 text-sm text-arcane-300">🗝 You found {result.keys === 1 ? 'an Obelisk key' : `${result.keys} Obelisk keys`}.</p>}
            </> : <>
              <h2 className={`mt-2 font-display text-2xl tracking-wide ${result.outcome === 'defeat' ? 'text-blood-400' : 'text-marble-100'}`}>{result.outcome === 'defeat' ? 'You have fallen' : result.outcome === 'withdrawn' ? 'You got away' : 'Called back'}</h2>
              {result.outcome === 'defeat' && result.recap ? <Recap recap={result.recap} /> : <p className="mt-2 text-sm text-marble-300">{result.message}</p>}
              {result.outcome === 'defeat' && <p className="mt-3 text-sm text-marble-300">Your items are safe. The climb goes on at tier {result.unlocked ?? result.floor}.</p>}
            </>}
            <button autoFocus className="btn btn-gold mt-5 px-8 py-2 text-base" onClick={() => (result.outcome === 'victory' && result.items?.length ? setSpoils(true) : after())} data-testid="obelisk-continue">Continue</button>
          </div>
        </div>, document.body)}
      {choose && run?.won && createPortal(<div className="fixed inset-0 z-[89] grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Leave or stay" data-testid="leave-or-stay"><div className="panel max-w-md space-y-4 p-6 text-center">
        <h2 className="font-display text-2xl text-gold-200">Nothing stirs here any more</h2><p className="text-sm text-marble-300">Look round for what is hidden, or go home. The sign “Leave Obelisk” stays on the screen.</p>
        <div className="flex justify-center gap-3"><button autoFocus className="btn btn-gold px-6 py-2" disabled={busy} onClick={() => void leave()} data-testid="leave-now">Leave dungeon</button><button className="btn btn-ghost px-6 py-2" onClick={() => setChoose(false)} data-testid="keep-exploring">Keep exploring</button></div></div></div>, document.body)}
    </>
  );
}

// ---------------------------------------------------------------- GM

/** A toast and a browser notification when a character falls in the Obelisk (while APEX is open). */
export function ObeliskAlerts({ state, notify, openTab }: { state: GameState; notify: (text: string, kind?: 'error' | 'info' | 'done') => void; openTab: () => void }) {
  const alerts = state.obelisk?.alerts ?? [];
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = alerts.map((a) => a.id);
    if (!seen.current) { seen.current = new Set(ids); return; }
    const fresh = alerts.filter((a) => !seen.current!.has(a.id));
    for (const a of fresh) {
      seen.current.add(a.id);
      const text = `☠ ${a.name} fell at Obelisk tier ${a.tier}${a.killer ? ` – slain by ${a.killer}` : ''}.`;
      notify(text, 'info');
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          const n = new Notification('APEX · Obelisk', { body: text, tag: `apex-obelisk-${a.id}` });
          n.onclick = () => { window.focus(); openTab(); n.close(); };
        }
      } catch { /* notifications are optional */ }
    }
  }, [alerts, notify, openTab]);
  return null;
}

/** The GM's Obelisk tab. */
export function ObeliskGm({ state, notify, watch }: { /** show the trial on the Game tab */ watch?: (sceneId: string) => void; state: GameState; notify: (text: string, kind?: 'error' | 'info' | 'done') => void }) {
  const ob = useObelisk(true, state.obelisk);
  const [busy, setBusy] = useState(false), [reset, setReset] = useState<string | null>(null);
  const [perm, setPerm] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  const act = async (input: Record<string, unknown>) => {
    setBusy(true);
    try { const r = await api.obeliskAction(input); if (r.message) notify(r.message, 'info'); await ob.load(); } catch (e) { notify(msg(e)); } finally { setBusy(false); }
  };
  const o = state.obelisk;
  const records = o?.records ?? {};
  const runs = Object.values(o?.runs ?? {});
  const alerts: ObeliskAlert[] = o?.alerts ?? [];
  const levels = useMemo(() => Object.fromEntries((ob.status?.characters ?? []).map((c) => [c.tokenId, c.level])), [ob.status]);
  const players = Object.values(state.tokens).filter((t) => t.kind === 'player');
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4" data-testid="obelisk-gm">
      <header className="obelisk-hero relative overflow-hidden rounded-2xl border border-gold-700/40 p-5">
        <div className="relative z-10 flex flex-wrap items-center gap-4">
          <ObeliskGlyph className="h-16 w-10" />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-bold tracking-wide text-marble-50">The Obelisk</h1>
            <p className="text-sm text-marble-300">Trials your players run between sessions, alone or up to four together. You can watch every one of them live.</p>
          </div>
          <BoardButton board={o?.board ?? []} />
          <label className="flex items-center gap-2 text-sm text-marble-200">
            <input type="checkbox" checked={!!o?.keystonesRequired} disabled={busy} onChange={(e) => void act({ action: 'required', on: e.target.checked })} />
            Every trial costs a key (guardians always do)
          </label>
          <label className="flex items-center gap-2 text-sm text-marble-200" title="For playtests. Otherwise hit points and spell slots stay spent until a rest.">
            <input type="checkbox" checked={!!o?.fresh} disabled={busy} onChange={(e) => void act({ action: 'fresh', on: e.target.checked })} data-testid="obelisk-fresh" />
            Playtest: full strength in every trial
          </label>
          <label className="flex items-center gap-2 text-sm text-marble-200">
            <input type="checkbox" checked={!!o?.anytime} disabled={busy} onChange={(e) => void act({ action: 'anytime', on: e.target.checked })} />
            Open outside downtime
          </label>
          {perm === 'default' && <button className="btn btn-ghost" onClick={() => void Notification.requestPermission().then(setPerm)}>Allow notifications</button>}
          {perm === 'denied' && <span className="text-xs text-marble-500">Browser notifications are blocked – alerts show inside APEX.</span>}
        </div>
      </header>
      {alerts.length > 0 && (
        <section className="panel border-blood-600/50 p-4">
          <div className="flex items-center justify-between"><p className="panel-title text-blood-400">Falls</p><button className="btn btn-ghost" disabled={busy} onClick={() => void act({ action: 'dismiss', id: null })}>Dismiss all</button></div>
          <ul className="mt-2 space-y-1 text-sm">
            {alerts.map((a) => <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-ink-600 bg-ink-900/70 px-2 py-1"><span>☠ <b>{a.name}</b> fell at tier {a.tier} {a.killer ? `· slain by ${a.killer} ` : ''}· {new Date(a.at).toLocaleString()}</span><button className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'dismiss', id: a.id })}>Dismiss</button></li>)}
          </ul>
        </section>
      )}
      {runs.length > 0 && (
        <section className="panel p-4">
          <p className="panel-title">Trials in progress</p>
          <ul className="mt-2 space-y-1 text-sm">
            {runs.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2"><span>{r.tokenIds.map((id) => state.tokens[id]?.name ?? 'A hero').join(', ')} · tier {r.tier} · {r.name}</span>{watch && <button className="btn btn-gold ml-auto px-3 py-0.5" onClick={() => watch(r.sceneId)} data-testid="obelisk-watch">👁 View</button>}<button className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'end', userId: r.userId })}>Call back (no reward, no loss)</button></li>)}
          </ul>
        </section>
      )}
      <section className="panel p-4">
        <div className="flex items-center justify-between"><p className="panel-title">Characters</p><button className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => setReset('')} data-testid="obelisk-reset-all">↺ Reset everybody</button></div>
        {reset !== null && <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-blood-600/60 p-2 text-sm" role="alertdialog" aria-label="Reset the progress"><span className="flex-1">{reset ? state.tokens[reset]?.name : 'Everybody'} begins again at tier 1, and the times on the leaderboard are gone. Keys and items stay.</span><button className="btn btn-gold px-3 py-0.5" disabled={busy} onClick={() => { void act({ action: 'reset', tokenId: reset || null }); setReset(null); }} data-testid="obelisk-reset-yes">Reset</button><button className="btn btn-ghost px-3 py-0.5" onClick={() => setReset(null)}>Cancel</button></div>}
        <div className="mt-2 space-y-3">
          {players.map((t) => {
            const r = climbOf({ ...emptyRecord(), ...(records[t.id] ?? {}) }, slainOn(o?.board, t.id));
            const last = (records[t.id] as { last?: import('../server/obelisk').ObeliskResult } | undefined)?.last;
            const losses = (r.losses ?? []).filter((l) => l.items.length);
            return (
              <div key={t.id} className="rounded-lg border border-ink-600 bg-ink-900/60 p-3">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <b className="text-marble-50">{t.name}</b>
                  <span className="text-marble-400">Lv {levels[t.id] ?? '?'}</span>
                  <span className="chip">Best {r.best || '–'}</span>
                  <span className="chip">Clears {r.clears}</span>
                  <span className="chip">Falls {r.deaths}</span>
                  <span className="chip">Safe at {r.floor}</span>
                  {r.gate && <span className="chip">At {guardianOf(r.gate).name}’s gate</span>}
                  <span className="ml-auto flex items-center gap-1">
                    <span className="text-marble-400">Keys {r.keystones}</span>
                    <button className="btn btn-ghost px-2 py-0.5" disabled={busy || r.keystones < 1} onClick={() => void act({ action: 'keystones', tokenId: t.id, delta: -1 })} aria-label={`Take a key from ${t.name}`}>−</button>
                    <button className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'keystones', tokenId: t.id, delta: 1 })} aria-label={`Give ${t.name} a key`}>+</button>
                  </span>
                  <button className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => setReset(t.id)} data-testid={`obelisk-reset-${t.id}`}>↺ Reset progress</button>
                  <label className="flex items-center gap-1 text-marble-400">Open up to
                    <input type="number" min={1} max={OBELISK_MAX} defaultValue={r.unlocked} key={r.unlocked} className="w-16 rounded border border-ink-600 bg-ink-800 px-1 py-0.5 text-marble-50"
                      onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n !== r.unlocked) void act({ action: 'unlock', tokenId: t.id, unlocked: n }); }} />
                  </label>
                </div>
                {last?.loot?.length ? <details className="mt-2 text-sm text-gold-200">
                  <summary className="cursor-pointer">Last loot · tier {last.tier} · {last.loot.length} entries</summary>
                  <ul>{last.loot.map((label, i) => <li key={i}>{label}</li>)}</ul>
                </details> : null}
                {losses.map((l) => (
                  <div key={l.id} className="mt-2 rounded border border-blood-700/40 bg-blood-900/10 p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-marble-300">
                      <span>Lost at tier {l.tier} · {new Date(l.at).toLocaleString()}</span>
                      <button className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'restore', tokenId: t.id, lossId: l.id, itemId: null })}>Give all back</button>
                    </div>
                    <ul className="mt-1 flex flex-wrap gap-1">
                      {l.items.map((i) => <li key={i.id}><button className="chip hover:border-gold-500" disabled={busy} title="Give this item back" onClick={() => void act({ action: 'restore', tokenId: t.id, lossId: l.id, itemId: i.id })}>↩ {i.name}{i.quantity > 1 ? ` ×${i.quantity}` : ''}</button></li>)}
                    </ul>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </section>
      {(o?.log ?? []).length > 0 && (
        <section className="panel p-4">
          <p className="panel-title">Chronicle</p>
          <ul className="mt-2 space-y-0.5 text-xs text-marble-400">{(o?.log ?? []).slice(0, 15).map((l, i) => <li key={i}>{new Date(l.at).toLocaleString()} – {l.text}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
