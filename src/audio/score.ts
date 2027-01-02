/**
 * APEX 4.10 – what is heard where. Pure tables and choices (no Web Audio): which pieces fit a place, which sounds of nature
 * lie under them, what a footstep sounds like on which ground. audio/music.ts and audio/ambience.ts play it.
 */
export interface Weathered { rain?: boolean; snow?: boolean; fog?: boolean; dark?: boolean }
export interface Place {
  /** the gate (signing in), a home or camp, anywhere else, or no map at all */ where: 'gate' | 'home' | 'land' | 'menu';
  land?: string; night?: boolean; weather?: Weathered;
  /** a fight is on; the name of the guardian if it is one */ fight?: boolean; boss?: string | null;
  /** 0–1: how much of the map is water */ water?: number; /** a fire burns here */ fire?: boolean;
  /** changes the order of the pieces from place to place */ seed?: number;
}
export interface Piece { id: string; title: string; file: string; /** starts here (s) when it is played as `id` */ from?: number; /** relative loudness */ gain: number }
const P = (id: string, title: string, file: string, gain = 1, from?: number): Piece => ({ id, title, file, gain, ...(from ? { from } : {}) });
/** The pieces that come with the game (made with Suno, see public/audio/music/README.txt). */
export const PIECES: Piece[] = [
  P('gate', 'The Gate Opens', 'gate.mp3'), P('embers', 'Embers and Tea', 'embers.mp3'), P('lanterns', 'Lanterns in the Rain', 'lanterns.mp3'), P('oldtrees', 'Under Old Trees', 'oldtrees.mp3'),
  P('nolight', 'Where No Light Lives', 'nolight.mp3'), P('silence', 'White Silence', 'silence.mp3'), P('kneel', 'Kneel Before the Stone', 'kneel.mp3'), P('battle', 'The Gate Opens (battle)', 'gate.mp3', 0.8, 21.5),
];
export const pieceOf = (id: string) => PIECES.find((p) => p.id === id);

