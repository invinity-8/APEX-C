/**
 * APEX 3.4/3.5 – the one inventory page: the worn things on the paper doll, the character large beside it, the backpack
 * below as a grid ten fields wide. Right-click puts on, takes off or drinks; a click shows everything else that can be
 * done. The same page opens the chest (at camp and at home), the merchant's stall with prices, and the salvage table.
 */
import { SendTo } from './GroupHome';
import { Infusions, canInfuse } from './Infusions';
import { QUICK_SLOTS, beddingOf, mealOf, potionSlots } from '../game/restKit';
import { combatAttacks } from '../game/effectiveStats';
import { gearSheet, powersOf } from '../game/gearSheet';
import { HeroBoard } from './HeroBoard';
import { classesOf } from '../game/ownNumbers';
import { classIn, type ClassId } from '../ui/classArt';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { Command } from '../game/commands';
import type { Item } from '../game/types';
import type { TokenView } from '../game/visibility';
import type { DispatchResult, GameApi } from '../state/gameApi';
import { BAG_COLS, BAG_ROWS, bestSlot, heightOf, packBag, type Cell } from '../game/bag';
import { SLOT_LABEL, activeSlots, deriveStats, equipmentOf, slotAccepts, slotOfItem, wornItems, type EquipSlot, inBothHands, ARTIFACT_SOCKETS, artifactsWorn } from '../game/equipment';
import { DEFAULT_ITEM_RULES } from '../game/items/rules';
import { CURRENCIES, balanceOf, currencyLabel, type CurrencyId } from '../game/items/currency';
import { canAscend, canAugment, canIdentify, canReroll, canSalvage, salvageReward } from '../game/items/loot';
import { sellOffer, type Merchant } from '../game/items/merchant';
import { useOf } from '../game/potions';
import { DEFAULT_LOOK } from '../game/figure';
import { gearLook } from '../game/gearLook';
import { newEntryId } from '../game/sheet';
import { api } from '../online/api';
import { DEFAULT_CONTAINERS, INVENTORY_LIMITS, canMerge } from '../game/inventory';
import { ItemIcon, paperOf } from './items/ItemIcon';
import { CurrencyIcon } from './items/ItemUi';
import { ItemTip, tipOf, type TipAt } from './items/ItemTip';
import { CraftTable } from './items/CraftTable';
import { OrbCase } from './items/OrbCase';
import { orbOf, orbProblem, haveOrbs, type NewOrb, isMaterial } from '../game/items/orbs';
import { itemSortKeys, RARITY_STYLE } from './itemPresentation';
import { ItemRow } from './InventoryPanel';
import { DerivedPanel, HeroFigure, ItemEquipEditor, SlotIcon, useSheet } from './EquipmentPanel';


type Run = (cmd: Command) => Promise<DispatchResult>;
const DND = 'application/x-apex-item';
const CELL = 'var(--bag-cell)';
const KEY = (id: string) => `apex.bag.${id}`;
const load = (id: string): Record<string, Cell> => { try { return JSON.parse(localStorage.getItem(KEY(id)) ?? '{}') as Record<string, Cell>; } catch { return {}; } };

type Hover = TipAt;

/** One grid of items (pack or chest). */
function Grid({ items, at, onPlace, onContext, onPick, picked, onHover, onDropItem, dim, label, testId, price, tone, flash, more = 0 }: {
  /** extra rows (Bag of Holding) */ more?: number; items: Item[]; at: Record<string, Cell>; onPlace?: (id: string, c: Cell) => void; onContext: (i: Item, other: boolean) => void; onPick: (i: Item) => void; picked: string | null;
  onHover: (h: Hover | null) => void; onDropItem?: (id: string, c: Cell) => void; dim?: (i: Item) => boolean; /** price tag (null: not for sale) */ price?: (i: Item) => { amount: number; currency: CurrencyId } | null; /** salvage: what may go */ tone?: (i: Item) => 'go' | 'stay' | null; /** just changed by an orb */ flash?: string | null; label: string; testId: string;
}) {
  const { placed, rows } = useMemo(() => packBag(items, at, BAG_COLS, BAG_ROWS + more), [items, at, more]);
  const cellOf = (e: React.DragEvent<HTMLDivElement>): Cell => { const r = e.currentTarget.getBoundingClientRect(); return { x: Math.max(0, Math.min(BAG_COLS - 1, Math.floor(((e.clientX - r.left) / r.width) * BAG_COLS))), y: Math.max(0, Math.min(rows - 1, Math.floor(((e.clientY - r.top) / r.height) * rows))) }; };
  return (
    <div className="bag-grid" role="grid" aria-label={label} data-testid={testId} style={{ gridTemplateColumns: `repeat(${BAG_COLS}, ${CELL})`, gridTemplateRows: `repeat(${rows}, ${CELL})`, width: `calc(${CELL} * ${BAG_COLS})` }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes(DND)) e.preventDefault(); }}
      onDrop={(e) => { const id = e.dataTransfer.getData(DND); if (!id) return; e.preventDefault(); const c = cellOf(e); if (items.some((i) => i.id === id)) onPlace?.(id, c); else onDropItem?.(id, c); }}>
      {placed.map(({ item, x, y, h }) => (
        <button key={item.id} type="button" role="gridcell" data-bag-item={item.id} data-rarity={item.rarity ?? 'normal'} data-paper={paperOf(item)} aria-label={item.name} aria-pressed={picked === item.id}
          data-tone={tone?.(item) ?? undefined} className={`bag-item ${flash === item.id ? 'bag-item-flash' : ''} ${picked === item.id ? 'bag-item-on' : ''} ${dim?.(item) ? 'opacity-25' : ''}`} style={{ gridColumn: x + 1, gridRow: `${y + 1} / span ${h}`, '--rarity': RARITY_STYLE[item.rarity ?? 'normal'].color } as React.CSSProperties}
          draggable onDragStart={(e) => { e.dataTransfer.setData(DND, item.id); onHover(null); }}
          onContextMenu={(e) => { e.preventDefault(); onHover(null); onContext(item, e.shiftKey); }} onClick={() => onPick(item)}
          onMouseEnter={(e) => onHover(tipOf(item, e.currentTarget))} onMouseLeave={() => onHover(null)}>
          <ItemIcon item={item} bare size={44} />
          {item.quantity > 1 && <span className="bag-count">{item.quantity}</span>}
          {item.identified === false && <span className="bag-mark">?</span>}
          {(() => { const c = price?.(item); return price && <span className={`bag-price ${c ? '' : 'opacity-50'}`}>{c ? <><CurrencyIcon id={c.currency} size={11} />{c.amount}</> : '—'}</span>; })()}
        </button>
      ))}
    </div>
  );
}

