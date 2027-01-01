import { useSyncExternalStore } from 'react';
import { actionNotes, dismissAction, subscribeActions } from '../state/actionFeed';

/** The few things that have to be read (see state/actionFeed.ts). They go by themselves; a click takes them away sooner. */
export function ActionFeed() {
  const notes = useSyncExternalStore(subscribeActions, actionNotes, actionNotes);
  return (
    <div className="action-feed" role="status" aria-live="polite" data-testid="action-feed">
      {notes.map((n) => <button key={n.id} type="button" className={`action-note is-${n.state}`} data-state={n.state} title="Click to close" onClick={() => dismissAction(n.id)}>{n.label && <strong>{n.label}</strong>}{n.text && <span className="action-note-text">{n.text}</span>}</button>)}
    </div>
  );
}
