/**
 * Scenes → editor for battle and region maps. Same hex engine as the Arena (HexSceneMap): paint
 * terrain with a brush, generate terrain with the Arena generator, or import a picture/PDF that is
 * sampled into hex terrain. Markers (spawn, locations, labels) sit on hex centres.
 */
import { lazy, Suspense, useContext, useMemo, useState } from 'react';
import { GroupsContext } from './groupsContext';
import { FAUNA, faunaNodes, faunaOf } from '../game/fauna';
import { allGroups, composeSpawns, singleGroup, groupSize, groupXp, LAYOUT_GROUPS, type EnemyGroup } from '../game/groups';
import type { MapNode, SceneMap } from '../campaign/maps';
import {
  PRESETS,
  TILESETS,
  convertToBattleTiles,
  decodeTiles,
  tileDef,
  generateBattleScene,
  tileSetOf,
  type TileId,
  MAX_HEX_RADIUS,
  MIN_HEX_RADIUS,
  generateHexScene,
  hexAt,
  hexCentre,
  neighbourKeys,
  paintHexes,
  setHeights,
  MAX_LEVEL,
  passable,
  replaceTerrain,
  resizeHexScene,
  sampleImageToHex,
  type HexPreset,
  applyRelief, smoothHeights,
  RELIEF_STYLES,
  type ReliefStyle,
} from '../campaign/hexScene';
import { HistoryButtons, type EditHistory } from '../state/editHistory';
import { smartPaint } from '../campaign/smartTiles';
import { loadPictureForSampling } from '../campaign/pictureSampling';
import { ORIGIN, hexKey, hexesInRange, parseKey, type HexKey } from '../game/hex';
import type { SceneDefinition } from '../server/scenes';
import { HexSceneMap } from './map/HexSceneMap';
import { FILL_THEMES, fillMap, fillTheme, roomAt, type FillTheme } from '../campaign/fill';
import { STRUCTURES, encloseArea, placeStructure, planStructure, structure, type Structure } from '../campaign/structures';
import { MovablePanel } from './MovablePanel';
import { TileShelf, TilePicture } from './TileShelf';
import { MOODS, PALETTE_PRESETS, paletteKey, type SceneMood } from '../campaign/palette';

const HexScene3D = lazy(() => import('./map/HexScene3D'));

type Tool = 'brush' | 'height' | 'house' | 'fill' | 'select' | 'spawn' | 'location' | 'label' | 'light' | 'enemies' | 'fauna';
/** The shelves of the library under the map. */
type Shelf = 'tiles' | 'houses' | 'fill' | 'height' | 'enemies' | 'fauna' | 'markers';
const SHELF: Record<Shelf, { label: string; tool: Tool; hint: string }> = {
  tiles: { label: '🧱 Tiles', tool: 'brush', hint: 'Pick a tile and paint it on the map.' }, houses: { label: '🏠 Buildings', tool: 'house', hint: 'Pick a building, turn it and click where it stands.' },
  fill: { label: '🪄 Fill an area', tool: 'fill', hint: 'Click a room – or mark an area first – and it gets furnished.' }, height: { label: '⛰ Height', tool: 'height', hint: 'Raise and lower the ground.' },
  enemies: { label: '⚔ Creatures', tool: 'enemies', hint: 'Groups and single creatures, hidden until you let them appear.' }, fauna: { label: '🐾 Animals', tool: 'fauna', hint: 'Peaceful animals for the background.' }, markers: { label: '📍 Markers', tool: 'select', hint: 'Arrival, places, labels and lights.' },
};

