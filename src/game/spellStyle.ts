/**
 * APEX 4.2 – how a spell looks. Every spell belongs to one of some thirty shows (a fireball swells and bursts, darts swoop, a void
 * drinks everything in, light falls from above …); the element gives the colours, the class of the caster the gesture. Pure data –
 * the picture itself is made in components/map/spell3d.ts.
 */
import type { FxElement, SceneFx } from './sceneFx.js';
import type { CharacterSheet } from './sheet.js';

export type Motif = 'darts' | 'ray' | 'beam' | 'bolt' | 'shard' | 'glob' | 'arc' | 'burst' | 'cone' | 'line' | 'pillar' | 'gravity' | 'cloud' | 'storm' | 'meteor' | 'nova' | 'vines' | 'mind' | 'ward' | 'bless' | 'heal' | 'step' | 'conjure' | 'curse' | 'weapon' | 'wall' | 'light' | 'claw' | 'sanctum' | 'swarm' | 'quake' | 'wave' | 'time';
/** How a class holds a spell before it lets go. */
export type HoldStyle = 'sigil' | 'surge' | 'eldritch' | 'halo' | 'leaves' | 'notes' | 'oath' | 'wind' | 'gears' | 'rage' | 'plain';
export const HOLD_OF: Record<string, HoldStyle> = { wizard: 'sigil', sorcerer: 'surge', warlock: 'eldritch', cleric: 'halo', druid: 'leaves', bard: 'notes', paladin: 'oath', ranger: 'wind', artificer: 'gears', barbarian: 'rage' };
export interface SpellStyle { motif: Motif; element: FxElement; /** light, middle, dark */ colors: [string, string, string]; /** gesture before it flies, flight for 30 ft, how long the impact is on stage (ms) */ windup: number; flight: number; impact: number; /** grows with the level of the spell */ power: number }

export const ELEMENT_COLORS: Record<FxElement, [string, string, string]> = {
  fire: ['#ffd27a', '#ff7420', '#b81f08'], cold: ['#dff6ff', '#5fc0ff', '#1f66c8'], lightning: ['#e4eeff', '#6f9cff', '#2a48d0'], thunder: ['#e2e6ff', '#8f9cf0', '#4a55b8'], radiant: ['#fff4cc', '#ffc94a', '#c9801a'], necrotic: ['#a8f08a', '#6a3fc8', '#1c0a33'],
  acid: ['#e6ff8a', '#93d92e', '#3f6e10'], poison: ['#c9f08a', '#4fb83e', '#24502a'], psychic: ['#ffc4f2', '#f052c4', '#6e1f90'], force: ['#e2d2ff', '#9a62ff', '#4a22b8'], physical: ['#f0e8d8', '#c9bca4', '#6a5a48'], heal: ['#d8ffd8', '#4fdc86', '#d9b640'], arcane: ['#dcd2ff', '#8a74f0', '#45339a'],
};
/** The colours of the void, of growing things, of dusk, of time. */
const VOID: [string, string, string] = ['#d2b0ff', '#7a34f0', '#05010d'], GREEN: [string, string, string] = ['#e8ffb8', '#7ac04a', '#2f5a24'], DUSK: [string, string, string] = ['#fff0d8', '#9a86ff', '#2a2466'], TIME: [string, string, string] = ['#fff6d0', '#e6c06a', '#3f8f8a'], STONE: [string, string, string] = ['#e8dcc4', '#a08a68', '#4f4030'], WATER: [string, string, string] = ['#ffffff', '#6fc8f0', '#1f6fb0'], SAND: [string, string, string] = ['#fff0c8', '#d9b46a', '#8a6a34'], SMOKE: [string, string, string] = ['#e6e2da', '#a8a49c', '#55524e'];

