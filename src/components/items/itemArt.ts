/**
 * APEX 3.5 – a little picture for every item, drawn as SVG: chain is rings, scale is scales, leather has seams, every
 * weapon its own blade. Upright things are 48 × 88, small ones 48 × 48. The markup is built from constants and numbers
 * only – no text of an item ever gets into it.
 */
import { baseItem } from '../../game/items/bases';
import { uniqueDef } from '../../game/items/uniques';
import type { Item } from '../../game/types';

export type ArtItem = Pick<Item, 'baseId' | 'kind' | 'equip' | 'name' | 'rarity'> & { uniqueId?: string };
export interface Art { w: 48; h: 48 | 88; svg: string }
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const mix = (a: string, b: string, t: number) => { const p = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16); return `#${[0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, '0')).join('')}`; };
const dark = (c: string, k = 0.45) => mix(c, '#000000', k), light = (c: string, k = 0.4) => mix(c, '#ffffff', k);
const path = (d: string, fill: string, stroke = '#0b0a09', w = 1.2, extra = '') => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" ${extra}/>`;
const line = (d: string, c: string, w = 1, o = 1) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`;
const dot = (x: number, y: number, r: number, c: string, s = 'none') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="${s}" stroke-width=".8"/>`;

const STEEL = '#b9c1cb', IRON = '#8b929b', BRONZE = '#b5803f', GOLD = '#dcb04c', LEATHER = '#8a5a34', WOOD = '#7a5230', LINEN = '#b9a888', BONE = '#ddd0b0';

// ---- surfaces, laid over a shape
type Skin = (c: string) => string;
const rows = (step: number, f: (y: number, n: number) => string) => Array.from({ length: Math.ceil(90 / step) }, (_, n) => f(n * step, n)).join('');
const RINGS: Skin = (c) => rows(3.4, (y, n) => Array.from({ length: 13 }, (_, i) => `<circle cx="${i * 4 + (n % 2) * 2}" cy="${y}" r="1.75" fill="none" stroke="${n % 2 ? light(c, 0.35) : dark(c, 0.5)}" stroke-width=".9"/>`).join(''));
const BIGRINGS: Skin = (c) => rows(8, (y, n) => Array.from({ length: 8 }, (_, i) => `<circle cx="${i * 7 + (n % 2) * 3.5}" cy="${y + 3}" r="2.6" fill="none" stroke="${light(IRON, 0.2)}" stroke-width="1.5"/>`).join('') + line(`M0 ${y + 7}H48`, dark(c), 0.6, 0.5));
const SCALES: Skin = (c) => rows(5, (y, n) => Array.from({ length: 11 }, (_, i) => { const x = i * 5.4 - 3 + (n % 2) * 2.7; return `<path d="M${x} ${y}h5.4v3q-2.7 4.6-5.4 0z" fill="${mix(c, i % 2 ? '#ffffff' : '#000000', 0.12)}" stroke="${dark(c, 0.55)}" stroke-width=".7"/>`; }).join(''));
const LAMELLAE: Skin = (c) => rows(8, (y) => Array.from({ length: 13 }, (_, i) => `<rect x="${i * 4}" y="${y}" width="3.5" height="7" rx="1" fill="${mix(c, '#ffffff', (i % 3) * 0.08)}" stroke="${dark(c, 0.6)}" stroke-width=".6"/><circle cx="${i * 4 + 1.75}" cy="${y + 1.7}" r=".55" fill="#7a2f28"/>`).join('') + line(`M0 ${y + 7.4}H48`, '#7a2f28', 1));
const BANDS: Skin = (c) => rows(7, (y) => `<rect x="0" y="${y}" width="48" height="6.4" fill="${c}"/><rect x="0" y="${y}" width="48" height="1.6" fill="${light(c, 0.5)}"/><rect x="0" y="${y + 5}" width="48" height="1.6" fill="${dark(c, 0.55)}"/>${dot(24, y + 3.2, 1, GOLD)}${dot(17, y + 3.2, 0.7, dark(c))}${dot(31, y + 3.2, 0.7, dark(c))}`);
const SPLINTS: Skin = (c) => Array.from({ length: 9 }, (_, i) => `<rect x="${i * 5.4}" y="0" width="4.6" height="88" fill="${mix(c, '#ffffff', (i % 2) * 0.15)}" stroke="${dark(c, 0.6)}" stroke-width=".8"/>`).join('') + rows(10, (y) => Array.from({ length: 9 }, (_, i) => dot(i * 5.4 + 2.3, y + 5, 0.7, dark(c, 0.6))).join(''));
const QUILT: Skin = (c) => Array.from({ length: 26 }, (_, i) => line(`M${i * 7 - 70} 0l88 88M${i * 7 + 48} 0l-88 88`, dark(c, 0.35), 0.8, 0.75)).join('') + rows(7, (y, n) => Array.from({ length: 8 }, (_, i) => dot(i * 7 + (n % 2) * 3.5 + 1, y, 0.6, light(c))).join(''));
const STUDS: Skin = (c) => rows(8, (y, n) => Array.from({ length: 8 }, (_, i) => dot(i * 7 + (n % 2) * 3.5, y + 2, 1.15, STEEL, dark(c, 0.6))).join(''));
const SEAMS: Skin = (c) => line('M18 12L16 80M30 12l2 68', dark(c), 1, 0.7) + rows(5, (y) => line(`M15.4 ${y}h2.6M30.6 ${y}h2.6`, light(c, 0.3), 0.7, 0.8));
const FUR: Skin = (c) => rows(5, (y, n) => Array.from({ length: 12 }, (_, i) => line(`M${i * 4.4 + (n % 2) * 2} ${y}q1 3-.6 5.5`, i % 2 ? light(c, 0.25) : dark(c, 0.4), 1.3)).join(''));
const FOLDS: Skin = (c) => ['M14 22Q17 50 11 84', 'M20 40Q21 62 18 84', 'M28 40Q27 62 30 84', 'M34 22Q31 50 37 84'].map((d) => line(d, dark(c, 0.4), 1.6, 0.7)).join('') + line('M24 14V84', dark(c, 0.55), 1, 0.7);
const RUNES = (c: string) => [26, 38, 50, 62, 74].map((y, i) => line([`M22 ${y}l2-3 2 3-2 3z`, `M22 ${y - 3}v6l4-3z`, `M24 ${y - 3}v6m-2-4l4 2`][i % 3], c, 1.1)).join('');
const PLAIN: Skin = () => '';

const over = (id: string, shape: string, c: string, skin: Skin, top = '') => `<clipPath id="${id}"><path d="${shape}"/></clipPath>${path(shape, c)}<g clip-path="url(#${id})">${skin(c)}<path d="${shape}" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="3" transform="translate(1.4 1.6)"/><path d="M33 0H48V88H31Q38 40 33 0Z" fill="#000" opacity=".28"/>${top}</g>${path(shape, 'none')}`;

