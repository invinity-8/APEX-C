-- APEX 4.6 – shorter ways to the database. Additive: two new functions for the server's key, and the save function of 4.5 gets a
-- faster compression. No table, no policy, no grant of a table and no row is changed by this migration.

-- 1. Everything a view of the campaign needs besides the state, in one round trip instead of six to ten: where everybody is, the
-- profiles, the scene (p_scene, or the one the user stands on), the sheets of the characters and their places on that scene.
create or replace function public.apex_warm(p_campaign uuid, p_user uuid, p_scene uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v_scene uuid; v_all text[]; v_here text[];
begin
  v_scene := coalesce(p_scene, (select a.scene_id from public.apex_scene_assignments a where a.campaign_id = p_campaign and a.user_id = p_user));
  select coalesce(array_agg(distinct t), '{}') into v_all from public.apex_profiles p cross join lateral unnest(p.token_ids) t where p.campaign_id = p_campaign and p.active and p.role = 'player';
  select coalesce(array_agg(distinct t), '{}') into v_here from public.apex_scene_assignments a join public.apex_profiles p on p.campaign_id = a.campaign_id and p.user_id = a.user_id and p.active and p.role = 'player'
    cross join lateral unnest(p.token_ids) t where a.campaign_id = p_campaign and a.scene_id = v_scene;
  return jsonb_build_object(
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'scene_id', a.scene_id, 'revision', a.revision, 'spawn_x', a.spawn_x, 'spawn_y', a.spawn_y)) from public.apex_scene_assignments a where a.campaign_id = p_campaign), '[]'::jsonb),
    'profiles', coalesce((select jsonb_agg(to_jsonb(p) order by p.sort) from public.apex_profiles p where p.campaign_id = p_campaign), '[]'::jsonb),
    'scene', (select jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category, 'published_revision', s.published_revision, 'is_draft', s.is_draft, 'is_legacy_arena', s.is_legacy_arena, 'archived', s.archived, 'published_metadata', s.published_metadata)
      from public.apex_scenes s where s.campaign_id = p_campaign and s.id = v_scene),
    'sheets', coalesce((select jsonb_object_agg(c.token_id, jsonb_build_object('data', c.data, 'version', c.version, 'updated_at', c.updated_at, 'updated_by', c.updated_by)) from public.apex_character_sheets c where c.campaign_id = p_campaign and c.token_id = any(v_all)), '{}'::jsonb),
    'tokens', to_jsonb(v_all),
    'motion', case when v_scene is null then null else public.apex_scene_motion_state_v2(p_campaign, v_scene, p_user, v_here) end,
    'here', to_jsonb(v_here));
end $$;

-- 2. Moving a character: as before, but the state is unpacked once instead of up to six times while its row is locked.
create or replace function public.apex_write_scene_motion_v3(
  p_campaign uuid, p_actor uuid, p_input jsonb, p_cost numeric, p_allowance numeric, p_epoch text, p_discovered jsonb, p_seen text[]
) returns jsonb language plpgsql set search_path = '' as $$
declare
  profile public.apex_profiles%rowtype; destination public.apex_scenes%rowtype;
  assignment public.apex_scene_assignments%rowtype; old_token public.apex_scene_tokens%rowtype;
  previous public.apex_scene_actions%rowtype; ledger public.apex_scene_ledgers%rowtype;
  v_known boolean; v_encounter jsonb; v_day text;
  v_scene uuid := (p_input->>'sceneId')::uuid; v_token text := p_input->>'tokenId';
  v_request uuid := (p_input->>'requestId')::uuid; v_spent numeric; owner_id uuid; observations jsonb;
  v_i integer; v_ok boolean;
