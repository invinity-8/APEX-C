/**
 * APEX 3.4 – windows over the game for players: the backpack (key C), the chest of camp and hideout, and the Obelisk at
 * the edge of the map, so the figure behind it stays in sight. X switches the weapon set, Escape closes.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Command } from '../game/commands';
import type { TokenView } from '../game/visibility';
import type { DispatchResult, GameApi } from '../state/gameApi';
import { equipmentOf } from '../game/equipment';
import { api } from '../online/api';
import { Backpack } from './Backpack';
import { ObeliskPanel, type ObeliskHook } from './Obelisk';

export type PlayerWindow = 'bag' | 'chest' | 'obelisk' | null;
const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)); };

export function PlayerWindows({ game, me, run, open, setOpen, obelisk, toMap }: { game: GameApi; me: TokenView; run: (c: Command) => Promise<DispatchResult>; open: PlayerWindow; setOpen: (w: PlayerWindow) => void; obelisk: ObeliskHook; toMap: () => void }) {
  const [note, setNote] = useState('');
  // one listener for good: re-adding it on every render loses keys that another listener re-renders on (Escape)
  const onKey = useRef<(e: KeyboardEvent) => void>(() => undefined);
  onKey.current = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'escape' && open) { setOpen(null); return; }
      // not while another dialog (a prompt, a found item) wants an answer
      if (document.querySelector('[aria-modal="true"]:not([data-player-window])')) return;
      if (k === 'c') setOpen(open === 'bag' ? null : 'bag');
      if (k === 'x') void run({ type: 'setWeaponSet', tokenId: me.id, set: equipmentOf({ equipment: me.details?.equipment }).activeSet === 1 ? 2 : 1 });
  };
  useEffect(() => { const key = (e: KeyboardEvent) => onKey.current(e); window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  useEffect(() => setNote(''), [open]);
  if (!open) return null;
  const move = async (input: Record<string, unknown>) => { try { const r = await api.downtimeAction({ tokenId: me.id, ...input }); setNote(r.message ?? ''); game.online?.refresh(); } catch (e) { setNote(e instanceof Error ? e.message : String(e)); } };
  const frame = (label: string, body: ReactNode) => <div className="panel p-3" role="dialog" aria-modal="true" data-player-window aria-label={label} onClick={(e) => e.stopPropagation()}>
    <div className="mb-2 flex items-center justify-between"><b className="font-display text-gold-300">{label}</b><button type="button" className="btn btn-ghost px-2 py-0.5" aria-label={`Close ${label}`} onClick={() => setOpen(null)}>✕ Esc</button></div>
    {note && <p role="status" className="mb-2 text-sm text-gold-200">{note}</p>}{body}</div>;
  if (open === 'obelisk') return createPortal(<aside className="obelisk-dock" data-testid="obelisk-window">{frame('The Obelisk', <ObeliskPanel ob={obelisk} onEntered={() => { setOpen(null); toMap(); }} />)}</aside>, document.body);
  return createPortal(
    <div className="bag-overlay" data-testid={`window-${open}`} onClick={() => setOpen(null)}>
      {open === 'bag' ? frame('Inventory', <Backpack game={game} token={me} run={run} />)
        : frame('Your chest', <Backpack game={game} token={me} run={run} chest={{ move: (i, to) => void move({ action: to === 'chest' ? 'stashPut' : 'stashTake', itemId: i.id }), storeAll: () => void move({ action: 'stashUnworn' }) }} />)}
    </div>, document.body);
}
