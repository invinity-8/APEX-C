/**
 * The GM's action bar for the selected enemy or ally (APEX 2.0), over the bottom edge of the map like the players'
 * bar: action economy, its attacks (the chosen one is the default for right-clicks), area abilities, war cries,
 * Dash / Disengage / Dodge / Hide, the target strip and End turn.
 */
import { EnemyWorn } from './EnemyWorn';
import { TEMPERS, TEMPER_LABEL, temperOf } from '../game/alertness';
import { speedWith } from '../game/combatEffects';
import { MOODS, MOOD_LABEL, TACTICS, TACTIC_LABEL, defaultProfile } from '../game/enemyAi';
import { STYLE_LABEL, creaturePersonality, isLeader, moraleText, rallyAmount } from '../game/morale';
import { findBlock, type StatBlock } from '../game/bestiary';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { SceneSnapshot } from '../server/sceneRuntime';
import type { SceneEncounter } from '../game/types';
import type { SceneEnemy } from '../game/sceneCombat';
import { npcAttacks } from '../game/sceneCombat';
import { budgetOf, isActiveActor, reactionUsed } from '../game/sceneActions';
import { TargetStrip } from './TargetStrip';
import { ReadyPanel, type ReadyTarget, type ReadyWhat } from './ReadyPanel';
import type { ReadiedAction } from '../game/ready';
import { npcSpell, type NpcSpell } from '../game/npcSpells';

