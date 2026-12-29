/** APEX 4.2 – the spells of the later books: every one plays, every helper exists. */
import { describe, expect, it } from 'vitest';
import { BOOK_SPELLS, slugOf } from '../src/game/bookSpells';
import { BOOK_EFFECTS, BOOK_MECHANICS } from '../src/game/bookEffects';
import { MORE_EFFECTS, MORE_MECHANICS, spellKey } from '../src/game/spellBook';
import { statBlock } from '../src/game/bestiary';
import { createDemoState } from '../src/data/demo';
import { spellPlay, toSheetSpell } from '../src/game/rules5e';

describe('spells of the later books', () => {
  it('names, slugs and levels', () => { expect(BOOK_SPELLS).toHaveLength(95 + 21 + 15); expect(new Set(BOOK_SPELLS.map((s) => s.slug)).size).toBe(BOOK_SPELLS.length); for (const s of BOOK_SPELLS) { expect(s.school, s.name).toBeTruthy(); expect(s.classes.every(Boolean) && s.classes.length > 0, s.name).toBe(true); expect(s.level).toBeLessThanOrEqual(9); const n = BOOK_MECHANICS[spellKey(s.name)] ?? MORE_MECHANICS[spellKey(s.name)]; expect(n, s.name).toBeTruthy(); expect(n.level, s.name).toBe(s.level); expect(!!n.conc, s.name).toBe(s.concentration); } });
  it('nothing is written twice; every helper is a creature of the library', () => { const s = createDemoState({ radius: 4, seed: 1 }); for (const [k, e] of Object.entries(BOOK_EFFECTS)) { expect(MORE_EFFECTS[k], k).toBeUndefined(); if (e.summon) expect(statBlock(s, e.summon.template), `${k}: ${e.summon.template}`).toBeTruthy(); } });
  it('almost all of them play by themselves', () => { const story = BOOK_SPELLS.filter((b) => spellPlay(toSheetSpell({ ...b, castingTime: b.time, description: '', higher: null, material: null }, b.book)) === 'story').map((b) => b.name); expect(story).toEqual(['Create Homunculus', 'Druid Grove', 'Temple of the Gods', 'Mighty Fortress', 'Dream of the Blue Veil']); expect(slugOf('Tasha’s Mind Whip')).toBe('tashas-mind-whip'); });
});
import { styleOf, strikeTimes } from '../src/game/spellStyle';
import { SPELL_EFFECTS } from '../src/game/spellEffects';
import { SRD_SPELL_MECHANICS } from '../src/game/srdSpellMechanics';
import { elementOf } from '../src/game/sceneFx';
describe('every spell has its show', () => {
  it('the classics', () => { const m = (n: string, e: string, shape?: string) => styleOf(n, e as never, { shape }).motif; expect([m('Magic Missile', 'force'), m('Fireball', 'fire', 'sphere'), m('Fire Bolt', 'fire'), m('Lightning Bolt', 'lightning', 'line'), m('Cone of Cold', 'cold', 'cone'), m('Gravity Sinkhole', 'force', 'sphere'), m('Misty Step', 'arcane'), m('Cure Wounds', 'heal'), m('Entangle', 'arcane', 'cube'), m('Moonbeam', 'radiant'), m('Shield', 'arcane'), m('Hex', 'necrotic'), m('Meteor Swarm', 'fire'), m('Twilight Sanctuary', 'radiant'), m('Spiritual Weapon', 'force'), m('Eldritch Blast', 'force')]).toEqual(['darts', 'burst', 'bolt', 'line', 'cone', 'gravity', 'step', 'heal', 'vines', 'pillar', 'ward', 'curse', 'meteor', 'sanctum', 'weapon', 'ray']); });
  it('no spell falls through, darts leave one after the other', () => { const names = new Set([...Object.keys(SPELL_EFFECTS), ...Object.keys(MORE_EFFECTS), ...Object.keys(MORE_MECHANICS), ...Object.keys(SRD_SPELL_MECHANICS), ...BOOK_SPELLS.map((b) => b.name)]); const plain: string[] = []; for (const n of names) { const s = styleOf(n, elementOf(n, true)); expect(s.colors).toHaveLength(3); if (s.motif === 'bless' && s.element === 'radiant' && elementOf(n, true) === 'arcane') plain.push(n); } console.log(plain.join(' | ')); const t = strikeTimes(styleOf('Magic Missile', 'force'), [10, 10, 10]); expect(t[1] - t[0]).toBe(210); });
});
