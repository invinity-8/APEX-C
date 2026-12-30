/** APEX 4.3 – the measures of a mouth: how wide, how full, how it bends, how far it stands open. Painted in facePaint.ts (4.4). */
import type { FigureLook } from '../../game/figure';

export interface Lips { /** half width in head radii */ w: number; up: number; low: number; curve: number; gap: number; teeth: 0 | 1 | 2; lean: number; push: number }
const BASE: Lips = { w: 0.19, up: 0.05, low: 0.062, curve: 0, gap: 0, teeth: 0, lean: 0, push: 0 };
const KIND: Partial<Record<FigureLook['mouth'], Partial<Lips>>> = {
  none: { up: 0.034, low: 0.042 }, smile: { w: 0.215, curve: 0.05 }, flat: { curve: 0 }, frown: { curve: -0.045, w: 0.18 }, open: { gap: 0.06, teeth: 1, w: 0.17 }, grin: { gap: 0.034, teeth: 2, w: 0.245, curve: 0.062 }, tusks: { w: 0.24, up: 0.045, low: 0.075, curve: -0.015 }, fangs: { gap: 0.012, w: 0.2 },
  smirk: { w: 0.2, curve: 0.022, lean: 1 }, pout: { w: 0.145, up: 0.062, low: 0.08, push: 0.018 }, lips: { up: 0.068, low: 0.085, push: 0.01 }, teeth: { gap: 0.032, teeth: 2, w: 0.225 }, snarl: { gap: 0.05, teeth: 2, w: 0.225, curve: -0.035, lean: -0.6 },
  stern: { w: 0.2, up: 0.032, low: 0.042, curve: -0.014 }, laugh: { gap: 0.088, teeth: 1, w: 0.235, curve: 0.075 }, full: { w: 0.205, up: 0.074, low: 0.092, push: 0.014 }, thin: { w: 0.2, up: 0.026, low: 0.034 }, crooked: { w: 0.2, lean: -0.8, curve: -0.01 },
} as Partial<Record<FigureLook['mouth'], Partial<Lips>>>;
export const lipsOf = (look: FigureLook, g: { mouth: number; lips: number; smile: number }, fem: boolean, brute: boolean): Lips => { const l = { ...BASE, ...KIND[look.mouth] }; return { ...l, w: l.w * 1.4 * (1 + g.mouth * 0.13) * (brute ? 1.3 : fem ? 0.94 : 1), up: l.up * 1.22 * (1 + g.lips * 0.3) * (fem ? 1.28 : 1), low: l.low * 1.22 * (1 + g.lips * 0.26) * (fem ? 1.22 : 1), curve: l.curve * 1.15 + g.smile * 0.014, gap: l.gap * 1.15 }; };
