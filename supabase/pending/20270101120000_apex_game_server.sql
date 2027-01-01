-- ============================================================================
-- APEX – persistent game server: one writer, a lease with a fencing token, saving in one transaction.
--
-- NOT in supabase/migrations on purpose: everything in that folder is applied to PRODUCTION by the Supabase GitHub
-- integration as soon as it reaches main. This file is moved there only after the owner's explicit OK (docs/GAME_SERVER.md).
--
-- Additive. After applying it nothing changes: the writer stays 'vercel' and every existing function works as before.
--   apex_private.server_lease      one row: who may write (mode), the fencing token and when the lease ends
--   apex_private.guard_writer()    trigger on every APEX table: in mode 'server' a write without the current token fails,
--                                  whichever function or old deployment it comes from
--   apex_private.set_writer(text)  the switch (database owners only): 'server' or 'vercel'
--   apex_server_acquire/renew/release, apex_server_load, apex_server_flush   for the game server's key only
-- ============================================================================

create table if not exists apex_private.server_lease (
  id          boolean primary key default true check (id),
  mode        text not null default 'vercel' check (mode in ('vercel', 'server')),
  token       bigint not null default 0,
  owner       text,
  acquired_at timestamptz,
  renewed_at  timestamptz,
  expires_at  timestamptz
);
insert into apex_private.server_lease (id) values (true) on conflict (id) do nothing;

-- The last batch of every campaign: a batch whose answer was lost is sent again and must not be applied twice.
create table if not exists apex_private.server_batches (
  campaign_id uuid primary key references public.apex_campaigns(id) on delete cascade,
  batch_id    uuid not null,
  token       bigint not null,
  version     bigint,
  saved_at    timestamptz not null default now()
);
alter table apex_private.server_lease enable row level security;
alter table apex_private.server_batches enable row level security;
revoke all on apex_private.server_lease, apex_private.server_batches from public;

-- ---------------------------------------------------------------- fencing
-- FOR SHARE: while a write is under way nobody can take the lease or switch the writer. Whoever gets the lease afterwards
-- reads everything that was written before, and nothing can be written with the old token any more.
create or replace function apex_private.guard_writer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l apex_private.server_lease%rowtype; given text;
begin
  select * into l from apex_private.server_lease where id for share;
  if l.mode = 'server' then
    given := nullif(current_setting('apex.fence', true), '');
    if given is null then given := nullif(current_setting('request.headers', true), '')::json ->> 'x-apex-fence'; end if;
    if given is distinct from l.token::text then
      raise exception 'apex:fenced – only the game server writes now (table %)', tg_table_name using errcode = 'P0001';
    end if;
  end if;
  return null;
end $$;
revoke all on function apex_private.guard_writer() from public;

-- Every APEX table. Not guarded: the schema version, setup codes (created by the owner in the SQL editor) and the asset catalog.
create or replace function apex_private.install_writer_guard() returns integer
language plpgsql security definer set search_path = '' as $$
declare t text; n integer := 0;
begin
  for t in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind = 'r' and c.relname like 'apex\_%'
      and c.relname not in ('apex_schema_info', 'apex_setup_codes') and c.relname not like 'apex\_%asset\_pack%' order by 1
  loop
    execute format('create or replace trigger apex_writer_guard before insert or update or delete on public.%I for each statement execute function apex_private.guard_writer()', t);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function apex_private.install_writer_guard() from public;
select apex_private.install_writer_guard();