const DOLL: Array<{ slot: EquipSlot; area: string }> = [
  { slot: 'shoulders', area: 'shoulders' }, { slot: 'head', area: 'head' }, { slot: 'amulet', area: 'amulet' }, { slot: 'cloak', area: 'cloak' }, { slot: 'chest', area: 'chest' }, { slot: 'gloves', area: 'gloves' },
  { slot: 'belt', area: 'belt' }, { slot: 'boots', area: 'boots' }, { slot: 'ring1', area: 'ring1' }, { slot: 'ring2', area: 'ring2' },
];
type Side = 'chest' | 'shop' | 'salvage' | null;
type Ask = { text: string; yes: string; go: () => void } | null;

export function Backpack({ game, token, run, isGm = false, atHome = false, merchant: first = null, merchants = [], open: openSide = null, children }: {
  game: GameApi; token: TokenView; run: Run; isGm?: boolean;
  /** The character is at camp or at home: the chest stands there. */
  atHome?: boolean;
  /** An open merchant: his stall can be shown. */
  merchant?: Merchant | null;
  /** APEX 4.4 – all who are here, to go from one to the next */
  merchants?: Merchant[];
  /** What is opened first. */
  open?: Side;
  children?: ReactNode;
}) {
  const sheet = useSheet(game, token.id), rules = game.view.itemRules ?? DEFAULT_ITEM_RULES;
  const d = token.details, items = useMemo(() => d?.inventory ?? [], [d?.inventory]), stash = d?.stash ?? [];
  const eq = equipmentOf({ equipment: d?.equipment }), byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const wornIds = new Set(Object.values(eq.slots).filter(Boolean) as string[]);
  const [at, setAt] = useState(() => load(token.id));
  const [infusing, setInfusing] = useState(false), [craft, setCraft] = useState(false), [stall, setStall] = useState<string | undefined>(first?.id), merchant = merchants.find((m) => m.id === stall) ?? first;
  const [pick, setPick] = useState<string | null>(null), [hover, setHover] = useState<Hover | null>(null), [q, setQ] = useState('');
  const [over, setOver] = useState<EquipSlot | null>(null), [dragId, setDragId] = useState<string | null>(null);
  const [said, setSaid] = useState(''), [ask, setAsk] = useState<Ask>(null), [numbers, setNumbers] = useState(false), [wish, setWish] = useState(false), [props, setProps] = useState<Item | null>(null);
  const [side0, setSide] = useState<Side>(openSide), [orb, setOrb] = useState<CurrencyId | null>(null), [changed, setChanged] = useState<string | null>(null);
  useEffect(() => { if (!orb) return; const off = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOrb(null); } }; window.addEventListener('keydown', off, true); return () => window.removeEventListener('keydown', off, true); }, [orb]);
  const side: Side = (side0 === 'chest' && !atHome) || (side0 === 'shop' && !merchant) ? null : side0;
  useEffect(() => { setAsk(null); setSaid(''); setPick(null); if (side) setOrb(null); }, [side]);
  const look = useMemo(() => { const own = d?.figureGear ? d.appearanceFigure : token.figure; return d?.figureGear ? gearLook(own, wornItems({ inventory: items, equipment: d?.equipment })) : { ...DEFAULT_LOOK, ...(own ?? {}) }; }, [d?.appearanceFigure, d?.figureGear, d?.equipment, token.figure, items]);
  if (!d) return <p className="p-4 text-sm text-marble-500">This inventory is not visible.</p>;
  const purse = { currency: d.currency, inventory: items }, me = { equipment: d.equipment }, actor = isGm ? ({ role: 'gm' } as const) : ({ role: 'player', tokenId: token.id } as const);
  const keep = (next: Record<string, Cell>) => { setAt(next); try { localStorage.setItem(KEY(token.id), JSON.stringify(next)); } catch { /* private mode */ } };
  const bag = items.filter((i) => !wornIds.has(i.id)), picked = pick ? byId.get(pick) : undefined;
  const derived = sheet ? deriveStats(sheet, { inventory: items, equipment: d.equipment, armorWornAt: d.armorWornAt }, rules) : null;
  const containers = d.containers?.length ? d.containers : DEFAULT_CONTAINERS.map((c) => ({ ...c }));
  const needle = q.trim().toLowerCase(), dim = (i: Item) => !!needle && !`${i.name} ${i.description}`.toLowerCase().includes(needle);
  const tell = async (r: Promise<DispatchResult>) => { const x = await r; setSaid(x.ok ? (x as { message?: string }).message ?? '' : x.error ?? 'That did not work.'); return x.ok; };
  const equip = (id: string, slot: EquipSlot) => void run({ type: 'equipItem', tokenId: token.id, itemId: id, slot });
  const chest = async (input: Record<string, unknown>) => { try { const r = await api.downtimeAction({ tokenId: token.id, ...input }); setSaid(r.message ?? ''); game.online?.refresh(); } catch (e) { setSaid(e instanceof Error ? e.message : String(e)); } };
  const store = (i: Item) => void chest({ action: 'stashPut', itemId: i.id }), fetchIt = (i: Item) => void chest({ action: 'stashTake', itemId: i.id });
  const sceneId = game.scene?.scene?.id;
  const use = async (item: Item) => {
    if (!sceneId) { setSaid('Things are used where your character stands – in a scene.'); return; }
    try { const r = await api.sceneTurn({ action: 'useItem', sceneId, tokenId: token.id, itemId: item.id }); setSaid(r.message ?? ''); game.online?.refresh(); } catch (e) { setSaid(e instanceof Error ? e.message : String(e)); }
  };
  // ---- the merchant
  const offer = (i: Item) => { const o = merchant ? sellOffer(merchant, { inventory: items, equipment: d.equipment }, i) : null; return o && 'gold' in o ? { amount: o.gold, currency: 'gold' as const } : null; };
  const sell = (i: Item) => {
    const o = merchant ? sellOffer(merchant, { inventory: items, equipment: d.equipment }, i) : null; if (!merchant || !o) return;
    if ('refused' in o) { setSaid(o.refused); return; }
    if (o.gold > merchant.gold) { setSaid(`${merchant.name} cannot pay ${o.gold} gold.`); return; }
    const go = () => { setAsk(null); void tell(run({ type: 'merchantSell', tokenId: token.id, itemId: i.id, quantity: i.quantity, rev: i.rev ?? 0, merchantRev: merchant.rev, ...(merchant.id ? { merchantId: merchant.id } : {}) })); };
    if (i.rarity === 'rare' || i.quantity > 1) setAsk({ text: `Sell ${i.quantity > 1 ? `${i.quantity} × ` : ''}${i.name} for ${o.gold} gold?`, yes: 'Sell', go }); else go();
  };
  const buy = (i: Item) => {
    const s = merchant?.stock.find((x) => x.item.id === i.id); if (!merchant || !s) return;
    if (balanceOf(purse, s.currency) < s.price) { setSaid(`${i.name} costs ${currencyLabel(s.currency, s.price)}.`); return; }
    setAsk({ text: `Buy ${s.lot && s.lot > 1 ? `${Math.min(s.lot, s.item.quantity)} × ` : ''}${i.name} for ${currencyLabel(s.currency, s.price)}?`, yes: 'Buy', go: () => { setAsk(null); void tell(run({ type: 'merchantBuy', tokenId: token.id, stockId: s.id, quantity: 1, merchantRev: merchant.rev, currencyRev: d.currencyRev ?? 0, ...(merchant.id ? { merchantId: merchant.id } : {}) })); } });
  };
  // ---- salvage: click what may go; uniques ask first
  const maySalvage = (i: Item) => canSalvage(me, i, actor).ok;
  const salvage = (i: Item) => {
    const c = canSalvage(me, i, actor); if (!c.ok) { setSaid(c.reason); return; }
    const go = (confirm: boolean) => { setAsk(null); void tell(run({ type: 'itemSalvage', tokenId: token.id, itemId: i.id, rev: i.rev ?? 0, ...(confirm ? { confirm: true } : {}) })); };
    if (i.rarity === 'unique') setAsk({ text: `${i.name} is unique. Break it up for ${salvageReward(i)} Arcane Fragments? It is gone for good.`, yes: 'Salvage it', go: () => go(true) }); else go(false);
  };
  const salvageAll = (rarity: 'normal' | 'magic' | 'rare', word: string) => {
    const list = bag.filter((i) => i.rarity === rarity && i.identified !== false && !i.uniqueId && !i.quest && maySalvage(i)); if (!list.length) { setSaid(`No ${word} equipment to salvage.`); return; }
    const go = () => { setAsk(null); void tell(run({ type: 'itemSalvageAll', tokenId: token.id, rarity })); };
    if (rarity === 'normal') go(); else setAsk({ text: `Salvage all ${list.length} ${word} items: ${list.map((i) => i.name).slice(0, 6).join(', ')}${list.length > 6 ? ' …' : ''}?`, yes: 'Salvage all', go });
  };
  // ---- orbs: pick one, then the item it shall change; it stays in the hand until Esc
  const orbReason = (i: Item): string | null => {
    if (!orb) return null; const c = orb === 'seal' ? canIdentify(purse, i) : orb === 'orb' ? canReroll(purse, i) : orb === 'augment' ? canAugment(purse, i) : orb === 'ascend' ? canAscend(purse, i) : null;
    return c ? (c.ok ? null : c.reason) : orbProblem(orb as NewOrb, i);
  };
  const applyTo = (i: Item) => {
    if (!orb) return; const why = orbReason(i); if (why) { setSaid(why); return; }
    const at0 = { tokenId: token.id, itemId: i.id, rev: i.rev ?? 0 };
    void (async () => { const ok = await tell(run(orb === 'seal' ? { type: 'itemIdentify', ...at0 } : orb === 'orb' ? { type: 'itemReroll', ...at0 } : orb === 'augment' ? { type: 'itemAugment', ...at0 } : orb === 'ascend' ? { type: 'itemAscend', ...at0 } : { type: 'itemOrb', ...at0, orb: orb as NewOrb })); if (ok) { setChanged(i.id); setTimeout(() => setChanged(null), 900); if (haveOrbs(purse, orb) <= 1) setOrb(null); } })();
  };
  const context = (item: Item, other: boolean) => {
    const as = orbOf(item);
    if (!side && as && !isMaterial(as)) { setOrb(orb === as ? null : as); return; }
    if (!side && item.identified === false && haveOrbs(purse, 'seal') > 0) { void tell(run({ type: 'itemIdentify', tokenId: token.id, itemId: item.id, rev: item.rev ?? 0 })); return; }
    if (side === 'chest') { store(item); return; }
    if (side === 'shop') { sell(item); return; }
    if (side === 'salvage') { salvage(item); return; }
    const slot = item.identified === false ? null : bestSlot({ equipment: d.equipment }, item, other);
    if (slot) { equip(item.id, slot); return; }
    if (useOf(item)?.kind === 'heal') { void use(item); return; }
    setPick(item.id);
  };
  const ready = potionSlots({ inventory: items, quick: d.quick }, (i) => useOf(i)?.kind === 'heal');
  const tidy = () => { if (bag.some((a, i) => bag.some((b, j) => j > i && canMerge(a, b, d.containers)))) void run({ type: 'invTidy', tokenId: token.id }); keep(Object.fromEntries(packBag([...bag].sort((a, b) => heightOf(b) - heightOf(a) || itemSortKeys.type(a, b) || itemSortKeys.rarity(a, b)), {}).placed.map((p) => [p.item.id, { x: p.x, y: p.y }]))); };
  const active = new Set(activeSlots(eq));
  const socket = (slot: EquipSlot, area: string) => {
    const item = eq.slots[slot] ? byId.get(eq.slots[slot]!) : undefined, main = slot === 'off1' ? 'main1' as const : slot === 'off2' ? 'main2' as const : null, held = main && !item && eq.slots[main] ? byId.get(eq.slots[main]!) : undefined, both = held && inBothHands(eq, main!, held) ? held : undefined, one = ['ring1', 'ring2', 'amulet', 'belt'].includes(slot);
    return (
      <button key={slot} type="button" data-socket={slot} data-paper={item ? paperOf(item) : undefined} data-tone={orb && item ? (orbReason(item) ? 'stay' : 'go') : undefined} className={`bag-socket ${one ? 'bag-socket-1' : ''} ${item ? 'bag-socket-full' : ''} ${over === slot ? 'bag-socket-over' : ''} ${item && !active.has(slot) ? 'opacity-60' : ''}`}
        style={{ gridArea: area, '--rarity': RARITY_STYLE[item?.rarity ?? 'normal'].color } as React.CSSProperties} aria-label={`${SLOT_LABEL[slot]}: ${item?.name ?? 'empty'}`} title={item ? undefined : both ? `${both.name} is held in both hands. Put a shield or a second weapon here to hold it in one.` : SLOT_LABEL[slot]} data-both={both ? '' : undefined}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(DND)) { e.preventDefault(); setOver(slot); } }} onDragLeave={() => setOver(null)}
        onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData(DND), i = byId.get(id); if (i && slotAccepts(slot, i.equip)) equip(id, slot); }}
        draggable={!!item} onDragStart={(e) => { if (item) e.dataTransfer.setData(DND, item.id); setHover(null); }}
        onContextMenu={(e) => { e.preventDefault(); setHover(null); if (item) void run({ type: 'unequipSlot', tokenId: token.id, slot }); }} onClick={() => { if (orb && item) { applyTo(item); return; } setPick(item && pick !== item.id ? item.id : null); }}
        onMouseEnter={(e) => { if (item) setHover(tipOf(item, e.currentTarget)); }} onMouseLeave={() => setHover(null)}>
        {item ? <ItemIcon item={item} size={44} bare /> : both ? <span className="bag-both"><ItemIcon item={both} size={44} bare /><b>both hands</b></span> : <span className="bag-empty"><SlotIcon slot={slot} /></span>}
      </button>
    );
  };
  // APEX 4.5 – a wand in the hand takes one of the three artifact slots: the last free one shows it
  const heldArtifacts: Partial<Record<EquipSlot, Item>> = {}; { const free = ARTIFACT_SOCKETS.filter((x) => !eq.slots[x]); for (const x of artifactsWorn({ inventory: items, equipment: d.equipment }).filter((i) => i.equip?.kind !== 'artifact')) { const at = free.pop(); if (at) heldArtifacts[at] = x; } }
  const cls = ((sheet && classesOf(sheet)[0]) || classIn(token.title)) as ClassId | null;
  const tab = (id: Exclude<Side, null>, label: string, title: string, mine = true) => <button type="button" className={`btn px-2.5 py-1 text-xs ${side === id && mine ? 'btn-active' : 'btn-ghost'}`} aria-pressed={side === id && mine} title={title} onClick={() => setSide(side === id && mine ? null : id)} data-testid={`side-${id}`}>{label}</button>;
  return (
    <div className="bag-window" data-testid="backpack">
      <div className="bag-top">
        <HeroBoard game={game} token={token} look={look} canEdit={isGm || !!token.details} onNumbers={() => setNumbers(true)}>
          <button type="button" className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setNumbers(true)} data-testid="bag-numbers">All bonuses</button>
          <button type="button" className={`btn px-2 py-1 text-xs ${eq.resting ? 'btn-active' : 'btn-ghost'}`} aria-pressed={eq.resting} title="Armour counts as taken off. Does not heal." onClick={() => void run({ type: 'setResting', tokenId: token.id, resting: !eq.resting })}>☾ {eq.resting ? 'Armour is off' : 'Take armour off'}</button>
          <button type="button" className="btn btn-ghost px-2 py-1 text-xs" title="What your figure wears here and on the map" onClick={() => void run({ type: 'setFigureGear', tokenId: token.id, on: !d.figureGear })}>{d.figureGear ? 'Shows: worn gear' : 'Shows: own clothes'}</button>
        </HeroBoard>
        <section className="bag-doll-side" aria-label={`Equipment of ${token.name}`}>
          <div className="bag-doll">
            {/* the drawing stays bare: what is worn shows in the slots and on the big figure, not twice */}<div className="bag-doll-back" aria-hidden="true"><HeroFigure worn={{}} body={d.bodyType} cls={cls} /></div>
            {DOLL.map(({ slot, area }) => socket(slot, area))}
          </div>
          <div className="bag-artifacts" aria-label="Artifacts" data-testid="artifacts"><h4>Artifacts <small title="Three at a time. A magic weapon or mail in use takes one, too.">{artifactsWorn({ inventory: items, equipment: d.equipment }).length}/3</small></h4><div>{ARTIFACT_SOCKETS.map((x) => { const held = heldArtifacts[x]; return held ? <span key={x} className="bag-socket bag-art-held" title={`${held.name} is in hand or worn – it takes this artifact slot`} data-testid={`art-held-${x}`}><ItemIcon item={held} bare size={40} /><i aria-hidden>🔒</i></span> : socket(x, 'auto'); })}</div></div>
          <div className="bag-quick" aria-label="Quick slots" data-testid="quick-slots"><h4>At hand <small title="In a fight you reach only these potions. Bedding and meal are what you take for a long rest.">potions · night</small></h4><div>{QUICK_SLOTS.map((x) => {
            const all = [...items, ...stash], name = x === 'food' ? d.quick?.food : x === 'bed' ? undefined : ready[Number(x[1])], item = x === 'bed' ? all.find((i) => i.id === d.quick?.bed) : name ? all.find((i) => i.name === name) ?? null : undefined, fits = (i: Item) => (x === 'bed' ? !!beddingOf(i) : x === 'food' ? !!mealOf(i) : useOf(i)?.kind === 'heal'), label = x === 'bed' ? 'Bedding' : x === 'food' ? 'Meal' : `Potion ${Number(x[1]) + 1}`, count = item ? all.filter((i) => i.name === item.name).reduce((n, i) => n + i.quantity, 0) : 0;
            const put = (id: string | null) => void run({ type: 'setQuick', tokenId: token.id, slot: x, itemId: id });
            return <button key={x} type="button" className="bag-socket" data-quick={x} data-on={item && x[0] === 'p' && (d.quick?.use ?? 0) === Number(x[1]) ? '' : undefined} aria-label={`${label}: ${item?.name ?? 'empty'}`} title={item ? `${label}: ${item.name}${x[0] === 'p' ? '\nClick: this one is drunk first. Right-click: take it out.' : '\nRight-click: take it out.'}` : `${label}: drag one here, or click for the next that fits`}
              onDragOver={(e) => { if (e.dataTransfer.types.includes(DND)) e.preventDefault(); }} onDrop={(e) => { const i = all.find((y) => y.id === e.dataTransfer.getData(DND)); if (i && fits(i)) { e.preventDefault(); put(i.id); } }} onContextMenu={(e) => { e.preventDefault(); if (item || name) put(null); }}
              onClick={() => { if (item && x[0] === 'p') { void run({ type: 'useQuick', tokenId: token.id, n: Number(x[1]) }); return; } const next = all.find((i) => fits(i) && i.id !== item?.id && (x[0] !== 'p' || !ready.includes(i.name))); if (next) put(next.id); }}>
              {item ? <><ItemIcon item={item} bare size={38} />{count > 1 && <em>{count}</em>}</> : <span className="bag-quick-none" aria-hidden>{x === 'bed' ? '🛏' : x === 'food' ? '🍖' : '🧪'}</span>}</button>; })}</div></div>
          <div className="bag-sets">
            {([1, 2] as const).map((n) => (
              <div key={n} className={`bag-set ${eq.activeSet === n ? 'bag-set-on' : ''}`}>
                <button type="button" className="text-[10px] uppercase tracking-wider text-marble-300 hover:text-gold-200" aria-pressed={eq.activeSet === n} title="X switches the weapon set. The same weapon may lie in both." onClick={() => void run({ type: 'setWeaponSet', tokenId: token.id, set: n })}>Set {n === 1 ? 'I' : 'II'}{eq.activeSet === n ? ' · in hand' : ''}</button>
                <div className="flex justify-center gap-1.5">{socket(n === 1 ? 'main1' : 'main2', 'auto')}{socket(n === 1 ? 'off1' : 'off2', 'auto')}</div>
              </div>
            ))}
          </div>
          {sheet && <ul className="bag-attacks" aria-label="Attacks">{combatAttacks(gearSheet(sheet, { inventory: items, equipment: d.equipment, armorWornAt: d.armorWornAt }, rules), { inventory: items, equipment: d.equipment, armorWornAt: d.armorWornAt }, rules, false).slice(0, 6).map((a) => <li key={a.id} title={a.notes || undefined}><b>{a.name.replace(' (equipped)', '')}{a.twoHanded ? ' · both hands' : ''}</b><span>{a.bonus}</span><small>{a.damage}</small></li>)}</ul>}
        </section>
      </div>
      {d.timeTwist && <p role="status" className="text-xs text-arcane-300" data-testid="time-twist">⏳ Twist of Time ({d.timeTwist.itemName}): your next turn will be two turns.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <input className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-xs text-marble-50" placeholder="Find …" aria-label="Find an item" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn btn-ghost px-2.5 py-1 text-xs" onClick={tidy}>Tidy up</button>
        {atHome && !isGm && tab('chest', '🧰 Chest', 'Your chest at camp and at home')}
        {merchants.length > 1 && !isGm ? merchants.map((m) => <span key={m.id ?? 'first'} onClickCapture={() => setStall(m.id)}>{tab('shop', `🏛 ${m.name}`, 'Buy and sell', m.id === merchant?.id)}</span>) : merchant && !isGm && tab('shop', `🏛 ${merchant.name}`, 'Buy and sell')}
        {!isGm && !!game.view.friends?.length && <span className="bag-trade" data-testid="bag-trade">🤝 Trade with {game.view.friends.map((f) => <button key={f.tokenId} type="button" className="btn btn-ghost px-2.5 py-1 text-xs" title={`Lay things and gold on the table with ${f.name}: both must agree`} onClick={() => void tell(run({ type: 'tradeOpen', tokenId: token.id, to: f.tokenId, tradeId: newEntryId('trade') }))}>{f.name}</button>)}</span>}
        {!isGm && game.mode === 'online' && canInfuse(sheet) && <button type="button" className="btn btn-ghost px-2.5 py-1 text-xs" title="Artificer: put magic into plain things" onClick={() => setInfusing(true)} data-testid="bag-infuse">⚙ Infuse</button>}
        {tab('salvage', '⚒ Salvage', 'Break equipment up into Arcane Fragments')}
        <button type="button" className={`btn px-2.5 py-1 text-xs ${wish ? 'btn-active' : 'btn-ghost'}`} aria-pressed={wish} onClick={() => setWish(!wish)} data-testid="bag-wish">{isGm ? '＋ New thing' : '＋ Ask for a thing'}</button>
      </div>
      {orb && <div className="bag-note orb-hand" data-testid="orb-hand"><ItemIcon item={{ baseId: `orb-${orb}`, name: CURRENCIES[orb].name, kind: 'misc' }} bare size={34} /><span className="flex-1"><b style={{ color: CURRENCIES[orb].color }}>{CURRENCIES[orb].name}</b> ({haveOrbs(purse, orb)}) – {CURRENCIES[orb].purpose} Click an item.</span><button type="button" className="btn btn-ghost px-2 py-0.5 text-xs" onClick={() => setOrb(null)}>Put it back (Esc)</button></div>}
      {side === 'salvage' && <div className="bag-note" data-testid="salvage-bar"><span className="flex-1">Click what shall be broken up. Worn, locked and bound things are safe.</span>{([['normal', 'common'], ['magic', 'magic'], ['rare', 'rare']] as const).map(([r, w]) => <button key={r} type="button" className="btn btn-ghost px-2 py-0.5 text-xs" style={{ color: RARITY_STYLE[r].color }} onClick={() => salvageAll(r, w)} data-testid={`salvage-${r}`}>All {w}</button>)}</div>}
      {wish && <WishForm isGm={isGm} onDone={() => setWish(false)} send={(x) => tell(isGm ? run({ type: 'invAddItem', tokenId: token.id, itemId: newEntryId('itm'), ...x }) : run({ type: 'invRequestItem', tokenId: token.id, requestId: newEntryId('req'), ...x }))} />}
      {!!d.itemRequests?.length && <ul className="flex flex-wrap gap-2 text-[11px] text-marble-300" aria-label="Your item requests">{d.itemRequests.map((r) => <li key={r.id} className="rounded border border-ink-600 px-2 py-0.5"><b>{r.name}</b> · {r.status}</li>)}</ul>}
      {ask && <div className="bag-note bag-ask" role="alertdialog" aria-label={ask.text}><span className="flex-1">{ask.text}</span><button type="button" autoFocus className="btn btn-gold px-3 py-0.5" onClick={ask.go} data-testid="bag-yes">{ask.yes}</button><button type="button" className="btn btn-ghost px-3 py-0.5" onClick={() => setAsk(null)}>No</button></div>}
      {said && <p role="status" className="text-sm text-gold-200">{said}</p>}
      {picked && !isGm && side !== 'salvage' && <div className="bag-note bag-act" data-testid="bag-act"><ItemIcon item={picked} bare size={34} /><b className="flex-1" style={{ color: RARITY_STYLE[picked.rarity ?? 'normal'].color }}>{picked.name}</b>
        {useOf(picked) && <button type="button" className="btn btn-gold px-3 py-1" onClick={() => (useOf(picked)!.kind === 'other' ? setAsk({ text: `Use up ${picked.name}?`, yes: 'Use it', go: () => { setAsk(null); void use(picked); } }) : void use(picked))} data-testid="bag-use">Use · {useOf(picked)!.label}</button>}
        {game.mode === 'online' && <SendTo key={picked.id} tokenId={token.id} item={picked} friends={game.view.friends ?? []} refresh={() => game.online?.refresh()} done={(t) => { setSaid(t); setPick(null); }} />}
        <button type="button" aria-label="Put it down" className="btn btn-ghost px-2 py-1" onClick={() => setPick(null)}>✕</button></div>}
      <div className={`bag-grids ${side === 'chest' || side === 'shop' ? 'bag-grids-2' : 'bag-grids-case'}`}>
        <section aria-label="Backpack"><h3 className="bag-title">Backpack <span className="bag-gold" title="Gold pieces"><CurrencyIcon id="gold" size={15} /><b data-testid="balance-gold">{balanceOf(purse, 'gold')}</b></span>{side === 'shop' && merchant ? <small> right-click to sell · can pay {merchant.gold} gold</small> : side === 'chest' ? <small> right-click to store <button type="button" className="underline" onClick={() => void chest({ action: 'stashUnworn' })}>store all</button></small> : null}</h3>
          <div className="bag-scroll"><Grid items={bag} at={at} more={powersOf({ inventory: items, equipment: d.equipment }).roomy} testId="bag" label="Backpack" picked={pick} dim={dim} onHover={setHover} price={side === 'shop' ? offer : undefined} tone={side === 'salvage' ? (i) => (maySalvage(i) ? 'go' : 'stay') : orb ? (i) => (orbOf(i) ? null : orbReason(i) ? 'stay' : 'go') : undefined} flash={changed}
            onPick={(i) => (side === 'salvage' ? salvage(i) : !side && orbOf(i) && !isMaterial(orbOf(i)) ? setOrb(orb === orbOf(i) ? null : orbOf(i)) : orb ? applyTo(i) : setPick(pick === i.id ? null : i.id))} onContext={context} onPlace={(id, c) => keep({ ...at, [id]: c })}
            onDropItem={(id, c) => { const slot = slotOfItem(eq, id); keep({ ...at, [id]: c }); if (slot) void run({ type: 'unequipSlot', tokenId: token.id, slot }); else { const s = stash.find((x) => x.id === id), m = merchant?.stock.find((x) => x.item.id === id); if (s) fetchIt(s); else if (m) buy(m.item); } }} /></div></section>
        {side === 'chest' && <section aria-label="Chest"><h3 className="bag-title">Chest <small>right-click to take</small></h3><div className="bag-scroll"><Grid items={stash} at={{}} testId="stash" label="Chest" picked={null} dim={dim} onHover={setHover} onPick={fetchIt} onContext={fetchIt} onDropItem={(id) => { const i = byId.get(id); if (i) store(i); }} /></div></section>}
        {side === 'shop' && merchant && <section aria-label={merchant.name}><h3 className="bag-title">{merchant.name} <small>click to buy</small></h3><div className="bag-scroll"><Grid items={merchant.stock.map((s) => s.item)} at={{}} testId="shop" label={merchant.name} picked={null} dim={dim} onHover={setHover} price={(i) => { const s = merchant.stock.find((x) => x.item.id === i.id); return s ? { amount: s.price, currency: s.currency } : null; }} onPick={buy} onContext={buy} onDropItem={(id) => { const i = byId.get(id); if (i) sell(i); }} /></div>{!merchant.stock.length && <p className="text-xs text-marble-500">Nothing for sale right now.</p>}</section>}
        {side !== 'chest' && side !== 'shop' && <OrbCase currency={d.currency} inventory={items} rules={rules} using={orb} onCraft={isGm ? undefined : () => setCraft(true)} onUse={(id) => { setSide(null); setOrb(id); setPick(null); }} onStore={() => void tell(run({ type: 'orbsStore', tokenId: token.id }))} onTake={(id, n) => void tell(run({ type: 'orbsTake', tokenId: token.id, orb: id, amount: n, key: newEntryId('orb') }))}
          onForge={(kind, sets) => void tell(run({ type: kind === 'combine' ? 'combineFragments' : 'transmuteFragments', tokenId: token.id, sets, currencyRev: d.currencyRev ?? 0 }))} />}
      </div>
      {!side && <p className="w-fit rounded-md bg-ink-950/85 px-2 py-1 text-[11px] text-marble-400">Right-click: put on, take off or drink (Shift: second ring or off hand). Click: everything else. Click an orb, then the item it shall change. Drag to arrange.</p>}
      {picked && !side && (
        <section className="bag-detail" aria-label={`Selected: ${picked.name}`} data-testid="bag-detail">
          <div className="mb-2 flex flex-wrap gap-2">
            {isGm && <button type="button" className="btn btn-ghost px-3 py-1 text-xs" onClick={() => setProps(picked)}>✎ Properties …</button>}
          </div>
          <ul><ItemRow key={picked.id} game={game} token={token} container={containers[0]} items={[picked]} allInside={items} allItems={items} containers={containers} run={run} canDelete={false} reorderable={false} eqSlot={(id) => slotOfItem(eq, id)}
            dragId={dragId} setDragId={setDragId} onMove={(i, container) => void run({ type: 'invMoveItem', tokenId: token.id, itemId: i.id, rev: i.rev ?? 0, container })} onRemove={(i) => setAsk({ text: `Throw ${i.name} away?`, yes: 'Throw away', go: () => { setAsk(null); setPick(null); void run({ type: 'invRemoveItem', tokenId: token.id, itemId: i.id, rev: i.rev ?? 0 }); } })}
            eq={eq} rules={rules} isGm={isGm} sheet={sheet} item={picked} /></ul>
        </section>
      )}
      {props && <ItemEquipEditor item={props} isGm={isGm} onClose={() => setProps(null)} onSave={async (equipment, gmLocked) => (await run({ type: 'setItemEquip', tokenId: token.id, itemId: props.id, rev: props.rev ?? 0, equip: equipment, ...(isGm ? { gmLocked } : {}) })).ok && setProps(null)} />}
      {craft && <div className="bag-overlay" role="dialog" aria-modal="true" aria-label="Rune table" onClick={() => setCraft(false)}><div onClick={(e) => e.stopPropagation()}><CraftTable friends={game.view.friends} token={{ id: token.id, currency: d.currency, inventory: items, craft: d.craft }} run={run} onClose={() => setCraft(false)} /></div></div>}
      {infusing && sheet && <Infusions tokenId={token.id} sheet={sheet} items={items} refresh={() => game.online?.refresh()} onClose={() => setInfusing(false)} />}
      {numbers && <div className="bag-overlay" role="dialog" aria-modal="true" aria-label="All bonuses" onClick={() => setNumbers(false)}><div className="panel max-w-2xl p-3 text-xs" onClick={(e) => e.stopPropagation()}><div className="mb-2 flex justify-between"><b className="font-display text-lg text-gold-200">Where the numbers come from</b><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setNumbers(false)}>✕</button></div>
        <DerivedPanel derived={derived} eq={eq} items={byId} run={run} tokenId={token.id} onConfig={isGm ? (c) => void run({ type: 'setEquipConfig', tokenId: token.id, ...c }) : undefined} /></div></div>}
      {children}
      {hover && <ItemTip at={hover} inventory={items} equipment={d.equipment} rules={rules} gmView={isGm} />}
    </div>
  );
}