/** APEX 3.8 – spells aimed at a spot use the same “hover, right-click” mode as area abilities: numbers from here on. */
export const SPELL_AIM = 100;
export const aimedSpell = (npc: Pick<SceneEnemy, 'talent'>, mode: number | null) => (mode !== null && mode >= SPELL_AIM ? npcSpell(npc.talent?.spells[mode - SPELL_AIM] ?? '') : undefined);
export function NpcBar({ target, snapshot, encounter, npc, busy, act, attack, setAttack, areaMode, setAreaMode, onTarget, aiOn = false, library = [], readied }: {
  /** APEX 3.1 – what this creature has readied. */ readied?: ReadiedAction;
  target: HTMLElement | null; snapshot: SceneSnapshot; encounter: SceneEncounter | null; npc: SceneEnemy; busy: boolean; /** APEX 2.7 – enemy AI on this scene, and the stat blocks (default behaviour). */ aiOn?: boolean; library?: StatBlock[];
  act: (input: Record<string, unknown>) => void; attack: number; setAttack: (i: number) => void; areaMode: number | null; setAreaMode: (i: number | null) => void; onTarget: (id: string) => void;
}) {
  const [readyOpen, setReadyOpen] = useState(false);
  const [book, setBook] = useState(false), [spell, setSpell] = useState<NpcSpell | null>(null);
  const [shove, setShove] = useState<'push' | 'prone' | null>(null);
  if (!target) return null;
  const actor = `npc-${npc.id}`;
  const b = budgetOf(encounter, actor);
  const myTurn = !encounter || isActiveActor(encounter, actor);
  const attacks = npcAttacks(npc);
  const fig = (snapshot.figures ?? []).find((f) => f.kind === 'enemy' && f.id === npc.id);
  const foes: ReadyTarget[] = (snapshot.figures ?? []).filter((f) => f.condition !== 'down' && ((f.kind === 'pc' || f.side === 'ally') !== (npc.side === 'ally'))).map((f) => ({ id: f.id, name: f.name, side: f.kind === 'pc' ? { kind: 'pc', tokenId: f.tokenId } : { kind: 'npc', id: f.id } }));
  const chosen = attacks[attack];
  const rangeFt = chosen ? (chosen.kind === 'melee' ? chosen.reachFt : chosen.longRangeFt ?? chosen.rangeFt ?? chosen.reachFt) : null;
  // APEX 2.6 – in its turn, slots whose action / bonus action is spent disappear
  const live = !!encounter && myTurn;
  const actionGone = live && !!b.action, bonusGone = live && !!b.bonus;
  const attacksLeft = !actionGone || (!!b.attackAction && (b.attacks ?? 0) < Math.max(1, npc.multiattack ?? 1));
  const slot = (key: string, icon: string, label: string, opts: { on?: boolean; disabled?: boolean; title?: string; onClick: () => void; badge?: string | number; cost?: 'action' | 'bonus'; tone?: string; gone?: boolean }) => opts.gone && !opts.on ? null : (
    <button key={key} type="button" className={`hotbar-slot${opts.on ? ' is-on' : ''}${opts.tone ? ` tone-${opts.tone}` : ''}`} disabled={busy || opts.disabled} title={opts.title} aria-pressed={opts.on} onClick={opts.onClick} data-testid="npc-slot">
      <span className="hotbar-icon" aria-hidden>{icon}</span>
      <span className="hotbar-label">{label}</span>
      {opts.cost && <span aria-hidden className={`hotbar-cost ${opts.cost}`} />}
      {opts.badge !== undefined && <span className="hotbar-badge">{opts.badge}</span>}
    </button>
  );
  const orb = (label: string, used: boolean, cls: string) => <span className={`flex items-center gap-1 ${used ? 'text-marble-500 line-through' : 'text-marble-100'}`}><span aria-hidden className={`inline-block h-4 w-4 ${cls} ${used ? 'bg-ink-700' : ''}`} />{label}</span>;
  const t = npc.talent, cast = (s: NpcSpell, targets?: unknown[]) => { act({ action: 'npcCast', id: npc.id, spell: s.id, ...(targets ? { targets } : {}) }); setSpell(null); setBook(false); };
  const feature = (id: string, icon: string, label: string, left: number, cost: 'action' | 'bonus' | undefined, title: string) => (left > 0 ? slot(id, icon, label, { cost, badge: left > 1 ? left : undefined, gone: cost === 'bonus' ? bonusGone : cost === 'action' ? actionGone : false, disabled: !myTurn, tone: 'feature', title, onClick: () => act({ action: 'npcFeature', id: npc.id, feature: id }) }) : null);
  const spent = (k: string) => npc.spent?.[k] ?? 0;
  const node = (
    <div className="battle-hotbar space-y-1.5 text-xs" data-testid="npc-bar">
      {fig && <TargetStrip snapshot={snapshot} from={fig} fromAlt={fig.alt ?? 0} side={(npc.side === 'ally') !== (spell?.kind === 'heal' || (spell?.kind === 'buff' && !spell.effect?.mods?.markDamage)) ? 'hostile' : 'party'} rangeFt={spell ? Math.max(5, spell.rangeFt) : shove ? 5 : rangeFt} label={spell ? spell.name : shove ? (shove === 'push' ? 'Shove: push' : 'Shove: prone') : 'Targets'} onPick={(id) => {
        if (spell) { const f = (snapshot.figures ?? []).find((x) => (x.kind === 'pc' ? x.tokenId === id : x.id === id)); return cast(spell, [f?.kind === 'pc' ? { kind: 'pc', tokenId: id } : { kind: 'npc', id }]); }
        if (!shove) return onTarget(id);
        const f = (snapshot.figures ?? []).find((x) => (x.kind === 'pc' ? x.tokenId === id : x.id === id));
        act({ action: 'shove', attacker: { kind: 'npc', id: npc.id }, target: f?.kind === 'pc' ? { kind: 'pc', tokenId: id } : { kind: 'npc', id }, mode: shove });
        setShove(null);
      }} />}
      {readied && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gold-700/70 bg-ink-900/80 px-2 py-1 text-gold-200" data-testid="npc-readied">
        <span className="flex-1">⏳ Readied: <b>{readied.label}</b> – when {readied.trigger} <span className="text-marble-500">(the players only see that it waits)</span></span>
        {readied.kind === 'attack'
          ? <select aria-label="Release the readied attack at" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value="" disabled={busy} onChange={(e) => { const f = foes.find((x) => x.id === e.target.value); if (f) act({ action: 'release', actor: { kind: 'npc', id: npc.id }, target: f.side }); }}><option value="">Do it now against …</option>{foes.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
          : <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={busy} onClick={() => act({ action: 'release', actor: { kind: 'npc', id: npc.id } })}>Do it now</button>}
      </div>}
      {readyOpen && live && !b.action && <ReadyPanel options={[...attacks.map((a, index): ReadyWhat => ({ kind: 'attack', index, label: a.name, rangeFt: a.kind === 'melee' ? a.reachFt : a.rangeFt ?? a.reachFt })), { kind: 'other', label: 'Something else', rangeFt: 60 }]} first={attack} foes={foes} pending={busy} onReady={(input) => act({ action: 'ready', actor: { kind: 'npc', id: npc.id }, ...input })} onClose={() => setReadyOpen(false)} />}
      {book && t && <div className="npc-book" role="group" aria-label="Spells" data-testid="npc-book">
        <small>{t.slots.map((n, i) => (n ? `Level ${i + 1}: ${n - spent(`slot${i + 1}`)}/${n}` : '')).filter(Boolean).join(' · ') || 'Cantrips only'}</small>
        {t.spells.map((id, i) => { const s = npcSpell(id); if (!s) return null; const none = s.level > 0 && !t.slots.some((n, k) => k + 1 >= s.level && n > spent(`slot${k + 1}`)), auto = s.cost === 'reaction', aim = s.kind === 'area' || s.kind === 'step', gone = s.cost === 'bonus' ? bonusGone : actionGone;
          return <button key={id} type="button" disabled={busy || auto || none || gone || !myTurn} aria-pressed={spell?.id === id || areaMode === SPELL_AIM + i} title={auto ? 'A reaction – it casts it by itself when it helps (AI on)' : aim ? `${s.sizeFt ?? s.rangeFt} ft – hover the map, right-click to cast` : 'Then pick the target in the strip above'} onClick={() => { if (aim) { setSpell(null); setAreaMode(SPELL_AIM + i); setBook(false); } else { setAreaMode(null); if (s.kind === 'buff' && s.rangeFt === 0) cast(s); else { setSpell(s); setBook(false); } } }}><b>{s.name}</b><i>{s.level ? `level ${s.level}` : 'cantrip'}{s.cost !== 'action' ? ` · ${s.cost}` : ''}{s.conc ? ' · ◎' : ''}</i></button>; })}
      </div>}
      <div className="hotbar-frame">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <b className="font-display text-gold-200">{npc.name}</b>{t && <span className="text-gold-100">{t.cls} {t.level}</span>}
          <span className="text-marble-300">AC {npc.ac} · {npc.hp}/{npc.maxHp} HP{npc.tempHp ? ` +${npc.tempHp}` : ''} · {npc.speedFt} ft{npc.flyFt ? ` · fly ${npc.flyFt}` : ''}</span>
          <EnemyWorn gear={npc.gear} />
          {encounter && <>
            {orb('Action', !!b.action, 'rounded-full bg-emerald-500')}
            {orb('Bonus', !!b.bonus, 'rotate-45 scale-75 bg-amber-400')}
            {orb('Reaction', reactionUsed(encounter, actor), 'rounded-full bg-arcane-500')}
            {(() => {
              // APEX 2.5 – the same movement bar as the players have (Dash doubles it)
              const total = (fig ? speedWith((fig.effects ?? []).map((x) => ({ mods: x.mods ?? {} })), npc.speedFt) : npc.speedFt) * (b.dash ? 2 : 1);
              const left = Math.max(0, total - (b.moved ?? 0));
              return (
                <span className="flex min-w-[11rem] flex-1 items-center gap-2" title={`${left} of ${total} ft left${b.dash ? ' (Dash)' : ''}`}>
                  <span aria-hidden className="text-base">👣</span>
                  <span className="relative h-3 flex-1 overflow-hidden rounded-full border border-ink-600 bg-ink-800" role="meter" aria-label="Movement left" aria-valuemin={0} aria-valuemax={total} aria-valuenow={left} data-testid="npc-movement-bar">
                    <span className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-gold-500 to-gold-200 transition-[width] duration-300" style={{ width: `${total ? (left / total) * 100 : 0}%` }} />
                    {b.dash && <span className="absolute inset-y-0 border-l border-dashed border-sky-300" style={{ left: '50%' }} />}
                  </span>
                  <b className="tabular-nums text-marble-100">{Math.round(left)}<span className="text-marble-500"> / {Math.round(total)} ft</span></b>
                </span>
              );
            })()}
          </>}
          {!myTurn && <span className="text-amber-300">not its turn</span>}
          {(() => {
            // APEX 2.7 – this creature's behaviour for the enemy AI
            const block = findBlock(library, npc.templateId);
            const base = defaultProfile(block ?? { name: npc.name, type: '', attacks, areas: npc.areas, buffs: npc.buffs });
            const tactic = npc.ai?.tactic ?? base.tactic, mood = npc.ai?.mood ?? base.mood;
            return (
              <span className="ml-auto flex flex-wrap items-center gap-1" data-testid="npc-ai">
                <span title={aiOn ? 'The enemy AI is on for this scene' : 'The enemy AI is off for this scene (switch it on in the battle command)'} className={aiOn && !npc.ai?.off ? 'text-emerald-300' : 'text-marble-500'}>🤖</span>
                <select aria-label="AI tactic" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={tactic} disabled={busy} onChange={(e) => act({ action: 'npcAi', id: npc.id, profile: { tactic: e.target.value } })}>{TACTICS.map((t) => <option key={t} value={t}>{TACTIC_LABEL[t]}{t === base.tactic ? ' (default)' : ''}</option>)}</select>
                <select aria-label="AI mood" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={mood} disabled={busy} onChange={(e) => act({ action: 'npcAi', id: npc.id, profile: { mood: e.target.value } })}>{MOODS.map((m) => <option key={m} value={m}>{MOOD_LABEL[m]}{m === base.mood ? ' (default)' : ''}</option>)}</select>
                {(() => {
                  // APEX 2.9 – morale (hidden from the players) and the leader's rally
                  const pers0 = creaturePersonality(block, { name: npc.name, ...(npc.elite ? { elite: true } : {}), ...(npc.abilities ? { abilities: npc.abilities } : {}) });
                  const pers = 'fearless' in npc && npc.fearless ? { ...pers0, style: 'horde' as const } : pers0;
                  const text = moraleText(pers, npc.morale);
                  const tone = npc.morale?.surrendered ? 'text-sky-300' : npc.morale?.broken ? 'text-blood-400' : (npc.morale?.fatigue ?? 0) > 0 ? 'text-amber-300' : 'text-marble-400';
                  const usual = temperOf(pers, { tactic, mood }, block?.type ?? '');
                  return <>
                    {!live && npc.side !== 'ally' && <select aria-label="Before the fight" title="How it reacts before the fight when it notices the party" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={npc.temper ?? ''} disabled={busy} onChange={(e) => act({ action: 'alert', id: npc.id, temper: e.target.value || null })} data-testid="npc-temper"><option value="">{TEMPER_LABEL[usual]} (default)</option>{TEMPERS.map((t) => <option key={t} value={t}>{TEMPER_LABEL[t]}</option>)}</select>}
                    <span className={`rounded border border-ink-700 px-1 py-0.5 ${tone}`} title={`${STYLE_LABEL[pers.style]} · hidden from the players`} data-testid="npc-morale">{pers.style === 'horde' ? '🧟' : npc.morale?.surrendered ? '🏳' : npc.morale?.broken ? '🏃' : (npc.morale?.fatigue ?? 0) > 0 ? '😟' : '🙂'} {text}</span>
                    {isLeader(pers) && <button type="button" className="rounded border border-gold-400/50 px-1.5 py-0.5 text-gold-100 hover:bg-gold-500/20 disabled:opacity-40" disabled={busy || !myTurn || (live && !!b.bonus)} title={`Rally (bonus action): wavering comrades it sees within 30 ft lose ${rallyAmount(pers)} fatigue; the broken come back`} onClick={() => act({ action: 'npcRally', id: npc.id })} data-testid="npc-rally">⚑ Rally</button>}
                  </>;
                })()}
                <select aria-label="Figure: man or woman" title="3D figure of this creature: as a man / male animal or a woman / female animal" className="rounded border border-ink-600 bg-ink-900 px-1 py-0.5" value={npc.sex ?? ''} disabled={busy} onChange={(e) => act({ action: 'npcSex', enemyId: npc.id, sex: e.target.value || null })} data-testid="npc-sex"><option value="">⚥ {block?.sex && block.sex !== 'mixed' ? (block.sex === 'female' ? '♀' : '♂') : 'auto'}</option><option value="male">♂ male</option><option value="female">♀ female</option></select>
                <label className="flex items-center gap-1 text-marble-300" title="Unticked: you steer this creature yourself even while the AI is on"><input type="checkbox" checked={!npc.ai?.off} disabled={busy} onChange={(e) => act({ action: 'npcAi', id: npc.id, off: !e.target.checked })} /> AI</label>
              </span>
            );
          })()}
        </div>
        <div className="flex items-end gap-2">
          <div className="hotbar-slots">
            {attacks.map((a, i) => slot(`a${i}`, a.kind === 'melee' ? '⚔' : '🏹', a.name, { on: attack === i && areaMode === null, cost: 'action', gone: !attacksLeft, title: `${a.name} +${a.bonus} · ${a.damage} ${a.damageType} · ${a.kind === 'melee' ? `reach ${a.reachFt} ft` : `range ${a.rangeFt}/${a.longRangeFt} ft`} – right-click a target (or pick it above)`, onClick: () => { setAttack(i); setAreaMode(null); } }))}
            {t && t.spells.length > 0 && slot('book', '✨', book ? 'Close' : 'Spells', { on: book || !!spell || (areaMode ?? 0) >= SPELL_AIM, tone: 'spell', title: `${t.cls} ${t.level} · DC ${t.dc} · +${t.toHit}`, onClick: () => { setBook(!book); setSpell(null); } })}
            {t && feature('rage', '🔥', 'Rage', (t.rage ?? 0) - spent('rage'), 'bonus', 'Resists blows, hits harder (bonus action)')}
            {t?.reckless && feature('reckless', '💢', 'Reckless', 1, undefined, 'Advantage on its attacks and on those against it until its next turn')}
            {t && feature('surge', '⚡', 'Surge', actionGone || !encounter ? (t.surge ?? 0) - spent('surge') : 0, undefined, 'Action Surge: one more action this turn')}
            {t && feature('secondWind', '💨', 'Second Wind', npc.hp < npc.maxHp ? (t.secondWind ?? 0) - spent('secondWind') : 0, 'bonus', `Heals 1d10+${t.level}`)}
            {t && feature('layOnHands', '🤲', 'Lay on Hands', npc.hp < npc.maxHp ? (t.layOnHands ?? 0) - spent('layOnHands') : 0, 'action', 'Heals itself from its pool')}
            {(npc.areas ?? []).map((a, i) => { const left = a.uses ? a.uses - (npc.areaUsed?.[a.name] ?? 0) : undefined; return slot(`ar${i}`, '🔥', a.name, { on: areaMode === i, cost: 'action', gone: actionGone, badge: left, disabled: left === 0 || !myTurn, tone: 'spell', title: `${a.sizeFt}-ft ${a.shape} · DC ${a.dc} ${a.save.toUpperCase()} · ${a.damage} ${a.damageType} – hover the map, right-click to use`, onClick: () => setAreaMode(areaMode === i ? null : i) }); })}
            {(npc.buffs ?? []).map((bf, i) => slot(`b${i}`, '📯', bf.name, { cost: bf.cost === 'bonus' ? 'bonus' : 'action', gone: bf.cost === 'bonus' ? bonusGone : actionGone, disabled: !myTurn, tone: 'feature', title: `allies within ${bf.radiusFt} ft`, onClick: () => act({ action: 'npcBuff', id: npc.id, buff: i }) }))}
            {(['dash', 'disengage', 'dodge'] as const).map((id) => slot(id, id === 'dash' ? '🏃' : id === 'disengage' ? '↩' : '🛡', id[0].toUpperCase() + id.slice(1), { cost: 'action', gone: actionGone, on: id === 'dash' ? !!b.dash : id === 'disengage' ? !!b.disengage : !!b.dodge, disabled: !encounter || !myTurn || !!b.action, onClick: () => act({ action: 'standard', actor: { kind: 'npc', id: npc.id }, act: id }) }))}
            {slot('push', '✋', 'Shove push', { on: shove === 'push', cost: 'action', gone: !attacksLeft, disabled: !myTurn, title: 'Then pick the target in the strip above: Athletics contest, push 5 ft (off an edge: it falls)', onClick: () => setShove(shove === 'push' ? null : 'push') })}
            {fig?.effects?.some((e) => e.key === 'prone') && slot('stand', '⤒', 'Stand up', { cost: 'bonus', disabled: !myTurn, title: 'Gets up from the ground: its bonus action', onClick: () => act({ action: 'condition', target: { kind: 'npc', id: npc.id }, condition: 'prone', add: false }) })}
            {slot('prone', '⤓', 'Shove prone', { on: shove === 'prone', cost: 'action', gone: !attacksLeft, disabled: !myTurn, title: 'Then pick the target in the strip above: Athletics contest, knock prone', onClick: () => setShove(shove === 'prone' ? null : 'prone') })}
            {slot('light', !!fig?.torch ? '🔥' : '🕯', !!fig?.torch ? 'Light out' : 'Carry light', { on: !!fig?.torch, title: `${npc.darkvisionFt ? `Darkvision ${npc.darkvisionFt} ft` : 'No darkvision'} – a carried light shows 30 ft around it (and shows it to others)`, onClick: () => act({ action: 'torch', enemyId: npc.id, on: !!!fig?.torch }) })}
            {encounter && slot('ready', '⏳', 'Ready …', { on: readyOpen, cost: 'action', gone: actionGone, disabled: !myTurn, title: 'Prepare an attack for a trigger (action now, reaction later)', onClick: () => setReadyOpen((v) => !v) })}
            {(fig?.effects ?? []).some((x) => x.key === 'hidden')
              ? slot('hide', '🥷', 'Unhide', { on: true, title: 'Stop hiding (free)', onClick: () => act({ action: 'hide', actor: { kind: 'npc', id: npc.id }, off: true }) })
              : slot('hide', '🥷', 'Hide', { cost: 'action', gone: actionGone, disabled: !!encounter && !myTurn, title: 'Stealth check', onClick: () => act({ action: 'hide', actor: { kind: 'npc', id: npc.id } }) })}
          </div>
          {encounter && myTurn && <button type="button" className="hotbar-end" disabled={busy} onClick={() => act({ action: 'endTurn', encounterId: encounter.id, turnSerial: encounter.turnSerial ?? 0, actor })} data-testid="npc-end-turn">End<br />turn</button>}
        </div>
      </div>
    </div>
  );
  return createPortal(node, target);
}
