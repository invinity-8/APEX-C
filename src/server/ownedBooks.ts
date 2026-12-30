/**
 * APEX 4.4 – the group's own books (private schema dnd_owned, read through one function by the server key alone) as records of the
 * rules library. Pure: elements in, records out. Texts only ever leave the server for signed-in members of the campaign.
 */
import { slugOf } from '../game/bookSpells.js';
import type { RuleFeature, RuleTrait } from '../game/rules5e.js';

export interface OwnedElement { source: string; id: string; type: string; name: string; supports?: string; needs?: string; text?: string; links?: string[]; set?: Record<string, string>; rel?: Array<Record<string, string>> }
export interface OwnedFeat { slug: string; name: string; description: string; source: string; needs?: string }
export interface OwnedBooks {
  spells: Map<string, { description: string; higher: string | null; material: string | null }>;
  features: Map<string, RuleFeature[]>; feats: OwnedFeat[]; traits: RuleTrait[]; /** what a people is like, by slug */ peoples: Map<string, string>;
  subclasses: Map<string, string>; backgrounds: Array<{ slug: string; name: string; description: string }>; items: Map<string, { name: string; description: string; rarity: string; category: string; attunement: boolean; source: string }>;
}
const nameOf = (s: string) => s.replace(/'/g, '’').replace(/\b(Of|The|And)\b/g, (x, _y, i: number) => (i ? x.toLowerCase() : x)).trim();
const fix = (t = '') => t.replace(/\bl,(?= to a maximum)/g, '1,').trim(); // the export reads some “1” as “l”
const CLASSES = ['artificer', 'barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];

export function readOwned(all: OwnedElement[]): OwnedBooks {
  const byId = new Map(all.map((e) => [e.id, e])), of = (t: string) => all.filter((e) => e.type === t), out: OwnedBooks = { spells: new Map(), features: new Map(), feats: [], traits: [], peoples: new Map(), subclasses: new Map(), backgrounds: [], items: new Map() };
  const add = (cls: string, f: RuleFeature) => { const l = out.features.get(cls) ?? []; if (!l.some((x) => x.slug === f.slug)) l.push(f); out.features.set(cls, l); };
  const fid = (e: OwnedElement) => `own-${e.id.toLowerCase().replace(/^id_(wotc_)?/, '').replace(/[^a-z0-9]+/g, '-')}`.slice(0, 78);
  for (const e of of('Spell')) { const [text, up] = fix(e.text).split(/\n*At Higher Levels[.:]?\s*/i); out.spells.set(slugOf(e.name), { description: text.trim(), higher: up?.trim() || null, material: e.set?.materialComponent || null }); }
  /** Where exactly one of several is chosen: the choices. */
  const pick = (cls: string, sub: string | null, e: OwnedElement, level: number) => { for (const r of e.rel ?? []) {
    if (r.tag === 'select' && /Archetype Feature/.test(r.type ?? '') && (!r.number || r.number === '1') && r.optional !== 'true' && r.supports) {
        const want = r.supports, ids = want.split('|').filter((x) => /^ID_/.test(x)), words = want.split(',').map((x) => x.trim()), from = ids.length ? ids.map((x) => byId.get(x)).filter((x) => !!x) : all.filter((x) => x.type === 'Archetype Feature' && x.supports && words.every((w) => x.supports!.split(',').some((y) => y.trim() === w)));
        if (from.length > 1 && !/[()]/.test(want)) { const at = Number(r.level) || level, p = `${fid(e)}-${at}`.slice(0, 80); add(cls, { slug: p, name: nameOf(r.name ?? e.name).replace(/\s*\((level \d+)\)/i, ''), level: at, description: fix(e.text), subclassSlug: sub, parent: 'choice' }); for (const x of from) add(cls, { slug: `${fid(x!)}-${at}`.slice(0, 80), name: nameOf(x!.name), level: at, description: fix(x!.text), subclassSlug: sub, parent: p }); }
      }
  } };
  /** A feature, what it hands out in turn, and – where exactly one of several is chosen – the choices. */
  const grant = (cls: string, sub: string | null, id: string, level: number, seen = new Set<string>()) => {
    const e = byId.get(id); if (!e || seen.has(id)) return; seen.add(id);
    // what depends on an earlier choice (the kind of genie, the land of the storm) stands as a paragraph under the feature
    const depends = (e.rel ?? []).filter((r) => r.tag === 'grant' && r.id && /ARCHETYPE_FEATURE/.test(r.requirements ?? '')).map((r) => { const x = byId.get(r.id); seen.add(r.id); const which = /_(?:KIND|AURA)_([A-Z]+)$/.exec(r.requirements)?.[1]; return x?.text ? `${which ? which[0] + which.slice(1).toLowerCase() : nameOf(x.name)}: ${fix(x.text)}` : ''; }).filter(Boolean);
    if (e.text?.trim()) add(cls, { slug: fid(e), name: nameOf(e.name), level, description: [fix(e.text), ...depends].join('\n\n'), subclassSlug: sub, parent: null });
    pick(cls, sub, e, level); for (const r of e.rel ?? []) {
      if (r.tag === 'grant' && r.id && /Feature$/.test(r.type ?? '')) grant(cls, sub, r.id, Number(r.level) || level, seen);
    }
  };
  for (const e of of('Archetype')) for (const slug of e.links ?? [`${CLASSES.find((c) => (e.supports ?? '').toLowerCase().includes({ fighter: 'martial', wizard: 'arcane tradition' }[c as 'fighter'] ?? c)) ?? ''}-${slugOf(e.name)}`]) {
    const cls = CLASSES.find((c) => slug.startsWith(`${c}-`)); if (!cls) continue; out.subclasses.set(slug, fix(e.text)); pick(cls, slug, e, Math.min(...(e.rel ?? []).map((r) => Number(r.level) || 99)));
    for (const r of e.rel ?? []) if (r.tag === 'grant' && r.id && /Feature$/.test(r.type ?? '')) grant(cls, slug, r.id, Number(r.level) || 1);
  }
  for (const e of of('Class')) { const cls = slugOf(e.name); for (const r of e.rel ?? []) if (r.tag === 'grant' && r.id && r.type === 'Class Feature') grant(cls, null, r.id, Number(r.level) || 1); }
  // “Barbarian, LV03: Primal Knowledge” – the optional features of Tasha's book stand in the list with their level
  for (const e of of('Item')) { const m = /^(\w+), LV(\d+): (.+)$/.exec(e.name), cls = m?.[1].toLowerCase(); if (!m || !cls) continue; const x = all.find((y) => y.type === 'Class Feature' && y.id.toLowerCase().includes(`_${cls}_`) && nameOf(y.name).replace(/ \(.*\)$/, '') === nameOf(m[3])); if (x?.text) add(cls, { slug: fid(x), name: nameOf(x.name).replace(/ \(.*\)$/, ''), level: Number(m[2]), description: fix(x.text), subclassSlug: null, parent: null, optional: true }); }
  for (const e of of('Class Feature')) { const s = e.supports ?? ''; if (/^Fighting Style/.test(s)) for (const [cls, level] of [['fighter', 1], ['paladin', 2], ['ranger', 2]] as const) if (s.toLowerCase().includes(cls)) add(cls, { slug: `${fid(e)}-${cls}`.slice(0, 80), name: `Fighting Style: ${nameOf(e.name)}`, level, description: fix(e.text), subclassSlug: null, parent: `${cls}-fighting-style` }); }
  out.feats = of('Feat').map((e) => ({ slug: slugOf(e.name), name: nameOf(e.name), description: fix(e.text), source: e.source, ...(e.needs ? { needs: e.needs } : {}) }));
  const people = (e: OwnedElement) => slugOf(e.type === 'Race Variant' ? `${e.name} ${e.supports ?? ''}` : e.name);
  for (const t of ['Race', 'Sub Race', 'Race Variant']) for (const e of of(t)) { const slug = people(e); if (e.text) out.peoples.set(slug, fix(e.text)); for (const r of e.rel ?? []) { const x = r.tag === 'grant' && r.type === 'Racial Trait' && r.id ? byId.get(r.id) : undefined; if (x?.text) out.traits.push({ slug: fid(x), name: nameOf(x.name), races: t === 'Sub Race' ? [] : [slug], subraces: t === 'Sub Race' ? [slug] : [], description: fix(x.text) }); } }
  for (const e of of('Background')) out.backgrounds.push({ slug: slugOf(e.name), name: nameOf(e.name), description: fix(e.text) });
  for (const e of of('Magic Item')) out.items.set(slugOf(e.name), { name: nameOf(e.name), description: fix(e.text), rarity: e.set?.rarity ?? '', category: e.set?.type ?? 'Wondrous Items', attunement: e.set?.attunement === 'true', source: e.source });
  return out;
}