-- The switch. Back to Vercel is refused while a game server still holds the lease (it would lose what it has not saved yet);
-- p_force is for a server that is gone for good.
create or replace function apex_private.set_writer(p_mode text, p_force boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare l apex_private.server_lease%rowtype;
begin
  if p_mode not in ('vercel', 'server') then raise exception 'The writer is ''vercel'' or ''server''.'; end if;
  perform apex_private.install_writer_guard();
  select * into l from apex_private.server_lease where id for update;
  if p_mode = 'vercel' and l.mode = 'server' and l.expires_at > now() and not p_force then
    raise exception 'The game server "%" is still running (lease until %). Stop it first, it saves everything when it stops.', l.owner, l.expires_at;
  end if;
  update apex_private.server_lease set mode = p_mode, token = token + 1, owner = null, expires_at = null where id;
  return 'writer: ' || p_mode;
end $$;
revoke all on function apex_private.set_writer(text, boolean) from public;

-- ---------------------------------------------------------------- lease
create or replace function public.apex_server_acquire(p_owner text, p_ttl integer default 15) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l apex_private.server_lease%rowtype; ttl interval := make_interval(secs => greatest(5, least(p_ttl, 120)));
begin
  select * into l from apex_private.server_lease where id for update;
  if l.mode <> 'server' then return jsonb_build_object('ok', false, 'mode', l.mode); end if;
  if l.expires_at > now() and l.owner is distinct from p_owner then
    return jsonb_build_object('ok', false, 'mode', l.mode, 'waitMs', ceil(extract(epoch from l.expires_at - now()) * 1000));
  end if;
  update apex_private.server_lease set token = token + 1, owner = left(p_owner, 120), acquired_at = now(), renewed_at = now(), expires_at = now() + ttl where id returning * into l;
  return jsonb_build_object('ok', true, 'mode', l.mode, 'token', l.token);
end $$;

-- Renewing works after the end, too, as long as nobody else has taken the lease (the database was away for a while).
create or replace function public.apex_server_renew(p_token bigint, p_ttl integer default 15) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update apex_private.server_lease set renewed_at = now(), expires_at = now() + make_interval(secs => greatest(5, least(p_ttl, 120))) where id and mode = 'server' and token = p_token;
  return found;
end $$;

create or replace function public.apex_server_release(p_token bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update apex_private.server_lease set token = token + 1, owner = null, expires_at = null where id and mode = 'server' and token = p_token;
  return found;
end $$;

-- ---------------------------------------------------------------- loading: one consistent picture of a campaign
create or replace function public.apex_server_load(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
select case when not exists (select 1 from public.apex_campaigns where id = p_campaign) then null else jsonb_build_object(
  'campaign', (select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'sync_topic', c.sync_topic) from public.apex_campaigns c where c.id = p_campaign),
  'state', (select s.state from public.apex_game_states s where s.campaign_id = p_campaign),
  'version', (select s.version from public.apex_game_states s where s.campaign_id = p_campaign),
  'profiles', coalesce((select jsonb_agg(to_jsonb(p) - 'email' order by p.sort) from public.apex_profiles p where p.campaign_id = p_campaign), '[]'),
  'credentials', coalesce((select jsonb_agg(k.profile_key) from public.apex_profile_credentials k where k.campaign_id = p_campaign), '[]'),
  'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role, 'email', m.email, 'last_seen_at', m.last_seen_at) order by m.created_at) from public.apex_campaign_members m where m.campaign_id = p_campaign), '[]'),
  'assignments', coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'scene_id', a.scene_id, 'revision', a.revision, 'spawn_x', a.spawn_x, 'spawn_y', a.spawn_y)) from public.apex_scene_assignments a where a.campaign_id = p_campaign), '[]'),
  'scenes', coalesce((select jsonb_agg(to_jsonb(s) - 'campaign_id') from public.apex_scenes s where s.campaign_id = p_campaign), '[]'),
  'tokens', coalesce((select jsonb_agg(to_jsonb(t) - 'campaign_id') from public.apex_scene_tokens t where t.campaign_id = p_campaign), '[]'),
  'ledgers', coalesce((select jsonb_agg(to_jsonb(l) - 'campaign_id') from public.apex_scene_ledgers l where l.campaign_id = p_campaign), '[]'),
  'budgets', coalesce((select jsonb_agg(to_jsonb(b) - 'campaign_id') from public.apex_scene_budgets b where b.campaign_id = p_campaign), '[]'),
  'clock', (select jsonb_build_object('round_epoch', k.round_epoch, 'hour_epoch', k.hour_epoch) from public.apex_scene_clocks k where k.campaign_id = p_campaign),
  'exploration', coalesce((select jsonb_agg(to_jsonb(e) - 'campaign_id') from public.apex_scene_exploration e where e.campaign_id = p_campaign), '[]'),
  'vision', coalesce((select jsonb_agg(to_jsonb(v) - 'campaign_id') from public.apex_scene_vision v where v.campaign_id = p_campaign), '[]'),
  'locations', coalesce((select jsonb_agg(to_jsonb(l) - 'campaign_id') from public.apex_party_locations l where l.campaign_id = p_campaign), '[]'),
  'travel', coalesce((select jsonb_agg(to_jsonb(t) - 'campaign_id' order by t.created_at, t.id) from public.apex_scene_travel t where t.campaign_id = p_campaign), '[]'),
  'sheets', coalesce((select jsonb_agg(to_jsonb(c) - 'campaign_id') from public.apex_character_sheets c where c.campaign_id = p_campaign), '[]'),
  -- request ids of the last day: a repeated request is recognised after a restart, too
  'requests', coalesce((select jsonb_agg(jsonb_build_object('request_id', r.request_id, 'ok', r.ok, 'error', r.error, 'version', r.version)) from public.apex_command_log r where r.campaign_id = p_campaign and r.request_id is not null and r.created_at > now() - interval '1 day'), '[]'),
  'actions', coalesce((select jsonb_agg(jsonb_build_object('request_id', a.request_id, 'actor_id', a.actor_id, 'payload', a.payload)) from public.apex_scene_actions a where a.campaign_id = p_campaign and a.created_at > now() - interval '1 day'), '[]'),
  'transitions', coalesce((select jsonb_agg(jsonb_build_object('request_id', a.request_id, 'actor_id', a.actor_id, 'payload', a.payload)) from public.apex_scene_transitions a where a.campaign_id = p_campaign and a.created_at > now() - interval '1 day'), '[]')
) end;
$$;

