/**
 * GM battle command on the map (APEX 1.1): vision modes, the selected figure (character, enemy or ally) with its
 * conditions, hit points and rare actions, and open reaction prompts. Attacks and the usual actions of a creature are on
 * its action bar over the map (`NpcBar`, `PlayerCombat`) and only there – every action exists once (APEX 3.1).
 *
 * Click a figure on the map to select it; with "Move" the next hex click moves it. All rules run on the server.
 */
import type { SceneSnapshot } from '../server/sceneRuntime';
import type { SceneEncounter } from '../game/types';
import type { SceneEnemy } from '../game/sceneCombat';
import { CONDITIONS, CONDITION_TEXT, type ConditionId } from '../game/combatEffects';
import { STANDARD_ACTIONS, budgetOf, isActiveActor, npcActor, pcActor } from '../game/sceneActions';
import { bearingArrow, stealthWatch } from '../game/stealth';
import { TEMPER_LABEL, waryText } from '../game/alertness';

export type FigureRef = { kind: 'pc'; id: string } | { kind: 'npc'; id: string };
export type BattleMode = null | 'move' | 'attack';
export const refKey = (r: FigureRef) => (r.kind === 'pc' ? pcActor(r.id) : npcActor(r.id));
export const toSide = (r: FigureRef) => (r.kind === 'pc' ? { kind: 'pc', tokenId: r.id } : { kind: 'npc', id: r.id });

export const VIEW_LABEL: Record<string, string> = { all: 'Full view', party: 'Party sight', enemies: 'Enemy sight' };

interface Props {
  snapshot: SceneSnapshot;
  encounter: SceneEncounter | null;
  enemies: SceneEnemy[];
  view: string;
  setView: (v: string) => void;
  selected: FigureRef | null;
  setSelected: (r: FigureRef | null) => void;
  mode: BattleMode;
  setMode: (m: BattleMode) => void;
  busy: boolean;
  /** POST scene-turn with the scene id added. */
  act: (input: Record<string, unknown>) => void;
  /** APEX 2.7 – the enemy AI runs on this scene. */
  aiOn?: boolean;
  adv: '' | 'adv' | 'dis';
  setAdv: (a: '' | 'adv' | 'dis') => void;
}

