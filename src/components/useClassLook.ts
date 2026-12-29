/** APEX 3.7 – dresses the page in the look of the character's class (or the one chosen on the Appearance page). */
import { useEffect, useState } from 'react';
import { classesOf } from '../game/ownNumbers';
import type { TokenView } from '../game/visibility';
import type { GameApi } from '../state/gameApi';
import { classIn, classLook, wearClass, type ClassId } from '../ui/classArt';
import { useSheet } from './EquipmentPanel';

export function useClassLook(game: GameApi, token: TokenView | null | undefined): void {
  const sheet = useSheet(game, token?.id ?? null), [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); window.addEventListener('apex-class-look', f); return () => window.removeEventListener('apex-class-look', f); }, []);
  const want = classLook(), own = token ? ((sheet && (classesOf(sheet)[0] as ClassId | undefined)) ?? classIn(token.title)) : null;
  const id = want === 'off' ? null : want === 'auto' ? own ?? null : want;
  useEffect(() => { wearClass(id); return () => wearClass(null); }, [id]);
}
