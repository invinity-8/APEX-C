/**
 * APEX 3.8 – at 0 hit points (SRD 5.1): unconscious, a death saving throw on every own turn, three successes and the hero is
 * stable, three failures and the hero is dead. Damage while down is a failure (a critical hit two); one heavy enough kills
 * at once. Any healing wakes the hero up.
 */
export interface Dying { ok: number; fail: number; stable?: boolean; dead?: boolean; /** what felled the hero */ by?: string; /** the turn it was last rolled in */ rolled?: number; last?: { d: number; at: number; kind: 'success' | 'failure' | 'twenty' | 'one' | 'hurt'; text: string } }
export const freshDying = (by?: string): Dying => ({ ok: 0, fail: 0, ...(by ? { by } : {}) });
const seal = (x: Dying): Dying => (x.fail >= 3 ? { ...x, fail: 3, dead: true, stable: undefined } : x.ok >= 3 ? { ...x, ok: 3, stable: true } : x);
export function afterRoll(x: Dying, d: number, at: number, turn?: number): Dying {
  const kind = d === 20 ? 'twenty' : d === 1 ? 'one' : d >= 10 ? 'success' : 'failure', next = { ...x, ok: x.ok + (d >= 10 ? 1 : 0), fail: x.fail + (d === 1 ? 2 : d < 10 ? 1 : 0), ...(turn !== undefined ? { rolled: turn } : {}) } as Dying;
  if (d === 20) return { ...next, ok: x.ok, last: { d, at, kind, text: 'A natural 20: the eyes open – back on 1 hit point!' } };
  const s = seal(next), left = (n: number) => (n === 1 ? 'one more' : `${n} more`);
  return { ...s, last: { d, at, kind, text: s.dead ? `${d === 1 ? 'A natural 1 counts twice' : `${d}: a failure`} – the third failure. This is the end.` : s.stable ? `${d}: a success – the third one. Stable: no more rolls, asleep until somebody helps.` : d >= 10 ? `${d}: a success. ${left(3 - s.ok)} and you are stable.` : `${d === 1 ? 'A natural 1 counts as two failures' : `${d}: a failure`}. ${left(3 - s.fail)} would be the end.` } };
}
/** Damage while down: one failure, a critical hit two; as much as the maximum at once: death. */
export function afterHurt(x: Dying, damage: number, max: number, at: number, crit = false): Dying {
  if (x.dead || damage <= 0) return x; const kill = damage >= max, s = seal({ ...x, stable: undefined, ok: x.stable ? 0 : x.ok, fail: kill ? 3 : x.fail + (crit ? 2 : 1) });
  return { ...s, last: { d: 0, at, kind: 'hurt', text: s.dead ? (kill ? 'The blow was more than a body can bear.' : 'Struck while down – the third failure.') : `Struck while down: ${crit ? 'two failures' : 'a failure'}.` } };
}
/** How near the end is: what the next failure, or the worst roll, would do. */
export const lastBreath = (x: Dying) => !x.dead && !x.stable && x.fail >= 1;
