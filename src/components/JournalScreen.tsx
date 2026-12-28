/** APEX 3.4 – the journal has two sides: the story that writes itself, and the notes one keeps by hand. */
import { useState, type ReactNode } from 'react';
import type { Command } from '../game/commands';
import type { TokenView } from '../game/visibility';
import type { DispatchResult } from '../state/gameApi';
import { Chronicle } from './Chronicle';

export function JournalScreen({ token, run, day, notes }: { token: TokenView | null; run: (c: Command) => Promise<DispatchResult>; day: number; notes: ReactNode }) {
  const [side, setSide] = useState<'story' | 'notes'>('story');
  return <>
    <div className="journal-switch" role="tablist" aria-label="Journal">
      <button type="button" role="tab" aria-selected={side === 'story'} className={`btn ${side === 'story' ? 'btn-active' : 'btn-ghost'}`} onClick={() => setSide('story')}>{token ? `${token.name}’s story` : 'Story'}</button>
      <button type="button" role="tab" aria-selected={side === 'notes'} className={`btn ${side === 'notes' ? 'btn-active' : 'btn-ghost'}`} onClick={() => setSide('notes')} data-testid="journal-notes">Notes</button>
    </div>
    {side === 'notes' || !token ? notes : <Chronicle key={token.id} token={token} run={run} day={day} />}
  </>;
}
