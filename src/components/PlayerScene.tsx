import { guardianColour } from './GuardianStage';
import { isKey, typingIn } from '../state/prefs';
import { play, playDeed } from '../audio/sound';
import { Inspect } from './Inspect';
import { FloorChip } from './FloorChip';
import { thingMenu, withWay } from './thingMenu';
import { loadStandard, saveStandard, type Standard } from './attackChoice';
import { againOf, lastActOf, loadLast, saveLast, type LastAct } from './again';
import { snappedPoint } from '../campaign/sceneMovement';
import type { SceneMap } from '../campaign/maps';
import { decodeTiles, hexAt, hexCentre, tileLookup } from '../campaign/hexScene';
import { distance, hexKey, parseKey, type HexKey } from '../game/hex';
import type { Axial } from '../game/hex';
import { noteDone, noteError } from '../state/actionFeed';
import { GraveChest } from './Graves';
import { blink } from '../state/blink';
import { isBed, isSeat } from '../game/sleep';
import { faunaOf } from '../game/fauna';
import type { MapMenuItem } from './SceneSurface';
import { traderSpots } from '../campaign/trader';
import { GATE, RUNES, portalOf } from '../campaign/groupHome';
import { arrived } from './map/walks';
import { elementOf } from '../game/sceneFx';
import { casterClass } from '../game/spellStyle';
import { withSrdMechanics } from '../game/srdSpellMechanics';
import { stancesOf } from './FightBar';
import { ammoPile } from './fightChoices';
import { withItemSpells } from '../game/gearSheet';
import { powerOf, withPowers } from '../game/subclassPowers';
import type { OrbSource } from '../game/sheet';
import { combatAttacks } from '../game/effectiveStats';
import { PlayerCombat, type ReadyAction } from './PlayerCombat';
import { BattleLayout } from './BattleLayout';
import type { SceneInteraction } from './SceneSurface';
import { altFor, approachHex, dashOptions, pcInteraction, shotProblem } from './pcInteraction';
import { activeActors, blockOf, pcActor, withShillelagh, withSrdSpells, budgetOf, interactionsLeft } from '../game/sceneActions';
import type { CharacterSheet, SheetAttack } from '../game/sheet';
import { useEffect, useRef, useState } from 'react';
import type { GameApi } from '../state/gameApi';
import { CharacterPortrait } from './CharacterVisuals';
import { api, ApiError } from '../online/api';
import { SceneSurface } from './SceneSurface';
import { DeathSaves, FallenFriends } from './DeathSaves';
import { helpOptions } from './helpFallen';
import { goodieMenu } from './goodieMenu';
import { GroupHome } from './GroupHome';
import { WorldTravel } from './WorldTravel';
import type { SanctuarySettings } from '../server/sanctuary';
import type { SceneFigure } from '../server/sceneLocal';
import { sceneTone } from '../game/individual';

