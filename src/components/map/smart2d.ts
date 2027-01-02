/**
 * APEX 3.0 – 2D map: tiles drawn with an eye on their neighbours (campaign/smartTiles.ts). Grass creeps over the edge of
 * a path, walls cast a shadow, and fences, hedges, wooden walls, doors and bridges join up instead of being stamps.
 * Everything lands in the cached chunk bitmaps – no cost while playing.
 */
import { parseKey, type HexKey } from '../../game/hex';
import type { HexView } from '../../game/visibility';
import { tileDef } from '../../campaign/hexScene';
import { deckOf, deckPlanks, isRail, isWay, wayOf, wayPoints } from '../../campaign/ways';
import { JOINED, beside, dirAngle, isGreen, isPath, isWall, linksOf, type Look } from '../../campaign/smartTiles';
import { HEX_SIZE, center, corner } from './geometry';
import { EDGE, h32, type PaintEnv, type Tone } from './painter';

const S = HEX_SIZE, TAU = Math.PI * 2, APOTHEM = (S * Math.sqrt(3)) / 2;
type Ctx = CanvasRenderingContext2D;
const lookOf = (env: PaintEnv): Look => (k) => { const id = env.get(k)?.tile; const d = id ? tileDef('battle', id) : undefined; return d ? { id: d.id, cost: d.cost } : undefined; };
export const joined2d = (h: HexView) => !!h.tile && JOINED.has(h.tile);
const edgeOf = (x: number, y: number, d: number) => { const [a, b] = EDGE[d]; return [corner(x, y, S, a), corner(x, y, S, b)] as const; };

/** After the ground: soft edges of paths, and the shadow walls throw to the south-east. */
export function blend2d(ctx: Ctx, h: HexView, env: PaintEnv, tone: Tone) {
  const { x, y } = center(h), look = lookOf(env), id = h.tile ?? '';
  const r = (i: number) => h32(h.q, h.r, i);
  if (isPath(id) || id === 'stone') {
    for (const d of beside(look, h.key, isGreen)) {
      const [p, q] = edgeOf(x, y, d);
      const n = id === 'dirt' ? 6 : 4;
      for (let i = 0; i <= n; i++) {
        const t = i / n, px = p.x + (q.x - p.x) * t, py = p.y + (q.y - p.y) * t, rad = (id === 'dirt' ? 3.6 : 2.4) + r(700 + d * 11 + i) * 3.2;
        ctx.fillStyle = tone(i % 2 ? '#7c9850' : '#6f8c45');
        ctx.beginPath(); ctx.arc(px, py, rad, 0, TAU); ctx.fill();
      }
      // small flowers along the way
      if (r(760 + d) > 0.62) { const t = 0.25 + r(770 + d) * 0.5, px = p.x + (q.x - p.x) * t, py = p.y + (q.y - p.y) * t; ctx.fillStyle = tone(['#f4e6a0', '#e9a7bb', '#f6f1e6'][Math.floor(r(780 + d) * 3)]); for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(px + (r(790 + i) - 0.5) * 7, py + (r(795 + i) - 0.5) * 7, 1.3, 0, TAU); ctx.fill(); } }
    }
  }
  if (!isWall(id)) {
    for (const d of beside(look, h.key, isWall)) {
      if (d === 0 || d === 5) continue; // the light comes from the north-west
      const a = dirAngle(d), deep = d === 4 ? 0.12 : 0.36;
      const g = ctx.createLinearGradient(x + Math.cos(a) * APOTHEM, y + Math.sin(a) * APOTHEM, x + Math.cos(a) * APOTHEM * 0.25, y + Math.sin(a) * APOTHEM * 0.25);
      g.addColorStop(0, tone('#140f0a', deep)); g.addColorStop(1, tone('#140f0a', 0));
      const [p, q] = edgeOf(x, y, d);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineTo(x + (q.x - x) * 0.2, y + (q.y - y) * 0.2); ctx.lineTo(x + (p.x - x) * 0.2, y + (p.y - y) * 0.2); ctx.closePath(); ctx.fill();
    }
  } else {
    // ivy at the foot of a wall that stands in the green
    for (const d of beside(look, h.key, isGreen)) {
      if (r(800 + d) < 0.45) continue;
      const [p, q] = edgeOf(x, y, d);
      for (let i = 0; i < 6; i++) { const t = r(810 + d * 7 + i), inn = r(850 + d * 7 + i) * 0.3; ctx.fillStyle = tone(i % 2 ? '#5d7d3a' : '#476a30'); ctx.beginPath(); ctx.arc((p.x + (q.x - p.x) * t) * (1 - inn) + x * inn, (p.y + (q.y - p.y) * t) * (1 - inn) + y * inn, 2.4 + r(870 + i) * 2, 0, TAU); ctx.fill(); }
    }
  }
}

