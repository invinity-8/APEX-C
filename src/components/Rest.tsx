/**
 * APEX 3.9 – resting together. A player proposes a rest, everybody says “ready” (2 of 4 …), the GM grants it. The GM's
 * dialog shows who needs what and gives hit points and spell slots back one by one.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type RestStatus } from '../online/api';
import { REST_LABEL, type RestKind } from '../game/rest';
import type { GameApi } from '../state/gameApi';
import { RestKit } from './RestKit';

/** What a hero has at hand for the night. */
export const kitOwner = (game: GameApi, id: string) => { const t = game.view.tokens.find((x) => x.id === id); return t?.details ? { id, name: t.name, inventory: t.details.inventory, stash: t.details.stash, quick: t.details.quick } : null; };

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ICON: Record<RestKind, string> = { short: '☕', long: '⛺' };
const mineOf = (game: GameApi) => (game.view.role === 'player' ? game.view.tokens.filter((t) => t.kind === 'player' && !!t.details).map((t) => t.id) : []);
function useRest(game: GameApi) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState('');
  const act = async (input: Record<string, unknown>) => { setBusy(true); try { const r = await api.restAction(input); setSaid(r.message ?? ''); game.online?.refresh(); return true; } catch (e) { setSaid(msg(e)); return false; } finally { setBusy(false); } };
  return { busy, said, setSaid, act };
}
export const readyOf = (v: { need: string[]; votes: Record<string, number | null> }) => v.need.filter((id) => id in v.votes).length;

/** On the character page: propose a rest (the vote itself floats above every page). */
export function RestButtons({ game, tokenId }: { game: GameApi; tokenId: string }) {
  const { busy, said, act } = useRest(game), v = game.view.rest?.vote, [packing, setPacking] = useState(false), owner = kitOwner(game, tokenId); if (v && tokenId in v.votes) return null;
  return <span className="rest-buttons">{(['short', 'long'] as const).filter((k) => !v || v.kind === k).map((k) => <button key={k} type="button" className="btn btn-ghost" disabled={busy} title={k === 'short' ? 'One hour: spend Hit Dice, some features return. Everybody has to agree.' : 'A night: hit points and spell slots are full again. It takes bedding and a meal, and everybody has to agree.'} onClick={() => (k === 'long' && owner ? setPacking(true) : void act({ action: 'vote', kind: k, tokenId }))} data-testid={`rest-ask-${k}`}>{ICON[k]} {REST_LABEL[k]}</button>)}{packing && owner && <RestKit who={owner} busy={busy} title="Long Rest" onClose={() => setPacking(false)} onGo={(kit) => { setPacking(false); void act({ action: 'vote', kind: 'long', tokenId, kit }); }} />}{said && <small role="status">{said}</small>}</span>;
}

