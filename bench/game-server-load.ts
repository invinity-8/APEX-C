/**
 * Load test of the game server: the GM and eight players, two trials of the Obelisk side by side, a fight with moving enemies.
 * Everything is real: PostgreSQL with all migrations, PostgREST, the built server as a process of its own, HTTP and WebSockets.
 * Between server and database sits a line with a delay (and now and then a hiccup) like the one between Railway and Supabase.
 *
 *   npm run build:server && npm run load -- --minutes 30
 * With --remote https://… it plays on a server that is already there (staging, filled with the world of --serve by
 * scripts/copy-to-staging.mjs); the goal is then checked against the time the server itself took (`server-timing`).
 * With --serve it only sets everything up and waits: a game server to look at in the browser.
 * Needs: PSQL (a command that reaches a throw-away PostgreSQL as superuser; the database apex_test is created anew),
 *        PGURI (the same server for PostgREST, e.g. postgres://postgres@127.0.0.1:5432/apex_test), POSTGREST (path of the program).
 */
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest, Agent } from 'node:http';
import { request as httpsRequest, Agent as HttpsAgent } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { createDemoState } from '../src/data/demo';
import { hexCentre, hexAt, passable } from '../src/campaign/hexScene';
import { parseMap, type SceneMap } from '../src/campaign/maps';
import { activeActors } from '../src/game/sceneActions';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import type { GameState } from '../src/game/types';
import { hashPassword } from '../src/server/auth';
import { applyPatch, type Packed } from '../src/state/delta';

