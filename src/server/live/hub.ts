/**
 * Game server – the live connection (/live). It replaces Supabase Realtime: instead of "something changed, ask again" every device
 * gets its own filtered view, as the difference to the one it holds. The view is made by the same `GET op=state` as before, with the
 * cookie of the connection, so a player can never receive more than that request would answer.
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { GameServer } from './gameServer.js';
import type { SaveStatus } from './persister.js';

export const LIVE_PATH = '/live';
/** Closing codes the client understands: sign in again / come back in a moment. */
export const CLOSE = { signedOut: 4401, restarting: 4503 } as const;
/** Several changes of one action become one message. */
const GATHER_MS = 40;
/** One device gets at most one new view in this time; the first change comes at once. */
const GAP_MS = 200;
const BEAT_MS = 25_000;
const MAX_BUFFER = 2_000_000;

interface Conn { id: string; ws: WebSocket; cookie: string; headers: Record<string, string>; campaignId: string; userId: string; role: 'gm' | 'player'; as?: string; hexes?: string; base: string; version: number; ready: boolean; alive: boolean; sending: boolean; sentAt: number; later: ReturnType<typeof setTimeout> | null }

/** The browser's page and this server are the same site (like the CSRF check of the API). */
export function sameSite(headers: IncomingMessage['headers']): boolean {
  const origin = headers.origin; if (!origin) return true;
  const fwd = headers['x-forwarded-host'], host = (Array.isArray(fwd) ? fwd[0] : fwd) ?? headers.host;
  try { return !!host && new URL(origin).host === host.split(',')[0].trim(); } catch { return false; }
}

