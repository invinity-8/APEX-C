/**
 * APEX 3.4 – inventory like an action RPG: the figure with its sockets on the left, the backpack as a 12 × 6 grid on the
 * right (weapons and armour upright over two fields, jewels and potions one). Right-click equips, takes off or drinks;
 * with the chest open it moves things across. A click shows everything that can be done with the item.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { Command } from '../game/commands';
import type { Item } from '../game/types';
import type { TokenView } from '../game/visibility';
import type { DispatchResult, GameApi } from '../state/gameApi';
import { BAG_COLS, bestSlot, heightOf, packBag, type Cell } from '../game/bag';
import { SLOT_LABEL, activeSlots, deriveStats, equipmentOf, slotAccepts, slotOfItem, type EquipSlot } from '../game/equipment';
import { DEFAULT_ITEM_RULES } from '../game/items/rules';
import { useOf } from '../game/potions';
import { api } from '../online/api';
import { DEFAULT_CONTAINERS } from '../game/inventory';
import { ItemIcon } from './items/ItemIcon';
import { CurrencyBar, ItemInspect } from './items/ItemUi';
import { itemSortKeys, RARITY_STYLE } from './itemPresentation';
import { ItemRow } from './InventoryPanel';
import { SlotIcon, useSheet } from './EquipmentPanel';

type Run = (cmd: Command) => Promise<DispatchResult>;
const DND = 'application/x-apex-item';
const CELL = 'var(--bag-cell)';
const KEY = (id: string) => `apex.bag.${id}`;
const load = (id: string): Record<string, Cell> => { try { return JSON.parse(localStorage.getItem(KEY(id)) ?? '{}') as Record<string, Cell>; } catch { return {}; } };

interface Hover { item: Item; x: number; y: number }

/** One grid of items (pack or chest). */
function Grid({ items, at, onPlace, onContext, onPick, picked, onHover, onDropItem, dim, label, testId }: {
  items: Item[]; at: Record<string, Cell>; onPlace?: (id: string, c: Cell) => void; onContext: (i: Item, other: boolean) => void; onPick: (i: Item) => void; picked: string | null;
  onHover: (h: Hover | null) => void; onDropItem?: (id: string, c: Cell) => void; dim?: (i: Item) => boolean; label: string; testId: string;
}) {
  const { placed, rows } = useMemo(() => packBag(items, at), [items, at]);
  const cellOf = (e: React.DragEvent<HTMLDivElement>): Cell => { const r = e.currentTarget.getBoundingClientRect(); return { x: Math.max(0, Math.min(BAG_COLS - 1, Math.floor(((e.clientX - r.left) / r.width) * BAG_COLS))), y: Math.max(0, Math.min(rows - 1, Math.floor(((e.clientY - r.top) / r.height) * rows))) }; };
  return (
    <div className="bag-grid" role="grid" aria-label={label} data-testid={testId} style={{ gridTemplateColumns: `repeat(${BAG_COLS}, ${CELL})`, gridTemplateRows: `repeat(${rows}, ${CELL})`, width: `calc(${CELL} * ${BAG_COLS})` }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes(DND)) e.preventDefault(); }}
      onDrop={(e) => { const id = e.dataTransfer.getData(DND); if (!id) return; e.preventDefault(); const c = cellOf(e); if (items.some((i) => i.id === id)) onPlace?.(id, c); else onDropItem?.(id, c); }}>
      {placed.map(({ item, x, y, h }) => (
        <button key={item.id} type="button" role="gridcell" data-bag-item={item.id} data-rarity={item.rarity ?? 'normal'} aria-label={item.name} aria-pressed={picked === item.id}
          className={`bag-item ${picked === item.id ? 'bag-item-on' : ''} ${dim?.(item) ? 'opacity-25' : ''}`} style={{ gridColumn: x + 1, gridRow: `${y + 1} / span ${h}`, '--rarity': RARITY_STYLE[item.rarity ?? 'normal'].color } as React.CSSProperties}
          draggable onDragStart={(e) => { e.dataTransfer.setData(DND, item.id); onHover(null); }}
          onContextMenu={(e) => { e.preventDefault(); onHover(null); onContext(item, e.shiftKey); }} onClick={() => onPick(item)}
          onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); onHover({ item, x: r.right, y: r.top }); }} onMouseLeave={() => onHover(null)}>
          <ItemIcon item={item} size={h === 2 ? 40 : 30} bare />
          {item.quantity > 1 && <span className="bag-count">{item.quantity}</span>}
          {item.identified === false && <span className="bag-mark">?</span>}
        </button>
      ))}
    </div>
  );
}