// ---- worn things
const TORSO = 'M15 9L20 6Q24 13 28 6L33 9L43 17L40 33L35 30L34 50L37 78Q24 83 11 78L14 50L13 30L8 33L5 17Z';
const VEST = 'M15 9L20 6Q24 14 28 6L33 9L37 16L35 30L35 50L37 76Q24 81 11 76L13 50L13 30L11 16Z';
const CUIRASS = 'M13 11L19 7Q24 15 29 7L35 11L38 22Q37 38 34 50L37 60Q24 66 11 60L14 50Q11 38 10 22Z';
const ROBE = 'M17 8L21 5Q24 10 27 5L31 8L45 30L40 44L34 33L34 50L41 84Q24 88 7 84L14 50L14 33L8 44L3 30Z';
const body = (id: string, n: string): string => {
  if (/robe|vestment/.test(n)) { const c = /arch/.test(n) ? '#3b2f7d' : /rune/.test(n) ? '#2f5a78' : '#7d7466', t = /arch/.test(n) ? GOLD : /rune/.test(n) ? '#8fe0ff' : '#d0c4a4'; return over(id, ROBE, c, FOLDS, (/acol/.test(n) ? '' : RUNES(t))) + line('M21 6Q24 22 24 48M27 6Q24 22 24 48', t, 1.6) + line('M14 50Q24 54 34 50', t, 2.6) + line('M7 82Q24 86 41 82M4 31L8 42M44 31L40 42', t, 1.8) + (/arch/.test(n) ? dot(24, 48, 3, '#6cc4ff', GOLD) : ''); }
  if (/padded|quilt/.test(n)) return over(id, /quilt/.test(n) ? VEST : TORSO, /quilt/.test(n) ? '#6f7f8f' : LINEN, QUILT) + line('M24 13V78', dark(LINEN), 1.2) + rowsOf(20, 72, 9, (y) => dot(24, y, 1.1, LEATHER));
  if (/studded/.test(n)) return over(id, VEST, '#6f4526', STUDS) + buckles();
  if (/scout/.test(n)) return over(id, VEST, '#5d6a3a', SEAMS) + line('M12 20L36 48M36 20L12 48', LEATHER, 3) + dot(24, 34, 3, BRONZE, '#241808') + path('M13 10Q24 24 35 10L30 5Q24 11 18 5Z', '#4a5530');
  if (/shadow/.test(n)) return over(id, ROBE, '#26242f', FOLDS) + line('M21 6Q24 20 24 84M27 6Q24 20 24 84', '#6a5f8f', 1.1) + line('M14 50Q24 54 34 50', '#6a5f8f', 2);
  if (/leather/.test(n)) return over(id, VEST, LEATHER, SEAMS) + buckles();
  if (/hide/.test(n)) return over(id, VEST, '#80623f', FUR) + path('M10 14Q24 26 38 14L34 7Q24 14 14 7Z', '#a98a5c') + line('M14 50Q24 54 34 50', '#4c331c', 3);
  if (/ringed|ring mail/.test(n)) return over(id, TORSO, /mail/.test(n) ? '#5a5f66' : '#6b4a2c', BIGRINGS) + line('M13 50Q24 54 35 50', '#3a2412', 3);
  if (/chain shirt/.test(n)) return over(id, 'M15 9L20 6Q24 13 28 6L33 9L42 17L39 30L35 28L35 60Q24 64 13 60L13 28L9 30L6 17Z', '#7b848e', RINGS);
  if (/chain/.test(n)) return over(id, TORSO, '#7b848e', RINGS) + line('M13 50Q24 54 35 50', LEATHER, 3.4) + dot(24, 52, 2.2, BRONZE);
  if (/scale mail/.test(n)) return over(id, TORSO, '#87919b', SCALES) + line('M13 50Q24 54 35 50', LEATHER, 3);
  if (/squamata/.test(n)) return over(id, TORSO, BRONZE, SCALES) + line('M13 50Q24 54 35 50', '#7a2f28', 3);
  if (/lamellar/.test(n)) return over(id, TORSO, '#8d99a6', LAMELLAE);
  if (/segmentata/.test(n)) return over(id, CUIRASS, STEEL, BANDS) + pauldrons(STEEL, GOLD) + pteruges();
  if (/splint/.test(n)) return over(id, TORSO, '#98a1ab', SPLINTS) + pauldrons(IRON, LEATHER) + line('M13 50Q24 54 35 50', LEATHER, 3.4);
  const gild = /praetor/.test(n), c = gild ? '#d8c48c' : /iron/.test(n) ? IRON : STEEL, full = gild || /plate armor/.test(n);
  const muscle = line('M24 18V46M15 27Q19 33 24 28Q29 33 33 27M18 38Q24 41 30 38', dark(c, 0.5), 1.4) + line('M15 25Q19 30 23 26', light(c, 0.7), 1.2);
  return (full || /half/.test(n) ? over(`${id}s`, 'M13 54L35 54L38 80Q24 85 10 80Z', full ? c : '#7b848e', full ? BANDS : RINGS) : pteruges()) + over(id, CUIRASS, c, PLAIN, muscle) + (/breast/.test(n) || /iron/.test(n) ? straps() : pauldrons(c, gild ? GOLD : dark(c))) + (gild ? path('M24 20l3 5 5 .6-3.7 3.6 1 5.2L24 32l-5.3 2.4 1-5.2L16 25.600l5-.6z', GOLD, '#6b4c12') : '');
};
const rowsOf = (a: number, b: number, s: number, f: (y: number) => string) => { let o = ''; for (let y = a; y <= b; y += s) o += f(y); return o; };
const buckles = () => rowsOf(24, 60, 12, (y) => line(`M15 ${y}H33`, '#3f2612', 2.6) + `<rect x="21" y="${y - 2.4}" width="6" height="4.800" fill="none" stroke="${BRONZE}" stroke-width="1.500"/>`);
const straps = () => line('M14 12L12 22M34 12l2 10', '#4c2f18', 3);
const pauldrons = (c: string, t: string) => [`M4 18Q8 7 17 10Q17 20 12 28Q5 26 4 18Z`, `M44 18Q40 7 31 10Q31 20 36 28Q43 26 44 18Z`].map((d) => path(d, c) + line(d, t, 1.4)).join('') + line('M7 20Q11 15 15 15M41 20Q37 15 33 15', light(c, 0.6), 1.4);
const pteruges = () => Array.from({ length: 6 }, (_, i) => path(`M${11 + i * 4.500} 60h3.700v17l-1.850 3-1.850-3z`, i % 2 ? '#7a2f28' : LEATHER, '#1c0f07', 0.8) + dot(12.9 + i * 4.5, 74, 0.9, BRONZE)).join('');