/** A thing of the story: the GM makes it at once, a player asks for it. */
function WishForm({ isGm, send, onDone }: { isGm: boolean; send: (x: { name: string; quantity: number; description: string; container: string }) => Promise<boolean>; onDone: () => void }) {
  const [name, setName] = useState(''), [text, setText] = useState(''), [qty, setQty] = useState(1);
  const field = 'rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-xs text-marble-50';
  const go = async (e: FormEvent) => { e.preventDefault(); if (!name.trim()) return; if (await send({ name: name.trim(), quantity: qty, description: text, container: 'backpack' })) onDone(); };
  return <form className="bag-note" onSubmit={go} data-testid="wish-form">
    <input className={`${field} min-w-[9rem] flex-1`} aria-label="Name" placeholder="e.g. Old iron key" value={name} maxLength={INVENTORY_LIMITS.name} onChange={(e) => setName(e.target.value)} />
    <input className={`${field} min-w-[9rem] flex-[2]`} aria-label="Description" placeholder="What it is" value={text} maxLength={INVENTORY_LIMITS.description} onChange={(e) => setText(e.target.value)} />
    <input className={`${field} w-16`} aria-label="Quantity" type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
    <button className="btn btn-gold px-3 py-0.5" disabled={!name.trim()}>{isGm ? 'Add' : 'Ask the GM'}</button>
  </form>;
}
