/** APEX 3.8 – whose eyes the GM looks through, and whether the creatures act by themselves: small, on the map. */
import type { SceneSnapshot } from '../server/sceneRuntime';

export function VisionChip({ snapshot, view, setView, selected, busy, act, aiOn }: { snapshot: SceneSnapshot; view: string; setView: (v: string) => void; selected: { kind: 'pc' | 'npc'; id: string } | null; busy: boolean; act: (input: Record<string, unknown>) => void; aiOn?: boolean }) {
  const mine = selected ? (selected.kind === 'pc' ? `pc-${selected.id}` : selected.id) : null, name = (id: string) => (snapshot.figures ?? []).find((f) => (f.kind === 'pc' ? `pc-${f.tokenId}` : f.id) === id)?.name ?? 'one figure';
  const others = [...new Set([...(mine ? [mine] : []), ...(['all', 'party', 'enemies'].includes(view) ? [] : [view])])];
  return <div className="vision-chip">
    <select aria-label="Vision" value={view} onChange={(e) => setView(e.target.value)} data-testid="vision"><option value="all">👁 Everything</option><option value="party">👁 The party's eyes</option><option value="enemies">👁 The enemies' eyes</option>{others.map((o) => <option key={o} value={o}>👁 {name(o)}</option>)}</select>
    <button type="button" aria-pressed={!!aiOn} disabled={busy} onClick={() => act({ action: 'ai', on: !aiOn })} title="Creatures move, attack, cast and end their turns by themselves" data-testid="ai-toggle">🤖 {aiOn ? 'Auto' : 'By hand'}</button>
  </div>;
}
