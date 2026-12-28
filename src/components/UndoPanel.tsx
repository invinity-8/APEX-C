/** APEX 3.0 – the GM's side of “Undo last action”: requests of the players first, then what was done lately. */
import type { UndoView } from '../game/undo';

export function UndoPanel({ records, busy, decide }: { records: UndoView[]; busy: boolean; decide: (id: string, accept: boolean) => void }) {
  const asked = records.filter((r) => r.asked), rest = records.filter((r) => !r.asked);
  if (!records.length) return null;
  return (
    <section className="undo-panel" aria-label="Undo" data-testid="undo-panel">
      {asked.map((r) => (
        <div key={r.id} role="alertdialog" aria-label="Undo request" className="undo-ask" data-testid="undo-request">
          <span className="min-w-0 flex-1"><b>↶ {r.by ?? 'A player'} asks to take back:</b> {r.label}</span>
          <button type="button" className="btn btn-gold px-2 py-0.5" disabled={busy} onClick={() => decide(r.id, true)} data-testid="undo-approve">Take back</button>
          <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => decide(r.id, false)} data-testid="undo-decline">Let it stand</button>
        </div>
      ))}
      {rest.length > 0 && <details><summary>↶ Take back a recent action ({rest.length})</summary>
        <ul>{rest.map((r) => <li key={r.id}><span className="min-w-0 flex-1">{r.label}{r.by ? <small> · {r.by}</small> : null}</span><button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => decide(r.id, true)}>↶ Undo</button></li>)}</ul>
      </details>}
    </section>
  );
}
