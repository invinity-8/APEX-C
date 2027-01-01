/** The game server: one writer in memory, saved in the background. Restart, crash, repeated and simultaneous requests, the lease. */
import { describe, expect, it } from 'vitest';
import { handleApi, type ApiRequest } from '../src/server/api';
import { cleanJson, RefusedError } from '../src/server/live/store';
import { createDemoState } from '../src/data/demo';
import { emptySheet } from '../src/game/sheet';
import { readLiveEnv, PRODUCTION_REF } from '../src/server/live/env';
import { mustNotWait } from '../src/server/live/liveRepo';
import type { CampaignPayload, GmPayload } from '../src/server/protocol';
import { CID, liveWorld } from './liveDb';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error('timed out'); await wait(5); } };
const gmState = (r: { body: unknown }) => (r.body as GmPayload).state!;

describe('game server – saving', () => {
  it('answers from memory and saves in the background; a restart goes on where it stopped', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm', 'hannah');
    expect((await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 5 }, requestId: 'request-0001' })).status).toBe(200);
    await until(() => w.db.rows.get(CID)!.state!.day === 5);
    expect((await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 6 } })).status).toBe(200);
    expect(await a.stop()).toBe(true); expect(w.db.rows.get(CID)!.state!.day).toBe(6); // SIGTERM saves the rest
    expect((await w.ask(a, 'gm', 'state')).status).toBe(503);
    const b = await w.boot(); expect(gmState(await w.ask(b, 'gm', 'state')).day).toBe(6); // the session goes on, too
    expect((await w.ask(b, 'gm', 'command-status', undefined, { requestId: 'request-0001' })).body).toMatchObject({ state: 'ok' });
    b.kill();
  });

  it('APEX 4.9: armour that was off is put on once when the server opens, later the choice counts', async () => {
    const w = await liveWorld(), a = await w.boot(), s = (await a.repo.loadState(CID))!, off = (x: typeof s.state) => ({ ...x, tokens: { ...x.tokens, sinna: { ...x.tokens.sinna, equipment: { slots: {}, activeSet: 1 as const, resting: true, restingKeep: [] } } } }); const { armourRev: _a, ...old } = off(s.state); void _a; await a.repo.saveState(CID, old, s.version, w.user('gm').userId); await a.stop();
    const b = await w.boot(), t = (await b.repo.loadState(CID))!; expect(t.state.tokens.sinna.equipment!.resting).toBe(false); await b.repo.saveState(CID, off(t.state), t.version, w.user('gm').userId); await b.stop(); const c = await w.boot(); expect((await c.repo.loadState(CID))!.state.tokens.sinna.equipment!.resting).toBe(true); await c.stop();
  });
  it('APEX 4.8: an old group hideout is laid out anew when the server opens; the map from before is kept', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm', 'hannah'); const gm = w.user('gm'), made = await w.ask(a, 'gm', 'downtime', { action: 'group' }); expect(made.status, JSON.stringify(made.body)).toBe(200);
    const old = (await a.repo.loadState(CID))!, { members: _m, ...g } = old.state.downtime!.group!; void _m; const sc = (await a.repo.sceneCatalog!.get(CID, g.sceneId))!, before = structuredClone(sc.published_metadata) as { gmNotes?: string }; before.gmNotes = 'the old one'; await a.repo.sceneCatalog!.update(CID, g.sceneId, sc.revision, { metadata: before as never, published_metadata: before as never });
    expect(await a.repo.saveState(CID, { ...old.state, downtime: { ...old.state.downtime!, group: { ...g, biome: 'highland', v: 45, plots: [w.user('hannah').userId, null, null, null, null, null] } as never } }, (await a.repo.loadState(CID))!.version, gm.userId)).not.toBeNull(); expect(await a.stop()).toBe(true);
    const b = await w.boot(), now = (await b.repo.loadState(CID))!.state.downtime!.group!; expect(now).toMatchObject({ v: 48, biome: 'highland', sceneId: g.sceneId, members: [w.user('hannah').userId] });
    expect(((await b.repo.sceneCatalog!.get(CID, g.sceneId))!.published_metadata as { gmNotes?: string }).gmNotes).not.toBe('the old one'); const list = (await b.repo.sceneCatalog!.list(CID, 0, { archived: true })).filter((x) => x.name === 'Group hideout – before 4.8'); expect(list).toHaveLength(1); expect(((await b.repo.sceneCatalog!.get(CID, list[0].id))!.published_metadata as { gmNotes?: string }).gmNotes).toBe('the old one');
    expect(await b.stop()).toBe(true); const c = await w.boot(); expect((await c.repo.sceneCatalog!.list(CID, 0, { archived: true })).filter((x) => x.name === 'Group hideout – before 4.8')).toHaveLength(1); await c.stop();
  });
  it('a crash loses at most the last moments – and never half of an action', async () => {
    const w = await liveWorld(), a = await w.boot({ saveAfterMs: 1500 }); await w.signIn(a, 'gm', 'hannah'); await wait(20);
    const seen = (await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 7 }, requestId: 'request-lost' })).body as CampaignPayload;
    a.kill(); // before the save
    w.db.expires = 0; const b = await w.boot();
    expect(gmState(await w.ask(b, 'gm', 'state')).day).not.toBe(7);
    // the lost action is known to be lost: it can be sent again under the same id, and counts once
    expect((await w.ask(b, 'gm', 'command-status', undefined, { requestId: 'request-lost' })).body).toMatchObject({ state: 'unknown' });
    const again = (await w.ask(b, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 7 }, requestId: 'request-lost' })).body as CampaignPayload;
    // a device that saw the lost version takes the new one for newer
    expect(again.version).toBeGreaterThan(seen.version); b.kill();
  });

  it('state, sheet and request id travel in one batch', async () => {
    const w = await liveWorld(), a = await w.boot({ saveAfterMs: 50 }); await w.signIn(a, 'gm', 'hannah'); await a.repo.saveSheet(CID, 'sinna', emptySheet(), 0, w.user('gm').userId); await wait(150); w.db.batches.length = 0;
    const gm = w.user('gm').userId;
    // an action that changes a sheet, waits, and changes the state
    await a.lanes.run(CID, 'game', async () => { await a.repo.saveSheet(CID, 'sinna', { ...emptySheet(), notes: 'x' }, 1, gm); await wait(200); const s = (await a.repo.loadState(CID))!; s.state.day = 9; await a.repo.saveState(CID, s.state, s.version, gm); });
    await until(() => w.db.rows.get(CID)!.state!.day === 9);
    const both = w.db.batches.filter((b) => b.data.sheets || (b.data.set as { day?: number } | undefined)?.day); expect(both.map((b) => [b.data.version, Object.keys(b.data), Object.keys((b.data.set as object) ?? {}), (b.data.sheets as unknown[])?.length])).toHaveLength(1); expect(both[0].data.sheets).toBeTruthy(); a.kill();
  });

  it('a lost answer is repeated with the same batch, a broken database is reported and caught up', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm'); await wait(120); const said: boolean[] = []; a.on({ save: (_c, s) => { said.push(s.ok); } });
    let lost = 1; w.db.after = () => { if (lost-- > 0) throw new Error('database timeout'); }; w.db.batches.length = 0;
    await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 3 } });
    await until(() => said.length === 2); expect(said).toEqual([false, true]);
    expect(w.db.batches.filter((b) => (b.data.set as { day?: number } | undefined)?.day === 3)).toHaveLength(1); expect(a.saving(CID)).toMatchObject({ ok: true });
    // away for a while: the game goes on
    w.db.after = null; w.db.before = () => { throw new Error('fetch failed'); };
    expect((await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 4 } })).status).toBe(200); await until(() => said.length === 3);
    expect((await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 8 } })).status).toBe(200); expect(a.saving(CID)).toMatchObject({ ok: false }); expect(a.health().saving).toBe('failing');
    w.db.before = null; await until(() => w.db.rows.get(CID)!.state!.day === 8, 6000); expect(a.saving(CID)).toMatchObject({ ok: true }); a.kill();
  });

  it('an action that reads from the database saves first and never waits for itself', async () => {
    const w = await liveWorld(), a = await w.boot({ saveAfterMs: 5 }); await w.signIn(a, 'gm'); w.db.before = () => wait(20);
    for (let i = 0; i < 5; i++) { const r = await Promise.all([w.ask(a, 'gm', 'admin', { action: 'archiveWorld', name: `A${i}` }), w.ask(a, 'gm', 'admin', { action: 'createSnapshot', label: `S${i}` }), w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 40 + i } })]); expect(r.map((x) => x.status)).toEqual([200, 200, 200]); }
    expect(((await w.ask(a, 'gm', 'admin', { action: 'listArchives' })).body as { archives: unknown[] }).archives).toHaveLength(5); a.kill();
  });

  it('a refused batch is put together anew', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm'); await wait(120); let n = 1; w.db.before = () => { if (n-- > 0) throw new RefusedError('22P05'); };
    await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 12 } }); await wait(150);
    await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 13 } }); await until(() => w.db.rows.get(CID)!.state!.day === 13); a.kill();
  });

  it('loot, trade, levels and the end of a fight do not wait', () => {
    const s = createDemoState({ radius: 6, seed: 1 }), b = structuredClone(s); expect(mustNotWait(s, b)).toBe(false);
    b.tokens.sinna.inventory = [...b.tokens.sinna.inventory, { id: 'x', name: 'x', kind: 'misc', description: '', quantity: 1, rev: 0 }]; expect(mustNotWait(s, b)).toBe(true);
    const fight = { ...structuredClone(s), sceneEncounters: { a: { status: 'active' } } } as unknown as typeof s; expect(mustNotWait(fight, s)).toBe(true); expect(mustNotWait(s, fight)).toBe(false);
  });

  it('text the database cannot store does not stop the saving', () => {
    expect(JSON.parse(cleanJson(JSON.stringify({ a: 'x\u0000y', b: '\ud83d', c: '😀', d: '\\ud83d \\u0000' })))).toEqual({ a: 'xy', b: '\ufffd', c: '😀', d: '\\ud83d \\u0000' });
  });
});

