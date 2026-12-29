/**
 * APEX 3.8 – what every single worn item looks like on the figure: its own metal, cloth and trim, one of several cuts, plain
 * or splendid by its rarity. The same item always looks the same; two found half plates differ in cut and shade; the colour is that of its picture (items/tints.ts). Only the app
 * writes this (gearLook.ts) – it is never taken from a client.
 */
import type { ArmorType, ItemEquip } from './equipment.js';
import { TINTS } from './items/tints.js';

export interface OutfitPart { /** main metal, trim and studs, leather or cloth */ metal: string; trim: string; cloth: string; /** which cut (0–5) */ cut: number; /** 0 plain, 1 fine, 2 splendid */ fine: 0 | 1 | 2; /** what it is made of */ make: 'plate' | 'mail' | 'scale' | 'leather' | 'cloth' | 'fur' }
export type OutfitSlot = 'chest' | 'shoulders' | 'gloves' | 'boots' | 'head' | 'belt' | 'cloak' | 'main' | 'off' | 'amulet';
export type Outfit = Partial<Record<OutfitSlot, OutfitPart>>;
export interface OutfitItem { id?: string; name: string; baseId?: string; uniqueId?: string; rarity?: string; equip?: ItemEquip }

const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); return (h ^ (h >>> 13)) >>> 0; };
const IRON = ['#8b929b', '#7a7f86', '#949aa2', '#6f757d'], STEEL = ['#b9c1cb', '#c8ccd2', '#a9b4c0', '#aab0b8'], DARK = ['#4a4f58', '#3f3b46', '#53484a', '#3a4650'], BRONZE = ['#b5803f', '#a87238', '#c08e4c'], GILD = ['#dcb04c', '#e0bc62'];
const HIDE = ['#6b4a2b', '#8a5a34', '#4a3524', '#5c4a38', '#7a4a2a', '#3a2e28'], CLOTH = ['#7a2a26', '#2d4f8f', '#2f6b3a', '#5a2a6e', '#8a6a2a', '#2a2a30', '#1f5a5a', '#8e3b5e'], TRIM = ['#c9a24a', '#b87333', '#c8ccd2', '#8e2f2f', '#3a3d42', '#7fa0c8'];
const RUNE = ['#5fa8d8', '#8f7fe0', '#6fd0b0'];
const lit = (hex: string, k: number) => `#${[0, 2, 4].map((n) => Math.min(238, Math.round(parseInt(hex.slice(n, n + 2), 16) * k)).toString(16).padStart(2, '0')).join('')}`;
export function outfitPart(i: OutfitItem): OutfitPart {
  const t = (i.baseId ?? i.name).toLowerCase().replace(/[-_]/g, ' '), h = hash(i.uniqueId ?? `${i.id ?? ''}|${i.baseId ?? i.name}`), fine = i.uniqueId || i.rarity === 'rare' || i.rarity === 'unique' ? 2 : i.rarity === 'magic' ? 1 : 0, from = <T,>(l: readonly T[], salt: number) => l[(h >>> salt) % l.length], type: ArmorType | undefined = i.equip?.armorType;
  const make: OutfitPart['make'] = /robe|vestment|cloak|cape|stole|mantle|epaulet|silk|slipper|wraps|runewoven|archmage|acolyte|cloth|quilt|padded|shadow/.test(t) ? 'cloth' : /fur|hide|pelt|bear/.test(t) ? 'fur' : /scale|squamata|lamell/.test(t) ? 'scale' : /chain|mail|ringed|hauberk/.test(t) ? 'mail' : type === 'light' || i.equip?.kind === 'belt' || /leather|studded|scout|boots|caligae|sandal|bracer/.test(t) ? 'leather' : 'plate';
  const picture = TINTS[i.uniqueId ?? '']?.split(' ')[0] ?? TINTS[i.baseId ?? '']?.split(' ')[fine], shade = 0.94 + ((h >>> 21) % 13) / 100, arcane = /rune|arch|acolyte/.test(t);
  const old = /praetorian|gild|gold|sun|crown/.test(t) ? from(GILD, 3) : /bronze|legion|squamata|montefortino|galea|manica/.test(t) ? from(BRONZE, 3) : /shadow|night|dark|black|bone|dread|doom/.test(t) ? from(DARK, 3) : /iron|ringed|splint/.test(t) ? from(IRON, 3) : i.uniqueId ? from([...DARK, ...BRONZE, ...GILD], 3) : from(STEEL, 3);
  const weapon = ['weapon', 'shield', 'focus'].includes(i.equip?.kind ?? ''), hard = make === 'plate' || make === 'mail' || make === 'scale';
  // the colour of its picture in the backpack; what has no picture gets one of its kind
  const metal = picture && hard && !weapon ? lit(picture, 1.35 * shade) : old;
  const cloth = picture && !hard && !weapon ? lit(picture, 1.18 * shade) : make === 'leather' || make === 'fur' || ['gloves', 'boots'].includes(i.equip?.kind ?? '') && make !== 'cloth' ? from(HIDE, 11) : from(CLOTH, 11);
  return { metal, trim: arcane ? from(RUNE, 7) : i.uniqueId ? from(['#e0782c', '#c9a24a', '#8fd0ff', '#b04a3a'], 7) : from(TRIM, 7), cloth, cut: (h >>> 17) % 6, fine, make };
}
