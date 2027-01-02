import { useClassLook } from './components/useClassLook';
import { play, setPlace, unlockSound, type Sfx } from './audio/sound';
import { weatherMix, hourOf } from './game/worldTime';
import { perf } from './state/prefs';
import { GroupsContext } from './components/groupsContext';
import { bestiary, BUILTIN_BESTIARY } from './game/bestiary';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chronicle } from './components/ActivityLog';
import { LegendContent } from './components/map/Legend';
import { ArenaTab, SitesList, TeamsTab } from './components/GmPanel';
import { LevelBanner } from './components/PartyLevel';
import { FallenAlert, RestVote } from './components/Rest';
import { SleepCard } from './components/Sleep';
import { CharacterSummary, PartyHealth } from './components/PartyWidgets';
import { VitalsPanel } from './components/ResourceOrbs';
import { WidgetTabs } from './workspace/WidgetTabs';
import { Workspace, type WidgetDef } from './workspace/Workspace';
import { defaultLayout, layoutKey } from './workspace/layout';
import { AnnouncementsPanel, EventsPanel, GmEventModal } from './components/GmEvents';
import { AnnouncementHistory, AnnouncementOverlay } from './components/AnnouncementOverlay';
import { Header } from './components/Header';
import { IntelPanel } from './components/IntelPanel';
import { PartyPanel } from './components/PartyPanel';
import { SelectionPanel } from './components/SelectionPanel';
import { ArenaMap, type MapHandle } from './components/map/ArenaMap';
import type { Command } from './game/commands';
import { hexKey, type HexKey } from './game/hex';
import { explainReach, viewFullReach, viewReach } from './game/viewRules';
import { visibleFrom, type Fog } from './game/visibility';
import type { GameApi } from './state/gameApi';
import { beginAction, commandLabel, endAction, noteDone, noteError, noteInfo } from './state/actionFeed';
import { ActionFeed } from './components/ActionFeed';
import { FoundQuills } from './components/Quills';
import { phaseName } from './game/text';
import { GmHandOut, GmHideouts } from './components/GmTable';
import { PlayersPanel } from './components/PlayersPanel';
import { LootRollDock } from './components/LootRolls';
import { Backpack } from './components/Backpack';
import { FeedbackInbox } from './components/Feedback';
import { WorldPanel } from './components/WorldPanel';
import { useGameDirector } from './components/CampaignMapDirector';
import { MapStage } from './components/map/MapStage';
import { PlayerJournal } from './components/PlayerJournal';
import { TradeWindow } from './components/TradeWindow';
import { PlayerScene } from './components/PlayerScene';
import { useScenePassage, Vortex } from './components/Vortex';
import { ObeliskAlerts, ObeliskGm, ObeliskPanel, ObeliskRunner, useObelisk } from './components/Obelisk';
import { JournalScreen } from './components/JournalScreen';
import { PlayerWindows, type PlayerWindow } from './components/PlayerWindows';
import { DropWatcher } from './components/ItemReveal';
import { DowntimeGm, DowntimePlayer } from './components/Downtime';
import { DEFAULT_THEME, applyTheme, normaliseTheme, saveTheme } from './ui/theme';
// APEX 2.1 – performance: pages that are not on the map screen load on first use (smaller start bundle)
const ArsenalPanel = lazy(() => import('./components/ArsenalPanel').then((m) => ({ default: m.ArsenalPanel })));
const EnemyLibrary = lazy(() => import('./components/EnemyLibrary').then((m) => ({ default: m.EnemyLibrary })));
const SceneDirector = lazy(() => import('./components/SceneDirector').then((m) => ({ default: m.SceneDirector })));
const RulesScreen = lazy(() => import('./components/RulesScreen').then((m) => ({ default: m.RulesScreen })));
const HallOfHeroes = lazy(() => import('./components/HallOfHeroes').then((m) => ({ default: m.HallOfHeroes })));
const CharacterPanel = lazy(() => import('./components/CharacterPanel').then((m) => ({ default: m.CharacterPanel })));

type View = 'map' | 'scenes' | 'enemies' | 'character' | 'spells' | 'inventory' | 'journal' | 'merchant' | 'arsenal' | 'feedback' | 'obelisk' | 'rules' | 'hall';


/** APEX 2.10 – the sound of a successful command (gear, items, trade). */
/** One sees that it happened – no message for it (APEX 4.1). */
const FOLEY: Partial<Record<string, Sfx>> = { equipItem: 'equip', unequipSlot: 'equip', setWeaponSet: 'equip', setWeaponGrip: 'equip', setFigureGear: 'equip', invMoveItem: 'drop', invRemoveItem: 'drop', invSplitStack: 'drop', invMergeStack: 'drop', merchantBuy: 'coins', merchantSell: 'coins', lootRollChoose: 'coins', lootRollClaimExpired: 'coins' };

