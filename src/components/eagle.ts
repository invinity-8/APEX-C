/**
 * APEX 4.3 – the eagle: heavy, armoured, two-headed, wings raised like a gate of blades, a rune burning in the breastplate.
 * Pure geometry (a 200 × 200 field, left half; the right half is its mirror) for the emblem, the loading sign and the icon.
 */
type P = [number, number];
/** One feather as a broad blade: root → tip, `w` wide, with a slanted, cut end. */
export function blade([x, y]: P, [tx, ty]: P, w: number, bend = 0.12): string {
  const dx = tx - x, dy = ty - y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, nx = -uy, ny = ux, at = (f: number, s: number): string => `${(x + dx * f + nx * s + nx * l * bend * Math.sin(f * Math.PI)).toFixed(1)} ${(y + dy * f + ny * s + ny * l * bend * Math.sin(f * Math.PI)).toFixed(1)}`;
  return `M${at(0, -w * 0.42)} L${at(0.5, -w * 0.62)} L${at(0.86, -w * 0.5)} L${at(1, w * 0.12)} L${at(0.84, w * 0.5)} L${at(0.45, w * 0.55)} L${at(0, w * 0.42)}Z`;
}
/** Wing blades, from the top one outwards and down; [root, tip, width]. */
export const PRIMARIES: Array<[P, P, number]> = [
  [[52, 78], [33, 2], 14], [[48, 79], [14, 9], 14.5], [[44, 81], [1, 26], 15], [[42, 86], [-5, 49], 15.5], [[42, 92], [-5, 73], 15.5], [[45, 98], [1, 97], 15], [[50, 103], [13, 119], 14], [[57, 107], [30, 136], 13],
];
export const COVERTS: Array<[P, P, number]> = [[[62, 80], [41, 38], 13.5], [[59, 83], [27, 47], 14], [[57, 88], [19, 63], 14], [[58, 94], [18, 81], 13.5], [[62, 100], [24, 99], 13], [[68, 106], [37, 115], 12.5]];
export const TAIL: Array<[P, P, number]> = [[[88, 140], [66, 180], 15], [[94, 142], [82, 192], 15.5]];
export const TAIL_MID: [P, P, number] = [[100, 140], [100, 196], 17];
/** The armoured upper arm of the wing. */
export const SHOULDER = 'M87 80 L74 63 L60 57 L47 63 L42 76 L47 90 L60 98 L72 100 L84 104Z';
export const SHOULDER_EDGE = 'M84 82 L72 68 L60 62 L50 68 L47 76';
/** Neck and head in profile, looking outwards: helmet brow, heavy hooked beak, a crest of three blades. */
export const NECK = 'M100 88 L101 60 L97 42 L88 33 L79 40 L82 54 L80 70 L84 92Z';
export const HEAD = 'M97 42 L95 29 L88 21 L78 18 L69 20 L62 25 L54 28 L46 33 L41 41 L40 52 L45 47 L52 43 L59 45 L65 46 L70 51 L78 52 L89 52Z';
export const BEAK = 'M62 25 L54 28 L46 33 L41 41 L40 52 L45 47 L52 43 L61 45 L66 35Z';
export const JAW = 'M61 45 L53 43.5 L49 48 L56 51 L68 52Z';
export const EYE = 'M69 30.5 L79 32.5 L77 36.5 L70 35.5Z';
export const BROW = 'M61 25.5 L70 27 L86 35 L83 28 L73 21.5 L67 21Z';
export const CREST: Array<[P, P, number]> = [[[84, 24], [78, 6], 7], [[90, 26], [90, 3], 7.5], [[94, 33], [100, 14], 7]];
/** Breastplate, front view (whole). */
export const BREAST = 'M100 74 L119 80 L128 96 L125 119 L114 139 L100 152 L86 139 L75 119 L72 96 L81 80Z';
export const PLATE = 'M100 82 L114 87 L120 98 L117 116 L109 131 L100 141 L91 131 L83 116 L80 98 L86 87Z';
/** Leg with talons (left). */
export const LEG = 'M86 134 L70 138 L56 147 L58 156 L70 156 L90 146Z';
export const TALONS = ['M60 146 L46 143 L35 153 L49 152 L58 153Z', 'M58 150 L47 158 L43 172 L54 164 L62 156Z', 'M63 152 L58 164 L63 178 L70 164 L70 155Z'];
