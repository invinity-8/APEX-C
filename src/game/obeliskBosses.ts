/**
 * APEX 3.4 – the guardians of the Obelisk. Hand-made fights for one hero: every guardian has a body from the bestiary,
 * numbers scaled to his gate, helpers, and TRICKS that fire once when his hit points fall below a mark. They repeat in
 * a circle, harder every time. Pure data and rules; server/obelisk.ts plays them.
 *
 * Numbers: a hero of level L brings about 14 + 12·L hit points down in seven rounds; the guardian's blows are sized so
 * that a hero who only stands and trades blows loses – cover, the helpers' order and the right moment decide.
 */
import type { HexPreset } from '../campaign/hexScene.js';
import type { SceneEnemy } from './sceneCombat.js';
import { tierLevel } from './obelisk.js';

export type Trick =
  /** Helpers appear. */ | { id: string; at: number; kind: 'call'; templates: string[]; say: string }
  /** He strikes harder and more often. */ | { id: string; at: number; kind: 'rage'; toHit: number; say: string }
  /** While any helper stands he takes half damage from weapons. */ | { id: string; at: number; kind: 'ward'; templates: string[]; say: string }
  /** He heals a share of his hit points – unless the hero is next to him. */ | { id: string; at: number; kind: 'mend'; share: number; say: string }
  /** The hero is slowed and struck with disadvantage for a turn. */ | { id: string; at: number; kind: 'hex'; say: string }
  /** He vanishes from sight and attacks from hiding. */ | { id: string; at: number; kind: 'vanish'; say: string };
export interface Guardian { id: string; name: string; title: string; template: string; land: HexPreset; hint: string; attacks?: number; tricks: Trick[] }

export const GUARDIANS: Guardian[] = [
  { id: 'gatewolf', name: 'Skarn', title: 'the Gate Wolf', template: 'dire-wolf', land: 'forest', hint: 'He calls his pack when he bleeds. Fight with a tree in your back.', tricks: [{ id: 'pack', at: 0.6, kind: 'call', templates: ['wolf', 'wolf'], say: 'Skarn howls – his pack answers.' }, { id: 'rage', at: 0.25, kind: 'rage', toHit: 1, say: 'Skarn goes mad with pain.' }] },
  { id: 'bonewarden', name: 'Ossian', title: 'the Bone Warden', template: 'wight', land: 'ruins', hint: 'While his bones stand, blades hardly touch him. Break them first.', tricks: [{ id: 'ward', at: 0.75, kind: 'ward', templates: ['skeleton', 'skeleton'], say: 'Bones rise and close around Ossian.' }, { id: 'hex', at: 0.35, kind: 'hex', say: 'The cold of the grave gets into your limbs.' }] },
  { id: 'spidermother', name: 'Ysska', title: 'the Mother in the Webs', template: 'phase-spider', land: 'cave', hint: 'She strikes, vanishes and strikes again. Listen, and stay near the walls.', tricks: [{ id: 'gone', at: 0.7, kind: 'vanish', say: 'Ysska is gone. Something moves above you.' }, { id: 'brood', at: 0.45, kind: 'call', templates: ['giant-wolf-spider', 'giant-wolf-spider'], say: 'Her brood comes out of the cracks.' }, { id: 'gone2', at: 0.2, kind: 'vanish', say: 'She pulls herself up into the dark once more.' }] },
  { id: 'forgemaster', name: 'Karrok', title: 'the Unquenched', template: 'salamander', land: 'dungeon', hint: 'He mends himself in his own fire whenever you give him room.', tricks: [{ id: 'mend', at: 0.55, kind: 'mend', share: 0.25, say: 'Karrok breathes in the fire.' }, { id: 'rage', at: 0.4, kind: 'rage', toHit: 2, say: 'His skin splits – light pours out.' }, { id: 'mend2', at: 0.2, kind: 'mend', share: 0.2, say: 'Karrok reaches for the fire again.' }] },
  { id: 'hagqueen', name: 'Mother Thrice', title: 'the Bargain', template: 'night-hag', land: 'swamp', hint: 'She curses first and hides behind servants. Save something for the end.', tricks: [{ id: 'hex', at: 0.8, kind: 'hex', say: 'She says your name backwards.' }, { id: 'ward', at: 0.55, kind: 'ward', templates: ['green-hag'], say: '“Sister. Hold them for me.”' }, { id: 'hex2', at: 0.3, kind: 'hex', say: 'She says it again, slower.' }] },
  { id: 'ironking', name: 'The Iron King', title: 'who will not kneel', template: 'iron-golem', land: 'temple', attacks: 2, hint: 'Slow, and terribly strong. Do not stand where he wants you.', tricks: [{ id: 'guard', at: 0.7, kind: 'ward', templates: ['animated-armor', 'animated-armor'], say: 'Two suits of armour step off their pedestals.' }, { id: 'rage', at: 0.3, kind: 'rage', toHit: 2, say: 'The Iron King begins to run.' }] },
  { id: 'dragon', name: 'Vharaz', title: 'Ember of the Last Sky', template: 'young-red-dragon', land: 'highlands', attacks: 2, hint: 'Keep cover between you and his breath, and strike when he lands.', tricks: [{ id: 'call', at: 0.65, kind: 'call', templates: ['kobold', 'kobold', 'kobold'], say: 'Kobolds pour out of the rocks to die for him.' }, { id: 'hex', at: 0.5, kind: 'hex', say: 'His roar goes through your bones.' }, { id: 'rage', at: 0.25, kind: 'rage', toHit: 2, say: 'Vharaz stops playing.' }] },
  { id: 'lich', name: 'Aurelian', title: 'the First Climber', template: 'lich', land: 'crypt', attacks: 2, hint: 'He climbed as you do. He knows every step you will take.', tricks: [{ id: 'ward', at: 0.8, kind: 'ward', templates: ['wight', 'skeleton'], say: 'Those who climbed before you rise.' }, { id: 'gone', at: 0.55, kind: 'vanish', say: 'He is not where he was.' }, { id: 'mend', at: 0.4, kind: 'mend', share: 0.2, say: 'He drinks from the Obelisk.' }, { id: 'rage', at: 0.2, kind: 'rage', toHit: 2, say: '“Show me, then.”' }] },
];
/** The guardian after `tier` (4, 8, 12 …). */
export const guardianOf = (tier: number): Guardian => GUARDIANS[(Math.max(1, Math.round(tier / 4)) - 1) % GUARDIANS.length];

