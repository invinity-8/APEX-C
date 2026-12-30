-- APEX 4.4 – the group's own books (schema dnd_owned) for the server of the app, and only for it; and no reading of the rules
-- tables with the public key any more. Nothing is changed or deleted in any table.
-- 1. One door to the private texts: runs with the rights of its owner, may be called by the server's key alone.
create or replace function public.apex_owned_rules()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'source', e.source, 'id', e.element_id, 'type', e.element_type, 'name', e.name, 'supports', e.supports, 'needs', e.prerequisites, 'text', e.description_text,
    'links', (select jsonb_agg(l.catalogue_slug) from dnd_owned.reference_links l where l.source = e.source and l.element_id = e.element_id and l.catalogue_relation = 'dnd_subclass_index'),
    'set', (select jsonb_object_agg(v->'attributes'->>'name', v->>'text') from jsonb_array_elements(e.setters) v where v->'attributes'->>'name' in ('materialComponent', 'type', 'rarity', 'attunement', 'category')),
    'rel', (select jsonb_agg((r->'attributes') || jsonb_build_object('tag', r->>'tag')) from jsonb_array_elements(e.relationships) r where r->>'tag' in ('grant', 'select'))
  )) order by e.source, e.element_id), '[]'::jsonb)
  from dnd_owned.elements e
  where e.element_type in ('Spell', 'Archetype', 'Archetype Feature', 'Class', 'Class Feature', 'Feat', 'Race', 'Sub Race', 'Race Variant', 'Racial Trait', 'Background', 'Background Feature', 'Magic Item', 'Item', 'Information')
$$;
comment on function public.apex_owned_rules() is 'The private book elements as one JSON list, for the app server (service_role) only.';
revoke all on function public.apex_owned_rules() from public, anon, authenticated;
grant execute on function public.apex_owned_rules() to service_role;

-- 2. The rules tables are read by the server alone; the public key sees nothing (rows and policies stay as they are).
do $$ declare t text; begin
  foreach t in array array['dnd_meta','dnd_classes','dnd_subclasses','dnd_class_levels','dnd_features','dnd_races','dnd_subraces','dnd_traits','dnd_spells','dnd_monsters','dnd_equipment','dnd_magic_items','dnd_reference','dnd_subclass_index'] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke all on public.%I from public, anon, authenticated', t);
      execute format('grant select on public.%I to service_role', t);
    end if;
  end loop;
end $$;
revoke all on function public.dnd_search(text, int) from public, anon, authenticated;
grant execute on function public.dnd_search(text, int) to service_role;
