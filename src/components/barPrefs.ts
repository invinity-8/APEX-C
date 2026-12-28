/** APEX 3.2 – how a player's action bar looks and which own buttons it has (kept on this device). */
import { useEffect, useState } from 'react';

export interface BarPrefs { rows: 0 | 1 | 2 | 3; size: 's' | 'm' | 'l'; labels: boolean; keys: boolean; targets: boolean; again: boolean; side: 'left' | 'center' | 'right' }
export const BAR_DEFAULTS: BarPrefs = { rows: 0, size: 'm', labels: true, keys: true, targets: true, again: true, side: 'center' };
const KEY = 'apex.barPrefs';
const load = (): BarPrefs => { try { return { ...BAR_DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<BarPrefs>) }; } catch { return { ...BAR_DEFAULTS }; } };
export function useBarPrefs(): [BarPrefs, (c: Partial<BarPrefs>) => void] {
  const [p, setP] = useState(load);
  return [p, (c) => setP((was) => { const next = { ...was, ...c }; try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ } return next; })];
}

/** A button somebody made: an attack or spell with its slot, a readied action, or a standard action – with its own name and icon. */
export interface OwnButton { id: string; name: string; icon: string; does: { t: 'attack'; i: number } | { t: 'spell'; id: string; slot: number } | { t: 'act'; id: string } | { t: 'ready'; input: Record<string, unknown> } }
const OWN = (tokenId: string) => `apex.own.${tokenId}`;
export function parseOwn(v: unknown): OwnButton[] {
  return Array.isArray(v) ? (v as OwnButton[]).filter((b) => b && typeof b.id === 'string' && typeof b.name === 'string' && typeof b.icon === 'string' && !!b.does && ['attack', 'spell', 'act', 'ready'].includes(b.does.t)).slice(0, 24) : [];
}
export function useOwnButtons(tokenId: string): [OwnButton[], (f: (l: OwnButton[]) => OwnButton[]) => void] {
  const read = () => { try { return parseOwn(JSON.parse(localStorage.getItem(OWN(tokenId)) ?? '[]')); } catch { return []; } };
  const [l, setL] = useState<OwnButton[]>(read);
  useEffect(() => setL(read()), [tokenId]); // eslint-disable-line react-hooks/exhaustive-deps
  return [l, (f) => setL((was) => { const next = parseOwn(f(was)); try { localStorage.setItem(OWN(tokenId), JSON.stringify(next)); } catch { /* private mode */ } return next; })];
}
