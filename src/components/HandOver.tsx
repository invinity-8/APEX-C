/**
 * APEX 3.1 – from the pack onto the battle map or into somebody else's hands: "Lay down" on the own hex, "Give to …" a
 * character next to you. Only shown to the player while the character stands on a battle map.
 */
import { useState } from 'react';
import type { Item } from '../game/types';
import type { SceneSnapshot } from '../server/sceneRuntime';
import { hexAt } from '../campaign/hexScene';
import { distance } from '../game/hex';
import { api } from '../online/api';

/** Characters within 5 ft; null when there is no battle map to act on. */
export function handOverTo(scene: SceneSnapshot | undefined, tokenId: string): Array<{ id: string; name: string }> | null {
  const map = scene?.scene?.category === 'battle' ? scene.scene.map : null;
  const me = scene?.motion?.tokens.find((t) => t.tokenId === tokenId);
  if (!map?.hex || !me) return null;
  const at = hexAt(map, me);
  return (scene?.figures ?? []).filter((f) => f.kind === 'pc' && f.tokenId !== tokenId && distance(hexAt(map, f), at) <= 1).map((f) => ({ id: f.tokenId!, name: f.name }));
}

export function HandOver({ scene, tokenId, item, refresh, done }: { scene?: SceneSnapshot; tokenId: string; item: Item; refresh?: () => void; done?: () => void }) {
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const near = handOverTo(scene, tokenId);
  if (!near || !scene?.scene) return null;
  const send = async (input: Record<string, unknown>) => {
    setBusy(true);
    try { const r = await api.sceneTurn({ sceneId: scene.scene!.id, tokenId, itemId: item.id, quantity: Math.min(qty, item.quantity), ...input }); if (!r.synced) refresh?.(); done?.(); }
    catch { refresh?.(); } // the action feed says why
    finally { setBusy(false); }
  };
  const no = item.locked ? 'Restricted by the Game Master' : item.bound ? 'Bound to this character' : '';
  return (
    <span className="flex flex-wrap items-center gap-1.5" data-testid="hand-over">
      {item.quantity > 1 && <input type="number" min={1} max={item.quantity} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(item.quantity, Math.round(Number(e.target.value)) || 1)))} aria-label={`How many ${item.name}`} className="w-14 rounded border border-ink-600 bg-ink-900 px-1 py-0.5" />}
      <button type="button" className="text-marble-300 hover:text-gold-200 disabled:opacity-40" disabled={busy || !!no} title={no || 'Lay it on the ground where you stand; everybody can pick it up'} onClick={() => void send({ action: 'dropItem' })}>⤓ Lay down</button>
      {near.map((n) => <button key={n.id} type="button" className="text-marble-300 hover:text-gold-200 disabled:opacity-40" disabled={busy || !!no} title={no || 'Hand it over (in initiative: the free interaction of your turn, then the action)'} onClick={() => void send({ action: 'giveItem', to: n.id })}>🤝 Give to {n.name}</button>)}
    </span>
  );
}
