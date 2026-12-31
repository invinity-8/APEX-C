/**
 * APEX 4.3 – after the gate: the heroes of a player. One stands in the light, the others wait; the fallen are grey and lead to the
 * Hall of Heroes. A black quill writes a new one; without a quill one may try things out, and nothing of it stays.
 */
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ApexEmblem, Spinner } from '../components/brand';
import { QuillBurn, QuillIcon } from '../components/Quills';
import { statOf } from '../game/heroes';
import type { FigureLook } from '../game/figure';
import { DEFAULT_LOOK } from '../game/figure';
import { emptySheet } from '../game/sheet';
import { api, type HallEntry, type HeroCard, type HeroesStatus } from '../online/api';
import { playPassage } from '../components/Vortex';
import { SwirlField } from './Portal';

const FigurePreview = lazy(() => import('../components/FigurePreview')), HeroMaker = lazy(() => import('../components/LevelUp').then((m) => ({ default: m.HeroMaker }))), Hall = lazy(() => import('../components/HallOfHeroes').then((m) => ({ default: m.HallOfHeroes })));
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)), d6 = () => 1 + Math.floor(Math.random() * 6);

/** A small picture of a hero, head and shoulders. */
export function HeroFace({ look, name, color, grey = false, size = 84 }: { look: FigureLook | null | undefined; name: string; color: string; grey?: boolean; size?: number }) {
  const [url, setUrl] = useState<string | null>(null), key = JSON.stringify(look);
  useEffect(() => { let live = true; void import('../components/map/figureSnapshot').then(async ({ figurePortrait, portraitsReady }) => { await portraitsReady(); const u = await figurePortrait({ tokenId: name, x: 0, y: 0, name, color, enemy: { icon: '?', condition: 'healthy', build: 'humanoid', look: look ?? DEFAULT_LOOK } } as never, undefined, size * 2); if (live) setUrl(u); }).catch(() => undefined); return () => { live = false; }; }, [key, name, color, size]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span className={`hero-face${grey ? ' is-grey' : ''}`} style={{ width: size, height: size, ['--c' as string]: color }}>{url ? <img src={url} alt="" /> : <b>{name.slice(0, 2).toUpperCase()}</b>}</span>;
}

export function HeroSelect({ name, onPlay, signOut }: { name: string; onPlay: (tokenId: string) => void; signOut: () => void }) {
  const [s, setS] = useState<HeroesStatus | null>(null), [error, setError] = useState(''), [pick, setPick] = useState<string | null>(null), [busy, setBusy] = useState(false), [ask, setAsk] = useState(false), [burn, setBurn] = useState(false), [rolls, setRolls] = useState<number[][] | null>(null), [trial, setTrial] = useState<number[][] | null>(null), [hall, setHall] = useState<string | null>(null), [said, setSaid] = useState(''), [bye, setBye] = useState<HeroCard | null>(null);
  const load = useCallback(async () => { try { setS(await api.heroes()); setError(''); } catch (e) { setError(msg(e)); } }, []); useEffect(() => { void load(); }, [load]);
  if (!s) return <main className="hero-select"><SwirlField /><div className="hero-loading">{error ? <><p role="alert">{error}</p><button type="button" className="btn btn-gold" onClick={() => void load()}>Try again</button><button type="button" className="btn btn-ghost" onClick={signOut}>Sign out</button></> : <ApexEmblem loading className="h-32 w-32" />}</div></main>;
  if (hall !== null) return <Suspense fallback={<main className="hero-select" />}><Hall start={hall || undefined} onClose={() => { setHall(null); void load(); }} /></Suspense>;
  const dead = s.hall.filter((f) => f.mine), shown: HeroCard | HallEntry | undefined = s.heroes.find((h) => h.tokenId === pick) ?? dead.find((f) => f.id === pick) ?? s.heroes.find((h) => h.active) ?? s.heroes[0] ?? dead[0], gone = !!shown && !('tokenId' in shown), q = s.quills ?? { black: 0, white: 0, spent: 0 }, slots = Math.max(3, q.black);
  const act = async (input: Record<string, unknown>) => { setBusy(true); setSaid(''); try { const r = await api.heroesAction(input); return r; } catch (e) { setSaid(msg(e)); return null; } finally { setBusy(false); } };
  const start = async () => { if (!shown) return; if (gone) { setHall((shown as HallEntry).id); return; } const id = (shown as HeroCard).tokenId; if (!(await act({ action: 'choose', tokenId: id }))) return; const at = Date.now(); playPassage('gate', () => Date.now() - at > 2600); setTimeout(() => onPlay(id), 1100); };
  const begin = async () => { const r = await act({ action: 'begin' }); if (!r?.rolls) return; setAsk(false); setBurn(true); setRolls(r.rolls); void load(); };
  const away = async (action: 'toVoid' | 'retire') => { if (!bye) return; const r = await act({ action, tokenId: bye.tokenId }); if (r) { setBye(null); setPick(null); setSaid(r.message ?? ''); void load(); } };
  const canWrite = q.black > 0 || !!s.draft, full = s.heroes.length >= s.max;
  const pending = rolls ?? trial;
  const throwOne = async (index: number) => {
    if (busy || pending?.[index]?.length) return;
    if (trial) { setTrial(trial.map((d, i) => i === index ? Array.from({ length: 4 }, d6) : d)); return; }
    const result = await act({ action: 'rollStat', index });
    if (result?.rolls) setRolls(result.rolls);
  };
  return <main className="hero-select" data-testid="hero-select"><SwirlField grey={gone ? 1 : 0} />
    <header><ApexEmblem className="h-11 w-11" /><b className="apex-wordmark font-display">APEX</b><span>{name}</span><button type="button" className="btn btn-ghost" onClick={() => setHall('')} data-testid="to-hall">🕯 Hall of Heroes</button><button type="button" className="btn btn-ghost" onClick={signOut}>Sign out</button></header>
    <section className="hero-stage">
      {shown ? <div className={`hero-figure${gone ? ' is-gone' : ''}`}><Suspense fallback={<div style={{ width: 340, height: 391 }} />}><FigurePreview key={('tokenId' in shown ? shown.tokenId : shown.id)} big look={shown.look ?? DEFAULT_LOOK} size={340} ring={shown.color} /></Suspense></div> : <div className="hero-none"><p>No hero yet. A black quill writes the first one.</p></div>}
      <div className="hero-words">{shown && <><h1>{shown.name}</h1><p>{shown.line || (shown.level ? `Level ${shown.level}` : shown.title)}</p>{gone ? <p className="hero-epitaph">{(shown as HallEntry).epitaph || `${(shown as HallEntry).retired ? 'Laid down their arms' : 'Fell'} on day ${(shown as HallEntry).day}${(shown as HallEntry).by ? `, slain by ${(shown as HallEntry).by}` : ''}.`}</p> : (shown as HeroCard).fallen ? <p className="text-amber-200">{(shown as HeroCard).fallen === 'dead' ? '☠ Lies dead and waits for a decision.' : '💔 Is down and fights for life.'}</p> : null}
        <button type="button" className="btn btn-gold hero-play" disabled={busy} onClick={() => void start()} data-testid="hero-play">{busy ? <Spinner /> : null}{gone ? 'Visit in the hall' : 'Play'}</button>{!gone && <button type="button" className="hero-bye" disabled={busy} onClick={() => { setSaid(''); setBye(shown as HeroCard); }} data-testid="hero-bye">Say goodbye …</button>}</>}{(said || error) && <p role="alert" className="text-amber-200">{said || error}</p>}</div>
    </section>
    <section className="hero-row" aria-label="Your heroes">
      {s.heroes.map((h) => <button key={h.tokenId} type="button" aria-pressed={shown === h} onClick={() => setPick(h.tokenId)} onDoubleClick={() => { setPick(h.tokenId); void start(); }} data-testid={`hero-${h.tokenId}`}><HeroFace look={h.look} name={h.name} color={h.color} /><b>{h.name}</b><small>{h.level ? `Level ${h.level}` : 'no sheet yet'}{h.active ? ' · in play' : ''}</small></button>)}
      {dead.map((h) => <button key={h.id} type="button" className="is-gone" aria-pressed={shown === h} onClick={() => setPick(h.id)}><HeroFace look={h.look} name={h.name} color={h.color} grey /><b>{h.name}</b><small>{h.retired ? 'retired' : '†'} day {h.day}</small></button>)}
      <button type="button" className="hero-plus" disabled={busy} onClick={() => (s.draft ? setRolls(s.draft.rolls) : setAsk(true))} data-testid="hero-new"><i aria-hidden>+</i><b>{s.draft ? 'Finish your hero' : 'New hero'}</b><small>{s.draft ? 'continue your draft' : full ? 'three are enough' : canWrite ? 'one black quill' : 'try things out'}</small></button>
    </section>
    <footer className="quill-row" aria-label="Your quills" data-testid="quills"><span title="Each black quill writes one hero. Found ones are very rare.">{Array.from({ length: slots }, (_, i) => <QuillIcon key={i} kind="black" state={i < q.black ? 'held' : 'empty'} size={58} />)}</span>{q.white > 0 && <span title="A white quill strikes out one death">{Array.from({ length: q.white }, (_, i) => <QuillIcon key={i} kind="white" size={58} />)}</span>}
      <small>{q.black} black quill{q.black === 1 ? '' : 's'}{q.white ? ` · ${q.white} white` : ''}</small></footer>
    {(s.void?.length ?? 0) > 0 && <details className="hero-void" data-testid="hero-void"><summary>In the void ({s.void!.length})</summary>{s.void!.map((h) => <span key={h.id}><b>{h.name}</b><button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'fromVoid', tokenId: h.id }).then((r) => { if (r) { setSaid(r.message ?? ''); setPick(h.id); void load(); } })} data-testid={`call-${h.id}`}>Call back</button></span>)}</details>}
    {bye && <div className="quill-ask" role="dialog" aria-modal="true" aria-label={`Say goodbye to ${bye.name}`} data-testid="bye"><div><HeroFace look={bye.look} name={bye.name} color={bye.color} size={110} /><h2>Goodbye, {bye.name}?</h2>
      <p><b>The void:</b> {bye.name} disappears with everything they own. You can call them back at any time.</p><p><b>The Hall of Heroes:</b> {bye.name} lays down their arms, alive. They get a niche with their deeds, and what they carried goes into a chest in the group hideout.</p>
      <span><button type="button" className="btn btn-ghost px-4 py-2" disabled={busy} onClick={() => void away('toVoid')} data-testid="to-void">Send to the void</button><button type="button" className="btn btn-gold px-4 py-2" disabled={busy} onClick={() => void away('retire')} data-testid="retire">To the Hall of Heroes</button><button type="button" className="btn btn-ghost px-3 py-2" onClick={() => setBye(null)}>Stay with me</button></span>{said && <p role="alert" className="text-amber-200">{said}</p>}</div></div>}
    {ask && <div className="quill-ask" role="dialog" aria-modal="true" aria-label="A new hero"><div><QuillIcon kind="black" state={canWrite ? 'held' : 'empty'} size={110} /><h2>Spend a quill?</h2><p>{full ? 'You lead three heroes already.' : canWrite ? 'It writes a new hero, level 1. Four dice for every score, the lowest does not count, one throw.' : 'You hold no black quill. You can still try things out – nothing of it is kept.'}</p>
      <span><button type="button" className="btn btn-gold px-4 py-2" disabled={busy || !canWrite || full} onClick={() => void begin()} data-testid="quill-spend">Spend the quill</button><button type="button" className="btn btn-ghost px-3 py-2" onClick={() => { setAsk(false); setTrial(Array.from({ length: 6 }, () => [])); }} data-testid="quill-trial">Just try things out</button><button type="button" className="btn btn-ghost px-3 py-2" onClick={() => setAsk(false)}>Not now</button></span>{said && <p role="alert" className="text-amber-200">{said}</p>}</div></div>}
    {burn && <QuillBurn done={() => setBurn(false)} />}
    {!burn && pending?.some(d => !d.length) && <div className="quill-ask" role="dialog" aria-label="Roll ability scores"><div>
      <h2>Roll your six scores</h2><p>Roll 4d6 and drop the lowest. Each result locks immediately. Assign the scores afterwards.</p>
      <div className="grid grid-cols-2 gap-2 my-3">{pending.map((dice, i) => <button key={i} className="btn btn-gold px-2 py-2" disabled={busy || !!dice.length} onClick={() => void throwOne(i)}>{dice.length ? <b>{statOf(dice)} · {dice.join(' / ')}</b> : `Roll ${i+1}`}</button>)}</div>
      {said && <p role="alert">{said}</p>}<button disabled={busy} className="btn btn-ghost" onClick={() => { setTrial(null); setRolls(null); void load(); }}>{trial ? 'Close trial' : 'Resume later'}</button>
    </div></div>}
    {rolls && rolls.every(d => d.length) && !burn && <Suspense fallback={null}><HeroMaker data={{ sheet: emptySheet() }} token={{ name: '' }} onClose={() => { setRolls(null); void load(); }} quill={{ rolls, made: async (r) => { try { const x = await api.heroesAction({ action: 'finish', ...r }); setRolls(null); setPick(x.tokenId ?? null); setSaid(x.message ?? ''); await load(); return null; } catch (e) { return msg(e); } } }} /></Suspense>}
    {trial && trial.every(d => d.length) && <Suspense fallback={null}><HeroMaker data={{ sheet: emptySheet() }} token={{ name: '' }} onClose={() => setTrial(null)} quill={{ rolls: trial, trial: true, again: () => setTrial(Array.from({ length: 6 }, () => [])) }} /></Suspense>}
  </main>;
}