export function PlayerScene({ game, open, openWindow, errand, thingOpen, closeThing }: { /** APEX 4.11 – a window of a thing on the map is open; walking away closes it */ thingOpen?: boolean; closeThing?: () => void; /** APEX 4.8 – a button elsewhere sends the figure to a thing on this map */ errand?: { what: string; n: number } | null; game: GameApi; open: (screen: 'character' | 'inventory') => void; /** APEX 3.4 – at camp and at home: the chest and the Obelisk on the map can be opened */ openWindow?: (w: 'chest' | 'obelisk' | 'shop' | 'runes', shop?: string) => void }) {
  const scene = game.scene;
  const me = game.view.tokens.find(t => t.id === game.view.viewerId);
  const [background, setBackground] = useState(() => { try { return localStorage.getItem('apex.sanctuary.background') ?? 'campaign'; } catch { return 'campaign'; } });
  const [settings, setSettings] = useState<SanctuarySettings | null>(null), [sanctuaryImage, setSanctuaryImage] = useState<string | null>(null);
  useEffect(() => { let live = true; if (scene?.kind === 'sanctuary') api.sanctuary().then(s => { if (live) setSettings(s); }).catch(() => undefined); return () => { live = false; }; }, [scene?.kind]);
  const preset = ['hall','campfire','starlight'].includes(background);
  const personalAsset = settings?.backgrounds.some(b => b.assetId === background) ? background : null;
  const chosenAsset = preset ? null : personalAsset ?? settings?.defaultAsset;
  useEffect(() => { let live = true; setSanctuaryImage(null); if (chosenAsset && scene?.kind === 'sanctuary') api.mapImage(chosenAsset).then(r => { if (live) setSanctuaryImage(r.url); }).catch(() => undefined); return () => { live = false; }; }, [chosenAsset, scene?.kind]);
  // APEX 2.10: a door opens when the character arrives in another scene
  const lastScene = useRef<string | null>(null);
  useEffect(() => { const id = scene?.scene?.id ?? null; if (id && lastScene.current && id !== lastScene.current) { setReady(null); setMoveMode(false); } lastScene.current = id; }, [scene?.scene?.id]);
  const [inspect, setInspect] = useState<{ id: string; name: string } | null>(null);
  const [grave, setGrave] = useState<string | null>(null);
  const [moveMode, setMoveMode] = useState(false), [pending, setPending] = useState(false);
  const setMessage = (text: string) => { if (text) noteError(text); };
  // APEX 3.0: the figure walks at once; the server's answer confirms the spot (or puts it back)
  const [walk, setWalk] = useState<{ x: number; y: number; from: number } | null>(null);
  const shownAt = scene?.motion?.tokens.find((t) => t.tokenId === me?.id)?.version ?? 0;
  useEffect(() => { if (walk && shownAt !== walk.from) setWalk(null); }, [walk, shownAt]);
  const [attackIndex, setAttackIndex] = useState<number | null>(null);
  const [attacks, setAttacks] = useState<SheetAttack[]>([]);
  // Attacks: equipped weapons (derived from the inventory, same rule as the server) and the sheet's attacks.
  const myDetails = me?.details;
  const [mySheet, setMySheet] = useState<CharacterSheet | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [ready, setReady] = useState<ReadyAction>(null);
  // targets chosen with right-clicks for a multi-target spell (Bless, Scorching Ray …)
  const [spellTargets, setSpellTargets] = useState<Array<{ kind: 'pc'; tokenId: string; name: string } | { kind: 'npc'; id: string; name: string }>>([]);
  useEffect(() => setSpellTargets([]), [ready]);
  // the readied attack is the character's default attack (right-click an enemy) – remembered on this device
  // APEX 3.2 – the standard attack (★ in the attack menu): a right-click on an enemy uses it while nothing is in hand
  const [standard, setStandardState] = useState<Standard | null>(null);
  useEffect(() => { if (me?.id) setStandardState(loadStandard(me.id)); }, [me?.id]);
  const setStandard = (s: Standard | null) => { if (!me) return; setStandardState(s); saveStandard(me.id, s); };
  // APEX 3.9 – Sneak Attack by itself, or held back until the player lets it go
  const [sneakOn, setSneakState] = useState(true);
  useEffect(() => { try { if (me?.id) setSneakState(localStorage.getItem(`apex.sneak.${me.id}`) !== 'held'); } catch { /* private mode */ } }, [me?.id]);
  const setSneakOn = (on: boolean) => { setSneakState(on); try { if (me) localStorage.setItem(`apex.sneak.${me.id}`, on ? 'ready' : 'held'); } catch { /* private mode */ } };
  // C: sneak, as long as no initiative runs (in a fight hiding costs an action and stays a button)
  const sneakKey = useRef<() => void>(() => undefined);
  useEffect(() => { const key = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; if (!isKey(e, 'sneak') || e.repeat || e.ctrlKey || e.metaKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) || !document.querySelector('[data-sneak-key]') || document.querySelector('[aria-modal="true"]')) return; e.preventDefault(); sneakKey.current(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  // … and the last thing done, for “Again”
  const [last, setLast] = useState<LastAct | null>(null);
  useEffect(() => { if (me?.id) setLast(loadLast(me.id)); }, [me?.id]);
  useEffect(() => { let live = true; if (me?.id && scene?.scene?.category === 'battle') void game.sheets.load(me.id).then(r => { if (live && r.ok) { setMySheet(withPowers(withItemSpells(withSrdSpells(r.sheet.sheet), myDetails))); setAttacks(myDetails ? combatAttacks(r.sheet.sheet, { inventory: myDetails.inventory, equipment: myDetails.equipment, armorWornAt: myDetails.armorWornAt, weaponsAway: myDetails.weaponsAway }, game.view.itemRules) : r.sheet.sheet.attacks); } }); return () => { live = false; }; }, [me?.id, scene?.scene?.category, game.sheets.revision, myDetails, game.view.itemRules, me?.id ? scene?.vitals?.[me.id]?.form : undefined, me?.id ? scene?.vitals?.[me.id]?.hp : undefined]); // a Wild Shape or damage changes the attacks and slots
  // APEX 3.1 – a hex picked for something else than the own move (readied move)
  const [pick, setPick] = useState<{ done: (to: { x: number; y: number }) => void } | null>(null);
  const pickSpot = (done: (to: { x: number; y: number }) => void) => { setMoveMode(false); setPick({ done }); };
  const picked = (x: number, y: number) => { const q = pick; setPick(null); q?.done({ x, y }); };
  const [uncertain, setUncertain] = useState<Record<string, unknown> | null>(null);
  // APEX 3.0 – the last walk of this turn (for “Undo last action”); any other action after it replaces it
  const [lastWalk, setLastWalk] = useState<{ x: number; y: number; spent: number; turn: string } | null>(null);
  const turnKey = game.view.sceneEncounter ? `${game.view.sceneEncounter.id}:${game.view.sceneEncounter.turnSerial ?? 0}` : '';
  /** What the open window belongs to: whoever walks away from it closes it. */
  const using = useRef<{ hex: Axial; near: number } | null>(null), stand = walk ?? scene?.motion?.tokens.find((t) => t.tokenId === me?.id) ?? null;
  useEffect(() => { const u = using.current, m = scene?.scene?.map as SceneMap | undefined; if (!u || !thingOpen || !stand || !m?.hex) return; if (distance(hexAt(m, stand), u.hex) > u.near) { using.current = null; closeThing?.(); } }, [stand?.x, stand?.y, thingOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const errandRef = useRef<(what: string) => boolean>(() => false);
  useEffect(() => { if (!errand) return; const t = window.setTimeout(() => { if (!errandRef.current(errand.what) && errand.what !== 'gate') openWindow?.(errand.what as 'chest'); }, 60); return () => window.clearTimeout(t); }, [errand?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const pendingRef = useRef(false), walkTo = useRef<(x: number, y: number, alt?: number) => Promise<boolean>>(() => Promise.resolve(false));
  const self = useRef<{ sceneAction: (input: Record<string, unknown>) => Promise<boolean>; move: (x: number, y: number, viaRightClick?: boolean, alt?: number, way?: { keys: string[]; careful: boolean }) => Promise<boolean>; /** a click that had to wait: the way is looked for again from where one stands now */ again: (x: number, y: number, alt?: number) => Promise<boolean> } | null>(null);
  // APEX 4.2 – the target of the spell in hand, waiting for the go-ahead
  const [aimed, setAimed] = useState<{ input: Record<string, unknown>; label: string; key: string } | null>(null), [atOnce, setAtOnce] = useState(() => { try { return localStorage.getItem('apex.castAtOnce') === '1'; } catch { return false; } }), justAimed = useRef(false), confirmRef = useRef<((yes: boolean) => void) | null>(null);
  const heldId = ready?.kind === 'spell' ? ready.spellId : null, told = useRef<string | null>(null);
  const aimAtSelf = useRef<(() => void) | null>(null);
  useEffect(() => { if (!heldId) setAimed(null); else aimAtSelf.current?.(); }, [heldId]);
  useEffect(() => { if (!aimed) return; const on = (e: KeyboardEvent) => { if ((e.target as HTMLElement | null)?.closest?.('input,textarea,select')) return; if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); confirmRef.current?.(true); } else if (e.key === 'Escape') { e.stopPropagation(); confirmRef.current?.(false); } }; window.addEventListener('keydown', on, true); return () => window.removeEventListener('keydown', on, true); }, [aimed]);
  // the others see it burning in the hand, too
  const holdScene = scene?.scene?.id, holdMe = me?.id;
  useEffect(() => { if (!holdScene || !holdMe || (heldId === null && told.current === null)) return; const t = window.setTimeout(() => { told.current = heldId; api.sceneTurn({ sceneId: holdScene, action: 'hold', tokenId: holdMe, spellId: heldId }).catch(() => undefined); }, heldId ? 450 : 900); return () => window.clearTimeout(t); }, [heldId, holdScene, holdMe]);
  // APEX 3.2 – a click while the server still answers is not lost: the newest one runs right afterwards
  const queued = useRef<{ key: string; run: () => Promise<boolean>; done: (ok: boolean) => void } | null>(null);
  const running = useRef('');
  const later = (key: string, run: () => Promise<boolean>): Promise<boolean> => {
    if (key === running.current) return Promise.resolve(false); // a double click on the same thing
    queued.current?.done(false);
    return new Promise((done) => { queued.current = { key, run, done }; });
  };
  const next = () => { const q = queued.current; queued.current = null; running.current = ''; if (q) setTimeout(() => void q.run().then(q.done), 40); };
  /** Sends a move; resolves true when the character arrived (not paused by an opportunity attack). */
  async function send(input: Record<string, unknown>): Promise<boolean> {
    if (pendingRef.current) return false;
    running.current = `move:${String(input.x)},${String(input.y)}`;
    pendingRef.current = true; setPending(true);
    // APEX 4.8 – a way that draws an attack begins when the server has said how far it goes
    if (typeof input.x === 'number' && typeof input.y === 'number' && !(Array.isArray(input.way) && input.careful === false)) setWalk({ x: input.x, y: input.y, from: Number(input.tokenVersion) || 0 });
    const before = scene?.motion?.tokens.find((t) => t.tokenId === me?.id) ?? scene?.spawn, spent = scene?.movement?.spent ?? 0;
    try { const r = await api.sceneMove(input); setUncertain(null); if (before && scene?.movement?.mode === 'turn') setLastWalk({ x: before.x, y: before.y, spent, turn: turnKey }); setMoveMode(false); if (!r.synced) game.online?.refresh(); if (r.paused) setWalk(null); return !r.paused; }
    catch (e) { setWalk(null); if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) setUncertain(input); else { setUncertain(null); game.online?.refresh(); } return false; }
    finally { pendingRef.current = false; setPending(false); next(); }
  }
  function move(x: number, y: number, viaRightClick = false, alt?: number, way?: { keys: string[]; careful: boolean }): Promise<boolean> {
    if (!scene?.scene || !me || (!moveMode && !viaRightClick) || uncertain) return Promise.resolve(false);
    if (pendingRef.current) return viaRightClick ? later(`move:${x},${y}`, () => self.current!.again(x, y, alt)) : Promise.resolve(false);
    const token = scene.motion?.tokens.find(t => t.tokenId === me.id);
    return send({ action: 'move', requestId: crypto.randomUUID(), tokenId: me.id, tokenVersion: token?.version ?? 0, sceneId: scene.scene.id, sceneRevision: scene.scene.revision, assignmentRevision: scene.assignmentRevision, epoch: scene.scene.category === 'battle' ? scene.motion?.round ?? 0 : scene.motion?.hour ?? 0, x, y, ...(way?.keys.length ? { way: way.keys, careful: way.careful } : {}), ...(scene.scene.category === 'battle' ? altFor(scene.scene.map, x, y, alt, !!scene.movement?.fly) : {}) });
  }
  /** APEX 3.7 – up or down the stairs one stands on. */
  function takeStairs(storey: number) {
    const at = scene?.motion?.tokens.find((t) => t.tokenId === me?.id); if (!scene?.scene || !me || !at || pendingRef.current) return;
    void send({ action: 'move', storey, requestId: crypto.randomUUID(), tokenId: me.id, tokenVersion: at.version ?? 0, sceneId: scene.scene.id, sceneRevision: scene.scene.revision, assignmentRevision: scene.assignmentRevision, epoch: scene.motion?.round ?? 0, x: at.x, y: at.y });
  }
  if (!scene || scene.kind === 'arena') return null;
  if (scene.kind === 'sanctuary') return <section className={`sanctuary sanctuary-${preset ? background : settings?.atmosphere ?? 'hall'}`} aria-label="Character Sanctuary">
    {sanctuaryImage && <img className="sanctuary-art" src={sanctuaryImage} alt="" loading="lazy" />}
    <div className="sanctuary-glow" aria-hidden="true" />
    <div className="sanctuary-card"><p className="eyebrow">APEX · A moment between adventures</p><h1>Character Sanctuary</h1>
      {me && <CharacterPortrait tokenId={me.id} portraitV={me.portraitV} online color={me.color} accent={me.accent} initials={me.initials} name={me.name} size={148} zoomable />}
      <h2>{me?.name ?? 'Adventurer'}</h2><p>Your character is resting here until the Game Master assigns a scene.</p>
      <div className="journal-toolbar"><button className="btn btn-gold" onClick={() => open('character')}>Character sheet</button><button className="btn btn-ghost" onClick={() => open('inventory')}>Inventory & equipment</button></div>
      <p>Open Campaign Journal in your workspace to record your adventures.</p>
      <label>Sanctuary atmosphere <select aria-label="Sanctuary atmosphere" value={preset || personalAsset ? background : 'campaign'} onChange={e => { setBackground(e.target.value); try { localStorage.setItem('apex.sanctuary.background', e.target.value); } catch { /* personal preference can remain session-local */ } }}><option value="campaign">Campaign default</option><option value="hall">Stone hall</option><option value="campfire">Campfire</option><option value="starlight">Starlight</option>{settings?.backgrounds.map(b => <option key={b.assetId} value={b.assetId}>{b.name}</option>)}</select></label>
      <small>Scene transitions do not restore movement points or character resources.</small>
    </div>
  </section>;
  if (!scene.scene) return null;
  const { category } = scene.scene;
  // the map shows the walking figure at its destination while the server confirms the move
  const spot = walk && me ? snappedPoint(scene.scene.map as SceneMap, walk) : null;
  const shown = spot && scene.motion ? { ...scene, motion: { ...scene.motion, tokens: scene.motion.tokens.map((t) => (t.tokenId === me!.id ? { ...t, ...spot } : t)) } } : scene;
  const liveEncounter = game.view.sceneEncounter?.status === 'active' ? game.view.sceneEncounter : null;
  const mv = scene.movement;
  // consecutive characters act together (block); a character that ended its part waits
  const myTurn = !!me && !!liveEncounter && activeActors(liveEncounter).includes(pcActor(me.id));
  const turnIds = liveEncounter ? activeActors(liveEncounter).map((a) => a.slice(a.indexOf('-') + 1)) : undefined;
  const free = mv?.mode === 'free';
  const remaining = mv ? Math.max(0, mv.allowance - mv.spent) : 0;
  const canMove = !!mv?.canMove && (free || remaining > 0);
  const lord = game.view.trial?.run?.boss, guardian = lord?.fighting && lord.enemyId ? { tokenId: lord.enemyId, colour: guardianColour(lord.id), share: lord.share } : undefined;
  // APEX 4.10 – a key of one's own for the end of the turn (Settings → Keys; none to begin with)
  const endKey = useRef<() => boolean>(() => false); endKey.current = () => { if (!myTurn || pending) return false; void endTurn(); return true; };
  useEffect(() => { const key = (e: KeyboardEvent) => { if (!isKey(e, 'endTurn') || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target) || document.querySelector('[aria-modal="true"]')) return; e.preventDefault(); if (endKey.current()) { (document.activeElement as HTMLElement | null)?.blur?.(); play('click'); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  async function endTurn() {
    if (!liveEncounter || !scene?.scene || pendingRef.current) return;
    pendingRef.current = true; setPending(true);
    try { const r = await api.sceneTurn({ action: 'endTurn', sceneId: scene.scene.id, encounterId: liveEncounter.id, turnSerial: liveEncounter.turnSerial ?? 0 }); setMoveMode(false); if (!r.synced) game.online?.refresh(); }
    catch { game.online?.refresh(); }
    finally { pendingRef.current = false; setPending(false); }
  }
  async function sceneAction(input: Record<string, unknown>): Promise<boolean> {
    if (!scene?.scene) return false;
    if (!sneakOn && (input.action === 'strike' || input.action === 'attack') && input.sneak === undefined) input = { ...input, sneak: false };
    if (me && input.action === 'strike' && myDetails) { const pile = ammoPile(me.id, myDetails.inventory); if (pile) input = { ...input, ammo: pile }; }
    if (input.action === 'cast' && typeof input.spellId === 'string' && input.spellId.startsWith('power-')) input = { action: 'feature', tokenId: input.tokenId, feature: `power:${input.spellId.slice(6)}`, ...((input.targets as unknown[] | undefined)?.[0] ? { target: (input.targets as unknown[])[0] } : {}), ...(input.point ? { point: input.point } : {}) };
    if (input.action === 'cast' && typeof input.spellId === 'string' && input.spellId.startsWith('item-')) input = { ...input, itemId: input.spellId.slice(5) };
    const no = me && category === 'battle' ? shotProblem(scene, me.id, attacksNow, mySheet, input) : null; if (no) { setMessage(no); return false; }
    const key = JSON.stringify(input);
    if (pendingRef.current) return later(key, () => self.current!.sceneAction(input));
    running.current = key;
    pendingRef.current = true; setPending(true);
    try {
      const r = await api.sceneTurn({ sceneId: scene.scene.id, ...input }); playDeed(input); setLastWalk(null); if (!r.synced) game.online?.refresh();
      const again = me && lastActOf(input, { attacks: attacksNow, sheet: mySheet, figures: scene.figures ?? [] });
      if (me && again) { setLast(again); saveLast(me.id, again); }
      return true;
    } catch { game.online?.refresh(); return false; }
    finally { pendingRef.current = false; setPending(false); next(); }
  }
  self.current = { sceneAction, move, again: (x, y, alt) => walkTo.current(x, y, alt) };
  function figureClick(id: string) {
    if (!me || moveMode) return;
    const f = (scene?.figures ?? []).find(x => x.kind === 'enemy' && x.id === id);
    if (!f || f.condition === 'down' || f.side === 'ally') return;
    if (attackIndex !== null) { setAttackIndex(null); void sceneAction({ action: 'attack', tokenId: me.id, enemyId: id, attackIndex }); return; }
    setTarget(id);
  }
  const enemiesInSight = (scene.figures ?? []).filter(f => f.kind === 'enemy' && f.condition !== 'down');
  // Shillelagh on: the staff attacks with Wisdom and a d8 (the server applies the same rule)
  const attacksNow = mySheet && me ? withShillelagh(attacks, mySheet, !mySheet.wildShape && !!scene.self?.[me.id]?.effects.some(e => e.key === 'shillelagh')) : attacks;
  // APEX 1.4 map interaction (shared with the GM acting for a character): reach, path, LoS, right-click rules
  const acting = category === 'battle' && (myTurn || free);
  // APEX 4.1 – the stance (what a right-click does): the one chosen, else the first way to fight with what is in the hands
  const ways = stancesOf(attacksNow as Parameters<typeof stancesOf>[0]), stance: Standard | null = standard?.k === 'attack' && ways.some((x) => x.index === standard.i) ? standard : ways.length ? { k: 'attack', i: ways[0].index } : null;
  // APEX 4.2 – a spell is held, aimed, and let go: the first click chooses the target, the second (or Enter) casts
  const letGo = (input: Record<string, unknown>) => { setAimed(null); setReady(null); setSpellTargets(() => []); void sceneAction(input); };
  const spotOf = (input: Record<string, unknown>) => { const t = (input.targets as Array<{ kind: string; id?: string; tokenId?: string }> | undefined)?.[0]; return t ? (t.kind === 'pc' ? `pc-${t.tokenId}` : `npc-${t.id}`) : (input.point as { x: number; y: number } | undefined) ?? null; };
  const takeAim = (input: Record<string, unknown>): Promise<boolean> => { const at = spotOf(input), was = aimed ? spotOf(aimed.input) : null, near = at && was && (typeof at === 'string' || typeof was === 'string' ? at === was : Math.hypot(at.x - was.x, at.y - was.y) < 40); if (!at || near) { letGo(near ? aimed!.input : input); return Promise.resolve(true); } const id = typeof at === 'string' ? at.slice(at.indexOf('-') + 1) : ''; setAimed({ input, key: `${String(input.spellId)}`, label: id === me?.id ? 'yourself' : id ? (scene.figures ?? []).find((f) => f.id === id || f.tokenId === id)?.name ?? 'the target' : 'this spot' }); justAimed.current = true; queueMicrotask(() => { justAimed.current = false; }); return Promise.resolve(true); };
  const keepReady: typeof setReady = (r) => { if (r === null && justAimed.current) return; setAimed(null); setReady(r); };
  // a power around oneself needs no target: it is aimed as soon as it is in hand
  const around = powerOf(ready?.kind === 'spell' ? ready.spellId : undefined); aimAtSelf.current = around && me && (around.aim === 'self' || around.aim === 'around') ? () => setAimed({ input: { action: 'cast', tokenId: me.id, spellId: `power-${around.id}`, slotLevel: 0, targets: [{ kind: 'pc', tokenId: me.id }] }, label: around.aim === 'around' ? `everybody ${around.who === 'allies' ? 'on your side ' : around.who === 'enemies' ? 'hostile ' : ''}within ${around.area} ft` : 'yourself', key: around.id }) : null;
  confirmRef.current = aimed ? (yes) => (yes ? letGo(aimed.input) : setAimed(null)) : null;
  const base: SceneInteraction = category !== 'battle' || !me ? {} : pcInteraction({
    snapshot: scene, encounter: liveEncounter, tokenId: me.id, name: me.name, sheet: mySheet, attacks: attacksNow, acting, canMove, remaining: free ? null : remaining,
    ready, setReady: keepReady, standard: stance, fixed: !!stance, setStandard, sneakHeld: !sneakOn, token: game.view.tokens.find((t) => t.id === me.id)?.details,
    setSpellTargets, act: (input) => (input.action === 'cast' && ready?.kind === 'spell' && !atOnce ? takeAim(input) : sceneAction(input)), move: (x, y, alt, way) => move(x, y, true, alt, way),
    openTargetMenu: (id) => setTarget(id), notify: setMessage,
    focusKey: myTurn && liveEncounter ? `${liveEncounter.id}:${liveEncounter.turnSerial ?? 0}` : null,
    dash: dashOptions(liveEncounter, pcActor(me.id), mv, mySheet, myTurn),
  });

  walkTo.current = (x, y, alt) => (base.walkTo ?? ((a, b, c) => move(a, b, true, c)))(x, y, alt);
  const gear = myDetails?.equipment, otherMain = gear && myDetails?.inventory.find((x) => x.id === gear.slots[gear.activeSet === 1 ? 'main2' : 'main1'])?.name;
  const swap = !me || !gear ? undefined : { name: otherMain, run: () => { const b = liveEncounter && budgetOf(liveEncounter, pcActor(me.id)); if (b && myTurn && !interactionsLeft(b)) { blink('interact'); return; } setReady(null); void game.dispatch({ type: 'setWeaponSet', tokenId: me.id, set: gear.activeSet === 1 ? 2 : 1 }); } };
  const setOrb = async (source: OrbSource | null) => { if (!me) return; const r = await game.sheets.load(me.id); if (r.ok) await game.sheets.save(me.id, { ...r.sheet.sheet, orbs: { primary: source, secondary: null } }, r.sheet.version); };
  const readySpell = ready?.kind === 'spell' ? mySheet?.spells.find((x) => x.id === ready.spellId) : undefined;
  if (me && readySpell) base.holding = { tokenId: me.id, name: powerOf(readySpell.id)?.like ?? readySpell.name, level: readySpell.level, cls: casterClass(mySheet), element: elementOf(`${withSrdMechanics(readySpell).description.match(/\d+d\d+ (\w+) damage/)?.[1] ?? ''} ${readySpell.name}`, true) , ...(aimed ? { aim: spotOf(aimed.input) } : {}) };
  if (aimed && base.areaAt && aimed.input.point) { const spot = base.areaAt(aimed.input.point as { x: number; y: number }); base.areaAt = () => spot; }
  // APEX 3.4 – the chest and the Obelisk of camp and hideout open with a click
  const homeMap = openWindow && category === 'battle' && !liveEncounter && !ready ? (scene.scene.map as SceneMap) : null;
  const shops = game.view.merchants ?? [], stalls = homeMap?.hex && shops.length && /^Group hideout/i.test(scene.scene.name) ? traderSpots(shops.length) : [], shopAt = (key: string) => shops[stalls.findIndex((s) => distance(parseKey(key as HexKey), s) <= 1)];
  const graveAt = (key: string) => (homeMap?.hex && /^Group hideout/i.test(scene.scene?.name ?? '') ? game.view.graves?.find((g) => g.hex === key) : undefined);
  const gate = async (key: string) => { const group = /^Group hideout/i.test(scene.scene?.name ?? ''); try { const r = await api.downtimeAction(group ? { action: 'gate', portal: portalOf(key) } : { action: 'joinGroup' }); if (r.message) noteDone(); game.online?.refresh(); } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); } };
  const standsAt = (key: string): 'chest' | 'obelisk' | 'shop' | 'grave' | 'gate' | 'bed' | 'runes' | null => { if (graveAt(key)) return 'grave'; if (shopAt(key)) return 'shop'; const id = homeMap?.hex ? tileLookup(homeMap)(key)?.id : undefined; return id === 'crates' || id === 'chest' ? 'chest' : id === 'obelisk' ? 'obelisk' : id === RUNES ? 'runes' : id === GATE && /^(Group hideout|Hideout ·)/i.test(scene.scene?.name ?? '') ? 'gate' : isBed(id) && /^(Group hideout|Hideout ·|Camp ·)/i.test(scene.scene?.name ?? '') ? 'bed' : null; };
  const lieDown = async (hex: string) => { if (!me) return; try { await api.restAction({ action: 'sleep', tokenId: me.id, hex }); game.online?.refresh(); } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); } };
  /** APEX 4.8 – first the figure goes there, then something happens: one stands beside what one uses. */
  const reachThing = async (k: string) => {
    const w = standsAt(k), at = scene.motion?.tokens.find((t) => t.tokenId === me?.id) ?? scene.spawn; if (!w || !me || !homeMap?.hex || !at) return;
    const near = w === 'shop' ? 2 : 1, goal = w === 'shop' ? stalls.find((s) => distance(parseKey(k as HexKey), s) <= 1)! : parseKey(k as HexKey);
    if (w !== 'bed' && distance(hexAt(homeMap, at), goal) > near) {
      const busy = new Set([...(scene.figures ?? []).filter((f) => f.tokenId !== me.id && f.condition !== 'down').map((f) => hexKey(hexAt(homeMap, f))), ...stalls.map(hexKey)]), c = hexCentre(homeMap, goal), spot = approachHex(homeMap, at, c, near * 5, busy, null);
      if (!spot) { setMessage('There is no way there.'); return; } if (!(await walkTo.current(spot.x, spot.y))) return; if (!(await arrived(me.id))) return; // sent somewhere else meanwhile
    } else if (!(await arrived(me.id))) return; // it is there on paper, but its feet are still on the way
    if (w === 'grave') setGrave(graveAt(k)!.id); else if (w === 'gate') await gate(k); else if (w === 'bed') await lieDown(k); else { using.current = { hex: goal, near }; openWindow!(w, w === 'shop' ? shopAt(k)?.id : undefined); }
  };
  const THING = { runes: ['⬡', 'obelisk'], bed: ['💤', 'bed'], gate: ['🌀', 'portal'], chest: ['🧰', 'chest'], grave: ['🧰', 'chest'], shop: ['⚖', 'trade'], obelisk: ['◭', 'obelisk'] } as const;
  const portalName = (k: string) => homeMap?.nodes.find((n) => n.id.startsWith('portal-') && hexKey(hexAt(homeMap, n)) === k)?.label;
  const interaction: SceneInteraction = !homeMap ? base : { ...base,
    intentAt: (k, aim) => { const w = standsAt(k); return w ? { icon: THING[w][0], cursor: THING[w][1], label: w === 'bed' ? 'Lie down to sleep' : w === 'runes' ? 'The rune table' : w === 'gate' ? `${portalName(k) ?? 'A sleeping portal'}` : w === 'grave' ? `What ${graveAt(k)!.name} left behind` : w === 'chest' ? 'Open your chest' : w === 'shop' ? `Trade with ${shopAt(k)?.name ?? 'the merchant'}` : 'The Obelisk', tone: 'move' } : base.intentAt?.(k, aim) ?? null; },
    menuAt: (k, p) => (standsAt(k) ? null : base.menuAt?.(k, p) ?? null),
    onHexContext: (k, p) => { if (standsAt(k)) void reachThing(k); else base.onHexContext?.(k, p); } };
  const clickThing = homeMap?.hex ? (x: number, y: number) => { const k = hexKey(hexAt(homeMap, { x, y })); if (standsAt(k)) void reachThing(k); } : undefined;
  /** Sent there from a button somewhere else (the chest, a stall, the portal). */
  const fetchThing = (what: string) => { if (!homeMap?.hex) return false; const from = hexAt(homeMap, scene.motion?.tokens.find((t) => t.tokenId === me?.id) ?? scene.spawn ?? { x: 0, y: 0 }), all = what === 'shop' ? stalls.map(hexKey) : [...decodeTiles(homeMap.hex).keys()].filter((k) => standsAt(k) === what); const k = all.sort((a, b) => distance(parseKey(a), from) - distance(parseKey(b), from))[0]; if (!k) return false; void reachThing(k); return true; };
  errandRef.current = fetchThing;

  // APEX 3.6 – the map answers: look, open, light, topple … (only with empty hands and on one's own turn)
  const handled = category === 'battle' && me && scene.scene.map && (scene.scene.map as SceneMap).hex && acting && !ready && !pick ? scene.scene.map as SceneMap : null;
  if (handled && me) {
    const at = scene.motion?.tokens.find((t) => t.tokenId === me.id) ?? (scene.figures ?? []).find((f) => f.kind === 'pc' && f.tokenId === me.id) ?? scene.spawn ?? null, plain = { menuAt: interaction.menuAt, intentAt: interaction.intentAt, go: interaction.onHexContext };
    const busyAt = (h: string) => (scene.figures ?? []).some((f) => f.condition !== 'down' && hexKey(hexAt(handled, f)) === h);
    const thingsOf = (k: string) => (!at || standsAt(k) ? null : thingMenu({ map: handled, from: at, busy: (h) => (scene.figures ?? []).some((f) => f.condition !== 'down' && hexKey(hexAt(handled, f)) === h) || (scene.items ?? []).some((i) => hexKey(hexAt(handled, i)) === h),
      act: (deed, hex) => void sceneAction({ action: 'thing', deed, hex, tokenId: me.id }), ...(free || remaining ? { walk: (x: number, y: number) => void walkTo.current(x, y) } : {}) }, k));
    // APEX 4.7 – the animals of the land can be petted (they roam two hexes round their place)
    const pets = (k: string): MapMenuItem[] => { if (!at || liveEncounter) return []; const h = parseKey(k as HexKey), n = handled.nodes.find((x) => x.kind === 'fauna' && distance(hexAt(handled, x), h) <= 1), f = n && faunaOf(n.species); if (!n || !f || f.behaviour === 'fly') return []; const near = distance(hexAt(handled, at), hexAt(handled, n)) <= 4, pet = () => void sceneAction({ action: 'pet', tokenId: me.id, node: n.id });
      return [{ icon: '🤚', label: `Pet the ${f.label.toLowerCase().replace(/ \(.*$/, '').split(' / ')[0]}`, ...(near ? { run: pet } : { note: 'walk there first', run: () => { const p = hexCentre(handled, h); void walkTo.current(p.x, p.y).then((ok) => { if (ok) pet(); }); } }) }]; };
    // APEX 4.9 – a bench, a chair: walk there and sit down
    const seats = (k: string): MapMenuItem[] => { if (!at || liveEncounter || game.mode !== 'online' || !isSeat(tileLookup(handled)(k)?.id) || busyAt(k)) return []; const h = parseKey(k as HexKey), sit = async () => { try { await api.restAction({ action: 'sit', tokenId: me.id, hex: k }); game.online?.refresh(); } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); } };
      return [{ icon: '🪑', label: 'Sit down', run: () => { if (distance(hexAt(handled, at), h) <= 1) { void sit(); return; } const spot = approachHex(handled, at, hexCentre(handled, h), 5, new Set((scene.figures ?? []).filter((f) => f.tokenId !== me.id && f.condition !== 'down').map((f) => hexKey(hexAt(handled, f)))), null); if (!spot) { setMessage('There is no way there.'); return; } void walkTo.current(spot.x, spot.y).then(async (ok) => { if (ok && (await arrived(me.id))) await sit(); }); } }]; };
    const menuOf = (k: string) => { const extra = at ? goodieMenu({ map: handled, goodies: scene.goodies, key: k, from: at, tokenId: me.id, act: (input) => void sceneAction(input), busy: busyAt, ...(free || remaining ? { walk: (x: number, y: number) => walkTo.current(x, y) } : {}) }) : [], rest = thingsOf(k); extra.push(...pets(k)); extra.unshift(...seats(k)); return extra.length ? [...extra, ...(rest ?? [])] : rest; };
    // APEX 4.10 – on a hex where an enemy still fights, a right-click means the enemy, and the pointer says so; once it has fallen,
    // whatever there is to search or to open under it (or under a friend) can be reached by a click on the figure as well
    const guarded = (k: string) => (scene.figures ?? []).some((f) => f.kind === 'enemy' && f.side !== 'ally' && f.condition !== 'down' && hexKey(hexAt(handled, f)) === k);
    { const menu = interaction.tokenMenu; interaction.tokenMenu = (id) => { const l = menu?.(id) ?? null, t = (scene.figures ?? []).find((f) => f.id === id || f.tokenId === id) ?? (id === me.id ? at : null), k = t && hexKey(hexAt(handled, t)); if (!k || guarded(k)) return l; const under = menuOf(k); return under?.length ? [...(l ?? []), ...under] : l; }; }
    interaction.menuAt = (k, p) => { const m = p.alt ? null : menuOf(k); return m ? withWay(m, plain.intentAt?.(k) ?? null, () => plain.go?.(k, p)) : plain.menuAt?.(k, p) ?? null; };
    interaction.intentAt = (k, aim) => { const m = aim || guarded(k) ? null : menuOf(k); const secret = scene.goodies?.find((g) => !g.open && hexKey(hexAt(handled, g)) === k); if (m && secret && m[0]?.note) return { icon: m[0].icon, label: m[0].label, note: m[0].note, tone: 'menu' }; return m ? { icon: '✋', label: `${tileLookup(handled)(k)?.label ?? 'Thing'}: right-click`, tone: 'menu' } : plain.intentAt?.(k, aim) ?? null; };
  }

  // APEX 4.9 – a look at what a companion wears (or oneself: the backpack)
  if (me && !ready && !pick) { const menu = interaction.tokenMenu; interaction.tokenMenu = (id) => { const l = menu?.(id) ?? null, t = (scene.figures ?? []).find((x) => x.kind === 'pc' && x.tokenId === id); return t && id !== me.id ? [...(l ?? []), { icon: '🔍', label: `Inspect ${t.name}`, note: 'what they wear', run: () => setInspect({ id, name: t.name }) }] : l; }; }

  // APEX 3.5 – walking off the edge: the GM is asked to let the land go on
  if (category === 'battle' && me && !/^Obelisk · /.test(scene.scene.name)) interaction.outside = (point) => [{ icon: '🗺', label: 'Walk on: ask the GM to extend the map', run: () => void sceneAction({ action: 'extendAsk', point }) }];

  // APEX 3.2 – “Again”: the same thing once more, or the same weapon / spell in hand when its target is gone
  const again = !me || !last || category !== 'battle' ? null : againOf(last, { figures: scene.figures ?? [], attacks: attacksNow, sheet: mySheet, act: (input) => void sceneAction(input), hand: setReady });
  const mineUndo = scene.undo?.[0];
  const walked = lastWalk && lastWalk.turn === turnKey && mv ? mv.spent - lastWalk.spent : 0;
  const undo = category !== 'battle' || !me ? null
    : mineUndo?.asked ? { label: mineUndo.label, asked: true, run: () => void sceneAction({ action: 'undo', id: mineUndo.id, cancel: true }) }
    : lastWalk && walked > 0 ? { label: `${me.name} moved ${Math.round(walked)} ft.`, asked: false, run: () => void sceneAction({ action: 'undoMove', tokenId: me.id, x: lastWalk.x, y: lastWalk.y, ft: walked }) }
    : mineUndo ? { label: mineUndo.label, asked: false, run: () => void sceneAction({ action: 'undo', id: mineUndo.id }) } : null;
  const sneaking = !!me && !!scene.self?.[me.id]?.effects.some((e) => e.key === 'hidden'), canSneak = category === 'battle' && !!me && !liveEncounter && !scene.dying?.[me.id];
  sneakKey.current = () => { if (canSneak && !pending) void sceneAction({ action: 'hide', actor: { kind: 'pc', tokenId: me!.id }, ...(sneaking ? { off: true } : {}) }); };
  const canAttack = category === 'battle' && (free || myTurn) && attacks.length > 0;
  const status = !mv ? '' : free ? 'Free movement – no initiative running.' : mv.mode === 'turn' ? (myTurn ? `Your turn · ${remaining.toFixed(0)} ft left` : mv.reason ?? 'Waiting for your turn.') : `${remaining.toFixed(1)} of ${mv.allowance.toFixed(1)} miles left today (day ${scene.clock?.day ?? 1}${scene.clock?.phase === 'night' ? ', night' : ''})`;
  if (category === 'battle' && me) {
    // APEX 1.9: the map in the centre, turn order and action bar over it, details docked to a side of the player's choice
    return <div className="player-scene" data-sneak-key={canSneak ? '' : undefined}>
      <BattleLayout windows label={scene.scene.name}
        floors={scene.floor && <FloorChip now={scene.floor.now} of={scene.floor.of} up={scene.floor.up && canMove} down={scene.floor.down && canMove} go={takeStairs} busy={pending} />}
        top={liveEncounter ? <InitiativeBar encounter={liveEncounter} tokens={game.view.tokens} myTokenId={me.id} figures={scene.figures} tone={sceneTone(scene.scene?.map?.palette)} /> : null}
        map={<><SceneSurface boss={guardian} merchantHere={shops} compact fight={liveEncounter} snapshot={shown} tokenId={me.id} name={me.name} color={me.color} tokenViews={game.view.tokens} turnIds={turnIds} reachBudget={pick ? mv?.allowance ?? 30 : !walk && (moveMode || (myTurn && canMove)) && !free ? remaining : null} onDestination={pick ? picked : moveMode ? move : clickThing} interaction={interaction} onFigureClick={figureClick} targets={attackIndex !== null ? enemiesInSight.map(f => f.id) : target ? [target] : undefined} />
          {inspect && <Inspect token={inspect} onClose={() => setInspect(null)} />}
          {grave && <GraveChest game={game} id={grave} tokenId={me.id} onClose={() => setGrave(null)} />}
          {/^(Hideout ·|Group hideout)/.test(scene.scene.name) && <div className="group-top"><GroupHome game={game} toPortal={() => { if (!fetchThing('gate')) void gate(''); }} /></div>}
          {aimed && readySpell && <div className="cast-confirm" role="dialog" aria-label="Cast the spell" data-testid="cast-confirm"><span><b>{readySpell.name}</b> → {aimed.label}</span><button type="button" className="btn btn-gold px-3 py-1" onClick={() => letGo(aimed.input)} data-testid="cast-now">Cast <kbd>⏎</kbd></button><button type="button" className="btn btn-ghost px-2 py-1" onClick={() => setAimed(null)}>Other target</button><label title="A right-click on the target casts immediately"><input type="checkbox" checked={atOnce} onChange={(e) => { setAtOnce(e.target.checked); try { localStorage.setItem('apex.castAtOnce', e.target.checked ? '1' : '0'); } catch { /* for this session only */ } }} /> always at once</label></div>}
          <DeathSaves dying={scene.dying?.[me.id]} name={me.name} tokenId={me.id} encounter={liveEncounter} pending={pending} act={(input) => void sceneAction(input)} endTurn={() => void endTurn()} woke={(scene.vitals?.[me.id]?.hp ?? 0) > 0} />
          {scene.dying && Object.keys(scene.dying).some((id) => id !== me.id) && <div className="fallen-corner"><FallenFriends dying={scene.dying} mine={me.id} names={(id) => (scene.figures ?? []).find((f) => f.tokenId === id)?.name ?? 'A friend'} help={(id) => { const f = (scene.figures ?? []).find((x) => x.tokenId === id), a = scene.motion?.tokens.find((t) => t.tokenId === me.id), m = scene.scene?.map; if (!f || !a || !m || scene.dying?.[me.id]) return null; const feet = distance(hexAt(m, a), hexAt(m, f)) * 5; return { feet, list: helpOptions({ me: me.id, target: id, name: f.name, feet, items: game.view.tokens.find((t) => t.id === me.id)?.details?.inventory ?? [], sheet: mySheet, stable: scene.dying?.[id]?.stable }) }; }} canAct={!pending && (free || myTurn)} act={(input) => void sceneAction(input)} /></div>}
        </>}
        dock={(bar) => <>
          <PlayerCombat run={(c) => void game.dispatch(c)} sneakOn={sneakOn} setSneakOn={setSneakOn} again={again} standard={stance} setStandard={setStandard} swap={swap} onOrb={(source) => void setOrb(source)} pickSpot={pickSpot} picking={!!pick} snapshot={scene} encounter={liveEncounter} tokenId={me.id} sheet={mySheet} attacks={attacksNow} myTurn={myTurn} free={free} pending={pending} act={(input) => void sceneAction(input)} token={game.view.tokens.find((t) => t.id === me.id)?.details} reactionPrefs={game.view.tokens.find((t) => t.id === me.id)?.details?.reactionPrefs} onReactionPref={(kind, mode) => void game.dispatch({ type: 'setReactionPref', tokenId: me.id, kind, mode })} target={target} setTarget={setTarget} ready={ready} setReady={setReady} spellTargets={spellTargets} setSpellTargets={setSpellTargets} movement={mv && mv.mode === 'turn' ? { allowance: mv.allowance, spent: mv.spent, dashed: mv.dashed } : null} barTarget={bar} undo={undo} torch={{ on: !!scene.torch, toggle: () => void sceneAction({ action: 'torch', tokenId: me.id, on: !scene.torch }) }} onEndTurn={() => void endTurn()} onTargetFigure={(id) => interaction.onTokenContext?.(id)} />
          {canAttack && attackIndex !== null && <p className="text-xs text-gold-200">{enemiesInSight.length ? 'Click an enemy on the map.' : 'No enemy in sight.'}</p>}
          {pick && <p className="text-gold-200">Click the hex you want to go to. <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setPick(null)}>Cancel</button></p>}
          {moveMode && <p>Choose a destination on the map. The server checks your path, terrain, walls and {free ? 'nothing else – movement is free' : 'your speed this turn'}.</p>}
          {uncertain && <button className="btn btn-ghost" disabled={pending} onClick={() => void send(uncertain)}>Verify or retry previous movement</button>}
          <ol className="combat-log pop-log" data-testid="combat-log">{(scene.combatLog ?? []).slice().reverse().map(l => <li key={l.id}>{l.text}</li>)}{!scene.combatLog?.length && <li>Nothing has happened yet.</li>}</ol>
          {!!game.view.sceneAnnouncements.length && <section className="space-y-2" aria-label="Scene announcements">
            {game.view.sceneAnnouncements.map(item => <article key={item.id} className="rounded-lg border border-gold-700/60 bg-ink-950/90 p-3"><p className="eyebrow">Scene event</p><h2 className="font-display text-lg text-gold-200">{item.title}</h2><p className="whitespace-pre-wrap text-sm text-marble-200">{item.text}</p></article>)}
          </section>}
        </>} />
    </div>;
  }
  return <div className="player-scene">
    {liveEncounter && <InitiativeBar encounter={liveEncounter} tokens={game.view.tokens} myTokenId={me?.id ?? null} />}
    {['battle', 'region'].includes(category) && <div className="journal-toolbar">
      <button className="btn btn-gold" disabled={pending || !!uncertain || !canMove} aria-pressed={moveMode} onClick={() => setMoveMode(!moveMode)}>{moveMode ? 'Cancel movement' : 'Move your character'}</button>
      {myTurn && <button className="btn btn-gold" disabled={pending} onClick={() => void endTurn()} data-testid="end-turn">End turn</button>}
      {category === 'battle' && me && <button className="btn btn-ghost" disabled={pending} aria-pressed={!!scene.torch} onClick={() => void sceneAction({ action: 'torch', tokenId: me.id, on: !scene.torch })} data-testid="torch">{scene.torch ? '🔥 Put out light' : '🕯 Light a torch'}</button>}
      <span role="status" data-testid="movement-status">{status}</span>
    </div>}
    {category === 'battle' && me && <PlayerCombat run={(c) => void game.dispatch(c)} pickSpot={pickSpot} picking={!!pick} snapshot={scene} encounter={liveEncounter} tokenId={me.id} sheet={mySheet} attacks={attacksNow} myTurn={myTurn} free={free} pending={pending} act={(input) => void sceneAction(input)} token={game.view.tokens.find((t) => t.id === me.id)?.details} reactionPrefs={game.view.tokens.find((t) => t.id === me.id)?.details?.reactionPrefs} onReactionPref={(kind, mode) => void game.dispatch({ type: 'setReactionPref', tokenId: me.id, kind, mode })} target={target} setTarget={setTarget} ready={ready} setReady={setReady} spellTargets={spellTargets} setSpellTargets={setSpellTargets} movement={mv && mv.mode === 'turn' ? { allowance: mv.allowance, spent: mv.spent, dashed: mv.dashed } : null} />}
    {canAttack && attackIndex !== null && <p className="text-xs text-gold-200">{enemiesInSight.length ? 'Click an enemy on the map.' : 'No enemy in sight.'}</p>}
    {!!scene.combatLog?.length && <details className="combat-log" open><summary>Combat log</summary><ol>{scene.combatLog.slice().reverse().map(l => <li key={l.id}>{l.text}</li>)}</ol></details>}
    {moveMode && <p>Choose a destination on the map. The server checks your path, terrain, walls and {free ? 'nothing else – movement is free' : mv?.mode === 'turn' ? 'your speed this turn' : 'how far you can travel today'}.</p>}
    {uncertain && <button className="btn btn-ghost" disabled={pending} onClick={() => void send(uncertain)}>Verify or retry previous movement</button>}
    {!!game.view.sceneAnnouncements.length && <section className="mx-auto my-2 w-full max-w-4xl space-y-2" aria-label="Scene announcements">
      {game.view.sceneAnnouncements.map(item => <article key={item.id} className="rounded-lg border border-gold-700/60 bg-ink-950/90 p-3"><p className="eyebrow">Scene event</p><h2 className="font-display text-lg text-gold-200">{item.title}</h2><p className="whitespace-pre-wrap text-sm text-marble-200">{item.text}</p></article>)}
    </section>}
    <SceneSurface boss={guardian} snapshot={shown} tokenId={me?.id} name={me?.name} color={me?.color} tokenViews={game.view.tokens} turnIds={turnIds} reachBudget={pick ? mv?.allowance ?? 30 : !walk && (moveMode || (myTurn && canMove)) && !free ? remaining : null} onDestination={pick ? picked : moveMode ? move : undefined} interaction={interaction} onFigureClick={figureClick} targets={attackIndex !== null ? enemiesInSight.map(f => f.id) : target ? [target] : undefined} />
    {category === 'world' && scene.travel && <WorldTravel sceneId={scene.scene.id} sceneRevision={scene.scene.revision} assignmentRevision={scene.assignmentRevision} map={scene.scene.map} travel={scene.travel} onChanged={() => game.online?.refresh()} />}
    <p>The Game Master controls scene transitions{category === 'region' ? ', day and night' : category === 'battle' ? ' and initiative' : ''}.</p>
  </div>;
}