export function BattleCommand(p: Props) {
  const { snapshot, encounter, selected } = p;
  const figures = snapshot.figures ?? [];
  const fig = selected ? figures.find((f) => (selected.kind === 'pc' ? f.kind === 'pc' && f.tokenId === selected.id : f.kind === 'enemy' && f.id === selected.id)) : null;
  const npc = selected?.kind === 'npc' ? p.enemies.find((e) => e.id === selected.id) : null;
  const actor = selected ? refKey(selected) : '';
  const isTurn = !!encounter && isActiveActor(encounter, actor);
  const reactions = snapshot.reactions ?? [];
  const viewOpts = ['all', 'party', 'enemies', ...(selected ? [actor.startsWith('pc-') ? actor : selected.id] : [])];
  return (
    <section className="battle-command space-y-2 rounded-lg border border-gold-700/50 bg-ink-950/85 p-2 text-xs" aria-label="Battle command" data-testid="battle-command">
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Vision">
        <span className="text-marble-400">Vision:</span>
        {viewOpts.map((v) => (
          <button key={v} type="button" className="btn btn-ghost px-2 py-0.5" aria-pressed={p.view === v} onClick={() => p.setView(v)} data-testid={`view-${v.startsWith('pc-') || !VIEW_LABEL[v] ? 'figure' : v}`}>
            {VIEW_LABEL[v] ?? `👁 ${fig?.name ?? 'Selected'}`}
          </button>
        ))}
        <span className="ml-2 border-l border-ink-700 pl-2" />
        <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.busy} title="Every character rolls Stealth; opponents notice them only with enough passive Perception" onClick={() => p.act({ action: 'partySneak', on: true })} data-testid="party-sneak">🥷 Party sneak</button>
        <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.busy} onClick={() => p.act({ action: 'partySneak', on: false })}>Stop sneaking</button>
        <span className="ml-2 border-l border-ink-700 pl-2" />
        <button type="button" className={`btn px-2 py-0.5 ${p.aiOn ? 'btn-gold' : 'btn-ghost'}`} aria-pressed={!!p.aiOn} disabled={p.busy} title="Enemy AI: NPCs move, attack and end their turns by themselves (each by its tactic and mood – set per creature in its bar). Off: you steer them." onClick={() => p.act({ action: 'ai', on: !p.aiOn })} data-testid="ai-toggle">🤖 Enemy AI: {p.aiOn ? 'on' : 'off'}</button>
        {!encounter && snapshot.alert && <button type="button" className={`btn px-2 py-0.5 ${snapshot.alert.off ? 'btn-ghost' : 'btn-gold'}`} aria-pressed={!snapshot.alert.off} disabled={p.busy} title="Before the fight: enemies look and listen with every move of the party. By their temper they attack, hide or run – initiative starts by itself. Off: nothing happens until you start initiative." onClick={() => p.act({ action: 'alert', on: !!snapshot.alert!.off })} data-testid="alert-toggle">👂 Enemies notice: {snapshot.alert.off ? 'off' : 'on'}</button>}
        {p.view !== 'all' && <span className="text-marble-500">grey hexes are out of sight{p.view.startsWith('pc-') || !VIEW_LABEL[p.view] ? '' : ' for everyone in this group'}</span>}
      </div>

      <StealthAlerts snapshot={snapshot} busy={p.busy} act={p.act} />
      {!encounter && <Tension snapshot={snapshot} />}

      {!!reactions.length && (
        <ul className="space-y-1" aria-label="Reaction prompts" data-testid="gm-reactions">
          {reactions.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 rounded border border-amber-400/60 bg-amber-500/10 px-2 py-1 text-amber-100">
              <span className="flex-1">{r.kind === 'shield' ? <>🛡 <b>{r.reactor.name}</b> may cast <b>Shield</b> against <b>{r.target.name}</b>'s hit (the player decides; the GM may too).</> : r.kind === 'ready' ? r.to ? <>👣 <b>{r.reactor.name}</b> wants to use the readied move now – allow it?</> : <>⏳ <b>{r.target.name}</b> sets off the readied action of <b>{r.reactor.name}</b>: <b>{r.what}</b>{r.trigger ? ` (${r.trigger})` : ''}{r.reactor.kind === 'pc' ? ' – the player decides; the GM may too' : ''}.</> : <>⚡ <b>{r.reactor.name}</b> may make an opportunity attack against <b>{r.target.name}</b> (reaction).</>}</span>
              {(r.kind !== 'ready' || r.what !== 'a move' || r.to) && <button type="button" className="btn btn-gold px-2 py-0.5" disabled={p.busy} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: true })}>{r.kind === 'ready' ? (r.to ? 'Allow' : 'Do it') : r.kind === 'shield' ? 'Cast Shield' : 'Attack'}</button>}
              <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.busy} onClick={() => p.act({ action: 'reaction', offerId: r.id, accept: false })}>Skip</button>
            </li>
          ))}
        </ul>
      )}

      {!selected || !fig ? (
        <p className="text-marble-400">Click a character, enemy or ally on the map to command it. Click an initiative entry to select that creature.</p>
      ) : (
        <div className="space-y-1.5" data-testid="selected-figure">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-sm text-gold-200">{fig.name}</b>
            <span className="text-marble-400">{selected.kind === 'pc' ? 'character' : fig.side === 'ally' ? 'ally' : 'enemy'}{npc ? ` · AC ${npc.ac} · HP ${npc.hp}/${npc.maxHp} · speed ${npc.speedFt} ft${encounter ? ` (${Math.max(0, npc.speedFt * (budgetOf(encounter, actor).dash ? 2 : 1) - (budgetOf(encounter, actor).moved ?? 0))} ft left)` : ''}${(npc.multiattack ?? 1) > 1 ? ` · Multiattack ${npc.multiattack}` : ''}` : ''}</span>
            {isTurn && <span className="rounded bg-gold-400/20 px-1.5 text-gold-200">their turn</span>}
            <button type="button" className="ml-auto text-marble-500 hover:text-gold-200" onClick={() => (p.setSelected(null), p.setMode(null))}>✕</button>
          </div>
          <div className="flex flex-wrap items-center gap-1" aria-label="Conditions and effects" data-testid="gm-effects">
            {fig.concentration && <span className="rounded-full border border-arcane-400/70 px-2 py-0.5 text-arcane-200">◎ {fig.concentration}</span>}
            {(fig.effects ?? []).map((e) => (
              <span key={e.id} className="flex items-center gap-1 rounded-full border border-ink-500 px-2 py-0.5 text-marble-100" title={CONDITION_TEXT[e.key as ConditionId] ?? e.name}>
                {e.name}
                <button type="button" className="text-marble-500 hover:text-blood-400" aria-label={`Remove ${e.name}`} onClick={() => p.act({ action: 'condition', target: toSide(selected), effectId: e.id, add: false })}>×</button>
              </span>
            ))}
            <select aria-label="Add a condition" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value="" onChange={(e) => e.target.value && p.act({ action: 'condition', target: toSide(selected), condition: e.target.value, add: true })}>
              <option value="">+ Condition…</option>
              {CONDITIONS.map((c) => <option key={c} value={c} title={CONDITION_TEXT[c]}>{c}</option>)}
            </select>
            <select aria-label="Attack roll" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={p.adv} onChange={(e) => p.setAdv(e.target.value as '' | 'adv' | 'dis')} title="Applies to this creature's next attacks; effects and conditions are added automatically">
              <option value="">roll: automatic</option><option value="adv">roll with advantage</option><option value="dis">roll with disadvantage</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className="btn btn-ghost px-2 py-0.5" aria-pressed={p.mode === 'move'} disabled={p.busy || npc?.defeated} onClick={() => p.setMode(p.mode === 'move' ? null : 'move')} data-testid="gm-move">
              {p.mode === 'move' ? 'Click a hex…' : 'Move'}
            </button>
            {npc && (
              <>
                <select aria-label="Rare action" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value="" disabled={p.busy || !encounter} title="Everything else is on the action bar over the map" onChange={(e) => { const act = e.target.value; if (act === 'strike') p.setMode('attack'); else if (act) p.act({ action: 'standard', actor: toSide(selected), act }); }}>
                  <option value="">More actions…</option>
                  {STANDARD_ACTIONS.filter((a) => ['help', 'search', 'useObject'].includes(a.id)).map((a) => <option key={a.id} value={a.id} title={a.text}>{a.label}</option>)}
                  <option value="bonusOther">Bonus action used</option>
                  <option value="strike">Attack anybody (also its own side) …</option>
                </select>
              </>
            )}
            {npc && [-10, -5, -1, 1, 5].map((d) => (
              <button key={d} type="button" className="btn btn-ghost px-1.5 py-0.5" disabled={p.busy} onClick={() => p.act({ action: 'enemyHp', id: npc.id, delta: d })}>{d > 0 ? `+${d}` : d} HP</button>
            ))}
            {npc && <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={p.busy} onClick={() => (p.act({ action: 'enemyRemove', id: npc.id }), p.setSelected(null))}>Remove</button>}
          </div>
          {p.mode === 'move' && <p className="text-gold-200">Click the destination hex. {selected.kind === 'pc' ? 'Characters move with their speed rules (the GM may move them out of turn).' : 'NPCs move freely.'} Leaving a hostile’s reach offers it an opportunity attack.</p>}
          {p.mode === 'attack' && <p className="text-gold-200">Click the target on the map (reach, range and line of sight are checked).</p>}
        </div>
      )}
    </section>
  );
}

