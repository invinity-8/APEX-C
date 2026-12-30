/** APEX 4.4 – what was found rises over the hero: the picture of the thing on its parchment, how many, and its name. */
import type { SceneFx } from '../../game/sceneFx';
import { itemArt } from '../items/itemArt';
import { spriteOf, SHEET_COLS } from '../items/itemSprites';

export type Got = NonNullable<SceneFx['got']>[number];
const PAPER: Record<string, [string, string]> = { normal: ['#efe6d0', '#8f8569'], magic: ['#bcd0f2', '#4c73c4'], rare: ['#f4e09a', '#c39a2a'], unique: ['#e8b27c', '#b05c1e'], artifact: ['#efa79a', '#b3352a'], orb: ['#f5e6b4', '#d9ae4a'] };
const sheets = new Map<string, Promise<HTMLImageElement | null>>();
const sheet = (name: string) => { let p = sheets.get(name); if (!p) { p = new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = `${import.meta.env?.BASE_URL ?? '/'}thumbs/items-${name}.webp`; }); sheets.set(name, p); } return p; };
export const paperFor = (g: Got): [string, string] => (g.orb ? PAPER.orb : PAPER[g.rarity ?? 'normal'] ?? PAPER.normal);

/** A card of 192 × 232; the picture is filled in as soon as its sheet is there (`ready` is called then). */
export function lootCard(g: Got, ready: () => void): HTMLCanvasElement {
  const cv = document.createElement('canvas'); cv.width = 192; cv.height = 232; const c = cv.getContext('2d')!, [paper, edge] = paperFor(g);
  const glow = c.createRadialGradient(96, 88, 40, 96, 88, 94); glow.addColorStop(0, `${edge}cc`); glow.addColorStop(1, `${edge}00`); c.fillStyle = glow; c.fillRect(0, 0, 192, 190);
  const p = c.createRadialGradient(84, 70, 8, 96, 88, 66); p.addColorStop(0, '#fffaf0'); p.addColorStop(1, paper); c.beginPath(); c.arc(96, 88, 62, 0, 7); c.fillStyle = p; c.fill(); c.lineWidth = 7; c.strokeStyle = '#2a2016'; c.stroke(); c.lineWidth = 4; c.strokeStyle = edge; c.stroke();
  c.textAlign = 'center'; c.lineJoin = 'round'; c.strokeStyle = '#120d08'; c.fillStyle = '#fff6dc'; c.font = '700 21px Cinzel, Georgia, serif'; c.lineWidth = 6; const name = g.name.length > 19 ? `${g.name.slice(0, 18)}…` : g.name; c.strokeText(name, 96, 190, 186); c.fillText(name, 96, 190, 186);
  const count = () => { if (g.n <= 1) return; c.font = '800 36px Cinzel, Georgia, serif'; c.lineWidth = 8; c.strokeStyle = '#120d08'; c.fillStyle = '#ffe08a'; c.textAlign = 'right'; const t = g.orb === 'gold' ? `+${g.n}` : `×${g.n}`; c.strokeText(t, 180, 152); c.fillText(t, 180, 152); };
  const s = spriteOf({ baseId: g.orb ? `orb-${g.orb}` : g.base, rarity: (g.rarity ?? 'normal') as never }); count();
  if (s) void sheet(s.sheet).then((img) => { if (img) { const w = img.width / SHEET_COLS, h = img.height / s.rows, k = 104 / Math.max(w, h); c.drawImage(img, s.col * w, s.row * h, w, h, 96 - (w * k) / 2, 88 - (h * k) / 2, w * k, h * k); count(); ready(); } });
  else if (g.orb === 'gold') { for (const [x, y, r] of [[74, 112, 25], [118, 110, 25], [96, 100, 26], [84, 78, 24], [108, 66, 22]]) { const m = c.createRadialGradient(x - 8, y - 8, 2, x, y, r); m.addColorStop(0, '#fff3b8'); m.addColorStop(0.45, '#eebc48'); m.addColorStop(1, '#9a6416'); c.beginPath(); c.ellipse(x, y, r, r * 0.82, -0.2, 0, 7); c.fillStyle = m; c.fill(); c.lineWidth = 2.5; c.strokeStyle = '#6b430c'; c.stroke(); c.beginPath(); c.ellipse(x, y, r * 0.66, r * 0.52, -0.2, 0, 7); c.lineWidth = 2; c.strokeStyle = '#b9801f'; c.stroke(); } count(); }
  else { const a = itemArt({ baseId: g.orb ? `orb-${g.orb}` : g.base, name: g.name, kind: g.kind, rarity: g.rarity } as never, 'pop'), img = new Image(), k = 104 / Math.max(a.w, a.h); img.onload = () => { c.drawImage(img, 96 - (a.w * k) / 2, 88 - (a.h * k) / 2, a.w * k, a.h * k); count(); ready(); }; img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${a.w * 3}" height="${a.h * 3}" viewBox="0 0 ${a.w} ${a.h}">${a.svg}</svg>`)}`; }
  return cv;
}
/** Where card `i` of `n` floats at time q (0–1) relative to the hero: up with a small bounce, side by side, then away. */
export function lootFlight(i: number, n: number, q: number): { x: number; y: number; size: number; alpha: number } {
  const t = Math.min(1, Math.max(0, q * 1.25 - i * 0.07)), up = 1 - Math.pow(1 - Math.min(1, t * 3.2), 3), bounce = Math.sin(Math.min(1, t * 3.2) * Math.PI) * 0.25;
  return { x: (i - (n - 1) / 2) * up, y: up + bounce + Math.max(0, t - 0.7) * 1.4, size: t <= 0 ? 0 : 0.35 + 0.65 * up + bounce * 0.5, alpha: t <= 0 ? 0 : t > 0.78 ? Math.max(0, 1 - (t - 0.78) / 0.22) : 1 };
}
