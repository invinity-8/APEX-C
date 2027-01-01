/** APEX 4.8 – a small sign where one has just clicked: a cross that shakes, or a ring that opens. Words only when they are needed. */
const RECENT_MS = 6000;
let last: { x: number; y: number; at: number } | null = null, shown: HTMLElement | null = null;
if (typeof window !== 'undefined') for (const e of ['pointerdown', 'contextmenu'] as const) window.addEventListener(e, (ev) => { last = { x: (ev as MouseEvent).clientX, y: (ev as MouseEvent).clientY, at: Date.now() }; }, { capture: true, passive: true });

/** false: nobody has clicked just now (a key, something automatic) – the caller has to say it another way. */
export function markAt(kind: 'no' | 'yes', words?: string): boolean {
  if (typeof document === 'undefined' || !last || Date.now() - last.at > RECENT_MS) return false;
  shown?.remove(); const el = document.createElement('div'), sign = document.createElement('i'); el.className = `pointer-mark is-${kind}`; el.setAttribute('role', 'status'); el.dataset.testid = 'pointer-mark'; sign.setAttribute('aria-hidden', 'true'); el.append(sign);
  if (words) { const s = document.createElement('span'); s.textContent = words.replace(/\.$/, ''); el.append(s); }
  el.style.left = `${last.x}px`; el.style.top = `${last.y}px`; if (last.x > window.innerWidth - 280) el.classList.add('is-left');
  document.body.append(el); shown = el; setTimeout(() => { el.remove(); if (shown === el) shown = null; }, words ? 1700 + words.length * 30 : 1300); return true;
}
