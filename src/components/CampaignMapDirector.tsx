/**
 * Game – the GM's live table. The active map fills the centre; scene selection, player locations and
 * scene tools are ordinary workspace widgets (left or right dock, order and placement persisted).
 *
 * Flow: clicking a scene only SELECTS it (map preview). "Switch Scene" makes the selected scene the
 * GM's current scene and asks whether all players come along. Individual players can then be sent to
 * the selected scene or back to the Sanctuary. Selection, current scene and player assignments are
 * separate state (src/game/sceneDirector.ts) and never reset each other; every transfer carries the
 * player revisions the GM saw, and stale revisions are reported instead of being overwritten.
 */
import { thingMenu, withWay } from './thingMenu';
import { EnemyWorn } from './EnemyWorn';
import { loadStandard, previewEdge } from './attackChoice';
import { BattleCommand, refKey, toSide, type BattleMode, type FigureRef } from './BattleCommand';
import { activeActors, budgetOf, isActiveActor } from '../game/sceneActions';
import { InitiativeBar } from './PlayerScene';
import type { SceneInteraction } from './SceneSurface';
import { FloorChip } from './FloorChip';
import { areaHexes } from '../campaign/hexArea';
import { altFor, approachHex, dashOptions, moveMenu, pcInteraction, type SpellTarget } from './pcInteraction';
import { PlayerCombat, type ReadyAction } from './PlayerCombat';
import { BattleLayout } from './BattleLayout';
import { VisionChip } from './VisionChip';
import { NpcBar, aimedSpell } from './NpcBar';
import { EncounterPanel, SpawnMarkers } from './EncounterPanel';
import { RandomEncounterWizard } from './RandomEncounterWizard';
import { sceneTone } from '../game/individual';
import type { SceneFigure } from '../server/sceneLocal';
import { createPortal } from 'react-dom';
import { speedWith } from '../game/combatEffects';
import { withShillelagh, withSrdSpells } from '../game/sceneActions';
import type { CharacterSheet, SheetAttack } from '../game/sheet';
import { hexAt, hexCentre, hexMovementCost, pathChecks, pathDrops, tileLookup, type MoveMode } from '../campaign/hexScene';
import { CHECK_ICON, climbFt, modeFor, wayText } from '../campaign/climbing';
import { distance, hexKey, parseKey } from '../game/hex';
import { combatAttacks } from '../game/effectiveStats';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { GameApi, DispatchResult } from '../state/gameApi';
import type { SceneCategory, SceneSummary } from '../server/scenes';
import type { SceneSnapshot } from '../server/sceneRuntime';
import type { TravelSnapshot } from '../server/sceneTravel';
import type { Command } from '../game/commands';
import type { WidgetDef } from '../workspace/Workspace';
import { api, ApiError, setFocusSync, type SceneReply } from '../online/api';
import { liveServer } from '../online/config';
import { onLive } from '../online/live';
import { share } from '../state/share';
import {
  ARENA_ID,
  assignmentDestination,
  canMove,
  currentToStored,
  describeTransferError,
  directorReducer,
  initialDirector,
  locationLabel,
  storedToCurrent,
  transferTargets,
  type DirectorPlayer,
} from '../game/sceneDirector';
import { SceneSurface } from './SceneSurface';
import { FallenFriends, GmMercy, type Danger } from './DeathSaves';
import { goodieMenu } from './goodieMenu';
import { FoeSheets } from './FoeSheets';
import { UndoPanel } from './UndoPanel';
import { SceneThumbnail } from './SceneThumbnail';
import { HexThumbnail } from './HexThumbnail';
import { GmLootRolls } from './LootRolls';
import { SceneLiveControls } from './SceneLiveControls';
import { WorldTravel } from './WorldTravel';
import { FOE_STRENGTH, npcAttacks, type FoeStrength } from '../game/sceneCombat';
import { bestiary, findBlock } from '../game/bestiary';
import { TimeDial } from './TimeDial';

/** Kept for existing callers/tests: a short location label relative to a focused scene. */
export function assignmentLocation(player: { sceneId: string | null }, focusId: string | null, scenes: Pick<SceneSummary, 'id' | 'name'>[]): string {
  if (!player.sceneId) return 'Sanctuary';
  if (focusId && player.sceneId === focusId) return 'here';
  return scenes.find((scene) => scene.id === player.sceneId)?.name ?? 'another scene';
}

const CATEGORY_LABEL: Record<SceneCategory, string> = { celestial: 'Celestial map', world: 'World map', region: 'Region map', battle: 'Battle map' };
const focusKey = (campaignId: string) => `apex.map.gm-focus.${campaignId}`;
function readFocus(campaignId: string): string | null {
  try {
    return localStorage.getItem(focusKey(campaignId));
  } catch {
    return null;
  }
}
function writeFocus(campaignId: string, id: string | null) {
  try {
    if (id) localStorage.setItem(focusKey(campaignId), id);
    else localStorage.removeItem(focusKey(campaignId));
  } catch {
    /* the current scene stays session-local if storage is unavailable */
  }
}

interface Transfer {
  destination: string | null;
  targets: Array<{ userId: string; revision: number }>;
  requestId: string;
  /** Scene to make current after a successful "Switch Scene and bring everyone". */
  switchTo?: string;
  label: string;
}

export interface GameDirector {
  enabled: boolean;
  /** True when the map shows the Arena (Arena-only widgets are active). */
  arenaShown: boolean;
  /** Scene maps support stage zoom; the Arena keeps its own zoom. */
  zoomable: boolean;
  widgets: WidgetDef[];
  renderMap: (arena: ReactNode) => ReactNode;
  /** APEX 3.3 – the battle map that is live right now, for placing creatures from the Enemy Library. */
  live?: LiveScene | null;
  /** APEX 3.4 – show another scene here (a trial in the Obelisk). */
  watch: (sceneId: string) => void;
  /** APEX 4.3 – the scene on the table right now (its picture has arrived). */
  shownId?: string | null;
}
export interface LiveScene {
  id: string; name: string; busy: boolean; notice: string; error: string;
  creatures: Array<{ id: string; name: string; hp: number; maxHp: number; side?: string; defeated?: boolean; templateId?: string }>;
  /** The map with everybody on it; a click on a hex calls `onHex`. */
  render: (onHex: ((x: number, y: number) => void) | undefined, selected: string | null, onFigure?: (id: string) => void) => ReactNode;
  place: (templateId: string, x: number, y: number, side: 'enemy' | 'ally') => void;
  placeGroup: (groupId: string, x: number, y: number, side: 'enemy' | 'ally') => void;
  remove: (id: string) => void;
}

