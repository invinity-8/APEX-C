/**
 * GM Enemy Library (APEX 1.2, rebuilt in 3.3): families on the left, pictures of the creatures in the middle, the chosen
 * one on the right – turning in 3D, with stat block, personality, look and its groups. With a live scene next to it
 * creatures and groups are placed with a click. Built-ins are SRD 5.1 creatures, own creatures and elites the campaign's. Built-ins can be copied and changed (a copy with the same id replaces the built-in in this campaign).
 */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { HistoryButtons, useEditHistory } from '../state/editHistory';
import { FigureEditor } from './FigureEditor';
import { GroupLibrary } from './GroupLibrary';
import { FAMILIES, familyOf, suggestGroup } from '../game/families';
import { allGroups, groupSize, groupXp, type EnemyGroup } from '../game/groups';
import { crXp } from '../game/encounters';
import { creatureFor, isPerson } from '../game/creatureKinds';
import { useFigurePictures } from './map/useFigurePictures';
import type { SceneToken } from './map/HexSceneMap';
import type { LiveScene } from './CampaignMapDirector';
import { autoLook, FIGURE_SEXES, SEX_LABEL, type FigureLook, type FigureSex } from '../game/figure';
import { CreaturePicker } from './CreaturePicker';
import type { CreatureChoice } from '../game/creatures';
import type { PersonalityOverride } from '../game/morale';
import { PersonalityPanel } from './PersonalityPanel';
import type { Command } from '../game/commands';
import type { GameState } from '../game/types';
import type { DispatchResult } from '../state/gameApi';
import { ClassPicker, TalentFields, mayHaveClass } from './ClassPicker';
import { classedId } from '../game/npcClasses';
import { ABILITY_KEYS, BUILTIN_BESTIARY, bestiary, findBlock, partyLevel, displayName, mod, saveBonus, type NpcArea, type NpcAttack, type StatBlock } from '../game/bestiary';
import { EnemyBadge } from './EnemyBadge';

const FigurePreview = lazy(() => import('./FigurePreview'));

const input = 'rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-sm text-marble-50 focus:border-gold-400 focus:outline-none';
const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

export function StatBlockView({ b }: { b: StatBlock }) {
  return (
    <article className="space-y-1.5 rounded-lg border border-gold-700/50 bg-[#1b1712] p-3 text-xs text-marble-200" data-testid="stat-block">
      <header className="flex items-center gap-3">
        <EnemyBadge icon={b.icon} color={b.color} elite={b.elite} size={44} />
        <div>
          <h3 className="font-display text-lg font-bold text-gold-200">{displayName(b)}</h3>
          <p className="italic text-marble-400">{b.size} {b.type} · CR {b.cr}{b.elite ? ' · Elite' : ''} · {b.source}</p>
        </div>
      </header>
      <p><b>Armor Class</b> {b.ac}{b.acNote ? ` (${b.acNote})` : ''} · <b>Hit Points</b> {b.hp}{b.hitDice ? ` (${b.hitDice})` : ''} · <b>Speed</b> {b.speedFt} ft.</p>
      <table className="w-full text-center">
        <thead><tr>{ABILITY_KEYS.map((k) => <th key={k} className="font-normal uppercase text-marble-500">{k}</th>)}</tr></thead>
        <tbody><tr>{ABILITY_KEYS.map((k) => <td key={k} className="tabular-nums">{b.abilities[k]} ({sign(mod(b.abilities[k]))})</td>)}</tr></tbody>
      </table>
      <p><b>Saving Throws</b> {ABILITY_KEYS.map((k) => `${k.toUpperCase()} ${sign(saveBonus(b, k))}`).join(', ')}</p>
      <p><b>Senses</b> {b.senses || '—'} · <b>Languages</b> {b.languages || '—'}</p>
      {b.traits.map((t) => <p key={t.name}><b className="italic">{t.name}.</b> {t.text}</p>)}
      <h4 className="border-b border-gold-700/40 font-display text-sm text-gold-200">Actions</h4>
      {b.multiattack > 1 && <p><b className="italic">Multiattack.</b> {b.multiattack} attacks per Attack action.</p>}
      {b.attacks.map((a) => (
        <p key={a.name}>
          <b className="italic">{a.name}.</b> {a.kind === 'melee' ? 'Melee' : a.kind === 'ranged' ? 'Ranged' : 'Spell'} attack: {sign(a.bonus)} to hit, {a.kind === 'melee' ? `reach ${a.reachFt} ft.` : `range ${a.rangeFt}${a.longRangeFt ? `/${a.longRangeFt}` : ''} ft.`} Hit: {a.damage} {a.damageType} damage.
        </p>
      ))}
      {b.areas?.map((a) => (
        <p key={a.name}><b className="italic">{a.name}{a.uses ? ` (${a.uses}/encounter)` : ''}.</b> {a.sizeFt}-ft {a.shape}{a.rangeFt ? ` within ${a.rangeFt} ft` : ''}: DC {a.dc} {a.save.toUpperCase()} save, {a.damage} {a.damageType} damage on a failure, half on a success.</p>
      ))}
    </article>
  );
}

