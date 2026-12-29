/**
 * Battle screen (APEX 3.8) for players and the GM: the map has the whole middle, one low bar of controls stands under
 * it, and everything that is needed now and then – spellbook, target menu, log, GM tools – slides in from the right
 * edge of the map when it is called for and goes away again.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const Drawer = createContext<{ open: boolean; set: (v: boolean) => void }>({ open: false, set: () => undefined });
export const useDrawer = () => useContext(Drawer);
/** Opens the drawer while something in it wants attention, and closes it again if it was opened for that. */
export function useDrawerFor(wanted: boolean) {
  const { set } = useDrawer(), [mine, setMine] = useState(false);
  useEffect(() => { if (wanted) { set(true); setMine(true); } else if (mine) { set(false); setMine(false); } }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
}
export function BattleLayout({ top, map, dock, floors, corner, label = 'Battle', alert }: { /** APEX 3.7 – floors of the houses */ floors?: ReactNode; /** small controls in the upper left corner of the map */ corner?: ReactNode; top?: ReactNode; map: ReactNode; dock: (bar: HTMLElement | null) => ReactNode; label?: string; /** something in the drawer waits for an answer */ alert?: number }) {
  const [bar, setBar] = useState<HTMLElement | null>(null), [open, set] = useState(false);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') set(false); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open]);
  return (
    <Drawer.Provider value={{ open, set }}>
      <div className="battle-layout" aria-label={label} data-testid="battle-layout">
        <div className="battle-map">
          {map}
          <div className="battle-corner">{corner}{floors}</div>
          <div className="battle-overlay-top">{top}</div>
          <aside className={`battle-drawer${open ? ' is-open' : ''}`} aria-label="Details" aria-hidden={!open} inert={!open}>{dock(bar)}</aside>
          <button type="button" className="battle-drawer-tab" aria-expanded={open} onClick={() => set(!open)} title={open ? 'Close (Esc)' : 'Actions, log and tools'} data-testid="drawer-tab">{open ? '›' : '‹'}{!open && alert ? <b>{alert}</b> : null}</button>
        </div>
        <div className="battle-bar" ref={setBar} data-testid="battle-hotbar-slot" />
      </div>
    </Drawer.Provider>
  );
}
