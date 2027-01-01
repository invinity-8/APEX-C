/** Start of the game server (docs/GAME_SERVER.md). Settings: APEX_ENV, SUPABASE_URL, SUPABASE_SECRET_KEY, PORT. */
import { hostname } from 'node:os';
import { join } from 'node:path';
import { APP_VERSION } from '../src/build/version.js';
import { Driver } from '../src/server/live/driver.js';
import { readLiveEnv } from '../src/server/live/env.js';
import { GameServer } from '../src/server/live/gameServer.js';
import { createHttp } from '../src/server/live/http.js';
import { Hub } from '../src/server/live/hub.js';
import { FENCE_HEADER, SupabaseStore } from '../src/server/live/store.js';
import { SupabaseRepo } from '../src/server/supabaseRepo.js';

// a log that nobody reads any more must not keep the process busy (every line would be an error of its own)
for (const out of [process.stdout, process.stderr]) out.on('error', () => undefined);

const env = readLiveEnv(process.env);
if ('problem' in env) { console.error(`[apex-server] not started: ${env.problem}`); process.exit(1); }
// the website and op=version name the commit that runs
process.env.APEX_COMMIT_SHA ??= process.env.RAILWAY_GIT_COMMIT_SHA; process.env.NODE_ENV ??= 'production';

const owner = `${env.stage}:${process.env.RAILWAY_DEPLOYMENT_ID ?? hostname()}:${crypto.randomUUID().slice(0, 8)}`;
const server: GameServer = new GameServer({
  base: new SupabaseRepo(env, { headers: () => ({ [FENCE_HEADER]: String(server.fence) }) }), store: new SupabaseStore(env), owner,
  // without the lease this process must not go on; the platform starts a new one that loads afresh
  onFenced: () => { hub.close(); setTimeout(() => process.exit(1), 300); },
});
const hub = new Hub(server), driver = new Driver(server, hub);
const http = createHttp({ server, hub, dist: process.env.APEX_DIST ?? join(process.cwd(), 'dist'), facts: { environment: env.stage, commit: env.commit, version: APP_VERSION }, more: () => ({ clock: driver.stats, pushes: hub.stats }) });
http.listen(env.port, () => console.log(`[apex-server] ${env.stage}, port ${env.port}`));
void server.start().catch((e: unknown) => { console.error('[apex-server] start failed:', (e as Error).message); process.exit(1); });

let stopping = false;
async function stop(why: string) {
  if (stopping) return; stopping = true; console.log(`[apex-server] ${why}`);
  setTimeout(() => process.exit(1), 35_000); // before the platform kills it (40 s)
  // the devices come back by themselves and meet the next instance
  driver.stop(); hub.close(); const saved = await server.stop(); http.close(); http.closeAllConnections();
  process.exit(saved ? 0 : 1);
}
process.on('SIGTERM', () => void stop('SIGTERM')); process.on('SIGINT', () => void stop('SIGINT'));
process.on('unhandledRejection', (e) => console.error('[apex-server] unhandled', (e as Error)?.message));
// unknown state: save what is consistent and start again
process.on('uncaughtException', (e) => { console.error('[apex-server] uncaught', e?.stack ?? e); void stop('uncaught error'); });