const DOLL: Array<{ slot: EquipSlot; area: string }> = [
  { slot: 'head', area: 'head' }, { slot: 'amulet', area: 'amulet' }, { slot: 'cloak', area: 'cloak' }, { slot: 'chest', area: 'chest' }, { slot: 'gloves', area: 'gloves' },
  { slot: 'belt', area: 'belt' }, { slot: 'boots', area: 'boots' }, { slot: 'ring1', area: 'ring1' }, { slot: 'ring2', area: 'ring2' },
];

export function Backpack({ game, token, run, isGm = false, chest, children }: {
  game: GameApi; token: TokenView; run: Run; isGm?: boolean;
  /** The open chest: moves an item there or back. */
  chest?: { move: (item: Item, to: 'pack' | 'chest') => void; storeAll: () => void } | null;
  children?: ReactNode;
}) {
  const sheet = useSheet(game, token.id), rules = game.view.itemRules ?? DEFAULT_ITEM_RULES;
  const d = token.details, items = useMemo(() => d?.inventory ?? [], [d?.inventory]), stash = d?.stash ?? [];
  const eq = equipmentOf({ equipment: d?.equipment }), byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const wornIds = new Set(Object.values(eq.slots).filter(Boolean) as string[]);
  const [at, setAt] = useState(() => load(token.id));
  const [pick, setPick] = useState<string | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [q, setQ] = useState('');
  const [over, setOver] = useState<EquipSlot | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [sure, setSure] = useState<Item | null>(null);
  const [said, setSaid] = useState('');
  if (!d) return <p className="p-4 text-sm text-marble-500">This inventory is not visible.</p>;
  const keep = (next: Record<string, Cell>) => { setAt(next); try { localStorage.setItem(KEY(token.id), JSON.stringify(next)); } catch { /* private mode */ } };
  const bag = items.filter((i) => !wornIds.has(i.id)), picked = pick ? byId.get(pick) : undefined;
  const derived = sheet ? deriveStats(sheet, { inventory: items, equipment: d.equipment, armorWornAt: d.armorWornAt }, rules) : null;
  const containers = d.containers?.length ? d.containers : DEFAULT_CONTAINERS.map((c) => ({ ...c }));
  const needle = q.trim().toLowerCase(), dim = (i: Item) => !!needle && !`${i.name} ${i.description}`.toLowerCase().includes(needle);
  const equip = (id: string, slot: EquipSlot) => void run({ type: 'equipItem', tokenId: token.id, itemId: id, slot });
  const sceneId = game.scene?.scene?.id;
  const use = async (item: Item) => {
    if (!sceneId) { setSaid('Things are used where your character stands – in a scene.'); return; }
    try { const r = await api.sceneTurn({ action: 'useItem', sceneId, tokenId: token.id, itemId: item.id }); setSaid(r.message ?? ''); game.online?.refresh(); } catch (e) { setSaid(e instanceof Error ? e.message : String(e)); }
  };
  const rightClick = (item: Item, other: boolean) => {
    if (chest) { chest.move(item, 'chest'); return; }
    const slot = item.identified === false ? null : bestSlot({ equipment: d.equipment }, item, other);
    if (slot) { equip(item.id, slot); return; }
    if (useOf(item)?.kind === 'heal') { void use(item); return; }
    setPick(item.id);
  };
  const tidy = () => keep(Object.fromEntries(packBag([...bag].sort((a, b) => heightOf(b) - heightOf(a) || itemSortKeys.type(a, b) || itemSortKeys.rarity(a, b)), {}).placed.map((p) => [p.item.id, { x: p.x, y: p.y }])));
  const active = new Set(activeSlots(eq));
  const socket = (slot: EquipSlot, area: string, small = false) => {
    const item = eq.slots[slot] ? byId.get(eq.slots[slot]!) : undefined, one = small || ['ring1', 'ring2', 'amulet', 'belt'].includes(slot);
    return (
      <button key={slot} type="button" data-socket={slot} className={`bag-socket ${one ? 'bag-socket-1' : ''} ${item ? 'bag-socket-full' : ''} ${over === slot ? 'bag-socket-over' : ''} ${item && !active.has(slot) ? 'opacity-60' : ''}`}
        style={{ gridArea: area, '--rarity': RARITY_STYLE[item?.rarity ?? 'normal'].color } as React.CSSProperties} aria-label={`${SLOT_LABEL[slot]}: ${item?.name ?? 'empty'}`} title={item ? undefined : SLOT_LABEL[slot]}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(DND)) { e.preventDefault(); setOver(slot); } }} onDragLeave={() => setOver(null)}
        onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData(DND), i = byId.get(id); if (i && slotAccepts(slot, i.equip)) equip(id, slot); }}
        draggable={!!item} onDragStart={(e) => { if (item) e.dataTransfer.setData(DND, item.id); setHover(null); }}
        onContextMenu={(e) => { e.preventDefault(); setHover(null); if (item) void run({ type: 'unequipSlot', tokenId: token.id, slot }); }} onClick={() => setPick(item && pick !== item.id ? item.id : null)}
        onMouseEnter={(e) => { if (!item) return; const r = e.currentTarget.getBoundingClientRect(); setHover({ item, x: r.right, y: r.top }); }} onMouseLeave={() => setHover(null)}>
        {item ? <ItemIcon item={item} size={one ? 30 : 42} bare /> : <span className="opacity-30"><SlotIcon slot={slot} /></span>}
      </button>
    );
  };
  const armour = derived?.armour, es = derived?.energyShield.value ?? 0;
  return (
    <div className="bag-window" data-testid="backpack">
      <div className="bag-sides">
        <section className="bag-doll-side" aria-label={`Equipment of ${token.name}`}>
          <div className="bag-doll">
            {DOLL.map(({ slot, area }) => socket(slot, area))}
            <div className="bag-ac" style={{ gridArea: 'ac' }} title={derived?.ac.steps.map((s) => s.label).join('\n')} data-testid="bag-ac">
              <span className="font-display text-4xl font-black text-gold-100">{derived?.ac.value ?? '–'}</span>
              <span className="text-[10px] uppercase tracking-widest text-marble-400">Armour class</span>
              {es > 0 && <span className="mt-1 text-xs text-sky-300" title="Energy Shield: takes damage before your hit points; full again after every fight">◐ {es} shield</span>}
            </div>
          </div>
          <div className="bag-sets">
            {([1, 2] as const).map((n) => (
              <div key={n} className={`bag-set ${eq.activeSet === n ? 'bag-set-on' : ''}`}>
                <button type="button" className="text-[10px] uppercase tracking-wider text-marble-300 hover:text-gold-200" aria-pressed={eq.activeSet === n} onClick={() => void run({ type: 'setWeaponSet', tokenId: token.id, set: n })}>Set {n === 1 ? 'I' : 'II'}{eq.activeSet === n ? ' · in hand' : ''}</button>
                <div className="flex justify-center gap-1.5">{socket(n === 1 ? 'main1' : 'main2', 'auto')}{socket(n === 1 ? 'off1' : 'off2', 'auto')}</div>
              </div>
            ))}
          </div>
          <p className="text-center text-[11px] text-marble-500"><kbd>X</kbd> switches sets · the same weapon may lie in both</p>
          {armour && (
            <dl className="bag-ways" aria-label="How your armour class is made" data-testid="bag-ways">
              <div data-on={armour.kind === 'armour'}><dt>Armour</dt><dd>10 + {armour.armour} = <b>{armour.byArmour}</b></dd></div>
              <div data-on={armour.kind === 'evasion'}><dt>Dexterity</dt><dd><b>{armour.byEvasion}</b></dd></div>
              <div data-on={es > 0}><dt>Energy Shield</dt><dd><b>{es}</b></dd></div>
            </dl>
          )}
        </section>
        <section className="min-w-0 space-y-2" aria-label="Backpack">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl font-black text-gold-200">{chest ? 'Backpack' : token.name}</h2>
            <input className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-xs text-marble-50" placeholder="Find …" aria-label="Find an item" value={q} onChange={(e) => setQ(e.target.value)} />
            <button type="button" className="btn btn-ghost px-2 py-1 text-xs" onClick={tidy}>Tidy up</button>
            {chest && <button type="button" className="btn btn-ghost px-2 py-1 text-xs" onClick={chest.storeAll}>Store all</button>}
          </div>
          <div className="bag-scroll"><Grid items={bag} at={at} testId="bag" label="Backpack" picked={pick} dim={dim} onHover={setHover} onPick={(i) => setPick(pick === i.id ? null : i.id)} onContext={rightClick}
            onPlace={(id, c) => keep({ ...at, [id]: c })}
            onDropItem={(id, c) => { const slot = slotOfItem(eq, id); keep({ ...at, [id]: c }); if (slot) void run({ type: 'unequipSlot', tokenId: token.id, slot }); else { const s = stash.find((x) => x.id === id); if (s) chest?.move(s, 'pack'); } }} /></div>
          {chest && <>
            <h2 className="font-display text-xl font-black text-gold-200">Chest</h2>
            <div className="bag-scroll"><Grid items={stash} at={{}} testId="stash" label="Chest" picked={null} dim={dim} onHover={setHover} onPick={(i) => chest.move(i, 'pack')} onContext={(i) => chest.move(i, 'pack')} onDropItem={(id) => { const i = byId.get(id); if (i) chest.move(i, 'chest'); }} /></div>
          </>}
          <CurrencyBar currency={d.currency} currencyRev={d.currencyRev ?? 0} rules={rules} lastTransmute={d.lastTransmute}
            onCombine={async (sets, currencyRev) => (await run({ type: 'combineFragments', tokenId: token.id, sets, currencyRev })).ok}
            onTransmute={async (sets, currencyRev) => (await run({ type: 'transmuteFragments', tokenId: token.id, sets, currencyRev })).ok} />
          <p className="text-[11px] text-marble-500">{chest ? 'Right-click moves an item between backpack and chest.' : 'Right-click: put on, take off or drink (Shift: second ring or off hand). Click: everything else. Drag to arrange.'}</p>
        </section>
      </div>
      {said && <p role="status" className="text-sm text-gold-200">{said}</p>}
      {picked && !chest && (
        <section className="bag-detail" aria-label={`Selected: ${picked.name}`} data-testid="bag-detail">
          {useOf(picked) && !isGm && <button type="button" className="btn btn-gold mb-2 px-3 py-1" onClick={() => (useOf(picked)!.kind === 'other' ? setSure(picked) : void use(picked))} data-testid="bag-use">Use · {useOf(picked)!.label}</button>}
          {sure?.id === picked.id && <p className="mb-2 text-xs text-gold-200">Use up {picked.name}? <button type="button" className="btn btn-gold px-2 py-0.5" onClick={() => (setSure(null), void use(picked))}>Yes</button> <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setSure(null)}>No</button></p>}
          <ul><ItemRow key={picked.id} game={game} token={token} container={containers[0]} items={[picked]} allInside={items} allItems={items} containers={containers} run={run} canDelete={false} reorderable={false} eqSlot={(id) => slotOfItem(eq, id)}
            dragId={dragId} setDragId={setDragId} onMove={(i, container) => void run({ type: 'invMoveItem', tokenId: token.id, itemId: i.id, rev: i.rev ?? 0, container })} onRemove={(i) => { setPick(null); void run({ type: 'invRemoveItem', tokenId: token.id, itemId: i.id, rev: i.rev ?? 0 }); }}
            eq={eq} rules={rules} isGm={isGm} sheet={sheet} item={picked} /></ul>
        </section>
      )}
      {children}
      {hover && <div className="bag-tip" style={{ left: Math.min(hover.x + 10, window.innerWidth - 340), top: Math.max(8, Math.min(hover.y, window.innerHeight - 380)) }} aria-hidden="true"><ItemInspect item={hover.item} inventory={items} equipment={d.equipment} rules={rules} gmView={isGm} /></div>}
    </div>
  );
}