/** Instead of the stamp: fences, hedges, wooden walls, low walls, doors, gates and bridges that continue into their neighbours. */
export function drawJoined2d(ctx: Ctx, h: HexView, env: PaintEnv, tone: Tone) {
  const { x, y } = center(h), id = h.tile as string, look = lookOf(env);
  const { links, angle } = linksOf(look, h.key as HexKey);
  const { q, r } = parseKey(h.key);
  const rnd = (i: number) => h32(q, r, i);
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const deck = isWay(id) ? deckOf(look, h.key as HexKey) : null;
  if (deck) {
    const u = { x: Math.cos(deck.angle), y: Math.sin(deck.angle) }, v = { x: -u.y, y: u.x }, p2 = (s: number, t: number) => [x + (u.x * s + v.x * t) * S, y + (u.y * s + v.y * t) * S] as const; ctx.lineCap = 'butt';
    for (const p of deckPlanks(h.key as HexKey, deck.angle)) { ctx.strokeStyle = tone(p.n % 2 ? '#a0744a' : '#7d5733', 1, (rnd(900 + (p.n & 31)) - 0.5) * 0.1); ctx.lineWidth = S * 0.225; ctx.beginPath(); ctx.moveTo(...p2(p.s, p.from)); ctx.lineTo(...p2(p.s, p.to)); ctx.stroke(); }
    for (let d = 0; d < 6; d++) { if (deck.on.includes(d) || deck.bank.includes(d)) continue; const a = dirAngle(d), r = APOTHEM - 2; ctx.strokeStyle = tone('#5b3d20'); ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r - Math.sin(a) * S * 0.52, y + Math.sin(a) * r + Math.cos(a) * S * 0.52); ctx.lineTo(x + Math.cos(a) * r + Math.sin(a) * S * 0.52, y + Math.sin(a) * r - Math.cos(a) * S * 0.52); ctx.stroke(); }
    ctx.restore(); return;
  }
  if (isWay(id)) {
    const w = wayOf(look, h.key as HexKey) ?? { mid: { x: 0, y: 0 }, ends: [{ x: -APOTHEM / S, y: 0 }, { x: APOTHEM / S, y: 0 }], angle: 0 }, rail = isRail(id);
    const at = (p: { x: number; y: number; a: number }, z: number) => [x + (p.x - Math.sin(p.a) * z) * S, y + (p.y + Math.cos(p.a) * z) * S] as const;
    for (let br = 0; br < w.ends.length - 1; br++) {
      const pts = wayPoints(w, br, 9), trace = (z: number, width: number, colour: string, alpha = 1) => { ctx.strokeStyle = tone(colour, alpha); ctx.lineWidth = width; ctx.beginPath(); pts.forEach((p, i) => { const [a, b] = at(p, z); if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b); }); ctx.stroke(); };
      if (!rail) { ctx.lineCap = 'butt'; trace(0, S * 1.16, '#120c06', 0.3); trace(0, S * 1.1, '#8f653d'); }
      for (let i = 0; i < 9; i++) { const p = pts[i], q2 = pts[i + 1], m = { x: (p.x + q2.x) / 2, y: (p.y + q2.y) / 2, a: (p.a + q2.a) / 2 }, half = rail ? 0.5 : 0.55, [a, b] = at(m, -half), [c, d] = at(m, half); if (rail && i % 2) continue; ctx.strokeStyle = tone(rail ? '#5a3d22' : i % 2 ? '#a0744a' : '#7d5733', 1, (rnd(900 + i) - 0.5) * 0.1); ctx.lineWidth = rail ? 4 : S * 0.17; ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); }
      for (const z of rail ? [-0.3, 0.3] : [-0.55, 0.55]) trace(z, rail ? 2.6 : 3, rail ? '#b4b0aa' : '#5b3d20');
    }
    if (id === 'minebeam') { ctx.translate(x + w.mid.x * S, y + w.mid.y * S); ctx.rotate(w.angle); ctx.fillStyle = tone('#5f4126'); ctx.fillRect(-4, -S * 0.95, 8, S * 1.9); ctx.fillStyle = tone('#ffc45a'); ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.fill(); }
    if (id === 'minecart') { ctx.translate(x + w.mid.x * S, y + w.mid.y * S); ctx.rotate(w.angle); ctx.fillStyle = tone('#7a5a3a'); ctx.strokeStyle = tone('#3a3836'); ctx.lineWidth = 2.5; ctx.fillRect(-S * 0.5, -S * 0.36, S, S * 0.72); ctx.strokeRect(-S * 0.5, -S * 0.36, S, S * 0.72); for (let i = 0; i < 6; i++) { ctx.fillStyle = tone(rnd(i) > 0.7 ? '#d9ae4a' : '#837b6e'); ctx.beginPath(); ctx.arc((rnd(i + 5) - 0.5) * S * 0.7, (rnd(i + 9) - 0.5) * S * 0.45, 4, 0, TAU); ctx.fill(); } }
    ctx.restore(); return;
  }
  if (id === 'door' || id === 'gate') {
    ctx.translate(x, y); ctx.rotate(angle ?? 0);
    // threshold, two posts, the wall on both sides and the leaf standing ajar
    ctx.fillStyle = tone('#8d857a'); ctx.fillRect(-S * 0.5, -S * 0.3, S, S * 0.6);
    ctx.fillStyle = tone('#5a544d');
    for (const s of [-1, 1]) { ctx.fillRect(s < 0 ? -S : S * 0.46, -S * 0.36, S * 0.54, S * 0.72); }
    ctx.strokeStyle = tone('#2a2724'); ctx.lineWidth = 1.4; for (const s of [-1, 1]) ctx.strokeRect(s < 0 ? -S : S * 0.46, -S * 0.36, S * 0.54, S * 0.72);
    ctx.fillStyle = tone('#7a5230'); ctx.strokeStyle = tone('#3a2614');
    if (id === 'door') { ctx.fillRect(-S * 0.46, -S * 0.11, S * 0.92, S * 0.22); ctx.strokeRect(-S * 0.46, -S * 0.11, S * 0.92, S * 0.22); ctx.fillStyle = tone('#d8b860'); ctx.beginPath(); ctx.arc(S * 0.3, 0, 2, 0, TAU); ctx.fill(); }
    else for (const s of [-1, 1]) { ctx.save(); ctx.translate(s * S * 0.46, 0); ctx.rotate(s * -1.25); ctx.fillRect(s < 0 ? 0 : -S * 0.46, -2.5, S * 0.46, 5); ctx.restore(); }
    ctx.restore(); return;
  }
  const arms = links.length ? links.map(dirAngle) : [0, Math.PI];
  const line = (w: number, color: string, alpha = 1, dx = 0, dy = 0) => {
    ctx.strokeStyle = tone(color, alpha); ctx.lineWidth = w;
    for (const a of arms) { ctx.beginPath(); ctx.moveTo(x + dx, y + dy); ctx.lineTo(x + dx + Math.cos(a) * (APOTHEM + 0.5), y + dy + Math.sin(a) * (APOTHEM + 0.5)); ctx.stroke(); }
  };
  const along = (step: number, draw: (px: number, py: number, i: number) => void) => { let i = 0; draw(x, y, i++); for (const a of arms) for (let t = step; t <= APOTHEM; t += step) draw(x + Math.cos(a) * t, y + Math.sin(a) * t, i++); };
  if (id === 'fence') {
    line(3, '#1a140c', 0.35, 2, 3.5); line(3.4, '#6d4f2f'); line(1.2, '#a88457');
    along(13, (px, py) => { ctx.fillStyle = tone('#4f3820'); ctx.beginPath(); ctx.arc(px, py, 3, 0, TAU); ctx.fill(); ctx.fillStyle = tone('#a88457'); ctx.beginPath(); ctx.arc(px - 0.6, py - 0.7, 1.7, 0, TAU); ctx.fill(); });
  } else if (id === 'palisade') {
    line(16, '#120d08', 0.4, 3, 5); line(15, '#4a321c');
    along(7, (px, py, i) => { ctx.fillStyle = tone(i % 2 ? '#7a5732' : '#8a653c'); ctx.beginPath(); ctx.arc(px, py, 5.6, 0, TAU); ctx.fill(); ctx.strokeStyle = tone('#3a2614'); ctx.lineWidth = 1; ctx.stroke(); });
  } else if (id === 'hedge') {
    line(24, '#0f1c0c', 0.4, 4, 6);
    along(8, (px, py, i) => { ctx.fillStyle = tone(i % 2 ? '#3c6430' : '#35592b'); ctx.beginPath(); ctx.arc(px + (rnd(i + 910) - 0.5) * 4, py + (rnd(i + 930) - 0.5) * 4, 10 + rnd(i + 950) * 3, 0, TAU); ctx.fill(); });
    along(10, (px, py, i) => { ctx.fillStyle = tone('#6f9850', 0.75); ctx.beginPath(); ctx.arc(px - 3, py - 4, 4 + rnd(i + 970) * 2, 0, TAU); ctx.fill(); });
  } else {
    line(12, '#14100b', 0.35, 2.5, 4);
    along(8, (px, py, i) => { ctx.fillStyle = tone(i % 3 ? '#a39b8d' : '#8a8276'); ctx.beginPath(); ctx.ellipse(px + (rnd(i + 990) - 0.5) * 3, py + (rnd(i + 995) - 0.5) * 3, 5.6, 4.6, rnd(i) * 3, 0, TAU); ctx.fill(); ctx.strokeStyle = tone('#4d473f', 0.8); ctx.lineWidth = 0.8; ctx.stroke(); });
  }
  ctx.restore();
}
