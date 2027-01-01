/**
 * Strict runtime validation of commands received from browsers.
 * Anything that does not match the expected shape exactly is rejected before
 * it reaches the game logic.
 */
import { parseStatBlock } from '../game/bestiary.js';
import { parseLook } from '../game/figure.js';
import { POTION_SLOTS, QUICK_SLOTS, type QuickSlot } from '../game/restKit.js';
import { parseReactionPref } from '../game/reactionPrefs.js';
import { MAX_TRADE_ITEMS } from '../game/trade.js';
import { CHARACTER_COMMANDS, type Command } from '../game/commands.js';
import { INVENTORY_LIMITS } from '../game/inventory.js';
import { ITEM_RULE_LIMITS, MAX_ITEM_LEVEL } from '../game/items/rules.js';
import { NEW_ORBS, ORB_IDS } from '../game/items/orbs.js';
import { CURRENCY_IDS, MAX_CURRENCY } from '../game/items/currency.js';
import { MAX_COUNT, type DraftOp } from '../game/items/loot.js';
import { MERCHANT_LIMITS } from '../game/items/merchant.js';
import { TRADE_IDS } from '../game/items/traders.js';
import { LOOT_CHOICES, MAX_OPEN_ROLLS, ROLL_MINUTES } from '../game/items/partyLoot.js';
import { DRAFT_LIMITS, ENCOUNTERS, LOOT_CATEGORIES, ROLLED_CATEGORIES, type LootDraftEntry } from '../game/items/lootDraft.js';
import { BODY_TYPES, MARKER_STYLES } from '../game/types.js';
import { parseBeast } from '../game/beasts.js';
import { TERRAIN_ORDER } from '../game/terrain.js';

type Obj = Record<string, unknown>;

import { RUNE_IDS, type RuneId } from '../game/items/crafting.js';
import { EQUIP_SLOTS, ITEM_KINDS, WEAPON_PROPERTIES, type EquipSlot, type ItemEquip, type WeaponProperty } from '../game/equipment.js';

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64 && /^[\w.-]+$/.test(v);
const isInt = (v: unknown, lim = 1000): v is number => typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= lim;
const isAxial = (v: unknown): v is { q: number; r: number } => isObj(v) && isInt(v.q) && isInt(v.r);
/** Text field: string within the length limit (2× for safety; the rules trim to the exact limit). */
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max * 2;
const oneOf = <T extends string>(v: unknown, opts: readonly T[]): v is T => typeof v === 'string' && (opts as readonly string[]).includes(v);

const optBool = (v: unknown) => v === undefined || typeof v === 'boolean';
/** A loot draft edit; text is length-checked here and trimmed/normalised by the rules (lootDraft.ts). */
function parseDraftOp(o: Obj): DraftOp | null {
  if (o.kind === 'remove') return isId(o.key) ? { kind: 'remove', key: o.key } : null;
  if (o.kind === 'set') {
    if (!isId(o.key)) return null;
    if (o.quantity !== undefined && (!isInt(o.quantity, DRAFT_LIMITS.quantity) || o.quantity < 1)) return null;
    if (o.itemLevel !== undefined && (!isInt(o.itemLevel, MAX_ITEM_LEVEL) || o.itemLevel < 1)) return null;
    if (o.rarity !== undefined && !oneOf(o.rarity, ['normal', 'magic', 'rare'] as const)) return null;
    if (!optBool(o.identified)) return null;
    return { kind: 'set', key: o.key, ...(o.quantity !== undefined ? { quantity: o.quantity as number } : {}), ...(o.itemLevel !== undefined ? { itemLevel: o.itemLevel as number } : {}), ...(o.rarity !== undefined ? { rarity: o.rarity as 'normal' } : {}), ...(o.identified !== undefined ? { identified: o.identified as boolean } : {}) };
  }
  if (o.kind !== 'add' || !isObj(o.entry)) return null;
  const e = o.entry;
  if (!isId(e.key) || !oneOf(e.category, LOOT_CATEGORIES) || !isInt(e.quantity, DRAFT_LIMITS.quantity) || e.quantity < 1) return null;
  if (e.baseId !== undefined && !isId(e.baseId)) return null;
  if (e.rarity !== undefined && !oneOf(e.rarity, ['normal', 'magic', 'rare'] as const)) return null;
  if (e.itemLevel !== undefined && (!isInt(e.itemLevel, MAX_ITEM_LEVEL) || e.itemLevel < 1)) return null;
  if (e.currency !== undefined && !oneOf(e.currency, CURRENCY_IDS)) return null;
  for (const [k, max] of [['name', DRAFT_LIMITS.name], ['description', DRAFT_LIMITS.description], ['gmNotes', DRAFT_LIMITS.gmNotes], ['image', DRAFT_LIMITS.image]] as const) if (e[k] !== undefined && !isText(e[k], max)) return null;
  if (!optBool(e.identified) || !optBool(e.noTransfer) || !optBool(e.salvageable)) return null;
  const entry: LootDraftEntry = { key: e.key, category: e.category, quantity: e.quantity };
  for (const k of ['baseId', 'rarity', 'itemLevel', 'currency', 'name', 'description', 'gmNotes', 'image', 'identified', 'noTransfer', 'salvageable'] as const) if (e[k] !== undefined) (entry as unknown as Record<string, unknown>)[k] = e[k];
  return { kind: 'add', entry };
}

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function sceneParticipant(v: unknown) {
  if (!isObj(v) || !isId(v.id) || !isText(v.name, 80) || !v.name.trim() || !isInt(v.initiative, 1000) || v.initiative < -100 || typeof v.visible !== 'boolean' || (v.tokenId !== undefined && !isId(v.tokenId))) return null;
  return { id: v.id, name: v.name.trim().slice(0, 80), initiative: v.initiative, visible: v.visible, ...(typeof v.tokenId === 'string' ? { tokenId: v.tokenId } : {}) };
}

export type ParseResult = { ok: true; command: Command } | { ok: false; error: string };

