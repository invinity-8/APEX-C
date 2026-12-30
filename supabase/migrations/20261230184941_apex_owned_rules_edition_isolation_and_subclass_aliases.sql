create or replace function public.apex_owned_rules()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'source', e.source, 'id', e.element_id, 'type', e.element_type, 'name', e.name, 'supports', e.supports, 'needs', e.prerequisites, 'text', e.description_text,
    'links', (select jsonb_agg(distinct l.catalogue_slug) from dnd_owned.reference_links l where l.source = e.source and l.element_id = e.element_id and (l.catalogue_relation = 'dnd_subclass_index' or (l.catalogue_relation='dnd_reference' and l.catalogue_category='owned_subclass_index'))),
    'set', (select jsonb_object_agg(v->'attributes'->>'name', v->>'text') from jsonb_array_elements(e.setters) v where v->'attributes'->>'name' in ('materialComponent', 'type', 'rarity', 'attunement', 'category')),
    'rel', (select jsonb_agg((r->'attributes') || jsonb_build_object('tag', r->>'tag')) from jsonb_array_elements(e.relationships) r where r->>'tag' in ('grant', 'select'))
  )) order by e.source, e.element_id), '[]'::jsonb)
  from dnd_owned.elements e
  where e.element_type in ('Spell', 'Archetype', 'Archetype Feature', 'Class', 'Class Feature', 'Feat', 'Race', 'Sub Race', 'Race Variant', 'Racial Trait', 'Background', 'Background Feature', 'Magic Item', 'Item', 'Information')
  and e.source not in ('PHB2024','DMG2024','MM2025','CORE')
  and not (e.source='PHB' and (
    e.element_type in ('Class','Race')
    or (e.element_type='Sub Race' and lower(e.name) in (select lower(name) from public.dnd_subraces))
    or (e.element_type='Archetype' and not exists (select 1 from dnd_owned.reference_links l where l.source=e.source and l.element_id=e.element_id and l.catalogue_category='owned_subclass_index'))
  ))
  and not (e.source='DMG' and e.element_type='Race' and lower(e.name)='aasimar')
$$;
comment on function public.apex_owned_rules() is 'Private book elements for the 2014 APEX app server (service_role only); revised rules remain in dnd_owned, separate from the active ruleset.';
revoke all on function public.apex_owned_rules() from public, anon, authenticated;
grant execute on function public.apex_owned_rules() to service_role;
