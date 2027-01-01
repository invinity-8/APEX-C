-- Game server: lease, fencing, atomic saving. Runs against the isolated test database and leaves nothing behind.
begin;
do $$
declare c uuid := gen_random_uuid(); u uuid := gen_random_uuid(); g uuid := gen_random_uuid(); s uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); b uuid := gen_random_uuid(); r jsonb; t bigint; t2 bigint; d jsonb; arena uuid; fn text; said text;
begin
  insert into public.apex_campaigns(id, name, slug) values (c, 'server', 'server-' || left(c::text, 8));
  insert into public.apex_campaign_members(campaign_id, user_id, role) values (c, u, 'player'), (c, g, 'gm');
  insert into public.apex_profiles(campaign_id, profile_key, display_name, character_name, role, token_ids, sort, user_id, active) values (c, 'p', 'P', '', 'player', '{t1}', 1, u, true), (c, 'g', 'G', '', 'gm', '{}', 0, g, true);
  insert into public.apex_game_states(campaign_id, state, version) values (c, '{"tokens": {"t1": {}}, "day": 1, "old": true}', 5);
  select id into arena from public.apex_scenes where campaign_id = c;

  -- 1. nothing changes until the switch: no lease, the old ways write
  if (public.apex_server_acquire('a') ->> 'ok')::boolean then raise exception 'lease without the switch'; end if;
  update public.apex_game_states set version = version + 1 where campaign_id = c;

  perform apex_private.set_writer('server');
  -- 2. from now on every old way is refused
  foreach fn in array array[
    format('update public.apex_game_states set version = version + 1 where campaign_id = %L', c),
    format('insert into public.apex_sessions(token_hash, campaign_id, profile_key, user_id, expires_at) values (repeat(''a'', 64), %L, ''p'', %L, now())', c, u),
    format('select public.apex_save_state(%L, 6, %L, ''{"day": 2}'', ''{}'')', c, g),
    format('select public.apex_assign_scene(%L, %L, null, ''[{"userId": "%s", "revision": 0}]'', gen_random_uuid())', c, g, u),
    format('select public.apex_advance_scene_interval(%L, %L, ''round'', 0, gen_random_uuid())', c, g),
    format('select public.apex_world_transition(%L, null, ''{}'', ''x'', '''', ''manual'', %L)', c, g),
    format('select public.apex_update_scene(%L, %L, 1, ''{"name": "x"}'')', c, arena)
  ] loop
    said := null; begin execute fn; exception when others then said := sqlerrm; end;
    if said is null or said not like 'apex:fenced%' then raise exception 'not fenced: % (%)', fn, said; end if;
  end loop;
  if (select version from public.apex_game_states where campaign_id = c) <> 6 then raise exception 'something got through'; end if;
  -- setup codes stay possible in the SQL editor
  perform apex_private.create_gm_setup_code(1);

  -- 3. one lease, a new token for every holder
  r := public.apex_server_acquire('a', 15); t := (r ->> 'token')::bigint; if not (r ->> 'ok')::boolean then raise exception 'acquire: %', r; end if;
  r := public.apex_server_acquire('b', 15); if (r ->> 'ok')::boolean or (r ->> 'waitMs')::numeric <= 0 then raise exception 'two holders: %', r; end if;
  if not public.apex_server_renew(t, 15) or public.apex_server_renew(t - 1, 15) then raise exception 'renew'; end if;

  -- 4. one batch: new scene, assignment, place, sheet, log and state; twice the same batch counts once
  d := jsonb_build_object('version', 1006, 'user', g, 'set', '{"day": 3}'::jsonb, 'unset', '["old"]'::jsonb,
    'scenes', jsonb_build_array(jsonb_build_object('id', s, 'category', 'battle', 'name', 'S', 'metadata', '{"a": 1}'::jsonb, 'is_draft', false, 'is_legacy_arena', false, 'created_at', now(), 'updated_at', now(), 'revision', 2, 'published_revision', 1, 'archived', false, 'published_metadata', '{"a": 1}'::jsonb, 'parent_scene_id', s2),
      jsonb_build_object('id', s2, 'category', 'region', 'name', 'R', 'metadata', '{}'::jsonb, 'is_draft', true, 'is_legacy_arena', false, 'created_at', now(), 'updated_at', now(), 'revision', 1, 'published_revision', 0, 'archived', false)),
    'assignments', jsonb_build_array(jsonb_build_object('user_id', u, 'scene_id', s, 'revision', 1, 'spawn_x', 1.5, 'spawn_y', 2)),
    'tokens', jsonb_build_array(jsonb_build_object('scene_id', s, 'token_id', 't1', 'x', 3.25, 'y', 4, 'version', 1)),
    'ledgers', jsonb_build_array(jsonb_build_object('scene_id', s, 'token_id', 't1', 'epoch', 'free', 'spent', 5)),
    'budgets', jsonb_build_array(jsonb_build_object('token_id', 't1', 'tactical_spent', 1, 'region_spent', 2)), 'clocks', jsonb_build_array(jsonb_build_object('round_epoch', 2, 'hour_epoch', 1)),
    'vision', jsonb_build_array(jsonb_build_object('scene_id', s, 'user_id', u, 'hexes', jsonb_build_array('0,0', '1,0'))), 'exploration', jsonb_build_array(jsonb_build_object('scene_id', s, 'user_id', u, 'known_nodes', '{"n": {}}'::jsonb)),
    'locations', jsonb_build_array(jsonb_build_object('scene_id', s2, 'node_id', 'n', 'revision', 1)),
    'travel', jsonb_build_array(jsonb_build_object('scene_id', s2, 'id', gen_random_uuid(), 'proposed_by', u, 'from_node', 'a', 'to_node', 'b', 'route_id', 'r', 'total_hours', 4, 'elapsed_hours', 1, 'status', 'traveling', 'version', 2, 'scene_revision', 1, 'created_at', now())),
    'sheets', jsonb_build_array(jsonb_build_object('token_id', 't1', 'data', '{"hp": 7}'::jsonb, 'version', 1, 'updated_by', u, 'updated_at', now())),
    'backups', jsonb_build_array(jsonb_build_object('token_id', 't1', 'data', '{"n": 1}'::jsonb, 'version', 0, 'reason', 'one', 'created_by', u, 'created_at', now()), jsonb_build_object('token_id', 't1', 'data', '{"n": 2}'::jsonb, 'version', 0, 'reason', 'two', 'created_by', u, 'created_at', now())),
    'snapshots', jsonb_build_array(jsonb_build_object('version', 6, 'label', 'L', 'state', '{}'::jsonb, 'created_by', g, 'created_at', now())), 'keepSnapshots', 60,
    'archives', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'name', 'W', 'description', '', 'kind', 'manual', 'state', '{}'::jsonb, 'state_version', 6, 'created_by', g, 'created_at', now())),
    'actions', jsonb_build_array(jsonb_build_object('request_id', gen_random_uuid(), 'actor_id', u, 'payload', '{}'::jsonb)), 'transitions', jsonb_build_array(jsonb_build_object('request_id', gen_random_uuid(), 'actor_id', g, 'payload', '{}'::jsonb)),
    'log', jsonb_build_array(jsonb_build_object('user_id', u, 'role', 'player', 'command', '{}'::jsonb, 'ok', true, 'version', 1006, 'request_id', 'request-0001', 'created_at', now()), jsonb_build_object('user_id', u, 'role', 'player', 'command', '{}'::jsonb, 'ok', false, 'error', 'no', 'created_at', now())),
    'sessions', '[]'::jsonb);
  perform public.apex_server_flush(c, t, b, d);
  perform set_config('apex.fence', '', true);
  r := public.apex_server_flush(c, t, b, d); if not coalesce((r ->> 'repeated')::boolean, false) then raise exception 'applied twice'; end if;
  perform set_config('apex.fence', '', true);
  if (select count(*) from public.apex_character_sheet_backups where campaign_id = c) <> 2 or (select count(*) from public.apex_command_log where campaign_id = c) <> 2 then raise exception 'rows twice'; end if;
  if (select reason from public.apex_character_sheet_backups where campaign_id = c order by id desc limit 1) <> 'two' then raise exception 'order of the backups'; end if;
  r := public.apex_server_load(c);
  if r -> 'state' <> '{"tokens": {"t1": {}}, "day": 3}'::jsonb or (r ->> 'version')::bigint <> 1006 then raise exception 'state: %', r -> 'state'; end if;
  if r #>> '{assignments,0,scene_id}' <> s::text or (r #>> '{tokens,0,x}')::numeric <> 3.25 or r #>> '{sheets,0,data,hp}' <> '7' or jsonb_array_length(r #> '{vision,0,hexes}') <> 2 or jsonb_array_length(r -> 'requests') <> 1 or jsonb_array_length(r -> 'scenes') <> 3 then raise exception 'load: %', r; end if;
  if not exists (select 1 from public.apex_scenes where campaign_id = c and id = s and parent_scene_id = s2 and published_revision = 1 and revision = 2) then raise exception 'scene'; end if;
  if (select version from public.apex_campaign_heads where campaign_id = c) <> 1006 then raise exception 'head'; end if;

  -- 5. all or nothing: a batch with one impossible row leaves everything as it was
  said := null; begin perform public.apex_server_flush(c, t, gen_random_uuid(), '{"version": 1007, "set": {"day": 9}, "unset": [], "tokens": [{"scene_id": "00000000-0000-4000-8000-000000000000", "token_id": "t1", "x": 0, "y": 0, "version": 1}]}'); exception when others then said := sqlerrm; end;
  if said is null or (select state ->> 'day' from public.apex_game_states where campaign_id = c) <> '3' then raise exception 'half a batch'; end if;
  -- moving everybody out and closing the scene in the same batch
  perform public.apex_server_flush(c, t, gen_random_uuid(), jsonb_build_object('version', 1008, 'assignments', jsonb_build_array(jsonb_build_object('user_id', u, 'scene_id', null, 'revision', 2)),
    'scenes', (select jsonb_agg(to_jsonb(x) || '{"archived": true}') from public.apex_scenes x where x.campaign_id = c and x.id = s)));
  perform set_config('apex.fence', '', true);
  if not (select archived from public.apex_scenes where campaign_id = c and id = s) then raise exception 'archived'; end if;

  -- 6. the next holder: the old token is worthless, for saving as for every other write
  update apex_private.server_lease set expires_at = now() - interval '1 second';
  t2 := (public.apex_server_acquire('b', 15) ->> 'token')::bigint; if t2 <= t then raise exception 'token did not grow'; end if;
  said := null; begin perform public.apex_server_flush(c, t, gen_random_uuid(), '{"version": 1009, "set": {"day": 99}, "unset": []}'); exception when others then said := sqlerrm; end;
  if said is null or said not like 'apex:fenced%' or public.apex_server_renew(t, 15) then raise exception 'old token still works (%)', said; end if;
  perform set_config('request.headers', json_build_object('x-apex-fence', t)::text, true);
  said := null; begin update public.apex_profiles set active = true where campaign_id = c; exception when others then said := sqlerrm; end; if said is null then raise exception 'old header works'; end if;
  perform set_config('request.headers', json_build_object('x-apex-fence', t2)::text, true); update public.apex_profiles set active = true where campaign_id = c; perform set_config('request.headers', '', true);

  -- 7. back to Vercel: not while the server runs; afterwards as before
  said := null; begin perform apex_private.set_writer('vercel'); exception when others then said := sqlerrm; end; if said is null then raise exception 'switched away from a running server'; end if;
  if not public.apex_server_release(t2) then raise exception 'release'; end if;
  perform apex_private.set_writer('vercel');
  if (public.apex_save_state(c, 1008, g, '{"day": 4}', '{}') ->> 'version')::int <> 1009 then raise exception 'Vercel cannot write again'; end if;

  -- 8. only the server's key may call these functions
  foreach fn in array array['public.apex_server_acquire(text, integer)', 'public.apex_server_renew(bigint, integer)', 'public.apex_server_release(bigint)', 'public.apex_server_load(uuid)', 'public.apex_server_flush(uuid, bigint, uuid, jsonb)'] loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute') or not has_function_privilege('service_role', fn, 'execute') then raise exception 'rights of %', fn; end if;
  end loop;
  if has_function_privilege('service_role', 'apex_private.set_writer(text, boolean)', 'execute') then raise exception 'the server must not switch by itself'; end if;
  raise notice 'Game server lease, fencing and saving: OK';
end $$;
rollback;
