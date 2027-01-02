/** Game server – HTTP: the API, the website (same address, so the cookie and the origin check keep working), /healthz and /live. */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { ApiRequest } from '../api.js';
import type { GameServer } from './gameServer.js';
import { LIVE_PATH, type Hub } from './hub.js';

const gz = promisify(gzip), br = promisify(brotliCompress);
const MAX_BODY = 4_200_000;
/** The same as in vercel.json. */
const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'DENY' };
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const SQUEEZE = new Set(['.js', '.mjs', '.css', '.json', '.svg', '.wasm', '.bin', '.glb']);

export interface HttpOptions { server: GameServer; hub: Hub; /** folder of the built website; null: API only */ dist: string | null; /** facts for /healthz and op=health, nothing secret */ facts: Record<string, unknown>; /** more numbers for /healthz */ more?: () => Record<string, unknown>; quiet?: boolean }

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
/** The address the edge saw (x-real-ip); x-forwarded-for can be invented by the caller and is not used. */
const ipOf = (req: IncomingMessage) => one(req.headers['x-real-ip'])?.trim() || req.socket.remoteAddress || null;

function read(req: IncomingMessage): Promise<string | null> {
  return new Promise((done, fail) => {
    const parts: Buffer[] = []; let size = 0, over = false;
    req.on('data', (b: Buffer) => { size += b.length; if (size > MAX_BODY) { over = true; parts.length = 0; } else if (!over) parts.push(b); });
    req.on('end', () => done(over ? null : Buffer.concat(parts).toString('utf8'))); req.on('error', fail);
  });
}

