/**
 * APEX 3.6 – the first shelf of the scene editor: what happens here × in which land × in which colours and light × on
 * which relief. Everything combines with everything, and every choice can be changed later without losing the rest.
 */
import { useMemo, useState } from 'react';
import { CRAFTS, craftOf, rollColours } from '../campaign/crafts';
import { BIOMES, LANDS, biomeOfMap, type BiomeDef } from '../campaign/biomes';
import { PRESETS, RELIEF_STYLES, type HexPreset, type ReliefStyle, type TileSet } from '../campaign/hexScene';
import type { SceneMap } from '../campaign/maps';
import { MOODS, PALETTE_PRESETS, paletteKey, type SceneMood } from '../campaign/palette';
import { SITUATIONS } from '../campaign/situations';

const LAND_NAME: Record<string, string> = { hell: 'Hell', sky: 'Open sky', sea: 'Under the sea', ember: 'Fire', shadow: 'Shadow', fey: 'Fey', heaven: 'Heaven', redrock: 'Red rock', underdark: 'Underdark' };
const nice = (s: string) => LAND_NAME[s] ?? s[0].toUpperCase() + s.slice(1);
export type ScenePage = 'land' | 'what' | 'light' | 'relief';

export interface SceneShelfProps {
  page: ScenePage; go: (p: 'land' | 'what' | 'who') => void;
  map: SceneMap; set: TileSet; busy: boolean; player?: boolean;
  biome: string; onBiome: (id: string) => void;
  onSituation: (id: string) => void; onLayout: (id: HexPreset) => void; again: (() => void) | null;
  preset: string; situation: string | null; seed: number; setSeed: (n: number) => void;
  people: boolean; setPeople: (v: boolean) => void; animals: boolean; setAnimals: (v: boolean) => void;
  change: (p: Partial<SceneMap>) => void;
  relief: ReliefStyle; setRelief: (r: ReliefStyle) => void; strength: number; setStrength: (n: number) => void; onRelief: () => void; onSmooth: (() => void) | null;
}

function BiomeChip({ b, on, now, onClick, disabled }: { b: BiomeDef; on: boolean; now: boolean; onClick: () => void; disabled: boolean }) {
  return <button type="button" role="radio" aria-checked={on} disabled={disabled} className={`biome-chip ${now ? 'is-now' : ''}`} onClick={onClick} data-testid={`biome-${b.id}`} title={now ? `${b.label} – the map stands here now` : `Move the map to: ${b.label}`} style={{ '--b0': b.look[0], '--b1': b.look[1] } as React.CSSProperties}><i aria-hidden>{b.icon}</i>{b.label}</button>;
}