/** Lands of a kind. Their own colour comes from the tune that is played live in between (`tune:` – see TUNES). */
type Mood3 = 'green' | 'cold' | 'deep';
const KIND: Record<string, Mood3> = { snow: 'cold', highland: 'cold', sky: 'cold', heaven: 'cold', sea: 'deep', cave: 'deep', hell: 'deep', ember: 'deep', volcanic: 'deep', underdark: 'deep', shadow: 'deep', fungal: 'deep', swamp: 'deep', clockwork: 'deep' };
export const kindOfLand = (land = 'plains'): Mood3 => KIND[land] ?? 'green';
/** The live tunes: scale (half tones over the root), root (Hz), how it sounds, how busy (notes a bar). */
export interface Tune { root: number; scale: number[]; voice: 'harp' | 'oud' | 'bell' | 'kalimba' | 'flute' | 'choir'; beat: number; busy: number; drone: number }
export const TUNES: Record<string, Tune> = {
  desert: { root: 146.8, scale: [0, 1, 4, 5, 7, 8, 10], voice: 'oud', beat: 0.34, busy: 0.42, drone: 0.5 }, coast: { root: 196, scale: [0, 2, 4, 7, 9], voice: 'flute', beat: 0.5, busy: 0.3, drone: 0.4 },
  swamp: { root: 110, scale: [0, 2, 3, 6, 7, 10], voice: 'kalimba', beat: 0.46, busy: 0.26, drone: 0.7 }, jungle: { root: 164.8, scale: [0, 2, 4, 7, 9], voice: 'kalimba', beat: 0.24, busy: 0.5, drone: 0.3 },
  hell: { root: 73.4, scale: [0, 1, 3, 6, 7, 8], voice: 'choir', beat: 1.5, busy: 0.45, drone: 1 }, volcanic: { root: 82.4, scale: [0, 1, 5, 7, 8], voice: 'choir', beat: 1.4, busy: 0.4, drone: 1 }, ember: { root: 98, scale: [0, 1, 4, 5, 8], voice: 'choir', beat: 1.2, busy: 0.4, drone: 0.9 },
  fey: { root: 220, scale: [0, 2, 4, 6, 7, 9, 11], voice: 'harp', beat: 0.25, busy: 0.5, drone: 0.35 }, heaven: { root: 196, scale: [0, 2, 4, 7, 9, 11], voice: 'harp', beat: 0.4, busy: 0.45, drone: 0.5 }, sky: { root: 174.6, scale: [0, 2, 4, 7, 9], voice: 'bell', beat: 0.6, busy: 0.3, drone: 0.4 },
  sea: { root: 123.5, scale: [0, 2, 3, 7, 9], voice: 'bell', beat: 0.8, busy: 0.35, drone: 0.8 }, underdark: { root: 92.5, scale: [0, 2, 3, 6, 8, 11], voice: 'bell', beat: 0.9, busy: 0.28, drone: 0.9 }, fungal: { root: 116.5, scale: [0, 2, 4, 6, 8, 10], voice: 'kalimba', beat: 0.5, busy: 0.3, drone: 0.7 },
  shadow: { root: 87.3, scale: [0, 2, 3, 5, 7, 8, 11], voice: 'choir', beat: 1.6, busy: 0.35, drone: 0.9 }, clockwork: { root: 130.8, scale: [0, 2, 4, 6, 8, 10], voice: 'bell', beat: 0.25, busy: 0.55, drone: 0.4 }, redrock: { root: 138.6, scale: [0, 2, 3, 5, 7, 10], voice: 'flute', beat: 0.55, busy: 0.28, drone: 0.5 },
  highland: { root: 146.8, scale: [0, 2, 5, 7, 9, 10], voice: 'flute', beat: 0.5, busy: 0.3, drone: 0.6 }, town: { root: 196, scale: [0, 2, 4, 5, 7, 9, 11], voice: 'harp', beat: 0.3, busy: 0.45, drone: 0.25 }, plains: { root: 174.6, scale: [0, 2, 4, 7, 9], voice: 'flute', beat: 0.5, busy: 0.28, drone: 0.35 },
};
/**
 * The pieces for a place, in the order they follow each other. `null`: whatever plays goes on (a window over the map).
 * A fight of no special rank keeps the music of the land and puts war drums under it (`drums`); every other one gets the battle piece.
 */
export function playlist(p: Place): { list: string[]; drums: boolean } | null {
  if (p.where === 'menu') return null;
  if (p.where === 'gate') return { list: ['gate'], drums: false };
  if (p.boss) return { list: ['kneel'], drums: false };
  const seed = Math.abs(Math.trunc(p.seed ?? 0)), turn = (l: string[]) => [...l.slice(seed % l.length), ...l.slice(0, seed % l.length)];
  if (p.where === 'home' && !p.fight) return { list: turn(['embers', 'lanterns', ...(kindOfLand(p.land) === 'cold' ? ['silence'] : kindOfLand(p.land) === 'green' ? ['oldtrees'] : [])]), drums: false };
  const kind = kindOfLand(p.land), own = TUNES[p.land ?? ''] ? [`tune:${p.land}`] : [], main = kind === 'cold' ? 'silence' : kind === 'deep' ? 'nolight' : 'oldtrees';
  // woods and snow have a piece of their own; every other land opens with its own colour
  const land = own.length && !['plains', 'highland'].includes(p.land!) ? [...own, main] : [main, ...own];
  return p.fight ? (seed % 2 ? { list: ['battle'], drums: false } : { list: land, drums: true }) : { list: land, drums: false };
}

