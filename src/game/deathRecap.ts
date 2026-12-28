/** APEX 3.4 – what killed a hero: read from the scene's combat log (newest last). */
import type { GameState } from './types.js';

export interface DeathRecap {
  /** Who struck the last blow, and with what. */ killer?: string; blow?: string; amount?: number;
  /** Damage taken, by source, most first. */ sources: Array<{ name: string; total: number; hits: number }>;
  /** The last lines that concerned the hero, oldest first. */ lines: string[];
  taken: number; rounds?: number;
}
const HURT = /(\d+)(?: [a-z]+)? damage/;
export function recapOf(state: Pick<GameState, 'sceneCombatLog' | 'sceneEncounters' | 'tokens'>, sceneId: string, tokenId: string): DeathRecap {
  const name = state.tokens[tokenId]?.name ?? '', log = (state.sceneCombatLog?.[sceneId] ?? []).map((l) => l.text), by = new Map<string, { total: number; hits: number }>();
  let last: Pick<DeathRecap, 'killer' | 'blow' | 'amount'> = {}, taken = 0;
  const mine = log.filter((t) => t.includes(name));
  for (const t of mine) {
    const hit = new RegExp(`^(.+?) attacks ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} with (.+?): `).exec(t), dmg = HURT.exec(t.slice(hit?.[0].length ?? 0));
    let who = hit?.[1], blow = hit?.[2].replace(' (equipped)', ''), n = hit && dmg ? Number(dmg[1]) : 0;
    if (!hit) {
      // an area: “Vharaz: Fire breath – … . Sinna: DEX save … → failed: 14 damage”
      const own = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: [^.]*?(\\d+) damage`).exec(t), src = /^(.+?): (.+?) –/.exec(t);
      if (own && src && src[1] !== name) { who = src[1]; blow = src[2]; n = Number(own[1]); }
      else if (/falls \d+ ft|falls into|lava/i.test(t) && dmg && t.startsWith(name)) { who = 'a fall'; blow = 'the ground'; n = Number(dmg[1]); }
    }
    if (!who || !n) continue;
    const x = by.get(who) ?? { total: 0, hits: 0 }; x.total += n; x.hits++; by.set(who, x); taken += n;
    last = { killer: who, blow, amount: n };
  }
  return { ...last, sources: [...by].map(([k, v]) => ({ name: k, ...v })).sort((a, b) => b.total - a.total).slice(0, 6), lines: mine.slice(-8), taken, ...(state.sceneEncounters?.[sceneId]?.round ? { rounds: state.sceneEncounters[sceneId].round } : {}) };
}