const head = (id: string, n: string): string => {
  const DOME = 'M8 50Q6 18 24 14Q42 18 40 50L36 60L12 60Z';
  if (/circlet|diadem/.test(n)) { const arch = /arch|diadem/.test(n), c = /silk/.test(n) ? '#d9dde4' : arch ? GOLD : '#c9d2dc'; return (/silk/.test(n) ? path('M10 46Q8 24 24 22Q40 24 38 46L34 66H14Z', '#c8bfd8') : '') + path('M5 46Q24 58 43 46L41 38Q30 46 27 34L24 24L21 34Q18 46 7 38Z', c) + line('M7 43Q24 54 41 43', light(c, 0.7), 1) + dot(24, 38, arch ? 5 : 3.2, arch ? '#4aa8ff' : '#8fe0ff', dark(c)) + dot(12, 45, 1.5, '#8fe0ff') + dot(36, 45, 1.5, '#8fe0ff'); }
  if (/hood|cowl/.test(n)) { const c = /cowl/.test(n) ? '#6e6458' : '#55613a'; return over(id, 'M8 70Q4 26 24 12Q44 26 40 70Q24 80 8 70Z', c, FOLDS) + path('M15 62Q12 32 24 26Q36 32 33 62Q24 68 15 62Z', '#0d0b0a') + line('M15 62Q12 32 24 26Q36 32 33 62', /cowl/.test(n) ? '#d0c4a4' : LEATHER, 2.4); }
  if (/cap/.test(n)) return over(id, 'M9 50Q7 22 24 20Q41 22 39 50L41 62L33 64L31 52H17L15 64L7 62Z', LEATHER, SEAMS) + line('M9 48Q24 54 39 48', '#4c2f18', 3);
  if (/lamellar/.test(n)) return over(id, 'M9 48Q7 22 24 16Q41 22 39 48L44 68Q24 74 4 68Z', '#8d99a6', LAMELLAE) + path('M12 40Q10 22 24 16Q38 22 36 40Z', STEEL) + line('M24 10V38', GOLD, 2.4) + dot(24, 10, 2.4, '#7a2f28');
  const gold = /praetor/.test(n), c = gold ? '#dcc486' : /monte/.test(n) ? BRONZE : /iron/.test(n) ? IRON : STEEL, crest = /crested|praetor|monte/.test(n), visor = /visor|praetor/.test(n);
  return (crest ? path(/monte/.test(n) ? 'M22 16Q20 4 28 3Q27 10 26 16Z' : 'M7 28Q8 3 24 3Q40 3 41 28Q36 13 24 13Q12 13 7 28Z', '#a5302a') + (/monte/.test(n) ? '' : Array.from({ length: 9 }, (_, i) => line(`M${10 + i * 3.500} ${20 - Math.sin((i / 8) * 3.14) * 13}l${(i - 4) * 0.600} -5`, '#6d1a17', 1)).join('')) : '') + over(id, DOME, c, PLAIN)
    + (visor ? path('M12 38H36L34 62Q24 70 14 62Z', light(c, 0.12)) + path('M15 43h7v3.500h-7zM26 43h7v3.500h-7z', '#0b0a09') + rowsOf(51, 60, 4, (y) => line(`M19 ${y}H29`, '#0b0a09', 1.300)) : path('M16 40H32V64H27L26 48H22L21 64H16Z', '#100e0d') + path('M9 44L17 42L16 66L10 62Z', c) + path('M39 44L31 42L32 66L38 62Z', c))
    + line('M8 39Q24 33 40 39', gold ? '#8a6416' : light(c, 0.6), 2.200) + (gold ? dot(24, 34, 2.6, '#a5302a', GOLD) : '');
};
const shoulders = (n: string): string => {
  const c = /acol/.test(n) ? '#b8aa8c' : /rune/.test(n) ? '#2f5a78' : /arch/.test(n) ? '#3b2f7d' : /shadow/.test(n) ? '#33304a' : /pelt/.test(n) ? '#6a4a34' : /praetor/.test(n) ? '#dcc486' : /scaled/.test(n) ? BRONZE : /lamellar/.test(n) ? '#8d99a6' : /spike/.test(n) ? STEEL : /iron/.test(n) ? IRON : LEATHER;
  const one2 = 'M3 32Q2 14 20 12L22 24Q13 26 9 37Z', two = 'M45 32Q46 14 28 12L26 24Q35 26 39 37Z';
  return path(one2, c) + path(two, c) + line('M6 26Q9 18 21 18M42 26Q39 18 27 18', light(c, 0.4), 1.5) + line('M20 14H28', dark(c, 0.4), 3) + line('M6 34Q9 25 21 24M42 34Q39 25 27 24', dark(c, 0.45), /stole|archmage|scout/.test(n) ? 4 : 1.2) + (/scout|shadow|stole|archmage/.test(n) ? path('M14 12Q24 4 34 12L40 30Q24 38 8 30Z', c) + dot(24, 18, 2.4, /arch/.test(n) ? GOLD : BRONZE) : '') + (/praetor|rune/.test(n) ? dot(11, 22, 3, GOLD) + dot(37, 22, 3, GOLD) : '') + (/spike/.test(n) ? path('M8 16L4 3L15 12Z', STEEL) + path('M40 16L44 3L33 12Z', STEEL) : '');
};
const gloves = (id: string, n: string): string => {
  const HAND = 'M13 82V50L9 40Q8 34 13 36L16 40V16Q17 12 20 16V12Q22 8 25 12V11Q28 7 30 12V15Q33 11 35 16V52L36 82Z', CUFF = 'M11 60H37L39 82H9Z';
  const arc = /acol|rune|arch/.test(n), c = /silk/.test(n) ? '#cfc6d8' : /acol/.test(n) ? '#b8aa8c' : /rune/.test(n) ? '#2f5a78' : /arch/.test(n) ? '#3b2f7d' : /praetor/.test(n) ? '#dcc486' : /iron/.test(n) ? IRON : /plated/.test(n) ? STEEL : /lamellar/.test(n) ? '#8d99a6' : /manica/.test(n) ? BRONZE : LEATHER;
  if (/bracer/.test(n)) return over(id, 'M14 14H34L38 78Q24 84 10 78Z', LEATHER, SEAMS) + rowsOf(22, 70, 8, (y) => line(`M19 ${y}L29 ${y + 6}M29 ${y}L19 ${y + 6}`, '#e0cda0', 1.200));
  if (/wraps/.test(n)) return over(id, HAND, c, () => rows(6, (y) => line(`M0 ${y + 4}L48 ${y - 5}`, dark(c, 0.45), 1.300))) + (arc ? line('M22 34l3-4 3 4-3 4z', '#8a3f2f', 1.500) : line('M34 66q8 6 5 18', c, 3));
  const plates = /iron|plated|praetor|manica/.test(n);
  return over(id, HAND, plates ? c : c, /lamellar/.test(n) ? LAMELLAE : plates ? BANDS : arc ? PLAIN : SEAMS) + line('M20 16V34M25 13V34M30 14V34', dark(c, 0.6), 1.200) + over(`${id}c`, CUFF, plates ? light(c, 0.1) : dark(c, 0.15), /studded/.test(n) ? STUDS : PLAIN) + (arc ? line('M12 64H36M11 77H37', /arch/.test(n) ? GOLD : '#8fe0ff', 1.600) + dot(24, 46, 3, /arch/.test(n) ? '#6cc4ff' : '#8fe0ff') : line('M12 63H36', light(c, 0.5), 1.400)) + (/studded/.test(n) ? [20, 25, 30].map((x) => dot(x, 38, 1.300, STEEL)).join('') : '');
};
const boots = (id: string, n: string): string => {
  const BOOT = 'M14 12H31L30 54Q31 62 40 66Q46 69 45 77H12Q10 60 13 44Z', c = /shadow/.test(n) ? '#2a2733' : /arch/.test(n) ? '#3b2f7d' : /rune/.test(n) ? '#2f5a78' : /acol/.test(n) ? '#a3967c' : /praetor/.test(n) ? '#dcc486' : /iron/.test(n) ? IRON : /plated/.test(n) ? STEEL : /lamellar/.test(n) ? '#8d99a6' : LEATHER;
  if (/sandal|caliga/.test(n)) return path('M10 72Q24 66 45 72V79H10Z', '#5a3a20') + rowsOf(16, 58, 8, (y) => line(`M15 ${y}Q23 ${y + 6} 31 ${y}`, /caliga/.test(n) ? '#6f4526' : '#c79a5c', 3)) + line('M16 14L14 70M30 14L30 58L42 72', /caliga/.test(n) ? '#6f4526' : '#c79a5c', 3) + (/caliga/.test(n) ? rowsOf(0, 28, 6, (x) => dot(13 + x, 80, 1.200, STEEL)) : '');
  if (/slipper/.test(n)) return over(id, 'M14 44Q22 38 28 46Q34 58 44 60Q48 56 45 52Q50 60 44 72Q26 78 10 72Z', c, PLAIN) + line('M14 45Q22 40 28 47', /arch/.test(n) ? GOLD : '#d8cba8', 2.200) + (/acol/.test(n) ? '' : dot(33, 64, 2.4, '#8fe0ff'));
  const plate = /iron|plated|praetor|greave/.test(n), col = /legion/.test(n) ? BRONZE : c;
  return over(id, BOOT, plate && /legion/.test(n) ? LEATHER : col, /lamellar/.test(n) ? LAMELLAE : plate && !/legion/.test(n) ? BANDS : SEAMS) + (plate ? path('M15 10H31L30 46L23 52L15 46Z', light(col, 0.12)) + line('M23 13V48', light(col, 0.6), 1.600) + dot(23, 48, 3.4, col, '#0b0a09') : line('M14 22H31M13 32H31', dark(c, 0.5), 2)) + path('M12 75H45V80H12Z', '#1f1712');
};

