/**
 * The live connection to the APEX game server (src/server/live/hub.ts). The server sends this device's own filtered view, as the
 * difference to the one it holds; what the clock of the server did (enemy turns, trials) comes as short messages beside it.
 */
import type { CampaignPayload } from '../server/protocol';
import { setLiveId, unpack } from './api';

export interface SaveTrouble { since: string | null; reason: string | null }
type Message = { t: string } & Record<string, unknown>;
type Kind = 'ai' | 'trial';
const ears: Record<Kind, Set<(m: Message) => void>> = { ai: new Set(), trial: new Set() };
/** Components listen to what the server's clock did. */
export function onLive(kind: Kind, f: (m: Message) => void): () => void { ears[kind].add(f); return () => { ears[kind].delete(f); }; }

export interface LiveHandlers {
  /** what this device shows at the moment */
  have(): { as?: string; hexes?: string; base: string; version: number };
  onView(p: CampaignPayload): void;
  onSheet(): void;
  onState(s: 'live' | 'connecting' | 'down'): void;
  onSaving(s: SaveTrouble | null): void;
  onSignedOut(): void;
}
export interface Live { /** the character or the Arena map changed */ have(): void; close(): void }

/** The server sends a sign of life every 25 s (as a WebSocket ping, unseen here); a dead line is noticed by the heartbeat of the API. */
export const retryDelay = (tries: number, rand = Math.random) => Math.round(Math.min(10_000, 400 * 2 ** Math.min(tries, 6)) * (0.7 + rand() * 0.6));

export function openLive(h: LiveHandlers, make: (url: string) => WebSocket = (url) => new WebSocket(url)): Live {
  let ws: WebSocket | null = null, timer: ReturnType<typeof setTimeout> | null = null, tries = 0, closed = false, sig: string | undefined;
  const say = (m: unknown) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  const have = () => { const now = h.have(); sig = now.hexes; say({ t: 'have', ...now }); };
  const hear = (m: Message) => {
    if (m.t === 'hello') { tries = 0; setLiveId(String(m.id)); h.onSaving(null); h.onState('live'); have(); }
    else if (m.t === 'view') {
      const p = unpack<CampaignPayload>('view', m.body); if (!p) return say({ t: 'resync' });
      h.onView(p); if (h.have().hexes !== sig) have();
    } else if (m.t === 'sheet') h.onSheet();
    else if (m.t === 'save') h.onSaving(m.ok ? null : { since: (m.since as string | null) ?? null, reason: (m.reason as string | null) ?? null });
    else if (m.t === 'ai' || m.t === 'trial') for (const f of [...ears[m.t]]) f(m);
  };
  const connect = () => {
    timer = null; if (closed) return; h.onState('connecting');
    const mine = ws = make(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/live`);
    mine.onmessage = (e) => { if (ws !== mine) return; let m: Message; try { m = JSON.parse(String(e.data)) as Message; } catch { return; } hear(m); };
    mine.onclose = (e) => {
      if (ws !== mine) return; ws = null; setLiveId(null); if (closed) return;
      h.onState('down'); if (e.code === 4401) return h.onSignedOut(); // after that only a new sign-in helps
      timer = setTimeout(connect, retryDelay(tries++));
    };
  };
  const wake = () => { if (!ws && !closed && document.visibilityState === 'visible') { if (timer) clearTimeout(timer); tries = 0; connect(); } };
  window.addEventListener('online', wake); document.addEventListener('visibilitychange', wake);
  connect();
  return { have, close: () => { closed = true; if (timer) clearTimeout(timer); window.removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake); setLiveId(null); ws?.close(); } };
}