/** Above every page while a vote is open; afterwards, for a moment, what the rest brought. */
export function RestVote({ game }: { game: GameApi }) {
  const { busy, said, setSaid, act } = useRest(game), rest = game.view.rest, v = rest?.vote, gm = game.view.role === 'gm', me = mineOf(game), [dice, setDice] = useState<number | null>(null), [hd, setHd] = useState<{ die: number; left: number } | null>(null), [doneAt, setDoneAt] = useState(0), [packing, setPacking] = useState(false);
  const name = (id: string) => v?.names?.[id] ?? game.view.tokens.find((t) => t.id === id)?.name ?? 'A hero', id = v ? me.find((x) => v.need.includes(x)) : undefined;
  useEffect(() => { if (v?.kind !== 'short' || !id) return; let live = true; void api.rest().then((r) => live && setHd(r.heroes.find((h) => h.tokenId === id)?.hitDice ?? null)).catch(() => undefined); return () => { live = false; }; }, [v?.kind, id]);
  useEffect(() => { setSaid(''); }, [v?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = rest?.done?.at ?? 0;
  useEffect(() => { if (!last || Date.now() - last > 60_000 || Number(localStorage.getItem('apex.rest') ?? 0) >= last) return; localStorage.setItem('apex.rest', String(last)); setDoneAt(last); const t = window.setTimeout(() => setDoneAt(0), 7000); return () => window.clearTimeout(t); }, [last]);
  if (!v) {
    if (!doneAt || !rest?.done) return null; const mine = gm ? Object.keys(rest.done.lines) : me.filter((x) => rest.done!.lines[x]);
    return createPortal(<div className="rest-vote is-done" role="status" data-testid="rest-done"><b>{ICON[rest.done.kind]} {REST_LABEL[rest.done.kind]}</b>{mine.map((x) => <span key={x}>{name(x)}: {rest.done!.lines[x]}</span>)}<button type="button" aria-label="Close" onClick={() => setDoneAt(0)}>✕</button></div>, document.body);
  }
  const yes = readyOf(v), all = yes >= v.need.length && yes > 0, voted = !!id && id in v.votes;
  return createPortal(<div className={`rest-vote${all ? ' is-ready' : ''}`} role="group" aria-label={`Vote: ${REST_LABEL[v.kind]}`} data-testid="rest-vote">
    <b>{ICON[v.kind]} {REST_LABEL[v.kind]} <em>({yes} of {v.need.length})</em></b>
    <span className="rest-heads">{v.need.map((x) => <i key={x} data-on={x in v.votes || undefined} title={x in v.votes ? 'ready' : 'not yet'}>{x in v.votes ? '✓' : '…'} {name(x)}</i>)}</span>
    {id && !voted && v.kind === 'short' && hd && hd.left > 0 && <label>Hit Dice <select value={dice ?? 'auto'} aria-label="Hit Dice to spend" onChange={(e) => setDice(e.target.value === 'auto' ? null : Number(e.target.value))}><option value="auto">as needed</option>{Array.from({ length: hd.left + 1 }, (_, n) => <option key={n} value={n}>{n}d{hd.die}</option>)}</select></label>}
    {id && (voted ? <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'unvote', tokenId: id })}>Not ready after all</button> : <button type="button" className="btn btn-gold px-3 py-1" disabled={busy} onClick={() => (v.kind === 'long' && kitOwner(game, id) ? setPacking(true) : void act({ action: 'vote', kind: v.kind, tokenId: id, ...(dice !== null ? { dice } : {}) }))} data-testid="rest-ready">Ready for the {REST_LABEL[v.kind]}</button>)}
    {packing && id && <RestKit who={kitOwner(game, id)!} busy={busy} title="Long Rest" onClose={() => setPacking(false)} onGo={(kit) => { setPacking(false); void act({ action: 'vote', kind: 'long', tokenId: id, kit }); }} />}
    {all && !gm && <span className="rest-wait">Everybody is ready – the Game Master lets you rest.</span>}
    {gm && <><button type="button" className={`btn ${all ? 'btn-gold' : 'btn-ghost'} px-3 py-1`} disabled={busy} onClick={() => void act({ action: 'grant', kind: v.kind })} data-testid="rest-grant">{all ? `Grant the ${REST_LABEL[v.kind]}` : 'Grant anyway'}</button><button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'cancel' })}>Not now</button></>}
    {said && <small role="status">{said}</small>}
  </div>, document.body);
}

/** GM: everybody at a glance, both rests, and single hit points and slots. */
export function RestPanel({ game }: { game: GameApi }) {
  const { busy, said, act } = useRest(game), [open, setOpen] = useState(false), [s, setS] = useState<RestStatus | null>(null), v = game.view.rest?.vote, gm = game.view.role === 'gm';
  const load = useCallback(async () => { try { setS(await api.rest()); } catch { /* shown by the next action */ } }, []); useEffect(() => { if (open) void load(); }, [open, load, game.view.rest, game.sheets.revision]);
  const go = async (input: Record<string, unknown>) => { if (await act(input)) await load(); };
  if (!gm) return null;
  return <>
    <button type="button" className="btn btn-ghost w-full" onClick={() => setOpen(true)} data-testid="rest-open">⛺ Rest &amp; recovery{v ? <span className="party-asks">{readyOf(v)}/{v.need.length}</span> : null}</button>
    {open && createPortal(<div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/70 p-3" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div role="dialog" aria-modal="true" aria-label="Rest and recovery" className="panel party-level">
        <header><h2>Rest &amp; recovery</h2><button type="button" aria-label="Close" onClick={() => setOpen(false)}>✕</button></header>
        <p>Players propose a rest and everybody says “ready”. You can also grant one straight away. Only you give hit points and slots back by hand.</p>
        <div className="party-level-top">{(['short', 'long'] as const).map((k) => <button key={k} type="button" className={`btn ${v?.kind === k ? 'btn-gold' : 'btn-ghost'} px-4 py-2`} disabled={busy} onClick={() => void go({ action: 'grant', kind: k })} data-testid={`grant-${k}`}>{ICON[k]} Grant {REST_LABEL[k]}{v?.kind === k ? ` (${readyOf(v)} of ${v.need.length} ready)` : ''}</button>)}<small>Short: Hit Dice and short-rest features. Long: hit points, slots and uses full, half of the Hit Dice.</small></div>
        {s?.fight && <p className="rest-fight">⚔ A fight is still running. A rest ends it – or end it here: <button type="button" className="btn btn-ghost px-3 py-1" disabled={busy} onClick={() => void go({ action: 'endFight' })} data-testid="end-fight">End the fight</button></p>}
        <ul>{(s?.heroes ?? []).map((h) => <li key={h.tokenId}>
          <b>{h.name}{v ? <em title={h.tokenId in v.votes ? 'ready to rest' : 'not ready yet'}> {h.tokenId in v.votes ? '✓' : '…'}</em> : null}</b>
          <span>{h.fallen === 'dead' ? '☠ dead · ' : h.fallen ? '💔 down · ' : ''}{h.hp ? `${h.hp.current}/${h.hp.max} HP` : 'no sheet yet'} · {h.hitDice.left}/{h.hitDice.total} d{h.hitDice.die}</span>
          {(h.fallen || h.hp?.current === 0) && <button type="button" className="btn btn-gold px-3 py-0.5" disabled={busy} onClick={() => void go({ action: 'raise', tokenId: h.tokenId })} data-testid="raise-hero">✨ {h.fallen === 'dead' ? 'Raise from the dead' : 'Wake up'}</button>}
          {h.hp && [1, 5, 10].map((n) => <button key={n} type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy || h.hp!.current >= h.hp!.max} onClick={() => void go({ action: 'heal', tokenId: h.tokenId, amount: n })} data-testid={`give-hp-${n}`}>+{n} HP</button>)}
          {h.slots.length > 0 && <span className="rest-slots">{h.slots.map((x) => <button key={x.level} type="button" className="btn btn-ghost px-1.5 py-0.5" disabled={busy || x.current >= x.max} title={`Give one level ${x.level} slot back`} onClick={() => void go({ action: 'slot', tokenId: h.tokenId, level: x.level, amount: 1 })} data-testid={`give-slot-${x.level}`}>L{x.level} {x.current}/{x.max} +</button>)}</span>}
        </li>)}</ul>
        {said && <p role="status" className="text-gold-200">{said}</p>}
      </div></div>, document.body)}
  </>;
}

