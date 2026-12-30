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
  const shown = RECIPES.filter((r) => (open === 'all' || (open === 'unknown' ? !players.some((p) => bookOf(p).known[r.id] !== undefined) : r.group === open)) && `${recipeName(r)} ${r.runes.map(runeName).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()));
  const found = RECIPES.filter((r) => players.some((p) => bookOf(p).known[r.id] !== undefined)).length;
  return (
    <section className="recipes" aria-label="Recipes of the rune table" data-testid="recipe-overview">
      <header><h3>Recipes of the rune table</h3><small>{RECIPES.length} recipes · {found} found by the party · only you see this</small></header>
      <div className="recipes-filter">
        <input type="search" placeholder="Search a recipe or a rune" aria-label="Search recipes" value={q} onChange={(e) => setQ(e.target.value)} />
        {['all', ...groups, 'unknown'].map((g) => <button key={g} type="button" className={`btn px-2 py-0.5 ${open === g ? 'btn-active' : 'btn-ghost'}`} aria-pressed={open === g} onClick={() => setOpen(g)}>{g === 'all' ? 'All' : g === 'unknown' ? 'Not found yet' : g}</button>)}
      </div>
      {groups.filter((g) => shown.some((r) => r.group === g)).map((g) => (
        <div key={g}><h4>{g}</h4><ul className="recipes-list" data-testid="rune-solutions">{shown.filter((r) => r.group === g).map((r) => { const who = players.filter((p) => bookOf(p).known[r.id] !== undefined); return (
          <li key={r.id} data-recipe={r.id}>
            <ItemIcon item={picture(r)} bare size={40} />
            <div className="recipes-main"><b>{r.makes.n > 1 ? `${r.makes.n} × ` : ''}{recipeName(r)}</b>
              <span className="recipes-runes">{r.runes.map((x, i) => <span key={i} title={runeName(x)}><Rune id={x} size={22} /><small>{runeName(x)}</small></span>)}</span>
              <small className="recipes-who">{who.length ? `In the book of ${who.map((p) => `${p.name} (level ${levelOf(bookOf(p).known[r.id])})`).join(', ')}` : 'Nobody has found it yet'}</small></div>
            <ul className="recipes-cost">{(Object.keys(r.cost) as Mat[]).map((m) => <li key={m} title={CURRENCIES[m].plural}><ItemIcon item={orbItem(m, 1, m)} bare size={18} /><b>{r.cost[m]}</b><small>{CURRENCIES[m].name}</small><i title="At the highest recipe level">→ {costOf(r, LEVELS[LEVELS.length - 1])[m]}</i></li>)}</ul>
          </li>); })}</ul></div>))}
      {!shown.length && <p className="craft-hint">Nothing matches.</p>}
      <details><summary>Where the materials come from</summary><ul className="recipes-mats">{MATERIALS.map((m) => <li key={m}><ItemIcon item={orbItem(m, 1, m)} bare size={22} /><span><b>{CURRENCIES[m].plural}</b><small>{MAT_SOURCE[m]}</small></span></li>)}</ul></details>
    </section>
  );
}
