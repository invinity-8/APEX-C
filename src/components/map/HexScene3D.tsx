/**
 * APEX 1.8 – 3D battle map (three.js, loaded on demand). The same scene as the 2D hex map, seen in perspective:
 * every hex is a column as high as its ground (5-ft levels), walls, trees and boulders stand on it, figures are
 * upright markers (portrait or icon, name, life bar). Hover, path preview, reach, area preview and right-click
 * work like on the 2D map – the callbacks are the same.
 *
 * Camera: hold the middle mouse button and drag to orbit (left/right) and tilt (up/down); drag with the left
 * button to pan; the mouse wheel zooms; arrow keys pan, Q/E orbit, R/F tilt, 0 recentres.
 */
import { buildTrader, type Trader } from './trader3d';
import { letGo } from './slim3d';
import { veilTexture } from './turnLight';
import { Director, type StageHost } from './castStage';
import { ELEMENT_COLORS, waitFor } from '../../game/spellStyle';
import { CAMERA, type AuraKind } from './spell3d';
import { pebbles } from './stones3d';
import { batchFire, fireTime, flameCard } from './fire3d';
import { useEffect, useMemo, useRef, useState } from 'react';
import { play, playStep } from '../../audio/sound';
import { ENTRANCE } from '../../campaign/groupHome';
import { noteArrival, pace, planWalk, wayFor } from './walks';
import * as THREE from 'three';
import type { MapNode, SceneMap } from '../../campaign/maps';
import { decodeTiles, heightLookup, hexAt, hexCentre, hexMovementCost, hexReach, pathChecks, turnsOf, type StrikeAt, type TileDef, hexLine } from '../../campaign/hexScene';
import { MAX_ALTITUDE_FT, flightCost } from '../../game/altitude';
import { neighbors, ORIGIN, distance, hexKey, hexesInRange, parseKey, type HexKey } from '../../game/hex';
import { HEX_SIZE, center, corner } from './geometry';
import { FigureHoverCard, type SceneToken } from './HexSceneMap';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gradientMap, paletteKey } from '../../campaign/palette';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { buildCreature } from './creatures3d';
import { chosenQuality, easeQuality, isKey, perf, readQuality, shake, shaking, usePrefs, useQuality } from '../../state/prefs';
import { buildAir, buildGroundMist, Feet, Sign, type Layer } from './groundFx3d';
import { groundOf } from '../../audio/score';
import type { Lie } from '../../campaign/landOf';
import { faunaOf, shyOf } from '../../game/fauna';
import { sizeScale } from './sizes';
import { LEVEL, buildFigure, surfaceOf, surfaceTexture, tileProp } from './world3d';
import { lineOfSight, sightRules } from '../../campaign/hexVision';
import type { FxElement, SceneFx } from '../../game/sceneFx';
import { actIcon, FX_COLOR } from './CombatFx';
import { lootCard, lootFlight } from './lootPop';
import { masonry } from './propMats';
import { loadRig, rigData, type Mover } from './figureRig';
import { beastsReady, loadBeasts } from './beastRig';
import { loadProps, mergeKit, propsReady } from './kitProps';
import { kitProp, type Ctx } from './props33';
import { RUGS, buildRug, rugGroups } from './rugs3d';
import { WALL_TALL } from './walls33';
import { STOREY_LEVELS, tallOf } from '../../campaign/storeys';
import { INDOOR, findBuildings } from '../../campaign/rooms';
import { growOn, GROWS, rockLook } from './flora3d';
import { mergeByMaterial } from './merge3d';
import { CHECK_ICON, climbFt, modeFor, riskOf, vaultable } from '../../campaign/climbing';
import { buildMist } from './mist3d';
import { levelUpBurst, riseMark } from './levelUp3d';
import { foeFlag } from './flag3d';
import { roleOf } from '../../campaign/biomes';
import { buildHouse, buildRoof, buildTall, clusters, isHouse } from './houses3d';
import { loadNature, natureReady, Planter, watch } from './nature3d';
import { buildTerrain, type Terrain, type TerrainCell } from './terrain3d';
import { dirAngle, facing, isWall, isWallish, linksOf, standsOn } from '../../campaign/smartTiles';
import { cliffStyle } from './cliffs3d';
import { BOARD_LIFT, buildFrame, disposeFrame } from './frame3d';
import { biomeHasSky, biomeOf, buildBackdrop, landColour, buildSky, buildWeather, lightFor, planeLight, seasonTint, unknownColour, type Backdrop, type Biome, type Light, type WeatherFx } from './environment3d';
import type { Season, Weather, WeatherMix } from '../../game/worldTime';
import { bearingArrow, type AwarenessRing, type StealthMark } from '../../game/stealth';
import type { WatchField } from '../../game/watchField';
import { rimEdges, waryText, type HeardView, type Wary } from '../../game/alertness';
import { fromPixel } from '../../game/hex';
import { individualOf, sceneTone } from '../../game/individual';
import { applyCoat } from './coat3d';
import { SightFog } from './fog3d';
import { GATES } from '../../campaign/ways';
import type { GoodieView } from '../../campaign/goodies';
import { goodieModel } from './goodies3d';
import { MARK_COLOUR, type MapMark } from './marks';
import { edgeDetails, isThinWall, joinedProp } from './smart3d';
import { GroundLayer, type GroundThing } from './ground3d';
import type { MapGhost } from './HexSceneMap';

/** World units: a hex has corner radius 1; one 5-ft level = one hex width high (true scale, LEVEL from world3d). */
const BASE = 0.35;
const toWorld = (px: { x: number; y: number }) => ({ x: px.x / HEX_SIZE, z: px.y / HEX_SIZE });

interface Props {
  map: Pick<SceneMap, 'roofs' | 'width' | 'height' | 'hex' | 'unitsPerCell' | 'unit' | 'palette' | 'craft' | 'mood' | 'land'> & { nodes: MapNode[] };
  label: string;
  tokens?: SceneToken[];
  gm?: boolean;
  fog?: string;
  phase?: 'day' | 'dusk' | 'night';
  selectedTokenId?: string | null;
  /** APEX 2.12 – figures whose turn it is (token or enemy ids): a marker floats above their heads. */
  turnIds?: string[];
  reach?: Map<HexKey, { cost: number }> | null;
  onTokenClick?: (tokenId: string) => void;
  /** APEX 3.8 – true: every house with its roof, false: all cut open; absent: as the party stands */
  whole?: boolean;
  /** APEX 3.7 – the floor of the houses that is shown */
  storey?: number;
  onHexClick?: (key: HexKey, point: { x: number; y: number }) => void;
  /** APEX 3.3 – editor: the left button paints from hex to hex, the right one moves the map. */
  paintDrag?: boolean;
  onHexContext?: (key: HexKey, point: { x: number; y: number }) => void;
  /** APEX 3.5 – a click on the land beyond the map's edge. */
  onOutside?: (point: { x: number; y: number }) => void;
  onTokenContext?: (tokenId: string) => void;
  pathFrom?: { x: number; y: number } | null;
  /** the way the figure would take (else the cheapest) */
  wayOf?: (end: { x: number; y: number }, mode: import('../../campaign/hexScene').MoveMode) => ReturnType<typeof hexMovementCost>;
  wayKey?: string;
  pathBudget?: number | null;
  /** APEX 2.5 – feet a Dash would add (orange part of the path). */
  pathDash?: number | null;
  /** APEX 2.5 – the hovered hex (for the action shown at the pointer). */
  onHoverHex?: (k: HexKey | null) => void;
  /** APEX 4.1 – the travelling merchant is a guest here (null: nobody; undefined: not that kind of place) */
  /** APEX 4.10 – passive Animal Handling by token: whom the animals trust */ gentle?: Record<string, number>;
  traders?: Array<{ spot: { q: number; r: number }; id?: string; /** APEX 4.2 – which trade, and the how-manieth visit; APEX 4.4 – since when */ kind?: string; visit?: number; since?: number }>;
  /** APEX 4.1 – Ctrl + middle button: point at a hex; the spell somebody holds ready (a flame in the hand) */
  onPing?: (k: HexKey) => void;
  holding?: { tokenId: string; name: string; element: FxElement; level?: number; cls?: string; /** APEX 4.2 – the target that waits for the go-ahead */ aim?: string | { x: number; y: number } | null } | null;
  /** APEX 1.9 – flying / climbing for the path preview. */
  pathMode?: { fly?: boolean; climb?: boolean };
  areaAt?: ((point: { x: number; y: number }) => HexKey[]) | null;
  focus?: { key: string; x: number; y: number } | null;
  /** APEX 2.0 – sight preview like the 2D map: the acting figure, whose opponents, the readied range. */
  sightFrom?: { x: number; y: number } | null;
  sightSide?: 'hostile' | 'party' | null;
  lineRangeFt?: number | null;
  /** APEX 1.9 – aim height (Shift + wheel) and combat events to animate. */
  aimAlt?: number;
  fx?: SceneFx[];
  /** APEX 2.4 – the moving figure can fly: its current altitude (ft). Shows the reach as a 3D volume around it. */
  flyAlt?: number | null;
  /** APEX 2.5 – time of day (hours), weather, season and snow of the scene. */
  env?: { /** APEX 3.3 – light the GM set by hand; the time of day only counts without it. */ light?: 'bright' | 'dim' | 'dark'; hour?: number; weather?: Weather | WeatherMix; season?: Season; snow?: number; /** APEX 4.10 – mist on the ground 0–1 */ mist?: number };
  /** APEX 4.10 – the guardian of the Obelisk: his figure, his colour, how much life is left */ boss?: { tokenId: string; colour: string; share: number };
  /** APEX 4.10 – land and roof of the whole map, also where nobody has been yet */ lie?: Lie;
  /** APEX 2.4 – sneaking: awareness rings of the opponents and (GM) spotted / heard marks. */
  stealth?: { /** APEX 3.9 – where the opponents look (red), and their eyes */ field?: WatchField & { eyes: Array<{ x: number; y: number; alt: number; passive: number }> }; rings: AwarenessRing[]; marks?: StealthMark[]; /** APEX 3.3 – noises at the rim of the sight (players) and the attention of the enemies (GM) */ heard?: HeardView[]; wary?: Wary[] } | null;
  /** APEX 3.0 – where creatures out of sight were last seen, and things lying on the ground. */
  ghosts?: MapGhost[];
  items?: GroundThing[];
  /** APEX 4.0 – things one can use, lit up while Shift is held */
  marks?: MapMark[] | null;
  /** APEX 3.9 – secrets that were found (GM: all; the editor reads them from the map). */
  goodies?: GoodieView[];
}

/** APEX 2.1 – 3D quality (per device): resolution, shadows, grass and animation. 'auto' picks by the device. */
/**
 * APEX 2.10 – ambient occlusion without ghost boxes: the stock pass hides points and lines while it renders the scene's
 * depth and normals, but not sprites (name labels, floating numbers) or see-through overlays – they went into the
 * depth buffer as solid rectangles and the occlusion painted a dark, half-transparent box above every figure.
 */
/**
 * APEX 2.11 – the picture's mood (high and ultra): a little less saturation, cool shadows and warm lights, more
 * contrast and a vignette – the dark-fantasy look of the setting. Runs after tone mapping, on display colours.
 */
const GradeShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, uVignette: { value: 0.38 }, uSat: { value: 0.97 }, uContrast: { value: 1.04 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVignette, uSat, uContrast; varying vec2 vUv;
void main() {
  vec4 c = texture2D(tDiffuse, vUv); vec3 col = c.rgb;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSat);
  col += mix(vec3(-0.014, 0.0, 0.022), vec3(0.028, 0.012, -0.018), smoothstep(0.12, 0.7, l));
  col = (col - 0.5) * uContrast + 0.5;
  vec2 d = (vUv - 0.5) * vec2(1.0, 0.82);
  col *= clamp(1.0 - dot(d, d) * uVignette * 1.6, 0.0, 1.0);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
}`,
};

class SpriteSafeGTAO extends GTAOPass {
  constructor(...args: ConstructorParameters<typeof GTAOPass>) {
    super(...args);
    // the pass's own (private) hook: hide what must not cast occlusion, restored by the pass afterwards
    const self = this as unknown as { _overrideVisibility: () => void; _visibilityCache: THREE.Object3D[]; scene: THREE.Scene };
    const base = self._overrideVisibility.bind(this);
    self._overrideVisibility = () => {
      base();
      self.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (!o.visible) return;
        if ((o as THREE.Sprite).isSprite || (m && !Array.isArray(m) && m.transparent && !m.depthWrite)) { o.visible = false; self._visibilityCache.push(o); }
      });
    };
  }
}

export type Quality3D = 'low' | 'medium' | 'high' | 'ultra';
/**
 * APEX 3.2 – watches the pictures per second while nobody has chosen a quality: 24 of the last 30 pictures slower than
 * 14 per second means this device is overloaded (pauses of over a second are something else and do not count).
 */
export class Overload {
  private slow: boolean[] = [];
  frame(ms: number): boolean { if (ms > 1500) return false; this.slow.push(ms > 70); if (this.slow.length > 30) this.slow.shift(); if (this.slow.length < 30 || this.slow.filter(Boolean).length < 24) return false; this.slow = []; return true; }
}
const chosen = () => !!chosenQuality();
const QUALITY: Record<Quality3D, { ratio: number; shadow: number; grass: number; fps: number; lights: number; bloom: boolean; ao: boolean; soft: boolean }> = {
  low: { ratio: 1, shadow: 0, grass: 0, fps: 0, lights: 0, bloom: false, ao: false, soft: false },
  medium: { ratio: 1.25, shadow: 2048, grass: 12, fps: 30, lights: 3, bloom: false, ao: false, soft: false },
  high: { ratio: 2, shadow: 4096, grass: 26, fps: 60, lights: 6, bloom: true, ao: false, soft: true },
  // APEX 2.3: ambient occlusion on top – deep corners, contact shadows under figures and props
  ultra: { ratio: 2, shadow: 4096, grass: 26, fps: 60, lights: 8, bloom: true, ao: true, soft: true },
};
/** Tiles that burn or glow: their light flickers (fire) or stays steady (magic, lamps). */
const FLICKER = new Set(['campfire', 'brazier', 'hearth', 'forge', 'lava', 'lamppost']);

type Cam = { tx: number; tz: number; yaw: number; pitch: number; dist: number };

/** APEX 3.8 – when the graphics driver drops the picture (memory, sleep, a driver reset), the map is set up again by itself. */
export default function HexScene3D(given: Props) {
  const [life, setLife] = useState(0); return <Scene3D key={life} {...given} onLost={() => window.setTimeout(() => setLife((n) => (n < 6 ? n + 1 : n)), 900)} />;
}
function Scene3D(given: Props & { onLost: () => void }) {
  // APEX 4.2 – while a spell flies, the map still shows how things stood before it struck
  const director = useRef<Director>(null as never), p = useHeldBack(given, () => director.current?.lag ?? 0);
  const gentleRef = useRef(given.gentle); gentleRef.current = given.gentle;
  const lostRef = useRef<(() => void) | null>(null); lostRef.current = p.onLost;
  const wrap = useRef<HTMLDivElement>(null);
  const three = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; ground: THREE.InstancedMesh[]; dynamic: THREE.Group; tokens: THREE.Group; overlay: THREE.Group; effects: THREE.Group; composer?: EffectComposer } | null>(null);
  /** Animated things: grass shader time, swaying crowns, water, running combat effects. */
  const anim = useRef<{ time: { value: number }; crowns: THREE.Object3D[]; flames: THREE.Object3D[]; cards: THREE.Object3D[]; turnMarks: THREE.Object3D[]; wings: THREE.Object3D[]; water: THREE.MeshStandardMaterial[]; lights: THREE.Object3D[]; fauna: Critter[]; fx: Array<{ stage?: boolean; born: number; life: number; update: (age: number) => void; dispose: () => void }>; moves: Move[] }>({ time: { value: 0 }, crowns: [], flames: [], cards: [], turnMarks: [], wings: [], water: [], lights: [], fauna: [], fx: [], moves: [] });
  /** APEX 2.5 – where every figure stood last time (to walk it along its path when it moves). */
  const lastPos = useRef(new Map<string, { k: HexKey; alt: number; pos: THREE.Vector3 }>());
  const walkedIds = useRef(new Map<string, string>());
  /** APEX 2.5 – the smooth ground surface (heights inside a hex for grass, markers …). */
  const terrainRef = useRef<Terrain | null>(null);
  const cam = useRef<Cam>({ tx: 0, tz: 0, yaw: 0.6, pitch: 0.95, dist: 26 });
  const [hover, setHover] = useState<HexKey | null>(null), propTurn = useRef(new Map<HexKey, number>()); // how the thing on a hex stands: who lies or sits there looks the same way
  useEffect(() => { p.onHoverHex?.(hover); }, [hover]); // eslint-disable-line react-hooks/exhaustive-deps
  const quality = useQuality(), prefs = usePrefs(), prefsRef = useRef(prefs); prefsRef.current = prefs;
  const qcfg = QUALITY[quality];
  /** Render on demand: set when anything visible changed (the loop renders, then clears it). */
  const dirty = useRef(true);
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  // any React update (camera move, hover, new tokens …) means: draw again; scene changes re-bake the shadows
  useEffect(() => { dirty.current = true; });
  /** Camera moves only draw again – they no longer re-render the component (APEX 3.0). */
  const redraw = () => { dirty.current = true; };
  // APEX 3.8 – new things bring new graphics programs. They are compiled beside the page while the last picture stays;
  // drawing them at once stopped everything (the first look at a large map for more than ten seconds).
  const fresh = useRef(true), holding = useRef(0), [painting, setPainting] = useState(true);
  const prepare = (t: NonNullable<typeof three.current>) => {
    fresh.current = false; const r = t.renderer, before = r.info.programs?.length ?? 0, was = r.getRenderTarget(); r.setRenderTarget(t.composer?.readBuffer ?? null);
    let done: Promise<unknown>; try {
      if (r.extensions.has('KHR_parallel_shader_compile')) done = r.compileAsync(t.scene, t.camera);
      else { // no help from the browser: one program after the other, with the page in between
        r.compile(t.scene, t.camera); const list = (r.info.programs ?? []).slice(before) as Array<{ getUniforms?: () => unknown }>;
        done = (async () => { for (const x of list) { await new Promise((ok) => window.setTimeout(ok, 0)); try { x.getUniforms?.(); } catch { /* gone meanwhile */ } } })();
      }
    } catch { done = Promise.resolve(); } r.setRenderTarget(was);
    if ((r.info.programs?.length ?? 0) === before) { setPainting(false); return; }
    holding.current++; void Promise.race([done, new Promise((ok) => window.setTimeout(ok, 20000))]).catch(() => undefined).then(() => { holding.current--; if (!holding.current) setPainting(false); t.renderer.shadowMap.needsUpdate = true; redraw(); });
  };
  const ox = p.map.width / 2, oy = p.map.height / 2;
  const height = useMemo(() => heightLookup(p.map), [p.map.hex]); // eslint-disable-line react-hooks/exhaustive-deps
  const tiles = useMemo(() => (p.map.hex ? decodeTiles(p.map.hex) : new Map<HexKey, TileDef>()), [p.map.hex]);
  const fogOf = useMemo(() => {
    const out = new Map<HexKey, string>();
    if (p.map.hex) hexesInRange(ORIGIN, p.map.hex.radius).forEach((h, i) => out.set(hexKey(h), p.fog ? p.fog[i] ?? 'v' : 'v'));
    return out;
  }, [p.map.hex, p.fog]);
  // APEX 3.0 – the land is rebuilt when new ground is discovered; what is seen or only remembered is light (fog3d.ts)
  const roofsKey = JSON.stringify(p.map.roofs ?? null);
  const knownKey = p.fog ? p.fog.replace(/[^.]/g, 'k') : '';
  const sightRef = useRef<SightFog | null>(null);
  // APEX 3.2 – the plants and rocks arrive a moment later; the map is built again with them
  const [people, setPeople] = useState(() => !!rigData());
  useEffect(() => (people ? undefined : loadRig(() => setPeople(true))), [people]);
  const [beasts, setBeasts] = useState(beastsReady());
  useEffect(() => (beasts ? undefined : loadBeasts(() => setBeasts(true))), [beasts]);
  // APEX 3.3 – furniture and wares; roofs over rooms (open where someone is inside)
  const [kit, setKit] = useState(propsReady);
  useEffect(() => (kit ? undefined : loadProps(() => setKit(true))), [kit]);
  const [roofs, setRoofs] = useState<'auto' | 'on' | 'off'>(() => { try { const v = localStorage.getItem('apex.3d.roofs'); if (v === 'on' || v === 'off') return v; } catch { /* private mode */ } return 'auto'; });
  const roofList = useRef<Array<{ obj: THREE.Object3D; inside: Set<HexKey>; /** foes' banners in the house: on the roof while it is on */ flags?: THREE.Object3D[] }>>([]);
  const [plants, setPlants] = useState(natureReady);
  useEffect(() => (plants ? undefined : loadNature(() => setPlants(true))), [plants]);
  const top = (k: HexKey) => BASE + height(k) * LEVEL;
  const stageHost = useRef<() => StageHost | null>(() => null); stageHost.current = () => { const t = three.current; if (!t) return null; return { effects: t.effects, figure: (a) => (a ? t.tokens.children.find((c) => c.userData.tokenId === a.replace(/^(pc|npc)-/, '')) : undefined), px: (t.renderer.domElement.height || 900) / (2 * Math.tan((t.camera.fov * Math.PI) / 360)), place: (q) => { const k = hexKey(hexAt(p.map, q)), w = toWorld(center(parseKey(k))); return new THREE.Vector3(w.x, top(k), w.z); },
    ground: (x, z) => { const k = hexKey(fromPixel(x * HEX_SIZE, z * HEX_SIZE, HEX_SIZE)), w = toWorld(center(parseKey(k))); return terrainRef.current?.surfaceY(k, x - w.x, z - w.z) || top(k); } }; };
  if (!director.current) director.current = new Director(() => stageHost.current());
  // APEX 2.1 – the map's colour scheme recolours ground, props and grass in 3D like on the 2D map
  const nodesKey = p.map.nodes.map((n) => `${n.id}:${Math.round(n.x)}:${Math.round(n.y)}:${n.kind}:${n.lightFt ?? ''}`).join('|');
  const pKey = paletteKey(p.map.palette);
  // APEX 2.5 – season and snow tint the map like a colour scheme does
  const season = p.env?.season, snow = Math.round((p.env?.snow ?? 0) * 20) / 20;
  const seasonal = (season && season !== 'summer') || snow > 0;
  const recolor = useMemo(() => {
    if (!p.map.palette && !seasonal) return null;
    const fn = p.map.palette ? gradientMap(p.map.palette) : null;
    const mats = new Map<THREE.Material, THREE.Material>();
    // things carry their snow on top (fog3d.ts), the ground is covered; what is hot or under a roof stays bare
    const tint = (c: THREE.Color, share: number) => { if (fn) { const [r, g, b] = fn([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]); c.setRGB(r / 255, g / 255, b / 255); } return seasonal ? seasonTint(c, share ? season : season === 'winter' ? undefined : season, snow * share) : c; };
    const color = (c: THREE.Color) => tint(c, 1);
    const material = (m: THREE.Material) => {
      const std = m as THREE.MeshStandardMaterial;
      if (!std.isMeshStandardMaterial || (std.emissiveIntensity > 0 && std.emissive.getHex() !== 0)) return m;
      let hit = mats.get(m);
      if (!hit) { const c = std.clone(); tint(c.color, 0.22); hit = c; mats.set(m, c); }
      return hit;
    };
    return { color, dry: (c: THREE.Color) => tint(c, 0), material };
  }, [pKey, season, snow]); // eslint-disable-line react-hooks/exhaustive-deps
  // APEX 3.7 – what is built here is made of the stuff of the land (crafts.ts); the land itself keeps its colours
  const cKey = paletteKey(p.map.craft), craft = useMemo(() => {
    if (!p.map.craft) return null; const fn = gradientMap(p.map.craft), mats = new Map<THREE.Material, THREE.Material>();
    const color = (c: THREE.Color) => { const [r, g, b] = fn([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]); return c.setRGB(r / 255, g / 255, b / 255); };
    const material = (m: THREE.Material) => { const std = m as THREE.MeshStandardMaterial; if (!std.isMeshStandardMaterial || (std.emissiveIntensity > 0 && std.emissive.getHex() !== 0)) return m; let hit = mats.get(m); if (!hit) { const c = std.clone(); color(c.color); hit = c; mats.set(m, c); } return hit; };
    return { fn, color, material };
  }, [cKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const turnKey = p.map.hex?.turns ?? '', turned = useMemo(() => turnsOf(p.map.hex), [turnKey, p.map.hex?.radius]); // eslint-disable-line react-hooks/exhaustive-deps
  // APEX 3.7 – where neither snow nor rain falls: under roofs (upper floors included) and beside anything hot
  const shelter = useMemo(() => {
    const out = new Set<HexKey>(), hot = /lava|magma|ventrock|firegeyser|^fire$|campfire|firebowl|brazier|forge|hearth|hotspring|charred/; for (const [k, t2] of tiles) if (hot.test(t2.id)) out.add(k);
    for (const b of findBuildings(tiles)) for (const r of b.rooms) for (const k of r) out.add(k); for (const r of p.map.roofs ?? []) for (const [q, rr, w] of r) if (w !== 1) out.add(hexKey({ q, r: rr })); return out;
  }, [tiles, p.map.roofs]);
  const snowLand = useMemo(() => { let n = 0; for (const t2 of tiles.values()) if (t2.id === 'snow' || t2.id === 'ice') n++; return n > tiles.size * 0.25 ? 0.75 : 0; }, [tiles]);
  const scenePoint = (k: HexKey) => { const c = center(parseKey(k)); return { x: c.x + ox, y: c.y + oy }; };

  // --- renderer, lights, camera (once)
  useEffect(() => {
    const el = wrap.current!;
    const lean = readQuality() === 'low' && ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4; // APEX 4.1: smoothing holds the picture four times over
    const renderer = new THREE.WebGLRenderer({ antialias: !lean, alpha: false, powerPreference: lean ? 'default' : 'high-performance' });
    renderer.debug.checkShaderErrors = false; // asking the driver for its log blocks the page while a new material appears
    // APEX 1.9: sharper picture – at least 1.5× supersampling, filmic tone mapping, larger shadow map
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[readQuality()].ratio * Math.max(1, window.devicePixelRatio || 1)));
    renderer.shadowMap.autoUpdate = false; // shadows are re-baked only when the scene changes
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
    const hemi = new THREE.HemisphereLight(0xfff4dd, 0x2a2f2a, 0.9);
    const sun = new THREE.DirectionalLight(0xfff0d0, 1.6);
    sun.position.set(-30, 60, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 200 });
    scene.add(hemi, sun);
    // APEX 2.11: a cool light from behind outlines figures against the ground (no shadows)
    const rim = new THREE.DirectionalLight(0x9ab4d8, 0.45); rim.name = 'rim'; rim.position.set(30, 35, -40);
    const dynamic = new THREE.Group(), tokens = new THREE.Group(), overlay = new THREE.Group(), effects = new THREE.Group();
    scene.add(dynamic, tokens, overlay, effects, rim);
    three.current = { renderer, scene, camera, ground: [], dynamic, tokens, overlay, effects };
    if (import.meta.env.DEV || localStorage.getItem('apex.debug3d')) (window as unknown as { __apex3d?: unknown }).__apex3d = three.current; // dev: inspect the scene from tests
    const resize = () => { const w = el.clientWidth || 600, h = el.clientHeight || 400; renderer.setSize(w, h, false); three.current?.composer?.setSize(w, h); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%'; camera.aspect = w / h; camera.updateProjectionMatrix(); redraw(); };
    const lost = (e: Event) => { e.preventDefault(); lostRef.current?.(); }; renderer.domElement.addEventListener('webglcontextlost', lost);
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    return () => { renderer.domElement.removeEventListener('webglcontextlost', lost); ro.disconnect(); three.current?.composer?.dispose(); if (three.current) letGo(renderer, three.current.scene); else renderer.dispose(); el.removeChild(renderer.domElement); three.current = null; };
  }, []);

  // --- APEX 2.5: sky, sun and fog from the time of day and the weather (or the map's 3D mood, APEX 2.1)
  const biome = useMemo(() => p.map.land ?? p.lie?.land ?? biomeOf(tiles), [tiles, p.map.land, p.lie?.land]), inside = p.lie?.inside === 'hall' || p.lie?.inside === 'inn';
  const tilesRef = useRef({ tiles, biome }); tilesRef.current = { tiles, biome };
  const layers = useRef<{ mist?: Layer; air?: Layer; feet?: Feet; sign?: Sign }>({}), bossRef = useRef(given.boss); bossRef.current = given.boss; const soles = useRef(new Map<string, { x: number; z: number; way: number; side: number; at: number }>());
  const envRef = useRef<{ sky?: ReturnType<typeof buildSky>; backdrop?: Backdrop; weather?: WeatherFx; light?: Light; recolorFill?: (l: Light) => void }>({});
  const byHand = p.env?.light, clockHour = p.env?.hour;
  const hourNow = byHand === 'dark' ? 0.5 : byHand === 'dim' ? 19.1 : byHand === 'bright' ? (clockHour !== undefined && clockHour >= 7.5 && clockHour <= 17.5 ? clockHour : 12) : clockHour ?? (p.phase === 'night' ? 0.5 : p.phase === 'dusk' ? 19.2 : 12);
  const hourKey = Math.round(hourNow * 4) / 4; // re-light every quarter hour
  const weather = p.env?.weather ?? 'clear';
  const weatherKey = JSON.stringify(weather);
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    const M: Record<string, { bg: number; sky: number; ground: number; hemi: number; sun: number; sunI: number; pos: [number, number, number]; fog?: [number, number]; exp?: number }> = {
      golden: { bg: 0x3a2a22, sky: 0xffe0b0, ground: 0x4a3a2a, hemi: 1.0, sun: 0xffb46a, sunI: 1.9, pos: [-50, 28, 15], exp: 1.1 },
      overcast: { bg: 0x4a5058, sky: 0xd8e0e8, ground: 0x3a3e40, hemi: 1.25, sun: 0xdfe6ee, sunI: 0.7, pos: [-20, 70, 30], fog: [40, 130] },
      misty: { bg: 0x8a9298, sky: 0xe0e6ea, ground: 0x4a5048, hemi: 1.1, sun: 0xeef2f4, sunI: 0.75, pos: [-20, 60, 30], fog: [18, 75] },
      storybook: { bg: 0x2b3a4a, sky: 0xfff8e8, ground: 0x3a4a2a, hemi: 1.1, sun: 0xfff2d0, sunI: 1.95, pos: [-35, 55, 25], exp: 1.15 },
      gloom: { bg: 0x161c16, sky: 0x8a9a7a, ground: 0x10140e, hemi: 0.5, sun: 0x9ab08a, sunI: 0.55, pos: [-25, 50, 25], fog: [28, 110] },
    };
    const base = planeLight(lightFor(hourKey, weather), biome);
    const m = p.map.mood ? M[p.map.mood] : undefined;
    // a designed mood keeps its look; the sky colours still come from the time of day
    const l: Light = m ? { ...base, hemiSky: m.sky, hemiGround: m.ground, hemi: m.hemi, sun: m.sun, sunI: m.sunI * 1.25 * (base.sunI / 2.3), sunPos: m.pos, exposure: m.exp ?? base.exposure, ...(m.fog ? { fogNear: m.fog[0], fogFar: m.fog[1], fog: m.bg, horizon: m.bg } : {}) } : base;
    const e = envRef.current;
    e.light = l;
    const sky = biomeHasSky(biome);
    e.sky ??= buildSky(); if (e.sky.mesh.parent !== t.scene) t.scene.add(e.sky.mesh, e.sky.stars); // a rebuilt scene keeps its sky (it was black)
    e.sky.mesh.visible = sky; e.sky.stars.visible = sky && l.stars > 0.02;
    e.sky.set(l);
    t.scene.background = sky ? null : new THREE.Color(0x0a0908);
    t.scene.fog = new THREE.Fog(sky ? l.fog : 0x0a0908, l.fogNear, l.fogFar);
    const [hemi, sun] = t.scene.children as [THREE.HemisphereLight, THREE.DirectionalLight];
    hemi.color.setHex(l.hemiSky); hemi.groundColor.setHex(l.hemiGround); hemi.intensity = l.hemi;
    sun.color.setHex(l.sun); sun.intensity = l.sunI; sun.position.set(...l.sunPos);
    const rim = t.scene.getObjectByName('rim') as THREE.DirectionalLight | undefined;
    if (rim) { rim.position.set(-l.sunPos[0], Math.abs(l.sunPos[1]) * 0.6 + 10, -l.sunPos[2] - 30); rim.intensity = 0.25 + Math.min(0.35, l.sunI * 0.2); }
    t.renderer.toneMappingExposure = l.exposure;
    e.backdrop?.set(l, season, snow);
    e.recolorFill?.(l);
    t.renderer.shadowMap.needsUpdate = true;
    dirty.current = true;
    redraw();
  }, [hourKey, weatherKey, p.map.mood, biome, season, snow]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- APEX 2.5: the land beyond the map's edge and the horizon (per biome)
  useEffect(() => {
    const t = three.current;
    if (!t || !p.map.hex) return;
    const e = envRef.current;
    if (e.backdrop) { t.scene.remove(e.backdrop.group); e.backdrop.dispose(); }
    const R = p.map.hex.radius;
    e.backdrop = buildBackdrop(biome, (R + 5) * 1.5, BASE - BOARD_LIFT - 0.04, (R * 7 + tiles.size) % 97 + 1);
    // the plain starts inside the skirt of hexes around the map (see the terrain effect), so there is no gap
    const plain = e.backdrop.group.children[0] as THREE.Mesh;
    // APEX 3.2 – the land goes on: the same painted ground, and real trees on it
    if (biome !== 'cave' && biome !== 'underdark') { const pm = plain.material as THREE.MeshStandardMaterial; pm.map = surfaceTexture(/^(desert|snow|sky|heaven|sea)$/.test(biome) ? 'smooth' : /^(hell|ember|shadow|volcanic|clockwork)$/.test(biome) ? 'earth' : 'grass'); groundSurface(pm); pm.needsUpdate = true; }
    if (natureReady()) {
      const simple = e.backdrop.group.getObjectByName('simple-trees'); if (simple) simple.visible = false;
      const kinds: Partial<Record<Biome, Array<[string, number, string]>>> = {
        forest: [['CommonTree_1', 0.95, '#6a9a3a'], ['CommonTree_2', 0.9, '#74a23c'], ['Pine_1', 1, '#3f7a44'], ['Pine_5', 0.85, '#437c42'], ['Bush_Large', 0.8, '#5f8f38']], plains: [['CommonTree_1', 0.9, '#78a83c'], ['CommonTree_5', 0.9, '#80ad42'], ['Bush_Large', 0.7, '#6b9a3c'], ['Rock_Medium_1', 0.7, '#fff']],
        town: [['CommonTree_2', 0.9, '#78a83c'], ['Bush_Large', 0.7, '#6b9a3c']], swamp: [['DeadTree_2', 0.55, '#fff'], ['Bush_Large', 0.8, '#66803a'], ['TwistedTree_2', 0.36, '#768a40']], snow: [['Pine_1', 1, '#4a765c'], ['Pine_2', 1, '#4f7c60'], ['Rock_Big_2', 0.7, '#fff']],
        coast: [['CommonTree_5', 0.9, '#80ad42'], ['Rock_Medium_3', 0.8, '#fff']], highland: [['Pine_4', 0.8, '#437c42'], ['Rock_Big_1', 0.9, '#fff'], ['Rock_Big_2', 0.9, '#fff']], shadow: [['DeadTree_2', 0.6, '#8a8a92'], ['DeadTree_1', 0.6, '#8a8a92'], ['Rock_Big_2', 0.8, '#fff']], fey: [['CommonTree_1', 0.95, '#c79ae0'], ['CommonTree_5', 0.9, '#9ac0ec'], ['Bush_Large', 0.8, '#e0a0c8']], jungle: [['CommonTree_2', 1.15, '#4f8f36'], ['TwistedTree_2', 0.5, '#5a9a3c'], ['Bush_Large', 1, '#4f8a34']], volcanic: [['DeadTree_1', 0.55, '#6a5a54'], ['Rock_Big_1', 1, '#fff']], redrock: [['Rock_Big_1', 1.2, '#fff'], ['Rock_Big_2', 1.2, '#fff']], hell: [['Rock_Big_1', 1.3, '#fff'], ['DeadTree_1', 0.6, '#4a3030']], ember: [['Rock_Big_2', 1.3, '#fff']],
        desert: [['Rock_Big_2', 1.1, '#fff'], ['DeadTree_1', 0.5, '#fff'], ['Rock_Big_1', 1, '#fff']],
      };
      const full = kinds[biome] ?? [], list = qcfg.shadow ? full : full.filter(([m]) => /CommonTree_5|Pine_5|Rock/.test(m)), pl = new Planter(), n = !list.length ? 0 : Math.round((biome === 'forest' ? 130 : biome === 'desert' ? 24 : 60) * (qcfg.shadow ? qcfg.bloom ? 1 : 0.6 : 0.3)), r0 = (R + 6) * 1.55; let s = R * 991 + tiles.size;
      const rnd = () => { s = (s * 16807 + 7) % 2147483647; return s / 2147483647; };
      for (let i = 0; i < n; i++) { const a = rnd() * 6.283, r = r0 + rnd() ** 1.7 * 70, [name, k, c] = list[Math.floor(rnd() * list.length)], leaf = new THREE.Color(c).offsetHSL((rnd() - 0.5) * 0.05, 0, (rnd() - 0.5) * 0.08); if (recolor) recolor.color(leaf); pl.add(name, Math.cos(a) * r, BASE - BOARD_LIFT - 0.1, Math.sin(a) * r, rnd() * 6.283, k * (0.8 + rnd() * 0.5), leaf); }
      for (const m of pl.build({ time: anim.current.time, rock: rockLook(biome), leaves: qcfg.shadow ? 0.5 : 0.3, sway: false, shadow: false, simple: true, own: (x) => x })) e.backdrop.group.add(m);
    }
    // APEX 3.5 – the board stands in a carved wooden frame; the land around it lies lower
    const frame = buildFrame(R, BASE); t.scene.add(frame);
    t.scene.add(e.backdrop.group);
    if (e.light) e.backdrop.set(e.light, season, snow);
    dirty.current = true;
    return () => { t.scene.remove(frame); disposeFrame(frame); if (e.backdrop) { t.scene.remove(e.backdrop.group); e.backdrop.dispose(); e.backdrop = undefined; } };
  }, [biome, p.map.hex?.radius, plants, recolor, quality]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- APEX 2.5: clouds, rain and snow
  useEffect(() => {
    const t = three.current;
    if (!t || !p.map.hex) return;
    const e = envRef.current;
    const fx = buildWeather(weather, e.light ?? lightFor(hourKey, weather), p.map.hex.radius * 1.8, quality === 'low' ? 0.4 : quality === 'medium' ? 0.7 : 1);
    e.weather = fx;
    t.scene.add(fx.group);
    dirty.current = true;
    return () => { t.scene.remove(fx.group); fx.dispose(); if (e.weather === fx) e.weather = undefined; };
  }, [weatherKey, p.map.hex?.radius, quality]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- APEX 4.10: what hangs in the air and who has walked here
  const nightNow = hourKey < 5.6 || hourKey > 19.6, airOn = prefs.air && quality !== 'low';
  useEffect(() => {
    const t = three.current; if (!t || !airOn || !p.map.hex) return; const l = buildAir(biome, nightNow, inside, quality === 'medium' ? 0.6 : 1); layers.current.air = l; t.scene.add(l.group); dirty.current = true;
    return () => { t.scene.remove(l.group); l.dispose(); if (layers.current.air === l) layers.current.air = undefined; };
  }, [biome, nightNow, inside, airOn, quality, !!p.map.hex]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = three.current; if (!t) return; const f = new Feet(); layers.current.feet = f; t.scene.add(f.group); return () => { t.scene.remove(f.group); f.dispose(); if (layers.current.feet === f) layers.current.feet = undefined; }; }, []);
  useEffect(() => { layers.current.feet?.clear(); soles.current.clear(); }, [p.label]);

  // --- quality: resolution and shadows follow the setting
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    const dpr = window.devicePixelRatio || 1;
    t.renderer.setPixelRatio(quality === 'high' ? Math.min(2.5, Math.max(1.5, dpr)) : quality === 'ultra' ? Math.min(2, Math.max(1.5, dpr)) : quality === 'medium' ? Math.min(dpr, 1.25) : 1);
    t.renderer.shadowMap.type = qcfg.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    // post-processing: bloom on glowing things (fire, magic, lit windows), ambient occlusion on ultra
    t.composer?.dispose(); t.composer = undefined;
    if (qcfg.bloom || qcfg.ao) {
      const el0 = wrap.current; const w = el0?.clientWidth || 600, h = el0?.clientHeight || 400;
      const composer = new EffectComposer(t.renderer);
      composer.addPass(new RenderPass(t.scene, t.camera));
      if (qcfg.ao) { const ao = new SpriteSafeGTAO(t.scene, t.camera, w, h); ao.blendIntensity = 0.85; composer.addPass(ao); }
      if (qcfg.bloom) composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.55, 0.45, 0.82));
      composer.addPass(new OutputPass());
      composer.addPass(new ShaderPass(GradeShader));
      composer.setSize(w, h);
      t.composer = composer;
    }
    t.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; }); fresh.current = true;
    t.renderer.shadowMap.enabled = qcfg.shadow > 0;
    const sun = t.scene.children[1] as THREE.DirectionalLight;
    sun.castShadow = qcfg.shadow > 0;
    if (qcfg.shadow && sun.shadow.mapSize.x !== qcfg.shadow) { sun.shadow.mapSize.set(qcfg.shadow, qcfg.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    t.renderer.shadowMap.needsUpdate = true;
    const el = wrap.current; if (el) { const w = el.clientWidth || 600, h = el.clientHeight || 400; t.renderer.setSize(w, h, false); }
    dirty.current = true;
  }, [quality]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- terrain columns (instanced) and props (walls, trees, boulders)
  const builtOnce = useRef(false);
  const ownMats = useRef<THREE.Material[]>([]);
  const staleMats = useRef<THREE.Material[]>([]);
  useEffect(() => {
    const build = () => {
    const t = three.current;
    if (!t || !p.map.hex) return;
    const sight = (sightRef.current ??= new SightFog());
    // free what the last build made (textures are shared and stay)
    t.dynamic.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); });
    // APEX 3.1: the materials of the last build live until the next one – freeing them at once also freed their shader
    // programs, and every hex uncovered in the fog compiled all of them again
    for (const m of staleMats.current) m.dispose();
    staleMats.current = ownMats.current;
    ownMats.current = [];
    const mine = <M extends THREE.Material>(m: M): M => { ownMats.current.push(m); return sight.patch(m); };
    t.dynamic.clear();
    anim.current.crowns = []; anim.current.flames = []; anim.current.water = []; anim.current.lights = []; anim.current.fauna = [];
    for (const g of t.ground) { t.scene.remove(g); g.geometry.dispose(); }
    t.ground = [];
    const keys = [...tiles.keys()].filter((k) => fogOf.get(k) !== '.');
    const shape = new THREE.Shape();
    for (let i = 0; i < 6; i++) { const c = corner(0, 0, 1.0, i); if (i === 0) shape.moveTo(c.x, c.y); else shape.lineTo(c.x, c.y); }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
    geo.rotateX(Math.PI / 2); // extrude downwards along -y, shape lies in x/z
    geo.translate(0, 1, 0); // top face at y = 1, bottom at 0
    // APEX 2.0: one instanced mesh per surface family (grass, earth, flagstones, planks, cobbles, marble, carpet …);
    // tops textured and tinted by the tile colour, sides as layered rock
    const families = new Map<string, HexKey[]>();
    for (const k of keys) { const f = surfaceOf(tiles.get(k)!.id); families.set(f, [...(families.get(f) ?? []), k]); }
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    // APEX 2.5 – the visible ground is one smooth surface (terrain3d.ts); the instanced columns stay invisible for picking
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    const cells = new Map<HexKey, TerrainCell>();
    const famMats = new Map<string, THREE.Material>();
    const surfaceMat = (name: string) => {
      let m = famMats.get(name);
      if (!m) {
        const [fam, fringe] = name.split(':');
        const tex = surfaceTexture(fam === 'fog' || fam === 'skirt' ? 'earth' : fam);
        const sm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: fam === 'marble' ? 0.35 : fam === 'smooth' ? 0.6 : 0.92, metalness: 0.02, map: tex, ...(qcfg.shadow ? { bumpMap: tex, bumpScale: fam === 'marble' || fam === 'carpet' ? 0.6 : fam === 'cobbles' || fam === 'flag' ? 3.2 : 2.2 } : {}) });
        if (fringe) { sm.transparent = true; sm.depthWrite = false; sm.polygonOffset = true; sm.polygonOffsetFactor = -1; sm.polygonOffsetUnits = -1; }
        groundSurface(sm, !!fringe); mine(sm);
        famMats.set(name, sm); m = sm;
      }
      return m;
    };
    // APEX 3.1 – a wall one hex thick is a real wall standing on the ground around it, not a hexagonal block
    const known = new Set(keys);
    // APEX 3.7 – hexes that belong to an upper floor: what stands there stands on boards, never on the grass below
    const tallIndex = new Map(p.map.hex?.tall && p.storey ? hexesInRange(ORIGIN, p.map.hex.radius).map((h, i) => [hexKey(h), i]) : []), aloft = (k: HexKey) => tallIndex.size > 0 && tallOf(p.map.hex!.tall![tallIndex.get(k) ?? -1]).floors > 0;
    const lookAt = (k: HexKey) => (known.has(k) ? tiles.get(k) : undefined);
    const footing = new Map<HexKey, TileDef>();
    for (const k of keys) if (isThinWall(tiles.get(k)!.id, lookAt, k) || RUGS.has(tiles.get(k)!.id) || isHouse(tiles.get(k)!.id) || standsOn(tiles.get(k)!.id) || adapts(tiles.get(k)!.id)) {
      const floorsNear = (r: number) => hexesInRange(parseKey(k), r).map((h) => lookAt(hexKey(h))).filter((x): x is TileDef => !!x && x.cost !== null && !standsOn(x.id) && !adapts(x.id) && !RUGS.has(x.id) && !isWallish(x.id) && x.id !== 'sky' && !/door|gate|water|shallow|stairs|table|bed|pier|bridge|boardwalk|rails|stones|minebeam|lilies/.test(x.id));
      let near = floorsNear(1).length ? floorsNear(1) : floorsNear(2);
      // furniture takes the floor of its own room, never the land behind the wall
      if (!isWallish(tiles.get(k)!.id)) {
        const seen2 = new Set([k]); let ring2 = [k]; near = [];
        for (let i = 0; i < 5 && !near.length && ring2.length; i++) { const next: HexKey[] = []; for (const a of ring2) for (const n of neighbors(parseKey(a)).map(hexKey)) { const x = lookAt(n); if (!x || seen2.has(n) || isWallish(x.id)) continue; seen2.add(n); next.push(n); if (x.cost !== null && !standsOn(x.id) && !RUGS.has(x.id) && !/water|shallow|stairs|pier|bridge|boardwalk|rails|stones|minebeam|lilies/.test(x.id)) near.push(x); } ring2 = next; }
        if (!near.length) near = floorsNear(1);
      }
      // APEX 3.3 – under a house wall lies the land outside; the floor inside is laid up to the wall below
      if (isThinWall(tiles.get(k)!.id, lookAt, k) && near.some((x) => !INDOOR.has(x.id))) near = near.filter((x) => !INDOOR.has(x.id));
      if (aloft(k)) { const boards = hexesInRange(parseKey(k), 3).map(hexKey).filter((n) => aloft(n)).map(lookAt).filter((x): x is TileDef => !!x && INDOOR.has(x.id) && !RUGS.has(x.id)); if (boards.length) near = boards; }
      const count = (x: TileDef) => near.filter((y) => y.id === x.id).length;
      footing.set(k, near.sort((a, b) => count(b) - count(a) || a.id.localeCompare(b.id))[0] ?? tiles.get(k)!);
    }
    for (const [fam, list] of families) {
      const mesh = new THREE.InstancedMesh(geo, pickMat, list.length);
      list.forEach((k, i) => {
        const tile = tiles.get(k)!;
        const w = toWorld(center(parseKey(k)));
        const water = /deep|shallow|water|river|swamp/.test(tile.id);
        const pit = tile.id === 'pit';
        const wallTall = tile.id === 'wall' || tile.id === 'cavewall' ? LEVEL * 2 : 0;
        const h = Math.max(0.12, top(k) - (water ? 0.25 : 0) - (pit ? 0.3 : 0) + wallTall);
        m4.compose(new THREE.Vector3(w.x, 0, w.z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1));
        mesh.setMatrixAt(i, m4);
        col.set(pit ? '#141210' : tile.fill);
        const made = craft && !roleOf(tile.id), bare = shelter.has(k), paintIt = (c: THREE.Color) => (bare ? recolor!.dry(c) : recolor!.color(c)); if (made && !pit) craft.color(col); if (recolor && !pit) paintIt(col);
        col.offsetHSL(0, 0, (((parseKey(k).q * 7 + parseKey(k).r * 13) % 5) - 2) * 0.008);
        const under = footing.get(k);
        if (under) { col.set(under.fill); if (craft && !roleOf(under.id)) craft.color(col); if (recolor) paintIt(col); }
        // the bed of a stream: sand and mud, darker where it is deep
        const bed = water && !/bridge|pier/.test(tile.id);
        if (bed) { col.set(/deep|canal/.test(tile.id) ? '#3c5a55' : /swamp/.test(tile.id) ? '#4d5030' : '#a5946a'); if (recolor) recolor.color(col); }
        const ground = under ? surfaceOf(under.id) : bed ? 'earth' : fam;
        if (tile.id === 'sky') { cells.set(k, { top: BASE + 0.03, family: 'smooth', color: new THREE.Color(0xdfeaf4).multiplyScalar(0.96 + (((parseKey(k).q * 5 + parseKey(k).r * 3) % 4 + 4) % 4) * 0.014), wavy: true, kind: 'sky', air: true }); return; }
        cells.set(k, { top: under ? top(k) : bed ? top(k) - (/deep|canal/.test(tile.id) ? 0.62 : 0.34) : h, family: ground, color: col.clone(), apart: (wallTall > 0 && !under) || pit, wavy: !under && !bed && (ground === 'grass' || ground === 'earth'), kind: kindOf(under?.id ?? tile.id), rank: under && isThinWall(tile.id, lookAt, k) ? 0 : rankOf(ground) });
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData.keys = list;
      t.scene.add(mesh);
      t.ground.push(mesh);
    }
    // APEX 2.5 – hexes nobody can see are not an abyss: they continue the land at the height of their known
    // neighbours, in a plain fog colour (parchment by day, ash at dusk, dark at night). Around the map a skirt of
    // land rings (the edge's colours, heights fading to the plain) leads into the horizon instead of a cliff edge.
    const fogMat = surfaceMat('fog') as THREE.MeshStandardMaterial;
    // APEX 3.3 – what stands at the edge goes on behind it: woods stay woods, a town has more houses
    let mist: ReturnType<typeof buildMist> | null = null;
    const beyond: Array<{ k: HexKey; ring: number; edge: TileDef }> = [];
    {
      const R = p.map.hex.radius;
      const known = new Map<HexKey, number>();
      for (const k of keys) known.set(k, aloft(k) ? Math.max(0, height(k) - Math.min(p.storey ?? 0, tallOf(p.map.hex.tall![tallIndex.get(k)!]).floors) * STOREY_LEVELS) : height(k));
      const unknown = hexesInRange(ORIGIN, R).map(hexKey).filter((k) => !known.has(k));
      const skirt = hexesInRange(ORIGIN, R + 6).filter((h) => distance(h, ORIGIN) > R).map(hexKey);
      // heights: spread inwards from known hexes ring by ring (unknown), then fade out towards the plain (skirt)
      const est = new Map<HexKey, number>(known);
      let open = [...unknown, ...skirt];
      for (let pass = 0; pass < 40 && open.length; pass++) {
        const next: HexKey[] = [], found: Array<[HexKey, number]> = [];
        for (const k of open) {
          const ns = hexesInRange(parseKey(k), 1).map(hexKey).filter((n) => n !== k && est.has(n));
          if (!ns.length) { next.push(k); continue; }
          const avg = ns.reduce((s2, n) => s2 + est.get(n)!, 0) / ns.length;
          const ring = Math.max(0, distance(parseKey(k), ORIGIN) - R);
          found.push([k, ring > 0 ? Math.max(0, Math.round(avg * (1 - ring / 6) * 5) / 5) : Math.round(avg * 5) / 5]);
        }
        for (const [k, v] of found) est.set(k, v);
        if (next.length === open.length) break;
        open = next;
      }
      if (unknown.length) {
        const mesh = new THREE.InstancedMesh(geo, pickMat, unknown.length);
        unknown.forEach((k, i) => {
          const w = toWorld(center(parseKey(k))), h = BASE + (est.get(k) ?? 0) * LEVEL;
          m4.compose(new THREE.Vector3(w.x, 0, w.z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1)); mesh.setMatrixAt(i, m4);
          cells.set(k, { top: h, family: 'fog', color: new THREE.Color(1, 1, 1).multiplyScalar(0.94 + ((((parseKey(k).q * 7 + parseKey(k).r * 13) % 5) + 5) % 5) * 0.03), wavy: true, kind: 'fog' });
        });
        mesh.instanceMatrix.needsUpdate = true; mesh.userData.keys = unknown;
        t.scene.add(mesh); t.ground.push(mesh);
        // APEX 3.3 – mist drifts over what nobody has seen
        mist = buildMist(unknown, (k) => BASE + (est.get(k) ?? 0) * LEVEL, anim.current.time); t.dynamic.add(mist.mesh);
      }
      for (const k of skirt) {
        const h = parseKey(k), ring = distance(h, ORIGIN) - R;
        const edge = hexesInRange(h, ring).map(hexKey).find((n) => tiles.has(n) && fogOf.get(n) !== '.');
        const c = edge ? new THREE.Color(tiles.get(edge)!.fill) : landColour(biome, undefined, 0);
        if (edge && /wall|water|deep|shallow|river|lava|pit|chasm|^sky$|styx/.test(tiles.get(edge)!.id)) c.copy(landColour(biome, undefined, 0));
        if (recolor) recolor.color(c);
        // (a factor, not a difference: dark greens must not turn black) – and towards the horizon it takes the land's colour
        c.multiplyScalar(1 + ((((h.q * 5 + h.r * 11) % 5) + 5) % 5 - 2) * 0.03).lerp(landColour(biome, season, snow), Math.min(1, (ring / 7) ** 1.3));
        const sea = !!edge && /deep|river|swampwater/.test(tiles.get(edge)!.id); if (sea) c.set(0x3c5a55);
        // the first ring closes the board up to the frame (cut level, so hills show their inside there); beyond it the land lies lower
        const rolling = Math.sin(h.q * 1.3 + h.r * 0.7) * 0.16 + Math.sin(h.r * 1.9 - h.q * 0.4) * 0.12;
        cells.set(k, { top: ring === 1 ? BASE + (sea ? -0.3 : 0.02) : BASE - BOARD_LIFT + (sea ? -0.4 : ring >= 6 ? -0.1 : rolling * (1 - ring / 7)), apart: false, family: 'skirt', color: c, wavy: true, kind: 'fog', air: biome === 'sky' || biome === 'heaven' });
        if (edge && ring > 2) beyond.push({ k, ring, edge: tiles.get(edge)! });
      }
      // APEX 3.6 – clouds drift through the open air between the islands
      const air = keys.filter((k) => tiles.get(k)!.id === 'sky');
      if (air.length) { const R1 = p.map.hex.radius, below = new THREE.Mesh(new THREE.CircleGeometry(R1 * 1.62, 6), mine(new THREE.MeshStandardMaterial({ color: 0xcfdeec, roughness: 1 }))); below.rotation.set(-Math.PI / 2, 0, Math.PI / 6 + Math.PI / 6); below.position.y = BASE - 0.02; t.dynamic.add(below); const c = buildMist(keys, () => BASE + 0.1, anim.current.time); c.colour(new THREE.Color(0xa9c6e2), new THREE.Color(0xffffff)); t.dynamic.add(c.mesh); }
      envRef.current.recolorFill = (l) => { const u = unknownColour(l); fogMat.color.copy(u).lerp(new THREE.Color(0x39423c), 0.7).multiplyScalar(0.55); mist?.colour(u.clone().multiplyScalar(0.3).lerp(new THREE.Color(0x232a38), 0.45), u.clone().lerp(new THREE.Color(l.fog), 0.35).multiplyScalar(0.8)); };
      if (envRef.current.light) envRef.current.recolorFill(envRef.current.light);
    }
    // APEX 3.5 – every drop gets a face that fits what lies around it
    for (const [k, c] of cells) {
      const t2 = known.has(k) ? footing.get(k) ?? tiles.get(k)! : undefined, rim = neighbors(parseKey(k)).map(hexKey).reduce((d, n) => Math.max(d, c.top - (cells.get(n)?.top ?? c.top)), 0);
      if (rim < 0.3) continue;
      if (aloft(k)) { c.cliff = 'masonry'; continue; }
      c.cliff = c.apart && t2 && /^wall$/.test(tiles.get(k)!.id) ? 'masonry' : cliffStyle(k, (n) => (known.has(n) ? footing.get(n) ?? tiles.get(n) : undefined), biome, rim / LEVEL);
      c.turf = !c.apart && (c.family === 'grass' || c.family === 'skirt' && biome !== 'cave' || /snow|sand|dune/.test(t2?.id ?? '')) && c.cliff !== 'timber';
    }
    // one face of rock stays one face: a hex follows the rims next to it
    for (let pass = 0; pass < 2; pass++) {
      const next = new Map<HexKey, NonNullable<TerrainCell['cliff']>>();
      for (const [k, c] of cells) { if (!c.cliff || c.cliff === 'masonry' || c.cliff === 'timber') continue; const n = new Map([[c.cliff, 1.4]]); for (const o of neighbors(parseKey(k)).map(hexKey)) { const s2 = cells.get(o)?.cliff; if (s2 && s2 !== 'masonry' && s2 !== 'timber') n.set(s2, (n.get(s2) ?? 0) + (s2 === 'earth' ? 0.8 : 1)); } next.set(k, [...n].sort((a, b) => b[1] - a[1])[0][0]); }
      for (const [k, v] of next) cells.get(k)!.cliff = v;
    }
    const cliffMats = new Map<string, THREE.Material>();
    const cliffMat = (part: string) => {
      let m = cliffMats.get(part);
      if (!m) { const c = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: part === 'ice' ? 0.35 : 0.95, metalness: 0, side: THREE.DoubleSide }); if (recolor && part !== 'turf' && part !== 'masonry') c.color.set(0xffffff); m = mine(c); cliffMats.set(part, m); }
      return m;
    };
    const terrain = buildTerrain(cells, LEVEL * 1.01, surfaceMat, cliffMat, BASE - 2.4, !!qcfg.shadow);
    terrainRef.current = terrain;
    for (const m of terrain.meshes.values()) t.dynamic.add(m);
    // APEX 3.3 – floors run on to the wall: the inner part of every wall hex takes the floor of the room next to it
    {
      const inner = new Map<string, { pos: number[]; col: number[] }>(), fc = new THREE.Color();
      for (const k of keys) {
        if (!isThinWall(tiles.get(k)!.id, lookAt, k)) continue;
        const ns = neighbors(parseKey(k)).map(hexKey), w = toWorld(center(parseKey(k))), cs = terrain.corners(k), y = top(k) + 0.014, links = new Set(linksOf(lookAt, k).links);
        const inside = (d: number) => { const n = ns[(d + 6) % 6], t2 = footing.get(n) ?? lookAt(n); return t2 && !isWallish(lookAt(n)?.id ?? '') && INDOOR.has(t2.id) ? t2 : null; };
        const lay = (f: TileDef, pts: Array<{ x: number; z: number }>) => { const fam = surfaceOf(f.id), b = inner.get(fam) ?? { pos: [], col: [] }; inner.set(fam, b); fc.set(f.fill); if (craft) craft.color(fc); if (recolor) recolor.dry(fc); for (const q of pts) { b.pos.push(q.x, y, q.z); b.col.push(fc.r, fc.g, fc.b); } };
        for (let i = 0; i < 6; i++) {
          const d = (6 - i) % 6, a = cs[i], b = cs[(i + 1) % 6], m = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, own = inside(d);
          if (own && !links.has(d)) lay(own, [w, b, a]);
          else if (links.has(d) || !own) { const l = inside(d + 1), r = inside(d - 1); if (links.has(d)) { if (l && !links.has((d + 1) % 6)) lay(l, [w, m, a]); if (r && !links.has((d + 5) % 6)) lay(r, [w, b, m]); } }
        }
      }
      for (const [fam, b] of inner) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); const m = new THREE.Mesh(g, surfaceMat(fam)); m.receiveShadow = true; t.dynamic.add(m); }
    }
    // props of every tile: trees, pines, bushes, rocks, furniture, fires, ruins … (merged below)
    const props = new THREE.Group(); const crowns = new Map<HexKey, THREE.Object3D>();
    // APEX 3.0 – props join up with their neighbours (only with known ground: nothing hidden shows)
    const seen = new Set(keys);
    const look = (k: HexKey) => (seen.has(k) ? tiles.get(k) : undefined);
    const planter = natureReady() ? new Planter() : null;
    const tintLeaf = (c: THREE.Color) => { if (recolor) recolor.color(c); return c; };
    for (const k of keys) {
      const tile = tiles.get(k)!;
      const h = parseKey(k);
      const rnd = (i: number) => { const v = Math.sin((h.q * 73.1 + h.r * 19.7 + i * 12.9898)) * 43758.5453; return v - Math.floor(v); };
      const w = toWorld(center(h));
      const edge = qcfg.shadow && !(planter && !isWall(tile.id)) ? edgeDetails(tile.id, look, k, rnd) : null;
      if (edge) { edge.position.set(w.x, top(k), w.z); props.add(edge); }
      if (planter) {
        const water = /deep|shallow|water|river|lilies/.test(tile.id);
        growOn(planter, { id: tile.id, look, k, rnd, x: w.x, z: w.z, y: (dx, dz) => terrain.surfaceY(k, dx, dz) + (water ? 0.16 : 0), biome, tint: tintLeaf, dense: qcfg.grass > 20 ? 1 : qcfg.grass > 0 ? 0.7 : 0.1, light: !qcfg.shadow });
        if (GROWS.has(tile.id)) continue;
      }
      if (isHouse(tile.id)) continue; // whole houses below
      if (kit && RUGS.has(tile.id)) continue; // laid as whole rugs below
      const own = turned.get(k), gate = own !== undefined && GATES.has(tile.id), hand = isWallish(tile.id) && !gate ? undefined : own, joined = hand === undefined || gate ? joinedProp(tile.id, look, k, rnd) : null, wild = !!roleOf(tile.id);
      if (joined?.userData.empty) continue;
      if (joined?.children.length) { if (gate) { const inner = joined.rotation.y ? joined : joined.children.find((c) => c.rotation.y) ?? joined; inner.rotation.y = hand!; } joined.position.set(w.x, top(k), w.z); props.add(joined); const crown = joined.getObjectByName('crown'); if (crown) crowns.set(k, crown); continue; }
      const mid = Math.atan2(-w.x, -w.z), turn = hand ?? (tile.id === 'oldgate' ? (Math.abs(mid) < 1.25 && Math.hypot(w.x, w.z) > 8 ? mid * 0.7 : 0) : tile.id === 'runetable' ? 0 : null) ?? (joined ? (joined.userData.turn as number) : null) ?? facing(tile.id, look, k, rnd(77)) ?? rnd(77) * Math.PI * 2;
      const prop = kitProp(tile.id, rnd, anim.current, surroundings(tile.id, look, k, turn)) ?? tileProp(tile.id, tile.fill, rnd, anim.current);
      if (!prop) continue;
      prop.position.set(w.x, top(k), w.z);
      prop.rotation.y = turn; propTurn.current.set(k, turn);
      if (wild && craft) prop.traverse((o) => { o.userData.wild = true; });
      props.add(prop);
    }
    // APEX 3.3 – rugs that lie as one piece, and roofs over rooms that stand in the open
    const spot = (k: HexKey) => { const w = toWorld(center(parseKey(k))); return { x: w.x, z: w.z, y: top(k) }; };
    if (kit) for (const { id, group } of rugGroups(keys, look)) props.add(buildRug(id, group, spot, look, parseKey(group[0]).q * 7 + parseKey(group[0]).r * 13));
    roofList.current = [];
    // APEX 3.7 – a house with more floors than the one that is shown stands taller outside
    const tallAt = p.map.hex?.tall ? new Map(hexesInRange(ORIGIN, p.map.hex.radius).map((h, i) => [hexKey(h), tallOf(p.map.hex!.tall![i])])) : null, shownFloor = p.storey ?? 0;
    const tallOver = (all: HexKey[]) => { let best = { floors: 0, open: false }; if (tallAt) for (const k of all) { const t2 = tallAt.get(k); if (t2 && t2.floors > best.floors) best = t2; } return { floors: Math.max(0, best.floors - Math.min(shownFloor, best.floors)), open: best.open && best.floors > shownFloor }; };
    const known3 = new Map(keys.map((k) => [k, tiles.get(k)!]));
    const covered = [...findBuildings(known3).filter((b) => b.roof).map((b) => ({ all: [...b.rooms.flat(), ...b.walls.filter((k) => !isHouse(tiles.get(k)!.id))], inside: b.rooms.flat() })), ...(p.map.roofs ?? []).map((r) => ({ all: r.map(([q, rr]) => hexKey({ q, r: rr })), inside: r.filter((x) => x[2] !== 1).map(([q, rr]) => hexKey({ q, r: rr })) }))];
    const roofed = new Set<HexKey>();
    for (const b of covered) {
      if (!b.all.length || b.all.some((k) => roofed.has(k))) continue; b.all.forEach((k) => { roofed.add(k); crowns.get(k)?.removeFromParent(); });
      const base = Math.max(...b.all.map((k) => BASE + height(k) * LEVEL)), seed = parseKey(b.all[0]).q * 31 + b.all.length, over = tallOver(b.all), step = STOREY_LEVELS * LEVEL;
      const eave = base + (over.open ? 0 : WALL_TALL) + over.floors * step, obj = mergeByMaterial(over.floors ? buildTall(b.all, base + (over.floors > 0 ? Math.min(WALL_TALL, step) : 0), eave, over.open, seed, b.all.some((k) => /timber|logwall/.test(tiles.get(k)?.id ?? ''))) : buildRoof(b.all, eave, seed));
      obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const cm = craft ? craft.material(m.material as THREE.Material) : m.material as THREE.Material; m.material = sight.own(recolor ? recolor.material(cm) : cm, true); m.userData.roof = true; } });
      t.dynamic.add(obj); roofList.current.push({ obj, inside: new Set(b.inside) });
    }
    {
      const far = quality === 'low' ? 3 : quality === 'medium' ? 4 : 6, homes: HexKey[] = [], home = new Map<HexKey, string>(), meadow = () => ({ id: 'grass', cost: 1 });
      for (const { k, ring, edge } of beyond) {
        if (ring > far) continue;
        const h = parseKey(k), w = toWorld(center(h)), rnd = (i: number) => { const v = Math.sin(h.q * 91.7 + h.r * 33.1 + i * 12.9898) * 43758.5453; return v - Math.floor(v); }, y = cells.get(k)!.top;
        if (isHouse(edge.id)) { if (rnd(1) < 0.86 - ring * 0.12) { homes.push(k); home.set(k, edge.id); } continue; }
        if (!planter || rnd(2) > 0.95 - ring * 0.11) continue;
        const id = GROWS.has(edge.id) && !/water|lilies|reeds|rubble/.test(edge.id) ? edge.id : /grass|dirt|undergrowth|flowers/.test(edge.id) ? ['tallgrass', 'bush', 'undergrowth', 'flowers', 'tree', 'rocks'][Math.floor(rnd(3) * (biome === 'forest' ? 6 : 4))] : edge.id === 'snow' ? (rnd(4) > 0.7 ? 'pine' : null) : null;
        if (id) growOn(planter, { id, look: meadow as never, k, rnd, x: w.x, z: w.z, y: () => y, biome, tint: tintLeaf, dense: 0.25, light: true });
      }
      for (const group of clusters(homes, (a, b) => home.get(a) === home.get(b))) if (group.length < 14) props.add(buildHouse(home.get(group[0])!, group, cells.get(group[0])!.top, meadow as never, masonry()));
    }
    // APEX 3.2 – neighbouring hexes of one kind of building are one house
    for (const group of clusters(keys.filter((k) => isHouse(tiles.get(k)!.id)), (a, b) => tiles.get(a)!.id === tiles.get(b)!.id && Math.abs(top(a) - top(b)) < 0.6)) props.add(buildHouse(tiles.get(group[0])!.id, group, Math.max(...group.map(top)), look, masonry()));
    if (planter) for (const m of planter.build({ time: anim.current.time, rock: rockLook(biome), leaves: qcfg.shadow ? qcfg.bloom ? 1 : 0.75 : 0.35, sway: qcfg.fps > 0, shadow: qcfg.shadow > 0, simple: !qcfg.bloom, own: mine })) t.dynamic.add(m);
    // APEX 2.1 – performance: all static prop meshes are merged into one mesh per material (a few draw calls instead
    // of thousands); animated parts (crowns, flames, wings) stay separate objects
    props.updateMatrixWorld(true);
    const animated = new Set<THREE.Object3D>([...anim.current.crowns, ...anim.current.flames]);
    for (const o of animated) t.dynamic.attach(o);
    for (const m of batchFire(anim.current.flames)) t.dynamic.add(m);
    // APEX 2.5 – colour scheme / season also on the swaying crowns
    if (recolor) for (const o of anim.current.crowns) o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && m.material) m.material = Array.isArray(m.material) ? m.material.map((x) => recolor.material(x)) : recolor.material(m.material); });
    for (const o of animated) o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && m.material) { if (m.userData.fire || (m.material as THREE.Material & { isShaderMaterial?: boolean }).isShaderMaterial || (m.material as THREE.Material).blending === THREE.AdditiveBlending) return; m.material = Array.isArray(m.material) ? m.material.map((x) => sight.own(x)) : sight.own(m.material); } });
    const furniture = mergeKit(props, (m) => sight.own(m), craft?.fn); if (furniture) t.dynamic.add(furniture);
    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    props.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material)) return;
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((g.attributes.position.count) * 2), 2));
      if (!g.attributes.normal) g.computeVertexNormals();
      const mt = craft && !m.userData.wild ? craft.material(m.material) : m.material, list = buckets.get(mt); if (list) list.push(g); else buckets.set(mt, [g]);
    });
    for (const [material, list] of buckets) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, sight.own(recolor ? recolor.material(material) : material));
      mesh.castShadow = mesh.receiveShadow = true;
      t.dynamic.add(mesh);
    }
    // APEX 4.2 – loose pebbles on earth, rock and between paving
    if (quality !== 'low') {
      const stony = keys.filter((k) => { const d = tiles.get(k)!; return d.cost !== null && /^(earth|cave|cobbles)$/.test(surfaceOf(d.id)) && !/plank|wood|mud|floor$/.test(d.id); }), m = pebbles(stony.map((k) => { const h = parseKey(k), w = toWorld(center(h)), d = tiles.get(k)!; return { x: w.x, z: w.z, seed: h.q * 13.7 + h.r * 5.3 + 400, colour: d.fill, many: surfaceOf(d.id) === 'cobbles' ? 3 : quality === 'medium' ? 6 : 9 }; }), (i, x, z) => terrain.surfaceY(stony[i], x, z));
      if (m) { m.material = sight.own(m.material as THREE.Material); t.dynamic.add(m); }
    }
    // APEX 1.9 – grass: swaying blades on grass and undergrowth (instanced, wind in the vertex shader)
    const grassKeys = keys.filter((k) => /grass|undergrowth|plains|forest|tallgrass/.test(tiles.get(k)!.id));
    if (grassKeys.length && natureReady() && qcfg.grass > 0) {
      // APEX 3.2 – tufts of real grass in the colour of the ground they stand on (thinner where figures stand most: the middle)
      const tufts = new Planter(), per = qcfg.grass > 20 ? 7 : 4, gc = new THREE.Color();
      for (const k of grassKeys) {
        const w = toWorld(center(parseKey(k))), h = parseKey(k), rnd = (i: number) => { const v = Math.sin((h.q * 51.7 + h.r * 87.3 + i * 12.9898)) * 43758.5453; return v - Math.floor(v); };
        for (let i = 0; i < per; i++) {
          const a = rnd(i) * 6.283, r = 0.28 + Math.sqrt(rnd(i + 50)) * 0.66, x = Math.cos(a) * r, z = Math.sin(a) * r;
          gc.set(tiles.get(k)!.fill).offsetHSL((rnd(i + 5) - 0.5) * 0.03, 0.10, 0.09 + (rnd(i + 11) - 0.5) * 0.07); if (recolor) recolor.color(gc);
          tufts.add(i % 3 === 2 ? 'Grass_Wispy_Short' : 'Grass_Common_Short', w.x + x, terrain.surfaceY(k, x, z) - 0.03, w.z + z, rnd(i + 20) * 6.283, 0.2 + rnd(i + 30) * 0.13, gc);
        }
      }
      for (const m of tufts.build({ time: anim.current.time, rock: 'moss', leaves: 1, sway: true, shadow: false, simple: true, own: mine })) t.dynamic.add(m);
    } else if (grassKeys.length && qcfg.grass > 0) {
      const per = qcfg.grass;
      const blade = new THREE.BufferGeometry();
      blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.03, 0, 0, 0.03, 0, 0, 0, 0.32, 0], 3));
      blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
      const gmat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
      const time = anim.current.time;
      gmat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = time;
        sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sway = sin(uTime * 1.7 + wp.x * 0.9 + wp.z * 0.6) * 0.09 + sin(uTime * 3.1 + wp.x * 2.3) * 0.03;
          transformed.x += sway * position.y * 2.2;
          transformed.z += sway * position.y * 1.1;`);
      };
      mine(gmat);
      const grass = new THREE.InstancedMesh(blade, gmat, grassKeys.length * per);
      const gm = new THREE.Matrix4(), gc = new THREE.Color(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      let n = 0;
      for (const k of grassKeys) {
        const w = toWorld(center(parseKey(k))), seed = parseKey(k).q * 73856093 ^ parseKey(k).r * 19349663;
        const rnd = (i: number) => { const v = Math.sin(seed + i * 12.9898) * 43758.5453; return v - Math.floor(v); };
        for (let i = 0; i < per; i++) {
          const a = rnd(i) * Math.PI * 2, r = Math.sqrt(rnd(i + 99)) * 0.82;
          q.setFromAxisAngle(up, rnd(i + 7) * Math.PI);
          const tall = /tallgrass|undergrowth/.test(tiles.get(k)!.id) ? 2.6 : 1;
          const hgt = (0.55 + rnd(i + 3) * 0.8) * tall;
          gm.compose(new THREE.Vector3(w.x + Math.cos(a) * r, terrain.surfaceY(k, Math.cos(a) * r, Math.sin(a) * r) - 0.02, w.z + Math.sin(a) * r), q, new THREE.Vector3(1, hgt, 1));
          grass.setMatrixAt(n, gm);
          gc.set(tiles.get(k)!.fill); if (recolor) recolor.color(gc); gc.offsetHSL(0.01 * (rnd(i + 5) - 0.5), 0.08, (rnd(i + 11) - 0.35) * 0.16);
          grass.setColorAt(n, gc);
          n++;
        }
      }
      grass.count = n;
      grass.instanceMatrix.needsUpdate = true;
      if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
      t.dynamic.add(grass);
    }
    // APEX 3.2 – water: one sheet per map with a soft shore (foam where it meets land), deeper water darker
    {
      // (a lake or the sea at the map's edge goes on behind it)
      const sea = new Map(beyond.filter((x) => /deep|shallow|river|lilies|swampwater/.test(x.edge.id)).map((x) => [x.k, x.edge])), wdef = (k: HexKey) => tiles.get(k) ?? sea.get(k)!, wtop = (k: HexKey) => (sea.has(k) ? BASE : top(k));
      const wet = [...keys.filter((k) => /deep|shallow|water|river|lilies/.test(tiles.get(k)!.id)), ...sea.keys()], wetSet = new Set(wet);
      if (wet.length) {
        const pos: number[] = [], colr: number[] = [], idx: number[] = [];
        const hue = (k: HexKey) => { const id = wdef(k).id, c = new THREE.Color(wdef(k).fill).lerp(new THREE.Color(/swamp/.test(id) ? 0x5d6b3c : /deep|canal/.test(id) ? 0x2a7388 : 0x6fbdb8), 0.6); if (recolor) recolor.dry(c); if (snow > 0.45 && !shelter.has(k)) c.lerp(new THREE.Color(0xd4e8f2), Math.min(0.85, (snow - 0.45) * 1.5)); return c; };
        // shallow runs into deep: a corner has the mean colour of the water around it
        const meet = new Map<string, { c: THREE.Color; n: number; y: number }>(), ck = (c: { x: number; z: number }) => `${Math.round(c.x * 50)},${Math.round(c.z * 50)}`;
        for (const k of wet) for (const c of terrain.corners(k)) { const m = meet.get(ck(c)) ?? { c: new THREE.Color(0, 0, 0), n: 0, y: 0 }; m.c.add(hue(k)); m.n++; m.y += wtop(k) - 0.07; meet.set(ck(c), m); }
        for (const k of wet) {
          const h = parseKey(k), w = toWorld(center(h)), cs = terrain.corners(k), y = wtop(k) - 0.07, base = hue(k), n = pos.length / 3;
          // which corners lie on the shore: there the sheet reaches under the land and foams
          const ns = neighbors(h).map(hexKey), shore = (i: number) => [ns[(6 - i) % 6], ns[(7 - i) % 6]].some((x) => !wetSet.has(x) && tiles.has(x));
          pos.push(w.x, y, w.z); colr.push(base.r, base.g, base.b, 0);
          // twelve points round the hex: corners and the middle of each side (foam only on sides that touch land)
          const foamy = /swamp/.test(wdef(k).id) ? 0.35 : 1;
          const rim = Array.from({ length: 6 }, (_, i) => { const s0 = shore(i), out = s0 ? 1.12 : 1, m = meet.get(ck(cs[i]))!; return { x: w.x + (cs[i].x - w.x) * out, z: w.z + (cs[i].z - w.z) * out, y: m.y / m.n, r: m.c.r / m.n, g: m.c.g / m.n, b: m.c.b / m.n, f: s0 ? foamy : 0 }; });
          for (let i = 0; i < 6; i++) { const a = rim[i], b = rim[(i + 1) % 6], side = ns[(6 - i) % 6], land = !wetSet.has(side) && tiles.has(side) ? foamy : 0; pos.push(a.x, a.y, a.z); colr.push(a.r, a.g, a.b, a.f); pos.push((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); colr.push((a.r + b.r) / 2, (a.g + b.g) / 2, (a.b + b.b) / 2, land); }
          for (let i = 0; i < 12; i++) idx.push(n, n + 1 + ((i + 1) % 12), n + 1 + i);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 4)); g.setIndex(idx); g.computeVertexNormals();
        const wm = mine(waterMaterial(anim.current.time)), sheet = new THREE.Mesh(g, wm); sheet.renderOrder = 2; sheet.receiveShadow = true;
        t.dynamic.add(sheet); anim.current.water.push(wm);
      }
    }
    // APEX 2.3 – tiles that burn or glow light their surroundings (the nearest to the middle, as many as the quality allows)
    const glowing = keys.filter((k) => tiles.get(k)!.light).sort((x, y) => distance(parseKey(x), ORIGIN) - distance(parseKey(y), ORIGIN)).slice(0, qcfg.lights);
    for (const k of glowing) {
      const tile = tiles.get(k)!, w = toWorld(center(parseKey(k)));
      const fire = FLICKER.has(tile.id);
      const l = lampAt(new THREE.Color(fire ? '#ffa04a' : tile.accent ?? '#9fd8ff'), fire ? 3.2 : 2.0, ((tile.light ?? 15) / 5) * 1.73 * 1.6, 1.5);
      l.position.set(w.x, top(k) + (tile.id === 'lamppost' ? 2.4 : tile.id === 'lava' ? 0.4 : 1.1), w.z);
      Object.assign(l.userData.lamp, { flicker: fire, phase: (parseKey(k).q * 7 + parseKey(k).r * 3) % 10 });
      t.dynamic.add(l); anim.current.lights.push(l);
    }
    // markers (lights, locations) as small glowing pins
    let land: Land | null = null;
    for (const n of p.map.nodes) {
      // APEX 2.3 – living biomes: a group of ambient animals that graze, hop, peck or circle in the sky
      if (n.kind === 'fauna' && (p.gm || n.visible)) {
        const f = faunaOf(n.species);
        const home = hexAt(p.map, n);
        if (!f || !tiles.has(hexKey(home)) || fogOf.get(hexKey(home)) === '.') continue;
        // APEX 4.9 – they walk from open hex to open hex (never through a tree, a rock or a wall) and now and then out of the picture
        const flies = f.behaviour === 'fly'; land ??= (() => { const at = new Map<HexKey, THREE.Vector3>(); for (const [k, tl] of tiles) { if (tl.cost === null || fogOf.get(k) === '.' || isWallish(tl.id) || ROAMED.test(tl.id)) continue; const w = toWorld(center(parseKey(k))); at.set(k, new THREE.Vector3(w.x, top(k), w.z)); } return { at, rim: [...at.keys()].filter((k) => neighbors(parseKey(k)).some((h) => !tiles.has(hexKey(h)))) }; })();
        const nest = hexesInRange(home, flies ? 0 : 3).map(hexKey).filter((k) => land!.at.has(k)).sort((a, b) => distance(parseKey(a), home) - distance(parseKey(b), home)), hw = toWorld(center(home)); if (!nest.length && !flies) continue;
        const scale = sizeScale(f.size) * (f.size === 'tiny' ? 1.2 : 1);
        for (let i = 0; i < Math.min(12, n.count ?? 3); i++) {
          const roll = ((i * 37 + n.id.length * 11) % 10) / 10;
          const model = buildCreature(n.species === 'horse' ? 'wildhorse' : n.species === 'deer' && roll < 0.6 ? 'doe' : n.species!, undefined, f.behaviour === 'fly', f.behaviour === 'fly' ? undefined : roll < 0.25 ? 'young' : roll < 0.6 ? 'female' : undefined, i * 3 + 1);
          if (!model) break;
          if (i) applyCoat(model.group, individualOf(n.species!, `${n.id}${i}`));
          model.group.scale.multiplyScalar(scale);
          const k0 = nest[(i * 7) % Math.max(1, Math.min(7, nest.length))], off = new THREE.Vector3((roll - 0.5) * 0.7, 0, (((i * 13) % 10) / 10 - 0.5) * 0.7), at = flies ? new THREE.Vector3(hw.x, top(hexKey(home)), hw.z) : land.at.get(k0)!.clone().add(off);
          model.group.position.copy(at); model.group.rotation.y = roll * Math.PI * 2;
          t.dynamic.add(model.group);
          anim.current.fauna.push({ shy: shyOf(n.species), obj: model.group, behaviour: f.behaviour, land, nest, k: k0, way: [], off, home: at.clone(), wait: 1 + roll * 6, phase: roll * 10, wings: model.wings, ...(model.mover ? { mover: model.mover } : {}) });
        }
        continue;
      }
      // APEX 2.1 – enemy spawn markers (GM only): a red banner on a dashed ring
      if (n.kind === 'enemies' && p.gm) {
        const k = hexKey(hexAt(p.map, n));
        if (!tiles.has(k)) continue;
        const w = toWorld(center(parseKey(k)));
        const flag = foeFlag(); flag.position.set(w.x, top(k), w.z); flag.rotation.y = 0.35; t.dynamic.add(flag); const over = roofList.current.find((r) => r.inside.has(k)); if (over) { flag.userData.low = flag.position.y; flag.userData.high = new THREE.Box3().setFromObject(over.obj).max.y - 0.5; (over.flags ??= []).push(flag); } anim.current.crowns.push(flag.userData.cloth as THREE.Object3D);
        continue;
      }
      if ((n.kind === 'spawn' || n.kind === 'location') && p.gm) {
        const k = hexKey(hexAt(p.map, n));
        if (!tiles.has(k)) continue;
        const w = toWorld(center(parseKey(k)));
        const spawnNode = n.kind === 'spawn';
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.95, 6), new THREE.MeshBasicMaterial({ color: spawnNode ? 0x6fe0a0 : 0xd8b25a, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.rotation.z = Math.PI / 6; ring.position.set(w.x, top(k) + 0.04, w.z);
        // APEX 2.12 – above head height and translucent, so a figure standing on it is not speared at the hip
        const pin = new THREE.Mesh(spawnNode ? new THREE.ConeGeometry(0.12, 0.45, 12) : new THREE.OctahedronGeometry(0.18, 0), new THREE.MeshBasicMaterial({ color: spawnNode ? 0xcfe8dc : 0xd8b25a, transparent: true, opacity: 0.55, depthWrite: false }));
        pin.position.set(w.x, top(k) + (spawnNode ? 3.1 : 3.0), w.z); if (spawnNode) pin.rotation.x = Math.PI;
        t.dynamic.add(ring, pin);
        continue;
      }
      if (n.kind !== 'light' || (!p.gm && !n.visible)) continue;
      const k = hexKey(hexAt(p.map, n));
      if (!tiles.has(k) || fogOf.get(k) === '.') continue;
      const w = toWorld(center(parseKey(k)));
      const glow = lampAt(0xffb54a, p.phase === 'day' ? 0.5 : 2.2, ((n.lightFt ?? 30) / 5) * 2, 1.6);
      glow.position.set(w.x, top(k) + 1.4, w.z);
      const flame = flameCard(0.55, 0.9);
      flame.position.copy(glow.position).y -= 0.3;
      t.dynamic.add(glow, flame); anim.current.lights.push(glow);
    }
    t.renderer.shadowMap.needsUpdate = true;
    builtOnce.current = true; fresh.current = true;
    redraw();
    };
    // newly discovered ground appears when the figure has arrived – never in the middle of its walk
    const now = performance.now();
    const wait = builtOnce.current ? Math.max(0, ...anim.current.moves.map((m) => m.born + m.dur - now + 40)) : 0;
    if (!wait) { build(); return; }
    const timer = window.setTimeout(build, wait);
    return () => window.clearTimeout(timer);
  }, [tiles, knownKey, height, p.gm, p.phase, quality, recolor, craft, turned, p.map.hex?.tall, p.storey, nodesKey, plants, beasts, kit, roofsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!p.map.hex) return;
    (sightRef.current ??= new SightFog()).paint(p.map.hex.radius, fogOf, performance.now(), shelter);
    redraw();
  }, [fogOf, shelter]); // eslint-disable-line react-hooks/exhaustive-deps
  const wetNow = /rain/i.test(JSON.stringify(p.env?.weather ?? '').replace(/"rain":false/, '')) ? 0.85 : 0;
  useEffect(() => { (sightRef.current ??= new SightFog()).weather(Math.max(snow, snowLand), biomeHasSky(biome) ? wetNow : 0); redraw(); }, [snow, snowLand, wetNow, biome, craft, recolor]);
  useEffect(() => () => { sightRef.current?.dispose(); sightRef.current = null; }, []);

  // --- figures: upright markers with portrait / icon, name, life bar
  const lookKey = (tk: SceneToken) => JSON.stringify([tk.name, tk.color, tk.enemy?.icon, tk.enemy?.condition, tk.down, tk.prone, tk.posture, tk.enemy?.hp, tk.vitals?.hp, tk.vitals?.form, tk.target, tk.rise, tk.view?.portraitV, tk.alt, tk.sneaking, tk.torch, tk.light?.color, (tk.icons ?? []).map((i) => i.icon).join(''), tk.view?.figure ? JSON.stringify(tk.view.figure) : '', tk.enemy?.look ? JSON.stringify(tk.enemy.look) : '', tk.enemy?.breed, tk.enemy?.creature ? JSON.stringify(tk.enemy.creature) : '', tk.enemy?.sex, tk.enemy?.seed, tk.look ? JSON.stringify(tk.look) : '']);
  const arrivedAt = useRef({ place: '', at: 0 });
  const tokenKey = JSON.stringify((p.tokens ?? []).map((tk) => [tk.tokenId, Math.round(tk.x), Math.round(tk.y), lookKey(tk), tk.walk?.id])) + (p.selectedTokenId ?? '') + '|' + (p.turnIds ?? []).join(',');
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    const discard = (c: THREE.Object3D) => { t.tokens.remove(c); c.traverse((o) => { const m = (o as THREE.Mesh).material as (THREE.Material & { map?: THREE.Texture | null }) | undefined; if (m && (o as THREE.Sprite).isSprite) { m.map?.dispose(); m.dispose(); } }); };
    // APEX 3.0 – a figure is built again only when its looks change; a step, a hit or somebody else's turn keep it
    const kept = new Map<string, THREE.Object3D>();
    // APEX 4.8 – another map: nobody walks in from where they stood on the last one
    if (arrivedAt.current.place !== p.label) { arrivedAt.current = { place: p.label, at: performance.now() }; lastPos.current.clear(); anim.current.moves = []; }
    const fresh0 = performance.now() - arrivedAt.current.at < 1500;
    for (const c of [...t.tokens.children]) { const id = c.userData.tokenId as string; if (!kept.has(id)) kept.set(id, c); else discard(c); }
    anim.current.cards = []; anim.current.wings = []; anim.current.turnMarks = [];
    const stacks = new Map<HexKey, SceneToken[]>();
    for (const tk of p.tokens ?? []) { const k = hexKey(hexAt(p.map, tk)); stacks.set(k, [...(stacks.get(k) ?? []), tk]); }
    for (const [k, group] of stacks) {
      group.forEach((tk, i) => {
        const w = toWorld(center(parseKey(k)));
        const off = group.length > 1 ? { x: Math.cos((i / group.length) * Math.PI * 2) * 0.45, z: Math.sin((i / group.length) * Math.PI * 2) * 0.45 } : { x: 0, z: 0 };
        const y = top(k), lift = ((tk.alt ?? 0) / 5) * LEVEL;
        const enemy = tk.enemy;
        const ringColor = tk.tokenId === p.selectedTokenId ? 0xf3dc9a : enemy ? (enemy.ally ? 0x7fb8ff : 0xb3261e) : 0xe8d4a6;
        // APEX 2.0: a true-scale standee (portrait) or miniature on a base
        const key = JSON.stringify([lookKey(tk), ringColor, !!p.turnIds?.includes(tk.tokenId), p.phase, quality, sceneTone(p.map.palette), lift, people, beasts]);
        const old = kept.get(tk.tokenId);
        kept.delete(tk.tokenId);
        const same = !!old && old.userData.key === key;
        const fig: Fig = same ? (old!.userData.fig as Fig) : buildFigure(tk, ringColor, { tone: sceneTone(p.map.palette) });
        const g = fig.group;
        // APEX 3.2 – it falls before our eyes; movements go on although the figure was made anew
        const before = !same ? (old?.userData.fig as Fig | undefined) : undefined;
        if (fig.mover && (enemy?.condition === 'down' || tk.down || tk.prone) && old && !old.userData.down) { fig.mover.play(tk.tokenId.length % 2 ? 'Death01' : 'Death02', { hold: true }); fig.mover.update(0); }
        const carried = before ? old!.userData.pose : undefined;
        // APEX 4.8 – made anew in the middle of a walk (a hit, a torch): it walks on from where it was
        const going = old && !same ? anim.current.moves.find((m) => m.obj === old) : undefined, was = old?.position.clone();
        if (old && !same) discard(old);
        if (going && was) { going.obj = g; g.position.copy(was); } else if (!same || !g.userData.moving) g.position.set(w.x + off.x, y + lift, w.z + off.z);
        if (!same) {
        g.rotation.y = yawMemory.get(tk.tokenId) ?? (enemy ? Math.PI : 0); // keeps the direction it last turned to
        g.userData = { ...(going ? { moving: true } : {}), tokenId: tk.tokenId, key, fig, down: enemy?.condition === 'down' || !!tk.down || !!tk.prone, sneaking: !!tk.sneaking, aloft: (tk.alt ?? 0) > 0, ...(tk.posture ? { posture: tk.posture, seat: k, bedY: /bedroll/.test(tiles.get(k)?.id ?? '') ? 0.2 : /tent|yurt|pavilion/.test(tiles.get(k)?.id ?? '') ? 0.02 : 0.5, eased: old?.userData.posture === tk.posture ? old.userData.eased : 0 } : {}), ...(carried ? { pose: carried } : {}), idle: { kind: fig.animKind, body: fig.body, head: fig.head, baseY: fig.body.position.y, phase: (tk.tokenId.charCodeAt(0) * 13 + tk.tokenId.length * 7) % 100 / 10, hostile: !!enemy && !enemy.ally, yaw: g.rotation.y, rest: 0, height: fig.height, wings: fig.wings ?? [], crouch: tk.sneaking ? 1 : 0, crouchNow: tk.sneaking ? 1 : 0 } };
        // APEX 2.4 – sneaking figures crouch (also without the idle animation); a portrait standee ducks lower
        if (tk.sneaking && !fig.mover) { if (fig.animKind === 'still') g.scale.y *= 0.74; else { fig.body.scale.y = 0.7; fig.body.scale.x = fig.body.scale.z = 1.08; if (fig.animKind === 'humanoid') fig.body.rotation.x = 0.2; } }
        // APEX 2.12 – whose turn it is: a slender, translucent white-gold marker floating above the head
        if (p.turnIds?.includes(tk.tokenId)) {
          const mark = new THREE.Group();
          const mat = new THREE.MeshBasicMaterial({ color: 0xf7e9c4, transparent: true, opacity: 0.72, depthWrite: false });
          const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), mat); gem.scale.set(0.8, 1.9, 0.8);
          const halo = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.25, 32), new THREE.MeshBasicMaterial({ color: 0xe3c27a, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
          halo.rotation.x = -Math.PI / 2; halo.position.y = -0.22;
          mark.add(gem, halo);
          mark.position.y = fig.height + 0.55; mark.userData.baseY = mark.position.y;
          mark.renderOrder = 5;
          g.add(mark);
          // APEX 4.1 – and nobody can miss it: a white-green light around the figure, a turning ring on the ground
          const aura = new THREE.Group(), size = Math.max(0.95, 0.95 * sizeScale(enemy?.size)), glow = enemy && !enemy.ally ? 0xffb29a : 0xc9ffd9;
          const lit = (opacity: number) => new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
          const disc = new THREE.Mesh(new THREE.CircleGeometry(size, 40), lit(0.28)); disc.rotation.x = -Math.PI / 2;
          const edge = new THREE.Mesh(new THREE.RingGeometry(size * 0.98, size * 1.12, 48), lit(0.95)); edge.rotation.x = -Math.PI / 2;
          const veil = new THREE.Mesh(new THREE.CylinderGeometry(size * 1.05, size * 1.05, fig.height * 1.05, 40, 1, true), new THREE.MeshBasicMaterial({ map: veilTexture(), color: glow, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); veil.position.y = fig.height * 0.525;
          for (let i = 0; i < 4; i++) { const a = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 4), lit(0.95)); a.position.set(Math.cos((i * Math.PI) / 2) * size * 1.24, 0, Math.sin((i * Math.PI) / 2) * size * 1.24); a.rotation.set(0, 0, 0); a.lookAt(0, 0, 0); a.rotateX(Math.PI / 2); aura.add(a); }
          aura.add(disc, edge, veil); aura.position.y = 0.09 - lift; aura.userData.baseY = aura.position.y; aura.userData.aura = [disc, veil]; aura.renderOrder = 4;
          g.add(aura); g.userData.aura = aura;
          g.userData.mark = mark;
        }
        if (lift > 0) {
          // flying: a shadow on the ground and a faint line down to it
          const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
          shadow.rotation.x = -Math.PI / 2; shadow.position.y = -lift + 0.03;
          const line = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, lift, 4), new THREE.MeshBasicMaterial({ color: 0x7fd6ff, transparent: true, opacity: 0.5 }));
          line.position.y = -lift / 2;
          g.add(shadow, line);
        }
        // an invisible, simple body to point at (testing the pointer against every triangle of a figure was slow)
        const body = new THREE.Mesh(PICK_BODY, PICK_MAT); body.scale.set(Math.max(0.42, 0.42 * sizeScale(enemy?.size)), fig.height, Math.max(0.42, 0.42 * sizeScale(enemy?.size))); body.position.y = fig.height / 2; body.userData.pick = true;
        g.add(body);
        t.tokens.add(g);
        // APEX 2.6 – a carried light (torch, lantern) in 3D too: a flame at the figure and a warm light around it
        if (tk.torch) {
          const L = tk.light, flame = L ? new THREE.Group() : flameCard(0.34, 0.6);
          if (!L) { const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.55, 5), new THREE.MeshStandardMaterial({ color: 0x5a3a1a })); stick.position.set(0.42, fig.height * 0.55, 0.15); g.add(stick); flame.position.set(0.42, fig.height * 0.55 + 0.2, 0.15); }
          else {
            // APEX 4.8 – a floating spark (magic), or a shimmer round the whole body
            const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTexture(), color: L.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: L.kind === 'body' ? 0.5 : 0.95 })); halo.scale.setScalar(L.kind === 'body' ? fig.height * 1.5 : 0.62); flame.add(halo);
            if (L.kind === 'spark') { const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.055, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(L.color).lerp(new THREE.Color('#ffffff'), 0.6) })); flame.add(core); flame.userData.baseY = fig.height + 0.12; flame.position.set(-0.4, fig.height + 0.12, 0.1); g.userData.spark = flame; } else flame.position.set(0, fig.height * 0.55, 0);
          }
          g.add(flame);
          {
            const night = p.phase === 'night' ? 1 : p.phase === 'dusk' ? 0.6 : 0.15;
            const light = lampAt(L ? new THREE.Color(L.color).getHex() : 0xffa64a, 0.6 + night * 2.6, 12, 1.6);
            light.position.copy(flame.position).add(new THREE.Vector3(0, 0.2, 0));
            g.add(light);
            g.userData.lit = light;
          }
        }
        }
        if (fig.card) anim.current.cards.push(fig.card);
        if (fig.wings) anim.current.wings.push(...fig.wings);
        if (g.userData.mark) anim.current.turnMarks.push(g.userData.mark as THREE.Object3D);
        if (g.userData.aura) anim.current.turnMarks.push(g.userData.aura as THREE.Object3D);
        if (g.userData.spark) anim.current.turnMarks.push(g.userData.spark as THREE.Object3D);
        // APEX 3.8 – may rise: the golden arrow until the level is taken
        if (tk.rise && !g.userData.rise) { const { mark, ring } = riseMark(fig.height); g.add(mark, ring); g.userData.rise = mark; }
        if (g.userData.rise) anim.current.turnMarks.push(g.userData.rise as THREE.Object3D);
        // APEX 2.5 – movement animation: walk (or fly) the figure along its path from where it stood before
        const prev = lastPos.current.get(tk.tokenId);
        const final = new THREE.Vector3(w.x + off.x, y + lift, w.z + off.z);
        lastPos.current.set(tk.tokenId, { k, alt: tk.alt ?? 0, pos: final.clone() });
        // APEX 3.1 – the true way from the server (also for a creature stepping out of the fog)
        // (4.11: only while nothing else is being walked, and only if it leads to where the figure is now – otherwise it jumped back to the start of an older way)
        const told = tk.walk && tk.walk.path.length > 1 && walkedIds.current.get(tk.tokenId) !== tk.walk.id, fits = told && hexKey(hexAt(p.map, tk.walk!.path.at(-1)!)) === k && !anim.current.moves.some((m) => m.id === tk.tokenId); if (told && !fits) walkedIds.current.set(tk.tokenId, tk.walk!.id);
        if (tk.walk && fits) {
          walkedIds.current.set(tk.tokenId, tk.walk.id);
          const n = tk.walk.path.length - 1, a0 = prev?.alt ?? tk.alt ?? 0;
          // the own figure already walks this way (or stands at its end): not a second time from the start
          if (prev && prev.k === k) { /* seen */ } else {
          const pts = tk.walk.path.map((s, i) => { if (i === n) return final; const sk = hexKey(hexAt(p.map, s)), ww = toWorld(center(parseKey(sk))); return new THREE.Vector3(ww.x, top(sk) + (a0 + ((tk.alt ?? 0) - a0) * i / n) / 5 * LEVEL, ww.z); });
          g.position.copy(pts[0]);
          g.userData.moving = true;
          anim.current.moves = anim.current.moves.filter((m) => m.id !== tk.tokenId);
          anim.current.moves.push({ id: tk.tokenId, obj: g, pts, keys: tk.walk.path.map((s) => hexKey(hexAt(p.map, s))), born: performance.now(), dur: tk.walk.dur });
          }
        } else if (prev && prev.k !== k && !(fresh0 && !wayFor(tk.tokenId)?.keys.includes(k)) && distance(parseKey(prev.k), parseKey(k)) <= 40) {
          const fly = (tk.alt ?? 0) > 0 || prev.alt > 0, now = performance.now(), noted = wayFor(tk.tokenId), run = anim.current.moves.find((m) => m.id === tk.tokenId);
          // APEX 4.8 – never through a wall: the noted way, else the way feet would take, and only then a climb
          const cheapest = (a: HexKey, b: HexKey): HexKey[] => { for (const mode of [{ fly }, { fly, athletics: true }, { fly, climb: true }]) { const r = hexMovementCost(p.map, hexCentre(p.map, parseKey(a)), hexCentre(p.map, parseKey(b)), mode); if (r.ok) return r.path.map(hexKey); } return [b]; };
          const next = run && Math.min(run.pts.length - 1, 1 + Math.floor(Math.max(0, Math.min(1, (now - run.born) / run.dur)) * (run.pts.length - 1)));
          const keys = planWalk({ running: run ? { keys: run.keys, next: next! } : null, from: prev.k, to: k, way: noted, cheapest }), start = run ? g.position.clone() : prev.pos.clone();
          const pts = [start, ...keys.slice(0, -1).map((sk, i) => { const ww = toWorld(center(parseKey(sk))); return new THREE.Vector3(ww.x, top(sk) + (prev.alt + ((tk.alt ?? 0) - prev.alt) * (i + 1) / keys.length) / 5 * LEVEL, ww.z); }), final], dur = pace(keys.length) * keys.length;
          g.position.copy(start);
          g.userData.moving = true;
          anim.current.moves = anim.current.moves.filter((m) => m.id !== tk.tokenId);
          anim.current.moves.push({ id: tk.tokenId, obj: g, pts, keys: [prev.k, ...keys], born: now, dur }); noteArrival(tk.tokenId, now + dur);
        }
      });
    }
    for (const c of kept.values()) discard(c);
    t.renderer.shadowMap.needsUpdate = true; fresh.current = true;
    redraw();
  }, [tokenKey, height, p.phase, quality, people, beasts]); // eslint-disable-line react-hooks/exhaustive-deps
  // APEX 3.3 – a roof opens when someone of the party is under it (players: when they see inside); the GM can lift all roofs
  const under = JSON.stringify((p.tokens ?? []).filter((tk) => !tk.enemy || tk.tokenId === p.selectedTokenId || p.turnIds?.includes(tk.tokenId)).map((tk) => hexKey(hexAt(p.map, tk))));
  useEffect(() => {
    const at = new Set(JSON.parse(under) as HexKey[]);
    for (const r of roofList.current) { r.obj.visible = p.whole ?? (roofs === 'on' || (roofs === 'auto' && p.paintDrag === undefined && ![...r.inside].some((k) => at.has(k) || (p.fog !== undefined && !p.gm && fogOf.get(k) === 'v')))); for (const f of r.flags ?? []) f.position.y = (r.obj.visible ? f.userData.high : f.userData.low) as number; }
    dirty.current = true;
  }, [p.whole, under, roofs, fogOf, tiles, height, kit, roofsKey, plants, quality, nodesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // --- APEX 3.0: last-seen figures (grey) and things on the ground
  const groundLayer = useRef<GroundLayer | null>(null);
  const groundKey = JSON.stringify([(p.ghosts ?? []).map((x) => [x.token.tokenId, Math.round(x.token.x), Math.round(x.token.y), x.ago]), p.items ?? []]);
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    if (!groundLayer.current) { groundLayer.current = new GroundLayer(); t.scene.add(groundLayer.current.group); }
    const at = (o: { x: number; y: number }) => { const k = hexKey(hexAt(p.map, o)); const w = toWorld(center(parseKey(k))); return new THREE.Vector3(w.x, top(k), w.z); };
    groundLayer.current.show((p.ghosts ?? []).map((x) => ({ ghost: x, at: at(x.token) })), (p.items ?? []).map((x) => ({ item: x, at: at(x) })), sceneTone(p.map.palette));
    redraw();
  }, [groundKey, height, tiles]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { groundLayer.current?.dispose(); groundLayer.current = null; }, []);
  // --- APEX 4.0 Shift: a ring and a name on everything that can be used (over walls and roofs)
  const markLayer = useRef<THREE.Group | null>(null), markKey = JSON.stringify(p.marks ?? null);
  useEffect(() => {
    const t = three.current; if (!t) return; const grp = (markLayer.current ??= new THREE.Group()); if (grp.parent !== t.scene) t.scene.add(grp);
    grp.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const x = m.material as THREE.SpriteMaterial | undefined; x?.map?.dispose(); x?.dispose(); }); grp.clear();
    for (const m of p.marks ?? []) {
      if (!tiles.has(m.key)) continue; const w = toWorld(center(parseKey(m.key))), y = top(m.key), col = MARK_COLOUR[m.tone], ring = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.84, 6), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.set(w.x, y + 0.1, w.z); ring.renderOrder = 30;
      const c = document.createElement('canvas'); c.width = 384; c.height = 72; const g = c.getContext('2d')!; g.font = '600 34px Inter, sans-serif'; const text = `${m.icon} ${m.label}`, wide = Math.min(376, g.measureText(text).width + 30); g.fillStyle = 'rgba(14,11,8,.86)'; g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.roundRect((384 - wide) / 2, 6, wide, 58, 14); g.fill(); g.stroke(); g.fillStyle = '#fff6df'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 192, 37, 350);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false })); tag.scale.set(3.1, 0.58, 1); tag.position.set(w.x, y + 2.1, w.z); tag.renderOrder = 31; grp.add(ring, tag);
    }
    redraw();
  }, [markKey, tiles, height]); // eslint-disable-line react-hooks/exhaustive-deps
  // --- APEX 3.9 secrets: a small sign on the hex, with a glint until it is emptied
  const secretLayer = useRef<THREE.Group | null>(null), secrets = p.goodies ?? (p.gm ? p.map.nodes.filter((n) => n.kind === 'goodie').map((n): GoodieView => ({ id: n.id, type: n.group ?? 'buried', x: n.x, y: n.y, hidden: true })) : []), secretKey = JSON.stringify(secrets);
  useEffect(() => {
    const t = three.current; if (!t) return; const grp = (secretLayer.current ??= new THREE.Group()); if (grp.parent !== t.scene) t.scene.add(grp);
    grp.traverse((o) => { if (!o.userData.shared) (o as THREE.Mesh).geometry?.dispose(); }); grp.clear();
    for (const g of secrets) { const k = hexKey(hexAt(p.map, g)); if (!tiles.has(k)) continue; const m = goodieModel(g.type, parseKey(k).q * 7 + parseKey(k).r * 13, !!g.open, !!g.hidden), w = toWorld(center(parseKey(k))); m.position.set(w.x, top(k), w.z); m.rotation.y = 0.4; grp.add(m); }
    redraw();
  }, [secretKey, tiles, height, beasts]); // eslint-disable-line react-hooks/exhaustive-deps
  // --- APEX 2.4 sneaking: awareness rings on the ground (following the relief) and “!” / “?” above the watchers
  const stealthGroup = useRef<THREE.Group | null>(null);
  const stealthKey = JSON.stringify(p.stealth ? { ...p.stealth, field: p.stealth.field ? [p.stealth.field.eyes, p.stealth.field.seen.size, p.stealth.field.care.size] : null } : null);
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    if (!stealthGroup.current) { stealthGroup.current = new THREE.Group(); t.scene.add(stealthGroup.current); }
    const grp = stealthGroup.current;
    if (grp.parent !== t.scene) t.scene.add(grp); // the scene was built anew
    grp.children.forEach((o) => { o.traverse((c) => { const m = c as THREE.Mesh; m.geometry?.dispose(); const mat = m.material as THREE.Material & { map?: THREE.Texture | null }; mat?.map?.dispose(); mat?.dispose?.(); }); });
    grp.clear();
    const st = p.stealth;
    if (st) {
      const unit = p.map.unitsPerCell || 5;
      const groundAt = (x: number, z: number) => { const k = hexKey(fromPixel(x * HEX_SIZE, z * HEX_SIZE, HEX_SIZE)); return tiles.has(k) ? top(k) : BASE; };
      if (st.field) {
        const sheetOf = (keys: Iterable<HexKey>, color: number, opacity: number, y: number) => {
          const pos: number[] = [];
          for (const k of keys) { if (!tiles.has(k)) continue; const c = toWorld(center(parseKey(k))), h = top(k) + y; for (let i = 0; i < 6; i++) { const a = (Math.PI / 3) * i + Math.PI / 6, b = a + Math.PI / 3; pos.push(c.x, h, c.z, c.x + Math.cos(b), h, c.z + Math.sin(b), c.x + Math.cos(a), h, c.z + Math.sin(a)); } }
          if (!pos.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = 4; m.userData.watch = true; grp.add(m);
        };
        sheetOf([...st.field.seen].filter((k) => !st.field!.care.has(k)), 0xff3a22, 0.13, 0.1); sheetOf(st.field.care.keys(), 0xff2414, 0.36, 0.1);
        for (const e of st.field.eyes) { const k = hexKey(hexAt(p.map, e)), c = toWorld(center(parseKey(k))), sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(`👁 ${e.passive}`, '#ff9a8a', false), transparent: true, depthTest: false })); sp.scale.set(1.9, 0.48, 1); sp.position.set(c.x, top(k) + (e.alt / 5) * LEVEL + 3.1, c.z); sp.renderOrder = 8; grp.add(sp); }
      }
      for (const r of st.field ? [] : st.rings) {
        const k = hexKey(hexAt(p.map, r)); const c = toWorld(center(parseKey(k)));
        const rad = (r.ft / unit) * Math.sqrt(3);
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; const x = c.x + Math.cos(a) * rad, z = c.z + Math.sin(a) * rad; pts.push(new THREE.Vector3(x, groundAt(x, z) + 0.12, z)); }
        const col = r.danger ? 0xff5a4a : 0xf3c86a;
        // a solid band (red) or a dashed band (gold): flat tube pieces following the ground
        const band = new THREE.MeshBasicMaterial({ color: col });
        const pieces: THREE.BufferGeometry[] = [];
        const step = r.danger ? 1 : 2;
        for (let i = 0; i + 1 < pts.length; i += step) {
          const seg = new THREE.TubeGeometry(new THREE.LineCurve3(pts[i], pts[i + 1]), 1, 0.07, 4, false);
          pieces.push(seg);
        }
        const ring = new THREE.Mesh(mergeGeometries(pieces), band); pieces.forEach((g) => g.dispose());
        ring.renderOrder = 6;
        grp.add(ring);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(`👁 ${r.passive} · ${r.ft} ft`, r.danger ? '#ff9a8a' : '#f3dc9a', false), transparent: true, depthTest: false }));
        sp.scale.set(2.4, 0.6, 1); sp.position.set(c.x + rad * 0.7, groundAt(c.x + rad * 0.7, c.z - rad * 0.7) + 0.6, c.z - rad * 0.7); sp.renderOrder = 8;
        grp.add(sp);
      }
      // APEX 3.3 – something is heard there: a red veil rises where the sight ends
      const seenNow = (k: HexKey) => tiles.has(k) && (!p.fog || fogOf.get(k) === 'v');
      for (const h of st.heard ?? []) {
        const pos: number[] = [], al: number[] = [], up = 1.1 + h.near * 0.75;
        for (const { k, d } of rimEdges(h.rim, seenNow)) {
          const high = isWallish(tiles.get(k)!.id) ? 3.5 : 0, c = toWorld(center(parseKey(k))), a = (-Math.PI / 3) * d, y = top(k) + 0.04 + high, e1 = { x: c.x + Math.cos(a - Math.PI / 6), z: c.z + Math.sin(a - Math.PI / 6) }, e2 = { x: c.x + Math.cos(a + Math.PI / 6), z: c.z + Math.sin(a + Math.PI / 6) };
          pos.push(e1.x, y, e1.z, e2.x, y, e2.z, e2.x, y + up, e2.z, e1.x, y, e1.z, e2.x, y + up, e2.z, e1.x, y + up, e1.z); al.push(1, 1, 0, 1, 0, 0);
        }
        if (!pos.length) continue;
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aA', new THREE.Float32BufferAttribute(al, 1));
        const veil = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uT: anim.current.time, uK: { value: 0.4 + h.near * 0.18 }, uF: { value: 1.6 + h.near * 1.1 } },
          vertexShader: 'attribute float aA; varying float vA; varying vec3 vP; void main(){ vA = aA; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: 'uniform float uT, uK, uF; varying float vA; varying vec3 vP; void main(){ float w = 0.75 + 0.25 * sin(uT * uF) + 0.12 * sin(vP.x * 2.1 + vP.z * 1.7 - uT * 2.0); gl_FragColor = vec4(vec3(1.0, 0.16, 0.08) * w, pow(vA, 1.6) * uK * w); }' }));
        veil.renderOrder = 7; veil.userData.heard = h.near; grp.add(veil);
      }
      // APEX 3.3 (GM) – how much each enemy has noticed
      for (const w of st.wary ?? []) {
        const k = hexKey(hexAt(p.map, w)), c = toWorld(center(parseKey(k))), t2 = waryText(w);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(t2.text, t2.color, true), transparent: true, depthTest: false }));
        sp.scale.set(3, 0.7, 1); sp.position.set(c.x, top(k) + ((w.alt ?? 0) / 5) * LEVEL + 3.7, c.z); sp.renderOrder = 9; grp.add(sp);
      }
      for (const m of st.marks ?? []) {
        const k = hexKey(hexAt(p.map, m)); const c = toWorld(center(parseKey(k)));
        const y = top(k) + ((m.alt ?? 0) / 5) * LEVEL + 3.1;
        const text = m.kind === 'spotted' ? '❗' : `❓${bearingArrow(m.bearing)}`;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(text, m.kind === 'spotted' ? '#ff4a3a' : '#ffd36a', true), transparent: true, depthTest: false }));
        sp.scale.set(m.kind === 'spotted' ? 2.6 : 3, 0.7, 1); sp.position.set(c.x, y, c.z); sp.renderOrder = 9;
        sp.userData.pulse = m.kind;
        grp.add(sp);
        if (m.kind === 'heard') {
          // a short arrow on the ground towards the noise (bearing 0 = up on the map = −z)
          const a = (m.bearing * Math.PI) / 180, dx = Math.sin(a), dz = -Math.cos(a);
          const from = new THREE.Vector3(c.x + dx * 0.9, top(k) + 0.2, c.z + dz * 0.9), to = new THREE.Vector3(c.x + dx * 2.6, top(k) + 0.2, c.z + dz * 2.6);
          const arrow = new THREE.ArrowHelper(to.clone().sub(from).normalize(), from, 1.7, 0xffd36a, 0.6, 0.4);
          grp.add(arrow);
        }
      }
    }
    dirty.current = true;
  }, [stealthKey, tiles, height, p.stealth?.heard?.length ? p.fog : '']); // eslint-disable-line react-hooks/exhaustive-deps

  // shadows are baked, not drawn every frame: re-bake when terrain, figures, phase or quality change
  useEffect(() => { if (three.current) three.current.renderer.shadowMap.needsUpdate = true; }, [tokenKey, tiles, height, p.phase, quality]);

  // --- overlays. APEX 3.0: the reach area (big, changes once per move) and what follows the pointer are separate, and
  // every area is ONE mesh – before, each hex was its own object and all were built again on every hover.
  const isVault = (k: HexKey) => vaultable(tiles.get(k));
  const overlayKit = () => {
    const t = three.current;
    if (!t) return null;
    const group = new THREE.Group();
    const discs = (keys: HexKey[], color: number, opacity: number, lift = 0.045, scale = 0.92) => {
      if (!keys.length) return;
      const rim = !!t.composer; // with post-processing translucent fills wash out the ground: a crisp hex rim instead
      const terr = terrainRef.current;
      const pos: number[] = [];
      const inner = opacity >= 0.4 ? 0.78 : 0.9;
      const c = Array.from({ length: 6 }, (_, i) => corner(0, 0, scale, i));
      for (const k of keys) {
        const w = toWorld(center(parseKey(k))), y0 = top(k);
        // the marker follows the smooth ground (corners rise and fall with the slope)
        const at = (x: number, z: number) => { const s = terr && lift < 0.5 ? terr.surfaceY(k, x, z) : 0; pos.push(w.x + x, (s || y0) + lift, w.z + z); };
        for (let i = 0; i < 6; i++) {
          const a = c[i], b = c[(i + 1) % 6];
          if (rim) { at(a.x, a.y); at(b.x, b.y); at(a.x * inner, a.y * inner); at(a.x * inner, a.y * inner); at(b.x, b.y); at(b.x * inner, b.y * inner); }
          else { const m = 0.55; at(0, 0); at(a.x * m, a.y * m); at(b.x * m, b.y * m); at(a.x * m, a.y * m); at(a.x, a.y); at(b.x, b.y); at(a.x * m, a.y * m); at(b.x, b.y); at(b.x * m, b.y * m); } // cut like the ground below
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      group.add(new THREE.Mesh(g, rim ? new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.18 + opacity * 0.9), side: THREE.DoubleSide }) : new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -60 })));
    };
    /** Shows the group; the returned function takes it away again and frees it. */
    const add = () => {
      t.overlay.add(group); redraw();
      return () => { t.overlay.remove(group); group.traverse((o) => { const m = o as THREE.Mesh; if (!(o as THREE.Sprite).isSprite) m.geometry?.dispose(); const mat = m.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined; mat?.map?.dispose(); mat?.dispose?.(); }); redraw(); };
    };
    return { group, discs, add };
  };
  useEffect(() => {
    const kit = overlayKit();
    if (!kit) return;
    const { group, discs, add } = kit;
    if (p.reach) discs([...p.reach.keys()].filter((k) => tiles.has(k)), 0xf3dc9a, 0.22);
    // APEX 2.4 – flying reach: every point with horizontal path cost + climb/descent ≤ the movement left – a
    // glassy volume (a lens, widest at the current height) to aim into with Shift + wheel
    const flyAlt = p.flyAlt ?? null;
    if (flyAlt !== null && p.pathFrom && p.pathBudget && p.pathBudget > 0) {
      const unit = p.map.unitsPerCell || 5;
      const air = hexReach(p.map, p.pathFrom, p.pathBudget, { fly: true });
      const startK = hexKey(hexAt(p.map, p.pathFrom));
      air.set(startK, { cost: 0, prev: null });
      const z0 = height(startK) * unit + flyAlt;
      // a stepped dome: one glassy lid per hex at the highest reachable point, its outline, and a lower lid where the
      // reach does not go down to the ground – reads like a sphere around the figure without fogging the map
      const caps: THREE.BufferGeometry[] = [], edges: number[] = [];
      const lid = (x: number, y: number, z: number) => {
        const cap = new THREE.CircleGeometry(0.9, 6); cap.rotateX(-Math.PI / 2); cap.rotateY(Math.PI / 6); cap.translate(x, y, z); caps.push(cap);
        for (let i = 0; i < 6; i++) { const a0 = (Math.PI / 3) * i + Math.PI / 6, a1 = a0 + Math.PI / 3; edges.push(x + Math.cos(a0) * 0.9, y, z - Math.sin(a0) * 0.9, x + Math.cos(a1) * 0.9, y, z - Math.sin(a1) * 0.9); }
      };
      for (const [k, { cost }] of air) {
        if (!tiles.has(k)) continue;
        // APEX 2.6 – flying cost is slanted (√(across² + up/down²)): the reach is a sphere around the figure
        const across = cost * unit;
        if (across > p.pathBudget + 1e-9) continue;
        const left = Math.sqrt(Math.max(0, p.pathBudget ** 2 - across ** 2));
        const g = height(k) * unit;
        const lo = Math.max(g, z0 - left), hi = Math.min(g + MAX_ALTITUDE_FT, z0 + left);
        if (hi - lo < 1) continue;
        const w = toWorld(center(parseKey(k)));
        lid(w.x, top(k) + ((hi - g) / 5) * LEVEL, w.z);
        if (lo > g + 1) lid(w.x, top(k) + ((lo - g) / 5) * LEVEL, w.z);
      }
      if (caps.length) {
        const glass = new THREE.MeshBasicMaterial({ color: 0x7fd6ff, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
        const m1 = new THREE.Mesh(mergeGeometries(caps), glass);
        const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(edges, 3));
        const m2 = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0xbfefff, transparent: true, opacity: 0.55 }));
        m1.renderOrder = 3; m2.renderOrder = 4;
        caps.forEach((g) => g.dispose());
        group.add(m1, m2);
      }
    }
    return add();
  }, [p.reach, p.pathFrom?.x, p.pathFrom?.y, p.pathBudget, p.flyAlt, tiles, height, quality]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const kit = overlayKit();
    if (!kit || !hover) return;
    const { group, discs, add } = kit;
    // APEX 2.0 – sight preview: from the hovered hex (where the figure could stand) to every opponent in sight –
    // white within the readied range, gold beyond it; hovering an opponent shows the line from the figure to it
    if (hover && p.sightSide && (p.sightFrom ?? null)) {
      const rules = sightRules(p.map);
      const opp = (p.tokens ?? []).filter((tk) => (p.sightSide === 'hostile' ? !!tk.enemy && !tk.enemy.ally : !tk.enemy || !!tk.enemy.ally) && tk.enemy?.condition !== 'down');
      const eyeOf = (k: HexKey, altFt = 0) => { const w = toWorld(center(parseKey(k))); return new THREE.Vector3(w.x, top(k) + (altFt / 5) * LEVEL + 1.7, w.z); };
      const label = (text: string, at: THREE.Vector3, color: string) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(text, color, false), transparent: true, depthTest: false })); sp.scale.set(2.2, 0.55, 1); sp.position.copy(at); sp.renderOrder = 8; group.add(sp); };
      const segment = (a: THREE.Vector3, b: THREE.Vector3, color: number, dashed: boolean) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), dashed ? new THREE.LineDashedMaterial({ color, dashSize: 0.35, gapSize: 0.25, depthTest: false, transparent: true }) : new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true })); if (dashed) l.computeLineDistances(); l.renderOrder = 7; group.add(l); };
      const self = hexKey(hexAt(p.map, p.sightFrom!));
      // APEX 2.4 – a flyer looks from its altitude (at the hovered hex: the aim height while it can fly)
      const myAlt = p.flyAlt ?? 0, hoverAlt = p.flyAlt !== null && p.flyAlt !== undefined ? (p.aimAlt ?? 0) || myAlt : 0;
      const onOpp = opp.find((tk) => hexKey(hexAt(p.map, tk)) === hover);
      const unit = p.map.unitsPerCell || 5;
      if (onOpp && p.lineRangeFt) {
        const ft = Math.max(distance(parseKey(self), parseKey(hover)) * unit, Math.abs((height(hover) * 5 + (onOpp.alt ?? 0)) - height(self) * 5));
        const ok = ft <= p.lineRangeFt && lineOfSight(parseKey(self), parseKey(hover), rules.blocks, rules.height, { a: myAlt / 5, b: (onOpp.alt ?? 0) / 5 });
        const a = eyeOf(self, myAlt), b = eyeOf(hover, onOpp.alt);
        segment(a, b, ok ? 0xffffff : 0xff6b5a, !ok);
        label(`${ft} ft${ok ? '' : ' ✕'}`, a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0.5, 0)), ok ? '#ffffff' : '#ff9a8a');
      } else if (hover !== self) {
        let seen = 0;
        for (const tk of opp) {
          const k = hexKey(hexAt(p.map, tk));
          const ft = Math.max(distance(parseKey(hover), parseKey(k)) * unit, Math.abs((height(k) * 5 + (tk.alt ?? 0)) - height(hover) * 5));
          if (ft > 40 * unit || !lineOfSight(parseKey(hover), parseKey(k), rules.blocks, rules.height, { a: hoverAlt / 5, b: (tk.alt ?? 0) / 5 })) continue;
          seen++;
          const ok = !p.lineRangeFt || ft <= p.lineRangeFt;
          const a = eyeOf(hover, hoverAlt), b = eyeOf(k, tk.alt);
          segment(a, b, ok ? 0xffffff : 0xf3c86a, !ok);
          label(`${ft} ft`, a.clone().lerp(b, 0.55).add(new THREE.Vector3(0, 0.4, 0)), ok ? '#ffffff' : '#f3dc9a');
        }
        label(`👁 ${seen} in sight`, eyeOf(hover).add(new THREE.Vector3(0, 0.9, 0)), '#ffffff');
      }
    }
    if (hover) {
      discs([hover], 0xffffff, 0.28, 0.04, 0.98);
      const aim = p.aimAlt ?? 0;
      if (aim > 0) {
        // the aim height: a glowing hex in the air and a dashed line down to the ground
        const lift = (aim / 5) * LEVEL;
        discs([hover], 0x7fd6ff, 0.45, lift, 0.9);
        const w = toWorld(center(parseKey(hover)));
        const pts = [new THREE.Vector3(w.x, top(hover), w.z), new THREE.Vector3(w.x, top(hover) + lift, w.z)];
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0x7fd6ff, dashSize: 0.25, gapSize: 0.18 }));
        line.computeLineDistances();
        group.add(line);
      }
      const area = p.areaAt ? p.areaAt(scenePoint(hover)) : null;
      if (area) discs(area, 0xff7828, 0.5, 0.05);
      if (p.pathFrom && !area) {
        const flying = p.flyAlt !== null && p.flyAlt !== undefined && (p.flyAlt > 0 || (p.aimAlt ?? 0) > 0);
        // APEX 3.3 – for walkers the aim height means: up the tree, the wall, the roof
        const own0 = hexKey(hexAt(p.map, p.pathFrom)), ownAlt = (p.tokens ?? []).find((x) => hexKey(hexAt(p.map, x)) === own0 && x.alt)?.alt ?? 0;
        const up = flying ? { mode: { ...p.pathMode, fly: true }, extraFt: 0 } : modeFor(p.pathMode ?? {}, hover, tiles.get(hover)?.id, p.aimAlt ?? 0, { key: own0, alt: ownAlt }), riseFt = flying ? 0 : 'into' in up.mode && up.mode.into ? Math.min(p.aimAlt ?? 0, climbFt(tiles.get(hover)?.id)) : 0;
        const r = p.wayOf?.(scenePoint(hover), up.mode) ?? hexMovementCost(p.map, p.pathFrom, scenePoint(hover), up.mode);
        if (r.ok && r.steps.length) {
          // flying: the path rises / sinks from the current altitude to the aim height; climbing costs feet too
          const unit = p.map.unitsPerCell || 5;
          const fromK = hexKey(hexAt(p.map, p.pathFrom));
          const z0 = height(fromK) * unit + (p.flyAlt ?? 0), z1 = height(hover) * unit + (p.aimAlt ?? 0);
          const vertical = flying ? Math.abs(z1 - z0) : 0;
          const budget = p.pathBudget ?? null, dashFt = p.pathDash ?? 0;
          const band = (cost: number) => (budget === null || cost <= budget + 1e-9 ? 0 : cost <= budget + dashFt + 1e-9 ? 1 : 2);
          const all = [p.pathFrom, ...r.steps];
          const pts = all.map((q, i) => {
            const k = hexKey(hexAt(p.map, q)); const w = toWorld(center(parseKey(k)));
            if (!flying) return new THREE.Vector3(w.x, top(k) + 0.15 + (i > 0 && isVault(k) ? 1.5 : 0), w.z);
            const z = z0 + ((z1 - z0) * i) / Math.max(1, all.length - 1);
            return new THREE.Vector3(w.x, Math.max(top(k), BASE + (z / 5) * LEVEL) + 0.15, w.z);
          });
          // APEX 2.5 – white within the movement left, orange where only a Dash gets there, red beyond (+ climbing)
          const strikes = (r as { strikes?: StrikeAt[] }).strikes ?? [];
          const costs = [0, ...r.steps.map((st, n) => (flying ? flightCost(st.cost, (vertical * (n + 1)) / r.steps.length) : st.cost))];
          let from = 0;
          // APEX 4.8 – from where somebody may strike the way glows red
          const hot = (n: number) => strikes.length > 0 && n > strikes[0].at, runEnd = (n: number) => { let e = n; while (e + 1 < pts.length - 1 && band(costs[e + 2]) === band(costs[n + 1]) && hot(e + 2) === hot(n + 1)) e++; return e + 1; };
          while (from < pts.length - 1) {
            const to = runEnd(from), seg = pts.slice(from, to + 1);
            const col = hot(from + 1) ? 0xff2b1c : [0xf6f1e2, 0xffa040, 0xff5a4a][band(costs[from + 1])];
            const curve = seg.length > 2 ? new THREE.CatmullRomCurve3(seg, false, 'centripetal', 0.2) : new THREE.LineCurve3(seg[0], seg[1]);
            group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(4, seg.length * 6), 0.07, 6, false), new THREE.MeshBasicMaterial({ color: col })));
            from = to;
          }
          for (const st of strikes.slice(0, 4)) {
            const a = pts[st.at], b = pts[Math.min(pts.length - 1, st.at + 1)], mid = a.clone().lerp(b, 0.5);
            const sword = new THREE.Sprite(new THREE.SpriteMaterial({ map: dangerTexture(), transparent: true, depthTest: false })); sword.scale.set(1.15, 1.15, 1); sword.position.set(mid.x, mid.y + 0.75, mid.z); sword.renderOrder = 11; group.add(sword);
            const who = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(st.names.slice(0, 2).join(', '), '#ff9a8a', false), transparent: true, depthTest: false })); who.scale.set(2.8, 0.7, 1); who.position.set(mid.x, mid.y + 1.6, mid.z); who.renderOrder = 11; group.add(who);
          }
          if (!flying) {
            // the climb up at the end, and every Athletics check where it happens
            const end = pts[pts.length - 1], total = costs[costs.length - 1] + up.extraFt;
            if (riseFt) group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(end, end.clone().setY(end.y + (riseFt / 5) * LEVEL)), 4, 0.07, 6, false), new THREE.MeshBasicMaterial({ color: [0xf6f1e2, 0xffa040, 0xff5a4a][band(total)] })));
            const checks = pathChecks(p.map, r.path, hexAt(p.map, p.pathFrom), up.mode);
            if (typeof checks !== 'string') for (const c of checks.slice(0, 6)) {
              const at = pts[Math.min(pts.length - 1, c.at + 1)], risk = riskOf(c);
              const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(`${CHECK_ICON[c.kind]} DC ${c.dc}${risk ? ` · ${risk}` : ''}`, risk ? '#ff9a7a' : '#ffe3a0', false), transparent: true, depthTest: false }));
              sp.scale.set(2.8, 0.7, 1); sp.position.set(at.x, at.y + 0.9 + (c === checks.at(-1) ? (riseFt / 10) * LEVEL : 0), at.z); sp.renderOrder = 9; group.add(sp);
            }
          }
        }
      }
    }
    return add();
  }, [hover, p.pathFrom?.x, p.pathFrom?.y, p.pathBudget, p.pathDash, !!p.areaAt, tiles, height, p.aimAlt, p.flyAlt, p.sightFrom?.x, p.sightFrom?.y, p.sightSide, p.lineRangeFt, p.wayKey, tokenKey, quality]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- APEX 4.10: mist over the finished land, the sign under the guardian (both need what has been built above)
  const signKey = p.boss && (p.tokens ?? []).some((x) => x.tokenId === p.boss!.tokenId) ? `${p.boss.tokenId}|${p.boss.colour}` : '';
  useEffect(() => { const t = three.current, b = bossRef.current; const who = b && t?.tokens.children.find((g) => g.userData.tokenId === b.tokenId); if (!t || !b || !who) return; const box = new THREE.Box3().setFromObject(who), s = new Sign(b.colour, Math.max(1.9, Math.min(4.4, Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.72))); layers.current.sign = s; t.scene.add(s.group); dirty.current = true; return () => { t.scene.remove(s.group); s.dispose(); if (layers.current.sign === s) layers.current.sign = undefined; }; }, [signKey]);
  const mistNow = prefs.mist && quality !== 'low' ? Math.min(1, (p.env?.mist ?? 0) * (nightNow ? 1.25 : 1)) : 0;
  useEffect(() => {
    const t = three.current, R = p.map.hex?.radius; if (!t || !R || mistNow < 0.08 || !terrainRef.current) return; const l = envRef.current.light, dark = biome === 'shadow' || biome === 'hell' || biome === 'volcanic', tone = new THREE.Color(l?.fog ?? 0xc8d0d4).lerp(new THREE.Color(dark ? 0x3a3038 : biome === 'swamp' ? 0xa8b890 : 0xe4ecf0), nightNow ? 0.3 : 0.55);
    const h = buildGroundMist(mistNow, tone.getHex(), (R + 3) * 1.6, (x, z) => { const a = fromPixel(x * HEX_SIZE, z * HEX_SIZE, HEX_SIZE), c = center(a), y = terrainRef.current!.surfaceY(hexKey(a), x - c.x / HEX_SIZE, z - c.y / HEX_SIZE); return Number.isFinite(y) && y ? y : BASE - 0.1; }, quality === 'medium' ? 1 : 2);
    layers.current.mist = h; t.scene.add(h.group); dirty.current = true; return () => { t.scene.remove(h.group); h.dispose(); if (layers.current.mist === h) layers.current.mist = undefined; };
  }, [mistNow, tiles, height, biome, knownKey, quality, nightNow, p.storey]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- camera focus (active turn) and first framing
  useEffect(() => {
    if (!p.map.hex) return;
    const r = p.map.hex.radius;
    cam.current.dist = Math.max(14, r * 2.4);
    redraw();
  }, [p.map.hex?.radius]); // eslint-disable-line react-hooks/exhaustive-deps
  const [follow, setFollow] = useState(() => { try { const v = localStorage.getItem('apex.map.follow'); return v ? v === '1' : !p.gm; } catch { return !p.gm; } });
  const followRef = useRef<{ on: boolean; id?: string }>({ on: false }), trail = useRef<{ id?: string; x: number; z: number; run: boolean }>({ x: 0, z: 0, run: false }); followRef.current = { on: follow && !!p.selectedTokenId, id: p.selectedTokenId ?? undefined };
  const flyRaf = useRef(0);
  const flyTo = (w: { x: number; z: number }) => {
    cancelAnimationFrame(flyRaf.current);
    const from = { ...cam.current };
    const start = performance.now();
    const step = (now: number) => {
      const e = Math.min(1, (now - start) / 500), q = 1 - (1 - e) ** 3;
      cam.current.tx = from.tx + (w.x - from.tx) * q; cam.current.tz = from.tz + (w.z - from.tz) * q;
      redraw();
      if (e < 1) flyRaf.current = requestAnimationFrame(step);
    };
    flyRaf.current = requestAnimationFrame(step);
  };
  // APEX 3.7 – up or down the stairs the view goes along
  const storeyWas = useRef(p.storey ?? 0);
  useEffect(() => { if (storeyWas.current === (p.storey ?? 0)) return; storeyWas.current = p.storey ?? 0; const tk = (p.tokens ?? []).find((x) => x.tokenId === p.selectedTokenId); if (tk) flyTo(toWorld(center(parseKey(hexKey(hexAt(p.map, tk)))))); }, [p.storey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!p.focus) return;
    flyTo(toWorld(center(parseKey(hexKey(hexAt(p.map, p.focus))))));
    return () => cancelAnimationFrame(flyRaf.current);
  }, [p.focus?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // APEX 2.5 – WASD: held keys pan the camera (while the pointer is over the map or the map has focus)
  const keys = useRef(new Set<string>());
  const lastKeyFrame = useRef(0);
  const lastWeather = useRef(0);
  const camY = useRef(BASE);
  const camLift = useRef(0);
  const over = useRef(false);
  useEffect(() => {
    // APEX 3.9 – the keys work as soon as the map is there, wherever the pointer or the focus is: only text fields and open
    // dialogs keep them (a ticked box or a used list does not)
    const camKey = (e: KeyboardEvent) => (isKey(e, 'camUp') ? 'w' : isKey(e, 'camLeft') ? 'a' : isKey(e, 'camDown') ? 's' : isKey(e, 'camRight') ? 'd' : '');
    const typing = (e: KeyboardEvent) => { const el = e.target as HTMLElement | null; return !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable || (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|color|file)$/.test((el as HTMLInputElement).type)) || (el.tagName === 'SELECT' && !over.current)); };
    const mine = () => { const el = wrap.current; if (!el || !el.offsetParent) return false; if (over.current || document.activeElement === el) return true; const box = document.querySelector('[aria-modal="true"]'); return (!box || box.contains(el)) && [...document.querySelectorAll('[data-map3d]')].filter((x) => (x as HTMLElement).offsetParent)[0] === el; };
    const down = (e: KeyboardEvent) => {
      const k = camKey(e);
      if (!k || e.ctrlKey || e.metaKey || typing(e)) return;
      if (!mine()) return;
      e.preventDefault(); keys.current.add(k); dirty.current = true;
    };
    const up = (e: KeyboardEvent) => { const k = camKey(e); if (k) keys.current.delete(k); };
    const blur = () => keys.current.clear();
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  // --- render loop (wind, water, combat effects); pauses while the tab is hidden
  useEffect(() => {
    let raf = 0;
    const start = performance.now(); let start0 = start;
    let last = 0;
    let tick = performance.now(); const overload = new Overload();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const t = three.current;
      if (!t || document.hidden) return;
      // APEX 2.1 – render on demand: every frame only while something moves (effects, wind at medium/high, at most
      // the quality's frame rate); a still scene costs nothing
      const gap = now - tick; tick = now;
      if (holding.current) { start0 = now; return; }
      if (now - start0 > 6000 && qualityRef.current !== 'low' && !chosen() && overload.frame(gap)) { easeQuality(qualityRef.current === 'medium' ? 'low' : 'medium'); return; }
      const cfg = QUALITY[qualityRef.current];
      const busy = anim.current.fx.length > 0 || anim.current.moves.length > 0 || keys.current.size > 0 || !!sightRef.current?.step(now);
      const animate = cfg.fps > 0, guests = traderRef.current; if (groundLayer.current?.step(now)) dirty.current = true; for (const x of [...leavingRef.current]) { if (x.step(now)) dirty.current = true; if (x.gone) { t.effects.remove(x.group); x.dispose(); leavingRef.current = leavingRef.current.filter((y) => y !== x); dirty.current = true; } } for (const x of guests.values()) if (x.guest.step(now)) dirty.current = true;
      if (!dirty.current && !busy && !animate) return;
      if (!dirty.current && !busy && now - last < 1000 / (prefsRef.current.fps ? Math.min(cfg.fps, prefsRef.current.fps) : cfg.fps) - 1) return;
      last = now;
      dirty.current = false;
      const sec = (now - start) / 1000;
      const a = anim.current;
      a.time.value = sec;
      for (const c of a.crowns) { c.rotation.z = Math.sin(sec * 0.9 + c.userData.phase) * 0.035; c.rotation.x = Math.sin(sec * 0.7 + c.userData.phase * 1.3) * 0.025; }
      for (const w of a.water) w.opacity = 0.7 + Math.sin(sec * 1.3 + (w.userData.phase as number)) * 0.05;
      fireTime.value = sec;
      for (const w of a.wings) { if (w.userData.flapZ) w.rotation.z = Math.sin(sec * 6 + w.id) * (w.userData.amp as number) * (w.userData.side as number); else w.rotation.x = Math.sin(sec * 7 + w.id) * 0.6 * (w.userData.side as number); }
      // APEX 2.3 – idle life: breathing, weight shift, turning to the nearest opponent, creatures resting until approached
      idleStep(t.tokens, sec);
      if (postureStep(t.tokens, now, propTurn.current)) dirty.current = true;
      moverStep(t.tokens, now, animate);
      watch(t.tokens.children.filter((c) => c.userData.tokenId).map((c) => WATCHED.copy(c.position).setY(c.position.y + 1).clone()));
      if (poseStep(t.tokens, now) || movers(t.tokens)) dirty.current = true;
      faunaStep(a.fauna, t.tokens, sec, gentleRef.current);
      // standees turn towards the camera (around the vertical axis)
      const camPos = t.camera.position;
      CAMERA.copy(camPos); if (director.current.step(now)) dirty.current = true;
      for (const m of a.turnMarks) { const veil = m.userData.aura as THREE.Mesh[] | undefined; if (veil) { m.rotation.y = -now / 1600; const beat = 0.75 + Math.sin(now / 380) * 0.25; (veil[0].material as THREE.Material).opacity = 0.32 * beat; (veil[1].material as THREE.Material).opacity = 0.6 * beat; continue; } m.position.y = (m.userData.baseY as number) + Math.sin(now / 420) * 0.08; m.rotation.y = now / 900; }
      for (const c of a.cards) { const wp = c.getWorldPosition(new THREE.Vector3()); const parentRot = c.parent ? c.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion(); const yaw = Math.atan2(camPos.x - wp.x, camPos.z - wp.z); const pe = new THREE.Euler().setFromQuaternion(parentRot, 'YXZ'); c.rotation.y = yaw - pe.y; }
      const stageNow = director.current.time; a.fx = a.fx.filter((f) => { const age = (f.stage ? stageNow : now) - f.born; if (age > f.life) { f.dispose(); return false; } if (age >= 0) f.update(age / f.life); return true; });
      a.moves = a.moves.filter((m) => stepMove(m, now));
      // APEX 4.10 – every step is a step: heard, seen on the ground, and felt when something huge walks by
      for (const g of t.tokens.children) {
        const id = g.userData.tokenId as string | undefined; if (!id) continue; const was = soles.current.get(id), x = g.position.x, z = g.position.z; if (!was) { soles.current.set(id, { x, z, way: 0, side: 1, at: 0 }); continue; }
        const d = Math.hypot(x - was.x, z - was.z); was.x = x; was.z = z; if (d < 1e-4) { was.way = Math.max(was.way, 0.55); continue; } if (d > 2.5 || g.userData.aloft || g.userData.down) { was.way = 0; continue; }
        const size = Math.max(0.55, ((g.userData.idle as { height?: number } | undefined)?.height ?? 1.7) / 1.7); was.way += d; if (was.way < 1.02 * size || now - was.at < 95) continue; was.way = 0; was.at = now; was.side = -was.side;
        const k = hexKey(fromPixel(x * HEX_SIZE, z * HEX_SIZE, HEX_SIZE)), on = tilesRef.current.tiles.get(k)?.id; if (on === undefined) continue; const ground = groundOf(on, tilesRef.current.biome), near = 1 - Math.hypot(x - cam.current.tx, z - cam.current.tz) / 28;
        if (prefsRef.current.tracks && qualityRef.current !== 'low') layers.current.feet?.put(g.position, g.rotation.y, was.side, ground, size, sec);
        playStep(ground, Math.max(0, near) * (id === followRef.current.id ? 0.9 : 0.62) * (g.userData.sneaking ? 0.3 : 1), size); if (size > 2.1 && near > 0.2) shake(Math.min(0.3, 0.05 * size));
      }
      { const b = bossRef.current, s = layers.current.sign, at = b && s ? t.tokens.children.find((g) => g.userData.tokenId === b.tokenId) : undefined; if (s) { s.group.visible = !!at; if (at && b) { s.group.position.copy(at.position); s.step(sec, 1 - b.share); } } }
      if (layers.current.feet?.step(sec)) dirty.current = true; { const at = new THREE.Vector3(cam.current.tx, camY.current, cam.current.tz); layers.current.mist?.step(sec, at); layers.current.air?.step(sec, at); }
      const wx = envRef.current.weather;
      if (wx?.animated) wx.step(Math.min(0.1, (now - (lastWeather.current || now)) / 1000), new THREE.Vector3(cam.current.tx, 0, cam.current.tz));
      lastWeather.current = now;
      // APEX 2.5 – WASD pans smoothly while held (speed grows with the zoom)
      if (keys.current.size) {
        const c = cam.current, dt = Math.min(0.05, (now - (lastKeyFrame.current || now)) / 1000), sp = c.dist * 0.9 * dt;
        const fw = (keys.current.has('w') ? 1 : 0) - (keys.current.has('s') ? 1 : 0), rt = (keys.current.has('d') ? 1 : 0) - (keys.current.has('a') ? 1 : 0);
        c.tx += (-Math.sin(c.yaw) * fw + Math.cos(c.yaw) * rt) * sp; c.tz += (-Math.cos(c.yaw) * fw - Math.sin(c.yaw) * rt) * sp;
      }
      // the same pace on every device: also where only a few pictures a second are drawn
      const ease = 1 - Math.exp(-5.7 * Math.min(0.5, (now - (lastKeyFrame.current || now - 16)) / 1000));
      lastKeyFrame.current = now;
      const c = cam.current;
      // APEX 4.6 – the camera walks along with one's own figure; whoever moves the map while it stands keeps that view
      if (followRef.current.on) {
        const me = t.tokens.children.find((x) => x.userData.tokenId === followRef.current.id), f = trail.current;
        if (me) {
          if (f.id !== followRef.current.id || Math.hypot(me.position.x - f.x, me.position.z - f.z) > 0.004) f.run = true; // also on arrival: the figure comes into view
          f.id = followRef.current.id; f.x = me.position.x; f.z = me.position.z;
          if (drag.current || keys.current.size) f.run = false;
          if (f.run) { const dx = f.x - c.tx, dz = f.z - c.tz; c.tx += dx * ease; c.tz += dz * ease; dirty.current = true; if (Math.hypot(dx, dz) < 0.05) f.run = false; }
        }
      }
      // APEX 2.6 – the camera looks at the ground under its target and never dips below the terrain (no see-through ground)
      const groundAt = (x: number, z: number) => { const terr = terrainRef.current; if (!terr) return BASE; const h = fromPixel(x * HEX_SIZE, z * HEX_SIZE, HEX_SIZE); const k = hexKey(h); const cw = center(h); return terr.surfaceY(k, x - cw.x / HEX_SIZE, z - cw.y / HEX_SIZE) || BASE; };
      const ty = groundAt(c.tx, c.tz);
      camY.current += (ty - camY.current) * (Math.abs(ty - camY.current) > 30 ? 1 : 0.15);
      const cx = c.tx + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, cz = c.tz + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist;
      let cy = camY.current + Math.sin(c.pitch) * c.dist;
      // APEX 3.7 – the ground is never cut open: where a cliff stands in the way, the camera rises over it
      let need = groundAt(cx, cz) + 1.6;
      for (let i = 3; i <= 9; i++) { const f = i / 10, g = groundAt(c.tx + (cx - c.tx) * f, c.tz + (cz - c.tz) * f) + 0.7; if (g > camY.current + 0.9) need = Math.max(need, camY.current + 0.9 + (g - camY.current - 0.9) / f); }
      const lift = Math.max(0, Math.min(need, camY.current + c.dist * 1.6) - cy); camLift.current += (lift - camLift.current) * (Math.abs(lift - camLift.current) > 40 ? 1 : 0.14);
      cy += camLift.current; if (Math.abs(lift - camLift.current) > 0.02) dirty.current = true;
      const q = shaking(now) * Math.min(1, c.dist / 22) * 0.55; if (q) dirty.current = true;
      t.camera.position.set(cx + Math.sin(now * 0.071) * q, cy + Math.sin(now * 0.093 + 1) * q, cz + Math.sin(now * 0.083 + 2) * q);
      t.camera.lookAt(c.tx + Math.sin(now * 0.067 + 3) * q * 0.5, camY.current + 1, c.tz);
      sightRef.current?.lookAt(c.tx, camY.current, c.tz, 1 - THREE.MathUtils.smoothstep(c.dist, 15, 24));
      if (Math.abs(ty - camY.current) > 0.01) dirty.current = true;
      lampStep(t.scene, LAMPS[qualityRef.current], [...t.tokens.children.flatMap((c) => (c.userData.lit ? [c.userData.lit as THREE.Object3D] : [])), ...a.lights], sec);
      if (fresh.current && builtOnce.current) { prepare(t); if (holding.current) { dirty.current = true; return; } }
      const info = t.renderer.info, from = performance.now(); info.autoReset = false; info.reset();
      if (t.composer) t.composer.render(); else t.renderer.render(t.scene, t.camera);
      perf.frameMs = perf.frameMs * 0.9 + (performance.now() - from) * 0.1; perf.calls = info.render.calls; perf.triangles = info.render.triangles; perf.textures = info.memory.textures; perf.geometries = info.memory.geometries; perf.programs = info.programs?.length ?? 0; perf.size = `${t.renderer.domElement.width}×${t.renderer.domElement.height}`; perf.at = now; info.autoReset = true;
      t.renderer.shadowMap.needsUpdate = false;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // --- combat effects in 3D (APEX 1.9): streak, burst, floating number, area flash
  const seenFx = useRef<Set<string> | null>(null), holdingNow = useRef(p.holding); holdingNow.current = p.holding;
  useEffect(() => {
    const t = three.current;
    const list = p.fx ?? [];
    if (!t) return;
    if (!seenFx.current) { const newest = Math.max(0, ...list.map((f) => f.at)); seenFx.current = new Set(list.filter((f) => newest - f.at > 3000).map((f) => f.id)); }
    const fresh = list.filter((f) => f.kind !== 'move' && !seenFx.current!.has(f.id)).sort((a, b) => a.at - b.at);
    const now = performance.now(), mineHeld = p.holding ? `pc-${p.holding.tokenId}` : '';
    const posOf = (actor?: string) => {
      if (!actor) return null;
      const id = actor.replace(/^(pc|npc)-/, '');
      const g = t.tokens.children.find((c) => c.userData.tokenId === id);
      return g ? g.position.clone().add(new THREE.Vector3(0, 1.2, 0)) : null;
    };
    // APEX 4.1 – a ping: rings run out from the hex, a beam stands over it, the name above
    const pingAt = (f: SceneFx) => {
      const k = hexKey(hexAt(p.map, f.point!)), w = toWorld(center(parseKey(k))), y = top(k) + 0.12, col = new THREE.Color(f.color ?? '#ffe39a'), g = new THREE.Group(); g.position.set(w.x, y, w.z);
      const flat = () => new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const rings = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 40), flat()); m.rotation.x = -Math.PI / 2; g.add(m); return m; });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.34, 7, 20, 1, true), flat()); beam.position.y = 3.5; g.add(beam);
      const name = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(f.label ?? 'Here!', `#${col.getHexString()}`, true), transparent: true, depthTest: false })); name.scale.set(2.6, 0.65, 1); name.position.y = 2.4; name.renderOrder = 11; g.add(name);
      t.effects.add(g);
      const update = (q: number) => { rings.forEach((m, i) => { const x = (q * 4 + i / 3) % 1; m.scale.setScalar(0.4 + x * 2.6); m.material.opacity = (1 - x) * 0.85 * Math.min(1, (1 - q) * 5); }); beam.material.opacity = 0.4 * Math.min(1, (1 - q) * 4) * (0.75 + Math.sin(q * 50) * 0.25); name.material.opacity = Math.min(1, (1 - q) * 5); name.position.y = 3 + Math.sin(q * 25) * 0.12; };
      anim.current.fx.push({ born: performance.now(), life: 5000, update, dispose: () => { t.effects.remove(g); g.traverse((o) => { const m = o as THREE.Mesh; if (!(o instanceof THREE.Sprite)) m.geometry?.dispose(); const mat = m.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined; mat?.map?.dispose(); mat?.dispose(); }); } });
      play('coins');
    };
    fresh.forEach((f, i) => {
      seenFx.current!.add(f.id);
      // APEX 4.2 – a spell held ready, a spell let go; whatever belongs to a cast waits for its moment
      if (f.kind === 'hold') { if (f.from && f.from !== mineHeld) director.current.hold(f.from, f.spell ? f : null, now); return; }
      if (f.kind === 'spell') { const c = director.current.cast(f, now), who = f.from ? t.tokens.children.find((x) => x.userData.tokenId === f.from!.replace(/^(pc|npc)-/, '')) : undefined; if (c && who) who.userData.pose = { kind: 'cast', born: performance.now() + Math.max(c.born, c.release - 260) - director.current.time } satisfies Pose; return; }
      // APEX 4.4 – found: the pictures of the things rise over the hero
      if (f.kind === 'loot') { const at = posOf(f.to), got = (f.got ?? []).slice(0, 5); if (!at || !got.length) return;
        const cards = got.map((x) => { const map = new THREE.CanvasTexture(lootCard(x, () => { map.needsUpdate = true; redraw(); })); map.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, opacity: 0 })); s.renderOrder = 12; t.effects.add(s); return s; }), side = new THREE.Vector3().setFromMatrixColumn(t.camera.matrixWorld, 0);
        anim.current.fx.push({ born: now + i * 120, life: 4200, update: (k) => cards.forEach((s, n) => { const w = lootFlight(n, cards.length, k), z = Math.min(2.2, Math.max(0.9, t.camera.position.distanceTo(at) * 0.055)); s.position.copy(at).addScaledVector(side, w.x * 1.75 * z).add(new THREE.Vector3(0, 0.4 + w.y * 1.9 * z, 0)); s.scale.set(1.7 * w.size * z, 2.05 * w.size * z, 1); s.material.opacity = w.alpha; }), dispose: () => cards.forEach((s) => { t.effects.remove(s); s.material.map?.dispose(); s.material.dispose(); }) }); play('coins'); return; }
      // APEX 4.7 – petted: the nearest of them comes along, and hearts rise
      if (f.kind === 'pet' && f.point) {
        const who = t.tokens.children.find((c) => c.userData.tokenId === f.to?.replace(/^pc-/, '')), w = toWorld(center(parseKey(hexKey(hexAt(p.map, f.point))))), sec = anim.current.time.value, pal = anim.current.fauna.filter((c) => c.behaviour !== 'fly' && Math.hypot(c.home.x - w.x, c.home.z - w.z) < 5).sort((a, b) => (who ? a.obj.position.distanceTo(who.position) - b.obj.position.distanceTo(who.position) : 0))[0]; if (!pal) return;
        if (who) pal.fond = { until: sec + 14, who };
        const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!; g.fillStyle = '#ff6f91'; g.beginPath(); g.moveTo(32, 56); g.bezierCurveTo(2, 34, 8, 8, 24, 10); g.bezierCurveTo(30, 11, 32, 17, 32, 20); g.bezierCurveTo(32, 17, 34, 11, 40, 10); g.bezierCurveTo(56, 8, 62, 34, 32, 56); g.fill();
        const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; const hearts = [0, 1, 2, 3, 4].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, opacity: 0 })); s.renderOrder = 12; t.effects.add(s); return s; });
        anim.current.fx.push({ born: now, life: 4200, update: (k) => hearts.forEach((s, n) => { const q = k * 1.6 - n * 0.14, on = q > 0 && q < 1; s.position.copy(pal.obj.position).add(new THREE.Vector3(Math.sin(n * 2.3 + q * 3) * 0.28, 0.9 + q * 1.3, Math.cos(n * 1.7) * 0.2)); s.scale.setScalar(0.34); s.material.opacity = on ? Math.sin(q * Math.PI) : 0; }), dispose: () => { hearts.forEach((s) => { t.effects.remove(s); s.material.dispose(); }); map.dispose(); } }); return; }
      const due = director.current.due(f); if (due !== null && f.kind === 'area') return;
      const born = due !== null ? due - 440 : now + i * 220;
      const color = new THREE.Color(FX_COLOR[f.element] ?? '#ffffff');
      const to = posOf(f.to) ?? (f.hexes?.length ? (() => { const k = f.hexes![Math.floor(f.hexes!.length / 2)]; const w = toWorld(center(parseKey(k))); return new THREE.Vector3(w.x, top(k) + 1, w.z); })() : null);
      const from = posOf(f.from);
      // APEX 3.1 – the figures act: strike, shoot, cast, take the blow
      const figureOf = (actor?: string) => (actor ? t.tokens.children.find((c) => c.userData.tokenId === actor.replace(/^(pc|npc)-/, '')) : undefined);
      const doer = figureOf(f.from), victim = f.to !== f.from ? figureOf(f.to) : undefined;
      if (doer && due === null) {
        if (victim && !doer.userData.moving) { doer.rotation.y = Math.atan2(victim.position.x - doer.position.x, victim.position.z - doer.position.z); yawMemory.set(doer.userData.tokenId as string, doer.rotation.y); }
        doer.userData.pose = { kind: f.kind === 'act' || f.kind === 'heal' || f.kind === 'buff' || f.kind === 'area' || (f.ranged && f.element !== 'physical') ? 'cast' : f.ranged ? 'shoot' : 'strike', born } satisfies Pose;
      }
      if (victim && (f.kind === 'hit' || f.kind === 'crit' || f.kind === 'miss')) victim.userData.pose = { kind: f.kind === 'miss' ? 'dodge' : 'flinch', born: due !== null ? performance.now() + due - director.current.time : born + (f.ranged ? 420 : 180) } satisfies Pose;
      // APEX 4.10 – heavy blows are felt
      { const mine2 = f.to === `pc-${p.selectedTokenId}`, hard = f.kind === 'crit' ? 0.5 : f.kind === 'area' && /thunder|fire|force|physical/.test(f.element) ? 0.35 : f.kind === 'hit' && mine2 ? 0.2 : 0; if (hard) window.setTimeout(() => shake(hard), Math.max(0, due !== null ? due - director.current.time : i * 220 + (f.ranged ? 420 : 200))); }
      const objs: THREE.Object3D[] = [];
      if (f.kind === 'ping' && f.point) { pingAt(f); return; }
      const add = (o: THREE.Object3D) => { t.effects.add(o); objs.push(o); return o; };
      let update: (k: number) => void = () => undefined;
      const parts: Array<(k: number) => void> = [];
      if (f.kind === 'area' && f.hexes) {
        const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
        for (const k of f.hexes) {
          const pts = Array.from({ length: 6 }, (_, j) => corner(0, 0, 0.95, j));
          const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map((v) => new THREE.Vector2(v.x, v.y)))); g.rotateX(Math.PI / 2);
          const mesh = new THREE.Mesh(g, m); const w = toWorld(center(parseKey(k))); mesh.position.set(w.x, top(k) + 0.08, w.z);
          add(mesh);
        }
        // a fireball-like sphere at the area's centre
        const ball = add(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false })));
        if (to) ball.position.copy(to);
        const r = Math.max(1, (f.sizeFt ?? 10) / 5);
        parts.push((k) => { m.opacity = k < 0.15 ? k / 0.15 * 0.6 : 0.6 * (1 - (k - 0.15) / 0.85); const b = ball as THREE.Mesh; b.scale.setScalar(0.3 + r * Math.min(1, k * 3)); (b.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.55 * (1 - k * 1.4)); });
      }
      if (due === null && from && to && f.kind !== 'area' && (f.ranged || from.distanceTo(to) > 2.5)) {
        const geo = new THREE.BufferGeometry().setFromPoints([from, from.clone()]);
        const line = add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, linewidth: 2 }))) as THREE.Line;
        const glow = add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color }))) as THREE.Mesh;
        parts.push((k) => { const p2 = Math.min(1, k / 0.25); const head = from.clone().lerp(to, p2); geo.setFromPoints([from.clone().lerp(to, Math.max(0, p2 - 0.35)), head]); glow.position.copy(head); (line.material as THREE.LineBasicMaterial).opacity = k < 0.4 ? 1 : Math.max(0, 1 - (k - 0.4) * 3); glow.visible = k < 0.3; });
      }
      if (due === null && to && (f.kind === 'hit' || f.kind === 'crit' || f.kind === 'heal' || f.kind === 'buff' || f.kind === 'debuff')) {
        const burst = add(new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), new THREE.MeshBasicMaterial({ color: f.kind === 'heal' ? 0x7cf0a7 : f.kind === 'buff' ? 0xffe6a3 : color, transparent: true, opacity: 0, depthWrite: false }))) as THREE.Mesh;
        burst.position.copy(to);
        parts.push((k) => { const q = Math.max(0, (k - 0.2) / 0.5); burst.scale.setScalar(0.4 + q * (f.kind === 'crit' ? 2.6 : 1.8)); (burst.material as THREE.MeshBasicMaterial).opacity = q > 0 && q < 1 ? 0.5 * (1 - q) : 0; });
      }
      const risen = f.label === 'Level Up!' && !!to; if (risen) parts.push(levelUpBurst(to!, add));
      const text = risen ? 'LEVEL UP!' : f.kind === 'act' ? `${actIcon(f.label)} ${f.label ?? ''}` : f.kind === 'miss' ? 'Miss' : f.kind === 'resist' ? 'Resisted' : f.kind === 'heal' ? `+${f.amount ?? ''}` : f.kind === 'buff' ? `✦ ${f.label ?? ''}` : f.kind === 'debuff' ? `✧ ${f.label ?? ''}` : f.kind === 'area' ? '' : `${f.kind === 'crit' ? 'CRIT ' : ''}−${f.amount ?? 0}`;
      if (to && text) {
        const tc = f.kind === 'miss' || f.kind === 'resist' ? '#cfc8bb' : f.kind === 'heal' ? '#7cf0a7' : f.kind === 'crit' ? '#ffd76a' : f.kind === 'buff' ? '#ffe6a3' : f.kind === 'debuff' ? '#d6b8ff' : f.element === 'physical' ? '#ff6b5a' : `#${color.getHexString()}`;
        const spr = add(new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(text, risen ? '#ffd76a' : tc, f.kind === 'crit' || risen), transparent: true, depthTest: false, opacity: 0 }))) as THREE.Sprite;
        const w0 = risen ? 7 : f.kind === 'crit' ? 5 : 3.6;
        spr.scale.set(w0, w0 / 4, 1); spr.renderOrder = 10;
        parts.push((k) => { const q = Math.max(0, (k - 0.2) / 0.8); spr.position.copy(to).add(new THREE.Vector3(0, 1 + q * 1.6, 0)); spr.material.opacity = q <= 0 ? 0 : q < 0.15 ? q / 0.15 : Math.max(0, 1 - (q - 0.6) / 0.4); });
      }
      update = (k) => parts.forEach((fn) => fn(k));
      // dev only: window.__apex3dSlow stretches the effects (screenshots in tests)
      const slow = import.meta.env.DEV ? Number((window as unknown as { __apex3dSlow?: number }).__apex3dSlow) || 1 : 1;
      anim.current.fx.push({ stage: due !== null, born, life: (risen ? 5200 : 2200) * slow, update, dispose: () => objs.forEach((o) => { t.effects.remove(o); const m = o as THREE.Mesh; m.geometry?.dispose(); const mat = m.material as THREE.Material & { map?: THREE.Texture | null }; mat?.map?.dispose(); mat?.dispose?.(); }) });
    });
  }, [p.fx]); // eslint-disable-line react-hooks/exhaustive-deps

  // APEX 4.2 – the spell in the own hand: at once, without asking the server
  useEffect(() => {
    if (!three.current || !p.holding) return; const h = p.holding, actor = `pc-${h.tokenId}`; director.current.hold(actor, { element: h.element, spell: { name: h.name, level: h.level, cls: h.cls } }, performance.now()); redraw();
    // let go by casting: the show takes it over; put away: it goes out after a moment
    return () => { window.setTimeout(() => { if (holdingNow.current !== h) { if (!holdingNow.current) director.current.drop(actor); redraw(); } }, 700); };
  }, [p.holding?.tokenId, p.holding?.name, quality]); // eslint-disable-line react-hooks/exhaustive-deps

  const auraKey = JSON.stringify((p.tokens ?? []).flatMap((tk) => (tk.auras ?? []).map((a) => [tk.enemy ? `npc-${tk.tokenId}` : `pc-${tk.tokenId}`, ...a])));
  useEffect(() => { director.current.auras((JSON.parse(auraKey) as Array<[string, AuraKind, number]>).map(([actor, kind, ft]) => ({ actor, kind, ft }))); redraw(); }, [auraKey, tokenKey, quality, people]); // eslint-disable-line react-hooks/exhaustive-deps
  const aimKey = p.holding?.aim ? JSON.stringify(p.holding.aim) : '';
  useEffect(() => { const h = p.holding; director.current.aim(h ? `pc-${h.tokenId}` : '', h?.aim ?? null, h ? ELEMENT_COLORS[h.element] : undefined); redraw(); return () => { director.current.aim('', null); redraw(); }; }, [aimKey, p.holding?.element, quality]); // eslint-disable-line react-hooks/exhaustive-deps
  // APEX 4.1 – the merchant with the llamas: walks in when the shop opens, leaves when it closes
  const traderPlace = useRef(p.label), traderRef = useRef(new Map<string, { guest: Trader; visit: string }>()), leavingRef = useRef<Trader[]>([]), tradersKey = p.traders ? JSON.stringify(p.traders.map((x) => [x.id ?? 'first', `${x.spot.q},${x.spot.r}`, x.kind ?? 'wanderer', x.visit ?? 0, x.since ?? 0])) : '';
  useEffect(() => {
    const t = three.current; if (!t) return;
    // APEX 4.5 – another map (the Obelisk, a battle): the camp of the last one is not carried along, not even while it packs up
    if (!tradersKey || traderPlace.current !== p.label) { for (const g of [...traderRef.current.values()].map((x) => x.guest).concat(leavingRef.current)) { t.effects.remove(g.group); g.dispose(); } traderRef.current.clear(); leavingRef.current = []; traderPlace.current = p.label; redraw(); if (!tradersKey) return; }
    const now = performance.now(), want = new Map((JSON.parse(tradersKey) as Array<[string, string, string, number, number]>).map((x) => [x[0], x]));
    // who is no longer wanted packs up and leaves; the others are set up again where they are (another quality, new heights)
    for (const [id, x] of [...traderRef.current]) { const w = want.get(id), same = !!w && `${w[2]}|${w[3]}` === x.visit; if (same) { t.effects.remove(x.guest.group); x.guest.dispose(); } else { x.guest.leave(now); leavingRef.current.push(x.guest); } traderRef.current.delete(id); }
    const R = p.map.hex!.radius, mid = toWorld(center({ q: 0, r: 0 }));
    for (const [id, [, at, kind, visit, since]] of want) {
      const spot = parseKey(at as HexKey), to = hexCentre(p.map, spot);
      // the shortest free way in from the edge of the land, near the place where the road comes in (APEX 4.4)
      const gate = ENTRANCE;
      const rim = hexesInRange({ q: 0, r: 0 }, R - 1).filter((h) => distance(h, { q: 0, r: 0 }) === R - 1).sort((a, b) => distance(a, gate) - distance(b, gate)), way = rim.slice(0, 24).filter((_, i) => i % 2 === 0).flatMap((h) => { const m = hexMovementCost(p.map, hexCentre(p.map, h), to); return m.ok ? [{ cost: m.cost, hexes: [h, ...m.steps.map((s) => hexAt(p.map, s))] }] : []; }).sort((a, b) => a.cost - b.cost)[0];
      const path = (way?.hexes ?? hexLine(rim[0], spot)).map((h) => { const w = toWorld(center(h)); return new THREE.Vector3(w.x, top(hexKey(h)), w.z); });
      // APEX 4.4 – the visit has a beginning: whoever joins later sees them where they are by then, sitting as a rule
      const guest = buildTrader(path.length > 1 ? path : [path[0], path[0].clone()], since ? Math.max(0, Date.now() - since) : Infinity, now, new THREE.Vector3(mid.x, 0, mid.z), kind); traderRef.current.set(id, { guest, visit: `${kind}|${visit}` }); t.effects.add(guest.group);
    }
    redraw();
  }, [tradersKey, quality, height, p.label]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const here = traderRef.current; return () => { for (const x of here.values()) x.guest.dispose(); here.clear(); for (const x of leavingRef.current) x.dispose(); leavingRef.current = []; }; }, []);

  // APEX 4.8 – where a portal leads stands above it; 4.9 – only while one points at it
  const portalNames = useRef<THREE.Group | null>(null);
  const portalKey = JSON.stringify(p.map.nodes.filter((n) => n.id.startsWith('portal-')).map((n) => [hexKey(hexAt(p.map, n)), n.label]));
  useEffect(() => {
    const t = three.current; if (!t) return; const layer = new THREE.Group();
    for (const [k, name] of JSON.parse(portalKey) as Array<[HexKey, string]>) { const w = toWorld(center(parseKey(k))), sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(name, '#cfeaff', false), transparent: true, depthWrite: false })); sp.scale.set(5.2, 1.3, 1); sp.position.set(w.x, top(k) + 2.95, w.z); sp.renderOrder = 6; sp.visible = false; sp.userData.hex = k; layer.add(sp); } portalNames.current = layer;
    t.scene.add(layer); redraw(); return () => { t.scene.remove(layer); layer.traverse((o) => { if ((o as THREE.Sprite).isSprite) { ((o as THREE.Sprite).material.map)?.dispose(); (o as THREE.Sprite).material.dispose(); } }); };
  }, [portalKey, height, quality]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let any = false; for (const sp of portalNames.current?.children ?? []) { const on = !!hover && (sp.userData.hex === hover || (distance(parseKey(sp.userData.hex as HexKey), parseKey(hover)) === 1 && !(portalNames.current!.children.some((x) => x.userData.hex === hover)))); if (sp.visible !== on) { sp.visible = on; any = true; } } if (any) redraw(); }, [hover, portalKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- picking
  const ray = useRef(new THREE.Raycaster());
  /** Posts round the things that can be clicked: hex, foot, radius, height. */
  const bodies = useRef<Body3[]>([]);
  useEffect(() => {
    const list: Body3[] = []; for (const [k, tl] of tiles) { const b = BODY.find(([re]) => re.test(tl.id)); if (!b || fogOf.get(k) === '.') continue; const w = toWorld(center(parseKey(k))); list.push({ k, x: w.x, z: w.z, y: top(k), r: b[1], h: b[2] }); if (tl.id === 'obelisk') for (const [r, h] of [[0.5, 0.75], [0.35, 2.6], [0.27, 4.35], [0.14, 4.85]]) list.push({ k, x: w.x, z: w.z, y: top(k), r, h }); }
    for (const g of p.traders ?? []) { const k = hexKey(g.spot), w = toWorld(center(g.spot)); list.push({ k, x: w.x, z: w.z, y: top(k), r: 1.35, h: 2.7 }); } bodies.current = list;
  }, [tiles, height, knownKey, p.traders]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (e: { clientX: number; clientY: number }): { token?: string; hex?: HexKey } => {
    const t = three.current;
    if (!t) return {};
    const r = t.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.current.setFromCamera(ndc, t.camera);
    const hitTok = ray.current.intersectObjects(t.tokens.children.flatMap((c) => c.children.filter((o) => o.userData.pick)), false)[0];
    if (hitTok) { let o: THREE.Object3D | null = hitTok.object; while (o && !o.userData.tokenId) o = o.parent; if (o) return { token: o.userData.tokenId as string, hex: hexKey(hexAt(p.map, { x: (o.position.x * HEX_SIZE) + ox, y: (o.position.z * HEX_SIZE) + oy })) }; }
    const hits = ray.current.intersectObjects(t.ground.filter((g) => !g.userData.noPick), false); // props are see-through for picking (merged meshes)
    const hit = hits[0];
    // APEX 4.11 – what one can use is hit where one sees it: the whole obelisk, chest, stall or portal, not only the ground under it
    { const o = ray.current.ray.origin, d = ray.current.ray.direction; let best: HexKey | null = null, near = hit ? hit.distance : Infinity; for (const b of bodies.current) { const s = rayPost(o, d, b); if (s !== null && s < near) { near = s; best = b.k; } } if (best) return { hex: best }; }
    if (!hit) return {};
    if ((hit.object as THREE.InstancedMesh).isInstancedMesh && hit.object.userData.keys && hit.instanceId !== undefined) return { hex: (hit.object.userData.keys as HexKey[])[hit.instanceId] };
    { let o: THREE.Object3D | null = hit.object; while (o && o.parent !== t.dynamic) o = o.parent; if (o) return { hex: hexKey(hexAt(p.map, { x: o.position.x * HEX_SIZE + ox, y: o.position.z * HEX_SIZE + oy })) }; }
    const px = { x: hit.object.position.x * HEX_SIZE + ox, y: hit.object.position.z * HEX_SIZE + oy };
    return { hex: hexKey(hexAt(p.map, px)) };
  };

  /** Beyond the edge: where the pointer meets the lower land around the board. */
  const outside = (e: { clientX: number; clientY: number }) => {
    const t = three.current; if (!t || !p.onOutside || !p.map.hex) return false;
    const r = t.renderer.domElement.getBoundingClientRect(); ray.current.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), t.camera);
    const at = ray.current.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(BASE - BOARD_LIFT)), new THREE.Vector3()); if (!at) return false;
    const h = fromPixel(at.x * HEX_SIZE, at.z * HEX_SIZE, HEX_SIZE), far = distance(h, ORIGIN) - p.map.hex.radius; if (far < 1 || far > 60) return false;
    p.onOutside(scenePoint(hexKey(h))); return true;
  };

  // --- controls
  const drag = useRef<{ button: number; x: number; y: number; moved: boolean } | null>(null);
  // APEX 2.6 – touch: one finger pans, two fingers pinch to zoom, twist to orbit and move up/down to tilt
  const hoverRaf = useRef(0);
  const hoverAt = useRef<{ clientX: number; clientY: number } | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; a: number; my: number } | null>(null);
  const twoFinger = () => { const [a, b] = [...touches.current.values()]; return { d: Math.hypot(b.x - a.x, b.y - a.y), a: Math.atan2(b.y - a.y, b.x - a.x), my: (a.y + b.y) / 2 }; };
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2) { pinch.current = twoFinger(); if (drag.current) drag.current.moved = true; return; }
    }
    if (e.button === 1 && e.ctrlKey && p.onPing) { e.preventDefault(); const k = pick(e).hex; if (k) p.onPing(k); return; }
    drag.current = { button: e.button, x: e.clientX, y: e.clientY, moved: false };
    if (e.button === 1) e.preventDefault();
  };
  const painted = useRef<HexKey | null>(null);
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size >= 2 && pinch.current) {
        const now = twoFinger(), c = cam.current, was = pinch.current;
        if (now.d > 10 && was.d > 10) c.dist = Math.max(5, Math.min(140, c.dist * (was.d / now.d)));
        let da = now.a - was.a; da = Math.atan2(Math.sin(da), Math.cos(da));
        c.yaw -= da;
        c.pitch = Math.max(0.12, Math.min(1.5, c.pitch + (now.my - was.my) * 0.004));
        pinch.current = now;
        redraw();
        return;
      }
    }
    const d = drag.current;
    if (d && d.button === 0 && p.paintDrag && !e.shiftKey) {
      if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true;
      const k = d.moved ? pick(e).hex : undefined;
      if (k && k !== painted.current) { painted.current = k; setHover(k); p.onHexClick?.(k, scenePoint(k)); }
      return;
    }
    if (d && (d.button === 0 || d.button === 1 || (d.button === 2 && p.paintDrag))) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      d.x = e.clientX; d.y = e.clientY;
      const c = cam.current;
      if (d.button === 1 || e.shiftKey) {
        // orbit and tilt
        c.yaw -= dx * 0.008;
        c.pitch = Math.max(0.12, Math.min(1.5, c.pitch + dy * 0.006));
      } else {
        const s = c.dist / 600;
        c.tx -= (dx * Math.cos(c.yaw) + dy * Math.sin(c.yaw)) * s;
        c.tz -= (-dx * Math.sin(c.yaw) + dy * Math.cos(c.yaw)) * s;
      }
      redraw();
      return;
    }
    // at most one look per frame
    const at = { clientX: e.clientX, clientY: e.clientY };
    if (hoverRaf.current) { hoverAt.current = at; return; }
    hoverAt.current = at;
    hoverRaf.current = requestAnimationFrame(() => { hoverRaf.current = 0; if (!hoverAt.current || drag.current) return; const k = pick(hoverAt.current).hex ?? null; setHover((h) => (h === k ? h : k)); });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') {
      const wasPinch = touches.current.size >= 2;
      touches.current.delete(e.pointerId);
      if (touches.current.size < 2) pinch.current = null;
      if (wasPinch || touches.current.size) { drag.current = null; return; } // ending a pinch is no tap
    }
    const d = drag.current;
    drag.current = null; painted.current = null;
    if (!d || d.moved || d.button !== 0) return;
    const hit = pick(e);
    if (hit.token && p.onTokenClick) return p.onTokenClick(hit.token);
    if (hit.hex && p.onHexClick) p.onHexClick(hit.hex, scenePoint(hit.hex));
    else if (!hit.hex && p.onHexClick) outside(e);
  };
  const onDouble = (e: React.MouseEvent) => {
    // APEX 2.5 – double-click any figure (also enemies, also off-turn): centre the camera on it
    const hit = pick(e);
    if (!hit.token) return;
    const o = three.current?.tokens.children.find((c) => c.userData.tokenId === hit.token);
    if (o) flyTo({ x: o.position.x, z: o.position.z });
  };
  const onContext = (e: React.MouseEvent) => {
    e.preventDefault();
    const hit = pick(e);
    if (hit.token && p.onTokenContext) return p.onTokenContext(hit.token);
    if (hit.hex && p.onHexContext) p.onHexContext(hit.hex, scenePoint(hit.hex));
    else if (!hit.hex) outside(e);
  };
  useEffect(() => {
    const el = wrap.current!;
    const wheel = (e: WheelEvent) => { if (e.shiftKey) return; e.preventDefault(); cam.current.dist = Math.max(5, Math.min(140, cam.current.dist * (e.deltaY > 0 ? 1.12 : 1 / 1.12))); redraw(); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    const c = cam.current;
    const map: Record<string, () => void> = {
      ArrowLeft: () => { c.tx -= Math.cos(c.yaw); c.tz += Math.sin(c.yaw); }, ArrowRight: () => { c.tx += Math.cos(c.yaw); c.tz -= Math.sin(c.yaw); },
      ArrowUp: () => { c.tx -= Math.sin(c.yaw); c.tz -= Math.cos(c.yaw); }, ArrowDown: () => { c.tx += Math.sin(c.yaw); c.tz += Math.cos(c.yaw); },
      q: () => { c.yaw += 0.15; }, e: () => { c.yaw -= 0.15; }, r: () => { c.pitch = Math.min(1.5, c.pitch + 0.08); }, f: () => { c.pitch = Math.max(0.12, c.pitch - 0.08); },
      '+': () => { c.dist = Math.max(5, c.dist / 1.15); }, '-': () => { c.dist = Math.min(140, c.dist * 1.15); }, '0': () => { c.tx = 0; c.tz = 0; c.yaw = 0.6; c.pitch = 0.95; },
    };
    const f = map[e.key];
    if (f) { e.preventDefault(); f(); redraw(); }
  };
  const hoverInfo = hover ? tiles.get(hover) : undefined;

  return (
    <div className="relative h-full w-full select-none" style={{ minHeight: 360 }}>
      <div ref={wrap} data-map3d className="absolute inset-0 touch-none outline-none focus-visible:ring-2 focus-visible:ring-gold-400/50" tabIndex={0} role="application" data-testid="hex-scene-3d"
        aria-label={`${p.label}. 3D map. WASD or drag to pan, middle mouse button to orbit and tilt, mouse wheel zooms, Q/E orbit, R/F tilt, double-click a figure to centre it.`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={(e) => { touches.current.delete(e.pointerId); pinch.current = null; drag.current = null; }} onPointerEnter={() => { over.current = true; }} onPointerLeave={() => { hoverAt.current = null; setHover(null); over.current = false; }} onDoubleClick={onDouble} onContextMenu={onContext} onAuxClick={(e) => e.preventDefault()} onKeyDown={onKey} />
      {painting && <div className="map-painting" role="status"><span>The land takes shape …</span></div>}
      {hover && hoverInfo && (
        <div className="pointer-events-none absolute bottom-3 right-3 rounded-md border border-ink-600 bg-ink-950/90 px-2 py-1 text-xs text-marble-100" style={{ bottom: "auto", top: "7.6rem" }} data-testid="hover-3d">
          <b>{hoverInfo.label}</b> · height {Math.round(height(hover) * (p.map.unitsPerCell || 5))} ft{hoverInfo.cost === null ? ' · impassable' : hoverInfo.cost > 1 ? ' · difficult' : ''}{p.reach?.has(hover) ? ` · reachable` : ''}
          <FigureHoverCard tokens={(p.tokens ?? []).filter((t) => hexKey(hexAt(p.map, t)) === hover)} />
        </div>
      )}
      {p.selectedTokenId && <button type="button" className="absolute right-2 top-[5.9rem] z-10 rounded-md border border-ink-600 bg-ink-950/85 px-1.5 py-0.5 text-[10px] text-marble-300 hover:text-gold-200" aria-pressed={follow} data-testid="follow-3d" title="The camera walks along with the figure" onClick={() => { const on = !follow; setFollow(on); if (on) { const tk = (p.tokens ?? []).find((x) => x.tokenId === p.selectedTokenId); if (tk) flyTo(toWorld(center(parseKey(hexKey(hexAt(p.map, tk)))))); } try { localStorage.setItem('apex.map.follow', on ? '1' : '0'); } catch { /* private mode */ } }}>🎥 follow {follow ? 'on' : 'off'}</button>}
      {roofList.current.length > 0 && <button type="button" className="absolute right-2 top-[4.4rem] z-10 rounded-md border border-ink-600 bg-ink-950/85 px-1.5 py-0.5 text-[10px] text-marble-300 hover:text-gold-200" title="Roofs: open where the party is · always shown · always lifted" onClick={() => { const v = roofs === 'auto' ? 'off' : roofs === 'off' ? 'on' : 'auto'; setRoofs(v); try { localStorage.setItem('apex.3d.roofs', v); } catch { /* private mode */ } }} data-testid="roofs">⌂ {roofs === 'auto' ? 'roofs' : roofs === 'on' ? 'roofs on' : 'roofs off'}</button>}
      <div className="pointer-events-none absolute bottom-2 left-3 text-[10px] text-marble-500">WASD / left drag: pan · middle button: orbit · wheel: zoom · double-click figure: centre · right-click: act</div>
    </div>
  );
}

/**
 * APEX 3.0 – a fixed set of real lights. The graphics card compiles every material again whenever the NUMBER of lights
 * changes: lighting one torch froze the picture. Torches, fires and lamps are now only places; the same few real lights
 * go to them (carried ones first), unused ones stay dark.
 */
/** APEX 3.6 – natural things that take the ground they stand on: a stump in the snow has no lawn round it. */
const adapts = (id: string) => { const r = roleOf(id); return (r !== undefined && r !== 'ground' && r !== 'patch' && r !== 'path' && r !== 'water' && r !== 'shallow' && id !== 'pit' && !/water|lilies|tidepool|hotspring/.test(id)) || /^(gravestone|tomb|bones|remains|web|spikes|trap|campfire|ribcage|dragonskull|fairyring|boneheap|splinters|geode|runemonolith|giantshell|oldgate|heroniche|beacon|siegetower|wardrum|warpavilion|toadhouse|shipbow|hangcages|golddial|stonehead|chainedtome|lavafall|wishwell|totemgate|runetable)$/.test(id); };
/** Kinds of ground whose borders are drawn smoothly (terrain3d.ts). */
const kindOf = (id: string) => (/deep|shallow|water$|river|lilies|pier|boat|steppingstones/.test(id) ? 'water' : /^(dirt|cobbles|mud|cart|signpost|stall|lamppost|bench|well|fountain|planter|banner|grate|gravelpath|fencegate|hedgearch|noticeboard|handcart|sundial|belltower|oven|rails)$/.test(id) ? 'path' : /^(sand|snow|ice|cavefloor|lava|pit|cavewall)$/.test(id) ? id : /^(stone|wood|marble|carpet|table|crates|barrels|bed|altar|brazier|counter|bookshelf|chest|hearth|forge|weaponrack|throne|sarcophagus|cage|urns|pillar|statue|stairs|wartable|feasttable|stools|desk|wardrobe|alchemy|cauldron|winerack|candelabra|rug|harp|globe|loom|bath|brokenpillar|lever|pedestal|coffin|skullpile|treasure|chains|eggs|ritual|portal|obelisk|lionstatue|equestrian)$/.test(id) ? 'floor' : 'green');
/** Living ground creeps over the edge of what is worn or built. */
const rankOf = (family: string) => (family === 'grass' ? 3 : family === 'earth' ? 2 : family === 'smooth' ? 2 : family === 'cobbles' || family === 'flag' || family === 'cave' ? 1 : 0);
const LAMPS: Record<Quality3D, number> = { low: 2, medium: 5, high: 8, ultra: 10 };
interface Lamp { color: THREE.Color; intensity: number; distance: number; decay: number; flicker?: boolean; phase?: number }
function lampAt(color: THREE.ColorRepresentation, intensity: number, distanceTo: number, decay: number): THREE.Object3D {
  const o = new THREE.Object3D();
  o.userData.lamp = { color: new THREE.Color(color), intensity, distance: distanceTo, decay } satisfies Lamp;
  return o;
}
const lampPools = new WeakMap<THREE.Scene, THREE.PointLight[]>();
function lampStep(scene: THREE.Scene, count: number, places: THREE.Object3D[], sec: number) {
  let pool = lampPools.get(scene);
  if (!pool || pool.length !== count) {
    pool?.forEach((l) => scene.remove(l));
    pool = Array.from({ length: count }, () => { const l = new THREE.PointLight(0xffffff, 0, 1, 1.6); scene.add(l); return l; });
    lampPools.set(scene, pool);
  }
  pool.forEach((l, i) => {
    const at = places[i], d = at?.userData.lamp as Lamp | undefined;
    if (!at || !d) { l.intensity = 0; return; }
    at.getWorldPosition(l.position);
    l.color.copy(d.color); l.distance = d.distance; l.decay = d.decay;
    const ph = d.phase ?? 0;
    l.intensity = d.flicker ? d.intensity * (0.8 + 0.2 * Math.sin(sec * 11 + ph) * Math.sin(sec * 6.7 + ph * 1.7)) : d.intensity;
  });
}
let sparkMap: THREE.CanvasTexture | null = null;
function sparkTexture(): THREE.CanvasTexture { if (sparkMap) return sparkMap; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.22, 'rgba(255,255,255,.75)'); r.addColorStop(0.55, 'rgba(255,255,255,.2)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); sparkMap = new THREE.CanvasTexture(c); return sparkMap; }
/** APEX 4.8 – the red sword over the step that draws an attack. */
let dangerMap: THREE.CanvasTexture | null = null;
function dangerTexture(): THREE.CanvasTexture {
  if (dangerMap) return dangerMap; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(70,6,4,.86)'; g.strokeStyle = '#ff5a48'; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 55, 0, Math.PI * 2); g.fill(); g.stroke();
  g.lineCap = 'round'; for (const [w, col] of [[20, '#2a0302'], [11, '#ffe4dc']] as const) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(92, 34); g.lineTo(46, 80); g.stroke(); }
  for (const [w, col] of [[18, '#2a0302'], [10, '#ff8a6a']] as const) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(36, 66); g.lineTo(60, 90); g.moveTo(46, 80); g.lineTo(33, 93); g.stroke(); }
  dangerMap = new THREE.CanvasTexture(c); dangerMap.colorSpace = THREE.SRGBColorSpace; return dangerMap;
}
type Fig = ReturnType<typeof buildFigure>;
const PICK_BODY = new THREE.CylinderGeometry(1, 1, 1, 8);
const PICK_MAT = new THREE.MeshBasicMaterial({ visible: false });
type Move = { id: string; obj: THREE.Object3D; pts: THREE.Vector3[]; /** the hex of every point */ keys: HexKey[]; born: number; dur: number };
/** One frame of a figure walking along its path; false when it has arrived. */
function stepMove(m: Move, now: number): boolean {
  const e = Math.max(0, Math.min(1, (now - m.born) / m.dur));
  const f = e * (m.pts.length - 1), i = Math.min(m.pts.length - 2, Math.floor(f)), u = f - i;
  const a = m.pts[i], b = m.pts[i + 1];
  m.obj.position.lerpVectors(a, b, u);
  // a little bounce per step, facing the way it walks
  if (!(m.obj.userData.fig as Fig | undefined)?.mover) m.obj.position.y += Math.abs(Math.sin(u * Math.PI)) * 0.12 * (e < 1 ? 1 : 0);
  m.obj.userData.speed = a.distanceTo(b) * (m.pts.length - 1) / (m.dur / 1000);
  if (b.x !== a.x || b.z !== a.z) { m.obj.rotation.y = Math.atan2(b.x - a.x, b.z - a.z); yawMemory.set(m.id, m.obj.rotation.y); }
  if (e >= 1) { m.obj.position.copy(m.pts[m.pts.length - 1]); m.obj.userData.moving = false; return false; }
  return true;
}
interface Body3 { k: HexKey; x: number; z: number; y: number; r: number; h: number }
/** How much room a thing takes that one can click: radius and height. */
const BODY: Array<[RegExp, number, number]> = [[/^obelisk$/, 0.7, 0.24], [/^(runetable|altar|bloodaltar|anvil|forge|well|cauldron|table)$/, 0.72, 1.25], [/^(chest|crates|treasure|barrels|supplies|goods)$/, 0.62, 1.05], [/^(oldgate|portal|archway)$/, 0.85, 3.1], [/^(stall|tent|yurt|pavilion|cart|coveredwagon)$/, 0.9, 2.1], [/^(bench|stool|bed|cot|bedroll)$/, 0.55, 0.5], [/^(chair|sofa|armchair|throne)$/, 0.5, 0.95], [/^(campfire|brazier|lamppost|signpost|statue|pillar|hearth|bookshelf|shrine|runestone)$/, 0.5, 1.9]];
/** Where a ray enters an upright post (null: not at all). */
function rayPost(o: THREE.Vector3, d: THREE.Vector3, b: Body3): number | null {
  const ox = o.x - b.x, oz = o.z - b.z, A = d.x * d.x + d.z * d.z, B = ox * d.x + oz * d.z, C = ox * ox + oz * oz - b.r * b.r; if (A < 1e-9) return null;
  const q = B * B - A * C; if (q < 0) return null; const s = Math.sqrt(q), t0 = (-B - s) / A, t1 = (-B + s) / A, y0 = o.y + d.y * t0; if (t0 > 0 && y0 >= b.y && y0 <= b.y + b.h) return t0;
  // from above through the lid
  if (d.y < 0 && y0 > b.y + b.h) { const tl = (b.y + b.h - o.y) / d.y; if (tl > t0 && tl < t1) return tl; } return null;
}
type Idle = { kind: string; body: THREE.Object3D; head?: THREE.Object3D; baseY: number; phase: number; hostile: boolean; yaw: number; rest: number; height: number; wings: THREE.Object3D[]; target?: number | null; /** APEX 2.4 – sneaking: 1 = crouched low */ crouch: number; crouchNow: number };
const ALERT_RANGE = 5 * Math.sqrt(3) * 1.05; // ≈ 5 hexes (25 ft): closer opponents wake resting creatures
/** Where animals can walk, and the hexes at the edge over which they leave and come. */
interface Land { at: Map<HexKey, THREE.Vector3>; rim: HexKey[] }
/** Passable for people, but something stands in it: an animal walks round it. */
const ROAMED = /tree|pine|oak|birch|orchard|bush|hedge|rock|boulder|log|stump|crate|barrel|cart|wagon|table|chair|stool|bench|bed|cot|tent|campfire|brazier|fire|well|fence|pit|lava|deep|water|trap|web|spike|stall|lamppost|signpost|statue|pillar|planter|hive|pumpkin|haystack|haybale|cactus|palm|bamboo|fern|reeds/;
type Critter = { /** passive Animal Handling it takes to be trusted */ shy: number; /** petted: until then (s) it stays with whoever did it */ fond?: { until: number; who: THREE.Object3D }; obj: THREE.Object3D; behaviour: string; land: Land; /** hexes it likes, the nearest first */ nest: HexKey[]; /** where it is, and where it goes */ k: HexKey; way: HexKey[]; off: THREE.Vector3; /** out of the picture until then (s) */ away?: number; /** on its way out */ leaving?: boolean; home: THREE.Vector3; wait: number; phase: number; wings: THREE.Object3D[]; mover?: Mover; last?: number };
/** The shortest way over open hexes to the first one that fits (at most `far` steps). */
function roam(land: Land, from: HexKey, fits: (k: HexKey) => boolean, far = 40): HexKey[] | null {
  const back = new Map<HexKey, HexKey | null>([[from, null]]); let edge = [from];
  for (let n = 0; n < far && edge.length; n++) { const next: HexKey[] = []; for (const k of edge) for (const h of neighbors(parseKey(k)).map(hexKey)) { if (back.has(h) || !land.at.has(h)) continue; back.set(h, k); if (fits(h)) { const way = [h]; for (let b = back.get(h); b && b !== from; b = back.get(b)) way.unshift(b); return way; } next.push(h); } edge = next; }
  return null;
}
/** Ambient animals: they graze, hop, peck and prowl from spot to spot, leave the picture and come back – or circle in the sky; they shy away from figures. */
function faunaStep(list: Critter[], tokens: THREE.Group, sec: number, gentle: Record<string, number> = {}) {
  for (const c of list) {
    const dt = Math.min(0.1, Math.max(0, sec - (c.last ?? sec))); c.last = sec;
    const o = c.obj;
    if (c.behaviour === 'fly') {
      const r = 2.2 + (c.phase % 3) * 0.6, a = sec * (0.35 + (c.phase % 2) * 0.1) + c.phase;
      o.position.set(c.home.x + Math.cos(a) * r, c.home.y + 3.2 + Math.sin(sec * 0.7 + c.phase) * 0.5 + (c.phase % 4) * 0.3, c.home.z + Math.sin(a) * r);
      o.rotation.y = -a; // tangent of the circle
      for (const w of c.wings) w.rotation.z = Math.sin(sec * 9 + c.phase) * 0.6 * ((w.userData.side as number) ?? 1);
      continue;
    }
    const beyond = (k: HexKey) => { const at = c.land.at.get(k)!, d = Math.hypot(at.x, at.z) || 1; return new THREE.Vector3(at.x + (at.x / d) * 2.6, at.y, at.z + (at.z / d) * 2.6); };
    // gone for a while; then it comes in over some edge from which its place can be reached
    if (c.away !== undefined) { if (sec < c.away) continue; const k = c.land.rim[Math.floor(Math.random() * c.land.rim.length)], way = k && roam(c.land, k, (x) => x === c.nest[0]); if (!way) { c.away = sec + 10; continue; } delete c.away; c.k = k; c.way = [k, ...way]; o.position.copy(beyond(k)); o.visible = true; }
    // APEX 4.7 – petted: it comes and stays for a while
    if (c.fond && sec > c.fond.until) delete c.fond;
    let near: THREE.Object3D | null = null, nd = 2.4, pal: THREE.Object3D | null = null, pd = 7;
    if (c.fond) { const w = c.fond.who.position, d = Math.hypot(w.x - o.position.x, w.z - o.position.z); c.leaving = false; if (d > 1.6) { if (!c.way.length) c.way = roam(c.land, c.k, (k) => { const q = c.land.at.get(k)!; return Math.hypot(q.x - w.x, q.z - w.z) < 2; }) ?? []; } else { c.way = []; c.wait = 1; o.rotation.y = Math.atan2(w.x - o.position.x, w.z - o.position.z); } }
    else { // shy: a figure close by → away from it, a few steps
      // APEX 4.10 – … unless the animal trusts who comes: then it stays, looks up and may even come over
      for (const tk of tokens.children) { const d = tk.position.distanceTo(o.position); if ((gentle[tk.userData.tokenId as string] ?? 0) >= c.shy) { if (d < pd) { pd = d; pal = tk; } } else if (d < nd) { nd = d; near = tk; } }
      if (near) { const w = near.position, far = (k: HexKey) => { const q = c.land.at.get(k)!; return Math.hypot(q.x - w.x, q.z - w.z); }; if (!c.way.length || far(c.way[c.way.length - 1]) < 4) { c.way = roam(c.land, c.k, (k) => far(k) > 5.5, 6) ?? c.way; c.wait = 0; } }
    }
    const going = c.way.length > 0 || !!c.leaving;
    if (c.mover) { c.mover.setLoop(going ? (near || c.behaviour === 'prowl' ? 'Jog_Fwd_Loop' : 'Walk_Loop') : c.behaviour === 'graze' && Math.sin(sec * 0.13 + c.phase) > -0.2 ? 'Graze' : 'Idle_Loop', near ? 1.2 : 0.8, 0.35); c.mover.update(dt); }
    if (!going) {
      c.wait -= dt;
      // grazing / pecking: the body dips
      if (pal && pd < 3.2) { const want = Math.atan2(pal.position.x - o.position.x, pal.position.z - o.position.z), dy = want - o.rotation.y; o.rotation.y += Math.atan2(Math.sin(dy), Math.cos(dy)) * Math.min(1, dt * 2.5); }
      o.rotation.x = c.mover ? 0 : c.behaviour === 'graze' ? 0.18 + Math.sin(sec * 2 + c.phase) * 0.05 : c.behaviour === 'peck' ? Math.max(0, Math.sin(sec * 6 + c.phase)) * 0.35 : 0;
      if (c.wait > 0) continue;
      if (pal && pd > 2.6 && Math.random() < 0.45) { const w = pal.position, way = roam(c.land, c.k, (k) => { const q = c.land.at.get(k)!; return Math.hypot(q.x - w.x, q.z - w.z) < 2.4; }, 5); if (way) { c.way = way; c.wait = 3 + Math.random() * 5; continue; } }
      if (pal && pd < 3.2) { c.wait = 2 + Math.random() * 5; if (Math.random() < 0.7) continue; }
      // mostly a few steps to another good spot, once in a while out of the picture
      if (!c.fond && Math.random() < 0.07 && c.land.rim.length) { const way = roam(c.land, c.k, (k) => c.land.rim.includes(k)); if (way) { c.way = way; c.leaving = true; continue; } }
      const goal = c.nest[Math.floor(Math.random() * c.nest.length)]; c.way = goal === c.k ? [] : roam(c.land, c.k, (k) => k === goal, 9) ?? []; c.wait = 2 + Math.random() * 6; c.off.set((Math.random() - 0.5) * 0.7, 0, (Math.random() - 0.5) * 0.7);
      continue;
    }
    o.rotation.x = 0;
    const next = c.way[0], goal = next === undefined ? beyond(c.k) : c.way.length > 1 ? c.land.at.get(next)! : c.land.at.get(next)!.clone().add(c.off), to = goal.clone().sub(o.position); to.y = 0;
    const d = to.length(), speed = (near ? 2.2 : 1) * (c.behaviour === 'hop' ? 0.9 : c.behaviour === 'prowl' ? 0.6 : c.behaviour === 'peck' ? 0.45 : 0.42);
    if (d < (c.way.length > 1 ? 0.25 : 0.08)) { if (next === undefined) { c.leaving = false; c.away = sec + 25 + Math.random() * 60; o.visible = false; continue; } c.k = next; c.way.shift(); if (!c.way.length && !c.leaving) c.wait = 2 + Math.random() * 6; continue; }
    const yaw = Math.atan2(to.x, to.z); let dy = yaw - o.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); o.rotation.y += dy * Math.min(1, dt * 5);
    // it turns first and walks where it looks, not sideways
    o.position.addScaledVector(to.normalize(), Math.min(d, speed * dt * Math.max(0.15, Math.cos(dy))));
    c.home.y += (goal.y - c.home.y) * Math.min(1, dt * 5); o.position.y = c.home.y + (c.behaviour === 'hop' && !c.mover ? Math.abs(Math.sin(sec * 9 + c.phase)) * 0.3 : 0);
  }
}
/** APEX 3.1 – a short pose of a figure: a lunge, the recoil of a shot, a raised spell, a flinch, a dodge. */
type Pose = { kind: 'strike' | 'shoot' | 'cast' | 'flinch' | 'dodge'; born: number };
const POSE_MS = { strike: 420, shoot: 380, cast: 640, flinch: 340, dodge: 380 };
/** Adds the pose on top of the idle animation; true while one is running. */
function poseStep(tokens: THREE.Group, now: number): boolean {
  let any = false;
  for (const c of tokens.children) {
    const pose = c.userData.pose as Pose | undefined, body = (c.userData.fig as Fig | undefined)?.body;
    if (!pose || !body || (c.userData.fig as Fig).mover) continue;
    const e = (now - pose.born) / POSE_MS[pose.kind];
    const base = (c.userData.poseBase as { x: number; z: number; rx: number } | undefined) ?? (c.userData.poseBase = { x: body.position.x, z: body.position.z, rx: body.rotation.x });
    if (e < 0) { any = true; continue; }
    const idle = !!c.userData.idle && (c.userData.idle as Idle).kind !== 'still';
    const rx = idle ? body.rotation.x : base.rx;
    if (e >= 1) { body.position.x = base.x; body.position.z = base.z; body.rotation.x = rx; delete c.userData.pose; delete c.userData.poseBase; continue; }
    any = true;
    const s = Math.sin(e * Math.PI);
    const [fwd, side, tilt] = pose.kind === 'strike' ? [e < 0.25 ? -0.5 * e : 0.62 * s, 0, 0.32 * s] : pose.kind === 'shoot' ? [-0.16 * s, 0, -0.14 * s] : pose.kind === 'cast' ? [0.05 * s, 0, -0.2 * s] : pose.kind === 'flinch' ? [-0.26 * s, 0, -0.3 * s] : [0, 0.34 * s, 0];
    body.position.z = base.z + fwd; body.position.x = base.x + side; body.rotation.x = rx + tilt;
  }
  return any;
}
let postureAt = 0;
/** APEX 4.9 – first one walks there on one's feet, then one lies down along the bed or sits down the way the seat looks. */
function postureStep(tokens: THREE.Group, now: number, turns: Map<HexKey, number>): boolean {
  const dt = Math.min(0.25, Math.max(0, (now - postureAt) / 1000)); postureAt = now; let any = false;
  for (const c of tokens.children) {
    const kind = c.userData.posture as 'bed' | 'seat' | undefined, fig = c.userData.fig as Fig | undefined; if (!kind || !fig || c.userData.moving) continue;
    const was = (c.userData.eased as number | undefined) ?? 0, e = Math.min(1, was + dt / 0.55), u = e * e * (3 - 2 * e); c.userData.eased = e; if (e < 1) any = true;
    const yaw = turns.get(c.userData.seat as HexKey) ?? c.rotation.y; let d = yaw - c.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); c.rotation.y += d * (e < 1 ? Math.min(1, dt * 9) : 1); (c.userData.idle as Idle).target = null; yawMemory.set(c.userData.tokenId as string, c.rotation.y);
    const body = fig.body;
    if (kind === 'bed') { body.rotation.x = -Math.PI / 2 * u; body.position.y = 0.12 + (c.userData.bedY as number) * u; body.position.z = fig.height * 0.47 * u; fig.label.position.y = fig.height + 0.55 - (fig.height - 0.95) * u; }
    else if (fig.mover) { if (fig.mover.sit !== u) { fig.mover.sit = u; fig.mover.update(0.0001); } } else body.position.y = 0.12 - 0.42 * u;
  }
  return any;
}
const WATCHED = new THREE.Vector3();
let moverAt = 0;
/** APEX 3.2 – figures with a skeleton: walk while they move, stand on guard near an enemy, strike, shoot, cast, flinch, fall. */
function moverStep(tokens: THREE.Group, now: number, alive: boolean) {
  const dt = Math.min(0.08, Math.max(0, (now - moverAt) / 1000)); moverAt = now;
  for (const c of tokens.children) {
    const fig = c.userData.fig as Fig | undefined, m = fig?.mover, mv = fig?.moves; if (!m || !mv) continue;
    const pose = c.userData.pose as (Pose & { shown?: boolean }) | undefined, moving = !!c.userData.moving, near = (c.userData.idle as (Idle & { near?: number }) | undefined)?.near ?? Infinity;
    if (pose && !pose.shown && now >= pose.born) {
      pose.shown = true;
      const strike = mv.strike[Math.floor(pose.born / 137) % mv.strike.length];
      if (!c.userData.down) m.play(pose.kind === 'strike' ? strike : pose.kind === 'shoot' ? mv.shoot : pose.kind === 'cast' ? mv.cast : pose.kind === 'flinch' ? (Math.floor(pose.born) % 2 ? 'Hit_Chest' : 'Hit_Head') : 'Sword_Block', { speed: pose.kind === 'strike' ? 1.25 : 1.15 });
      delete c.userData.pose;
    }
    const v = (c.userData.speed as number | undefined) ?? 3;
    if (moving) { const slow = mv.walk !== 'Walk_Loop' || v < 3.4; m.setLoop(c.userData.sneaking ? 'Crouch_Fwd_Loop' : slow ? mv.walk : 'Jog_Fwd_Loop', slow ? Math.max(0.8, Math.min(2.4, v / 1.6)) : Math.max(0.8, Math.min(2, v / 4.4)), 0.15); }
    else if (c.userData.holding && !c.userData.down) m.setLoop(c.userData.holding === 'both' ? 'Spell_Double_Shoot_Loop' : 'Spell_Simple_Idle_Loop', c.userData.holding === 'both' ? 0.55 : 1, 0.25);
    else m.setLoop(c.userData.sneaking ? 'Crouch_Idle_Loop' : near < ALERT_RANGE * 1.4 ? mv.guard : mv.idle);
    if (alive || moving || m.playing || c.userData.settle) { c.userData.settle = moving || m.playing; m.update(dt); }
  }
}
const movers = (tokens: THREE.Group) => tokens.children.some((c) => { const m = (c.userData.fig as Fig | undefined)?.mover; return !!m && (m.playing || !!c.userData.pose || !!c.userData.settle); });
let idleTick = 0;
const yawMemory = new Map<string, number>();
/** Idle animation of all figures (runs in the render loop, ~0.1 ms for a battle). */
function idleStep(tokens: THREE.Group, sec: number) {
  const list = tokens.children.filter((c) => c.userData.idle) as THREE.Object3D[];
  // every few frames: the nearest opponent of every figure
  if (idleTick++ % 8 === 0) for (const a of list) {
    const ia = a.userData.idle as Idle;
    let best: THREE.Object3D | null = null, bd = Infinity;
    for (const b of list) { if (b === a || (b.userData.idle as Idle).hostile === ia.hostile) continue; const d = a.position.distanceTo(b.position); if (d < bd) { bd = d; best = b; } }
    ia.target = best && bd < ALERT_RANGE * 2.2 ? Math.atan2(best.position.x - a.position.x, best.position.z - a.position.z) : null;
    (ia as Idle & { near: number }).near = bd;
  }
  for (const a of list) {
    const ia = a.userData.idle as Idle & { near?: number };
    if (ia.kind === 'still') continue;
    const rigged = !!(a.userData.fig as Fig | undefined)?.mover;
    const t = sec + ia.phase;
    // turn (slowly) towards the nearest opponent in sight range
    if (ia.target !== null && ia.target !== undefined && ia.kind !== 'standee' && !a.userData.moving && !a.userData.down) {
      let d = ia.target - a.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      a.rotation.y += d * 0.04;
      yawMemory.set(a.userData.tokenId as string, a.rotation.y);
    }
    if (rigged) continue; // the skeleton breathes by itself
    // creatures rest when nobody is near and rise when someone approaches
    const restGoal = (ia.kind === 'creature' || ia.kind === 'flyer') && (ia.near ?? Infinity) > ALERT_RANGE ? 1 : 0;
    ia.rest += (restGoal - ia.rest) * 0.03;
    const breathe = Math.sin(t * (ia.kind === 'humanoid' ? 2.1 : 1.5)) * (ia.kind === 'humanoid' ? 0.012 : 0.025);
    ia.crouchNow += (ia.crouch - ia.crouchNow) * 0.08;
    const c = ia.crouchNow;
    ia.body.scale.y = (1 + breathe) * (1 - ia.rest * 0.28) * (1 - c * 0.3);
    ia.body.scale.x = ia.body.scale.z = (1 - breathe * 0.4 + ia.rest * 0.05) * (1 + c * 0.08);
    ia.body.position.y = ia.baseY;
    ia.body.rotation.z = ia.kind === 'humanoid' ? Math.sin(t * 0.7) * 0.018 * (1 - c) : 0;
    ia.body.rotation.x = ia.kind === 'humanoid' ? c * 0.2 : -ia.rest * 0.05 + Math.sin(t * 0.9) * 0.01;
    for (const w of ia.wings) w.userData.amp = ia.rest > 0.5 ? 0.04 : w.userData.amp0 ?? (w.userData.amp0 = w.userData.amp ?? 0.15);
    if (ia.head) {
      // the head looks around a little, or at the opponent (relative to the body)
      let rel = 0;
      if (ia.target !== null && ia.target !== undefined) { rel = ia.target - a.rotation.y; rel = Math.atan2(Math.sin(rel), Math.cos(rel)); }
      const goal = Math.max(-0.7, Math.min(0.7, rel)) + Math.sin(t * 0.4) * 0.25 * (ia.target === null ? 1 : 0.2);
      ia.head.rotation.y += (goal - ia.head.rotation.y) * 0.06;
      ia.head.rotation.x = Math.sin(t * 0.55) * 0.04;
    }
  }
}