export function SceneShelf(p: SceneShelfProps) {
  const page = p.page, [q, setQ] = useState('');
  const now = useMemo(() => (p.map.hex ? biomeOfMap(p.map.hex) : null), [p.map.hex]), battle = p.set === 'battle';
  const term = q.trim().toLowerCase(), pal = p.map.palette;
  const layouts = PRESETS[p.set].filter((x) => x.label.toLowerCase().includes(term)), families = [...new Set(layouts.map((x) => (x.label.includes(' · ') ? x.label.split(' · ')[0] : 'Classic')))];
  const here = BIOMES.find((b) => b.id === (p.biome || now)), roll = () => Math.floor(Math.random() * 1e6);
  return (
    <div className="shelf-page scene-shelf" data-testid="scene-shelf">
      {battle && page === 'land' && (
        <div className="biome-bar" role="radiogroup" aria-label="Biome">
          <span className="biome-title">Biome <small>click = move this map there</small></span>
          {(['World', 'Below', 'Planes'] as const).map((f) => <span key={f} className="biome-family"><b>{f}</b>{BIOMES.filter((b) => b.family === f).map((b) => <BiomeChip key={b.id} b={b} on={p.biome === b.id} now={now === b.id} disabled={p.busy} onClick={() => p.onBiome(b.id)} />)}</span>)}
          <button type="button" className="btn btn-ghost px-2 py-0.5" aria-pressed={!p.biome} onClick={() => p.onBiome('')} title="New maps come in the land they were designed for">as designed</button>
        </div>
      )}
      {(page === 'land' || page === 'what') && <div className="scene-pages">
        {battle && page === 'what' && <span className="text-sm text-marble-300">In: <b className="text-gold-200">{here ? `${here.icon} ${here.label}` : 'the land as designed'}</b> <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => p.go('land')}>← another land</button></span>}
        <span className="scene-seed">
          {p.again && <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.busy} onClick={p.again} data-testid="scene-again" title="The same thing, arranged differently">🎲 Another one</button>}
          <label>Seed <input type="number" min="0" max="4294967295" value={p.seed} onChange={(e) => p.setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))} /></label>
          {battle && !p.player && <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => p.go(page === 'land' ? 'what' : 'who')} data-testid="scene-next">{page === 'land' ? 'What happens here →' : 'Who is there →'}</button>}
        </span>
      </div>}
      {battle && page === 'what' && (
        <>
          <div className="shelf-options">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search situations…" aria-label="Search situations" />
            {!p.player && <label className="editor-check"><input type="checkbox" checked={p.people} onChange={(e) => p.setPeople(e.target.checked)} /> With the creatures (hidden)</label>}
            <span className="text-marble-500">Builds the whole map in the chosen biome and puts the arrival where the party comes from. Undo takes it back.</span>
          </div>
          {[...new Set(SITUATIONS.map((s) => s.family))].map((f) => { const l = SITUATIONS.filter((s) => s.family === f && `${s.label} ${s.note}`.toLowerCase().includes(term)); return l.length ? <section key={f} className="tile-group"><h4>{f}</h4><div className="card-row">{l.map((s) => <button key={s.id} type="button" role="radio" aria-checked={p.situation === s.id} disabled={p.busy} className="situation-card" onClick={() => p.onSituation(s.id)} data-testid={`situation-${s.id}`}><i aria-hidden>{s.icon}</i><span><b>{s.label}</b><small>{s.note}</small></span></button>)}</div></section> : null; })}
        </>
      )}
      {page === 'land' && (
        <>
          <div className="shelf-options">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search landscapes…" aria-label="Search landscapes" />
            {battle && <label className="editor-check"><input type="checkbox" checked={p.animals} onChange={(e) => p.setAnimals(e.target.checked)} /> With its animals</label>}
            <span className="text-marble-500">{battle ? p.biome ? `New maps are moved to: ${BIOMES.find((b) => b.id === p.biome)?.label}.` : 'New maps come in the land they were designed for.' : 'Click to generate.'}</span>
          </div>
          {families.map((f) => <section key={f} className="tile-group"><h4>{f}</h4><div className="card-row">{layouts.filter((x) => (x.label.includes(' · ') ? x.label.split(' · ')[0] : 'Classic') === f).map((x) => <button key={x.id} type="button" role="radio" aria-checked={!p.situation && p.preset === x.id} disabled={p.busy} className="theme-card" onClick={() => p.onLayout(x.id)} data-testid={`layout-${x.id}`}><b>{x.label.split(' · ').pop()}</b></button>)}</div></section>)}
        </>
      )}
      {page === 'light' && (
        <div data-testid="colour-scheme">
          {battle && <section className="tile-group" data-testid="crafts"><h4>What people build with <small>houses, furniture, floors, tents</small></h4><div className="card-row" role="radiogroup" aria-label="Building material">
            <button type="button" role="radio" aria-checked={!p.map.craft} disabled={p.busy} className="theme-card" onClick={() => p.change({ craft: undefined })}><b>Oak, stone and tile</b></button>
            {craftOf(here?.id) && <button type="button" role="radio" aria-checked={paletteKey(p.map.craft) === paletteKey(craftOf(here?.id))} disabled={p.busy} className="theme-card" data-testid="craft-local" onClick={() => p.change({ craft: craftOf(here?.id) })}><b>Of this land ({here?.label})</b></button>}
            <button type="button" disabled={p.busy} className="theme-card" data-testid="craft-roll" onClick={() => p.change({ craft: rollColours(roll(), 0.8) })}><b>🎲 Roll colours</b></button>
            {CRAFTS.map((x) => <button key={x.id} type="button" role="radio" aria-checked={paletteKey(x.palette) === paletteKey(p.map.craft)} disabled={p.busy} className="theme-card" data-testid={`craft-${x.id}`} onClick={() => p.change({ craft: x.palette })}><span className="palette-dots" aria-hidden>{x.palette.colors.map((c) => <i key={c} style={{ background: c }} />)}</span><b>{x.label}</b></button>)}
          </div>{p.map.craft && <div className="shelf-options">{p.map.craft.colors.map((c, i) => <input key={i} type="color" aria-label={`Material colour ${i + 1}`} value={c} onChange={(e) => p.change({ craft: { ...p.map.craft!, colors: p.map.craft!.colors.map((x, j) => (j === i ? e.target.value : x)) } })} />)}<label className="editor-check">Strength · {Math.round(p.map.craft.strength * 100)}% <input type="range" min="0" max="100" value={Math.round(p.map.craft.strength * 100)} onChange={(e) => p.change({ craft: { ...p.map.craft!, strength: Number(e.target.value) / 100 } })} /></label></div>}</section>}
          <section className="tile-group"><h4>Colours of the whole map</h4><div className="card-row" role="radiogroup" aria-label="Colour scheme">
            <button type="button" role="radio" aria-checked={!pal} disabled={p.busy} className="theme-card" onClick={() => p.change({ palette: undefined })}><b>Original colours</b></button>
            <button type="button" disabled={p.busy} className="theme-card" data-testid="palette-roll" onClick={() => p.change({ palette: rollColours(roll(), 0.5) })}><b>🎲 Roll colours</b></button>
            {PALETTE_PRESETS.map((x) => <button key={x.id} type="button" role="radio" aria-checked={paletteKey(x.palette) === paletteKey(pal)} disabled={p.busy} className="theme-card" data-testid={`palette-${x.id}`} onClick={() => p.change({ palette: x.palette })}><span className="palette-dots" aria-hidden>{x.palette.colors.map((c) => <i key={c} style={{ background: c }} />)}</span><b>{x.label}</b></button>)}
          </div></section>
          <div className="shelf-options">
            <span>Own colours</span>
            {(pal?.colors ?? []).map((c, i) => <span key={i} className="inline-flex items-center gap-0.5"><input type="color" aria-label={`Scheme colour ${i + 1}`} value={c} onChange={(e) => p.change({ palette: { ...pal!, colors: pal!.colors.map((x, j) => (j === i ? e.target.value : x)) } })} />{pal!.colors.length > 2 && <button type="button" className="ws-icon" aria-label={`Remove colour ${i + 1}`} onClick={() => p.change({ palette: { ...pal!, colors: pal!.colors.filter((_, j) => j !== i) } })}>×</button>}</span>)}
            <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.busy || (pal?.colors.length ?? 0) >= 6} onClick={() => p.change({ palette: { colors: [...(pal?.colors ?? ['#3a2a1a']), '#d8b060'], strength: pal?.strength ?? 0.6 } })}>+ Colour</button>
            {pal && <label className="editor-check">Strength · {Math.round(pal.strength * 100)}% <input type="range" min="0" max="100" value={Math.round(pal.strength * 100)} onChange={(e) => p.change({ palette: { ...pal, strength: Number(e.target.value) / 100 } })} /></label>}
          </div>
          {battle && <>
            <section className="tile-group"><h4>Light</h4><div className="card-row" role="radiogroup" aria-label="3D mood" data-testid="mood-select"><button type="button" role="radio" aria-checked={!p.map.mood} className="theme-card" disabled={p.busy} onClick={() => p.change({ mood: undefined })}><b>Follows the time of day</b></button>{MOODS.map((m) => <button key={m.id} type="button" role="radio" aria-checked={p.map.mood === m.id} disabled={p.busy} className="theme-card" data-testid={`mood-${m.id}`} onClick={() => p.change({ mood: m.id as SceneMood })}><b>{m.label}</b></button>)}</div></section>
            <div className="shelf-options"><label className="editor-check">Horizon and sky <select value={p.map.land ?? ''} disabled={p.busy} data-testid="land-select" onChange={(e) => p.change({ land: (e.target.value || undefined) as SceneMap['land'] })}><option value="">fits the tiles</option>{LANDS.map((l) => <option key={l} value={l}>{nice(l)}</option>)}</select></label><span className="text-marble-500">What lies around the map – also for buildings that should stand in hell or under the sea.</span></div>
          </>}
        </div>
      )}
      {battle && page === 'relief' && (
        <div data-testid="relief-panel">
          <section className="tile-group"><h4>Shape of the land</h4><div className="card-row" role="radiogroup" aria-label="Relief" data-testid="relief-style">{RELIEF_STYLES.map((r) => <button key={r.id} type="button" role="radio" aria-checked={p.relief === r.id} className="theme-card" disabled={p.busy} onClick={() => p.setRelief(r.id)}><b>{r.label}</b></button>)}</div></section>
          <div className="shelf-options">
            <label className="editor-check">Strength · {p.strength} <input type="range" min={1} max={5} value={p.strength} onChange={(e) => p.setStrength(Number(e.target.value))} /></label>
            <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.busy} onClick={p.onRelief} data-testid="apply-relief">Apply</button>
            {p.onSmooth && <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.busy} onClick={p.onSmooth} title="Turns 5-ft stairs into gentle ramps of 1-ft steps">Smooth slopes</button>}
            <span className="text-marble-500">Water settles in the hollows, houses stay level, slopes stay walkable (terraces and crags make cliffs).</span>
          </div>
        </div>
      )}
    </div>
  );
}
