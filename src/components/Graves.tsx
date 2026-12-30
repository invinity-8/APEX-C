/** APEX 4.3 – the chest of a fallen hero in the group hideout: whoever needs something takes it. */
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../online/api';
import type { GameApi } from '../state/gameApi';
import type { Grave } from '../game/heroes';
import { CURRENCIES, type CurrencyId } from '../game/items/currency';
import { ItemBadges } from './itemPresentation';

export function GraveChest({ game, id, tokenId, onClose }: { game: GameApi; id: string; tokenId: string; onClose: () => void }) {
  const [g, setG] = useState<Grave | null | undefined>(undefined), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), load = useCallback(async () => { try { setG((await api.heroes()).graves.find((x) => x.id === id) ?? null); } catch (e) { setSaid(e instanceof Error ? e.message : String(e)); } }, [id]);
  useEffect(() => { void load(); }, [load]); useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const take = async (itemId: string) => { setBusy(true); try { setSaid((await api.heroesAction({ action: 'takeGrave', id, tokenId, itemId })).message ?? ''); game.online?.refresh(); await load(); } catch (e) { setSaid(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } }, purse = Object.entries(g?.currency ?? {}).filter(([, n]) => (n ?? 0) > 0);
  return createPortal(<div className="bag-overlay" onClick={onClose}><div className="panel p-4" role="dialog" aria-modal="true" aria-label="A fallen hero’s chest" style={{ maxWidth: '34rem' }} onClick={(e) => e.stopPropagation()} data-testid="grave-chest"><header className="mb-2 flex items-center justify-between"><b className="font-display text-lg text-gold-300">🧰 {g ? `What ${g.name} left behind` : 'The chest'}</b><button type="button" className="btn btn-ghost px-2 py-0.5" onClick={onClose}>✕ Esc</button></header>
    {g === undefined ? <p>…</p> : !g ? <p className="text-sm text-marble-300">The chest is empty. Flowers will grow here.</p> : <ul className="space-y-1">{purse.length > 0 && <li className="flex items-center gap-2 rounded border border-ink-700 bg-ink-900/60 px-2 py-1.5 text-sm"><span className="flex-1">👝 Purse: {purse.map(([k, n]) => `${n} ${CURRENCIES[k as CurrencyId]?.plural ?? k}`).join(', ')}</span><button type="button" className="btn btn-gold px-3 py-0.5" disabled={busy} onClick={() => void take('purse')}>Take</button></li>}{g.items.map((i) => <li key={i.id} className="flex items-center gap-2 rounded border border-ink-700 bg-ink-900/60 px-2 py-1.5 text-sm"><span className="min-w-0 flex-1"><ItemBadges item={i} />{i.quantity > 1 && <small> × {i.quantity}</small>}</span><button type="button" className="btn btn-gold px-3 py-0.5" disabled={busy} onClick={() => void take(i.id)}>Take</button></li>)}</ul>}{said && <p role="status" className="mt-2 text-sm text-gold-200">{said}</p>}</div></div>, document.body);
}
