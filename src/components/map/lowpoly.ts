/**
 * APEX 2.1 – the figure builder's entry point (FigureLook → 3D figure).
 * APEX 3.2 – figures with a skeleton that really move (rigHero.ts) once their file is loaded; skeletons, riders and
 * everything before that keep the figures of hero3d.ts. Weapons and shields live in gear3d.ts.
 */
import type { FigureLook } from '../../game/figure';
import { buildHero, type LowPolyFigure } from './hero3d';
import { buildRigHero, canRig, type RigFigure } from './rigHero';

export function buildLowPoly(look: FigureLook, seed = 0): LowPolyFigure & Partial<Pick<RigFigure, 'mover' | 'moves'>> { return canRig(look) ? buildRigHero(look, seed) : buildHero(look); }
export { ancestryScale, type LowPolyFigure } from './hero3d';
export { mergeByMaterial } from './merge3d';
