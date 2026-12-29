create table public.dnd_meta (key text primary key, value text not null);
create table public.dnd_classes (slug text primary key, name text not null, hit_die smallint not null, spell_ability text, saving_throws text[] not null, proficiencies text[] not null, data jsonb not null);
create table public.dnd_subclasses (slug text primary key, class_slug text not null references public.dnd_classes(slug), name text not null, flavor text, description text not null, data jsonb not null);
create table public.dnd_class_levels (slug text primary key, class_slug text not null references public.dnd_classes(slug), subclass_slug text references public.dnd_subclasses(slug), level smallint not null, proficiency_bonus smallint, cantrips_known smallint, spells_known smallint, spell_slots smallint[], feature_slugs text[] not null, data jsonb not null);
create table public.dnd_features (slug text primary key, class_slug text not null references public.dnd_classes(slug), subclass_slug text references public.dnd_subclasses(slug), parent_slug text, name text not null, level smallint not null, description text not null, data jsonb not null);
create table public.dnd_races (slug text primary key, name text not null, speed smallint not null, size text not null, ability_bonuses jsonb not null, languages text[] not null, data jsonb not null);
create table public.dnd_subraces (slug text primary key, race_slug text not null references public.dnd_races(slug), name text not null, description text not null, ability_bonuses jsonb not null, data jsonb not null);
create table public.dnd_traits (slug text primary key, name text not null, race_slugs text[] not null, subrace_slugs text[] not null, parent_slug text, description text not null, data jsonb not null);
create table public.dnd_spells (slug text primary key, name text not null, level smallint not null, school text not null, casting_time text not null, range text not null, duration text not null, components text[] not null, material text, ritual boolean not null, concentration boolean not null, class_slugs text[] not null, subclass_slugs text[] not null, description text not null, higher_level text, data jsonb not null);
create table public.dnd_monsters (slug text primary key, name text not null, size text not null, type text not null, alignment text, challenge_rating numeric not null, xp integer, hit_points integer not null, hit_points_roll text, speed jsonb not null, abilities jsonb not null, data jsonb not null);
create table public.dnd_equipment (slug text primary key, name text not null, category text not null, cost jsonb, weight numeric, description text not null, data jsonb not null);
create table public.dnd_magic_items (slug text primary key, name text not null, category text not null, rarity text not null, description text not null, data jsonb not null);
create table public.dnd_reference (category text not null, slug text not null, name text not null, description text not null, data jsonb not null, primary key (category, slug));
create index on public.dnd_subclasses (class_slug);
create index on public.dnd_class_levels (class_slug, level);
create index on public.dnd_class_levels (subclass_slug);
create index on public.dnd_features (class_slug, level);
create index on public.dnd_features (subclass_slug);
create index on public.dnd_subraces (race_slug);
create index on public.dnd_spells (level);
create index on public.dnd_spells using gin (class_slugs);
create index on public.dnd_monsters (challenge_rating);
do $$ declare t text; begin
 foreach t in array array['dnd_meta','dnd_classes','dnd_subclasses','dnd_class_levels','dnd_features','dnd_races','dnd_subraces','dnd_traits','dnd_spells','dnd_monsters','dnd_equipment','dnd_magic_items','dnd_reference'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select on public.%I to anon, authenticated', t);
  execute format('grant all on public.%I to service_role', t);
  execute format('create policy %I on public.%I for select to anon, authenticated using (true)', t||'_read', t);
 end loop; end $$;
create function public.dnd_search(q text, max_results int default 20)
returns table(kind text, slug text, name text, excerpt text)
language sql stable security invoker set search_path = '' as $$
 with a as (
  select 'spell' kind, s.slug, s.name, s.description d from public.dnd_spells s
  union all select 'feature', s.slug, s.name, s.description from public.dnd_features s
  union all select 'trait', s.slug, s.name, s.description from public.dnd_traits s
  union all select 'class', s.slug, s.name, '' from public.dnd_classes s
  union all select 'subclass', s.slug, s.name, s.description from public.dnd_subclasses s
  union all select 'race', s.slug, s.name, '' from public.dnd_races s
  union all select 'subrace', s.slug, s.name, s.description from public.dnd_subraces s
  union all select 'monster', s.slug, s.name, '' from public.dnd_monsters s
  union all select 'equipment', s.slug, s.name, s.description from public.dnd_equipment s
  union all select 'magic_item', s.slug, s.name, s.description from public.dnd_magic_items s
  union all select s.category, s.slug, s.name, s.description from public.dnd_reference s)
 select a.kind, a.slug, a.name, left(a.d, 200) from a
 where length(trim(q)) > 1 and (strpos(lower(a.name), lower(trim(q))) > 0 or strpos(lower(a.d), lower(trim(q))) > 0)
 order by (lower(a.name) = lower(trim(q))) desc, (strpos(lower(a.name), lower(trim(q))) > 0) desc, a.name
 limit least(greatest(max_results, 1), 100) $$;
revoke all on function public.dnd_search(text,int) from public;
grant execute on function public.dnd_search(text,int) to anon, authenticated, service_role;