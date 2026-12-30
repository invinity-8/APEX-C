/**
 * APEX 3.8 – the hero is down. One clear picture for the player: what happened, what to do now (one button), what the die
 * means, how much is left. Everybody else sees the same three-and-three in the party's strip.
 */
import { useEffect, useRef, useState } from 'react';
import type { Dying } from '../game/dying';
import { api } from '../online/api';
import { inReach, type HelpOption } from './helpFallen';
import { activeActors } from '../game/sceneActions';
import type { SceneEncounter } from '../game/types';

const ROLL_MS = 1500;
export function Pips({ x }: { x: Dying }) {
  const row = (n: number, cls: string, label: string) => <span className={`death-pips ${cls}`} role="img" aria-label={`${n} of 3 ${label}`}>{[0, 1, 2].map((i) => <i key={i} data-on={i < n || undefined} />)}</span>;
  return <span className="death-row">{row(x.ok, 'is-ok', 'successes')}{row(x.fail, 'is-fail', 'failures')}</span>;
}
/** The die as a drawn twenty-sided one; the number flickers while it rolls. */
function D20({ rolling, value, tone }: { rolling: boolean; value: number | null; tone: string }) {
  const [n, setN] = useState(value ?? 20);
  useEffect(() => { if (!rolling) return; const t = window.setInterval(() => setN(1 + Math.floor(Math.random() * 20)), 80); return () => window.clearInterval(t); }, [rolling]);
  return <svg viewBox="0 0 120 132" className={`death-die is-${tone}${rolling ? ' is-rolling' : ''}`} aria-hidden>
    <polygon points="60,3 115,34 115,98 60,129 5,98 5,34" /><path d="M60 3 L93 82 H27 Z M60 3 L5 34 L27 82 M60 3 L115 34 L93 82 M5 34 L5 98 L27 82 M115 34 L115 98 L93 82 M27 82 L60 129 L93 82 M5 98 L60 129 L115 98" /><text x="60" y="70">{rolling ? n : value ?? '?'}</text>
  </svg>;
}