/** Turn order across the top of the map: portraits in initiative order, the active turn (or block) highlighted. */
export function InitiativeBar({ encounter, tokens, myTokenId, onSelect, elites, figures, tone }: { encounter: NonNullable<GameApi['view']['sceneEncounter']>; tokens: GameApi['view']['tokens']; myTokenId: string | null; onSelect?: (p: { id: string; tokenId?: string }) => void; elites?: Set<string>; /** APEX 2.9 – the creatures on the map (their pictures) and the land's colour */ figures?: SceneFigure[]; tone?: string }) {
  const live = new Set(activeActors(encounter));
  const block = new Set(blockOf(encounter));
  const pictures = useNpcPictures(encounter.participants, figures, tone);
  return <section className="initiative-bar" aria-label={`Initiative, round ${encounter.round}`} data-testid="initiative-bar">
    <span className="initiative-round">Round {encounter.round}</span>
    <ol>{encounter.participants.map((p) => {
      const t = p.tokenId ? tokens.find(x => x.id === p.tokenId) : undefined;
      const pic = pictures[p.id];
      const elite = elites?.has(p.id) || figures?.some((f) => `npc-${f.id}` === p.id && f.elite);
      // APEX 2.9: pictures only – the name and initiative show on hover
      return <li key={p.id} aria-current={live.has(p.id) ? 'true' : undefined} aria-label={`${p.name}, initiative ${p.initiative}`} className={`${p.tokenId && p.tokenId === myTokenId ? 'is-mine' : ''} ${block.has(p.id) && !live.has(p.id) ? 'opacity-50' : ''} ${onSelect ? 'cursor-pointer' : ''}`} title={`${p.name} · initiative ${p.initiative}${block.has(p.id) && !live.has(p.id) ? ' · done' : ''}`} onClick={onSelect ? () => onSelect(p) : undefined}>
        {t ? <CharacterPortrait tokenId={t.id} portraitV={t.portraitV} online color={t.color} accent={t.accent} initials={t.initials} name={t.name} size={48} />
          : pic ? <img className={`initiative-pic ${elite ? 'is-elite' : ''}`} src={pic} alt="" draggable={false} data-testid="initiative-picture" />
          : <span className={`initiative-npc ${elite ? 'is-elite' : ''}`} aria-hidden>{figures && !figures.some((f) => `npc-${f.id}` === p.id) ? '?' : elite ? '🐉' : '⚔'}</span>}
        {elite && <span className="initiative-crown" aria-hidden>♛</span>}
        <em>{p.initiative}</em>
      </li>;
    })}</ol>
  </section>;
}

