/**
 * APEX 2.9 – the 3D figure in the gear the character really wears. The Appearance tab stays the baseline (body,
 * face, hair, colours, clothes); with "show equipped gear" on, armour, helmet, boots, cloak, weapons and shield come
 * from the equipped items of the active weapon set instead. Pure: used by the server (the figure others see on the
 * map) and the inventory's 3D view.
 */
import { civil, DEFAULT_LOOK, type FigureLook } from './figure.js';
import { wornItems, type EquipSlot, type ItemEquip } from './equipment.js';
import type { Token } from './types.js';
import { outfitPart, type Outfit } from './outfit.js';

type Worn = { slot: EquipSlot; item: { id?: string; name: string; baseId?: string; uniqueId?: string; rarity?: string; equip?: ItemEquip }; active?: boolean };
// a found thing is what its base says – “Shadow Clasp” may be a pair of plate gauntlets
const text = (w: Worn) => (w.item.baseId ?? w.item.name).toLowerCase().replace(/[-_]/g, ' ');

const WEAPONS: Array<[RegExp, FigureLook['main']]> = [
  [/greatsword|zweihänder|claymore/, 'greatsword'], [/longsword|bastard/, 'longsword'], [/scimitar|sabre|saber|falchion|cutlass/, 'scimitar'], [/rapier/, 'rapier'], [/katana|odachi/, 'katana'], [/shortsword|short sword|\bsword/, 'sword'],
  [/greataxe/, 'greataxe'], [/battleaxe|battle axe|handaxe|hand axe|\baxe/, 'axe'], [/maul/, 'maul'], [/warhammer|war hammer/, 'warhammer'], [/light hammer|\bhammer/, 'hammer'],
  [/morningstar/, 'morningstar'], [/\bmace/, 'mace'], [/flail/, 'flail'], [/glaive/, 'glaive'], [/halberd|poleaxe/, 'halberd'], [/javelin/, 'javelin'], [/spear|pike|lance/, 'spear'], [/trident/, 'trident'],
  [/dagger|knife|dirk|stiletto/, 'dagger'], [/greatclub|\bclub|cudgel/, 'club'], [/quarterstaff|\bbo\b/, 'quarterstaff'], [/\bstaff/, 'staff'], [/wand|rod\b/, 'wand'],
  [/crossbow/, 'crossbow'], [/longbow|shortbow|\bbow/, 'bow'], [/whip/, 'whip'], [/sickle/, 'sickle'], [/scythe/, 'scythe'], [/war pick|\bpick/, 'pick'], [/torch/, 'torch'], [/lute|lyre|flute|drum/, 'lute'],
];
const OFF: Array<[RegExp, FigureLook['off']]> = [
  [/tower shield|pavise|scutum/, 'towershield'], [/kite shield|heater/, 'kiteshield'], [/buckler/, 'buckler'], [/shield/, 'roundshield'],
  [/orb|crystal|sphere/, 'orb'], [/holy symbol|reliquary|amulet of faith|emblem/, 'holy'], [/book|tome|grimoire|spellbook/, 'book'], [/lantern/, 'lantern'], [/torch/, 'torch'], [/handaxe|hand axe/, 'handaxe'], [/dagger|knife/, 'dagger'], [/potion/, 'potion'], [/skull/, 'skull'],
  // APEX 4.5 – what else lies in the second hand is itself, too: a wand is no dagger
  [/wand|rod\b/, 'wand'], [/scimitar|sabre|saber/, 'scimitar'], [/sword/, 'sword'], [/\bmace/, 'mace'], [/hammer/, 'hammer'], [/club|cudgel/, 'club'], [/sickle/, 'sickle'],
];
/** A focus in the main hand: an orb, a book, a holy symbol. */
const HELD: Array<[RegExp, FigureLook['main']]> = [[/holy|reliquary|emblem/, 'holy'], [/book|tome|grimoire/, 'book']];

/** APEX 3.8 – what somebody wears shows on the figure, unless they chose their own clothes (figureGear false). Nothing worn: the look as it is. */
export const showsGear = (t: Pick<Token, 'figureGear' | 'inventory' | 'equipment'>): boolean => t.figureGear ?? (!!t.inventory?.length && wornItems(t).some((w) => w.active));

/** APEX 4.1 – the figure everybody sees: own clothes or worn gear, but the hands always hold what is really in them (a dagger is no lantern). */
export function shownLook(t: Pick<Token, 'figureGear' | 'inventory' | 'equipment' | 'figure'>): FigureLook | undefined {
  if (showsGear(t)) return gearLook(t.figure, wornItems(t)); if (!t.figure || !wornItems(t).some((w) => w.active && /^(main|off)/.test(w.slot))) return t.figure;
  const { main, off } = gearLook(t.figure, wornItems(t)); return { ...t.figure, main, off };
}

