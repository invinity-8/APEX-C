/**
 * Inventory (APEX 0.3, reworked in 0.6). Reads the character's inventory from the authoritative game state and
 * changes it only through server-validated commands. Every item edit names the item's revision, so a change made
 * on another device is never silently overwritten.
 *
 * 0.6 usability: search, sort (view only – the manual order is what is stored), category filter, drag & drop to
 * reorder or move between containers (with ↑/↓ and a move menu as click/keyboard alternatives), delete with a
 * short undo window, split and merge of plain stacks, clear "equipped" badges. Free-text items stay first-class:
 * "Old iron key wrapped in red cloth" needs no template.
 */
import { DEFENCE_LABEL, defenceOf } from '../game/items/armour';
import { HandOver } from './HandOver';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import type { Command } from '../game/commands';
import { SLOT_LABEL, fmt, slotOfItem, suggestSlot, type Equipment } from '../game/equipment';
import { compareItem, type CompareLine, type Comparison, type Verdict } from '../game/itemCompare';
import { ItemIcon } from './items/ItemIcon';
import { balanceOf, CURRENCIES } from '../game/items/currency';
import { canActivate, canAscend, canAugment, canIdentify, canReroll, canSalvage, salvageReward, type Check } from '../game/items/loot';
import { addableMods } from '../game/items/generate';
import { AFFIX_RULES } from '../game/items/rules';
import { uniqueDef } from '../game/items/uniques';
import { RARITY_LABEL, type ItemRules } from '../game/items/rules';
import { ItemInspect } from './items/ItemUi';
import { itemWeightKg } from '../game/items/weight';
import { activeSlots, itemBonuses } from '../game/equipment';
import type { GameApi } from '../state/gameApi';
import { INVENTORY_LIMITS, canMerge, containerOfItem, isStackable } from '../game/inventory';
import { newEntryId } from '../game/sheet';
import type { Item } from '../game/types';
import type { CharacterSheet } from '../game/sheet';
import type { TokenView } from '../game/visibility';
import type { DispatchResult } from '../state/gameApi';
import { baseItem } from '../game/items/bases';
import { ItemBadges, ItemModLines } from './itemPresentation';


const input = 'rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-sm text-marble-50 focus:border-gold-400 focus:outline-none';
const DND = 'application/x-apex-inventory-item';

export interface CardProps {
  game?: GameApi;
  token: TokenView;
  container: { id: string; name: string };
  items: Item[];
  allInside: Item[];
  allItems: Item[];
  containers: Array<{ id: string; name: string }>;
  run: (cmd: Command) => Promise<DispatchResult>;
  canDelete: boolean;
  reorderable: boolean;
  eqSlot: (id: string) => ReturnType<typeof slotOfItem>;
  dragId: string | null;
  setDragId: (id: string | null) => void;
  onMove: (item: Item, container: string, beforeItemId?: string | null) => void;
  onRemove: (item: Item) => void;
  eq: Equipment;
  rules: ItemRules;
  isGm: boolean;
  sheet: CharacterSheet | null;
}

const VERDICT: Record<Verdict, { label: string; className: string; title: string }> = {
  upgrade: { label: '▲ Upgrade', className: 'border-emerald-500/60 text-emerald-300', title: 'Better than what you wear in that slot (hover for details)' },
  downgrade: { label: '▼ Downgrade', className: 'border-rose-500/60 text-rose-300', title: 'Worse than what you wear in that slot (hover for details)' },
  mixed: { label: '◆ Trade-off', className: 'border-amber-400/60 text-amber-200', title: 'Some numbers go up, others down (hover for details)' },
  same: { label: '＝ Same', className: 'border-ink-500 text-marble-400', title: 'No derived number changes' },
};