export default function App({ game, onChangeHero }: { game: GameApi; /** APEX 4.3 – back to the choice of heroes (players) */ onChangeHero?: () => void }) {
  const { view, gmState, dispatch } = game;
  const state = gmState;
  const isGm = view.role === 'gm' && !!gmState;

  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [selectedHex, setSelectedHex] = useState<HexKey | null>(null);
  const [placeMode, setPlaceMode] = useState(false);
  const [showPartyFog, setShowPartyFog] = useState(false);
  const [screen, setScreen] = useState<View>('map');
  const [gmCharacter, setGmCharacter] = useState<string | null>(null);
  const mapRef = useRef<MapHandle>(null);

  const notify = useCallback((text: string, kind: 'error' | 'info' | 'done' = 'error') => (kind === 'error' ? noteError(text) : kind === 'done' ? noteDone() : noteInfo('', text)), []);
  // APEX 2.11 – the Obelisk: the player's status follows the game view (a trial changes the scene and the state)
  // APEX 3.0: only a change of scene (a trial begins or ends) or the open tab asks again – not every action of everybody
  const obelisk = useObelisk(!!game.online && view.role !== 'gm', screen === 'obelisk' ? view : `${game.scene?.scene?.id ?? game.scene?.kind}|${JSON.stringify(view.trial ?? null)}`);
  // APEX 3.4 – backpack, chest and Obelisk as windows over the map
  const [playerWindow, setPlayerWindow] = useState<PlayerWindow>(null), [stall, setStall] = useState<string | undefined>(undefined), [errand, setErrand] = useState<{ what: string; n: number } | null>(null);
  const sendTo = (what: string) => { setScreen('map'); setErrand({ what, n: Date.now() }); };
  const [resultOpen, setResultOpen] = useState(false);
  const openObelisk = useCallback(() => setScreen('obelisk'), []);
  // APEX 2.13 – the campaign's colours and fonts (set by the GM) for everybody; remembered for the title page
  useClassLook(game, isGm ? null : view.tokens.find((t) => t.id === view.viewerId)); // APEX 3.7 – players see the world of their class
  const themeKey = JSON.stringify(view.uiTheme ?? null);
  useEffect(() => { const t = normaliseTheme(view.uiTheme ?? DEFAULT_THEME); applyTheme(t); saveTheme(t); }, [themeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // APEX 2.9 – sound: allowed after the first click or key; the music follows the situation (battle, map, menus)
  useEffect(() => {
    const f = () => unlockSound();
    window.addEventListener('pointerdown', f, { once: true });
    window.addEventListener('keydown', f, { once: true });
    return () => { window.removeEventListener('pointerdown', f); window.removeEventListener('keydown', f); };
  }, []);
  const inBattle = view.sceneEncounter?.status === 'active' || Object.values(gmState?.sceneEncounters ?? {}).some((e) => e?.status === 'active');
  useEffect(() => { perf.live = game.online ? (['connected', 'syncing', 'pending'].includes(game.online.connection) ? game.online.realtimeLive ? 'live' : 'connected, without live updates' : game.online.connection) : 'on this device'; }, [game.online?.connection, game.online?.realtimeLive]); // eslint-disable-line react-hooks/exhaustive-deps
  // APEX 4.10 – music and nature follow the place: the land, its weather, the hour, a fight, a guardian. Windows over the map change nothing.
  const sc = game.scene, lie = sc?.lie, clk = sc?.clock, hour = clk?.world && clk.followTime !== false ? hourOf(clk.world.now) : clk?.phase === 'night' || clk?.lighting === 'dark' ? 0 : 12, mix = weatherMix(clk?.weather, clk?.weatherFx);
  const foes = (sc?.figures ?? []).some((f) => f.kind === 'enemy' && f.side !== 'ally' && f.condition !== 'down'), guardian = view.trial?.run?.boss?.fighting ? view.trial.run.boss.name : null;
  useEffect(() => {
    if (!lie) { setPlace({ where: 'menu' }); return; }
    setPlace({ where: sc?.home || lie.inside === 'inn' ? 'home' : 'land', land: lie.inside === 'hall' ? 'cave' : lie.land, night: hour < 5.6 || hour > 20, weather: { rain: mix.rain, snow: mix.snow, fog: mix.fog, dark: mix.sky === 'dark' }, fight: inBattle && foes, boss: guardian, water: lie.water, fire: lie.fire, seed: [...`${sc?.scene?.id ?? ''}${inBattle ? view.sceneEncounter?.id ?? '' : ''}`].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) });
  }, [sc?.scene?.id, sc?.home, lie, Math.round(hour), mix.rain, mix.snow, mix.fog, mix.sky, inBattle, foes, guardian]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = useCallback(
    async (cmd: Command) => {
      // APEX 3.0: shown the moment it is clicked, then confirmed (or refused) by the server
      const note = beginAction(commandLabel(cmd.type));
      const res = await dispatch(cmd);
      endAction(note, res.ok, res.ok ? undefined : res.error ?? 'The action failed.');
      // APEX 2.10: a little Foley for what the hands do (recorded sounds, see audio/sound.ts)
      if (res.ok) { const sfx = FOLEY[cmd.type]; if (sfx) play(sfx); }
      return res;
    },
    [dispatch],
  );

  // Clear the selection if the character no longer exists in the current view.
  const selectedToken = view.tokens.find((t) => t.id === selectedTokenId) ?? null;
  useEffect(() => {
    if (selectedTokenId && !selectedToken) setSelectedTokenId(null);
    if (!isGm) setPlaceMode(false);
  }, [selectedTokenId, selectedToken, isGm]);

  // A different world (reset / new world / restore): clear selections that referred to the old map.
  useEffect(() => {
    setSelectedHex(null);
    setPlaceMode(false);
  }, [view.worldId]);

  // When switching to a player perspective, select the own character.
  useEffect(() => {
    if (!isGm && view.viewerId) {
      setSelectedTokenId(view.viewerId);
      setSelectedHex(null);
    }
  }, [isGm, view.viewerId]);

  const canMove =
    !!selectedToken &&
    (isGm || (!!selectedToken.details && !!view.viewerId && (selectedToken.id === view.viewerId || selectedToken.details.controllers.includes(view.viewerId))));

  const reach = useMemo(() => (canMove && selectedToken && !placeMode ? viewReach(view, selectedToken) : null), [canMove, selectedToken, view, placeMode]);
  const fullReach = useMemo(() => (canMove && selectedToken ? viewFullReach(view, selectedToken) : null), [canMove, selectedToken, view]);
  const explain = useCallback(
    (key: HexKey) => (canMove && selectedToken && fullReach ? explainReach(view, selectedToken, key, fullReach) : null),
    [canMove, selectedToken, fullReach, view],
  );

  const onHexClick = async (key: HexKey) => {
    if (game.pending.includes('move') || game.pending.includes('world')) return;
    if (placeMode && selectedToken && isGm) {
      const [q, r] = key.split(',').map(Number);
      if ((await run({ type: 'place', tokenId: selectedToken.id, to: { q, r } })).ok) setPlaceMode(false);
      return;
    }
    if (canMove && selectedToken && key !== hexKey(selectedToken.pos)) {
      if (reach?.has(key)) {
        const [q, r] = key.split(',').map(Number);
        if ((await run({ type: 'move', tokenId: selectedToken.id, to: { q, r } })).ok) setSelectedHex(null);
        return;
      }
      const why = explain(key);
      setSelectedHex(key);
      if (why && !why.ok) notify(`${selectedToken.name} cannot go there: ${why.reason}.`);
      return;
    }
    setSelectedHex(key);
    if (!selectedToken) {
      const here = view.tokens.filter((t) => hexKey(t.pos) === key);
      const pick = here.find((t) => t.id === view.viewerId) ?? here[0];
      if (pick) setSelectedTokenId(pick.id);
    }
  };

  const onTokenClick = (id: string) => {
    const t = view.tokens.find((x) => x.id === id);
    if (!t) return;
    // Clicking a reachable hex that holds other characters moves the selected character there.
    if (canMove && selectedToken && id !== selectedToken.id && reach?.has(hexKey(t.pos)) && !placeMode) {
      void onHexClick(hexKey(t.pos));
      return;
    }
    if (placeMode) return void onHexClick(hexKey(t.pos));
    setSelectedTokenId(id === selectedTokenId ? null : id);
    setSelectedHex(null);
  };

  const selectAndFocus = (id: string) => {
    const t = view.tokens.find((x) => x.id === id);
    setSelectedTokenId(id);
    setSelectedHex(null);
    setPlaceMode(false);
    if (t) mapRef.current?.focus(hexKey(t.pos));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedTokenId(null);
        setSelectedHex(null);
        setPlaceMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // GM overlay: what does the party see / know?
  const partyFog = useMemo(() => {
    if (!isGm || !showPartyFog || !state) return null;
    const vis = new Set<HexKey>();
    const known = new Set<HexKey>();
    for (const t of Object.values(state.tokens)) {
      if (t.kind !== 'player') continue;
      visibleFrom(state, t).forEach((k) => vis.add(k));
      Object.keys(state.knowledge[t.id]?.explored ?? {}).forEach((k) => known.add(k));
    }
    const out: Record<HexKey, Fog> = {};
    for (const k of Object.keys(state.hexes)) out[k] = vis.has(k) ? 'visible' : known.has(k) ? 'explored' : 'unexplored';
    return out;
  }, [isGm, showPartyFog, state]);

  const hiddenTeamIds = useMemo(
    () => new Set(isGm && state ? Object.values(state.teams).filter((t) => t.visibility === 'hidden').map((t) => t.id) : []),
    [isGm, state],
  );

  // Character & inventory: players see their own character, the GM picks any player character.
  const playerTokens = view.tokens.filter((t) => t.kind === 'player');
  const sheetTokenId = isGm ? (gmCharacter ?? (selectedToken?.kind === 'player' ? selectedToken.id : playerTokens[0]?.id) ?? null) : view.viewerId;
  const sheetToken = view.tokens.find((t) => t.id === sheetTokenId) ?? view.resting?.find((t) => t.id === sheetTokenId) ?? null;

  const announceScope = game.online ? `${game.online.campaignId}:${game.online.profileName}` : 'demo';
  const awaitingCount = state ? Object.values(state.events).filter((e) => e.status === 'awaiting').length : 0;
  const regenerate = useCallback(
    async (radius: number, seed: number) => {
      const res = await game.regenerate(radius, seed);
      if (!res.ok) return notify(res.error ?? 'Could not generate the arena.');
      setSelectedTokenId(null);
      setSelectedHex(null);
      notify(`New arena generated (radius ${radius}).`, 'done');
    },
    [game, notify],
  );
  const selectionPanel = (
    <SelectionPanel
      view={view}
      gmState={isGm ? state : null}
      selectedTokenId={selectedTokenId}
      selectedHex={selectedHex}
      placeMode={placeMode}
      setPlaceMode={setPlaceMode}
      run={run}
      onSelectToken={selectAndFocus}
      onClear={() => {
        setSelectedTokenId(null);
        setSelectedHex(null);
        setPlaceMode(false);
      }}
    />
  );
  const advancePhase = useCallback(async () => {
    const next = view.phase === 'day' ? phaseName('night', view.day) : phaseName('day', view.day + 1);
    if ((await run({ type: 'advancePhase' })).ok) notify(`${next} begins.`, 'info');
  }, [run, notify, view.phase, view.day]);

  // Workspace widgets (APEX 0.5). The set is decided by the SERVER-provided role and data: a player's client
  // never builds GM widget definitions (and never receives GM data), so a stored layout cannot unlock them.
  // Widgets render lazily (only while expanded); stable ids keep open widgets mounted.
  // APEX 0.7 consolidation: related panels share one widget (tabs inside); pages that have a navigation tab
  // (Character, Inventory, Arsenal, Feedback, Merchant) are not duplicated as widgets.
  // Game: scene selection, player locations and scene tools are ordinary widgets (GM online).
  const director = useGameDirector({ game, enabled: isGm && !!game.online, run, active: screen === 'map' || screen === 'enemies', openLibrary: () => setScreen('enemies'), openScenes: () => setScreen('scenes') });
  useScenePassage(isGm ? director.shownId : game.scene ? game.scene.scene?.id ?? game.scene.kind : null, screen === 'map');
  // Arena tools only appear while the Arena is on the table; their placement is kept meanwhile.
  const arenaOff = isGm ? director.enabled && !director.arenaShown : !!game.scene && game.scene.kind !== 'arena';
  const widgets: WidgetDef[] = [];
  if (isGm && state) {
    const partyFocus = selectedToken?.kind === 'player' ? selectedToken : (playerTokens[0] ?? null);
    widgets.push(
      ...director.widgets.filter((w) => w.id !== 'game-players'),
      { id: 'gm-handout', title: 'Loot, merchant, currency', icon: '🎁', badge: state.arsenal?.staged.length, render: () => <GmHandOut state={state} run={run} sceneId={director.live?.id} /> },
      ...(game.online ? [{ id: 'gm-hideouts', title: 'Hideouts', icon: '🏠', render: () => <GmHideouts state={state} watch={(id) => { director.watch(id); setScreen('map'); }} notify={notify} /> }] : []),
      { id: 'gm-control', title: 'Arena & Rules', icon: '⚜', inactive: arenaOff, render: () => <ArenaTab state={state} run={run} showPartyFog={showPartyFog} setShowPartyFog={setShowPartyFog} onRegenerate={regenerate} worldManaged={!!game.online} /> },
      {
        id: 'party',
        title: 'Party',
        icon: '♥',
        render: () => (
          <WidgetTabs
            id="gm-party"
            tabs={[
              { id: 'health', label: 'Health', render: () => <PartyHealth game={game} view={view} onSelect={selectAndFocus} selectedTokenId={selectedTokenId} /> },
              { id: 'character', label: partyFocus ? partyFocus.name : 'Character', render: () => <CharacterSummary game={game} token={partyFocus} /> },
            ]}
          />
        ),
      },
      { id: 'selection', title: 'Selection', icon: '◎', inactive: arenaOff, render: () => selectionPanel },
      {
        id: 'events',
        title: 'Events & Announcements',
        icon: '⚡',
        inactive: arenaOff,
        badge: awaitingCount,
        render: () => (
          <WidgetTabs
            id="gm-events"
            tabs={[
              { id: 'events', label: 'Events', badge: awaitingCount, render: () => <EventsPanel state={state} run={run} selectedHex={selectedHex} /> },
              { id: 'announce', label: 'Announce', render: () => <AnnouncementsPanel state={state} run={run} /> },
            ]}
          />
        ),
      },
      {
        id: 'rivals',
        title: 'Rivals & Sites',
        icon: '⚔',
        inactive: arenaOff,
        render: () => (
          <WidgetTabs
            id="gm-rivals"
            tabs={[
              { id: 'teams', label: 'Rival teams', render: () => <TeamsTab state={state} run={run} onSelectToken={selectAndFocus} /> },
              { id: 'sites', label: 'Sites', render: () => <SitesList state={state} run={run} /> },
            ]}
          />
        ),
      },
    );
    if (game.online) {
      const online = game.online;
      widgets.push({
        id: 'campaign',
        title: 'Campaign',
        icon: '🌍',
        render: () => (
          <WidgetTabs
            id="gm-campaign"
            tabs={[
              { id: 'world', label: 'Worlds', render: () => <WorldPanel state={state} online={online} notify={notify} pending={game.pending.includes('world')} /> },
              ...director.widgets.filter((w) => w.id === 'game-players').map((w) => ({ id: 'where', label: 'Who is where', render: w.render })),
              { id: 'players', label: 'Players & access', render: () => <PlayersPanel state={state} online={online} notify={notify} /> },
            ]}
          />
        ),
      });
    }
  } else {
    const me = view.tokens.find((t) => t.id === view.viewerId) ?? null;
    widgets.push(
      {
        id: 'me',
        title: 'My Character',
        icon: '📜',
        render: () =>
          me ? (
            <div className="space-y-3">
              <VitalsPanel game={game} token={me} canEdit arenaMovement={!arenaOff} />
              <CharacterSummary game={game} token={me} />
            </div>
          ) : null,
      },
      {
        id: 'party',
        title: 'Party & Intel',
        icon: '⚑',
        inactive: arenaOff,
        render: () => (
          <WidgetTabs
            id="party"
            tabs={[
              { id: 'party', label: 'Party', render: () => <PartyPanel view={view} selectedTokenId={selectedTokenId} onSelect={selectAndFocus} online={game.mode === 'online'} /> },
              { id: 'intel', label: 'Intelligence', render: () => <IntelPanel view={view} onFocus={(q, r) => mapRef.current?.focus(hexKey({ q, r }))} /> },
            ]}
          />
        ),
      },
      { id: 'selection', title: 'Selection', icon: '◎', inactive: arenaOff, render: () => selectionPanel },
    );
  }
  widgets.push(
    {
      id: 'chronicle',
      title: 'Arena Chronicle',
      icon: '📜',
      inactive: arenaOff,
      render: () => (
        <WidgetTabs
          id="chronicle"
          tabs={[
            { id: 'log', label: 'Chronicle', render: () => <Chronicle log={view.log} isGm={isGm} /> },
            { id: 'announcements', label: 'Announcements', render: () => <AnnouncementHistory announcements={view.announcements} open /> },
          ]}
        />
      ),
    },
    { id: 'legend', title: 'Legend', icon: '🗺', inactive: arenaOff, render: () => <LegendContent /> },
  );
  const role = isGm ? 'gm' : 'player';
  const defaults = useMemo(
    () =>
      role === 'gm'
        ? defaultLayout({ right: ['game-scenes', 'gm-handout', 'gm-hideouts', 'game-scene-tools', 'gm-control', 'party', 'selection', 'events', 'rivals', 'campaign', 'legend'], bottom: ['chronicle'] }, ['rivals', 'campaign'], ['legend'])
        : defaultLayout({ right: ['me', 'party', 'selection', 'journal', 'legend'], bottom: ['chronicle'] }, ['journal'], ['legend']),
    [role],
  );

  const myToken = view.tokens.find((t) => t.id === view.viewerId) ?? null;
  const arenaNode = (
        <>
          <ArenaMap
            mapRef={mapRef}
            view={view}
            selectedTokenId={selectedTokenId}
            selectedHex={selectedHex}
            reach={reach}
            fullReach={fullReach}
            explain={explain}
            placeMode={placeMode}
            overlayFog={partyFog}
            hiddenTeamIds={hiddenTeamIds}
            onHexClick={onHexClick}
            onTokenClick={onTokenClick}
          />
          {!isGm && (
            <div className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-arcane-500/50 bg-ink-900/90 px-3 py-1 text-[11px] text-arcane-300">
              Playing as {view.tokens.find((t) => t.id === view.viewerId)?.name}
            </div>
          )}
          {!isGm && <MovementPill token={view.tokens.find((t) => t.id === view.viewerId) ?? null} />}
        </>
  );
  const tabs: Array<{ id: View; label: string }> = [
    { id: 'map', label: '🗺 Game' },
    ...(isGm && game.online ? [{ id: 'scenes' as View, label: '🧭 Scenes' }] : []),
    ...(isGm && state ? [{ id: 'enemies' as View, label: '🐉 Enemy Library' }] : []),
    { id: 'character', label: '📜 Character' },
    ...(game.online ? [{ id: 'journal' as View, label: '📖 Journal' }, ...(isGm ? [{ id: 'rules' as View, label: '📚 Rules' }] : []), { id: 'hall' as View, label: '🕯 Hall of Heroes' }] : []),
    ...(game.online ? [{ id: 'obelisk' as View, label: isGm && state?.obelisk?.alerts?.length ? `🏕 Downtime · ☠ ${state.obelisk.alerts.length}` : '🏕 Downtime' }] : []),
    ...(!isGm && view.merchant ? [{ id: 'merchant' as View, label: '🏛 Merchant' }] : []),
    ...(isGm && state ? [{ id: 'arsenal' as View, label: '⚔ Arsenal' }] : []),
    ...(isGm && game.online ? [{ id: 'feedback' as View, label: '📮 Feedback' }] : []),
  ];

  return (
    <div className="flex min-h-full flex-col lg:h-full">
      {game.mode === 'online' && <LevelBanner game={game} />}
      {game.mode === 'online' && <RestVote game={game} />}
      {game.mode === 'online' && <SleepCard game={game} />}
      <ActionFeed />
      {game.demo && (
        <div role="note" className="bg-arcane-500/25 px-4 py-1 text-center text-[12px] font-medium text-arcane-300">
          DEMO MODE – this game is stored only in this browser and is NOT shared with other players.
        </div>
      )}
      {game.online?.worldNotice && (
        <div role="alert" className="flex items-center justify-center gap-3 bg-gold-400/20 px-4 py-1.5 text-center text-[12px] font-medium text-gold-100">
          {game.online.worldNotice}
          <button className="btn btn-ghost px-2 py-0.5 text-[11px]" onClick={game.online.clearWorldNotice}>
            OK
          </button>
        </div>
      )}
      {game.online?.connection === 'unavailable' && (
        <div role="alert" className="bg-blood-600/85 px-4 py-1.5 text-center text-[12px] font-medium text-white">
          The APEX server is not answering{game.online.syncError ? ` – ${game.online.syncError.replace(/\.$/, '')}` : ''}. APEX retries with growing pauses. Actions
          cannot be saved until the server is back.
        </div>
      )}
      {isGm && game.online?.saveTrouble && (
        <div role="alert" className="bg-blood-600/85 px-4 py-1.5 text-center text-[12px] font-medium text-white" data-testid="save-trouble">
          Saving is failing{game.online.saveTrouble.since ? ` since ${new Date(game.online.saveTrouble.since).toLocaleTimeString('en-GB')}` : ''}{game.online.saveTrouble.reason ? ` – ${game.online.saveTrouble.reason}` : ''}. The game
          goes on and the server keeps trying, but a server restart now would lose what happened since then.
        </div>
      )}
      {game.online?.connection === 'unknown' && (
        <div role="alert" className="bg-amber-500/25 px-4 py-1.5 text-center text-[12px] font-medium text-amber-100">
          Checking whether “{game.online.unknownAction}” was saved – please do not repeat it. New actions are paused until the server confirms.
        </div>
      )}
      {game.online && !game.online.realtimeLive && game.online.connection === 'connected' && (
        <div role="status" className="bg-amber-500/20 px-4 py-1 text-center text-[12px] text-amber-200">
          Live updates are temporarily unavailable – APEX checks for changes every few seconds instead.
        </div>
      )}
      <AnnouncementOverlay announcements={view.announcements} scope={announceScope} serverTime={view.serverTime} />
      {!isGm && <LootRollDock rolls={view.lootRolls ?? []} viewerId={view.viewerId} serverTime={view.serverTime} run={run} />}
      {isGm && state && <GmEventModal state={state} run={run} />}
      {game.mode !== 'online' && <Vortex />}
      {isGm && game.online && <FallenAlert game={game} />}
      {isGm && state && game.online && <ObeliskAlerts state={state} notify={notify} openTab={openObelisk} />}
      {!isGm && game.online && <ObeliskRunner ob={obelisk} refresh={game.online.refresh} onResult={setResultOpen} trial={view.trial} sceneId={game.scene?.scene?.id} toMap={() => { setPlayerWindow(null); setScreen('map'); }} />}
      {!isGm && myToken && game.view.trade && <TradeWindow game={game} me={myToken} run={run} />}
      {!isGm && myToken && <PlayerWindows atStall={/^(Group hideout|Hideout ·)/.test(game.scene?.scene?.name ?? '')} shop={stall} game={game} me={myToken} run={run} open={playerWindow} setOpen={setPlayerWindow} obelisk={obelisk} toMap={() => setScreen('map')} />}
      {!isGm && <DropWatcher tokenId={myToken?.id} inventory={myToken?.details?.inventory} stash={myToken?.details?.stash} hold={resultOpen} />}
      {game.online && <FoundQuills game={game} />}
      <Header
        onChangeHero={onChangeHero}
        game={game}
        notify={notify}
        area={screen === 'map' ? 'Map' : screen === 'scenes' ? 'Scenes' : screen === 'enemies' ? 'Enemy Library' : screen === 'character' ? 'Character' : screen === 'spells' ? 'Spells' : screen === 'inventory' ? 'Inventory' : screen === 'journal' ? 'Journal' : screen === 'arsenal' ? 'Arsenal' : screen === 'obelisk' ? 'Obelisk' : 'Feedback'}
        onAdvancePhase={() => void advancePhase()}
        arenaClock={isGm ? director.arenaShown : !game.scene || game.scene.kind === 'arena'}
      />
      <nav className="apex-bar flex flex-wrap items-center gap-1 border-b border-gold-700/30 px-3 py-1.5" aria-label="Main navigation">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setScreen(t.id)}
            aria-current={screen === t.id || (t.id === 'character' && (screen === 'inventory' || screen === 'spells')) ? 'page' : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              screen === t.id || (t.id === 'character' && (screen === 'inventory' || screen === 'spells')) ? 'bg-gold-400/20 text-gold-200 shadow-[inset_0_0_0_1px_rgba(192,155,88,.6)]' : 'text-marble-300 hover:bg-ink-800 hover:text-marble-50'
            }`}
          >
            {t.label}
          </button>
        ))}
        {isGm && screen !== 'map' && screen !== 'arsenal' && screen !== 'enemies' && screen !== 'feedback' && screen !== 'obelisk' && (
          <label className="ml-auto flex items-center gap-2 text-xs text-marble-300">
            Character
            <select
              aria-label="Character to inspect"
              className="rounded-md border border-ink-600 bg-ink-800 px-2 py-1 text-sm text-marble-50"
              value={sheetTokenId ?? ''}
              onChange={(e) => setGmCharacter(e.target.value)}
            >
              {playerTokens.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              {!!view.resting?.length && <optgroup label="Not in play now">{view.resting.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}
            </select>
          </label>
        )}
      </nav>
      {screen !== 'map' && (
        <div className="relative min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<p className="p-6 text-sm text-marble-500">Loading…</p>}>
          {screen === 'obelisk' && game.online ? (
            isGm && state ? (
              <div className="mx-auto max-w-5xl space-y-3 p-4 pb-0"><DowntimeGm watch={(id) => { director.watch(id); setScreen('map'); }} notify={notify} trigger={state.downtime} /><ObeliskGm state={state} notify={notify} watch={(id) => { director.watch(id); setScreen('map'); }} /></div>
            ) : (
              <div className="mx-auto max-w-4xl space-y-3 p-4"><DowntimePlayer game={game} openChest={() => sendTo('chest')} />{game.scene?.home && !obelisk.status?.run ? <section className="panel space-y-3 p-5 text-sm"><p className="panel-title">The Obelisk</p><p>It stands on your map. Whoever wants to enter goes up to it.</p><button type="button" className="btn btn-gold px-4 py-1.5" onClick={() => sendTo('obelisk')} data-testid="go-obelisk">Walk over</button></section> : <ObeliskPanel ob={obelisk} trial={view.trial} onEntered={() => setScreen('map')} />}</div>
            )
          ) : screen === 'rules' && game.online && isGm ? (
            <RulesScreen isGm={isGm} />
          ) : screen === 'hall' && game.online ? (
            <HallOfHeroes inside />
          ) : screen === 'journal' && game.online ? (
            <JournalScreen token={isGm ? sheetToken : myToken} run={run} day={view.day} notes={<PlayerJournal sceneReference={game.scene?.scene ? { id: game.scene.scene.id, name: game.scene.scene.name } : undefined} />} />
          ) : screen === 'feedback' && isGm && game.online ? (
            <FeedbackInbox online={game.online} notify={notify} />
          ) : screen === 'scenes' && isGm && game.online ? (
            <GroupsContext.Provider value={{ custom: state?.enemyGroups ?? [], blocks: state ? bestiary(state) : BUILTIN_BESTIARY }}>
              <SceneDirector />
            </GroupsContext.Provider>
          ) : screen === 'enemies' && isGm && state ? (
            <EnemyLibrary state={state} run={run} busy={game.busy} live={director.live ?? null} onBack={() => setScreen('map')} />
          ) : screen === 'arsenal' && isGm && state ? (
            <ArsenalPanel state={state} run={run} />
          ) : screen === 'merchant' && !isGm && view.merchant && /^(Group hideout|Hideout ·)/.test(game.scene?.scene?.name ?? '') ? (
            <div className="mx-auto max-w-lg p-6"><section className="panel space-y-3 p-5 text-sm"><p className="panel-title">The market</p>{/^Group hideout/.test(game.scene?.scene?.name ?? '') ? <><p>{(view.merchants ?? [view.merchant]).map((m) => m.name).join(', ')} {(view.merchants?.length ?? 1) > 1 ? 'have' : 'has'} a pitch beside the road. Right-click a merchant on the map to trade.</p><button type="button" className="btn btn-gold px-4 py-1.5" onClick={() => sendTo('shop')}>⚖ Walk over</button></> : <><p>The merchants stand in the market of the group hideout. Your portal leads there.</p><button type="button" className="btn btn-gold px-4 py-1.5" onClick={() => sendTo('gate')}>🌀 To the portal</button></>}</section></div>
          ) : screen === 'merchant' && !isGm && view.merchant && myToken ? (
            <div className="mx-auto max-w-5xl p-3"><section className="panel p-3"><Backpack game={game} token={myToken} run={run} merchant={view.merchant} merchants={view.merchants} open="shop" /></section></div>
          ) : screen === 'merchant' ? (
            <p className="p-6 text-sm text-marble-500">The merchant has closed shop.</p>
          ) : !sheetToken ? (
            <p className="p-6 text-sm text-marble-500">No character available.</p>
          ) : screen === 'character' || screen === 'spells' || screen === 'inventory' ? (
            // APEX 2.9: the inventory is a tab of the character (older links to “inventory” open it there)
            <CharacterPanel key={sheetToken.id} game={game} token={sheetToken} isGm={isGm} run={run} notify={notify} initialTab={screen === 'spells' ? 'spells' : 'hero'} atHome={!!obelisk.status?.downtime && !game.scene?.home} />
          ) : null}
          </Suspense>
        </div>
      )}
      <div className={`min-h-0 flex-1 ${screen === 'map' ? 'flex' : 'hidden'}`}>
        <Workspace
          widgets={widgets}
          defaults={defaults}
          storageKey={layoutKey(announceScope, role)}
          center={
        <MapStage zoomable={director.enabled ? director.zoomable : !!game.scene && game.scene.kind === 'scene' && !game.scene.scene?.map.hex}>
          {director.enabled ? director.renderMap(arenaNode) : game.scene && game.scene.kind !== 'arena' ? <PlayerScene thingOpen={!!playerWindow && playerWindow !== 'bag'} closeThing={() => setPlayerWindow(null)} errand={errand} game={game} open={(s) => (s === 'inventory' ? setPlayerWindow('bag') : setScreen(s))} openWindow={obelisk.status?.downtime && !obelisk.status.run ? (w, shop) => { setStall(shop); setPlayerWindow(w); } : undefined} /> : arenaNode}
        </MapStage>
          }
        />
      </div>
    </div>
  );
}

/** Players: compact daily-movement indicator at the bottom of the map (the gold reach area stays primary). */
function MovementPill({ token }: { token: import('./game/visibility').TokenView | null }) {
  const d = token?.details;
  if (!d) return null;
  const allowance = d.movementAllowance;
  const max = allowance?.maxMovePoints ?? d.maxMovePoints;
  const remaining = allowance?.remainingMovePoints ?? d.movePoints;
  const pct = max ? remaining / max : 0;
  return (
    <div className="apex-move-pill" role="status" aria-label={`Movement: ${remaining} of ${max} points left today`} data-testid="movement-pill">
      <span className="text-marble-500">Movement</span>
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-ink-700">
        <span className="block h-full rounded-full bg-gold-400 transition-[width] duration-500" style={{ width: `${pct * 100}%` }} />
      </span>
      <b className="tabular-nums text-gold-200">
        {`${remaining}/${max}`}
      </b>
      {d.sneaking && (
        <span className="text-arcane-300" data-testid="sneak-indicator" title="Sneaking: each step costs double movement points">
          🥷 Sneaking
        </span>
      )}
      <span className="text-marble-500">MP{allowance?.speedFt ? ` · ${allowance.speedFt} ft` : d.speedFt ? ` · ${d.speedFt} ft` : ''}</span>
    </div>
  );
}

