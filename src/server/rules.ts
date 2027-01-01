/**
 * APEX 3.7 – the rules library on the server (op `rules`): reads the dnd_* tables (SRD 5.1, never written by the app),
 * keeps them in memory for an hour and hands out small typed records; the raw `data` column is only read for the
 * detail view of one entry. Own entries of the group live in apex_custom_rules and never leave the campaign.
 */
import type { AuthUser, Repo } from './repo.js';
import type { ClassBook, CustomRule, RuleBonus, RuleClass, RuleMonster, RuleRef, RulesCore, RuleSpell, RuleSpellFull, RuleSubclass, RuleThing } from '../game/rules5e.js';
import { onTheMap, parseCustom, seeBook, SOURCE_BOOK, spellPlay, toSheetSpell } from '../game/rules5e.js';
import { readOwned, type OwnedBooks, type OwnedElement } from './ownedBooks.js';
import { ARTIFICER, artificerBook } from '../game/artificer.js';
import { FEATS } from '../game/featList.js';
import { BOOK_SPELLS, slugOf } from '../game/bookSpells.js';
import { BOOK_ITEMS, BOOK_RACES, BOOK_SUBCLASSES, BOOK_SUBRACES } from '../game/bookThings.js';

export const RULE_TABLES = ['dnd_meta', 'dnd_classes', 'dnd_subclasses', 'dnd_class_levels', 'dnd_features', 'dnd_races', 'dnd_subraces', 'dnd_traits', 'dnd_spells', 'dnd_monsters', 'dnd_equipment', 'dnd_magic_items', 'dnd_reference', 'dnd_subclass_index'] as const;
export type RuleTable = (typeof RULE_TABLES)[number];
export type Row = Record<string, unknown>;
export interface CustomRow { id: string; author_id: string | null; author_key: string; kind: string; name: string; class_slug: string | null; subclass_slug: string | null; level: number; data: Record<string, unknown>; updated_at: string }
export interface RulesStore {
  /** Every row (more than the API's 1000 are fetched in pages). */
  all(table: RuleTable, columns: string, order: string): Promise<Row[]>;
  one(table: RuleTable, match: Record<string, string>): Promise<Row | null>;
  search(q: string, max: number): Promise<Array<{ kind: string; slug: string; name: string; excerpt: string }>>;
  /** APEX 4.4 – the group's own books; null: the database has no such door (yet). */
  owned?(): Promise<OwnedElement[] | null>;
  /** null: the table does not exist (yet). */
  customs(campaignId: string): Promise<CustomRow[] | null>;
  saveCustom(campaignId: string, id: string | null, row: Omit<CustomRow, 'id' | 'updated_at'>): Promise<CustomRow | null>;
  removeCustom(campaignId: string, id: string): Promise<boolean>;
}
type Reply = { status: number; body: unknown };
const fail = (status: number, error: string): Reply => ({ status, body: { error } });
const HOUR = 3600_000;
let cache = new WeakMap<object, Map<string, { at: number; value: Promise<unknown> }>>();
export const forgetRules = () => { cache = new WeakMap(); };
/** One load per hour and server instance; a failed load is not remembered. */
function kept<T>(store: RulesStore, key: string, load: () => Promise<T>): Promise<T> {
  let m = cache.get(store); if (!m) cache.set(store, (m = new Map()));
  const hit = m.get(key); if (hit && Date.now() - hit.at < HOUR) return hit.value as Promise<T>;
  const value = load(); m.set(key, { at: Date.now(), value }); value.catch(() => m!.delete(key)); return value;
}
const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v)), list = (v: unknown) => (Array.isArray(v) ? v.map(s) : []), n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const bonuses = (v: unknown): RuleBonus[] => (Array.isArray(v) ? v.flatMap((b) => { const o = b as { bonus?: number; ability_score?: { index?: string } }; return o?.ability_score?.index ? [{ ability: o.ability_score.index, bonus: Number(o.bonus) || 0 }] : []; }) : []);

