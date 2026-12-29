/** APEX 3.7 – the rules library in the browser: every part is asked for once and kept until the page is closed. */
import { useEffect, useState } from 'react';
import type { ClassBook, CustomRule, RuleMonster, RuleRef, RulesCore, RuleSpell, RuleSpellFull, RuleThing } from '../game/rules5e';
import { api } from './api';

const kept = new Map<string, Promise<unknown>>(), listeners = new Set<() => void>();
function once<T>(query: Record<string, string>): Promise<T> {
  const key = JSON.stringify(query); let p = kept.get(key) as Promise<T> | undefined;
  if (!p) { p = api.rules<T>(query); kept.set(key, p); p.catch(() => kept.delete(key)); }
  return p;
}
export const rules = {
  core: () => once<RulesCore>({ part: 'core' }),
  classBook: (slug: string) => once<ClassBook>({ part: 'class', slug }),
  spells: () => once<{ spells: RuleSpell[] }>({ part: 'spells' }).then((r) => r.spells),
  /** Full texts of some spells. */
  spellTexts: async (slugs: string[]): Promise<RuleSpellFull[]> => { const out: RuleSpellFull[] = []; for (let i = 0; i < slugs.length; i += 50) out.push(...(await once<{ spells: RuleSpellFull[] }>({ part: 'spell', slugs: slugs.slice(i, i + 50).join(',') })).spells); return out; },
  monsters: () => once<{ monsters: RuleMonster[] }>({ part: 'monsters' }).then((r) => r.monsters),
  things: () => once<{ gear: RuleThing[]; magic: RuleThing[]; reference: RuleRef[] }>({ part: 'things' }),
  detail: (kind: string, slug: string) => once<{ entry: Record<string, unknown> }>({ part: 'detail', kind, slug }).then((r) => r.entry),
  search: (q: string) => once<{ results: Array<{ kind: string; slug: string; name: string; excerpt: string }> }>({ part: 'search', q: q.toLowerCase() }).then((r) => r.results),
  save: async (id: string | null, entry: unknown) => { const r = await api.rulesWrite<{ entry: CustomRule }>({ action: 'save', ...(id ? { id } : {}), entry }); forgetOwn(); return r.entry; },
  remove: async (id: string) => { await api.rulesWrite({ action: 'delete', id }); forgetOwn(); },
};
/** Own entries changed: the core is asked for again. */
function forgetOwn() { kept.delete(JSON.stringify({ part: 'core' })); for (const l of listeners) l(); }
/** Loads something of the library; `error` says why not. */
export function useRules<T>(load: () => Promise<T>, deps: unknown[]): { value: T | null; error: string } {
  const [s, set] = useState<{ value: T | null; error: string }>({ value: null, error: '' }), [n, again] = useState(0);
  useEffect(() => { const l = () => again((x) => x + 1); listeners.add(l); return () => void listeners.delete(l); }, []);
  useEffect(() => { let live = true; load().then((value) => live && set({ value, error: '' }), (e) => live && set({ value: null, error: e instanceof Error ? e.message : String(e) })); return () => { live = false; }; }, [...deps, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}
