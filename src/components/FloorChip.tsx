/** APEX 3.7 – which floor of the houses is shown, and the stairs of whoever stands on them. */
export const floorName = (n: number) => (n === 0 ? 'Ground floor' : n === 1 ? '1st floor' : n === 2 ? '2nd floor' : n === 3 ? '3rd floor' : `${n}th floor`);
export function FloorChip({ now, of, see, up, down, go, who, busy, add }: { now: number; of: number; /** look at another floor (GM, editor) */ see?: (n: number) => void; up?: boolean; down?: boolean; go?: (to: number) => void; who?: string; busy?: boolean; /** editor: build one more floor */ add?: () => void }) {
  if (!of && !add) return null;
  return <div className="floor-chip" role="group" aria-label="Floors" data-testid="floor-chip">
    {see ? Array.from({ length: of + 1 }, (_, i) => of - i).map((n) => <button key={n} type="button" aria-pressed={now === n} title={floorName(n)} onClick={() => see(n)} data-testid={`floor-${n}`}>{n === 0 ? 'G' : n}</button>) : <b>{floorName(now)}</b>}
    {add && <button type="button" title="One more floor" onClick={add} data-testid="floor-add">+</button>}
    {go && up && <button type="button" className="is-go" disabled={busy} onClick={() => go(now + 1)} title="10 ft of movement" data-testid="stairs-up">▲ {who ? `${who} ` : ''}up the stairs</button>}
    {go && down && <button type="button" className="is-go" disabled={busy} onClick={() => go(now - 1)} title="10 ft of movement" data-testid="stairs-down">▼ {who ? `${who} ` : ''}down the stairs</button>}
  </div>;
}
