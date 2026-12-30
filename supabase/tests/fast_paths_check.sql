-- APEX 4.6: apex_warm says the same as the single reads; the state saved with lz4 reads as before; only the server may call them.
begin;
do $$
declare c uuid := gen_random_uuid(); u uuid; s uuid := gen_random_uuid(); w jsonb; r jsonb; big jsonb;
begin
  u := (select id from auth.users limit 1);
  if u is null then raise exception 'no test user'; end if;
  insert into public.apex_campaigns(id, name, slug) values (c, 'warm', 'warm-' || left(c::text, 8));
  insert into public.apex_campaign_members(campaign_id, user_id, role) values (c, u, 'player') on conflict do nothing;
  insert into public.apex_profiles(campaign_id, profile_key, display_name, character_name, role, token_ids, sort, user_id, active) values (c, 'warm', 'W', '', 'player', '{t1,t2}', 1, u, true);
  big := jsonb_build_object('tokens', '{"t1": {}}'::jsonb, 'log', (select jsonb_agg(md5(i::text)) from generate_series(1, 3000) i));
  insert into public.apex_game_states(campaign_id, state, version) values (c, big, 1);
  insert into public.apex_character_sheets(campaign_id, token_id, data, version) values (c, 't1', '{"hp": 5}', 4);
  w := public.apex_warm(c, u);
  if w->'scene' <> 'null'::jsonb or w->'sheets'->'t1'->'data' <> '{"hp": 5}'::jsonb or (w->'sheets'->'t1'->>'version')::int <> 4 or w->'sheets' ? 't2' or jsonb_array_length(w->'profiles') <> 1 or not w->'tokens' ? 't2' then raise exception 'warm: %', w; end if;
  r := public.apex_save_state(c, 1, u, '{"x": 1}', '{}');
  if (r->>'version')::int <> 2 or (select state from public.apex_game_states where campaign_id = c) <> big || '{"x": 1}'::jsonb then raise exception 'save: %', r; end if;
  if has_function_privilege('anon', 'public.apex_warm(uuid, uuid, uuid)', 'execute') or has_function_privilege('authenticated', 'public.apex_warm(uuid, uuid, uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.apex_write_scene_motion_v3(uuid, uuid, jsonb, numeric, numeric, text, jsonb, text[])', 'execute') then raise exception 'too many may call it'; end if;
end $$;
rollback;
