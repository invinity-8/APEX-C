/**
 * Player combat controls on a battle map (APEX 1.1): turn economy (action, bonus action, reaction), a movement bar,
 * the standard actions (Dash, Disengage, Dodge …), a target menu when an enemy is clicked (weapon attacks with
 * range, spells with slot choice / upcasting) and the opportunity-attack prompt. The server checks every rule.
 */
import { NEAR_LABEL } from '../game/alertness';
import { canHideFrom, offHandNow } from './pcInteraction';
import { classLevel } from '../game/abilities';
import { ammoLeft, ammoOf } from '../game/ammunition';
import type { Item } from '../game/types';
import { BarCustomize, OwnButtonForm } from './BarCustomize';
import { useBarPrefs, useOwnButtons, type BarPrefs, type OwnButton } from './barPrefs';
import { sameStandard, type Standard } from './attackChoice';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import type { SceneSnapshot } from '../server/sceneRuntime';
import type { SceneEncounter } from '../game/types';
import type { CharacterSheet, SheetAttack } from '../game/sheet';
import { STANDARD_ACTIONS, budgetOf, characterLevel, ordinal, pcActor, planSpell, reactionUsed, spellSlots } from '../game/sceneActions';
import { parseRangeFt } from '../game/sceneCombat';
import { damageRange, useOf } from '../game/potions';
import { hexAt } from '../campaign/hexScene';
import { distance } from '../game/hex';
import { flanks } from '../game/combatEffects';
import { ReadyPanel, type ReadyWhat } from './ReadyPanel';
import { spellCount, spellEffectOf, supportive } from '../game/spellEffects';
import { battleFeatures } from '../game/classFeatures';
import { CONDITION_TEXT, type ConditionId } from '../game/combatEffects';
import { beastsFor } from '../game/beastCatalog';
import { formAllowed, wildShapeLevel } from '../game/abilities';

const beastOptions = (sheet: CharacterSheet | null) => { const lvl = sheet ? wildShapeLevel(sheet) ?? 0 : 0; return beastsFor(undefined).filter((b) => !formAllowed(b, lvl)); };
import { parseArea } from '../campaign/hexArea';
import { beastIcon } from './map/effectIcons';
import { DockButtons, useDrawer, useDrawerFor } from './BattleLayout';
import { Orb, ORB_COLOURS } from './ResourceOrbs';
import { effectiveOrbs, orbValue } from '../game/resources';
import { TargetStrip } from './TargetStrip';
import { attackIcon, combatStatus, handHint } from './combatStatus';
import { MODE_LABEL, REACTION_KINDS, REACTION_LABEL, modesFor, offerFor, reactionMode, type ReactionKind, type ReactionMode, type ReactionPrefs } from '../game/reactionPrefs';

/** The attack or spell "in hand": its range is shown on the map, area spells are aimed with a right-click. */
export type ReadyAction = { kind: 'attack'; index: number } | { kind: 'spell'; spellId: string; slotLevel: number }
  /** APEX 3.4 – shove (away or to the ground), a jump, something to throw or to give */
  | { kind: 'shove'; mode: 'push' | 'prone' } | { kind: 'jump' } | { kind: 'item'; itemId: string; name: string; throws: boolean } | null;

interface Props {
  /** APEX 3.2 – the last thing done, once more. */
  again?: { label: string; icon: string; title: string; run: () => void } | null;
  /** APEX 3.2 – the ★ attack (used by a right-click while nothing is in hand). */
  standard?: Standard | null;
  /** The character (ammunition in the pack). */
  token?: { inventory: Item[]; ammoOut?: string[] };
  snapshot: SceneSnapshot;
  encounter: SceneEncounter | null;
  tokenId: string;
  sheet: CharacterSheet | null;
  attacks: SheetAttack[];
  myTurn: boolean;
  free: boolean;
  pending: boolean;
  act: (input: Record<string, unknown>) => void;
  /** Enemy (figure id) clicked on the map – opens the target menu. */
  target: string | null;
  setTarget: (id: string | null) => void;
  movement: { allowance: number; spent: number; dashed?: boolean } | null;
  ready: ReadyAction;
  setReady: (r: ReadyAction) => void;
  spellTargets: Array<{ kind: 'pc'; tokenId: string; name: string } | { kind: 'npc'; id: string; name: string }>;
  setSpellTargets: (t: Props['spellTargets']) => void;
  /** APEX 1.9: the battle layout's hotbar slot over the map – the action bar renders there (portal). */
  barTarget?: HTMLElement | null;
  /** End this character's turn (shown as the big button in the action bar). */
  /** APEX 3.9 – Sneak Attack: used by itself, or held back for a later attack */
  sneakOn?: boolean; setSneakOn?: (on: boolean) => void;
  onEndTurn?: () => void;
  /** APEX 2.0: act on a figure from the target strip (same as right-clicking it on the map). */
  onTargetFigure?: (id: string) => void;
  /** APEX 2.9 – the character's reaction settings and how to change them. */
  reactionPrefs?: ReactionPrefs;
  onReactionPref?: (kind: ReactionKind, mode: ReactionMode) => void;
  /** APEX 3.0 – take back the last action (the GM approves). */
  undo?: { label: string; asked: boolean; run: () => void } | null;
  /** APEX 3.1 – pick a hex on the map (readied move). */
  /** A hex is being picked right now. */
  picking?: boolean;
  pickSpot?: (done: (to: { x: number; y: number }) => void) => void;
  /** The carried light: shown with the other actions. */
  torch?: { on: boolean; toggle: () => void };
}