// ---- weapons, point upwards
const wrap = (y0: number, y1: number, c = '#4c2f18') => `<rect x="22" y="${y0}" width="4" height="${y1 - y0}" rx="1.500" fill="${c}" stroke="#0b0a09" stroke-width="1"/>` + rowsOf(y0 + 2, y1 - 2, 3, (y) => line(`M22.300 ${y + 1}L25.700 ${y - 1}`, light(c, 0.35), 0.8));
const pole = (y0: number, y1 = 86, c = WOOD) => `<rect x="22.300" y="${y0}" width="3.400" height="${y1 - y0}" rx="1" fill="${c}" stroke="#0b0a09" stroke-width="1"/>` + line(`M23.300 ${y0 + 1}V${y1 - 2}`, light(c, 0.4), 0.7, 0.8);
const blade = (w: number, tip: number, base: number, c = STEEL) => path(`M${24 - w} ${base}L${24 - w * 0.85} ${tip + w * 2.2}L24 ${tip}L${24 + w * 0.85} ${tip + w * 2.2}L${24 + w} ${base}Z`, c) + path(`M24 ${tip + 1}L${24 + w * 0.85} ${tip + w * 2.2}L${24 + w} ${base}H24Z`, dark(c, 0.28), 'none', 0) + line(`M24 ${tip + w * 2.500}V${base - 2}`, light(c, 0.75), 1);
const guard = (y: number, w: number, c: string) => path(`M${24 - w} ${y}Q24 ${y - 3} ${24 + w} ${y}V${y + 3.500}Q24 ${y + 1} ${24 - w} ${y + 3.500}Z`, c);
const weapon = (n: string, trim: string, gem: string): string => {
  const pommel = (y: number) => dot(24, y, 3.2, trim, '#0b0a09') + dot(24, y, 1.3, gem);
  if (/greatsword|grandfather/.test(n)) return blade(5, 3, 60) + guard(60, 14, trim) + wrap(63, 82) + pommel(84);
  if (/longsword|sword$/.test(n) && !/short/.test(n)) return blade(4, 8, 62) + guard(62, 11, trim) + wrap(65, 79) + pommel(81);
  if (/shortsword/.test(n)) return blade(4.6, 24, 62) + guard(62, 8, trim) + wrap(65, 77) + pommel(79);
  if (/rapier/.test(n)) return blade(1.9, 4, 62) + line('M15 63Q14 76 24 78M33 63Q35 72 26 78', trim, 1.800) + path('M14 62Q24 54 34 62Q24 69 14 62Z', trim) + wrap(66, 80) + pommel(82);
  if (/scimitar/.test(n)) return path('M22 64Q18 38 34 8Q36 34 27 64Z', STEEL) + line('M24 62Q21 38 33 13', light(STEEL, 0.8), 1.200) + guard(63, 8, trim) + wrap(66, 78) + pommel(80);
  if (/sickle/.test(n)) return path('M22 54Q6 40 14 22Q22 8 40 16Q24 17 21 30Q20 42 27 52Z', STEEL) + wrap(54, 80, WOOD);
  if (/dagger/.test(n)) return blade(4, 30, 60) + guard(60, 8, trim) + wrap(63, 75) + pommel(77);
  if (/dart/.test(n)) return blade(2.6, 22, 44) + pole(44, 66) + path('M24 62l-6 12 6-4 6 4z', '#a5302a');
  if (/halberd/.test(n)) return pole(16) + blade(2.6, 2, 18) + path('M26 18Q42 16 42 32Q42 44 26 40Z', STEEL) + path('M22 24L10 29L22 33Z', IRON);
  if (/glaive/.test(n)) return pole(34) + path('M21 36Q18 14 32 3Q37 20 27 36Z', STEEL) + line('M24 33Q23 16 31 8', light(STEEL, 0.8), 1.200) + dot(24, 37, 2.6, trim);
  if (/pike|lance/.test(n)) return pole(18) + blade(/lance/.test(n) ? 3.4 : 2.4, 2, 20) + (/lance/.test(n) ? path('M15 60Q24 50 33 60L29 68H19Z', trim) : dot(24, 21, 2.2, trim));
  if (/trident/.test(n)) return pole(28) + line('M24 28V6M13 10V20Q13 28 24 28Q35 28 35 20V10', '#0b0a09', 5) + line('M24 28V7M13 11V20Q13 27 24 27Q35 27 35 20V11', STEEL, 3) + ['24 2', '13 6', '35 6'].map((p) => { const [x, y] = p.split(' ').map(Number); return path(`M${x} ${y}l-3.500 7h7z`, STEEL); }).join('');
  if (/javelin/.test(n)) return pole(16, 86, '#93683c') + blade(2.8, 3, 18) + line('M20 48H28M20 52H28', '#a5302a', 2);
  if (/spear/.test(n)) return pole(22) + blade(4.6, 2, 24) + dot(24, 25, 2.6, trim) + line('M26 28q7 3 6 12', '#a5302a', 2.200);
  if (/greataxe/.test(n)) return pole(4) + path('M26 12Q42 6 45 24Q42 42 26 36Z', STEEL) + path('M22 12Q6 6 3 24Q6 42 22 36Z', dark(STEEL, 0.15)) + line('M41 12Q45 24 41 36M7 12Q3 24 7 36', light(STEEL, 0.8), 1.600) + dot(24, 24, 3.4, trim, '#0b0a09');
  if (/axe/.test(n)) { const s = /hand/.test(n) ? 1 : 0; return pole(8 + s * 14, 84) + path(s ? 'M26 26Q38 22 40 34Q38 46 26 42Z' : 'M26 12Q42 6 44 24Q42 42 26 34Z', STEEL) + line(s ? 'M37 26Q40 34 37 42' : 'M40 12Q44 24 40 36', light(STEEL, 0.8), 1.600) + path(s ? 'M22 30h-5v8h5z' : 'M22 18h-6v10h6z', IRON); }
  if (/pick/.test(n)) return pole(14, 84) + path('M24 12Q42 14 45 28Q36 21 24 22Z', STEEL) + path('M24 12h-9v10h9z', IRON);
  if (/maul/.test(n)) return pole(24) + path('M6 8H42V30H6Z', IRON) + line('M6 14H42M6 24H42', dark(IRON), 2) + line('M9 10H39', light(IRON, 0.6), 1.600) + dot(24, 19, 3, trim);
  if (/hammer/.test(n)) { const s = /light/.test(n); return pole(s ? 30 : 16, 84) + path(s ? 'M14 26H34V38H14Z' : 'M10 12H32L40 17L32 26H10Z', STEEL) + line(s ? 'M16 28H32' : 'M12 14H31', light(STEEL, 0.7), 1.600) + dot(24, s ? 32 : 19, 2.2, trim); }
  if (/morning/.test(n)) return pole(28, 82) + Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.283; return path(`M${24 + Math.cos(a) * 17} ${20 + Math.sin(a) * 17}L${24 + Math.cos(a + 0.25) * 9} ${20 + Math.sin(a + 0.25) * 9}L${24 + Math.cos(a - 0.25) * 9} ${20 + Math.sin(a - 0.25) * 9}Z`, STEEL, '#0b0a09', 0.8); }).join('') + dot(24, 20, 10, IRON, '#0b0a09') + dot(21, 17, 3, light(IRON, 0.6));
  if (/flail/.test(n)) return pole(34, 84) + line('M24 36Q18 24 28 20Q38 18 37 28', '#0b0a09', 3.500) + line('M24 36Q18 24 28 20Q38 18 37 28', IRON, 2) + dot(37, 36, 7.5, IRON, '#0b0a09') + [0, 1.256, 2.513, 3.77, 5.026].map((a) => dot(37 + Math.cos(a) * 8, 36 + Math.sin(a) * 8, 1.500, STEEL, '#0b0a09')).join('');
  if (/mace/.test(n)) return pole(28, 82) + [12, 17, 22, 27, 32].map((x) => path(`M${x + 2} 6Q${x + (x - 22) * 0.35 + 2} 20 ${x + 2} 32`, 'none', '#0b0a09', 5) + line(`M${x + 2} 6Q${x + (x - 22) * 0.35 + 2} 20 ${x + 2} 32`, STEEL, 3.200)).join('') + dot(24, 5, 3, trim, '#0b0a09') + dot(24, 34, 3, trim, '#0b0a09');
  if (/greatclub/.test(n)) return path('M20 84L17 30Q14 6 25 5Q36 7 31 32L28 84Z', WOOD) + [[20, 16], [28, 22], [22, 30]].map(([x, y]) => path(`M${x} ${y}l-5-3 1 6z`, IRON)).join('') + line('M22 80L20 32', light(WOOD, 0.35), 1.200);
  if (/club/.test(n)) return path('M21 80L18 40Q16 24 25 23Q34 25 30 42L27 80Z', WOOD) + line('M23 76L21 40', light(WOOD, 0.4), 1.200) + dot(27, 34, 1.500, dark(WOOD));
  if (/crossbow/.test(n)) { const w = /hand/.test(n) ? 13 : /heavy/.test(n) ? 21 : 18; return path('M21 14H27L28 78H20Z', WOOD) + path(`M${24 - w} 30Q24 8 ${24 + w} 30L${24 + w - 3} 32Q24 15 ${24 - w + 3} 32Z`, IRON) + line(`M${24 - w + 1} 31L24 44L${24 + w - 1} 31`, '#e8dfc8', 1.100) + line('M24 10V44', STEEL, 1.800) + path('M22 56h4v6h-4z', trim) + path('M18 70l-5 12h6z', WOOD); }
  if (/longbow|windforce/.test(n)) return line('M16 4Q42 20 38 44Q42 68 16 84', '#0b0a09', 6) + line('M16 4Q42 20 38 44Q42 68 16 84', WOOD, 3.600) + line('M16 4Q38 21 36 44', light(WOOD, 0.45), 1) + line('M16 4V84', '#e8dfc8', 1) + `<rect x="34.500" y="37" width="6" height="14" rx="2" fill="#4c2f18"/>` + dot(16, 4, 1.800, trim) + dot(16, 84, 1.800, trim);
  if (/bow/.test(n)) return line('M16 18Q14 22 24 24Q38 32 36 44Q38 56 24 64Q14 66 16 70', '#0b0a09', 6) + line('M16 18Q14 22 24 24Q38 32 36 44Q38 56 24 64Q14 66 16 70', '#93683c', 3.600) + line('M16 18V70', '#e8dfc8', 1) + `<rect x="33" y="38" width="6" height="12" rx="2" fill="#4c2f18"/>`;
  if (/sling/.test(n)) return line('M10 14Q14 50 22 62M38 14Q34 50 26 62', '#8a6a44', 2.600) + path('M14 60Q24 54 34 60Q30 74 24 74Q18 74 14 60Z', LEATHER) + dot(24, 62, 5, '#8d8a83', '#0b0a09');
  if (/blowgun/.test(n)) return pole(6, 82, '#a98a4c') + rowsOf(14, 76, 10, (y) => line(`M21.500 ${y}H26.500`, '#5a4420', 1.600));
  if (/whip/.test(n)) return line('M24 60Q8 54 12 40Q18 26 32 34Q42 42 30 50Q18 52 20 42Q24 36 30 42', '#0b0a09', 4.400) + line('M24 60Q8 54 12 40Q18 26 32 34Q42 42 30 50Q18 52 20 42Q24 36 30 42', '#7a4a26', 2.600) + wrap(58, 82);
  // APEX 4.5 – a wand is a short straight rod, an orb a crystal ball, a rune rod dark metal: none of them a staff or a blade
  if (/crystal orb|sphere/.test(n)) return path('M12 70L16 58H32L36 70Z', GOLD) + line('M15 64H33', dark(GOLD), 1.2) + dot(24, 40, 18, '#4f86b8', '#0b0a09') + dot(24, 41, 13, '#7fb4dc') + dot(20, 35, 6, '#cfe8fa') + dot(18, 32, 2.2, '#fff');
  if (/wand|rune rod/.test(n)) { const m = /rod/.test(n), c = m ? '#4a4d55' : WOOD; return line('M24 80V24', '#0b0a09', 8) + line('M24 80V24', c, 5.4) + line('M23 78V26', light(c, 0.4), 1.2) + wrap(62, 78) + dot(24, 82, 4.2, trim) + (m ? [32, 42, 52].map((y) => line(`M22 ${y}L26 ${y + 4}M26 ${y}L22 ${y + 4}`, '#7fd4ff', 1.2)).join('') : line('M20 46Q24 43 28 46M20 50Q24 47 28 50', trim, 1.6)) + path('M24 6L30 16L24 26L18 16Z', '#7fd4ff') + path('M24 6L30 16H18Z', '#d6f2ff'); }
  if (/staff|wand|focus/.test(n)) return line('M24 86Q21 60 25 40Q21 24 24 18', '#0b0a09', 5.600) + line('M24 86Q21 60 25 40Q21 24 24 18', WOOD, 3.600) + line('M24 20Q12 18 15 8Q19 2 26 5Q34 9 30 16', '#0b0a09', 5) + line('M24 20Q12 18 15 8Q19 2 26 5Q34 9 30 16', WOOD, 3) + dot(23, 11.500, 4, gem, '#0b0a09') + dot(21.800, 10, 1.200, '#fff');
  return blade(4, 10, 62) + guard(62, 10, trim) + wrap(65, 79) + pommel(81);
};
const shield = (id: string, n: string, c: string, trim: string): string => {
  if (/buckler/.test(n)) return dot(24, 44, 19, IRON, '#0b0a09') + dot(24, 44, 15.500, WOOD, '#0b0a09') + line('M24 29V59M9 44H39', dark(WOOD), 1.200) + dot(24, 44, 6, STEEL, '#0b0a09') + dot(22, 42, 2, '#fff');
  if (/scutum|tower/.test(n)) return over(id, 'M8 6Q24 1 40 6V82Q24 87 8 82Z', '#8e2f2a', PLAIN, line('M24 30L10 14M24 30L38 14M24 58L10 74M24 58L38 74', GOLD, 2) + line('M12 40H36M12 48H36', GOLD, 1.300)) + line('M8 6Q24 1 40 6V82Q24 87 8 82Z', trim, 2.600) + dot(24, 44, 7, STEEL, '#0b0a09') + dot(22, 42, 2.200, '#fff');
  return over(id, 'M24 8L43 15Q45 52 24 82Q3 52 5 15Z', c, PLAIN, `<path d="M24 8V82H0V0H24Z" fill="${light(c, 0.15)}" opacity=".5"/>` + line('M24 10V80M6 34H42', trim, 3)) + line('M24 8L43 15Q45 52 24 82Q3 52 5 15Z', trim, 2.600) + dot(24, 34, 4.500, STEEL, '#0b0a09');
};
const cloak = (id: string, n: string, c: string) => over(id, 'M17 8Q24 15 31 8Q40 34 45 80L36 84L30 79L24 85L18 79L12 84L3 80Q8 34 17 8Z', /sagum/.test(n) ? '#a5302a' : c, FOLDS) + dot(24, 13, 3.200, /sagum/.test(n) ? GOLD : BRONZE, '#0b0a09') + (/sagum/.test(n) ? line('M5 78L12 82L18 77L24 83L30 77L36 82L43 78', GOLD, 1.500) : path('M15 11Q24 26 33 11L30 5Q24 10 18 5Z', dark(c, 0.2)));

