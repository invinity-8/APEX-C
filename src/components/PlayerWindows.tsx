/**
 * APEX 3.4 – windows over the game for players: the backpack (key C), the chest of camp and hideout, and the Obelisk at
 * the edge of the map, so the figure behind it stays in sight. X switches the weapon set, Escape closes.
 */
import { play } from '../audio/sound';
import { isKey } from '../state/prefs';
import { CraftTable } from './items/CraftTable';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Command } from '../game/commands';
import type { TokenView } from '../game/visibility';
import type { DispatchResult, GameApi } from '../state/gameApi';
import { equipmentOf } from '../game/equipment';
import { Backpack } from './Backpack';
import { ObeliskPanel, type ObeliskHook } from './Obelisk';

export type PlayerWindow = 'bag' | 'chest' | 'shop' | 'obelisk' | 'runes' | null;
const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)); };

export function PlayerWindows({ atStall = false, shop, game, me, run, open, setOpen, obelisk, toMap }: { /** APEX 4.8 – in the hideouts one trades at the stall and reaches into the chest beside it, not out of the pack */ atStall?: boolean; /** APEX 4.4 – whose stall was clicked */ shop?: string; game: GameApi; me: TokenView; run: (c: Command) => Promise<DispatchResult>; open: PlayerWindow; setOpen: (w: PlayerWindow) => void; obelisk: ObeliskHook; toMap: () => void }) {
  // one listener for good: re-adding it on every render loses keys that another listener re-renders on (Escape)
  const onKey = useRef<(e: KeyboardEvent) => void>(() => undefined);
  onKey.current = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'escape' && open) { setOpen(null); return; }
      // not while another dialog (a prompt, a found item) wants an answer
      if (document.querySelector('[aria-modal="true"]:not([data-player-window])')) return;
      // APEX 3.9 – on a battle map without initiative C sneaks (PlayerScene); I always opens the pack
      if (isKey(e, 'bag') || (isKey(e, 'sneak') && (open || !document.querySelector('[data-sneak-key]')))) setOpen(open === 'bag' ? null : 'bag');
      if (isKey(e, 'weapons')) void run({ type: 'setWeaponSet', tokenId: me.id, set: equipmentOf({ equipment: me.details?.equipment }).activeSet === 1 ? 2 : 1 });
  };
  useEffect(() => { const key = (e: KeyboardEvent) => onKey.current(e); window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  const before = useRef<PlayerWindow>(null); useEffect(() => { const was = before.current; before.current = open; if (open && open !== was) play(open === 'chest' ? 'lid' : open === 'shop' ? 'coins' : open === 'runes' ? 'arcane' : open === 'bag' ? 'equip' : 'obelisk'); }, [open]);
  if (!open) return null;
  const frame = (label: string, body: ReactNode) => <div className="panel p-3" role="dialog" aria-modal="true" data-player-window aria-label={label} onClick={(e) => e.stopPropagation()}>
    <div className="mb-2 flex items-center justify-between"><b className="font-display text-gold-300">{label}</b><button type="button" className="btn btn-ghost px-2 py-0.5" aria-label={`Close ${label}`} onClick={() => setOpen(null)}>✕ Esc</button></div>
    {body}</div>;
  if (open === 'obelisk') return createPortal(<aside className="obelisk-dock" data-testid="obelisk-window">{frame('The Obelisk', <ObeliskPanel ob={obelisk} trial={game.view.trial} onEntered={() => { setOpen(null); toMap(); }} />)}</aside>, document.body);
  if (open === 'runes') return createPortal(<div className="bag-overlay" role="dialog" aria-modal="true" data-player-window aria-label="Rune table" data-testid="window-runes" onClick={() => setOpen(null)}><div onClick={(e) => e.stopPropagation()}>{me.details && <CraftTable friends={game.view.friends} token={{ id: me.id, currency: me.details.currency, inventory: me.details.inventory, craft: me.details.craft }} run={run} onClose={() => setOpen(null)} />}</div></div>, document.body);
  const here = atStall && open !== 'shop' ? null : (open === 'shop' ? game.view.merchants?.find((m) => m.id === shop) : null) ?? game.view.merchant ?? null;
  return createPortal(
    <div className="bag-overlay" data-testid={`window-${open}`} onClick={() => setOpen(null)}>
      {frame(open === 'bag' ? 'Inventory' : open === 'shop' ? 'The merchant' : 'Inventory and chest', <Backpack key={`${open}${shop ?? ''}`} game={game} token={me} run={run} atHome={!!obelisk.status?.downtime && (!atStall || open === 'chest')} merchant={here} merchants={atStall ? (here ? [here] : []) : game.view.merchants} open={open === 'bag' ? null : open} />)}
    </div>, document.body);
}
