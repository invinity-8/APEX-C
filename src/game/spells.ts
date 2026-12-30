/** Focused, server-validated spell actions supported by APEX. */
import { spellSlots, spendSlot } from './sceneActions.js';
import type { CharacterSheet } from './sheet.js';

/**
 * APEX 4.5 (house rule of this group): Mage Armor lasts until the next long rest, also under armour – the higher Armor Class
 * counts – and half of the Intelligence modifier comes on top: 13 + Dexterity + half Intelligence.
 */
const UNTIL_REST_MS = 10 * 365 * 86_400_000;
export const isMageArmor = (name: string) => /^mage armor\b/i.test(name.trim());
export const mageArmorAc = (dex: number, int: number) => 13 + dex + Math.max(0, Math.floor(int / 2));
export const activeMageArmor = (sheet: CharacterSheet, nowMs = Date.now()) => sheet.spellEffects.find((e) => e.kind === 'mageArmor' && Date.parse(e.expiresAt) > nowMs) ?? null;
/** The ward itself, without a slot (somebody else may have cast it). */
export function withMageArmor(sheet: CharacterSheet, spellId: string, nowMs = Date.now()): CharacterSheet {
  // one ward at a time: casting it again only renews it
  return { ...sheet, spellEffects: [...sheet.spellEffects.filter((e) => e.kind !== 'mageArmor'), { id: 'mage-armor', kind: 'mageArmor', spellId, castAt: new Date(nowMs).toISOString(), expiresAt: new Date(nowMs + UNTIL_REST_MS).toISOString() }] };
}

export type CastSpellResult = { ok: true; sheet: CharacterSheet; expiresAt: string } | { ok: false; error: string };

/** Casts Mage Armor on oneself without trusting client-supplied spell data or time; the smallest free slot pays. */
export function castMageArmor(sheet: CharacterSheet, spellId: unknown, nowMs: number): CastSpellResult {
  if (typeof spellId !== 'string') return { ok: false, error: 'Choose a known Mage Armor spell first.' };
  const spell = sheet.spells.find((x) => x.id === spellId);
  if (!spell || !isMageArmor(spell.name) || spell.level !== 1 || !spell.prepared) return { ok: false, error: 'A prepared 1st-level Mage Armor entry is required before casting.' };
  const slot = spellSlots(sheet).find((x) => x.current > 0); if (!slot) return { ok: false, error: 'No spell slot is available.' };
  if (!Number.isFinite(nowMs)) return { ok: false, error: 'The server time is unavailable. Please retry.' };
  const next = withMageArmor(spendSlot(sheet, slot.level), spellId, nowMs);
  return { ok: true, sheet: next, expiresAt: next.spellEffects.find((e) => e.kind === 'mageArmor')!.expiresAt };
}