/**
 * APEX 2.4 – ground surface: the texture runs in world space across the hexes (no repeating tile per hex), a bump
 * map gives it relief (stones, joints, clods – the rules stay flat), and a slow large-scale mottling breaks up
 * uniform colour.
 */
function groundSurface(m: THREE.MeshStandardMaterial, fringe = false) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vApexW;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_INSTANCING
          vec4 apexW = modelMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          vec4 apexW = modelMatrix * vec4(position, 1.0);
        #endif
        vApexW = apexW.xyz;
        vec2 apexUv = apexW.xz * 0.33;
        #ifdef USE_MAP
          vMapUv = apexUv;
        #endif
        #ifdef USE_BUMPMAP
          vBumpMapUv = apexUv;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vApexW;
        float apexH(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.55); }
        float apexV(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(apexH(i), apexH(i + vec2(1, 0)), f.x), mix(apexH(i + vec2(0, 1)), apexH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // APEX 3.2 – light and shade, warm and cool patches, like paint: large ones and small ones
        float apexL = apexV(vApexW.xz * 0.16) * 0.6 + apexV(vApexW.xz * 0.47 + 9.0) * 0.4, apexS = apexV(vApexW.xz * 1.7 + 31.0);
        diffuseColor.rgb *= mix(vec3(0.86, 0.92, 0.98), vec3(1.16, 1.10, 0.90), apexL) * (0.94 + apexS * 0.12);
        ${fringe ? 'diffuseColor.a = smoothstep(0.42, 0.62, diffuseColor.a + (apexV(vApexW.xz * 5.5) - 0.5) * 0.55 + (apexV(vApexW.xz * 14.0) - 0.5) * 0.3) ;' : ''}`);
  };
  m.customProgramCacheKey = () => `apex-ground${fringe ? '-fringe' : ''}`;
}
let rippleTex: THREE.Texture | null = null;
/** A soft ripple pattern for water (tiles seamlessly). */
function rippleTexture(): THREE.Texture {
  if (rippleTex) return rippleTex;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, 256, 256);
  let s = 4242; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 70; i++) {
    const x = rnd() * 256, y = rnd() * 256, len = 20 + rnd() * 50, a = 0.25 + rnd() * 0.35;
    for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) {
      g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = 1.5 + rnd() * 2; g.beginPath();
      g.moveTo(x + dx, y + dy); g.quadraticCurveTo(x + dx + len / 2, y + dy - 4 - rnd() * 4, x + dx + len, y + dy); g.stroke();
    }
  }
  rippleTex = new THREE.CanvasTexture(cv); rippleTex.wrapS = rippleTex.wrapT = THREE.RepeatWrapping; rippleTex.colorSpace = THREE.SRGBColorSpace;
  return rippleTex;
}
/** APEX 2.4 – water that flows: two ripple layers drift across the surface in world space. */
function waterMaterial(time: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.86, roughness: 0.36, metalness: 0, side: THREE.DoubleSide, map: rippleTexture(), depthWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uApexTime = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vApexXZ;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvApexXZ = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vApexXZ;\nuniform float uApexTime;')
      .replace('#include <map_fragment>', '')
      .replace('#include <color_fragment>', `
        float shore = vColor.a;
        vec2 apexA = vApexXZ * 0.22 + vec2(uApexTime * 0.045, uApexTime * 0.018);
        vec2 apexB = vApexXZ * 0.31 + vec2(-uApexTime * 0.02, uApexTime * 0.037);
        float apexTa = texture2D(map, apexA).r, apexTb = texture2D(map, apexB).r;
        float apexHl = smoothstep(0.88, 1.0, apexTa) * 0.7 + smoothstep(0.88, 1.0, apexTb) * 0.55;
        diffuseColor.rgb = vColor.rgb * (1.0 + (apexTa + apexTb - 1.7) * 0.45) * mix(1.0, 1.28, shore * shore) + vec3(apexHl * 0.22);
        float wash = shore + (apexTa - 0.85) * 0.5 + sin(uApexTime * 0.7 + vApexXZ.x * 0.8 + vApexXZ.y * 0.6) * 0.035;
        float foam = smoothstep(0.60, 0.70, wash) * (1.0 - smoothstep(0.86, 1.0, wash) * 0.45) * 0.55;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.98, 0.97), foam);
        diffuseColor.a = mix(0.88, 0.62, shore);`);
  };
  m.customProgramCacheKey = () => 'apex-water2';
  return m;
}

/** Floating text as a sprite texture (combat numbers, distances). */
function textTexture(text: string, color: string, big: boolean): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 128;
  const g = cv.getContext('2d')!;
  g.font = `800 ${big ? 84 : 72}px Cinzel, Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const wide = g.measureText(text).width; if (wide > 480) g.font = `800 ${Math.floor((big ? 84 : 72) * 480 / wide)}px Cinzel, Georgia, serif`;
  g.lineWidth = 14; g.strokeStyle = '#000'; g.strokeText(text, 256, 66);
  g.fillStyle = color; g.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** APEX 3.3 – what a piece of furniture needs to know: how far the wall behind it is, and whether its row goes on. */
