/** APEX 3.8 – levels are the GM's gift; a respec is one, too. */
import { describe, expect, it } from 'vitest';
import type { CharacterSheet } from '../src/game/sheet';
import type { PlayerPayload } from '../src/server/protocol';
import { battleSetup, fighter } from './battleSetup';
const at = (n: number): CharacterSheet => ({ ...fighter(), details: [{ id: 'c', label: 'Race, class & level', value: `Fighter ${n}` }] });
describe('levels', () => {
  it('a player rises only when allowed, one gift at a time; a respec lets the hero start anew and climb back', async () => {
    const b = await battleSetup('38380003-0000-4000-8000-000000000001'); await b.saveSheet(at(4)); const op = (who: string, body?: unknown) => b.request(who, 'party-level', body);
    const save = async (who: string, sheet: CharacterSheet) => { const cur = await b.repo.loadSheet(b.cid, b.hero); return b.request(who, 'sheet', { action: 'save', tokenId: b.hero, sheet, expectedVersion: cur!.version, reason: 'import-levelup' }); };
    expect((await save('hannah', at(5))).status).toBe(422); expect((await op('hannah', { action: 'grant' })).status).toBe(403); expect((await op('hannah')).status).toBe(403);
    expect((await op('hannah', { action: 'ask', tokenId: b.hero, kind: 'level', note: 'We slew the dragon' })).status).toBe(200); const seen = (await op('gm')).body as { level: number; heroes: Array<{ tokenId: string; level: number; ask: { note: string } }> }; expect(seen.heroes.find((h) => h.tokenId === b.hero)).toMatchObject({ level: 4, ask: { kind: 'level', note: 'We slew the dragon' } });
    expect((await op('gm', { action: 'grant', tokenIds: [b.hero] })).status).toBe(200); const v = (await b.request('hannah', 'state')).body as PlayerPayload; expect(v.view!.party).toMatchObject({ level: 5, rise: { [b.hero]: 5 }, asks: {} }); expect(v.scene!.rise).toEqual([b.hero]); expect(v.scene!.fx!.some((f) => f.label === 'Level Up!')).toBe(true);
    expect((await save('hannah', at(6))).status).toBe(422); expect((await save('hannah', at(5))).status).toBe(200); expect(b.st().party!.allowed).toEqual({}); expect((await save('hannah', at(6))).status).toBe(422); expect((await save('hannah', at(4))).status).toBe(422);
    await op('hannah', { action: 'ask', tokenId: b.hero, kind: 'respec' }); expect((await op('gm', { action: 'respec', tokenId: b.hero })).status).toBe(200); expect((await save('hannah', at(1))).status).toBe(200); expect(b.st().party).toMatchObject({ allowed: { [b.hero]: 5 }, respec: {} }); expect((await save('hannah', at(2))).status).toBe(200); expect((await save('hannah', at(5))).status).toBe(200); expect(b.st().party!.allowed).toEqual({}); expect((await save('gm', at(9))).status).toBe(200);
  });
});
