create schema dnd_owned;
revoke all on schema dnd_owned from public, anon, authenticated, service_role;
comment on schema dnd_owned is 'Private, user-supplied D&D source XML. Not intended for public Data API.';
create table dnd_owned.source_files (
  source text not null,
  archive_name text not null,
  file_path text not null,
  sha256 text not null,
  element_count integer not null check (element_count >= 0),
  xml_text text not null,
  imported_at timestamptz not null default now(),
  primary key (source, file_path)
);
create table dnd_owned.elements (
  source text not null,
  element_id text not null,
  element_type text not null,
  name text not null,
  declared_source text,
  file_path text not null,
  ordinal integer not null check (ordinal >= 0),
  description_text text not null,
  supports text,
  prerequisites text,
  attributes jsonb not null,
  setters jsonb not null,
  relationships jsonb not null,
  raw_xml text not null,
  sha256 text not null,
  imported_at timestamptz not null default now(),
  primary key (source, element_id),
  foreign key (source,file_path) references dnd_owned.source_files(source,file_path)
);
create index dnd_owned_elements_type_name_idx on dnd_owned.elements (element_type, name);
create index dnd_owned_elements_source_file_idx on dnd_owned.elements (source, file_path);
create table dnd_owned.reference_links (
  catalogue_relation text not null check (catalogue_relation in ('dnd_reference','dnd_subclass_index')),
  catalogue_category text not null,
  catalogue_slug text not null,
  source text not null,
  element_id text not null,
  match_kind text not null check (match_kind in ('exact','alias','related','partial')),
  primary key (catalogue_relation,catalogue_category,catalogue_slug,source,element_id),
  foreign key (source,element_id) references dnd_owned.elements(source,element_id)
);
create index dnd_owned_reference_links_element_idx on dnd_owned.reference_links (source,element_id);
alter table dnd_owned.source_files enable row level security;
alter table dnd_owned.elements enable row level security;
alter table dnd_owned.reference_links enable row level security;
revoke all on all tables in schema dnd_owned from public, anon, authenticated, service_role;
comment on table dnd_owned.elements is 'One structured element per user-supplied XML element; original file and original element XML preserved. No public grants.';
comment on table dnd_owned.reference_links is 'Links to existing public metadata indices, with no protected text in public tables.';