const arg = (name: string, or: number) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : or; };
const MINUTES = arg('minutes', 1), LINE_MS = arg('line', 25), HICCUP = arg('hiccup', 0.01), PORT = 8791, DB_PORT = 8792, REST_PORT = 8793;
const PSQL = process.env.PSQL ?? 'psql -h 127.0.0.1 -U postgres', PGURI = process.env.PGURI ?? 'postgres://postgres@127.0.0.1:5432/apex_test', POSTGREST = process.env.POSTGREST ?? 'postgrest';
const KEY = 'bench-only-secret-bench-only-secret-123', dir = mkdtempSync(join(tmpdir(), 'apex-load-'));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), rnd = (a: number, b: number) => a + Math.random() * (b - a), pick = <T>(l: T[]): T | undefined => l[Math.floor(Math.random() * l.length)];
const sql = (text: string, db = 'apex_test') => { const f = join(dir, 'q.sql'); writeFileSync(f, text); return execSync(`${PSQL} -q -A -t -v ON_ERROR_STOP=1 -d ${db} -f ${f}`, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim(); };
const jwt = (payload: object) => { const p = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`; return `${p}.${createHmac('sha256', KEY).update(p).digest('base64url')}`; };
const kids: ChildProcess[] = []; process.on('exit', () => { for (const k of kids) k.kill('SIGKILL'); });
/** Strong enough to stand for half an hour; with few points the heroes fall and wait for their death saves. */
const HP = arg('hp', 300);
const PASSWORD = 'bench-test-password', HEROES = Array.from({ length: 8 }, (_, i) => `hero${i + 1}`);

// ---------------------------------------------------------------- the world
async function seed() {
  execSync('bash scripts/verify-db-local.sh', { env: { ...process.env, PSQL }, stdio: 'pipe' });
  const s = createDemoState({ radius: 39, seed: 7 }), model = s.tokens.sinna, know = s.knowledge.sinna;
  for (const id of Object.keys(s.tokens)) if (s.tokens[id].kind === 'player') { delete s.tokens[id]; delete s.knowledge[id]; }
  for (const id of HEROES) { s.tokens[id] = { ...structuredClone(model), id, name: id }; s.knowledge[id] = structuredClone(know); }
  const sheet: CharacterSheet = { ...emptySheet(), details: [{ id: 'c', label: 'Race, class & level', value: 'Fighter 5' }], attributes: [{ id: 's', name: 'Strength', value: '18', modifier: '+4' }, { id: 'd', name: 'Dexterity', value: '14', modifier: '+2' }], combat: [{ id: 'p', label: 'Proficiency bonus', value: '+3' }, { id: 's', label: 'Speed (walking)', value: '30ft.' }], hitPoints: { current: HP, max: HP, temp: 0 }, attacks: [{ id: 'q', name: 'Club', bonus: '+7', damage: '1d6+4 bludgeoning', range: '5 ft', notes: '' }, { id: 'b', name: 'Shortbow', bonus: '+6', damage: '1d6+2 piercing', range: '80/320 ft', notes: '' }] };
  const hash = await hashPassword(PASSWORD), q = (v: unknown) => `$apex$${typeof v === 'string' ? v : JSON.stringify(v)}$apex$`;
  sql(`do $x$ declare c uuid; begin select id into c from public.apex_campaigns where slug = 'main';
    update public.apex_profiles set active = true where campaign_id = c and role = 'gm'; delete from public.apex_profiles where campaign_id = c and role = 'player';
    ${HEROES.map((h, i) => `insert into public.apex_profiles(campaign_id, profile_key, display_name, character_name, role, token_ids, sort, active) values (c, '${h}', '${h}', '${h}', 'player', '{${h}}', ${i + 2}, true);`).join('\n')}
    insert into public.apex_campaign_members(campaign_id, user_id, role) select c, user_id, role from public.apex_profiles where campaign_id = c on conflict do nothing;
    insert into public.apex_profile_credentials(campaign_id, profile_key, password_hash) select c, profile_key, ${q(hash)} from public.apex_profiles where campaign_id = c on conflict (campaign_id, profile_key) do update set password_hash = excluded.password_hash;
    ${HEROES.map((h) => `insert into public.apex_character_sheets(campaign_id, token_id, data) values (c, '${h}', ${q(sheet)}) on conflict do nothing;`).join('\n')}
    insert into public.apex_game_states(campaign_id, state, version) values (c, ${q(s)}, 1) on conflict (campaign_id) do update set state = excluded.state, version = 1;
  end $x$; select apex_private.set_writer('server');`);
  return sql(`select id from public.apex_campaigns where slug = 'main'`);
}

/** The line to the database: /rest/v1 → PostgREST, slower, with hiccups. */
const line = { requests: 0, down: false };
function startLine() {
  const agent = new Agent({ keepAlive: true, maxSockets: 20 });
  createServer((req, res) => {
    line.requests++; const ms = LINE_MS + (Math.random() < HICCUP ? 1500 : 0);
    setTimeout(() => { const up = httpRequest({ agent, host: '127.0.0.1', port: REST_PORT, method: req.method, path: (req.url ?? '').replace('/rest/v1', ''), headers: req.headers }, (r) => { res.writeHead(r.statusCode ?? 500, r.headers); r.pipe(res); }); up.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(up); }, ms);
  }).listen(DB_PORT, '127.0.0.1');
}

// ---------------------------------------------------------------- the devices
const accepted: number[] = [], times: Record<string, number[]> = {}, statuses: Record<string, number> = {}, faults: string[] = [], refusals: Record<string, number> = {}; let views = 0, deltas = 0, resyncs = 0, reconnects = 0; const pushes: number[] = [];
const remoteAt = process.argv.indexOf('--remote'), REMOTE = remoteAt > 0 ? new URL(process.argv[remoteAt + 1]) : null, own: number[] = [];
const host = REMOTE?.host ?? `127.0.0.1:${PORT}`, httpAgent = new Agent({ keepAlive: true, maxSockets: 200 }), tls = new HttpsAgent({ keepAlive: true, maxSockets: 200, proxyEnv: process.env } as ConstructorParameters<typeof HttpsAgent>[0]), site = `${REMOTE ? 'https' : 'http'}://${host}`;
const where = REMOTE ? { agent: tls, host: REMOTE.hostname, port: 443 } : { agent: httpAgent, host: '127.0.0.1', port: PORT };
function call(method: string, path: string, cookie: string, body?: unknown, more: Record<string, string> = {}): Promise<{ status: number; json: unknown; cookie?: string; took?: number }> {
  return new Promise((ok, fail) => {
    const r = (REMOTE ? httpsRequest : httpRequest)({ ...where, method, path, timeout: 25_000, headers: { host, origin: site, 'x-apex-csrf': '1', cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...more } }, (res) => { const parts: Buffer[] = []; res.on('data', (b: Buffer) => parts.push(b)); res.on('end', () => { let json: unknown = null; try { json = JSON.parse(Buffer.concat(parts).toString()); } catch { /* empty */ } ok({ status: res.statusCode ?? 0, json, took: Number(/dur=([\d.]+)/.exec(String(res.headers['server-timing']))?.[1]) || undefined, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); }); });
    r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', fail); r.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
class Device {
  cookie = ''; id = ''; view: Record<string, unknown> | null = null; ws: WebSocket | null = null; private held = new Map<string, Record<string, unknown>>(); base = 'new'; closed = false; trial: Record<string, unknown> | null = null; onPush: (() => void) | null = null;
  constructor(readonly name: string) {}
  async signIn() { const r = await call('POST', '/api/apex?op=login', '', { username: this.name, password: PASSWORD }); if (r.status !== 200) throw new Error(`login ${this.name}: ${r.status} ${JSON.stringify(r.json)}`); this.cookie = r.cookie!; this.connect(); while (!this.view) await wait(20); }
  private connect() {
    const ws = this.ws = new WebSocket(`${site.replace('http', 'ws')}/live`, { ...(REMOTE ? { agent: tls } : {}), headers: { cookie: this.cookie, origin: site } });
    ws.on('error', () => undefined); ws.on('close', () => { if (!this.closed) { reconnects++; setTimeout(() => this.connect(), 500); } });
    ws.on('message', (raw) => { const m = JSON.parse(String(raw)) as { t: string; id?: string; body?: unknown; reply?: Record<string, unknown> }; if (m.t === 'hello') { this.id = m.id!; ws.send(JSON.stringify({ t: 'have', base: this.base, version: (this.view?.version as number) ?? 0 })); } else if (m.t === 'view') { views++; if (!this.take(m.body)) { resyncs++; ws.send(JSON.stringify({ t: 'resync' })); } this.onPush?.(); } else if (m.t === 'trial') this.trial = m.reply ?? null; });
  }
  take(b: unknown): boolean {
    const x = b as { delta?: Packed; base?: string } & Record<string, unknown>; let whole: Record<string, unknown>, base: string;
    if (x.delta) { const old = this.held.get(x.delta.from); if (!old) return false; deltas++; whole = applyPatch(old, x.delta.patch) as Record<string, unknown>; base = x.delta.base; } else { const { base: b2, ...rest } = x; whole = rest; base = b2 ?? 'new'; }
    this.held.set(base, whole); this.base = base; while (this.held.size > 5) this.held.delete(this.held.keys().next().value!); if (((whole.version as number) ?? 0) >= ((this.view?.version as number) ?? 0)) this.view = whole; return true;
  }
  async get(op: string, query = '') { return this.timed(`GET ${op}`, () => call('GET', `/api/apex?op=${op}${query}`, this.cookie)); }
  /** An action of a person: what counts for the goal. */
  async act(op: string, body: Record<string, unknown>, label = `${op}${body.action ? ` ${String(body.action)}` : ''}`) {
    const follow = op === 'scene-turn' || op === 'scene-motion' ? { follow: { base: this.base } } : op === 'command' ? { base: this.base } : {};
    const r = await this.timed(label, () => call('POST', `/api/apex?op=${op}`, this.cookie, { ...body, ...follow }, { 'x-apex-live': this.id }));
    const j = r.json as Record<string, unknown> | null; if (r.status === 200 && j && (op === 'command' || j.payload)) this.take(j.payload ?? j);
    if (r.status === 200) { accepted.push(r.ms); if (r.took !== undefined) own.push(r.took); } if (r.status >= 400) { const k = `${label}: ${r.status} ${String(j?.error).slice(0, 90)}`; refusals[k] = (refusals[k] ?? 0) + 1; }
    return r;
  }
  private async timed(label: string, f: () => ReturnType<typeof call>) {
    const from = performance.now();
    try { const r = await f(); const ms = performance.now() - from; (times[label] ??= []).push(ms); statuses[r.status] = (statuses[r.status] ?? 0) + 1; if (r.status >= 500) faults.push(`${label}: ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`); return { ...r, ms }; } catch (e) { faults.push(`${label}: ${(e as Error).message}`); return { status: 0, json: null, ms: 0 }; }
  }
  close() { this.closed = true; this.ws?.close(); }
}

// ---------------------------------------------------------------- what people do
let ending = false;
const stateOf = (gm: Device) => gm.view?.state as GameState;
/** One player in a fight on `scene`: walks, strikes, shoots, ends the turn. */
async function play(p: Device, gm: Device, sceneOf: () => string | null) {
  while (!ending) {
    await wait(rnd(900, 2200)); const sceneId = sceneOf(), s = stateOf(gm), snap = p.view?.scene as import('../src/server/sceneRuntime').SceneSnapshot | undefined; if (!sceneId || !s || snap?.scene?.id !== sceneId) continue;
    const fight = s.sceneEncounters?.[sceneId], mine = `pc-${p.name}`, active = fight?.status === 'active', map = snap.scene.map as unknown as SceneMap, me = snap.motion?.tokens.find((t) => t.tokenId === p.name); if (!me || !map.hex) continue;
    for (const r of (snap.reactions ?? []).slice(0, 1)) await p.act('scene-turn', { sceneId, action: 'reaction', offerId: r.id, accept: Math.random() < 0.6 });
    if (active && !activeActors(fight).includes(mine)) continue;
    const foes = (s.sceneEnemies?.[sceneId] ?? []).filter((e) => !e.defeated && e.side !== 'ally'), foe = foes.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
    const h = hexAt(map, me), t = foe && Math.random() < 0.6 ? hexAt(map, foe) : { q: h.q + Math.round(rnd(-3, 3)), r: h.r + Math.round(rnd(-3, 3)) }, n = Math.max(1, Math.abs(t.q - h.q), Math.abs(t.r - h.r)), f = Math.min(1, 3 / n), to = hexCentre(map, { q: Math.round(h.q + (t.q - h.q) * f), r: Math.round(h.r + (t.r - h.r) * f) });
    if (passable(map, hexAt(map, to))) await p.act('scene-motion', { action: 'move', requestId: crypto.randomUUID(), sceneId, sceneRevision: snap.scene.revision, tokenId: p.name, tokenVersion: me.version, assignmentRevision: snap.assignmentRevision, epoch: 0, x: to.x, y: to.y });
    if (foe) { await wait(rnd(300, 900)); await p.act('scene-turn', { sceneId, action: 'attack', tokenId: p.name, enemyId: foe.id, attackIndex: Math.hypot(foe.x - me.x, foe.y - me.y) < 60 ? 0 : 1 }); }
    const now = stateOf(gm).sceneEncounters?.[sceneId]; if (now?.status === 'active' && activeActors(now).includes(mine)) { await wait(rnd(200, 600)); await p.act('scene-turn', { sceneId, action: 'endTurn', encounterId: now.id, turnSerial: now.turnSerial ?? 0 }); }
    if (Math.random() < 0.05) await p.get('sheet', `&token=${p.name}`); if (Math.random() < 0.03) await p.act('sheet', { action: 'adjust', tokenId: p.name, target: 'hp', delta: -1 });
    if (Math.random() < 0.02) await p.act('journal', { action: 'save', id: crypto.randomUUID(), version: 0, entry: { title: 'Note', body: 'x', category: 'Personal Notes', tags: [], pinned: false, sharing: 'private', scene_id: null, game_date: '', image_id: null } });
  }
}
const runs = { started: 0, won: 0, lost: 0 }, main_ = { foesSeen: new Set<string>(), turns: 0, stalls: [] as string[] };
/** One player climbs the Obelisk, again and again. */
async function climb(p: Device, gm: Device) {
  const mine = () => Object.values(stateOf(gm).obelisk?.runs ?? {}).find((r) => r.tokenId === p.name); let last = '';
  void play(p, gm, () => { const r = mine(); return r && !r.phase && !r.won ? r.sceneId : null; });
  while (!ending) {
    const r = mine();
    if (!r) { const res = await p.act('obelisk', { action: 'start', tokenId: p.name, tier: 1 }); if (res.status === 200) { runs.started++; await wait(rnd(500, 1500)); await p.act('obelisk', { action: 'ready' }); } await wait(1500); } else if (r.won) { if (last !== r.id) { last = r.id; runs.won++; } await p.act('obelisk', { action: 'withdraw' }); await wait(1000); }
    else { // nobody looks for anybody forever: the GM calls for initiative
      const since = Date.now() - Date.parse(r.startedAt); if (!r.phase && since > 15_000 && !stateOf(gm).sceneEncounters?.[r.sceneId]) await gm.act('scene-turn', { sceneId: r.sceneId, action: 'startInitiative' });
      if (since > 240_000) { runs.lost++; await gm.act('obelisk', { action: 'end', userId: r.userId }); }
    }
    await wait(1000);
  }
}
async function lead(gm: Device, sceneId: string, map: SceneMap) {
  let n = 0, seen = 0, turn = '', since = Date.now();
  while (!ending) {
    await wait(rnd(800, 1800)); n++; const s = stateOf(gm), fight = s.sceneEncounters?.[sceneId], foes = (s.sceneEnemies?.[sceneId] ?? []).filter((e) => !e.defeated);
    if ((gm.view!.version as number) !== seen) { seen = gm.view!.version as number; await gm.get('scene-runtime', `&focus=${sceneId}&base=new`); }
    for (const e of foes) main_.foesSeen.add(e.id);
    // a fight that stands still would make the test worthless: say so
    const at = `${fight?.id}:${fight?.turnSerial}`; if (at !== turn) { turn = at; since = Date.now(); main_.turns++; } else if (Date.now() - since > 30_000) { since = Date.now(); main_.stalls.push(JSON.stringify({ acting: activeActors(fight ?? null), done: fight?.blockDone, status: fight?.status, dying: s.sceneDying?.[sceneId], reactions: (s.sceneReactions?.[sceneId] ?? []).map((r) => r.reactor), ai: s.sceneAi?.[sceneId] }).slice(0, 700)); console.log("stands still", main_.stalls.at(-1)); }
    if (foes.length < 4) await gm.act('scene-turn', { sceneId, action: 'enemyAdd', templateId: pick(['goblin', 'kobold', 'orc', 'skeleton']), ...hexCentre(map, { q: Math.round(rnd(-3, 3)), r: Math.round(rnd(-3, 3)) }) });
    if (fight?.status !== 'active') await gm.act('scene-turn', { sceneId, action: 'startInitiative' });
    if (n % 12 === 0) for (const m of ((await gm.get('party')).json as { members: Array<{ tokenId: string; hp: { current: number } | null }> } | null)?.members ?? []) if (m.hp && m.hp.current < HP / 2) await gm.act('sheet', { action: 'adjust', tokenId: m.tokenId, target: 'hp', delta: Math.round(HP / 2) });
    if (n % 9 === 0) { const from = performance.now(), other = gm0.others[0]; other.onPush = () => { pushes.push(performance.now() - from); other.onPush = null; }; await gm.act('command', { campaignId: gm.view!.campaignId, command: { type: 'setDay', day: 1 + (n % 300) }, requestId: crypto.randomUUID().replace(/-/g, '') }); }
    if (n % 40 === 0) await gm.act('admin', { action: 'createSnapshot', label: 'load' });
  }
}
const gm0: { others: Device[] } = { others: [] };
const q = (l: number[], p: number) => { const s = [...l].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))] * 10) / 10 : 0; };

/** Everybody signs in, the GM prepares the fight. */
async function gather() {
  const gm = new Device('GM'), players = HEROES.map((h) => new Device(h)); gm0.others = players.slice(2); await gm.signIn(); await Promise.all(players.map((p) => p.signIn()));
  await gm.act('obelisk', { action: 'anytime', on: true });
  const made = ((await gm.act('scenes', { name: 'Load', category: 'battle', template: 'hex-battle' }, 'setup')).json as { scene: { id: string; revision: number; metadata: unknown } }).scene, meta = parseMap(made.metadata)!, field = { ...meta, hex: { ...meta.hex!, terrain: 'S'.repeat(meta.hex!.terrain.length) } } as SceneMap;
  await gm.act('scenes', { action: 'publish', id: made.id, revision: made.revision, map: { ...meta, hex: { ...meta.hex!, terrain: 'S'.repeat(meta.hex!.terrain.length) } } }, 'setup');
  const list = ((await gm.get('scene-runtime')).json as { players: Array<{ userId: string; name: string; revision: number }> }).players.filter((p) => HEROES.slice(2).includes(p.name));
  await gm.act('scene-runtime', { sceneId: made.id, targets: list.map(({ userId, revision }) => ({ userId, revision })), requestId: crypto.randomUUID() }, 'setup'); await gm.act('scene-turn', { sceneId: made.id, action: 'ai', on: true });
  return { gm, players, made, field };
}
/** The same evening on a server somewhere else. */
async function far() {
  const { gm, players, made, field } = await gather(); accepted.length = own.length = 0; for (const k of Object.keys(times)) delete times[k]; for (const k of Object.keys(refusals)) delete refusals[k];
  const begun = Date.now(), before = (await call('GET', '/healthz', '')).json as Record<string, unknown>;
  void Promise.all([lead(gm, made.id, field), climb(players[0], gm), climb(players[1], gm), ...players.slice(2).map((p) => play(p, gm, () => made.id))]).catch((e: unknown) => { faults.push(`bot: ${(e as Error).stack}`); });
  while (Date.now() - begun < MINUTES * 60_000) { await wait(Math.min(60_000, MINUTES * 60_000 - (Date.now() - begun) + 5)); console.log(`${Math.round((Date.now() - begun) / 1000)} s, accepted ${own.length}, p95 ${q(own, 0.95)}, faults ${faults.length}`); }
  ending = true; await wait(3000); const health = (await call('GET', '/healthz', '')).json; for (const d of [gm, ...players]) d.close(); void before;
  const report = { minutes: MINUTES, accepted: own.length, server: { p50: q(own, 0.5), p95: q(own, 0.95), p99: q(own, 0.99), max: q(own, 1) }, withTheWay: { p50: q(accepted, 0.5), p95: q(accepted, 0.95) }, faults: faults.length, statuses, runs, enemies: main_.foesSeen.size, turns: main_.turns, stalls: main_.stalls.length, resyncs, reconnects, health };
  console.log(JSON.stringify(report, null, 1)); if (faults.length) console.log('faults:', faults.slice(0, 10)); const good = !faults.length && report.server.p95 < 200 && report.enemies > 0 && !report.stalls; console.log(good ? 'GOAL REACHED' : 'GOAL MISSED'); process.exit(good ? 0 : 1);
}
async function main() {
  if (REMOTE) return far();
  const campaign = await seed(); console.log('database ready');
  writeFileSync(join(dir, 'rest.conf'), `db-uri = "${PGURI}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${KEY}"\nserver-port = ${REST_PORT}\ndb-pool = 10\nlog-level = "crit"\n`);
  kids.push(spawn(POSTGREST, [join(dir, 'rest.conf')], { stdio: 'ignore' })); startLine(); await wait(1500);
  const env = { ...process.env, APEX_ENV: 'local', SUPABASE_URL: `http://127.0.0.1:${DB_PORT}`, SUPABASE_SECRET_KEY: jwt({ role: 'service_role' }), PORT: String(PORT) };
  const errors: string[] = []; let out = '';
  const launch = () => { const s = spawn(process.execPath, [...(process.env.PROFILE ? ['--cpu-prof', `--cpu-prof-dir=${process.env.PROFILE}`] : []), 'dist-server/main.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(s); s.stderr!.on('data', (b: Buffer) => { const t = String(b); errors.push(t); if (errors.length < 12) process.stderr.write(t); }); s.stdout!.on('data', (b: Buffer) => { if (out.length < 4000) out += String(b); }); return s; };
  let server = launch();
  for (let i = 0; ; i++) { const h = await call('GET', '/healthz', '').catch(() => null); if ((h?.json as { role?: string } | null)?.role === 'active') break; if (i > 60) throw new Error(`server not active: ${out} ${errors.join('')}`); await wait(250); }
  if (process.argv.includes('--serve')) { console.log(`ready: http://localhost:${PORT} – GM and ${HEROES.join(', ')}, password ${PASSWORD}`); server.on('exit', () => process.exit(0)); process.on('SIGTERM', () => server.kill('SIGTERM')); return; }
  const { gm, players, made, field } = await gather();
  accepted.length = own.length = 0; for (const k of Object.keys(times)) delete times[k]; for (const k of Object.keys(refusals)) delete refusals[k];
  const begun = Date.now(), cpu0 = process.cpuUsage(); void cpu0; let peak = 0; const cpuOf = () => { try { const f = execSync(`ps -o rss=,cputimes= -p ${server.pid}`, { encoding: 'utf8' }).trim().split(/\s+/).map(Number); peak = Math.max(peak, f[0] / 1024); return f[1]; } catch { return 0; } }; const c0 = cpuOf();
  const all = [lead(gm, made.id, field), climb(players[0], gm), climb(players[1], gm), ...players.slice(2).map((p) => play(p, gm, () => made.id))]; void Promise.all(all).catch((e: unknown) => { faults.push(`bot: ${(e as Error).stack}`); });
  // --crash: kill -9 in the middle; the next process takes over as soon as the lease has run out
  let crash: Record<string, unknown> | null = null;
  if (process.argv.includes('--crash')) setTimeout(async () => {
    const seen = gm.view!.version as number, at = Date.now(), had = faults.length; server.kill('SIGKILL'); const stored = JSON.parse(sql(`select json_build_object('version', s.version, 'age', extract(epoch from now() - s.updated_at)) from public.apex_game_states s where campaign_id = '${campaign}'`)) as { version: number; age: number };
    server = launch(); while ((gm.view!.version as number) <= seen + 500) await wait(50);
    crash = { versionSeen: seen, versionSaved: stored.version, lostChanges: seen - stored.version, lastSaveBeforeCrashS: Math.round(stored.age * 100) / 100, backAfterMs: Date.now() - at, requestsLost: faults.length - had }; faults.length = had; console.log('crash', JSON.stringify(crash));
  }, MINUTES * 30_000);
  while (Date.now() - begun < MINUTES * 60_000) { await wait(Math.min(10_000, MINUTES * 60_000 - (Date.now() - begun) + 5)); cpuOf(); if (MINUTES > 3 && Math.round((Date.now() - begun) / 1000) % 120 < 10) console.log(`${Math.round((Date.now() - begun) / 1000)} s, actions ${Object.values(times).reduce((a, l) => a + l.length, 0)}, faults ${faults.length}`); }
  ending = true; await wait(3000); const cpu = cpuOf() - c0, health = (await call('GET', '/healthz', '')).json as { saves: unknown; clock?: unknown }, clock = health.clock, last = (await gm.get('state')).json as { version: number; state: GameState };
  // SIGTERM: everything has to be in the database
  for (const d of [gm, ...players]) d.close(); server.kill('SIGTERM'); const code = await new Promise((r) => server.on('exit', r));
  const db = JSON.parse(sql(`select json_build_object('version', version, 'tokens', state -> 'tokens', 'day', state -> 'day') from public.apex_game_states where campaign_id = '${campaign}'`)) as { version: number; tokens: unknown; day: number };
  const acts = Object.entries(times).filter(([k]) => !k.startsWith('GET')), sent = acts.reduce((n, [, l]) => n + l.length, 0), flat = accepted, report = {
    // times of accepted actions only: what the rules refuse is answered faster
    minutes: MINUTES, sent, actions: flat.length, p50: q(flat, 0.5), p95: q(flat, 0.95), p99: q(flat, 0.99), max: q(flat, 1), under200: `${((100 * flat.filter((t) => t < 200).length) / flat.length).toFixed(2)} %`, faults: faults.length, timeouts: faults.filter((f) => /timeout|503|504/.test(f)).length, statuses, runs, enemies: main_.foesSeen.size, turns: main_.turns, stalls: main_.stalls.length, clock: clock, push: { p50: q(pushes, 0.5), p95: q(pushes, 0.95) }, views, deltas, resyncs, reconnects,
    database: { requests: line.requests, saves: health.saves }, server: { cpuSeconds: cpu, cpuShare: `${((100 * cpu) / (MINUTES * 60)).toFixed(1)} %`, peakMB: Math.round(peak), exit: code, versionSaved: Number(db.version) >= last.version, dayMatches: db.day === last.state.day },
    byAction: Object.fromEntries(Object.entries(times).sort((a, b) => q(b[1], 0.95) - q(a[1], 0.95)).map(([k, l]) => [k, { n: l.length, p50: q(l, 0.5), p95: q(l, 0.95), max: q(l, 1) }])),
  };
  console.log(JSON.stringify(report, null, 1)); console.log('refused by the rules:', JSON.stringify(Object.fromEntries(Object.entries(refusals).sort((a, b) => b[1] - a[1]).slice(0, 15)), null, 1)); if (faults.length) console.log('faults:', faults.slice(0, 10));
  if (main_.stalls.length) console.log('the fight stood still:', main_.stalls.slice(0, 4));
  const good = !report.timeouts && !faults.length && report.p95 < 200 && report.enemies > 0 && Number((clock as { steps?: number } | undefined)?.steps) > MINUTES && code === 0 && report.server.versionSaved && report.server.dayMatches; console.log(good ? 'GOAL REACHED' : 'GOAL MISSED'); process.exit(good ? 0 : 1);
}
main().catch((e: unknown) => { console.error(e); process.exit(1); });
