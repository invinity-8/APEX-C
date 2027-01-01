#!/usr/bin/env node
/**
 * One file that turns an EMPTY Supabase project into the staging database: every migration, then the game server part
 * (supabase/pending). Paste it into the SQL editor of the STAGING project.   node scripts/staging-sql.mjs > staging.sql
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
const of = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => `${dir}/${f}`) : []);
const files = [...of('supabase/migrations'), ...of('supabase/pending')], name = (f) => f.split('/').pop();
console.log(`-- APEX staging database. ONLY for a new, empty project – never for production.
do $$ begin if to_regclass('public.apex_game_states') is not null then raise exception 'This project already contains APEX. Nothing was changed.'; end if; end $$;`);
for (const f of files) console.log(`\n-- ==== ${f}\n${readFileSync(f, 'utf8')}`);
console.log(`\n-- ==== remember which migrations are in
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
insert into supabase_migrations.schema_migrations (version, name) values ${of('supabase/migrations').map((f) => `('${name(f).slice(0, 14)}', '${name(f).slice(15, -4)}')`).join(', ')} on conflict do nothing;`);