// ---- small things, 48 × 48
const GEMS = ['#c0392b', '#2f7fd0', '#37a064', '#8b4fc4', '#e0a53a', '#3bb7b7'];
const potion = (n: string) => { const c = /heal/i.test(n) ? '#d2342f' : /fire/i.test(n) ? '#f08a24' : /acid|poison/i.test(n) ? '#7ec23a' : /holy/i.test(n) ? '#bfe3ff' : GEMS[hash(n) % GEMS.length], big = /supreme/i.test(n) ? 4.2 : /superior/i.test(n) ? 3 : /greater/i.test(n) ? 1.5 : 0; return path(`M20 12H28V20Q${39 + big} 25 ${39 + big} 34Q38 45 24 45Q10 45 ${9 - big} 34Q${9 - big} 25 20 20Z`, '#cfe0ea55') + path(`M${11 - big} 31H${37 + big}Q37 43 24 43Q11 43 ${11 - big} 31Z`, c, 'none', 0) + line(`M${11 - big} 31Q18 28 24 31T${37 + big} 31`, light(c, 0.5), 1.500) + dot(19, 36, 1.600, light(c, 0.6)) + dot(28, 39, 1.200, light(c, 0.6)) + path('M19 6H29V13H19Z', '#8a6238') + line('M15 28Q14 34 17 38', '#ffffff', 1.800, 0.8); };
const ring = (n: string, gem: string) => { const c = /iron|jordan/.test(n) ? IRON : /bronze|signet/.test(n) ? BRONZE : /silver/.test(n) ? '#d5dbe3' : GOLD; return `<ellipse cx="24" cy="30" rx="13" ry="13.500" fill="none" stroke="#0b0a09" stroke-width="7.500"/><ellipse cx="24" cy="30" rx="13" ry="13.500" fill="none" stroke="${c}" stroke-width="5"/>` + line('M13 25Q16 17 23 16.500', light(c, 0.75), 1.500) + (/signet/.test(n) ? path('M15 8H33V20H15Z', c) + line('M24 10V18M19 13Q24 9 29 13', dark(c, 0.6), 1.600) : path('M24 4L32 11L24 21L16 11Z', gem) + path('M24 4L28 11L24 21L20 11Z', light(gem, 0.45), 'none', 0)); };
const amulet = (n: string, gem: string) => (/torc/.test(n) ? line('M15 40Q2 24 14 12Q24 4 34 12Q46 24 33 40', '#0b0a09', 8) + line('M15 40Q2 24 14 12Q24 4 34 12Q46 24 33 40', BRONZE, 5.500) + line('M12 34Q6 22 16 13Q24 8 32 13Q42 22 36 34', dark(BRONZE), 1.100) + dot(15, 40, 4, GOLD, '#0b0a09') + dot(33, 40, 4, GOLD, '#0b0a09')
  : line('M8 4Q10 22 24 26Q38 22 40 4', /bone/.test(n) ? '#6f4526' : GOLD, 1.800) + (/bone/.test(n) ? path('M19 22H29L27 42L24 46L21 42Z', BONE) + line('M22 28H26M22 33H26', '#6f5a3a', 1.300) : dot(24, 33, 10, GOLD, '#0b0a09') + dot(24, 33, 6.500, gem, dark(GOLD)) + dot(22, 31, 1.800, '#fff')));
