/** APEX 4.1 – what the GM needs at the table without leaving the Game tab: hand out loot, open the merchant, give coins; and the way to every hideout. */
import { BIOMES, biomeDef } from '../campaign/biomes';
import { useEffect, useState } from 'react';
import { QuillIcon } from './Quills';
import type { GameState, Token } from '../game/types';
import type { Command } from '../game/commands';
import type { DispatchResult } from '../state/gameApi';
import { CURRENCIES, CURRENCY_IDS, type CurrencyId } from '../game/items/currency';
import { haveOrbs } from '../game/items/orbs';
import { MAX_STAGED } from '../game/items/loot';
import { DEFAULT_MERCHANT } from '../game/items/merchant';
import { WidgetTabs } from '../workspace/WidgetTabs';
import { GmLootRolls } from './LootRolls';
import { LootDraftPanel, QuickItem, Tray } from './ArsenalPanel';
import { MerchantAdmin } from './Merchant';
import { RecipeOverview } from './items/RecipeOverview';
import { CurrencyIcon } from './items/ItemUi';
import { api, type HeroesStatus } from '../online/api';

type Run = (c: Command) => Promise<DispatchResult>;
type Notify = (text: string, kind?: 'error' | 'info' | 'done') => void;

/** Everybody at once or one hero: pick a currency, an amount, done. */
function QuickCurrency({ players, run }: { players: Token[]; run: Run }) {
  const [who, setWho] = useState<Set<string>>(() => new Set(players.map((p) => p.id))), [cur, setCur] = useState<CurrencyId>('gold'), [n, setN] = useState(10), [busy, setBusy] = useState(false);
  const give = async (sign: 1 | -1) => { setBusy(true); try { for (const p of players.filter((x) => who.has(x.id))) await run({ type: 'gmGrantCurrency', tokenId: p.id, currency: cur, amount: sign * n }); } finally { setBusy(false); } };
  return (
    <div className="space-y-2 text-xs" data-testid="quick-currency">
      <div className="flex flex-wrap gap-1">{players.map((p) => <button key={p.id} type="button" aria-pressed={who.has(p.id)} className={`btn px-2 py-1 ${who.has(p.id) ? 'btn-active' : 'btn-ghost'}`} onClick={() => setWho((s) => { const x = new Set(s); if (!x.delete(p.id)) x.add(p.id); return x; })}>{p.name} <small className="tabular-nums text-marble-400">{haveOrbs(p, cur)}</small></button>)}</div>
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Currency">{CURRENCY_IDS.map((c) => <button key={c} type="button" role="radio" aria-checked={cur === c} title={`${CURRENCIES[c].name} – ${CURRENCIES[c].purpose}`} className={`flex flex-col items-center rounded-md border px-1 py-1 text-[10px] leading-tight ${cur === c ? 'border-gold-300 bg-gold-400/15 text-gold-100' : 'border-ink-600 text-marble-300 hover:border-gold-500'}`} onClick={() => setCur(c)}><CurrencyIcon id={c} size={24} />{CURRENCIES[c].name.replace(/^Orb of |^Seal of | Piece$|^Arcane /, '')}</button>)}</div>
      <div className="flex flex-wrap items-center gap-1">{[1, 5, 10, 50, 100].map((x) => <button key={x} type="button" className={`btn px-2 py-0.5 ${n === x ? 'btn-active' : 'btn-ghost'}`} onClick={() => setN(x)}>{x}</button>)}
        <input type="number" min={1} max={9999} aria-label="Amount" className="w-20 rounded-md border border-ink-600 bg-ink-900 px-2 py-1" value={n} onChange={(e) => setN(Math.max(1, Math.min(9999, Math.round(Number(e.target.value) || 1))))} /></div>
      <div className="flex gap-1"><button type="button" className="btn btn-gold flex-1 px-2 py-1.5" disabled={busy || !who.size} onClick={() => void give(1)} data-testid="quick-give">Give {n} {CURRENCIES[cur].plural} to {who.size === players.length ? 'everybody' : who.size}</button><button type="button" className="btn btn-ghost px-2 py-1.5" disabled={busy || !who.size} onClick={() => void give(-1)}>Take</button></div>
    </div>
  );
}

