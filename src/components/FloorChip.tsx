/** APEX 3.7 – which floor of the houses is shown, and the stairs of whoever stands on them. */
export const floorName = (n: number) => (n === 0 ? 'Ground floor' : n === 1 ? '1st floor' : n === 2 ? '2nd floor' : n === 3 ? '3rd floor' : `${n}th floor`);
export function FloorChip({ now, of, see, whole, up, down, go, who, busy }: { now: number; of: number; /** APEX 3.8 – the whole house with its roof is shown (null: not offered here) */ whole?: boolean; /** look at another floor (GM, editor) */ see?: (n: number) => void; up?: boolean; down?: boolean; go?: (to: number) => void; who?: string; busy?: boolean }) {
  if (!of && whole === undefined) return null;
  return <div className="floor-chip" role="group" aria-label="Floors" data-testid="floor-chip">
    {see && whole !== undefined && <button type="button" aria-pressed={whole} title="Whole houses, with their roofs" onClick={() => see(-1)} data-testid="floor-whole">⌂</button>}
    {see ? Array.from({ length: of + 1 }, (_, i) => of - i).map((n) => <button key={n} type="button" aria-pressed={!whole && now === n} title={`Cut open: ${floorName(n).toLowerCase()}`} onClick={() => see(n)} data-testid={`floor-${n}`}>{n === 0 ? 'G' : n}</button>) : <b>{floorName(now)}</b>}
    {go && up && <button type="button" className="is-go" disabled={busy} onClick={() => go(now + 1)} title="10 ft of movement" data-testid="stairs-up">▲ {who ? `${who} ` : ''}up the stairs</button>}
    {go && down && <button type="button" className="is-go" disabled={busy} onClick={() => go(now - 1)} title="10 ft of movement" data-testid="stairs-down">▼ {who ? `${who} ` : ''}down the stairs</button>}
  </div>;
}