export function PlayerCombat(given: Props) {
  // a click while the server still answers waits its turn (PlayerScene queues it) – the buttons stay usable
  const waiting = given.pending, p = given.again === undefined ? given : { ...given, pending: false };
  const [prefs, setPrefs] = useBarPrefs();
  const [customize, setCustomize] = useState(false);
  const [own, setOwn] = useOwnButtons(given.tokenId);
  const [ownOpen, setOwnOpen] = useState(false);
  const { snapshot, encounter, tokenId, sheet } = p;
  const map = snapshot.scene?.map;
  const me = snapshot.motion?.tokens.find((t) => t.tokenId === tokenId) ?? snapshot.spawn;
  const figures = snapshot.figures ?? [];
  const enemy = p.target ? figures.find((f) => f.id === p.target) : null;
  const feetTo = (to: { x: number; y: number }) => (map?.hex && me ? distance(hexAt(map, me), hexAt(map, to)) * 5 : null);
  const actor = pcActor(tokenId);
  const b = budgetOf(encounter, actor);
  const canAct = p.free || p.myTurn;
  const [bonus, setBonus] = useState(false);
  const [adv, setAdv] = useState<'' | 'adv' | 'dis'>('');
  const [smite, setSmite] = useState(0);
  const me2 = snapshot.self?.[tokenId];
  const hidden = !!me2?.effects.some((e) => e.key === 'hidden');
  const rogue = !!sheet?.abilities.some((x) => /sneak attack/i.test(x.name));
  const sneakOn = p.sneakOn ?? true, setSneakOn = (on: boolean) => p.setSneakOn?.(on);
  const sneakDie = rogue && sheet ? `${Math.ceil((classLevel(sheet, 'rogue') ?? 1) / 2)}d6` : '';
  const features = sheet ? battleFeatures(sheet) : [];
  const canSmite = !!sheet?.abilities.some((x) => /divine smite/i.test(x.name));
  const [slot, setSlot] = useState<Record<string, number>>({});
  const [spellOpen, setSpellOpen] = useState(false);
  const [readyOpen, setReadyOpen] = useState(false);
  const reactions = snapshot.reactions ?? [];
  const readied = me2?.readied;
  const melee = p.attacks.map((a, i) => ({ a, i })).filter(({ a }) => !parseRangeFt(`${a.range} ${a.notes}`).rangeFt);
  const [reactWith, setReactWith] = useState(0);
  const slots = sheet ? spellSlots(sheet) : [];
  const beast = sheet?.wildShape;
  // no spellcasting in Wild Shape (until druid level 18)
  const spells = (beast ? [] : sheet?.spells ?? []).filter((s) => s.level === 0 || s.prepared).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const lvl = sheet ? characterLevel(sheet) : 1;
  const slotFor = (id: string, level: number) => slot[id] ?? (level === 0 ? 0 : slots.find((s) => s.level >= level && s.current > 0)?.level ?? level);
  const moveTotal = p.movement ? Math.max(p.movement.allowance, 1) : 0;
  const moveLeft = p.movement ? Math.max(0, p.movement.allowance - p.movement.spent) : 0;

  const friends = figures.filter((x) => (x.kind === 'pc' && x.tokenId !== tokenId) || (x.kind === 'enemy' && x.side === 'ally'));
  const hastedNow = !!me2?.effects.some((e) => e.key === 'haste') && !b.hasted;
  // APEX 2.6 – in your turn, buttons whose action / bonus action is spent disappear (instead of greying out)
  const turnLive = !!encounter && p.myTurn;
  const bonusGone = turnLive && !!b.bonus;
  // APEX 3.0 – with Cunning Action (and the like) Dash, Disengage and Hide take the bonus action by themselves once the action is spent
  const cunning = !!sheet?.abilities.some((x) => /cunning action|step of the wind|nimble escape/i.test(x.name));
  const viaBonus = (id: string) => !!encounter && cunning && !b.bonus && ['dash', 'disengage', 'hide'].includes(id) && (bonus || (!!b.action && !hastedNow));
  const standard = (id: string) => p.act({ action: 'standard', actor: { kind: 'pc', tokenId }, act: id, viaBonus: viaBonus(id) });
  const spentFor = (id: string) => (viaBonus(id) ? false : !!b.action && !(hastedNow && ['dash', 'disengage', 'hide', 'useObject'].includes(id)));
  const hideNow = () => p.act({ action: 'hide', actor: { kind: 'pc', tokenId }, ...(hidden ? { off: true } : encounter ? { viaBonus: viaBonus('hide') } : {}) });
  // things on the ground within reach
  // APEX 3.1 – Ready: what can be prepared; an attack or a harmful spell needs its target when it goes off
  const readiedSpell = readied?.kind === 'spell' ? spells.find((x) => x.name === readied.label) : undefined;
  const needsTarget = !!readied && (readied.kind === 'attack' || (readied.kind === 'spell' && !!readiedSpell && !supportive(readiedSpell)));
  const readyOptions: ReadyWhat[] = [
    ...p.attacks.map((a, index): ReadyWhat => { const r = parseRangeFt(`${a.range} ${a.notes}`); return { kind: 'attack', index, label: a.name.replace(' (equipped)', ''), rangeFt: r.rangeFt ?? r.reachFt }; }),
    ...spells.flatMap((sp): ReadyWhat[] => {
      const plan = sheet ? planSpell(sheet, sp.id, slotFor(sp.id, sp.level), lvl) : { error: '' };
      return 'error' in plan || plan.bonusAction || plan.reaction || /minute|hour/i.test(sp.castingTime) ? [] : [{ kind: 'spell', id: sp.id, level: sp.level, label: sp.name, rangeFt: plan.rangeFt ?? parseArea(`${sp.range} ${sp.description}`)?.sizeFt ?? 60, support: supportive(sp) }];
    }),
    { kind: 'move', label: 'Move', rangeFt: 30 }, { kind: 'other', label: 'Something else', rangeFt: 60 },
  ];
  const near = (snapshot.items ?? []).filter((it) => (feetTo(it) ?? 99) <= 5);
  const mineLying = (snapshot.items ?? []).filter((it) => it.mine);
  const toGather = mineLying.length + (me2?.ammoBack ?? 0);
  // APEX 3.1 – who (of the enemies you see) would notice you hiding here
  const watchers = canHideFrom(snapshot, me ?? null, figures);
  const readySpellNow = p.ready?.kind === 'spell' ? spells.find((x) => x.id === (p.ready as { spellId: string }).spellId) : undefined;
  const castOn = (id: string, lv: number, t: { kind: 'pc'; tokenId: string } | { kind: 'npc'; id: string } | null) => p.act({ action: 'cast', tokenId, spellId: id, slotLevel: lv, ...(t ? { targets: [t] } : {}) });

  const spellRow = (id: string, withTarget: boolean) => {
    const s = spells.find((x) => x.id === id)!;
    const lv = slotFor(id, s.level);
    const plan = sheet ? planSpell(sheet, id, lv, lvl) : { error: 'No sheet.' };
    const range = 'error' in plan ? null : plan.rangeFt;
    const dist = withTarget && enemy ? feetTo(enemy) : null;
    const outOfRange = range !== null && dist !== null && dist > range;
    return (
      <li key={id} className="flex flex-wrap items-center gap-1.5 rounded-md border border-ink-700 bg-ink-900/60 px-1.5 py-1">
        <span className="min-w-[8rem] flex-1">
          <LevelBadge level={s.level} /> <b className="text-marble-50">{s.name}</b> <span className="text-marble-500">{s.range ? `${s.range}` : ''}{s.castingTime ? ` · ${s.castingTime}` : ''}</span>
          {'error' in plan ? <span className="block text-[10px] text-rose-300">{plan.error}</span> : <span className="block text-[10px] text-marble-300">{plan.mode === 'attack' ? 'Spell attack' : plan.mode === 'save' ? `${plan.save ?? ''} save` : 'Effect'}{plan.damage ? ` · ${plan.damage}` : ''}{outOfRange ? ` · out of range (${dist} ft)` : ''}</span>}
        </span>
        {s.level > 0 && <SlotSelect slots={slots} spellLevel={s.level} value={lv} onChange={(v) => setSlot({ ...slot, [id]: v })} label={`Slot for ${s.name}`} />}
        <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending || !canAct || 'error' in plan || outOfRange} onClick={() => { p.act({ action: 'cast', tokenId, spellId: id, slotLevel: lv, ...(withTarget && enemy ? { target: { kind: 'npc', id: enemy.id }, point: { x: enemy.x, y: enemy.y } } : {}) }); p.setTarget(null); setSpellOpen(false); }} data-testid="cast-spell">
          Cast{withTarget && enemy ? ` at ${enemy.name}` : ''}
        </button>
      </li>
    );
  };

  // APEX 3.4 – what can be drunk, thrown or applied
  const [itemsOpen, setItemsOpen] = useState(false);
  const usable = (p.token?.inventory ?? []).flatMap((i) => { const use = useOf(i); return use && i.quantity > 0 ? [{ i, use }] : []; });
  const drink = (i: Item, target?: Record<string, unknown>) => { p.act({ action: 'useItem', tokenId, itemId: i.id, ...(target ? { target } : {}) }); setItemsOpen(false); };
  const besideMe = friends.filter((x) => (feetTo(x) ?? 99) <= 5);
  /** “ · 8–64 damage (avg 28)” of a spell at the slot it would use. */
  const spellHurt = (id: string, level: number) => { const plan = sheet ? planSpell(sheet, id, slotFor(id, level), lvl) : { error: '' }, d = !('error' in plan) && plan.damage ? damageRange(plan.damage) : ''; return d ? `\n${d}` : ''; };

  // ---- APEX 1.9 quick bar (Baldur's-Gate style): customizable slots, drag & drop from the panel, saved per character
  const allQuick: QuickItem[] = [
    ...p.attacks.map((_, i) => ({ k: 'attack', i }) as QuickItem),
    ...spells.map((sp) => ({ k: 'spell', id: sp.id }) as QuickItem),
    ...(['dash', 'disengage', 'dodge', 'hide', 'useObject', 'jump', 'shovePush', 'shoveProne', 'search', 'help'] as const).map((id) => ({ k: 'act', id }) as QuickItem),
    ...features.map((f) => ({ k: 'feature', id: f.id }) as QuickItem),
    ...(['ready', 'torch', 'bonusOther'] as const).filter((id) => id !== 'torch' || !!p.torch).map((id) => ({ k: 'act', id }) as QuickItem),
    ...own.map((o) => ({ k: 'own', id: o.id }) as QuickItem),
  ];
  const [quick, setQuickState] = useState<Array<QuickItem | null>>(() => loadQuick(tokenId));
  useEffect(() => setQuickState(loadQuick(tokenId)), [tokenId]);
  const setQuick = (items: Array<QuickItem | null>) => { setQuickState(items); try { localStorage.setItem(`apex.quickbar2.${tokenId}`, JSON.stringify(items)); } catch { /* private mode */ } };
  // first use (nothing saved): attacks, the first spells, the common actions, features
  const shownQuick = quick.length ? quick : defaultQuick(allQuick);
  /** A new own button goes straight onto the bar: the first free slot. */
  const keepOwn = (o: OwnButton) => { setOwn((l) => [...l, o]); const next = Array.from({ length: QUICK_SLOTS }, (_, i) => shownQuick[i] ?? null), at = next.findIndex((x) => !x); if (at >= 0) next[at] = { k: 'own', id: o.id }; setQuick(next); };
  const quickView = (q: QuickItem): QuickView | null => {
    if (q.k === 'attack') {
      const a = p.attacks[q.i]; if (!a) return null;
      const at = attackIcon(a);
      const off = !!encounter && offHandNow(a, b), kind = ammoOf(a.name), left = kind && p.token ? ammoLeft(p.token, kind) : null;
      return { icon: at.icon, label: `${sameStandard(p.standard, { k: 'attack', i: q.i }) ? '★ ' : ''}${a.name.replace(' (equipped)', '').replace(/ \((Shillelagh)\)/, ' ✦')}`, title: `${a.name}${(a as { twoHanded?: boolean }).twoHanded ? ' · held in both hands' : ''} · ${at.kind} · ${at.reach} · ${a.bonus} to hit · ${a.damage}${damageRange(a.damage) ? `\n${damageRange(a.damage)}` : ''}\nClick to take it in hand, then right-click an enemy.${off ? '\nOff hand: now possible as your bonus action.' : ''}${left !== null ? `\n${left} ${kind!.label} left` : ''}`, reach: at.reach, ...(left !== null ? { badge: left } : {}), cost: off ? 'bonus' : 'action', on: p.ready?.kind === 'attack' && p.ready.index === q.i, disabled: !canAct || left === 0 };
    }
    if (q.k === 'spell') {
      const sp = spells.find((x) => x.id === q.id); if (!sp) return null;
      const noSlot = sp.level > 0 && !slots.some((x) => x.level >= sp.level && x.current > 0);
      return { icon: supportive(sp) ? '✚' : '✦', label: sp.name, title: `${sp.name} · ${sp.level ? `${ordinal(sp.level)} level` : 'cantrip'} · ${sp.range}${spellHurt(sp.id, sp.level)}`, cost: /bonus/i.test(sp.castingTime) ? 'bonus' : /reaction/i.test(sp.castingTime) ? undefined : 'action', level: sp.level, on: p.ready?.kind === 'spell' && p.ready.spellId === sp.id, disabled: noSlot || !canAct, tone: supportive(sp) ? 'support' : 'spell' };
    }
    if (q.k === 'own') {
      const o = own.find((x) => x.id === q.id); if (!o) return null;
      const d = o.does, base = d.t === 'attack' ? quickView({ k: 'attack', i: d.i }) : d.t === 'spell' ? quickView({ k: 'spell', id: d.id }) : d.t === 'act' ? quickView({ k: 'act', id: d.id }) : { icon: '⏳', label: '', title: 'Ready this at once', cost: 'action' as const, disabled: !encounter || !p.myTurn || !!b.action };
      return base && { ...base, icon: o.icon, label: o.name, title: `${o.name} (your button)\n${base.title}`, ...(d.t === 'spell' ? { on: p.ready?.kind === 'spell' && p.ready.spellId === d.id && p.ready.slotLevel === d.slot, ...(d.slot ? { level: d.slot } : {}) } : {}) };
    }
    if (q.k === 'act' && q.id === 'ready') return { icon: '⏳', label: 'Ready …', cost: 'action', on: readyOpen, disabled: !encounter || !p.myTurn || !!b.action, title: 'Prepare an attack, a spell, a move or anything else for a trigger; it uses your action now and your reaction later' };
    if (q.k === 'act' && q.id === 'torch') return p.torch ? { icon: p.torch.on ? '🔥' : '🕯', label: p.torch.on ? 'Put out light' : 'Light a torch', on: p.torch.on, disabled: p.pending, title: 'A torch: bright light for 20 ft, dim light for another 20 ft – and everyone sees you' } : null;
    if (q.k === 'act' && q.id === 'bonusOther') return { icon: '✧', label: 'Bonus used', cost: 'bonus', disabled: !encounter || !p.myTurn || !!b.bonus, title: 'Mark your bonus action as used for something the app does not know' };
    if (q.k === 'act' && (q.id === 'shovePush' || q.id === 'shoveProne')) { const mode = q.id === 'shovePush' ? 'push' : 'prone'; return { icon: mode === 'push' ? '🫸' : '🦵', label: mode === 'push' ? 'Shove' : 'Knock down', cost: 'action', on: p.ready?.kind === 'shove' && p.ready.mode === mode, disabled: !canAct || !!beast || (!!encounter && !!b.action && !b.attackAction), title: `Your Athletics against their Athletics or Acrobatics; ${mode === 'push' ? '5 ft away from you' : 'they fall prone'}. Takes the place of one attack.\nClick, then right-click an enemy.` }; }
    if (q.k === 'act' && q.id === 'jump') return { icon: '🤸', label: 'Jump', on: p.ready?.kind === 'jump', disabled: !canAct, title: 'Leap over a gap, water or a low wall: as far as your Strength in feet (at least 10). Costs that much movement; far or dangerous jumps need Athletics.\nClick, then right-click where you want to land.' };
    if (q.k === 'act' && q.id === 'useObject') return { icon: '🧪', label: 'Use item', cost: 'action', on: itemsOpen || p.ready?.kind === 'item', badge: usable.length || undefined, disabled: !canAct, title: usable.length ? `Potions, flasks and kits: ${usable.map((x) => x.i.name).join(', ')}` : 'Nothing in your pack can be used up.' };
    if (q.k === 'act') {
      const a = STANDARD_ACTIONS.find((x) => x.id === q.id);
      const label = q.id === 'hide' ? (hidden ? 'Unhide' : encounter ? 'Hide' : 'Sneak') : q.id === 'useObject' ? 'Object' : a?.label ?? q.id;
      const used = spentFor(q.id);
      const on = q.id === 'dash' ? !!b.dash : q.id === 'disengage' ? !!b.disengage : q.id === 'dodge' ? !!b.dodge : q.id === 'hide' ? hidden : false;
      return { icon: { dash: '🏃', disengage: '↩', dodge: '🛡', hide: '🥷', search: '🔎', help: '🤝', useObject: '🧪' }[q.id] ?? '•', label, title: q.id === 'hide' ? HIDE_TEXT(hidden) + (!hidden && encounter ? (watchers.length ? `\nNot here: ${watchers.join(', ')} can see you.` : '\nNo enemy you see has a clear view of this spot.') : '') : q.id === 'search' ? SEARCH_TEXT : a?.text ?? label, cost: encounter ? (viaBonus(q.id) ? 'bonus' : 'action') : undefined, on, disabled: p.pending || (!!encounter && (!p.myTurn || (q.id !== 'hide' || !hidden) && used)) };
    }
    const f = features.find((x) => x.id === q.id); if (!f) return null;
    return { icon: FEATURE_ICONS[f.id] ?? (f.id === 'wildShape' ? '🐾' : f.target === 'ally' ? '✚' : '★'), label: f.name, title: f.text, cost: f.cost === 'free' ? undefined : f.cost, badge: f.current ?? undefined, disabled: p.pending || !canAct || f.current === 0, tone: 'feature' };
  };
  const useQuick = (q: QuickItem) => {
    if (q.k === 'attack') return p.setReady(p.ready?.kind === 'attack' && p.ready.index === q.i ? null : { kind: 'attack', index: q.i });
    if (q.k === 'spell') { const sp = spells.find((x) => x.id === q.id); if (sp) p.setReady(p.ready?.kind === 'spell' && p.ready.spellId === sp.id ? null : { kind: 'spell', spellId: sp.id, slotLevel: slotFor(sp.id, sp.level) }); return; }
    if (q.k === 'own') {
      const d = own.find((x) => x.id === q.id)?.does; if (!d) return;
      if (d.t === 'attack') return useQuick({ k: 'attack', i: d.i });
      if (d.t === 'spell') return p.setReady(p.ready?.kind === 'spell' && p.ready.spellId === d.id && p.ready.slotLevel === d.slot ? null : { kind: 'spell', spellId: d.id, slotLevel: d.slot });
      if (d.t === 'act') return useQuick({ k: 'act', id: d.id });
      return p.act({ action: 'ready', actor: { kind: 'pc', tokenId }, ...d.input });
    }
    if (q.k === 'act') {
      if (q.id === 'ready') return setReadyOpen((v) => !v);
      if (q.id === 'torch') return p.torch?.toggle();
      if (q.id === 'hide') return hideNow();
      if (q.id === 'jump') return p.setReady(p.ready?.kind === 'jump' ? null : { kind: 'jump' });
      if (q.id === 'shovePush' || q.id === 'shoveProne') { const mode = q.id === 'shovePush' ? 'push' as const : 'prone' as const; return p.setReady(p.ready?.kind === 'shove' && p.ready.mode === mode ? null : { kind: 'shove', mode }); }
      if (q.id === 'useObject') return setItemsOpen((v) => !v);
      return standard(q.id);
    }
    const f = features.find((x) => x.id === q.id);
    if (!f) return;
    // Wild Shape and features with a target are chosen in the panel
    if (f.id === 'wildShape' || f.target === 'ally') { document.querySelector('[data-testid="features"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    p.act({ action: 'feature', tokenId, feature: f.id });
  };
  const dragQuick = (q: QuickItem) => ({ draggable: true, onDragStart: (e: DragEvent) => { e.dataTransfer.setData(QUICK_MIME, JSON.stringify({ item: q })); e.dataTransfer.effectAllowed = 'copy'; } });

  // APEX 2.9: offers set to "always" are answered at once (opportunity attacks with the first melee attack)
  const answered = useRef(new Set<string>());
  useEffect(() => {
    for (const r of reactions) {
      if (answered.current.has(r.id) || p.pending) continue;
      const slots = sheet ? spellSlots(sheet).reduce((n, x) => n + Math.max(0, x.current), 0) : 0;
      if (offerFor(p.reactionPrefs, r.kind, slots) !== 'auto') continue;
      if (r.kind === 'opportunity' && !melee.length) continue;
      if (r.kind === 'ready' && readied?.kind === 'move') continue; // where to is the player's choice
      answered.current.add(r.id);
      p.act({ action: 'reaction', offerId: r.id, accept: true, ...(r.kind === 'opportunity' ? { attackIndex: melee[0].i } : {}) });
    }
  }, [reactions, p.reactionPrefs, p.pending]); // eslint-disable-line react-hooks/exhaustive-deps
  const [prefsOpen, setPrefsOpen] = useState(false);
  const prefsNode = p.onReactionPref && (
    <span className="relative">
      <button type="button" className="rounded border border-arcane-500/50 px-1.5 py-0.5 text-[11px] text-arcane-300 hover:bg-arcane-500/15" aria-expanded={prefsOpen} title="When do you want to be asked for reactions?" onClick={() => setPrefsOpen(!prefsOpen)} data-testid="reaction-settings">⚙ Reactions</button>
      {prefsOpen && <div className="absolute bottom-full left-0 z-30 mb-1 w-72 space-y-1.5 rounded-lg border border-arcane-500/60 bg-ink-950/95 p-2 text-[11px] shadow-xl" role="dialog" aria-label="Reaction settings">
        <b className="text-arcane-300">Reactions – when to ask</b>
        {REACTION_KINDS.map((k) => (
          <label key={k} className="flex flex-col gap-0.5">{REACTION_LABEL[k]}
            <select className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={reactionMode(p.reactionPrefs, k)} onChange={(e) => p.onReactionPref!(k, e.target.value as ReactionMode)} data-testid={`reaction-pref-${k}`}>
              {modesFor(k).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            </select>
          </label>
        ))}
        <p className="text-marble-500">“Always” answers at once (opportunity attacks with your first melee attack). “Never” is not offered at all.</p>
      </div>}
    </span>
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; if (e.key.toLowerCase() !== 'r' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !canAct || !p.again || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return; e.preventDefault(); p.again.run(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const inHand = p.ready?.kind === 'attack' ? p.attacks[p.ready.index] : undefined;
  const down = p.snapshot.dying?.[p.tokenId], status = down ? { tone: 'wait' as const, text: down.dead ? 'You are dead' : down.stable ? 'You are stable, but unconscious' : p.myTurn ? 'You are down – roll your death save' : 'You are down', nothingLeft: false } : combatStatus({ encounter, actor, myTurn: p.myTurn, free: p.free, pending: waiting, moveLeft, reaction: reactions.length > 0, hidden });
  // APEX 3.0 – every action exists once: what lies on the bar is not repeated in the panel
  const onBar = (q: QuickItem) => shownQuick.some((x) => sameQuick(x, q));
  const barDrawer = useDrawer();
  const barNode = (
    <div className="battle-hotbar text-xs" data-testid="combat-bar">
      <div className="battle-floats">
      {reactions.filter((r) => r.kind === 'shield').map((r) => (
        <div key={r.id} role="alertdialog" aria-label="Shield" className="flex flex-wrap items-center gap-2 reaction-ask rounded-lg border border-sky-400/70 px-2 py-1.5 text-sky-100" data-testid="shield-prompt">
          <span className="flex-1">🛡 <b>{r.target.name}</b> hits <b>{r.reactor.name}</b>. Cast <b>Shield</b> (reaction, +5 AC until your next turn – it may turn this hit into a miss)?</span>
          <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: true })}>Cast Shield</button>
          <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: false })}>Take the hit</button>
        </div>
      ))}
      {reactions.filter((r) => r.kind === 'counter').map((r) => (
        <div key={r.id} role="alertdialog" aria-label="Counterspell" className="reaction-ask flex flex-wrap items-center gap-2 rounded-lg border border-arcane-400/80 px-2 py-1.5 text-arcane-200" data-testid="counter-prompt">
          <span className="flex-1">🚫 <b>{r.target.name}</b> is casting <b>{r.what}</b>. Break it with <b>Counterspell</b> (reaction and a slot of level 3 or higher)?</span>
          <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: true })}>Counter it</button>
          <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: false })}>Let it happen</button>
        </div>
      ))}
      {reactions.filter((r) => r.kind === 'ready').map((r) => (
        <div key={r.id} role="alertdialog" aria-label="Readied action" className="reaction-ask flex flex-wrap items-center gap-2 rounded-lg border border-gold-400/80 px-2 py-1.5 text-gold-100" data-testid="ready-prompt">
          {r.to ? <span className="flex-1">⏳ Waiting for the GM to confirm your readied move …</span> : <>
            <span className="flex-1">⏳ <b>{r.target.name}</b> sets off your readied action{r.trigger ? ` (${r.trigger})` : ''}. Use your reaction: <b>{r.what}</b>?</span>
            {readied?.kind === 'move'
              ? <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending || !p.pickSpot} onClick={() => p.pickSpot?.((to) => p.act({ action: 'reaction', offerId: r.id, accept: true, to }))}>{p.picking ? 'Click a hex on the map …' : 'Choose where to go'}</button>
              : <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: true })} data-testid="ready-yes">Do it: {r.what}</button>}
            <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: false })}>Keep waiting</button>
          </>}
        </div>
      ))}
      {readied && !reactions.some((r) => r.kind === 'ready') && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gold-700/70 bg-ink-900/80 px-2 py-1 text-gold-200" data-testid="readied">
          <span className="flex-1">⏳ Readied: <b>{readied.label}</b> – when {readied.trigger}</span>
          {needsTarget ? <span className="text-marble-400">Has it happened? Right-click the target.</span>
            : readied.kind === 'move' ? <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending || !p.pickSpot} onClick={() => p.pickSpot?.((to) => p.act({ action: 'release', actor: { kind: 'pc', tokenId }, to }))}>Go now …</button>
              : <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending} onClick={() => p.act({ action: 'release', actor: { kind: 'pc', tokenId } })}>Do it now</button>}
        </div>
      )}
      {reactions.filter((r) => r.kind === 'opportunity').map((r) => (
        <div key={r.id} role="alertdialog" aria-label="Opportunity attack" className="flex flex-wrap items-center gap-2 reaction-ask rounded-lg border border-amber-400/70 px-2 py-1.5 text-amber-100" data-testid="reaction-prompt">
          <span className="flex-1">⚡ <b>{r.target.name}</b> leaves the reach of <b>{r.reactor.name}</b>. Use your reaction for an opportunity attack?</span>
          {melee.length > 1 && <select aria-label="Opportunity attack with" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={reactWith} onChange={(e) => setReactWith(Number(e.target.value))}>{melee.map(({ a, i }) => <option key={i} value={i}>{a.name}</option>)}</select>}
          <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending || !melee.length} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: true, attackIndex: melee.length > 1 ? reactWith : melee[0]?.i ?? 0 })}>Attack</button>
          <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: false })}>Let them go</button>
        </div>
      ))}

      {readySpellNow && p.ready?.kind === 'spell' && (() => {
        const sp = readySpellNow;
        const lv = (p.ready as { slotLevel: number }).slotLevel;
        const area = parseArea(`${sp.range} ${sp.description}`);
        const def = spellEffectOf(sp);
        const help = supportive(sp);
        return (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-arcane-500/60 bg-arcane-500/10 px-2 py-1.5 text-arcane-300" data-testid="ready-spell-bar">
            <b className="text-marble-50">✦ {sp.name}</b>
            {sp.level > 0 && <SlotSelect slots={slots} spellLevel={sp.level} value={lv} onChange={(v) => p.setReady({ kind: 'spell', spellId: sp.id, slotLevel: v })} label="Slot level" />}
            <span className="text-marble-300">·</span>
            {(() => {
              if (area) return <span>{area.sizeFt}-ft {area.shape}: hover to see the area, right-click to cast there.</span>;
              if (def?.targeting === 'self' || (!def && /^self/i.test(sp.range.trim()))) return <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending || !canAct} onClick={() => { castOn(sp.id, lv, null); p.setReady(null); }}>Cast on yourself</button>;
              if (def && (def.targeting === 'enemy' || def.targeting === 'ally')) {
                const max = spellCount(def, sp.level, lv || sp.level, lvl);
                if (max === 1 && !def.projectiles && def.targeting === 'ally') return <span>right-click yourself or an ally – or <TargetPick self={tokenId} friends={friends} onPick={(t) => { castOn(sp.id, lv, t); p.setReady(null); }} disabled={p.pending || !canAct} /></span>;
                return (
                  <span data-testid="spell-targets">
                    right-click {def.targeting === 'ally' ? 'allies (or yourself)' : 'enemies'} to choose {max > 1 ? `up to ${max} targets${def.projectiles ? ` (${def.projectiles.label}s – the same target can be chosen again)` : ''}` : 'the target'}: <b className="text-marble-50">{p.spellTargets.map((t) => t.name).join(', ') || '–'}</b> ({p.spellTargets.length}/{max}){' '}
                    <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending || !canAct || !p.spellTargets.length} onClick={() => { p.act({ action: 'cast', tokenId, spellId: sp.id, slotLevel: lv, targets: p.spellTargets.map((t) => (t.kind === 'pc' ? { kind: 'pc', tokenId: t.tokenId } : { kind: 'npc', id: t.id })) }); p.setReady(null); }} data-testid="cast-targets">Cast</button>{' '}
                    <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => p.setSpellTargets([])}>Clear</button>
                  </span>
                );
              }
              if (help) return <span>right-click yourself or an ally – or <TargetPick self={tokenId} friends={friends} onPick={(t) => { castOn(sp.id, lv, t); p.setReady(null); }} disabled={p.pending || !canAct} /></span>;
              return <span>right-click an enemy to cast at it.</span>;
            })()}
            <button type="button" className="ml-auto text-marble-500 hover:text-gold-200" aria-label="Put the spell away" onClick={() => p.setReady(null)}>✕</button>
          </div>
        );
      })()}
      {itemsOpen && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-gold-700/60 bg-ink-900/90 px-2 py-1.5" data-testid="use-items" role="group" aria-label="Use an item">
          {usable.map(({ i, use }) => <span key={i.id} className="flex items-center gap-1 rounded-md border border-ink-600 px-1.5 py-0.5">
            <span title={use.label}>{i.name}{i.quantity > 1 ? ` ×${i.quantity}` : ''} <small className="text-marble-400">{use.dice ?? ''}</small></span>
            {use.kind === 'throw' ? <button type="button" className="btn btn-gold px-2 py-0.5" onClick={() => { p.setReady({ kind: 'item', itemId: i.id, name: i.name, throws: true }); setItemsOpen(false); }}>Throw …</button> : <>
              {use.kind !== 'stabilise' && <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending || !canAct} onClick={() => drink(i)} data-testid="drink">{use.kind === 'heal' ? 'Drink' : 'Use'}</button>}
              {use.kind !== 'other' && besideMe.map((x) => <button key={x.id} type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending || !canAct} onClick={() => drink(i, x.kind === 'pc' ? { kind: 'pc', tokenId: x.tokenId } : { kind: 'npc', id: x.id })}>Give {x.name}</button>)}</>}
          </span>)}
          {!usable.length && <span className="text-marble-400">Nothing in your pack can be drunk, thrown or used up.</span>}
          <button type="button" className="ml-auto text-marble-500 hover:text-gold-200" aria-label="Close" onClick={() => setItemsOpen(false)}>✕</button>
        </div>
      )}
      {(p.ready?.kind === 'shove' || p.ready?.kind === 'jump' || p.ready?.kind === 'item') && (
        <div className="flex items-center gap-2 rounded-lg border border-gold-700/60 bg-ink-900/90 px-2 py-1.5 text-gold-100" data-testid="ready-move">
          <span className="flex-1">{p.ready.kind === 'jump' ? '🤸 Right-click where you want to land.' : p.ready.kind === 'shove' ? `${p.ready.mode === 'push' ? '🫸 Right-click an enemy next to you to push it 5 ft away.' : '🦵 Right-click an enemy next to you to knock it down.'}` : `🧪 Right-click the target of ${p.ready.name} (20 ft).`}</span>
          <button type="button" className="text-marble-500 hover:text-gold-200" aria-label="Put it away" onClick={() => p.setReady(null)}>✕</button>
        </div>
      )}
      {p.onTargetFigure && prefs.targets && (() => {
        // the target strip: what is in reach of the attack or spell in hand (allies for support spells)
        const atk = p.ready?.kind === 'attack' ? p.attacks[p.ready.index] : undefined;
        const r = atk ? parseRangeFt(`${atk.range} ${atk.notes}`) : null;
        const sp = readySpellNow;
        const plan = sp && sheet && p.ready?.kind === 'spell' ? planSpell(sheet, sp.id, p.ready.slotLevel, lvl) : null;
        const rangeFt = r ? r.longRangeFt ?? r.rangeFt ?? r.reachFt : plan && !('error' in plan) ? plan.rangeFt : null;
        const myAlt = snapshot.movement?.tokenId === tokenId ? snapshot.movement.alt ?? 0 : (snapshot.figures ?? []).find((f) => f.kind === 'pc' && f.tokenId === tokenId)?.alt ?? 0;
        return <TargetStrip snapshot={snapshot} from={me ?? null} fromAlt={myAlt} side={sp && supportive(sp) ? 'party' : 'hostile'} rangeFt={rangeFt} onPick={p.onTargetFigure!} label={sp && supportive(sp) ? 'Allies' : 'Targets'} />;
      })()}
      </div>
      <div className="hotbar-frame cb-frame" data-turn={encounter ? (p.myTurn ? 'mine' : 'other') : 'free'}>
        <LifeOrbs vitals={snapshot.vitals?.[tokenId]} sheet={sheet} dying={!!down} />
        <div className="cb-main">
          <div className={`combat-status is-${status.tone}`} role="status" data-testid="movement-status">
            <b>{status.text}</b>
          {waiting ? <span className="combat-status-hint"><i className="action-spin" /> waiting for the server …</span> : (p.myTurn || p.free) && <span className="combat-status-hint">{handHint(readySpellNow ? { kind: 'spell', name: readySpellNow.name } : inHand ? { kind: 'attack', name: inHand.name.replace(' (equipped)', ''), reach: attackIcon(inHand).reach } : null)}</span>}
          {near.length > 0 && canAct && <button type="button" className="status-chip" disabled={p.pending} onClick={() => p.act({ action: 'pickup', tokenId, itemId: near[0].id })} title={encounter && b.interact ? 'Your free interaction is used: this takes your action' : 'Free once per turn'} data-testid="pickup">✋ Pick up {near[0].name}{encounter && b.interact ? ' (action)' : ''}</button>}
          {!encounter && toGather > 0 && <button type="button" className="status-chip" disabled={p.pending} onClick={() => p.act({ action: 'pickup', tokenId, all: true })} data-testid="gather">✋ Gather my {mineLying.length ? 'weapons' : 'ammunition'} ({toGather})</button>}
          {rogue && !beast && <button type="button" className={`status-chip sneak-chip${b.sneak ? ' is-spent' : sneakOn ? ' is-on' : ''}`} aria-pressed={sneakOn} disabled={!!b.sneak} onClick={() => setSneakOn(!sneakOn)} title={`Sneak Attack, ${sneakDie}, once per turn with a finesse or ranged weapon: when you have advantage, or an ally stands next to the target.\nReady: the next attack that qualifies and hits uses it. Held: you save it for a later attack this turn.\nThe pointer over an enemy tells whether it would work.`} data-testid="sneak-chip">🗡 Sneak Attack {sneakDie}: <b>{b.sneak ? 'used this turn' : sneakOn ? 'ready' : 'held back'}</b></button>}
          {p.undo && <button type="button" className={`status-chip${p.undo.asked ? ' is-asked' : ''}`} disabled={p.pending} onClick={p.undo.run} title={p.undo.asked ? 'Click to withdraw the request' : `${p.undo.label}\nThe GM decides whether it is taken back.`} data-testid="undo-last">{p.undo.asked ? '⏳ Waiting for the GM · withdraw' : '↶ Undo last action'}</button>}
          </div>
          <div className="cb-row">
          <button type="button" className="bar-gear" aria-expanded={customize} title="Customise the action bar" aria-label="Customise the action bar" onClick={() => setCustomize((v) => !v)} data-testid="bar-gear">⚙</button>
          {customize && <BarCustomize prefs={prefs} set={setPrefs} onReset={() => setQuick([])} onClose={() => setCustomize(false)} />}
          <QuickBar items={shownQuick} setItems={setQuick} render={quickView} onUse={useQuick} prefs={prefs} />
          </div>
        </div>
        <div className="cb-turn">
          {encounter ? <EconomyOrbs encounter={encounter} actor={actor} haste={!!me2?.effects.some((e) => e.key === 'haste')} /> : <span className="cb-free">Free play</span>}
        {p.movement && !p.free && (
          <span className="flex min-w-[11rem] flex-1 items-center gap-2" title={`${moveLeft} of ${p.movement.allowance} ft left${p.movement.dashed ? ' (Dash)' : ''}`}>
            <span aria-hidden className="text-base">👣</span>
            <span className="relative h-3 flex-1 overflow-hidden rounded-full border border-ink-600 bg-ink-800" role="meter" aria-label="Movement left" aria-valuemin={0} aria-valuemax={p.movement.allowance} aria-valuenow={moveLeft} data-testid="movement-bar">
              <span className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-gold-500 to-gold-200 transition-[width] duration-300" style={{ width: `${(moveLeft / moveTotal) * 100}%` }} />
              {p.movement.dashed && <span className="absolute inset-y-0 border-l border-dashed border-sky-300" style={{ left: '50%' }} />}
            </span>
            <b className="tabular-nums text-marble-100">{Math.round(moveLeft)}<span className="text-marble-500"> / {Math.round(p.movement.allowance)} ft</span></b>
          </span>
        )}
          {slots.length > 0 && <SlotTracker slots={slots} />}
        </div>
        <div className="cb-side">
          {p.onEndTurn && p.myTurn && <button type="button" className={`hotbar-end${status.nothingLeft ? ' is-next' : ''}`} disabled={p.pending} onClick={p.onEndTurn} data-testid="end-turn-bar" title="End your turn">End <br />turn</button>}
          {prefs.again && p.again && canAct && <button type="button" className="hotbar-again" onClick={p.again.run} title={p.again.title} data-testid="again"><span aria-hidden>↻</span><small>Again</small><b>{p.again.label}</b></button>}
          <div className="cb-buttons">
            {!!sheet?.spells.length && !beast && <button type="button" className={`bar-more tone-spell${spellOpen ? ' is-on' : ''}`} aria-pressed={spellOpen} onClick={() => setSpellOpen((v) => !v)} title="All your spells" data-testid="bar-spells">✦ <span>Spells</span></button>}
            <button type="button" className="bar-more" aria-pressed={barDrawer.open && barDrawer.pop === 'more'} onClick={() => barDrawer.show('more')} title="Everything else you can do" data-testid="bar-more">⋯ <span>More</span></button>
            {barDrawer.windows && <button type="button" className="bar-more" aria-pressed={barDrawer.open && barDrawer.pop === 'log'} onClick={() => barDrawer.show('log')} title="What has happened so far" data-testid="bar-log">📜 <span>Log</span></button>}
          </div>
          {p.barTarget && <span className="cb-small">{prefsNode}{barDrawer.windows && <DockButtons />}</span>}
        </div>
      </div>
    </div>
  );

  useDrawerFor(spellOpen || readyOpen || ownOpen || !!enemy);
  return (
    <>
    {p.barTarget ? createPortal(barNode, p.barTarget) : null}
    <section className="space-y-2 rounded-xl border border-gold-700/60 bg-gradient-to-b from-ink-900/95 to-ink-950/95 p-2.5 text-xs shadow-[0_6px_24px_rgba(0,0,0,0.45)]" aria-label="Combat actions" data-testid="player-combat">
      {!p.barTarget && barNode}
      {!encounter && (
        <div className="explore-bar" data-testid="explore-bar" aria-label="Exploring">
          <button type="button" className={`btn px-2.5 py-1 ${hidden ? 'btn-gold' : 'btn-ghost'}`} aria-pressed={hidden} disabled={p.pending} onClick={hideNow} title={HIDE_TEXT(hidden)} data-testid="explore-sneak">🥷 {hidden ? 'Sneaking – stop' : 'Sneak'} <kbd>C</kbd></button>
          <button type="button" className="btn btn-ghost px-2.5 py-1" disabled={p.pending} onClick={() => p.act({ action: 'standard', act: 'search', actor: { kind: 'pc', tokenId } })} title="Perception check: finds what hides in sight, and hears what is behind walls or in the dark (harder with distance)" data-testid="explore-search">👂 Search &amp; listen</button>
          <p>{p.snapshot.heard?.length ? <>You hear {p.snapshot.heard.slice(0, 3).map((h) => `${h.sound} (${NEAR_LABEL[h.near]})`).join(', ')} – the red glow shows where.</> : 'No initiative: move freely. With every move enemies look and listen – once one is sure of you, the fight begins.'}</p>
        </div>
      )}
      {beast && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/60 bg-emerald-900/25 px-2 py-1.5 text-emerald-100" data-testid="wild-shape-banner">
          <span className="text-lg" aria-hidden>{beastIcon(beast.formName)}</span>
          <span className="flex-1"><b>Wild Shape: {beast.formName}</b> · {beast.hp}/{beast.maxHp} beast HP · beast attacks, AC and speed · no spellcasting. At 0 beast HP you revert; extra damage carries over.</span>
        </div>
      )}
      {(me2?.effects.length || me2?.concentration) && (
        <div className="flex flex-wrap items-center gap-1" aria-label="Your conditions and effects" data-testid="my-effects">
          {me2?.concentration && <span className="rounded-full border border-arcane-300/70 bg-arcane-500/15 px-2 py-0.5 text-arcane-300" title="A new concentration spell ends it; damage forces a Constitution save">◎ Concentrating: {me2.concentration}</span>}
          {me2?.effects.map((e) => <span key={e.id} className="rounded-full border border-ink-500 bg-ink-800/80 px-2 py-0.5 text-marble-100" title={CONDITION_TEXT[e.key as ConditionId] ?? e.name}>{e.name}</span>)}
          {me2?.effects.some((e) => e.key === 'prone') && <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending} onClick={() => p.act({ action: 'condition', target: { kind: 'pc', tokenId }, condition: 'prone', add: false })}>Stand up</button>}
        </div>
      )}

      {/* what is not on the bar – every action exists once (APEX 3.0) */}
      <p className="combat-more-title">More actions <small>drag one onto the bar to keep it there; right-click a slot to take it off</small></p>
      <div className="flex flex-wrap items-stretch gap-1.5" role="group" aria-label="More actions" data-testid="more-actions">
        {!!sheet?.spells.length && <Tile icon="✦" label="Spellbook" on={spellOpen} disabled={!!beast} title={beast ? `No spellcasting in Wild Shape (${beast.formName})` : 'All your spells: take one in hand or drag it onto the bar'} onClick={() => setSpellOpen((v) => !v)} testid="open-spells" badge={spells.length || undefined} />}
        {allQuick.filter((q) => q.k !== 'spell' && !(q.k === 'feature' && features.some((f) => f.id === q.id && (f.id === 'wildShape' || f.target === 'ally'))) && !onBar(q) && (encounter || q.k !== 'act' || ['hide', 'search', 'torch'].includes(q.id))).map((q) => {
          const v = quickView(q);
          return v && <Tile key={JSON.stringify(q)} drag={dragQuick(q)} icon={v.icon} label={v.label} cost={v.cost} on={v.on} disabled={v.disabled} title={v.title} onClick={() => useQuick(q)} testid={q.k === 'act' ? q.id : q.k === 'feature' ? `feature-${q.id}` : 'more-attack'} badge={v.badge ?? v.reach} tone={q.k === 'feature' ? 'forest' : undefined} />;
        })}
        {encounter && cunning && !b.action && <Tile icon="◆" label="As bonus action" gone={bonusGone} on={bonus} title="Cunning Action: the next Dash, Disengage or Hide costs the bonus action" onClick={() => setBonus((v) => !v)} />}
        <Tile icon="＋" label="Own button" on={ownOpen} title="Make your own button: an attack, a spell at a certain slot, an action – with your name and icon" onClick={() => setOwnOpen((v) => !v)} testid="own-new" />
      </div>
      {ownOpen && <OwnButtonForm attacks={p.attacks.map((a, i) => ({ i, name: a.name.replace(' (equipped)', '') }))} spells={spells.map((s) => ({ id: s.id, name: s.name, level: s.level, slots: slots.filter((x) => x.level >= s.level).map((x) => x.level) }))} acts={STANDARD_ACTIONS.filter((a) => a.id !== 'ready').map((a) => ({ id: a.id, label: a.label }))}
        onSave={(o) => keepOwn(o)} onClose={() => setOwnOpen(false)} />}
      {own.length > 0 && ownOpen && <div className="flex flex-wrap gap-1">{own.map((o) => <button key={o.id} type="button" className="chip" title="Delete this button" onClick={() => { setOwn((l) => l.filter((x) => x.id !== o.id)); setQuick(shownQuick.map((x) => (sameQuick(x, { k: 'own', id: o.id }) ? null : x))); }}>{o.icon} {o.name} ✕</button>)}</div>}
      {readyOpen && encounter && p.myTurn && !b.action && (
        <ReadyPanel options={readyOptions} first={p.ready?.kind === 'attack' ? p.ready.index : 0} pending={p.pending} concentrating={me2?.concentration} slotFor={slotFor}
          foes={figures.filter((x) => x.kind === 'enemy' && x.side !== 'ally' && x.condition !== 'down').map((x) => ({ id: x.id, name: x.name, side: { kind: 'npc', id: x.id } }))}
          friends={friends.map((x) => ({ id: x.id, name: x.name, side: x.kind === 'pc' ? { kind: 'pc', tokenId: x.tokenId } : { kind: 'npc', id: x.id } }))}
          onReady={(input) => p.act({ action: 'ready', actor: { kind: 'pc', tokenId }, ...input })} onKeep={(input, name) => { keepOwn({ id: `own-${Date.now().toString(36)}`, name: `Ready ${name}`.slice(0, 24), icon: '⏳', does: { t: 'ready', input } }); setReadyOpen(false); }} onClose={() => setReadyOpen(false)} />
      )}

      {features.some((f) => f.id === 'wildShape' || f.target === 'ally') && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Class features with a choice" data-testid="features">
          {features.filter((f) => f.id === 'wildShape' || f.target === 'ally').map((f) => f.id === 'wildShape' ? (
            <select key={f.id} aria-label="Wild Shape" className="h-14 rounded-lg border border-emerald-600/60 bg-ink-900 px-2 text-emerald-200" value="" disabled={p.pending || !canAct || f.current === 0} onChange={(e) => e.target.value && p.act({ action: 'feature', tokenId, feature: 'wildShape', formId: e.target.value })}>
              <option value="">🐾 Wild Shape ({f.current ?? f.max} left)…</option>
              {beastOptions(sheet).map((b) => <option key={b.id} value={b.id}>{b.name} · CR {b.cr} · AC {b.ac} · {b.hp} HP</option>)}
            </select>
          ) : (
            <select key={f.id} aria-label={f.name} className="h-14 rounded-lg border border-forest-400/60 bg-ink-900 px-2 text-forest-300" value="" title={f.text} disabled={p.pending || !canAct || f.current === 0} onChange={(e) => { if (!e.target.value) return; const [kind, id] = e.target.value.split(':'); p.act({ action: 'feature', tokenId, feature: f.id, target: kind === 'pc' ? { kind: 'pc', tokenId: id } : { kind: 'npc', id }, ...(f.id === 'layOnHands' ? { amount: Math.max(1, Number(window.prompt('Hit points to restore?', '5')) || 5) } : {}) }); }}>
              <option value="">✚ {f.name} ({f.current ?? f.max} left)…</option>
              {f.id === 'layOnHands' && <option value={`pc:${tokenId}`}>yourself</option>}
              {figures.filter((x) => x.kind === 'pc' || x.side === 'ally').map((x) => <option key={x.id} value={x.kind === 'pc' ? `pc:${x.tokenId}` : `npc:${x.id}`}>{x.name}</option>)}
            </select>
          ))}
        </div>
      )}

      {spellOpen && !enemy && (
        <Spellbook drag={(id) => dragQuick({ k: 'spell', id })} sheet={sheet} slots={slots} lvl={lvl} tokenId={tokenId} friends={friends} canAct={canAct} pending={p.pending} slotFor={slotFor}
          onReady={(id, lv) => { p.setReady({ kind: 'spell', spellId: id, slotLevel: lv }); setSpellOpen(false); }}
          onCast={(id, lv, t) => { castOn(id, lv, t); setSpellOpen(false); }} />
      )}

      {enemy && (
        <div className="space-y-1 rounded-lg border border-blood-400/60 bg-ink-900/90 p-2" role="dialog" aria-label={`Target ${enemy.name}`} data-testid="target-menu">
          <div className="flex items-center gap-2">
            <b className="font-display text-sm text-gold-200">🎯 {enemy.name}</b>
            <span className="text-marble-300">{feetTo(enemy) ?? '?'} ft away{enemy.condition === 'bloodied' ? ' · bloodied' : ''}</span>
            <button type="button" className="ml-auto text-marble-500 hover:text-gold-200" onClick={() => p.setTarget(null)} aria-label="Close target menu">✕</button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-marble-300">
            <label>Roll <select aria-label="Advantage" className="rounded border border-ink-600 bg-ink-900 px-1" value={adv} onChange={(e) => setAdv(e.target.value as '' | 'adv' | 'dis')}><option value="">automatic</option><option value="adv">advantage (GM ruling)</option><option value="dis">disadvantage</option></select></label>
            {encounter && !b.bonus && <label title="The second weapon, or a feature that allows it"><input type="checkbox" checked={bonus} onChange={(e) => setBonus(e.target.checked)} /> as bonus action (off-hand)</label>}
            {rogue && (
              <label title="Sneak Attack (once per turn, finesse or ranged weapon): with advantage – hidden, invisible, flanking, a prone/restrained target … – or an ally next to the target, and no disadvantage. The server checks it.">
                <input type="checkbox" checked={sneakOn} onChange={(e) => setSneakOn(e.target.checked)} /> Sneak Attack{(() => { const why = sneakHint(snapshot, tokenId, enemy, hidden, me2?.effects ?? []); return why ? <b className="ml-1 text-emerald-300">possible: {why}</b> : <span className="ml-1 text-marble-500">(no advantage / ally next to the target)</span>; })()}
              </label>
            )}
            {canSmite && <label title="Spent only on a hit">Divine Smite <select aria-label="Smite slot" className="rounded border border-ink-600 bg-ink-900 px-1" value={smite} onChange={(e) => setSmite(Number(e.target.value))}><option value={0}>no</option>{slots.filter((x) => x.current > 0).map((x) => <option key={x.level} value={x.level}>{ordinal(x.level)} slot</option>)}</select></label>}
            {needsTarget && !p.myTurn && <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending} onClick={() => { p.act({ action: 'release', actor: { kind: 'pc', tokenId }, target: { kind: 'npc', id: enemy.id }, ...(adv ? { adv } : {}) }); p.setTarget(null); }} data-testid="release">⏳ Do it: {readied?.label} (reaction)</button>}
          </div>
          {(feetTo(enemy) ?? 99) <= 5 && (
            <div className="flex flex-wrap items-center gap-1.5 text-marble-300" data-testid="shove">
              <span>Shove (replaces one attack):</span>
              <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending || !canAct} title="Athletics vs Athletics/Acrobatics – push 5 ft away (off a cliff: it falls)" onClick={() => { p.act({ action: 'shove', attacker: { kind: 'pc', tokenId }, target: { kind: 'npc', id: enemy.id }, mode: 'push' }); p.setTarget(null); }}>✋ Push 5 ft</button>
              <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.pending || !canAct} title="Athletics vs Athletics/Acrobatics – knock prone (in the air: it falls)" onClick={() => { p.act({ action: 'shove', attacker: { kind: 'pc', tokenId }, target: { kind: 'npc', id: enemy.id }, mode: 'prone' }); p.setTarget(null); }}>⤓ Knock prone</button>
            </div>
          )}
          <ul className="space-y-1" aria-label="Attacks">
            {p.attacks.map((a, i) => {
              const r = parseRangeFt(`${a.range} ${a.notes}`);
              const d = feetTo(enemy);
              const ok = d === null || d <= (r.longRangeFt ?? r.rangeFt ?? r.reachFt);
              return (
                <li key={i} className="flex flex-wrap items-center gap-1.5 rounded-md border border-ink-700 bg-ink-900/60 px-1.5 py-1">
                  <span className="flex-1"><b className="text-marble-50">{attackIcon(a).icon} {a.name}</b> <span className="text-marble-300">{a.bonus} · {a.damage} · {r.rangeFt ? `range ${r.rangeFt}${r.longRangeFt ? `/${r.longRangeFt}` : ''} ft` : `reach ${r.reachFt} ft`}</span>{!ok && <span className="block text-[10px] text-rose-300">out of {r.rangeFt ? 'range' : 'reach'}</span>}</span>
                  <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.pending || !canAct || !ok} onClick={() => { p.act({ action: 'strike', attacker: { kind: 'pc', tokenId }, target: { kind: 'npc', id: enemy.id }, attackIndex: i, bonus: bonus || (!!encounter && offHandNow(a, b)), ...(adv ? { adv } : {}), ...(smite ? { smite } : {}), ...(rogue && !sneakOn ? { sneak: false } : {}) }); p.setTarget(null); }} data-testid="attack-option">
                    Attack{bonus ? ' (bonus)' : ''}
                  </button>
                </li>
              );
            })}
          </ul>
          {spells.some((s) => !supportive(s)) && (
            <>
              <p className="text-[10px] uppercase tracking-wider text-marble-500">Spells</p>
              <ul className="space-y-1" aria-label="Spells at target">{spells.filter((s) => !supportive(s)).map((s) => spellRow(s.id, true))}</ul>
            </>
          )}
          {b.attackAction && <p className="text-marble-300">Attack action: {b.attacks ?? 0} attack(s) made this turn.</p>}
        </div>
      )}
    </section>
    </>
  );
}