/** The book a row names in its data (rows of later books the group has put into its own database). */
const bookOf = (v: unknown): string | undefined => { const t = s(v).trim(); if (!t || /srd/i.test(t)) return undefined; return Object.entries(SOURCE_BOOK).find(([k, n]) => t === k || n.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(n.toLowerCase().replace(/’/g, "'").split("'")[0]))?.[0] ?? t.slice(0, 60); };
const owned = (st: RulesStore) => kept(st, 'owned', async () => readOwned((await st.owned?.()) ?? []));
const spells = (st: RulesStore) => kept(st, 'spells', async (): Promise<RuleSpellFull[]> => {
  const own = (await st.all('dnd_spells', 'slug,name,level,school,casting_time,range,duration,components,material,ritual,concentration,class_slugs,subclass_slugs,description,higher_level,source:data->>source', 'slug')).map((r) => {
    const x = { slug: s(r.slug), name: s(r.name), level: Number(r.level), school: s(r.school), castingTime: s(r.casting_time), range: s(r.range), duration: s(r.duration), components: list(r.components), material: r.material ? s(r.material) : null, ritual: !!r.ritual, concentration: !!r.concentration, classes: list(r.class_slugs), subclasses: list(r.subclass_slugs), description: s(r.description), higher: r.higher_level ? s(r.higher_level) : null, ...(bookOf(r.source) ? { source: bookOf(r.source) } : {}) };
    return { ...x, play: spellPlay(toSheetSpell(x, '')) };
  });
  // APEX 4.2 – the later books by name and numbers; what the database itself holds comes first
  const have = new Set(own.map((x) => slugOf(x.name)));
  const texts = (await owned(st)).spells;
  return [...own, ...BOOK_SPELLS.filter((b) => !have.has(b.slug)).map((b): RuleSpellFull => { const x = { slug: b.slug, name: b.name, level: b.level, school: b.school, castingTime: b.time, range: b.range, duration: b.duration, components: b.components, material: null, ritual: b.ritual, concentration: b.concentration, classes: b.classes, subclasses: [], description: '', higher: null, source: b.book }, sheet = toSheetSpell(x, ''), text = texts.get(b.slug); return { ...x, ...(text ? { description: text.description, higher: text.higher, material: text.material } : {}), play: spellPlay(sheet), map: onTheMap(sheet) }; })];
});
const srdCore = (st: RulesStore) => kept(st, 'core', async (): Promise<Omit<RulesCore, 'own' | 'ownReady'>> => {
  const mine = await owned(st);
  const [meta, classes, subs, index, races, subraces, traits, ref, levels] = await Promise.all([st.all('dnd_meta', 'key,value', 'key'), st.all('dnd_classes', '*', 'slug'), st.all('dnd_subclasses', 'slug,class_slug,name,flavor,description', 'slug'), st.all('dnd_subclass_index', '*', 'slug').catch(() => []), st.all('dnd_races', '*', 'slug'), st.all('dnd_subraces', 'slug,race_slug,name,description,ability_bonuses', 'slug'), st.all('dnd_traits', 'slug,name,race_slugs,subrace_slugs,parent_slug,description', 'slug'), st.all('dnd_reference', 'category,slug,name,description', 'slug'), st.all('dnd_class_levels', 'class_slug,subclass_slug,level,feature_slugs', 'slug')]);
  const by = (k: string) => s(meta.find((m) => m.key === k)?.value);
  const first = (cls: string) => Math.min(...levels.filter((l) => l.class_slug === cls && l.subclass_slug && list(l.feature_slugs).length).map((l) => Number(l.level)), 3);
  const skillChoice = (d: unknown): RuleClass['skills'] => {
    for (const p of ((d as { proficiency_choices?: unknown[] })?.proficiency_choices ?? []) as Array<{ choose?: number; from?: { options?: Array<{ item?: { name?: string } }> } }>) { const from = (p.from?.options ?? []).map((o) => o.item?.name ?? '').filter((x) => x.startsWith('Skill: ')).map((x) => x.slice(7)); if (from.length) return { choose: Number(p.choose) || 0, from }; }
    return null;
  };
  const refs = (c: string) => ref.filter((r) => r.category === c).map((r) => ({ slug: s(r.slug), name: s(r.name), description: s(r.description) }));
  return {
    attribution: by('attribution'), ruleset: by('ruleset'),
    classes: [...classes.map((c) => ({ slug: s(c.slug), name: s(c.name), hitDie: Number(c.hit_die), spellAbility: c.spell_ability ? s(c.spell_ability).toLowerCase() : null, saves: list(c.saving_throws).map((x) => x.toLowerCase()), proficiencies: list(c.proficiencies).filter((p) => !p.startsWith('Saving Throw')), skills: skillChoice(c.data), subclassAt: first(s(c.slug)) })), ...(classes.some((c) => c.slug === 'artificer') ? [] : [ARTIFICER])].sort((a, b) => a.name.localeCompare(b.name)),
    subclasses: [...subs.map((r): RuleSubclass => ({ slug: s(r.slug), classSlug: s(r.class_slug), name: s(r.name), source: 'SRD', flavor: s(r.flavor), description: s(r.description), featureLevels: [...new Set(levels.filter((l) => l.subclass_slug === r.slug && list(l.feature_slugs).length).map((l) => Number(l.level)))].sort((a, b) => a - b) })), ...index.map((r): RuleSubclass => ({ slug: s(r.slug), classSlug: s(r.class_slug), name: s(r.name), source: r.source === 'TCoE' ? 'TCoE' : 'XGtE', featureLevels: (Array.isArray(r.feature_levels) ? r.feature_levels : []).map(Number) })), ...BOOK_SUBCLASSES.filter((b) => !subs.some((q) => q.class_slug === b.classSlug && s(q.name).toLowerCase() === b.name.toLowerCase()) && !index.some((q) => q.slug === b.slug))].map((x) => (x.source !== 'SRD' && mine.subclasses.get(x.slug) ? { ...x, description: mine.subclasses.get(x.slug) } : x)),
    races: [...races.map((r) => { const d = (r.data ?? {}) as { alignment?: string; size_description?: string; age?: string; ability_bonus_options?: { choose?: number } }; return { slug: s(r.slug), name: s(r.name), speed: Number(r.speed), size: s(r.size), bonuses: bonuses(r.ability_bonuses), ...(d.ability_bonus_options?.choose ? { choose: d.ability_bonus_options.choose } : {}), languages: list(r.languages), about: [d.size_description, d.age].filter(Boolean).join(' ') }; }), ...BOOK_RACES.filter((b) => !races.some((q) => q.slug === b.slug)).map((b) => (mine.peoples.get(b.slug) ? { ...b, about: mine.peoples.get(b.slug)!.slice(0, 1200) } : b))],
    subraces: [...subraces.map((r) => ({ slug: s(r.slug), raceSlug: s(r.race_slug), name: s(r.name), description: s(r.description), bonuses: bonuses(r.ability_bonuses) })), ...BOOK_SUBRACES.filter((b) => !subraces.some((q) => q.slug === b.slug)).map((b) => (mine.peoples.get(b.slug) ? { ...b, description: mine.peoples.get(b.slug)!.slice(0, 1200) } : b))],
    traits: [...traits.filter((t) => !t.parent_slug).map((t) => ({ slug: s(t.slug), name: s(t.name), races: list(t.race_slugs), subraces: list(t.subrace_slugs), description: s(t.description) })), ...mine.traits],
    backgrounds: [...refs('backgrounds'), ...mine.backgrounds],
    // the text of the group's own book, else what the app does with the feat in its own words
    feats: FEATS.map((f) => { const own = mine.feats.find((x) => x.slug === f.slug), srd = refs('feats').find((x) => x.slug === f.slug); return { slug: f.slug, name: f.name, source: srd ? 'SRD' : f.book, ...(f.needs ? { needs: f.needs } : {}), description: own?.description || srd?.description || '' }; }),
  };
});
const classBook = (st: RulesStore, slug: string) => kept(st, `class:${slug}`, async (): Promise<ClassBook> => {
  const more = (await owned(st)).features.get(slug) ?? []; if (slug === 'artificer') return artificerBook(more);
  const [levels, features] = await Promise.all([kept(st, 'levels', () => st.all('dnd_class_levels', 'slug,class_slug,subclass_slug,level,proficiency_bonus,cantrips_known,spells_known,spell_slots,feature_slugs,data', 'slug')), kept(st, 'features', () => st.all('dnd_features', 'slug,class_slug,subclass_slug,parent_slug,name,level,description', 'slug'))]);
  const mine = levels.filter((l) => l.class_slug === slug), sub: Record<string, number[]> = {};
  for (const l of mine) if (l.subclass_slug) (sub[s(l.subclass_slug)] ??= []).push(Number(l.level));
  return { slug, subclassLevels: sub,
    levels: mine.filter((l) => !l.subclass_slug).map((l) => ({ level: Number(l.level), pb: Number(l.proficiency_bonus), cantrips: n(l.cantrips_known), known: n(l.spells_known), slots: (Array.isArray(l.spell_slots) ? l.spell_slots : []).map(Number), specific: ((l.data as { class_specific?: Record<string, unknown> })?.class_specific ?? {}) })).sort((a, b) => a.level - b.level),
    features: [...features.filter((x) => x.class_slug === slug).map((x) => ({ slug: s(x.slug), name: s(x.name), level: Number(x.level), description: s(x.description), subclassSlug: x.subclass_slug ? s(x.subclass_slug) : null, parent: x.parent_slug ? s(x.parent_slug) : null })), ...more.map((f) => { const p = f.parent && features.find((x) => x.class_slug === slug && Number(x.level) === f.level && s(x.slug) === f.parent); return f.parent === `${slug}-fighting-style` && !p ? { ...f, parent: null, optional: true } : f; })].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)) };
});
const customOf = (r: CustomRow, user: AuthUser): CustomRule => ({ id: r.id, kind: r.kind as CustomRule['kind'], name: r.name, classSlug: r.class_slug, subclassSlug: r.subclass_slug, level: r.level, data: r.data as CustomRule['data'], author: r.author_key, mine: user.role === 'gm' || r.author_id === user.id, updatedAt: r.updated_at });
const own = async (st: RulesStore, user: AuthUser) => { const rows = await st.customs(user.campaignId); return { own: (rows ?? []).map((r) => customOf(r, user)), ownReady: rows !== null }; };