const key = (s: string) => s.trim().toLowerCase().replace(/['`´]/g, '’');
type Row = [Motif, RegExp, Partial<Pick<SpellStyle, 'colors' | 'windup' | 'flight' | 'impact'>>?];
/** First match wins; the classics have their own line. */
const ROWS: Row[] = [
  ['darts', /^magic missile$/, { colors: ['#d6ccff', '#7a5cff', '#3a22d0'], flight: 1050 }], ['darts', /^crown of stars|starry wisp|^chaos bolt/, { flight: 850 }],
  ['meteor', /meteor|minute meteors|fire storm|incendiary/], ['burst', /fireball|delayed blast|flaming sphere|pyrotechnics|immolation|sunburst|synaptic|vitriolic|shatter$|^dawn$/, { windup: 900 }],
  ['gravity', /gravit|dark star|void|pulse wave|sapping sting|immovable|tether essence|reality break|black hole|telekinesis|feather fall|levitate|earthbind/, { colors: VOID, windup: 1000, impact: 2300 }],
  ['time', /time (ravage|stop)|temporal|alacrity|^haste$|^slow$|fortune’s favor|foresight|chronal|convergent|silvery barbs|restore balance|bastion of law/, { colors: TIME }],
  ['pillar', /flame strike|moonbeam|sacred flame|guiding bolt$|sunbeam|word of radiance|holy aura|call lightning|destructive wave|channel.*radian|radiance of the dawn/],
  ['ray', /ray|scorch(ing|er)|eldritch blast|disintegrate|enervation|sunbeam/, { flight: 420 }], ['arc', /lightning bolt|chain lightning|witch bolt|shocking|lightning lure|storm sphere|thunder step|hammer|wrath of the storm/, { flight: 220 }],
  ['storm', /ice storm|sleet|hail|snowball|storm of|insect plague|earthquake|control weather/], ['swarm', /infestation|swarm|cloud of daggers|creeping|conjure (barrage|volley)|halo of spores|spores/],
  ['quake', /earth(quake| tremor|en grasp)|erupting earth|bones of the earth|mold earth|transmute rock|stone shape|wall of stone|spike stones|move earth|meld/, { colors: STONE }],
  ['vines', /entangle|spike growth|grasping vine|thorn|ensnaring|snare|^web$|plant growth|wrath of nature|barkskin|black tentacles|tentacle|hunger of hadar|guardian of nature|druid grove|vine/, { colors: GREEN }],
  ['wave', /tidal wave|tsunami|watery sphere|shape water|maelstrom|wall of water|whirlpool|create or destroy water|control water|geyser/, { colors: WATER }], ['wall', /^wall of|blade barrier|prismatic wall|wind wall|forcecage|private sanctum/],
  ['cloud', /fog|cloud|stinking|^darkness$|maddening darkness|silence|dust devil|warding wind|gust|whirlwind|sand|control winds|gaseous|wind walk|mist(?!y)/, { colors: SMOKE, impact: 2600 }],
  ['cone', /burning hands|cone of cold|color spray|dragon’s breath|prismatic spray|^fear$|breath/], ['nova', /thunder(wave|clap)|arms of hadar|sword burst|booming|shout|turn (undead|the unholy|the faithless)|repelling|abjure|dreadful|conquering|staggering/],
  ['step', /misty step|dimension door|teleport|far step|thunder step|scatter|blink|plane shift|tree stride|transport|wristpocket|word of recall|benign|portal|gate$|etherealness|shadow step|bend luck/],
  ['sanctum', /spirit guardians|holy weapon|crusader|aura|sanctuary$|twilight|hallow|circle of|magic circle|globe|tiny hut|antimagic|zone of|peace|beacon|temple|consecrat|calm emotions/],
  ['ward', /^shield$|mage armor|shield of|armor of|absorb|counterspell|dispel|protection|ward|stoneskin|sanctuary|resilient|investiture|fire shield|intellect fortress|invulnerab|mind blank|nondetection|death ward|resistance|bastion|primordial/],
  ['weapon', /spiritual weapon|(shadow|flame) blade|blade of disaster|sword|green-flame|magic weapon|elemental weapon|sacred weapon|smite|flame arrows|steel wind|swift quiver|hand$|bigby|psychic blade|kensei/],
  ['mind', /mind|whisper|mockery|laughter|charm|command|suggestion|friend|hold (person|monster)|dominate|confusion|fear|frighten|phantasmal|feeblemind|psychic|dance|madness|enemies abound|geas|sleep|catnap|hypnotic|compel|crown of|modify memory|prison|eyebite|power word|sympathy|calm|beast bond|animal friendship|speak|tongues|telepath|dream|message/],
  ['curse', /hex|bane|curse|bestow|contagion|blind|blight|harm|finger of death|circle of death|wilting|enfeeble|vampiric|necro|chill touch|toll the dead|sickness|poison spray|ray of sick|elemental bane|soul|danse|doom|weird|polymorph|flesh to stone|slow|negative|life transference|inflict/],
  ['conjure', /summon|conjure|animate|create (undead|homunculus)|find (familiar|steed|greater)|infernal calling|familiar|steed|servant|hound|elemental$|simulacrum|awaken|giant insect|unseen|manifest|echo|wildfire spirit|cannon/],
  ['heal', /heal|cure|goodberry|restoration|regenerat|revivify|raise dead|resurrect|reincarnat|vitality|spare the dying|prayer|aid$|balm|preserve life|lay on hands|second wind|wholeness|renewal/],
  ['light', /^light$|dancing lights|daylight|continual|faerie fire|control flames|produce flame|see |true seeing|detect|identify|locate|scry|clairvoy|find |arcane eye|augury|divin|commune|legend|comprehend|prestidig|thaumat|druidcraft|minor illusion|image|illus|disguise|seeming|mirage|mislead|project|skywrite/],
  ['bless', /bless|guidance|heroism|inspir|favor|enhance|enlarge|longstrider|jump|fly|spider climb|pass without|invisib|haste|freedom|darkvision|alter self|shillelagh|magic stone|true strike|blade ward|zephyr|hunter’s mark|skill|transformation|guise|expeditious|gift|mirror|blur|friends|rage|channel|vow|oath|ceremony|water (walk|breath)|motivational|shroud|cloak/],
];
const BY_ELEMENT: Partial<Record<FxElement, Motif>> = { fire: 'bolt', cold: 'shard', lightning: 'arc', thunder: 'nova', radiant: 'pillar', necrotic: 'claw', acid: 'glob', poison: 'glob', psychic: 'mind', force: 'ray', heal: 'heal' };
const BY_SHAPE: Record<string, Motif> = { cone: 'cone', line: 'line', cube: 'burst', sphere: 'burst' };
/** These name their picture themselves, whatever their numbers say. */
const OWN: Record<string, Motif> = { 'guiding bolt': 'beam', 'chromatic orb': 'glob', 'ice knife': 'shard', 'ray of frost': 'ray', 'ray of sickness': 'ray', 'fire bolt': 'bolt', 'produce flame': 'bolt', 'acid arrow': 'glob', 'melf’s acid arrow': 'glob', 'chill touch': 'claw', 'vampiric touch': 'claw', 'inflict wounds': 'claw', 'toll the dead': 'claw', 'thorn whip': 'vines', 'catapult': 'bolt', 'lightning bolt': 'line', 'sunbeam': 'line', 'aganazzar’s scorcher': 'line', 'gravity fissure': 'line', 'tasha’s caustic brew': 'line', 'gust of wind': 'line', 'pulse wave': 'cone', 'fog cloud': 'cloud', 'cloudkill': 'cloud', 'call lightning': 'storm', 'storm of vengeance': 'storm', 'cone of cold': 'cone', 'create bonfire': 'burst', 'create or destroy water': 'wave', 'word of radiance': 'nova', 'destructive wave': 'nova', 'starry wisp': 'beam', 'spirit shroud': 'curse', 'thunder step': 'step', 'power word heal': 'heal', 'mass heal': 'heal', 'wall of fire': 'wall', 'fire storm': 'meteor', 'dust devil': 'cloud', 'faerie fire': 'light', 'twilight sanctuary': 'sanctum', 'counterspell': 'ward', 'primal savagery': 'claw', 'frostbite': 'shard', 'moonbeam': 'pillar', 'flame strike': 'pillar', 'sacred flame': 'pillar',
  'prayer of healing': 'heal', 'poison spray': 'cone', 'color spray': 'cone', 'prismatic spray': 'cone', 'divine favor': 'weapon', 'divine word': 'nova', 'water breathing': 'bless', 'guidance': 'bless', 'heat metal': 'claw', 'grease': 'cloud', 'banishment': 'gravity', 'maze': 'mind', 'hellish rebuke': 'pillar', 'sickening radiance': 'burst', 'sorcerous burst': 'bolt', 'freezing sphere': 'burst', 'otiluke’s freezing sphere': 'burst', 'guardian of faith': 'conjure', 'barkskin': 'ward', 'circle of death': 'burst', 'hunger of hadar': 'gravity', 'levitate': 'bless', 'feather fall': 'bless', 'telekinesis': 'mind', 'danse macabre': 'conjure', 'illusory dragon': 'conjure', 'shadow of moil': 'ward', 'ceremony': 'bless', 'mighty fortress': 'quake', 'temple of the gods': 'light', 'phantom steed': 'conjure', 'antilife shell': 'ward', 'gust': 'cloud', 'mirror image': 'step', 'aura of vitality': 'heal', 'fear': 'cone', 'cause fear': 'mind', 'enervation': 'ray' };

export function styleOf(name: string, element: FxElement, o: { shape?: string; level?: number; hostile?: boolean } = {}): SpellStyle {
  const n = key(name.replace(/\s*\(.*$/, '')), row = ROWS.find((r) => r[1].test(n)), lvl = o.level ?? 1; let motif = OWN[n] ?? row?.[0] ?? (o.shape ? BY_SHAPE[o.shape] : undefined) ?? (o.hostile === false ? 'bless' : BY_ELEMENT[element]) ?? 'bless';
  // an unknown spell with an area takes the shape of its area
  if (!OWN[n] && !row && o.shape && element !== 'heal') motif = element === 'thunder' || element === 'radiant' && o.shape === 'sphere' ? 'nova' : BY_SHAPE[o.shape] ?? motif;
  const el: FxElement = element === 'arcane' && motif === 'heal' ? 'heal' : element === 'arcane' && (motif === 'conjure' || motif === 'step' || motif === 'darts') ? 'force' : element === 'arcane' && motif === 'mind' ? 'psychic' : element === 'arcane' && motif === 'curse' ? 'necrotic' : element === 'arcane' && (motif === 'bless' || motif === 'sanctum' || motif === 'pillar') ? 'radiant' : element;
  const more = row && (row[0] === motif || OWN[n]) ? row[2] : undefined, own = more?.colors && (el === 'arcane' || el === 'physical' || el === 'force' || motif === 'gravity' || motif === 'cloud' && !/kill|stink/.test(n)) ? more.colors : undefined;
  return { motif, element: el, colors: own ?? (/twilight|dream|moon/.test(n) ? DUSK : /sand/.test(n) ? SAND : /cloudkill|stinking/.test(n) ? ELEMENT_COLORS.poison : ELEMENT_COLORS[el]), windup: Math.min(1300, (more?.windup ?? 620) + lvl * 45), flight: more?.flight ?? 620, impact: (more?.impact ?? 1300) + lvl * 60, power: 1 + Math.min(9, lvl) * 0.07 };
}
const CASTERS = ['wizard', 'sorcerer', 'warlock', 'cleric', 'druid', 'bard', 'paladin', 'ranger', 'artificer', 'barbarian', 'fighter', 'rogue', 'monk'];
/** The class whose gesture a character uses: the first casting class on the sheet. */
export function casterClass(sheet: Pick<CharacterSheet, 'details'> | null | undefined): string | undefined { const t = (sheet?.details ?? []).filter((d) => /class|level/i.test(d.label)).map((d) => d.value.toLowerCase()).join(' '); return CASTERS.find((c) => t.includes(c)); }
/** When each target is struck, in ms after the cast began: darts and rays leave one after the other. */
export function strikeTimes(s: SpellStyle, distances: number[], held = false): number[] { const w = held ? Math.min(420, s.windup) : s.windup, step = s.motif === 'darts' ? 210 : s.motif === 'ray' ? 340 : 0; return distances.map((d, i) => w + i * step + (NO_FLIGHT.has(s.motif) ? 260 : s.flight * (0.55 + 0.45 * Math.min(2.2, d / 10)))); }
/** These do not travel: they happen where they happen. */
export const NO_FLIGHT = new Set<Motif>(['pillar', 'cone', 'line', 'nova', 'vines', 'mind', 'ward', 'bless', 'heal', 'step', 'conjure', 'curse', 'wall', 'light', 'claw', 'sanctum', 'storm', 'quake', 'cloud', 'swarm', 'wave', 'time', 'weapon', 'meteor', 'arc']);

export const castStyle = (f: Pick<SceneFx, 'spell' | 'element' | 'label'>): SpellStyle => styleOf(f.spell?.name ?? f.label ?? '', f.element, { shape: f.spell?.shape, level: f.spell?.level ?? 1 });
/** How long the map waits before it shows what the spell did (the figure falls when it is hit, not when it is aimed at). */
export function waitFor(list: SceneFx[]): number { let at = 0; for (const f of list) { if (f.kind !== 'spell') continue; const s = castStyle(f); at += s.windup + (NO_FLIGHT.has(s.motif) ? 320 : s.flight) + (s.motif === 'gravity' ? s.impact * 0.3 : 0); } return Math.min(5200, at); }

