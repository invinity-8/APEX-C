/** APEX 4.1 – “there is no action left” is not a message: the empty sign in the bar blinks. */
export type Spent = 'action' | 'bonus' | 'reaction' | 'interact' | 'move';
export const BLINK = 'apex-blink';
export const blink = (kind: Spent) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<Spent>(BLINK, { detail: kind })); };
/** What a refusal of the server is about, when it is only that something is used up. */
export function spentBy(text: string | undefined): Spent | null {
  const t = text ?? ''; if (!/used|spent|left|already/i.test(t)) return null;
  return /quick interaction/i.test(t) ? 'interact' : /bonus action/i.test(t) && /used|spent|already/i.test(t) ? 'bonus' : /reaction/i.test(t) && /used|spent|already/i.test(t) ? 'reaction' : /movement left|no movement/i.test(t) ? 'move' : /\baction\b|attacks? (of|with) this|all attacks/i.test(t) && /used|spent|already/i.test(t) ? 'action' : null;
}