-- ---------------------------------------------------------------- saving: state, positions, sheets … together or not at all
create or replace function public.apex_server_flush(p_campaign uuid, p_token bigint, p_batch uuid, p_data jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' set default_toast_compression = 'lz4' as $$
declare l apex_private.server_lease%rowtype; v_version bigint := (p_data ->> 'version')::bigint; v_user uuid := (p_data ->> 'user')::uuid; n integer;
begin
  select * into l from apex_private.server_lease where id for share;
  if l.mode <> 'server' or l.token <> p_token then raise exception 'apex:fenced – this server no longer holds the lease' using errcode = 'P0001'; end if;
  perform set_config('apex.fence', p_token::text, true);
  if exists (select 1 from apex_private.server_batches b where b.campaign_id = p_campaign and b.batch_id = p_batch) then return jsonb_build_object('ok', true, 'repeated', true); end if;

  -- a copy of a world is stored in the same transaction as the world that replaces it
  insert into public.apex_world_archives (id, campaign_id, name, description, kind, state, state_version, world_id, world_name, seed, radius, day, phase, created_by, created_at)
    select r.id, p_campaign, r.name, r.description, r.kind, r.state, r.state_version, r.world_id, r.world_name, r.seed, r.radius, r.day, r.phase, r.created_by, r.created_at
    from jsonb_populate_recordset(null::public.apex_world_archives, p_data -> 'archives') r on conflict (id) do nothing;
  insert into public.apex_state_snapshots (campaign_id, version, label, state, created_by, created_at)
    select p_campaign, r.version, r.label, r.state, r.created_by, r.created_at from jsonb_populate_recordset(null::public.apex_state_snapshots, p_data -> 'snapshots') r;
  if p_data ? 'keepSnapshots' then
    delete from public.apex_state_snapshots s where s.campaign_id = p_campaign and s.id not in (select x.id from public.apex_state_snapshots x where x.campaign_id = p_campaign order by x.id desc limit (p_data ->> 'keepSnapshots')::integer);
  end if;

  -- new scenes first (assignments point at them), their final form after the assignments (an archived scene has nobody in it)
  insert into public.apex_scenes (campaign_id, id, category, name, metadata, is_draft, is_legacy_arena, created_at)
    select p_campaign, r.id, r.category, r.name, r.metadata, r.is_draft, r.is_legacy_arena, r.created_at from jsonb_populate_recordset(null::public.apex_scenes, p_data -> 'scenes') r
    on conflict do nothing;
  insert into public.apex_scene_assignments as a (campaign_id, user_id, scene_id, revision, spawn_x, spawn_y)
    select p_campaign, r.user_id, r.scene_id, r.revision, r.spawn_x, r.spawn_y from jsonb_populate_recordset(null::public.apex_scene_assignments, p_data -> 'assignments') r
    on conflict (campaign_id, user_id) do update set scene_id = excluded.scene_id, revision = excluded.revision, spawn_x = excluded.spawn_x, spawn_y = excluded.spawn_y, updated_at = now();
  update public.apex_scenes s set category = r.category, name = r.name, parent_scene_id = r.parent_scene_id, thumbnail_asset_id = r.thumbnail_asset_id, metadata = r.metadata, is_draft = r.is_draft,
      updated_at = r.updated_at, revision = r.revision, published_revision = r.published_revision, archived = r.archived, published_metadata = r.published_metadata
    from jsonb_populate_recordset(null::public.apex_scenes, p_data -> 'scenes') r where s.campaign_id = p_campaign and s.id = r.id;

  insert into public.apex_scene_tokens as t (campaign_id, scene_id, token_id, x, y, version)
    select p_campaign, r.scene_id, r.token_id, r.x, r.y, r.version from jsonb_populate_recordset(null::public.apex_scene_tokens, p_data -> 'tokens') r
    on conflict (campaign_id, scene_id, token_id) do update set x = excluded.x, y = excluded.y, version = excluded.version;
  insert into public.apex_scene_ledgers as t (campaign_id, scene_id, token_id, epoch, spent)
    select p_campaign, r.scene_id, r.token_id, r.epoch, r.spent from jsonb_populate_recordset(null::public.apex_scene_ledgers, p_data -> 'ledgers') r
    on conflict (campaign_id, scene_id, token_id) do update set epoch = excluded.epoch, spent = excluded.spent;
  insert into public.apex_scene_budgets as t (campaign_id, token_id, tactical_spent, region_spent)
    select p_campaign, r.token_id, r.tactical_spent, r.region_spent from jsonb_populate_recordset(null::public.apex_scene_budgets, p_data -> 'budgets') r
    on conflict (campaign_id, token_id) do update set tactical_spent = excluded.tactical_spent, region_spent = excluded.region_spent;
  insert into public.apex_scene_clocks as t (campaign_id, round_epoch, hour_epoch)
    select p_campaign, r.round_epoch, r.hour_epoch from jsonb_populate_recordset(null::public.apex_scene_clocks, p_data -> 'clocks') r
    on conflict (campaign_id) do update set round_epoch = excluded.round_epoch, hour_epoch = excluded.hour_epoch;
  insert into public.apex_scene_exploration as t (campaign_id, scene_id, user_id, known_nodes)
    select p_campaign, r.scene_id, r.user_id, r.known_nodes from jsonb_populate_recordset(null::public.apex_scene_exploration, p_data -> 'exploration') r
    on conflict (campaign_id, scene_id, user_id) do update set known_nodes = excluded.known_nodes;
  insert into public.apex_scene_vision as t (campaign_id, scene_id, user_id, hexes)
    select p_campaign, r.scene_id, r.user_id, r.hexes from jsonb_populate_recordset(null::public.apex_scene_vision, p_data -> 'vision') r
    on conflict (campaign_id, scene_id, user_id) do update set hexes = excluded.hexes;
  insert into public.apex_party_locations as t (campaign_id, scene_id, node_id, revision)
    select p_campaign, r.scene_id, r.node_id, r.revision from jsonb_populate_recordset(null::public.apex_party_locations, p_data -> 'locations') r
    on conflict (campaign_id, scene_id) do update set node_id = excluded.node_id, revision = excluded.revision;
  -- finished journeys first: only one may be under way at a time
  for n in 0..1 loop
    insert into public.apex_scene_travel as t (campaign_id, scene_id, id, proposed_by, from_node, to_node, route_id, total_hours, elapsed_hours, status, version, scene_revision, created_at)
      select p_campaign, r.scene_id, r.id, r.proposed_by, r.from_node, r.to_node, r.route_id, r.total_hours, r.elapsed_hours, r.status, r.version, r.scene_revision, r.created_at
      from jsonb_populate_recordset(null::public.apex_scene_travel, p_data -> 'travel') r where (r.status = 'traveling') = (n = 1)
      on conflict (campaign_id, id) do update set elapsed_hours = excluded.elapsed_hours, status = excluded.status, version = excluded.version;
  end loop;

  insert into public.apex_character_sheet_backups (campaign_id, token_id, data, version, reason, created_by, created_at)
    select p_campaign, r.token_id, r.data, r.version, r.reason, r.created_by, r.created_at from jsonb_populate_recordset(null::public.apex_character_sheet_backups, p_data -> 'backups') with ordinality r(id, campaign_id, token_id, data, version, reason, created_by, created_at, o) order by o;
  insert into public.apex_character_sheets as t (campaign_id, token_id, data, version, updated_by, updated_at)
    select p_campaign, r.token_id, r.data, r.version, r.updated_by, r.updated_at from jsonb_populate_recordset(null::public.apex_character_sheets, p_data -> 'sheets') r
    on conflict (campaign_id, token_id) do update set data = excluded.data, version = excluded.version, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  insert into public.apex_scene_actions (campaign_id, request_id, actor_id, payload)
    select p_campaign, r.request_id, r.actor_id, r.payload from jsonb_populate_recordset(null::public.apex_scene_actions, p_data -> 'actions') r on conflict do nothing;
  insert into public.apex_scene_transitions (campaign_id, request_id, actor_id, payload)
    select p_campaign, r.request_id, r.actor_id, r.payload from jsonb_populate_recordset(null::public.apex_scene_transitions, p_data -> 'transitions') r on conflict do nothing;
  insert into public.apex_command_log as t (campaign_id, user_id, role, command, ok, error, version, request_id, created_at)
    select p_campaign, r.user_id, r.role, r.command, r.ok, r.error, r.version, r.request_id, r.created_at from jsonb_populate_recordset(null::public.apex_command_log, p_data -> 'log') r
    on conflict (campaign_id, request_id) where request_id is not null do update set ok = excluded.ok, error = excluded.error, version = excluded.version;
  update public.apex_sessions s set last_seen_at = greatest(s.last_seen_at, r.last_seen_at), expires_at = r.expires_at
    from jsonb_populate_recordset(null::public.apex_sessions, p_data -> 'sessions') r where s.token_hash = r.token_hash and s.revoked_at is null;

  -- the state last: the version counts only together with everything above
  if p_data ? 'state' then
    insert into public.apex_game_states as s (campaign_id, state, version, updated_by, updated_at) values (p_campaign, p_data -> 'state', v_version, v_user, now())
      on conflict (campaign_id) do update set state = excluded.state, version = excluded.version, updated_by = excluded.updated_by, updated_at = now();
  elsif p_data ? 'set' then
    update public.apex_game_states s set state = (s.state - array(select jsonb_array_elements_text(p_data -> 'unset'))) || (p_data -> 'set'), version = v_version, updated_by = v_user, updated_at = now() where s.campaign_id = p_campaign;
    if not found then raise exception 'apex:no_world'; end if;
  elsif v_version is not null then
    update public.apex_game_states s set version = v_version, updated_by = coalesce(v_user, s.updated_by), updated_at = now() where s.campaign_id = p_campaign and s.version <> v_version;
  end if;
  insert into apex_private.server_batches (campaign_id, batch_id, token, version) values (p_campaign, p_batch, p_token, v_version)
    on conflict (campaign_id) do update set batch_id = excluded.batch_id, token = excluded.token, version = excluded.version, saved_at = now();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.apex_server_acquire(text, integer), public.apex_server_renew(bigint, integer), public.apex_server_release(bigint), public.apex_server_load(uuid), public.apex_server_flush(uuid, bigint, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apex_server_acquire(text, integer), public.apex_server_renew(bigint, integer), public.apex_server_release(bigint), public.apex_server_load(uuid), public.apex_server_flush(uuid, bigint, uuid, jsonb) to service_role;
