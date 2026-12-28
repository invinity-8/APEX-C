/**
 * APEX 3.2 – the music as notes: old folk tunes (public domain) and a few quiet pieces of our own, played on a lute, a
 * harp and a wooden flute (instruments.ts). A melody is a list of [MIDI note | null (rest), beats]; chords change per bar.
 */
export type Note = [number | null, number];
export interface Tune {
  id: string; label: string; bpm: number;
  /** Beats per bar. */
  bar: number;
  melody: Note[];
  /** One chord (MIDI notes, low to high) per bar, or two (half a bar each). */
  chords: number[][][];
  /** How the chords are played. */
  comp: 'arpeggio' | 'waltz' | 'strum' | 'slow' | 'drone';
  /** Who plays the melody the first and the second time round. */
  lead: ['lute' | 'harp' | 'flute', 'lute' | 'harp' | 'flute'];
  drum?: 'soft' | 'war';
  /** Bars of silence before it comes round again. */
  rest: number;
}
const Am = [45, 52, 57, 60, 64], G = [43, 50, 55, 59, 62], E = [40, 47, 52, 56, 59], C = [48, 52, 55, 60, 64], Dm = [38, 45, 50, 53, 57], F = [41, 48, 53, 57, 60], Bb = [46, 50, 53, 58, 62], Em = [40, 47, 52, 55, 59], D = [38, 45, 50, 54, 57], Bm = [47, 50, 54, 59, 62], Gm = [43, 50, 55, 58, 62], A = [45, 52, 57, 61, 64];
const one = (...c: number[][]) => c.map((x) => [x]);