const HIDE_TEXT = (hidden: boolean) => (hidden ? 'Stop sneaking (you stay where you are)' : 'Stealth check – only out of clear sight of every enemy (behind cover, in the dark). While hidden your next attack has advantage and enemies cannot target you; attacking, casting or being noticed ends it.');
const SEARCH_TEXT = 'Perception check against hidden creatures near you: whoever you beat is revealed to the whole party.';
const FEATURE_ICONS: Record<string, string> = { actionSurge: '⚡', secondWind: '❤', rage: '😤', bardicInspiration: '🎵', revertShape: '🐾' };
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];

/** One big action button (icon, label, cost marker: ● action, ◆ bonus action). */
function Tile({ icon, label, cost, on, disabled, title, onClick, testid, badge, tone, drag, gone }: { icon: string; label: string; cost?: 'action' | 'bonus'; on?: boolean; disabled?: boolean; /** APEX 2.6 – the action / bonus action it needs is spent this turn: not shown at all */ gone?: boolean; title?: string; onClick: () => void; testid?: string; badge?: number | string; tone?: 'forest'; drag?: { draggable: boolean; onDragStart: (e: DragEvent) => void } }) {
  if (gone && !on) return null;
  return (
    <button type="button" title={title} disabled={disabled} aria-pressed={on} onClick={onClick} data-testid={testid} {...drag}
      className={`relative flex h-14 w-[4.6rem] flex-col items-center justify-center gap-0.5 rounded-lg border px-1 text-center text-[10px] leading-tight transition disabled:cursor-not-allowed disabled:opacity-35 ${on ? 'border-gold-400 bg-gold-400/20 text-gold-200 shadow-[0_0_10px_rgba(var(--apex-accent-rgb),0.45)]' : tone === 'forest' ? 'border-forest-400/60 bg-forest-700/30 text-forest-300 hover:border-forest-300' : 'border-ink-600 bg-ink-850 text-marble-100 hover:border-gold-500 hover:bg-ink-800'}`}>
      <span className="text-lg leading-none" aria-hidden>{icon}</span>
      <span className="line-clamp-2">{label}</span>
      {cost && <span aria-hidden className={`absolute left-1 top-1 h-2 w-2 ${cost === 'action' ? 'rounded-full bg-emerald-400' : 'rotate-45 bg-amber-400'}`} />}
      {badge !== undefined && <span className="absolute right-1 top-0.5 rounded-full bg-ink-950/90 px-1 text-[9px] text-gold-200">{badge}</span>}
    </button>
  );
}

