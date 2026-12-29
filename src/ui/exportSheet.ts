/**
 * APEX 3.7 – the character on paper: a PDF with the numbers as the app reckons them (gear included), the worn things, the
 * backpack, features and spells. Made in the browser with pdf-lib, loaded only when asked for.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { EQUIP_SLOTS, SLOT_LABEL, equipmentOf, fmt } from '../game/equipment';
import { combatAttacks, effectiveStats, type StatsToken } from '../game/effectiveStats';
import { gearSheet } from '../game/gearSheet';
import { CURRENCY_IDS, balanceOf, currencyLabel } from '../game/items/currency';
import { haveOrbs } from '../game/items/orbs';
import { modifier } from '../game/items/modifiers';
import type { ItemRules } from '../game/items/rules';
import { ABILITY_IDS, ABILITY_LABEL, classesOf, modOf } from '../game/ownNumbers';
import { spellNumbers } from '../game/sceneActions';
import type { CharacterSheet } from '../game/sheet';
import type { Item } from '../game/types';
import { CLASS_STYLE, type ClassId } from './classArt';

export interface SheetExport { name: string; title: string; sheet: CharacterSheet; token: StatsToken; rules?: ItemRules }
/** Letters the standard fonts know; anything else becomes a plain sign. */
const plain = (s: string) => s.replace(/[‐‑–—−]/g, '-').replace(/[“”„]/g, '"').replace(/[‘’‚]/g, "'").replace(/…/g, '...').replace(/•/g, '-').replace(/[^\n\x20-\x7e\xa0-\xff]/g, '').replace(/[ \t]+/g, ' ');
const hex = (c: string) => rgb(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);

