/** APEX 3.6 – what an enemy wears (GM only): small pictures, hover for the modifiers; struck through = breaks in the fight. */
import type { WornByEnemy } from '../game/items/enemyGear';
import { modText, modifier } from '../game/items/modifiers';
import { RARITY_LABEL } from '../game/items/rules';
import { ItemIcon } from './items/ItemIcon';

export function EnemyWorn({ gear, size = 26 }: { gear: WornByEnemy[] | undefined; size?: number }) {
  if (!gear?.length) return null;
  return <span className="inline-flex flex-wrap items-center gap-1 align-middle" data-testid="enemy-worn" aria-label="Worn gear">{gear.map(({ item, breaks }) => <span key={item.id} className={breaks ? 'enemy-worn-breaks' : ''} title={[`${item.name}${item.rarity ? ` (${RARITY_LABEL[item.rarity]})` : ''}`, ...(item.mods ?? []).map((m) => { const d = modifier(m.modId); return d ? modText(d, m.value) : ''; }), breaks ? 'Will break: leaves Arcane Fragments' : 'Will survive: the party rolls for it'].filter(Boolean).join('\n')}><ItemIcon item={{ ...item, identified: true }} size={size} /></span>)}</span>;
}
