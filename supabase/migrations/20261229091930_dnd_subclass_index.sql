create table public.dnd_subclass_index (
 slug text primary key, class_slug text not null, name text not null, source text not null check (source in ('XGtE','TCoE')), feature_levels smallint[] not null);
comment on table public.dnd_subclass_index is 'Names, source book and feature levels only; no rules text. artificer is not in dnd_classes, so class_slug has no foreign key.';
insert into public.dnd_subclass_index
select b.c||'-'||lower(replace(n,' ','-')), b.c, n, b.s, l.lv
from (values
('barbarian','XGtE','{Ancestral Guardian,Storm Herald,Zealot}'::text[]),
('bard','XGtE','{Glamour,Swords,Whispers}'),('cleric','XGtE','{Forge,Grave}'),
('druid','XGtE','{Dreams,Shepherd}'),('fighter','XGtE','{Arcane Archer,Cavalier,Samurai}'),
('monk','XGtE','{Drunken Master,Kensei,Sun Soul}'),('paladin','XGtE','{Conquest,Redemption}'),
('ranger','XGtE','{Gloom Stalker,Horizon Walker,Monster Slayer}'),
('rogue','XGtE','{Inquisitive,Mastermind,Scout,Swashbuckler}'),
('sorcerer','XGtE','{Divine Soul,Shadow Magic,Storm Sorcery}'),
('warlock','XGtE','{Celestial,Hexblade}'),('wizard','XGtE','{War Magic}'),
('artificer','TCoE','{Alchemist,Armorer,Artillerist,Battle Smith}'),
('barbarian','TCoE','{Beast,Wild Magic}'),('bard','TCoE','{Creation,Eloquence}'),
('cleric','TCoE','{Order,Peace,Twilight}'),('druid','TCoE','{Spores,Stars,Wildfire}'),
('fighter','TCoE','{Psi Warrior,Rune Knight}'),('monk','TCoE','{Mercy,Astral Self}'),
('paladin','TCoE','{Glory,Watchers}'),('ranger','TCoE','{Fey Wanderer,Swarmkeeper}'),
('rogue','TCoE','{Phantom,Soulknife}'),('sorcerer','TCoE','{Aberrant Mind,Clockwork Soul}'),
('warlock','TCoE','{Fathomless,Genie}'),('wizard','TCoE','{Bladesinging,Order of Scribes}')
) b(c,s,names) cross join unnest(b.names) n
join (values ('artificer','{3,5,9,15}'::smallint[]),('barbarian','{3,6,10,14}'),('bard','{3,6,14}'),('cleric','{1,2,6,8,17}'),('druid','{2,6,10,14}'),('fighter','{3,7,10,15,18}'),('monk','{3,6,11,17}'),('paladin','{3,7,15,20}'),('ranger','{3,7,11,15}'),('rogue','{3,9,13,17}'),('sorcerer','{1,6,14,18}'),('warlock','{1,6,10,14}'),('wizard','{2,6,10,14}')) l(c,lv) on l.c=b.c;
alter table public.dnd_subclass_index enable row level security;
revoke all on public.dnd_subclass_index from anon, authenticated;
grant select on public.dnd_subclass_index to anon, authenticated;
grant all on public.dnd_subclass_index to service_role;
create policy dnd_subclass_index_read on public.dnd_subclass_index for select to anon, authenticated using (true);