describe('game server – simultaneous and repeated requests', () => {
  it('fifty actions at once: every one counts, one after the other', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm', 'hannah', 'jean');
    const before = a.campaign(CID)!.version;
    const all = await Promise.all(Array.from({ length: 50 }, (_, i) => w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 1 + i }, requestId: `request-many-${i}` }).then((r) => r.status)));
    expect(new Set(all)).toEqual(new Set([200])); expect(a.campaign(CID)!.version).toBe(before + 50); expect(a.campaign(CID)!.state!.day).toBe(50); a.kill();
  });
  it('the same request ten times at once is applied once', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm'); const before = a.campaign(CID)!.version;
    const all = await Promise.all(Array.from({ length: 10 }, () => w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 20 }, requestId: 'request-twice' })));
    expect(all.every((r) => r.status === 200)).toBe(true); expect(all.filter((r) => (r.body as GmPayload).duplicate)).toHaveLength(9); expect(a.campaign(CID)!.version).toBe(before + 1); a.kill();
  });
  it('hit points taken on two devices at the same time add up', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm', 'hannah');
    await a.repo.saveSheet(CID, 'sinna', { ...emptySheet(), hitPoints: { current: 30, max: 30, temp: 0 } }, 0, 'x');
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => w.ask(a, i % 2 ? 'gm' : 'hannah', 'sheet', { action: 'adjust', tokenId: 'sinna', target: 'hp', delta: -2 })));
    expect(all.every((r) => r.status === 200)).toBe(true); expect(((await a.repo.loadSheet(CID, 'sinna'))!.data as { hitPoints: { current: number } }).hitPoints.current).toBe(6); a.kill();
  });
  it('a slow picture upload does not hold up the game', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm', 'hannah'); let done = false;
    const slow = a.lanes.run(CID, 'desk', async () => { await wait(300); done = true; }); await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 2 } }); expect(done).toBe(false); await slow; a.kill();
  });
  it('the same answers as the old way, for every reading operation', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm', 'hannah');
    w.repo.states.set(CID, { state: structuredClone(a.campaign(CID)!.state!), version: a.campaign(CID)!.version });
    for (const who of ['gm', 'hannah']) for (const op of ['session', 'state', 'scene-runtime', 'scenes', 'party', 'obelisk', 'downtime', 'heroes', 'rest', 'party-level', 'sanctuary', 'journal', 'feedback']) {
      const req: ApiRequest = { method: 'GET', op, query: {}, body: null, ip: null, headers: { cookie: w.cookies[who] } }, tidy = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x: unknown) => (['base', 'syncTopic', 'serverTime', 'now', 'updated_at'].includes(k) ? undefined : x))) as unknown;
      const [x, y] = [await a.handle(req), await handleApi(req, w.repo)]; expect(x.status, `${who} ${op}`).toBe(y.status); expect(tidy(x.body), `${who} ${op}`).toEqual(tidy(y.body));
    }
    a.kill();
  });
});

