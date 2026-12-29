/** APEX 4.2 – two things spells do to a map: call helpers, and draw or throw creatures. */
import type { SceneMap } from '../campaign/maps.js';
import { hexAt, hexCentre, passable } from '../campaign/hexScene.js';
import { distance, hexKey, hexesInRange, neighbors } from '../game/hex.js';
import type { Figure } from '../game/sceneActions.js';
import { activeEncounter } from '../game/sceneTurns.js';
import { addEnemy, enemiesOf } from '../game/sceneCombat.js';
import type { SpellEffectDef } from '../game/spellEffects.js';
import { statBlock } from '../game/bestiary.js';
import type { GameState } from '../game/types.js';

type Side = { kind: 'pc'; tokenId: string } | { kind: 'npc'; id: string };
type P = { x: number; y: number };

export function callUp(state: GameState, sceneId: string, map: SceneMap, figures: Figure[], point: P, what: NonNullable<SpellEffectDef['summon']>, by: { actor: string; spell: string; conc: boolean }, slot: number, bonus: number): { text: string; apply: (s: GameState) => GameState } | string {
  const b = statBlock(state, what.template); if (!b) return 'Nothing answers this call.';
  const taken = new Set(figures.filter((f) => !f.down).map((f) => hexKey(hexAt(map, f)))), at = hexAt(map, point), n = what.count ?? 1;
  const spots = hexesInRange(at, 3).filter((h) => passable(map, h) && !taken.has(hexKey(h))).sort((x, y) => distance(x, at) - distance(y, at)).slice(0, n); if (spots.length < n) return 'There is no room for it here.';
  const up = Math.max(0, slot - (what.base ?? slot)), hp = what.hp ? what.hp + up * (what.hpPerSlot ?? 0) : undefined;
  return { text: `${n > 1 ? `${n} × ${what.name} appear` : `${what.name} appears`} and fight${n > 1 ? '' : 's'} along${hp ? ` (${hp} HP)` : ''}${by.conc ? ' while the concentration lasts' : ''}.`, apply: (s) => {
    let st = s; const init = activeEncounter(st, sceneId)?.participants.find((p) => p.id === by.actor)?.initiative;
    for (const h of spots) { const id = `sum-${Math.random().toString(36).slice(2, 10)}`, r = addEnemy(st, sceneId, id, what.template, hexCentre(map, h), n > 1 ? undefined : what.name, init !== undefined ? init - Math.floor(((b.abilities?.dex ?? 10) - 10) / 2) : null, 'ally'); if (!r.ok) break; st = r.state; const e = enemiesOf(st, sceneId).find((x) => x.id === id)!; e.summon = by;
      // the spirits of the “summon …” spells fight with the caster's own numbers
      if (hp) { e.hp = e.maxHp = hp; if (what.ac) e.ac = what.ac + (what.base ? slot : 0); if (what.base) { e.attacks = (e.attacks ?? []).slice(0, 2).map((a) => ({ ...a, bonus })); e.multiattack = Math.max(1, Math.floor(slot / 2)); } } }
    return st; } };
}

/** Moves NPCs towards `centre` (negative feet: away from it), hex by hex, as far as there is room. */
export function drag(map: SceneMap, figures: Figure[], who: Side[], centre: P, ft: number): { text: string; apply: (s: GameState, sceneId: string) => GameState } | null {
  if (!map.hex) return null; const mid = hexAt(map, centre), taken = new Set(figures.filter((f) => !f.down).map((f) => hexKey(hexAt(map, f)))), moved: Array<{ id: string; name: string; to: P }> = [];
  const list = who.flatMap((w) => { const f = w.kind === 'npc' ? figures.find((x) => x.kind === 'npc' && x.id === w.id) : undefined; return f ? [f] : []; }).sort((a, b) => (ft > 0 ? 1 : -1) * (distance(hexAt(map, a), mid) - distance(hexAt(map, b), mid)));
  for (const f of list) { let h = hexAt(map, f); const from = hexKey(h); for (let i = 0; i < Math.abs(ft) / 5; i++) { const d0 = distance(h, mid), next = neighbors(h).filter((x) => (ft > 0 ? distance(x, mid) < d0 : distance(x, mid) > d0) && passable(map, x) && !taken.has(hexKey(x))).sort((x, y) => { const cx = hexCentre(map, x), cy = hexCentre(map, y), g = (p: P) => (ft > 0 ? 1 : -1) * Math.hypot(p.x - centre.x, p.y - centre.y); return g(cx) - g(cy); })[0]; if (!next) break; h = next; }
    if (hexKey(h) === from) continue; taken.delete(from); taken.add(hexKey(h)); moved.push({ id: f.id, name: f.name, to: hexCentre(map, h) }); }
  if (!moved.length) return null;
  return { text: `${moved.map((m) => m.name).join(', ')} ${moved.length > 1 ? 'are' : 'is'} ${ft > 0 ? 'drawn in' : 'thrown back'}.`, apply: (s, sceneId) => { for (const m of moved) { const e = enemiesOf(s, sceneId).find((x) => x.id === m.id); if (e && !e.defeated) { e.x = m.to.x; e.y = m.to.y; } } return s; } };
}
