/** APEX 4.5 – temporary hit points are entered as what a spell or item gives; they never add up, the higher number stays. */
import { useState } from 'react';

export function TempHp({ now, grant, clear }: { now: number; grant: (n: number) => unknown; clear: () => unknown }) {
  const [open, setOpen] = useState(false), [n, setN] = useState('');
  const go = () => { const v = Math.floor(Number(n)); if (v > 0) void grant(v); setOpen(false); setN(''); };
  if (!open) return <button type="button" className="temp-hp" aria-label="Temporary hit points" title={`Temporary hit points: enter what you were given. They do not add up – the higher number counts.${now ? ' Right-click: take them away.' : ''}`} onClick={() => setOpen(true)} onContextMenu={(e) => { e.preventDefault(); if (now) void clear(); }} data-testid="temp-hp">🛡 THP</button>;
  return <form className="temp-hp-form" onSubmit={(e) => { e.preventDefault(); go(); }}><input autoFocus type="number" min={1} max={999} value={n} placeholder={String(now || '')} aria-label="How many temporary hit points" onChange={(e) => setN(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }} /><button type="submit">✓</button></form>;
}
