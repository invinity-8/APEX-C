/** Shared set-up of a small published battle map with the GM and one player on it (APEX 3.0 tests). */
import { createDemoState } from '../src/data/demo';
import { handleApi, resetSchemaCache } from '../src/server/api';
import type { SceneMap } from '../src/campaign/maps';
import type { SceneDefinition } from '../src/server/scenes';
import type { SceneSnapshot } from '../src/server/sceneRuntime';
import type { PlayerPayload } from '../src/server/protocol';
import { emptySheet, type CharacterSheet } from '../src/game/sheet';
import type { Repo } from '../src/server/repo';
import { MemoryRepo } from './memoryRepo';
import { activate, seedProfiles } from './seed';

export const STEP = Math.sqrt(3) * 30;

export const fighter = (): CharacterSheet => ({
  ...emptySheet(),
  details: [{ id: 'c', label: 'Race, class & level', value: 'Fighter 5' }],
  attributes: [{ id: 's', name: 'Strength', value: '16', modifier: '+3' }, { id: 'd', name: 'Dexterity', value: '14', modifier: '+2' }],
  combat: [{ id: 'p', label: 'Proficiency bonus', value: '+3' }, { id: 's', label: 'Speed (walking)', value: '30ft.' }],
  hitPoints: { current: 40, max: 40, temp: 0 },
  attacks: [{ id: 'q', name: 'Club', bonus: '+5', damage: '1d4+3 bludgeoning', range: '5 ft', notes: '' }],
});

/** Counts every database round trip (also of the scene stores) and makes each one take `ms`. */
export function measuredRepo(target: Repo, ms: number) {
  const stats = { calls: 0, names: [] as string[] };
  const wrap = <T extends object>(obj: T, prefix: string): T => new Proxy(obj, {
    get(t, prop, receiver) {
      const v = Reflect.get(t, prop, receiver) as unknown;
      if (v && typeof v === 'object' && ['sceneRuntime', 'sceneMotion', 'sceneTravel'].includes(String(prop))) return wrap(v as object, `${String(prop)}.`);
      if (typeof v !== 'function') return v;
      return (...a: unknown[]) => {
        const r = (v as (...x: unknown[]) => unknown).apply(t, a);
        if (!(r instanceof Promise)) return r;
        stats.calls++; stats.names.push(prefix + String(prop));
        return r.then(async (x) => { await new Promise((ok) => setTimeout(ok, ms)); return x; });
      };
    },
  });
  return { repo: wrap(target, ''), stats };
}

export async function battleSetup(cid: string, edit: (map: SceneMap) => SceneMap = (m) => m) {
  resetSchemaCache();
  const repo = new MemoryRepo();
  const cookies: Record<string, string> = {};
  const request = async (profile: string, op: string, body?: unknown, query: Record<string, string> = {}, over?: Repo) =>
    handleApi({ method: body === undefined ? 'GET' : 'POST', op, body: body ?? null, query, ip: '203.0.113.30', headers: { host: 'apex.test', origin: 'https://apex.test', 'x-apex-csrf': '1', cookie: cookies[profile] } }, over ?? repo);
  const user = (key: string) => repo.profileList.find((p) => p.key === key)!;
  repo.campaigns.push({ id: cid, slug: 'main', name: 'Campaign' });
  seedProfiles(repo, cid);
  repo.states.set(cid, { state: createDemoState({ radius: 12, seed: 5 }), version: 1 });
  for (const key of ['gm', 'hannah']) {
    await activate(repo, cid, key, `${key}-test-password`);
    cookies[key] = (await request(key, 'login', { profile: key, password: `${key}-test-password` })).cookies![0].split(';')[0];
  }
  const created = (await request('gm', 'scenes', { name: 'Fight', category: 'battle', template: 'hex-battle' })).body as { scene: SceneDefinition };
  const meta = created.scene.metadata as unknown as SceneMap;
  const map = edit({ ...meta, hex: { ...meta.hex!, terrain: 'S'.repeat(meta.hex!.terrain.length) } });
  const scene = ((await request('gm', 'scenes', { action: 'publish', id: created.scene.id, revision: created.scene.revision, map })).body as { scene: SceneDefinition }).scene;
  const players = ((await request('gm', 'scene-runtime')).body as { players: Array<{ userId: string; revision: number }> }).players;
  await request('gm', 'scene-runtime', { sceneId: scene.id, targets: [players.find((p) => p.userId === user('hannah').userId)!], requestId: crypto.randomUUID() });
  await request('gm', 'scene-turn', { action: 'startInitiative', sceneId: scene.id }); // APEX 3.3: arriving alone starts no fight
  const hero = user('hannah').tokenIds[0];
  const st = () => repo.states.get(cid)!.state;
  const view = async (): Promise<SceneSnapshot> => ((await request('hannah', 'state')).body as PlayerPayload).scene!;
  const turn = (body: Record<string, unknown>, who = 'hannah') => request(who, 'scene-turn', { sceneId: scene.id, ...body });
  const saveSheet = async (sheet: CharacterSheet) => { const cur = await repo.loadSheet(cid, hero); await repo.saveSheet(cid, hero, sheet, cur?.version ?? 0, 'seed'); };
  const place = async () => (await view()).motion!.tokens.find((t) => t.tokenId === hero)!;
  /** The hero is on turn with a fresh turn economy. */
  const heroTurn = () => { const e = st().sceneEncounters?.[scene.id]; if (e?.status === 'active') { const i = e.participants.findIndex((p) => p.id === `pc-${hero}`); if (i >= 0) { e.turnIndex = i; e.turnSerial = (e.turnSerial ?? 0) + 1; e.blockDone = []; } if (e.economy) delete e.economy[`pc-${hero}`]; } };
  const move = async (x: number, y: number, extra: Record<string, unknown> = {}) => {
    const s = await view();
    const t = s.motion!.tokens.find((k) => k.tokenId === hero)!;
    return request('hannah', 'scene-motion', { action: 'move', requestId: crypto.randomUUID(), sceneId: scene.id, sceneRevision: s.scene!.revision, tokenId: hero, tokenVersion: t.version, assignmentRevision: s.assignmentRevision, epoch: 0, x, y, ...extra });
  };
  return { cid, repo, request, user, scene, hero, st, view, turn, saveSheet, place, heroTurn, move };
}
export type Battle = Awaited<ReturnType<typeof battleSetup>>;