export function useGameDirector({ game, enabled, run, active = true, openLibrary, openScenes }: { /** APEX 3.3 – go to the Enemy Library (it shows the live map). */ openLibrary?: () => void; openScenes?: () => void; game: GameApi; enabled: boolean; run: (cmd: Command) => Promise<DispatchResult>; /** Game tab is visible: refresh the published scene list (e.g. after publishing in Scenes). */ active?: boolean }): GameDirector {
  const online = enabled ? game.online : undefined;
  const campaignId = online?.campaignId ?? '';
  const [state, dispatch] = useReducer(directorReducer, undefined, () => initialDirector(storedToCurrent(campaignId ? readFocus(campaignId) : null)));
  const [scenes, setScenes] = useState<SceneSummary[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [players, setPlayers] = useState<DirectorPlayer[]>([]);
  const [snapshot, setSnapshot] = useState<SceneSnapshot | null>(null);
  const [mapError, setMapError] = useState('');
  const [travel, setTravel] = useState<{ sceneId: string; data: TravelSnapshot } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState<Transfer | null>(null);
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  // APEX 2.9 – random encounter creator
  const [wizard, setWizard] = useState(false);
  const [placementToken, setPlacementToken] = useState('');
  const [placeMode, setPlaceMode] = useState(false);
  // Enemy tools: place a new enemy / move the selected one by clicking a hex.
  const enemyLibrary = useMemo(() => bestiary(game.gmState ?? {}), [game.gmState]);
  const [enemyMode, setEnemyMode] = useState<null | 'move'>(null);
  const [selectedEnemy, setSelectedEnemy] = useState<string | null>(null);
  const [enemyTarget, setEnemyTarget] = useState('');
  // APEX 1.1 battle command: vision mode, selected figure, click mode, GM attack choice for characters
  const [view, setView] = useState('all');
  const [selected, setSelected] = useState<FigureRef | null>(null);
  const [battleMode, setBattleMode] = useState<BattleMode>(null);
  const [npcAttack, setNpcAttack] = useState(0);
  const [areaMode, setAreaMode] = useState<number | null>(null);
  const [gmAdv, setGmAdv] = useState<'' | 'adv' | 'dis'>('');
  // APEX 1.4: the GM acts for a character with the same combat panel as its player
  const [pcSheet, setPcSheet] = useState<CharacterSheet | null>(null);
  const [pcAttacks, setPcAttacks] = useState<SheetAttack[]>([]);
  const [pcReady, setPcReady] = useState<ReadyAction>(null);
  const [pcTargets, setPcTargets] = useState<SpellTarget[]>([]);
  const [pcMenu, setPcMenu] = useState<string | null>(null);
  const selectedPc = selected?.kind === 'pc' ? selected.id : null;
  useEffect(() => {
    let live = true;
    setPcReady(null); setPcTargets([]); setPcMenu(null);
    if (!selectedPc) { setPcSheet(null); setPcAttacks([]); return; }
    void game.sheets.load(selectedPc).then((r) => {
      if (!live || !r.ok) return;
      const details = game.view.tokens.find((t) => t.id === selectedPc)?.details;
      setPcSheet(withSrdSpells(r.sheet.sheet));
      setPcAttacks(details ? combatAttacks(r.sheet.sheet, { inventory: details.inventory, equipment: details.equipment, armorWornAt: details.armorWornAt }, game.view.itemRules) : r.sheet.sheet.attacks);
    });
    return () => { live = false; };
  }, [selectedPc, game.sheets.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const pcAttacksNow = pcSheet && selectedPc ? withShillelagh(pcAttacks, pcSheet, !pcSheet.wildShape && !!(snapshot?.figures ?? []).find((f) => f.kind === 'pc' && f.tokenId === selectedPc)?.effects?.some((e) => e.key === 'shillelagh')) : pcAttacks;
  // Wild Shape / damage of the selected character: reload its attacks (beast attacks) without dropping the readied action
  const pcVitalsKey = selectedPc ? `${snapshot?.vitals?.[selectedPc]?.form ?? ''}:${snapshot?.vitals?.[selectedPc]?.hp ?? ''}` : '';
  useEffect(() => {
    if (!selectedPc || !pcVitalsKey) return;
    let live = true;
    void game.sheets.load(selectedPc).then((r) => {
      if (!live || !r.ok) return;
      const details = game.view.tokens.find((t) => t.id === selectedPc)?.details;
      setPcSheet(withSrdSpells(r.sheet.sheet));
      setPcAttacks(details ? combatAttacks(r.sheet.sheet, { inventory: details.inventory, equipment: details.equipment, armorWornAt: details.armorWornAt }, game.view.itemRules) : r.sheet.sheet.attacks);
    });
    return () => { live = false; };
  }, [pcVitalsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPcTargets([]), [pcReady]);
  const playersOnce = useRef(false);
  const snapshotRequest = useRef(0);
  const busyRef = useRef(false);

  useEffect(() => {
    if (campaignId) dispatch({ type: 'restore', current: storedToCurrent(readFocus(campaignId)) });
  }, [campaignId]);

  const loadScenes = useCallback(async (searchText: string) => {
    const page = await api.sceneList(0, { archived: false, sort: 'name', search: searchText.trim() || undefined });
    setScenes(page.scenes);
    setNextOffset(page.nextOffset);
  }, []);
  const loadPlayers = useCallback(async () => {
    const result = await api.scenePlayers();
    setPlayers(result.players);
    dispatch({ type: 'playersLoaded', players: result.players });
    return result.players;
  }, []);

  useEffect(() => {
    if (!online || !active) return;
    loadScenes(search).catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on entering Game, not on every keystroke
  }, [online?.campaignId, loadScenes, active]);
  useEffect(() => {
    if (!online) return;
    // the list of who is where: at once when the table opens, afterwards when things have calmed down
    const wait = playersOnce.current ? 1200 : 0;
    playersOnce.current = true;
    const timer = window.setTimeout(() => { loadPlayers().catch((e) => setError(String(e))); }, wait);
    return () => window.clearTimeout(timer);
  }, [online?.campaignId, online?.version, loadPlayers]);

  const shown = state.selected, [floorWish, setStorey] = useState(-1), storey = Math.max(0, floorWish);
  // APEX 3.0 – own actions bring the focused scene along: show it at once and do not ask for the same version again
  const focusAt = useRef('');
  useEffect(() => {
    if (!campaignId || shown === ARENA_ID) return;
    setFocusSync(() => ({
      focus: shown, view, storey: String(storey),
      onFocus: (s, version) => { focusAt.current = `${shown}|${view}|${storey}|${version}`; snapshotRequest.current += 1; setSnapshot((prev) => share(prev, s)); },
    }));
    return () => setFocusSync(null);
  }, [campaignId, shown, view, storey]);
  // Published map of the shown scene (selected preview or current scene). Stale answers are ignored.
  useEffect(() => {
    if (!online) return;
    if (focusAt.current === `${shown}|${view}|${storey}|${online.version}`) return;
    const request = ++snapshotRequest.current;
    setMapError('');
    if (shown === ARENA_ID) {
      setSnapshot(null);
      return;
    }
    api
      .sceneFocus(shown, view, storey)
      .then((s) => {
        if (snapshotRequest.current === request) setSnapshot((prev) => share(prev, s));
      })
      .catch((e) => {
        if (snapshotRequest.current !== request) return;
        setSnapshot(null);
        setMapError(e instanceof ApiError && e.status === 404 ? 'This scene is not published (or was archived). Publish it in Scenes first.' : String(e));
      });
  }, [online?.campaignId, online?.version, shown, view, storey]);
  useEffect(() => {
    setStorey(-1);
    setView('all');
    setSelected(null);
    setBattleMode(null);
    setPlaceMode(false);
    setPlacementToken('');
    setConfirmSwitch(false);
    setEnemyMode(null);
    setSelectedEnemy(null);
  }, [shown]);

  // APEX 1.2: the figure whose turn it is is selected automatically, its sight is shown and the camera follows it
  const liveEnc = game.gmState?.sceneEncounters?.[state.selected]?.status === 'active' ? game.gmState.sceneEncounters[state.selected] : null;
  const liveTurnKey = liveEnc ? `${liveEnc.id}:${liveEnc.turnSerial ?? 0}` : '';
  useEffect(() => {
    if (!liveEnc) return;
    const first = activeActors(liveEnc)[0];
    const p = liveEnc.participants.find((x) => x.id === first);
    if (!p) return;
    setBattleMode(null);
    setAreaMode(null);
    setNpcAttack(0);
    if (p.tokenId) { setSelected({ kind: 'pc', id: p.tokenId }); setView('party'); }
    else { const id = p.id.replace(/^npc-/, ''); setSelected({ kind: 'npc', id }); setView(id); }
  }, [liveTurnKey, state.selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownScene = snapshot?.scene && snapshot.scene.id === shown ? snapshot.scene : null;
  useEffect(() => {
    let live = true;
    if (online && shownScene?.category === 'world')
      api
        .sceneTravelState(shownScene.id)
        .then((data) => {
          if (live) setTravel({ sceneId: shownScene.id, data });
        })
        .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [online?.version, shownScene?.id, shownScene?.category]);

  const published = useMemo(() => scenes.filter((s) => !s.is_legacy_arena && !s.is_draft && !s.archived), [scenes]);
  const listName = (id: string) => (id === ARENA_ID ? 'Arena' : (scenes.find((s) => s.id === id)?.name ?? (snapshot?.scene?.id === id ? snapshot.scene.name : 'Scene')));
  const destinationFor = (id: string) => assignmentDestination(id, scenes);
  const assignedTo = (id: string) => {
    const dest = destinationFor(id);
    return dest ? players.filter((p) => p.sceneId === dest) : [];
  };
  const shownPlayers = assignedTo(shown);
  const tokenIds = [...new Set(shownPlayers.flatMap((p) => p.tokenIds))];
  const markers = tokenIds
    .map((tokenId) => {
      const t = game.gmState?.tokens[tokenId];
      return t ? { tokenId, name: t.name, color: t.color } : null;
    })
    .filter((t): t is { tokenId: string; name: string; color: string } => !!t);

  function commitSwitch(id: string) {
    dispatch({ type: 'switched', id });
    writeFocus(campaignId, currentToStored(id));
  }

  /** Sends one transfer. Returns true on success; failures leave the current scene untouched. */
  async function send(intent: Transfer): Promise<boolean> {
    try {
      await api.sceneAssign(intent.destination, intent.targets, intent.requestId);
      setUncertain(null);
      if (intent.switchTo) commitSwitch(intent.switchTo);
      setNotice(intent.label);
      await loadPlayers().catch(() => undefined);
      return true;
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      setError(describeTransferError(status, e instanceof Error ? e.message : String(e)));
      if (status === 0 || status >= 500) setUncertain(intent);
      else {
        setUncertain(null);
        await loadPlayers().catch(() => undefined);
      }
      return false;
    }
  }

  async function guarded(task: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      game.online?.refresh(); // the refused action may have been based on an old view
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function switchScene(bringAll: boolean) {
    const target = state.selected;
    setConfirmSwitch(false);
    void guarded(async () => {
      if (!bringAll) {
        commitSwitch(target);
        setNotice(`${listName(target)} is now the current scene. Player locations are unchanged.`);
        return;
      }
      const dest = destinationFor(target);
      if (!dest) {
        setError('This scene cannot receive players (the Arena scene record is missing). Switch without players or reload.');
        return;
      }
      const fresh = await loadPlayers();
      const targets = transferTargets(fresh, fresh.map((p) => p.userId), dest);
      if (!targets.length) {
        commitSwitch(target);
        setNotice(`${listName(target)} is now the current scene. All players were already there.`);
        return;
      }
      await send({ destination: dest, targets, requestId: crypto.randomUUID(), switchTo: target, label: `${listName(target)} is now the current scene. ${targets.length} player${targets.length === 1 ? '' : 's'} moved along.` });
    });
  }

  function transferSelected(toSanctuary: boolean) {
    void guarded(async () => {
      const dest = toSanctuary ? null : destinationFor(state.selected);
      if (dest === undefined) {
        setError('Choose a published scene first.');
        return;
      }
      const targets = transferTargets(players, state.selectedPlayers, dest);
      if (!targets.length) {
        setNotice('The selected players are already there.');
        return;
      }
      const where = toSanctuary ? 'the Sanctuary' : listName(state.selected);
      if (await send({ destination: dest, targets, requestId: crypto.randomUUID(), label: `${targets.length} player${targets.length === 1 ? '' : 's'} sent to ${where}. The current scene is unchanged.` }))
        dispatch({ type: 'selectPlayers', userIds: [] });
    });
  }

  function retryUncertain() {
    const intent = uncertain;
    if (intent) void guarded(async () => void (await send(intent)));
  }

  function enemyClick(x: number, y: number) {
    if (enemyMode === 'move' && selectedEnemy) { sceneTurn({ action: 'enemyMove', id: selectedEnemy, x, y }); setEnemyMode(null); }
  }

  function placeToken(x: number, y: number) {
    if (placementToken && placeMode) moveCharacter(placementToken, x, y, 'place');
  }

  /** GM moves a character: 'place' sets it down anywhere (no cost), 'move' follows the movement rules. */
  function moveCharacter(tokenId: string, x: number, y: number, how: 'place' | 'move', toFloor?: number) {
    const scene = shownScene;
    if (!scene) return;
    void guarded(async () => {
      const position = snapshot?.motion?.tokens.find((t) => t.tokenId === tokenId);
      const assignment = shownPlayers.find((p) => p.tokenIds.includes(tokenId));
      const interval = scene.category === 'battle' ? 'round' : 'hour';
      const r = await api.sceneMove({
        action: how,
        requestId: crypto.randomUUID(),
        sceneId: scene.id,
        sceneRevision: scene.revision,
        tokenId,
        tokenVersion: position?.version ?? 0,
        assignmentRevision: assignment?.revision ?? 0,
        epoch: interval === 'round' ? (snapshot?.motion?.round ?? 0) : (snapshot?.motion?.hour ?? 0),
        x,
        y,
        ...(toFloor !== undefined ? { storey: toFloor } : how === 'place' && snapshot?.floor ? { storey: snapshot.floor.now } : {}),
      });
      if (!r.synced) game.online?.refresh();
    });
  }

  /** Like sceneTurn, but resolves to whether it worked (and the server message). */
  async function sceneTurnP(input: Record<string, unknown>): Promise<{ ok: boolean; message?: string }> {
    const scene = shownScene;
    if (!scene) return { ok: false };
    let out: { ok: boolean; message?: string } = { ok: false };
    await guarded(async () => {
      const r = await api.sceneTurn({ sceneId: scene.id, ...input });
      out = { ok: true, message: r.message };
      if (!r.synced) game.online?.refresh();
    });
    return out;
  }
  /** GM moves a character by the rules; resolves true when it arrived (not paused by an opportunity attack). */
  async function moveCharacterP(tokenId: string, x: number, y: number, alt?: number, way?: { keys: string[]; careful: boolean }): Promise<boolean> {
    const scene = shownScene;
    if (!scene) return false;
    let arrived = false;
    await guarded(async () => {
      const position = snapshot?.motion?.tokens.find((t) => t.tokenId === tokenId);
      const assignment = shownPlayers.find((p) => p.tokenIds.includes(tokenId));
      const r = (await api.sceneMove({ action: 'move', requestId: crypto.randomUUID(), sceneId: scene.id, sceneRevision: scene.revision, tokenId, tokenVersion: position?.version ?? 0, assignmentRevision: assignment?.revision ?? 0, epoch: snapshot?.motion?.round ?? 0, x, y, ...(way?.keys.length ? { way: way.keys, careful: way.careful } : {}), ...(snapshot?.scene?.map ? altFor(snapshot.scene.map, x, y, alt, !!snapshot.pcMovement?.[tokenId]?.fly) : {}) })) as SceneReply;
      arrived = !r.paused;
      if (!r.synced) game.online?.refresh();
    });
    return arrived;
  }

  /** Scene time & initiative (scene-local; the Arena clock is never touched). */
  function sceneTurn(input: Record<string, unknown>) {
    const scene = shownScene;
    if (!scene) return;
    void guarded(async () => {
      const r = await api.sceneTurn({ sceneId: scene.id, ...input });
      if (!r.synced) game.online?.refresh();
    });
  }

  async function searchScenes(event: FormEvent) {
    event.preventDefault();
    await guarded(() => loadScenes(search));
  }
  async function loadMore() {
    if (nextOffset === null) return;
    await guarded(async () => {
      const page = await api.sceneList(nextOffset, { archived: false, sort: 'name', search: search.trim() || undefined });
      setScenes((old) => [...old, ...page.scenes.filter((s) => !old.some((o) => o.id === s.id))]);
      setNextOffset(page.nextOffset);
    });
  }

  const status = (
    <>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-300">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-2 text-xs text-gold-200">
          {notice}
        </p>
      )}
    </>
  );

  // APEX 2.7 – enemy AI: while it is on, this (the GM's) client asks the server for one AI step after the other –
  // an NPC's turn, or an opportunity attack offered to an NPC. Every step is a normal, rule-checked scene action.
  const watching = Object.values(game.gmState?.obelisk?.runs ?? {}).find((r) => r.sceneId === shownScene?.id); // a trial moves its own enemies
  const aiOn = !!(shownScene && !watching && game.gmState?.sceneAi?.[shownScene.id]?.on);
  const aiControlled = (id: string) => { const e = (shownScene ? game.gmState?.sceneEnemies?.[shownScene.id] ?? [] : []).find((x) => x.id === id); return !!e && !e.defeated && !e.ai?.off; };
  const aiEncounter = shownScene && game.gmState?.sceneEncounters?.[shownScene.id]?.status === 'active' ? game.gmState.sceneEncounters[shownScene.id] : null;
  const aiActor = aiOn && aiEncounter ? activeActors(aiEncounter).find((a) => a.startsWith('npc-') && aiControlled(a.slice(4))) : undefined;
  const aiReaction = aiOn && (snapshot?.reactions ?? []).some((r) => r.reactor.kind === 'npc' && aiControlled(r.reactor.id));
  // APEX 3.1 – a hex picked for a character's readied move
  const [spotPick, setSpotPick] = useState<{ done: (to: { x: number; y: number }) => void } | null>(null);
  const [aiTick, setAiTick] = useState(0), [danger, setDanger] = useState<Danger | null>(null);
  const aiSceneId = shownScene?.id;
  // The game server moves the enemies itself and only reports what the GM should know.
  useEffect(() => {
    if (!liveServer || !aiSceneId) return;
    return onLive('ai', (m) => { if (m.sceneId !== aiSceneId) return; setDanger((m.danger as Danger | null) ?? null); if (m.message || m.morale) setNotice(`🤖 ${[m.morale ? `🎲 ${m.morale}` : '', m.message ?? ''].filter(Boolean).join(' · ')}`); });
  }, [aiSceneId]);
  useEffect(() => {
    if (liveServer || !aiSceneId || shown === ARENA_ID || (!aiActor && !aiReaction)) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      if (!live) return;
      if (busyRef.current) { setAiTick((n) => n + 1); return; }
      let wait = false;
      await guarded(async () => {
        const r = (await api.sceneTurn({ sceneId: aiSceneId, action: 'aiStep' })) as SceneReply & { ai?: { wait?: boolean; idle?: boolean; morale?: string; danger?: Danger } };
        wait = !!r.ai?.wait || !!r.ai?.idle; setDanger(r.ai?.danger ?? null);
        // APEX 2.9: the hidden morale rolls are shown to the GM only
        if (r.message || r.ai?.morale) setNotice(`🤖 ${[r.ai?.morale ? `🎲 ${r.ai.morale}` : '', r.message ?? ''].filter(Boolean).join(' · ')}`);
        if (!r.synced) game.online?.refresh();
      });
      // nothing to do yet (a player still decides a reaction): look again in a moment
      if (live) window.setTimeout(() => live && setAiTick((n) => n + 1), wait ? 1200 : 150);
    }, 950);
    return () => { live = false; window.clearTimeout(timer); };
  }, [aiSceneId, aiActor, aiReaction, aiTick, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!online) return { enabled: false, arenaShown: true, zoomable: false, widgets: [], renderMap: (arena) => arena, watch: () => undefined };

  const previewing = state.selected !== state.current;
  const movable = players.filter(canMove);
  const selectedDest = destinationFor(state.selected);
  const entries: Array<{ id: string; name: string; meta: string; thumb?: string | null; hex?: SceneSummary['hex']; palette?: SceneSummary['palette'] }> = [
    { id: ARENA_ID, name: 'Arena', meta: 'Arena · hex campaign map', thumb: null },
    ...published.map((s) => ({ id: s.id, name: s.name, meta: CATEGORY_LABEL[s.category], thumb: s.thumbnail_asset_id, hex: s.hex, palette: s.palette })),
  ];

  const scenesWidget: WidgetDef = {
    id: 'game-scenes',
    title: 'Scenes',
    icon: '🗺',
    render: () => (
      <div className="space-y-2" data-testid="game-scenes">
        <button type="button" className="btn btn-gold w-full py-2 text-sm" disabled={busy} onClick={() => setWizard(true)} data-testid="open-random-encounter">🎲 Create random encounter</button>
        {wizard && createPortal(
          <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/60 p-3" onClick={(e) => { if (e.target === e.currentTarget) setWizard(false); }}>
            <div className="w-full max-w-3xl">
              <RandomEncounterWizard library={enemyLibrary} groups={game.gmState?.enemyGroups} levelDefault={game.gmState?.party?.level || 3} busy={busy} partySizeDefault={players.length} onClose={() => setWizard(false)} onCreated={(id, message) => { setWizard(false); setNotice(message); void loadScenes(search).then(() => dispatch({ type: 'select', id })).catch((e) => setError(String(e))); }} />
            </div>
          </div>, document.body)}
        <p className="text-xs text-marble-400">
          Current scene: <strong className="text-gold-200">{listName(state.current)}</strong>
          {previewing && (
            <>
              {' '}
              · previewing <strong className="text-marble-100">{listName(state.selected)}</strong>
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-gold" type="button" disabled={busy || !previewing || (state.selected !== ARENA_ID && !published.some((s) => s.id === state.selected))} onClick={() => setConfirmSwitch(true)}>
            Switch Scene
          </button>
          {previewing && (
            <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => dispatch({ type: 'select', id: state.current })}>
              Back to current scene
            </button>
          )}
        </div>
        {confirmSwitch && (
          <div role="alertdialog" aria-labelledby="switch-scene-title" className="rounded-md border border-gold-500/60 bg-ink-900 p-2 text-xs">
            <p id="switch-scene-title" className="font-semibold text-gold-200">
              Make “{listName(state.selected)}” the current scene?
            </p>
            <p className="mt-1 text-marble-400">
              Bring all players along? {players.length ? `${transferTargets(players, players.map((p) => p.userId), selectedDest ?? null).length} of ${players.length} would move${players.length > movable.length ? ` (${players.length - movable.length} not joined yet)` : ''}.` : 'No active players.'} You can still move single players or send them to the Sanctuary afterwards.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn btn-gold" type="button" disabled={busy || !selectedDest || !movable.length} onClick={() => switchScene(true)}>
                Switch and move all players
              </button>
              <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => switchScene(false)}>
                Switch only – players stay
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => setConfirmSwitch(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <form className="flex gap-2" onSubmit={(e) => void searchScenes(e)}>
          <label className="sr-only" htmlFor="game-scene-search">
            Search published scenes
          </label>
          <input id="game-scene-search" className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-xs text-marble-100" placeholder="Search published scenes" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="btn btn-ghost" disabled={busy}>
            Search
          </button>
        </form>
        <ul className="game-scene-list" aria-label="Published scenes">
          {entries.map((entry) => {
            const here = assignedTo(entry.id).length;
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  className="game-scene-card"
                  aria-pressed={state.selected === entry.id}
                  aria-current={state.current === entry.id ? 'true' : undefined}
                  onClick={() => dispatch({ type: 'select', id: entry.id })}
                >
                  {entry.id === ARENA_ID ? (
                    <div className="scene-thumbnail">
                      <span aria-hidden="true">⬢</span>
                    </div>
                  ) : entry.hex ? (
                    <HexThumbnail hex={entry.hex} palette={entry.palette} label={entry.name} width={72} height={48} />
                  ) : (
                    <SceneThumbnail assetId={entry.thumb} label={entry.name} />
                  )}
                  <span className="min-w-0">
                    <strong>{entry.name}</strong>
                    <small>
                      {entry.meta}
                      {here ? ` · ${here} player${here === 1 ? '' : 's'}` : ''}
                    </small>
                  </span>
                  {state.current === entry.id ? <em className="chip">Current</em> : state.selected === entry.id ? <em className="chip">Preview</em> : null}
                </button>
              </li>
            );
          })}
        </ul>
        {!published.length && <p className="text-xs text-marble-500">No published scenes match. Create and publish maps in Scenes.</p>}
        {nextOffset !== null && (
          <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void loadMore()}>
            Load more scenes
          </button>
        )}
        {status}
      </div>
    ),
  };

  const allSelected = movable.length > 0 && movable.every((p) => state.selectedPlayers.includes(p.userId));
  const playersWidget: WidgetDef = {
    id: 'game-players',
    title: 'Player locations',
    icon: '👥',
    render: () => (
      <div className="space-y-2" data-testid="game-players">
        <fieldset disabled={busy || !!uncertain} className="space-y-1">
          <legend className="text-xs text-marble-400">Tick players, then send them to the selected scene ({listName(state.selected)}) or to the Sanctuary.</legend>
          {players.length ? (
            players.map((p) => (
              <label key={p.userId} className={`flex items-center gap-2 text-xs ${canMove(p) ? 'text-marble-200' : 'text-marble-500'}`}>
                <input type="checkbox" disabled={!canMove(p)} checked={canMove(p) && state.selectedPlayers.includes(p.userId)} onChange={(e) => dispatch({ type: 'togglePlayer', userId: p.userId, on: e.target.checked })} />
                <span className="flex-1">{p.name}</span>
                <span className="text-marble-500">{canMove(p) ? locationLabel(p, scenes, state.current) : 'not joined yet – signs in first'}</span>
              </label>
            ))
          ) : (
            <p className="text-xs text-marble-500">No active players.</p>
          )}
          {movable.length > 0 && (
            <button className="btn btn-ghost" type="button" onClick={() => dispatch({ type: 'selectPlayers', userIds: allSelected ? [] : movable.map((p) => p.userId) })}>
              {allSelected ? 'Clear selection' : 'Select all players'}
            </button>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <button className="btn btn-gold" type="button" disabled={!state.selectedPlayers.length || selectedDest === undefined} onClick={() => transferSelected(false)}>
              Send selected to {listName(state.selected)}
            </button>
            <button className="btn btn-ghost" type="button" disabled={!state.selectedPlayers.length} onClick={() => transferSelected(true)}>
              Send selected to Sanctuary
            </button>
          </div>
        </fieldset>
        {uncertain && (
          <button className="btn btn-ghost" type="button" disabled={busy} onClick={retryUncertain}>
            Verify or retry previous transfer
          </button>
        )}
        <button className="btn btn-ghost text-[11px]" type="button" disabled={busy} onClick={() => void guarded(async () => void (await loadPlayers()))}>
          ↻ Refresh locations
        </button>
        {status}
      </div>
    ),
  };

  const clock = snapshot?.clock;
  const encounter = shownScene && game.gmState?.sceneEncounters?.[shownScene.id]?.status === 'active' ? game.gmState.sceneEncounters[shownScene.id] : null;
  const enemies = shownScene ? (game.gmState?.sceneEnemies?.[shownScene.id] ?? []) : [];
  const placeable = !!shownScene && ['battle', 'region'].includes(shownScene.category) && markers.length > 0;
  const toolsWidget: WidgetDef = {
    id: 'game-scene-tools',
    title: 'Scene tools',
    icon: '🎲',
    inactive: !shownScene,
    render: () =>
      shownScene ? (
        <div className="space-y-3" data-testid="game-scene-tools">
          <p className="text-xs text-marble-400">
            {shownScene.name} · {CATEGORY_LABEL[shownScene.category]}
            {previewing ? ' · preview (not the current scene)' : ''}
          </p>
          {placeable && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="text-marble-300">
                Character
                <select className="ml-2 rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-xs" value={placementToken} onChange={(e) => setPlacementToken(e.target.value)}>
                  <option value="">Choose</option>
                  {markers.map((t) => (
                    <option key={t.tokenId} value={t.tokenId}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn btn-ghost" type="button" disabled={!placementToken || busy} aria-pressed={placeMode} onClick={() => setPlaceMode((v) => !v)}>
                {placeMode ? 'Cancel placement' : 'Place on map'}
              </button>
            </div>
          )}
          {clock && shownScene.category === 'region' && (
            <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="scene-time">
              <span className="text-marble-300">
                Day {clock.day} · {clock.phase === 'night' ? '🌙 Night' : '☀ Day'} · travel 24 mi (8 hexes) per day at speed 30
              </span>
              {clock.phase === 'day' ? (
                <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => sceneTurn({ action: 'clock', expectedVersion: clock.version, phase: 'night' })}>
                  Begin night
                </button>
              ) : (
                <button className="btn btn-gold" type="button" disabled={busy} onClick={() => sceneTurn({ action: 'clock', expectedVersion: clock.version, nextDay: true })}>
                  Begin day {clock.day + 1}
                </button>
              )}
            </div>
          )}
          {clock && (
            <details className="text-xs" open data-testid="world-clock">
              <summary className="cursor-pointer font-bold text-marble-300">🕰 Time, season and weather</summary>
              <TimeDial world={clock.world} weather={clock.weather} weatherFx={clock.weatherFx} followTime={clock.followTime !== false} gm busy={busy}
                onTime={(c) => sceneTurn({ action: 'time', ...c })}
                onScene={(c) => sceneTurn({ action: 'clock', expectedVersion: clock.version, ...c })} />
            </details>
          )}
          {clock && shownScene.category === 'battle' && (
            <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Battle lighting" data-testid="scene-lighting">
              <span className="text-marble-300">Light:</span>
              {/* APEX 3.3 – Normal follows the time of day; the others stay until you go back to Normal */}
              <button type="button" className="btn btn-ghost" aria-pressed={clock.followTime !== false} disabled={busy || clock.followTime !== false} title="The light follows the time of day" onClick={() => sceneTurn({ action: 'clock', expectedVersion: clock.version, followTime: true })} data-testid="light-normal">🕰 Normal{clock.followTime !== false ? ` (${clock.lighting})` : ''}</button>
              {(['bright', 'dim', 'dark'] as const).map((l) => (
                <button key={l} type="button" className="btn btn-ghost" aria-pressed={clock.followTime === false && clock.lighting === l} disabled={busy || (clock.followTime === false && clock.lighting === l)} title="Stays like this whatever the time – until you choose Normal again" onClick={() => sceneTurn({ action: 'clock', expectedVersion: clock.version, lighting: l })} data-testid={`light-${l}`}>
                  {l === 'bright' ? '☀ Bright' : l === 'dim' ? '◐ Dim' : '🌑 Dark'}
                </button>
              ))}
            </div>
          )}
          {shownScene.category === 'battle' && shownScene.map.hex && (
            <section className="space-y-1 text-xs" aria-label="Enemies" data-testid="gm-enemies">
              <h3 className="font-bold text-marble-300">Enemies & allies · {enemies.filter((e) => !e.defeated && e.side !== 'ally').length} enemies, {enemies.filter((e) => !e.defeated && e.side === 'ally').length} allies</h3>
              {/* APEX 3.3 – no more table here: the library opens with this very map next to it */}
              <label className="flex items-center gap-2 text-[11px] text-marble-300">New enemies are <select className="min-w-0 flex-1 rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={game.gmState?.foeStrength ?? 'hardy'} onChange={(e) => void run({ type: 'setFoeStrength', strength: e.target.value as FoeStrength })} data-testid="foe-strength">{Object.entries(FOE_STRENGTH).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}</select></label>
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" className="btn btn-gold" disabled={!openLibrary} onClick={() => openLibrary?.()} data-testid="open-enemy-library" title="Creatures and groups, with this live map beside them">🐉 Enemy Library</button>
                <button type="button" className="btn btn-gold" disabled={!openScenes} onClick={() => openScenes?.()} data-testid="open-scene-editor" title="Terrain, buildings, lights and spawn markers">🧭 Scene Editor</button>
              </div>
              {enemyMode && <p className="text-gold-200">Click the destination hex.</p>}
              <ul className="space-y-1">
                {enemies.map((e) => (
                  <li key={e.id} className={`rounded border px-1.5 py-1 ${selectedEnemy === e.id ? 'border-gold-500' : 'border-ink-700'} ${e.defeated ? 'opacity-50' : ''}`}>
                    <button type="button" className="font-semibold text-marble-100" onClick={() => (setSelectedEnemy(e.id), setSelected({ kind: 'npc', id: e.id }))}>
                      {e.side === 'ally' ? '🛡 ' : ''}{e.name}
                    </button>{' '}
                    <span className="text-marble-400">
                      AC {e.ac} · HP {e.hp}/{e.maxHp}
                      {e.defeated ? ' · defeated' : ''} · {npcAttacks(e).map((a) => `${a.name} +${a.bonus}`).join(', ')}
                    </span>{' '}<EnemyWorn gear={e.gear} size={22} />
                    {selectedEnemy === e.id && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {[-10, -5, -1, 1, 5].map((d) => (
                          <button key={d} type="button" className="btn btn-ghost px-1.5 py-0.5" disabled={busy} onClick={() => sceneTurn({ action: 'enemyHp', id: e.id, delta: d })}>
                            {d > 0 ? `+${d}` : d}
                          </button>
                        ))}
                        <button type="button" className="btn btn-ghost px-1.5 py-0.5" disabled={busy || e.defeated} onClick={() => setEnemyMode('move')}>
                          Move
                        </button>
                        <select aria-label={`${e.name} attacks`} className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={enemyTarget} onChange={(ev) => setEnemyTarget(ev.target.value)}>
                          <option value="">Target…</option>
                          {markers.map((m) => (
                            <option key={m.tokenId} value={m.tokenId}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                        <button type="button" className="btn btn-gold px-1.5 py-0.5" disabled={busy || !enemyTarget || e.defeated} onClick={() => sceneTurn({ action: 'enemyAttack', id: e.id, tokenId: enemyTarget })}>
                          Attack
                        </button>
                        <button type="button" className="btn btn-ghost px-1.5 py-0.5" disabled={busy} onClick={() => (sceneTurn({ action: 'enemyRemove', id: e.id }), setSelectedEnemy(null))}>
                          Remove
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!!snapshot?.combatLog?.length && (
            <details className="combat-log" open>
              <summary>Combat log</summary>
              <ol>{snapshot.combatLog.slice().reverse().map((l) => <li key={l.id}>{l.text}</li>)}</ol>
            </details>
          )}
          {shownScene.category === 'battle' && (
            <section className="space-y-1 text-xs" aria-label="Initiative" data-testid="gm-initiative">
              <h3 className="font-bold text-marble-300">Initiative{encounter ? ` · round ${encounter.round}` : ' · off (free movement)'}</h3>
              {encounter ? (
                <>
                  <p className="text-marble-400">The order is shown as portraits above the map – click one to select that creature. Active: <b className="text-gold-200">{activeActors(encounter).map((id) => encounter.participants.find((p) => p.id === id)?.name).join(' & ')}</b></p>
                  <div className="flex flex-wrap gap-2">
                    <button className="btn btn-gold" type="button" disabled={busy} onClick={() => sceneTurn({ action: 'endTurn', encounterId: encounter.id, turnSerial: encounter.turnSerial ?? 0 })}>
                      Next turn
                    </button>
                    <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => sceneTurn({ action: 'endInitiative' })}>
                      End initiative
                    </button>
                  </div>
                </>
              ) : (
                <button className="btn btn-gold" type="button" disabled={busy || !markers.length} onClick={() => sceneTurn({ action: 'startInitiative' })}>
                  Start initiative (roll for everyone here)
                </button>
              )}
            </section>
          )}
          {shownScene.category === 'world' && travel?.sceneId === shownScene.id && (
            <WorldTravel key={`travel-${shownScene.id}`} gm sceneId={shownScene.id} sceneRevision={shownScene.revision} assignmentRevision={0} map={shownScene.map} travel={travel.data} onChanged={() => void api.sceneTravelState(shownScene.id).then((data) => setTravel({ sceneId: shownScene.id, data })).catch((e) => setError(String(e)))} />
          )}
          {(() => {
            const summary = scenes.find((s) => s.id === shownScene.id);
            return summary?.published_revision ? <SceneLiveControls key={`live-${shownScene.id}`} game={game} scene={summary} characters={markers.map((m) => ({ tokenId: m.tokenId, name: m.name }))} run={run} /> : null;
          })()}
          <section aria-label="Scene loot">
            <h3 className="text-xs font-bold text-marble-300">Loot</h3>
            <GmLootRolls key={`loot-${shownScene.id}`} rolls={(game.gmState?.lootRolls ?? []).filter((r) => r.sceneId === shownScene.id)} staged={game.gmState?.arsenal?.staged ?? []} players={markers.map((m) => ({ id: m.tokenId, name: m.name }))} run={run} sceneId={shownScene.id} />
          </section>
          {status}
        </div>
      ) : null,
  };

  const gmEncounter = shownScene && game.gmState?.sceneEncounters?.[shownScene.id]?.status === 'active' ? game.gmState.sceneEncounters[shownScene.id] : null;
  const gmEnemies = shownScene ? (game.gmState?.sceneEnemies?.[shownScene.id] ?? []) : [];
  // APEX 2.9 – every creature as the 3D kit sees it (for the pictures in the turn order, whatever the vision mode)
  const initiativeFigures: SceneFigure[] = gmEnemies.map((e) => {
    const seen = snapshot?.figures?.find((f) => f.kind === 'enemy' && f.id === e.id);
    if (seen) return seen;
    const block = findBlock(enemyLibrary, e.templateId);
    const t = `${block?.type ?? ''} ${block?.name ?? e.name}`;
    const build = /undead/i.test(t) ? 'undead' : e.flyFt ? 'flyer' : /spider|insect|vermin/i.test(t) ? 'spider' : /beast|monstrosity/i.test(t) ? 'beast' : 'humanoid';
    return { id: e.id, kind: 'enemy', name: e.name, color: e.color, icon: e.icon, x: e.x, y: e.y, condition: 'healthy', ...(e.elite ? { elite: true } : {}), ...(block ? { size: block.size, build, ...(e.look ?? block.look ? { look: e.look ?? block.look } : { breed: `${block.name} ${block.type}`.slice(0, 60), ...(block.creature ? { creature: block.creature } : {}) }) } : {}), ...((e.sex ?? block?.sex) ? { sex: e.sex ?? block?.sex } : {}), ...(e.seed ? { seed: e.seed } : {}) } as SceneFigure;
  });
  const refOf = (id: string): FigureRef | null => {
    const f = (snapshot?.figures ?? []).find((x) => (x.kind === 'pc' ? x.tokenId === id : x.id === id));
    return f ? (f.kind === 'pc' ? { kind: 'pc', id: f.tokenId! } : { kind: 'npc', id: f.id }) : markers.some((m) => m.tokenId === id) ? { kind: 'pc', id } : null;
  };
  function figureClick(id: string) {
    const ref = refOf(id);
    if (!ref) return;
    if (battleMode === 'attack' && selected && refKey(ref) !== refKey(selected)) {
      setBattleMode(null);
      sceneTurn({ action: 'strike', attacker: toSide(selected), target: toSide(ref), ...(selected.kind === 'npc' ? { attackIndex: npcAttack } : {}) });
      return;
    }
    setSelected(ref);
    setBattleMode(null);
    if (ref.kind === 'npc') setSelectedEnemy(ref.id);
  }
  function battleMove(x: number, y: number, alt?: number) {
    if (!selected) return;
    setBattleMode(null);
    const npc = selected.kind === 'npc' ? gmEnemies.find((e) => e.id === selected.id) : undefined;
    if (selected.kind === 'npc') sceneTurn({ action: 'enemyMove', id: selected.id, x, y, ...(snapshot?.scene?.map ? altFor(snapshot.scene.map, x, y, alt, !!npc?.flyFt) : {}) });
    else moveCharacter(selected.id, x, y, 'move');
  }

  const turnKey = gmEncounter ? `${gmEncounter.id}:${gmEncounter.turnSerial ?? 0}` : '';
  // APEX 3.6 – things on the map: with a character selected it acts by the rules; with nothing in hand the GM's own hand does it at once
  const withThings = (base: SceneInteraction): SceneInteraction => {
    const map = shownScene?.map; if (!snapshot || !map?.hex || shownScene?.category !== 'battle' || pcReady || areaMode !== null || placeMode || enemyMode || battleMode) return base;
    const pc = selected?.kind === 'pc' ? (snapshot.figures ?? []).find((f) => f.kind === 'pc' && f.tokenId === selected.id) : undefined; if (selected?.kind === 'npc') return base;
    const thingsAt = (k: string) => thingMenu({ map, from: pc ?? null, busy: (h) => (snapshot.figures ?? []).some((f) => f.condition !== 'down' && hexKey(hexAt(map, f)) === h), act: (deed, hex) => void sceneTurn({ action: 'thing', storey, deed, hex, ...(pc ? { tokenId: pc.tokenId } : {}) }), ...(pc ? { walk: (x: number, y: number) => void moveCharacterP(pc.tokenId!, x, y) } : {}) }, k);
    const menuOf = (k: string) => { const extra = goodieMenu({ map, goodies: snapshot.goodies, key: k, from: pc ?? null, tokenId: pc?.tokenId, gm: true, act: (input) => void sceneTurn(input), ...(pc ? { walk: (x: number, y: number) => moveCharacterP(pc.tokenId!, x, y) } : {}) }), rest = thingsAt(k); return extra.length ? [...extra, ...(rest ?? [])] : rest; };
    const reset = Object.keys(game.gmState?.sceneThings?.[shownScene.id]?.was ?? {}).length ? [{ icon: '↺', label: 'Put the whole map back as it was', run: () => void sceneTurn({ action: 'thingsReset' }) }] : [];
    return { ...base, menuAt: (k, p) => { const m = p.alt ? null : menuOf(k); return m ? pc ? withWay(m, base.intentAt?.(k) ?? null, () => base.onHexContext?.(k, p)) : [...m, ...reset] : base.menuAt?.(k, p) ?? null; },
      intentAt: (k, aim) => { const m = aim ? null : menuOf(k); return m ? { icon: '✋', label: `${tileLookup(map)(k)?.label ?? 'Thing'}: right-click`, tone: 'menu' } : base.intentAt?.(k, aim) ?? null; } };
  };
  const battle = (() => {
    const none = { reach: null as number | null, interaction: {} as SceneInteraction };
    const map = shownScene?.map;
    if (!snapshot || !map?.hex || shownScene?.category !== 'battle' || !selected) return none;
    const fig = (snapshot.figures ?? []).find((f) => (selected.kind === 'pc' ? f.kind === 'pc' && f.tokenId === selected.id : f.kind === 'enemy' && f.id === selected.id));
    if (!fig) return none;
    const actor = refKey(selected);
    const active = !gmEncounter || isActiveActor(gmEncounter, actor);
    if (selected.kind === 'pc') {
      // the GM acts for the character exactly like its player (reach, ready bar, right-click rules)
      const mv = snapshot.pcMovement?.[selected.id];
      const free = !gmEncounter;
      const left = mv ? Math.max(0, mv.allowance - mv.spent) : null;
      const interaction = pcInteraction({
        snapshot, encounter: gmEncounter, tokenId: selected.id, name: fig.name, sheet: pcSheet, attacks: pcAttacksNow, acting: active, canMove: !!mv?.canMove && (free || (left ?? 0) > 0), remaining: free ? null : left,
        standard: loadStandard(selected.id), ready: pcReady, setReady: setPcReady, setSpellTargets: setPcTargets,
        act: async (input) => (await sceneTurnP(input)).ok, move: (x, y, alt, way) => moveCharacterP(selected.id, x, y, alt, way),
        openTargetMenu: (id) => setPcMenu(id), notify: setNotice,
        focusKey: gmEncounter && active ? `${turnKey}:${actor}` : null,
        dash: dashOptions(gmEncounter, actor, mv, pcSheet, active),
      });
      return { reach: active && !free && left !== null ? left : null, interaction };
    }
    const npc = selected.kind === 'npc' ? gmEnemies.find((e) => e.id === selected.id) : undefined;
    const b = budgetOf(gmEncounter, actor);
    const left = npc && gmEncounter ? Math.max(0, speedWith((fig.effects ?? []).map((x) => ({ mods: x.mods ?? {} })), npc.speedFt) * (b.dash ? 2 : 1) - (b.moved ?? 0)) : null;
    const attack = npc ? npcAttacks(npc)[npcAttack] : undefined;
    const range = attack ? (attack.kind === 'melee' ? attack.reachFt : attack.rangeFt ?? attack.reachFt) : null;
    const area = npc && areaMode !== null ? (() => { const s = aimedSpell(npc, areaMode); return s ? { name: s.name, shape: s.shape ?? 'sphere', sizeFt: s.sizeFt ?? 5, rangeFt: s.fromSelf ? 0 : s.rangeFt, fromSelf: s.fromSelf } : npc.areas?.[areaMode]; })() : undefined;
    // APEX 2.5 – the same pointer hints, path colours and Dash choice as for characters
    const baseSpeed = npc ? speedWith((fig.effects ?? []).map((x) => ({ mods: x.mods ?? {} })), npc.speedFt) : 0;
    const npcDash = npc && gmEncounter && active && !b.dash && !b.action ? { action: true, bonus: false, speedFt: baseSpeed } : null;
    const figAtHex = (k: string) => (snapshot.figures ?? []).find((f) => f !== fig && f.condition !== 'down' && hexKey(hexAt(map, f)) === k);
    const npcMove = (x: number, y: number, alt?: number) => battleMove(x, y, alt);
    const npcDashThen = (_bonus: boolean, x: number, y: number) => { void sceneTurnP({ action: 'standard', actor: { kind: 'npc', id: npc!.id }, act: 'dash' }).then((r) => { if (r.ok) battleMove(x, y); }); };
    const npcMode: MoveMode = { ...((fig.alt ?? 0) > 0 && npc?.flyFt ? { fly: true } : { athletics: true }), ...(npc?.climbFt ? { climb: true } : {}) };
    const interaction: SceneInteraction = {
      moveMode: npcMode,
      pathDash: npcDash ? npcDash.speedFt : 0,
      intentAt: (k, aimFt = 0) => {
        if (!active || !npc) return null;
        const tf = figAtHex(k);
        if (area) return { icon: '✨', label: `${area.name} here`, tone: 'spell' };
        if (tf) {
          const foe = (tf.kind === 'pc' || tf.side === 'ally') !== (npc.side === 'ally');
          if (!foe || !attack) return null;
          const dist = distance(hexAt(map, fig), hexAt(map, tf)) * 5;
          const e = previewEdge(snapshot, { actor, x: fig.x, y: fig.y, party: npc.side === 'ally' }, tf, { melee: attack.kind === 'melee', ...(attack.kind !== 'melee' && attack.rangeFt ? { rangeFt: attack.rangeFt } : {}) });
          const edge = e.edge ? { edge: e.edge, note: e.reasons.join(', ') } : {};
          if (attack.kind !== 'melee') return dist <= (attack.longRangeFt ?? attack.rangeFt ?? attack.reachFt) ? { icon: attack.kind === 'spell' ? '✨' : '🏹', label: `${attack.name} → ${tf.name}`, tone: attack.kind === 'spell' ? 'spell' : 'attack', ...edge } : { icon: '⛔', label: `${tf.name} is out of range (${dist} ft)`, tone: 'bad' };
          return dist <= attack.reachFt ? { icon: '🗡️', label: `${attack.name} → ${tf.name}`, tone: 'attack', ...edge } : { icon: '👣🗡️', label: `Walk up and ${attack.name} → ${tf.name}`, tone: 'attack' };
        }
        const tile = tileLookup(map)(k), top = climbFt(tile?.id), way = modeFor(npcMode, k, tile?.id, aimFt, { key: hexKey(hexAt(map, fig)), alt: fig.alt ?? 0 });
        const r0 = hexMovementCost(map, fig, hexCentre(map, parseKey(k)), way.mode), r = r0.ok ? { ...r0, cost: r0.cost + way.extraFt } : r0;
        if (!r.ok && top && !npcMode.fly && !aimFt) return { icon: '🧗', label: `${tile!.label}: Shift + mouse wheel to climb it (up to ${top} ft)`, tone: 'menu' };
        if (!r.ok) return { icon: '⛔', label: 'No way there', tone: 'bad' };
        const checks = pathChecks(map, r.path, hexAt(map, fig), way.mode);
        if (typeof checks === 'string') return { icon: '⛔', label: checks, tone: 'bad' };
        const told = wayText(checks, npcMode.fly || npcMode.climb ? [] : pathDrops(map, r.path, hexAt(map, fig)), npc.abilities ? Math.floor((npc.abilities.str - 10) / 2) : 0);
        if (left === null || r.cost <= left + 1e-9) return { icon: checks.length ? CHECK_ICON[checks.at(-1)!.kind] : '👣', label: `Move ${r.cost} ft${told ? ` – ${told}` : ''}`, tone: 'move' };
        if (npcDash && r.cost <= left + npcDash.speedFt + 1e-9) return { icon: '💨', label: `${r.cost} ft – needs a Dash (right-click to choose)`, tone: 'dash' };
        return { icon: '👣', label: `${r.cost} ft – too far: as far as possible`, tone: 'bad' };
      },
      menuAt: (k, p) => {
        if (!active || !npc || area || left === null || figAtHex(k)) return null;
        const r = hexMovementCost(map, fig, p, npcMode);
        if (!r.ok || r.cost <= left + 1e-9) return null;
        return moveMenu(r.steps, r.cost, left, npcDash, (x, y) => npcMove(x, y, p.alt), npcDashThen, p);
      },
      reachFrom: fig,
      pathFrom: active && !area ? fig : null,
      pathBudget: left,
      lineFrom: active && !area && range && range > 10 ? fig : null,
      lineRangeFt: range,
      sightFrom: active && !area ? fig : null,
      sightSide: npc?.side === 'ally' ? 'hostile' : 'party',
      areaAt: active && area ? (pt) => areaHexes(map, fig, pt, { shape: area.shape, sizeFt: area.sizeFt }) : null,
      focus: gmEncounter && active ? { key: `${turnKey}:${actor}`, x: fig.x, y: fig.y } : null,
      onHexContext: (_k, p) => {
        if (!active) return setNotice(`It is not ${fig.name}'s turn – only the creature whose turn it is acts.`);
        if (area && npc && areaMode !== null) { setAreaMode(null); const s = aimedSpell(npc, areaMode); return sceneTurn(s ? { action: 'npcCast', id: npc.id, spell: s.id, point: p } : { action: 'npcArea', id: npc.id, area: areaMode, point: p }); }
        battleMove(p.x, p.y, (p as { alt?: number }).alt);
      },
      onTokenContext: (id) => {
        const ref = refOf(id);
        if (!ref || refKey(ref) === actor) return;
        if (!active) return setNotice(`It is not ${fig.name}'s turn.`);
        const strike = () => sceneTurn({ action: 'strike', attacker: toSide(selected), target: toSide(ref), attackIndex: npcAttack, ...(gmAdv ? { adv: gmAdv } : {}) });
        const tf = (snapshot.figures ?? []).find((f) => (ref.kind === 'pc' ? f.tokenId === ref.id : f.id === ref.id));
        if (!tf || !attack) return strike();
        // out of melee reach: walk into reach first (within the movement left), then attack
        const dist = distance(hexAt(map, fig), hexAt(map, tf)) * 5;
        if (attack.kind !== 'melee' || dist <= attack.reachFt) return strike();
        const occupied = new Set((snapshot.figures ?? []).filter((f) => f !== fig && f.condition !== 'down').map((f) => hexKey(hexAt(map, f))));
        const spot = approachHex(map, fig, tf, attack.reachFt, occupied, left);
        if (!spot) return setNotice(`${tf.name} cannot be reached with ${fig.name}'s movement left.`);
        void sceneTurnP({ action: 'enemyMove', id: npc!.id, x: spot.x, y: spot.y }).then((r) => { if (r.ok && !/ stops /.test(r.message ?? '')) strike(); });
      },
    };
    return { reach: active && left !== null ? left : null, interaction };
  })();

  const renderMap = (arena: ReactNode) => {
    const banner = previewing ? (
      <div className="game-map-banner" role="status">
        Preview of <strong>{listName(state.selected)}</strong> – not the current scene. Use “Switch Scene” to go live.
      </div>
    ) : null;
    if (shown === ARENA_ID)
      return (
        <>
          {banner}
          {arena}
        </>
      );
    return (
      <div className="game-map" aria-label="Campaign map">
        {banner}
        {shownScene && snapshot ? (
          shownScene.category === 'battle' && shownScene.map.hex ? (
            // APEX 1.9: the map in the centre, turn order over its top, the selected character's action bar over its
            // bottom, the GM tools docked to the side of the GM's choice
            <BattleLayout label={shownScene.name} alert={(snapshot.reactions ?? []).length + (snapshot.undo ?? []).filter((u) => u.asked).length + (snapshot.extend ? 1 : 0)}
              corner={<VisionChip snapshot={snapshot} view={view} setView={setView} selected={selected} busy={busy} act={sceneTurn} aiOn={aiOn} />}
              floors={snapshot.floor && (() => { const st = selected && snapshot.floor.stairs?.[`${selected.kind}-${selected.id}`], fig = selected && (snapshot.figures ?? []).find((f) => (f.kind === 'pc' ? f.tokenId : f.id) === selected.id); return <FloorChip now={snapshot.floor.now} of={snapshot.floor.of} whole={floorWish < 0} see={setStorey} busy={busy} {...(st && fig ? { who: fig.name } : {})} {...(st && fig && st.now === snapshot.floor.now ? { up: st.up, down: st.down, go: (n: number) => { if (fig.kind === 'pc') moveCharacter(fig.tokenId!, fig.x, fig.y, 'move', n); else sceneTurn({ action: 'enemyMove', id: fig.id, x: fig.x, y: fig.y, storey: n }); setStorey(n); } } : {})} />; })()}
              top={gmEncounter && <InitiativeBar encounter={gmEncounter} tokens={game.view.tokens} myTokenId={null} figures={initiativeFigures} tone={sceneTone(shownScene?.map?.palette)} onSelect={(p: { id: string; tokenId?: string }) => setSelected(p.tokenId ? { kind: 'pc', id: p.tokenId } : { kind: 'npc', id: p.id.replace(/^npc-/, '') })} elites={new Set(gmEnemies.filter((e) => e.elite).map((e) => `npc-${e.id}`))} />}
              map={<><SceneSurface
                merchantHere={game.view.merchants} graves={game.view.graves?.flatMap((g) => (g.hex ? [g.hex] : []))}
              cutOpen={floorWish >= 0}
              compact
              snapshot={snapshot}
              tokenLabels={markers}
              tokenViews={game.view.tokens}
              turnIds={gmEncounter ? activeActors(gmEncounter).map((a) => a.slice(a.indexOf('-') + 1)) : undefined}
              gm
              selectedId={selected?.id ?? null}
              onDestination={spotPick ? (x, y) => { const q = spotPick; setSpotPick(null); q.done({ x, y }); } : enemyMode ? enemyClick : placeMode ? placeToken : battleMode === 'move' && selected ? battleMove : undefined}
              onFigureClick={figureClick}
              targets={battleMode === 'attack' ? (snapshot.figures ?? []).map((f) => (f.kind === 'pc' ? f.tokenId! : f.id)).filter((id) => id !== selected?.id) : selectedEnemy ? [selectedEnemy] : undefined}
              reachBudget={battle.reach}
              interaction={{ ...withThings(battle.interaction), ...(shownScene.map.hex ? { outside: () => [{ icon: '🗺', label: 'Let the map grow', run: () => void sceneTurn({ action: 'extendDecide', accept: true }) }] } : {}) }}
            />
              {game.gmState && <FoeSheets key={shownScene.id} state={game.gmState} enemies={gmEnemies} selected={selected?.kind === 'npc' ? selected.id : null} startOpen={!!watching} />}
              {!/^Obelisk · /.test(shownScene.name) && <GmMercy danger={danger} dying={snapshot.dying ?? {}} spared={snapshot.mercy ?? []} names={(id) => game.view.tokens.find((t) => t.id === id)?.name ?? 'A hero'} busy={busy} act={(input) => { setDanger(null); sceneTurn(input); }} />}
              {snapshot.dying && <div className="fallen-corner"><FallenFriends gm dying={snapshot.dying} names={(id) => game.view.tokens.find((t) => t.id === id)?.name ?? 'A hero'} canAct={!busy} act={sceneTurn} /></div>}</>}
              dock={(bar) => <>
                {snapshot.extend && <div role="alertdialog" aria-label="Extend the map" className="reaction-ask flex flex-wrap items-center gap-2 rounded-lg border border-gold-400/80 px-2 py-1.5 text-xs text-gold-100" data-testid="extend-ask">
                  <span className="flex-1">🗺 <b>{snapshot.extend.name}</b> wants to walk off the map. Let the land go on?</span>
                  <button type="button" className="btn btn-gold px-2 py-0.5" disabled={busy} onClick={() => sceneTurn({ action: 'extendDecide', accept: true })} data-testid="extend-yes">Extend the map</button>
                  <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => sceneTurn({ action: 'extendDecide', accept: false })}>No</button>
                </div>}
                <UndoPanel records={snapshot.undo ?? []} busy={busy} decide={(id, accept) => sceneTurn({ action: 'undoDecide', id, accept })} />
                <SpawnMarkers sceneId={shownScene.id} markers={shownScene.map.nodes.filter((n) => n.kind === 'enemies')} busy={busy} onSpawned={(m) => { setNotice(m); }} />
                <EncounterPanel sceneId={shownScene.id} partySizeDefault={Object.keys(snapshot.pcMovement ?? {}).length} library={[]} busy={busy} onPlaced={(m) => { setNotice(m); }} />
                {selected?.kind === 'npc' && (() => { const npc = gmEnemies.find((e) => e.id === selected.id); return npc ? <NpcBar key={npc.id} readied={game.gmState?.sceneReadied?.[shownScene.id]?.[`npc-${npc.id}`]} target={bar} snapshot={snapshot} encounter={gmEncounter} npc={npc} busy={busy} act={sceneTurn} aiOn={aiOn} library={enemyLibrary} attack={npcAttack} setAttack={setNpcAttack} areaMode={areaMode} setAreaMode={setAreaMode} onTarget={(id) => battle.interaction.onTokenContext?.(id)} /> : null; })()}
                {shownScene.category === 'battle' && shownScene.map.hex && (
              <BattleCommand snapshot={snapshot} encounter={gmEncounter} enemies={gmEnemies} view={view} setView={setView} selected={selected} setSelected={(r) => (setSelected(r), setAreaMode(null), setNpcAttack(0))} mode={battleMode} setMode={setBattleMode} busy={busy} act={sceneTurn} aiOn={aiOn} adv={gmAdv} setAdv={setGmAdv} />
            )}
                {shownScene.category === 'battle' && selected?.kind === 'pc' && (() => {
              const fig = (snapshot.figures ?? []).find((f) => f.kind === 'pc' && f.tokenId === selected.id);
              const mv = snapshot.pcMovement?.[selected.id];
              const pcReadied = game.gmState?.sceneReadied?.[shownScene.id]?.[`pc-${selected.id}`];
              const pcSnapshot = { ...snapshot, reactions: [], self: { [selected.id]: { effects: fig?.effects ?? [], concentration: fig?.concentration, ...(pcReadied ? { readied: { ...pcReadied, label: pcReadied.label ?? 'attack', when: pcReadied.when ?? 'custom' } } : {}) } } };
              return (
                <div data-testid="gm-pc-panel">
                  <p className="px-1 text-[11px] text-marble-400">Acting for <b className="text-gold-200">{fig?.name ?? 'character'}</b> – same panel as the player; right-click on the map like the player.</p>
                  <PlayerCombat pickSpot={(done) => { setSpotPick({ done }); setNotice('Click the hex to go to.'); }} snapshot={pcSnapshot} encounter={gmEncounter} token={game.view.tokens.find((t) => t.id === selected.id)?.details} tokenId={selected.id} sheet={pcSheet} attacks={pcAttacksNow} myTurn={!!gmEncounter && isActiveActor(gmEncounter, `pc-${selected.id}`)} free={!gmEncounter} pending={busy} act={(input) => void sceneTurnP(input)} target={pcMenu} setTarget={setPcMenu} ready={pcReady} setReady={setPcReady} spellTargets={pcTargets} setSpellTargets={setPcTargets} movement={mv && mv.mode === 'turn' ? { allowance: mv.allowance, spent: mv.spent, dashed: mv.dashed } : null} onTargetFigure={(id) => battle.interaction.onTokenContext?.(id)} barTarget={bar} onEndTurn={gmEncounter ? () => void sceneTurnP({ action: 'endTurn', encounterId: gmEncounter.id, turnSerial: gmEncounter.turnSerial ?? 0, actor: `pc-${selected.id}` }) : undefined} />
                </div>
              );
            })()}
              </>} />
          ) : (
          <>
            {gmEncounter && <InitiativeBar encounter={gmEncounter} tokens={game.view.tokens} myTokenId={null} figures={initiativeFigures} tone={sceneTone(shownScene?.map?.palette)} onSelect={(p: { id: string; tokenId?: string }) => setSelected(p.tokenId ? { kind: 'pc', id: p.tokenId } : { kind: 'npc', id: p.id.replace(/^npc-/, '') })} elites={new Set(gmEnemies.filter((e) => e.elite).map((e) => `npc-${e.id}`))} />}
            <SceneSurface
              merchantHere={game.view.merchants} graves={game.view.graves?.flatMap((g) => (g.hex ? [g.hex] : []))}
              snapshot={snapshot}
              tokenLabels={markers}
              tokenViews={game.view.tokens}
              turnIds={gmEncounter ? activeActors(gmEncounter).map((a) => a.slice(a.indexOf('-') + 1)) : undefined}
              gm
              selectedId={selected?.id ?? null}
              onDestination={spotPick ? (x, y) => { const q = spotPick; setSpotPick(null); q.done({ x, y }); } : enemyMode ? enemyClick : placeMode ? placeToken : battleMode === 'move' && selected ? battleMove : undefined}
              onFigureClick={figureClick}
              targets={battleMode === 'attack' ? (snapshot.figures ?? []).map((f) => (f.kind === 'pc' ? f.tokenId! : f.id)).filter((id) => id !== selected?.id) : selectedEnemy ? [selectedEnemy] : undefined}
              reachBudget={battle.reach}
              interaction={withThings(battle.interaction)}
            />
          </>
          )
        ) : mapError ? (
          <p role="alert" className="p-6 text-sm text-red-300">
            {mapError}
          </p>
        ) : (
          <p role="status" className="p-6 text-sm text-marble-400">
            Loading map…
          </p>
        )}
      </div>
    );
  };

  const live: LiveScene | null = shownScene && snapshot && shownScene.category === 'battle' && shownScene.map.hex ? {
    id: shownScene.id, name: shownScene.name, busy, notice, error,
    creatures: enemies.map((e) => ({ id: e.id, name: e.name, hp: e.hp, maxHp: e.maxHp, side: e.side, defeated: e.defeated, templateId: e.templateId })),
    render: (onHex, sel, onFigure) => <SceneSurface compact snapshot={snapshot} tokenLabels={markers} tokenViews={game.view.tokens} gm selectedId={sel} onDestination={onHex} onFigureClick={onFigure ? (id) => onFigure(id) : undefined} />,
    place: (templateId, x, y, side) => sceneTurn({ action: 'enemyAdd', templateId, x, y, side, storey }),
    placeGroup: (groupId, x, y, side) => sceneTurn({ action: 'encounter', op: 'placeGroup', groupId, x, y, side, storey }),
    remove: (id) => sceneTurn({ action: 'enemyRemove', id }),
  } : null;
  return { enabled: true, arenaShown: shown === ARENA_ID, zoomable: shown !== ARENA_ID && !shownScene?.map.hex, widgets: [scenesWidget, playersWidget, toolsWidget], renderMap, live, shownId: snapshot ? shown : null, watch: (id: string) => dispatch({ type: 'select', id }) };
}
