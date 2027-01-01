/**
 * Scenes → editor for battle and region maps. Same hex engine as the Arena (HexSceneMap): paint
 * terrain with a brush, generate terrain with the Arena generator, or import a picture/PDF that is
 * sampled into hex terrain. Markers (spawn, locations, labels) sit on hex centres.
 */
import { lazy, Suspense, useContext, useMemo, useState } from 'react';
import { GroupsContext } from './groupsContext';
import { FAUNA, faunaNodes, faunaOf } from '../game/fauna';
import { allGroups, composeSpawns, singleGroup, groupSize, LAYOUT_GROUPS, type EnemyGroup } from '../game/groups';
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
  turnThing,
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
import { linksOf, smartPaint } from '../campaign/smartTiles';
import { GATES } from '../campaign/ways';
import { GOODIES, GOODIE_FT, fits, goodie, goodieNode, hideGoodies } from '../campaign/goodies';
import { loadPictureForSampling } from '../campaign/pictureSampling';
import { ORIGIN, hexKey, hexesInRange, parseKey, type HexKey } from '../game/hex';
import type { SceneDefinition } from '../server/scenes';
import { HexSceneMap } from './map/HexSceneMap';
import { FILL_THEMES, fillMap, fillTheme, roomAt, type FillTheme } from '../campaign/fill';
import { STRUCTURES, encloseArea, floorsOf, placeStructure, planStructure, refloor, structure, withFloors, type Structure } from '../campaign/structures';
import { MovablePanel } from './MovablePanel';
import { TileShelf, TilePicture } from './TileShelf';
import { biomeDef, biomeOfMap, rebiome } from '../campaign/biomes';
import { MAX_STOREYS, cutAt, floorUnder, heightsOfHouses, paintFloor, storeysOf } from '../campaign/storeys';
import { FloorChip } from './FloorChip';
import { LAND_GROUPS, buildSituation, recommendedGroups, situation } from '../campaign/situations';
import { SceneShelf } from './SceneShelf';
import { WhoShelf } from './WhoShelf';
import { craftOf } from '../campaign/crafts';
import { paletteKey } from '../campaign/palette';
import { facing, isWallish } from '../campaign/smartTiles';

const HexScene3D = lazy(() => import('./map/HexScene3D'));

type Tool = 'brush' | 'height' | 'house' | 'fill' | 'turn' | 'floors' | 'select' | 'spawn' | 'location' | 'label' | 'light' | 'enemies' | 'fauna' | 'goodie';
/** The shelves of the library under the map. */
type Shelf = 'more' | 'land' | 'scene' | 'light' | 'tiles' | 'houses' | 'fill' | 'height' | 'enemies' | 'fauna' | 'goodies' | 'markers';
const SHELF: Record<Shelf, { label: string; tool: Tool; hint: string }> = {
  land: { label: '1 · 🗺 Biome', tool: 'select', hint: 'In which land? Pick a biome – the map moves there – or build a landscape of it.' }, scene: { label: '2 · 🎭 What happens', tool: 'select', hint: 'What is going on here? Builds the whole map for it, in the land chosen before.' },
  enemies: { label: '3 · ⚔ Who is there', tool: 'enemies', hint: 'The red flags are your foes: pick a flag, then who stands there. They stay hidden until you let them appear.' }, light: { label: '🎨 Colours & light', tool: 'select', hint: 'What things are made of here, in which colours and in which light.' },
  tiles: { label: '🧱 Tiles', tool: 'brush', hint: 'Pick a tile and paint it on the map.' }, houses: { label: '🏠 Buildings', tool: 'house', hint: 'Pick a building, turn it and click where it stands.' },
  fill: { label: '🪄 Fill', tool: 'fill', hint: 'Click a room – or mark an area first – and it gets furnished.' }, height: { label: '⛰ Ground', tool: 'height', hint: 'Raise and lower the ground, or give the whole map a shape.' },
  goodies: { label: '💎 Hidden Goodies', tool: 'goodie', hint: 'Hidden things, locks for nimble hands, seals for casters, and beings that like to be asked. Players see nothing until somebody walks past and notices it.' },
  fauna: { label: '🐾 Animals', tool: 'fauna', hint: 'Peaceful animals for the background.' }, more: { label: '📥 Import & notes', tool: 'select', hint: 'A picture as a map, and your own notes to this scene.' }, markers: { label: '📍 Markers', tool: 'select', hint: 'Arrival, places, labels and lights.' },
};

