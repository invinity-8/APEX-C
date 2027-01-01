/** APEX 3.3 – the tile library with pictures: search, categories as tabs that fold open and shut, the last used tiles in front. */
import { useMemo, useState } from 'react';
import { TILESETS, type TileDef, type TileId, type TileSet } from '../campaign/hexScene';

const INDEX = new Map(TILESETS.battle.map((t, i) => [t.id, i]));
const COLS = 20, base = import.meta.env?.BASE_URL ?? '/';
/** The picture of a tile (one sprite sheet for all, dev/atlas.cjs). */
export function TilePicture({ tile, set, size = 56 }: { tile: TileDef; set: TileSet; size?: number }) {
  const i = INDEX.get(tile.id);
  if (set !== 'battle' || i === undefined) return <span className="tile-pic" style={{ width: size, height: size * 0.62, background: tile.fill, boxShadow: tile.accent ? `inset -6px -6px 0 ${tile.accent}` : undefined }} aria-hidden />;
  return <span className="tile-pic" aria-hidden style={{ width: size, height: size, backgroundImage: `url(${base}thumbs/tiles.webp)`, backgroundSize: `${COLS * size}px auto`, backgroundPosition: `-${(i % COLS) * size}px -${Math.floor(i / COLS) * size}px` }} />;
}
const ORDER = ['Ground', 'Floors', 'Walls, doors & windows', 'Living quarters', 'Kitchen & tavern', 'Workshops & trade', 'Temple & grave', 'Dungeon', 'Arcane', 'Nature', 'Water', 'Rock & cave', 'Town & city', 'Farm & village', 'Camp & war', 'Structures', 'Hazards'];
const OPEN = 'apex.editor.groups', LAST = 'apex.editor.recent';
const read = (k: string, d: string[]): string[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? 'null') as unknown; return Array.isArray(v) ? (v as string[]) : d; } catch { return d; } };
const write = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

/** APEX 4.8 – what somebody furnishes a hideout with: no siege engines, no far planes, nothing the story still keeps to itself. */
const HOMELY = new Set(['Ground', 'Floors', 'Walls, doors & windows', 'Living quarters', 'Kitchen & tavern', 'Workshops & trade', 'Nature', 'Water', 'Farm & village', 'Furniture & props']);
const MORE_HOME = new Set(['rubble', 'boulder', 'mossrock', 'rocks', 'lamppost', 'bench', 'planter', 'stonelantern', 'noticeboard', 'statue', 'brazier', 'cookpot', 'campseats', 'archerytarget']), NOT_HOME = new Set(['celldoor', 'bars', 'cage', 'tent', 'giantface']);
export function TileShelf({ set, value, onPick, home = false }: { /** a player shapes a hideout */ home?: boolean; set: TileSet; value: TileId; onPick: (id: TileId) => void }) {
  const palette = useMemo(() => (home ? TILESETS[set].filter((t) => (HOMELY.has(t.group ?? '') || MORE_HOME.has(t.id)) && !NOT_HOME.has(t.id)) : TILESETS[set]), [set, home]), [q, setQ] = useState(''), [open, setOpen] = useState<string[]>(() => read(OPEN, ['Ground', 'Floors'])), [recent, setRecent] = useState<string[]>(() => read(LAST, []));
  const groups = useMemo(() => [...new Set(palette.map((t) => t.group ?? 'Other'))].sort((a, b) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99), [palette]);
  const toggle = (g: string, only: boolean) => setOpen((o) => { const n = only ? [g] : o.includes(g) ? o.filter((x) => x !== g) : [...o, g]; write(OPEN, n); return n; });
  const pick = (id: TileId) => { onPick(id); setRecent((o) => { const n = [id, ...o.filter((x) => x !== id)].slice(0, 12); write(LAST, n); return n; }); };
  const card = (t: TileDef) => (
    <button key={t.id} type="button" role="radio" aria-checked={value === t.id} className="tile-card" onClick={() => pick(t.id)} title={`${t.label} – ${t.cost === null ? 'blocks movement' : t.cost > 1 ? `difficult (×${t.cost})` : 'open'}${t.blocksSight ? ', blocks sight' : ''}${t.light ? `, light ${t.light} ft` : ''}${t.description && t.description !== t.label ? `\n${t.description}` : ''}`}>
      <TilePicture tile={t} set={set} /><span>{t.label}</span>
    </button>
  );
  const term = q.trim().toLowerCase(), hits = term ? palette.filter((t) => `${t.label} ${t.group} ${t.description ?? ''}`.toLowerCase().includes(term)) : null;
  const last = recent.map((id) => palette.find((t) => t.id === id)).filter((t): t is TileDef => !!t);
  return (
    <div className="tile-shelf" role="radiogroup" aria-label="Tile library">
      <div className="tile-tabs">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${palette.length} tiles…`} aria-label="Search tiles" />
        {groups.map((g) => <button key={g} type="button" aria-expanded={open.includes(g)} className={open.includes(g) ? 'is-open' : ''} onClick={(e) => toggle(g, e.altKey)} title="Click: open or close · Alt + click: only this one">{g}<small>{palette.filter((t) => (t.group ?? 'Other') === g).length}</small></button>)}
      </div>
      {hits ? <div className="tile-row">{hits.length ? hits.map(card) : <p>No tile fits “{q}”.</p>}</div> : <>
        {last.length > 0 && <details className="tile-group" open><summary>Last used</summary><div className="tile-row">{last.map(card)}</div></details>}
        {groups.filter((g) => open.includes(g)).map((g) => <section key={g} className="tile-group"><button type="button" className="tile-group-title" onClick={() => toggle(g, false)}>▾ {g}</button><div className="tile-row">{palette.filter((t) => (t.group ?? 'Other') === g).map(card)}</div></section>)}
        {!open.length && <p className="text-xs text-marble-400">Open a category above.</p>}
      </>}
    </div>
  );
}
