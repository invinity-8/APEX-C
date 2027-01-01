/** The live connection and the clock, over a real HTTP server and real WebSockets. */
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { Driver, aiDue, untangle } from '../src/server/live/driver';
import type { GameServer } from '../src/server/live/gameServer';
import { createHttp } from '../src/server/live/http';
import { Hub } from '../src/server/live/hub';
import { applyPatch, type Packed } from '../src/state/delta';
import { emptySheet } from '../src/game/sheet';
import { openLive, onLive } from '../src/online/live';
import { CID, liveWorld } from './liveDb';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async <T>(get: () => T | undefined | null | false, ms = 4000): Promise<T> => { const end = Date.now() + ms; for (;;) { const v = get(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await wait(5); } };
type Msg = { t: string } & Record<string, unknown>;
const open: Array<() => void> = []; afterEach(() => { for (const f of open.splice(0)) f(); });

async function serve(s: GameServer, clock = false) {
  const hub = new Hub(s), driver = clock ? new Driver(s, hub) : null, http = createHttp({ server: s, hub, dist: null, facts: {}, quiet: true });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r)); const port = (http.address() as AddressInfo).port, close = () => { driver?.stop(); hub.close(); http.close(); http.closeAllConnections(); s.kill(); }; open.push(close);
  return { hub, driver, port, host: `127.0.0.1:${port}` };
}
/** A device: holds its views like the browser does (online/api.ts). */
function device(host: string, cookie: string, o: { origin?: string; version?: number } = {}) {
  const ws = new WebSocket(`ws://${host}/live`, { headers: { cookie, origin: o.origin ?? `http://${host}` } }), all: Msg[] = [], views = new Map<string, unknown>(), d = { ws, all, view: null as Record<string, unknown> | null, id: '', deltas: 0, code: 0, failed: 0 };
  ws.on('unexpected-response', (_q, r) => { d.failed = r.statusCode ?? 0; }); ws.on('error', () => undefined); ws.on('close', (c) => { d.code = c; });
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw)) as Msg; all.push(m);
    if (m.t === 'hello') { d.id = m.id as string; ws.send(JSON.stringify({ t: 'have', base: 'new', version: o.version ?? 0 })); }
    if (m.t === 'view') { const b = m.body as { delta?: Packed; base?: string } & Record<string, unknown>; let whole: Record<string, unknown>; if (b.delta && !views.has(b.delta.from)) { ws.send(JSON.stringify({ t: 'resync' })); return; } if (b.delta) { d.deltas++; whole = applyPatch(views.get(b.delta.from), b.delta.patch) as Record<string, unknown>; views.set(b.delta.base, whole); } else { const { base, ...rest } = b; whole = rest; views.set(base!, whole); } d.view = whole; }
  });
  return d;
}
const say = (host: string, cookie: string, op: string, body: unknown, more: Record<string, string> = {}) => fetch(`http://${host}/api/apex?op=${op}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-apex-csrf': '1', origin: `http://${host}`, cookie, ...more } });
const setDay = (day: number) => ({ campaignId: CID, command: { type: 'setDay', day } });

describe('game server – live connection', () => {
  it('everybody gets the own filtered view, later only the difference', async () => {
    const w = await liveWorld(), s = await w.boot(); await w.signIn(s, 'gm', 'hannah', 'jean'); const { host } = await serve(s);
    const gm = device(host, w.cookies.gm), hannah = device(host, w.cookies.hannah); await until(() => gm.view && hannah.view);
    expect(gm.view).toMatchObject({ role: 'gm' }); expect(hannah.view).toMatchObject({ role: 'player', activeCharacter: 'sinna' });
    await say(host, w.cookies.gm, 'command', setDay(4)); await until(() => hannah.deltas > 0 && (hannah.view!.view as { day: number }).day === 4);
    const text = JSON.stringify(hannah.all); expect(text).not.toContain('"seed"'); expect(text).not.toContain('"knowledge"'); expect(text).not.toContain('"state"');
    // what was pushed is what a request would answer
    const asked = (await w.ask(s, 'hannah', 'state')).body as Record<string, unknown>, tidy = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x: unknown) => (['base', 'serverTime', 'now'].includes(k) ? undefined : x))) as unknown; expect(tidy(hannah.view)).toEqual(tidy(asked));
  });
  it('only with a session, only from this page; signing out or losing access ends it', async () => {
    const w = await liveWorld(), s = await w.boot(); await w.signIn(s, 'gm', 'hannah', 'jean'); const { host } = await serve(s);
    const stranger = device(host, '__Host-apex_session=' + 'A'.repeat(43)), foreign = device(host, w.cookies.hannah, { origin: 'https://evil.example' }); await until(() => stranger.failed && foreign.failed); expect([stranger.failed, foreign.failed]).toEqual([401, 403]);
    const hannah = device(host, w.cookies.hannah), jean = device(host, w.cookies.jean); await until(() => hannah.view && jean.view);
    await say(host, w.cookies.hannah, 'logout', {}); await until(() => hannah.code); expect(hannah.code).toBe(4401); expect(jean.code).toBe(0);
    await say(host, w.cookies.gm, 'admin', { action: 'setActive', profile: 'jean', active: false }); await until(() => jean.code); expect(jean.code).toBe(4401);
    const n = jean.all.length; await say(host, w.cookies.gm, 'command', setDay(9)); await wait(120); expect(jean.all).toHaveLength(n);
  });
  it('coming back after a break: one message, the newest view', async () => {
    const w = await liveWorld(), s = await w.boot(); await w.signIn(s, 'gm', 'hannah'); const { host } = await serve(s);
    const a = device(host, w.cookies.hannah); await until(() => a.view); const at = a.view!.version as number; a.ws.terminate();
    for (const d of [3, 4, 5]) await say(host, w.cookies.gm, 'command', setDay(d));
    const b = device(host, w.cookies.hannah, { version: at }); await until(() => b.view); expect((b.view!.view as { day: number }).day).toBe(5); await wait(150); expect(b.all.filter((m) => m.t === 'view')).toHaveLength(1);
    // nothing missed: nothing is sent
    const c = device(host, w.cookies.hannah, { version: b.view!.version as number }); await until(() => c.id); await wait(150); expect(c.all.filter((m) => m.t === 'view')).toHaveLength(0);
  });
  it('the answer of an own action is not sent a second time; a base that got lost is replaced', async () => {
    const w = await liveWorld(), s = await w.boot(); await w.signIn(s, 'gm', 'hannah'); const { host } = await serve(s);
    const gm = device(host, w.cookies.gm), hannah = device(host, w.cookies.hannah); await until(() => gm.view && hannah.view); const n = gm.all.length;
    await say(host, w.cookies.gm, 'command', { ...setDay(6), base: 'new' }, { 'x-apex-live': gm.id }); await until(() => hannah.deltas); await wait(100); expect(gm.all).toHaveLength(n);
    await say(host, w.cookies.gm, 'command', { ...setDay(7), base: 'new' }, { 'x-apex-live': hannah.id }); await until(() => gm.all.length > n && hannah.deltas > 1); // somebody else's id counts for nothing
    hannah.ws.send(JSON.stringify({ t: 'resync' })); await until(() => hannah.all.filter((m) => m.t === 'view').at(-1)?.body && (hannah.all.at(-1)!.body as { base?: string }).base);
  });
  it('the GM is told when saving fails, and when it works again; players are not', async () => {
    const w = await liveWorld(), s = await w.boot(); await w.signIn(s, 'gm', 'hannah'); const { host } = await serve(s);
    const gm = device(host, w.cookies.gm), hannah = device(host, w.cookies.hannah); await until(() => gm.view && hannah.view); await wait(100);
    w.db.before = () => { throw new Error('fetch failed: secret-host'); }; await say(host, w.cookies.gm, 'command', setDay(6));
    const bad = await until(() => gm.all.find((m) => m.t === 'save')); expect(bad).toMatchObject({ ok: false, since: expect.any(String), reason: 'the database does not answer' });
    const late = device(host, w.cookies.gm); await until(() => late.all.some((m) => m.t === 'save')); w.db.before = null; await until(() => gm.all.some((m) => m.t === 'save' && m.ok)); expect(hannah.all.some((m) => m.t === 'save')).toBe(false); expect(JSON.stringify(gm.all)).not.toContain('secret-host');
  });
  it('the browser side: connects again by itself, asks for the whole view when its base is gone', async () => {
    const sent: string[] = [], socks: Array<Record<string, ((e: unknown) => void) | unknown>> = [], states: string[] = [], views: unknown[] = [], heard: unknown[] = [];
    Object.assign(globalThis, { window: { addEventListener() { /* */ }, removeEventListener() { /* */ } }, document: { addEventListener() { /* */ }, removeEventListener() { /* */ }, visibilityState: 'visible' }, location: { protocol: 'https:', host: 'x' } });
    const live = openLive({ have: () => ({ base: 'new', version: 1 }), onView: (p) => views.push(p), onSheet: () => undefined, onState: (x) => states.push(x), onSaving: () => undefined, onSignedOut: () => states.push('out') }, (url) => { expect(url).toBe('wss://x/live'); const k = { readyState: 1, send: (t: string) => sent.push(t), close() { /* */ } }; socks.push(k); return k as unknown as globalThis.WebSocket; });
    const off = onLive('ai', (m) => heard.push(m)), get = (i: number, m: unknown) => (socks[i].onmessage as (e: unknown) => void)({ data: JSON.stringify(m) });
    get(0, { t: 'hello', id: 'a' }); expect(JSON.parse(sent[0])).toMatchObject({ t: 'have', base: 'new' }); get(0, { t: 'view', body: { base: 'b1', role: 'gm', version: 2 } }); expect(views).toHaveLength(1);
    get(0, { t: 'view', body: { delta: { base: 'b9', from: 'nobody', patch: null } } }); expect(JSON.parse(sent.at(-1)!)).toEqual({ t: 'resync' }); get(0, { t: 'ai', sceneId: 's' }); expect(heard).toHaveLength(1); off();
    (socks[0].onclose as (e: unknown) => void)({ code: 1006 }); await until(() => socks.length === 2); get(1, { t: 'hello', id: 'b' }); (socks[1].onclose as (e: unknown) => void)({ code: 4401 }); await wait(700); expect(socks).toHaveLength(2); expect(states.at(-1)).toBe('out'); live.close();
  });
});

