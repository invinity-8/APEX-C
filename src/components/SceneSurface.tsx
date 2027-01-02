import { play, playFx } from '../audio/sound';
import { endLife, showLife } from '../state/shownLife';
import { waitFor } from '../game/spellStyle';
import type { FxElement } from '../game/sceneFx';
import { traderSpots } from '../campaign/trader';
import { Suspense, lazy, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { SceneSnapshot } from '../server/sceneRuntime';
import { api } from '../online/api';
import { hexCorners, hexKey, hexesInRange, parseKey } from '../game/hex';
import type { SceneMap } from '../campaign/maps';
import { useMapZoom } from './map/MapStage';
import { HexSceneMap, type SceneToken } from './map/HexSceneMap';
import { hexAt, hexReach } from '../campaign/hexScene';
import type { Lighting } from '../campaign/hexVision';
import { stealthWatch, type StealthFigure } from '../game/stealth';
import { hideSpot, watchersOf, watchField } from '../game/watchField';
import { NEAR_LABEL } from '../game/alertness';
import { TimeDial, useWorldMinute } from './TimeDial';
import { hourOf, weatherMix } from '../game/worldTime';
import type { TokenView } from '../game/visibility';
import { actorOfFigure, useStage } from '../state/stage';
import { marksOf } from './map/marks';
import { useLastSeen } from '../state/lastSeen';
import { creatureEmoji, figureIcons, moraleIcons } from './map/effectIcons';

const HexScene3D = lazy(() => import('./map/HexScene3D'));

export function SceneGrid({ map, id }: { map: Pick<SceneMap, 'grid' | 'cell' | 'width' | 'height'>; id: string }) {
  if (map.grid === 'none') return null;
  const r = map.cell / 2, w = Math.sqrt(3) * r, h = 3 * r;
  return <><defs><pattern id={id} width={map.grid === 'hex' ? w : map.cell} height={map.grid === 'hex' ? h : map.cell} patternUnits="userSpaceOnUse">
    {map.grid === 'hex' ? [[0,0],[w,0],[w/2,h/2],[0,h],[w,h]].map(([x,y],i) => <polygon key={i} points={hexCorners(x,y,r)} fill="none" stroke="#9c896a" strokeWidth=".7" />) : <path d={'M' + map.cell + ' 0 H0 V' + map.cell} fill="none" stroke="#9c896a" strokeWidth=".7" />}
  </pattern></defs><rect width={map.width} height={map.height} fill={'url(#' + id + ')'} pointerEvents="none" /></>;
}

export interface SceneInteraction {
  /** APEX 4.1 – a spell in the hand: it burns there */
  holding?: { tokenId: string; name: string; element: FxElement; level?: number; cls?: string; aim?: string | { x: number; y: number } | null } | null;
  /** `point.alt`: the chosen aim height in feet above that hex's ground (Shift + mouse wheel, APEX 1.9). */
  onHexContext?: (key: string, point: { x: number; y: number; alt?: number }) => void;
  onTokenContext?: (id: string) => void;
  /** APEX 3.5 – a click beyond the edge of the map: what may be done there. */
  outside?: (point: { x: number; y: number }) => MapMenuItem[];
  pathFrom?: { x: number; y: number } | null;
  pathBudget?: number | null;
  lineFrom?: { x: number; y: number } | null;
  lineRangeFt?: number | null;
  /** Sight preview origin (the acting figure) and whose opponents are shown. */
  sightFrom?: { x: number; y: number } | null;
  sightSide?: 'hostile' | 'party' | null;
  areaAt?: ((point: { x: number; y: number }) => string[]) | null;
  focus?: { key: string; x: number; y: number } | null;
  /** APEX 1.9 – how the figure moves (flying in the air, climbing speed) for reach and path previews. */
  moveMode?: { fly?: boolean; climb?: boolean };
  /** APEX 4.7 – the way the figure would take (round enemies where it can); the drawn path and the walked one are the same */
  wayOf?: (end: { x: number; y: number }, mode: import('../campaign/hexScene').MoveMode) => ReturnType<typeof import('../campaign/hexScene').hexMovementCost>;
  /** Reach area origin (default: the viewer's own token). */
  reachFrom?: { x: number; y: number } | null;
  /** APEX 2.5 – feet a Dash would add this turn (the path turns orange there, red beyond). */
  pathDash?: number | null;
  /** APEX 4.8 – changes whenever the best way may change (enemies, movement left): the drawn way is always the one that is walked */
  wayKey?: string;
  /** … walks there by the same way; refuses when it would provoke an attack */
  walkTo?: (x: number, y: number, alt?: number) => Promise<boolean>;
  /** APEX 2.5 – what a right-click on this hex would do (shown at the mouse pointer). */
  intentAt?: (hex: string, aimFt?: number) => MapIntent | null;
  /** APEX 2.5 – a right-click that needs a choice (too far: as far as possible, Dash …); a second right-click takes the first. */
  /** APEX 3.2 – the short menu of a creature (which attack?); null = act at once. */
  tokenMenu?: (id: string) => MapMenuItem[] | null;
  menuAt?: (hex: string, point: { x: number; y: number; alt?: number }) => MapMenuItem[] | null;
  /** APEX 3.9 – the acting character's Stealth: its bonus, and the total it sneaks with now */
  stealth?: { bonus: number; total: number | null };
}
export interface MapIntent { /** APEX 4.8 – the way there draws an attack */ danger?: boolean; /** APEX 4.8 – the pointer for this thing */ cursor?: 'trade' | 'obelisk' | 'chest' | 'portal' | 'bed'; /** APEX 3.2 – advantage or disadvantage, with the reasons. */ edge?: 'adv' | 'dis' | null; note?: string; icon: string; label: string; tone?: 'move' | 'attack' | 'spell' | 'dash' | 'bad' | 'menu' }
/** APEX 4.1 – the pointer itself shows what a right-click does. */
const cursorOf = (it: MapIntent) => it.cursor ?? (it.danger ? 'danger' : it.tone === 'bad' ? 'no' : it.tone === 'spell' ? 'spell' : it.tone === 'attack' ? (it.icon.includes('🏹') ? (/crossbow/i.test(it.label) ? 'crossbow' : 'bow') : it.icon.includes('🎯') ? 'throw' : it.icon.includes('👣') ? 'charge' : 'sword') : it.icon.includes('✋') ? 'hand' : it.icon.includes('✚') ? 'help' : it.tone === 'menu' ? 'hand' : 'walk');
export interface MapMenuItem { tone?: 'danger'; icon: string; label: string; run: () => void; edge?: 'adv' | 'dis' | null; note?: string; disabled?: boolean; /** ★ standard attack: is it, and make it so */ star?: { on: boolean; toggle: () => void } }

/**
 * APEX 4.8 – who sheds light, and how: the Light cantrips and everybody who knows magic let a spark float beside them, creatures of
 * light and fire glow themselves, the rest carry a torch.
 */
export function lightOf(f: { breed?: string; name?: string; kind?: string; build?: string }, effects?: Array<{ key: string; name: string }>): { light?: NonNullable<SceneToken['light']> } {
  const fx = effects?.find((e) => e.key === 'light'), t = `${f.breed ?? ''} ${f.name ?? ''}`.toLowerCase();
  if (fx) return { light: { kind: 'spark', color: /tinker/i.test(fx.name) ? '#8ad8ff' : /dancing/i.test(fx.name) ? '#ffe07a' : '#fff2c8' } }; if (f.kind !== 'enemy') return {};
  if (/sprite|pixie|fairy|wisp|lantern|moth|firefly|celestial|angel|deva|unicorn|glow/.test(t)) return { light: { kind: 'body', color: '#ffeaa8' } }; if (/fire|flame|magma|ember|lava|efreet|salamander|hell/.test(t)) return { light: { kind: 'body', color: '#ff8a3a' } };
  if (/necro|lich|ghost|spect|wraith|skelet|undead|cult/.test(t)) return { light: { kind: 'spark', color: '#8affc0' } }; if (/wizard|mage|sorcer|artificer|bard|arcan/.test(t)) return { light: { kind: 'spark', color: '#9ad0ff' } }; if (/warlock|witch|hag|drow/.test(t)) return { light: { kind: 'spark', color: '#c88aff' } }; if (/druid|shaman|fey|dryad|satyr/.test(t)) return { light: { kind: 'spark', color: '#b8ff8a' } }; if (/cleric|priest|acolyte|paladin/.test(t)) return { light: { kind: 'spark', color: '#ffe9a8' } };
  return {};
}

/** APEX 2.6 – performance: the reach area and the sneak watch are recomputed only when their inputs change. */
function memoLast<A extends unknown[], R>(key: (...a: A) => string, fn: (...a: A) => R): (...a: A) => R {
  let last: { k: string; r: R } | null = null;
  return (...a: A) => { const k = key(...a); if (last && last.k === k) return last.r; const r = fn(...a); last = { k, r }; return r; };
}
/** The pointer's label: right of it, or as far left as it needs to stay inside the map. */
const placeHint = (m: { x: number; y: number }, width: number, own: number) => `translate(${Math.max(6, Math.min(m.x + 18, width - Math.min(own, 380) - 8))}px, ${m.y + 16}px)`;
const mapSig = (m: { hex?: { terrain: string; heights?: string; fine?: string; tall?: string; turns?: string } }) => `${m.hex?.terrain.length}:${m.hex?.terrain}:${m.hex?.heights ?? ''}:${m.hex?.tall ?? ''}:${m.hex?.turns ?? ''}:${m.hex?.fine ?? ''}`;
const memoReach = memoLast((m: Parameters<typeof hexReach>[0], o: { x: number; y: number }, b: number, mode?: { fly?: boolean; climb?: boolean }) => `${mapSig(m as never)}|${o.x},${o.y}|${b}|${mode?.fly ? 1 : 0}${mode?.climb ? 1 : 0}`, hexReach);
/** APEX 4.2 – effects that surround their bearer and are drawn around the figure. */
const AURAS: Record<string, [import('./map/spell3d').AuraKind, number]> = { 'twilight-sanctuary': ['twilight', 30], 'unicorn-totem': ['unicorn', 30], 'again-spirit guardians': ['gold', 15], rage: ['rage', 5], 'starry-form': ['stars', 5], 'crusaders-mantle': ['gold', 30] };
const aurasOf = (list?: Array<{ key: string }>) => { const l = (list ?? []).flatMap((e) => (AURAS[e.key] ? [AURAS[e.key]] : [])); return l.length ? l : undefined; };
const memoField = memoLast((m: Pick<SceneMap, 'hex' | 'width' | 'height' | 'unitsPerCell'>, f: StealthFigure[], l: Lighting, lit: boolean, fog: string) => `${mapSig(m as never)}|${l}|${lit}|${fog.length}:${fog.split('.').length}|${JSON.stringify(f.map((x) => [x.id, x.x, x.y, x.alt, x.condition, x.perception, (x.effects ?? []).map((e) => e.key)]))}`, (m, f, l, lit, fog) => { const w = watchersOf(m, f, l, lit), keys = m.hex ? new Set(hexesInRange({ q: 0, r: 0 }, m.hex.radius).map(hexKey).filter((_, i) => !fog || fog[i] !== '.')) : new Set<string>(); return { watchers: w, field: watchField(m, w, (k) => keys.has(k)) }; });
const memoWatch = memoLast((m: Parameters<typeof stealthWatch>[0], f: Parameters<typeof stealthWatch>[1], l: Parameters<typeof stealthWatch>[2]) => `${mapSig(m as never)}|${l}|${JSON.stringify(f.map((x) => [x.id, x.x, x.y, x.alt, x.condition, x.perception, (x.effects ?? []).filter((e) => e.key === 'hidden').map((e) => e.value ?? e.name)]))}`, stealthWatch);

/** The same filtered renderer is used by assigned players and exact GM player previews. */
/** Who camps here: which trade, the how-manieth visit, since when. */
export interface MerchantHere { id?: string; kind?: string; visit?: number; since?: number }
const NOBODY: MerchantHere[] = [];
/** APEX 4.6 – 3D first; whoever turns it off keeps 2D (a new key: older settings were the old default, not a choice). */
const VIEW_KEY = 'apex.map.3d';
export function SceneSurface({ boss, merchantHere = NOBODY, cutOpen, snapshot: real, tokenId, name = 'You', color = '#8bb5dc', tokenLabels, onDestination, tokenViews = [], reachBudget = null, gm = false, onFigureClick, targets, selectedId = null, interaction = {}, compact = false, turnIds, fight = null }: { /** APEX 4.10 – the guardian fought here */ boss?: { tokenId: string; colour: string; share: number }; /** APEX 4.1 – the shop is open: the merchant camps in the group hideout */ merchantHere?: MerchantHere[]; /** hexes with the chests of the fallen */  /** APEX 3.8 – houses cut open on purpose (GM) */ cutOpen?: boolean; snapshot: SceneSnapshot; tokenId?: string; name?: string; color?: string; tokenLabels?: Array<{ tokenId: string; name: string; color: string }>; onDestination?: (x: number, y: number) => void; tokenViews?: TokenView[]; /** Remaining movement (feet/miles) – shows the gold reach area on hex scenes. */ reachBudget?: number | null; gm?: boolean; /** Click on another character or an enemy (id: token id or enemy id). */ onFigureClick?: (id: string) => void; /** Highlighted figure ids (attack mode). */ targets?: string[]; /** GM: the selected figure (token or NPC id). */ selectedId?: string | null; /** APEX 1.2 right-click, previews, camera focus. */ interaction?: SceneInteraction; /** APEX 1.9: inside the battle layout – the map only, no title. */ compact?: boolean; /** APEX 2.12 – who is on turn (token or enemy ids). */ turnIds?: string[]; /** APEX 3.0 – the running initiative (how long last-seen figures stay). */ fight?: { id: string; round: number; participants: Array<{ id: string }> } | null }) {
  // APEX 3.1 – what the creatures did plays one after the other (positions and wounds follow the picture)
  const stage = useStage(real, { ...Object.fromEntries(tokenViews.map((t) => [`pc-${t.id}`, t.name])), ...(tokenId && !gm ? { [`pc-${tokenId}`]: name } : {}) });
  const snapshot = stage.figures === real.figures && stage.fx === real.fx && stage.vitals === real.vitals ? real : { ...real, ...(real.figures ? { figures: stage.figures } : {}), ...(stage.vitals ? { vitals: stage.vitals } : {}), fx: stage.fx };
  // APEX 4.10 – the orb in the bar follows the picture, not the other way round
  const lifeKey = gm || !snapshot.vitals ? '' : JSON.stringify(snapshot.vitals);
  useEffect(() => { if (lifeKey && snapshot.scene) showLife(snapshot.scene.id, snapshot.vitals!); }, [lifeKey, snapshot.scene?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (!gm) endLife(); }, [gm]);
  const [url, setUrl] = useState<string | null>(null);
  const zoom = useMapZoom();
  // APEX 3.0 – creatures that went out of sight stay as grey figures where they were last seen (players only)
  const lastSeen = useLastSeen(gm ? null : snapshot, fight);
  const [info, setInfo] = useState<string | null>(null);
  // APEX 1.8: 2D or 3D battle map (remembered per device)
  const [view3d, setView3dState] = useState(() => { try { return localStorage.getItem(VIEW_KEY) !== '0'; } catch { return true; } });
  // APEX 1.9: aim height (Shift + mouse wheel) – where a flyer moves to, where a sphere's centre lies
  const [aimAlt, setAimAlt] = useState(0);
  // APEX 2.5 – campaign time (ticks locally while it runs), weather and season for the 3D world
  const worldMinute = useWorldMinute(snapshot.clock?.world);
  // APEX 2.5 – what a right-click would do, shown at the pointer; a choice menu when it needs one (Dash …)
  const [hoverHex, setHoverHex] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ items: MapMenuItem[]; x: number; y: number } | null>(null);
  // APEX 2.9 – sound: every new combat event once (attacks, hits, spells, bites …)
  const heard = useRef<Set<string> | null>(null);
  useEffect(() => {
    const list = snapshot.fx ?? [];
    if (!heard.current) { heard.current = new Set(list.map((f) => f.id)); return; } // what happened before we came stays quiet
    const now = Date.now();
    list.filter((f) => !heard.current!.has(f.id)).forEach((f, i) => {
      heard.current!.add(f.id);
      if (now - f.at < 30_000 && f.kind !== 'move' && f.kind !== 'act') setTimeout(() => playFx(f), f.cast && f.kind !== 'spell' ? waitFor(list.filter((x) => x.kind === 'spell' && x.cast === f.cast)) + (i % 6) * 90 : i * 220);
    });
  }, [snapshot.fx]);
  const mouse = useRef({ x: 0, y: 0 });
  const cursorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const move = (e: globalThis.PointerEvent) => {
      const r = el.getBoundingClientRect();
      mouse.current = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (cursorRef.current) cursorRef.current.style.transform = placeHint(mouse.current, r.width, cursorRef.current.offsetWidth);
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
    el.addEventListener('pointermove', move);
    window.addEventListener('keydown', key);
    return () => { el.removeEventListener('pointermove', move); window.removeEventListener('keydown', key); };
  });
  const hexContext = (k: string, p: { x: number; y: number }) => {
    const pt = { ...p, alt: aimAlt };
    if (menu) { const first = menu.items[0]; setMenu(null); first?.run(); return; } // a second right-click takes the first choice
    const items = interaction.menuAt?.(k, pt);
    if (items?.length) { setMenu({ items, ...mouse.current }); return; }
    interaction.onHexContext?.(k, pt);
  };
  const outside = interaction.outside ? (p: { x: number; y: number }) => setMenu({ items: interaction.outside!(p), ...mouse.current }) : undefined;
  const tokenContext = (id: string) => {
    if (menu) { const first = menu.items[0]; setMenu(null); first?.run(); return; }
    const items = interaction.tokenMenu?.(id);
    if (items?.length) { setMenu({ items, ...mouse.current }); return; }
    interaction.onTokenContext?.(id);
  };
  const frameRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.shiftKey) return;
      e.preventDefault(); e.stopPropagation();
      const d = (e.deltaY || e.deltaX) < 0 ? 5 : -5;
      setAimAlt((a) => Math.max(0, Math.min(120, a + d)));
    };
    el.addEventListener('wheel', wheel, { passive: false, capture: true });
    return () => el.removeEventListener('wheel', wheel, { capture: true } as EventListenerOptions);
  });
  // blades are drawn: everybody hears and sees that the fight begins (not when one only opens the page)
  const fightId = fight?.id ?? null, sceneNow = snapshot.scene?.id ?? null, wasFight = useRef<{ scene: string | null; fight: string | null } | null>(null), [called, setCalled] = useState(0);
  useEffect(() => { const was = wasFight.current; wasFight.current = { scene: sceneNow, fight: fightId }; if (!was || was.scene !== sceneNow || was.fight === fightId || !fightId) return; play('clash'); setCalled(Date.now()); const t = window.setTimeout(() => setCalled(0), 2200); return () => window.clearTimeout(t); }, [fightId, sceneNow]);
  // Alt: hold it to see where the enemies look; the eye button keeps it on
  const [altDown, setAltDown] = useState(false), [eyes, setEyes] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.key === 'Alt' && frameRef.current?.offsetParent) { e.preventDefault(); if (!e.repeat) setAltDown(true); } }, up = (e: KeyboardEvent) => { if (e.key === 'Alt') { e.preventDefault(); setAltDown(false); } }, off = () => setAltDown(false);
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', off);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', off); };
  }, []);
  // APEX 4.0 – Shift: hold it to see what can be used
  const [shiftDown, setShiftDown] = useState(false);
  useEffect(() => {
    const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName ?? '')); };
    const down = (e: KeyboardEvent) => { if (e.key === 'Shift' && !e.repeat && !typing(e.target) && frameRef.current?.offsetParent) setShiftDown(true); }, up = (e: KeyboardEvent) => { if (e.key === 'Shift') setShiftDown(false); }, off = () => setShiftDown(false);
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', off); return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', off); };
  }, []);
  const ping = (k: string) => { if (snapshot.scene) void api.sceneTurn({ action: 'ping', sceneId: snapshot.scene.id, hex: k }).catch(() => undefined); };
  const setView3d = (on: boolean) => { setView3dState(on); try { localStorage.setItem(VIEW_KEY, on ? '1' : '0'); } catch { /* private mode */ } };
  const id = snapshot.scene?.map.playerBackgroundAsset;
  useEffect(() => { let live = true; setUrl(null); if (id) api.mapImage(id).then(r => { if (live) setUrl(r.url); }).catch(() => undefined); return () => { live = false; }; }, [id]);
  if (snapshot.kind !== 'scene' || !snapshot.scene) return <p>{snapshot.kind === 'arena' ? 'Legacy Arena' : 'Character Sanctuary'}</p>;
  const { map, name: title, category } = snapshot.scene;
  const terrainColors = { tree: '#41664b', rock: '#877c6e', obstacle: '#78553d', water: '#3d7485' } as const;
  const point = category === 'world' && snapshot.travel ? map.nodes.find(n => n.id === snapshot.travel?.partyNode) : snapshot.motion?.tokens.find(t => t.tokenId === tokenId) ?? snapshot.spawn;
  const positions = tokenLabels
    ? (snapshot.motion?.tokens ?? []).filter(position => tokenLabels.some(token => token.tokenId === position.tokenId))
    : point ? [{ tokenId: tokenId ?? 'party', x: point.x, y: point.y }] : [];
  if (map.hex) {
    // Battle and region scenes: the Arena hex engine with this scene's content.
    const view = (id: string) => tokenViews.find(t => t.id === id);
    // Assigned characters that have not moved yet stand on the spawn (the server starts them there too).
    const spawnNode = map.nodes.find(n => n.kind === 'spawn');
    const waiting = spawnNode ? (tokenLabels ?? []).filter(t => !positions.some(p => p.tokenId === t.tokenId)).map(t => ({ tokenId: t.tokenId, x: spawnNode.x, y: spawnNode.y })) : [];
    const figures = snapshot.figures ?? [];
    // GM: figures carry every character and enemy; players: own token plus what they can see.
    const own = gm && figures.length ? [] : [...positions, ...waiting].filter(p => !figures.some(f => f.tokenId === p.tokenId)).map(p => {
      const marker = tokenLabels?.find(t => t.tokenId === p.tokenId);
      return { tokenId: p.tokenId, x: p.x, y: p.y, name: marker?.name ?? (category === 'world' ? 'Party' : name), color: marker?.color ?? color, view: view(p.tokenId), torch: !gm && p.tokenId === tokenId && !!snapshot.torch, ...lightOf({}, snapshot.self?.[p.tokenId]?.effects) } as SceneToken;
    });
    const figureToken = (f: (typeof figures)[number]): SceneToken => ({
      tokenId: f.kind === 'pc' ? f.tokenId! : f.id, x: f.x, y: f.y, name: f.name, color: f.color, torch: f.torch, ...(f.torch ? lightOf(f, f.effects ?? (f.tokenId ? snapshot.self?.[f.tokenId]?.effects : undefined)) : {}),
      view: f.tokenId ? view(f.tokenId) : undefined,
      // APEX 2.12 – other characters' looks come with the figure (the viewer's own view may not hold their token)
      ...(f.kind === 'pc' && f.look ? { look: f.look } : {}),
      enemy: f.kind === 'enemy' ? { icon: creatureEmoji(`${f.breed ?? ''} ${f.name}`, f.icon), ally: f.side === 'ally', elite: f.elite, condition: f.condition, hp: f.hp, maxHp: f.maxHp, tempHp: f.tempHp, size: f.size, build: f.build, look: f.look, breed: f.breed, creature: f.creature, sex: f.sex, seed: f.seed, ...(f.ac !== undefined ? { ac: f.ac } : {}) } : undefined,
      ...(stage.walks[actorOfFigure(f)] ? { walk: stage.walks[actorOfFigure(f)] } : {}),
      target: !!targets?.includes(f.kind === 'pc' ? f.tokenId! : f.id) || !!stage.focus?.to.includes(actorOfFigure(f)),
      ...((f.effects ?? (f.tokenId ? snapshot.self?.[f.tokenId]?.effects : undefined) ?? []).some((e) => e.key === 'hidden') ? { sneaking: true } : {}),
      ...(aurasOf(f.effects ?? (f.tokenId ? snapshot.self?.[f.tokenId]?.effects : undefined)) ? { auras: aurasOf(f.effects ?? (f.tokenId ? snapshot.self?.[f.tokenId]?.effects : undefined)) } : {}),
      badges: [f.concentration ? `◎ ${f.concentration}` : '', ...(f.effects ?? []).map((e) => (e.key === 'hidden' ? `🥷 ${e.name}` : e.name))].filter(Boolean).join(' · ') || undefined,
      icons: [...figureIcons(f.effects, f.concentration), ...moraleIcons(f.morale)],
      ...(f.alt ? { alt: f.alt } : {}),
      ...(f.kind === 'pc' && snapshot.vitals?.[f.tokenId!] ? { vitals: snapshot.vitals[f.tokenId!] } : {}),
    });
    const ghosts = lastSeen.map((g) => ({ token: figureToken(g.figure), ago: Math.max(0, (fight?.round ?? 0) - g.round) }));
    const tokens: SceneToken[] = [...own, ...figures.map(figureToken)].map((t) => {
      // the viewer's own characters: effects from `self`, hit points from `vitals`
      const mine = snapshot.self?.[t.tokenId], lies = (figures.find((f) => (f.kind === 'pc' ? f.tokenId : f.id) === t.tokenId)?.effects ?? mine?.effects ?? []).some((e) => e.key === 'prone' || e.key === 'unconscious'), dreams = !t.enemy && !!snapshot.asleep?.includes(t.tokenId);
      return { ...t, ...(aurasOf(mine?.effects) ? { auras: aurasOf(mine?.effects) } : {}), ...(lies ? { prone: true } : dreams ? { posture: 'bed' as const } : !t.enemy && snapshot.seated?.includes(t.tokenId) ? { posture: 'seat' as const } : {}), ...(!t.enemy && (snapshot.dying?.[t.tokenId] || (snapshot.vitals?.[t.tokenId] && snapshot.vitals[t.tokenId].hp <= 0 && !snapshot.vitals[t.tokenId].form)) ? { down: true } : {}), ...(snapshot.rise?.includes(t.tokenId) ? { rise: true } : {}), ...(t.tokenId === tokenId && snapshot.movement?.alt ? { alt: snapshot.movement.alt } : {}), ...(mine && !t.icons?.length ? { icons: figureIcons(mine.effects, mine.concentration) } : {}), ...(dreams ? { icons: [{ icon: '💤', name: 'Asleep', tone: 'good' as const }] } : {}), ...(!t.enemy && !t.vitals && snapshot.vitals?.[t.tokenId] ? { vitals: snapshot.vitals[t.tokenId] } : {}) };
    });
    // APEX 2.4 – sneaking: awareness rings of the opponents (everyone), spotted / heard marks (GM only)
    const watch = category === 'battle' && snapshot.clock ? memoWatch(map, figures.map((f) => ({ ...f, effects: f.effects ?? (f.tokenId ? snapshot.self?.[f.tokenId]?.effects : undefined) })), snapshot.clock.lighting) : null;
    // APEX 3.9 – where the enemies look: with Alt held (or the eye switched on), and always while the own character sneaks
    const ownSneak = !gm && !!tokenId && !!snapshot.self?.[tokenId]?.effects.some((e) => e.key === 'hidden'), field = category === 'battle' && snapshot.clock && (altDown || eyes || ownSneak) ? memoField(map, figures, snapshot.clock.lighting, !gm && !!snapshot.torch, snapshot.fog ?? '') : null;
    const levels = gm && !fight ? snapshot.alert?.level ?? {} : {};
    const wary = figures.flatMap((f) => (f.kind === 'enemy' && levels[f.id] ? [{ id: f.id, x: f.x, y: f.y, ...(f.alt ? { alt: f.alt } : {}), level: levels[f.id], temper: snapshot.alert?.temper[f.id] ?? ('watchful' as const) }] : []));
    const heard = category === 'battle' ? snapshot.heard ?? [] : [];
    const stealth = field || (watch && watch.rings.length) || heard.length || wary.length ? { ...(field ? { field: { ...field.field, eyes: field.watchers } } : {}), rings: watch?.rings ?? [], ...(gm && watch ? { marks: watch.marks } : {}), ...(heard.length ? { heard } : {}), ...(wary.length ? { wary } : {}) } : null;
    const order = shiftDown && category === 'battle' && snapshot.fog ? new Map(hexesInRange({ q: 0, r: 0 }, map.hex.radius).map((h, i) => [hexKey(h), i])) : null;
    const marks = shiftDown && category === 'battle' ? marksOf(map, { seen: (k) => !order || snapshot.fog![order.get(k) ?? -1] !== '.', items: snapshot.items, goodies: snapshot.goodies }) : null;
    const reachOrigin = interaction.reachFrom ?? point;
    const reachArea = reachOrigin && reachBudget !== null && reachBudget > 0 ? memoReach(map, reachOrigin, reachBudget, interaction.moveMode) : null;
    // Scene-local light: region night like the Arena; battle lighting dim/dark.
    const clock = snapshot.clock;
    const phase = !clock ? 'day' : category === 'battle' ? (clock.lighting === 'dark' ? 'night' : clock.lighting === 'dim' ? 'dusk' : 'day') : clock.phase === 'night' ? 'night' : 'day';
    const lightLabel = !clock ? '' : category === 'battle' ? ` · ${clock.lighting} light` : ` · day ${clock.day}, ${clock.phase}`;
    const camp = /^Group hideout/i.test(title) && map.hex ? traderSpots(merchantHere.length) : undefined, traders = camp?.flatMap((spot, i) => (merchantHere[i] ? [{ spot, ...merchantHere[i] }] : []));
    const intent = !menu && hoverHex && interaction.intentAt ? interaction.intentAt(hoverHex, aimAlt) : null;
    return <section className="player-scene hex-scene" aria-label="Assigned campaign scene">{!compact && <><h2>{title}</h2><p>{category} · {map.unitsPerCell} {map.unit === 'feet' ? 'ft' : 'mi'} per hex{lightLabel} · mouse wheel zooms, drag pans</p></>}
      <div className="hex-scene-frame" ref={frameRef} data-cursor={intent ? cursorOf(intent) : undefined}>
        {(() => { const it = intent; return it ? <div ref={cursorRef} className={`intent-cursor intent-${it.danger ? 'bad is-danger' : it.tone ?? 'move'}`} style={{ transform: placeHint(mouse.current, frameRef.current?.clientWidth ?? 9999, it.label.length * 6.6 + 40) }} data-testid="intent-cursor"><span className="intent-icon">{it.danger ? '⚔️' : it.icon}</span>{it.edge && <b className={`edge-mark is-${it.edge}`} data-testid="intent-edge">{it.edge === 'adv' ? '+' : '−'}</b>}<span>{it.label}{it.note && <small className="intent-note">{it.note}</small>}</span></div> : null; })()}
        {menu && <div className="map-menu" style={{ left: menu.x + 8, top: menu.y + 8 }} role="menu" data-testid="move-menu" onContextMenu={(e) => { e.preventDefault(); const f = menu.items[0]; setMenu(null); f?.run(); }}>
          {menu.items.map((it, i) => <button key={i} type="button" role="menuitem" disabled={it.disabled} className={`${i === 0 && !it.disabled ? 'is-default' : ''}${it.tone === 'danger' ? ' is-danger' : ''}`} onClick={() => { setMenu(null); it.run(); }}><span>{it.icon}</span>{it.edge && <b className={`edge-mark is-${it.edge}`}>{it.edge === 'adv' ? '+' : '−'}</b>}<span className="map-menu-text">{it.label}{it.note && <small>{it.note}</small>}</span>{i === 0 && <small>right-click again</small>}{it.star && <span role="button" tabIndex={0} className={`map-menu-star${it.star.on ? ' is-on' : ''}`} title={it.star.on ? 'Your standard attack (click to forget it)' : 'Make this your standard attack: a right-click on an enemy uses it at once'} onClick={(e) => { e.stopPropagation(); it.star!.toggle(); setMenu(null); }} data-testid="set-standard">{it.star.on ? '★' : '☆'}</span>}</button>)}
          <button type="button" role="menuitem" className="map-menu-cancel" onClick={() => setMenu(null)}>✕ Cancel (Esc)</button>
        </div>}
        {category === 'battle' && snapshot.clock?.world && <div className="scene-clock-badge" data-testid="scene-clock"><TimeDial world={snapshot.clock.world} weather={snapshot.clock.weather} weatherFx={snapshot.clock.weatherFx} size={96} /></div>}
        {category === 'battle' && stage.caption && !(!gm && stage.caption.who === name && /^Death save/.test(stage.caption.verb ?? '')) && <div key={stage.caption.id} className={`stage-caption is-${stage.caption.tone}${stage.caption.foe ? ' is-foe' : ''}`} role="status" aria-label={stage.caption.text} data-testid="stage-caption"><b>{stage.caption.who ?? ''}</b> <span>{stage.caption.verb}</span>{stage.caption.target && <> <b className="stage-target">{stage.caption.target}</b></>}{stage.caption.pending ? <i className="stage-dots" aria-hidden /> : stage.caption.result && <em className={stage.caption.good ? 'is-good' : ''}>{stage.caption.result}</em>}</div>}
        {!!heard.length && <div className="heard-legend" role="status" data-testid="heard-legend">👂 {heard.slice(0, 3).map((h, i) => <span key={i}><b>{h.sound}</b> <i>({NEAR_LABEL[h.near]})</i></span>)}</div>}
        {!!called && <div key={called} className="fight-call" role="status" data-testid="fight-call"><b>Initiative!</b></div>}
        {field && (() => {
          const at = hoverHex ? parseKey(hoverHex) : reachOrigin ? hexAt(map, reachOrigin) : null, sneak = interaction.stealth, spot = at && !gm ? hideSpot(map, field.watchers, at, sneak?.bonus ?? 0) : null, total = sneak?.total ?? null;
          const caught = spot && total !== null ? spot.careBy.filter((w) => total <= w.passive) : [];
          return <div className="stealth-legend" role="status" data-testid="stealth-legend">{!field.watchers.length ? <span>👁 No enemy in sight that could notice you.</span> : <>
            {spot && <b className={`hide-verdict is-${total !== null ? (caught.length ? 'bad' : spot.careBy.length ? 'fair' : 'good') : !spot.seenBy.length ? 'good' : spot.careBy.length ? 'bad' : 'fair'}`} data-testid="hide-verdict">{hoverHex ? 'There' : 'Here'}: {total !== null
              ? caught.length ? `${caught.map((w) => w.name).join(', ')} would notice you (your Stealth ${total}, passive ${Math.max(...caught.map((w) => w.passive))})` : spot.careBy.length ? `in view, but your Stealth ${total} beats them` : 'nobody is watching'
              : !spot.seenBy.length ? 'out of sight – you can hide' : `in view of ${spot.seenBy.slice(0, 3).join(', ')}${spot.seenBy.length > 3 ? ' …' : ''} – ${fight ? 'no hiding here' : `sneaking works ${Math.round(spot.chance * 100)} % of the time`}`}</b>}
            <span><i style={{ background: '#ff241499' }} /> notices a Stealth up to its passive Perception</span><span><i style={{ background: '#ff3a2240' }} /> in plain view</span></>}
          </div>; })()}
        {!field && !!stealth?.rings.length && <div className="stealth-legend" data-testid="stealth-legend">🥷 Rings: how far opponents pay attention. <b style={{ color: '#ff8a7a' }}>red</b> = notices the sneaking one in sight</div>}
        {category === 'battle' && (aimAlt > 0 || snapshot.movement?.fly) && <div className="aim-level" data-testid="aim-level" title="Shift + mouse wheel: aim height for flying and spell centres">⇕ Aim {aimAlt} ft{aimAlt ? '' : ' (ground)'} <small>Shift+wheel</small>{aimAlt > 0 && <button type="button" onClick={() => setAimAlt(0)} aria-label="Back to the ground">×</button>}</div>}
        {category === 'battle' && <button type="button" className="map-eye-toggle" aria-pressed={eyes || altDown} onClick={() => setEyes(!eyes)} data-testid="toggle-eyes" title="Where the enemies look, in red. Hold Alt for a glance, click to keep it on.">👁</button>}
        {category === 'battle' && <button type="button" className="map-view-toggle" aria-pressed={view3d} onClick={() => setView3d(!view3d)} data-testid="toggle-3d" title={view3d ? 'Back to the 2D map' : '3D view: hold the middle mouse button to orbit and tilt'}>{view3d ? '⬢ 2D' : '⛰ 3D'}</button>}
        {view3d && category === 'battle' ? (
          <Suspense fallback={<p className="p-4 text-marble-300">Loading 3D view…</p>}>
            <HexScene3D boss={boss} lie={snapshot.lie} gentle={snapshot.gentle} traders={traders} holding={interaction.holding} whole={cutOpen ? false : undefined} storey={snapshot.floor?.now ?? 0} map={map} ghosts={ghosts} marks={marks} items={snapshot.items} goodies={gm ? snapshot.goodies ?? [] : snapshot.goodies} label={title} tokens={tokens} gm={gm} fog={snapshot.fog} phase={phase} selectedTokenId={selectedId ?? tokenId ?? null} turnIds={turnIds} reach={reachArea} onTokenClick={onFigureClick} onHexClick={onDestination ? (_k, p) => onDestination(p.x, p.y) : undefined} onOutside={outside} onHexContext={interaction.onHexContext || interaction.menuAt ? hexContext : undefined} onTokenContext={interaction.onTokenContext ? tokenContext : undefined} pathDash={interaction.pathDash} onPing={ping} onHoverHex={interaction.intentAt ? setHoverHex : undefined} pathFrom={interaction.pathFrom} pathBudget={interaction.pathBudget} pathMode={interaction.moveMode} wayOf={interaction.wayOf} wayKey={interaction.wayKey} areaAt={interaction.areaAt} focus={interaction.focus} aimAlt={aimAlt} flyAlt={snapshot.movement?.fly ? snapshot.movement.alt ?? 0 : null} stealth={stealth} env={{ ...(worldMinute !== null ? { hour: hourOf(worldMinute) } : {}), ...(clock?.followTime === false ? { light: clock.lighting } : {}), weather: weatherMix(snapshot.clock?.weather, snapshot.clock?.weatherFx), season: snapshot.clock?.world?.season, snow: snapshot.clock?.world?.snow, mist: snapshot.clock?.mist ?? 0 }} fx={snapshot.fx} sightFrom={interaction.sightFrom} sightSide={interaction.sightSide} lineRangeFt={interaction.lineRangeFt} />
          </Suspense>
        ) : (
          <HexSceneMap map={map} ghosts={ghosts} marks={marks} items={snapshot.items} goodies={gm ? snapshot.goodies ?? [] : snapshot.goodies} turnIds={turnIds} stealth={stealth} label={title} tokens={tokens} gm={gm} fog={snapshot.fog} phase={phase} selectedTokenId={selectedId ?? tokenId ?? null} reach={reachArea} onTokenClick={onFigureClick} onHexClick={onDestination ? (_k, p) => onDestination(p.x, p.y) : undefined} onOutside={outside} onHexContext={interaction.onHexContext || interaction.menuAt ? hexContext : undefined} onTokenContext={interaction.onTokenContext ? tokenContext : undefined} pathDash={interaction.pathDash} onPing={ping} onHoverHex={interaction.intentAt ? setHoverHex : undefined} pathFrom={interaction.pathFrom} pathBudget={interaction.pathBudget} pathMode={interaction.moveMode} wayOf={interaction.wayOf} wayKey={interaction.wayKey} lineFrom={interaction.lineFrom} lineRangeFt={interaction.lineRangeFt} sightFrom={interaction.sightFrom} sightSide={interaction.sightSide} areaAt={interaction.areaAt} focus={interaction.focus} fx={snapshot.fx} aimAlt={aimAlt} />
        )}
      </div>
    </section>;
  }
  function destination(e: PointerEvent<SVGSVGElement>) {
    if (!onDestination) return;
    const rect = e.currentTarget.getBoundingClientRect();
    onDestination((e.clientX - rect.left) / rect.width * map.width, (e.clientY - rect.top) / rect.height * map.height);
  }
  return <section className="player-scene" aria-label="Assigned campaign scene"><h2>{title}</h2><p>{category} · {map.interval} scale · {map.unitsPerCell} {map.unit} per cell</p>
    <div className="scene-canvas-scroll"><svg role="img" aria-label={title} viewBox={'0 0 ' + map.width + ' ' + map.height} width={Math.round(map.width * zoom)} height={Math.round(map.height * zoom)} onPointerDown={destination}>
      <rect width={map.width} height={map.height} fill={category === 'celestial' ? '#101626' : '#302a20'} />
      {url && <image href={url} width={map.width} height={map.height} preserveAspectRatio="none" />}
      <SceneGrid map={map} id={'player-grid-' + snapshot.scene.id} />
      {map.routes.map(r => { const a = map.nodes.find(n => n.id === r.from), b = map.nodes.find(n => n.id === r.to); return a && b ? <g key={r.id}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#beab80" strokeDasharray="8 6" /><text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2} fill="#f3e4bd">{r.hours}h</text></g> : null; })}
      {map.nodes.map(n => <g key={n.id} style={n.kind === 'location' ? { cursor: 'pointer' } : undefined} onPointerDown={n.kind === 'location' ? (e => { e.stopPropagation(); setInfo(info === n.id ? null : n.id); }) : undefined} data-testid={n.kind === 'location' ? 'map-location' : undefined}>{n.kind === 'wall' || n.kind === 'area' ? <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={n.proceduralFeature === 'water' ? 12 : 3} fill={n.proceduralFeature ? terrainColors[n.proceduralFeature] : n.kind === 'wall' ? '#877566' : '#52664d'} opacity={n.proceduralFeature === 'water' ? '.72' : '.5'} /> : <circle cx={n.x} cy={n.y} r="8" fill="#d9bd76" />}<text x={n.x + 14} y={n.y} fill="#f3e4bd">{n.label}</text></g>)}
      {positions.map(position => {
        const marker = tokenLabels?.find(token => token.tokenId === position.tokenId);
        return <g key={position.tokenId}><circle cx={position.x} cy={position.y} r="14" fill={marker?.color ?? color} stroke="#fff" /><text x={position.x + 18} y={position.y} fill="#fff">{marker?.name ?? (category === 'world' ? 'Party' : name)}</text></g>;
      })}
    </svg></div>
    {(() => { const n = map.nodes.find(x => x.id === info); return n ? <aside className="location-card" role="dialog" aria-label={n.label}><button type="button" className="ws-icon" aria-label="Close" onClick={() => setInfo(null)}>×</button><h3>{n.label}</h3>{n.description ? <p>{n.description}</p> : <p className="text-marble-500">No description yet.</p>}</aside> : null; })()}
  </section>;
}