/** The sounds of a place, each 0–1. */
export interface Beds { wind: number; water: number; waves: number; rain: number; fire: number; drips: number; rumble: number; birds: number; crickets: number; frogs: number; gulls: number; owls: number; wolves: number; bubbles: number; thunder: number; ticks: number; whispers: number; chimes: number }
const NO_BEDS: Beds = { wind: 0, water: 0, waves: 0, rain: 0, fire: 0, drips: 0, rumble: 0, birds: 0, crickets: 0, frogs: 0, gulls: 0, owls: 0, wolves: 0, bubbles: 0, thunder: 0, ticks: 0, whispers: 0, chimes: 0 };
const LAND_BEDS: Record<string, Partial<Beds>> = {
  plains: { wind: 0.25, birds: 0.7, crickets: 0.8 }, forest: { wind: 0.22, birds: 1, crickets: 0.7, owls: 0.7 }, jungle: { wind: 0.12, birds: 1, crickets: 1, frogs: 0.4 }, town: { wind: 0.15, birds: 0.45, crickets: 0.4 }, swamp: { wind: 0.15, birds: 0.15, frogs: 1, crickets: 0.9, bubbles: 0.5, owls: 0.4 },
  desert: { wind: 0.55, crickets: 0.25 }, redrock: { wind: 0.5, crickets: 0.3 }, snow: { wind: 0.75, wolves: 0.5 }, highland: { wind: 0.65, birds: 0.25, wolves: 0.3 }, coast: { wind: 0.3, waves: 1, gulls: 0.8 }, cave: { drips: 1, rumble: 0.25, wind: 0.1 }, underdark: { drips: 0.7, rumble: 0.4, chimes: 0.3 }, fungal: { drips: 0.6, bubbles: 0.5, chimes: 0.25 },
  hell: { rumble: 1, fire: 0.5, whispers: 0.5, wind: 0.2 }, ember: { rumble: 0.8, fire: 0.9 }, volcanic: { rumble: 0.8, fire: 0.5, bubbles: 0.5 }, shadow: { wind: 0.4, whispers: 0.8, owls: 0.3 }, fey: { wind: 0.15, birds: 0.6, chimes: 0.8 }, heaven: { wind: 0.35, chimes: 0.6 }, sky: { wind: 1, chimes: 0.2 }, sea: { rumble: 0.45, bubbles: 1 }, clockwork: { ticks: 1, rumble: 0.35 },
};
/** Where no weather comes in. */
export const ROOFED = new Set(['cave', 'underdark', 'fungal', 'sea', 'hell', 'clockwork']);
export function bedsOf(p: Place): Beds {
  if (p.where === 'gate') return { ...NO_BEDS, wind: 0.35, rumble: 0.3, whispers: 0.25 };
  if (p.where === 'menu') return NO_BEDS;
  const b: Beds = { ...NO_BEDS, ...(LAND_BEDS[p.land ?? 'plains'] ?? LAND_BEDS.plains) }, w = p.weather ?? {}, out = !ROOFED.has(p.land ?? '');
  // the day belongs to the birds, the night to crickets, frogs, owls and wolves
  if (p.night) { b.birds = 0; b.gulls *= 0.1; } else { b.crickets *= 0.12; b.owls = 0; b.wolves = 0; b.frogs *= 0.45; }
  b.water = Math.min(1, (p.water ?? 0) * 5) * (b.waves ? 0.3 : 0.8); if (p.fire || p.where === 'home') b.fire = Math.max(b.fire, p.fire ? 0.7 : 0.35);
  if (out && w.rain) { b.rain = 1; b.birds *= 0.15; b.crickets *= 0.2; b.gulls *= 0.3; b.wind = Math.max(b.wind, 0.35); if (w.dark) b.thunder = 0.8; }
  if (out && w.snow) { b.wind = Math.max(b.wind, 0.7); b.birds *= 0.2; }
  // steel rings louder than birds sing
  if (p.fight) { b.birds *= 0.25; b.crickets *= 0.4; b.chimes *= 0.4; b.wolves = 0; b.owls = 0; }
  return b;
}

