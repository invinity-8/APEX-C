/** APEX 4.11 – recordings, guardians' voices and the pieces from Blender are where the game looks for them. */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TAKES } from '../src/audio/takes';
import { playlist } from '../src/audio/score';
import { parseProps } from '../src/components/map/kitProps';
import { GUARDIANS } from '../src/game/obeliskBosses';

describe('4.11', () => {
  it('every ground has several steps, and no take runs into the next', () => {
    for (const g of ['grass', 'leaves', 'dirt', 'stone', 'wood', 'snow', 'sand', 'water', 'mud', 'gravel']) expect(TAKES[`s_${g}`]?.length, g).toBeGreaterThan(3);
    const all = Object.values(TAKES).flat().sort((a, b) => a[0] - b[0]); for (let i = 1; i < all.length; i++) expect(all[i][0]).toBeGreaterThan(all[i - 1][0] + all[i - 1][1]);
    expect(existsSync('public/audio/eleven/takes.mp3')).toBe(true);
  });
  it('every guardian has a voice', () => { for (const g of GUARDIANS) expect(existsSync(`public/audio/eleven/${g.id}.mp3`), g.id).toBe(true); });
  it('the rock piece belongs to the guardians', () => {
    for (const seed of [0, 1, 2, 3]) expect(playlist({ where: 'land', land: 'forest', fight: true, boss: 'x', seed })!.list.sort()).toEqual(['battle', 'kneel']);
    expect(playlist({ where: 'gate' })!.list[0]).toBe('welcome');
  });
  it('lion, altar and Obelisk are small and complete', () => {
    const b = readFileSync('public/models/props.bin'), p = parseProps(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
    for (const id of ['statuelion', 'altarskulls', 'obelisk']) { const r = p.raw[id]; expect(r, id).toBeTruthy(); expect(r.t / 3).toBeLessThan(3500); const ix = new Uint16Array(p.buf, p.at + r.i, r.t); expect(Math.max(...ix)).toBeLessThan(r.n); }
  });
});