export function DeathSaves({ dying, name, tokenId, encounter, pending, act, endTurn, woke }: { dying?: Dying; name: string; tokenId: string; encounter: SceneEncounter | null; pending: boolean; act: (input: Record<string, unknown>) => void; endTurn: () => void; /** hit points now (to tell waking up) */ woke: boolean }) {
  const was = useRef<Dying | undefined>(dying), seen = useRef(dying?.last?.at ?? 0), [rolling, setRolling] = useState(false), [awake, setAwake] = useState(false), [shown, setShown] = useState<Dying | undefined>(dying), asked = useRef(false);
  useEffect(() => {
    if (dying) {
      was.current = dying; const at = dying.last?.at ?? 0;
      if (at !== seen.current) { seen.current = at; if (dying.last!.d > 0) { setRolling(true); const t = window.setTimeout(() => { setRolling(false); setShown(dying); }, ROLL_MS); return () => window.clearTimeout(t); } }
      if (!rolling) setShown(dying); return;
    }
    if (was.current && woke) { was.current = undefined; const wait = asked.current ? ROLL_MS : 0; if (wait) setRolling(true); const a = window.setTimeout(() => { setRolling(false); setAwake(true); setShown(undefined); }, wait), b = window.setTimeout(() => setAwake(false), wait + 4200); return () => { window.clearTimeout(a); window.clearTimeout(b); }; }
    setShown(undefined);
  }, [dying, woke]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = !!encounter && encounter.status === 'active', mine = !live || activeActors(encounter).includes(`pc-${tokenId}`), done = live && dying?.rolled === (encounter?.turnSerial ?? 0) && (dying?.last?.d ?? 0) > 0;
  useEffect(() => { if (!mine) asked.current = false; }, [mine]);
  // the turn passes on by itself once everybody could read the die
  const end = useRef(endTurn); end.current = endTurn;
  useEffect(() => { if (!live || !mine || !done || rolling || dying?.dead) return; const t = window.setTimeout(() => end.current(), 3600); return () => window.clearTimeout(t); }, [live, mine, done, rolling, dying?.dead]);
  if (awake) return <div className="death-stage is-awake" role="status" data-testid="death-awake"><div><h2>{name} opens the eyes</h2><p>You are awake again. Stand up (half your movement) and fight on.</p></div></div>;
  const x = shown ?? was.current; if (!x || (!dying && !rolling)) return null;
  const last = x.last?.d ? x.last : undefined, up = encounter?.participants.find((p) => activeActors(encounter).includes(p.id));
  if (x.dead) return <div className="death-stage is-dead" role="alertdialog" aria-label="Dead" data-testid="death-stage"><div><span className="death-skull" aria-hidden>☠</span><h2>{name} is dead</h2><p>{x.last?.text}</p><p>Only magic that raises the dead, a white quill – or the Game Master – can bring {name} back. You can go on watching the fight.</p><Pips x={x} /><WhiteQuill tokenId={tokenId} name={name} /></div></div>;
  if (x.stable) return <div className="death-stage is-stable" role="status" data-testid="death-stage"><div><h2>{name} is stable</h2><p>No more death saves. You sleep at 0 hit points until somebody heals you; your turns pass by themselves.</p><Pips x={x} /></div></div>;
  // not my turn: a narrow strip, the fight stays in view
  if (!mine) return <div className={`death-stage is-waiting${x.last ? '' : ' is-fresh'}`} role="status" data-testid="death-stage"><div>
    <h2>{name} is down</h2><Pips x={x} /><p className="death-wait">{up ? <><b>{up.name}</b> is on turn. </> : null}{x.last?.kind === 'hurt' ? `${x.last.text} ` : ''}You roll a death save on your next turn. Friends can heal you, give or throw a potion, or stop the bleeding.</p></div></div>;
  // my turn: one shield in the middle of the map, one thing to do
  const said = done && last && !rolling ? last : null, tone = !said ? 'idle' : said.d >= 10 ? 'ok' : 'fail', spin = rolling || (pending && asked.current);
  return <div className="death-stage is-turn" role="alertdialog" aria-label="Death saving throw" data-testid="death-stage"><div>
    <button type="button" className={`death-shield is-${tone}`} disabled={spin || !!said || pending} onClick={() => { asked.current = true; act({ action: 'deathSave', tokenId }); }} data-testid="death-roll">
      <svg viewBox="0 0 220 260" aria-hidden><path className="rim" d="M110 6 C76 28 42 34 12 32 C8 128 26 204 110 254 C194 204 212 128 208 32 C178 34 144 28 110 6 Z" /><path className="face" d="M110 24 C82 41 54 47 28 47 C27 128 44 190 110 233 C176 190 193 128 192 47 C166 47 138 41 110 24 Z" /><path className="cross" d="M110 24 V233 M28 92 H192" /></svg>
      <span className="death-shield-in">{spin || said ? <D20 rolling={spin} value={said ? said.d : null} tone={tone} /> : <><i aria-hidden>☠</i><b>Roll Death Save</b><small>10 or more saves you</small></>}</span>
    </button>
    <Pips x={x} />
    {said ? <><p className={`death-word ${said.d >= 10 ? 'is-ok' : 'is-fail'}`} data-testid="death-word">{said.text}</p>{live && <button type="button" className="btn btn-ghost" disabled={pending} onClick={endTurn}>End turn now</button>}</> : <p>{spin ? 'The die rolls …' : <>Three successes and you are stable, three failures are the end.{x.by ? ` Felled by ${x.by}.` : ''}</>}</p>}
  </div></div>;
}

/** APEX 4.3 – whoever holds a white quill can strike out this death. */
function WhiteQuill({ tokenId, name }: { tokenId: string; name: string }) {
  const [n, setN] = useState(0), [busy, setBusy] = useState(false), [said, setSaid] = useState(''); useEffect(() => { let live = true; void api.heroes().then((s) => live && setN(s.quills?.white ?? 0)).catch(() => undefined); return () => { live = false; }; }, []); if (!n) return null;
  return <p><button type="button" className="btn btn-gold px-4 py-1.5" disabled={busy} data-testid="use-white" onClick={() => { setBusy(true); void api.heroesAction({ action: 'unwrite', tokenId }).then((r) => setSaid(r.message ?? ''), (e) => { setSaid(e instanceof Error ? e.message : String(e)); setBusy(false); }); }}>🪶 Use a white quill: {name} lives</button>{said && <small className="block">{said}</small>}</p>;
}

/** For the others: who lies there, how it stands, and everything they can do from where they stand. */
export function FallenFriends({ dying, names, help, canAct, act, gm = false, mine }: { dying: Record<string, Dying>; names: (id: string) => string; /** what the viewer's hero could do, and how far off the friend lies */ help?: (id: string) => { feet: number; list: HelpOption[] } | null; canAct: boolean; act: (input: Record<string, unknown>) => void; gm?: boolean; mine?: string }) {
  const list = Object.entries(dying).filter(([id]) => id !== mine); if (!list.length) return null;
  return <ul className="fallen-list" aria-label="Fallen heroes" data-testid="fallen-list">{list.map(([id, x]) => { const h = gm || x.dead ? null : help?.(id), can = h?.list.filter((o) => inReach(o, h.feet)) ?? []; return <li key={id} data-dead={x.dead || undefined}>
    <b>{x.dead ? '☠' : x.stable ? '💤' : '💔'} {names(id)}</b><Pips x={x} /><small>{x.dead ? 'dead' : x.stable ? 'stable' : 'dying'}{h ? ` · ${h.feet} ft away` : ''}</small>
    {can.map((o) => <button key={o.key} type="button" className="btn btn-ghost px-2 py-0.5" disabled={!canAct} title={o.note} onClick={() => act(o.input)} data-testid={`help-${o.key}`}>{o.icon} {o.label}</button>)}
    {!gm && x.dead && <WhiteQuill tokenId={id} name={names(id)} />}
    {h && can.length < h.list.length && <small>Right-click {names(id)} on the map to walk over and help.</small>}
    {gm && <button type="button" className="btn btn-ghost px-2 py-0.5" title="Back with 1 hit point" onClick={() => act({ action: 'raise', target: id })}>{x.dead ? 'Return to life' : 'Wake with 1 HP'}</button>}
  </li>; })}</ul>;
}

export interface Danger { id: string; kind: 'down' | 'death'; tokenId: string; name: string; by: string; what: string; until: number }
/** The GM's quiet warning: somebody is about to fall, or could die for good. Players never see or hear of it. */
export function GmMercy({ danger, dying, spared, names, busy, act }: { danger: Danger | null; dying: Record<string, Dying>; spared: string[]; names: (id: string) => string; busy: boolean; act: (input: Record<string, unknown>) => void }) {
  const [, tick] = useState(0), left = danger ? danger.until - Date.now() : 0, live = !!danger && left > 0;
  useEffect(() => { if (!live) return; const t = window.setTimeout(() => tick((n) => n + 1), left + 30); return () => window.clearTimeout(t); }, [danger?.id, live]); // eslint-disable-line react-hooks/exhaustive-deps
  const card = (key: string, id: string, death: boolean, text: React.ReactNode, ms = 0) => <div key={key} className={`gm-mercy${death ? ' is-death' : ''}`} role="alertdialog" aria-label={death ? 'A hero could die' : 'A hero could fall'} data-testid="gm-mercy">
    <p>{text}</p>
    <span><button type="button" className="btn btn-gold px-3 py-1" disabled={busy} onClick={() => act({ action: 'mercy', tokenId: id, on: true })} data-testid="have-mercy">🕊 Have mercy</button><button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => act({ action: 'mercy', tokenId: id, on: false })}>Let it happen</button></span>
    <small>Only you see this. Mercy bends the dice; the players notice nothing.</small>{ms > 0 && <i style={{ animationDuration: `${ms}ms` }} />}
  </div>;
  if (danger && live && !spared.includes(danger.tokenId)) return card(danger.id, danger.tokenId, danger.kind === 'death', danger.kind === 'death' ? <>☠ <b>{danger.by}</b>’s {danger.what} could kill <b>{danger.name}</b> <b>for good</b>.</> : <>💔 <b>{danger.by}</b>’s {danger.what} could bring <b>{danger.name}</b> down.</>, left);
  const near = Object.entries(dying).find(([id, x]) => !x.dead && !x.stable && x.fail >= 1 && !spared.includes(id));
  if (near) { const [id, x] = near; return <MercyOnce key={`${id}-${x.fail}-${x.ok}`}>{(close) => card(`save-${id}`, id, x.fail >= 2, <>☠ <b>{names(id)}</b> has {x.fail} of 3 failures. {x.fail >= 2 ? 'The next failed death save is the end.' : 'A natural 1 on the next death save would be the end.'} <button type="button" className="float-right text-marble-400" aria-label="Close" onClick={close}>✕</button></>)}</MercyOnce>; }
  return null;
}
function MercyOnce({ children }: { children: (close: () => void) => React.ReactNode }) { const [open, setOpen] = useState(true); return open ? <>{children(() => setOpen(false))}</> : null; }