/** APEX 4.3 – who holds how many quills; give one, take one, or lay one down on the map. */
function GmQuills({ sceneId, trigger }: { sceneId?: string | null; trigger: unknown }) {
  const [s, setS] = useState<HeroesStatus | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), sig = JSON.stringify((trigger as { quills?: unknown } | undefined)?.quills ?? null);
  useEffect(() => { let live = true; void api.heroes().then((r) => live && setS(r)).catch(() => undefined); return () => { live = false; }; }, [sig]);
  const act = async (input: Record<string, unknown>) => { setBusy(true); try { setSaid((await api.heroesAction(input)).message ?? ''); setS(await api.heroes()); } catch (e) { setSaid(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  return <div className="space-y-2 text-xs" data-testid="gm-quills"><p className="text-marble-400">A black quill writes a new hero, a white one strikes out a death. After a won fight in the wide world a black one lies there about once in ninety, a white one once in four hundred – never in the Obelisk.</p>
    {(s?.party ?? []).map((p) => <div key={p.key} className="flex flex-wrap items-center gap-1.5 rounded border border-ink-700 bg-ink-900/50 px-2 py-1"><b className="flex-1">{p.name}<small className="block font-normal text-marble-500">{p.heroes.map((h) => `${h.name}${h.fallen === 'dead' ? ' ☠' : h.rests ? ' (rests)' : ''}`).join(', ') || 'no hero'}</small></b>{(['black', 'white'] as const).map((k) => <span key={k} className="flex items-center gap-1" title={`${k} quills`}><QuillIcon kind={k} size={24} /><button type="button" className="btn btn-ghost px-1.5 py-0" disabled={busy || !p.quills[k]} aria-label={`Take a ${k} quill from ${p.name}`} onClick={() => void act({ action: 'grant', to: p.key, kind: k, n: -1 })}>−</button><b className="tabular-nums">{p.quills[k]}</b><button type="button" className="btn btn-ghost px-1.5 py-0" disabled={busy} aria-label={`Give ${p.name} a ${k} quill`} onClick={() => void act({ action: 'grant', to: p.key, kind: k, n: 1 })} data-testid={`grant-${k}-${p.key}`}>+</button></span>)}</div>)}
    <details className="rounded border border-ink-700 bg-ink-900/50 px-2 py-1" data-testid="gm-farewell"><summary className="cursor-pointer text-marble-200">Send heroes away · call them back{s?.void?.length ? ` (${s.void.length} in the void)` : ''}</summary>
      {(s?.party ?? []).flatMap((p) => p.heroes.filter((h) => h.fallen !== 'dead').map((h) => <p key={h.id} className="mt-1 flex flex-wrap items-center gap-1"><span className="flex-1"><b>{h.name}</b> <small className="text-marble-500">{p.name}{h.rests ? ', rests' : ''}</small></span>
        <button type="button" className="btn btn-ghost px-1.5 py-0" disabled={busy} title="Out of the world with everything they own; can be called back" onClick={() => { if (window.confirm(`Send ${h.name} (${p.name}) to the void? Everything they own goes along. You or ${p.name} can call them back.`)) void act({ action: 'toVoid', tokenId: h.id }); }} data-testid={`void-${h.id}`}>To the void</button>
        <button type="button" className="btn btn-ghost px-1.5 py-0" disabled={busy} title="Alive, with a niche in the hall; the gear goes into a chest in the group hideout" onClick={() => { if (window.confirm(`Does ${h.name} (${p.name}) retire to the Hall of Heroes? What they carry goes into a chest in the group hideout.`)) void act({ action: 'retire', tokenId: h.id }); }}>To the hall</button></p>))}
      {(s?.void ?? []).map((h) => <p key={h.id} className="mt-1 flex items-center gap-1 text-marble-400"><span className="flex-1">{h.name} <small>in the void{h.player ? `, ${h.player}` : ''}</small></span><button type="button" className="btn btn-ghost px-1.5 py-0" disabled={busy} onClick={() => void act({ action: 'fromVoid', tokenId: h.id })}>Call back</button></p>)}</details>
    {sceneId && <div className="flex gap-1"><button type="button" className="btn btn-ghost flex-1 px-2 py-1" disabled={busy} onClick={() => void act({ action: 'drop', kind: 'black', sceneId })} data-testid="drop-black">Lay a black one on this map</button><button type="button" className="btn btn-ghost flex-1 px-2 py-1" disabled={busy} onClick={() => void act({ action: 'drop', kind: 'white', sceneId })}>… a white one</button></div>}{said && <p role="status" className="text-gold-200">{said}</p>}</div>;
}

export function GmHandOut({ state, run, sceneId }: { state: GameState; run: Run; /** the battle map on the table */ sceneId?: string | null }) {
  const players = Object.values(state.tokens).filter((t) => t.kind === 'player'), staged = state.arsenal?.staged ?? [], open = (state.lootRolls ?? []).filter((r) => r.status === 'open').length;
  return <WidgetTabs id="gm-handout" tabs={[
    { id: 'loot', label: '🎁 Loot', badge: staged.length + open, render: () => <div className="space-y-3"><QuickItem players={players} run={run} trayFull={staged.length >= MAX_STAGED} /><Tray staged={staged} players={players} run={run} /><LootDraftPanel draft={state.arsenal?.draft} run={run} trayFree={MAX_STAGED - staged.length} /><GmLootRolls rolls={state.lootRolls ?? []} staged={staged} players={players.map((p) => ({ id: p.id, name: p.name }))} run={run} /></div> },
    { id: 'recipes', label: '🜂 Recipes', render: () => <RecipeOverview players={players} /> },
    { id: 'merchant', label: `🏛 Merchant${state.merchant?.active || state.merchants?.length ? ' ●' : ''}`, render: () => <MerchantAdmin merchant={state.merchant ?? DEFAULT_MERCHANT} merchants={state.merchants} staged={staged} run={run} /> },
    { id: 'currency', label: '🪙 Currency', render: () => <QuickCurrency players={players} run={run} /> },
    { id: 'quills', label: '🪶 Heroes', render: () => <GmQuills sceneId={sceneId} trigger={state.heroes} /> },
  ]} />;
}

/** To every hideout with one click – and the old maps out of the way. */
export function GmHideouts({ state, watch, notify, shown }: { state: GameState; watch: (sceneId: string) => void; notify: Notify; shown?: string | null }) {
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(false), dt = state.downtime, homes = Object.values(dt?.hideouts ?? {});
  const act = async (input: Record<string, unknown>) => { setBusy(true); try { const r = await api.downtimeAction(input) as { message?: string; sceneId?: string }; if (r.message) notify(r.message, /Not moved/.test(r.message) ? 'info' : 'done'); if (r.sceneId) watch(r.sceneId); } catch (e) { notify(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); setSure(false); } };
  const jump = (id: string, label: string, icon: string) => <button key={id} type="button" className={`btn justify-start px-2.5 py-1.5 text-left ${shown === id ? 'btn-active' : 'btn-ghost'}`} aria-current={shown === id ? 'true' : undefined} onClick={() => watch(id)}>{icon} {label}</button>;
  return (
    <div className="space-y-2 text-xs" data-testid="gm-hideouts">
      <div className="grid gap-1">
        {dt?.group ? jump(dt.group.sceneId, 'Group Hideout', '🏘') : <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-left" disabled={busy} onClick={() => void act({ action: 'group' })}>🏘 Found the Group Hideout</button>}
        {homes.map((h) => jump(h.sceneId, h.name.replace(/^Hideout · /, ''), '🏠'))}
        {dt?.campSceneId && jump(dt.campSceneId, 'Camp', '🏕')}
      </div>
      <details className="group-lands" data-testid="group-lands"><summary>🌍 Group Hideout in another land{dt?.group ? ` · now ${biomeDef(dt.group.biome)?.label ?? dt.group.biome}` : ''}</summary>
        <p className="text-marble-400">One click makes it anew there. Square, market, portals and the road stay in their places; what was built beside them is replaced. The players can choose among ten simple lands themselves.</p>
        {(['World', 'Below', 'Planes'] as const).map((f) => <div key={f} className="biome-family"><b>{f}</b>{BIOMES.filter((b) => b.family === f).map((b) => <button key={b.id} type="button" className={`biome-chip ${dt?.group?.biome === b.id ? 'is-now' : ''}`} disabled={busy} title={dt?.group?.biome === b.id ? `${b.label}, arranged anew` : b.label} style={{ '--b0': b.look[0], '--b1': b.look[1] } as React.CSSProperties} onClick={() => void act({ action: 'groupLand', biome: b.id })} data-testid={`group-land-${b.id}`}><i aria-hidden>{b.icon}</i>{b.label}</button>)}</div>)}
        {dt?.group?.last && <button type="button" className="btn btn-ghost w-full px-2 py-1" disabled={busy} onClick={() => void act({ action: 'groupBack' })} data-testid="group-back-land">↩ As it was before ({biomeDef(dt.group.last.biome)?.label ?? dt.group.last.biome})</button>}
        {busy && <p role="status" className="text-gold-200">The land is taking shape …</p>}
      </details>
      {!dt?.active ? <button type="button" className="btn btn-gold w-full px-2 py-1.5" disabled={busy} onClick={() => void act({ action: 'start', mode: 'home' })} data-testid="gm-send-home">Send everyone home – and go along</button>
        : <button type="button" className="btn btn-ghost w-full px-2 py-1" disabled={busy} onClick={() => void act({ action: 'end' })}>End downtime – back where they were</button>}
      {!sure ? <button type="button" className="btn btn-ghost w-full px-2 py-1" disabled={busy} title="Every battle map on which nobody stands. Hideouts stay. Archived maps can be brought back in Scenes." onClick={() => setSure(true)} data-testid="archive-others">🗄 Archive all other maps …</button>
        : <div className="rounded-md border border-gold-700/60 p-2" role="alertdialog" aria-label="Archive the other maps"><p>Put away every battle map on which nobody stands, and end fights that still run there? Hideouts stay. You can bring maps back in Scenes.</p><div className="mt-1 flex gap-1"><button type="button" className="btn btn-gold px-2 py-0.5" disabled={busy} onClick={() => void act({ action: 'archiveOthers' })} data-testid="archive-yes">Archive them</button><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setSure(false)}>Keep them</button></div></div>}
    </div>
  );
}