/** APEX 3.3 – before the fight: which enemies have noticed something, and which characters hear whom. */
function Tension({ snapshot }: { snapshot: SceneSnapshot }) {
  const a = snapshot.alert, figs = snapshot.figures ?? [];
  if (!a || a.off) return null;
  const name = (id: string) => figs.find((f) => f.id === id || f.tokenId === id)?.name ?? 'somebody';
  const wary = Object.entries(a.level).filter(([id, n]) => n > 0 && figs.some((f) => f.id === id)).sort((x, y) => y[1] - x[1]);
  const heard = new Map<string, string[]>(); for (const h of a.heard) heard.set(h.by, [...new Set([...(heard.get(h.by) ?? []), name(h.from)])]);
  if (!wary.length && !heard.size) return null;
  return (
    <div className="space-y-0.5 rounded border border-red-400/30 bg-red-500/5 px-2 py-1" data-testid="tension" aria-label="Tension">
      {wary.slice(0, 6).map(([id, n]) => { const t = a.temper[id] ?? 'watchful', w = waryText({ level: n, temper: t }); return <div key={id} className="flex items-center gap-2"><b style={{ color: w.color }}>{w.text}</b><span className="text-marble-100">{name(id)}</span><span className="text-marble-400">{TEMPER_LABEL[t]}</span></div>; })}
      {[...heard].map(([by, list]) => <div key={by} className="text-marble-300">👂 {name(by)} hears {list.join(', ')}</div>)}
    </div>
  );
}

