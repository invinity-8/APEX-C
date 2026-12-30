-- APEX 4.5 – the game state travels in parts: a server that knows a version already gets only what has changed since, and
-- writes only what it changed. Additive: two functions, callable with the server's key alone. No table and no row is touched
-- by this migration; the state is stored exactly as before (one jsonb document per campaign).

-- p_version: the version the caller holds. p_hashes: its top-level parts and their hashes ({"tokens": "…"}).
-- Answer: null (no campaign), {"version"} when nothing changed, else {"version", "keys": all names, "parts": {name: {"h", "v"}}} with the
-- parts that differ.
create or replace function public.apex_load_state(p_campaign uuid, p_version bigint default null, p_hashes jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v bigint; doc jsonb; out_keys jsonb; out_parts jsonb;
begin
  select s.version into v from public.apex_game_states s where s.campaign_id = p_campaign;
  if v is null then return null; end if;
  if v = p_version then return jsonb_build_object('version', v); end if;
  select s.version, s.state into v, doc from public.apex_game_states s where s.campaign_id = p_campaign;
  select jsonb_agg(x.key), coalesce(jsonb_object_agg(x.key, jsonb_build_object('h', x.h, 'v', x.value)) filter (where x.h is distinct from (p_hashes ->> x.key)), '{}'::jsonb)
    into out_keys, out_parts
    from (select e.key, e.value, md5(e.value::text) as h from jsonb_each(doc) e) x;
  return jsonb_build_object('version', v, 'keys', coalesce(out_keys, '[]'::jsonb), 'parts', out_parts);
end $$;

-- Writes the changed parts if nobody else has written meanwhile. Answer: {"version", "hashes"} or null (somebody was faster).
create or replace function public.apex_save_state(p_campaign uuid, p_expected bigint, p_user uuid, p_set jsonb, p_unset text[] default '{}')
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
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

revoke all on function public.apex_load_state(uuid, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.apex_save_state(uuid, bigint, uuid, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.apex_load_state(uuid, bigint, jsonb) to service_role;
grant execute on function public.apex_save_state(uuid, bigint, uuid, jsonb, text[]) to service_role;