function surroundings(id: string, look: (k: HexKey) => TileDef | undefined, k: HexKey, turn: number): Ctx {
  const ns = neighbors(parseKey(k)).map(hexKey), at = (a: number) => (d: number) => Math.cos(dirAngle(d) - a);
  const behind = [0, 1, 2, 3, 4, 5].filter((d) => at(-turn - Math.PI / 2)(d) > 0.8 && isWallish(look(ns[d])?.id ?? ''));
  const thick = (d: number) => { const n = ns[d], t = look(n)!.id; return !isThinWall(t, look, n) ? null : t === 'timberwall' ? 0.19 : t === 'logwall' ? 0.22 : 0.41; };
  const back = behind.length ? Math.min(...behind.map((d) => { const t = thick(d); return t === null ? 0.87 : (behind.length > 1 ? 1.5 : 1.732) - t; })) : 0;
  const same = (a: number) => [0, 1, 2, 3, 4, 5].some((d) => at(a)(d) > 0.95 && look(ns[d])?.id === id);
  return { back, left: same(-turn + Math.PI), right: same(-turn) };
}

/** The tokens as they were until the spell that has just been cast arrives; what it burnt or broke on the map a moment later, when the flash is over. */
function useHeldBack<T extends { tokens?: unknown; map: unknown; fx?: SceneFx[] }>(given: T, lag: () => number): T {
  const seen = useRef<Set<string> | null>(null), until = useRef(0), shown = useRef(given.tokens), land = useRef(given.map), [, again] = useState(0), casts = (given.fx ?? []).filter((f) => f.kind === 'spell');
  if (!seen.current) seen.current = new Set(casts.map((f) => f.id)); const news = casts.filter((f) => !seen.current!.has(f.id));
  if (news.length) { for (const f of news) seen.current.add(f.id); until.current = Math.max(performance.now(), until.current) + waitFor(news); }
  const left = until.current + lag() - performance.now(), later = left + (until.current ? 1300 : 0); if (left <= 0) shown.current = given.tokens; if (later <= 0) land.current = given.map;
  const next = left > 0 ? left : later; useEffect(() => { if (next <= 0) return; const t = window.setTimeout(() => again((n) => n + 1), next + 20); return () => window.clearTimeout(t); }); // eslint-disable-line react-hooks/exhaustive-deps
  return (left > 0 && shown.current !== given.tokens) || (later > 0 && land.current !== given.map) ? { ...given, tokens: left > 0 ? shown.current : given.tokens, map: later > 0 ? land.current : given.map } : given;
}