export function HexSceneEditor({
  scene,
  map,
  change,
  busy,
  setMessage,
  player = false,
  shared = false,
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
  /** APEX 3.8 – several people shape this map at once: nothing that replaces or resizes the whole land. */
  shared?: boolean;
  /** APEX 3.0 – undo / redo of the draft. */
  history: EditHistory;
  /** APEX 3.3 – save and publish, at the right end of the top bar. */
  actions?: React.ReactNode;
}) {
  const set0 = tileSetOf(map.hex);
  const [storeyWish, setStoreyWish] = useState(-1), [wantFloors, setWantFloors] = useState<number | null>(null), [clearing, setClearing] = useState(false);
  const [tool, setTool] = useState<Tool>('select'), [thing, setThing] = useState<HexKey | null>(null);
  // APEX 3.6 – situation × biome × colours × relief (SceneShelf.tsx)
  const [biome, setBiome] = useState(''), [sit, setSit] = useState<string | null>(null);
  const [shelf, setShelf] = useState<Shelf>(set0 === 'battle' && !shared ? 'land' : 'tiles');
  // APEX 3.3 – buildings and furnished areas
  const [house, setHouse] = useState('cottage'), [turn, setTurn] = useState(0), [people, setPeople] = useState(true);
  const [themeId, setThemeId] = useState('witch'), [density, setDensity] = useState(1), [lay, setLay] = useState(true), [variant, setVariant] = useState(1);
  const [marking, setMarking] = useState(false), [marked, setMarked] = useState<Set<HexKey>>(() => new Set()), [round, setRound] = useState('');
  const [howMany, setHowMany] = useState(1);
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
  const [secret, setSecret] = useState('buried');
  const [species, setSpecies] = useState('sheep');
  const [faunaCount, setFaunaCount] = useState(4);
  // APEX 2.3 – relief: hills, terraces, valleys … for any battle map
  const [relief, setRelief] = useState<ReliefStyle>('hills');
  const [reliefStrength, setReliefStrength] = useState(2);
  function placeGroup(gid: string, at: { x: number; y: number }) {
    const gr = groups.find((x) => x.id === gid) ?? singleGroup(gid, groupsCtx.blocks, howMany);
    if (!gr) return;
    const n: MapNode = { id: crypto.randomUUID(), ...at, label: gr.name, kind: 'enemies', group: gr.id, ...(storey ? { up: storey } : {}), ...(gr.id.startsWith('one-') && howMany > 1 ? { count: howMany } : {}), visible: false, width: 50, height: 50, description: gr.note ?? '', targetScene: null };
    change({ nodes: [...map.nodes, n] });
    setSelected(n.id);
    setMessage(`${gr.name} placed (${groupSize(gr)} creatures). Players don't see the marker; spawn the group during the game from the battle tools.`);
  }
  /** Puts a group under a red flag; without a flag one is planted where it fits. */
  function appoint(gid: string, flag: string | null) {
    const gr = groups.find((x) => x.id === gid) ?? singleGroup(gid, groupsCtx.blocks, howMany); if (!gr) return; setGroupId(gid);
    const about = { label: gr.name, group: gr.id, description: gr.note ?? '', count: gr.id.startsWith('one-') && howMany > 1 ? howMany : undefined };
    if (flag) { change({ nodes: map.nodes.map((n) => (n.id === flag ? { ...n, ...about } : n)) }); setSelected(flag); return setMessage(`${gr.name} wait there now (hidden from players).`); }
    const have = map.nodes.filter((n) => n.kind === 'enemies'), spots = composeSpawns(map, Array(Math.min(4, have.length + 1)).fill(gr) as EnemyGroup[], seed + have.length), at = spots.find((s) => have.every((n) => Math.hypot(n.x - s.x, n.y - s.y) > map.cell * 3)) ?? spots[0]; if (!at) return setMessage('No free place found. Click a hex on the map.');
    const n: MapNode = { id: crypto.randomUUID(), x: at.x, y: at.y, kind: 'enemies', visible: false, width: 50, height: 50, targetScene: null, ...about }; change({ nodes: [...map.nodes, n] }); setSelected(n.id); setMessage(`${gr.name} placed (hidden). Click a hex to put more of them on the map.`);
  }
  function composeGroups() {
    const fitting = (sit ? recommendedGroups(sit, land) : LAYOUT_GROUPS[preset] ?? []).map((id) => groups.find((x) => x.id === id)).filter((x): x is EnemyGroup => !!x);
    const pool = fitting.length ? fitting : groups;
    const pick: EnemyGroup[] = [];
    for (let i = 0; i < composeCount; i++) pick.push(pool[(seed + i * 7) % pool.length]);
    const spots = composeSpawns(map, pick, seed);
    change({ nodes: [...map.nodes.filter((n) => n.kind !== 'enemies'), ...spots.map((sp) => ({ id: crypto.randomUUID(), x: sp.x, y: sp.y, label: sp.group.name, kind: 'enemies' as const, group: sp.group.id, visible: false, width: 50, height: 50, description: sp.group.note ?? '', targetScene: null }))] });
    setMessage(`Placed ${spots.map((s) => s.group.name).join(' and ')} for this layout (seed ${seed}). Earlier enemy markers were replaced.`);
  }
  const radius = map.hex?.radius ?? 8;
  const floors = storeysOf(map), storey = Math.max(0, Math.min(storeyWish, floors)), shownMap = useMemo(() => { if (!map.hex || !(floors || storey)) return map; const cut = cutAt(map, storey); return { ...cut, hex: { ...cut.hex!, tall: heightsOfHouses(map.hex) } }; }, [map, floors, storey]);
  /** The land the map stands in: as chosen, else what the tiles say. */
  const land = useMemo(() => biome || (map.hex ? biomeOfMap(map.hex) : null), [biome, map.hex]);

  const brushAt = (key: HexKey) => (brush === 2 ? hexesInRange(parseKey(key), 2).map(hexKey) : brush ? [key, ...neighbourKeys(key)] : [key]);
  const theme = fillTheme(themeId) ?? FILL_THEMES[0], building = withFloors(structure(house) ?? STRUCTURES[0], wantFloors ?? floorsOf(structure(house) ?? STRUCTURES[0])), tilesNow = useMemo(() => (shownMap.hex ? decodeTiles(shownMap.hex) : new Map<HexKey, { id: string; cost: number | null }>()), [shownMap.hex]);
  const footprint = useMemo(() => [...planStructure(building, turn, 1).keys()].map(parseKey), [house, turn]); // eslint-disable-line react-hooks/exhaustive-deps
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
    const lurk = building.above && people && !player && battleScene && guests.length ? groups.find((g) => g.id === building.above) : undefined, topFloor = floorUnder({ hex: r.hex }, key, MAX_STOREYS); if (lurk && topFloor) guests.push({ ...guests[0], id: crypto.randomUUID(), ...hexCentre(map, parseKey(key)), label: lurk.name, group: lurk.id, up: topFloor, description: 'On the top floor.' });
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

  /** APEX 3.7 – a change made on an upper floor: worked out on the map cut open there, written back to that floor. */
  function onFloor(fn: (hex: NonNullable<SceneMap['hex']>) => NonNullable<SceneMap['hex']>, erase = false) {
    if (!map.hex) return; const cut = cutAt({ hex: map.hex }, storey).hex!, a = decodeTiles(cut), b = decodeTiles(fn(cut)), change2 = new Map<HexKey, string | null>(); for (const [k, t] of b) if (a.get(k)?.id !== t.id) change2.set(k, erase ? null : t.id);
    if (change2.size) change({ hex: paintFloor(map.hex, storey, change2) });
  }
  function paint(key: HexKey) {
    if (!map.hex) return;
    if (storey && tool !== 'house' && tool !== 'height') {
      if (tool === 'fill') { if (marking) { setMarked((o) => new Set([...o, ...brushAt(key).filter((k) => tilesNow.has(k))])); return; } const area = marked.has(key) ? [...marked] : roomAt(tilesNow, key); return onFloor((h) => fillMap(h, area, theme, { seed: variant, density, floor: lay })); }
      const keys = brushAt(key); if (clearing) return change({ hex: paintFloor(map.hex, storey, new Map(keys.map((k) => [k, null]))) }); return change({ hex: paintFloor(map.hex, storey, new Map(keys.map((k) => [k, terrain]))) });
    }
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
  /** APEX 3.7 – turns what stands on a hex by thirty degrees; from where it looks now. */
  function turnBy(key: HexKey, by: number | null) {
    if (!map.hex) return; const t = tilesNow.get(key); if (!t || !GATES.has(t.id) && (isWallish(t.id) || tileDef(set, t.id as TileId)?.cost === 1 && !/chair|bench|bed|rug/.test(t.id))) return setMessage('Nothing to turn stands on this hex.');
    const h = parseKey(key), v = Math.sin(h.q * 73.1 + h.r * 19.7 + 77 * 12.9898) * 43758.5453, roll = v - Math.floor(v), now = GATES.has(t.id) ? -(linksOf((k) => tilesNow.get(k) as never, key).angle ?? 0) : facing(t.id, (k) => tilesNow.get(k) as never, key, roll) ?? roll * Math.PI * 2;
    change({ hex: turnThing(map.hex, key, by, now / (Math.PI / 6)) }); setMessage(by === null ? 'It looks where it wants again.' : `${tileDef(set, t.id as TileId)?.label ?? 'It'} turned. Click again to turn it further.`);
  }
  function nodeChange(patch: Partial<MapNode>) {
    change({ nodes: map.nodes.map((n) => (n.id === selected ? { ...n, ...patch } : n)) });
  }
  function clickHex(key: HexKey) {
    const at = map.nodes.find((n) => hexKey(hexAt(map, n)) === key);
    if (tool === 'select') return setSelected(at?.id ?? null);
    if (tool === 'brush' || tool === 'height' || tool === 'house' || tool === 'fill') return;
    if (tool === 'floors') { if (!map.hex) return; const n = wantFloors ?? 2, r = refloor(map.hex, key, n, variant); if (!r) return setMessage('There is no house here. Click inside one.'); change({ hex: r.hex }); setVariant((v) => v + 1); setStoreyWish(-1); return setMessage(`This house has ${r.floors} floor${r.floors > 1 ? 's' : ''} now.`); }
    if (tool === 'turn') { setThing(key); return turnBy(key, 1); }
    if (tool === 'goodie') {
      const g = goodie(secret)!; if (at?.kind === 'goodie') { setSelected(at.id); return setMessage(`${at.label} – choose another hex, or remove it under Markers.`); }
      if (!fits(map, g, key)) return setMessage(`${g.label} does not fit here. ${g.id === 'hiddenwall' ? 'It needs a wall beside open ground.' : g.by ? 'It needs something fitting beside it (water, a tree, barrels …).' : 'It needs another kind of ground.'}`);
      const n = goodieNode(map, g, key, crypto.randomUUID()); change({ nodes: [...map.nodes, n] }); setSelected(n.id); return setMessage(`${g.icon} ${g.label} hidden. Perception DC ${g.dc} for whoever passes within ${GOODIE_FT} ft.`);
    }
    if (!passable(shownMap, parseKey(key)) && tool !== 'label' && tool !== 'light') return setMessage(`Impassable hexes cannot hold a ${tool}. Paint passable terrain first.`);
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
  /** A landscape; moved to another land if one is chosen. */
  function generate(id: HexPreset = preset, at = biome, n = seed) {
    let data = set === 'battle' ? generateBattleScene(id, radius, n) : generateHexScene(id, radius, n);
    if (set === 'battle' && at) data = rebiome(data, at, n);
    const next = { ...replaceTerrain(map, data), ...(at ? { craft: craftOf(at), palette: paletteFor(at) } : {}) };
    // APEX 2.3 – living biomes: the layout's animals replace earlier animal markers
    const fauna = set === 'battle' && withFauna && !at ? faunaNodes(next, id, n) : [];
    change(set === 'battle' && withFauna ? { ...next, land: undefined, nodes: [...next.nodes.filter((x) => x.kind !== 'fauna'), ...fauna] } : { ...next, land: undefined }, true);
    setPreset(id); setSit(null); setSeed(n);
    setMessage(`“${PRESETS[set].find((p) => p.id === id)?.label}”${at ? ` – ${biomeDef(at)?.label}` : ''} built with seed ${n}${fauna.length ? ` and ${fauna.map((f) => `${f.count} ${f.label.toLowerCase()}`).join(', ')}` : ''}. Markers were kept. Save the draft to keep it.`);
  }
  /** The colours a land brings along; a scheme the GM chose stays. */
  const paletteFor = (id: string) => { const old = biomeDef(land ?? undefined)?.palette; return biomeDef(id)?.palette ?? (map.palette && old && paletteKey(map.palette) === paletteKey(old) ? undefined : map.palette); };
  function situate(id: string, land = biome || 'meadow', n = seed) {
    const plan = buildSituation(id, land, radius, n), s0 = situation(id); if (!plan || !s0) return;
    const next = replaceTerrain(map, plan.hex), local = LAND_GROUPS[land], who = local && (n % 3 || ['hell', 'fire', 'air', 'sea', 'shadow', 'fey', 'clockwork', 'heaven'].includes(land)) ? local[n % local.length] : s0.group, gr = people && !player && battleScene ? groups.find((g) => g.id === who) ?? groups.find((g) => g.id === s0.group) : undefined;
    const mark = (h: { q: number; r: number }, o: Partial<MapNode>): MapNode => ({ id: crypto.randomUUID(), ...hexCentre(next, h), label: '', kind: 'location', visible: false, width: 50, height: 50, description: '', targetScene: null, ...o });
    const spawn = map.nodes.find((x) => x.kind === 'spawn'), keep = map.nodes.filter((x) => x.kind !== 'spawn' && x.kind !== 'enemies' && x.kind !== 'fauna' && x.kind !== 'light' && x.kind !== 'goodie');
    const foes = gr ? plan.foes.slice(0, 1).map((h) => mark(h, { kind: 'enemies', group: gr.id, label: gr.name, description: s0.note })) : [];
    for (const l of plan.above ?? []) { const g2 = people && !player && battleScene ? groups.find((g) => g.id === l.group) : undefined; if (g2) foes.push(mark(l.at, { kind: 'enemies', group: g2.id, label: g2.name, up: l.up, description: 'On the top floor.' })); }
    setStoreyWish(-1);
    change({ ...next, land: undefined, craft: craftOf(land), palette: paletteFor(land), nodes: [...keep, { ...(spawn ?? mark(plan.start, { kind: 'spawn', label: 'Arrival' })), ...hexCentre(next, plan.start) }, ...foes, ...(player ? [] : hideGoodies({ ...next, nodes: [mark(plan.start, { kind: 'spawn' })] }, 3, n))] }, true);
    setSit(id); setSeed(n); setMessage(`${s0.label} – ${biomeDef(land)?.label}. ${s0.note}${foes.length ? ` ${foes[0].label} wait there (hidden).` : ''} Undo takes it back.`);
  }
  /** Moves the map that is there to another land; buildings, markers and paths stay where they are. */
  function moveTo(id: string) {
    setBiome(id); if (!id || !map.hex) return setMessage('New maps now come in the land they were designed for.');
    change({ hex: rebiome(map.hex, id, seed), land: undefined, craft: craftOf(id), palette: paletteFor(id) }); setMessage(`The map now stands in: ${biomeDef(id)?.label}. Everything built stayed; new maps are made for this land too.`);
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

  const shelves = (Object.keys(SHELF) as Shelf[]).filter((x) => (set === 'battle' || x === 'land' || x === 'light' || x === 'tiles' || x === 'markers' || x === 'more') && !(player && !['tiles', 'height', 'light', 'fauna', 'markers'].includes(x)) && !(shared && x === 'more'));
  const go = (x: Shelf) => { document.querySelector('[data-testid=panel-library] .editor-panel-body')?.scrollTo({ top: 0 }); setShelf(x); setTool(SHELF[x].tool); setMarking(false); };
  const paints = tool === 'brush' || tool === 'height' || (tool === 'fill' && marking), acts = tool === 'house' || tool === 'fill';
  /** What the next click would touch. */
  const preview = (point: { x: number; y: number }): HexKey[] => {
    const h = hexAt(map, point), k = hexKey(h); if (tool === 'house') return footprint.map((f) => hexKey({ q: f.q + h.q, r: f.r + h.r })).filter((x) => tilesNow.has(x));
    if (tool === 'fill' && !marking) return marked.has(k) ? [...marked] : roomAt(tilesNow, k); return brushAt(k).filter((x) => tilesNow.has(x));
  };
  const lit = tool === 'fill' && marked.size ? new Map([...marked].map((k) => [k, { cost: 0 }])) : null;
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
      <div className="editor-map">
          {set === 'battle' && floors > 0 && <FloorChip now={storey} of={floors} whole={storeyWish < 0} see={(n) => { setStoreyWish(n); if (n > 0 && (tool === 'house' || tool === 'height')) { setTool('brush'); setShelf('tiles'); } }} />}
          {view3d && set === 'battle' ? (
            <Suspense fallback={<p className="p-4 text-sm text-marble-400">Loading 3D…</p>}>
              <HexScene3D map={shownMap} storey={storey} whole={storeyWish < 0 && !marking} label={`${scene.name} editor`} gm phase="day" paintDrag={paints} reach={lit} areaAt={paints || acts ? preview : null} onHexClick={busy ? undefined : (k) => (paints || acts ? paint(k) : clickHex(k))} />
            </Suspense>
          ) : (
            <HexSceneMap map={shownMap} label={`${scene.name} editor`} gm selectedHex={current ? hexKey(hexAt(map, current)) : null} reach={lit as never} areaAt={paints || acts ? preview : null} onDropHex={battleScene && !busy ? (_k, p, data) => placeGroup(data, p) : undefined} onPaint={paints && !busy ? paint : undefined} onHexClick={!paints && !busy ? (k) => (acts ? paint(k) : clickHex(k)) : undefined} />
          )}
          <p className="editor-hint">{SHELF[shelf].hint}{view3d && set === 'battle' ? paints ? ' Left button paints, right button moves the map, middle button turns it.' : ' Drag moves the map, middle button turns it, wheel zooms.' : ''}</p>
      </div>
      <MovablePanel id="library" title="Library" start={{ dock: 'right', w: 620, h: 320 }} head={<><div className="editor-tools" role="toolbar" aria-label="Hex map tools">
        <HistoryButtons history={history} disabled={busy} />
        <label className="editor-radius" hidden={shared} title={`${3 * radius * (radius + 1) + 1} hexes · 1 hex = ${map.unitsPerCell} ${map.unit}`}>Map radius <button type="button" disabled={busy || radius <= MIN_HEX_RADIUS} aria-label="Smaller map" onClick={() => change(resizeHexScene(map, radius - 1), true)}>−</button><input type="range" disabled={busy} min={MIN_HEX_RADIUS} max={MAX_HEX_RADIUS} value={radius} aria-label="Hex radius" onChange={(e) => change(resizeHexScene(map, Number(e.target.value)), true)} data-testid="editor-radius" /><button type="button" disabled={busy || radius >= MAX_HEX_RADIUS} aria-label="Larger map" onClick={() => change(resizeHexScene(map, radius + 1), true)}>+</button><b>{radius}</b></label>
        {(paints || tool === 'fill') && brushes}
        {tool === 'brush' && <span className="editor-chosen"><TilePicture tile={tileDef(set, terrain) ?? TILESETS[set][0]} set={set} size={30} />{tileDef(set, terrain)?.label}</span>}
        {tool === 'brush' && set === 'battle' && <label className="editor-check" title="A path through a wall becomes a door, over water a bridge, up a hill a ramp; a wall across a path leaves a door"><input type="checkbox" checked={smart} onChange={(e) => setSmart(e.target.checked)} data-testid="smart-brush" /> Smart neighbours</label>}
        {set === 'battle' && <button type="button" className="editor-view" aria-pressed={view3d} onClick={() => setView3d(!view3d)} data-testid="editor-toggle-3d" title={view3d ? 'Back to the flat map' : '3D view'}>{view3d ? '🗺 2D' : '🧊 3D'}</button>}
        {actions && <span className="editor-actions">{actions}</span>}
      </div><span className="shelf-tabs" role="tablist" aria-label="Library shelves">{shelves.map((x) => <button key={x} type="button" role="tab" aria-selected={shelf === x} disabled={busy} onClick={() => go(x)} data-testid={`shelf-${x}`}>{SHELF[x].label}</button>)}</span></>}>
        {(shelf === 'land' || shelf === 'scene' || shelf === 'light' || shelf === 'height') && <SceneShelf page={shelf === 'land' ? 'land' : shelf === 'scene' ? 'what' : shelf === 'light' ? 'light' : 'relief'} go={(x) => go(x === 'land' ? 'land' : x === 'what' ? 'scene' : 'enemies')} map={map} set={set} busy={!!busy || importing} player={player} biome={biome} onBiome={moveTo} onSituation={(id) => situate(id)} onLayout={(id) => generate(id)} again={() => { const n = (seed + 1) >>> 0; if (sit) situate(sit, biome || 'meadow', n); else generate(preset, biome, n); }}
          preset={preset} situation={sit} seed={seed} setSeed={setSeed} people={people} setPeople={setPeople} animals={withFauna} setAnimals={setWithFauna} change={(x) => change(x)}
          relief={relief} setRelief={setRelief} strength={reliefStrength} setStrength={setReliefStrength} onRelief={() => { if (!map.hex) return; change({ hex: applyRelief(map.hex, relief, reliefStrength, seed) }); setMessage(relief === 'none' ? 'The map is flat again.' : `Relief “${RELIEF_STYLES.find((x) => x.id === relief)?.label}” applied (seed ${seed}). Undo restores the previous heights.`); }}
          onSmooth={map.hex?.heights ? () => { if (!map.hex) return; change({ hex: smoothHeights(map.hex) }); setMessage('Slopes smoothed in 1-ft steps. Undo restores the previous heights.'); } : null} />}
        {shelf === 'tiles' && set === 'battle' && <div className="shelf-options"><button type="button" className={`btn ${tool === 'turn' ? 'btn-gold' : 'btn-ghost'} px-2 py-0.5`} aria-pressed={tool === 'turn'} onClick={() => setTool(tool === 'turn' ? 'brush' : 'turn')} data-testid="turn-tool">⟳ Turn things</button>{storey > 0 && <button type="button" className={`btn ${clearing ? 'btn-gold' : 'btn-ghost'} px-2 py-0.5`} aria-pressed={clearing} onClick={() => { setClearing(!clearing); setTool('brush'); }} data-testid="floor-clear">✕ No floor here</button>}{tool === 'turn' && <>{thing ? <><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => turnBy(thing, -1)}>↺ 30°</button><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => turnBy(thing, 1)}>↻ 30°</button><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => turnBy(thing, 6)}>Half a turn</button><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => turnBy(thing, null)}>By itself</button></> : null}<span className="text-marble-500">Click a chair, bed, tent … on the map: every click turns it by 30° (seen in 3D).</span></>}</div>}
        {shelf === 'tiles' && <TileShelf home={player} set={set} value={terrain} onPick={(id) => { setTerrain(id); setTool('brush'); }} />}
        {shelf === 'houses' && (
          <div className="shelf-page" data-testid="structure-library">
            <div className="shelf-options">
              <span>Turn <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setTurn((x) => (x + 5) % 6)} aria-label="Turn left">↺</button> <b className="tabular-nums">{turn * 60}°</b> <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setTurn((x) => (x + 1) % 6)} aria-label="Turn right">↻</button></span>
              <span className="floor-pick" role="radiogroup" aria-label="Floors">Floors {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={floorsOf(building) === n} disabled={building.open} onClick={() => setWantFloors(n)} data-testid={`floors-${n}`}>{n}</button>)}</span>
              <button type="button" className={`btn ${tool === 'floors' ? 'btn-gold' : 'btn-ghost'} px-2 py-0.5`} aria-pressed={tool === 'floors'} onClick={() => setTool(tool === 'floors' ? 'house' : 'floors')} title="Click a house that already stands: it gets this many floors" data-testid="floors-tool">⇧ Standing house</button>
              {!player && battleScene && <label className="editor-check"><input type="checkbox" checked={people} onChange={(e) => setPeople(e.target.checked)} /> With the people who belong there</label>}
              <span className="text-marble-500">Every building comes furnished; all of it is made of ordinary tiles you can repaint.</span>
            </div>
            {[...new Set(STRUCTURES.map((x) => x.family))].map((f) => <section key={f} className="tile-group"><h4>{f}</h4><div className="card-row">{STRUCTURES.filter((x) => x.family === f).map((x: Structure) => <button key={x.id} type="button" role="radio" aria-checked={house === x.id} className="house-card" title={x.note} onClick={() => { setWantFloors(null); setHouse(x.id); setTool('house'); }}><span className="house-pic" style={housePic(x.id)} aria-hidden /><b>{x.icon} {x.label}</b><small>{x.note}</small></button>)}</div></section>)}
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
        {shelf === 'goodies' && (
          <div className="shelf-page" data-testid="goodie-picker">
            <div className="shelf-options"><button type="button" className="btn btn-gold px-3 py-1" disabled={busy} onClick={() => { const list = hideGoodies(map, 4, Math.floor(Math.random() * 1e6)); if (!list.length) return setMessage('No fitting place found on this map.'); change({ nodes: [...map.nodes, ...list] }); setMessage(`Hidden: ${list.map((n) => n.label.toLowerCase()).join(', ')}.`); }} data-testid="goodies-auto">🎲 Hide four for me</button>{map.nodes.some((n) => n.kind === 'goodie') && <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => change({ nodes: map.nodes.filter((n) => n.kind !== 'goodie') })}>Remove all ({map.nodes.filter((n) => n.kind === 'goodie').length})</button>}<span className="text-marble-500">Or pick one and click a hex. Loot fits the finder’s level.</span></div>
            <div className="card-row">{GOODIES.map((g) => <button key={g.id} type="button" role="radio" aria-checked={secret === g.id} className="theme-card" title={g.note} onClick={() => { setSecret(g.id); setTool('goodie'); }}><b>{g.icon} {g.label}</b><small>{g.note}</small></button>)}</div>
          </div>
        )}
        {shelf === 'enemies' && <WhoShelf groups={groups} blocks={groupsCtx.blocks} recommended={recommendedGroups(sit, land)} flags={map.nodes.filter((n) => n.kind === 'enemies')} selected={current?.kind === 'enemies' ? current.id : null} select={setSelected} chosen={groupId} choose={(id) => { setGroupId(id); setTool('enemies'); }} appoint={appoint} remove={(id) => { change({ nodes: map.nodes.filter((n) => n.id !== id) }); setSelected(null); }} howMany={howMany} setHowMany={setHowMany} compose={composeGroups} composeCount={composeCount} setComposeCount={setComposeCount} where={sit ? situation(sit)?.label ?? null : null} busy={busy} />}
        {shelf === 'markers' && (
          <div className="shelf-page"><div className="shelf-options" role="radiogroup" aria-label="Markers">{([['select', '◎ Select'], ['spawn', '⇣ Arrival'], ['location', '◆ Place'], ['label', '✎ Label'], ['light', '🔥 Light']] as Array<[Tool, string]>).filter(([t]) => (t !== 'light' || set === 'battle') && !(player && t === 'spawn')).map(([t, l]) => <button key={t} type="button" role="radio" aria-checked={tool === t} className={`btn ${tool === t ? 'btn-gold' : 'btn-ghost'} px-2 py-0.5`} disabled={busy} onClick={() => setTool(t)}>{l}</button>)}<span className="text-marble-500">Pick one and click a hex. A selected marker shows its fields below.</span></div>
        <section className="scene-layer-panel" aria-label="Markers">
          <h3 className="panel-title">Markers · {map.nodes.length}</h3>
          {map.nodes.length ? (
            <ul>
              {map.nodes.map((n) => (
                <li key={n.id} className={selected === n.id ? 'is-selected' : ''}>
                  <button type="button" className="scene-layer-select" aria-pressed={selected === n.id} onClick={() => setSelected(n.id)}>
                    {n.kind === 'spawn' ? '⇣ ' : n.kind === 'label' ? '✎ ' : n.kind === 'light' ? '🔥 ' : n.kind === 'enemies' ? '⚔ ' : n.kind === 'fauna' ? '🐾 ' : n.kind === 'goodie' ? '💎 ' : '◆ '}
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
            {current.kind !== 'spawn' && current.kind !== 'enemies' && current.kind !== 'goodie' && (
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
        {shelf === 'more' && <div className="scene-editor-inspector" aria-label="Hex map settings">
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
        </div>}
      </MovablePanel>
    </div>
    </>
  );
}
/** The picture of a building (public/thumbs/structures.webp, dev/houses.cjs): five in a row. */
function housePic(id: string): React.CSSProperties { const i = STRUCTURES.findIndex((x) => x.id === id); return { backgroundImage: `url(${import.meta.env?.BASE_URL ?? '/'}thumbs/structures.webp)`, backgroundSize: '500% auto', backgroundPosition: `${(i % 5) * 25}% ${(Math.floor(i / 5) / Math.max(1, Math.ceil(STRUCTURES.length / 5) - 1)) * 100}%` }; }
