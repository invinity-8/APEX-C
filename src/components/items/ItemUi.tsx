/**
 * Shared item UI (APEX 0.6): original currency glyphs, the currency bar, and the item inspection card ("tooltip").
 * Everything here renders data the viewer already has – no requests on hover or open.
 */

import { EQUIP_SLOTS, SLOT_LABEL, activeSlots, equipmentOf, itemBonuses, slotOfItem, type Equipment, type EquipSlot } from '../../game/equipment';
import { defenceOf } from '../../game/items/armour';
import { baseItem } from '../../game/items/bases';
import { ItemIcon } from './ItemIcon';
import { CURRENCIES, type CurrencyId } from '../../game/items/currency';
import { modifier, modText, rollInfo, shownMod, type ModDef } from '../../game/items/modifiers';
import { uniqueDef } from '../../game/items/uniques';
import { formatReduction } from '../../game/items/resistance';
import { DEFAULT_ITEM_RULES, RARITY_LABEL, type ItemRules } from '../../game/items/rules';
import type { Item } from '../../game/types';
import { RARITY_STYLE } from '../itemPresentation';

// ---------------------------------------------------------------- currency glyphs (original SVG)

export function CurrencyIcon({ id, size = 20 }: { id: CurrencyId; size?: number }) {
  if (id !== 'gold') return <ItemIcon item={{ baseId: `orb-${id}`, name: CURRENCIES[id].name, kind: 'misc' }} bare size={size} />;
  const c = CURRENCIES.gold.color;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <circle cx="12" cy="12" r="8.5" fill="#6b4a10" stroke={c} strokeWidth="1.6" /><circle cx="12" cy="12" r="6" fill="#c9962e" stroke="#ffe49a" strokeWidth=".7" />
      <path d="M9.4 15l2.6-6.4L14.6 15M10.3 13h3.4" fill="none" stroke="#5a3a08" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ---------------------------------------------------------------- inspection card

const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

export function baseStatLines(item: Item): string[] {
  const e = item.equip;
  const base = baseItem(item.baseId);
  const out: string[] = [];
  if (e?.kind === 'weapon') out.push(`${e.damage ?? '?'} ${e.damageType ?? ''}`.trim() + (e.properties?.length ? ` · ${e.properties.join(', ')}` : ''));
  const slot = e && ({ armor: 'body', head: 'head', shoulders: 'shoulders', gloves: 'hands', boots: 'feet' } as Partial<Record<string, 'body' | 'head' | 'shoulders' | 'hands' | 'feet'>>)[e.kind], own = slot && e ? defenceOf(slot, e, base?.equip) : null;
  if (own) out.push(own.kind === 'armour' ? `${own.value} Armour (no Dexterity)` : own.kind === 'evasion' ? `${own.value} Evasion (with your Dexterity)` : `${own.value} Energy Shield`);
  if (e?.acBonus) out.push(`AC ${fmt(e.acBonus)}`);
  if (e?.attackBonus) out.push(`${fmt(e.attackBonus)} to attack and damage`);
  if (base?.description && base.category === 'weapon') out.push(base.description);
  return out;
}

/** Where an item is: equipped slot (active or not) or its container. */
export function locationOf(item: Item, eq: Equipment, containers: Array<{ id: string; name: string }>): string {
  const slot = slotOfItem(eq, item.id);
  if (slot) return `Equipped · ${SLOT_LABEL[slot]}${activeSlots(eq).includes(slot) ? '' : ' (inactive)'}`;
  return containers.find((c) => c.id === item.container)?.name ?? containers[0]?.name ?? 'Inventory';
}

/** APEX 0.7: quest item picture, restrictions and (GM only) notes; currency bundles from loot drafts. */
function QuestDetails({ item, gmView }: { item: Item; gmView: boolean }) {
  if (item.grant) return <p className="mt-2 border-t border-ink-700 pt-1.5 text-marble-300">Currency bundle – giving it adds the currency to the character’s purse.</p>;
  const q = item.quest!;
  return (
    <div className="mt-2 space-y-1 border-t border-ink-700 pt-1.5" data-testid="quest-details">
      <div className="text-[10px] uppercase tracking-wider text-gold-300">
        Quest item{item.locked ? ' · cannot be salvaged or deleted' : ''}
        {item.bound ? ' · cannot be transferred' : ''}
      </div>
      {q.image && <img src={q.image} alt={item.name} referrerPolicy="no-referrer" loading="lazy" className="max-h-40 rounded border border-ink-700 object-contain" />}
      {item.description && <p className="whitespace-pre-wrap text-marble-200">{item.description}</p>}
      {gmView && q.gmNotes && (
        <p className="rounded border border-amber-400/30 bg-amber-400/5 p-1.5 text-amber-200" data-testid="quest-gm-notes">
          <span className="text-[10px] uppercase tracking-wider">GM notes (hidden from players): </span>
          {q.gmNotes}
        </p>
      )}
    </div>
  );
}

export function ItemInspect({
  item,
  inventory,
  equipment,
  containers = [],
  rules = DEFAULT_ITEM_RULES,
  gmView = false,
  explain,
  onClose,
}: {
  item: Item;
  inventory: Item[];
  equipment?: Equipment;
  containers?: Array<{ id: string; name: string }>;
  rules?: ItemRules;
  /** The GM sees hidden modifiers of unidentified items (marked as hidden from the player). */
  gmView?: boolean;
  /** APEX 4.4 – Alt is held: names, tiers and ranges of the modifiers and what the values mean; false: a hint that this exists */
  explain?: boolean;
  onClose?: () => void;
}) {
  const eq = equipmentOf({ equipment });
  const base = baseItem(item.baseId);
  const r = item.rarity ? RARITY_STYLE[item.rarity] : null;
  const hidden = item.identified === false;
  const items = new Map(inventory.map((i) => [i.id, i]));
  const worn = activeSlots(eq)
    .map((s) => ({ slot: s, item: eq.slots[s] ? items.get(eq.slots[s]!) : undefined }))
    .filter((x): x is { slot: EquipSlot; item: Item } => !!x.item?.equip);
  const totals = itemBonuses(worn, rules);
  const equippedActive = worn.some((w) => w.item.id === item.id);
  const showMods = !hidden || gmView;
  return (
    <div className="rounded-lg border bg-ink-950/95 p-3 text-xs shadow-2xl" style={{ borderColor: r?.border ?? 'rgba(var(--apex-accent-rgb),.4)' }} role="dialog" aria-label={`Details of ${item.name}`} data-inspect={item.id}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg font-black leading-tight" style={{ color: r?.color ?? '#efe7d6' }}>
            {hidden ? `Unidentified ${item.name}` : item.name}
          </div>
          <div className="text-[11px] text-marble-400">
            {r && <span style={{ color: r.color }}>{RARITY_LABEL[item.rarity!]}</span>}
            {base && <span> · {base.name}</span>}
            {base && <span className="text-marble-500"> ({base.subtype})</span>}
            {item.itemLevel !== undefined && <span> · Item level {item.itemLevel}</span>}
          </div>
        </div>
        <ItemIcon item={item} size={58} />
        {onClose && (
          <button className="text-marble-500 hover:text-gold-200" aria-label="Close details" onClick={onClose}>
            ✕
          </button>
        )}
      </div>
      {(item.quest || item.grant) && <QuestDetails item={item} gmView={gmView} />}
      {baseStatLines(item).length > 0 && (
        <ul className="mt-2 border-t border-ink-700 pt-1.5 text-marble-200">
          {baseStatLines(item).map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      {explain && !hidden && explainBase(item).length > 0 && <div className="tip-more" data-testid="tip-base">{explainBase(item).map(([k, t]) => <p key={k}><b>{k}</b> {t}</p>)}</div>}
      <div className="mt-2 border-t border-ink-700 pt-1.5" aria-label="Modifiers">
        {hidden && !gmView && <p className="italic text-marble-400">Unidentified – its modifiers are unknown. Use a Seal of Revelation to reveal them.</p>}
        {hidden && gmView && <p className="mb-1 text-[10px] uppercase tracking-wider text-amber-300">Hidden from the player until identified</p>}
        {showMods && (item.mods ?? []).length === 0 && !hidden && <p className="text-marble-500">No modifiers.</p>}
        {showMods && (
          <ul className="space-y-0.5">
            {(item.mods ?? []).filter((m) => shownMod(m.modId)).map((m, i) => {
              const def = modifier(m.modId);
              if (!def) return <li key={i}>Unknown modifier</li>;
              const e = def.effect;
              const res = e.type === 'resistance' ? totals.resistances[e.element] : null;
              return (
                <li key={i} data-mod={m.modId}>
                  <ModLine def={def} m={m} fixed={item.rarity === 'unique'} color={def.flavor ? '#b9b2a2' : r?.color} plain={explain !== undefined} />
                  {explain && <ModMore def={def} m={m} fixed={item.rarity === 'unique'} />}
                  {res && equippedActive && (
                    <div className="pl-2 text-[11px] text-marble-400">
                      {e.type === 'resistance' && `${e.element[0].toUpperCase()}${e.element.slice(1)} Resistance total: ${res.total} points${res.total > res.value ? ` (capped at ${res.cap})` : ''} · Effective damage reduction: ${formatReduction(res.reduction)}`}
                    </div>
                  )}
                  {res && !equippedActive && <div className="pl-2 text-[11px] text-marble-500">{`${m.value} points = ${formatReduction(m.value / 200)} damage reduction on its own (equip it to count)`}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {uniqueDef(item.uniqueId) && (
        <div className="mt-2 border-t border-ink-700 pt-1.5" data-unique={item.uniqueId}>
          <p className="italic text-[#c08a5c]">{uniqueDef(item.uniqueId)!.flavor}</p>
          {!!uniqueDef(item.uniqueId)!.lines?.length && <ul className="mt-1 space-y-0.5 text-[#d9a273]" data-testid="unique-lines">{uniqueDef(item.uniqueId)!.lines!.map((l) => <li key={l}>✧ {l}</li>)}</ul>}
          {!!uniqueDef(item.uniqueId)!.price?.length && <ul className="mt-1 space-y-0.5 text-[#e08a7a]" data-testid="unique-price">{uniqueDef(item.uniqueId)!.price!.map((l) => <li key={l}>⸸ {l}</li>)}</ul>}
          {uniqueDef(item.uniqueId)!.ability && (
            <div className="mt-1.5 rounded-md border border-[#c9733a]/50 bg-[#c9733a]/10 p-2">
              <p className="font-semibold text-[#e8a06a]">
                {uniqueDef(item.uniqueId)!.ability!.name}
                <span className="ml-2 text-[10px] font-normal text-marble-400" data-testid="unique-charge">
                  {item.charge?.spent ? 'Spent – recharges once per long rest' : 'Charged'}
                </span>
              </p>
              <p className="text-marble-200">{uniqueDef(item.uniqueId)!.ability!.text}</p>
              <ul className="mt-1 list-disc pl-4 text-[11px] text-marble-400">
                {uniqueDef(item.uniqueId)!.ability!.rules.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {base?.requirements?.str && <p className="mt-1.5 text-marble-400">Requires Strength {base.requirements.str} (otherwise −10 ft speed)</p>}
      {base?.stealthDisadvantage && <p className="text-marble-400">Disadvantage on Stealth checks</p>}
      {/* only for owned items – tray, loot roll and merchant previews have no inventory location */}
      {(items.has(item.id) || item.locked) && (
        <p className="mt-1.5 text-marble-400">
          {items.has(item.id) && (
            <>
              Location: <span className="text-marble-200">{locationOf(item, eq, containers)}</span>
            </>
          )}
          {item.locked && <span className="ml-2 text-amber-300">· Restricted by the GM</span>}
        </p>
      )}
      {item.history && item.history.length > 0 && (
        <details className="mt-1 text-marble-500">
          <summary className="cursor-pointer">History</summary>
          <ul>
            {item.history.map((h, i) => (
              <li key={i}>
                Day {h.day}: {h.text}
              </li>
            ))}
          </ul>
        </details>
      )}
      {explain === false && !hidden && (!!item.mods?.length || explainBase(item).length > 0) && <p className="tip-hint"><kbd>Alt</kbd> names, tiers, ranges and what it all means</p>}
      {base && base.source.name === 'SRD 5.1' && <p className="mt-1 text-[10px] text-marble-600">Base statistics: SRD 5.1, CC BY 4.0.</p>}
    </div>
  );
}

export const EQUIP_ORDER = EQUIP_SLOTS;

/** APEX 3.6 – one modifier with its tier (T1 = best) and the range it was rolled in; the bar shows how lucky the roll was. */
export function ModLine({ def, m, fixed, color, plain }: { def: ModDef; m: { tier: number; value: number }; fixed?: boolean; color?: string; /** without the range (Alt shows it) */ plain?: boolean }) {
  const i = rollInfo(def, m), ranged = i.max > i.min;
  return (
    <span className="mod-line">
      {!fixed && <b className={`mod-tier t${Math.min(6, i.rank)}`} title={`${def.affix === 'prefix' ? 'Prefix' : 'Suffix'} “${def.name}”, tier ${i.rank} of ${i.of} (1 is the best)`}>T{i.rank}</b>}
      <span style={{ color }}>{modText(def, m.value)}</span>
      {!fixed && !plain && ranged && <small title={`This tier rolls ${i.min} to ${i.max}`}>{i.min}–{i.max}<i aria-hidden style={{ '--luck': i.luck } as React.CSSProperties} /></small>}
      {def.flavor && <small>{def.flavor}</small>}
    </span>
  );
}

/** APEX 4.4 – what stands behind a modifier: prefix or suffix and its name, the tier and what it can roll, where the tier begins, what it does. */
function ModMore({ def, m, fixed }: { def: ModDef; m: { tier: number; value: number }; fixed?: boolean }) {
  const i = rollInfo(def, m), tier = def.tiers[def.tiers.length - i.rank], next = def.tiers[def.tiers.length - i.rank + 1];
  if (fixed) return <span className="tip-more">{def.description && def.description !== def.text ? def.description.replaceAll('{v}', String(m.value)) : 'Always like this on this unique.'}</span>;
  return (
    <span className="tip-more" data-testid="mod-more">
      <b>{def.affix === 'prefix' ? 'Prefix' : 'Suffix'} “{def.name}”</b> · tier {i.rank} of {i.of}{i.rank === 1 ? ' (the best)' : ''}<br />
      {i.max > i.min ? <>rolls {i.min} to {i.max}, this one is <b>{m.value}</b><span className="tip-bar" style={{ '--luck': i.luck } as React.CSSProperties} /></> : <>always {i.min}<br /></>}
      <i>from item level {tier?.ilvl ?? 1}{next ? `; tier ${i.rank - 1} (${next.min === next.max ? next.min : `${next.min}–${next.max}`}) from ${next.ilvl}` : ''}</i>
      {def.description && <><br />{def.description.replaceAll('{v}', String(m.value))}</>}
    </span>
  );
}
/** What the numbers of the thing itself mean. */
const PROPERTY: Record<string, string> = { finesse: 'Strength or Dexterity, whichever is better.', light: 'Good for fighting with two weapons.', heavy: 'Small creatures have disadvantage.', reach: 'Reaches 10 ft.', thrown: 'Can be thrown; it lies where it lands.', 'two-handed': 'Needs both hands.', versatile: 'More damage in two hands (the value in brackets).', loading: 'One shot per action, bonus action or reaction.', ammunition: 'Uses up ammunition; disadvantage beyond the normal range and next to an enemy.' };
export function explainBase(item: Item): Array<[string, string]> {
  const e = item.equip, base = baseItem(item.baseId), out: Array<[string, string]> = [];
  if (e?.kind === 'weapon') { out.push(['Damage', `${e.damage ?? '?'} ${e.damageType ?? ''}: rolled on a hit, plus Strength or Dexterity. A critical hit rolls the dice twice.`]); for (const p of e.properties ?? []) { const k = Object.keys(PROPERTY).find((x) => p.toLowerCase().startsWith(x)); if (k) out.push([p, PROPERTY[k]]); } }
  const slot = e && ({ armor: 'body', head: 'head', shoulders: 'shoulders', gloves: 'hands', boots: 'feet' } as Partial<Record<string, 'body' | 'head' | 'shoulders' | 'hands' | 'feet'>>)[e.kind], own = slot && e ? defenceOf(slot, e, base?.equip) : null;
  if (own) out.push(own.kind === 'armour' ? ['Armour', 'Counts towards your Armor Class; Dexterity does not.'] : own.kind === 'evasion' ? ['Evasion', 'Counts towards your Armor Class together with your Dexterity.'] : ['Energy Shield', 'Takes damage before your hit points and is full again after every fight.']);
  if (e?.acBonus) out.push(['AC', 'Added to your Armor Class while it is worn.']);
  if (item.itemLevel !== undefined && item.mods?.length) out.push(['Item level', `${item.itemLevel}: decides which tiers of modifiers can be on it. T1 is the best tier.`]);
  return out;
}
