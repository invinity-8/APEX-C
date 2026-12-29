create schema dnd_reference_poc;
comment on schema dnd_reference_poc is 'Proof of concept: D&D 5e (2014) reference data. Isolated from the APEX app; safe to drop.';
create table dnd_reference_poc.classes (
  slug text primary key, name text not null, ruleset text not null,
  hit_die smallint not null, spell_ability text, saving_throws text[] not null,
  skill_choices smallint not null, skill_options text[] not null,
  armor text[] not null, weapons text[] not null, tools text[] not null,
  multiclass_min jsonb not null, source_url text not null,
  fetched_at timestamptz not null default now());
create table dnd_reference_poc.class_levels (
  class_slug text not null references dnd_reference_poc.classes(slug) on delete cascade,
  level smallint not null check (level between 1 and 20),
  proficiency_bonus smallint not null, cantrips smallint not null,
  spell_slots smallint[] not null check (cardinality(spell_slots)=9),
  primary key (class_slug, level));
create table dnd_reference_poc.class_features (
  class_slug text not null references dnd_reference_poc.classes(slug) on delete cascade,
  name text not null, levels smallint[] not null, optional boolean not null default false,
  summary_de text not null, primary key (class_slug, name));
create table dnd_reference_poc.subclasses (
  class_slug text not null references dnd_reference_poc.classes(slug) on delete cascade,
  name text not null, sources text[] not null, primary key (class_slug, name));
alter table dnd_reference_poc.classes enable row level security;
alter table dnd_reference_poc.class_levels enable row level security;
alter table dnd_reference_poc.class_features enable row level security;
alter table dnd_reference_poc.subclasses enable row level security;