/** GM: a hero lies dead or dying on a map nobody may be looking at – said at once, with the way to help. */
export function FallenAlert({ game }: { game: GameApi }) {
  const { busy, said, act } = useRest(game), s = game.gmState, [gone, setGone] = useState<string[]>([]), [note, setNote] = useState(''), told = useRef<Set<string>>(new Set());
  const list = Object.entries(s?.sceneDying ?? {}).flatMap(([sceneId, l]) => Object.entries(l).filter(([, x]) => x.dead || s?.sceneEncounters?.[sceneId]?.status !== 'active').map(([id, x]) => ({ key: `${sceneId}:${id}:${x.dead ? 'x' : 'd'}`, id, dead: !!x.dead, home: Object.values(s?.downtime?.hideouts ?? {}).find((h) => h.sceneId === sceneId)?.name ?? (s?.downtime?.group?.sceneId === sceneId ? 'the group hideout' : '') })));
  useEffect(() => { for (const x of list) if (!told.current.has(x.key)) { told.current.add(x.key); try { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('APEX', { body: `${s?.tokens[x.id]?.name ?? 'A hero'} ${x.dead ? 'is dead' : 'is dying'}.`, tag: `apex-${x.key}` }); } catch { /* optional */ } } }, [JSON.stringify(list.map((x) => x.key))]); // eslint-disable-line react-hooks/exhaustive-deps
  const hall = async (id: string) => { const name = s?.tokens[id]?.name ?? 'This hero'; if (!window.confirm(`Is the death of ${name} final? ${name} gets a niche in the Hall of Heroes; everything ${name} carried goes into a chest in the group hideout.`)) return; setNote('…'); try { setNote((await api.heroesAction({ action: 'toHall', tokenId: id })).message ?? ''); game.online?.refresh(); } catch (e) { setNote(msg(e)); } };
  useEffect(() => { if (!note || note === '…') return; const t = window.setTimeout(() => setNote(''), 9000); return () => window.clearTimeout(t); }, [note]);
  const open = list.filter((x) => !gone.includes(x.key)); if (!open.length && !note) return null;
  return createPortal(<div className="fallen-alert" role="alert" data-testid="fallen-alert">{open.map((x) => <p key={x.key}><span>{x.dead ? '☠' : '💔'} <b>{s?.tokens[x.id]?.name ?? 'A hero'}</b> {x.dead ? 'is dead' : 'is dying'}{x.home ? ` (${x.home})` : ''}.</span><button type="button" className="btn btn-gold px-3 py-0.5" disabled={busy} onClick={() => void act({ action: 'raise', tokenId: x.id })} data-testid="alert-raise">✨ {x.dead ? 'Revive' : 'Wake up'}</button>{x.dead && <button type="button" className="btn btn-ghost px-3 py-0.5" disabled={busy} title="The death is final. The hero gets a niche in the Hall of Heroes, the gear a chest in the group hideout." onClick={() => void hall(x.id)} data-testid="alert-hall">🕯 Send to the Hall of Heroes</button>}<button type="button" aria-label="Dismiss" onClick={() => setGone([...gone, x.key])}>✕</button></p>)}{(note || said) && <small>{note || said}{note && note !== '…' && <button type="button" aria-label="Close" onClick={() => setNote('')}> ✕</button>}</small>}</div>, document.body);
}
