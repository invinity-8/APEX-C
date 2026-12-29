/** APEX 4.1 – for the GM: every modifier with its tiers and from where it can be found, every artifact, and the solutions of the rune table. */
import { useMemo, useState } from 'react';
import { MODIFIERS, tierRank } from '../../game/items/modifiers';
import { ARTIFACTS } from '../../game/items/artifacts';
import { ENCOUNTER_TABLE } from '../../game/items/lootDraft';
import { RECIPES, RUNES, recipeName } from '../../game/items/crafting';
import { CURRENCIES, type CurrencyId } from '../../game/items/currency';
import { OBELISK_MAX, tierPlan } from '../../game/obelisk';
import type { ModTag } from '../../game/items/bases';
import { Rune } from './CraftTable';

/** From which Obelisk tier the reward can have this item level. */
export function obeliskTierFor(ilvl: number): string | null {
  for (let t = 1; t <= OBELISK_MAX; t++) { const p = tierPlan(t), L = Math.min(20, Math.round(p.level)); if (L + ENCOUNTER_TABLE[p.level > 20 && p.loot === 'standard' ? 'elite' : p.loot].ilvlBonus >= ilvl) return `${t}`; if (t % 4 === 0 && L + ENCOUNTER_TABLE.boss.ilvlBonus >= ilvl) return `${t} (guardian)`; if (t % 4 === 0 && L === 20 && L + ENCOUNTER_TABLE.boss.ilvlBonus + 2 >= ilvl) return `${t} (guardian, with luck)`; } return null;
}
/** From which party level an ordinary fight (else an elite, else a boss) can drop it. */
export function levelFor(ilvl: number): string { for (const [k, label] of [['standard', ''], ['elite', ' (elite)'], ['boss', ' (boss)']] as const) { const l = Math.max(1, ilvl - ENCOUNTER_TABLE[k].ilvlBonus); if (l <= 20) return `${l}${label}`; } return '20+ (boss)'; }
const PLACE: Array<[ModTag | 'all', string]> = [['all', 'Everything'], ['weapon', 'Weapons'], ['armour', 'Armour'], ['shield', 'Shields'], ['head', 'Head'], ['shoulders', 'Shoulders'], ['hands', 'Gloves'], ['feet', 'Boots'], ['belt', 'Belts'], ['cloak', 'Cloaks'], ['jewellery', 'Rings and amulets'], ['arcane', 'Arcane cloth and wands']];

export function ModTables() {
  const [tab, setTab] = useState<'mods' | 'artifacts' | 'runes'>('mods'), [place, setPlace] = useState<ModTag | 'all'>('all'), [q, setQ] = useState('');
  const mods = useMemo(() => MODIFIERS.filter((m) => !m.flavor && (place === 'all' || m.tags.includes(place)) && `${m.name} ${m.text}`.toLowerCase().includes(q.toLowerCase())), [place, q]);
  const btn = (id: typeof tab, label: string) => <button type="button" className={`btn px-3 py-1 ${tab === id ? 'btn-active' : 'btn-ghost'}`} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>;
  return (
    <section className="panel space-y-3 p-3 text-xs" aria-label="Modifiers, artifacts and recipes" data-testid="mod-tables">
      <div className="flex flex-wrap gap-1">{btn('mods', `Modifiers (${MODIFIERS.filter((m) => !m.flavor).length})`)}{btn('artifacts', `Artifacts (${ARTIFACTS.length})`)}{btn('runes', 'Rune table: solutions')}</div>
      {tab === 'mods' && <>
        <div className="flex flex-wrap gap-2"><select className="rounded-md border border-ink-600 bg-ink-900 px-2 py-1" aria-label="Rolls on" value={place} onChange={(e) => setPlace(e.target.value as ModTag | 'all')}>{PLACE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><input className="rounded-md border border-ink-600 bg-ink-900 px-2 py-1" placeholder="Find a modifier …" aria-label="Find a modifier" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <p className="text-marble-400">T1 is the best tier. “Party level”: from which level an ordinary fight can drop it. “Obelisk”: from which tier.</p>
        <div className="max-h-[60vh] overflow-auto"><table className="w-full text-left"><thead className="sticky top-0 bg-ink-900 text-marble-400"><tr><th className="p-1">Modifier</th><th className="p-1">Tier</th><th className="p-1">Value</th><th className="p-1">Item level</th><th className="p-1">Party level</th><th className="p-1">Obelisk</th><th className="p-1">Weight</th></tr></thead>
          <tbody>{mods.map((m) => m.tiers.slice().reverse().map((t, i) => <tr key={`${m.id}${t.tier}`} className={i === 0 ? 'border-t border-ink-600' : 'text-marble-300'}>{i === 0 && <td className="p-1 align-top" rowSpan={m.tiers.length}><b className="text-gold-200">{m.name}</b> <span className="text-marble-500">{m.affix}</span><span className="block text-marble-200">{m.text.replace('{v}', 'X')}</span><span className="block text-[10px] text-marble-500">{m.tags.join(', ')}</span></td>}<td className="p-1">T{tierRank(m, t.tier)}</td><td className="p-1 tabular-nums">{t.min === t.max ? t.min : `${t.min}–${t.max}`}</td><td className="p-1 tabular-nums">{t.ilvl}</td><td className="p-1 tabular-nums">{levelFor(t.ilvl)}</td><td className="p-1 tabular-nums">{obeliskTierFor(t.ilvl) ?? '–'}</td><td className="p-1 tabular-nums">{t.weight}</td></tr>))}</tbody></table></div></>}
      {tab === 'artifacts' && <ul className="grid max-h-[60vh] gap-2 overflow-auto sm:grid-cols-2">{ARTIFACTS.map((a) => <li key={a.id} className="rounded-md border border-[#a4482f]/60 p-2"><b className="text-[#eba08a]">{a.name}</b> <span className="text-marble-500">{a.artifact} · from level {a.itemLevel}</span>{a.lines?.map((l) => <span key={l} className="block text-marble-200">{l}</span>)}</li>)}</ul>}
      {tab === 'runes' && <ul className="grid max-h-[60vh] gap-1 overflow-auto sm:grid-cols-2" data-testid="rune-solutions">{RECIPES.map((r) => <li key={r.id} className="flex items-center gap-2 rounded-md border border-ink-600 px-2 py-1"><span className="flex">{r.runes.map((x, i) => <Rune key={i} id={x} size={20} />)}</span><span className="flex-1"><b className="text-marble-50">{r.makes.n > 1 ? `${r.makes.n} × ` : ''}{recipeName(r)}</b><span className="block text-marble-400">{r.runes.map((x) => RUNES.find((y) => y.id === x)!.name).join(' · ')}</span></span><span className="text-right text-marble-300">{Object.entries(r.cost).map(([m, n]) => <span key={m} className="block">{n} {CURRENCIES[m as CurrencyId].name.replace('Arcane ', '')}</span>)}</span></li>)}</ul>}
    </section>
  );
}