/** Pictures of the creatures in the turn order (rendered lazily with the 3D kit, cached). */
function useNpcPictures(participants: Array<{ id: string }>, figures: SceneFigure[] | undefined, tone?: string): Record<string, string> {
  const [pics, setPics] = useState<Record<string, string>>({});
  const want = (figures ?? []).filter((f) => f.kind === 'enemy' && participants.some((p) => p.id === `npc-${f.id}`));
  const sig = JSON.stringify(want.map((f) => [f.id, f.look, f.breed, f.creature, f.seed, f.sex, f.name, f.color]));
  useEffect(() => {
    if (!want.length) return;
    let live = true;
    void import('./map/figureSnapshot').then(async ({ figurePortrait }) => {
      for (const f of want) {
        const url = await figurePortrait({ tokenId: f.id, x: 0, y: 0, name: f.name, color: f.color, enemy: { icon: f.icon ?? '?', condition: 'healthy', size: f.size, build: f.build, look: f.look, breed: f.breed, creature: f.creature, sex: f.sex, seed: f.seed } }, tone);
        if (!live) return; if (url) setPics((o) => (o[`npc-${f.id}`] === url ? o : { ...o, [`npc-${f.id}`]: url }));
      }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [sig, tone]); // eslint-disable-line react-hooks/exhaustive-deps
  return pics;
}