/** APEX 4.0 – the life orb stands in the bar, and next to it the orb of what one spends (slots, rage, ki …). */
function LifeOrbs({ vitals, sheet, dying }: { vitals?: NonNullable<SceneSnapshot['vitals']>[string]; sheet: CharacterSheet | null; dying: boolean }) {
  const hp = vitals ? { hp: vitals.hp, max: vitals.maxHp, temp: vitals.temp ?? 0 } : sheet?.hitPoints ? { hp: sheet.hitPoints.current, max: sheet.hitPoints.max, temp: sheet.hitPoints.temp } : null, src = sheet && !sheet.wildShape ? effectiveOrbs(sheet) : null, main = src ? orbValue(sheet!, src.primary) : null, second = src ? orbValue(sheet!, src.secondary) : null; if (!hp) return null;
  const share = hp.max ? hp.hp / hp.max : 0;
  return <div className={`cb-orbs${share <= 0.25 ? ' is-low' : ''}${dying ? ' is-down' : ''}`} data-testid="bar-orbs">
    <Orb label="Health" testId="bar-health" size={104} es={vitals?.esMax ? { value: vitals.es ?? 0, max: vitals.esMax } : null} shield={hp.max ? hp.temp / hp.max : 0} halves={[{ value: { label: 'HP', current: hp.hp, max: hp.max, fill: Math.max(0, share), source: { type: 'spellSlots' } }, palette: vitals?.form ? ORB_COLOURS.beast : ORB_COLOURS.health }]} />
    {main && <Orb label={main.label} size={70} halves={second ? [{ value: main, palette: ORB_COLOURS.arcane }, { value: second, palette: ORB_COLOURS.verdant }] : [{ value: main, palette: ORB_COLOURS.arcane }]} />}
  </div>;
}