const belt = (n: string) => { const c = /rope/.test(n) ? '#b79a62' : LEATHER; return line('M4 20Q24 32 44 20', '#0b0a09', 13) + line('M4 20Q24 32 44 20', c, 10) + (/rope/.test(n) ? rowsOf(6, 42, 5, (x) => line(`M${x} ${26 - Math.abs(24 - x) * 0.18 - 4}l3 8`, dark(c), 1.300)) + line('M24 27Q18 36 21 45M25 27Q31 36 28 46', c, 3) : `<rect x="17" y="18" width="14" height="15" rx="2" fill="none" stroke="#0b0a09" stroke-width="5"/><rect x="17" y="18" width="14" height="15" rx="2" fill="none" stroke="${/cing/.test(n) ? GOLD : BRONZE}" stroke-width="3"/>` + (/cing/.test(n) ? [8, 40].map((x) => dot(x, 22, 3, GOLD, '#0b0a09')).join('') + [14, 24, 34].map((x) => line(`M${x} 34V44`, '#7a2f28', 3) + dot(x, 45, 1.500, GOLD)).join('') : path('M36 24h8v11h-8z', dark(c, 0.15)))); };
const small = (n: string, gem: string, cat: string): string => {
  if (/^scrap$/.test(n)) return path('M6 34L16 18L26 24L20 40Z', IRON) + path('M22 16L38 8L42 20L30 26Z', STEEL) + path('M26 30L42 28L38 42L28 40Z', dark(IRON, 0.2)) + dot(33, 16, 2, '#1a1d20') + dot(15, 30, 2, '#1a1d20') + line('M8 12Q14 4 18 12T28 10', BRONZE, 2.600);
  if (/^lockpick$/.test(n)) return [[-7, 0, '#0b0a09', 5.500], [-7, 0, STEEL, 3], [8, 3, '#0b0a09', 5], [8, 3, BRONZE, 2.600]].map(([dx, dy, c, w]) => line(Number(dx) < 0 ? `M${16 + Number(dx)} 42L${36 + Number(dx)} 10Q${40 + Number(dx)} 5 ${43 + Number(dx)} 10` : `M${22 + Number(dx)} ${44 - Number(dy)}L${20 + Number(dx)} ${14 - Number(dy)}L${26 + Number(dx)} ${10 - Number(dy)}L${23 + Number(dx)} ${6 - Number(dy)}`, String(c), Number(w))).join('') + dot(10, 42, 4, WOOD, '#0b0a09') + dot(30, 41, 4, '#6d2a2a', '#0b0a09');
  if (/^resin$/.test(n)) return path('M12 30Q8 14 24 8Q42 12 38 30Q34 44 22 42Q14 40 12 30Z', '#c9771e') + path('M17 28Q15 16 25 13Q33 17 30 26Q26 34 20 33Q18 32 17 28Z', '#f2b64a', 'none', 0) + line('M20 18Q23 15 26 16', '#fff3c4', 2) + line('M22 26l5-2M24 24l1 5', '#6a3a10', 1.300);
  if (/moonwort/.test(n)) return line('M24 45Q23 28 25 8', '#4d7a3a', 2.600) + [[24, 34, -1], [24, 34, 1], [24, 25, -1], [24, 25, 1], [25, 16, -1], [25, 16, 1]].map(([x, y, d]) => path(`M${x} ${y}q${d * 8} -${10} ${d * 16} -3q${d * -5} ${8} ${d * -16} 3z`, '#8fc46a')).join('') + dot(25, 7, 3.500, '#f4f1d8', '#0b0a09');
  if (/everember/.test(n)) return path('M8 34Q6 22 18 20Q24 10 32 20Q44 24 40 36Q34 44 22 43Q10 43 8 34Z', '#2a201c') + line('M13 33L20 27L26 34L34 26M20 27L23 21M26 34L25 40', '#ff7a2e', 3) + line('M13 33L20 27L26 34L34 26', '#ffe08a', 1.200) + dot(16, 12, 1.500, '#ffb04a') + dot(33, 9, 1.300, '#ffb04a');
  if (/potion|trank|elixir|flask|vial|acid|water\b|draught/i.test(n) && !/skin/.test(n)) return potion(n);
  if (/scroll|letter|map|note|deed/.test(n)) return path('M10 10H36Q42 10 41 16H14V38Q14 43 9 42V15Q8 10 10 10Z', '#e6d7ae') + path('M14 16H38V38Q38 43 33 43H9Q14 43 14 38Z', '#d8c594') + rowsOf(21, 37, 5, (y) => line(`M18 ${y}H34`, '#7a6236', 1.300)) + dot(34, 40, 3.500, '#a5302a', '#0b0a09');
  if (/book|tome|journal/.test(n)) return path('M8 8H38Q41 8 41 12V42H11Q8 42 8 38Z', '#6d2a2a') + path('M11 38H41V42H11Q8 40 11 38Z', '#e6d7ae') + dot(25, 23, 5, GOLD, '#0b0a09') + line('M13 12V34', GOLD, 1.400);
  if (/rope|line/.test(n)) return (/climbing/.test(n) ? line('M24 22V6M24 6Q16 4 15 12M24 6Q32 4 33 12M24 6V2', '#0b0a09', 6) + line('M24 22V6M24 6Q16 4 15 12M24 6Q32 4 33 12M24 6V2', STEEL, 3.200) : '') + [15, 11, 7].map((r) => `<ellipse cx="24" cy="26" rx="${r + 2}" ry="${r}" fill="none" stroke="#0b0a09" stroke-width="5"/><ellipse cx="24" cy="26" rx="${r + 2}" ry="${r}" fill="none" stroke="#b79a62" stroke-width="3.200" stroke-dasharray="3 1.200"/>`).join('') + line('M39 28Q46 36 42 44', '#b79a62', 3);
  if (/tinker/.test(n)) return line('M9 42L28 20', '#0b0a09', 7) + line('M9 42L28 20', '#8a6238', 4.500) + path('M20 12L32 24L38 18L26 6Z', IRON) + line('M40 42L22 24M40 42L36 44M40 42L42 38', STEEL, 3.500) + dot(12, 14, 6, 'none', BRONZE) + dot(12, 14, 2.200, BRONZE);
  if (/mess kit/.test(n)) return dot(22, 27, 15, STEEL, '#0b0a09') + dot(22, 27, 10, dark(STEEL, 0.25)) + line('M36 8V42M33 8V16M39 8V16M33 16Q36 20 39 16', IRON, 2.200) + line('M14 22Q18 17 24 17', light(STEEL, 0.7), 1.600);
  if (/tinderbox/.test(n)) return path('M6 20H42V42H6Z', '#7a4c26') + path('M6 20L12 10H46L42 20Z', '#94602f') + dot(24, 30, 4, BRONZE, '#0b0a09') + line('M14 6L20 14M30 4L27 12M38 5L33 13', '#ffb04a', 1.800);
  if (/torch/.test(n)) return path('M21 22H27L26 46H22Z', WOOD) + path('M24 2Q34 12 31 20Q29 26 24 26Q19 26 17 20Q15 12 24 2Z', '#f08a24') + path('M24 10Q29 16 27 21Q24 25 21 21Q19 16 24 10Z', '#ffe27a', 'none', 0);
  if (/lantern/.test(n)) return line('M16 10Q24 0 32 10', IRON, 2) + path('M14 12H34L31 17H17Z', IRON) + path('M16 17H32V38H16Z', '#ffd46a') + line('M16 17V38M24 17V38M32 17V38', '#2a2622', 1.800) + path('M13 38H35V43H13Z', IRON);
  if (/ration|food|bread|meat/.test(n)) return path('M6 28Q6 14 24 14Q42 14 42 28Q42 36 24 36Q6 36 6 28Z', '#b67b3b') + line('M14 19L18 26M22 17L26 25M31 18L34 25', '#7a4c1c', 2);
  if (/bedroll/.test(n)) return path('M6 18Q6 10 12 10H40V36H12Q6 36 6 28Z', '#5b6a48') + `<circle cx="12" cy="23" r="9" fill="#7a8a60" stroke="#0b0a09"/>` + line('M12 23m-4 0a4 4 0 1 1 4 4', '#3f4a30', 1.500) + line('M24 10V36M34 10V36', LEATHER, 2.600);
  if (/waterskin/.test(n)) return path('M20 6H28V12Q42 20 38 34Q34 44 24 44Q14 44 10 34Q6 20 20 12Z', LEATHER) + path('M19 3H29V8H19Z', '#3f2612') + line('M14 24Q14 34 20 39', light(LEATHER), 1.800);
  if (/crowbar/.test(n)) return line('M12 42L34 14Q38 8 32 7', '#0b0a09', 6.500) + line('M12 42L34 14Q38 8 32 7', IRON, 4) + line('M14 38L33 14', light(IRON, 0.6), 1);
  if (/heal.*kit|medic/.test(n)) return path('M7 16H41V42H7Z', '#c9b88f') + path('M16 16V10H32V16', 'none', '#6f4526', 3) + path('M21 21H27V26H32V32H27V37H21V32H16V26H21Z', '#c0392b');
  if (/thie|lock|tool/.test(n)) return line('M10 40V16L15 12M20 40V12Q24 8 24 14M31 40V14L36 18M40 40V10', '#0b0a09', 4.500) + line('M10 40V16L15 12M20 40V12Q24 8 24 14M31 40V14L36 18M40 40V10', STEEL, 2.400) + line('M10 40V32M20 40V32M31 40V32M40 40V32', LEATHER, 4.500);
  if (/bag|pouch|sack|pack/.test(n)) return path('M18 12H30Q44 24 39 38Q36 45 24 45Q12 45 9 38Q4 24 18 12Z', /holding/.test(n) ? '#5a3f8f' : '#a07a4a') + path('M16 12L14 4L24 8L34 4L32 12Z', /holding/.test(n) ? '#7a5cb8' : '#b98f5a') + line('M16 13H32', GOLD, 2.400) + (/holding/.test(n) ? line('M24 24l2 5 5 0-4 3 2 5-5-3-5 3 2-5-4-3 5 0z', '#ffe27a', 1.300) : '');
  if (/ingot|iron|bar\b/.test(n)) return path('M6 34L14 20H36L43 34L40 40H9Z', IRON) + path('M14 20H36L38 26H12Z', light(IRON, 0.35));
  if (/dust|powder|essence/.test(n)) return path('M8 40Q24 14 40 40Z', '#6c4fae') + [[18, 30], [27, 26], [24, 36], [32, 35]].map(([x, y]) => dot(x, y, 1.400, '#e6d6ff')).join('') + line('M24 4V12M20 8H28M38 14V20M35 17H41', '#c9b0ff', 1.500);
  if (/key/.test(n)) return dot(15, 15, 9, 'none') + `<circle cx="15" cy="15" r="7.500" fill="none" stroke="#0b0a09" stroke-width="6"/><circle cx="15" cy="15" r="7.500" fill="none" stroke="${GOLD}" stroke-width="3.800"/>` + line('M20 20L42 42M34 34L39 29M39 39L44 34', '#0b0a09', 6) + line('M20 20L42 42M34 34L39 29M39 39L44 34', GOLD, 3.600);
  if (/bullet/.test(n)) return [[15, 32], [31, 34], [23, 19]].map(([x, y]) => dot(x, y, 8, '#7d8288', '#0b0a09') + dot(x - 2, y - 3, 2, '#c4cad0')).join('');
  if (/arrow|bolt|quarrel|needle/.test(n)) { const tip = /fire/.test(n) ? '#f0702a' : /frost/.test(n) ? '#9fe0ff' : STEEL, top = /bolt/.test(n) ? 14 : /needle/.test(n) ? 20 : 4; return [12, 24, 36].map((x) => line(`M${x} 44V${top + 9}`, '#93683c', /bolt/.test(n) ? 3.200 : /needle/.test(n) ? 1.300 : 2.200) + path(`M${x} ${top}l-4 10h8z`, tip) + (/needle/.test(n) ? '' : path(`M${x} 34l-4 8 4-2 4 2z`, /fire/.test(n) ? '#a83226' : /frost/.test(n) ? '#6fa6c8' : /bolt/.test(n) ? '#6f7a52' : '#c8c0b0'))).join(''); }
  if (/coin|gold|purse/.test(n)) return [[16, 32], [30, 34], [23, 22]].map(([x, y]) => dot(x, y, 10, GOLD, '#0b0a09') + dot(x, y, 6.500, 'none', dark(GOLD))).join('');
  if (/gem|ruby|sapphire|emerald|diamond|crystal|jewel/.test(n)) return path('M12 12H36L45 23L24 45L3 23Z', gem) + path('M12 12L18 23H30L36 12M18 23L24 45L30 23M3 23H45', 'none', light(gem, 0.6), 1.300);
  if (cat === 'quest') return path('M24 4L42 14V34L24 45L6 34V14Z', '#c49a3e') + line('M24 14V27', '#3a2606', 4.500) + dot(24, 34, 2.600, '#3a2606');
  return path('M6 16L24 8L42 16V36L24 45L6 36Z', WOOD) + line('M6 16L24 25L42 16M24 25V45', dark(WOOD), 1.600) + line('M15 12L33 21', '#c9a05a', 2.600);
};