/**
 * APEX 2.4 – GM sneak alerts: which opponent would spot (❗) or hear (❓ + direction) a sneaking creature right now.
 * A table aid only (APEX awareness radius, see game/stealth.ts) – the GM decides: reveal, call for a Search, or ignore.
 */
function StealthAlerts({ snapshot, busy, act }: { snapshot: SceneSnapshot; busy: boolean; act: (body: Record<string, unknown>) => void }) {
  const map = snapshot.scene?.map;
  if (!map?.hex || !snapshot.clock) return null;
  const watch = stealthWatch(map, snapshot.figures ?? [], snapshot.clock.lighting);
  if (!watch.sneakers.length) return null;
  const actorOf = (id: string) => (id.startsWith('pc-') ? { kind: 'pc', tokenId: id.slice(3) } : { kind: 'npc', id });
  return (
    <div className="space-y-1 rounded border border-arcane-400/40 bg-arcane-500/10 px-2 py-1" data-testid="stealth-alerts" aria-label="Sneak alerts">
      <div className="text-marble-300">🥷 Sneaking: {watch.sneakers.map((s) => s.name).join(', ')} · {watch.marks.length ? `${watch.marks.length} alert${watch.marks.length === 1 ? '' : 's'}` : 'nobody notices anything'}</div>
      {watch.marks.map((m) => (
        <div key={m.watcherId} className="flex flex-wrap items-center gap-2">
          <span className={m.kind === 'spotted' ? 'font-bold text-red-300' : 'text-amber-200'}>{m.kind === 'spotted' ? '❗' : `❓${bearingArrow(m.bearing)}`} {m.watcherName}</span>
          <span className="text-marble-400">{m.kind === 'spotted' ? `sees ${m.targetName} (passive Perception reaches the Stealth)` : `hears something (${m.targetName})`}</span>
          {m.kind === 'spotted' && <button type="button" className="btn btn-ghost px-1.5 py-0" disabled={busy} onClick={() => act({ action: 'hide', actor: actorOf(m.targetId), off: true })}>Reveal {m.targetName}</button>}
        </div>
      ))}
    </div>
  );
}