const heroHp = (L: number) => 10 + 6.5 * (L - 1);
/** Hit points, Armor Class, attack bonus and damage of a guardian at a level. */
export function guardianNumbers(level: number, attacks = 1): { hp: number; ac: number; toHit: number; damage: string } {
  const L = Math.max(1, level), avg = (heroHp(L) * 0.27) / attacks, dice = Math.max(1, Math.round(avg / 5)), mod = Math.max(0, Math.round(avg - dice * 3.5));
  return { hp: Math.round(14 + 12 * L), ac: Math.min(21, Math.round(12.5 + L * 0.4)), toHit: Math.round(3.5 + L * 0.42), damage: `${dice}d6${mod ? `+${mod}` : ''}` };
}
/** Turns a placed creature into the guardian. */
export function crown(e: SceneEnemy, g: Guardian, tier: number): SceneEnemy {
  const n = guardianNumbers(tierLevel(tier), g.attacks ?? 1), src = e.attacks?.length ? e.attacks : [{ name: e.attack.name, kind: 'melee' as const, bonus: 0, damage: '', damageType: '', reachFt: e.attack.reachFt || 5 }];
  const attacks = src.map((a) => ({ ...a, bonus: n.toHit, damage: n.damage }));
  return { ...e, name: g.name, ...(tier >= 12 ? { legendarySaves: tier >= 24 ? 2 : 1 } : {}), hp: n.hp, maxHp: n.hp, ac: n.ac, elite: true, fearless: true, multiattack: g.attacks ?? 1, attacks, attack: { ...e.attack, bonus: n.toHit, damage: n.damage }, init: Math.max(e.init, 2), ...(e.areas ? { areas: e.areas.map((a) => ({ ...a, damage: a.damage && a.damage !== '0' ? n.damage : a.damage, dc: Math.min(19, 10 + Math.round(tierLevel(tier) / 3)), uses: 1 })) } : {}) };
}
/** Helpers are weak on purpose: two blows each. */
export function helper(e: SceneEnemy, tier: number): SceneEnemy {
  const L = tierLevel(tier), hp = Math.round(4 + L * 2.2), n = guardianNumbers(L, 3);
  return { ...e, hp, maxHp: hp, ac: Math.min(18, Math.round(11 + L * 0.3)), fearless: true, multiattack: 1, attacks: (e.attacks ?? []).map((a) => ({ ...a, bonus: n.toHit - 1, damage: n.damage })) };
}
/** Tricks whose moment has come. */
export const dueTricks = (g: Guardian, share: number, done: string[]): Trick[] => g.tricks.filter((t) => share <= t.at && !done.includes(t.id));