/** The picture of an item. `id` must be unique on the page (clip paths). */
export function itemArt(item: ArtItem, id: string): Art {
  const base = baseItem(item.baseId), n = `${base?.name ?? item.name}`.toLowerCase(), cat = base?.category ?? '', kind = item.equip?.kind ?? (cat as string), h = hash(`${item.uniqueId ?? ''}${item.baseId ?? n}`);
  const trim = item.uniqueId ? '#c07a3c' : item.rarity === 'rare' ? GOLD : item.rarity === 'magic' ? '#7f9fd8' : BRONZE, gem = item.uniqueId ? GEMS[hash(uniqueDef(item.uniqueId)?.name ?? '') % GEMS.length] : GEMS[h % GEMS.length], cloth = ['#4b5b45', '#5d4a3a', '#3f4c63', '#6a4452'][h % 4];
  const tall = (svg: string): Art => ({ w: 48, h: 88, svg }), one = (svg: string): Art => ({ w: 48, h: 48, svg });
  switch (kind) {
    case 'armor': return tall(body(id, n + (item.equip?.armorType === 'heavy' && !base ? ' plate armor' : item.equip?.armorType === 'light' && !base ? ' leather' : '')));
    case 'head': return tall(head(id, n));
    case 'shoulders': return one(shoulders(n));
    case 'gloves': return tall(gloves(id, n));
    case 'boots': return tall(boots(id, n));
    case 'cloak': return tall(cloak(id, n, cloth));
    case 'shield': return tall(shield(id, n, ['#3f5a7a', '#6d2a2a', '#3f6a45', '#5a4a6a'][h % 4], trim));
    case 'weapon': case 'focus': return tall(weapon(kind === 'focus' ? `${n} focus` : n, trim, gem));
    case 'ring': return one(ring(n, gem));
    case 'amulet': return one(amulet(n, gem));
    case 'belt': return one(belt(n));
    default: return one(small(n, gem, cat));
  }
}
