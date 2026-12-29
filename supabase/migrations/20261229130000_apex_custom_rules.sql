-- ============================================================================
-- APEX 3.7 – the group's own rules entries (subclasses, spells, features).
-- Additive only: one new table, nothing existing is touched.
--
-- * Private to the campaign: only signed-in members read them, through the APEX
--   server (/api/apex?op=rules). Browsers (anon, authenticated) get no access at
--   all, exactly like the other apex_ tables.
-- * "data" holds short notes in the group's own words (note, dice, action type,
--   range, uses, book, page) – no rules text is copied from books.
-- ============================================================================

create table if not exists public.apex_custom_rules (
  id            uuid primary key default gen_random_uuid(),
  campaign_id   uuid not null references public.apex_campaigns(id) on delete cascade,
  author_id     uuid,
  author_key    text not null default '' check (length(author_key) <= 40),
  kind          text not null check (kind in ('subclass', 'spell', 'feature')),
  name          text not null check (length(name) between 1 and 120),
  class_slug    text check (length(class_slug) <= 60),
  subclass_slug text check (length(subclass_slug) <= 120),
  level         smallint not null default 0 check (level between 0 and 20),
  data          jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 8192),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists apex_custom_rules_campaign_idx on public.apex_custom_rules (campaign_id, kind, class_slug, level);

alter table public.apex_custom_rules enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.apex_custom_rules from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on table public.apex_custom_rules to service_role;
  end if;
end $$;