export async function sheetPdf(x: SheetExport): Promise<Uint8Array> {
  const doc = await PDFDocument.create(); doc.setTitle(`${plain(x.name)} - APEX character sheet`); doc.setCreator('APEX');
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold), sans = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const cls = classesOf(x.sheet)[0] as ClassId | undefined, accent = hex(cls ? CLASS_STYLE[cls].glow : '#8a6a34'), ink = hex('#2a231c'), soft = hex('#7a6e5e'), paper = hex('#f7f1e3'), lineC = hex('#cdbf9f');
  const W = 595, H = 842, M = 36; let page: PDFPage, y = 0;
  const fresh = () => { page = doc.addPage([W, H]); page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: paper }); page.drawRectangle({ x: 16, y: 16, width: W - 32, height: H - 32, borderColor: accent, borderWidth: 1.4 }); page.drawRectangle({ x: 20, y: 20, width: W - 40, height: H - 40, borderColor: lineC, borderWidth: 0.6 }); y = H - M; };
  const text = (s: string, px: number, py: number, size: number, f: PDFFont = sans, color = ink) => page.drawText(plain(s), { x: px, y: py, size, font: f, color });
  const wrap = (s: string, size: number, w: number, f: PDFFont = sans) => plain(s).split('\n').flatMap((p) => { const out: string[] = []; let l = ''; for (const word of p.split(' ')) { const t = l ? `${l} ${word}` : word; if (l && f.widthOfTextAtSize(t, size) > w) { out.push(l); l = word; } else l = t; } out.push(l); return out; });
  const room = (h: number) => { if (y - h < 34) fresh(); };
  const head = (s: string) => { room(34); y -= 20; text(s.toUpperCase(), M, y, 10, serif, accent); page.drawLine({ start: { x: M, y: y - 4 }, end: { x: W - M, y: y - 4 }, thickness: 0.7, color: lineC }); y -= 16; };
  const row = (a: string, b: string, note = '') => { const lines = wrap(b, 8.5, W - 2 * M - 130), more = note ? wrap(note, 7.5, W - 2 * M - 130) : []; room(11 * lines.length + 9 * more.length + 3); text(a, M, y, 8.5, bold); lines.forEach((l, i) => text(l, M + 130, y - i * 11, 8.5)); y -= 11 * lines.length; more.forEach((l, i) => text(l, M + 130, y - i * 9, 7.5, sans, soft)); y -= 9 * more.length + 3; };
  const box = (px: number, py: number, w: number, h: number, label: string, value: string, sub = '') => { page.drawRectangle({ x: px, y: py, width: w, height: h, borderColor: accent, borderWidth: 0.8, color: hex('#fdf9ee') }); text(label, px + w / 2 - sans.widthOfTextAtSize(plain(label), 6.5) / 2, py + h - 9, 6.5, sans, soft); text(value, px + w / 2 - serif.widthOfTextAtSize(plain(value), 17) / 2, py + h / 2 - 7, 17, serif); if (sub) text(sub, px + w / 2 - sans.widthOfTextAtSize(plain(sub), 7) / 2, py + 4, 7, sans, soft); };

  const eff = effectiveStats(x.sheet, x.token, x.rules), gear = gearSheet(x.sheet, x.token, x.rules), hp = gear.hitPoints, eq = equipmentOf(x.token), items = new Map(x.token.inventory.map((i) => [i.id, i]));
  fresh(); y -= 16; text(x.name, M, y, 26, serif, accent); y -= 15; const build = x.sheet.details.find((d) => /class/i.test(d.label))?.value ?? x.title; text(build, M, y, 10, sans, soft); text(`APEX, ${new Date().toISOString().slice(0, 10)}`, W - M - 78, y, 8, sans, soft); y -= 14;
  const seals: Array<[string, string, string]> = [['ARMOR CLASS', String(eff.ac.value), ''], ['HIT POINTS', hp ? `${hp.current}/${hp.max}` : '-', hp?.temp ? `+${hp.temp} temporary` : ''], ['INITIATIVE', fmt(eff.initiative.value), ''], ['SPEED', `${eff.speed.value}`, 'feet'], ['PROFICIENCY', gear.combat.find((c) => /^prof/i.test(c.label))?.value ?? '-', ''], ['PERCEPTION', gear.combat.find((c) => /^passive/i.test(c.label))?.value ?? '-', 'passive']];
  seals.forEach(([l, v, s], i) => box(M + i * 88.5, y - 44, 80, 44, l, v, s)); y -= 56;
  ABILITY_IDS.forEach((a, i) => { const s = eff.abilities[a], save = gear.saves.find((r) => r.name.toLowerCase().startsWith(a)); box(M + i * 88.5, y - 52, 80, 52, ABILITY_LABEL[a].toUpperCase(), s ? fmt(modOf(s.value)) : '-', `${s?.value ?? ''}   save ${save?.value ?? '-'}${save?.proficient ? ' *' : ''}`); }); y -= 54;
  head('Skills'); const sk = gear.skills, third = Math.ceil(sk.length / 3), top = y; sk.forEach((s, i) => { const c = Math.floor(i / third), py = top - (i % third) * 11; text(`${s.expertise ? '**' : s.proficient ? '*' : ' '} ${s.name}`, M + c * 178, py, 8.5, s.proficient ? bold : sans); text(s.value, M + c * 178 + 138, py, 8.5, bold); }); y = top - third * 11 - 2; text('* proficient   ** expertise', M, y, 6.5, sans, soft);
  const atk = combatAttacks(gear, x.token, x.rules, false); if (atk.length) { head('Attacks'); for (const a of atk) row(a.name.replace(' (equipped)', ''), `${a.bonus} to hit, ${a.damage}${a.range ? `, ${a.range}` : ''}`, a.notes ?? ''); }
  const res = eff.resistances.filter((r) => r.points > 0); if (res.length) row('Resistances', res.map((r) => `${r.element} ${Math.round(r.reduction * 100)} %`).join(', '));
  if (eff.derived.energyShield.value) row('Energy Shield', String(eff.derived.energyShield.value));
  const worth = (i: Item) => [...(i.mods ?? []).map((m) => modifier(m.modId)?.text?.replace('{v}', String(m.value)) ?? '').filter(Boolean), i.description].filter(Boolean).join('; ');
  head('Worn equipment'); let any = false; for (const slot of EQUIP_SLOTS) { const i = items.get(eq.slots[slot] ?? ''); if (i) { any = true; row(SLOT_LABEL[slot], i.identified === false ? `${i.name} (not identified)` : i.name, i.identified === false ? '' : worth(i)); } } if (!any) row('-', 'Nothing worn.');
  const worn = new Set(Object.values(eq.slots)), bag = x.token.inventory.filter((i) => !worn.has(i.id)); head('Backpack'); { const w = wrap(bag.length ? bag.map((i) => `${i.quantity > 1 ? `${i.quantity} x ` : ''}${i.name}`).join(', ') : 'Empty.', 8.5, W - 2 * M); for (const l of w) { room(11); text(l, M, y, 8.5); y -= 11; } }
  const money = CURRENCY_IDS.map((c) => [c, c === 'gold' ? balanceOf({ currency: x.token.currency }, c) : haveOrbs({ currency: x.token.currency, inventory: x.token.inventory }, c)] as const).filter(([, n]) => n > 0).map(([c, n]) => currencyLabel(c, n)); if (money.length) row('Purse', money.join(', '));
  if (gear.resources.length) { head('Resources'); for (const r of gear.resources) row(r.name, `${r.current}${r.max !== null ? ` / ${r.max}` : ''}`); }
  if (gear.abilities.length) { head('Features and traits'); for (const a of gear.abilities) row(a.name.slice(0, 30), a.name.length > 30 ? a.name : (a.text.split('\n')[0] ?? ''), a.text.length < 900 ? a.text.split('\n').slice(1).join(' ') : ''); }
  if (gear.spells.length) { const n = spellNumbers(gear); head(`Spells${n.dc !== null ? `  (save DC ${n.dc}, attack ${fmt(n.attack ?? 0)})` : ''}`); for (let l = 0; l <= 9; l++) { const list = gear.spells.filter((s) => s.level === l); if (list.length) row(l ? `Level ${l}` : 'Cantrips', list.map((s) => `${s.name}${l && s.prepared ? ' *' : ''}`).join(', ')); } text('* prepared', M, y, 6.5, sans, soft); y -= 8; }
  const about = [...x.sheet.details, ...x.sheet.appearance].filter((d) => d.value && !/class|character name|player name/i.test(d.label)); if (about.length) { head('About'); for (const d of about) row(d.label, d.value); }
  if (x.sheet.notes.trim()) { head('Notes'); for (const l of wrap(x.sheet.notes, 8.5, W - 2 * M)) { room(11); text(l, M, y, 8.5); y -= 11; } }
  const pages = doc.getPages(); pages.forEach((p, i) => p.drawText(`${plain(x.name)}   ${i + 1} / ${pages.length}`, { x: W / 2 - 30, y: 23, size: 7, font: sans, color: soft }));
  return doc.save();
}
export async function downloadSheet(x: SheetExport): Promise<void> {
  const url = URL.createObjectURL(new Blob([(await sheetPdf(x)) as BlobPart], { type: 'application/pdf' })), a = document.createElement('a');
  a.href = url; a.download = `${x.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'character'}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