describe('game server – the clock', () => {
  it('a trial runs without any request of a browser, and stands still while nobody is there', async () => {
    const w = await liveWorld(), s = await w.boot(); await w.signIn(s, 'gm', 'hannah', 'jean'); const { host, driver } = await serve(s, true), state = () => s.campaign(CID)!.state!, me = w.user('hannah').userId;
    await s.repo.saveSheet(CID, 'sinna', { ...emptySheet(), details: [{ id: 'l', label: 'Level', value: '3' }], hitPoints: { current: 17, max: 30, temp: 0 } }, 0, me);
    expect((await w.ask(s, 'gm', 'obelisk', { action: 'anytime', on: true })).status).toBe(200);
    const started = await w.ask(s, 'hannah', 'obelisk', { action: 'start', tokenId: 'sinna', tier: 1 }); expect(started.status, JSON.stringify(started.body)).toBe(200);
    const sceneId = (started.body as { run: { sceneId: string } }).run.sceneId; expect((await w.ask(s, 'hannah', 'obelisk', { action: 'ready' })).status).toBe(200); expect(state().obelisk!.runs![me].phase).toBe('count');
    await wait(400); expect(driver!.stats.ticks).toBe(0); // nobody is connected
    const d = device(host, w.cookies.hannah); await until(() => state().obelisk!.runs![me].phase === undefined, 8000); // the count of three, then it begins
    expect(d.all.some((m) => m.t === 'trial')).toBe(true); expect(d.view).toMatchObject({ scene: { scene: { id: sceneId } } });
    // the turn stands at an enemy: the server moves it
    await w.ask(s, 'gm', 'scene-turn', { sceneId, action: 'startInitiative' }); const c = s.campaign(CID)!, next = structuredClone(c.state!), e = next.sceneEncounters![sceneId]; e.turnIndex = e.participants.findIndex((p) => p.id.startsWith('npc-')); e.turnSerial = (e.turnSerial ?? 0) + 1; await s.repo.saveState(CID, next, c.version, me);
    await until(() => state().sceneAi?.[sceneId]?.steps, 8000); expect(JSON.stringify(d.all)).not.toContain('morale');
    // everybody falls: the end comes from the server, too – and is saved at once
    const row = (await s.repo.loadSheet(CID, 'sinna'))!; await s.repo.saveSheet(CID, 'sinna', { ...(row.data as object), hitPoints: { current: 0, max: 30, temp: 0 } }, row.version, me);
    const over = await until(() => d.all.find((m) => m.t === 'trial' && (m.reply as { outcome?: string }).outcome), 8000); expect(over.reply).toMatchObject({ outcome: 'defeat' }); expect(state().obelisk!.runs![me]).toBeUndefined();
    await until(() => !w.db.rows.get(CID)!.state!.obelisk?.runs?.[me], 2000); d.ws.close();
  }, 40_000);
  it('a fight never stands still: an open reaction of a fallen enemy is let go, a block in which everybody is done goes on', () => {
    const fight = { id: 'f', status: 'active', turnSerial: 3, turnIndex: 0, participants: [{ id: 'pc-a', tokenId: 'a' }, { id: 'npc-n' }, { id: 'pc-b', tokenId: 'b' }], blockDone: ['pc-a'] }, base = { sceneAi: { s: { on: true } }, sceneEnemies: { s: [{ id: 'n' }, { id: 'x', defeated: true }] }, sceneEncounters: { s: fight } };
    expect(untangle(base as never, 's')).toEqual({ action: 'endTurn', encounterId: 'f', turnSerial: 3 }); expect(aiDue(base as never, 's')).toBe(true);
    expect(untangle({ ...base, sceneEncounters: { s: { ...fight, blockDone: [] } } } as never, 's')).toBeNull();
    const offer = (id: string) => ({ ...base, sceneReactions: { s: [{ id: 'o', turnSerial: 3, reactor: { kind: 'npc', id } }] }, sceneEncounters: { s: { ...fight, blockDone: [] } } }) as never; expect(untangle(offer('x'), 's')).toEqual({ action: 'reaction', offerId: 'o', accept: false }); expect(untangle(offer('n'), 's')).toBeNull();
    const pc = { ...base, sceneReactions: { s: [{ id: 'o', turnSerial: 3, reactor: { kind: 'pc', id: 'b' } }] }, sceneEncounters: { s: { ...fight, blockDone: [] } } }; expect(untangle(pc as never, 's')).toBeNull(); expect(untangle({ ...pc, sceneDying: { s: { b: { ok: 0, fail: 1 } } } } as never, 's')).toEqual({ action: 'reaction', offerId: 'o', accept: false });
  });
  it('knows when an enemy has to act', () => {
    const on = { sceneAi: { s: { on: true } }, sceneEnemies: { s: [{ id: 'a' }, { id: 'b', defeated: true }] }, sceneEncounters: { s: { status: 'active', turnIndex: 0, participants: [{ id: 'npc-a' }] } } } as never; expect(aiDue(on, 's')).toBe(true);
    expect(aiDue({ ...(on as object), sceneAi: {} } as never, 's')).toBe(false);
    expect(aiDue({ ...(on as object), sceneEncounters: { s: { status: 'active', turnIndex: 0, participants: [{ id: 'npc-b' }] } } } as never, 's')).toBe(true);
    expect(aiDue({ ...(on as object), sceneEncounters: { s: { status: 'active', turnIndex: 0, participants: [{ id: 'pc-x', tokenId: 'x' }] } } } as never, 's')).toBe(false);
  });
});
