/** APEX 3.8 – a creature's class and level in the Enemy Library: what it is, how strong, and what it can do. */
import type { StatBlock } from '../game/bestiary';
import { CLASS_DEFS, NPC_CLASSES, classedId, type NpcClass } from '../game/npcClasses';
import { NPC_SPELLS, npcSpell } from '../game/npcSpells';

export const RANKS: Array<[string, string, string]> = [['p', 'Follower', 'a little below the party'], ['l', 'Leader', 'the party’s level'], ['b', 'Boss', 'above the party, more hit points']];
/** Creatures with hands and a mind (or at least a memory of one). */
export const mayHaveClass = (b: StatBlock) => /humanoid|undead|giant|fey|fiend|celestial|elf|orc|goblin/i.test(b.type) && !/swarm|beast/i.test(b.type);

export function ClassPicker({ id, onPick, party }: { id: string; onPick: (id: string) => void; party: number }) {
  const c = classedId(id), base = c?.base ?? id, rank = c ? String(c.level) : 'p', go = (cls: NpcClass, r: string) => onPick(`${base}--${cls}-${r}`);
  return (
    <div className="class-picker" data-testid="class-picker">
      <div role="radiogroup" aria-label="Class">
        <button type="button" role="radio" aria-checked={!c} onClick={() => onPick(base)} title="As in the book: a foot soldier without special abilities">No class</button>
        {NPC_CLASSES.map((k) => <button key={k} type="button" role="radio" aria-checked={c?.cls === k} title={CLASS_DEFS[k].text} onClick={() => go(k, rank)}><i aria-hidden>{CLASS_DEFS[k].icon}</i>{k}</button>)}
      </div>
      {c && <div role="radiogroup" aria-label="Level">
        {RANKS.map(([k, l, t]) => <button key={k} type="button" role="radio" aria-checked={rank === k} title={t} onClick={() => go(c.cls, k)}>{l}</button>)}
        <label>or level <input type="number" min={1} max={20} value={typeof c.level === 'number' ? c.level : ''} placeholder="–" aria-label="Fixed level" onChange={(e) => go(c.cls, String(Math.max(1, Math.min(20, Number(e.target.value) || 1))))} /></label>
        <small>Party level {party}: followers, leaders and bosses grow with it. On the map a creature keeps the level it came with.</small>
      </div>}
    </div>
  );
}

/** In the editor: the class of the campaign's own creature, and which spells it knows. */
export function TalentFields({ b, set }: { b: StatBlock; set: (p: Partial<StatBlock>) => void }) {
  const t = b.talent, top = t?.slots.length ?? 0, known = t?.spells ?? [];
  const make = (cls: string, level: number, spells?: string[]) => set({ talent: cls ? ({ ...(t ?? {}), cls, level, spells: spells ?? [], slots: t?.slots ?? [] } as StatBlock['talent']) : undefined });
  return (
    <fieldset className="space-y-1" data-testid="talent-fields"><legend className="text-marble-300">Class (features, spell slots and spells; the numbers above stay yours)</legend>
      <span className="flex flex-wrap items-center gap-2">
        <select className="rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-sm" aria-label="Class" value={t?.cls ?? ''} onChange={(e) => make(e.target.value, t?.level ?? 3)}><option value="">none</option>{NPC_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        {t && <label className="flex items-center gap-1">Level <input type="number" min={1} max={20} className="w-16 rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-sm" value={t.level} onChange={(e) => make(t.cls, Math.max(1, Math.min(20, Number(e.target.value) || 1)))} /></label>}
      </span>
      {t && known.length > 0 && <div className="flex flex-wrap gap-1">{NPC_SPELLS.filter((s) => s.level <= Math.max(top, ...known.map((k) => npcSpell(k)?.level ?? 0))).map((s) => { const on = known.includes(s.id); return <button key={s.id} type="button" aria-pressed={on} className={`rounded-full border px-2 py-0.5 ${on ? 'border-gold-400 bg-gold-500/20 text-gold-100' : 'border-ink-600 text-marble-400'}`} onClick={() => make(t.cls, t.level, on ? known.filter((x) => x !== s.id) : [...known, s.id])}>{s.name}{s.level ? ` ${s.level}` : ''}</button>; })}</div>}
      {t && !known.length && <p className="text-marble-500">Spells of a caster appear here once it is saved (a new class or level starts with the usual ones).</p>}
    </fieldset>
  );
}