/** APEX 4.4 – an order may name one of several merchants. */
export function parseCommand(raw: unknown): ParseResult {
  const r = parseOne(raw), id = (raw as { merchantId?: unknown } | null)?.merchantId; if (!r.ok || !r.command.type.startsWith('merchant') || id === undefined) return r;
  return typeof id === 'string' && /^m-[a-z0-9-]{1,24}$/.test(id) ? { ok: true, command: { ...r.command, merchantId: id } as typeof r.command } : { ok: false, error: 'Unknown merchant.' };
}
function parseOne(raw: unknown): ParseResult {
  const bad = (why: string): ParseResult => ({ ok: false, error: `Invalid command: ${why}.` });
  if (!isObj(raw) || typeof raw.type !== 'string') return bad('missing type');
  const c = raw;
  switch (c.type) {
    case 'move':
    case 'place':
      if (!isId(c.tokenId) || !isAxial(c.to)) return bad('tokenId/to');
      return { ok: true, command: { type: c.type, tokenId: c.tokenId, to: { q: c.to.q, r: c.to.r } } };
    case 'arsenalGenerate': {
      if (!isId(c.stagedId) || !isId(c.baseId) || !oneOf(c.rarity, ['normal', 'magic', 'rare'] as const) || !isInt(c.itemLevel, MAX_ITEM_LEVEL) || c.itemLevel < 1 || typeof c.identified !== 'boolean') return bad('arsenalGenerate');
      if (c.quantity !== undefined && (!isInt(c.quantity, 99) || c.quantity < 1)) return bad('quantity');
      if (c.count !== undefined && (!isInt(c.count, MAX_COUNT) || c.count < 1)) return bad('count');
      if (c.giveTo !== undefined && !isId(c.giveTo)) return bad('giveTo');
      // NOTE: never accept a client seed – the server injects it (api.ts).
      return {
        ok: true,
        command: { type: 'arsenalGenerate', stagedId: c.stagedId, baseId: c.baseId, rarity: c.rarity, itemLevel: c.itemLevel, identified: c.identified, ...(c.quantity !== undefined ? { quantity: c.quantity } : {}), ...(c.count !== undefined ? { count: c.count } : {}), ...(c.giveTo !== undefined ? { giveTo: c.giveTo } : {}) },
      };
    }
    case 'lootDraftCreate': {
      if (!isId(c.draftId) || c.draftId.length > 40 || !oneOf(c.encounter, ENCOUNTERS) || (c.referenceLevel !== undefined && (!isInt(c.referenceLevel, 20) || c.referenceLevel < 1))) return bad('lootDraftCreate');
      if (!Array.isArray(c.categories) || c.categories.length > ROLLED_CATEGORIES.length || !c.categories.every((x) => oneOf(x, ROLLED_CATEGORIES))) return bad('categories');
      return { ok: true, command: { type: 'lootDraftCreate', draftId: c.draftId, encounter: c.encounter, ...(c.referenceLevel !== undefined ? { referenceLevel: c.referenceLevel as number } : {}), categories: [...new Set(c.categories as typeof ROLLED_CATEGORIES)] } };
    }
    case 'lootRollStart': {
      if (!isId(c.rollId) || c.rollId.length > 40 || !Array.isArray(c.stagedIds) || !c.stagedIds.length || c.stagedIds.length > MAX_OPEN_ROLLS || !c.stagedIds.every(isId)) return bad('lootRollStart');
      if (!Array.isArray(c.tokenIds) || !c.tokenIds.length || c.tokenIds.length > 50 || !c.tokenIds.every(isId) || !isInt(c.minutes, ROLL_MINUTES.max) || c.minutes < ROLL_MINUTES.min) return bad('lootRollStart');
      if (c.sceneId !== undefined && (typeof c.sceneId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.sceneId))) return bad('lootRollStart');
      return { ok: true, command: { type: 'lootRollStart', rollId: c.rollId, stagedIds: [...(c.stagedIds as string[])], tokenIds: [...(c.tokenIds as string[])], minutes: c.minutes, ...(typeof c.sceneId === 'string' ? { sceneId: c.sceneId } : {}) } };
    }
    case 'sceneAnnounce':
      if (!isUuid(c.sceneId) || !isInt(c.publishedRevision, 1_000_000_000) || c.publishedRevision < 1 || !isId(c.announcementId) || !isText(c.title, 120) || !c.title.trim() || !isText(c.text, 1000) || !c.text.trim()) return bad('sceneAnnounce');
      return { ok: true, command: { type: 'sceneAnnounce', sceneId: c.sceneId, publishedRevision: c.publishedRevision, announcementId: c.announcementId, title: c.title.trim(), text: c.text.trim() } };
    case 'sceneAnnouncementDismiss':
      if (!isUuid(c.sceneId) || !isInt(c.publishedRevision, 1_000_000_000) || c.publishedRevision < 1 || !isId(c.announcementId)) return bad('sceneAnnouncementDismiss');
      return { ok: true, command: { type: 'sceneAnnouncementDismiss', sceneId: c.sceneId, publishedRevision: c.publishedRevision, announcementId: c.announcementId } };
    case 'sceneEncounterStart': {
      if (!isUuid(c.sceneId) || !isInt(c.publishedRevision, 1_000_000_000) || c.publishedRevision < 1 || !isId(c.encounterId) || !isText(c.title, 120) || !c.title.trim() || !Array.isArray(c.participants) || !c.participants.length || c.participants.length > 50) return bad('sceneEncounterStart');
      const participants = c.participants.map(sceneParticipant);
      if (participants.some(p => !p) || new Set(participants.map(p => p!.id)).size !== participants.length) return bad('sceneEncounterStart participants');
      return { ok: true, command: { type: 'sceneEncounterStart', sceneId: c.sceneId, publishedRevision: c.publishedRevision, encounterId: c.encounterId, title: c.title.trim(), participants: participants as NonNullable<typeof participants[number]>[] } };
    }
    case 'sceneEncounterAdd': {
      if (!isUuid(c.sceneId) || !isInt(c.publishedRevision, 1_000_000_000) || c.publishedRevision < 1 || !isId(c.encounterId) || !isInt(c.expectedVersion, 1_000_000_000) || c.expectedVersion < 1) return bad('sceneEncounterAdd');
      const participant = sceneParticipant(c.participant); if (!participant) return bad('sceneEncounterAdd participant');
      return { ok: true, command: { type: 'sceneEncounterAdd', sceneId: c.sceneId, publishedRevision: c.publishedRevision, encounterId: c.encounterId, expectedVersion: c.expectedVersion, participant } };
    }
    case 'sceneEncounterRemove':
    case 'sceneEncounterAdvance':
    case 'sceneEncounterEnd':
      if (!isUuid(c.sceneId) || !isInt(c.publishedRevision, 1_000_000_000) || c.publishedRevision < 1 || !isId(c.encounterId) || !isInt(c.expectedVersion, 1_000_000_000) || c.expectedVersion < 1) return bad(c.type);
      if (c.type === 'sceneEncounterRemove') {
        if (!isId(c.participantId)) return bad('sceneEncounterRemove');
        return { ok: true, command: { type: c.type, sceneId: c.sceneId, publishedRevision: c.publishedRevision, encounterId: c.encounterId, expectedVersion: c.expectedVersion, participantId: c.participantId } };
      }
      return { ok: true, command: { type: c.type, sceneId: c.sceneId, publishedRevision: c.publishedRevision, encounterId: c.encounterId, expectedVersion: c.expectedVersion } };
    case 'sceneEncounterVisibility':
      if (!isUuid(c.sceneId) || !isInt(c.publishedRevision, 1_000_000_000) || c.publishedRevision < 1 || !isId(c.encounterId) || !isInt(c.expectedVersion, 1_000_000_000) || c.expectedVersion < 1 || !isId(c.participantId) || typeof c.visible !== 'boolean') return bad('sceneEncounterVisibility');
      return { ok: true, command: { type: 'sceneEncounterVisibility', sceneId: c.sceneId, publishedRevision: c.publishedRevision, encounterId: c.encounterId, expectedVersion: c.expectedVersion, participantId: c.participantId, visible: c.visible } };
    case 'sceneEncounterInitiative':
      if (!isUuid(c.sceneId) || !isInt(c.publishedRevision, 1_000_000_000) || c.publishedRevision < 1 || !isId(c.encounterId) || !isInt(c.expectedVersion, 1_000_000_000) || c.expectedVersion < 1 || !isId(c.participantId) || !isInt(c.initiative, 1000) || c.initiative < -100) return bad('sceneEncounterInitiative');
      return { ok: true, command: { type: 'sceneEncounterInitiative', sceneId: c.sceneId, publishedRevision: c.publishedRevision, encounterId: c.encounterId, expectedVersion: c.expectedVersion, participantId: c.participantId, initiative: c.initiative } };
    case 'merchantSetup': {
      if ((c.active !== undefined && typeof c.active !== 'boolean') || (c.name !== undefined && !isText(c.name, MERCHANT_LIMITS.name)) || (c.gold !== undefined && (!isInt(c.gold, MERCHANT_LIMITS.gold) || c.gold < 0)) || (c.buyRate !== undefined && (!isInt(c.buyRate, 100) || c.buyRate < 0))) return bad('merchantSetup');
      return { ok: true, command: { type: 'merchantSetup', ...(c.active !== undefined ? { active: c.active as boolean } : {}), ...(c.name !== undefined ? { name: c.name as string } : {}), ...(c.gold !== undefined ? { gold: c.gold as number } : {}), ...(c.buyRate !== undefined ? { buyRate: c.buyRate as number } : {}) } };
    }
    case 'merchantSpawn':
      // the server rolls the dice (api.ts)
      if (!oneOf(c.kind, TRADE_IDS) || (c.wares !== undefined && typeof c.wares !== 'boolean')) return bad('merchantSpawn');
      return { ok: true, command: { type: 'merchantSpawn', kind: c.kind, ...(c.wares ? { wares: true } : {}) } };
    case 'merchantStockAdd':
      if (!isId(c.stagedId) || !isInt(c.price, MERCHANT_LIMITS.price) || c.price < 1 || !oneOf(c.currency, CURRENCY_IDS)) return bad('merchantStockAdd');
      return { ok: true, command: { type: 'merchantStockAdd', stagedId: c.stagedId, price: c.price, currency: c.currency } };
    case 'merchantStockUpdate':
      if (!isId(c.stockId) || !isInt(c.price, MERCHANT_LIMITS.price) || c.price < 1 || !oneOf(c.currency, CURRENCY_IDS)) return bad('merchantStockUpdate');
      return { ok: true, command: { type: 'merchantStockUpdate', stockId: c.stockId, price: c.price, currency: c.currency } };
    case 'merchantStockRemove':
      if (!isId(c.stockId)) return bad('merchantStockRemove');
      return { ok: true, command: { type: 'merchantStockRemove', stockId: c.stockId } };
    case 'merchantBuy':
      if (!isId(c.tokenId) || !isId(c.stockId) || !isInt(c.quantity, 999) || c.quantity < 1 || !isInt(c.merchantRev, 1e9) || !isInt(c.currencyRev, 1e9)) return bad('merchantBuy');
      return { ok: true, command: { type: 'merchantBuy', tokenId: c.tokenId, stockId: c.stockId, quantity: c.quantity, merchantRev: c.merchantRev, currencyRev: c.currencyRev } };
    case 'merchantSell':
      if (!isId(c.tokenId) || !isId(c.itemId) || !isInt(c.quantity, 999) || c.quantity < 1 || !isInt(c.rev, 1e9) || !isInt(c.merchantRev, 1e9)) return bad('merchantSell');
      return { ok: true, command: { type: 'merchantSell', tokenId: c.tokenId, itemId: c.itemId, quantity: c.quantity, rev: c.rev, merchantRev: c.merchantRev } };
    case 'lootRollChoose':
      if (!isId(c.rollId) || !isId(c.tokenId) || !oneOf(c.choice, LOOT_CHOICES)) return bad('lootRollChoose');
      return { ok: true, command: { type: 'lootRollChoose', rollId: c.rollId, tokenId: c.tokenId, choice: c.choice } };
    case 'lootRollClaimExpired':
      if (!isId(c.rollId) || !isId(c.tokenId)) return bad('lootRollClaimExpired');
      return { ok: true, command: { type: 'lootRollClaimExpired', rollId: c.rollId, tokenId: c.tokenId } };
    case 'lootRollResolve':
    case 'lootRollCancel': {
      if (!isId(c.rollId)) return bad(c.type);
      return { ok: true, command: { type: c.type, rollId: c.rollId } };
    }
    case 'lootDraftEdit': {
      if (!isInt(c.rev, 1e9) || !isObj(c.op)) return bad('lootDraftEdit');
      const op = parseDraftOp(c.op);
      if (!op) return bad('op');
      return { ok: true, command: { type: 'lootDraftEdit', rev: c.rev, op } };
    }
    case 'lootDraftApprove':
      if (!isInt(c.rev, 1e9)) return bad('lootDraftApprove');
      return { ok: true, command: { type: 'lootDraftApprove', rev: c.rev } };
    case 'lootDraftDiscard':
      return { ok: true, command: { type: 'lootDraftDiscard' } };
    case 'arsenalGive':
      if (!isId(c.stagedId) || !isId(c.tokenId)) return bad('arsenalGive');
      return { ok: true, command: { type: 'arsenalGive', stagedId: c.stagedId, tokenId: c.tokenId } };
    case 'arsenalDiscard':
      if (!isId(c.stagedId)) return bad('arsenalDiscard');
      return { ok: true, command: { type: 'arsenalDiscard', stagedId: c.stagedId } };
    case 'gmGrantCurrency':
      if (!isId(c.tokenId) || !oneOf(c.currency, CURRENCY_IDS) || !isInt(c.amount, MAX_CURRENCY) || c.amount === 0) return bad('gmGrantCurrency');
      return { ok: true, command: { type: 'gmGrantCurrency', tokenId: c.tokenId, currency: c.currency, amount: c.amount } };
    case 'gmRevokeItem':
      if (!isId(c.tokenId) || !isId(c.itemId) || (c.reason !== undefined && !isText(c.reason, 120))) return bad('gmRevokeItem');
      return { ok: true, command: { type: 'gmRevokeItem', tokenId: c.tokenId, itemId: c.itemId, ...(typeof c.reason === 'string' && c.reason.trim() ? { reason: c.reason.trim().slice(0, 120) } : {}) } };
    case 'gmSetItemLock':
      if (!isId(c.tokenId) || !isId(c.itemId) || typeof c.locked !== 'boolean') return bad('gmSetItemLock');
      return { ok: true, command: { type: 'gmSetItemLock', tokenId: c.tokenId, itemId: c.itemId, locked: c.locked } };
    case 'itemIdentify':
    case 'itemReroll':
    case 'itemSalvage':
      if (!isId(c.tokenId) || !isId(c.itemId) || !isInt(c.rev, 1e9)) return bad(c.type);
      return { ok: true, command: { type: c.type, tokenId: c.tokenId, itemId: c.itemId, rev: c.rev, ...(c.type === 'itemSalvage' && c.confirm === true ? { confirm: true } : {}) } as Command };
    case 'itemSalvageAll': return isId(c.tokenId) && oneOf(c.rarity, ['normal', 'magic', 'rare'] as const) ? { ok: true, command: { type: 'itemSalvageAll', tokenId: c.tokenId, rarity: c.rarity } } : bad('itemSalvageAll');
    case 'itemAugment':
    case 'itemAscend':
    case 'itemActivate':
      if (!isId(c.tokenId) || !isId(c.itemId) || !isInt(c.rev, 1e9)) return bad(c.type);
      return { ok: true, command: { type: c.type, tokenId: c.tokenId, itemId: c.itemId, rev: c.rev } };
    case 'itemOrb': return isId(c.tokenId) && isId(c.itemId) && isInt(c.rev, 1e9) && oneOf(c.orb, NEW_ORBS) ? { ok: true, command: { type: 'itemOrb', tokenId: c.tokenId, itemId: c.itemId, rev: c.rev, orb: c.orb } } : bad('itemOrb');
    case 'craftShare': return isId(c.tokenId) && isId(c.to) && isId(c.recipe) ? { ok: true, command: { type: 'craftShare', tokenId: c.tokenId, recipe: c.recipe, to: c.to } } : bad('craftShare');
    case 'craftTry': return isId(c.tokenId) && Array.isArray(c.runes) && c.runes.length === 3 && c.runes.every((r) => oneOf(r, RUNE_IDS)) ? { ok: true, command: { type: 'craftTry', tokenId: c.tokenId, runes: c.runes as [RuneId, RuneId, RuneId] } } : bad('craftTry');
    case 'craftMake': return isId(c.tokenId) && isId(c.recipe) && isId(c.key) && isInt(c.times, 20) && c.times > 0 ? { ok: true, command: { type: 'craftMake', tokenId: c.tokenId, recipe: c.recipe, times: c.times, key: c.key } } : bad('craftMake');
    case 'orbsStore': return isId(c.tokenId) ? { ok: true, command: { type: 'orbsStore', tokenId: c.tokenId } } : bad('orbsStore');
    case 'orbsTake': return isId(c.tokenId) && isId(c.key) && oneOf(c.orb, ORB_IDS) && isInt(c.amount, 999) && c.amount > 0 ? { ok: true, command: { type: 'orbsTake', tokenId: c.tokenId, orb: c.orb, amount: c.amount, key: c.key } } : bad('orbsTake');
    case 'transmuteFragments':
      if (!isId(c.tokenId) || !isInt(c.sets, 500) || c.sets < 1 || !isInt(c.currencyRev, 1e9)) return bad('transmuteFragments');
      return { ok: true, command: { type: 'transmuteFragments', tokenId: c.tokenId, sets: c.sets, currencyRev: c.currencyRev } };
    case 'arsenalGenerateUnique':
      if (!isId(c.stagedId) || !isId(c.uniqueId) || (c.giveTo !== undefined && !isId(c.giveTo))) return bad('arsenalGenerateUnique');
      return { ok: true, command: { type: 'arsenalGenerateUnique', stagedId: c.stagedId, uniqueId: c.uniqueId, ...(c.giveTo !== undefined ? { giveTo: c.giveTo } : {}) } };
    case 'gmTimeTwist':
      if (!isId(c.tokenId) || !oneOf(c.action, ['resolve', 'cancel'] as const)) return bad('gmTimeTwist');
      return { ok: true, command: { type: 'gmTimeTwist', tokenId: c.tokenId, action: c.action } };
    case 'gmRechargeItem':
      if (!isId(c.tokenId) || !isId(c.itemId)) return bad('gmRechargeItem');
      return { ok: true, command: { type: 'gmRechargeItem', tokenId: c.tokenId, itemId: c.itemId } };
    case 'combineFragments':
      if (!isId(c.tokenId) || !isInt(c.sets, 500) || c.sets < 1 || !isInt(c.currencyRev, 1e9)) return bad('combineFragments');
      return { ok: true, command: { type: 'combineFragments', tokenId: c.tokenId, sets: c.sets, currencyRev: c.currencyRev } };
    case 'enemyLibrarySave': {
      const parsed = parseStatBlock(c.block);
      return parsed.ok ? { ok: true, command: { type: 'enemyLibrarySave', block: parsed.block } } : bad(`block: ${parsed.error}`);
    }
    case 'enemyGroupSave': {
      // structure only here; the creature ids are checked against the campaign's library when applied
      const gr = c.group as Record<string, unknown> | undefined;
      if (!gr || typeof gr !== 'object' || typeof gr.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(gr.id) || typeof gr.name !== 'string' || !Array.isArray(gr.members)) return bad('group');
      return { ok: true, command: { type: 'enemyGroupSave', group: gr as never } };
    }
    case 'enemyGroupRemove':
      if (typeof c.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(c.id)) return bad('id');
      return { ok: true, command: { type: 'enemyGroupRemove', id: c.id } };
    case 'enemyLibraryRemove':
      if (typeof c.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(c.id)) return bad('id');
      return { ok: true, command: { type: 'enemyLibraryRemove', id: c.id } };
    case 'setFoeStrength': return oneOf(c.strength, ['normal', 'hardy', 'fierce'] as const) ? { ok: true, command: { type: 'setFoeStrength', strength: c.strength } } : bad('strength');
    case 'chronicleNote':
      if (!isId(c.tokenId) || typeof c.text !== 'string' || !c.text.trim() || c.text.length > 1200 || !isInt(c.day, 100_000)) return bad('chronicleNote');
      return { ok: true, command: { type: 'chronicleNote', tokenId: c.tokenId, text: c.text, day: c.day } };
    case 'chronicleRemove': return isId(c.tokenId) && typeof c.id === 'string' && c.id.length <= 80 ? { ok: true, command: { type: 'chronicleRemove', tokenId: c.tokenId, id: c.id } } : bad('chronicleRemove');
    case 'chronicleVoice': return isId(c.tokenId) && oneOf(c.voice, ['heroic', 'wry', 'grim'] as const) ? { ok: true, command: { type: 'chronicleVoice', tokenId: c.tokenId, voice: c.voice } } : bad('chronicleVoice');
    case 'setItemRules': {
      if (c.rules === null) return { ok: true, command: { type: 'setItemRules', rules: null } };
      if (!isObj(c.rules)) return bad('rules');
      const rules: Record<string, number> = {};
      for (const [k, v] of Object.entries(c.rules)) {
        if (!(k in ITEM_RULE_LIMITS) || !isInt(v, 1000)) return bad(`rules.${k}`);
        rules[k] = v;
      }
      return { ok: true, command: { type: 'setItemRules', rules } };
    }
    case 'setCosmetics': {
      if (!isId(c.tokenId) || !isObj(c.selected)) return bad('setCosmetics');
      const selected: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(c.selected)) {
        if (!oneOf(k, ['frame', 'wreath', 'ornament', 'background', 'border', 'title'] as const) || (v !== null && !isId(v))) return bad('selected');
        selected[k] = v as string | null;
      }
      return { ok: true, command: { type: 'setCosmetics', tokenId: c.tokenId, selected } };
    }
    case 'gmCosmetic':
      if (!isId(c.tokenId) || !isId(c.cosmeticId) || typeof c.grant !== 'boolean') return bad('gmCosmetic');
      return { ok: true, command: { type: 'gmCosmetic', tokenId: c.tokenId, cosmeticId: c.cosmeticId, grant: c.grant } };
    case 'setFigureGear':
      if (!isId(c.tokenId) || typeof c.on !== 'boolean') return bad('setFigureGear');
      return { ok: true, command: { type: 'setFigureGear', tokenId: c.tokenId, on: c.on } };
    case 'setQuick':
      if (!isId(c.tokenId) || !QUICK_SLOTS.includes(c.slot as QuickSlot) || (c.itemId !== null && !isId(c.itemId))) return bad('setQuick');
      return { ok: true, command: { type: 'setQuick', tokenId: c.tokenId, slot: c.slot as QuickSlot, itemId: c.itemId as string | null } };
    case 'useQuick':
      if (!isId(c.tokenId) || !Number.isInteger(c.n) || (c.n as number) < 0 || (c.n as number) >= POTION_SLOTS) return bad('useQuick');
      return { ok: true, command: { type: 'useQuick', tokenId: c.tokenId, n: c.n as number } };
    case 'setReactionPref': {
      const pref = parseReactionPref(c.kind, c.mode);
      if (!isId(c.tokenId) || !pref) return bad('setReactionPref');
      return { ok: true, command: { type: 'setReactionPref', tokenId: c.tokenId, ...pref } };
    }
    case 'setSneak':
      if (!isId(c.tokenId) || typeof c.on !== 'boolean') return bad('setSneak');
      return { ok: true, command: { type: 'setSneak', tokenId: c.tokenId, on: c.on } };
    case 'gmSetBeast': {
      const b = parseBeast(c.beast);
      if (typeof b === 'string') return bad(b);
      return { ok: true, command: { type: 'gmSetBeast', beast: b } };
    }
    case 'gmRemoveBeast':
      if (typeof c.beastId !== 'string' || !/^gm-[a-z0-9-]{1,40}$/.test(c.beastId)) return bad('beastId');
      return { ok: true, command: { type: 'gmRemoveBeast', beastId: c.beastId } };
    case 'endDay':
    case 'advancePhase':
      return { ok: true, command: { type: c.type } };
    case 'setDay':
      if (!isInt(c.day) || (c.phase !== undefined && !oneOf(c.phase, ['day', 'night'] as const))) return bad('day');
      return { ok: true, command: { type: 'setDay', day: c.day, ...(c.phase ? { phase: c.phase as 'day' | 'night' } : {}) } };
    case 'adjustMovePoints':
    case 'adjustMaxMovePoints':
    case 'adjustVisionRadius':
    case 'adjustVisionBonus':
      if (!isId(c.tokenId) || !isInt(c.delta, 100)) return bad('tokenId/delta');
      return { ok: true, command: { type: c.type, tokenId: c.tokenId, delta: c.delta } };
    case 'toggleShare':
      if (!isId(c.tokenId)) return bad('tokenId');
      return { ok: true, command: { type: 'toggleShare', tokenId: c.tokenId } };
    case 'toggleController':
      if (!isId(c.tokenId) || !isId(c.controllerId)) return bad('tokenId/controllerId');
      return { ok: true, command: { type: 'toggleController', tokenId: c.tokenId, controllerId: c.controllerId } };
    case 'setTeamVisibility':
      if (!isId(c.teamId) || !oneOf(c.visibility, ['auto', 'hidden', 'revealed'] as const)) return bad('teamId/visibility');
      return { ok: true, command: { type: 'setTeamVisibility', teamId: c.teamId, visibility: c.visibility } };
    case 'setTeamStrategy':
      if (!isId(c.teamId) || !oneOf(c.strategy, ['manual', 'patrol', 'forage', 'flee', 'pursue', 'rest'] as const)) return bad('teamId/strategy');
      return { ok: true, command: { type: 'setTeamStrategy', teamId: c.teamId, strategy: c.strategy } };
    case 'setTracking':
      if (!isId(c.teamId) || !oneOf(c.mode, ['none', 'approx', 'exact'] as const)) return bad('teamId/mode');
      return { ok: true, command: { type: 'setTracking', teamId: c.teamId, mode: c.mode } };
    case 'setSiteVisibility':
      if (!isId(c.siteId) || !oneOf(c.visibility, ['public', 'onSight', 'hidden'] as const)) return bad('siteId/visibility');
      return { ok: true, command: { type: 'setSiteVisibility', siteId: c.siteId, visibility: c.visibility } };
    case 'triggerEvent':
      if (!isId(c.eventId)) return bad('eventId');
      return { ok: true, command: { type: 'triggerEvent', eventId: c.eventId } };
    case 'decideEvent': {
      if (!isId(c.eventId) || !oneOf(c.decision, ['approve', 'reject', 'postpone'] as const)) return bad('eventId/decision');
      if (c.postpone !== undefined && !oneOf(c.postpone, ['nextPhase', 'nextDay'] as const)) return bad('postpone');
      const cmd: Record<string, unknown> = { type: 'decideEvent', eventId: c.eventId, decision: c.decision };
      if (c.postpone !== undefined) cmd.postpone = c.postpone;
      if (c.edits !== undefined) {
        if (!isObj(c.edits)) return bad('edits');
        const e = c.edits;
        if ((e.name !== undefined && !isText(e.name, 80)) || (e.description !== undefined && !isText(e.description, 1000)) || (e.announce !== undefined && typeof e.announce !== 'boolean')) return bad('edits');
        cmd.edits = { ...(e.name !== undefined ? { name: e.name } : {}), ...(e.description !== undefined ? { description: e.description } : {}), ...(e.announce !== undefined ? { announce: e.announce } : {}) };
      }
      return { ok: true, command: cmd as Command };
    }
    case 'createEvent': {
      if (!isId(c.eventId) || !isText(c.name, 80) || !isText(c.description, 1000) || typeof c.announce !== 'boolean') return bad('event');
      if (!Array.isArray(c.hexes) || c.hexes.length > 400 || !c.hexes.every((k) => typeof k === 'string' && /^-?\d{1,3},-?\d{1,3}$/.test(k))) return bad('hexes');
      if (!Array.isArray(c.effects) || !c.effects.length || c.effects.length > 5) return bad('effects');
      const effects: unknown[] = [];
      for (const e of c.effects) {
        if (!isObj(e)) return bad('effect');
        if (e.type === 'setTerrain' && oneOf(e.terrain, TERRAIN_ORDER)) effects.push({ type: 'setTerrain', terrain: e.terrain });
        else if (e.type === 'revealSite' && isId(e.siteId)) effects.push({ type: 'revealSite', siteId: e.siteId });
        else if (e.type === 'modifyMovePoints' && isInt(e.amount, 20)) effects.push({ type: 'modifyMovePoints', amount: e.amount });
        else return bad('effect');
      }
      return { ok: true, command: { type: 'createEvent', eventId: c.eventId, name: c.name, description: c.description, hexes: c.hexes as string[], effects, announce: c.announce } as Command };
    }
    case 'announce':
      if (!oneOf(c.category, ['general', 'warning', 'death', 'world', 'custom'] as const) || !isText(c.title, 80) || !c.title.trim() || !isText(c.text, 500)) return bad('announcement');
      return { ok: true, command: { type: 'announce', category: c.category, title: c.title, text: c.text } };
    case 'setShrink': {
      if (c.enabled !== undefined && typeof c.enabled !== 'boolean') return bad('enabled');
      if (c.mode !== undefined && !oneOf(c.mode, ['danger', 'closed'] as const)) return bad('mode');
      const cmd: Command = { type: 'setShrink' };
      if (c.enabled !== undefined) cmd.enabled = c.enabled as boolean;
      if (c.mode !== undefined) cmd.mode = c.mode as 'danger' | 'closed';
      return { ok: true, command: cmd };
    }
    case 'setAppearance': {
      if (!isId(c.tokenId)) return bad('tokenId');
      const hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
      const out: Record<string, unknown> = { type: 'setAppearance', tokenId: c.tokenId };
      if (c.title !== undefined) {
        if (!isText(c.title, 60)) return bad('title');
        out.title = c.title;
      }
      if (c.name !== undefined) {
        if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 40) return bad('name');
        out.name = c.name;
      }
      if (c.bodyType !== undefined) {
        if (!oneOf(c.bodyType, BODY_TYPES)) return bad('bodyType');
        out.bodyType = c.bodyType;
      }
      if (c.color !== undefined) {
        if (!hex(c.color)) return bad('color');
        out.color = c.color;
      }
      if (c.accent !== undefined) {
        if (!hex(c.accent)) return bad('accent');
        out.accent = c.accent;
      }
      if (c.marker !== undefined) {
        if (!oneOf(c.marker, MARKER_STYLES)) return bad('marker');
        out.marker = c.marker;
      }
      if (c.initials !== undefined) {
        if (typeof c.initials !== 'string' || c.initials.length > 6) return bad('initials');
        out.initials = c.initials;
      }
      if (c.figure !== undefined) {
        if (c.figure === null) out.figure = null;
        else { const look = parseLook(c.figure); if (!look) return bad('figure'); out.figure = look; }
      }
      if (Object.keys(out).length === 2) return bad('nothing to change');
      return { ok: true, command: out as Command };
    }
    case 'gmRestoreCharacter': {
      if (!isId(c.tokenId)) return bad('tokenId');
      const out: Record<string, unknown> = { type: 'gmRestoreCharacter', tokenId: c.tokenId };
      if (c.identity !== undefined) {
        const i = c.identity;
        const hex = (v: unknown) => v === undefined || (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v));
        if (!isObj(i) || typeof i.name !== 'string' || !i.name.trim() || i.name.length > 40 || typeof i.title !== 'string' || i.title.length > 60 || !hex(i.color) || !hex(i.accent) || (i.marker !== undefined && !oneOf(i.marker, MARKER_STYLES)) || (i.initials !== undefined && (typeof i.initials !== 'string' || i.initials.length > 6)))
          return bad('identity');
        out.identity = { name: i.name, title: i.title, ...(i.color ? { color: i.color } : {}), ...(i.accent ? { accent: i.accent } : {}), ...(i.marker ? { marker: i.marker } : {}), ...(i.initials ? { initials: i.initials } : {}) };
      }
      if (c.equipment !== undefined) {
        const e = c.equipment;
        if (!isObj(e) || !isObj(e.slots) || (e.activeSet !== 1 && e.activeSet !== 2) || typeof e.resting !== 'boolean' || !Array.isArray(e.restingKeep)) return bad('equipment');
        const slots: Record<string, string> = {};
        for (const [k, v] of Object.entries(e.slots)) {
          if (!oneOf(k, EQUIP_SLOTS) || !isId(v)) return bad('equipment.slots');
          slots[k] = v;
        }
        if (!e.restingKeep.every((x) => oneOf(x, EQUIP_SLOTS))) return bad('equipment.restingKeep');
        if (e.twoHandedGrips !== undefined && (!Array.isArray(e.twoHandedGrips) || e.twoHandedGrips.length > 20 || !e.twoHandedGrips.every(isId))) return bad('equipment.twoHandedGrips');
        out.equipment = { slots, ...(e.twoHandedGrips ? { twoHandedGrips: [...new Set(e.twoHandedGrips as string[])] } : {}), activeSet: e.activeSet, resting: e.resting, restingKeep: e.restingKeep as EquipSlot[] };
      }
      if (!out.identity && !out.equipment) return bad('nothing to restore');
      return { ok: true, command: out as Command };
    }
    case 'setWalkingSpeed':
      if (!isId(c.tokenId) || !isInt(c.speedFt, 200) || (c.speedFt as number) < 5) return bad('tokenId/speedFt');
      return { ok: true, command: { type: 'setWalkingSpeed', tokenId: c.tokenId, speedFt: c.speedFt as number } };
    case 'equipItem':
      if (!isId(c.tokenId) || !isId(c.itemId) || !oneOf(c.slot, EQUIP_SLOTS)) return bad('tokenId/itemId/slot');
      return { ok: true, command: { type: 'equipItem', tokenId: c.tokenId, itemId: c.itemId, slot: c.slot } };
    case 'setWeaponGrip':
      if (!isId(c.tokenId) || !isId(c.itemId) || typeof c.twoHanded !== 'boolean') return bad('tokenId/itemId/twoHanded');
      return { ok: true, command: { type: 'setWeaponGrip', tokenId: c.tokenId, itemId: c.itemId, twoHanded: c.twoHanded } };
    case 'unequipSlot':
      if (!isId(c.tokenId) || !oneOf(c.slot, EQUIP_SLOTS)) return bad('tokenId/slot');
      return { ok: true, command: { type: 'unequipSlot', tokenId: c.tokenId, slot: c.slot } };
    case 'setWeaponSet':
      if (!isId(c.tokenId) || (c.set !== 1 && c.set !== 2)) return bad('tokenId/set');
      return { ok: true, command: { type: 'setWeaponSet', tokenId: c.tokenId, set: c.set } };
    case 'setResting': {
      if (!isId(c.tokenId) || typeof c.resting !== 'boolean') return bad('tokenId/resting');
      if (c.keep !== undefined && (!Array.isArray(c.keep) || c.keep.length > EQUIP_SLOTS.length || !c.keep.every((k) => oneOf(k, EQUIP_SLOTS)))) return bad('keep');
      return { ok: true, command: { type: 'setResting', tokenId: c.tokenId, resting: c.resting, ...(c.keep ? { keep: c.keep as EquipSlot[] } : {}) } };
    }
    case 'setItemEquip': {
      if (!isId(c.tokenId) || !isId(c.itemId) || !isInt(c.rev, 1_000_000_000)) return bad('tokenId/itemId/rev');
      if (c.gmLocked !== undefined && typeof c.gmLocked !== 'boolean') return bad('gmLocked');
      if (c.equip === null) return { ok: true, command: { type: 'setItemEquip', tokenId: c.tokenId, itemId: c.itemId, rev: c.rev, equip: null } };
      const e = parseItemEquip(c.equip);
      if (!e) return bad('equip');
      return { ok: true, command: { type: 'setItemEquip', tokenId: c.tokenId, itemId: c.itemId, rev: c.rev, equip: e, ...(c.gmLocked !== undefined ? { gmLocked: c.gmLocked } : {}) } };
    }
    case 'setEquipConfig': {
      if (!isId(c.tokenId)) return bad('tokenId');
      const out: Record<string, unknown> = { type: 'setEquipConfig', tokenId: c.tokenId };
      if (c.unarmoredAbility !== undefined) {
        if (c.unarmoredAbility !== null && !oneOf(c.unarmoredAbility, ABILITIES)) return bad('unarmoredAbility');
        out.unarmoredAbility = c.unarmoredAbility;
      }
      if (c.acOther !== undefined) {
        if (!isInt(c.acOther, 20)) return bad('acOther');
        out.acOther = c.acOther;
      }
      if (c.acOtherLabel !== undefined) {
        if (!isText(c.acOtherLabel, 60)) return bad('acOtherLabel');
        out.acOtherLabel = c.acOtherLabel;
      }
      return { ok: true, command: out as Command };
    }
    // APEX 4.5 – trading from hero to hero
    case 'tradeOpen': return isId(c.tokenId) && isId(c.to) && isId(c.tradeId) ? { ok: true, command: { type: 'tradeOpen', tokenId: c.tokenId, to: c.to, tradeId: c.tradeId } } : bad('trade');
    case 'tradeEnd': return isId(c.tokenId) && isId(c.tradeId) ? { ok: true, command: { type: 'tradeEnd', tokenId: c.tokenId, tradeId: c.tradeId } } : bad('trade');
    case 'tradeOk': return isId(c.tokenId) && isId(c.tradeId) && typeof c.ok === 'boolean' && (c.seen === undefined || isText(c.seen, 4000)) ? { ok: true, command: { type: 'tradeOk', tokenId: c.tokenId, tradeId: c.tradeId, ok: c.ok, ...(typeof c.seen === 'string' ? { seen: c.seen } : {}) } } : bad('trade');
    case 'tradeSet': {
      if (!isId(c.tokenId) || !isId(c.tradeId) || !isInt(c.gold, 1e9) || (c.gold as number) < 0 || !Array.isArray(c.items) || c.items.length > MAX_TRADE_ITEMS) return bad('trade');
      const items = (c.items as Array<Record<string, unknown>>).map((x) => (x && isId(x.id) && isInt(x.n, 1e6) && (x.n as number) > 0 ? { id: x.id as string, n: x.n as number } : null)); if (items.some((x) => !x)) return bad('trade');
      return { ok: true, command: { type: 'tradeSet', tokenId: c.tokenId, tradeId: c.tradeId, gold: c.gold as number, items: items as Array<{ id: string; n: number }> } };
    }
    case 'invRequestItem': {
      if (!isId(c.tokenId) || !isId(c.requestId) || !isText(c.name, INVENTORY_LIMITS.name) || !isInt(c.quantity, INVENTORY_LIMITS.quantity) || (c.quantity as number) < 1 || !isText(c.description, INVENTORY_LIMITS.description)) return bad('item request');
      const out: Record<string, unknown> = { type: 'invRequestItem', tokenId: c.tokenId, requestId: c.requestId, name: c.name, quantity: c.quantity, description: c.description };
      if (c.notes !== undefined) { if (!isText(c.notes, INVENTORY_LIMITS.notes)) return bad('notes'); out.notes = c.notes; }
      if (c.container !== undefined) { if (!isId(c.container)) return bad('container'); out.container = c.container; }
      return { ok: true, command: out as Command };
    }
    case 'gmReviewItemRequest': {
      if (!isId(c.tokenId) || !isId(c.requestId) || !oneOf(c.decision, ['approve', 'reject'] as const)) return bad('item request review');
      let edits: Record<string, unknown> | undefined;
      if (c.edits !== undefined) {
        if (!isObj(c.edits)) return bad('edits');
        edits = {};
        for (const [key, max] of [['name', INVENTORY_LIMITS.name], ['description', INVENTORY_LIMITS.description], ['notes', INVENTORY_LIMITS.notes]] as const) {
          const value = c.edits[key]; if (value !== undefined) { if (!isText(value, max)) return bad(key); edits[key] = value; }
        }
        if (c.edits.quantity !== undefined) { if (!isInt(c.edits.quantity, INVENTORY_LIMITS.quantity) || (c.edits.quantity as number) < 1) return bad('quantity'); edits.quantity = c.edits.quantity; }
        if (c.edits.container !== undefined) { if (!isId(c.edits.container)) return bad('container'); edits.container = c.edits.container; }
        if (!Object.keys(edits).length) edits = undefined;
      }
      return { ok: true, command: { type: 'gmReviewItemRequest', tokenId: c.tokenId, requestId: c.requestId, decision: c.decision, ...(edits ? { edits } : {}) } };
    }
    case 'invAddItem':
    case 'invUpdateItem': {
      if (!isId(c.tokenId) || !isId(c.itemId)) return bad('tokenId/itemId');
      const out: Record<string, unknown> = { type: c.type, tokenId: c.tokenId, itemId: c.itemId };
      if (c.type === 'invUpdateItem') {
        if (!isInt(c.rev, 1_000_000_000)) return bad('rev');
        out.rev = c.rev;
      }
      if (c.type === 'invAddItem' || c.name !== undefined) {
        if (!isText(c.name, INVENTORY_LIMITS.name)) return bad('name');
        out.name = c.name;
      }
      if (c.quantity !== undefined) {
        if (!isInt(c.quantity, INVENTORY_LIMITS.quantity) || (c.quantity as number) < 0) return bad('quantity');
        out.quantity = c.quantity;
      }
      if (c.description !== undefined) {
        if (!isText(c.description, INVENTORY_LIMITS.description)) return bad('description');
        out.description = c.description;
      }
      if (c.notes !== undefined) {
        if (!isText(c.notes, INVENTORY_LIMITS.notes)) return bad('notes');
        out.notes = c.notes;
      }
      if (c.container !== undefined) {
        if (!isId(c.container)) return bad('container');
        out.container = c.container;
      }
      return { ok: true, command: out as Command };
    }
    case 'invMoveItem':
      if (!isId(c.tokenId) || !isId(c.itemId) || !isInt(c.rev, 1_000_000_000) || !isId(c.container)) return bad('tokenId/itemId/rev/container');
      if (c.beforeItemId !== undefined && c.beforeItemId !== null && !isId(c.beforeItemId)) return bad('beforeItemId');
      return { ok: true, command: { type: 'invMoveItem', tokenId: c.tokenId, itemId: c.itemId, rev: c.rev, container: c.container, ...(c.beforeItemId ? { beforeItemId: c.beforeItemId as string } : {}) } };
    case 'invSplitStack':
      if (!isId(c.tokenId) || !isId(c.itemId) || !isId(c.newItemId) || !isInt(c.rev, 1_000_000_000) || !isInt(c.quantity, INVENTORY_LIMITS.quantity)) return bad('split');
      return { ok: true, command: { type: 'invSplitStack', tokenId: c.tokenId, itemId: c.itemId, rev: c.rev, quantity: c.quantity, newItemId: c.newItemId } };
    case 'invTidy':
      if (!isId(c.tokenId)) return bad('tokenId');
      return { ok: true, command: { type: 'invTidy', tokenId: c.tokenId } };
    case 'invMergeStack':
      if (!isId(c.tokenId) || !isId(c.itemId) || !isId(c.intoItemId) || !isInt(c.rev, 1_000_000_000) || !isInt(c.intoRev, 1_000_000_000)) return bad('merge');
      return { ok: true, command: { type: 'invMergeStack', tokenId: c.tokenId, itemId: c.itemId, rev: c.rev, intoItemId: c.intoItemId, intoRev: c.intoRev } };
    case 'invRemoveItem':
      if (!isId(c.tokenId) || !isId(c.itemId) || !isInt(c.rev, 1_000_000_000)) return bad('tokenId/itemId/rev');
      return { ok: true, command: { type: 'invRemoveItem', tokenId: c.tokenId, itemId: c.itemId, rev: c.rev } };
    case 'invAddContainer':
    case 'invRenameContainer':
      if (!isId(c.tokenId) || !isId(c.containerId) || !isText(c.name, INVENTORY_LIMITS.containerName)) return bad('tokenId/containerId/name');
      return { ok: true, command: { type: c.type, tokenId: c.tokenId, containerId: c.containerId, name: c.name } };
    case 'invRemoveContainer':
      if (!isId(c.tokenId) || !isId(c.containerId)) return bad('tokenId/containerId');
      return { ok: true, command: { type: 'invRemoveContainer', tokenId: c.tokenId, containerId: c.containerId } };
    default:
      return bad(`unknown type "${String(c.type).slice(0, 32)}"`);
  }
}

