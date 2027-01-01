/** Game server – settings. Refuses to start rather than to write into the wrong database. Values are never printed. */
import { readServerEnv, type ServerEnv } from '../supabaseRepo.js';

/** The production project (public, see README). Staging must never use it. */
export const PRODUCTION_REF = 'xqkyaqxuoaxadpkcdhch';
export type Stage = 'staging' | 'production' | 'local';
export interface LiveEnv extends ServerEnv { stage: Stage; port: number; commit: string | null }

type Env = Record<string, string | undefined>;
/** The project a legacy key (a JWT) belongs to; new keys do not say. */
function refOfKey(key: string): string | null { try { return (JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8')) as { ref?: string }).ref ?? null; } catch { return null; } }

export function readLiveEnv(env: Env): LiveEnv | { problem: string } {
  const stage = env.APEX_ENV; if (stage !== 'staging' && stage !== 'production' && stage !== 'local') return { problem: 'APEX_ENV must be staging, production or local' };
  const db = readServerEnv({ SUPABASE_URL: env.SUPABASE_URL, SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY }); if (!db) return { problem: 'SUPABASE_URL or SUPABASE_SECRET_KEY is missing' };
  let host: string; try { host = new URL(db.url).hostname.toLowerCase(); } catch { return { problem: 'SUPABASE_URL is not an address' }; }
  const production = db.url.toLowerCase().includes(PRODUCTION_REF) || refOfKey(db.secretKey) === PRODUCTION_REF;
  if (stage !== 'production' && production) return { problem: `${stage} must not use the production database` };
  if (stage === 'production' && host !== `${PRODUCTION_REF}.supabase.co`) return { problem: 'production must use the production database' };
  if (stage === 'staging' && !host.endsWith('.supabase.co')) return { problem: 'staging needs a Supabase project of its own' };
  return { ...db, stage, port: Number(env.PORT) || 8080, commit: (env.RAILWAY_GIT_COMMIT_SHA ?? env.APEX_COMMIT_SHA ?? '').slice(0, 7) || null };
}