export function createHttp(o: HttpOptions): Server {
  const json = async (req: IncomingMessage, res: ServerResponse, status: number, body: unknown, cookies: string[] = [], more: Record<string, string> = {}) => {
    let data: Buffer = Buffer.from(JSON.stringify(body) ?? ''); const head: Record<string, string | string[]> = { ...SAFE, 'content-type': TYPES['.json'], 'cache-control': 'no-store', ...more };
    if (cookies.length) head['set-cookie'] = cookies;
    if (data.length > 2048 && /\bgzip\b/.test(one(req.headers['accept-encoding']) ?? '')) { data = await gz(data, { level: 4 }); head['content-encoding'] = 'gzip'; }
    head['content-length'] = String(data.length); res.writeHead(status, head); res.end(data);
  };

  const api = async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const op = url.searchParams.get('op') ?? '', from = performance.now(); let status = 500;
    // how long the server itself took, without the way there and back (also shown by the browser's network tools)
    const took = () => res.setHeader('server-timing', `app;dur=${(performance.now() - from).toFixed(1)}`);
    try {
      if (req.method !== 'GET' && req.method !== 'POST') { status = 405; return await json(req, res, 405, { error: 'Method not allowed.' }); }
      let body: unknown = null;
      if (req.method === 'POST') {
        const text = await read(req); if (text === null) { status = 413; return await json(req, res, 413, { error: 'Request too large.' }); }
        try { body = text ? JSON.parse(text) : null; } catch { status = 400; return await json(req, res, 400, { error: 'Invalid JSON.' }); }
      }
      const headers: ApiRequest['headers'] = {}; for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(', ') : v;
      const r = await o.server.handle({ method: req.method, op, query: Object.fromEntries(url.searchParams.entries()), body, headers, ip: ipOf(req) });
      status = r.status; took();
      if (r.status === 302 && r.headers?.location) { res.writeHead(302, { ...SAFE, 'cache-control': 'no-store', ...r.headers }); res.end(); return; }
      if (r.status === 200 && req.method === 'POST') { const live = one(req.headers['x-apex-live']); if (o.hub.owns(live, req.headers.cookie)) o.hub.saw(live, r.body); }
      if (r.status === 200 && op === 'health') { const h = r.body as { errors?: string[] }; return await json(req, res, 200, { serverConfigured: true, ok: !h.errors?.length, ...o.facts, ...(r.body as object), server: o.server.health() }); }
      await json(req, res, r.status, r.body, r.cookies, r.headers);
    } catch (e) {
      console.error('[apex-server] request', (e as Error).message); if (!res.headersSent) await json(req, res, 500, { error: 'Internal server error. Please try again.' }); else res.destroy();
    } finally {
      const ms = Math.round(performance.now() - from), line = `[apex-timing] ${req.method} op=${op.replace(/[^\w-]/g, '').slice(0, 24)} status=${status} ms=${ms}`;
      if (status >= 500 || ms > 1000) console.warn(line); else if (!o.quiet && req.method === 'POST') console.log(line);
    }
  };

  // ---------------------------------------------------------------- website
  const root = o.dist && existsSync(join(o.dist, 'index.html')) ? normalize(o.dist) : null;
  // the page learns from its own head that a game server delivers it (online/config.ts)
  const index = root ? Buffer.from(readFileSync(join(root, 'index.html'), 'utf8').replace('<head>', '<head>\n    <meta name="apex-live" content="1" />')) : null;
  const squeezed = new Map<string, Promise<Buffer>>();
  const page = async (req: IncomingMessage, res: ServerResponse, path: string) => {
    if (!root || !index) return json(req, res, 404, { error: 'No website here.' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(req, res, 405, { error: 'Method not allowed.' });
    let name: string; try { name = decodeURIComponent(path); } catch { return json(req, res, 400, { error: 'Invalid address.' }); }
    const file = normalize(join(root, name)), inside = file.startsWith(root + sep) && !name.includes('\0'), ext = extname(file).toLowerCase();
    const st = inside && name !== '/index.html' && existsSync(file) ? statSync(file) : null;
    if (!st?.isFile()) {
      // files that are gone (an old bundle after a deployment) are missing; every other address is the app
      if (path.startsWith('/assets/')) return json(req, res, 404, { error: 'Not found.' });
      res.writeHead(200, { ...SAFE, 'content-type': TYPES['.html'], 'cache-control': 'no-cache', 'content-length': index.length }); res.end(req.method === 'HEAD' ? undefined : index); return;
    }
    const tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`, head: Record<string, string | number> = { ...SAFE, 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600', etag: tag };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); res.end(); return; }
    const accepts = one(req.headers['accept-encoding']) ?? '', kind = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
    if (kind && SQUEEZE.has(ext) && st.size > 1024) {
      const key = `${kind}:${file}`; let p = squeezed.get(key);
      if (!p) { const raw = readFileSync(file); p = kind === 'br' ? br(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : gz(raw); squeezed.set(key, p); }
      const data = await p; res.writeHead(200, { ...head, 'content-encoding': kind, vary: 'accept-encoding', 'content-length': data.length }); res.end(req.method === 'HEAD' ? undefined : data); return;
    }
    // APEX 4.10 – music is fetched piece by piece (and some browsers play nothing without this)
    head['accept-ranges'] = 'bytes'; const want = /^bytes=(\d*)-(\d*)$/.exec(one(req.headers.range) ?? '');
    if (want && (want[1] || want[2])) {
      const start = want[1] ? Number(want[1]) : Math.max(0, st.size - Number(want[2])), end = want[1] && want[2] ? Math.min(st.size - 1, Number(want[2])) : st.size - 1;
      if (start > end || start >= st.size) { res.writeHead(416, { ...SAFE, 'content-range': `bytes */${st.size}` }); res.end(); return; }
      res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 }); if (req.method === 'HEAD') { res.end(); return; }
      createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res); return;
    }
    res.writeHead(200, { ...head, 'content-length': st.size }); if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  };

  const http = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    void (async () => {
      if (url.pathname === '/healthz') {
        // healthy: able to do its work, or waiting for its turn during a deployment. Not healthy: no lease to hope for, no database.
        const h = o.server.health(), fine = h.role === 'active' || h.role === 'standby' || h.role === 'waiting';
        return json(req, res, fine ? 200 : 503, { ok: fine, ...o.facts, ...h, connections: o.hub.size, ...(o.more?.() ?? {}) });
      }
      if (url.pathname === '/api/apex') return api(req, res, url);
      if (url.pathname.startsWith('/api/')) return json(req, res, 404, { error: 'Not found.' });
      return page(req, res, url.pathname);
    })().catch((e: unknown) => { console.error('[apex-server] http', (e as Error).message); if (!res.headersSent) res.writeHead(500); res.end(); });
  });
  // longer than the edge in front keeps a line open: otherwise a request may meet a line that is just being closed
  http.keepAliveTimeout = 75_000; http.headersTimeout = 80_000;
  http.on('upgrade', (req, socket, head) => { if (new URL(req.url ?? '/', 'http://x').pathname !== LIVE_PATH) { socket.destroy(); return; } void o.hub.upgrade(req, socket, head).catch(() => socket.destroy()); });
  return http;
}
