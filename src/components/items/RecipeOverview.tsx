/** APEX 4.4 – the Game Master's overview of the rune table: every recipe with its runes, what it costs, and who has found it. */
import { useMemo, useState } from 'react';
import type { Token } from '../../game/types';
import { CURRENCIES } from '../../game/items/currency';
import { LEVELS, MATERIALS, MAT_SOURCE, RECIPES, RUNES, bookOf, costOf, levelOf, recipeName, type Mat } from '../../game/items/crafting';
import { orbItem } from '../../game/items/orbs';
import { Rune, picture } from './CraftTable';
import { ItemIcon } from './ItemIcon';
import './craft.css';

export function RecipeOverview({ players }: { players: Array<Pick<Token, 'id' | 'name' | 'craft'>> }) {
  const [q, setQ] = useState(''), [open, setOpen] = useState<string>('all');
  const groups = useMemo(() => [...new Set(RECIPES.map((r) => r.group))], []), runeName = (id: string) => RUNES.find((r) => r.id === id)!.name;
  const knows = (id: string, recipe: string) => { const p = players.find((x) => x.id === id); return !!p && bookOf(p).known[recipe] !== undefined; };
  const shown = RECIPES.filter((r) => (open === 'all' || (open === 'unknown' ? !players.some((p) => bookOf(p).known[r.id] !== undefined) : open.startsWith('by:') ? knows(open.slice(3), r.id) : r.group === open)) && `${recipeName(r)} ${r.runes.map(runeName).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()));
  const found = RECIPES.filter((r) => players.some((p) => bookOf(p).known[r.id] !== undefined)).length;
  return (
    <section className="recipes" aria-label="Recipes of the rune table" data-testid="recipe-overview">
      <header><h3>Recipes of the rune table</h3><small>{RECIPES.length} recipes · {found} found by the party · only you see this</small></header>
      <ul className="recipes-books" aria-label="What everybody has found" data-testid="recipe-books">{players.map((p) => { const n = RECIPES.filter((r) => bookOf(p).known[r.id] !== undefined).length; return <li key={p.id}><button type="button" aria-pressed={open === `by:${p.id}`} onClick={() => setOpen(open === `by:${p.id}` ? 'all' : `by:${p.id}`)} title={`Only what ${p.name} has found`}><b>{p.name}</b><span>{n} / {RECIPES.length}</span><i style={{ width: `${(n / RECIPES.length) * 100}%` }} /><small>{bookOf(p).empty.length} tried and empty</small></button></li>; })}</ul>
      <div className="recipes-filter">
        <input type="search" placeholder="Search a recipe or a rune" aria-label="Search recipes" value={q} onChange={(e) => setQ(e.target.value)} />
        {['all', ...groups, 'unknown'].map((g) => <button key={g} type="button" className={`btn px-2 py-0.5 ${open === g ? 'btn-active' : 'btn-ghost'}`} aria-pressed={open === g} onClick={() => setOpen(g)}>{g === 'all' ? 'All' : g === 'unknown' ? 'Not found yet' : g}</button>)}
      </div>
      {groups.filter((g) => shown.some((r) => r.group === g)).map((g) => (
        <div key={g}><h4>{g}</h4><ul className="recipes-list" data-testid="rune-solutions">{shown.filter((r) => r.group === g).map((r) => (
          <li key={r.id} data-recipe={r.id}>
            <ItemIcon item={picture(r)} bare size={40} />
            <div className="recipes-main"><b>{r.makes.n > 1 ? `${r.makes.n} × ` : ''}{recipeName(r)}</b>
              <span className="recipes-runes">{r.runes.map((x, i) => <span key={i} title={runeName(x)}><Rune id={x} size={22} /><small>{runeName(x)}</small></span>)}</span>
              <span className="recipes-who">{players.map((p) => { const k = bookOf(p).known[r.id]; return <em key={p.id} data-has={k !== undefined || undefined} title={k !== undefined ? `${p.name}: level ${levelOf(k)}, made ${k} times` : `${p.name} has not found it`}>{k !== undefined ? '✓' : '·'} {p.name}{k !== undefined ? ` ${levelOf(k)}` : ''}</em>; })}</span></div>
            <ul className="recipes-cost">{(Object.keys(r.cost) as Mat[]).map((m) => <li key={m} title={CURRENCIES[m].plural}><ItemIcon item={orbItem(m, 1, m)} bare size={18} /><b>{r.cost[m]}</b><small>{CURRENCIES[m].name}</small><i title="At the highest recipe level">→ {costOf(r, LEVELS[LEVELS.length - 1])[m]}</i></li>)}</ul>
          </li>))}</ul></div>))}
      {!shown.length && <p className="craft-hint">Nothing matches.</p>}
      <details><summary>Where the materials come from</summary><ul className="recipes-mats">{MATERIALS.map((m) => <li key={m}><ItemIcon item={orbItem(m, 1, m)} bare size={22} /><span><b>{CURRENCIES[m].plural}</b><small>{MAT_SOURCE[m]}</small></span></li>)}</ul></details>
    </section>
  );
}
