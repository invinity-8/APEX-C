/**
 * APEX 3.3 – a tool panel of the scene editor that can be docked (left, right, bottom), folded to its title or pulled
 * off and dragged anywhere over the map. Where it was is remembered per device.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';

export type Dock = 'left' | 'right' | 'bottom' | 'free';
interface Place { dock: Dock; x: number; y: number; w: number; h: number; folded: boolean }
const KEY = 'apex.editor.panels2';
const all = (): Record<string, Partial<Place>> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Partial<Place>>; } catch { return {}; } };
const store = (id: string, p: Place) => { try { localStorage.setItem(KEY, JSON.stringify({ ...all(), [id]: p })); } catch { /* private mode */ } };

export function MovablePanel({ id, title, start, children, extra, head }: { /** rows under the title that never scroll away */ head?: ReactNode; id: string; title: ReactNode; start: Partial<Place>; children: ReactNode; extra?: ReactNode }) {
  const [p, setP] = useState<Place>(() => ({ dock: 'right', x: 24, y: 64, w: 340, h: 260, folded: false, ...start, ...all()[id] }));
  const set = (patch: Partial<Place>) => setP((o) => { const n = { ...o, ...patch }; store(id, n); return n; });
  const box = useRef<HTMLElement>(null), grab = useRef<{ dx: number; dy: number } | null>(null), pull = useRef<{ y: number; x: number; h: number; w: number } | null>(null);
  // a panel must never be lost outside the window
  useEffect(() => { const fit = () => setP((o) => (o.dock === 'free' ? { ...o, x: Math.max(0, Math.min(o.x, window.innerWidth - 120)), y: Math.max(0, Math.min(o.y, window.innerHeight - 48)) } : o)); fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit); }, []);
  const free = p.dock === 'free';
  return (
    <section ref={box} className={`editor-panel dock-${p.dock}${p.folded ? ' is-folded' : ''}`} aria-label={typeof title === 'string' ? title : id} data-testid={`panel-${id}`}
      style={free ? { left: p.x, top: p.y, width: p.w, height: p.folded ? undefined : p.h } : p.dock === 'bottom' ? { height: p.folded ? undefined : p.h } : p.folded ? undefined : { width: p.w }}>
      {(p.dock === 'left' || p.dock === 'right') && !p.folded && <div className={`editor-panel-side is-${p.dock}`} role="separator" aria-orientation="vertical" aria-label="Width of the panel" title="Drag to make the panel wider or narrower" tabIndex={0}
        onKeyDown={(e) => { const d = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0; if (d) set({ w: Math.max(260, Math.min(window.innerWidth * 0.7, p.w + d * 24 * (p.dock === 'right' ? 1 : -1))) }); }}
        onPointerDown={(e) => { pull.current = { x: e.clientX, y: 0, w: p.w, h: 0 }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (pull.current) set({ w: Math.max(260, Math.min(window.innerWidth * 0.7, pull.current.w + (pull.current.x - e.clientX) * (p.dock === 'right' ? 1 : -1))) }); }} onPointerUp={() => { pull.current = null; }} data-testid="panel-width" />}
      {p.dock === 'bottom' && !p.folded && <div className="editor-panel-grip" role="separator" aria-orientation="horizontal" aria-label="Height of the panel" title="Drag to make the panel higher or lower"
        onPointerDown={(e) => { pull.current = { y: e.clientY, x: 0, h: p.h, w: 0 }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (pull.current) set({ h: Math.max(120, Math.min(window.innerHeight * 0.6, pull.current.h + pull.current.y - e.clientY)) }); }} onPointerUp={() => { pull.current = null; }} />}
      <header className="editor-panel-head"
        onPointerDown={(e) => { if (!free || (e.target as HTMLElement).closest('button,input,select')) return; grab.current = { dx: e.clientX - p.x, dy: e.clientY - p.y }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (grab.current) set({ x: Math.max(0, Math.min(window.innerWidth - 80, e.clientX - grab.current.dx)), y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - grab.current.dy)) }); }}
        onPointerUp={() => { grab.current = null; }} onDoubleClick={() => set({ folded: !p.folded })}>
        <button type="button" className="editor-panel-fold" aria-expanded={!p.folded} aria-label={p.folded ? 'Unfold' : 'Fold'} onClick={() => set({ folded: !p.folded })}>{p.folded ? '▸' : '▾'}</button>
        <strong>{title}</strong>{!p.folded && extra}
        <span className="editor-panel-dock" role="group" aria-label="Where this panel sits">
          {(['left', 'bottom', 'right', 'free'] as const).map((d) => <button key={d} type="button" aria-pressed={p.dock === d} title={{ left: 'Dock left', bottom: 'Dock below the map', right: 'Dock right', free: 'Float: drag it anywhere by its title' }[d]} onClick={() => { const r = box.current?.getBoundingClientRect(); set({ dock: d, folded: false, ...(d === 'free' && r ? { x: Math.min(r.left + 20, window.innerWidth - 380), y: Math.max(60, Math.min(r.top - 20, window.innerHeight - 340)), w: 380, h: 320 } : {}), ...(d === 'bottom' ? { h: Math.max(200, Math.min(p.h, 340)) } : {}) }); }}>{{ left: '◧', bottom: '⬓', right: '◨', free: '❐' }[d]}</button>)}
        </span>
      </header>
      {!p.folded && head && <div className="editor-panel-tools">{head}</div>}
      {!p.folded && <div className="editor-panel-body">{children}</div>}
      {free && !p.folded && <span className="editor-panel-corner" aria-hidden onPointerDown={(e) => { pull.current = { x: e.clientX, y: e.clientY, w: p.w, h: p.h }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (pull.current) set({ w: Math.max(240, pull.current.w + e.clientX - pull.current.x), h: Math.max(140, pull.current.h + e.clientY - pull.current.y) }); }} onPointerUp={() => { pull.current = null; }} />}
    </section>
  );
}
