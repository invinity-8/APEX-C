/**
 * Battle screen (APEX 4.0) for players and the GM: the map has the whole middle; the controls stand at the edge the player
 * chose (bottom, top, left or right). Players open the log and “more” as small windows with buttons on the bar; the GM keeps
 * a drawer with tools.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type DockSide = 'bottom' | 'top' | 'left' | 'right';
export type Pop = 'more' | 'log';
const Drawer = createContext<{ open: boolean; set: (v: boolean) => void; pop: Pop; show: (p: Pop) => void; dock: DockSide; setDock: (d: DockSide) => void; /** the player's screen: log and side can be chosen */ windows: boolean }>({ windows: false, open: false, set: () => undefined, pop: 'more', show: () => undefined, dock: 'bottom', setDock: () => undefined });
export const useDrawer = () => useContext(Drawer);
/** Opens the window while something in it wants attention, and closes it again if it was opened for that. */
export function useDrawerFor(wanted: boolean) {
  const { set } = useDrawer(), [mine, setMine] = useState(false);
  useEffect(() => { if (wanted) { set(true); setMine(true); } else if (mine) { set(false); setMine(false); } }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
}
const SIDES: Array<[DockSide, string, string]> = [['left', '◧', 'Controls on the left'], ['bottom', '⬓', 'Controls at the bottom'], ['top', '⬒', 'Controls at the top'], ['right', '◨', 'Controls on the right']];
/** Where the controls stand – the same signs as in the scene editor. */
export function DockButtons() {
  const { dock, setDock } = useDrawer();
  return <span className="dock-buttons" role="group" aria-label="Where the controls stand">{SIDES.map(([id, icon, label]) => <button key={id} type="button" aria-pressed={dock === id} title={label} aria-label={label} onClick={() => setDock(id)} data-testid={`dock-${id}`}>{icon}</button>)}</span>;
}
export function BattleLayout({ top, map, dock: content, floors, corner, label = 'Battle', alert, windows = false }: { /** APEX 3.7 – floors of the houses */ floors?: ReactNode; /** small controls in the upper left corner of the map */ corner?: ReactNode; top?: ReactNode; map: ReactNode; dock: (bar: HTMLElement | null) => ReactNode; label?: string; /** something in the drawer waits for an answer */ alert?: number; /** APEX 4.0 – players: no drawer; windows opened by buttons on the bar */ windows?: boolean }) {
  const [bar, setBar] = useState<HTMLElement | null>(null), [open, setOpen] = useState(false), [pop, setPop] = useState<Pop>('more');
  const [side, setSide] = useState<DockSide>(() => { try { const d = localStorage.getItem('apex.battle.dock'); return d === 'left' || d === 'right' || d === 'top' ? d : 'bottom'; } catch { return 'bottom'; } });
  const setDock = (d: DockSide) => { setSide(d); try { localStorage.setItem('apex.battle.dock', d); } catch { /* private mode */ } };
  const set = (v: boolean) => { setOpen(v); if (v) setPop('more'); }, show = (p: Pop) => { setOpen(!(open && pop === p)); setPop(p); };
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open]);
  const dock = windows ? side : 'bottom';
  return (
    <Drawer.Provider value={{ open, set, pop, show, dock, setDock, windows }}>
      <div className="battle-layout" aria-label={label} data-dock={dock} data-testid="battle-layout">
        <div className="battle-map">
          {map}
          <div className="battle-corner">{corner}{floors}</div>
          <div className="battle-overlay-top">{top}</div>
          <aside className={`${windows ? 'battle-pop' : 'battle-drawer'}${open ? ' is-open' : ''}`} data-pop={pop} aria-label={windows ? (pop === 'log' ? 'Combat log' : 'More actions') : 'Details'} aria-hidden={!open} inert={!open}>{windows && <header><b>{pop === 'log' ? 'Combat log' : 'More actions'}</b><button type="button" aria-label="Close" onClick={() => setOpen(false)}>✕</button></header>}{content(bar)}</aside>
          {!windows && <button type="button" className="battle-drawer-tab" aria-expanded={open} onClick={() => set(!open)} title={open ? 'Close (Esc)' : 'Actions, log and tools'} data-testid="drawer-tab">{open ? '›' : '‹'}{!open && alert ? <b>{alert}</b> : null}</button>}
        </div>
        <div className="battle-bar" ref={setBar} data-testid="battle-hotbar-slot" />
      </div>
    </Drawer.Provider>
  );
}
