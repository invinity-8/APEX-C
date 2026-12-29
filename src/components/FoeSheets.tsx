/** APEX 4.0 – GM: what the creatures on this map can do. One tab per kind, with who of them still stands. */
import { useEffect, useState } from 'react';
import { statBlock } from '../game/bestiary';
import type { SceneEnemy } from '../game/sceneCombat';
import type { GameState } from '../game/types';
import { StatBlockView } from './EnemyLibrary';

export function FoeSheets({ state, enemies, selected, startOpen }: { state: GameState; enemies: SceneEnemy[]; /** the figure clicked on the map */ selected?: string | null; /** a trial is being watched */ startOpen?: boolean }) {
  const [open, setOpen] = useState(!!startOpen), [pick, setPick] = useState<string | null>(null);
  const kinds = [...new Map(enemies.map((e) => [e.templateId, e])).keys()], chosen = enemies.find((e) => e.id === selected)?.templateId, now = pick && kinds.includes(pick) ? pick : kinds[0];
  useEffect(() => { if (chosen) setPick(chosen); }, [chosen, selected]);
  if (!kinds.length) return null; const b = now ? statBlock(state, now) : undefined, mine = enemies.filter((e) => e.templateId === now);
  return <div className="foe-sheets" data-testid="foe-sheets">
    <button type="button" className="foe-tab" aria-expanded={open} onClick={() => setOpen(!open)} title="Stat blocks of everybody on this map">📜 {open ? 'Close' : 'What can they do?'}</button>
    {open && <section aria-label="Stat blocks">
      <nav>{kinds.map((k) => { const e = enemies.find((x) => x.templateId === k)!, n = enemies.filter((x) => x.templateId === k).length; return <button key={k} type="button" aria-pressed={k === now} onClick={() => setPick(k)}>{statBlock(state, k)?.name ?? e.name.replace(/ \d+$/, '')}{n > 1 ? ` ×${n}` : ''}</button>; })}</nav>
      <ul>{mine.map((e) => <li key={e.id} data-out={e.defeated || undefined}><b>{e.name}</b><i><i style={{ width: `${Math.max(0, Math.min(100, (e.hp / Math.max(1, e.maxHp)) * 100))}%` }} /></i><span>{e.defeated ? 'out' : `${e.hp}/${e.maxHp} HP`}</span></li>)}</ul>
      {b ? <StatBlockView b={b} /> : <p>No stat block.</p>}
    </section>}
  </div>;
}