export class Hub {
  private wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: { threshold: 2048, concurrencyLimit: 4 } });
  private conns = new Map<string, Conn>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private beat: ReturnType<typeof setInterval>;
  private off: () => void;
  readonly stats = { pushed: 0, bytes: 0, whole: 0 };

  constructor(private server: GameServer) {
    const offEvents = server.on({
      version: (cid) => this.plan(cid),
      sheet: (cid, tokenId) => { const owners = new Set(server.campaign(cid)?.profiles.filter((p) => p.tokenIds.includes(tokenId)).map((p) => p.userId)); for (const c of this.of(cid)) if (c.role === 'gm' || owners.has(c.userId)) { this.send(c, { t: 'sheet' }); c.version = -1; } this.plan(cid); }, // 4.10 – hit points are part of the view as well
      save: (cid, s) => this.tellSaving(cid, s),
      revoked: () => void this.recheck(),
    });
    this.off = () => { offEvents(); };
    this.beat = setInterval(() => { for (const c of this.conns.values()) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } void this.recheck(); }, BEAT_MS);
  }
  private of(campaignId: string) { return [...this.conns.values()].filter((c) => c.campaignId === campaignId); }
  /** Who is connected right now (the clock only runs while somebody is there). */
  present(campaignId: string): Set<string> { return new Set(this.of(campaignId).map((c) => c.userId)); }
  get size() { return this.conns.size; }

  async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const refuse = (line: string) => { socket.write(`HTTP/1.1 ${line}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`); socket.destroy(); };
    socket.on('error', () => undefined);
    if (!sameSite(req.headers)) return refuse('403 Forbidden');
    if (this.server.role !== 'active') return refuse('503 Service Unavailable');
    const who = await this.server.who(req.headers.cookie); if (!who) return refuse('401 Unauthorized');
    if (this.of(who.campaignId).filter((c) => c.userId === who.userId).length >= 12) return refuse('429 Too Many Requests');
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const c: Conn = { id: crypto.randomUUID(), ws, cookie: req.headers.cookie!, headers: { cookie: req.headers.cookie! }, campaignId: who.campaignId, userId: who.userId, role: who.role, base: 'new', version: 0, ready: false, alive: true, sending: false, sentAt: 0, later: null };
      this.conns.set(c.id, c);
      ws.on('pong', () => { c.alive = true; });
      ws.on('message', (raw) => { c.alive = true; this.heard(c, String(raw)); });
      ws.on('close', () => this.conns.delete(c.id)); ws.on('error', () => ws.terminate());
      this.send(c, { t: 'hello', id: c.id, version: this.server.campaign(c.campaignId)?.version ?? 0 });
      const s = this.server.saving(c.campaignId); if (s && !s.ok && c.role === 'gm') this.send(c, { t: 'save', ...s });
    });
  }
  private heard(c: Conn, text: string) {
    let m: Record<string, unknown>; try { m = JSON.parse(text) as Record<string, unknown>; } catch { return; }
    if (!m || typeof m !== 'object') return;
    const short = (v: unknown) => (typeof v === 'string' && v.length <= 120 ? v : undefined);
    if (m.t === 'have') {
      // what this device shows: whose eyes, which view it holds, which Arena map
      const as = short(m.as); if (as !== c.as) { c.as = as; c.version = 0; }
      c.hexes = short(m.hexes); if (short(m.base)) c.base = m.base as string;
      if (Number.isInteger(m.version) && !c.ready) c.version = m.version as number;
      c.ready = true; void this.push(c);
    } else if (m.t === 'resync') { c.base = 'new'; c.hexes = undefined; c.version = 0; void this.push(c); }
  }
  /** The answer to an own action already carried the new view: it is not sent a second time. */
  saw(connId: string | undefined, body: unknown) {
    const c = connId ? this.conns.get(connId) : undefined, view = body as { base?: string; delta?: { base: string }; payload?: unknown } | null; if (!c || !view || typeof view !== 'object') return;
    const inner = (view.payload ?? view) as { base?: string; delta?: { base: string } }, base = inner.delta?.base ?? inner.base;
    if (typeof base === 'string') { c.base = base; c.version = this.server.campaign(c.campaignId)?.version ?? c.version; }
  }
  /** A connection id only counts for the one it belongs to. */
  owns(connId: string | undefined, cookie: string | undefined) { return !!connId && this.conns.get(connId)?.cookie === cookie; }

  private plan(campaignId: string) {
    if (this.timers.has(campaignId)) return;
    this.timers.set(campaignId, setTimeout(async () => {
      this.timers.delete(campaignId);
      for (const c of this.of(campaignId)) { await this.push(c); await new Promise((r) => setImmediate(r)); } // actions come first
    }, GATHER_MS));
  }
  private async push(c: Conn): Promise<void> {
    if (c.sending || !c.ready || c.ws.readyState !== c.ws.OPEN) return;
    const now = () => this.server.campaign(c.campaignId)?.version ?? 0; if (now() === c.version) return;
    const rest = c.sentAt + GAP_MS - Date.now(); if (rest > 0) { c.later ??= setTimeout(() => { c.later = null; void this.push(c); }, rest); return; }
    if (c.ws.bufferedAmount > MAX_BUFFER) { setTimeout(() => void this.push(c), 1000); return; } // a slow line gets the newest view later
    c.sending = true; c.sentAt = Date.now();
    try {
      const version = now(), r = await this.server.handle({ method: 'GET', op: 'state', query: { as: c.as, hexes: c.base === 'new' ? undefined : c.hexes, base: c.base }, body: null, headers: c.headers, ip: null });
      if (r.status === 401) { c.ws.close(CLOSE.signedOut); return; }
      if (r.status !== 200) return;
      const b = r.body as { base?: string; delta?: { base: string } };
      c.base = b.delta?.base ?? b.base ?? 'new'; c.version = version; this.stats.pushed++; if (!b.delta) this.stats.whole++;
      this.send(c, { t: 'view', version, body: r.body });
    } catch (e) { console.error('[apex-server] view', (e as Error).message); } finally { c.sending = false; }
    if (now() !== c.version) void this.push(c);
  }
  private send(c: Conn, m: unknown) { if (c.ws.readyState !== c.ws.OPEN) return; const text = JSON.stringify(m); this.stats.bytes += text.length; c.ws.send(text); }
  toUser(campaignId: string, userId: string, m: unknown) { for (const c of this.of(campaignId)) if (c.userId === userId) this.send(c, m); }
  toGm(campaignId: string, m: unknown) { for (const c of this.of(campaignId)) if (c.role === 'gm') this.send(c, m); }
  private tellSaving(campaignId: string, s: SaveStatus) { this.toGm(campaignId, { t: 'save', ...s }); }

  /** Signed out, deactivated or expired: the connection ends at once. */
  private async recheck() { for (const c of [...this.conns.values()]) { const w = await this.server.who(c.cookie); if (this.server.role === 'active' && (!w || w.userId !== c.userId || w.role !== c.role)) c.ws.close(CLOSE.signedOut); } }
  close() { clearInterval(this.beat); this.off(); for (const t of this.timers.values()) clearTimeout(t); for (const c of this.conns.values()) c.ws.close(CLOSE.restarting); this.wss.close(); }
}