export function HexSceneEditor({
  scene,
  map,
  change,
  busy,
  setMessage,
  player = false,
  history,
  actions,
}: {
  scene: SceneDefinition;
  map: SceneMap;
  change: (patch: Partial<SceneMap> | SceneMap, replace?: boolean) => void;
  busy: boolean;
  setMessage: (m: string) => void;
  /** APEX 2.12 – a player shaping their hideout: no enemy groups, no spawn moving. */
  player?: boolean;
  /** APEX 3.0 – undo / redo of the draft. */
  history: EditHistory;
  /** APEX 3.3 – save and publish, at the right end of the top bar. */
  actions?: React.ReactNode;
}) {
  const [tool, setTool] = useState<Tool>('brush');
  const [shelf, setShelf] = useState<Shelf>('tiles');
  // APEX 3.3 – buildings and furnished areas
  const [house, setHouse] = useState('cottage'), [turn, setTurn] = useState(0), [people, setPeople] = useState(true);
  const [themeId, setThemeId] = useState('witch'), [density, setDensity] = useState(1), [lay, setLay] = useState(true), [variant, setVariant] = useState(1);
  const [marking, setMarking] = useState(false), [marked, setMarked] = useState<Set<HexKey>>(() => new Set()), [round, setRound] = useState('');
  const [enemyQ, setEnemyQ] = useState(''), [howMany, setHowMany] = useState(1);
  // APEX 2.2 – the editor's 3D view (remembered per device): see heights, structures and markers while painting
  const [view3d, setView3dState] = useState(() => { try { return localStorage.getItem('apex.editor3d') !== '0'; } catch { return true; } });
  const setView3d = (v: boolean) => { setView3dState(v); try { localStorage.setItem('apex.editor3d', v ? '1' : '0'); } catch { /* private mode */ } };
  const set = tileSetOf(map.hex);
  const battleScene = scene.category === 'battle';
  const [terrain, setTerrain] = useState<TileId>(set === 'battle' ? 'wall' : 'forest');
  const [brush, setBrush] = useState<0 | 1 | 2>(0);
  const [level, setLevel] = useState(2);
  const [selected, setSelected] = useState<string | null>(null);
  const [preset, setPreset] = useState<HexPreset>('forest');
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 100000));
  const [importRadius, setImportRadius] = useState(map.hex?.radius ?? 10);
  const [crop, setCrop] = useState(true);
  // APEX 3.0 – tiles react to their neighbours while painting (path + wall = door …)
  const [smart, setSmart] = useState(true);
  const [importing, setImporting] = useState(false);
  const current = map.nodes.find((n) => n.id === selected);
  // APEX 2.1 – enemy groups: drag a group onto the map (or pick one and click a hex) to place a hidden spawn marker
  const groupsCtx = useContext(GroupsContext);
  const groups = allGroups(groupsCtx.custom);
  const [groupId, setGroupId] = useState<string>(groups[0]?.id ?? '');
  const [composeCount, setComposeCount] = useState(2);
  const [withFauna, setWithFauna] = useState(true);
  const [species, setSpecies] = useState('sheep');
  const [faunaCount, setFaunaCount] = useState(4);
  // APEX 2.3 – relief: hills, terraces, valleys … for any battle map
  const [relief, setRelief] = useState<ReliefStyle>('hills');
  const [reliefStrength, setReliefStrength] = useState(2);
  const membersText = (gr: EnemyGroup) => gr.members.map((m) => `${m.count > 1 ? `${m.count}× ` : ''}${groupsCtx.blocks.find((b) => b.id === m.templateId)?.name ?? m.templateId}`).join(', ');
  function placeGroup(gid: string, at: { x: number; y: number }) {
    const gr = groups.find((x) => x.id === gid) ?? singleGroup(gid, groupsCtx.blocks, howMany);
    if (!gr) return;
    const n: MapNode = { id: crypto.randomUUID(), ...at, label: gr.name, kind: 'enemies', group: gr.id, ...(gr.id.startsWith('one-') && howMany > 1 ? { count: howMany } : {}), visible: false, width: 50, height: 50, description: gr.note ?? '', targetScene: null };
    change({ nodes: [...map.nodes, n] });
    setSelected(n.id);
    setMessage(`${gr.name} placed (${groupSize(gr)} creatures). Players don't see the marker; spawn the group during the game from the battle tools.`);
  }
  function composeGroups() {
    const fitting = (LAYOUT_GROUPS[preset] ?? []).map((id) => groups.find((x) => x.id === id)).filter((x): x is EnemyGroup => !!x);
    const pool = fitting.length ? fitting : groups;
    const pick: EnemyGroup[] = [];
    for (let i = 0; i < composeCount; i++) pick.push(pool[(seed + i * 7) % pool.length]);
    const spots = composeSpawns(map, pick, seed);
    change({ nodes: [...map.nodes.filter((n) => n.kind !== 'enemies'), ...spots.map((sp) => ({ id: crypto.randomUUID(), x: sp.x, y: sp.y, label: sp.group.name, kind: 'enemies' as const, group: sp.group.id, visible: false, width: 50, height: 50, description: sp.group.note ?? '', targetScene: null }))] });
    setMessage(`Placed ${spots.map((s) => s.group.name).join(' and ')} for this layout (seed ${seed}). Earlier enemy markers were replaced.`);
  }
  const radius = map.hex?.radius ?? 8;

  const brushAt = (key: HexKey) => (brush === 2 ? hexesInRange(parseKey(key), 2).map(hexKey) : brush ? [key, ...neighbourKeys(key)] : [key]);
  const theme = fillTheme(themeId) ?? FILL_THEMES[0], building = structure(house) ?? STRUCTURES[0], tilesNow = useMemo(() => (map.hex ? decodeTiles(map.hex) : new Map<HexKey, { id: string; cost: number | null }>()), [map.hex]);
  const footprint = useMemo(() => [...planStructure(building, turn, 1).keys()].map(parseKey), [building, turn]);
  /** Who lives here: a hidden marker in the middle of a building or a filled area. */
  const inhabit = (hex: SceneMap['hex'], keys: HexKey[], group: string | undefined): MapNode[] => {
    const gr = people && !player && battleScene ? groups.find((x) => x.id === group) : undefined; if (!gr || !hex) return [];
    const t = decodeTiles(hex), free = keys.filter((k) => t.get(k)?.cost === 1), mid = keys.map(parseKey).reduce((a, h) => ({ q: a.q + h.q / keys.length, r: a.r + h.r / keys.length }), { q: 0, r: 0 });
    const at = free.sort((a, b) => { const d = (k: HexKey) => { const h = parseKey(k); return Math.abs(h.q - mid.q) + Math.abs(h.r - mid.r) + Math.abs(h.q + h.r - mid.q - mid.r); }; return d(a) - d(b); })[0]; if (!at) return [];
    return [{ id: crypto.randomUUID(), ...hexCentre(map, parseKey(at)), label: gr.name, kind: 'enemies', group: gr.id, visible: false, width: 50, height: 50, description: gr.note ?? '', targetScene: null }];
  };
  function build(key: HexKey) {
    if (!map.hex) return;
    const r = placeStructure(map.hex, building, key, turn, variant), guests = inhabit(r.hex, r.keys, building.group); if (!r.keys.length) return;
    const taken = new Set(r.keys); change({ hex: r.hex, nodes: [...map.nodes.filter((n) => n.kind === 'spawn' || !taken.has(hexKey(hexAt(map, n)))), ...guests] }); setVariant((v) => v + 1);
    setMessage(`${building.label} built${guests.length ? ` with ${guests[0].label.toLowerCase()} inside (hidden from players)` : ''}. Undo takes it back; the next one is furnished differently.`);
  }
  function furnish(area: HexKey[], th: FillTheme = theme) {
    if (!map.hex || !area.length) return;
    let hex = map.hex, inside = area; if (round && marked.size) { hex = encloseArea(hex, area, round); const t = decodeTiles(hex); inside = area.filter((k) => t.get(k)!.id !== round && !/door/.test(t.get(k)!.id)); }
    hex = fillMap(hex, inside, th, { seed: variant, density, floor: lay }); const guests = inhabit(hex, inside, th.group), taken = new Set(area);
    change({ hex, nodes: [...map.nodes.filter((n) => n.kind !== 'enemies' || !taken.has(hexKey(hexAt(map, n)))), ...guests] }); setVariant((v) => v + 1);
    setMessage(`${area.length} hexes are now ${/^[aeiou]/i.test(th.label) ? 'an' : 'a'} ${th.label.toLowerCase()}${guests.length ? ` – with ${guests[0].label.toLowerCase()} (hidden)` : ''}. Click again for another arrangement.`);
  }

  function paint(key: HexKey) {
    if (!map.hex) return;
    if (tool === 'house') return build(key);
    if (tool === 'fill') { if (marking) { setMarked((o) => new Set([...o, ...brushAt(key).filter((k) => tilesNow.has(k))])); return; } furnish(marked.has(key) ? [...marked] : roomAt(tilesNow, key)); return; }
    const keys = brushAt(key);
    if (tool === 'height') {
      // APEX 1.8: ground height in 5-ft levels (one level = a step, two or more = a cliff)
      const next = setHeights(map.hex, keys, () => level);
      if (next.heights !== map.hex.heights) change({ hex: next });
      return;
    }
    const next = smart ? smartPaint(map.hex, keys, terrain) : paintHexes(map.hex, keys, terrain);
    if (next.terrain !== map.hex.terrain || next.heights !== map.hex.heights) change({ hex: next });
  }
  function nodeChange(patch: Partial<MapNode>) {
    change({ nodes: map.nodes.map((n) => (n.id === selected ? { ...n, ...patch } : n)) });
  }
  function clickHex(key: HexKey) {
    const at = map.nodes.find((n) => hexKey(hexAt(map, n)) === key);
    if (tool === 'select') return setSelected(at?.id ?? null);
    if (tool === 'brush' || tool === 'height' || tool === 'house' || tool === 'fill') return;
    if (!passable(map, parseKey(key)) && tool !== 'label' && tool !== 'light') return setMessage(`Impassable hexes cannot hold a ${tool}. Paint passable terrain first.`);
    const p = hexCentre(map, parseKey(key));
    if (tool === 'enemies') return placeGroup(groupId, p);
    if (tool === 'fauna') {
      const f = faunaOf(species);
      const n: MapNode = { id: crypto.randomUUID(), ...p, label: f?.label ?? species, kind: 'fauna', species, count: faunaCount, visible: true, width: 50, height: 50, description: '', targetScene: null };
      change({ nodes: [...map.nodes, n] });
      setSelected(n.id);
      return setMessage(`${faunaCount} × ${f?.label.toLowerCase() ?? species} placed. They graze, hop or circle in 3D and shy away from figures – purely decoration.`);
    }
    if (tool === 'spawn') {
      const spawn = map.nodes.find((n) => n.kind === 'spawn');
      if (spawn) {
        change({ nodes: map.nodes.map((n) => (n.id === spawn.id ? { ...n, ...p } : n)) });
        setSelected(spawn.id);
        return setMessage('Spawn moved. Players arrive here when they are sent to this scene.');
      }
    }
    const n: MapNode = { id: crypto.randomUUID(), ...p, label: tool === 'spawn' ? 'Arrival' : tool === 'location' ? 'New location' : tool === 'light' ? 'Torch' : 'Label', kind: tool, visible: tool !== 'spawn', width: 50, height: 50, description: '', targetScene: null, ...(tool === 'light' ? { lightFt: 30 } : {}) };
    change({ nodes: [...map.nodes, n] });
    setSelected(n.id);
    setTool('select');
  }
  function generate() {
    const next = replaceTerrain(map, set === 'battle' ? generateBattleScene(preset, radius, seed) : generateHexScene(preset, radius, seed));
    // APEX 2.3 – living biomes: the layout's animals replace earlier animal markers
    const fauna = set === 'battle' && withFauna ? faunaNodes(next, preset, seed) : [];
    change(set === 'battle' && withFauna ? { ...next, nodes: [...next.nodes.filter((n) => n.kind !== 'fauna'), ...fauna] } : next, true);
    setMessage(`Generated “${PRESETS[set].find((p) => p.id === preset)?.label}” with seed ${seed}${fauna.length ? ` and ${fauna.map((f) => `${f.count} ${f.label.toLowerCase()}`).join(', ')}` : ''}. Markers were kept. Save the draft to keep it.`);
  }
  async function importPicture(file?: File) {
    if (!file) return;
    setImporting(true);
    setMessage('Reading the picture…');
    try {
      const picture = await loadPictureForSampling(file);
      const data = sampleImageToHex(picture.pixels, picture.width, picture.height, importRadius, crop, set);
        change(replaceTerrain(map, data), true);
      setMessage(`${file.name} was sampled into ${data.terrain.replace(/\./g, '').length} hexes (radius ${data.radius}). Colours are matched to the nearest ${set === 'battle' ? '5-ft tile' : 'Arena terrain'} – paint corrections with the brush, then save.`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  }

  const shelves = (Object.keys(SHELF) as Shelf[]).filter((x) => (set === 'battle' || x === 'tiles' || x === 'markers') && !(player && x === 'enemies'));
  const go = (x: Shelf) => { setShelf(x); setTool(SHELF[x].tool); setMarking(false); };
  const paints = tool === 'brush' || tool === 'height' || (tool === 'fill' && marking), acts = tool === 'house' || tool === 'fill';
  /** What the next click would touch. */
  const preview = (point: { x: number; y: number }): HexKey[] => {
    const h = hexAt(map, point), k = hexKey(h); if (tool === 'house') return footprint.map((f) => hexKey({ q: f.q + h.q, r: f.r + h.r })).filter((x) => tilesNow.has(x));
    if (tool === 'fill' && !marking) return marked.has(k) ? [...marked] : roomAt(tilesNow, k); return brushAt(k).filter((x) => tilesNow.has(x));
  };
  const lit = tool === 'fill' && marked.size ? new Map([...marked].map((k) => [k, { cost: 0 }])) : null;
  const creatures = groupsCtx.blocks.filter((b) => `${b.name} ${b.type} ${b.cr}`.toLowerCase().includes(enemyQ.trim().toLowerCase()));
  const brushes = <span className="brush-sizes" role="radiogroup" aria-label="Brush size">{([0, 1, 2] as const).map((b) => <button key={b} type="button" role="radio" aria-checked={brush === b} onClick={() => setBrush(b)} title={['One hex', 'Seven hexes', 'Nineteen hexes'][b]}>{['•', '⬢', '⬣'][b]}</button>)}</span>;
  return (
    <>
    {battleScene && set !== 'battle' && (
      <div role="note" className="scene-legacy-banner">
        <strong>Overview-scale terrain.</strong> This battle map still uses the Arena's overview tiles (mountains, forests). Battle maps now use 5-ft tiles – walls, single trees, boulders, floors – where line of sight matters.
        <div className="journal-toolbar">
          <button type="button" className="btn btn-gold" disabled={busy} onClick={() => (change(convertToBattleTiles(map, seed), true), setTerrain('wall'), setMessage('Converted to 5-ft battle tiles: mountains became walls, forests single trees and undergrowth. Check, then save.'))}>
            Convert to 5-ft battle tiles
          </button>
        </div>
      </div>
    )}
    <div className="editor-stage" data-testid="editor-stage">
      <div className="editor-top" role="toolbar" aria-label="Hex map tools">
        <HistoryButtons history={history} disabled={busy} />
        <label className="editor-radius" title={`${3 * radius * (radius + 1) + 1} hexes · 1 hex = ${map.unitsPerCell} ${map.unit}`}>Map radius <button type="button" disabled={busy || radius <= MIN_HEX_RADIUS} aria-label="Smaller map" onClick={() => change(resizeHexScene(map, radius - 1), true)}>−</button><input type="range" disabled={busy} min={MIN_HEX_RADIUS} max={MAX_HEX_RADIUS} value={radius} aria-label="Hex radius" onChange={(e) => change(resizeHexScene(map, Number(e.target.value)), true)} data-testid="editor-radius" /><button type="button" disabled={busy || radius >= MAX_HEX_RADIUS} aria-label="Larger map" onClick={() => change(resizeHexScene(map, radius + 1), true)}>+</button><b>{radius}</b></label>
        {(paints || tool === 'fill') && brushes}
        {tool === 'brush' && <span className="editor-chosen"><TilePicture tile={tileDef(set, terrain) ?? TILESETS[set][0]} set={set} size={30} />{tileDef(set, terrain)?.label}</span>}
        {tool === 'brush' && set === 'battle' && <label className="editor-check" title="A path through a wall becomes a door, over water a bridge, up a hill a ramp; a wall across a path leaves a door"><input type="checkbox" checked={smart} onChange={(e) => setSmart(e.target.checked)} data-testid="smart-brush" /> Smart neighbours</label>}
        {set === 'battle' && <button type="button" className="editor-view" aria-pressed={view3d} onClick={() => setView3d(!view3d)} data-testid="editor-toggle-3d" title={view3d ? 'Back to the flat map' : '3D view'}>{view3d ? '🗺 2D' : '🧊 3D'}</button>}
        {actions && <span className="editor-actions">{actions}</span>}
      </div>
      <div className="editor-map">
          {view3d && set === 'battle' ? (
            <Suspense fallback={<p className="p-4 text-sm text-marble-400">Loading 3D…</p>}>
              <HexScene3D map={map} label={`${scene.name} editor`} gm phase="day" paintDrag={paints} reach={lit} areaAt={paints || acts ? preview : null} onHexClick={busy ? undefined : (k) => (paints || acts ? paint(k) : clickHex(k))} />
            </Suspense>
          ) : (
            <HexSceneMap map={map} label={`${scene.name} editor`} gm selectedHex={current ? hexKey(hexAt(map, current)) : null} reach={lit as never} areaAt={paints || acts ? preview : null} onDropHex={battleScene && !busy ? (_k, p, data) => placeGroup(data, p) : undefined} onPaint={paints && !busy ? paint : undefined} onHexClick={!paints && !busy ? (k) => (acts ? paint(k) : clickHex(k)) : undefined} />
          )}
          <p className="editor-hint">{SHELF[shelf].hint}{view3d && set === 'battle' ? paints ? ' Left button paints, right button moves the map, middle button turns it.' : ' Drag moves the map, middle button turns it, wheel zooms.' : ''}</p>
      </div>
      <MovablePanel id="library" title="Library" start={{ dock: 'bottom', h: 260 }} extra={<span className="shelf-tabs" role="tablist" aria-label="Library shelves">{shelves.map((x) => <button key={x} type="button" role="tab" aria-selected={shelf === x} disabled={busy} onClick={() => go(x)} data-testid={`shelf-${x}`}>{SHELF[x].label}</button>)}</span>}>
        {shelf === 'tiles' && <TileShelf set={set} value={terrain} onPick={(id) => { setTerrain(id); setTool('brush'); }} />}
        {shelf === 'houses' && (
          <div className="shelf-page" data-testid="structure-library">
            <div className="shelf-options">
              <span>Turn <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setTurn((x) => (x + 5) % 6)} aria-label="Turn left">↺</button> <b className="tabular-nums">{turn * 60}°</b> <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setTurn((x) => (x + 1) % 6)} aria-label="Turn right">↻</button></span>
              {!player && battleScene && <label className="editor-check"><input type="checkbox" checked={people} onChange={(e) => setPeople(e.target.checked)} /> With the people who belong there</label>}
              <span className="text-marble-500">Every building comes furnished; all of it is made of ordinary tiles you can repaint.</span>
            </div>
            {[...new Set(STRUCTURES.map((x) => x.family))].map((f) => <section key={f} className="tile-group"><h4>{f}</h4><div className="card-row">{STRUCTURES.filter((x) => x.family === f).map((x: Structure) => <button key={x.id} type="button" role="radio" aria-checked={house === x.id} className="house-card" title={x.note} onClick={() => { setHouse(x.id); setTool('house'); }}><span className="house-pic" style={housePic(x.id)} aria-hidden /><b>{x.icon} {x.label}</b><small>{x.note}</small></button>)}</div></section>)}
          </div>
        )}
        {shelf === 'fill' && (
          <div className="shelf-page" data-testid="fill-library">
            <div className="shelf-options">
              <button type="button" className={`btn ${marking ? 'btn-gold' : 'btn-ghost'} px-2 py-0.5`} aria-pressed={marking} onClick={() => setMarking(!marking)} data-testid="mark-area">{marking ? '✓ Marking – paint over the map' : '✏ Mark an area'}</button>
              {marked.size > 0 && <><button type="button" className="btn btn-gold px-2 py-0.5" disabled={busy} onClick={() => { setMarking(false); furnish([...marked]); }} data-testid="fill-marked">Fill {marked.size} hexes with “{theme.label}”</button><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setMarked(new Set())}>Clear</button>
                <label className="editor-check">Wall around it <select value={round} onChange={(e) => setRound(e.target.value)}><option value="">none</option><option value="wall">stone</option><option value="timberwall">timber frame</option><option value="logwall">logs</option><option value="palisade">palisade</option><option value="fence">fence</option></select></label></>}
              <label className="editor-check">Furniture <input type="range" min={0.4} max={1.6} step={0.1} value={density} onChange={(e) => setDensity(Number(e.target.value))} aria-label="How much furniture" /></label>
              <label className="editor-check"><input type="checkbox" checked={lay} onChange={(e) => setLay(e.target.checked)} /> Lay the floor</label>
              {!player && battleScene && <label className="editor-check"><input type="checkbox" checked={people} onChange={(e) => setPeople(e.target.checked)} /> With creatures</label>}
            </div>
            {[...new Set(FILL_THEMES.map((x) => x.family))].map((f) => <section key={f} className="tile-group"><h4>{f}</h4><div className="card-row">{FILL_THEMES.filter((x) => x.family === f).map((x) => <button key={x.id} type="button" role="radio" aria-checked={themeId === x.id} className="theme-card" onClick={() => { setThemeId(x.id); setTool('fill'); }} title={[...new Set([...x.wall, ...x.mid])].map((i) => tileDef('battle', i)?.label).filter(Boolean).join(', ')}><span className="theme-pics" aria-hidden>{[...new Set([...x.mid, ...x.wall])].slice(0, 3).map((i) => { const d = tileDef('battle', i); return d ? <TilePicture key={i} tile={d} set="battle" size={38} /> : null; })}</span><b>{x.icon} {x.label}</b></button>)}</div></section>)}
          </div>
        )}
        {shelf === 'height' && (
          <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Height brush" data-testid="height-brush">
            <span className="text-marble-300">Ground height</span>
            <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setLevel((l) => Math.max(0, l - 1))} aria-label="Lower">−</button>
            <input type="range" min={0} max={MAX_LEVEL} value={level} onChange={(e) => setLevel(Number(e.target.value))} aria-label="Level" />
            <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setLevel((l) => Math.min(MAX_LEVEL, l + 1))} aria-label="Higher">+</button>
            <b className="tabular-nums text-gold-200">{level * 5} ft</b>
            {[0, 1, 2, 4, 6].map((l) => <button key={l} type="button" className="btn btn-ghost px-2 py-0.5" aria-pressed={level === l} onClick={() => setLevel(l)}>{l * 5} ft</button>)}
            {map.hex?.heights && <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => { if (map.hex) change({ hex: setHeights(map.hex, [...hexesInRange(ORIGIN, map.hex.radius)].map(hexKey), () => 0) }); }}>Flatten all</button>}
            <span className="text-marble-500">One level (5 ft) is a step – climbing up costs 5 ft extra. Two or more levels are a cliff walkers can't take.</span>
          </div>
        )}
        {shelf === 'fauna' && (
          <div className="shelf-page" data-testid="fauna-picker">
            <div className="shelf-options"><label className="editor-check">How many · {faunaCount} <input type="range" min={1} max={12} value={faunaCount} onChange={(e) => setFaunaCount(Number(e.target.value))} /></label><span className="text-marble-500">Click a hex. Players see them too; they never fight (use the creatures for that).</span></div>
            <div className="card-row">{FAUNA.map((f) => <button key={f.id} type="button" role="radio" aria-checked={species === f.id} className="theme-card" onClick={() => { setSpecies(f.id); setTool('fauna'); }}><b>{f.label}</b></button>)}</div>
          </div>
        )}
        {shelf === 'enemies' && (
          <div className="shelf-page" data-testid="group-picker">
            <div className="shelf-options"><input type="search" value={enemyQ} onChange={(e) => setEnemyQ(e.target.value)} placeholder="Search creatures and groups…" aria-label="Search creatures and groups" /><label className="editor-check">Single creatures · {howMany} <input type="range" min={1} max={12} value={howMany} onChange={(e) => setHowMany(Number(e.target.value))} aria-label="How many of a single creature" /></label><span className="text-marble-500">Pick one and click a hex, or drag a group onto the map. Hidden from players until you let them appear in the game.</span></div>
            <section className="tile-group"><h4>Groups</h4><div className="card-row" role="radiogroup" aria-label="Enemy groups">
              {groups.filter((gr) => `${gr.name} ${membersText(gr)}`.toLowerCase().includes(enemyQ.trim().toLowerCase())).map((gr) => (
                <button key={gr.id} type="button" role="radio" aria-checked={groupId === gr.id} draggable onDragStart={(e) => { e.dataTransfer.setData('text/apex-group', gr.id); e.dataTransfer.effectAllowed = 'copy'; setGroupId(gr.id); }} onClick={() => { setGroupId(gr.id); setTool('enemies'); }} className="group-card" title={gr.note} data-testid="group-card">
                  <span className="group-icon" style={{ background: gr.color }} aria-hidden>{gr.icon}</span><span className="min-w-0"><b>{gr.name}{gr.source === 'custom' ? ' ✦' : ''}</b><small>{membersText(gr)} · {groupXp(gr, groupsCtx.blocks)} XP</small></span>
                </button>
              ))}
            </div></section>
            <section className="tile-group"><h4>Single creatures</h4><div className="card-row">{creatures.slice(0, enemyQ ? 80 : 40).map((b) => <button key={b.id} type="button" role="radio" aria-checked={groupId === `one-${b.id}`} className="theme-card" onClick={() => { setGroupId(`one-${b.id}`); setTool('enemies'); }}><b>{b.name}</b><small>CR {b.cr} · {b.type}</small></button>)}{!enemyQ && creatures.length > 40 && <p className="text-xs text-marble-500">… {creatures.length - 40} more – use the search.</p>}</div></section>
          </div>
        )}
        {shelf === 'markers' && (
          <div className="shelf-page"><div className="shelf-options" role="radiogroup" aria-label="Markers">{([['select', '◎ Select'], ['spawn', '⇣ Arrival'], ['location', '◆ Place'], ['label', '✎ Label'], ['light', '🔥 Light']] as Array<[Tool, string]>).filter(([t]) => (t !== 'light' || set === 'battle') && !(player && t === 'spawn')).map(([t, l]) => <button key={t} type="button" role="radio" aria-checked={tool === t} className={`btn ${tool === t ? 'btn-gold' : 'btn-ghost'} px-2 py-0.5`} disabled={busy} onClick={() => setTool(t)}>{l}</button>)}<span className="text-marble-500">Pick one and click a hex. A selected marker shows its fields below.</span></div>
        <section className="scene-layer-panel" aria-label="Markers">
          <h3 className="panel-title">Markers · {map.nodes.length}</h3>
          {map.nodes.length ? (
            <ul>
              {map.nodes.map((n) => (
                <li key={n.id} className={selected === n.id ? 'is-selected' : ''}>
                  <button type="button" className="scene-layer-select" aria-pressed={selected === n.id} onClick={() => setSelected(n.id)}>
                    {n.kind === 'spawn' ? '⇣ ' : n.kind === 'label' ? '✎ ' : n.kind === 'light' ? '🔥 ' : n.kind === 'enemies' ? '⚔ ' : n.kind === 'fauna' ? '🐾 ' : '◆ '}
                    {n.label}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No markers yet. Use Spawn, Location or Label and click a hex.</p>
          )}
        </section>
        {current && (
          <fieldset disabled={busy}>
            <legend>Selected {current.kind}</legend>
            <label>
              Label <input maxLength={120} value={current.label} onChange={(e) => nodeChange({ label: e.target.value })} />
            </label>
            <label>
              Description <textarea maxLength={2000} value={current.description} onChange={(e) => nodeChange({ description: e.target.value })} />
            </label>
            {current.kind === 'light' && (
              <label>
                Light radius · {current.lightFt ?? 30} ft <input type="range" min="10" max="60" step="5" value={current.lightFt ?? 30} onChange={(e) => nodeChange({ lightFt: Number(e.target.value) })} />
              </label>
            )}
            {current.kind === 'enemies' && (
              <label>
                Group{' '}
                <select value={current.group ?? ''} onChange={(e) => { const gr = groups.find((x) => x.id === e.target.value); if (gr) nodeChange({ group: gr.id, label: gr.name }); }}>
                  {groups.map((gr) => <option key={gr.id} value={gr.id}>{gr.icon} {gr.name} ({groupSize(gr)})</option>)}
                </select>
              </label>
            )}
            {current.kind !== 'spawn' && current.kind !== 'enemies' && (
              <>
                <label>
                  <input type="checkbox" checked={current.visible} onChange={(e) => nodeChange({ visible: e.target.checked })} /> Revealed to players
                </label>
                <label>
                  <input type="checkbox" checked={current.discoverable ?? false} onChange={(e) => nodeChange({ discoverable: e.target.checked })} /> Discoverable during exploration
                </label>
              </>
            )}
            <label>
              Linked scene ID <input value={current.targetScene ?? ''} onChange={(e) => nodeChange({ targetScene: e.target.value || null })} />
            </label>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                change({ nodes: map.nodes.filter((n) => n.id !== selected) });
                setSelected(null);
              }}
            >
              Remove marker
            </button>
          </fieldset>
        )}
          </div>
        )}
      </MovablePanel>
      <MovablePanel id="scene" title="Scene" start={{ dock: 'right' }}>
        <div className="scene-editor-inspector" aria-label="Hex map settings">
        <fieldset disabled={busy || importing} className="scene-generator-panel">
          <legend>Generate terrain</legend>
          <label>
            Style{' '}
            <select value={preset} onChange={(e) => setPreset(e.target.value as HexPreset)}>
              {PRESETS[set].map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Seed <input type="number" min="0" max="4294967295" value={seed} onChange={(e) => setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
          </label>
          <div className="scene-editor-actions">
            {set === 'battle' && <label><input type="checkbox" checked={withFauna} onChange={(e) => setWithFauna(e.target.checked)} /> Add the layout's animals (sheep on the farm, crows in the graveyard …)</label>}
            <button type="button" className="btn btn-gold" onClick={generate}>
              Generate
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setSeed((s) => (s + 1) >>> 0)}>
              Next seed
            </button>
          </div>
        </fieldset>
        {set === 'battle' && (
          <fieldset disabled={busy} className="scene-generator-panel" data-testid="relief-panel">
            <legend>Relief (heights)</legend>
            <p>Hills, terraces, valleys and plateaus for this map. Water settles in the hollows, houses stay level, slopes stay walkable (terraces and crags make cliffs). Uses the generator's seed.</p>
            <label>
              Style{' '}
              <select value={relief} onChange={(e) => setRelief(e.target.value as ReliefStyle)} data-testid="relief-style">{RELIEF_STYLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
            </label>
            <label>
              Strength · {reliefStrength} <input type="range" min={1} max={5} value={reliefStrength} onChange={(e) => setReliefStrength(Number(e.target.value))} />
            </label>
            <button type="button" className="btn btn-ghost" onClick={() => { if (!map.hex) return; change({ hex: applyRelief(map.hex, relief, reliefStrength, seed) }); setMessage(relief === 'none' ? 'The map is flat again.' : `Relief “${RELIEF_STYLES.find((r) => r.id === relief)?.label}” applied (seed ${seed}). Undo restores the previous heights.`); }} data-testid="apply-relief">⛰ Apply relief</button>
            {map.hex?.heights && <button type="button" className="btn btn-ghost" title="Turns 5-ft stairs into gentle ramps of 1-ft steps; cliffs stay cliffs, water and houses stay level" onClick={() => { if (!map.hex) return; change({ hex: smoothHeights(map.hex) }); setMessage('Slopes smoothed in 1-ft steps. Undo restores the previous heights.'); }} data-testid="smooth-relief">〰 Smooth slopes (1-ft steps)</button>}
          </fieldset>
        )}
        {battleScene && set === 'battle' && !player && (
          <fieldset disabled={busy} className="scene-generator-panel" data-testid="group-composer">
            <legend>Enemy groups for this layout</legend>
            <p>Layout × colour scheme / mood × enemies: places fitting groups (e.g. a cultist cell in the market) far from the party spawn. Uses the generator's layout and seed.</p>
            <label>
              Groups · {composeCount} <input type="range" min={1} max={4} value={composeCount} onChange={(e) => setComposeCount(Number(e.target.value))} />
            </label>
            <button type="button" className="btn btn-ghost" onClick={composeGroups} data-testid="compose-groups">⚔ Place matching groups</button>
            {map.nodes.some((n) => n.kind === 'enemies') && <button type="button" className="btn btn-ghost" onClick={() => change({ nodes: map.nodes.filter((n) => n.kind !== 'enemies') })}>Remove all enemy markers</button>}
          </fieldset>
        )}
        <fieldset disabled={busy} className="scene-generator-panel" data-testid="colour-scheme">
          <legend>Colour scheme</legend>
          <p>Recolours all tiles of this map (remembered fog stays grey).</p>
          <label>
            Preset{' '}
            <select value={PALETTE_PRESETS.find((p) => paletteKey(p.palette) === paletteKey(map.palette))?.id ?? (map.palette ? 'custom' : '')} onChange={(e) => change({ palette: e.target.value ? PALETTE_PRESETS.find((p) => p.id === e.target.value)?.palette ?? map.palette : undefined })}>
              <option value="">Original colours</option>
              {PALETTE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              {map.palette && !PALETTE_PRESETS.some((p) => paletteKey(p.palette) === paletteKey(map.palette)) && <option value="custom">Custom</option>}
            </select>
          </label>
          {set === 'battle' && (
            <label>
              3D mood{' '}
              <select value={map.mood ?? ''} onChange={(e) => change({ mood: (e.target.value || undefined) as SceneMood | undefined })} data-testid="mood-select">
                <option value="">Follows the time of day</option>
                {MOODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {(map.palette?.colors ?? []).map((c, i) => (
              <span key={i} className="inline-flex items-center gap-0.5">
                <input type="color" aria-label={`Scheme colour ${i + 1}`} value={c} onChange={(e) => change({ palette: { ...map.palette!, colors: map.palette!.colors.map((x, j) => (j === i ? e.target.value : x)) } })} />
                {map.palette!.colors.length > 2 && (
                  <button type="button" className="ws-icon" aria-label={`Remove colour ${i + 1}`} onClick={() => change({ palette: { ...map.palette!, colors: map.palette!.colors.filter((_, j) => j !== i) } })}>
                    ×
                  </button>
                )}
              </span>
            ))}
            <button type="button" className="btn btn-ghost" disabled={(map.palette?.colors.length ?? 0) >= 6} onClick={() => change({ palette: { colors: [...(map.palette?.colors ?? ['#3a2a1a']), '#d8b060'], strength: map.palette?.strength ?? 0.6 } })}>
              + Colour
            </button>
          </div>
          {map.palette && (
            <label>
              Strength · {Math.round(map.palette.strength * 100)}% <input type="range" min="0" max="100" value={Math.round(map.palette.strength * 100)} onChange={(e) => change({ palette: { ...map.palette!, strength: Number(e.target.value) / 100 } })} />
            </label>
          )}
        </fieldset>
        {!player && <fieldset disabled={busy || importing} className="scene-generator-panel">
          <legend>Import picture or PDF</legend>
          <p>A map picture (PNG, JPG, WebP) or the first page of a PDF is sampled into hex terrain by colour. Nothing is uploaded.</p>
          <label>
            Hex radius · {importRadius} <input type="range" min={MIN_HEX_RADIUS} max={MAX_HEX_RADIUS} value={importRadius} onChange={(e) => setImportRadius(Number(e.target.value))} />
          </label>
          <label>
            <input type="checkbox" checked={crop} onChange={(e) => setCrop(e.target.checked)} /> Leave hexes outside the picture empty
          </label>
          <label>
            Choose file <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" aria-label="Import map picture or PDF" onChange={(e) => (void importPicture(e.target.files?.[0]), (e.target.value = ''))} />
          </label>
        </fieldset>}
        <fieldset disabled={busy}>
          <legend>Notes</legend>
          <p className="text-xs text-marble-400">Scale: {set === 'battle' ? '1 hex = 5 ft (one square in 5e).' : '1 hex = 3 miles · 8 hexes per day at speed 30 (Arena scale).'}</p>
          <label>GM notes <textarea maxLength={20000} value={map.gmNotes} onChange={(e) => change({ gmNotes: e.target.value })} /></label>
        </fieldset>
        </div>
      </MovablePanel>
    </div>
    </>
  );
}
/** The picture of a building (public/thumbs/structures.webp, dev/houses.cjs): five in a row. */
function housePic(id: string): React.CSSProperties { const i = STRUCTURES.findIndex((x) => x.id === id); return { backgroundImage: `url(${import.meta.env?.BASE_URL ?? '/'}thumbs/structures.webp)`, backgroundSize: '500% auto', backgroundPosition: `${(i % 5) * 25}% ${(Math.floor(i / 5) / Math.max(1, Math.ceil(STRUCTURES.length / 5) - 1)) * 100}%` }; }