/** The look with the worn gear (active slots only). `worn`: wornItems(token). */
export function gearLook(base: FigureLook | undefined, worn: Worn[]): FigureLook {
  const look: FigureLook = { ...DEFAULT_LOOK, ...(base ?? {}) };
  const active = worn.filter((w) => w.active !== false);
  const at = (s: EquipSlot | EquipSlot[]) => active.find((w) => (Array.isArray(s) ? s : [s]).includes(w.slot));
  // clothes stay, armour and weapons come from the equipment
  Object.assign(look, civil(look));
  look.main = 'none'; look.off = 'none';
  if (look.back === 'quiver' || look.back === 'scabbard') look.back = 'none';

  // APEX 3.8 – every slot dresses only its own part: a breastplate has no pauldrons, no gauntlets and no sabatons
  const outfit: Outfit = {}, note = (slot: keyof Outfit, w: Worn | undefined) => { if (w) outfit[slot] = outfitPart(w.item); };
  const chest = at('chest'); note('chest', chest);
  if (chest) {
    const t = text(chest), type = chest.item.equip?.armorType, set = (torso: FigureLook['torso'], heavy = false) => { look.torso = torso; if (heavy) look.legs = 'greaves'; };
    if (/full plate|half plate|\bplate/.test(t)) set('plate', !/half/.test(t));
    else if (/splint|banded|segmentata/.test(t)) set('plate', true);
    else if (/breastplate|cuirass/.test(t) && !/lamell/.test(t)) set('plate');
    else if (/chain|mail|hauberk|ringed/.test(t) && !/scale/.test(t)) set('chain');
    else if (/scale|squamata|lamell|brigandine/.test(t)) set('scale');
    else if (/studded/.test(t)) set('studded');
    else if (/hide|fur|pelt/.test(t)) set('furs');
    else if (/robe|vestment/.test(t)) { look.torso = 'robe'; look.legs = 'robe'; }
    else if (/coat/.test(t)) set('coat');
    else if (/leather|jerkin/.test(t) && !/quilt/.test(t)) set('leather');
    else if (/padded|quilted|gambeson/.test(t)) set('vest');
    else if (type === 'heavy') set('plate', true);
    else if (type === 'medium') set('scale');
    else if (type === 'light') set('leather');
    if (['robe', 'vest', 'coat'].includes(look.torso)) { look.primary = outfit.chest!.cloth; look.secondary = outfit.chest!.trim; }
  }
  const shoulders = at('shoulders'); note('shoulders', shoulders);
  if (shoulders) { const t = text(shoulders); look.shoulders = /spike/.test(t) ? 'spiked' : /pelt|fur|bear/.test(t) ? 'fur' : /leather|mantle|stole|epaulet|scout/.test(t) ? 'pads' : 'plate'; }
  const head = at('head');
  if (head) {
    const t = text(head);
    look.hat = /great ?helm|full helm|closed helm/.test(t) ? 'greathelm' : /horn/.test(t) ? 'horned' : /visor/.test(t) ? 'bascinet' : /lamell/.test(t) ? 'kabuto' : /hood|cowl/.test(t) ? 'hood' : /crown/.test(t) ? 'crown' : /circlet|tiara|diadem/.test(t) ? 'circlet' : /mask/.test(t) ? 'mask' : /bandana|headband/.test(t) ? 'headband' : /hat/.test(t) ? 'feathercap' : /cap/.test(t) ? 'cap' : 'helmet';
  }
  note('head', head); note('gloves', at('gloves')); note('belt', at('belt')); note('amulet', at('amulet'));
  if (outfit.amulet) look.extra = 'amulet'; if (outfit.belt && look.belt === 'none') look.belt = 'belt';
  const boots = at('boots'); note('boots', boots);
  if (boots) look.boots = /sabaton|greave|plate|iron|steel/.test(text(boots)) || boots.item.equip?.armorType === 'heavy' ? 'armored' : /sandal/.test(text(boots)) ? 'sandals' : 'tall';
  const cloak = at('cloak'); note('cloak', cloak);
  if (cloak) { const t = text(cloak); look.cloak = /cape/.test(t) ? 'cape' : /fur/.test(t) ? 'fur' : /mantle/.test(t) ? 'mantle' : /tatter|rag/.test(t) ? 'tattered' : /short/.test(t) ? 'short' : 'long'; }
  const main = at(['main1', 'main2']); note('main', main);
  if (main) { const t = text(main); look.main = /trident|dreizack/.test(t) ? 'trident' : WEAPONS.find(([re]) => re.test(t))?.[1] ?? (main.item.equip?.kind === 'focus' || main.item.equip?.kind === 'artifact' ? HELD.find(([re]) => re.test(t))?.[1] ?? 'orb' : main.item.equip?.properties?.includes('ranged') ? 'bow' : 'sword'); }
  const off = at(['off1', 'off2']); note('off', off);
  if (off) { const t = text(off); look.off = /trident|dreizack/.test(t) ? 'trident' : OFF.find(([re]) => re.test(t))?.[1] ?? (off.item.equip?.kind === 'shield' ? 'roundshield' : off.item.equip?.kind === 'focus' || off.item.equip?.kind === 'artifact' ? 'orb' : 'dagger'); if (look.off === 'roundshield' && !/round/.test(t) && (outfit.off?.cut ?? 0) % 2 === 0) look.off = 'kiteshield'; }
  if (main && main.item.equip?.properties?.includes('two-handed')) look.off = 'none';
  if ((look.main === 'bow' || look.main === 'crossbow') && look.back === 'none') look.back = 'quiver';
  look.outfit = outfit;
  return look;
}
