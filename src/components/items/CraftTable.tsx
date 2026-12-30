/**
 * APEX 4.1 – the rune table: three revolvers of eight runes in a triangle, the bowl with the result between them, the recipe
 * book on the right. Turn a wheel with a click on a rune, the arrows or the mouse wheel (game/items/crafting.ts has the rules).
 */
import { useState } from 'react';
import type { Item, Token } from '../../game/types';
import type { Command } from '../../game/commands';
import { baseItem } from '../../game/items/bases';
import { CURRENCIES } from '../../game/items/currency';
import { COMBINATIONS, LEVELS, MATERIALS, MAT_SOURCE, RECIPES, RUNES, bookOf, costOf, levelOf, missing, recipeName, recipeOf, runeKey, type Mat, type Recipe, type RuneId } from '../../game/items/crafting';
import { haveOrbs, orbItem } from '../../game/items/orbs';
import { newEntryId } from '../../game/sheet';
import { ItemIcon } from './ItemIcon';
import './craft.css';

export const picture = (r: Recipe): Pick<Item, 'baseId' | 'name' | 'kind'> => (r.makes.orb ? orbItem(r.makes.orb, 1, r.id) : { baseId: r.makes.base, name: baseItem(r.makes.base)?.name ?? '', kind: 'consumable' });
export const Rune = ({ id, size = 24 }: { id: RuneId; size?: number }) => { const r = RUNES.find((x) => x.id === id)!; return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={r.path} fill="none" stroke={r.color} strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round" /></svg>; };

function Wheel({ n, turn, onTurn }: { n: number; turn: number; onTurn: (to: number) => void }) {
  const at = ((turn % 8) + 8) % 8;
  return (
    <div className={`rune-wheel rune-wheel-${n}`} role="group" aria-label={`Wheel ${n + 1}: ${RUNES[at].name}`} onWheel={(e) => onTurn(turn + (e.deltaY > 0 ? 1 : -1))} data-testid={`wheel-${n}`} data-rune={RUNES[at].id}>
      <div className="rune-disc" style={{ transform: `rotate(${-turn * 45}deg)` }}>
        {RUNES.map((r, i) => { let d = i - at; if (d > 4) d -= 8; if (d < -4) d += 8; return (
          <button key={r.id} type="button" className="rune-spot" aria-pressed={i === at} aria-label={`${r.name} rune`} title={r.name} style={{ transform: `rotate(${i * 45}deg) translateY(-62px)` }} onClick={() => onTurn(turn + d)}>
            <span style={{ transform: `rotate(${(turn - i) * 45}deg)` }}><Rune id={r.id} size={26} /></span>
          </button>); })}
      </div>
      <span className="rune-mark" aria-hidden="true">▼</span>
      <span className="rune-now"><Rune id={RUNES[at].id} size={34} /><b>{RUNES[at].name}</b></span>
      <button type="button" className="rune-step rune-step-l" aria-label={`Turn wheel ${n + 1} back`} onClick={() => onTurn(turn - 1)}>‹</button>
      <button type="button" className="rune-step rune-step-r" aria-label={`Turn wheel ${n + 1} on`} onClick={() => onTurn(turn + 1)}>›</button>
    </div>
  );
}

export function CraftTable({ token, friends = [], run, onClose }: { /** who can be shown a recipe */ friends?: Array<{ tokenId: string; name: string }>; token: Pick<Token, 'id' | 'currency' | 'inventory' | 'craft'>; run: (c: Command) => Promise<{ ok: boolean; message?: string; error?: string }>; onClose: () => void }) {
  const [turns, setTurns] = useState([0, 0, 0]), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null), [flash, setFlash] = useState(0);
  const runes = turns.map((t) => RUNES[((t % 8) + 8) % 8].id), book = bookOf(token), known = RECIPES.filter((r) => book.known[r.id] !== undefined);
  const hit = recipeOf(runes), recipe = hit && book.known[hit.id] !== undefined ? hit : null, empty = book.empty.includes(runeKey(runes)), shards = haveOrbs(token, 'fragment');
  const turnTo = (r: Recipe) => { setSaid(null); setTurns(turns.map((t, i) => { const now = ((t % 8) + 8) % 8, want = RUNES.findIndex((x) => x.id === r.runes[i]); let d = want - now; if (d > 4) d -= 8; if (d < -4) d += 8; return t + d; })); };
  const send = async (c: Command) => { if (busy) return; setBusy(true); try { const r = await run(c); setSaid({ ok: r.ok, text: r.message ?? r.error ?? (r.ok && c.type === 'craftShare' ? 'Shared. It stands in their recipe book now.' : '') }); if (r.ok) setFlash((n) => n + 1); } finally { setBusy(false); } };
  const price = (cost: Partial<Record<Mat, number>>) => <span className="craft-price">{(Object.keys(cost) as Mat[]).map((m) => { const have = haveOrbs(token, m); return <span key={m} data-lack={have < cost[m]! || undefined} title={`${CURRENCIES[m].plural}: ${have} of ${cost[m]}`}><ItemIcon item={orbItem(m, 1, m)} bare size={20} />{cost[m]}</span>; })}</span>;
  const made = recipe ? book.known[recipe.id] : 0;
  return (
    <div className="craft" data-testid="craft">
      <header className="craft-head"><h3>Rune table</h3>
        <ul className="craft-mats" aria-label="Materials">{MATERIALS.map((m) => <li key={m} title={`${CURRENCIES[m].plural} – ${MAT_SOURCE[m]}`}><ItemIcon item={orbItem(m, 1, m)} bare size={26} /><b data-testid={`mat-${m}`}>{haveOrbs(token, m)}</b><small>{CURRENCIES[m].name.replace('Arcane ', '')}</small></li>)}</ul>
        <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={onClose} aria-label="Close the rune table">✕</button></header>
      <div className="craft-main">
        <section className="craft-ring" aria-label="Wheels">
          <svg className="craft-lines" viewBox="0 0 460 420" aria-hidden="true"><path d="M230 110L112 312H348Z" /><circle cx="230" cy="240" r="58" /></svg>
          {[0, 1, 2].map((n) => <Wheel key={n} n={n} turn={turns[n]} onTurn={(to) => { setSaid(null); setTurns(turns.map((x, i) => (i === n ? to : x))); }} />)}
          <div className="craft-bowl" key={flash} data-state={recipe ? 'known' : empty ? 'empty' : 'new'} data-flash={flash > 0 || undefined}>
            {recipe ? <><ItemIcon item={picture(recipe)} bare size={62} />{recipe.makes.n > 1 && <b>×{recipe.makes.n}</b>}</> : <span aria-hidden="true">{empty ? '∅' : '?'}</span>}
          </div>
        </section>
        <section className="craft-do" aria-live="polite">
          {recipe && friends.length > 0 && <ShareRecipe key={recipe.id} name={recipeName(recipe)} friends={friends} busy={busy} send={(to) => void send({ type: 'craftShare', tokenId: token.id, recipe: recipe.id, to })} />}
          {recipe ? <>
            <p><b className="text-gold-200">{recipeName(recipe)}</b> · level {levelOf(made)}{levelOf(made) < LEVELS.length ? <small> · {LEVELS[levelOf(made)] - made} more until it gets cheaper</small> : <small> · as cheap as it gets</small>}</p>
            <div className="flex flex-wrap justify-center gap-2">{[1, 10, 20].map((n) => { const cost = costOf(recipe, made, n), lack = missing(token, cost); return <button key={n} type="button" className="btn btn-gold flex items-center gap-2 px-3 py-1" disabled={busy || lack.length > 0} title={lack.length ? `Not enough: ${lack.map((m) => CURRENCIES[m].plural).join(', ')}` : undefined} onClick={() => void send({ type: 'craftMake', tokenId: token.id, recipe: recipe.id, times: n, key: newEntryId('itm') })} data-testid={`craft-${n}`}>Make {n}{price(cost)}</button>; })}</div>
          </> : empty ? <p>You already know that this is empty.</p>
            : <><p>You do not know this combination.</p><button type="button" className="btn btn-gold px-4 py-1" disabled={busy || shards < 1} onClick={() => void send({ type: 'craftTry', tokenId: token.id, runes: runes as [RuneId, RuneId, RuneId] })} data-testid="craft-try">Try it · 1 Arcane Fragment</button></>}
          {said?.text && <p role="status" className={said.ok ? 'text-gold-200' : 'text-red-300'} data-testid="craft-said">{said.text}</p>}
        </section>
        <aside className="craft-book" aria-label="Recipe book"><h4>Recipe book <small>{known.length} of {RECIPES.length} · {book.empty.length} empty of {COMBINATIONS}</small></h4>
          {!known.length && <p className="craft-hint">Nothing in it yet. Turn the wheels and try. The order of the runes does not matter. What you find is written down here.</p>}
          {known.length > 1 && friends.length > 0 && <ShareRecipe name={`all ${known.length} recipes`} friends={friends} busy={busy} send={(to) => void send({ type: 'craftShare', tokenId: token.id, recipe: 'all', to })} />}
          <ul>{known.map((r) => <li key={r.id}><button type="button" aria-pressed={recipe?.id === r.id} onClick={() => turnTo(r)} data-recipe={r.id}><ItemIcon item={picture(r)} bare size={32} /><span><b>{recipeName(r)}</b><small>{r.runes.map((x, i) => <Rune key={i} id={x} size={14} />)} level {levelOf(book.known[r.id])}</small></span></button></li>)}</ul>
        </aside>
      </div>
    </div>
  );
}

/** APEX 4.6 – what one has found, one may show: to a friend or to the whole party. */
function ShareRecipe({ name, friends, busy, send }: { name: string; friends: Array<{ tokenId: string; name: string }>; busy: boolean; send: (to: string) => void }) {
  return <div className="craft-share" role="group" aria-label={`Share ${name}`} data-testid="craft-share"><span>Share {name} with</span><button type="button" className="btn btn-ghost" disabled={busy} onClick={() => send('party')}>the party</button>{friends.map((f) => <button key={f.tokenId} type="button" className="btn btn-ghost" disabled={busy} onClick={() => send(f.tokenId)}>{f.name}</button>)}</div>;
}
