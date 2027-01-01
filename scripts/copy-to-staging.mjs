#!/usr/bin/env node
/**
 * Copies the game of the production database into the staging database.
 *
 *   node scripts/copy-to-staging.mjs            asks for the two secret keys (not shown, not stored)
 *   … --with-passwords                          players keep their passwords (the Argon2 hashes are copied)
 *
 * Production is only ever READ: every request to it is a GET, and PostgREST runs GET requests in read-only transactions.
 * The target is refused when it is the production project. Not copied: sessions, sign-in attempts, journals, reports, pictures,
 * snapshots, logs. Stop the staging server first (or leave its writer on 'vercel'); what is in staging is replaced.
 */
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const PRODUCTION_REF = 'xqkyaqxuoaxadpkcdhch';
/** Parents before children. */
const GAME = ['apex_campaigns', 'apex_campaign_members', 'apex_profiles', 'apex_character_assignments', 'apex_scenes', 'apex_scene_assignments', 'apex_scene_tokens', 'apex_scene_ledgers', 'apex_scene_budgets', 'apex_scene_clocks', 'apex_scene_exploration', 'apex_scene_vision', 'apex_party_locations', 'apex_scene_travel', 'apex_character_sheets', 'apex_custom_rules', 'apex_game_states'];
const RULES = ['dnd_meta', 'dnd_classes', 'dnd_class_levels', 'dnd_subclasses', 'dnd_features', 'dnd_races', 'dnd_subraces', 'dnd_traits', 'dnd_equipment', 'dnd_magic_items', 'dnd_monsters', 'dnd_spells', 'dnd_reference'];
const KEYS = { apex_campaigns: 'id', apex_campaign_members: 'campaign_id,user_id', apex_profiles: 'campaign_id,profile_key', apex_scenes: 'campaign_id,id', apex_scene_assignments: 'campaign_id,user_id' };

export function checkTarget(url, from) {
  const host = new URL(url).hostname.toLowerCase();
  if (url.toLowerCase().includes(PRODUCTION_REF)) throw new Error('The target is the PRODUCTION project. Nothing was changed.');
  if (host === new URL(from).hostname.toLowerCase() && new URL(url).port === new URL(from).port) throw new Error('Source and target are the same database.');
}
const headers = (key) => ({ apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' });
async function answer(r, what) { const t = await r.text(); if (!r.ok) { let m = t; try { m = JSON.parse(t).message; } catch { /* plain */ } throw new Error(`${what}: ${r.status} ${String(m).slice(0, 300)}`); } return t ? JSON.parse(t) : null; }
/** The only way this program talks to production. */
async function readAll(src, table) { const out = []; for (let at = 0; ; at += 500) { const rows = await answer(await fetch(`${src.url}/rest/v1/${table}?select=*&limit=500&offset=${at}`, { method: 'GET', headers: headers(src.key) }), `read ${table}`); out.push(...rows); if (rows.length < 500) return out; } }

export async function copy(src, dst, { passwords = false, log = console.log } = {}) {
  checkTarget(dst.url, src.url);
  const send = async (method, path, body, prefer = 'return=minimal') => answer(await fetch(`${dst.url}/rest/v1/${path}`, { method, headers: { ...headers(dst.key), prefer }, body: body === undefined ? undefined : JSON.stringify(body) }), `write ${path.split('?')[0]}`);
  const put = async (table, rows) => { for (let i = 0; i < rows.length; i += 100) await send('POST', `${table}${KEYS[table] ? `?on_conflict=${KEYS[table]}` : ''}`, rows.slice(i, i + 100), 'resolution=merge-duplicates,return=minimal'); };
  const data = {}; for (const t of [...GAME, ...RULES, ...(passwords ? ['apex_profile_credentials'] : [])]) data[t] = await readAll(src, t);
  if (!data.apex_game_states.length) throw new Error('The source has no game.');
  // read twice: nobody may have played in between, otherwise places and state would not fit together
  const version = (await readAll(src, 'apex_game_states'))[0]?.version; if (version !== data.apex_game_states[0].version) throw new Error('Somebody is playing. Please copy while nobody plays – nothing was changed.');
  await send('DELETE', 'apex_campaigns?slug=eq.main');
  for (const t of GAME) {
    let rows = data[t];
    if (t === 'apex_campaigns') { await put(t, rows); await send('DELETE', `apex_scenes?campaign_id=in.(${rows.map((r) => r.id).join(',')})`); log(`${t}: ${rows.length}`); continue; } // the trigger made an Arena of its own
    if (t === 'apex_profiles') rows = rows.map(({ email: _e, ...r }) => r);
    if (t === 'apex_campaign_members') rows = rows.map((r) => ({ ...r, email: null }));
    if (t === 'apex_scenes') await put(t, rows.map((r) => ({ ...r, parent_scene_id: null, thumbnail_asset_id: null })));
    if (t === 'apex_scenes') rows = rows.map((r) => ({ ...r, thumbnail_asset_id: null }));
    await put(t, rows); log(`${t}: ${rows.length}`);
  }
  if (passwords) { await put('apex_profile_credentials', data.apex_profile_credentials); log('passwords: copied'); }
  for (const t of RULES) { const there = await readAll(dst, t); if (!there.length) await put(t, data[t]); log(`${t}: ${there.length ? 'already there' : data[t].length}`); }
  return { version };
}

function hidden(question) {
  return new Promise((done) => { const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true }); process.stdout.write(question); rl._writeToOutput = () => undefined; rl.question('', (v) => { rl.close(); process.stdout.write('\n'); done(v.trim()); }); });
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const from = process.env.SOURCE_URL ?? `https://${PRODUCTION_REF}.supabase.co`, to = process.env.STAGING_URL;
    if (!to) throw new Error('Set STAGING_URL to the address of the staging project (https://….supabase.co).');
    checkTarget(to, from); console.log(`From ${from} (read only)\nTo   ${to} (the game there is replaced)`);
    const a = process.env.SOURCE_KEY ?? await hidden('Secret key of PRODUCTION (only used for reading): '), b = process.env.STAGING_KEY ?? await hidden('Secret key of STAGING: ');
    const r = await copy({ url: from.replace(/\/$/, ''), key: a }, { url: to.replace(/\/$/, ''), key: b }, { passwords: process.argv.includes('--with-passwords') });
    console.log(`Done. Version ${r.version}.`);
  } catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
}