/** What one walks on, by ear. */
export type Ground = 'grass' | 'leaves' | 'dirt' | 'stone' | 'wood' | 'sand' | 'snow' | 'ice' | 'water' | 'mud' | 'gravel' | 'metal' | 'cloth' | 'ash' | 'crystal';
const ON: Array<[RegExp, Ground]> = [
  [/^(sky|void)/, 'stone'], [/carpet|rug|bed|tent|yurt|pavilion/, 'cloth'], [/brass|grate|gear|rails|minecart|metal/, 'metal'], [/crystal|geode|glass/, 'crystal'],
  [/shallow|water|river|lilies|reeds|ford|pond|lake|steppingstones|kelp/, 'water'], [/snow|frost/, 'snow'], [/^ice|glacier/, 'ice'], [/mud|swamp|bog|slime|mycel|flesh|gore/, 'mud'], [/ash|ember|coal|burnt|magma|cinder|hellground/, 'ash'],
  [/sand|dune|desert|salt|seafloor/, 'sand'], [/bridge|pier|boardwalk|plank|wood|deck|boat|timber|stage|floorboard|crate|table|cart|ladder/, 'wood'], [/rubble|gravel|rocks|scree|splinters|bones|remains|debris/, 'gravel'],
  [/undergrowth|leaves|root|bush|fern|hedge|mossground|log|stump|forest|pine|birch|tree/, 'leaves'], [/stone|cobble|marble|floor|slab|stair|basalt|rock|street|flag|cave|dungeon|duskstone|altar|circle|ritual|ruin|wall|door|gate|tile|pillar|statue|throne|well|plaza/, 'stone'],
  [/dirt|path|road|earth|shadesoil|soil|field|camp|clay/, 'dirt'], [/grass|meadow|flower|plain|lawn|garden|crop|hay/, 'grass'],
];
const DEFAULT_GROUND: Record<string, Ground> = { snow: 'snow', desert: 'sand', redrock: 'sand', coast: 'sand', cave: 'stone', town: 'stone', hell: 'ash', volcanic: 'ash', ember: 'ash', swamp: 'mud', underdark: 'stone', clockwork: 'metal', heaven: 'stone', sea: 'sand' };
export const groundOf = (tile: string | undefined, land?: string): Ground => ON.find(([re]) => re.test(tile ?? ''))?.[1] ?? DEFAULT_GROUND[land ?? ''] ?? 'grass';

/** The guardian sings himself (“Kneel Before the Stone”): what, and when (s). */
export const SUNG: Array<[number, number, string]> = [
  [22.6, 27.8, 'Welcome, little climber, wipe the blood from off your shoe'], [28.4, 34, 'I have counted every footstep, I have waited here for you'], [35, 40.5, 'You brought your shining courage and a blade you hardly know'], [41.2, 46.9, 'I was old when stars were kindled, I was there to watch them go'],
  [48.2, 53.3, 'Tier by tier'], [53.4, 59, 'You were drawing near'], [61, 63.3, 'Kneel before the stone!'], [63.5, 66.5, 'Every king has left his bones'], [66.7, 69.6, 'Every hero sings my name'], [69.8, 72.8, 'Moth by moth into the flame'], [73.8, 76.1, 'Kneel before the stone!'], [76.2, 79.2, 'You will never walk back home'], [79.4, 82.5, 'Climb, oh climb, and when you fall'], [82.7, 88.5, 'I will hang you on my wall'],
  [118.2, 121.4, 'Did you think the gate would open for a prayer and for a plea?'], [121.4, 124.45, 'There is one law in the tower, and that law begins with me'], [124.5, 127.68, 'Strike me once, I learn your rhythm, strike me twice, I learn your fear'], [127.7, 131.1, 'Strike a third time, little climber, and there’s no one left to hear'],
  [131.4, 133.7, 'Kneel before the stone!'], [133.9, 136.9, 'Every king has left his bones'], [137.1, 140, 'Every hero sings my name'], [140.2, 143.2, 'Moth by moth into the flame'], [144.2, 146.5, 'Kneel before the stone!'], [146.6, 149.6, 'You will never walk back home'], [149.8, 152.8, 'Climb, oh climb, and when you fall'], [153.1, 158.5, 'I will hang you on my wall'],
  [163.3, 168.9, 'And if you win … what then? What then?'], [169.5, 178.2, 'The stone stands up … and starts again'], [185.8, 190.4, 'Kneel before the stone!'], [192.2, 198.8, 'Kneel before the stone!'],
];
export const sungAt = (s: number): string | null => SUNG.find(([a, b]) => s >= a && s <= b + 0.35)?.[2] ?? null;