begin
  select * into profile from public.apex_profiles where campaign_id = p_campaign and user_id = p_actor and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'Profile unavailable.'); end if;
  -- the row is locked first; the document is unpacked once and only what the checks need is kept
  perform 1 from public.apex_game_states where campaign_id = p_campaign for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'Campaign unavailable.'); end if;
  select d.doc->'tokens' ? v_token, d.doc->'sceneEncounters'->(v_scene::text), d.doc->'sceneClocks'->(v_scene::text)->>'day' into v_known, v_encounter, v_day
    from (select s.state || '{}'::jsonb as doc from public.apex_game_states s where s.campaign_id = p_campaign offset 0) d;
  select * into previous from public.apex_scene_actions where campaign_id = p_campaign and request_id = v_request;
  if found then return jsonb_build_object('ok', previous.actor_id = p_actor and previous.payload = p_input, 'error', case when previous.actor_id = p_actor and previous.payload = p_input then null else 'Request ID already used.' end); end if;
  if v_known is not true then return jsonb_build_object('ok', false, 'error', 'Character unavailable.'); end if;
  if profile.role <> 'gm' and (not v_token = any(profile.token_ids) or p_input->>'action' <> 'move') then return jsonb_build_object('ok', false, 'error', 'Character is not controlled by you.'); end if;
  select * into destination from public.apex_scenes where campaign_id = p_campaign and id = v_scene for share;
  if not found or destination.is_legacy_arena or destination.archived or destination.is_draft or destination.category not in ('battle','region') or destination.published_revision <> (p_input->>'sceneRevision')::integer then return jsonb_build_object('ok', false, 'error', 'Scene changed.'); end if;
  if profile.role <> 'gm' then
    select * into assignment from public.apex_scene_assignments where campaign_id = p_campaign and user_id = p_actor;
    if not found or assignment.scene_id is distinct from v_scene or assignment.revision <> (p_input->>'assignmentRevision')::integer then return jsonb_build_object('ok', false, 'error', 'Assignment changed.'); end if;
  end if;
  if (p_input->>'x')::numeric not between 0 and (destination.published_metadata->>'width')::numeric or (p_input->>'y')::numeric not between 0 and (destination.published_metadata->>'height')::numeric then return jsonb_build_object('ok', false, 'error', 'Invalid position.'); end if;
  select * into old_token from public.apex_scene_tokens where campaign_id = p_campaign and scene_id = v_scene and token_id = v_token;
  if coalesce(old_token.version, 0) <> (p_input->>'tokenVersion')::integer then return jsonb_build_object('ok', false, 'error', 'Token changed.'); end if;

  if p_input->>'action' <> 'place' then
    -- Re-derive the movement epoch from the locked scene state.
    if destination.category = 'region' then
      if p_epoch is distinct from 'd:' || coalesce(v_day, '1') then return jsonb_build_object('ok', false, 'error', 'The scene day changed. Refresh before moving.'); end if;
    elsif p_epoch = 'free' then
      if v_encounter->>'status' = 'active' then return jsonb_build_object('ok', false, 'error', 'Initiative started. Wait for your turn.'); end if;
    else
      if v_encounter->>'status' is distinct from 'active' or p_epoch is distinct from 't:' || (v_encounter->>'id') || ':' || coalesce(v_encounter->>'turnSerial', '0') then return jsonb_build_object('ok', false, 'error', 'The turn changed. Refresh before moving.'); end if;
      -- APEX 1.2: characters that follow each other in the order act together (a block); a character that ended
      -- its part (blockDone) waits for the next round.
      if profile.role <> 'gm' then
        v_ok := false;
        v_i := (v_encounter->>'turnIndex')::integer;
        while v_i < jsonb_array_length(v_encounter->'participants') and (v_encounter->'participants'->v_i->>'tokenId') is not null loop
          if v_encounter->'participants'->v_i->>'tokenId' = v_token and not (coalesce(v_encounter->'blockDone', '[]'::jsonb) ? ('pc-' || v_token)) then v_ok := true; end if;
          v_i := v_i + 1;
        end loop;
        if not v_ok then return jsonb_build_object('ok', false, 'error', 'It is not your turn.'); end if;
      end if;
    end if;
    select * into ledger from public.apex_scene_ledgers where campaign_id = p_campaign and scene_id = v_scene and token_id = v_token;
    v_spent := case when found and ledger.epoch = p_epoch then ledger.spent else 0 end;
    if p_cost <= 0 or p_cost > 1000000 or p_allowance < 0 or v_spent + p_cost > p_allowance + 0.000001 then return jsonb_build_object('ok', false, 'error', 'Movement exceeds what is left this turn or day.'); end if;
    insert into public.apex_scene_ledgers(campaign_id, scene_id, token_id, epoch, spent) values (p_campaign, v_scene, v_token, p_epoch, v_spent + p_cost)
      on conflict (campaign_id, scene_id, token_id) do update set epoch = excluded.epoch, spent = excluded.spent;
  end if;

  insert into public.apex_scene_tokens(campaign_id, scene_id, token_id, x, y, version)
    values (p_campaign, v_scene, v_token, (p_input->>'x')::double precision, (p_input->>'y')::double precision, 1)
    on conflict (campaign_id, scene_id, token_id) do update set x = excluded.x, y = excluded.y, version = public.apex_scene_tokens.version + 1;

  select user_id into owner_id from public.apex_profiles where campaign_id = p_campaign and role = 'player' and v_token = any(token_ids) limit 1;
  if owner_id is not null and exists (select 1 from public.apex_campaign_members where campaign_id = p_campaign and user_id = owner_id) then
    select coalesce(jsonb_object_agg(value->>'id', value), '{}'::jsonb) into observations from jsonb_array_elements(coalesce(p_discovered, '[]'::jsonb));
    insert into public.apex_scene_exploration(campaign_id, scene_id, user_id, known_nodes) values (p_campaign, v_scene, owner_id, observations)
      on conflict (campaign_id, scene_id, user_id) do update set known_nodes = public.apex_scene_exploration.known_nodes || excluded.known_nodes;
    insert into public.apex_scene_vision(campaign_id, scene_id, user_id, hexes)
      values (p_campaign, v_scene, owner_id, (select coalesce(array_agg(distinct h), '{}') from unnest(coalesce(p_seen, '{}')) h limit 1))
      on conflict (campaign_id, scene_id, user_id) do update set hexes = (
        select coalesce(array_agg(distinct h), '{}') from (select unnest(public.apex_scene_vision.hexes) h union select unnest(coalesce(p_seen, '{}'))) u
      );
  end if;
  insert into public.apex_scene_actions(campaign_id, request_id, actor_id, payload) values (p_campaign, v_request, p_actor, p_input);
  update public.apex_game_states set version = version + 1, updated_at = now(), updated_by = p_actor where campaign_id = p_campaign;
  return jsonb_build_object('ok', true);