const blank = (): StatBlock => ({ id: '', name: '', size: 'Medium', type: 'humanoid', ac: 12, hp: 20, speedFt: 30, abilities: { str: 12, dex: 12, con: 12, int: 10, wis: 10, cha: 10 }, senses: '', darkvisionFt: 0, languages: '', cr: '1', attacks: [{ name: 'Weapon', kind: 'melee', bonus: 4, damage: '1d8+2', damageType: 'slashing', reachFt: 5 }], multiattack: 1, traits: [], color: '#7a3a3a', icon: '', source: 'custom' });

function Editor({ start, onSave, onCancel, busy }: { start: StatBlock; onSave: (b: StatBlock) => void; onCancel: () => void; busy: boolean }) {
  const [b, setB] = useState<StatBlock>(structuredClone(start));
  const history = useEditHistory(b, setB);
  const set = (patch: Partial<StatBlock>) => { history.track(b); setB({ ...b, ...patch }); };
  const num = (v: string) => Math.round(Number(v) || 0);
  const setAttack = (i: number, patch: Partial<NpcAttack>) => set({ attacks: b.attacks.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const setArea = (i: number, patch: Partial<NpcArea>) => set({ areas: (b.areas ?? []).map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const field = (label: string, el: React.ReactNode) => <label className="flex flex-col gap-0.5 text-[11px] text-marble-400">{label}{el}</label>;
  return (
    <form className="space-y-2 rounded-lg border border-gold-600/60 bg-ink-950/90 p-3 text-xs" onSubmit={(e) => { e.preventDefault(); onSave({ ...b, id: b.id || b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 40) }); }} aria-label="Edit stat block">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {field('Name', <input className={input} required maxLength={40} value={b.name} onChange={(e) => set({ name: e.target.value })} />)}
        {field('Title (elites, e.g. “the White”)', <input className={input} maxLength={40} value={b.title ?? ''} onChange={(e) => set({ title: e.target.value || undefined })} />)}
        {field('Id', <input className={input} maxLength={40} placeholder="from the name" value={b.id} onChange={(e) => set({ id: e.target.value.toLowerCase() })} />)}
        <label className="flex items-center gap-1.5 text-marble-200"><input type="checkbox" checked={!!b.elite} onChange={(e) => set({ elite: e.target.checked || undefined })} /> Elite (dragon frame)</label>
        {field('Size', <input className={input} value={b.size} onChange={(e) => set({ size: e.target.value })} />)}
        {field('Type', <input className={input} value={b.type} onChange={(e) => set({ type: e.target.value })} />)}
        {field('CR', <input className={input} value={b.cr} onChange={(e) => set({ cr: e.target.value })} />)}
        {field('Icon (2–3 letters)', <input className={input} maxLength={3} value={b.icon} onChange={(e) => set({ icon: e.target.value })} />)}
        {field('AC', <input className={input} type="number" value={b.ac} onChange={(e) => set({ ac: num(e.target.value) })} />)}
        {field('HP', <input className={input} type="number" value={b.hp} onChange={(e) => set({ hp: num(e.target.value) })} />)}
        {field('Speed (ft)', <input className={input} type="number" step={5} value={b.speedFt} onChange={(e) => set({ speedFt: num(e.target.value) })} />)}
        {field('Darkvision (ft)', <input className={input} type="number" step={10} value={b.darkvisionFt} onChange={(e) => set({ darkvisionFt: num(e.target.value) })} />)}
        {field('Multiattack (attacks per action)', <input className={input} type="number" min={1} max={6} value={b.multiattack} onChange={(e) => set({ multiattack: num(e.target.value) })} />)}
        {field('Colour', <input type="color" value={b.color} onChange={(e) => set({ color: e.target.value })} />)}
        {field('Senses', <input className={input} value={b.senses} onChange={(e) => set({ senses: e.target.value })} />)}
        {field('Languages', <input className={input} value={b.languages} onChange={(e) => set({ languages: e.target.value })} />)}
      </div>
      <div className="grid grid-cols-6 gap-2">
        {ABILITY_KEYS.map((k) => field(k.toUpperCase(), <input key={k} className={input} type="number" min={1} max={30} value={b.abilities[k]} onChange={(e) => set({ abilities: { ...b.abilities, [k]: num(e.target.value) } })} />))}
      </div>
      <fieldset className="space-y-1"><legend className="text-marble-300">Attacks</legend>
        {b.attacks.map((a, i) => (
          <div key={i} className="flex flex-wrap items-end gap-1">
            <input className={`${input} w-32`} aria-label="Attack name" value={a.name} onChange={(e) => setAttack(i, { name: e.target.value })} />
            <select className={input} aria-label="Attack kind" value={a.kind} onChange={(e) => setAttack(i, { kind: e.target.value as NpcAttack['kind'], ...(e.target.value !== 'melee' && !a.rangeFt ? { rangeFt: 80 } : {}) })}><option value="melee">melee</option><option value="ranged">ranged</option><option value="spell">spell attack</option></select>
            <input className={`${input} w-16`} type="number" aria-label="To hit" value={a.bonus} onChange={(e) => setAttack(i, { bonus: num(e.target.value) })} />
            <input className={`${input} w-24`} aria-label="Damage dice" value={a.damage} onChange={(e) => setAttack(i, { damage: e.target.value })} />
            <input className={`${input} w-24`} aria-label="Damage type" value={a.damageType} onChange={(e) => setAttack(i, { damageType: e.target.value })} />
            {a.kind === 'melee' ? <input className={`${input} w-16`} type="number" step={5} aria-label="Reach" value={a.reachFt} onChange={(e) => setAttack(i, { reachFt: num(e.target.value) })} /> : <input className={`${input} w-20`} type="number" step={5} aria-label="Range" value={a.rangeFt ?? 80} onChange={(e) => setAttack(i, { rangeFt: num(e.target.value) })} />}
            <button type="button" className="btn btn-ghost px-1.5 py-0.5" onClick={() => set({ attacks: b.attacks.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        {b.attacks.length < 6 && <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => set({ attacks: [...b.attacks, { name: 'Attack', kind: 'melee', bonus: 3, damage: '1d6+1', damageType: 'slashing', reachFt: 5 }] })}>+ Attack</button>}
      </fieldset>
      <fieldset className="space-y-1"><legend className="text-marble-300">Area abilities (saving throw)</legend>
        {(b.areas ?? []).map((a, i) => (
          <div key={i} className="flex flex-wrap items-end gap-1">
            <input className={`${input} w-32`} aria-label="Area name" value={a.name} onChange={(e) => setArea(i, { name: e.target.value })} />
            <select className={input} aria-label="Shape" value={a.shape} onChange={(e) => setArea(i, { shape: e.target.value as NpcArea['shape'] })}>{['sphere', 'cone', 'line', 'cube'].map((x) => <option key={x}>{x}</option>)}</select>
            <input className={`${input} w-16`} type="number" step={5} aria-label="Size ft" value={a.sizeFt} onChange={(e) => setArea(i, { sizeFt: num(e.target.value) })} />
            <input className={`${input} w-16`} type="number" step={5} aria-label="Range ft" value={a.rangeFt} onChange={(e) => setArea(i, { rangeFt: num(e.target.value) })} />
            <select className={input} aria-label="Save" value={a.save} onChange={(e) => setArea(i, { save: e.target.value as NpcArea['save'] })}>{ABILITY_KEYS.map((k) => <option key={k} value={k}>{k.toUpperCase()}</option>)}</select>
            <input className={`${input} w-14`} type="number" aria-label="DC" value={a.dc} onChange={(e) => setArea(i, { dc: num(e.target.value) })} />
            <input className={`${input} w-20`} aria-label="Area damage" value={a.damage} onChange={(e) => setArea(i, { damage: e.target.value })} />
            <input className={`${input} w-20`} aria-label="Area damage type" value={a.damageType} onChange={(e) => setArea(i, { damageType: e.target.value })} />
            <button type="button" className="btn btn-ghost px-1.5 py-0.5" onClick={() => set({ areas: (b.areas ?? []).filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => set({ areas: [...(b.areas ?? []), { name: 'Breath', shape: 'cone', sizeFt: 15, rangeFt: 0, save: 'dex', dc: 12, damage: '2d6', damageType: 'fire', uses: 1 }] })}>+ Area ability</button>
      </fieldset>
      <TalentFields b={b} set={set} />
      <fieldset className="space-y-1"><legend className="text-marble-300">Traits</legend>
        {b.traits.map((t, i) => (
          <div key={i} className="flex gap-1">
            <input className={`${input} w-40`} aria-label="Trait name" value={t.name} onChange={(e) => set({ traits: b.traits.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            <input className={`${input} flex-1`} aria-label="Trait text" value={t.text} onChange={(e) => set({ traits: b.traits.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
            <button type="button" className="btn btn-ghost px-1.5 py-0.5" onClick={() => set({ traits: b.traits.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => set({ traits: [...b.traits, { name: 'Trait', text: '' }] })}>+ Trait</button>
      </fieldset>
      <div className="flex gap-2">
        <button type="submit" className="btn btn-gold" disabled={busy}>Save to library</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <HistoryButtons history={history} disabled={busy} />
      </div>
    </form>
  );
}

/** What the map would draw for a stat block. */
const asToken = (b: StatBlock): SceneToken => ({ tokenId: `lib-${b.id}`, x: 0, y: 0, name: b.name, color: b.color, enemy: { icon: b.icon, elite: !!b.elite, size: b.size, condition: 'healthy', breed: `${b.name} ${b.type}`.slice(0, 60), ...(b.look ? { look: b.look } : {}), ...(b.creature ? { creature: b.creature } : {}), ...(b.sex ? { sex: b.sex } : {}) } } as unknown as SceneToken);
const byCr = (a: StatBlock, b: StatBlock) => crXp(a.cr) - crXp(b.cr) || a.name.localeCompare(b.name);
type Page = 'stats' | 'mind' | 'look' | 'groups';

export function EnemyLibrary({ state, run, busy = false, live = null, onBack }: { state: GameState; run: (cmd: Command) => Promise<DispatchResult>; busy?: boolean; /** APEX 3.3 – the battle map that is live: place creatures on it. */ live?: LiveScene | null; onBack?: () => void }) {
  const all = useMemo(() => bestiary(state), [state]);
  const [q, setQ] = useState(''), [family, setFamily] = useState<string>('folk');
  const [shown, setShown] = useState<string | null>(null);
  const [editing, setEditing] = useState<StatBlock | null>(null);
  const [page, setPage] = useState<Page>('stats');
  const [withMap, setWithMap] = useState(!!live), [side, setSide] = useState<'enemy' | 'ally'>('enemy'), [placing, setPlacing] = useState(true), [groupPick, setGroupPick] = useState<EnemyGroup | null>(null), [figure, setFigure] = useState<string | null>(null);
  const [draft, setDraft] = useState<EnemyGroup | null>(null), [luck, setLuck] = useState(0);
  const own = (id: string) => (state.enemyLibrary ?? []).some((b) => b.id === id);
  const fams = useMemo(() => new Map(all.map((b) => [b.id, familyOf(b)])), [all]), groups = allGroups(state.enemyGroups);
  const term = q.trim().toLowerCase();
  // of the classed ones the shelf shows the follower; leader, boss and level are chosen on its page
  const shelf = all.filter((b) => !/--[a-z]+-[lb]$/.test(b.id));
  const list = (term ? shelf.filter((b) => `${displayName(b)} ${b.type} cr ${b.cr}`.toLowerCase().includes(term)) : family === 'own' ? shelf.filter((b) => own(b.id)) : shelf.filter((b) => fams.get(b.id) === family)).sort(byCr);
  const sel = (shown ? findBlock(all, shown) : undefined) ?? list[0] ?? null;
  const tokens = useMemo(() => list.slice(0, 60).map(asToken), [list.map((b) => b.id).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const pics = useFigurePictures(tokens, undefined, true);
  useEffect(() => { if (live) setWithMap(true); }, [live?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (b: StatBlock) => { if ((await run({ type: 'enemyLibrarySave', block: b })).ok) { setEditing(null); setShown(b.id || null); } };
  const change = async (f: (b: StatBlock) => void) => { if (!sel) return false; const next: StatBlock = { ...structuredClone(sel), ...(classedId(sel.id) ? { id: `${sel.id.replace('--', '-')}-${sel.talent?.level ?? 1}`.slice(0, 40) } : {}), source: 'custom' }; f(next); return (await run({ type: 'enemyLibrarySave', block: next })).ok; };
  // APEX 2.1 / 2.2: the 3D figure or creature model, saved on the campaign's copy of the stat block
  const saveLook = async (look: FigureLook | null) => { await change((n) => { if (look) { n.look = look; delete n.creature; } else delete n.look; }); };
  const saveCreature = async (creature: CreatureChoice | null) => { await change((n) => { if (creature) { n.creature = creature; delete n.look; } else delete n.creature; }); };
  const saveSex = (sex: FigureSex | null) => change((n) => { if (sex) n.sex = sex; else delete n.sex; });
  const savePersonality = async (p: PersonalityOverride | undefined) => { await change((n) => { if (p) n.personality = p; else delete n.personality; }); };
  const place = live && withMap && placing && (sel || groupPick) ? (x: number, y: number) => (groupPick ? live.placeGroup(groupPick.id, x, y, side) : sel && live.place(sel.id, x, y, side)) : undefined;
  const choose = (id: string) => { setShown(id); setEditing(null); setGroupPick(null); setPlacing(true); };
  const isAnimal = sel ? !!(sel.creature ?? (isPerson(`${sel.name} ${sel.type}`) ? null : creatureFor(`${sel.name} ${sel.type}`))) : false;
  const mine = sel ? groups.filter((g) => g.members.some((m) => m.templateId === sel.id)) : [];
  const groupLine = (g: EnemyGroup) => g.members.map((m) => `${m.count > 1 ? `${m.count}× ` : ''}${findBlock(all, m.templateId)?.name ?? m.templateId}`).join(', ');
  const groupCard = (g: EnemyGroup) => (
    <li key={g.id} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${groupPick?.id === g.id ? 'border-gold-400 bg-gold-400/10' : 'border-ink-700'}`}>
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full" style={{ background: g.color }} aria-hidden>{g.icon}</span>
      <span className="min-w-0 flex-1"><b className="text-marble-50">{g.name}</b><span className="block text-marble-400">{groupLine(g)} · {groupSize(g)} creatures · {groupXp(g, all)} XP</span></span>
      {live && withMap && <button type="button" className="btn btn-gold px-2 py-0.5" onClick={() => { setGroupPick(g); setPlacing(true); }}>Place</button>}
      <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setDraft(state.enemyGroups?.some((x) => x.id === g.id) ? structuredClone(g) : { ...structuredClone(g), id: `${g.id.replace(/^g-/, 'grp-')}-own`.slice(0, 40), name: `${g.name} (own)`.slice(0, 40), source: 'custom' })}>Edit</button>
    </li>
  );
  const realms = [...new Set(FAMILIES.map((f) => f.realm))];
  return (
    <div className={`enemy-library${live && withMap ? ' with-map' : ''}`} aria-label="Enemy library" data-testid="enemy-library">
      <nav className="library-families" aria-label="Families">
        <h2>Enemy Library</h2>
        <input className={`${input} w-full`} type="search" placeholder={`Search ${shelf.length} creatures…`} aria-label="Search creatures" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" aria-current={!term && family === 'groups'} onClick={() => { setQ(''); setFamily('groups'); }} data-testid="library-tab-groups">⚔ Groups <small>{groups.length}</small></button>
        <button type="button" aria-current={!term && family === 'own'} onClick={() => { setQ(''); setFamily('own'); }}>✦ This campaign <small>{(state.enemyLibrary ?? []).length}</small></button>
        {realms.map((r) => <div key={r}><h3>{r}</h3>{FAMILIES.filter((f) => f.realm === r).map((f) => { const n = shelf.filter((b) => fams.get(b.id) === f.id).length; return n ? <button key={f.id} type="button" aria-current={!term && family === f.id} onClick={() => { setQ(''); setFamily(f.id); setShown(null); setEditing(null); }}>{f.icon} {f.label} <small>{n}</small></button> : null; })}</div>)}
        <button type="button" className="btn btn-gold" onClick={() => { setEditing(blank()); if (family === 'groups') setFamily('own'); }}>+ New creature</button>
      </nav>
      {live && withMap && (
        <section className="library-live" aria-label="Live scene" data-testid="library-live">
          <header>
            <b>🔴 {live.name}</b>
            <span className="text-marble-300">{place ? <>Click a hex to place <b className="text-gold-200">{groupPick ? groupPick.name : sel ? displayName(sel) : ''}</b></> : 'Choose a creature below and click the map.'}</span>
            <select aria-label="Side" value={side} onChange={(e) => setSide(e.target.value as 'enemy' | 'ally')}><option value="enemy">as enemy</option><option value="ally">as ally of the party</option></select>
            {figure && (() => { const c = live.creatures.find((x) => x.id === figure); return c ? <span className="flex items-center gap-1">{c.name} · {c.hp}/{c.maxHp} HP <button type="button" className="btn btn-ghost px-2 py-0.5" disabled={live.busy} onClick={() => { live.remove(c.id); setFigure(null); }}>Remove</button></span> : null; })()}
            {place && <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setPlacing(false)}>Stop placing</button>}
            <span className="ml-auto flex gap-1"><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setWithMap(false)}>Hide map</button>{onBack && <button type="button" className="btn btn-gold px-2 py-0.5" onClick={onBack} data-testid="back-to-game">← Back to the game</button>}</span>
          </header>
          {(live.error || live.notice) && <p role="status" className={live.error ? 'text-rose-300' : 'text-gold-200'}>{live.error || live.notice}</p>}
          <div className="library-map">{live.render(place, figure, (id) => setFigure(id))}</div>
        </section>
      )}
      {family === 'groups' && !term && !editing ? (
        <section className="library-groups">{live && withMap && <ul className="mb-2 grid gap-1 lg:grid-cols-2">{groups.map(groupCard)}</ul>}<GroupLibrary custom={state.enemyGroups ?? []} blocks={all} run={run} busy={busy} /></section>
      ) : (
      <>
      <section className="library-cards" aria-label={term ? 'Search results' : FAMILIES.find((f) => f.id === family)?.label ?? 'Creatures'}>
        {live && !withMap && <button type="button" className="btn btn-ghost" onClick={() => setWithMap(true)}>🔴 Show the live scene “{live.name}”</button>}
        <ul>
          {list.map((b) => (
            <li key={b.id}><button type="button" aria-pressed={!!sel && (sel.id === b.id || (b.id.endsWith('-p') && sel.id.startsWith(b.id.slice(0, -1))))} onClick={() => choose(b.id)} data-testid="creature-card">
              {pics[`lib-${b.id}`] ? <img src={pics[`lib-${b.id}`]} alt="" loading="lazy" /> : <EnemyBadge icon={b.icon} color={b.color} elite={b.elite} size={52} />}
              <b>{displayName(b)}</b><small>CR {b.cr} · {b.size}{own(b.id) ? ' · ✦' : ''}</small>
            </button></li>
          ))}
        </ul>
        {!list.length && <p className="p-3 text-sm text-marble-500">{term ? `Nothing found for “${q}”.` : 'No creature here yet. “+ New creature” makes one; “Adjust” on any creature copies it into this campaign.'}</p>}
      </section>
      <section className="library-detail" aria-label="Chosen creature">
        {editing ? (
          <Editor key={editing.id || 'new'} start={editing} onSave={(b) => void save(b)} onCancel={() => setEditing(null)} busy={busy} />
        ) : sel ? (
          <>
            <div className="library-hero">
              <Suspense fallback={<div className="grid place-items-center text-xs text-marble-500" style={{ width: 230, height: 264 }}>Loading 3D…</div>}><Preview3D b={sel} /></Suspense>
              <div className="min-w-0 space-y-1.5 text-xs">
                <h3 className="font-display text-xl font-bold text-gold-200">{displayName(sel)}</h3>
                <p className="text-marble-400">{sel.size} {sel.type} · CR {sel.cr} · {crXp(sel.cr)} XP</p>
                <p className="text-marble-200">AC {sel.ac} · HP {sel.hp} · {sel.speedFt} ft{sel.flyFt ? ` · fly ${sel.flyFt} ft` : ''}</p>
                <div className="flex flex-wrap gap-1.5">
                  {live && withMap && !placing && <button type="button" className="btn btn-gold px-2 py-0.5" onClick={() => { setGroupPick(null); setPlacing(true); }}>Place on the map</button>}
                  <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setEditing(own(sel.id) ? sel : { ...structuredClone(sel), ...(classedId(sel.id) ? { id: `${sel.id.replace('--', '-')}-${sel.talent?.level ?? 1}`.slice(0, 40) } : {}), source: 'custom' })}>{own(sel.id) ? 'Edit' : 'Adjust for this campaign'}</button>
                  <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setEditing({ ...structuredClone(sel), id: `${sel.id.replace('--', '-')}-elite`.slice(0, 40), elite: true, title: 'the Elite', hp: Math.round(sel.hp * 2), source: 'custom' })}>Make an elite</button>
                  {own(sel.id) && <button type="button" className="btn btn-ghost px-2 py-0.5 hover:text-blood-400" onClick={() => void run({ type: 'enemyLibraryRemove', id: sel.id })}>{BUILTIN_BESTIARY.some((x) => x.id === sel.id) ? 'Restore the original' : 'Delete'}</button>}
                </div>
              </div>
            </div>
            {(classedId(sel.id) || mayHaveClass(sel)) && !own(sel.id) && <ClassPicker id={sel.id} party={partyLevel(state)} onPick={(id) => { setShown(id); setPlacing(true); }} />}
            <div className="library-pages" role="tablist" aria-label="About this creature">{([['stats', 'Stat block'], ['mind', `Personality${sel.personality ? ' ✓' : ''}`], ['look', `Look${sel.look || sel.creature ? ' ✓' : ''}`], ['groups', `Groups${mine.length ? ` · ${mine.length}` : ''}`]] as Array<[Page, string]>).map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={page === id} onClick={() => setPage(id)} data-testid={`creature-${id}`}>{l}</button>)}</div>
            {page === 'stats' && <StatBlockView b={sel} />}
            {page === 'mind' && <PersonalityPanel key={`p-${sel.id}-${JSON.stringify(sel.personality ?? {})}`} block={sel} busy={busy} onSave={savePersonality} />}
            {page === 'look' && <div className="space-y-2">
              <span className="flex items-center gap-0.5 rounded-md border border-ink-700 p-0.5 text-xs" role="radiogroup" aria-label="Figures as men or women" title="Men / male animals, women / female animals, or mixed" data-testid="enemy-sex">
                {([null, ...FIGURE_SEXES] as const).map((v) => <button key={v ?? 'auto'} type="button" role="radio" aria-checked={(sel.sex ?? null) === v} disabled={busy} className={`rounded px-1.5 py-0.5 ${(sel.sex ?? null) === v ? 'bg-gold-500/25 text-gold-100' : 'text-marble-400 hover:text-gold-200'}`} onClick={() => void saveSex(v)}>{v ? SEX_LABEL[v] : 'Auto'}</button>)}
              </span>
              <p className="text-[11px] text-marble-500">{isAnimal ? 'Every one placed on a map gets a coat and markings of its own; no two in a pack look alike.' : `Without a saved figure every ${sel.name} gets its own clothes and face.`}</p>
              <CreaturePicker key={`c-${sel.id}`} block={sel} busy={busy} onSave={saveCreature} />
              {/humanoid|undead|giant|fiend|fey|celestial/i.test(sel.type) && <FigureEditor key={sel.id} gm value={sel.look ?? autoLook(`${sel.name} ${sel.type}`, sel.id, sel.color, sel.sex)} onSave={saveLook} onCancel={() => setPage('stats')} busy={busy} title={`Humanoid figure – ${displayName(sel)}`} ring={sel.color} />}
            </div>}
            {page === 'groups' && <div className="space-y-2" data-testid="creature-groups">
              {mine.length ? <ul className="space-y-1">{mine.map(groupCard)}</ul> : <p className="text-xs text-marble-500">No group with this creature yet.</p>}
              <button type="button" className="btn btn-gold px-3 py-1" onClick={() => { setDraft(suggestGroup(sel, all, luck)); setLuck((n) => n + 1); }} data-testid="suggest-group">✨ Suggest a group around {sel.name}</button>
            </div>}
            {draft && <GroupLibrary only={draft} custom={state.enemyGroups ?? []} blocks={all} run={run} busy={busy} onDone={() => setDraft(null)} onAgain={() => { setDraft(suggestGroup(sel, all, luck)); setLuck((n) => n + 1); }} />}
          </>
        ) : <p className="text-marble-500">Choose a creature.</p>}
      </section>
      </>
      )}
      <p className="library-foot">Built-in creatures: SRD 5.1 (CC BY 4.0), simplified numbers; creatures marked APEX are our own.</p>
    </div>
  );
}
/** The chosen creature, turning: exactly what stands on the map. */
function Preview3D({ b }: { b: StatBlock }) {
  const human = isPerson(`${b.name} ${b.type}`) || !!b.look, c = b.look ? null : b.creature ?? (human && !b.creature ? null : creatureFor(`${b.name} ${b.type}`)), look = c ? undefined : b.look ?? autoLook(`${b.name} ${b.type}`, `lib-${b.id}`, b.color, b.sex) ?? undefined;
  const variant = c && b.sex && b.sex !== 'mixed' && c.variant !== 'young' ? b.sex : c?.variant;
  return <FigurePreview key={b.id} {...(c ? { creature: { kind: c.kind, ...(c.tint ? { tint: c.tint } : {}), ...(variant ? { variant } : {}) } } : { look: look ?? undefined })} ring={b.color} size={230} />;
}
