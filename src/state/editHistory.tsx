/**
 * APEX 3.0 – undo and redo for editors that only change a draft (maps, figures, stat blocks, looks …). One brush stroke
 * or one dragged slider is one step. Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) work while the editor is open – not in text fields.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

const LIMIT = 60;
const STROKE_MS = 600;

export interface EditHistory { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void; /** Call with the value BEFORE a change. */ track: (before: unknown) => void; clear: () => void }

export function useEditHistory<T>(value: T, apply: (v: T) => void): EditHistory {
  const past = useRef<T[]>([]), future = useRef<T[]>([]), at = useRef(0);
  const [, tick] = useState(0);
  const now = useRef({ value, apply });
  now.current = { value, apply };
  const track = useCallback((before: unknown) => {
    const t = Date.now(), stroke = t - at.current < STROKE_MS && past.current.length > 0;
    at.current = t;
    future.current = [];
    if (!stroke) { past.current.push(before as T); if (past.current.length > LIMIT) past.current.shift(); }
    tick((n) => n + 1);
  }, []);
  const step = useCallback((from: { current: T[] }, to: { current: T[] }) => {
    if (!from.current.length) return;
    const v = from.current.pop() as T;
    to.current.push(now.current.value);
    at.current = 0;
    now.current.apply(v);
    tick((n) => n + 1);
  }, []);
  const undo = useCallback(() => step(past, future), [step]);
  const redo = useCallback(() => step(future, past), [step]);
  const clear = useCallback(() => { past.current = []; future.current = []; tick((n) => n + 1); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'radio'].includes((el as HTMLInputElement).type)))) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey && past.current.length) { e.preventDefault(); undo(); }
      else if ((k === 'y' || (k === 'z' && e.shiftKey)) && future.current.length) { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [undo, redo]);
  return { canUndo: past.current.length > 0, canRedo: future.current.length > 0, undo, redo, track, clear };
}

export function HistoryButtons({ history: h, disabled }: { history: EditHistory; disabled?: boolean }) {
  return (
    <span className="history-buttons" role="group" aria-label="Undo and redo">
      <button type="button" className="btn btn-ghost" disabled={disabled || !h.canUndo} onClick={h.undo} title="Undo (Ctrl+Z)" data-testid="edit-undo">↶ Undo</button>
      <button type="button" className="btn btn-ghost" disabled={disabled || !h.canRedo} onClick={h.redo} title="Redo (Ctrl+Shift+Z)" data-testid="edit-redo">↷ Redo</button>
    </span>
  );
}
