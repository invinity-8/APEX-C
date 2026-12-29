/**
 * APEX 3.9 – long weapons in both hands. The recorded movements know swords only, so a quarterstaff was carried like a club.
 * Here the pole gets its own movement in front of the chest (guard, sweep, blow from above, thrust) and both arms are led to
 * it (two-bone reach); the rest of the body goes on with the recorded movement.
 */
import * as THREE from 'three';
import { boneIndex, type BoneName } from './figureRig';

type V = [number, number, number];
/** t 0 … 1 of a movement: where the middle of the grip is (from the chest: left +, up +, forward +) and where the pole points. */
interface Key { t: number; at: V; to: V }
const GUARD: Key = { t: 0, at: [0, -0.16, 0.31], to: [0.78, 0.6, 0.16] }, AIM: Key = { t: 0, at: [-0.13, -0.24, 0.24], to: [0.3, 0.2, 0.93] };
const back = (k: Key, t: number): Key => ({ ...k, t });
const STAFF: Key[][] = [
  // a sweep from the left, the far end leads
  [GUARD, { t: 0.26, at: [0.03, -0.1, 0.24], to: [0.8, 0.42, -0.42] }, { t: 0.46, at: [0, -0.14, 0.38], to: [0.25, 0.05, 0.97] }, { t: 0.62, at: [-0.04, -0.18, 0.34], to: [-0.72, -0.1, 0.68] }, back(GUARD, 1)],
  // down from above
  [GUARD, { t: 0.3, at: [0, 0.14, 0.2], to: [0.2, 0.94, -0.28] }, { t: 0.5, at: [0, -0.1, 0.38], to: [0.08, 0.02, 1] }, { t: 0.64, at: [0, -0.18, 0.36], to: [0.06, -0.28, 0.96] }, back(GUARD, 1)],
  // the low end comes up
  [GUARD, { t: 0.28, at: [0, -0.12, 0.26], to: [0.55, 0.8, -0.2] }, { t: 0.48, at: [0, -0.1, 0.36], to: [0.3, 0.55, -0.78] }, { t: 0.62, at: [0, -0.08, 0.36], to: [0.2, 0.3, -0.93] }, back(GUARD, 1)],
];
const THRUST: Key[][] = [[AIM, { t: 0.28, at: [-0.15, -0.2, 0.08], to: [0.2, 0.1, 0.97] }, { t: 0.46, at: [-0.08, -0.12, 0.42], to: [0.1, 0.03, 1] }, { t: 0.6, at: [-0.08, -0.12, 0.4], to: [0.1, 0.03, 1] }, back(AIM, 1)]];
export type PoleKind = 'staff' | 'spear';
export const poleOf = (main: string, off: string): PoleKind | null => (off !== 'none' ? null : main === 'quarterstaff' ? 'staff' : ['spear', 'halberd', 'glaive', 'trident'].includes(main) ? 'spear' : null);
/** Half the way between the hands, along the pole. */
const HANDS = { r: -0.2, l: 0.24 };

const v = () => new THREE.Vector3(), q = () => new THREE.Quaternion();
const A = v(), B = v(), C = v(), T = v(), D = v(), P = v(), X = v(), Y = v(), Q = q(), W = q(), U = q();
/** Turns a bone (in the world) so that the direction `from` becomes `to`. */
function swing(bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3) { Q.setFromUnitVectors(from.normalize(), to.normalize()); bone.getWorldQuaternion(W); bone.parent!.getWorldQuaternion(U); bone.quaternion.copy(U.invert().multiply(Q.multiply(W))); bone.updateMatrixWorld(true); }
export function polePose(kind: PoleKind, bones: THREE.Bone[], body: THREE.Object3D, hold: { l: THREE.Matrix4; r: THREE.Matrix4 }) {
  const b = (n: BoneName) => bones[boneIndex(n)], moves = kind === 'staff' ? STAFF : THRUST, tip = v().setFromMatrixColumn(hold.r, 1).normalize(), grip = { l: v().setFromMatrixPosition(hold.l), r: v().setFromMatrixPosition(hold.r) };
  /** `strike`: 0 … 1 through a blow, null = on guard; `n`: which blow; `weight` 0 = as recorded. */
  return (strike: number | null, n: number, weight: number) => {
    if (weight <= 0) return;
    const keys = strike === null ? null : moves[Math.abs(n) % moves.length], rest = kind === 'staff' ? GUARD : AIM; let at = rest.at, to = rest.to;
    if (keys && strike !== null) { let i = 0; while (i < keys.length - 2 && strike > keys[i + 1].t) i++; const a = keys[i], c = keys[i + 1], x = Math.max(0, Math.min(1, (strike - a.t) / (c.t - a.t))), e = x * x * (3 - 2 * x), m = (p: V, r: V): V => [p[0] + (r[0] - p[0]) * e, p[1] + (r[1] - p[1]) * e, p[2] + (r[2] - p[2]) * e]; at = m(a.at, c.at); to = m(a.to, c.to); }
    body.updateWorldMatrix(true, true); const s = body.getWorldScale(X).x, turn = body.getWorldQuaternion(new THREE.Quaternion());
    const chest = b('spine_03').getWorldPosition(v()), dir = v().set(...to).normalize().applyQuaternion(turn), mid = v().set(...at).multiplyScalar(s).applyQuaternion(turn).add(chest).add(Y.set(0, 0.12 * s, 0));
    for (const side of ['r', 'l'] as const) {
      const up = b(`upperarm_${side}`), low = b(`lowerarm_${side}`), hand = b(`hand_${side}`), keep = [up, low, hand].map((x) => x.quaternion.clone()), goal = v().copy(dir).multiplyScalar(HANDS[side] * s).add(mid);
      for (let round = 0; round < 2; round++) {
        // the palm, not the wrist, meets the pole
        T.copy(goal).sub(C.copy(grip[side]).applyMatrix4(hand.matrixWorld).sub(P.setFromMatrixPosition(hand.matrixWorld)));
        up.getWorldPosition(A); low.getWorldPosition(B); hand.getWorldPosition(C);
        const l1 = A.distanceTo(B), l2 = B.distanceTo(C), d = Math.min(A.distanceTo(T), (l1 + l2) * 0.995); D.copy(T).sub(A).normalize();
        // elbows hang down and out
        const pole = v().set(side === 'l' ? 0.75 : -0.75, -1, -0.25).applyQuaternion(turn); pole.addScaledVector(D, -pole.dot(D)).normalize();
        const cos = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))), elbow = v().copy(D).multiplyScalar(cos * l1).addScaledVector(pole, Math.sqrt(1 - cos * cos) * l1).add(A);
        swing(up, v().copy(B).sub(A), v().copy(elbow).sub(A)); low.getWorldPosition(B); hand.getWorldPosition(C); swing(low, v().copy(C).sub(B), v().copy(T).sub(B));
        // the fist closes round the pole
        const axis = side === 'r' ? tip : v().setFromMatrixColumn(hold.l, 1).normalize(); swing(hand, v().copy(axis).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion())), v().copy(dir));
      }
      if (weight < 1) [up, low, hand].forEach((x, i) => x.quaternion.copy(keep[i].slerp(x.quaternion.clone(), weight)));
    }
  };
}
