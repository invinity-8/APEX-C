create view dnd_owned.catalogue_content with (security_invoker=true) as
select l.catalogue_relation,l.catalogue_category,l.catalogue_slug,l.match_kind,
       e.source,e.element_id,e.element_type,e.name,e.description_text,e.supports,e.prerequisites,
       e.setters,e.relationships,e.file_path,e.raw_xml
from dnd_owned.reference_links l join dnd_owned.elements e using(source,element_id);
create view dnd_owned.spells with (security_invoker=true) as
select e.source,e.element_id,e.name,
       nullif(s.fields->>'level','')::smallint as level,
       s.fields->>'school' as school,
       s.fields->>'time' as casting_time,
       s.fields->>'range' as range,
       s.fields->>'duration' as duration,
       case s.fields->>'hasVerbalComponent' when 'true' then true when 'false' then false end as verbal,
       case s.fields->>'hasSomaticComponent' when 'true' then true when 'false' then false end as somatic,
       case s.fields->>'hasMaterialComponent' when 'true' then true when 'false' then false end as material,
       s.fields->>'materialComponent' as material_component,
       case s.fields->>'isRitual' when 'true' then true when 'false' then false end as ritual,
       case s.fields->>'isConcentration' when 'true' then true when 'false' then false end as concentration,
       e.supports,e.description_text,e.raw_xml,e.file_path
from dnd_owned.elements e
cross join lateral (select jsonb_object_agg(v->'attributes'->>'name',v->>'text') as fields from jsonb_array_elements(e.setters) v where v->'attributes'->>'name' is not null) s
where e.element_type='Spell';
create view dnd_owned.magic_items with (security_invoker=true) as
select e.source,e.element_id,e.name,s.fields->>'type' as item_type,s.fields->>'rarity' as rarity,
       s.fields->>'category' as category,
       case s.fields->>'attunement' when 'true' then true when 'false' then false end as attunement,
       e.description_text,e.setters,e.relationships,e.raw_xml,e.file_path
from dnd_owned.elements e
cross join lateral (select jsonb_object_agg(v->'attributes'->>'name',v->>'text') as fields from jsonb_array_elements(e.setters) v where v->'attributes'->>'name' is not null) s
where e.element_type='Magic Item';
create view dnd_owned.character_options with (security_invoker=true) as
select source,element_id,element_type,name,supports,prerequisites,description_text,setters,relationships,raw_xml,file_path
from dnd_owned.elements where element_type in ('Class','Class Feature','Archetype','Archetype Feature','Race','Sub Race','Race Variant','Racial Trait','Feat','Feat Feature','Background','Background Feature','Option','Companion','Companion Trait','Companion Action','Companion Reaction');
revoke all on all tables in schema dnd_owned from public, anon, authenticated, service_role;
comment on view dnd_owned.catalogue_content is 'Private reference lookup for existing public metadata entries and user-supplied source material.';
