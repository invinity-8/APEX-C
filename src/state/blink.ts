/** APEX 4.1 – “there is no action left” is not a message: the empty sign in the bar blinks. */
export type Spent = 'action' | 'bonus' | 'reaction' | 'interact' | 'move';
export const BLINK = 'apex-blink';
export const blink = (kind: Spent) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<Spent>(BLINK, { detail: kind })); };
/** What a refusal of the server is about, when it is only that something is used up. */
export function spentBy(text: string | undefined): Spent | null {
  const t = text ?? ''; if (!/used|spent|left|already/i.test(t)) return null;
  return /quick interaction/i.test(t) ? 'interact' : /bonus action/i.test(t) && /used|spent|already/i.test(t) ? 'bonus' : /reaction/i.test(t) && /used|spent|already/i.test(t) ? 'reaction' : /movement left|no movement/i.test(t) ? 'move' : /\baction\b|attacks? (of|with) this|all attacks/i.test(t) && /used|spent|already/i.test(t) ? 'action' : null;
}
/** APEX 4.8 – what a refusal is about: something used up, too little movement, or somebody else’s turn. */
export const missing = (text: string): Spent | 'turn' | null => spentBy(text) ?? (/not (your|their|his|her|its) turn|wait for your turn|isn.t your turn/i.test(text) ? 'turn' : /ft of movement left|not enough movement|cannot be reached (this turn|with the movement)/i.test(text) ? 'move' : null);
const WHERE = { turn: '.initiative-bar li[aria-current=true]', move: '[data-called-by=move]' } as const;
/** The sign of it on the screen calls for a moment. */
export function call(what: keyof typeof WHERE): void {
  if (typeof document === 'undefined') return;
  for (const el of document.querySelectorAll(WHERE[what])) { el.classList.remove('is-called'); void (el as HTMLElement).offsetWidth; el.classList.add('is-called'); setTimeout(() => el.classList.remove('is-called'), 1400); }
}