export const TUNES: Tune[] = [
  {
    id: 'greensleeves', label: 'Greensleeves', bpm: 132, bar: 6, comp: 'arpeggio', lead: ['lute', 'flute'], rest: 1,
    melody: [
      [null, 5], [69, 1],
      [72, 2], [74, 1], [76, 1.5], [77, 0.5], [76, 1], [74, 2], [71, 1], [67, 1.5], [69, 0.5], [71, 1],
      [72, 2], [69, 1], [69, 1.5], [68, 0.5], [69, 1], [71, 2], [68, 1], [64, 2], [69, 1],
      [72, 2], [74, 1], [76, 1.5], [77, 0.5], [76, 1], [74, 2], [71, 1], [67, 1.5], [69, 0.5], [71, 1],
      [72, 1.5], [71, 0.5], [69, 1], [68, 1.5], [66, 0.5], [68, 1], [69, 3], [69, 3],
      [79, 3], [79, 1.5], [78, 0.5], [76, 1], [74, 2], [71, 1], [67, 1.5], [69, 0.5], [71, 1],
      [72, 2], [69, 1], [69, 1.5], [68, 0.5], [69, 1], [71, 2], [68, 1], [64, 3],
      [79, 3], [79, 1.5], [78, 0.5], [76, 1], [74, 2], [71, 1], [67, 1.5], [69, 0.5], [71, 1],
      [72, 1.5], [71, 0.5], [69, 1], [68, 1.5], [66, 0.5], [68, 1], [69, 6],
    ],
    chords: [...one(Am), ...one(Am, G, Am, E, Am, G), [Am, E], ...one(Am, C, G, Am, E, C, G), [Am, E], ...one(Am)],
  },
  {
    id: 'scarborough', label: 'Scarborough Fair', bpm: 104, bar: 3, comp: 'waltz', lead: ['harp', 'flute'], rest: 2,
    melody: [
      [62, 2], [62, 1], [69, 2], [69, 1], [64, 1.5], [65, 0.5], [64, 1], [62, 3],
      [null, 2], [69, 1], [72, 2], [74, 1], [72, 1], [69, 1], [71, 1], [67, 1], [69, 2],
      [null, 2], [74, 1], [74, 2], [74, 1], [72, 2], [69, 1], [69, 1], [67, 1], [65, 1], [64, 1], [60, 2],
      [62, 2], [69, 1], [67, 2], [65, 1], [64, 1], [62, 1], [60, 1], [62, 3], [62, 3],
    ],
    chords: one(Dm, Dm, C, Dm, Dm, F, F, C, Dm, Dm, F, F, C, Dm, C, C, Dm, Dm),
  },
  {
    id: 'sailor', label: 'Drunken Sailor (tavern)', bpm: 108, bar: 4, comp: 'strum', lead: ['lute', 'flute'], drum: 'soft', rest: 1,
    melody: [
      [69, 1], [69, 0.5], [69, 0.5], [69, 1], [69, 0.5], [69, 0.5], [69, 1], [62, 1], [65, 1], [69, 1],
      [67, 1], [67, 0.5], [67, 0.5], [67, 1], [67, 0.5], [67, 0.5], [67, 1], [60, 1], [64, 1], [67, 1],
      [69, 1], [69, 0.5], [69, 0.5], [69, 1], [69, 0.5], [69, 0.5], [69, 1], [71, 1], [72, 1], [74, 1],
      [72, 1], [69, 1], [67, 1], [64, 1], [62, 2], [62, 2],
      [69, 2], [69, 2], [69, 1], [62, 1], [65, 1], [69, 1], [67, 2], [67, 2], [67, 1], [60, 1], [64, 1], [67, 1],
      [69, 2], [69, 2], [69, 1], [71, 1], [72, 1], [74, 1], [72, 1], [69, 1], [67, 1], [64, 1], [62, 2], [62, 2],
    ],
    chords: one(Dm, Dm, C, C, Dm, Dm, C, Dm, Dm, Dm, C, C, Dm, Dm, C, Dm),
  },
  {
    id: 'dusk', label: 'Harp at dusk', bpm: 66, bar: 4, comp: 'arpeggio', lead: ['harp', 'flute'], rest: 2,
    melody: [
      [74, 2], [78, 1], [76, 1], [73, 3], [null, 1], [71, 2], [74, 1], [73, 1], [69, 3], [null, 1],
      [67, 2], [71, 1], [69, 1], [66, 2], [69, 2], [64, 1.5], [66, 0.5], [67, 1], [66, 1], [64, 3], [null, 1],
      [74, 2], [78, 1], [81, 1], [79, 3], [78, 1], [76, 1.5], [78, 0.5], [76, 1], [73, 1], [74, 4],
    ],
    chords: one(D, A, Bm, D, G, D, Em, A, D, G, A, D),
  },
  {
    id: 'road', label: 'The long road', bpm: 88, bar: 4, comp: 'arpeggio', lead: ['lute', 'harp'], rest: 2,
    melody: [
      [64, 1], [67, 1], [69, 1.5], [67, 0.5], [71, 2], [69, 1], [67, 1], [64, 1], [62, 1], [64, 2], [null, 4],
      [64, 1], [67, 1], [69, 1.5], [71, 0.5], [74, 2], [71, 1], [69, 1], [67, 1], [69, 1], [64, 2], [null, 4],
      [71, 1.5], [72, 0.5], [71, 1], [67, 1], [69, 2], [66, 2], [67, 1], [66, 1], [64, 1], [62, 1], [64, 4],
    ],
    chords: one(Em, G, Em, C, Em, G, Em, D, G, D, G, Em),
  },
  {
    id: 'embers', label: 'Embers (campfire)', bpm: 72, bar: 3, comp: 'waltz', lead: ['lute', 'lute'], rest: 2,
    melody: [
      [69, 2], [72, 1], [76, 2], [74, 1], [72, 1], [71, 1], [72, 1], [69, 3], [65, 2], [69, 1], [72, 2], [71, 1], [68, 3], [null, 3],
      [69, 2], [72, 1], [76, 2], [79, 1], [77, 1], [76, 1], [74, 1], [76, 3], [74, 1], [72, 1], [71, 1], [68, 2], [71, 1], [69, 3], [null, 3],
    ],
    chords: one(Am, C, F, Am, F, F, E, E, Am, C, Dm, Am, Dm, E, Am, Am),
  },
  {
    id: 'halls', label: 'Deep halls (dungeon)', bpm: 50, bar: 4, comp: 'slow', lead: ['flute', 'harp'], rest: 2,
    melody: [[null, 2], [69, 2], [70, 1], [69, 1], [65, 2], [null, 2], [62, 2], [64, 3], [null, 1], [null, 2], [65, 2], [67, 1], [65, 1], [62, 2], [61, 2], [64, 2], [62, 4]],
    chords: one(Dm, Bb, Gm, A, Dm, Gm, A, Dm),
  },
  {
    id: 'march', label: 'Shields and drums (battle)', bpm: 96, bar: 4, comp: 'drone', lead: ['harp', 'lute'], drum: 'war', rest: 0,
    melody: [
      [null, 4], [62, 1.5], [64, 0.5], [65, 1], [62, 1], [null, 4], [65, 1.5], [67, 0.5], [69, 1], [65, 1],
      [70, 2], [69, 1], [67, 1], [69, 3], [null, 1], [67, 1], [65, 1], [64, 1], [61, 1], [62, 4],
    ],
    chords: one(Dm, Dm, Dm, F, Gm, Dm, A, Dm),
  },
];
export const tuneById = (id: string) => TUNES.find((t) => t.id === id);
/** What "Auto" plays, one after the other. */
export const PLAYLIST: Record<'battle' | 'explore' | 'menu', string[]> = { battle: ['march'], explore: ['road', 'scarborough', 'dusk', 'greensleeves'], menu: ['embers', 'dusk'] };
export const tuneBars = (t: Tune) => t.melody.reduce((s, n) => s + n[1], 0) / t.bar;