/** Command types a player may ever send (own characters only). Everything else is GM-only. */
export const PLAYER_COMMANDS: ReadonlySet<Command['type']> = new Set(['move', ...CHARACTER_COMMANDS]);

export { isId, isObj, isInt };

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

/** Strict validation of manually defined equipment properties (no unknown keys, bounded values). */
export function parseItemEquip(v: unknown): ItemEquip | null {
  if (!isObj(v) || !oneOf(v.kind, ITEM_KINDS)) return null;
  const out: ItemEquip = { kind: v.kind };
  const allowedKeys = new Set(['kind', 'armorType', 'armorBase', 'acBonus', 'attackBonus', 'damage', 'versatileDamage', 'damageType', 'properties', 'proficient', 'gmLocked']);
  if (Object.keys(v).some((k) => !allowedKeys.has(k))) return null;
  if (v.armorType !== undefined) {
    if (!oneOf(v.armorType, ['light', 'medium', 'heavy'] as const)) return null;
    out.armorType = v.armorType;
  }
  if (v.armorBase !== undefined) {
    if (!isInt(v.armorBase, 30) || (v.armorBase as number) < 0) return null;
    out.armorBase = v.armorBase as number;
  }
  for (const k of ['acBonus', 'attackBonus'] as const) {
    if (v[k] === undefined) continue;
    if (!isInt(v[k], 10)) return null;
    out[k] = v[k] as number;
  }
  if (v.damage !== undefined) {
    if (typeof v.damage !== 'string' || !/^(\d{1,2}d(4|6|8|10|12|20)(\s*\+\s*\d{1,2}d(4|6|8|10|12|20))?|\d{1,2})$/i.test(v.damage.trim())) return null;
    out.damage = v.damage.trim().toLowerCase();
  }
  if (v.versatileDamage !== undefined) {
    if (typeof v.versatileDamage !== 'string' || !/^\d{1,2}d(4|6|8|10|12|20)(\s*\+\s*\d{1,2}d(4|6|8|10|12|20))?$/i.test(v.versatileDamage.trim())) return null;
    out.versatileDamage = v.versatileDamage.trim().toLowerCase();
  }
  if (v.damageType !== undefined) {
    if (!isText(v.damageType, 30)) return null;
    out.damageType = v.damageType.trim();
  }
  if (v.properties !== undefined) {
    if (!Array.isArray(v.properties) || v.properties.length > 10 || !v.properties.every((p) => oneOf(p, WEAPON_PROPERTIES))) return null;
    out.properties = [...new Set(v.properties as WeaponProperty[])];
  }
  if (out.versatileDamage !== undefined && (!out.properties?.includes('versatile') || out.properties.includes('two-handed'))) return null;
  if (v.proficient !== undefined) {
    if (typeof v.proficient !== 'boolean') return null;
    out.proficient = v.proficient;
  }
  return out;
}