end $$;

-- 3. Saving: the document is packed with lz4 (about three times faster than the default). What is stored stays readable for everybody.
create or replace function public.apex_save_state(p_campaign uuid, p_expected bigint, p_user uuid, p_set jsonb, p_unset text[] default '{}')
returns jsonb language plpgsql volatile security invoker set search_path = '' set default_toast_compression = 'lz4' as $$
declare v bigint; hashes jsonb;
begin
  update public.apex_game_states s
     set state = (s.state - p_unset) || p_set, version = s.version + 1, updated_by = p_user, updated_at = now()
   where s.campaign_id = p_campaign and s.version = p_expected
  returning s.version into v;
  if v is null then return null; end if;
  select coalesce(jsonb_object_agg(e.key, md5(e.value::text)), '{}'::jsonb) into hashes from jsonb_each(p_set) e;
  return jsonb_build_object('version', v, 'hashes', hashes);
end $$;


revoke all on function public.apex_warm(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.apex_write_scene_motion_v3(uuid, uuid, jsonb, numeric, numeric, text, jsonb, text[]) from public, anon, authenticated;
revoke all on function public.apex_save_state(uuid, bigint, uuid, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.apex_warm(uuid, uuid, uuid) to service_role;
grant execute on function public.apex_write_scene_motion_v3(uuid, uuid, jsonb, numeric, numeric, text, jsonb, text[]) to service_role;
grant execute on function public.apex_save_state(uuid, bigint, uuid, jsonb, text[]) to service_role;
