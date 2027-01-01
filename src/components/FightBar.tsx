/**
 * APEX 4.1 – the parts of the fight bar: what the turn still has (big signs that go dark when used and blink when somebody
 * tries to act without them), the stances (how a right-click fights), the fixed row of buttons, and the places for a
 * potion and for ammunition.
 */
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import type { Item, SceneEncounter } from '../game/types';
import type { SheetAttack } from '../game/sheet';
import { INTERACTIONS, actionsLeft, budgetOf, interactionsLeft, reactionUsed } from '../game/sceneActions';
import { ammoLeft, ammoOf, ammoPiles } from '../game/ammunition';
import { useOf } from '../game/potions';
import { BLINK, blink, type Spent } from '../state/blink';
import { ItemIcon } from './items/ItemIcon';
import { ammoChoice, chooseAmmo } from './fightChoices';
import { potionSlots, type Quick, type QuickSlot } from '../game/restKit';
import type { Command } from '../game/commands';
import './fightbar.css';

// ---------------------------------------------------------------- what the turn still has

const SIGN: Record<Spent, ReactNode> = {
  // crossed blades, a spark, a shield, a hand
  action: <><path d="M7 25L22 10M22 10L25 7L24.500 11.500L10 25.500L6.500 26Z" /><path d="M25 25L10 10M10 10L7 7L7.500 11.500L22 25.500L25.500 26Z" /><path d="M6 21L11 26M26 21L21 26" /></>,
  bonus: <path d="M18 4L8 18H15L13 28L24 13H17Z" />,
  reaction: <><path d="M16 4L26 8V15Q26 24 16 28Q6 24 6 15V8Z" /><path d="M11 16L15 20L22 12" /></>,
  interact: <path d="M10 27V17L7 13Q6 11 8 10.500L11 14V6Q13 4 14 6V13V4.500Q16 3 17 4.500V13V6Q19 4.500 20 6.500V14L21 10Q23 9 23.500 11V19Q23 25 20 27Z" />,
  move: <path d="M11 5Q16 5 15 12L14 17Q22 18 25 22V26H8V17Q7 9 11 5ZM8 22H25" />,
};
function Token({ kind, label, used, note, count, of }: { kind: Spent; label: string; used: boolean; note: string; count?: number; of?: number }) {
  const [on, setOn] = useState(0);
  useEffect(() => { const h = (e: Event) => { if ((e as CustomEvent<Spent>).detail === kind) setOn((n) => n + 1); }; window.addEventListener(BLINK, h); return () => window.removeEventListener(BLINK, h); }, [kind]);
  return (
    <span key={on} className={`turn-token tt-${kind}${on ? ' is-blink' : ''}`} data-used={used} data-testid={`eco-${kind === 'bonus' ? 'bonus-action' : kind}`} title={`${label}: ${used ? 'used' : 'ready'} – ${note}`} role="img" aria-label={`${label}: ${used ? 'used' : 'ready'}`}>
      <svg viewBox="0 0 32 32" aria-hidden="true">{SIGN[kind]}</svg><b>{label}</b>
      {of !== undefined && <i className="tt-dots" aria-hidden="true">{Array.from({ length: of }, (_, n) => <u key={n} data-on={n < (count ?? 0) || undefined} />)}</i>}
    </span>
  );
}
export function TurnTokens({ encounter, actor, haste, attacks }: { encounter: SceneEncounter; actor: string; haste?: boolean; /** weapon attacks one action allows */ attacks: number }) {
  const b = budgetOf(encounter, actor), more = actionsLeft(b), blows = b.attackAction ? Math.max(0, attacks - (b.attacks ?? 0)) : b.action ? 0 : attacks, left = interactionsLeft(b);
  return (
    <div className="turn-tokens" aria-label="Turn economy">
      <Token kind="action" label={more > 1 ? `Action ×${more}` : 'Action'} used={more < 1 && blows === 0} count={more > 1 || (b.surged && b.extra) ? more : blows} of={more > 1 || (b.surged && b.extra) ? 2 : attacks > 1 ? attacks : undefined} note={b.attackAction ? `${blows} attack${blows === 1 ? '' : 's'} left` : b.last ? `used for ${b.last}` : 'attack, cast, dash …'} />
      <Token kind="bonus" label="Bonus" used={!!b.bonus} note="off-hand attack, potion, some spells and features" />
      <Token kind="reaction" label="Reaction" used={reactionUsed(encounter, actor)} note="comes back at the start of your turn" />
      <Token kind="interact" label="Quick" used={!left} count={left} of={INTERACTIONS} note="pick up, open, hand over, change weapons or gear" />
      {b.quick && <Token kind="action" label="Attack Speed" used={false} note="one more weapon attack this turn" />}
      {!!b.slung && <Token kind="bonus" label={`Spellslinging ${b.slung}`} used={false} note={`one spell up to level ${b.slung} needs no slot this turn`} />}
      {haste && <Token kind="move" label="Haste" used={!!b.hasted} note="one more attack, Dash, Disengage, Hide or Use an Object" />}
      {(b.dash || b.disengage || b.dodge) && <span className="tt-state">{[b.dash && 'Dashing', b.disengage && 'Disengaged', b.dodge && 'Dodging'].filter(Boolean).join(' · ')}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- stances

export type StanceKind = 'melee' | 'two' | 'ranged' | 'throw' | 'off' | 'beast' | 'magic';
export interface Stance { index: number; kind: StanceKind; label: string; name: string; title: string; itemId?: string }
const STANCE: Record<StanceKind, { label: string; path: ReactNode }> = {
  melee: { label: 'One hand', path: <path d="M6 26L10 22M8 20L12 24M11 21L24 8L25 5L22 6L9 19Z" /> },
  two: { label: 'Two hands', path: <path d="M5 27L9 23M6.500 20L12 25.500M10 22L25 7L26 3L22 4L8 18M15 27L12 24M8 17L5 14" /> },
  ranged: { label: 'Shoot', path: <path d="M9 4Q24 8 24 16Q24 24 9 28L12 16ZM4 16H28M28 16L24 13M28 16L24 19" /> },
  throw: { label: 'Throw', path: <path d="M4 24Q12 6 26 10M26 10L20 7M26 10L21 14M7 14L11 18M5 18L9 22" /> },
  off: { label: 'Off hand', path: <path d="M26 26L22 22M24 20L20 24M21 21L8 8L7 5L10 6L23 19Z" /> },
  beast: { label: 'Claws', path: <path d="M8 6Q10 18 7 27M16 5Q18 17 15 28M24 6Q26 18 22 27" /> },
  magic: { label: 'Magic', path: <path d="M16 28Q7 26 7 18Q7 12 13 8Q12 13 15 14Q15 8 19 4Q19 10 23 14Q26 18 24 22Q22 27 16 28ZM16 25Q12 23 15 19Q18 22 16 25Z" /> },
};
/** The ways to fight with what is in the hands (the other weapon set is one key away: X). */
export function stancesOf(attacks: Array<SheetAttack & { itemId?: string; thrown?: boolean; twoHanded?: boolean; source?: string }>): Stance[] {
  const held = attacks.some((a) => a.id.startsWith('eq-') && !a.id.endsWith('-other'));
  return attacks.flatMap((a, index): Stance[] => {
    if (a.id.endsWith('-other') || /^eq-off\d$/.test(a.id)) return []; /* the off hand strikes by itself, with the bonus action */ const name = a.name.replace(' (equipped)', '').replace(/ \((throw|two-handed)\)/, '');
    const eq = a.id.startsWith('eq-'), beast = a.id.startsWith('beast-'); if (!eq && !beast && held && !/bow|crossbow|unarmed/i.test(a.name)) return []; if (!eq && !beast && held) return [];
    const far = /\d+\s*\/\s*\d+/.test(a.range), kind: StanceKind = beast ? 'beast' : /\(throw\)/.test(a.name) ? 'throw' : /^eq-off/.test(a.id) ? 'off' : far ? (a.thrown ? 'throw' : 'ranged') : a.twoHanded || /two-handed/i.test(a.name) ? 'two' : 'melee';
    return [{ index, kind, label: /unarmed/i.test(name) ? 'Fists' : STANCE[kind].label, name, title: `${name} · ${STANCE[kind].label.toLowerCase()} · ${a.bonus} to hit · ${a.damage} · ${a.range}${kind === 'off' ? '\nThe off-hand attack is your bonus action after an attack with the main weapon. It is used by itself, you need not choose it.' : '\nRight-click an enemy to attack like this (you walk up when you have to).'}`, ...(a.itemId ? { itemId: a.itemId } : {}) }];
  }).filter((x, n, all) => all.findIndex((y) => y.kind === x.kind && y.name === x.name) === n).slice(0, 6);
}
const Glyph = ({ kind }: { kind: StanceKind }) => <svg viewBox="0 0 32 32" aria-hidden="true">{STANCE[kind].path}</svg>;
export function Stances({ list, on, magic, onPick, onMagic, onSwap, swap }: { list: Stance[]; on: number | null; /** the spell in the hand */ magic: { name: string; on: boolean } | null; onPick: (index: number) => void; onMagic: () => void; onSwap?: () => void; /** what lies in the other set */ swap?: string }) {
  return (
    <div className="stances" role="radiogroup" aria-label="How you fight" data-testid="stances">
      {list.map((s) => <button key={s.index} type="button" role="radio" aria-checked={!magic?.on && on === s.index} className="stance" data-kind={s.kind} title={s.title} onClick={() => onPick(s.index)} data-testid={`stance-${s.kind}`}><Glyph kind={s.kind} /><b>{s.label}</b><small>{s.name}</small></button>)}
      {magic && <button type="button" role="radio" aria-checked={magic.on} className="stance" data-kind="magic" title={`Cast ${magic.name} with a right-click. The spell stays in your hand.`} onClick={onMagic} data-testid="stance-magic"><Glyph kind="magic" /><b>Magic</b><small>{magic.name}</small></button>}
      {onSwap && <button type="button" className="stance stance-swap" title={`Change to the other weapon set${swap ? `: ${swap}` : ''} (X). In a fight this is one of your two quick interactions.`} onClick={onSwap} data-testid="stance-swap"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 12H25L20 7M25 20H7L12 25" /></svg><b>Swap</b><kbd>X</kbd></button>}
    </div>
  );
}

// ---------------------------------------------------------------- the fixed row

export interface BarButton { key: string; icon: ReactNode; label: string; title: string; cost?: 'action' | 'bonus'; /** the action / bonus action it needs is gone */ spent?: boolean; disabled?: boolean; on?: boolean; badge?: number | string; level?: string; tone?: 'spell' | 'support' | 'feature' | 'item'; run: () => void; /** a spell pinned by the player: can be taken off again */ unpin?: () => void }
const MIME = 'application/x-apex-bar';
/** The saved order first, everything new behind it: nothing gets lost and nothing leaves a hole. */
export function inOrder<T extends { key: string }>(list: T[], order: string[]): T[] {
  const at = new Map(order.map((k, i) => [k, i])); return [...list].map((x, i) => ({ x, at: at.get(x.key) ?? 1000 + i })).sort((a, b) => a.at - b.at).map((y) => y.x);
}
export function FixedBar({ buttons, tokenId }: { buttons: BarButton[]; tokenId: string }) {
  const KEY = `apex.barOrder.${tokenId}`, [order, setOrder] = useState<string[]>([]), [over, setOver] = useState<string | null>(null);
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown; setOrder(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []); } catch { setOrder([]); } }, [KEY]);
  const list = inOrder(buttons, order), press = (b: BarButton) => { if (b.spent) { blink(b.cost ?? 'action'); return; } if (!b.disabled) b.run(); };
  const live = useRef(list), pressNow = useRef(press); live.current = list; pressNow.current = press;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !/^[1-8]$/.test(e.key) || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) || document.querySelector('[aria-modal="true"]')) return; const b = live.current[Number(e.key) - 1]; if (b) { e.preventDefault(); pressNow.current(b); } };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);
  const drop = (to: string, e: DragEvent) => { e.preventDefault(); setOver(null); const from = e.dataTransfer.getData(MIME); if (!from || from === to) return; const keys = list.map((x) => x.key), a = keys.indexOf(from), b = keys.indexOf(to); if (a < 0 || b < 0) return; keys.splice(a, 1); keys.splice(b, 0, from); setOrder(keys); try { localStorage.setItem(KEY, JSON.stringify(keys)); } catch { /* private mode */ } };
  return (
    <div className="fixed-bar" role="toolbar" aria-label="Actions" data-testid="quick-bar" onContextMenu={(e) => e.preventDefault()}>
      {list.map((b, i) => (
        <button key={b.key} type="button" className={`fb${b.on ? ' is-on' : ''}${over === b.key ? ' is-over' : ''}${b.tone ? ` tone-${b.tone}` : ''}`} data-spent={b.spent || undefined} disabled={b.disabled && !b.spent} aria-pressed={b.on} aria-label={b.label} title={`${b.title}\n(drag to move${i < 8 ? `, key ${i + 1}` : ''}${b.unpin ? ', ✕ takes it off the bar' : ''})`} data-testid="quick-slot" data-key={b.key} onClick={() => press(b)}
          draggable onDragStart={(e) => { e.dataTransfer.setData(MIME, b.key); e.dataTransfer.effectAllowed = 'move'; }} onDragOver={(e) => { if (e.dataTransfer.types.includes(MIME)) { e.preventDefault(); setOver(b.key); } }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(b.key, e)}>
          <span className="fb-icon" aria-hidden="true">{b.icon}</span><span className="fb-label">{b.label}</span>
          {b.cost && <i className={`fb-cost is-${b.cost}`} aria-hidden="true" />}{b.badge !== undefined && <em>{b.badge}</em>}{b.level && <sup>{b.level}</sup>}{i < 8 && <kbd aria-hidden="true">{i + 1}</kbd>}
          {b.unpin && <span role="button" tabIndex={-1} className="fb-unpin" title="Take it off the bar" onClick={(e) => { e.stopPropagation(); b.unpin!(); }}>✕</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- potion and ammunition

const DND = 'application/x-apex-item';
function Pocket({ label, item, count, hint, empty, on, disabled, spent, list, pick, use, accepts, testId }: { label: string; item: Item | null; count: number; hint: string; empty: string; on?: boolean; disabled?: boolean; spent?: boolean; list: Array<{ item: Item; note: string }>; pick: (id: string) => void; use?: () => void; accepts: (id: string) => boolean; testId: string }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const off = (e: globalThis.PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; window.addEventListener('pointerdown', off); return () => window.removeEventListener('pointerdown', off); }, [open]);
  return (
    <div className="pocket" ref={box} onContextMenu={(e) => { e.preventDefault(); setOpen(!open); }} onDragOver={(e) => { if (e.dataTransfer.types.includes(DND)) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData(DND); if (id && accepts(id)) pick(id); }}>
      <button type="button" className="pocket-main" data-empty={!item || undefined} data-low={count > 0 && count <= 3 || undefined} aria-pressed={on} disabled={disabled && !spent} data-spent={spent || undefined} title={item ? `${item.name} – ${hint}\nRight-click or ▴: choose another kind. You can also drag one here from the backpack.` : empty} onClick={() => (spent ? blink('bonus') : use ? use() : setOpen(!open))} aria-label={`${label}: ${item ? `${item.name}, ${count}` : 'none'}`} data-testid={testId}>
        {item ? <ItemIcon item={item} bare size={38} /> : <span className="pocket-none" aria-hidden="true">–</span>}<b>{count}</b><small>{label}</small>
      </button>
      {list.length > 1 && <button type="button" className="pocket-more" aria-label={`Choose: ${label}`} aria-expanded={open} onClick={() => setOpen(!open)}>▴</button>}
      {open && <div className="pocket-list" role="menu" aria-label={label}>{list.length ? list.map((x) => <button key={x.item.id} type="button" role="menuitemradio" aria-checked={x.item.id === item?.id} onClick={() => { pick(x.item.id); setOpen(false); }}><ItemIcon item={x.item} bare size={28} /><span><b>{x.item.name}</b><small>{x.item.quantity} · {x.note}</small></span></button>) : <p>{empty}</p>}</div>}
    </div>
  );
}
/** APEX 4.8 – only what lies in the quick slots is at hand in a fight; the arrow chooses which of them the button drinks. */
export function PotionPocket({ tokenId, inventory, quick, run, spent, disabled, drink }: { tokenId: string; inventory: Item[]; quick?: Quick; run?: (c: Command) => void; spent: boolean; disabled: boolean; drink: (i: Item) => void }) {
  const heals = inventory.filter((i) => useOf(i)?.kind === 'heal' && i.quantity > 0), slots = potionSlots({ inventory, quick }, (i) => useOf(i)?.kind === 'heal'), list = slots.flatMap((name, n) => { const i = name ? heals.find((x) => x.name === name) : undefined; return i ? [{ n, i }] : []; }), now = list.find((x) => x.n === (quick?.use ?? 0)) ?? list[0] ?? null, item = now?.i ?? null;
  const put = (id: string) => { const free = slots.findIndex((x) => !x), at = free >= 0 ? free : quick?.use ?? 0; run?.({ type: 'setQuick', tokenId, slot: `p${at}` as QuickSlot, itemId: id }); run?.({ type: 'useQuick', tokenId, n: at }); };
  return <Pocket label="Potion" testId="potion-slot" item={item} count={item ? heals.filter((i) => i.name === item.name).reduce((n, i) => n + i.quantity, 0) : 0} hint={`${useOf(item ?? ({ name: '', kind: 'misc', description: '' } as Item))?.label ?? ''}. Drinking is a bonus action.`} empty={heals.length ? 'Put a potion into a quick slot: drag it here, or open the backpack (I).' : 'No healing potion in the backpack.'} spent={spent && !!item} disabled={disabled || !item} use={item ? () => drink(item) : undefined}
    list={list.map(({ i }) => ({ item: i, note: useOf(i)!.label }))} accepts={(id) => heals.some((i) => i.id === id)} pick={(id) => { const at = list.find((x) => x.i.id === id); if (at) run?.({ type: 'useQuick', tokenId, n: at.n }); else put(id); }} />;
}
/** Only while something that shoots is in the hands. */
export function AmmoPocket({ tokenId, inventory, ammoOut, weapon }: { tokenId: string; inventory: Item[]; ammoOut?: string[]; weapon: string | null }) {
  const [, again] = useState(0), kind = weapon ? ammoOf(weapon) : null; if (!kind) return null;
  const list = ammoPiles({ inventory }, kind), wish = ammoChoice(tokenId), item = list.find((i) => i.name === wish) ?? list[0] ?? null;
  return <Pocket label={kind.label === 'sling bullets' ? 'Bullets' : kind.label[0].toUpperCase() + kind.label.slice(1)} testId="ammo-slot" item={item} count={item ? item.quantity : ammoLeft({ inventory, ammoOut }, kind) ?? 0} hint={`${weapon} shoots these. After a won fight you gather what is still whole.`} empty={`No ${kind.label} left. Buy some, or make them at the rune table.`}
    list={list.map((i) => ({ item: i, note: i.description || kind.label }))} accepts={(id) => list.some((i) => i.id === id)} pick={(id) => { const i = list.find((x) => x.id === id); if (i) { chooseAmmo(tokenId, i.name); again((n) => n + 1); } }} />;
}