export function ItemRow(props: CardProps & { item: Item; prev?: Item; next?: Item; inactiveSet?: boolean }) {
  const { token, item, containers, run, reorderable } = props;
  const [mode, setMode] = useState<'view' | 'edit' | 'split' | 'reroll' | 'salvage' | 'revoke' | 'augment' | 'ascend' | 'activate'>('view');
  const [inspect, setInspect] = useState(false);
  const [menu, setMenu] = useState(false);
  const [compare, setCompare] = useState(false);
  const hovered = useRef(false);
  const [revealed, setRevealed] = useState(false);
  const [reason, setReason] = useState('');
  const structured = !!item.baseId;
  const fixedQty = !!item.rarity || !!item.mods?.length;
  const [draft, setDraft] = useState({ name: item.name, description: item.description, notes: item.notes ?? '', quantity: item.quantity, weightKg: item.weightKg !== undefined ? String(item.weightKg) : '' });
  const [splitQty, setSplitQty] = useState(1);
  const moveSelect = useRef<HTMLSelectElement>(null);
  const rev = item.rev ?? 0;
  const slot = props.eqSlot(item.id);
  const mergeTarget = props.allItems.find((o) => o.id !== item.id && canMerge(item, o, containers));
  // upgrade check: always computed for wearable items that are not worn (badge); details on hover
  const comparison = useMemo(
    () => (props.sheet && item.equip && !slot && item.identified !== false ? compareItem(props.sheet, { inventory: props.allItems, equipment: props.eq, armorWornAt: token.details?.armorWornAt }, item.id, props.rules) : null),
    [props.sheet, item, slot, props.allItems, props.eq, token.details?.armorWornAt, props.rules],
  );
  const quickEquip = async () => {
    if (slot) return void run({ type: 'unequipSlot', tokenId: token.id, slot });
    const target = item.equip && item.identified !== false ? suggestSlot(props.eq, item) : null;
    if (target) return void run({ type: 'equipItem', tokenId: token.id, itemId: item.id, slot: target });
    setMenu(true);
  };
  const update = (patch: Partial<{ name: string; description: string; notes: string; quantity: number; weightKg: number }>) => run({ type: 'invUpdateItem', tokenId: token.id, itemId: item.id, rev, ...patch });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const { weightKg, ...rest } = draft;
    const w = weightKg.trim() === '' ? undefined : Math.max(0, Math.min(2000, Number(weightKg)));
    if ((await update({ ...rest, ...(w !== undefined && Number.isFinite(w) && w !== item.weightKg ? { weightKg: w } : {}) })).ok) setMode('view');
  };
  if (mode === 'edit') {
    return (
      <li className="rounded-lg border border-gold-700/50 bg-ink-900/60 p-2">
        <form onSubmit={save} className="space-y-1.5 text-xs text-marble-300">
          <input className={`${input} w-full`} aria-label="Item name" value={draft.name} maxLength={INVENTORY_LIMITS.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <textarea className={`${input} min-h-12 w-full`} aria-label="Description" placeholder="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          <textarea className={`${input} min-h-12 w-full`} aria-label="Notes" placeholder="Notes" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
          <div className="flex items-center gap-2">
            <label>
              kg{' '}
              <input className={`${input} w-20`} type="number" min={0} step={0.001} aria-label="Weight in kg" value={draft.weightKg} onChange={(e) => setDraft({ ...draft, weightKg: e.target.value })} placeholder={itemWeightKg({ baseId: item.baseId }).toString()} />
            </label>
            <label className={item.rarity || item.mods?.length ? 'hidden' : undefined}>
              Qty{' '}
              <input className={`${input} w-16`} type="number" min={0} value={draft.quantity} onChange={(e) => setDraft({ ...draft, quantity: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            </label>
            <span className="flex-1" />
            <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setMode('view')}>
              Cancel
            </button>
            <button type="submit" className="btn btn-gold px-2 py-0.5">
              Save
            </button>
          </div>
        </form>
      </li>
    );
  }
  return (
    <li
      className={`relative rounded-lg border bg-ink-800/50 p-2 ${slot ? 'border-gold-600/60' : 'border-ink-600'} ${props.inactiveSet ? 'opacity-70' : ''} ${props.dragId === item.id ? 'opacity-40' : ''}`}
      data-item={item.id}
      draggable
      onContextMenu={(event) => { event.preventDefault(); void quickEquip(); }}
      onMouseEnter={() => { hovered.current = true; setCompare(true); }}
      onMouseLeave={() => { hovered.current = false; setCompare(false); }}
      onFocus={() => setCompare(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setCompare(false)}
      title={item.equip ? (slot ? 'Right-click: take off' : 'Right-click: equip') : undefined}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(DND, item.id);
        props.setDragId(item.id);
      }}
      onDragEnd={() => props.setDragId(null)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DND) || !reorderable) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={(e) => {
        const dragged = props.allItems.find((i) => i.id === props.dragId);
        if (!dragged || dragged.id === item.id || !reorderable) return;
        e.preventDefault();
        e.stopPropagation();
        props.onMove(dragged, containerOfItem(item, containers), item.id);
        props.setDragId(null);
      }}
    >
      <div className="flex flex-wrap items-start gap-2">
        <span className="cursor-grab select-none pt-0.5 text-marble-600" aria-hidden title="Drag to reorder or move">
          ⠿
        </span>
        <ItemIcon item={item} />
        <div className="min-w-[11rem] flex-1 basis-[11rem]">
          <div className="text-sm text-marble-50">
            {item.quantity !== 1 && <span className="mr-1 font-semibold text-gold-200 tabular-nums">{item.quantity}×</span>}
            <ItemBadges item={item} />
            {itemWeightKg(item) > 0 && <span className="ml-1.5 text-[10px] tabular-nums text-marble-500">{(itemWeightKg(item) * item.quantity).toFixed(1)} kg</span>}
            {slot && (
              <span className="ml-1.5 rounded border border-gold-500/50 px-1 text-[10px] uppercase tracking-wider text-gold-300" title="Equipped – see the Equipment tab">
                worn · {SLOT_LABEL[slot]}{props.inactiveSet ? ' (inactive set)' : ''}
              </span>
            )}
            {comparison && !('reason' in comparison) && (
              <span className={`ml-1.5 rounded border px-1 text-[10px] uppercase tracking-wider ${VERDICT[comparison.verdict].className}`} title={VERDICT[comparison.verdict].title} data-testid="upgrade-verdict" data-verdict={comparison.verdict}>
                {VERDICT[comparison.verdict].label}
              </span>
            )}
          </div>
          <ItemModLines item={item} />
          {item.description && <p className="text-xs text-marble-300">{item.description}</p>}
          {item.notes && <p className="text-xs italic text-marble-500">{item.notes}</p>}
          <ArmourLine item={item} />
          {compare && comparison && ('reason' in comparison
            ? <p role="status" className="mt-2 rounded border border-ink-600 px-2 py-1 text-[11px] text-marble-400">{comparison.reason}</p>
            : <EquipmentComparison comparison={comparison} />)}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {structured && (
            <button className="btn btn-ghost h-7 px-2 text-[11px]" aria-expanded={inspect} aria-label={`Inspect ${item.name}`} onClick={() => setInspect((v) => !v)}>
              Inspect
            </button>
          )}
          <button className="btn btn-ghost h-7 px-2 text-[11px]" aria-haspopup="menu" aria-expanded={menu} aria-label={`Actions for ${item.name}`} onClick={() => setMenu((v) => !v)}>
            Actions ▾
          </button>
          {!fixedQty && (
            <button className="btn btn-ghost h-7 w-7 px-0" aria-label={`Decrease quantity of ${item.name}`} onClick={() => void update({ quantity: Math.max(0, item.quantity - 1) })}>
            −
            </button>
          )}
          {!fixedQty && (
            <button className="btn btn-ghost h-7 w-7 px-0" aria-label={`Increase quantity of ${item.name}`} onClick={() => void update({ quantity: item.quantity + 1 })}>
              +
            </button>
          )}
          <button
            className="btn btn-ghost h-7 w-7 px-0 hover:border-blood-400/70 hover:text-blood-400 disabled:opacity-30"
            aria-label={`Delete ${item.name}`}
            title={item.locked && !props.isGm ? 'Restricted by the Game Master – cannot be deleted' : 'Delete (you can undo for 5 seconds)'}
            disabled={!!item.locked && !props.isGm}
            onClick={() => props.onRemove(item)}
          >
            ✕
          </button>
        </div>
      </div>
      {menu && !structured && <div role="menu" aria-label={`Item options for ${item.name}`} className="mt-1.5 flex flex-wrap gap-1 rounded-lg border border-gold-700/40 bg-ink-950/90 p-1.5 text-xs">
        {structured && <button role="menuitem" className="btn btn-ghost px-2 py-1" onClick={() => (setMenu(false), setInspect(true))}>Inspect</button>}
        <button role="menuitem" className="btn btn-ghost px-2 py-1" onClick={() => (setMenu(false), setMode('edit'))}>Edit</button>
        {isStackable(item) && item.quantity > 1 && <button role="menuitem" className="btn btn-ghost px-2 py-1" onClick={() => (setMenu(false), setSplitQty(1), setMode('split'))}>Split stack</button>}
        {containers.length > 1 && <button role="menuitem" className="btn btn-ghost px-2 py-1" onClick={() => (setMenu(false), moveSelect.current?.focus())}>Move to container</button>}
        <button role="menuitem" className="btn btn-ghost px-2 py-1" disabled={!!item.locked && !props.isGm} title={item.locked && !props.isGm ? 'Restricted by the Game Master' : 'Delete item'} onClick={() => (setMenu(false), props.onRemove(item))}>Delete</button>
      </div>}
      {menu && structured && <ItemActions {...props} close={() => setMenu(false)} onInspect={() => (setMenu(false), setInspect(true))} onMode={(m) => (setMenu(false), setMode(m))} onRevealed={() => (setRevealed(true), setInspect(true), window.setTimeout(() => setRevealed(false), 1600))} />}
      {mode === 'reroll' && (
        <Confirm
          tone="arcane"
          title={`Reroll ${item.name}?`}
          confirm="Spend 1 Orb of Renewal and reroll"
          onCancel={() => setMode('view')}
          onConfirm={async () => {
            const r = await run({ type: 'itemReroll', tokenId: token.id, itemId: item.id, rev });
            if (r.ok) (setMode('view'), setInspect(true), setRevealed(true), window.setTimeout(() => setRevealed(false), 1600));
          }}
        >
          <p>
            All {item.mods?.length ?? 0} modifiers are replaced by a new random set that fits a {RARITY_LABEL[item.rarity ?? 'normal']} {baseItem(item.baseId)?.name ?? 'item'} of item level {item.itemLevel}. Base item, item level, rarity, owner and equipment slot stay the same.
          </p>
          <p className="text-amber-200">The new result can be worse and cannot be undone or previewed. You have {balanceOf({ currency: token.details?.currency }, 'orb')} Orb(s) of Renewal.</p>
        </Confirm>
      )}
      {(mode === 'augment' || mode === 'ascend') && (() => {
        const base = baseItem(item.baseId);
        const target = mode === 'ascend' ? (item.rarity === 'normal' ? 'magic' : 'rare') : (item.rarity as 'magic' | 'rare');
        const pool = base ? addableMods(base, target, item.itemLevel ?? 1, item.mods ?? []) : [];
        const adds = mode === 'augment' ? 1 : Math.max(1, AFFIX_RULES[target].min - (item.mods?.length ?? 0));
        const orb = mode === 'augment' ? 'augment' : 'ascend';
        return (
          <Confirm
            tone="arcane"
            title={mode === 'augment' ? `Augment ${item.name}?` : `Ascend ${item.name} to ${RARITY_LABEL[target]}?`}
            confirm={mode === 'augment' ? 'Spend 1 Orb of Augmentation' : 'Spend 1 Orb of Ascension'}
            onCancel={() => setMode('view')}
            onConfirm={async () => {
              const r = await run({ type: mode === 'augment' ? 'itemAugment' : 'itemAscend', tokenId: token.id, itemId: item.id, rev });
              if (r.ok) (setMode('view'), setInspect(true), setRevealed(true), window.setTimeout(() => setRevealed(false), 1600));
            }}
          >
            <p>
              {mode === 'augment'
                ? `Adds 1 random modifier. The ${item.mods?.length ?? 0} existing modifier(s) stay unchanged.`
                : `${RARITY_LABEL[item.rarity ?? 'normal']} → ${RARITY_LABEL[target]}: all existing modifiers stay; ${adds} random modifier${adds === 1 ? ' is' : 's are'} added. Base item and item level stay the same.`}
            </p>
            <p className="text-marble-400" data-testid="orb-outcomes">
              Possible outcomes (one of {pool.length}, by weight): {pool.slice(0, 10).map((d) => d.name).join(', ')}
              {pool.length > 10 ? ' …' : ''}. The actual roll happens on the server after you confirm – it cannot be previewed or undone.
            </p>
            <p className="text-marble-500">You have {balanceOf({ currency: token.details?.currency }, orb)} {orb === 'augment' ? 'Orb(s) of Augmentation' : 'Orb(s) of Ascension'}.</p>
          </Confirm>
        );
      })()}
      {mode === 'activate' && (
        <Confirm
          tone="arcane"
          title={`Activate ${uniqueDef(item.uniqueId)?.ability?.name ?? 'ability'}?`}
          confirm="Twist time – skip this turn"
          onCancel={() => setMode('view')}
          onConfirm={async () => {
            if ((await run({ type: 'itemActivate', tokenId: token.id, itemId: item.id, rev })).ok) setMode('view');
          }}
        >
          <p>{uniqueDef(item.uniqueId)?.ability?.text}</p>
          <ul className="list-disc pl-4 text-marble-400">
            {uniqueDef(item.uniqueId)?.ability?.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </Confirm>
      )}
      {mode === 'salvage' && (
        <Confirm
          tone="blood"
          title={`Salvage ${item.name}?`}
          confirm={`Salvage for ${salvageReward(item)} Arcane Fragment${salvageReward(item) === 1 ? '' : 's'}`}
          onCancel={() => setMode('view')}
          onConfirm={async () => {
            if ((await run({ type: 'itemSalvage', tokenId: token.id, itemId: item.id, rev })).ok) setMode('view');
          }}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="text-marble-500">Item</dt>
            <dd>{item.identified === false ? `Unidentified ${item.name}` : item.name}</dd>
            <dt className="text-marble-500">Rarity</dt>
            <dd>{RARITY_LABEL[item.rarity ?? 'normal']}</dd>
            <dt className="text-marble-500">Item level</dt>
            <dd>{item.itemLevel ?? '—'}</dd>
            <dt className="text-marble-500">Reward</dt>
            <dd className="font-semibold text-arcane-300" data-testid="salvage-reward">
              {salvageReward(item)} Arcane Fragment{salvageReward(item) === 1 ? '' : 's'}
            </dd>
          </dl>
          <p className="text-amber-200">The item is destroyed permanently.</p>
        </Confirm>
      )}
      {mode === 'revoke' && (
        <Confirm
          tone="blood"
          title={`Revoke ${item.name} from ${token.name}?`}
          confirm="Revoke item"
          onCancel={() => setMode('view')}
          onConfirm={async () => {
            if ((await run({ type: 'gmRevokeItem', tokenId: token.id, itemId: item.id, ...(reason.trim() ? { reason: reason.trim() } : {}) })).ok) setMode('view');
          }}
        >
          <p>Generated items return to the Arsenal tray; the action is recorded in the item audit log.</p>
          <input className={`${input} w-full`} placeholder="Reason (optional)" aria-label="Revoke reason" value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} />
        </Confirm>
      )}
      {inspect && structured && (
        <div className={`mt-2 ${revealed ? 'apex-reveal' : ''}`}>
          <ItemInspect item={item} inventory={props.allItems} equipment={props.eq} containers={containers} rules={props.rules} gmView={props.isGm} onClose={() => setInspect(false)} />
        </div>
      )}
      {mode === 'split' && (
        <form
          className="mt-1.5 flex items-center gap-2 text-[11px] text-marble-300"
          onSubmit={async (e) => {
            e.preventDefault();
            if ((await run({ type: 'invSplitStack', tokenId: token.id, itemId: item.id, rev, quantity: splitQty, newItemId: newEntryId('itm') })).ok) setMode('view');
          }}
        >
          Split off
          <input className={`${input} w-16 py-0.5 text-xs`} aria-label={`Quantity to split from ${item.name}`} type="number" min={1} max={item.quantity - 1} value={splitQty} onChange={(e) => setSplitQty(Math.max(1, Math.min(item.quantity - 1, Math.round(Number(e.target.value) || 1))))} />
          <button className="btn btn-gold px-2 py-0.5" type="submit">
            Confirm split
          </button>
          <button className="btn btn-ghost px-2 py-0.5" type="button" onClick={() => setMode('view')}>
            Cancel
          </button>
        </form>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
        <select
          ref={moveSelect}
          aria-label={`Move ${item.name} to`}
          className="rounded-md border border-ink-600 bg-ink-900 px-1.5 py-0.5 text-[11px] text-marble-300"
          value={containerOfItem(item, containers)}
          onChange={(e) => props.onMove(item, e.target.value, null)}
        >
          {containers.map((c) => (
            <option key={c.id} value={c.id}>
              → {c.name}
            </option>
          ))}
        </select>
        {reorderable && (
          <>
            <button className="text-marble-500 hover:text-gold-200 disabled:opacity-30" aria-label={`Move ${item.name} up`} disabled={!props.prev} onClick={() => props.prev && props.onMove(item, containerOfItem(item, containers), props.prev.id)}>
              ↑
            </button>
            <button className="text-marble-500 hover:text-gold-200 disabled:opacity-30" aria-label={`Move ${item.name} down`} disabled={!props.next} onClick={() => props.next && props.onMove(props.next, containerOfItem(item, containers), item.id)}>
              ↓
            </button>
          </>
        )}
        <button
          className="text-marble-500 hover:text-gold-200"
          onClick={() => {
            setDraft({ name: item.name, description: item.description, notes: item.notes ?? '', quantity: item.quantity, weightKg: item.weightKg !== undefined ? String(item.weightKg) : '' });
            setMode('edit');
          }}
        >
          Edit
        </button>
        {isStackable(item) && item.quantity > 1 && (
          <button className="text-marble-500 hover:text-gold-200" onClick={() => (setSplitQty(1), setMode('split'))}>
            Split
          </button>
        )}
        {!props.isGm && <HandOver scene={props.game?.scene} tokenId={token.id} item={item} refresh={() => props.game?.online?.refresh()} />}
        {mergeTarget && (
          <button className="text-marble-500 hover:text-gold-200" title={`Merge into the other “${mergeTarget.name}” stack`} onClick={() => void run({ type: 'invMergeStack', tokenId: token.id, itemId: item.id, rev, intoItemId: mergeTarget.id, intoRev: mergeTarget.rev ?? 0 })}>
            Merge stacks
          </button>
        )}
      </div>
    </li>
  );
}

/** Item action menu: every action is listed; unavailable ones are disabled with the reason shown. */
function ItemActions(props: CardProps & { item: Item; close: () => void; onInspect: () => void; onMode: (m: 'edit' | 'reroll' | 'salvage' | 'revoke' | 'augment' | 'ascend' | 'activate') => void; onRevealed: () => void }) {
  const { token, item, run, eq } = props;
  const purse = { currency: token.details?.currency };
  const actor = props.isGm ? ({ role: 'gm' } as const) : ({ role: 'player', tokenId: token.id } as const);
  const slot = slotOfItem(eq, item.id);
  const target = suggestSlot(eq, item);
  const rev = item.rev ?? 0;
  const rows: Array<{ label: string; check: Check; act: () => void }> = [
    {
      label: 'Identify',
      check: canIdentify(purse, item),
      act: async () => {
        props.close();
        if ((await run({ type: 'itemIdentify', tokenId: token.id, itemId: item.id, rev })).ok) props.onRevealed();
      },
    },
    slot
      ? { label: `Unequip (${SLOT_LABEL[slot]})`, check: { ok: true }, act: () => (props.close(), void run({ type: 'unequipSlot', tokenId: token.id, slot })) }
      : {
          label: target ? `Equip (${SLOT_LABEL[target]}${eq.slots[target] ? ', replaces current' : ''})` : 'Equip',
          check: item.identified === false ? { ok: false, reason: 'Identify this item before equipping it.' } : !item.equip ? { ok: false, reason: 'This item cannot be equipped.' } : !target ? { ok: false, reason: 'No fitting slot in the active weapon set.' } : { ok: true },
          act: () => (props.close(), target && void run({ type: 'equipItem', tokenId: token.id, itemId: item.id, slot: target })),
        },
    { label: 'Reroll (Orb of Renewal)', check: canReroll(purse, item), act: () => props.onMode('reroll') },
    { label: 'Augment (Orb of Augmentation)', check: canAugment(purse, item), act: () => props.onMode('augment') },
    { label: 'Ascend (Orb of Ascension)', check: canAscend(purse, item), act: () => props.onMode('ascend') },
    ...(uniqueDef(item.uniqueId)?.ability
      ? [{ label: `Activate: ${uniqueDef(item.uniqueId)!.ability!.name}`, check: canActivate({ equipment: token.details?.equipment, timeTwist: token.details?.timeTwist }, item), act: () => props.onMode('activate') }]
      : []),
    { label: 'Salvage', check: canSalvage({ equipment: token.details?.equipment }, item, actor), act: () => props.onMode('salvage') },
  ];
  if (props.isGm && item.charge) rows.push({ label: 'Recharge (GM, long rest)', check: item.charge.spent ? { ok: true } : { ok: false, reason: 'Already charged.' }, act: () => (props.close(), void run({ type: 'gmRechargeItem', tokenId: token.id, itemId: item.id })) });
  if (props.isGm) {
    rows.push({ label: 'Revoke (GM)', check: { ok: true }, act: () => props.onMode('revoke') });
    rows.push({ label: item.locked ? 'Lift GM restriction' : 'Restrict (no salvage/delete)', check: { ok: true }, act: () => (props.close(), void run({ type: 'gmSetItemLock', tokenId: token.id, itemId: item.id, locked: !item.locked })) });
  }
  return (
    <div role="menu" aria-label={`Actions for ${item.name}`} className="mt-1.5 grid gap-1 rounded-lg border border-gold-700/40 bg-ink-950/90 p-1.5 text-xs sm:grid-cols-2">
      <button role="menuitem" className="rounded-md border border-ink-600 px-2 py-1 text-left text-marble-100 hover:border-gold-400/70 hover:bg-gold-400/10" onClick={props.onInspect}>Inspect</button>
      <button role="menuitem" className="rounded-md border border-ink-600 px-2 py-1 text-left text-marble-100 hover:border-gold-400/70 hover:bg-gold-400/10" onClick={() => props.onMode('edit')}>Edit</button>
      {rows.map((r) => (
        <button
          key={r.label}
          role="menuitem"
          disabled={!r.check.ok}
          onClick={r.act}
          className="rounded-md border border-ink-600 px-2 py-1 text-left text-marble-100 hover:border-gold-400/70 hover:bg-gold-400/10 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-ink-600 disabled:hover:bg-transparent"
        >
          <span className="block font-medium">{r.label}</span>
          {!r.check.ok && <span className="block text-[10px] text-marble-500">{r.check.reason}</span>}
          {r.check.ok && r.label === 'Identify' && <span className="block text-[10px] text-marble-500">Uses 1 {CURRENCIES.seal.name} (you have {balanceOf(purse, 'seal')})</span>}
        </button>
      ))}
    </div>
  );
}

function Confirm({ title, confirm, tone, children, onConfirm, onCancel }: { title: string; confirm: string; tone: 'arcane' | 'blood'; children: React.ReactNode; onConfirm: () => Promise<void>; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div role="alertdialog" aria-label={title} className={`mt-1.5 space-y-1.5 rounded-lg border p-2 text-xs text-marble-200 ${tone === 'arcane' ? 'border-arcane-400/60 bg-arcane-500/10' : 'border-blood-400/60 bg-blood-800/30'}`}>
      <p className="font-semibold text-marble-50">{title}</p>
      {children}
      <div className="flex justify-end gap-2">
        <button className="btn btn-ghost px-2 py-0.5" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button
          className="btn btn-gold px-2 py-0.5"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirm}
        </button>
      </div>
    </div>
  );
}

/** Character sheet is loaded once for the weight gauge and local equip comparison, refreshed on sheet pings. */

function EquipmentComparison({ comparison }: { comparison: Comparison }) {
  const { preview, lines, verdict } = comparison;
  const tone = (l: CompareLine) => (l.neutral || l.delta === undefined ? 'text-marble-300' : l.good ? 'text-emerald-300' : 'text-rose-300');
  const show = (l: CompareLine) => (l.delta === undefined || l.neutral || l.label.startsWith('Damage') ? `${l.current} → ${l.candidate}` : `${l.current} → ${l.candidate} (${fmt(l.delta)})`);
  return (
    <aside aria-label={`Comparison for ${SLOT_LABEL[preview.slot]}`} className="pointer-events-none absolute left-2 right-2 top-full z-30 mt-1 rounded-md border border-gold-600/60 bg-ink-950/95 p-2 text-[11px] shadow-xl shadow-black/60" data-testid="equipment-comparison">
      <div className="grid grid-cols-2 gap-2 border-b border-ink-700 pb-1 text-marble-300">
        <p><span className="block text-[9px] uppercase tracking-wider text-marble-500">Worn now · {SLOT_LABEL[preview.slot]}</span>{preview.currentItem?.name ?? 'Empty slot'}</p>
        <p><span className="block text-[9px] uppercase tracking-wider text-marble-500">This item</span>{preview.candidateItem.name} <b className={VERDICT[verdict].className.split(' ').find((c) => c.startsWith('text-'))}>{VERDICT[verdict].label}</b></p>
      </div>
      {lines.length ? <ul className="mt-1 space-y-0.5">{lines.map((line) => <li key={line.label} className="flex justify-between gap-2"><span className="text-marble-400">{line.label}</span><span className={tone(line)}>{show(line)}</span></li>)}</ul> : <p className="mt-1 text-marble-400">No derived number changes for this slot.</p>}
      <p className="mt-1 border-t border-ink-700 pt-1 text-[10px] text-marble-500">Same rules as the character sheet and scene combat. Right-click to equip.</p>
    </aside>
  );
}

/** Armour pieces: armour / evasion ratings, weight class and stealth – the base's identity at a glance. */
function ArmourLine({ item }: { item: Item }) {
  const e = item.equip;
  if (!e) return null;
  const base = baseItem(item.baseId);
  const bits: string[] = [];
  { const d = defenceOf(({ armor: 'body', head: 'head', gloves: 'hands', boots: 'feet' } as const)[e.kind as 'armor'] ?? 'body', e); if (d) bits.push(`${DEFENCE_LABEL[d.kind]} +${d.value}`); }
  if (e.acBonus) bits.push(`+${e.acBonus} AC`);
  if (e.damage) bits.push(`${e.damage}${e.versatileDamage ? ` / ${e.versatileDamage}` : ''} ${e.damageType ?? ''}`.trim());
  if (base?.requirements?.str) bits.push(`STR ${base.requirements.str}`);
  if (base?.stealthDisadvantage) bits.push('Stealth disadvantage');
  if (!bits.length) return null;
  return <p className="text-[11px] text-marble-400" data-testid="base-line">{bits.join(' · ')}</p>;
}

/** Carrying-capacity bonus (lb) from equipped, identified modifiers in active slots. */
export function carryBonusLb(items: Item[], eq: Equipment, rules: ItemRules): number {
  const byId = new Map(items.map((i) => [i.id, i]));
  const worn = activeSlots(eq)
    .map((slot) => ({ slot, item: eq.slots[slot] ? byId.get(eq.slots[slot]!) : undefined }))
    .filter((x): x is { slot: typeof x.slot; item: Item } => !!x.item);
  return itemBonuses(worn, rules).carry.value;
}

