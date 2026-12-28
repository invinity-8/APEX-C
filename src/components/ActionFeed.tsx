import { useSyncExternalStore } from 'react';
import { actionNotes, dismissAction, subscribeActions } from '../state/actionFeed';

const ICON = { sending: '', done: '✓', failed: '✕', info: 'i' } as const;

/** APEX 3.0 – the last actions and whether the server confirmed them (top centre, never in the way of a click). */
export function ActionFeed() {
  const notes = useSyncExternalStore(subscribeActions, actionNotes, actionNotes);
  return (
    <div className="action-feed" role="status" aria-live="polite" data-testid="action-feed">
      {notes.map((n) => (
        <div key={n.id} className={`action-note is-${n.state}`} data-state={n.state}>
          <span className="action-note-icon" aria-hidden>{n.state === 'sending' ? <i className="action-spin" /> : ICON[n.state]}</span>
          <span className="min-w-0">
            <strong>{n.label || n.text}{n.state === 'sending' ? ' …' : n.state === 'failed' && n.label !== 'Not possible' ? ' – not done' : ''}</strong>
            {n.label && n.text && n.text !== 'Done.' && <span className="action-note-text">{n.text}</span>}
          </span>
          {n.state !== 'sending' && <button type="button" aria-label="Dismiss" onClick={() => dismissAction(n.id)}>×</button>}
        </div>
      ))}
    </div>
  );
}
