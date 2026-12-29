/**
 * APEX 4.1 – old things become real ones. Before the item system, characters came with lines of text (“Dagger”, “Healing
 * Potion”, “Studded Leather”). Whatever has a counterpart in the item catalogue is replaced by it: same id (so it stays in its
 * slot), same amount, with everything the item system offers. Things of the story keep their name and their words.
 */
import type { GameState, Item, Token } from '../types.js';
import { baseByName, baseItem, type BaseItem } from './bases.js';
import { ammoOf } from '../ammunition.js';

export const ITEMS_REV = 1;
const plain = (s: string) => s.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').trim();
/** Names that older sheets use for things the catalogue calls something else. */
const ALIAS: Record<string, string> = {
  'healing potion': 'Potion of Healing', 'heiltrank': 'Potion of Healing', 'potion of healing (common)': 'Potion of Healing', 'health potion': 'Potion of Healing', 'greater healing potion': 'Potion of Greater Healing', 'superior healing potion': 'Potion of Superior Healing',
  'studded leather': 'Studded Leather Armor', leather: 'Leather Armor', 'padded': 'Padded Armor', hide: 'Hide Armor', 'splint': 'Splint Armor', plate: 'Plate Armor', 'rope': 'Rope, Hempen (50 feet)', 'hempen rope': 'Rope, Hempen (50 feet)', 'hempen rope (50 feet)': 'Rope, Hempen (50 feet)', 'climbing rope': 'Climbing Rope',
  rations: 'Rations (1 day)', ration: 'Rations (1 day)', 'hooded lantern': 'Lantern, Hooded', "thieves' tools": "Thieves' Tools", "healer's kit": "Healer's Kit", 'light crossbow': 'Light Crossbow', 'crossbow, light': 'Light Crossbow', 'crossbow, hand': 'Hand Crossbow', 'crossbow, heavy': 'Heavy Crossbow',
  arrows: 'Arrow', 'arrows (20)': 'Arrow', bolts: 'Crossbow Bolt', 'crossbow bolts': 'Crossbow Bolt', 'crossbow bolts (20)': 'Crossbow Bolt', 'sling bullets': 'Sling Bullet', 'blowgun needles': 'Blowgun Needle',
};
const byPlain = new Map<string, BaseItem | null>();
export function counterpart(name: string): BaseItem | null {
  const n = plain(name); if (byPlain.has(n)) return byPlain.get(n)!; const b = baseByName(ALIAS[n] ?? '') ?? baseByName(name) ?? baseByName(n.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/'S\b/g, "'s")) ?? null; byPlain.set(n, b); return b;
}
/** Is this one of the old lines that has a real counterpart now? */
export const isLegacy = (i: Item): boolean => !i.baseId && !i.quest && !i.uniqueId && !i.grant && !!counterpart(i.name);

export function upgradeItem(i: Item): Item {
  const base = !i.baseId && !i.quest && !i.uniqueId && !i.grant ? counterpart(i.name) : null; if (!base) return i;
  const kind = base.category === 'weapon' ? 'weapon' : base.category === 'armor' || base.category === 'shield' ? 'armor' : base.category === 'consumable' ? 'consumable' : i.kind;
  return { ...i, name: base.name, baseId: base.id, kind, description: base.description ?? '', itemLevel: i.itemLevel ?? 1, rev: (i.rev ?? 0) + 1, ...(base.equip ? { equip: { ...structuredClone(base.equip), gmLocked: true }, rarity: i.rarity ?? 'normal' } : {}) };
}
/** One character. Returns what was replaced (names). Mutates the token. */
export function upgradeToken(t: Token): string[] {
  const done: string[] = [], fix = (list: Item[]) => list.filter((i) => i.quantity > 0).map((i) => { const n = upgradeItem(i); if (n !== i) done.push(i.name === n.name ? n.name : `${i.name} → ${n.name}`); return n; });
  t.inventory = fix(t.inventory ?? []); if (t.stash) t.stash = fix(t.stash);
  // whoever owns a bow has something to shoot with – once
  for (const w of t.inventory) {
    const k = w.equip?.properties?.includes('ammunition') ? ammoOf(baseItem(w.baseId)?.name ?? w.name) : null; if (!k || t.ammoOut?.includes(k.id) || t.inventory.some((x) => baseItem(x.baseId)?.ammo === k.id || (!x.equip && k.re.test(x.name)))) continue;
    const base = baseByName(k.base)!; t.inventory.push({ id: `ammo-${k.id}-${t.id}`.slice(0, 60), name: base.name, baseId: base.id, kind: 'consumable', description: base.description ?? '', quantity: 20, rev: 0, itemLevel: 1, container: w.container }); done.push(`20 ${k.label}`);
  }
  return done;
}
/** Once per campaign (`itemsRev`), when the state is read; it is kept with the next thing anybody does. */
export function upgradeItems(s: GameState): void {
  if ((s.itemsRev ?? 0) >= ITEMS_REV) return; const report: Record<string, string[]> = {};
  for (const t of Object.values(s.tokens ?? {})) if (t.kind === 'player') { const d = upgradeToken(t); if (d.length) report[t.id] = d; }
  s.itemsRev = ITEMS_REV; if (Object.keys(report).length) s.itemsReport = report;
}