/** Action ●, bonus action ◆, reaction ↺ – lit while available. */
function EconomyOrbs({ encounter, actor, haste }: { encounter: SceneEncounter; actor: string; haste?: boolean }) {
  const b = budgetOf(encounter, actor);
  const orb = (id: string, label: string, used: boolean, shape: string, color: string, title: string) => (
    <span key={id} title={`${label}: ${used ? 'used' : 'available'} – ${title}`} data-used={used} data-testid={`eco-${id}`} className={`flex items-center gap-1 ${used ? 'text-marble-500' : 'text-marble-100'}`}>
      <span aria-hidden className={`flex h-5 w-5 items-center justify-center text-[11px] ${shape} ${used ? 'border border-ink-600 bg-ink-800 text-ink-500' : color}`}>{id === 'reaction' ? '↺' : ''}</span>
      <span className={used ? 'line-through' : ''}>{label}</span>
    </span>
  );
  return (
    <span className="flex flex-wrap items-center gap-3" aria-label="Turn economy">
      {orb('action', 'Action', !!b.action, 'rounded-full', 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]', b.attackAction ? `Attack action · ${b.attacks ?? 0} attack(s) made` : b.last ? `used: ${b.last}` : 'one per turn')}
      {orb('bonus-action', 'Bonus', !!b.bonus, 'rotate-45 rounded-[3px] scale-75', 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]', 'one per turn')}
      {orb('reaction', 'Reaction', reactionUsed(encounter, actor), 'rounded-full', 'bg-arcane-500 text-white shadow-[0_0_8px_rgba(122,99,194,0.8)]', 'refreshes at the start of your turn')}
      {haste && orb('haste', 'Haste', !!b.hasted, 'rounded-full', 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]', 'one extra action: one weapon attack, Dash, Disengage, Hide or Use an Object')}
      {b.dash && <span className="rounded-full border border-sky-500/60 px-2 py-0.5 text-[11px] text-sky-200">Dashing</span>}
      {b.disengage && <span className="rounded-full border border-sky-500/60 px-2 py-0.5 text-[11px] text-sky-200">Disengaged</span>}
      {b.dodge && <span className="rounded-full border border-sky-500/60 px-2 py-0.5 text-[11px] text-sky-200">Dodging</span>}
    </span>
  );
}

type Slot = ReturnType<typeof spellSlots>[number];
/** Spell slots per level as pips: filled = left, hollow = spent. */
function SlotTracker({ slots }: { slots: Slot[] }) {
  return (
    <span className="flex flex-wrap items-center gap-2" aria-label="Spell slots" data-testid="slot-tracker">
      {slots.map((s) => {
        const max = Math.max(s.max ?? s.current, s.current);
        return (
          <span key={s.level} className="flex items-center gap-1 rounded-md border border-arcane-500/40 bg-arcane-500/10 px-1.5 py-0.5" title={`${ordinal(s.level)}-level slots: ${s.current} of ${max} left`}>
            <span className="font-display text-[10px] text-arcane-300">{ROMAN[s.level] ?? s.level}</span>
            {Array.from({ length: Math.min(max, 9) }, (_, i) => <span key={i} aria-hidden className={`h-2 w-2 rotate-45 ${i < s.current ? 'bg-arcane-300 shadow-[0_0_5px_rgba(185,168,227,0.8)]' : 'border border-arcane-500/60'}`} />)}
          </span>
        );
      })}
    </span>
  );
}

function LevelBadge({ level }: { level: number }) {
  return <span className={`inline-flex h-4 min-w-4 items-center justify-center rounded px-0.5 font-display text-[9px] ${level ? 'bg-arcane-500/40 text-arcane-300' : 'bg-ink-700 text-marble-300'}`} title={level ? `${ordinal(level)} level` : 'cantrip'}>{level ? ROMAN[level] : '∞'}</span>;
}

function SlotSelect({ slots, spellLevel, value, onChange, label }: { slots: Slot[]; spellLevel: number; value: number; onChange: (v: number) => void; label: string }) {
  return (
    <select aria-label={label} className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {slots.filter((x) => x.level >= spellLevel).map((x) => <option key={x.level} value={x.level} disabled={x.current < 1}>{ordinal(x.level)} slot ({x.current}{x.max !== null ? `/${x.max}` : ''}){x.level > spellLevel ? ' – upcast' : ''}</option>)}
    </select>
  );
}

type Friend = NonNullable<SceneSnapshot['figures']>[number];
type CastTarget = { kind: 'pc'; tokenId: string } | { kind: 'npc'; id: string };
/** "Cast on …" – yourself or an ally. */
function TargetPick({ self, friends, onPick, disabled }: { self: string; friends: Friend[]; onPick: (t: CastTarget) => void; disabled?: boolean }) {
  return (
    <select aria-label="Cast on" className="rounded border border-forest-400/60 bg-ink-900 px-1 py-0.5 text-forest-300" value="" disabled={disabled} onChange={(e) => { const v = e.target.value; if (!v) return; const [kind, id] = v.split(':'); onPick(kind === 'pc' ? { kind: 'pc', tokenId: id } : { kind: 'npc', id }); }} data-testid="cast-on">
      <option value="">cast on…</option>
      <option value={`pc:${self}`}>yourself</option>
      {friends.map((f) => <option key={f.id} value={f.kind === 'pc' ? `pc:${f.tokenId}` : `npc:${f.id}`}>{f.name}</option>)}
    </select>
  );
}

/** Spellbook: a tab per spell level with its slots, spell cards with tags, Ready and (support spells) Cast on …. */
function Spellbook({ drag, sheet, slots, lvl, tokenId, friends, canAct, pending, slotFor, onReady, onCast }: { drag: (id: string) => { draggable: boolean; onDragStart: (e: DragEvent) => void }; sheet: CharacterSheet | null; slots: Slot[]; lvl: number; tokenId: string; friends: Friend[]; canAct: boolean; pending: boolean; slotFor: (id: string, level: number) => number; onReady: (id: string, lv: number) => void; onCast: (id: string, lv: number, t: CastTarget | null) => void }) {
  const all = sheet?.spells ?? [];
  const levels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((l) => all.some((x) => x.level === l));
  const [tab, setTab] = useState(levels[0] ?? 0);
  const [onlyReady, setOnlyReady] = useState(false);
  const list = all.filter((x) => x.level === tab && (!onlyReady || x.level === 0 || x.prepared)).sort((a, b) => Number(b.prepared) - Number(a.prepared) || a.name.localeCompare(b.name));
  return (
    <div className="rounded-lg border border-arcane-500/50 bg-ink-950/90 p-2" aria-label="Spellbook" data-testid="spellbook">
      <div className="mb-2 flex flex-wrap items-center gap-1" role="tablist">
        {levels.map((l) => {
          const s = slots.find((x) => x.level === l);
          return (
            <button key={l} type="button" role="tab" aria-selected={tab === l} onClick={() => setTab(l)} className={`rounded-md border px-2 py-1 ${tab === l ? 'border-arcane-300 bg-arcane-500/25 text-marble-50' : 'border-ink-600 text-marble-300 hover:border-arcane-300/60'}`}>
              <span className="font-display">{l === 0 ? 'Cantrips' : `Level ${ROMAN[l]}`}</span>
              {l > 0 && <span className="ml-1 text-[10px] text-arcane-300">{s ? `${s.current}/${s.max ?? s.current}` : '0'}</span>}
            </button>
          );
        })}
        <label className="ml-auto flex items-center gap-1 text-marble-300"><input type="checkbox" checked={onlyReady} onChange={(e) => setOnlyReady(e.target.checked)} /> prepared only</label>
      </div>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {list.map((x) => {
          const lv = slotFor(x.id, x.level);
          const plan = sheet ? planSpell(sheet, x.id, lv, lvl) : null;
          const usable = x.level === 0 || x.prepared;
          const area = parseArea(`${x.range} ${x.description}`);
          const help = supportive(x);
          const def = spellEffectOf(x);
          const heal = /regains? .*hit points/i.test(x.description);
          const tags = [
            plan && !('error' in plan) && plan.mode === 'attack' ? 'Attack' : '',
            plan && !('error' in plan) && plan.mode === 'save' ? `${(plan.save ?? '').slice(0, 3).toUpperCase()} save` : '',
            heal ? 'Heal' : help ? 'Buff' : '',
            area ? `${area.sizeFt}-ft ${area.shape}` : '',
            x.concentration ? 'Concentration' : '',
            /bonus/i.test(x.castingTime) ? 'Bonus action' : /reaction/i.test(x.castingTime) ? 'Reaction' : '',
          ].filter(Boolean);
          const noSlot = x.level > 0 && !slots.some((s) => s.level >= x.level && s.current > 0);
          return (
            <li key={x.id} {...(x.level === 0 || x.prepared ? drag(x.id) : {})} className={`rounded-md border px-2 py-1.5 ${usable ? (help ? 'border-forest-400/50 bg-forest-700/15' : 'border-ink-600 bg-ink-900/70') : 'border-ink-800 opacity-55'}`}>
              <div className="flex items-start gap-1.5">
                <LevelBadge level={x.level} />
                <div className="min-w-0 flex-1">
                  <b className="text-marble-50">{x.name}</b>
                  <div className="text-[10px] text-marble-500">{x.castingTime || '1 action'} · {x.range || '—'}{plan && !('error' in plan) && plan.damage ? ` · ${plan.damage}` : ''}{!usable ? ' · not prepared' : ''}{noSlot && usable ? ' · no slot left' : ''}</div>
                </div>
              </div>
              {tags.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{tags.map((t) => <span key={t} className={`rounded-full px-1.5 text-[9px] ${t === 'Heal' || t === 'Buff' ? 'bg-forest-500/40 text-forest-300' : t === 'Attack' ? 'bg-blood-600/40 text-blood-400' : 'bg-ink-700 text-marble-300'}`}>{t}</span>)}</div>}
              {usable && (
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => onReady(x.id, lv)} title="Take it in hand: range on the map, right-click to cast">In hand</button>
                  {(def?.targeting === 'self' || (!def && /^self/i.test(x.range.trim()) && !area)) && <button type="button" className="btn btn-gold px-2 py-0.5" disabled={pending || !canAct || noSlot} onClick={() => onCast(x.id, lv, null)}>Cast on yourself</button>}
                  {help && def?.targeting !== 'self' && !(def && spellCount(def, x.level, lv || x.level, lvl) > 1) && <TargetPick self={tokenId} friends={friends} disabled={pending || !canAct || noSlot} onPick={(t) => onCast(x.id, lv, t)} />}
                </div>
              )}
              {x.description && <details><summary className="cursor-pointer text-[10px] text-marble-500">Description</summary><p className="whitespace-pre-wrap text-[11px] text-marble-300">{x.description}</p></details>}
            </li>
          );
        })}
        {!list.length && <li className="text-marble-500">No spells on this level{onlyReady ? ' prepared' : ''}.</li>}
      </ul>
    </div>
  );
}

/** Why Sneak Attack may apply against this target (client hint; the server decides). */
function sneakHint(snapshot: SceneSnapshot, tokenId: string, enemy: NonNullable<SceneSnapshot['figures']>[number], hidden: boolean, mine: Array<{ key: string }>): string | null {
  const map = snapshot.scene?.map;
  const me = snapshot.motion?.tokens.find((t) => t.tokenId === tokenId);
  const why: string[] = [];
  if (hidden) why.push('you are hidden');
  if (mine.some((e) => e.key === 'invisible')) why.push('you are invisible');
  if ((enemy.effects ?? []).some((e) => ['restrained', 'paralyzed', 'stunned', 'unconscious', 'blinded', 'faerie-fire'].includes(e.key))) why.push('the target is helpless or outlined');
  if (map?.hex && me) {
    const t = hexAt(map, enemy);
    const allies = (snapshot.figures ?? []).filter((f) => (f.kind === 'pc' && f.tokenId !== tokenId) || (f.kind === 'enemy' && f.side === 'ally'));
    if (allies.some((f) => distance(hexAt(map, f), t) === 1)) why.push('an ally is next to the target');
    if (allies.some((f) => flanks(hexAt(map, me), t, hexAt(map, f)))) why.push('flanking');
  }
  return why.length ? why.join(', ') : null;
}

// ---------------------------------------------------------------- quick bar (APEX 1.9)

export type QuickItem = { k: 'attack'; i: number } | { k: 'spell'; id: string } | { k: 'act'; id: string } | { k: 'feature'; id: string } | { k: 'own'; id: string };
type QuickView = { icon: string; label: string; title: string; cost?: 'action' | 'bonus'; level?: number; on?: boolean; disabled?: boolean; badge?: number | string; reach?: string; tone?: 'spell' | 'support' | 'feature' };
const QUICK_MIME = 'application/x-apex-quick';
const QUICK_SLOTS = 24, PER_ROW = 12;
/** APEX 3.8 – spells live behind one button; a bar filled by the old version loses them once (they can be put back). */
const withoutSpells = (l: unknown) => (Array.isArray(l) ? l.filter((q) => q && (q as QuickItem).k !== 'spell') : []);
function loadQuick(tokenId: string): Array<QuickItem | null> {
  try { const v = JSON.parse(localStorage.getItem(`apex.quickbar2.${tokenId}`) ?? 'null') ?? withoutSpells(JSON.parse(localStorage.getItem(`apex.quickbar.${tokenId}`) ?? '[]')); return Array.isArray(v) ? v.slice(0, QUICK_SLOTS) : []; } catch { return []; }
}
function defaultQuick(all: QuickItem[]): Array<QuickItem | null> {
  const pick = [...all.filter((q) => q.k === 'attack').slice(0, 3), ...all.filter((q) => q.k === 'act' && ['dash', 'disengage', 'dodge', 'hide', 'search'].includes(q.id)), ...all.filter((q) => q.k === 'feature').slice(0, 3)];
  return Array.from({ length: QUICK_SLOTS }, (_, i) => pick[i] ?? null);
}
const sameQuick = (a: QuickItem | null, b: QuickItem | null) => !!a && !!b && a.k === b.k && (a.k === 'attack' ? a.i === (b as { i: number }).i : (a as { id: string }).id === (b as { id: string }).id);

/** The hotbar: square slots; drag items from the panel onto a slot, drag slots to reorder, right-click a slot to empty it. */
function QuickBar({ items, setItems, render, onUse, prefs }: { prefs: BarPrefs; items: Array<QuickItem | null>; setItems: (v: Array<QuickItem | null>) => void; render: (q: QuickItem) => QuickView | null; onUse: (q: QuickItem) => void }) {
  const [over, setOver] = useState<number | null>(null);
  const slots = Array.from({ length: QUICK_SLOTS }, (_, i) => items[i] ?? null);
  // the second row shows only when it holds something – or while something is being dragged (more room for the map)
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const on = (e: globalThis.DragEvent) => { if (e.dataTransfer?.types.includes(QUICK_MIME)) setTimeout(() => setDragging(true)); }, off = () => setDragging(false);
    window.addEventListener('dragstart', on); window.addEventListener('dragend', off); window.addEventListener('drop', off);
    return () => { window.removeEventListener('dragstart', on); window.removeEventListener('dragend', off); window.removeEventListener('drop', off); };
  }, []);
  const used = slots.reduce((n, x, i) => (x ? Math.floor(i / PER_ROW) + 1 : n), 1);
  const rows = Math.min(2, dragging ? Math.max(used + 1, prefs.rows) : Math.max(used, prefs.rows)) * PER_ROW;
  // keys 1–9 use the first nine slots (not while typing)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!prefs.keys || e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const q = slots[Number(e.key) - 1];
      const v = q ? render(q) : null;
      if (q && v && !v.disabled) { e.preventDefault(); onUse(q); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const drop = (i: number, e: DragEvent) => {
    e.preventDefault(); setOver(null);
    let data: { item: QuickItem; from?: number };
    try { data = JSON.parse(e.dataTransfer.getData(QUICK_MIME)); } catch { return; }
    const next = [...slots];
    if (data.from !== undefined) { next[data.from] = next[i]; next[i] = data.item; } // swap within the bar
    else { const dup = next.findIndex((x) => sameQuick(x, data.item)); if (dup >= 0) next[dup] = null; next[i] = data.item; }
    setItems(next);
  };
  return (
    <div className={`hotbar-slots size-${prefs.size} side-${prefs.side}${prefs.labels ? '' : ' no-labels'}`} role="toolbar" aria-label="Quick bar – drag actions, attacks and spells here" data-testid="quick-bar">
      {slots.slice(0, rows).map((q, i) => {
        const v = q ? render(q) : null;
        return (
          <button key={i} type="button" className={`hotbar-slot${v?.on ? ' is-on' : ''}${over === i ? ' is-over' : ''}${v?.tone ? ` tone-${v.tone}` : ''}`} disabled={!v || v.disabled} title={v ? `${v.title}\n(drag to move, right-click to remove)` : 'Empty – drag an action, attack or spell from the panel here'}
            aria-pressed={v?.on} aria-label={v?.label ?? `Empty slot ${i + 1}`} data-testid={v ? 'quick-slot' : 'quick-empty'}
            draggable={!!v} onDragStart={(e) => { if (q) { e.dataTransfer.setData(QUICK_MIME, JSON.stringify({ item: q, from: i })); e.dataTransfer.effectAllowed = 'move'; } }}
            onDragOver={(e) => { if (e.dataTransfer.types.includes(QUICK_MIME)) { e.preventDefault(); setOver(i); } }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(i, e)}
            onClick={() => q && onUse(q)} onContextMenu={(e) => { e.preventDefault(); if (q) { const next = [...slots]; next[i] = null; setItems(next); } }}>
            {v && <>
              <span className="hotbar-icon" aria-hidden>{v.icon}</span>
              <span className="hotbar-label">{v.label}</span>
              {v.cost && <span aria-hidden className={`hotbar-cost ${v.cost}`} />}
              {v.level !== undefined && <span className="hotbar-level">{v.level ? ROMAN[v.level] : '∞'}</span>}
              {v.badge !== undefined && <span className="hotbar-badge">{v.badge}</span>}
              {v.reach && <span className="hotbar-reach">{v.reach}</span>}
            </>}
            {prefs.keys && i < 9 && <kbd className="hotbar-key" aria-hidden>{i + 1}</kbd>}
          </button>
        );
      })}
    </div>
  );
}