/** The later books answer the search, too. */
const fromBooks = (q: string) => { const t = q.toLowerCase(), hit = (n: string) => n.toLowerCase().replace(/’/g, "'").includes(t.replace(/’/g, "'")), see = (b?: string) => seeBook({}, SOURCE_BOOK[b ?? '']); return [...BOOK_SPELLS.filter((x) => hit(x.name)).map((x) => ({ kind: 'spell', slug: x.slug, name: x.name, excerpt: see(x.book) })), ...BOOK_ITEMS.filter((x) => hit(x.name)).map((x) => ({ kind: 'magic_item', slug: x.slug, name: x.name, excerpt: see(x.source) })), ...BOOK_RACES.filter((x) => hit(x.name)).map((x) => ({ kind: 'race', slug: x.slug, name: x.name, excerpt: see(x.source) }))]; };

/** What stands in the texts of the group's own books, not only in their names. */
const fromOwned = (q: string, o: OwnedBooks) => { const t = q.toLowerCase().replace(/'/g, '’'), cut = (d: string) => { const i = d.toLowerCase().indexOf(t); return d.slice(Math.max(0, i - 60), Math.max(0, i - 60) + 180); }, named = new Set(fromBooks(q).map((x) => `${x.kind}:${x.slug}`)); return [...[...o.items].filter(([k, x]) => !named.has(`magic_item:${k}`) && `${x.name} ${x.description}`.toLowerCase().includes(t)).map(([slug, x]) => ({ kind: 'magic_item', slug, name: x.name, excerpt: cut(x.description) })), ...[...o.spells].filter(([k, x]) => !named.has(`spell:${k}`) && x.description.toLowerCase().includes(t)).map(([slug, x]) => ({ kind: 'spell', slug, name: BOOK_SPELLS.find((b) => b.slug === slug)?.name ?? slug, excerpt: cut(x.description) }))]; };

export async function rulesRequest(user: AuthUser, method: string, query: Record<string, string | undefined>, body: unknown, repo: Repo): Promise<Reply> {
  const st = repo.rules; if (!st) return fail(503, 'The rules library is not available.');
  if (method === 'POST') {
    const b = body as Record<string, unknown> | null, id = typeof b?.id === 'string' && /^[0-9a-f-]{36}$/i.test(b.id) ? b.id : null;
    const rows = await st.customs(user.campaignId); if (!rows) return fail(503, 'Own entries need the database update of version 3.7.');
    const old = id ? rows.find((r) => r.id === id) : undefined;
    if (id && !old) return fail(404, 'This entry no longer exists.');
    if (old && user.role !== 'gm' && old.author_id !== user.id) return fail(403, 'Only its author or the GM changes this entry.');
    if (b?.action === 'delete') { if (!id) return fail(400, 'Which entry?'); await st.removeCustom(user.campaignId, id); return { status: 200, body: { ok: true } }; }
    if (b?.action !== 'save') return fail(400, 'Unknown rules action.');
    const x = parseCustom(b.entry); if (typeof x === 'string') return fail(400, x);
    if (!old && rows.length >= 600) return fail(409, 'The library of own entries is full.');
    const saved = await st.saveCustom(user.campaignId, id, { author_id: old?.author_id ?? user.id, author_key: old?.author_key ?? user.displayName, kind: x.kind, name: x.name, class_slug: x.classSlug, subclass_slug: x.subclassSlug, level: x.level, data: x.data as Record<string, unknown> });
    return saved ? { status: 200, body: { entry: customOf(saved, user) } } : fail(409, 'This entry changed at the same time – look again.');
  }
  if (method !== 'GET') return fail(405, 'Method not allowed.');
  // APEX 4.8 – monsters and magic items are the GM's book; players get what their own character is built from
  if (user.role !== 'gm' && ['monsters', 'things', 'search', 'detail'].includes(query.part ?? '')) return fail(403, 'This part of the library is the Game Master’s.');
  const slug = query.slug && /^[a-z0-9][a-z0-9-]{0,80}$/.test(query.slug) ? query.slug : null;
  switch (query.part) {
    case 'core': { const [c, o] = await Promise.all([srdCore(st), own(st, user)]); return { status: 200, body: { ...c, ...o } satisfies RulesCore }; }
    case 'own': return { status: 200, body: await own(st, user) };
    case 'class': return slug ? { status: 200, body: await classBook(st, slug) } : fail(400, 'Which class?');
    case 'spells': return { status: 200, body: { spells: (await spells(st)).map(({ description: _d, higher: _h, material: _m, map: _p, ...x }): RuleSpell => { void _p; void _d; void _h; void _m; return x; }) } };
    case 'spell': { const want = (query.slugs ?? slug ?? '').split(',').slice(0, 60), all = await spells(st); return { status: 200, body: { spells: all.filter((x) => want.includes(x.slug)) } }; }
    case 'monsters': return { status: 200, body: { monsters: await kept(st, 'monsters', async (): Promise<RuleMonster[]> => (await st.all('dnd_monsters', 'slug,name,size,type,alignment,challenge_rating,xp,hit_points', 'slug')).map((r) => ({ slug: s(r.slug), name: s(r.name), size: s(r.size), type: s(r.type), alignment: r.alignment ? s(r.alignment) : null, cr: Number(r.challenge_rating), xp: n(r.xp), hp: Number(r.hit_points) }))) } };
    case 'things': return { status: 200, body: await kept(st, 'things', async () => {
      const mine = (await owned(st)).items, [gear, magic, ref] = await Promise.all([st.all('dnd_equipment', 'slug,name,category,cost', 'slug'), st.all('dnd_magic_items', 'slug,name,category,rarity,source:data->>source', 'slug'), st.all('dnd_reference', 'category,slug,name', 'slug')]);
      return { gear: gear.map((r): RuleThing => { const c = r.cost as { quantity?: number; unit?: string } | null; return { slug: s(r.slug), name: s(r.name), category: s(r.category), ...(c?.quantity ? { note: `${c.quantity} ${c.unit ?? ''}` } : {}) }; }), magic: [...magic.map((r): RuleThing => ({ slug: s(r.slug), name: s(r.name), category: s(r.category), note: s(r.rarity), ...(bookOf(r.source) ? { source: bookOf(r.source) } : {}) })), ...BOOK_ITEMS.filter((b) => !magic.some((q) => slugOf(s(q.name)) === b.slug) && !mine.has(b.slug)), ...[...mine].filter(([slug]) => !magic.some((q) => slugOf(s(q.name)) === slug)).map(([slug, x]): RuleThing => ({ slug, name: x.name, category: x.category, note: x.rarity, source: x.source }))].sort((a, b) => a.name.localeCompare(b.name)), reference: ref.map((r): RuleRef => ({ category: s(r.category), slug: s(r.slug), name: s(r.name) })) };
    }) };
    case 'detail': {
      const T: Record<string, RuleTable> = { monster: 'dnd_monsters', equipment: 'dnd_equipment', magic_item: 'dnd_magic_items', feature: 'dnd_features', trait: 'dnd_traits', race: 'dnd_races', subrace: 'dnd_subraces', class: 'dnd_classes', subclass: 'dnd_subclasses', spell: 'dnd_spells' }, kind = query.kind ?? '';
      if (!slug || !/^[a-z_]{2,30}$/.test(kind)) return fail(400, 'Which entry?');
      const row = await kept(st, `detail:${kind}:${slug}`, () => (T[kind] ? st.one(T[kind], { slug }) : st.one('dnd_reference', { category: kind, slug })));
      // a thing or people of a later book the database has no row for
      if (!row) { const mine = await owned(st), it = kind === 'magic_item' ? mine.items.get(slug) : undefined, folk = kind === 'race' || kind === 'subrace' ? mine.peoples.get(slug) : undefined; if (it) return { status: 200, body: { entry: { slug, name: it.name, category: it.category, rarity: `${it.rarity}${it.attunement ? ' (requires attunement)' : ''}`, description: it.description, source: SOURCE_BOOK[it.source] } } }; if (folk) { const q = BOOK_RACES.find((x) => x.slug === slug) ?? BOOK_SUBRACES.find((x) => x.slug === slug); return { status: 200, body: { entry: { slug, name: q?.name ?? slug, ...('size' in (q ?? {}) ? { size: (q as { size: string }).size, speed: (q as { speed: number }).speed } : {}), description: [folk, ...mine.traits.filter((x) => x.races.includes(slug) || x.subraces.includes(slug)).map((x) => `${x.name}. ${x.description}`)].join('\n\n') } } }; }
        const t = kind === 'magic_item' ? BOOK_ITEMS.find((x) => x.slug === slug) : undefined, q = kind === 'race' ? BOOK_RACES.find((x) => x.slug === slug) : undefined; if (t) return { status: 200, body: { entry: { slug, name: t.name, category: t.category, rarity: t.note, description: seeBook({}, SOURCE_BOOK[t.source!]) } } }; if (q) return { status: 200, body: { entry: { slug, name: q.name, size: q.size, speed: q.speed, description: `${q.about}\n${seeBook({}, SOURCE_BOOK[q.source!])}` } } }; if (kind === 'spell' && BOOK_SPELLS.some((x) => x.slug === slug)) return { status: 200, body: { entry: { slug } } }; }
      return row ? { status: 200, body: { entry: row } } : fail(404, 'Not in the rules library.');
    }
    case 'search': { const q = (query.q ?? '').trim().slice(0, 60); return { status: 200, body: { results: q.length < 2 ? [] : [...(await st.search(q, 60)).filter((x) => !/^supplement_/.test(x.kind)), ...fromBooks(q), ...fromOwned(q, await owned(st))].slice(0, 80) } }; }
    default: return fail(400, 'Unknown part of the rules library.');
  }
}
