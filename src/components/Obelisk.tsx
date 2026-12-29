/**
 * APEX 2.11 – the Obelisk in the client. Players: the Obelisk tab (tiers, keystones, the last result, the wipe to
 * accept), a runner that keeps a trial going (one server beat after the other – the enemies act through the
 * server's AI), and the result dialog. GM: the Obelisk tab (records, keystones, losses to give back, trials in
 * progress) and an alert when a character falls (a toast, and a browser notification while APEX is open).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api, type ObeliskReply, type ObeliskStatus } from '../online/api';
import { DANGER_LABEL, GATE_EVERY, OBELISK_MAX, clockText, climbOf, dangerFor, emptyRecord, tierPlan, type Danger, type ObeliskAlert, type ObeliskTime } from '../game/obelisk';
import type { GameState } from '../game/types';
import { play } from '../audio/sound';
import { guardianOf } from '../game/obeliskBosses';
import type { DeathRecap } from '../game/deathRecap';
import { ItemReveal } from './ItemReveal';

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

/** The player's Obelisk window: the climb from the last safe point to the next guardian. */
export function ObeliskPanel({ ob, onEntered }: { ob: ObeliskHook; onEntered: () => void }) {
  const { status, error, load } = ob;
  const chars = status?.characters ?? [];
  const [pick, setPick] = useState<string | null>(null);
  const me = chars.find((c) => c.tokenId === pick) ?? chars[0] ?? null;
  const [choice, setChoice] = useState<{ tier: number; boss: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const r = me ? climbOf({ ...emptyRecord(), ...me.record }) : null, last = me?.record.last;
  const step = r ? `${me!.tokenId}:${r.unlocked}:${r.gate ?? ''}` : '';
  useEffect(() => { if (r) setChoice(r.gate ? { tier: r.gate, boss: true } : { tier: r.unlocked, boss: false }); }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!status) return <div className="p-6 text-sm text-marble-500">{error || 'The Obelisk stirs…'}</div>;
  if (!me || !r) return <div className="p-6 text-sm text-marble-500">No character of yours can enter the Obelisk yet.</div>;
  const enter = async () => {
    if (!choice) return;
    setBusy(true); setNote('');
    try { const a = await api.obeliskAction({ action: 'start', tokenId: me.tokenId, tier: choice.tier, ...(choice.boss ? { boss: true } : {}) }); if (a.message) setNote(a.message); if (a.run) { play('door'); onEntered(); } await load(); } catch (e) { setNote(msg(e)); } finally { setBusy(false); }
  };
  const run = status.run, closed = !status.anytime && !status.downtime, floor = r.floor ?? 1;
  const price = choice && (choice.boss || status.keystonesRequired) ? 1 : 0, plan = choice ? tierPlan(choice.tier) : null, guard = choice?.boss ? guardianOf(choice.tier) : null;
  const danger: Danger | null = choice ? (choice.boss ? 'deadly' : dangerFor(choice.tier, me.level)) : null;
  // the steps of this stretch: the tiers since the safe point, the guardian, and the next one behind him
  const from = Math.max(1, Math.floor((r.unlocked - 1) / GATE_EVERY) * GATE_EVERY + 1), steps = Array.from({ length: GATE_EVERY }, (_, i) => from + i), gateTier = from + GATE_EVERY - 1, gateDone = floor > gateTier;
  const node = (key: string, on: boolean, open: boolean, done: boolean, label: ReactNode, title: string, click: () => void, boss = false) => (
    <button key={key} type="button" role="option" aria-selected={on} disabled={!open} title={title} onClick={click} className={`climb-step ${boss ? 'climb-boss' : ''} ${on ? 'climb-on' : ''} ${done ? 'climb-done' : ''}`} data-testid={boss ? 'obelisk-gate' : undefined}>{label}</button>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4" data-testid="obelisk-panel">
      <header className="obelisk-hero relative overflow-hidden rounded-2xl border border-gold-700/40 p-5">
        <div className="relative z-10 flex flex-wrap items-center gap-4">
          <ObeliskGlyph className="h-20 w-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-3xl font-bold tracking-wide text-marble-50">The Obelisk</h1>
            <p className="mt-1 max-w-xl text-sm text-marble-300">Climb alone. After every fourth tier a guardian bars the way; slay him and you never fall below him again. Death costs you no item – only the way back up.</p>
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
          <p className="mt-1 text-sm text-marble-200">{run.name}. The extraction obelisk on the map is the only way out.</p>
          <button className="btn btn-gold mt-3 px-4 py-2 text-sm" onClick={onEntered}>To the fight</button>
        </section>
      ) : (
        <section className="panel space-y-4 p-4">
          <div className="climb" role="listbox" aria-label="Obelisk tiers">
            {steps.map((t) => node(`t${t}`, !choice?.boss && choice?.tier === t, t <= r.unlocked, t < r.unlocked || r.gate === t || gateDone, t, t <= r.unlocked ? `Tier ${t} – ${DANGER_LABEL[dangerFor(t, me.level)]}` : `Clear tier ${t - 1} first`, () => setChoice({ tier: t, boss: false })))}
            {node('gate', !!choice?.boss, r.gate === gateTier, gateDone, <><span className="text-xl">☠</span><span className="text-[10px]">{guardianOf(gateTier).name}</span></>, r.gate === gateTier ? `${guardianOf(gateTier).name}, ${guardianOf(gateTier).title}` : gateDone ? 'Slain – your safe point' : `Waits after tier ${gateTier}`, () => setChoice({ tier: gateTier, boss: true }), true)}
            {node('next', false, false, false, `🔒 ${gateTier + 1}`, `Behind ${guardianOf(gateTier).name}`, () => undefined)}
          </div>
          {floor > 1 && <label className="flex items-center gap-2 text-xs text-marble-400">An earlier tier again <input type="number" min={1} max={r.unlocked} value={choice?.tier ?? r.unlocked} onChange={(e) => setChoice({ tier: Math.max(1, Math.min(r.unlocked, Math.round(Number(e.target.value) || 1))), boss: false })} className="w-20 rounded border border-ink-600 bg-ink-800 px-2 py-0.5 text-marble-50" /></label>}
          {choice && plan && danger && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink-600 bg-ink-900/70 p-3">
              <div className="min-w-0 flex-1">
                <p className="font-display text-lg text-marble-50">{guard ? `${guard.name}, ${guard.title}` : `Tier ${choice.tier}`}</p>
                <p className={`text-sm ${DANGER_TONE[danger]}`}>{guard ? guard.hint : `${DANGER_LABEL[danger]} for ${me.name}`}</p>
                {price > 0 && <p className="text-xs text-marble-400">Costs 1 key · you hold {r.keystones}</p>}
              </div>
              <button className="btn btn-gold px-5 py-2 text-sm" disabled={busy || closed || r.keystones < price} data-testid="obelisk-enter" onClick={() => void enter()}>{busy ? 'The Obelisk wakes…' : guard ? 'Open the gate' : 'Enter the Obelisk'}</button>
            </div>
          )}
        </section>
      )}
      {closed && <p role="note" className="rounded-lg border border-arcane-500/40 bg-ink-900/70 px-3 py-2 text-sm text-arcane-300">The Obelisk sleeps while the adventure runs. It opens during downtime.</p>}
      {last?.outcome === 'defeat' && last.recap && <section className="panel p-4"><p className="panel-title text-blood-400">What killed you last time</p><Recap recap={last.recap} /></section>}
      <p className="text-xs text-marble-500">Hit points, spell slots and timed effects are put back to their campaign values afterwards. Inside, nobody can be healed by hand – only by potions, spells and rest you bring along.</p>
    </div>
  );
}