describe('game server – exactly one writer', () => {
  it('a new instance waits until the old one has saved everything and given the lease back', async () => {
    const w = await liveWorld(), a = await w.boot({ saveAfterMs: 1500 }); await w.signIn(a, 'gm');
    const second = w.boot(); await wait(30);
    await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 15 } }); let up = false; void second.then(() => { up = true; }); await wait(100); expect(up).toBe(false);
    await a.stop(); const b = await second; expect(gmState(await w.ask(b, 'gm', 'state')).day).toBe(15); b.kill();
  });
  it('whoever has lost the lease writes nothing any more and answers nobody', async () => {
    const w = await liveWorld(); let out = 0; const a = await w.boot({ onFenced: () => { out++; } }); await w.signIn(a, 'gm'); await wait(120);
    w.db.expires = 0; const b = await w.boot(); await wait(50); // the old one was cut off and its lease ran out
    await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 30 } }); await until(() => out === 1);
    expect(w.db.rows.get(CID)!.state!.day).not.toBe(30); expect(a.role).toBe('fenced'); expect((await w.ask(a, 'gm', 'state')).status).toBe(503);
    expect((await w.ask(b, 'gm', 'state')).status).toBe(200); b.kill();
  });
  it('as long as Vercel is the writer it waits and answers 503; back to Vercel it stops', async () => {
    const w = await liveWorld(); w.db.mode = 'vercel'; const s = w.boot(); await wait(60); w.db.mode = 'server'; const a = await s; expect(a.role).toBe('active');
    w.db.mode = 'vercel'; w.db.token++; await w.signIn(a, 'gm').catch(() => undefined); await a.repo.saveState(CID, a.campaign(CID)!.state!, a.campaign(CID)!.version, 'x'); await until(() => a.role === 'fenced');
  }, 10_000);
  it('staging never starts with the production database', () => {
    const key = `a.${Buffer.from(JSON.stringify({ ref: PRODUCTION_REF })).toString('base64url')}.c`, other = 'https://abcdefghijklmnopqrst.supabase.co', prod = `https://${PRODUCTION_REF}.supabase.co`;
    expect(readLiveEnv({ APEX_ENV: 'staging', SUPABASE_URL: prod, SUPABASE_SECRET_KEY: 'k' })).toHaveProperty('problem'); expect(readLiveEnv({ APEX_ENV: 'staging', SUPABASE_URL: other, SUPABASE_SECRET_KEY: key })).toHaveProperty('problem');
    expect(readLiveEnv({ SUPABASE_URL: other, SUPABASE_SECRET_KEY: 'k' })).toHaveProperty('problem'); expect(readLiveEnv({ APEX_ENV: 'production', SUPABASE_URL: other, SUPABASE_SECRET_KEY: 'k' })).toHaveProperty('problem');
    expect(readLiveEnv({ APEX_ENV: 'staging', SUPABASE_URL: other, SUPABASE_SECRET_KEY: 'k' })).toMatchObject({ stage: 'staging', port: 8080 });
  });
});

describe('game server – shutdown without a database', () => {
  it('gives up in time and says that something is unsaved; the lease stays until it runs out', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm'); await wait(120); w.db.before = () => { throw new Error('fetch failed'); };
    await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 9 } }); const from = Date.now(); expect(await a.stop(1500)).toBe(false); expect(Date.now() - from).toBeLessThan(4000); expect(a.role).toBe('stopped'); expect(w.db.owner).not.toBeNull();
  });
  it('a database that never answers does not hold it up either', async () => {
    const w = await liveWorld(), a = await w.boot(); await w.signIn(a, 'gm'); await wait(120); w.db.before = () => new Promise(() => undefined);
    await w.ask(a, 'gm', 'command', { campaignId: CID, command: { type: 'setDay', day: 9 } }); await wait(100); const from = Date.now(); expect(await a.stop(1500)).toBe(false); expect(Date.now() - from).toBeLessThan(4000);
  });
});
