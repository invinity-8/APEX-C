/**
 * APEX 3.7 – the third step of building a scene: who is there. The red flags on the map are listed first; a click on a
 * flag and a click on a group settles it. What fits the land and what happens here is recommended.
 */
import { useState } from 'react';
import type { MapNode } from '../campaign/maps';
import { findBlock, type StatBlock } from '../game/bestiary';
import { groupXp, type EnemyGroup } from '../game/groups';

export interface WhoShelfProps {
  groups: EnemyGroup[]; blocks: StatBlock[]; recommended: string[]; flags: MapNode[]; selected: string | null; select: (id: string | null) => void;
  chosen: string; choose: (id: string) => void; appoint: (group: string, flag: string | null) => void; remove: (id: string) => void;
  howMany: number; setHowMany: (n: number) => void; compose: () => void; composeCount: number; setComposeCount: (n: number) => void; where: string | null; busy: boolean;
}
export function WhoShelf(p: WhoShelfProps) {
  const [q, setQ] = useState(''), term = q.trim().toLowerCase(), members = (g: EnemyGroup) => g.members.map((m) => `${m.count > 1 ? `${m.count}× ` : ''}${findBlock(p.blocks, m.templateId)?.name ?? m.templateId}`).join(', ');
  const flag = p.selected ?? (p.flags.length === 1 ? p.flags[0].id : null), at = p.flags.find((f) => f.id === flag);
  const take = (id: string) => { p.choose(id); if (flag || !p.flags.length) p.appoint(id, flag); };
  const card = (g: EnemyGroup) => <button key={g.id} type="button" role="radio" aria-checked={at ? at.group === g.id : p.chosen === g.id} disabled={p.busy} draggable onDragStart={(e) => { e.dataTransfer.setData('text/apex-group', g.id); e.dataTransfer.effectAllowed = 'copy'; p.choose(g.id); }} onClick={() => take(g.id)} className="group-card" title={g.note} data-testid="group-card"><span className="group-icon" style={{ background: g.color }} aria-hidden>{g.icon}</span><span className="min-w-0"><b>{g.name}{g.source === 'custom' ? ' ✦' : ''}</b><small>{members(g)} · {groupXp(g, p.blocks)} XP</small></span></button>;
  const best = p.recommended.map((id) => p.groups.find((g) => g.id === id)).filter((g): g is EnemyGroup => !!g), rest = p.groups.filter((g) => (term ? `${g.name} ${members(g)}`.toLowerCase().includes(term) : !best.includes(g))), creatures = p.blocks.filter((b) => !/--[a-z]+-[lb]$/.test(b.id)).filter((b) => `${b.name} ${b.type} ${b.cr}`.toLowerCase().includes(term));
  return (
    <div className="shelf-page" data-testid="group-picker">
      <div className="flag-row" role="group" aria-label="Foes on this map">
        {p.flags.map((f, i) => <span key={f.id} className="flag-chip" data-on={flag === f.id}><button type="button" aria-pressed={flag === f.id} onClick={() => p.select(p.selected === f.id ? null : f.id)}><i aria-hidden>🚩</i> {i + 1} · {f.label}{f.up ? ` (floor ${f.up})` : ''}</button><button type="button" aria-label={`Remove ${f.label}`} onClick={() => p.remove(f.id)}>✕</button></span>)}
        {!p.flags.length && <span className="text-sm text-marble-400">Nobody is here yet. A click on a group plants the first flag.</span>}
        {p.flags.length > 0 && <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.busy} onClick={() => p.appoint(best[p.flags.length % Math.max(1, best.length)]?.id ?? p.chosen, null)} data-testid="flag-more">+ Another flag</button>}
        <span className="flex-1" />
        <label className="editor-check">Groups · {p.composeCount} <input type="range" min={1} max={4} value={p.composeCount} onChange={(e) => p.setComposeCount(Number(e.target.value))} /></label>
        <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.busy} onClick={p.compose} data-testid="compose-groups">🎲 Choose for me</button>
      </div>
      {best.length > 0 && !term && <section className="tile-group" data-testid="recommended"><h4>★ Recommended{p.where ? ` for “${p.where}”` : ' for this land'}{at ? <small> – who stands at flag {p.flags.indexOf(at) + 1}?</small> : null}</h4><div className="card-row" role="radiogroup" aria-label="Recommended groups">{best.map(card)}</div></section>}
      <div className="shelf-options"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search creatures and groups…" aria-label="Search creatures and groups" /><label className="editor-check">Single creatures · {p.howMany} <input type="range" min={1} max={12} value={p.howMany} onChange={(e) => p.setHowMany(Number(e.target.value))} /></label></div>
      <section className="tile-group"><h4>{term ? 'Groups' : 'All other groups'}</h4><div className="card-row" role="radiogroup" aria-label="Enemy groups">{rest.map(card)}</div></section>
      <section className="tile-group"><h4>Single creatures</h4><div className="card-row">{creatures.slice(0, term ? 80 : 40).map((b) => <button key={b.id} type="button" role="radio" aria-checked={p.chosen === `one-${b.id}`} disabled={p.busy} className="theme-card" onClick={() => take(`one-${b.id}`)}><b>{b.name}</b><small>CR {b.cr} · {b.type}</small></button>)}</div></section>
    </div>
  );
}