/** APEX 3.7 – the leaderboard behind a button: who climbed highest, and the fastest on every step. */
function BoardButton({ board, me = '', tier = 1 }: { board: ObeliskTime[]; me?: string; tier?: number }) {
  const [open, setOpen] = useState(false), [step, setStep] = useState<string>(`t${tier}`);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [open]);
  const high = new Map<string, ObeliskTime>(), rank = (b: ObeliskTime) => b.tier * 2 + (b.boss ? 1 : 0);
  for (const b of board) { const h = high.get(b.tokenId); if (!h || rank(b) > rank(h) || (rank(b) === rank(h) && b.ms < h.ms)) high.set(b.tokenId, b); }
  const steps = [...new Map(board.map((b) => [`${b.boss ? 'g' : 't'}${b.tier}`, b])).entries()].sort((a, b) => rank(a[1]) - rank(b[1])), chosen = steps.some(([k]) => k === step) ? step : steps.at(-1)?.[0] ?? '';
  const nameOf = (b: ObeliskTime) => (b.boss ? guardianOf(b.tier).name : `Tier ${b.tier}`), medal = ['🥇', '🥈', '🥉'];
  const list = (rows: ObeliskTime[], what: (b: ObeliskTime) => string) => (rows.length ? <ol className="space-y-1">{rows.map((b, i) => <li key={`${b.tokenId}${b.at}`} className={`flex items-center justify-between rounded-lg border px-3 py-1.5 ${b.tokenId === me ? 'border-gold-400/60 bg-gold-400/10 text-gold-100' : 'border-ink-700 text-marble-200'}`}><span className="flex items-center gap-2"><b className="w-7 text-center">{medal[i] ?? `${i + 1}.`}</b>{b.name}</span><span className="tabular-nums">{what(b)}</span></li>)}</ol> : <p className="text-sm text-marble-500">Nobody has come out of the Obelisk victorious yet. The first line is yours.</p>);
  return <>
    <button type="button" className="btn btn-gold px-3 py-2 text-sm" onClick={() => setOpen(true)} data-testid="obelisk-board-open">🏆 Leaderboard</button>
    {open && createPortal(<div className="bag-overlay" onClick={() => setOpen(false)}><div role="dialog" aria-modal="true" aria-label="Leaderboard of the Obelisk" className="panel space-y-4 p-5" style={{ maxWidth: '44rem' }} onClick={(e) => e.stopPropagation()} data-testid="obelisk-board">
      <div className="flex items-center justify-between"><h2 className="font-display text-2xl text-gold-200">Leaderboard of the Obelisk</h2><button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>✕ Esc</button></div>
      <div className="grid gap-5 sm:grid-cols-2">
        <section><p className="panel-title mb-2">Highest climb</p>{list([...high.values()].sort((a, b) => rank(b) - rank(a) || a.ms - b.ms).slice(0, 10), nameOf)}</section>
        <section><p className="panel-title mb-2">Fastest</p>{steps.length > 0 && <select aria-label="Step" className="mb-2 w-full rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-sm" value={chosen} onChange={(e) => setStep(e.target.value)}>{steps.map(([k, b]) => <option key={k} value={k}>{nameOf(b)}</option>)}</select>}
          {list(board.filter((b) => `${b.boss ? 'g' : 't'}${b.tier}` === chosen).sort((a, b) => a.ms - b.ms).slice(0, 10), (b) => clockText(b.ms))}</section>
      </div></div></div>, document.body)}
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
 * Keeps a trial going while the player is in one: asks the server for one beat after the other (faster while the
 * enemies act, slower while it is the player's turn) and shows the outcome.
 */
export function ObeliskRunner({ ob, refresh, onResult }: { ob: ObeliskHook; refresh: () => void; /** a result is (no longer) on the screen */ onResult?: (open: boolean) => void }) {
  const run = ob.status?.run ?? null;
  const [result, setResult] = useState<ObeliskReply | null>(null);
  const [tickNo, setTickNo] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [spoils, setSpoils] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const runId = run?.id;
  useEffect(() => { if (!runId) return; const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, [runId]);
  useEffect(() => { onResult?.(!!result); }, [!!result]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = useCallback(() => { setResult(null); setSpoils(false); refresh(); }, [refresh]);
  useEffect(() => {
    if (!runId) return;
    let live = true;
    let wait = 1100;
    const timer = window.setTimeout(async () => {
      try {
        const r = await api.obeliskAction({ action: 'tick' });
        if (!live) return;
        if (r.outcome) { setResult(r); play(r.outcome === 'victory' ? 'coins' : r.outcome === 'defeat' ? 'necrotic' : 'door'); refresh(); await ob.load(); return; }
        if (r.run === null) { await ob.load(); return; }
        const acting = r.ai && !r.ai.idle && !r.ai.wait;
        if (acting) refresh();
        wait = acting ? 650 : r.ai?.wait ? 1800 : 2400;
      } catch { wait = 4000; }
      if (live) window.setTimeout(() => live && setTickNo((n) => n + 1), wait);
    }, 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [runId, tickNo]); // eslint-disable-line react-hooks/exhaustive-deps
  const withdraw = async () => {
    setBusy(true); setNote('');
    try { const r = await api.obeliskAction({ action: 'withdraw' }); if (r.outcome) setResult(r); refresh(); await ob.load(); } catch (e) { setNote(msg(e)); } finally { setBusy(false); }
  };
  return (
    <>
      {run && (
        <div className="fixed top-2 left-1/2 z-40 flex max-w-[94vw] -translate-x-1/2 items-center gap-3 rounded-full border border-arcane-400/50 bg-ink-950/90 px-4 py-1.5 text-xs text-marble-100 shadow-[0_0_24px_-6px_rgba(127,214,255,.6)]" data-testid="obelisk-banner">
          <ObeliskGlyph className="h-6 w-4" />
          <span className="font-display tracking-wide">{run.boss ?? `Obelisk · Tier ${run.tier}`}</span>
          <span className="tabular-nums text-gold-200">{clockText(now - Date.parse(run.startedAt))}</span>
          <button className="btn btn-ghost px-2 py-0.5 text-[11px]" disabled={busy} title="Works only next to the extraction obelisk on this map" onClick={() => void withdraw()} data-testid="obelisk-extract">Extract</button>
          {note && <span className="text-blood-300">{note}</span>}
        </div>
      )}
      {result && spoils && <ItemReveal items={result.items ?? []} title="The Obelisk yields" onDone={close} />}
      {result && !spoils && createPortal(
        <div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-black/75 p-4" role="dialog" aria-modal="true" data-testid="obelisk-result">
          <div className={`obelisk-result panel w-full max-w-lg p-6 text-center ${result.outcome === 'defeat' ? 'border-blood-600/70' : ''}`}>
            <ObeliskGlyph className="mx-auto h-16 w-10" />
            {result.outcome === 'victory' ? <>
              <p className="mt-2 font-display text-xs uppercase tracking-[0.4em] text-gold-400">Congratulations</p>
              <h2 className="font-display text-3xl tracking-wide text-gold-200">{result.boss ? `${result.boss} is slain` : `Tier ${result.tier} cleared`}</h2>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <Stat label={result.best ? 'Time · your best' : 'Time'} value={clockText(result.ms ?? 0)} />
                <Stat label={`Leaderboard, of ${result.of ?? 1}`} value={`#${result.place ?? 1}`} />
              </div>
              <p className="mt-4 text-sm text-gold-300">{result.boss ? `Safe point: you will never fall below tier ${result.floor}.` : result.gate ? `A guardian bars the way: ${guardianOf(result.gate).name}, ${guardianOf(result.gate).title}.` : `Tier ${result.unlocked} awakens.`}</p>
              {!!result.keys && <p className="mt-1 text-sm text-arcane-300">🗝 You found {result.keys === 1 ? 'an Obelisk key' : `${result.keys} Obelisk keys`}.</p>}
            </> : <>
              <h2 className={`mt-2 font-display text-2xl tracking-wide ${result.outcome === 'defeat' ? 'text-blood-400' : 'text-marble-100'}`}>{result.outcome === 'defeat' ? 'You have fallen' : result.outcome === 'withdrawn' ? 'You got away' : 'Called back'}</h2>
              {result.outcome === 'defeat' && result.recap ? <Recap recap={result.recap} /> : <p className="mt-2 text-sm text-marble-300">{result.message}</p>}
              {result.outcome === 'defeat' && <p className="mt-3 text-sm text-marble-300">Your items are safe. The climb begins again at tier {result.floor}.</p>}
            </>}
            <button autoFocus className="btn btn-gold mt-5 px-8 py-2 text-base" onClick={() => (result.outcome === 'victory' && result.items?.length ? setSpoils(true) : close())} data-testid="obelisk-continue">Continue</button>
          </div>
        </div>, document.body)}
    </>
  );
}

// ---------------------------------------------------------------- GM

/** A toast and a browser notification when a character falls in the Obelisk (while APEX is open). */
export function ObeliskAlerts({ state, notify, openTab }: { state: GameState; notify: (text: string, kind?: 'error' | 'info') => void; openTab: () => void }) {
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
export function ObeliskGm({ state, notify, watch }: { /** show the trial on the Game tab */ watch?: (sceneId: string) => void; state: GameState; notify: (text: string, kind?: 'error' | 'info') => void }) {
  const ob = useObelisk(true, state.obelisk);
  const [busy, setBusy] = useState(false);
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
            <p className="text-sm text-marble-300">Solo trials your players run between sessions. You can watch every one of them live.</p>
          </div>
          <BoardButton board={o?.board ?? []} />
          <label className="flex items-center gap-2 text-sm text-marble-200">
            <input type="checkbox" checked={!!o?.keystonesRequired} disabled={busy} onChange={(e) => void act({ action: 'required', on: e.target.checked })} />
            Every trial costs a key (guardians always do)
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
            {runs.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2"><span>{state.tokens[r.tokenId]?.name ?? 'A hero'} · tier {r.tier} · {r.name}</span>{watch && <button className="btn btn-gold ml-auto px-3 py-0.5" onClick={() => watch(r.sceneId)} data-testid="obelisk-watch">👁 View</button>}<button className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'end', userId: r.userId })}>Call back (no reward, no loss)</button></li>)}
          </ul>
        </section>
      )}
      <section className="panel p-4">
        <p className="panel-title">Characters</p>
        <div className="mt-2 space-y-3">
          {players.map((t) => {
            const r = climbOf({ ...emptyRecord(), ...(records[t.id] ?? {}) });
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
                  <label className="flex items-center gap-1 text-marble-400">Open up to
                    <input type="number" min={1} max={OBELISK_MAX} defaultValue={r.unlocked} key={r.unlocked} className="w-16 rounded border border-ink-600 bg-ink-800 px-1 py-0.5 text-marble-50"
                      onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n !== r.unlocked) void act({ action: 'unlock', tokenId: t.id, unlocked: n }); }} />
                  </label>
                </div>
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
